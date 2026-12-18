# Cheque Printer

[![CI](https://github.com/santoshphuyala/Cheque-printing-software/actions/workflows/ci.yml/badge.svg)](https://github.com/santoshphuyala/Cheque-printing-software/actions/workflows/ci.yml)

A small, browser-based cheque printing helper. It lets you record cheque details, calculate
amount-in-words (Indian/Nepali numbering system), print a cheque overlay on a plain sheet at
the exact position of the leaf, and export records to PDF/Excel.

**Developed by [Santosh Phuyal](https://github.com/santoshphuyala).** © 2026 Santosh Phuyal, MIT licensed.

> **Status:** client-side app with no backend. Data lives in this browser's `localStorage`,
> and everything (including Bootstrap, jsPDF and SheetJS) is served from this repository, so
> the app works fully offline.

## Features

- Create, edit, and delete cheque records (each record has a stable id, so bulk actions and
  filtering never touch the wrong row).
- AD **or** BS (Bikram Sambat) cheque dates, converted with a bundled 2000–2199 BS calendar.
- Bank-wise running balance tracking, with an over-balance warning.
- Amount-to-words conversion using Indian/Nepali grouping (Thousand / Lakh / Crore), shown
  live under the amount box while you type.
- **Live preview** of the leaf: the exact element the printer receives, scaled to the page, so
  font shrink-to-fit and layout problems are visible before a leaf is used.
- Accepts pasted amounts such as `1,234.50`, `NPR 5000` or `Rs. 1,000`.
- Print a single cheque or print multiple selected cheques in one print job.
- A/C Payee crossing mark for `A/c Payee` cheques.
- Per-bank print layout profiles (adjust field positions/sizes in inches), with built-in
  presets for the common Nepali bank leaves.
- **Nudge all text**: one offset (arrow buttons, 1/64–1/8 in steps, arrow keys, or exact X/Y
  in inches) that moves every printed field together, live in the preview and identically on
  the printed leaf, saved per layout profile. Ideal when the whole print is off by a hair and
  re-measuring every field would risk a layout you have already calibrated.
- **Nudge one field**: click the field in the preview (or pick it from the list), then use the
  arrow keys to move just that field — Shift for four steps, `Esc` to deselect. Each move is
  saved to the layout profile, so the printed leaf follows the preview.
- 8-box (`DDMMYYYY`) and 6-box (`DDMMYY`) date leaves, plus `DD-MM-YY`/`DD/MM/YY` text dates.
- The app version is shown in the header, so it is obvious which build a browser has cached.
- Optional **desktop installers** (Windows setup, macOS dmg) built from the same files in CI
  with Tauri — a few megabytes, see [Desktop app](#desktop-app-optional). The browser version is
  unchanged and remains the reference for print output.
- Layout validation before saving/printing: date boxes that do not match the date format,
  fields that fall outside the leaf, and a leaf that is wider than the paper are all flagged.
- Duplicate cheque-number warnings per bank, and a "Printed" stamp recorded for every cheque
  that goes through the print dialog.
- Payee autocomplete from the names you have used before (kept in this browser only, cleared
  by "Clear All Data").
- Export cheque records to PDF and Excel, plus a full JSON **backup/restore** that also covers
  bank balances, layout profiles, printer settings and payee history.
- Filter box, sort options and "select all" for large record lists; sorting is display-only,
  so record numbers and ids never change.
- Local browser persistence (`localStorage`) with explicit "Load Sample Data" and
  "Clear All Data" actions that both keep your layout profiles.

## Run locally

There is no build step, and no network access is needed at runtime.

1. Serve the folder over HTTP and open it in a modern desktop browser
   (Chrome/Edge/Firefox). For example:
   ```bash
   python3 -m http.server 8080    # or: npm run serve
   ```
   then visit <http://localhost:8080/>.
   You *can* open `index.html` directly, but browsers treat `file://` pages as unique
   origins, so `localStorage` may be blocked and records will not persist.
2. Add a bank name (or select an existing one), enter cheque details, and click **Add Cheque**.
3. Use **Print** (single row) or tick rows and click **Print Selected Cheques**.

For best results, use a desktop browser and print at **100% scale** with margins set to **None**.

### Printer paper

Most printer drivers have no 7.5 × 3.5 in paper size, so the app prints each cheque on a standard
**portrait** sheet (A4 by default, or Letter) at the spot where the leaf goes through the printer.
Set this once in **Print Layout Settings → Printer paper**:

- **Paper size in print dialog:** A4 portrait, Letter portrait, or Cheque size (only if your
  printer driver has a 7.5 × 3.5 in custom paper size). Pick the same paper size in the
  browser's print dialog.
- **Where the leaf is fed:** centre of the tray (most manual-feed slots), against the left
  guide, or against the right guide. Feed the leaf with its long side across the printer and
  the top edge first.
- **Paper size mismatch:** the printed page box covers only the leaf's ink, never the whole
  sheet, so picking a differently sized paper in the dialog (Letter instead of A4, or A4 with
  driver margins) no longer adds a blank page — it may still shift the alignment.
- **Leaf direction:** *Normal* draws the cheque across the sheet. *Rotated 90°* draws it
  sideways, for printers that only accept a leaf with its short side leading; the page stays
  A4 portrait and only the drawing turns. Print a plain-paper test after changing it.
- **Shift right / Shift down (in):** moves every field by the same amount to correct the
  printer's feed position. Negative values move left / up.

Expand **Which print options to choose (guide)** under Printer paper for feed diagrams, a
printer-type table, the exact browser print dialog settings and a troubleshooting table.

## Desktop app (optional)

The web app is the reference implementation, and it needs no install. If you would rather have
a desktop shortcut than a browser tab, the same files ship as a small native shell built with
[Tauri](https://tauri.app): it uses the webview already present on the system (WebView2 on
Windows, WKWebView on macOS) instead of bundling a browser, so **the setup file is a few
megabytes rather than ~120 MB**.

- **Download** from the **Actions → Desktop installers** run (artifacts `windows-setup` and
  `macos`) or from a `v*` release.
- **Windows** — `<version>_x64-setup.exe`, a normal installer (per-user, uninstall entry,
  shortcuts). Unsigned, so SmartScreen shows "Windows protected your PC": *More info → Run
  anyway*. WebView2 is preinstalled on Windows 10/11; the installer fetches it if missing.
- **macOS** — `<version>_<arch>.dmg`. Unsigned, so the first launch needs right-click → **Open**.
- **Linux is not built**: the webview packaging (`webkit2gtk`) was more trouble than it was
  worth for the audience, and the browser app covers Linux already.

What the shell changes and what it does not:

- The page is served from the webview's own origin, so `localStorage` (records, layouts,
  balances) works exactly as in a browser and **persists between launches**. Files are embedded
  in the binary, so the app runs offline and starts instantly.
- Printing uses the system webview's print dialog. WebView2 is Chromium-based, so output matches
  the browser; on macOS, WKWebView printing is more limited — verify with a plain-paper test
  print, and if a printer misbehaves, print from the browser version, whose output is what the
  print tests cover.
- No auto-update and no telemetry: reinstall to upgrade.
- Nothing is committed as a binary. Installers are built in CI (`.github/workflows/desktop.yml`)
  on `windows-latest` and `macos-latest`.

Building it yourself (needs [Rust](https://rustup.rs) and the platform toolchain):

```bash
npm install
npm run frontend:stage   # copy the app files into dist-web/ (Tauri embeds these)
npm run desktop:dev      # run the window from source
npm run desktop:build    # installer into src-tauri/target/release/bundle/
npm run desktop:smoke    # run the built app: storage, version badge, print DOM — exits non-zero on failure
npm run desktop:icons    # regenerate src-tauri/icons from build/icon.png
```

`src-tauri/smoke.js` is the script CI injects into the packaged app: it proves the embedded
page loaded, `localStorage` works, and the print DOM builds before an installer is published.
To cut a release with installers attached, push a tag: `git tag v1.2.0 && git push origin v1.2.0`.

## Print layout calibration

Cheque layouts vary by bank and cheque stock. Before printing on a real cheque leaf:

1. Open **Print Layout Settings (per bank)**.
2. Select the layout profile (default or a specific bank).
3. Adjust cheque page size and field positions/sizes (in inches) for Date, Payee, Amount in
   Words, Amount, and A/C Payee mark. Optional: date format and date box width (one digit
   centred per box), the line-1 indent, line-2 width and gap of the two amount-in-words lines,
   the A/C Payee crossing angle, and `**` stars around payee/words/amount.
   **Load bank preset into the form** fills the form with a built-in bank layout to start from.
4. Click **Test Print (plain paper)** to print a sample cheque with the field boxes outlined,
   hold it against a cheque leaf, and adjust until it lines up. Text that could not be shrunk
   to fit its field is highlighted on the test print so it is visible before a real leaf is used.
5. Click **Save Layout Profile**. Layouts that would print outside the leaf are reported first
   and need confirmation before they are saved.
5b. If the whole print is shifted by the same small amount, do **not** re-measure every field:
   use **Nudge all text** under the preview. Every field moves together, in the preview and on
   the printed leaf, without changing any field's own position. It is saved with the layout
   profile, so it applies to that bank's cheques and travels in backups.

Leaving a field blank means "use the built-in default" (for a bank profile, that bank's preset;
for the shared default profile, the NRB standard). Each row prints with its own bank's page
size, so cheques from different banks can be printed together. Amounts are printed with
lakh/crore commas between stars (e.g. `**12,34,567.89**`, or `12,34,567.89/-` with stars off);
long payee names shrink to fit on one line (keeping the baseline on the printed line) and
amount in words wraps onto the second "Rupees" line.

Default cheque page size is **7.5 in × 3.5 in (190.5 mm × 88.9 mm)**, per Nepal Rastra Bank
cheque standards/specifications. Default field positions are measured from printed sample
cheques of Nepali banks ([freechequewriter.com Nepal samples](https://freechequewriter.com/download/cheque-writing-printing-software-for-nepal-banks)):
the NRB-standard leaf used by Nabil, Global IME, NIC Asia, NMB, Everest, Kumari, Prabhu,
Sanima, Siddhartha, Laxmi Sunrise and most other commercial banks has 8 date boxes 0.25 in
wide starting 5.375 in from the left edge. Built-in presets cover banks whose leaves differ
(Bank of Kathmandu/Prime, Standard Chartered/ADBL, Himalayan, Rastriya Banijya and several
co-operatives) and are used automatically when the bank name matches, unless you have saved
a profile for that bank or for the default profile. Leaves vary by print batch, so always
confirm with a plain-paper test print before using real cheque leaves.

### Nudge all text

The control under the preview moves **every** printed field by the same offset, in inches
(+X to the right, +Y downwards):

- Arrow buttons move by the chosen **Step** (1/64, 1/32, 1/16 or 1/8 in, with the millimetre
  equivalent next to each). Arrow keys do the same while the panel has focus; **Shift** moves
  four steps at once.
- The **X (in)** and **Y (in)** boxes take an exact value, for example when a test print shows
  the whole block is 1.5 mm high. Values are clamped to ±2 in, and the readout shows both
  inches and millimetres.
- **0** clears the offset.
- The offset is stored on the current bank's layout profile, so each bank can have its own,
  and it is included in **Download Backup**. The **Print-only feed offset** in printer settings
  is a different thing: that one calibrates the paper feed and is deliberately not shown in
  the preview.

Because the offset is applied to one ink layer that holds all five printed elements, it cannot
drift out of step with the per-field positions, and a nudge of 0 prints byte-identical output
to a build without the feature. Validation counts the nudge, so a shift that would push text
off the leaf is warned about before printing.

### Nudge one field

When only *one* thing is off (the payee sits too far left but the date is right), do not move
the whole print:

1. Click the field in the preview. Every printed element has a click target; the selected one
   is outlined and labelled, and the **Nudge one field** row shows its exact `left`/`top` in
   inches. Picking it from the list beside the arrows does the same thing.
2. Use the **arrow keys** (or the four arrow buttons) to move that field by the **Step** above —
   1/64 in to 1/8 in — and hold **Shift** for four steps at once. `Esc` or **Clear** deselects.
3. The position is saved to the layout profile immediately and the **Left**/**Top** inputs in
   Print Layout Settings update with it, so nothing is lost if you close the tab.

The click targets exist only in the preview: they are never part of the printed document (a
test asserts the print area contains none). Field nudges add to the global **Nudge all text**
offset, so a small per-field correction survives a later paper-feed recalibration of the whole
print.

### Measuring a real cheque leaf

Open **Print Layout Settings → How to measure your cheque leaf** for a demo cheque with rulers,
labelled measurements and a millimetre converter. In short:

- Measure every value from the top-left corner of the leaf (cut edges, not the counterfoil)
  with a steel ruler in millimetres; inches = mm ÷ 25.4.
- **Left**: across to where the text should start. **Width**: free space on that line (stop
  before "or Bearer" or the amount box).
- **Top** is the top of the printed text: at font size 14, use the distance to the printed line
  − 0.15 in, or a box's middle − 0.09 in.
- Date boxes: **Left** = first box's left edge, **Box width** = width of all boxes ÷ their
  number. Leaves with 8 boxes print `DDMMYYYY`; leaves that already carry the century print
  `DDMMYY` (6 boxes, e.g. `141226` for 14 Dec 2026). The box count follows the chosen format,
  and validation flags a format whose characters cannot fit one per box.
- Amount in words: **Left** = where line 2 starts, **Line 1 indent** = line 1 start − Left,
  **Line gap** = line 2 − line 1.
- Test print on plain paper at 100% scale, margins None, and compare with a leaf against a
  window. If every field is off by the same amount, the printer feed is shifted: change every
  Left (or Top) by that amount.

## Data, backups and privacy

- Cheque records, bank balances, layout profiles and printer settings are stored only in this
  browser (`localStorage` key: `cheque-printing-software:v1`).
- No data is sent to a server by the app, and no third-party script is loaded at runtime:
  Bootstrap CSS, jsPDF, jsPDF-AutoTable and SheetJS are vendored in `vendor/` (see
  `vendor/README.md` for versions, licenses and checksums).
- **Download Backup** writes every record, balance, layout profile and printer setting to one
  JSON file. **Restore Backup** loads it back, replacing what is stored. The PDF/Excel exports
  contain records only, so they are not a substitute for a backup.
- A cheque is stamped **Printed** when it goes through the print dialog. Printing one that is
  already stamped asks for confirmation first, which catches accidental double-printing of the
  same leaf.
- If storage is blocked (private mode) or full, the app says so instead of pretending the
  record was saved. If saved data cannot be read at start-up, the raw value is copied to
  `cheque-printing-software:v1:corrupt:<timestamp>` before anything is overwritten.

## Tests

The pure logic, the persistence/recovery paths, the print geometry and the browser wiring are
covered by Node's built-in test runner. The DOM tests use jsdom.

```bash
npm install     # only needed for the jsdom-based DOM tests
npm test        # unit + DOM tests  (node --test)
npm run lint:syntax
```

Node **22.22+ or 24.15+** is required for the tests (jsdom's floor; Node 20 is end-of-life).
The app itself needs no Node at all — it is plain HTML/CSS/JS. Without `npm install` the unit
tests still run and the DOM tests are reported as skipped with a reminder to install.

`app.test.js` covers amount-to-words, balances, validation, dates (AD/BS), layout merging and
validation, print geometry, storage success/failure/corruption, backup/restore, export
sanitisation and the BS calendar table invariants. `tauri.test.js` checks the packaging setup: that every file the page loads is staged into the
binary (so an installer cannot ship a blank app), that the Tauri config matches the scripts and
icons on disk, the Windows/macOS targets, and that the smoke test can actually fail a build.
`dom.test.js` loads the real `index.html`
and exercises the form, filters, duplicate guard, printed stamp, layout reset, backup button
and both destructive actions.

The **Nudge all text**, **Nudge one field** and 6-box date behaviour are covered on both
levels: the pure offset normalisation, clamping and merge, the nudge-aware validation, the
rendered ink layer in the preview, the arrow/typed/reset/keyboard controls, the click targets
(one per drawn field, positioned from the layout), that a field move touches no other field,
that keys typed into a text input or the all-text panel never move the selected field, that a
field cannot be nudged off the leaf, that the layout table follows, that the saved offsets
survive a layout save, and that print output carries exactly what the preview shows and no
click targets.

CI runs the same commands on Node 22 and 24 for every push and pull request
(`.github/workflows/ci.yml`).

## Project structure

- `index.html` — UI markup and styles (print CSS included).
- `app.js` — application logic: pure helpers (amount/date/layout/print geometry, storage) plus
  the DOM wiring. Works as a browser script (`window.ChequeApp`) and as a Node module for tests.
- `bs-calendar.js` — Bikram Sambat calendar data and conversions (2000–2199 BS).
- `app.test.js` — unit tests for the pure logic and storage paths.
- `dom.test.js` — jsdom tests for the browser wiring.
- `src-tauri/` — the optional Tauri shell: `Cargo.toml`, `src/main.rs` (window + smoke test),
  `tauri.conf.json` (window, bundle, installers), `capabilities/`, `smoke.js`, `icons/`.
- `scripts/frontend-files.json` — the exact files embedded into the desktop app.
- `scripts/stage-frontend.mjs` — copies them to `dist-web/`; `scripts/smoke-desktop.mjs` runs
  the built app in smoke mode.
- `tauri.test.js` — guards the packaging setup (staged files, config, targets, icons, smoke).
- `build/icon.png` — source icon for `npm run desktop:icons`.
- `.github/workflows/desktop.yml` — builds the installers on Windows and macOS.
- `vendor/` — pinned copies of Bootstrap CSS, jsPDF, jsPDF-AutoTable and SheetJS, with licenses.
- `package.json` — test scripts and the single dev dependency (jsdom).
- `.github/workflows/ci.yml` — CI definition.

## Known limitations

- No backend / multi-user sync: one browser, one set of records.
- BS conversion covers **2000–2199 BS**. Years after 2090 BS come from the standard projected
  table and can differ by a day from the official gazette; the BS date picker says so. A record
  whose BS date cannot be converted is refused at print time rather than printed with an AD date.
- Cheques are marked printed when the print dialog is opened; if you cancel the dialog, the
  stamp stays (Printing again asks for confirmation).
- Print alignment depends on printer settings and cheque stock; always test first. The 90°
  rotation is plain CSS on a portrait page, so confirm the direction with a plain-paper test
  before feeding a leaf sideways.
- The preview is a screen rendering: it matches the printed geometry, but shadows/anti-aliasing
  differ from ink on paper.
- **Nudge all text** is a plain offset, so a large one can push a field off the leaf; the text
  is then clipped exactly as it would be on paper, and validation warns about it. The chosen
  step size is a working preference and is not saved with the layout.
- Browser `localStorage` can be cleared by the user/browser or by "Clear site data"; download a
  backup regularly.
- The desktop installers are unsigned (no code-signing certificate) and have no auto-update, so
  Windows SmartScreen and macOS Gatekeeper will ask for confirmation on first launch. Only
  Windows and macOS are built; Linux users should use the browser app.

## Contributing

Small repository, low ceremony: keep the pure helpers in `app.js` free of DOM access, add a
test for anything that touches money, dates, storage or print geometry, and run `npm test`
before opening a pull request.

## Author and credits

**Santosh Phuyal** — developer and maintainer.

- App, print pipeline, layout calibration and this desktop build: Santosh Phuyal.
- Feature ideas for *Nudge all text* and *Nudge one field* came from
  [nhustak/check-printer](https://github.com/nhustak/check-printer) (MIT); the implementation here
  is written for Nepali leaves and shares no code with it.
- Nepali reference material: [mis.ac/cheque_printer](https://mis.ac/cheque_printer/) and the
  cheque dimensions published by Nepal Rastra Bank.
- Bundled libraries (Bootstrap, jsPDF, jsPDF-AutoTable, SheetJS, jsdom, Tauri) keep their own
  licenses — see `vendor/licenses/`.

## License

MIT © 2026 Santosh Phuyal — see [LICENSE](LICENSE). Bundled third-party assets keep their own
licenses (`vendor/licenses/`).
