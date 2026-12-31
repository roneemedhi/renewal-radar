import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cancelByDate, urgencyBand, wastedCost, summarise, csvEscape, buildCsv,
  buildIcs, validateContract, emailDraft, sampleContracts, enrich, clampAmount, renewalState, formatMoney, MAX_AMOUNT,
} from "../assets/logic.js";

const base = {
  id: "t1", vendor: "Acme", annualCost: 12000, currency: "$",
  renewalDate: "2027-03-15", noticeDays: 30, seatsBought: 10, seatsUsed: 6,
  owner: "Ops", autoRenew: true, decision: "review",
};

test("cancel-by maths crosses month and year boundaries", () => {
  assert.equal(cancelByDate("2027-03-15", 30), "2027-02-13");
  assert.equal(cancelByDate("2027-01-15", 30), "2026-12-16");
  assert.equal(cancelByDate("2028-03-01", 1), "2028-02-29"); // leap year
  assert.equal(cancelByDate("2027-03-15", 0), "2027-03-15");
  assert.equal(cancelByDate("not-a-date", 30), null);
  assert.equal(cancelByDate("2027-02-30", 30), null);
});

test("urgency bands at every boundary", () => {
  const today = "2027-01-01";
  const at = (renewalDate, noticeDays) => urgencyBand({ ...base, renewalDate, noticeDays }, today);
  assert.equal(at("2027-01-31", 31), "notice-passed"); // cancel-by 2026-12-31
  assert.equal(at("2027-01-31", 30), "act-now"); // cancel-by today
  assert.equal(at("2027-03-02", 30), "act-now"); // cancel-by in 30 days
  assert.equal(at("2027-03-03", 30), "watch"); // 31 days
  assert.equal(at("2027-05-01", 30), "watch"); // 90 days
  assert.equal(at("2027-05-02", 30), "safe"); // 91 days
});

test("wasted cost from unused seats, including zero seats", () => {
  assert.equal(wastedCost(base), 4800);
  assert.equal(wastedCost({ ...base, seatsUsed: 10 }), 0);
  assert.equal(wastedCost({ ...base, seatsBought: 0, seatsUsed: 0 }), 0);
  assert.equal(wastedCost({ ...base, seatsBought: 3, seatsUsed: 1, annualCost: 100 }), 66.67);
});

test("summary groups by currency and never mixes them", () => {
  const contracts = [
    { ...base, id: "a", currency: "₹", annualCost: 100000, renewalDate: "2027-02-01" },
    { ...base, id: "b", currency: "$", annualCost: 5000, renewalDate: "2027-02-01" },
    { ...base, id: "c", currency: "₹", annualCost: 50000, renewalDate: "2028-01-01", autoRenew: false },
  ];
  const s = summarise(contracts, "2027-01-01");
  assert.equal(s.byCurrency["₹"].total, 150000);
  assert.equal(s.byCurrency["$"].total, 5000);
  assert.equal(s.byCurrency["₹"].autoRenew90, 100000); // only the one renewing within 90 days
  assert.equal(s.byCurrency["$"].waste, 2000);
  assert.equal(s.totalCount, 3);
});

test("action count covers notice-passed and act-now only", () => {
  const s = summarise(sampleContracts("2027-01-01"), "2027-01-01");
  assert.equal(s.actionCount, 3);
  assert.equal(s.totalCount, 5);
});

test("CSV escaping quotes commas, quotes and newlines", () => {
  assert.equal(csvEscape("plain"), "plain");
  assert.equal(csvEscape("a,b"), '"a,b"');
  assert.equal(csvEscape('say "hi"'), '"say ""hi"""');
  assert.equal(csvEscape("line1\nline2"), '"line1\nline2"');
  const csv = buildCsv([{ ...base, vendor: 'Acme, "Pro"' }], "2027-01-01");
  assert.ok(csv.includes('"Acme, ""Pro"""'));
  assert.ok(csv.startsWith("Vendor,Annual cost"));
});

test("ICS reminder is a valid all-day event on the cancel-by date", () => {
  const ics = buildIcs({ ...base, vendor: "Acme, Inc" }, "2027-01-01");
  assert.ok(ics.startsWith("BEGIN:VCALENDAR\r\n"));
  assert.ok(ics.includes("DTSTART;VALUE=DATE:20270213")); // 2027-03-15 minus 30 days
  assert.ok(ics.includes("SUMMARY:Cancel-by deadline\\, Acme\\, Inc"));
  assert.ok(ics.trimEnd().endsWith("END:VCALENDAR"));
});

test("validation rejects empty vendor, bad cost, bad date and seat overflow", () => {
  const bad = validateContract({ ...base, vendor: "  ", annualCost: NaN, renewalDate: "2027-13-01", noticeDays: -1, seatsUsed: 11 });
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.vendor);
  assert.ok(bad.errors.annualCost);
  assert.ok(bad.errors.renewalDate);
  assert.ok(bad.errors.noticeDays);
  assert.ok(bad.errors.seatsUsed);
  assert.equal(validateContract(base).ok, true);
  assert.equal(validateContract({ ...base, seatsBought: 0, seatsUsed: 0 }).ok, true);
});

test("email draft tone follows the decision and names real figures", () => {
  const cancel = emailDraft({ ...base, decision: "cancel" }, "2027-01-01");
  assert.ok(cancel.includes("do not wish to renew"));
  assert.ok(cancel.includes("$12,000"));
  assert.ok(cancel.includes("4 seats are unused"));
  const review = emailDraft(base, "2027-01-01");
  assert.ok(review.includes("cancel-by date is 2027-02-13"));
  const keep = emailDraft({ ...base, decision: "keep" }, "2027-01-01");
  assert.ok(keep.includes("plan to renew"));
});

test("sample contracts always span all four urgency bands", () => {
  const bands = new Set(sampleContracts("2026-12-30").map((c) => enrich(c, "2026-12-30").band));
  assert.deepEqual([...bands].sort(), ["act-now", "notice-passed", "safe", "watch"]);
});

test("amounts clamp to 0..1,000,000 with an explanation", () => {
  assert.deepEqual(clampAmount(0), { value: 0, clamped: false, reason: "" });
  assert.equal(clampAmount(1000000).value, MAX_AMOUNT);
  assert.equal(clampAmount(1000000).clamped, false);
  const neg = clampAmount(-500);
  assert.equal(neg.value, 0); assert.equal(neg.clamped, true); assert.match(neg.reason, /negative/);
  const negZero = clampAmount(-0);
  assert.equal(Object.is(negZero.value, -0), false); assert.equal(negZero.value, 0);
  assert.match(negZero.reason, /negative zero/);
  const over = clampAmount(2500000);
  assert.equal(over.value, 1000000); assert.match(over.reason, /capped/);
  assert.equal(clampAmount("not money").value, 0);
  assert.equal(formatMoney("$", -50), "$0");
  assert.equal(formatMoney("$", -0), "$0");
  assert.equal(formatMoney("$", 9999999), "$1,000,000");
  // Stored out-of-range data is clamped everywhere it is shown or summed.
  const e = enrich({ ...base, annualCost: -12000 }, "2027-01-01");
  assert.equal(e.annualCost, 0); assert.equal(e.amountClamped, true); assert.equal(e.waste, 0);
  const s = summarise([{ ...base, annualCost: 5000000 }], "2027-01-01");
  assert.equal(s.byCurrency["$"].total, 1000000);
});

test("zero cost is a valid free contract, clamping is noted not rejected", () => {
  const free = validateContract({ ...base, annualCost: 0 }, "2027-01-01");
  assert.equal(free.ok, true); assert.match(free.notes.join(" "), /free contract/);
  const neg = validateContract({ ...base, annualCost: -1 }, "2027-01-01");
  assert.equal(neg.ok, true); assert.match(neg.notes.join(" "), /set to 0/);
  const over = validateContract({ ...base, annualCost: 1000001 }, "2027-01-01");
  assert.equal(over.ok, true); assert.match(over.notes.join(" "), /1,000,000/);
});

test("past, today and far-future dates get plain-language states", () => {
  const today = "2027-01-01";
  const at = (renewalDate, noticeDays = 30) => renewalState({ ...base, renewalDate, noticeDays }, today);
  assert.equal(at("2020-01-15").key, "overdue");
  assert.match(at("2020-01-15").detail, /auto-renewed/);
  assert.equal(at("2026-12-31").key, "overdue"); // yesterday
  assert.equal(at("2027-01-01").key, "due-today"); // renews today
  assert.equal(at("2027-01-31", 30).key, "due-today"); // cancel by today
  assert.equal(at("2027-02-15", 30).key, "due-soon"); // cancel-by in 15 days
  assert.equal(at("2027-01-20", 30).key, "notice-passed"); // cancel-by passed, renewal ahead
  assert.equal(at("2027-04-01", 30).key, "watch");
  assert.equal(at("2027-09-01", 30).key, "safe");
  assert.equal(at("2035-01-01", 30).key, "far-future");
  assert.match(at("2035-01-01").detail, /mistyped/);
  assert.equal(at("not-a-date").key, "unknown");
  // Validation accepts past and far-future dates, with a note.
  assert.match(validateContract({ ...base, renewalDate: "2020-01-15" }, today).notes.join(" "), /overdue/);
  assert.equal(validateContract({ ...base, renewalDate: "2020-01-15" }, today).ok, true);
  assert.match(validateContract({ ...base, renewalDate: "2035-01-01" }, today).notes.join(" "), /far future/);
  // Overdue still counts as needing action.
  assert.equal(enrich({ ...base, renewalDate: "2020-01-15" }, today).band, "notice-passed");
});
