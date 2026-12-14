# Cheque Printer

A small, browser-based cheque printing helper. It lets you record cheque details, calculate amount-in-words (Indian/Nepali numbering system), print a cheque overlay, and export records to PDF/Excel.

> **Status:** client-side prototype (no backend). Data is stored in your browser's `localStorage`.

## Features

- Create, edit, and delete cheque records.
- Bank-wise running balance tracking (with over-balance warning).
- Amount-to-words conversion using Indian/Nepali grouping (Thousand / Lakh / Crore).
- Print a single cheque or print multiple selected cheques in one print job.
- A/C Payee crossing mark for `A/c Payee` cheques.
- Per-bank print layout profiles (adjust field positions/sizes in inches).
- Export cheque records to PDF and Excel.
- Local browser persistence (`localStorage`) with explicit "Load Sample Data" and "Clear All Data" actions.

## Run locally

No build step is required.

1. Open `index.html` in a modern desktop browser (Chrome/Edge/Firefox).
2. Add a bank name (or select an existing one), enter cheque details, and click **Add Cheque**.
3. Use **Print** (single row) or select rows and click **Print Selected Cheques**.

For best results, use a desktop browser and print at **100% scale** with margins set to **None**.

## Print layout calibration

Cheque layouts vary by bank and cheque stock. Before printing on a real cheque leaf:

1. Open **Print Layout Settings (per bank)**.
2. Select the layout profile (default or a specific bank).
3. Adjust cheque page size and field positions/sizes (in inches) for Date, Payee, Amount in Words, Amount, and A/C Payee mark. Optional: date format (`DDMMYYYY` for cheques with date boxes) and digit spacing, the gap/indent for the second amount-in-words line, and the A/C Payee crossing angle.
4. Click **Test Print (plain paper)** to print a sample cheque with the field boxes outlined, hold it against a cheque leaf, and adjust until it lines up.
5. Click **Save Layout Profile**.

When printing, each cheque uses its own bank's page size, so cheques from different banks can be printed together. Amounts are printed with lakh/crore commas and a `/-` suffix (e.g. `12,34,567.89/-`); long payee names shrink to fit on one line and amount in words wraps onto a second line.

Default cheque page size is **7.5 in × 3.5 in (190.5 mm × 88.9 mm)**, per Nepal Rastra Bank cheque standards/specifications. Default field positions are NRB-inspired starting points; cheque layouts vary by bank, so calibrate positions/sizes per layout profile using a plain-paper test print before using real cheque leaves.

## Data & privacy

- Cheque records and balances are stored only in this browser (`localStorage` key: `cheque-printing-software:v1`).
- No data is sent to a server by the app itself.
- Export libraries (jsPDF / SheetJS / jsPDF-AutoTable) and Bootstrap CSS are loaded from CDNs. If you need fully offline or stricter supply-chain control, vendor these dependencies locally and add SRI.

## Tests

Core logic (amount-to-words, balance calculations, validation, date formatting, export sanitization) is covered by Node's built-in test runner:

```bash
node --test app.test.js
```

## Project structure

- `index.html` — UI markup and styles.
- `app.js` — application logic (state, validation, print/export, layout, persistence) and testable pure helpers.
- `app.test.js` — unit tests for pure logic.

## Known limitations

- No backend / multi-user sync.
- No BS/AD calendar conversion (date is stored as AD ISO date and displayed as `DD-MM-YYYY`).
- Print alignment depends on printer settings and cheque stock; always test first.
- Browser `localStorage` can be cleared by the user/browser; export important records regularly.

## License

No license file is currently included in this repository. Add a license before redistribution or commercial use.
