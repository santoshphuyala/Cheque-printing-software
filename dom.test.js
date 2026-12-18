/**
 * DOM tests for the browser wiring: form submit, balances, duplicate guard, sample data,
 * layout reset, printing (including the printed stamp) and storage failures.
 *
 * jsdom loads index.html with the vendor scripts left alone (they are not fetched), then
 * bs-calendar.js and app.js are evaluated so init() runs exactly as in a browser.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

// jsdom is a dev dependency. On a fresh clone without `npm install`, report that clearly
// instead of failing the whole file with MODULE_NOT_FOUND.
let JSDOM = null;
let jsdomMissing = '';
try {
  ({ JSDOM } = require('jsdom'));
} catch (e) {
  jsdomMissing = 'jsdom is not installed — run `npm install` to enable the DOM tests';
}

// Every test in this file needs jsdom, so a missing dependency skips them with that reason.
const domTest = (name, fn) => (JSDOM ? test(name, fn) : test(name, { skip: jsdomMissing }, fn));

const ROOT = __dirname;
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const calendarSource = fs.readFileSync(path.join(ROOT, 'bs-calendar.js'), 'utf8');
const appSource = fs.readFileSync(path.join(ROOT, 'app.js'), 'utf8');
const STORAGE_KEY = 'cheque-printing-software:v1';

function fakeStorage(initial) {
  const map = new Map(Object.entries(initial || {}));
  const store = {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
    key: (index) => Array.from(map.keys())[index] ?? null,
    _map: map,
  };
  Object.defineProperty(store, 'length', { get: () => map.size });
  return store;
}

function storageWithCheques(cheques, extra) {
  return fakeStorage(Object.assign({
    [STORAGE_KEY]: JSON.stringify(Object.assign({ cheques }, extra || {})),
  }));
}

/**
 * Boots the app in a fresh window. `confirm` answers are queued so tests can assert on what
 * the user was asked; `print` is stubbed because jsdom cannot open a print dialog.
 */
function boot(options) {
  const opts = options || {};
  const dom = new JSDOM(html, {
    url: 'https://cheque.test/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  const { window } = dom;
  const confirmations = [];
  const answers = opts.confirmAnswers ? opts.confirmAnswers.slice() : [];

  window.__printCalls = 0;
  window.confirm = (message) => {
    confirmations.push(String(message));
    return answers.length ? answers.shift() : true;
  };
  window.print = () => { window.__printCalls += 1; };
  window.URL.createObjectURL = () => 'blob:stub';
  window.URL.revokeObjectURL = () => {};

  if (opts.storage) {
    Object.defineProperty(window, 'localStorage', { value: opts.storage, configurable: true });
  }

  window.eval(calendarSource);
  window.eval(appSource);
  // Evaluation after construction leaves readyState at "complete", but be explicit for jsdom versions
  // that still report "loading" so init() always runs.
  if (window.document.readyState === 'loading') {
    window.document.dispatchEvent(new window.Event('DOMContentLoaded'));
  }

  openWindows.push(dom);
  return { dom, window, doc: window.document, confirmations, app: window.ChequeApp };
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// jsdom keeps the 60s "did afterprint fire?" fallback timer alive; close every window so the
// test process can exit promptly.
const openWindows = [];
test.after(() => {
  openWindows.forEach((dom) => {
    try { dom.window.close(); } catch (e) { /* already closed */ }
  });
  openWindows.length = 0;
});

function finishPrint(window) {
  // Stand in for the browser's afterprint event so print cleanup (and its timer) runs.
  window.dispatchEvent(new window.Event('afterprint'));
}

function setValue(window, id, value) {
  const el = window.document.getElementById(id);
  assert.ok(el, 'missing element #' + id);
  el.value = value;
  el.dispatchEvent(new window.Event('input', { bubbles: true }));
  el.dispatchEvent(new window.Event('change', { bubbles: true }));
  return el;
}

function fillCheque(window, fields) {
  const data = Object.assign({
    bankNameInput: 'Nabil Bank',
    payee: 'Ram Bahadur',
    amount: '1234.50',
    date: '2026-12-14',
    chequeNo: '',
    ifsc: '',
    accountNo: '',
  }, fields || {});

  Object.keys(data).forEach((id) => {
    const el = window.document.getElementById(id);
    if (el) {
      el.value = data[id];
      el.dispatchEvent(new window.Event('input', { bubbles: true }));
    }
  });
  window.document.getElementById('chequeType').value = 'Bearer';
}

function previewNote(window) {
  const el = window.document.getElementById('chequePreviewNote');
  return el ? el.textContent : '';
}

function previewCheque(window) {
  return window.document.querySelector('#chequePreviewScaler .cheque');
}

function submit(window) {
  const form = window.document.getElementById('chequeForm');
  form.dispatchEvent(new window.Event('submit', { bubbles: true, cancelable: true }));
}

function rows(window) {
  return Array.from(window.document.querySelectorAll('#chequeTableBody tr'));
}

function rowText(window) {
  return rows(window).map((tr) => tr.textContent).join('\n');
}

function stored(window) {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  return raw ? JSON.parse(raw) : null;
}

// ---------------------------------------------------------------------------
// Start-up and adding records (items 2, 10, 16, 18)
// ---------------------------------------------------------------------------

domTest('app boots, renders an empty table and starts AD-dated', () => {
  const { window } = boot({ storage: fakeStorage() });
  assert.equal(window.document.getElementById('formTitle').textContent, 'Create Cheque');
  assert.match(rowText(window), /No cheques yet/);
  assert.equal(window.document.getElementById('dateModeAD').checked, true);
  // Select-all reflects an empty table.
  assert.equal(window.document.getElementById('selectAllCheques').checked, false);
});

domTest('adding a cheque persists it, deducts the balance and accepts a pasted amount', () => {
  const storage = fakeStorage();
  const { window, doc } = boot({ storage });

  // Opening balance for a new bank.
  fillCheque(window, { amount: '1,234.50' });
  setValue(window, 'bankBalance', '5000');
  submit(window);

  assert.match(rowText(window), /Ram Bahadur/);
  assert.match(rowText(window), /NPR 1234\.50/);

  const state = stored(window);
  assert.equal(state.cheques.length, 1);
  assert.equal(state.cheques[0].amount, '1234.50');
  assert.match(state.cheques[0].id, /^[A-Za-z0-9-]{6,40}$/);
  assert.equal(state.bankBalances['Nabil Bank'], 3765.5);
  assert.match(doc.getElementById('statusMessage').textContent, /Cheque added/);
  assert.match(doc.getElementById('statusMessage').className, /status-success/);
});

domTest('records are addressed by stable id, so editing and deleting after filtering is safe', () => {
  const storage = storageWithCheques([
    { id: 'id-first-001', bankName: 'Nabil Bank', payee: 'First Payee', amount: '100.00', date: '2026-12-14', chequeType: 'Bearer' },
    { id: 'id-second-02', bankName: 'Sanima Bank', payee: 'Second Payee', amount: '200.00', date: '2026-12-15', chequeType: 'Bearer' },
  ], { bankBalances: { 'Nabil Bank': 900, 'Sanima Bank': 800 } });
  const { window, doc } = boot({ storage });

  // Filter to the second row only, then delete it: the first record must be untouched.
  setValue(window, 'chequeFilter', 'Second');
  const visibleRows = rows(window);
  assert.equal(visibleRows.length, 1);

  const deleteButton = Array.from(visibleRows[0].querySelectorAll('button')).find((b) => b.textContent === 'Delete');
  deleteButton.click();

  const state = stored(window);
  assert.equal(state.cheques.length, 1);
  assert.equal(state.cheques[0].id, 'id-first-001');
  assert.equal(state.bankBalances['Sanima Bank'], 1000, 'deleted cheque restores its bank balance');
  assert.equal(doc.getElementById('chequeFilter').value, 'Second');
  assert.match(doc.getElementById('statusMessage').textContent, /deleted/i);
});

domTest('the filter narrows rows, keeps original numbering and reports no matches', () => {
  const storage = storageWithCheques([
    { id: 'id-first-001', bankName: 'Nabil Bank', payee: 'Alpha', amount: '100.00', date: '2026-12-14', chequeType: 'Bearer' },
    { id: 'id-second-02', bankName: 'Sanima Bank', payee: 'Beta', amount: '200.00', date: '2026-12-15', chequeType: 'Bearer' },
  ]);
  const { window } = boot({ storage });

  setValue(window, 'chequeFilter', 'sanima');
  assert.equal(rows(window).length, 1);
  assert.match(rowText(window), /Beta/);
  // Row number still reflects the position in the full list, not the filtered position.
  assert.equal(rows(window)[0].children[1].textContent, '2');

  setValue(window, 'chequeFilter', 'nothing-matches');
  assert.equal(rows(window).length, 1);
  assert.match(rowText(window), /No cheques match/);

  setValue(window, 'chequeFilter', '');
  assert.equal(rows(window).length, 2);
});

domTest('select-all ticks every visible cheque and feeds Print Selected', async () => {
  const storage = storageWithCheques([
    { id: 'id-first-001', bankName: 'Nabil Bank', payee: 'Alpha', amount: '100.00', date: '2026-12-14', chequeType: 'Bearer' },
    { id: 'id-second-02', bankName: 'Sanima Bank', payee: 'Beta', amount: '200.00', date: '2026-12-15', chequeType: 'Bearer' },
  ]);
  const { window, doc } = boot({ storage });

  const selectAll = doc.getElementById('selectAllCheques');
  selectAll.checked = true;
  selectAll.dispatchEvent(new window.Event('change'));
  const boxes = Array.from(doc.querySelectorAll('.cheque-select'));
  assert.equal(boxes.length, 2);
  assert.ok(boxes.every((b) => b.checked));

  doc.getElementById('printSelectedBtn').click();
  await wait(80);
  assert.equal(window.__printCalls, 1);
  assert.equal(doc.querySelectorAll('.cheque-page').length, 2);
  finishPrint(window);
  assert.equal(doc.querySelectorAll('.cheque-page').length, 0, 'print area cleaned up');
});

// ---------------------------------------------------------------------------
// Duplicate cheque numbers + printed stamp (item 7)
// ---------------------------------------------------------------------------

domTest('recording the same cheque number twice asks first', () => {
  const storage = storageWithCheques([
    { id: 'id-first-001', bankName: 'Nabil Bank', payee: 'Alpha', amount: '100.00', date: '2026-12-14', chequeType: 'Bearer', chequeNo: '000123' },
  ], { bankBalances: { 'Nabil Bank': 1000 } });
  const { window, confirmations } = boot({ storage });

  fillCheque(window, { chequeNo: '000123', amount: '50' });
  submit(window);

  assert.equal(confirmations.length, 1);
  assert.match(confirmations[0], /already recorded/);
  assert.match(confirmations[0], /Nabil Bank/);
  // The user confirmed, so it is stored.
  assert.equal(stored(window).cheques.length, 2);
});

domTest('declining the duplicate prompt leaves the record out entirely', () => {
  const storage = storageWithCheques([
    { id: 'id-first-001', bankName: 'Nabil Bank', payee: 'Alpha', amount: '100.00', date: '2026-12-14', chequeType: 'Bearer', chequeNo: '000123' },
  ], { bankBalances: { 'Nabil Bank': 1000 } });
  // First answer is for the duplicate prompt; decline it.
  const { window } = boot({ storage, confirmAnswers: [false] });

  fillCheque(window, { chequeNo: '000123', amount: '50' });
  submit(window);

  assert.equal(stored(window).cheques.length, 1);
  assert.equal(stored(window).bankBalances['Nabil Bank'], 1000);
});

domTest('printing marks the cheque, stamps the table and injects the @page rule', async () => {
  const storage = storageWithCheques([
    { id: 'id-first-001', bankName: 'Nabil Bank', payee: 'Alpha', amount: '100.00', date: '2026-12-14', chequeType: 'Bearer' },
  ]);
  const { window, doc } = boot({ storage });

  const printButton = Array.from(rows(window)[0].querySelectorAll('button')).find((b) => b.textContent === 'Print');
  printButton.click();
  await wait(80);

  assert.equal(window.__printCalls, 1);
  const state = stored(window);
  assert.ok(state.cheques[0].printedAt, 'printedAt is stored');
  assert.match(rowText(window), /\d{2}-\d{2}-\d{4} \d{2}:\d{2}/);

  const pageStyle = doc.getElementById('cheque-print-page-style');
  assert.ok(pageStyle, '@page rule injected for printing');
  assert.match(pageStyle.textContent, /@page \{ size: A4 portrait; margin: 0; \}/);
  assert.equal(/@page cheque-size/.test(pageStyle.textContent), false,
    'a single-sheet job must not switch to a named page: Chromium adds a blank page after one');
  assert.equal(doc.querySelectorAll('.cheque-page').length, 1);

  finishPrint(window);
  assert.equal(doc.getElementById('cheque-print-page-style'), null, 'print styles removed afterwards');
  assert.equal(doc.body.classList.contains('printing-cheques'), false);
});

domTest('printing an already-printed cheque asks before printing again', async () => {
  const storage = storageWithCheques([
    { id: 'id-first-001', bankName: 'Nabil Bank', payee: 'Alpha', amount: '100.00', date: '2026-12-14', chequeType: 'Bearer', printedAt: '2026-12-14T09:31:00' },
  ]);
  const { window, confirmations } = boot({ storage, confirmAnswers: [false] });

  const printButton = Array.from(rows(window)[0].querySelectorAll('button')).find((b) => b.textContent === 'Print');
  printButton.click();
  await wait(60);

  assert.match(confirmations[0], /already marked as printed/);
  assert.equal(window.__printCalls, 0, 'declining must not open the print dialog');
});

domTest('a BS-dated record that cannot be converted is not printed as AD', async () => {
  const storage = storageWithCheques([
    { id: 'id-first-001', bankName: 'Nabil Bank', payee: 'Alpha', amount: '100.00', date: '1800-01-01', dateMode: 'BS', chequeType: 'Bearer' },
  ]);
  const { window, doc } = boot({ storage });

  const printButton = Array.from(rows(window)[0].querySelectorAll('button')).find((b) => b.textContent === 'Print');
  printButton.click();
  await wait(60);

  assert.equal(window.__printCalls, 0);
  assert.match(doc.getElementById('statusMessage').textContent, /Cannot print/);
  assert.match(doc.getElementById('statusMessage').className, /status-error/);
});

// ---------------------------------------------------------------------------
// Storage failures and corrupted data (items 2, 3)
// ---------------------------------------------------------------------------

domTest('a failed save is reported instead of a false success', () => {
  const storage = fakeStorage();
  storage.setItem = () => { throw new Error('QuotaExceededError'); };
  const { window, doc } = boot({ storage });

  fillCheque(window, {});
  setValue(window, 'bankBalance', '5000');
  submit(window);

  const status = doc.getElementById('statusMessage');
  assert.match(status.textContent, /Not saved/);
  assert.match(status.textContent, /backup/i);
  assert.match(status.className, /status-error/);
  // The record is still usable in this session.
  assert.match(rowText(window), /Ram Bahadur/);
});

domTest('corrupted storage is reported at start-up and kept for recovery', () => {
  const storage = fakeStorage({ [STORAGE_KEY]: '{"cheques": [oops' });
  const { window, doc } = boot({ storage });

  const status = doc.getElementById('statusMessage');
  assert.match(status.textContent, /could not be read/);
  assert.match(status.className, /status-error/);
  assert.equal(storage.getItem(STORAGE_KEY), '{"cheques": [oops', 'raw data left in place');
  const backupKey = Array.from(storage._map.keys()).find((k) => k.includes(':corrupt:'));
  assert.ok(backupKey, 'a timestamped copy was written');
  assert.equal(storage.getItem(backupKey), '{"cheques": [oops');
});

// ---------------------------------------------------------------------------
// Destructive actions preserve calibrations (item 1) and reset correctly (item 8)
// ---------------------------------------------------------------------------

domTest('Load Sample Data keeps the saved layout profiles and printer settings', () => {
  const storage = storageWithCheques([
    { id: 'id-first-001', bankName: 'Nabil Bank', payee: 'Alpha', amount: '100.00', date: '2026-12-14', chequeType: 'Bearer' },
  ], {
    layouts: { 'Nabil Bank': { payee: { top: 1.42 } } },
    printer: { paper: 'Letter', align: 'left', offsetX: 0.1, offsetY: 0 },
  });
  const { window, doc } = boot({ storage });

  doc.getElementById('loadSampleBtn').click();

  const state = stored(window);
  assert.equal(state.cheques.length, 3, 'sample records replaced the old record');
  assert.deepEqual(state.layouts, { 'Nabil Bank': { payee: { top: 1.42 } } }, 'calibration kept');
  assert.deepEqual(state.printer, { paper: 'Letter', align: 'left', offsetX: 0.1, offsetY: 0, rotate: 0 });
  assert.match(doc.getElementById('statusMessage').textContent, /layout profiles kept/i);
});

domTest('Clear All Data keeps layout profiles too', () => {
  const storage = storageWithCheques([
    { id: 'id-first-001', bankName: 'Nabil Bank', payee: 'Alpha', amount: '100.00', date: '2026-12-14', chequeType: 'Bearer' },
  ], { layouts: { 'Nabil Bank': { payee: { top: 1.42 } } } });
  const { window, doc } = boot({ storage });

  doc.getElementById('clearDataBtn').click();

  const state = stored(window);
  assert.deepEqual(state.cheques, []);
  assert.deepEqual(state.bankBalances, {});
  assert.deepEqual(state.layouts, { 'Nabil Bank': { payee: { top: 1.42 } } });
});

domTest('Reset Layout Profile reloads that bank\'s preset, not the default profile', () => {
  const storage = storageWithCheques([
    { id: 'id-first-001', bankName: 'RBB', payee: 'Alpha', amount: '100.00', date: '2026-12-14', chequeType: 'Bearer' },
  ]);
  const { window, doc } = boot({ storage });

  const layoutBank = doc.getElementById('layoutBank');
  setValue(window, 'layoutBank', 'RBB');
  assert.equal(layoutBank.value, 'RBB');

  // Save a deliberately wrong value, then reset.
  setValue(window, 'layout_date_left', '1.5');
  doc.getElementById('saveLayoutBtn').click();
  assert.equal(stored(window).layouts.RBB.date.left, 1.5);

  doc.getElementById('resetLayoutBtn').click();

  const presetLeft = window.ChequeApp.findBankPreset('RBB').layout.date.left;
  assert.equal(doc.getElementById('layout_date_left').value, String(presetLeft));
  assert.equal(presetLeft, 5.385);
  assert.equal(stored(window).layouts.RBB, undefined, 'saved profile removed');

  // And the saved profile is really gone from printing too.
  assert.equal(window.ChequeApp.getLayout(stored(window).layouts, 'RBB').date.left, presetLeft);
});

domTest('blank layout fields fall back to the default after saving', () => {
  const { window, doc } = boot({ storage: fakeStorage() });

  setValue(window, 'layout_payee_width', '');
  setValue(window, 'layout_date_top', '');
  doc.getElementById('saveLayoutBtn').click();

  const app = window.ChequeApp;
  const layout = app.getLayout(stored(window).layouts, null);
  assert.equal(layout.payee.width, app.DEFAULT_LAYOUT.payee.width);
  assert.equal(layout.date.top, app.DEFAULT_LAYOUT.date.top);
});

domTest('saving a layout with date boxes but a dashed format warns and asks first', () => {
  const { window, doc, confirmations } = boot({ storage: fakeStorage(), confirmAnswers: [false] });

  setValue(window, 'layout_date_boxWidth', '0.25');
  setValue(window, 'layout_date_format', 'DD-MM-YYYY');
  doc.getElementById('saveLayoutBtn').click();

  assert.equal(confirmations.length, 1);
  assert.match(confirmations[0], /DDMMYYYY/);
  // Declined: nothing was written at all.
  assert.equal(window.localStorage.getItem(STORAGE_KEY), null);
});

domTest('Download Backup reports success without needing a network', () => {
  const storage = storageWithCheques([
    { id: 'id-first-001', bankName: 'Nabil Bank', payee: 'Alpha', amount: '100.00', date: '2026-12-14', chequeType: 'Bearer' },
  ], { layouts: { 'Nabil Bank': { payee: { top: 1.42 } } } });
  const { window, doc } = boot({ storage });

  doc.getElementById('backupBtn').click();
  assert.match(doc.getElementById('statusMessage').textContent, /Backup downloaded/);
  assert.match(doc.getElementById('statusMessage').className, /status-success/);
});

// ---------------------------------------------------------------------------
// Edit flow keeps identity and the print stamp (item 16)
// ---------------------------------------------------------------------------

domTest('editing a cheque keeps its id and printed stamp and rebalances once', () => {
  const storage = storageWithCheques([
    { id: 'id-first-001', bankName: 'Nabil Bank', payee: 'Alpha', amount: '1000.00', date: '2026-12-14', chequeType: 'Bearer', printedAt: '2026-12-14T09:31:00' },
  ], { bankBalances: { 'Nabil Bank': 9000 } });
  const { window, doc } = boot({ storage });

  const editButton = Array.from(rows(window)[0].querySelectorAll('button')).find((b) => b.textContent === 'Edit');
  editButton.click();
  assert.equal(doc.getElementById('submitBtn').textContent, 'Update Cheque');

  setValue(window, 'amount', '2500');
  submit(window);

  const state = stored(window);
  assert.equal(state.cheques.length, 1);
  assert.equal(state.cheques[0].id, 'id-first-001');
  assert.equal(state.cheques[0].amount, '2500.00');
  assert.equal(state.cheques[0].printedAt, '2026-12-14T09:31:00');
  // 9000 stored + 1000 restored - 2500 = 7500 (deducted once, not twice).
  assert.equal(state.bankBalances['Nabil Bank'], 7500);
  assert.equal(doc.getElementById('submitBtn').textContent, 'Add Cheque');
});

domTest('validation errors focus the first bad field and block the save', () => {
  const { window, doc } = boot({ storage: fakeStorage() });

  fillCheque(window, { payee: '', amount: '' });
  submit(window);

  const status = doc.getElementById('statusMessage');
  assert.match(status.textContent, /Payee name is required/);
  assert.match(status.textContent, /Amount is required/);
  assert.match(status.className, /status-error/);
  assert.equal(stored(window), null, 'nothing persisted');
  assert.equal(doc.activeElement, doc.getElementById('payee'));
});

domTest('an impossible date never reaches storage', () => {
  const { window, doc } = boot({ storage: fakeStorage() });

  // <input type="date"> already refuses 2025-02-31, leaving the field empty...
  fillCheque(window, { date: '2025-02-31' });
  assert.equal(doc.getElementById('date').value, '');
  submit(window);

  // ...and the app blocks the save rather than storing a guess.
  assert.match(doc.getElementById('statusMessage').textContent, /Date is required/);
  assert.match(doc.getElementById('statusMessage').className, /status-error/);
  assert.equal(window.localStorage.getItem(STORAGE_KEY), null);
});

domTest('sorting reorders rows but keeps record numbers and checkbox ids', () => {
  const storage = storageWithCheques([
    { id: 'id-first-001', bankName: 'Nabil Bank', payee: 'Small', amount: '10.00', date: '2026-12-14', chequeType: 'Bearer' },
    { id: 'id-second-02', bankName: 'Sanima Bank', payee: 'Large', amount: '9000.00', date: '2026-12-15', chequeType: 'Bearer' },
  ]);
  const { window, doc } = boot({ storage });

  setValue(window, 'chequeSort', 'amount-desc');
  let visible = rows(window);
  assert.match(visible[0].textContent, /Large/);
  // The row still shows its original record number and keeps its own id.
  assert.equal(visible[0].children[1].textContent, '2');
  assert.equal(visible[0].querySelector('.cheque-select').dataset.id, 'id-second-02');

  setValue(window, 'chequeSort', 'record');
  visible = rows(window);
  assert.match(visible[0].textContent, /Small/);
  assert.equal(visible[0].children[1].textContent, '1');
});

// ---------------------------------------------------------------------------
// Live preview, payee autocomplete, amount wording and rotated printing
// ---------------------------------------------------------------------------

domTest('the preview panel renders the cheque as it will print and tracks the form', () => {
  const { window, doc } = boot();
  const note = doc.getElementById('chequePreviewNote');
  assert.match(note.textContent, /Enter a payee and an amount/);
  assert.equal(previewCheque(window), null, 'nothing is previewed before there is a cheque');

  setValue(window, 'payee', 'Ram Bahadur Shrestha');
  setValue(window, 'amount', '1234.50');
  setValue(window, 'date', '2026-12-14');

  const cheque = previewCheque(window);
  assert.ok(cheque, 'a cheque element is previewed');
  const text = cheque.textContent;
  assert.match(text, /Ram Bahadur Shrestha/);
  assert.match(text, /One Thousand Two Hundred Thirty Four Rupees and 50\/100 Only/, 'words match what prints');
  assert.match(text, /1,234\.50/, 'figure uses lakh grouping');
  assert.match(text, /14122026/, 'date prints one digit per box');
  assert.match(doc.getElementById('chequePreviewMeta').textContent, /7\.5 . 3\.5 in leaf on A4 portrait/);
  assert.match(note.textContent, /Ready to print/);
});

domTest('the preview is inside the app shell, so it can never be printed', () => {
  const { doc } = boot();
  const container = doc.querySelector('.container');
  assert.ok(container, 'the app shell exists');
  assert.ok(container.contains(doc.getElementById('chequePreviewStage')),
    'preview lives inside .container, which @media print hides');
  assert.equal(container.contains(doc.getElementById('printableArea')), false,
    'the real print area must stay outside .container');
});

domTest('the preview scales down to fit a narrow card without distortion', () => {
  const { window, doc } = boot();
  const stage = doc.getElementById('chequePreviewStage');
  // jsdom has no layout, so give the stage a width as a phone-width card would report.
  Object.defineProperty(stage, 'clientWidth', { value: 400, configurable: true });

  setValue(window, 'payee', 'Ram Bahadur');
  setValue(window, 'amount', '100');

  const scaler = doc.getElementById('chequePreviewScaler');
  // 7.5in leaf = 720px at 96dpi; 400px card minus 16px padding = 384px of room.
  assert.equal(scaler.style.width, '720px');
  assert.equal(scaler.style.height, '336px');
  assert.equal(scaler.style.transform, 'scale(0.533)');
  assert.ok(scaler.classList.contains('cheque-preview-scaler'), 'the CSS class supplies transform-origin: top left');
  assert.equal(stage.style.height, '195px', 'the card is only as tall as the scaled leaf');
});

domTest('the preview follows the bank layout, the cheque type and the printer rotation', () => {
  const { window, doc } = boot();

  setValue(window, 'bankNameInput', 'Nabil Bank');
  setValue(window, 'payee', 'Sita Kumari');
  setValue(window, 'amount', '2500');
  assert.equal(previewCheque(window).querySelector('.cheque-ac-payee'), null, 'Bearer has no crossing');

  // A/c Payee adds the crossing mark, exactly as on paper.
  const typeSelect = doc.getElementById('chequeType');
  typeSelect.value = 'A/c Payee';
  typeSelect.dispatchEvent(new window.Event('change', { bubbles: true }));
  const crossing = previewCheque(window).querySelector('.cheque-ac-payee');
  assert.ok(crossing);
  assert.match(crossing.textContent, /A\/C PAYEE ONLY/);

  // Rotating for a sideways feed is reflected in the caption.
  const rotate = doc.getElementById('printerRotate');
  rotate.value = '90';
  rotate.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.match(doc.getElementById('chequePreviewMeta').textContent, /rotated 90/);
});

domTest('the preview warns when the saved layout would print off the leaf', () => {
  const storage = storageWithCheques([], {
    layouts: { __default__: { date: { left: 6.5 } } },
  });
  const { window, doc } = boot({ storage });

  setValue(window, 'payee', 'Ram Bahadur');
  setValue(window, 'amount', '100');
  const note = doc.getElementById('chequePreviewNote');
  assert.match(note.textContent, /past the 7.50 in cheque edge/);
  assert.match(note.className, /text-danger/);
});

domTest('the form shows the amount in words while typing', () => {
  const { window, doc } = boot();
  const hint = doc.getElementById('amountWordsHint');
  assert.equal(hint.textContent, '');

  setValue(window, 'amount', '1500000');
  assert.match(hint.textContent, /^In words: Fifteen Lakh Rupees and 00\/100 Only$/);

  setValue(window, 'amount', 'nonsense');
  assert.equal(hint.textContent, '', 'invalid input shows nothing rather than a wrong amount');
});

domTest('recent payees are suggested, kept across reload and cleared with the records', () => {
  const { window, doc } = boot();
  const datalist = doc.getElementById('payeeHistory');
  assert.equal(datalist.tagName, 'DATALIST');
  assert.equal(datalist.options.length, 0);
  assert.equal(doc.getElementById('payee').getAttribute('list'), 'payeeHistory');

  fillCheque(window, { payee: 'Ram Bahadur' });
  submit(window);
  fillCheque(window, { payee: 'Sita Kumari' });
  submit(window);

  assert.deepEqual(Array.from(datalist.options).map((o) => o.value), ['Sita Kumari', 'Ram Bahadur']);

  // Persisted, so the next visit still suggests them.
  const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
  assert.deepEqual(saved.recentPayees, ['Sita Kumari', 'Ram Bahadur']);

  // A restored backup brings them back too.
  const backup = JSON.stringify({ cheques: [], recentPayees: ['Gita Sharma'] });
  const restored = window.ChequeApp.importBackup(backup);
  // Spread into a Node array: the app's array comes from the jsdom realm.
  assert.deepEqual(Array.from(restored.state.recentPayees), ['Gita Sharma']);

  // Clearing records clears the customer names as well, but keeps layouts.
  doc.getElementById('clearDataBtn').click();
  assert.equal(datalist.options.length, 0);
  assert.equal(JSON.parse(window.localStorage.getItem(STORAGE_KEY)).recentPayees.length, 0);
});

domTest('the rotate setting is saved with the printer settings', () => {
  const { window, doc } = boot();
  const rotate = doc.getElementById('printerRotate');
  assert.equal(rotate.value, '0');

  rotate.value = '90';
  rotate.dispatchEvent(new window.Event('change', { bubbles: true }));

  const saved = JSON.parse(window.localStorage.getItem(STORAGE_KEY));
  assert.equal(saved.printer.rotate, 90);

  // And a reload restores it into the control.
  const again = boot({ storage: storageWithCheques([], { printer: saved.printer }) });
  assert.equal(again.doc.getElementById('printerRotate').value, '90');
});

domTest('printed pages are one per cheque, slightly shorter than the sheet, with no trailing break', async () => {
  const storage = storageWithCheques([
    { id: 'id-alpha-001', bankName: 'Nabil Bank', payee: 'Alpha', amount: '100.00', date: '2026-12-14', chequeType: 'Bearer' },
    { id: 'id-beta-0002', bankName: 'Nabil Bank', payee: 'Beta', amount: '200.00', date: '2026-12-15', chequeType: 'Bearer' },
  ]);
  const { window, doc } = boot({ storage });

  // Select both rows and print them in one job.
  doc.querySelectorAll('.cheque-select').forEach((box) => {
    box.checked = true;
    box.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  doc.getElementById('printSelectedBtn').click();
  await wait(80);

  const pages = Array.from(doc.querySelectorAll('.cheque-page'));
  assert.equal(pages.length, 2, 'one page per cheque, no extra blank page');
  assert.equal(doc.getElementById('printableArea').children.length, 2, 'nothing else is left in the print area');
  pages.forEach((page) => {
    // The box covers the ink only (a 3.5in leaf at the top of the sheet), so it fits any paper
    // the print dialog uses — that is what keeps a blank page from being appended.
    assert.equal(page.style.height, '3.5in');
    assert.equal(page.style.getPropertyValue('page'), '', 'no named page for a single-sheet job');
    assert.equal(page.style.breakAfter || '', '', 'breaks come from CSS, only between pages');
  });
  assert.equal(pages[1].nextElementSibling, null, 'the last page is the last child, so :last-child matches');

  finishPrint(window);
});

domTest('the print stylesheet only breaks between pages, never after the last one', () => {
  const printCss = html.slice(html.indexOf('@media print {'), html.indexOf('</style>'));
  assert.match(printCss, /\.cheque-page:not\(:last-child\)/, 'the break is declared positively');
  const base = printCss.slice(
    printCss.indexOf('body.printing-cheques .cheque-page {'),
    printCss.indexOf('}', printCss.indexOf('body.printing-cheques .cheque-page {'))
  );
  assert.equal(/page-break-after|break-after/.test(base), false,
    'the plain page rule must not force a break, or the last page spills a blank one');
  assert.match(printCss, /display: flow-root/, 'the print root keeps page margins from collapsing out');
});

// ---------------------------------------------------------------------------
// Nudge all text: every printed field moves together, in preview and in print
// ---------------------------------------------------------------------------

function nudgeTransform(chequeEl) {
  const ink = chequeEl && chequeEl.querySelector('.cheque-ink');
  return ink ? ink.style.transform : null;
}

function storedNudge(window) {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  if (!raw) return null;
  const layouts = (JSON.parse(raw).layouts) || {};
  const profile = layouts.__default__;
  return profile && profile.nudge ? profile.nudge : null;
}

domTest('the preview renders every field inside one ink layer so a nudge moves them together', () => {
  const { window, doc } = boot({ storage: storageWithCheques([]) });
  fillCheque(window, { bankNameInput: '', payee: 'Ram Bahadur', amount: '1234.50' });

  const chequeEl = previewCheque(window);
  assert.ok(chequeEl, 'the preview draws a cheque');
  const ink = chequeEl.querySelector('.cheque-ink');
  assert.ok(ink, 'there is an ink layer');
  // Every printed element lives in that one layer, so one transform moves all of them.
  assert.equal(ink.querySelectorAll('.cheque-field').length, 4, 'date, payee, words and amount');
  assert.equal(chequeEl.querySelector(':scope > .cheque-field'), null, 'no field escapes the ink layer');
  assert.equal(nudgeTransform(chequeEl), '', 'an unnudged cheque carries no transform at all');

  // The A/C Payee crossing is in the same layer, so it is nudged with everything else.
  setValue(window, 'chequeType', 'A/c Payee');
  const crossed = previewCheque(window);
  assert.equal(crossed.querySelectorAll('.cheque-ink > .cheque-ac-payee').length, 1,
    'the A/C Payee mark moves with the text');
});

domTest('the arrow buttons nudge every field and save the offset for the bank profile', async () => {
  const { window, doc } = boot({ storage: storageWithCheques([]) });
  fillCheque(window, { bankNameInput: '', payee: 'Ram Bahadur', amount: '1234.50' });

  setValue(window, 'nudgeStep', '0.0625');
  doc.getElementById('nudgeRight').click();
  assert.equal(nudgeTransform(previewCheque(window)), 'translate(0.0625in, 0in)', 'the preview moves right by one step');

  doc.getElementById('nudgeRight').click();
  doc.getElementById('nudgeDown').click();
  assert.equal(nudgeTransform(previewCheque(window)), 'translate(0.125in, 0.0625in)', 'steps accumulate and add up per axis');
  assert.deepEqual(storedNudge(window), { x: 0.125, y: 0.0625 }, 'the offset is saved with the layout profile');
  assert.match(doc.getElementById('nudgeRead').textContent, /X 0\.125 in, Y 0\.063 in/, 'the readout shows inches');
  assert.match(doc.getElementById('nudgeRead').textContent, /3\.2 mm/, 'and millimetres');

  // Going negative works the same way.
  doc.getElementById('nudgeUp').click();
  doc.getElementById('nudgeUp').click();
  doc.getElementById('nudgeLeft').click();
  assert.equal(nudgeTransform(previewCheque(window)), 'translate(0.0625in, -0.0625in)');

  await wait(10);
});

domTest('typed X/Y inches, the zero button and arrow keys all set the same offset', async () => {
  const { window, doc } = boot({ storage: storageWithCheques([]) });
  fillCheque(window, { bankNameInput: '', payee: 'Ram Bahadur', amount: '1234.50' });

  // Typed exact values (e.g. copied from a test print measurement).
  const nudgeX = doc.getElementById('nudgeX');
  const nudgeY = doc.getElementById('nudgeY');
  nudgeX.value = '-0.25';
  nudgeY.value = '0.5';
  nudgeY.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(nudgeTransform(previewCheque(window)), 'translate(-0.25in, 0.5in)');

  // Beyond the clamp, the value is pulled back to +/-2 in rather than printing an absurd offset.
  nudgeX.value = '40';
  nudgeX.dispatchEvent(new window.Event('change', { bubbles: true }));
  assert.equal(doc.getElementById('nudgeX').value, '2.000', 'clamped and shown back to the user');

  // The zero button clears it everywhere, including storage.
  doc.getElementById('nudgeZero').click();
  assert.equal(nudgeTransform(previewCheque(window)), '');
  assert.equal(storedNudge(window), null, 'a zero nudge leaves no stored offset');

  // Arrow keys on the panel: one step, or four with Shift.
  const panel = doc.getElementById('nudgePanel');
  setValue(window, 'nudgeStep', '0.03125');
  panel.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }));
  assert.equal(nudgeTransform(previewCheque(window)), 'translate(0in, 0.0313in)');
  panel.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowRight', shiftKey: true, bubbles: true }));
  assert.equal(nudgeTransform(previewCheque(window)), 'translate(0.125in, 0.0313in)', 'Shift moves four steps');

  // Typing in the X/Y boxes must not be hijacked by the arrow-key handler.
  const before = nudgeTransform(previewCheque(window));
  nudgeX.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }));
  assert.equal(nudgeTransform(previewCheque(window)), before, 'arrow keys inside the boxes are left alone');

  await wait(10);
});

domTest('printing uses the same nudge the preview shows, and the profile layout keeps it', async () => {
  const storage = storageWithCheques(
    [{ id: 'id-nudge-1', bankName: '', payee: 'Gamma', amount: '300.00', date: '2026-12-14', chequeType: 'Bearer' }],
    { layouts: { __default__: { nudge: { x: -0.125, y: 0.25 } } } }
  );
  const { window, doc } = boot({ storage });
  fillCheque(window, { bankNameInput: '', payee: 'Gamma', amount: '300.00' });

  // The saved nudge drives the preview straight after a reload.
  assert.equal(nudgeTransform(previewCheque(window)), 'translate(-0.125in, 0.25in)');

  doc.querySelectorAll('.cheque-select').forEach((box) => {
    box.checked = true;
    box.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  doc.getElementById('printSelectedBtn').click();
  await wait(80);

  const printed = Array.from(doc.querySelectorAll('#printableArea .cheque'));
  assert.equal(printed.length, 1);
  assert.equal(nudgeTransform(printed[0]), 'translate(-0.125in, 0.25in)',
    'the printed leaf carries exactly the offset the preview showed');
  assert.equal(printed[0].querySelectorAll('.cheque-ink > .cheque-field').length, 4,
    'all four text fields sit in the nudged layer');

  finishPrint(window);
  await wait(10);
});

domTest('saving a layout profile does not wipe a calibrated nudge', async () => {
  const storage = storageWithCheques([], { layouts: { __default__: { nudge: { x: 0.125, y: 0 } } } });
  const { window, doc } = boot({ storage });

  // Re-save the layout table (Save Layout Profile) without touching the nudge panel.
  doc.getElementById('saveLayoutBtn').click();
  await wait(10);

  assert.deepEqual(storedNudge(window), { x: 0.125, y: 0 }, 'the nudge survives a layout save');

  // And an explicit test print uses it too.
  doc.getElementById('testPrintLayoutBtn').click();
  await wait(80);
  const printed = doc.querySelector('#printableArea .cheque');
  assert.equal(inkTransformOf(printed), 'translate(0.125in, 0in)', 'a test print includes the nudge');

  finishPrint(window);
  await wait(10);
});

function inkTransformOf(chequeEl) {
  const ink = chequeEl && chequeEl.querySelector('.cheque-ink');
  return ink ? ink.style.transform : null;
}

domTest('the bank profile decides which nudge the preview and print use', async () => {
  const storage = storageWithCheques([], {
    layouts: {
      __default__: { nudge: { x: 0.0625, y: 0 } },
      'Nabil Bank': { nudge: { x: 0, y: 0.125 } },
    },
  });
  const { window } = boot({ storage });

  fillCheque(window, { bankNameInput: 'Nabil Bank', payee: 'Ram', amount: '10.00' });
  assert.equal(nudgeTransform(previewCheque(window)), 'translate(0in, 0.125in)', 'the bank profile wins');

  fillCheque(window, { bankNameInput: 'Other Bank', payee: 'Ram', amount: '10.00' });
  assert.equal(nudgeTransform(previewCheque(window)), 'translate(0.0625in, 0in)', 'unlisted banks use the default profile');
});

// ---------------------------------------------------------------------------
// Date boxes: 8 boxes, or 6 on leaves that carry the century
// ---------------------------------------------------------------------------

domTest('a 6-box date prints six digits in six boxes', async () => {
  const storage = storageWithCheques([], {
    layouts: { __default__: { date: { boxWidth: 0.25, format: 'DDMMYY', width: 1.5 } } },
  });
  const { window, doc } = boot({ storage });
  fillCheque(window, { bankNameInput: '', payee: 'Ram', amount: '10.00', date: '2026-12-14' });

  const boxes = Array.from(previewCheque(window).querySelectorAll('.cheque-date-box')).map((el) => el.textContent);
  assert.equal(boxes.length, 6, 'six pre-printed boxes get six digits');
  assert.equal(boxes.join(''), '141226', 'the century is dropped, matching the box count');

  // The 8-box default is unchanged.
  const eight = boot({ storage: storageWithCheques([], { layouts: { __default__: { date: { boxWidth: 0.25, format: 'DDMMYYYY', width: 2 } } } }) });
  fillCheque(eight.window, { bankNameInput: '', payee: 'Ram', amount: '10.00', date: '2026-12-14' });
  const eightBoxes = Array.from(previewCheque(eight.window).querySelectorAll('.cheque-date-box')).map((el) => el.textContent);
  assert.equal(eightBoxes.join(''), '14122026');

  await wait(10);
});

domTest('the header shows the app version so a user can tell which build they run', () => {
  const { doc, app } = boot({ storage: storageWithCheques([]) });
  const badge = doc.getElementById('appVersion');
  assert.ok(badge, 'there is a version badge');
  assert.equal(badge.textContent, 'v' + app.APP_VERSION);
});

// ---------------------------------------------------------------------------
// Nudge one field: click it in the preview, then arrow-key it
// ---------------------------------------------------------------------------

function hitTargets(window) {
  return Array.from(window.document.querySelectorAll('#chequePreviewScaler .cheque-hit'));
}

function hitFor(window, field) {
  return window.document.querySelector('#chequePreviewScaler .cheque-hit[data-field="' + field + '"]');
}

function pressKey(window, key, options) {
  const event = new window.KeyboardEvent('keydown', Object.assign({ key, bubbles: true, cancelable: true }, options || {}));
  (options && options.target ? options.target : window.document).dispatchEvent(event);
  return event;
}

function selectedFieldValue(window) {
  return window.document.getElementById('fieldSelect').value;
}

function storedField(window, field) {
  const raw = window.localStorage.getItem(STORAGE_KEY);
  const layouts = (raw && JSON.parse(raw).layouts) || {};
  const profile = layouts.__default__ || {};
  return profile[field] || null;
}

domTest('the preview offers one click target per printed field, positioned from the layout', () => {
  const { window } = boot({ storage: storageWithCheques([]) });
  fillCheque(window, { bankNameInput: '', payee: 'Ram Bahadur', amount: '1234.50' });

  const targets = hitTargets(window);
  assert.deepEqual(targets.map((el) => el.dataset.field), ['date', 'payee', 'amountWords', 'amount'],
    'a Bearer cheque has four targets (the A/C mark is absent)');

  // The payee target sits exactly where the payee prints, in inches.
  const payee = hitFor(window, 'payee');
  const printedPayee = previewCheque(window).querySelector('.cheque-payee');
  assert.equal(payee.style.left, printedPayee.style.left, 'the target lines up with the printed field');
  assert.equal(payee.style.top, printedPayee.style.top);
  assert.match(payee.style.width, /in$/, 'sized in inches, like everything else on the leaf');

  // The A/C Payee target appears with the crossing.
  setValue(window, 'chequeType', 'A/c Payee');
  assert.equal(hitTargets(window).length, 5);
  assert.ok(hitFor(window, 'acPayee'), 'the crossing can be nudged too');
});

domTest('clicking a field in the preview selects it and shows where it is', () => {
  const { window } = boot({ storage: storageWithCheques([]) });
  fillCheque(window, { bankNameInput: '', payee: 'Ram Bahadur', amount: '1234.50' });

  hitFor(window, 'payee').click();

  assert.equal(selectedFieldValue(window), 'payee', 'the dropdown follows the click');
  assert.match(window.document.getElementById('fieldRead').textContent, /^Payee: left [\d.-]+ in, top [\d.-]+ in$/);
  assert.equal(hitFor(window, 'payee').classList.contains('is-selected'), true);
  assert.equal(hitFor(window, 'amount').classList.contains('is-selected'), false, 'only one field is selected');

  // Picking from the dropdown works the same way, and Clear empties it.
  setValue(window, 'fieldSelect', 'amount');
  assert.equal(hitFor(window, 'amount').classList.contains('is-selected'), true);
  window.document.getElementById('fieldClear').click();
  assert.equal(selectedFieldValue(window), '', 'cleared');
  assert.equal(window.document.getElementById('fieldRead').textContent, 'No field selected.');
  assert.equal(hitTargets(window).filter((el) => el.classList.contains('is-selected')).length, 0);
});

domTest('arrow keys move only the selected field, by the chosen step, and save it', () => {
  const { window } = boot({ storage: storageWithCheques([]) });
  fillCheque(window, { bankNameInput: '', payee: 'Ram Bahadur', amount: '1234.50' });
  setValue(window, 'nudgeStep', '0.0625');
  hitFor(window, 'payee').click();

  const before = {
    payeeLeft: parseFloat(previewCheque(window).querySelector('.cheque-payee').style.left),
    amountLeft: parseFloat(previewCheque(window).querySelector('.cheque-amount').style.left),
    ink: nudgeTransform(previewCheque(window)),
  };

  // Each move re-renders the preview, so always re-query the element.
  const payeeLeft = () => parseFloat(previewCheque(window).querySelector('.cheque-payee').style.left);
  pressKey(window, 'ArrowRight');
  assert.equal(payeeLeft().toFixed(4), (before.payeeLeft + 0.0625).toFixed(4),
    'the payee moves right by one step');
  assert.equal(parseFloat(previewCheque(window).querySelector('.cheque-amount').style.left), before.amountLeft,
    'the other fields stay where they were');
  assert.equal(nudgeTransform(previewCheque(window)), before.ink, 'the global nudge is untouched');

  // Down then up, and Shift for four steps at once.
  pressKey(window, 'ArrowDown');
  pressKey(window, 'ArrowUp', { shiftKey: true });
  pressKey(window, 'ArrowRight', { shiftKey: true });
  const expectedLeft = before.payeeLeft + 0.0625 + 0.0625 * 4;
  assert.equal(payeeLeft().toFixed(4), expectedLeft.toFixed(4), 'Shift = 4 steps');
  assert.match(window.document.getElementById('fieldRead').textContent, /Payee: left /);

  const saved = storedField(window, 'payee');
  assert.equal(saved.left.toFixed(4), expectedLeft.toFixed(4), 'saved to the layout profile');
  assert.equal(typeof saved.top, 'number', 'top is saved alongside left');

  // Selecting nothing means the arrow keys do nothing at all.
  window.document.getElementById('fieldClear').click();
  const leftAfterClear = previewCheque(window).querySelector('.cheque-payee').style.left;
  pressKey(window, 'ArrowLeft');
  assert.equal(previewCheque(window).querySelector('.cheque-payee').style.left, leftAfterClear);
});

domTest('a field cannot be nudged off the leaf, and Escape clears the selection', () => {
  const { window } = boot({ storage: storageWithCheques([]) });
  fillCheque(window, { bankNameInput: '', payee: 'Ram Bahadur', amount: '1234.50' });
  setValue(window, 'nudgeStep', '0.125');
  hitFor(window, 'payee').click();

  // 0.8 in of room to the left edge: six 1/8 in steps reach it, a seventh would leave the leaf.
  for (let i = 0; i < 12; i += 1) pressKey(window, 'ArrowLeft');
  assert.equal(previewCheque(window).querySelector('.cheque-payee').style.left, '0in', 'stops at the leaf edge');

  pressKey(window, 'Escape');
  assert.equal(selectedFieldValue(window), '', 'Escape clears the selection');
});

domTest('arrow keys typed into a form field never move the selected field', () => {
  const { window, doc } = boot({ storage: storageWithCheques([]) });
  fillCheque(window, { bankNameInput: '', payee: 'Ram Bahadur', amount: '1234.50' });
  hitFor(window, 'payee').click();

  const payeeInput = doc.getElementById('payee');
  payeeInput.focus();
  assert.equal(doc.activeElement, payeeInput, 'focus is in the text input');
  const before = previewCheque(window).querySelector('.cheque-payee').style.left;
  pressKey(window, 'ArrowRight', { target: payeeInput });
  assert.equal(previewCheque(window).querySelector('.cheque-payee').style.left, before,
    'the caret keeps its arrow keys');

  // The global nudge panel keeps its own keys too, so the two never fire together.
  doc.getElementById('payee').blur();
  const panel = doc.getElementById('nudgePanel');
  panel.focus();
  const fieldBefore = previewCheque(window).querySelector('.cheque-payee').style.left;
  pressKey(window, 'ArrowRight', { target: panel });
  assert.equal(previewCheque(window).querySelector('.cheque-payee').style.left, fieldBefore,
    'field nudge does not fire while the all-text panel has focus');
  assert.equal(nudgeTransform(previewCheque(window)), 'translate(0.0625in, 0in)', 'the panel nudged all text instead');
});

domTest('a nudged field prints where the preview shows it, and the click targets never print', async () => {
  const storage = storageWithCheques([
    { id: 'id-field-1', bankName: '', payee: 'Gamma', amount: '300.00', date: '2026-12-14', chequeType: 'Bearer' },
  ]);
  const { window, doc } = boot({ storage });
  fillCheque(window, { bankNameInput: '', payee: 'Gamma', amount: '300.00' });

  setValue(window, 'nudgeStep', '0.03125');
  hitFor(window, 'payee').click();
  pressKey(window, 'ArrowUp');
  pressKey(window, 'ArrowUp');
  const previewTop = previewCheque(window).querySelector('.cheque-payee').style.top;

  doc.querySelectorAll('.cheque-select').forEach((box) => {
    box.checked = true;
    box.dispatchEvent(new window.Event('change', { bubbles: true }));
  });
  doc.getElementById('printSelectedBtn').click();
  await wait(80);

  const printed = doc.querySelector('#printableArea .cheque-payee');
  assert.equal(printed.style.top, previewTop, 'the printed payee is where the preview showed it');
  assert.equal(doc.querySelectorAll('#printableArea .cheque-hit').length, 0, 'click targets are preview-only');
  assert.equal(doc.querySelectorAll('#printableArea .cheque-hits').length, 0);

  finishPrint(window);
  await wait(10);
});

domTest('moving a field keeps the layout table in step', () => {
  const { window, doc } = boot({ storage: storageWithCheques([]) });
  fillCheque(window, { bankNameInput: '', payee: 'Ram Bahadur', amount: '1234.50' });
  setValue(window, 'nudgeStep', '0.0625');
  const leftInput = doc.getElementById('layout_payee_left');
  assert.ok(leftInput, 'the layout table has a payee left input');
  const tableBefore = leftInput.value;

  hitFor(window, 'payee').click();
  pressKey(window, 'ArrowRight');

  assert.notEqual(leftInput.value, tableBefore, 'the table shows the new position');
  assert.equal(leftInput.value, String(storedField(window, 'payee').left),
    'the table and the saved layout agree');
  assert.equal(doc.getElementById('layout_payee_top').value, String(storedField(window, 'payee').top));
});
