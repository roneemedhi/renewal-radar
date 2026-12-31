// Pure logic for Renewal Radar. No DOM, no storage, no network.

export const CURRENCIES = ["₹", "$", "£", "€"];
export const DECISIONS = ["keep", "review", "cancel"];
export const MAX_AMOUNT = 1000000;

/* Amounts are clamped to 0..1,000,000. Negative values and negative zero
   become 0, anything above the cap becomes 1,000,000, and non-numbers
   become 0. The reason is returned so the UI can explain the change
   instead of silently altering what the user typed. */
export function clampAmount(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return { value: 0, clamped: true, reason: "that was not a number, so it was treated as 0" };
  if (Object.is(n, -0)) return { value: 0, clamped: true, reason: "negative zero was treated as 0" };
  if (n < 0) return { value: 0, clamped: true, reason: "amounts cannot be negative, so it was set to 0" };
  if (n > MAX_AMOUNT) return { value: MAX_AMOUNT, clamped: true, reason: "amounts are capped at 1,000,000, so it was set to 1,000,000" };
  return { value: Math.round(n * 100) / 100, clamped: false, reason: "" };
}

/* Plain-language state for a contract, covering past, today and far-future
   dates. Used to illustrate overdue and due-soon cards in the UI. */
export function renewalState(contract, today = todayISO()) {
  const cancelBy = cancelByDate(contract.renewalDate, contract.noticeDays);
  const daysToRenewal = daysBetween(today, contract.renewalDate);
  const daysToCancelBy = cancelBy ? daysBetween(today, cancelBy) : null;
  if (daysToRenewal === null) return { key: "unknown", label: "Date unknown", detail: "Enter a valid renewal date to place this contract on the radar." };
  if (daysToRenewal < 0) return { key: "overdue", label: "Overdue", detail: `The renewal date passed ${Math.abs(daysToRenewal)} day${Math.abs(daysToRenewal) === 1 ? "" : "s"} ago. Check whether it already auto-renewed, then update the date or remove it.` };
  if (daysToRenewal === 0) return { key: "due-today", label: "Renews today", detail: "This contract renews today. If you meant to cancel, contact the vendor now and check the contract terms." };
  if (daysToCancelBy !== null && daysToCancelBy < 0) return { key: "notice-passed", label: "Notice passed", detail: `The cancel-by date passed ${Math.abs(daysToCancelBy)} day${Math.abs(daysToCancelBy) === 1 ? "" : "s"} ago, but renewal is still ahead. Ask the vendor whether late notice is accepted.` };
  if (daysToCancelBy === 0) return { key: "due-today", label: "Cancel by today", detail: "Today is the last day to give notice. Send the cancellation or renegotiation email today." };
  if (daysToCancelBy !== null && daysToCancelBy <= 30) return { key: "due-soon", label: "Due soon", detail: `Cancel-by is in ${daysToCancelBy} day${daysToCancelBy === 1 ? "" : "s"}. Decide now while you can still give notice.` };
  if (daysToCancelBy !== null && daysToCancelBy <= 90) return { key: "watch", label: "Watch", detail: `Cancel-by is in ${daysToCancelBy} days. Start the renewal conversation soon.` };
  if (daysToRenewal > 730) return { key: "far-future", label: "Far future", detail: `Renewal is more than two years away (${daysToRenewal} days). It is safely on the radar, and worth a quick date check in case the year was mistyped.` };
  return { key: "safe", label: "Safe", detail: `Cancel-by is in ${daysToCancelBy} days. No action needed yet.` };
}

const DAY_MS = 86400000;

export function toISODate(date) {
  const d = date instanceof Date ? date : new Date(date);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, "0");
  const day = String(d.getUTCDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function parseISODate(value) {
  if (typeof value !== "string") return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const y = Number(match[1]);
  const m = Number(match[2]);
  const d = Number(match[3]);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) return null;
  return date;
}

export function todayISO(now = new Date()) {
  // Use local calendar date, expressed as an ISO date string.
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function addDaysISO(isoDate, days) {
  const date = parseISODate(isoDate);
  if (!date || !Number.isFinite(days)) return null;
  return toISODate(new Date(date.getTime() + Math.trunc(days) * DAY_MS));
}

export function daysBetween(fromISO, toISO) {
  const from = parseISODate(fromISO);
  const to = parseISODate(toISO);
  if (!from || !to) return null;
  return Math.round((to.getTime() - from.getTime()) / DAY_MS);
}

export function cancelByDate(renewalDate, noticeDays) {
  const notice = Number(noticeDays);
  if (!parseISODate(renewalDate) || !Number.isFinite(notice) || notice < 0) return null;
  return addDaysISO(renewalDate, -Math.trunc(notice));
}

export function urgencyBand(contract, today = todayISO()) {
  const cancelBy = cancelByDate(contract.renewalDate, contract.noticeDays);
  if (!cancelBy) return "safe";
  const days = daysBetween(today, cancelBy);
  if (days < 0) return "notice-passed";
  if (days <= 30) return "act-now";
  if (days <= 90) return "watch";
  return "safe";
}

export function bandLabel(band) {
  return {
    "notice-passed": "Notice passed",
    "act-now": "Act now",
    watch: "Watch",
    safe: "Safe",
  }[band] || "Safe";
}

export function unusedSeats(contract) {
  const bought = Math.max(0, Number(contract.seatsBought) || 0);
  const used = Math.max(0, Number(contract.seatsUsed) || 0);
  return Math.max(0, bought - used);
}

export function wastedCost(contract) {
  const bought = Number(contract.seatsBought) || 0;
  const cost = clampAmount(contract.annualCost).value;
  if (bought <= 0 || cost <= 0) return 0;
  return Math.round(((cost * unusedSeats(contract)) / bought) * 100) / 100;
}

export function enrich(contract, today = todayISO()) {
  const cancelBy = cancelByDate(contract.renewalDate, contract.noticeDays);
  const amount = clampAmount(contract.annualCost);
  return {
    ...contract,
    annualCost: amount.value,
    amountClamped: amount.clamped,
    amountNote: amount.reason,
    state: renewalState(contract, today),
    cancelBy,
    daysToCancelBy: cancelBy ? daysBetween(today, cancelBy) : null,
    daysToRenewal: daysBetween(today, contract.renewalDate),
    band: urgencyBand(contract, today),
    unused: unusedSeats(contract),
    waste: wastedCost(contract),
  };
}

export function summarise(contracts, today = todayISO()) {
  const byCurrency = {};
  let actionCount = 0;
  for (const raw of contracts || []) {
    const c = enrich(raw, today);
    const currency = CURRENCIES.includes(c.currency) ? c.currency : "₹";
    if (!byCurrency[currency]) {
      byCurrency[currency] = { currency, total: 0, autoRenew90: 0, waste: 0, count: 0 };
    }
    const bucket = byCurrency[currency];
    const cost = clampAmount(c.annualCost).value;
    bucket.total += cost;
    bucket.waste += c.waste;
    bucket.count += 1;
    if (c.autoRenew && c.daysToRenewal !== null && c.daysToRenewal >= 0 && c.daysToRenewal <= 90) {
      bucket.autoRenew90 += cost;
    }
    if (c.band === "notice-passed" || c.band === "act-now") actionCount += 1;
  }
  for (const bucket of Object.values(byCurrency)) {
    bucket.total = Math.round(bucket.total * 100) / 100;
    bucket.autoRenew90 = Math.round(bucket.autoRenew90 * 100) / 100;
    bucket.waste = Math.round(bucket.waste * 100) / 100;
  }
  return { byCurrency, actionCount, totalCount: (contracts || []).length };
}

export function validateContract(input, today = todayISO()) {
  const errors = {};
  const notes = [];
  const vendor = String(input.vendor || "").trim();
  if (!vendor) errors.vendor = "Enter the vendor name.";
  const cost = Number(input.annualCost);
  if (!Number.isFinite(cost)) {
    errors.annualCost = "Enter an annual cost between 0 and 1,000,000. Zero is fine for a free contract.";
  } else {
    const clamped = clampAmount(cost);
    if (clamped.clamped) notes.push(`Annual cost: ${clamped.reason}.`);
    else if (clamped.value === 0) notes.push("Annual cost is 0, so this is tracked as a free contract.");
  }
  if (!CURRENCIES.includes(input.currency)) errors.currency = "Choose a currency.";
  if (!parseISODate(String(input.renewalDate || ""))) {
    errors.renewalDate = "Enter a valid renewal date.";
  } else {
    const state = renewalState({ renewalDate: input.renewalDate, noticeDays: Number(input.noticeDays) || 0 }, today);
    if (state.key === "overdue") notes.push("That renewal date is in the past, so the contract will show as overdue until you update it.");
    if (state.key === "far-future") notes.push("That renewal date is more than two years away. It is accepted, and shown as far future, in case the year was mistyped.");
  }
  const notice = Number(input.noticeDays);
  if (!Number.isFinite(notice) || notice < 0 || !Number.isInteger(notice)) {
    errors.noticeDays = "Notice days must be a whole number, zero or more.";
  }
  const bought = Number(input.seatsBought);
  const used = Number(input.seatsUsed);
  if (!Number.isFinite(bought) || bought < 0 || !Number.isInteger(bought)) {
    errors.seatsBought = "Seats bought must be a whole number, zero or more.";
  }
  if (!Number.isFinite(used) || used < 0 || !Number.isInteger(used)) {
    errors.seatsUsed = "Seats used must be a whole number, zero or more.";
  } else if (Number.isFinite(bought) && used > bought) {
    errors.seatsUsed = "Seats used cannot be more than seats bought.";
  }
  if (!DECISIONS.includes(input.decision)) errors.decision = "Choose keep, review or cancel.";
  return { ok: Object.keys(errors).length === 0, errors, notes };
}

export function csvEscape(value) {
  const text = String(value ?? "");
  if (/[",\r\n]/.test(text)) return `"${text.replace(/"/g, '""')}"`;
  return text;
}

export function buildCsv(contracts, today = todayISO()) {
  const header = [
    "Vendor", "Annual cost", "Currency", "Renewal date", "Notice days", "Cancel by",
    "Days to cancel by", "Days to renewal", "Urgency", "Seats bought", "Seats used",
    "Unused seats", "Wasted annual cost", "Owner or team", "Auto-renew", "Decision",
  ];
  const rows = (contracts || []).map((raw) => {
    const c = enrich(raw, today);
    return [
      c.vendor, c.annualCost, c.currency, c.renewalDate, c.noticeDays, c.cancelBy || "",
      c.daysToCancelBy ?? "", c.daysToRenewal ?? "", bandLabel(c.band), c.seatsBought,
      c.seatsUsed, c.unused, c.waste, c.owner || "", c.autoRenew ? "yes" : "no", c.decision,
    ].map(csvEscape).join(",");
  });
  return [header.map(csvEscape).join(","), ...rows].join("\r\n") + "\r\n";
}

function icsEscape(value) {
  return String(value ?? "")
    .replace(/\\/g, "\\\\")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,")
    .replace(/\r?\n/g, "\\n");
}

export function buildIcs(contract, today = todayISO()) {
  const c = enrich(contract, today);
  const cancelBy = c.cancelBy || c.renewalDate;
  const compact = String(cancelBy).replace(/-/g, "");
  const stamp = `${String(today).replace(/-/g, "")}T090000Z`;
  const uid = `renewal-radar-${String(c.id || c.vendor || "contract").replace(/[^a-zA-Z0-9_-]/g, "-")}-${compact}@productbyronee.me`;
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Renewal Radar//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    `UID:${uid}`,
    `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${compact}`,
    `SUMMARY:${icsEscape(`Cancel-by deadline, ${c.vendor}`)}`,
    `DESCRIPTION:${icsEscape(`Last day to give notice for ${c.vendor}. Renewal date ${c.renewalDate}, notice ${c.noticeDays} days, decision ${c.decision}. Check your contract before acting.`)}`,
    "BEGIN:VALARM",
    "TRIGGER:-P7D",
    "ACTION:DISPLAY",
    `DESCRIPTION:${icsEscape(`Cancel-by deadline in 7 days, ${c.vendor}`)}`,
    "END:VALARM",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return lines.join("\r\n") + "\r\n";
}

export function formatMoney(currency, amount) {
  const value = clampAmount(amount).value;
  const formatted = value.toLocaleString("en-GB", {
    minimumFractionDigits: value % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  });
  return `${currency}${formatted}`;
}

export function emailDraft(contract, today = todayISO()) {
  const c = enrich(contract, today);
  const cost = formatMoney(c.currency, c.annualCost);
  const seatLine = c.unused > 0
    ? `We currently use ${c.seatsUsed} of ${c.seatsBought} seats, so ${c.unused} seats are unused, worth about ${formatMoney(c.currency, c.waste)} a year at the current price.`
    : `We currently use ${c.seatsUsed} of ${c.seatsBought} seats.`;
  if (c.decision === "cancel") {
    return [
      `Subject: Cancellation notice, ${c.vendor}`,
      "",
      "Hello,",
      "",
      `Please treat this email as notice that we do not wish to renew our ${c.vendor} subscription when it renews on ${c.renewalDate}. Our current annual cost is ${cost}.`,
      "",
      seatLine,
      "",
      `Please confirm in writing that auto-renewal is switched off, that no further charges will be taken after ${c.renewalDate}, and how we can export our data before the end date.`,
      "",
      "Thanks,",
      "[Your name]",
    ].join("\n");
  }
  if (c.decision === "keep") {
    return [
      `Subject: Renewal terms, ${c.vendor}`,
      "",
      "Hello,",
      "",
      `We plan to renew ${c.vendor} on ${c.renewalDate} at the current annual cost of ${cost}, and I would like to confirm the terms before the cancel-by date of ${c.cancelBy}.`,
      "",
      seatLine,
      "",
      "Please confirm the renewal price, the notice period for the next term, and whether a longer term or a right-sized seat count would reduce the cost.",
      "",
      "Thanks,",
      "[Your name]",
    ].join("\n");
  }
  return [
    `Subject: Renewal review, ${c.vendor}`,
    "",
    "Hello,",
    "",
    `Our ${c.vendor} subscription renews on ${c.renewalDate} at ${cost} a year, and our cancel-by date is ${c.cancelBy}. I am reviewing whether to renew, reduce seats, or cancel.`,
    "",
    seatLine,
    "",
    "Please send your best renewal offer, including a right-sized option for the seats we actually use, and confirm the notice period in writing. A clear price before the cancel-by date will help us decide in time.",
    "",
    "Thanks,",
    "[Your name]",
  ].join("\n");
}

export function summaryText(contracts, today = todayISO()) {
  const summary = summarise(contracts, today);
  const lines = [`Renewal Radar summary, ${today}`, `${summary.totalCount} contracts, ${summary.actionCount} needing action.`];
  for (const bucket of Object.values(summary.byCurrency)) {
    lines.push(
      `${bucket.currency}: total ${formatMoney(bucket.currency, bucket.total)} a year, ` +
      `${formatMoney(bucket.currency, bucket.autoRenew90)} auto-renewing in the next 90 days, ` +
      `${formatMoney(bucket.currency, bucket.waste)} in unused seats.`
    );
  }
  const sorted = [...(contracts || [])]
    .map((c) => enrich(c, today))
    .sort((a, b) => String(a.cancelBy).localeCompare(String(b.cancelBy)));
  for (const c of sorted) {
    lines.push(`- ${c.vendor}, cancel by ${c.cancelBy} (${bandLabel(c.band)}), renews ${c.renewalDate}, ${formatMoney(c.currency, c.annualCost)} a year, decision ${c.decision}.`);
  }
  return lines.join("\n");
}

export function sampleContracts(today = todayISO()) {
  const make = (id, vendor, annualCost, currency, renewalOffset, noticeDays, seatsBought, seatsUsed, owner, autoRenew, decision) => ({
    id,
    vendor,
    annualCost,
    currency,
    renewalDate: addDaysISO(today, renewalOffset),
    noticeDays,
    seatsBought,
    seatsUsed,
    owner,
    autoRenew,
    decision,
  });
  return [
    // Cancel-by already passed, renewal still ahead.
    make("sample-1", "Northwind CRM (sample)", 480000, "₹", 12, 30, 25, 14, "Sales", true, "review"),
    // Cancel-by within 30 days.
    make("sample-2", "CloudDesk Support (sample)", 9600, "$", 45, 30, 20, 20, "Support", true, "keep"),
    // Cancel-by within 90 days, with unused seats.
    make("sample-3", "Pixelboard Design (sample)", 5400, "£", 100, 45, 15, 9, "Design", true, "review"),
    // Safe, well ahead.
    make("sample-4", "Ledgerly Finance (sample)", 7200, "€", 240, 60, 8, 8, "Finance", false, "keep"),
    // Act now in rupees, marked to cancel.
    make("sample-5", "OldChat Archive (sample)", 96000, "₹", 35, 14, 10, 2, "Operations", true, "cancel"),
  ];
}
