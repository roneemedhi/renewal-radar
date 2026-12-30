import { test } from "node:test";
import assert from "node:assert/strict";
import {
  cancelByDate, urgencyBand, wastedCost, summarise, csvEscape, buildCsv,
  buildIcs, validateContract, emailDraft, sampleContracts, enrich,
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
  const bad = validateContract({ ...base, vendor: "  ", annualCost: 0, renewalDate: "2027-13-01", noticeDays: -1, seatsUsed: 11 });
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
