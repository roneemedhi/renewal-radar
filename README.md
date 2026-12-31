# Renewal Radar

Catch SaaS and vendor renewals before the notice deadline, not after auto-renewal locks you in.

**Live Interactive Demo: [Launch App](https://renewalradar.productbyronee.me)**

**Full Executive Portfolio: [productbyronee.me](https://productbyronee.me)**

## Overview

Renewal Radar is a buyer-side tracker for founders, operations leads and small businesses. For each contract it works out the cancel-by date from the renewal date and notice period, sorts everything by that date, and flags what needs action now. It also prices unused seats, so a renewal conversation starts from real usage rather than last year's invoice.

## Key Capabilities

- Contract list saved in your browser, with sample data on first visit
- Cancel-by date, days remaining and urgency bands, from notice passed to safe
- Summary totals grouped by currency, never converted or mixed into one sum
- Money auto-renewing in the next 90 days, and unused-seat waste, per currency
- Search, urgency and decision filters, sorted by cancel-by date
- Copy-ready renegotiation, renewal or cancellation email drafts
- Calendar reminder (.ics) for each cancel-by date
- CSV export and a copyable text summary
- Light and dark themes, both checked to WCAG AA contrast, remembered in your browser
- A 3D renewal-orbit walkthrough of the urgency bands, with keyboard controls, a text panel that mirrors every value, and a calm mode for reduced motion
- Plain-language states for overdue, due-soon, renews-today and far-future dates, and annual costs clamped to 0 to 1,000,000 with the change explained (zero is a free contract, negative amounts become 0)

## Tech Stack

Plain HTML, CSS and JavaScript with no dependencies and no build step. Pure date and money logic lives in `assets/logic.js` and is covered by Node tests. Data stays in browser local storage.

## Quickstart

```bash
python3 -m http.server 8000
```

Then open `http://localhost:8000/` in a browser.

Run the tests with:

```bash
npm test
```

## Examples

Add a contract that renews on 15 March with 30 notice days, and the radar shows a cancel-by date of 13 February. If 4 of 10 seats are unused on a $12,000 contract, it flags about $4,800 a year of unused seats and includes that figure in the email draft.

## Contributing

Issues and pull requests are welcome. Please keep changes dependency-free, add tests for logic changes, and check the layout at phone and desktop widths before opening a pull request. See `CONTRIBUTING.md`.

## Licence

MIT. See `LICENSE`.
