import {
  todayISO, enrich, summarise, validateContract, buildCsv, buildIcs,
  emailDraft, summaryText, sampleContracts, bandLabel, formatMoney, clampAmount,
} from "./logic.js";

const STORAGE_KEY = "renewal-radar-contracts-v1";
const $ = (id) => document.getElementById(id);

let contracts = [];
let loadFailed = false;

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

let statusTimer = null;
function hideStatus() {
  const status = $("status");
  status.textContent = "";
  status.classList.remove("show");
  $("statusDismiss").hidden = true;
}
// The status region is in normal page flow with reserved space, so a
// message can never overlay summary cards or contract content.
function showStatus(message) {
  const status = $("status");
  status.textContent = message;
  status.classList.add("show");
  $("statusDismiss").hidden = false;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(hideStatus, 8000);
}
$("statusDismiss").addEventListener("click", () => {
  clearTimeout(statusTimer);
  hideStatus();
});

function save() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(contracts));
  } catch {
    showStatus("Could not save in this browser. Export a CSV to keep your list.");
  }
}

function load() {
  let raw = null;
  try {
    raw = localStorage.getItem(STORAGE_KEY);
  } catch {
    raw = null;
  }
  if (raw === null) {
    contracts = sampleContracts(todayISO());
    save();
    return;
  }
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) throw new Error("not a list");
    contracts = parsed.filter((c) => c && typeof c === "object" && typeof c.vendor === "string");
    if (contracts.length !== parsed.length) throw new Error("damaged entries");
  } catch {
    contracts = [];
    loadFailed = true;
  }
}

async function copyText(text, successMessage) {
  try {
    await navigator.clipboard.writeText(text);
    showStatus(successMessage);
    return;
  } catch {
    const area = el("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    let ok = false;
    try { ok = document.execCommand("copy"); } catch { ok = false; }
    area.remove();
    showStatus(ok ? successMessage : "Copy failed in this browser. Select the text and copy it manually.");
  }
}

function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = el("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function daysPhrase(days, pastLabel, todayLabel) {
  if (days === null) return "date unknown";
  if (days < 0) return `${pastLabel} ${Math.abs(days)} day${Math.abs(days) === 1 ? "" : "s"} ago`;
  if (days === 0) return todayLabel;
  return `in ${days} day${days === 1 ? "" : "s"}`;
}

function renderSummary() {
  const today = todayISO();
  const summary = summarise(contracts, today);
  const band = $("summaryBand");
  band.replaceChildren();

  const action = el("article", "stat stat-action");
  action.appendChild(el("h3", "", "Needing action"));
  action.appendChild(el("p", "figure", String(summary.actionCount)));
  action.appendChild(el("p", "detail",
    summary.actionCount === 0
      ? "No cancel-by dates passed or due within 30 days."
      : "Notice passed, or cancel-by within 30 days. Start with the top of the list."));
  band.appendChild(action);

  const currencies = Object.values(summary.byCurrency);
  if (currencies.length === 0) {
    const empty = el("article", "stat");
    empty.appendChild(el("h3", "", "Annual spend"));
    empty.appendChild(el("p", "figure", "0"));
    empty.appendChild(el("p", "detail", "Add a contract to see spend by currency. Currencies are never mixed into one total."));
    band.appendChild(empty);
  }
  for (const bucket of currencies) {
    const stat = el("article", "stat");
    stat.appendChild(el("h3", "", `Annual spend, ${bucket.currency}`));
    stat.appendChild(el("p", "figure", formatMoney(bucket.currency, bucket.total)));
    stat.appendChild(el("p", "detail",
      `${bucket.count} contract${bucket.count === 1 ? "" : "s"}, ` +
      `${formatMoney(bucket.currency, bucket.autoRenew90)} auto-renewing in the next 90 days, ` +
      `${formatMoney(bucket.currency, bucket.waste)} in unused seats.`));
    band.appendChild(stat);
  }

  $("summaryNote").textContent = contracts.length
    ? "Totals are grouped by currency and never converted or mixed. Unused-seat waste assumes every seat costs the same."
    : "";
}

function fact(term, value, plain = false) {
  const wrap = el("div", "fact");
  wrap.appendChild(el("dt", "", term));
  wrap.appendChild(el("dd", plain ? "plain" : "", value));
  return wrap;
}

function renderCard(c) {
  const card = el("li", `card band-${c.band}`);
  const top = el("div", "card-top");
  top.appendChild(el("h3", "vendor", c.vendor));
  top.appendChild(el("span", `badge badge-${c.band}`, bandLabel(c.band)));
  card.appendChild(top);

  const facts = el("dl", "facts");
  facts.appendChild(fact("Cancel by", `${c.cancelBy || "unknown"} (${daysPhrase(c.daysToCancelBy, "passed", "today")})`));
  facts.appendChild(fact("Renews", `${c.renewalDate} (${daysPhrase(c.daysToRenewal, "renewed", "today")})`));
  facts.appendChild(fact("Annual cost", formatMoney(c.currency, c.annualCost)));
  facts.appendChild(fact("Notice", `${c.noticeDays} days`));
  facts.appendChild(fact("Seats", `${c.seatsUsed} used of ${c.seatsBought} bought`));
  facts.appendChild(fact("Auto-renew", c.autoRenew ? "Yes" : "No", true));
  if (c.owner) facts.appendChild(fact("Owner or team", c.owner, true));
  if (c.unused > 0) {
    const waste = fact("Unused seats", `${c.unused} seats, about ${formatMoney(c.currency, c.waste)} a year`);
    waste.querySelector("dd").classList.add("waste-note");
    facts.appendChild(waste);
  }
  card.appendChild(facts);

  const icons = { overdue: "⛔", "notice-passed": "⛔", "due-today": "⚠", "due-soon": "⚠", watch: "◐", safe: "●", "far-future": "●", unknown: "?" };
  const stateLine = el("p", `state-line state-${c.state.key}`);
  const icon = el("span", "state-icon", icons[c.state.key] || "●");
  icon.setAttribute("aria-hidden", "true");
  stateLine.append(icon, el("strong", "", `${c.state.label}.`), el("span", "", c.state.detail));
  card.appendChild(stateLine);
  if (c.amountClamped) {
    card.appendChild(el("p", "amount-note", `Amount adjusted: ${c.amountNote}. It is shown as ${formatMoney(c.currency, c.annualCost)}.`));
  }

  const actions = el("div", "card-actions");

  const decisionField = el("div", "field");
  const decisionId = `decision-${c.id}`;
  const decisionLabel = el("label", "", "Decision");
  decisionLabel.htmlFor = decisionId;
  const select = el("select");
  select.id = decisionId;
  for (const value of ["keep", "review", "cancel"]) {
    const option = el("option", "", value[0].toUpperCase() + value.slice(1));
    option.value = value;
    if (c.decision === value) option.selected = true;
    select.appendChild(option);
  }
  select.addEventListener("change", () => {
    const target = contracts.find((item) => item.id === c.id);
    if (!target) return;
    target.decision = select.value;
    save();
    render();
    showStatus(`Decision for ${c.vendor} set to ${select.value}.`);
  });
  decisionField.append(decisionLabel, select);
  actions.appendChild(decisionField);

  const emailBtn = el("button", "btn", "Copy email draft");
  emailBtn.type = "button";
  emailBtn.addEventListener("click", () => {
    copyText(emailDraft(c, todayISO()), `Email draft for ${c.vendor} copied. Edit it before sending.`);
  });
  actions.appendChild(emailBtn);

  const icsBtn = el("button", "btn", "Calendar reminder (.ics)");
  icsBtn.type = "button";
  icsBtn.addEventListener("click", () => {
    const slug = c.vendor.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "contract";
    download(`cancel-by-${slug}.ics`, buildIcs(c, todayISO()), "text/calendar");
    showStatus(`Calendar reminder for ${c.vendor} downloaded.`);
  });
  actions.appendChild(icsBtn);

  const removeBtn = el("button", "btn btn-danger", "Remove");
  removeBtn.type = "button";
  removeBtn.addEventListener("click", () => {
    if (!window.confirm(`Remove ${c.vendor} from the radar? This cannot be undone.`)) return;
    contracts = contracts.filter((item) => item.id !== c.id);
    save();
    render();
    showStatus(`${c.vendor} removed.`);
  });
  actions.appendChild(removeBtn);

  card.appendChild(actions);
  return card;
}

function visibleContracts() {
  const today = todayISO();
  const query = $("search").value.trim().toLowerCase();
  const bandFilter = $("filterBand").value;
  const decisionFilter = $("filterDecision").value;
  return contracts
    .map((c) => enrich(c, today))
    .filter((c) => !query || c.vendor.toLowerCase().includes(query))
    .filter((c) => bandFilter === "all" || c.band === bandFilter)
    .filter((c) => decisionFilter === "all" || c.decision === decisionFilter)
    .sort((a, b) => String(a.cancelBy).localeCompare(String(b.cancelBy)));
}

function render() {
  renderSummary();
  const visible = visibleContracts();
  const list = $("contractList");
  list.replaceChildren(...visible.map(renderCard));
  $("errorState").hidden = !loadFailed;
  const filtering = $("search").value.trim() || $("filterBand").value !== "all" || $("filterDecision").value !== "all";
  $("emptyState").hidden = loadFailed || visible.length > 0;
  $("emptyText").textContent = filtering && contracts.length > 0
    ? "No contracts match the current search and filters. Clear them to see the full list."
    : "No contracts yet. Add your first renewal in the form, or reload the sample data to see how the bands work.";
  $("listCount").textContent = contracts.length
    ? `Showing ${visible.length} of ${contracts.length}`
    : "";
}

function showErrors(errors) {
  for (const field of ["vendor", "annualCost", "currency", "renewalDate", "noticeDays", "seatsBought", "seatsUsed", "decision"]) {
    const node = $(`error-${field}`);
    if (!node) continue;
    node.textContent = errors[field] || "";
    node.hidden = !errors[field];
    const input = $(field);
    if (input) input.setAttribute("aria-invalid", errors[field] ? "true" : "false");
  }
}

function onSubmit(event) {
  event.preventDefault();
  const input = {
    vendor: $("vendor").value.trim(),
    annualCost: Number($("annualCost").value),
    currency: $("currency").value,
    renewalDate: $("renewalDate").value,
    noticeDays: Number($("noticeDays").value),
    seatsBought: Number($("seatsBought").value),
    seatsUsed: Number($("seatsUsed").value),
    owner: $("owner").value.trim(),
    autoRenew: $("autoRenew").checked,
    decision: $("decision").value,
  };
  if ($("annualCost").value.trim() === "") input.annualCost = NaN;
  if ($("noticeDays").value.trim() === "") input.noticeDays = NaN;
  if ($("seatsBought").value.trim() === "") input.seatsBought = NaN;
  if ($("seatsUsed").value.trim() === "") input.seatsUsed = NaN;

  const { ok, errors, notes } = validateContract(input);
  showErrors(errors);
  if (!ok) {
    const first = Object.keys(errors)[0];
    if (first && $(first)) $(first).focus();
    showStatus("Please fix the highlighted fields.");
    return;
  }
  input.annualCost = clampAmount(input.annualCost).value;
  contracts.push({
    id: `c-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`,
    ...input,
  });
  loadFailed = false;
  save();
  render();
  event.target.reset();
  $("noticeDays").value = "30";
  $("seatsBought").value = "10";
  $("seatsUsed").value = "10";
  $("autoRenew").checked = true;
  showErrors({});
  showStatus(notes && notes.length
    ? `${input.vendor} added to the radar. ${notes.join(" ")}`
    : `${input.vendor} added to the radar.`);
  $("vendor").focus();
}

function reloadSample() {
  contracts = sampleContracts(todayISO());
  loadFailed = false;
  save();
  render();
  showStatus("Sample contracts loaded. Dates are relative to today.");
}

function applyAdmin() {
  $("adminBadge").hidden = false;
  $("enquiry").hidden = true;
}

function watchAdmin() {
  if (document.documentElement.classList.contains("admin-unlocked")) applyAdmin();
  document.addEventListener("admin-unlocked", applyAdmin);
  const observer = new MutationObserver(() => {
    if (document.documentElement.classList.contains("admin-unlocked")) {
      applyAdmin();
      observer.disconnect();
    }
  });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["class"] });
}

function syncThemeToggle() {
  const toggle = $("themeToggle");
  if (!toggle) return;
  const light = document.documentElement.dataset.theme === "light";
  toggle.setAttribute("aria-pressed", String(light));
  toggle.textContent = light ? "Dark theme" : "Light theme";
}
const themeToggle = $("themeToggle");
if (themeToggle) {
  themeToggle.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "light" ? "dark" : "light";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("renewal-radar-theme", next); } catch { /* theme still applies for this visit */ }
    syncThemeToggle();
    showStatus(`${next === "light" ? "Light" : "Dark"} theme on.`);
  });
  syncThemeToggle();
  try {
    matchMedia("(prefers-color-scheme: light)").addEventListener("change", (event) => {
      let saved = null;
      try { saved = localStorage.getItem("renewal-radar-theme"); } catch { saved = null; }
      if (saved !== "light" && saved !== "dark") {
        document.documentElement.dataset.theme = event.matches ? "light" : "dark";
        syncThemeToggle();
      }
    });
  } catch { /* older browser, toggle still works */ }
}

load();
render();
watchAdmin();

$("contractForm").addEventListener("submit", onSubmit);
for (const id of ["search", "filterBand", "filterDecision"]) {
  $(id).addEventListener("input", render);
  $(id).addEventListener("change", render);
}
$("exportCsv").addEventListener("click", () => {
  if (!contracts.length) { showStatus("Nothing to export yet."); return; }
  download("renewal-radar.csv", buildCsv(contracts, todayISO()), "text/csv");
  showStatus("CSV exported.");
});
$("copySummary").addEventListener("click", () => {
  if (!contracts.length) { showStatus("Nothing to summarise yet."); return; }
  copyText(summaryText(contracts, todayISO()), "Summary copied.");
});
$("reloadSample").addEventListener("click", reloadSample);
$("errorReloadSample").addEventListener("click", reloadSample);
$("clearAll").addEventListener("click", () => {
  if (!contracts.length) { showStatus("The list is already empty."); return; }
  if (!window.confirm("Clear every contract from this browser? Export a CSV first if you need a copy.")) return;
  contracts = [];
  loadFailed = false;
  save();
  render();
  showStatus("All contracts cleared.");
});
