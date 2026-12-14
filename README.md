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

### Printer paper

Most printer drivers have no 7.5 × 3.5 in paper size, so the app prints each cheque on a standard **portrait** sheet (A4 by default, or Letter) at the spot where the leaf goes through the printer. Set this once in **Print Layout Settings → Printer paper**:

- **Paper size in print dialog:** A4 portrait, Letter portrait, or Cheque size (only if your printer driver has a 7.5 × 3.5 in custom paper size). Pick the same paper size in the browser's print dialog.
- **Where the leaf is fed:** centre of the tray (most manual-feed slots), against the left guide, or against the right guide. Feed the leaf with its long side across the printer and the top edge first.
- **Shift right / Shift down (in):** moves every field by the same amount to correct the printer's feed position. Negative values move left / up.

Expand **Which print options to choose (guide)** under Printer paper for feed diagrams, a printer-type table, the exact browser print dialog settings and a troubleshooting table.

## Print layout calibration

Cheque layouts vary by bank and cheque stock. Before printing on a real cheque leaf:

1. Open **Print Layout Settings (per bank)**.
2. Select the layout profile (default or a specific bank).
3. Adjust cheque page size and field positions/sizes (in inches) for Date, Payee, Amount in Words, Amount, and A/C Payee mark. Optional: date format and date box width (one digit centred per box), the line-1 indent, line-2 width and gap of the two amount-in-words lines, the A/C Payee crossing angle, and `**` stars around payee/words/amount. **Load bank preset into the form** fills the form with a built-in bank layout to start from.
4. Click **Test Print (plain paper)** to print a sample cheque with the field boxes outlined, hold it against a cheque leaf, and adjust until it lines up.
5. Click **Save Layout Profile**.

When printing, each cheque uses its own bank's page size, so cheques from different banks can be printed together. Amounts are printed with lakh/crore commas between stars (e.g. `**12,34,567.89**`, or `12,34,567.89/-` with stars off); long payee names shrink to fit on one line (keeping the baseline on the printed line) and amount in words wraps onto the second "Rupees" line.

Default cheque page size is **7.5 in × 3.5 in (190.5 mm × 88.9 mm)**, per Nepal Rastra Bank cheque standards/specifications. Default field positions are measured from printed sample cheques of Nepali banks ([freechequewriter.com Nepal samples](https://freechequewriter.com/download/cheque-writing-printing-software-for-nepal-banks)): the NRB-standard leaf used by Nabil, Global IME, NIC Asia, NMB, Everest, Kumari, Prabhu, Sanima, Siddhartha, Laxmi Sunrise and most other commercial banks has 8 date boxes 0.25 in wide starting 5.375 in from the left edge. Built-in presets cover banks whose leaves differ (Bank of Kathmandu/Prime, Standard Chartered/ADBL, Himalayan, Rastriya Banijya and several co-operatives) and are used automatically when the bank name matches, unless you have saved a profile for that bank or the default profile. Leaves vary by print batch, so always confirm with a plain-paper test print before using real cheque leaves.

### Measuring a real cheque leaf

Open **Print Layout Settings → How to measure your cheque leaf** for a demo cheque with rulers, labelled measurements and a millimetre converter. In short:

- Measure every value from the top-left corner of the leaf (cut edges, not the counterfoil) with a steel ruler in millimetres; inches = mm ÷ 25.4.
- **Left**: across to where the text should start. **Width**: free space on that line (stop before "or Bearer" or the amount box).
- **Top** is the top of the printed text: at font size 14, use the distance to the printed line − 0.15 in, or a box's middle − 0.09 in.
- Date boxes: **Left** = first box's left edge, **Box width** = width of all 8 boxes ÷ 8.
- Amount in words: **Left** = where line 2 starts, **Line 1 indent** = line 1 start − Left, **Line gap** = line 2 − line 1.
- Test print on plain paper at 100% scale, margins None, and compare with a leaf against a window. If every field is off by the same amount, the printer feed is shifted: change every Left (or Top) by that amount.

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
