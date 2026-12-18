const test = require('node:test');
const assert = require('node:assert/strict');

const BS_CAL = require('./bs-calendar.js');

const {
  numberToWords,
  MAX_AMOUNT,
  formatIndianNumber,
  formatChequeAmount,
  applyDateFormat,
  dateDigitCount,
  normalizeNudge,
  APP_VERSION,
  DATE_FORMATS,
  wrapTextLines,
  fitFontSize,
  BANK_PRESETS,
  findBankPreset,
  topFromBaseline,
  withStars,
  mmToLayoutInches,
  formatAmount,
  isValidAmount,
  normalizeCheque,
  validateCheque,
  computeBalancesAfterAdd,
  computeBalancesAfterEdit,
  computeBalancesAfterDelete,
  formatDateDisplay,
  formatChequeDate,
  adIsoToBs,
  bsToAdIso,
  formatBsDate,
  sanitizeForCell,
  roundMoney,
  getLayout,
  getPageSize,
  getPrintSheet,
  normalizePrinter,
  DEFAULT_PRINTER,
  DEFAULT_LAYOUT,
  parseAmount,
  isValidDateIso,
  nowIsoDate,
  resolveChequeDate,
  formatPrintedAt,
  findDuplicateCheque,
  normalizeChequeNo,
  compareCheques,
  fitTextDetailed,
  validateLayout,
  buildPrintPlan,
  printedPageBoxHeight,
  loadState,
  saveState,
  clearState,
  parseStoredState,
  createBackup,
  importBackup,
  buildExportRows,
  stripControl,
  uniqueStrings,
  emptyState,
  serializeState,
  BACKUP_VERSION,
  MAX_PAYEE_LEN,
  LAYOUT_FIELDS,
  chequePlacement,
  pushRecentPayee,
  normalizeRecentPayees,
  describeAmount,
  RECENT_PAYEE_LIMIT,
} = require('./app.js');

// Minimal localStorage stand-in so persistence, corruption and quota paths are testable.
function fakeStorage(initial) {
  const map = new Map(Object.entries(initial || {}));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => { map.set(key, String(value)); },
    removeItem: (key) => { map.delete(key); },
    key: (index) => Array.from(map.keys())[index] ?? null,
    get length() { return map.size; },
    _map: map,
  };
}

test('numberToWords uses Indian/Nepali grouping', () => {
  assert.equal(numberToWords(0), 'Zero Rupees Only');
  assert.equal(numberToWords(0.5), 'Zero Rupees and 50/100 Only');
  assert.equal(numberToWords(1), 'One Rupee and 00/100 Only');
  assert.equal(numberToWords(12), 'Twelve Rupees and 00/100 Only');
  assert.equal(numberToWords(100), 'One Hundred Rupees and 00/100 Only');
  assert.equal(numberToWords(999), 'Nine Hundred Ninety Nine Rupees and 00/100 Only');
  assert.equal(numberToWords(1000), 'One Thousand Rupees and 00/100 Only');
  assert.equal(numberToWords(10000), 'Ten Thousand Rupees and 00/100 Only');
  assert.equal(numberToWords(100000), 'One Lakh Rupees and 00/100 Only');
  assert.equal(numberToWords(999999), 'Nine Lakh Ninety Nine Thousand Nine Hundred Ninety Nine Rupees and 00/100 Only');
  assert.equal(numberToWords(1000000), 'Ten Lakh Rupees and 00/100 Only');
  assert.equal(numberToWords(10000000), 'One Crore Rupees and 00/100 Only');
  assert.equal(
    numberToWords(12345678.9),
    'One Crore Twenty Three Lakh Forty Five Thousand Six Hundred Seventy Eight Rupees and 90/100 Only'
  );
  assert.equal(numberToWords(5000.5), 'Five Thousand Rupees and 50/100 Only');
  assert.equal(numberToWords(1.5), 'One Rupee and 50/100 Only');
});

test('numberToWords handles 1000 Crore and above', () => {
  assert.equal(numberToWords(10000000000), 'One Thousand Crore Rupees and 00/100 Only');
  assert.equal(
    numberToWords(123456789012),
    'Twelve Thousand Three Hundred Forty Five Crore Sixty Seven Lakh Eighty Nine Thousand Twelve Rupees and 00/100 Only'
  );
  assert.equal(numberToWords(1e21), '');
});

test('numberToWords rejects invalid/negative values', () => {
  assert.equal(numberToWords(-50), '');
  assert.equal(numberToWords(NaN), '');
  assert.equal(numberToWords(Infinity), '');
  assert.equal(numberToWords('not-a-number'), '');
});

test('formatAmount and isValidAmount', () => {
  assert.equal(formatAmount(10), '10.00');
  assert.equal(formatAmount('5000.5'), '5000.50');
  assert.equal(isValidAmount(0), false);
  assert.equal(isValidAmount(-1), false);
  assert.equal(isValidAmount('0.01'), true);
  assert.equal(isValidAmount('abc'), false);
  assert.equal(isValidAmount(MAX_AMOUNT), true);
  assert.equal(isValidAmount(MAX_AMOUNT + 1), false);
});

test('normalizeCheque trims and formats', () => {
  const c = normalizeCheque({ bankName: ' Nabil ', payee: ' John ', amount: '100', date: '2025-01-02', chequeType: 'Bearer', ifsc: '', accountNo: '', chequeNo: '' });
  assert.equal(c.bankName, 'Nabil');
  assert.equal(c.payee, 'John');
  assert.equal(c.amount, '100.00');
  assert.equal(c.ifsc, '');
});

test('validateCheque rejects missing/invalid fields', () => {
  const bad = validateCheque(normalizeCheque({ bankName: '', payee: '', amount: '0', date: '', chequeType: 'Bearer' }));
  assert.equal(bad.ok, false);
  assert.ok(bad.errors.some(e => e.toLowerCase().includes('bank')));
  assert.ok(bad.errors.some(e => e.toLowerCase().includes('payee')));
  assert.ok(bad.errors.some(e => e.toLowerCase().includes('amount')));
  assert.ok(bad.errors.some(e => e.toLowerCase().includes('date')));

  const good = validateCheque(normalizeCheque({ bankName: 'Nabil', payee: 'Jane', amount: '10.50', date: '2025-01-02', chequeType: 'Bearer' }));
  assert.equal(good.ok, true);
});

test('computeBalancesAfterAdd deducts once for new and existing banks', () => {
  const b1 = computeBalancesAfterAdd({}, 'Nabil', 15000, 5000.5);
  assert.equal(b1['Nabil'], 9999.5);

  const b2 = computeBalancesAfterAdd(b1, 'Nabil', 15000, 3000.25);
  assert.equal(b2['Nabil'], 6999.25);
});

test('computeBalancesAfterEdit restores old amount and deducts new amount once', () => {
  // Regression: old code double-deducted on edit.
  const starting = { 'Nabil Bank': 10000 }; // 15000 opening minus original 5000
  const oldCheque = { bankName: 'Nabil Bank', amount: '5000.00' };
  const newCheque = { bankName: 'Nabil Bank', amount: '3000.00' };
  const next = computeBalancesAfterEdit(starting, oldCheque, newCheque);
  assert.equal(next['Nabil Bank'], 12000);
});

test('computeBalancesAfterEdit handles bank change', () => {
  const starting = { 'Nabil Bank': 10000, 'Sanima Bank': 8000 };
  const oldCheque = { bankName: 'Nabil Bank', amount: '5000.00' };
  const newCheque = { bankName: 'Sanima Bank', amount: '2000.00' };
  const next = computeBalancesAfterEdit(starting, oldCheque, newCheque);
  assert.equal(next['Nabil Bank'], 15000);
  assert.equal(next['Sanima Bank'], 6000);
});

test('computeBalancesAfterDelete restores amount', () => {
  const starting = { 'Nabil Bank': 10000 };
  const cheque = { bankName: 'Nabil Bank', amount: '5000.00' };
  const next = computeBalancesAfterDelete(starting, cheque);
  assert.equal(next['Nabil Bank'], 15000);
});

test('formatDateDisplay formats ISO dates for cheque display', () => {
  assert.equal(formatDateDisplay('2025-04-08'), '08-04-2025');
  assert.equal(formatDateDisplay(''), '');
  assert.equal(formatDateDisplay('not-a-date'), 'not-a-date');
});

test('sanitizeForCell prevents spreadsheet formula injection', () => {
  assert.equal(sanitizeForCell('=SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(sanitizeForCell('+cmd'), "'+cmd");
  assert.equal(sanitizeForCell('-1+1'), "'-1+1");
  assert.equal(sanitizeForCell('@foo'), "'@foo");
  assert.equal(sanitizeForCell('Normal Name'), 'Normal Name');
  assert.equal(sanitizeForCell(123), '123');
});

test('roundMoney rounds to 2 decimals', () => {
  assert.equal(roundMoney(1.005), 1.01);
  assert.equal(roundMoney('5000.50'), 5000.5);
  assert.equal(roundMoney(10.075), 10.08);
  assert.equal(roundMoney(1.255), 1.26);
  assert.equal(roundMoney(-1.005), -1.01);
  assert.equal(formatAmount(10.075), '10.08');
  assert.equal(numberToWords(10.075), 'Ten Rupees and 08/100 Only');
  assert.equal(Number.isNaN(roundMoney('x')), true);
});

test('getPageSize returns default cheque size and respects per-bank overrides', () => {
  // NRB standard: 7.5in x 3.5in (190.5mm x 88.9mm)
  assert.deepEqual(getPageSize({}, null), { width: 7.5, height: 3.5 });
  assert.deepEqual(getPageSize({ __default__: { page: { width: 8.0, height: 3.25 } } }, null), { width: 8.0, height: 3.25 });
  assert.deepEqual(getPageSize({ 'Nabil Bank': { page: { width: 7.8, height: 3.2 } } }, 'Nabil Bank'), { width: 7.8, height: 3.2 });
  // invalid values fall back to NRB defaults
  assert.deepEqual(getPageSize({ 'Nabil Bank': { page: { width: 0, height: -1 } } }, 'Nabil Bank'), { width: 7.5, height: 3.5 });
});

test('getLayout preserves default page size and merges field overrides', () => {
  const layout = getLayout({ __default__: { date: { top: 1.1 }, page: { width: 8.0, height: 3.4 } } }, null);
  assert.equal(layout.date.top, 1.1);
  assert.equal(layout.date.left, DEFAULT_LAYOUT.date.left);
  assert.equal(layout.date.right, DEFAULT_LAYOUT.date.right);
  assert.deepEqual(layout.page, { width: 8.0, height: 3.4 });
});

test('adIsoToBs converts known AD dates to BS', () => {
  assert.deepEqual(adIsoToBs('1943-04-14'), { y: 2000, m: 1, d: 1 });
  assert.deepEqual(adIsoToBs('2024-04-13'), { y: 2081, m: 1, d: 1 });
  assert.deepEqual(adIsoToBs('2026-12-14'), { y: 2083, m: 8, d: 28 });
  assert.equal(adIsoToBs('1900-01-01'), null);
  assert.equal(adIsoToBs('not-a-date'), null);
});

test('bsToAdIso converts BS dates to AD ISO and round-trips', () => {
  assert.equal(bsToAdIso(2000, 1, 1), '1943-04-14');
  assert.equal(bsToAdIso(2081, 1, 1), '2024-04-13');
  assert.equal(bsToAdIso(2083, 8, 28), '2026-12-14');
  // round trip
  const bs = adIsoToBs('2025-05-15');
  assert.ok(bs);
  assert.equal(bsToAdIso(bs.y, bs.m, bs.d), '2025-05-15');
  // invalid
  assert.equal(bsToAdIso(2081, 13, 1), null);
  assert.equal(bsToAdIso(2081, 1, 32), null);
});

test('formatBsDate and formatChequeDate respect AD/BS mode', () => {
  assert.equal(formatBsDate({ y: 2083, m: 8, d: 28 }), '28-08-2083');
  assert.equal(formatChequeDate('2026-12-14', 'AD'), '14-12-2026');
  assert.equal(formatChequeDate('2026-12-14', 'BS'), '28-08-2083');
  // fallback to AD display when BS conversion unavailable
  assert.equal(formatChequeDate('1800-01-01', 'BS'), '01-01-1800');
});

test('normalizeCheque includes dateMode with AD default', () => {
  const a = normalizeCheque({ bankName: 'Nabil', payee: 'Ram', amount: '100', date: '2026-12-14', chequeType: 'Bearer' });
  assert.equal(a.dateMode, 'AD');
  const b = normalizeCheque({ bankName: 'Nabil', payee: 'Ram', amount: '100', date: '2026-12-14', dateMode: 'BS', chequeType: 'Bearer' });
  assert.equal(b.dateMode, 'BS');
  const c = normalizeCheque({ bankName: 'Nabil', payee: 'Ram', amount: '100', date: '2026-12-14', dateMode: 'INVALID', chequeType: 'Bearer' });
  assert.equal(c.dateMode, 'AD');
});

test('formatIndianNumber and formatChequeAmount use lakh/crore grouping', () => {
  assert.equal(formatIndianNumber(500), '500.00');
  assert.equal(formatIndianNumber(1234.5), '1,234.50');
  assert.equal(formatIndianNumber(1234567.89), '12,34,567.89');
  assert.equal(formatIndianNumber(87654321.05), '8,76,54,321.05');
  assert.equal(formatIndianNumber(-123456), '-1,23,456.00');
  assert.equal(formatChequeAmount(1234567.89), '12,34,567.89/-');
  assert.equal(formatChequeAmount('abc'), '');
});

test('applyDateFormat supports separators and date boxes', () => {
  assert.equal(applyDateFormat('14-12-2026', 'DD-MM-YYYY'), '14-12-2026');
  assert.equal(applyDateFormat('14-12-2026', 'DD/MM/YYYY'), '14/12/2026');
  assert.equal(applyDateFormat('14-12-2026', 'DDMMYYYY'), '14122026');
  assert.equal(applyDateFormat('not-a-date', 'DDMMYYYY'), 'not-a-date');
});

test('wrapTextLines and fitFontSize keep text inside the field', () => {
  // monospace-like measure: 0.6em per character
  const measureAt = (px) => (s) => s.length * px * 0.6;
  const text = 'Twelve Lakh Thirty Four Thousand Five Hundred Sixty Seven Rupees and 89/100 Only';
  const lines = wrapTextLines(text, 300, 400, measureAt(13));
  assert.ok(lines.length >= 2);
  assert.equal(lines.join(' '), text);
  assert.ok(lines.every((l, i) => measureAt(13)(l) <= (i === 0 ? 300 : 400)));

  assert.equal(fitFontSize('Short', { startPx: 14, widthPx: 500, measureAt }), 14);
  const long = 'Ram Bahadur Shrestha Construction and Suppliers Private Limited';
  const size = fitFontSize(long, { startPx: 14, widthPx: 400, measureAt });
  assert.ok(size < 14 && measureAt(size)(long) <= 400);
  assert.equal(fitFontSize('x'.repeat(500), { startPx: 14, widthPx: 100, measureAt }), 8);
  const wordsSize = fitFontSize(text, { startPx: 13, widthPx: 300, maxLines: 2, measureAt });
  assert.ok(wrapTextLines(text, 300, 300, measureAt(wordsSize)).length <= 2);
});

test('default layout keeps payee, words and amount boxes apart and on the page', () => {
  const l = DEFAULT_LAYOUT;
  const payeeBottom = l.payee.top + (l.payee.fontSize * 1.2) / 96;
  assert.ok(l.amount.top >= payeeBottom);
  assert.ok(l.amountWords.left + l.amountWords.width <= l.amount.left);
  assert.ok(l.amount.left + l.amount.width <= l.page.width);
  assert.ok(l.date.left + l.date.boxWidth * 8 <= l.page.width);
});

test('presets: every built-in layout keeps fields inside the leaf', () => {
  BANK_PRESETS.forEach((p) => {
    const l = p.layout;
    ['date', 'payee', 'amountWords', 'amount'].forEach((f) => {
      assert.ok(l[f].left >= 0 && l[f].left + l[f].width <= l.page.width + 1e-9, p.id + ' ' + f);
      assert.ok(l[f].top > 0 && l[f].top < l.page.height, p.id + ' ' + f);
    });
    // The amount box sits beside whichever "Rupees" line shares its row.
    const w = l.amountWords;
    const onLine1 = Math.abs(l.amount.top - w.top) < 0.05;
    const rowRight = onLine1 ? w.left + w.width : w.left + w.line2Width;
    assert.ok(rowRight <= l.amount.left + 1e-9, p.id + ' words/amount overlap');
  });
});

test('findBankPreset matches bank names loosely and getLayout respects saved profiles', () => {
  assert.equal(findBankPreset('Bank of Kathmandu Lumbini Ltd.').id, 'bok-prime');
  assert.equal(findBankPreset('PRIME COMMERCIAL BANK').id, 'bok-prime');
  assert.equal(findBankPreset('Rastriya Banijya Bank').id, 'rbb');
  assert.equal(findBankPreset('RBB').id, 'rbb');
  assert.equal(findBankPreset('National Co-operative Bank').id, 'national-coop');
  assert.equal(findBankPreset('Nabil Bank'), null);
  assert.equal(findBankPreset('Robbery Bank'), null);
  assert.equal(findBankPreset('Tewa Multipurpose Co-Operative').id, 'tewa');
  assert.equal(findBankPreset('Om Manab Shanti Saving').id, 'om-manab');
  assert.equal(findBankPreset('ADBL').id, 'scb-adbl');

  const bok = findBankPreset('Bank of Kathmandu').layout;
  assert.deepEqual(getLayout({}, 'Bank of Kathmandu').amountWords, bok.amountWords);
  assert.deepEqual(getLayout({}, 'Nabil Bank').amountWords, DEFAULT_LAYOUT.amountWords);
  // A saved default profile wins over presets so existing calibrations don't change.
  const saved = { __default__: { payee: { top: 2 } } };
  assert.equal(getLayout(saved, 'Bank of Kathmandu').payee.top, 2);
  assert.equal(getLayout(saved, 'Bank of Kathmandu').amountWords.left, DEFAULT_LAYOUT.amountWords.left);
});

test('stars and baseline helpers', () => {
  assert.equal(withStars('Roy Ang'), '**Roy Ang**');
  assert.equal(withStars(''), '');
  assert.equal(formatChequeAmount(12345678, true), '**1,23,45,678.00**');
  assert.equal(topFromBaseline(0.97, 14), 0.84);
});

test('getPrintSheet places the cheque where the leaf is fed', () => {
  const cheque = { width: 7.5, height: 3.5 };
  assert.deepEqual(normalizePrinter(undefined), DEFAULT_PRINTER);
  assert.deepEqual(getPrintSheet(undefined, cheque), { width: 8.27, height: 11.69, css: 'A4 portrait', left: 0.385, top: 0, rotate: 0 });
  assert.equal(getPrintSheet({ paper: 'A4', align: 'left' }, cheque).left, 0);
  assert.equal(getPrintSheet({ paper: 'A4', align: 'right' }, cheque).left, 0.77);
  assert.deepEqual(getPrintSheet({ paper: 'Letter', align: 'center', offsetX: '-0.1', offsetY: 0.05 }, cheque),
    { width: 8.5, height: 11, css: 'letter portrait', left: 0.4, top: 0.05, rotate: 0 });
  assert.deepEqual(getPrintSheet({ paper: 'cheque', align: 'right', offsetX: 0.02 }, { width: 8, height: 3.667 }),
    { width: 8, height: 3.667, css: '8in 3.667in', left: 0.02, top: 0, rotate: 0 });
  assert.deepEqual(normalizePrinter({ paper: 'B5', align: 'middle', offsetX: 'x', offsetY: 9 }), { paper: 'A4', align: 'center', offsetX: 0, offsetY: 3, rotate: 0 });
});

test('mmToLayoutInches converts ruler readings to layout values', () => {
  assert.deepEqual(mmToLayoutInches(25.4), { inches: 1, topForLine: 0.85, topForBoxMiddle: 0.91 });
  assert.deepEqual(mmToLayoutInches('190.5'), { inches: 7.5, topForLine: 7.35, topForBoxMiddle: 7.41 });
  assert.equal(mmToLayoutInches(2).topForLine, 0);
  assert.equal(mmToLayoutInches(6.223).inches, 0.245);
  assert.equal(mmToLayoutInches(''), null);
  assert.equal(mmToLayoutInches(-1), null);
  assert.equal(mmToLayoutInches('abc'), null);
});

// ---------------------------------------------------------------------------
// Amount/date parsing and validation (items 5, 21)
// ---------------------------------------------------------------------------

test('parseAmount accepts pasted values and rejects garbage', () => {
  assert.equal(parseAmount('1,234.50'), 1234.5);
  assert.equal(parseAmount('NPR 5,000'), 5000);
  assert.equal(parseAmount('rs. 1 000'), 1000);
  assert.equal(parseAmount(' 250.5 '), 250.5);
  assert.equal(parseAmount(12), 12);
  assert.equal(parseAmount(0), 0);
  assert.ok(Number.isNaN(parseAmount('')));
  assert.ok(Number.isNaN(parseAmount('abc')));
  assert.ok(Number.isNaN(parseAmount('-')));
  assert.ok(Number.isNaN(parseAmount(null)));
});

test('normalizeCheque keeps ids/print stamps and parses formatted amounts', () => {
  const withCommas = normalizeCheque({ bankName: 'Nabil', payee: 'Ram', amount: '1,234.50', date: '2026-12-14', chequeType: 'Bearer' });
  assert.equal(withCommas.amount, '1234.50');
  assert.equal(withCommas.printedAt, '');
  assert.match(withCommas.id, /^[A-Za-z0-9-]{6,40}$/);

  const kept = normalizeCheque({ id: 'abc-123456', printedAt: '2026-12-14T09:31:00', bankName: 'Nabil', payee: 'Ram', amount: '10', date: '2026-12-14' });
  assert.equal(kept.id, 'abc-123456');
  assert.equal(kept.printedAt, '2026-12-14T09:31:00');

  // A bad/legacy id is replaced so edits and prints can key off it.
  assert.notEqual(normalizeCheque({ id: 'x' }).id, 'x');
});

test('isValidDateIso rejects impossible and out-of-range dates', () => {
  assert.equal(isValidDateIso('2026-12-14'), true);
  assert.equal(isValidDateIso('2024-02-29'), true);
  assert.equal(isValidDateIso('2025-02-29'), false);
  assert.equal(isValidDateIso('2025-02-31'), false);
  assert.equal(isValidDateIso('2025-13-01'), false);
  assert.equal(isValidDateIso('hello'), false);
  assert.equal(isValidDateIso('1899-12-31'), false);
  assert.equal(isValidDateIso('14-12-2026'), false);
  assert.equal(isValidDateIso(''), false);
  assert.equal(isValidDateIso(null), false);
});

test('nowIsoDate uses the local calendar day', () => {
  const d = new Date(2026, 11, 14, 23, 30, 0);
  assert.equal(nowIsoDate(d), '2026-12-14');
});

test('validateCheque rejects impossible dates, over-long text and bad cheque numbers', () => {
  const base = { bankName: 'Nabil', payee: 'Ram', amount: '10.00', date: '2026-12-14', chequeType: 'Bearer' };
  const impossible = validateCheque(normalizeCheque(Object.assign({}, base, { date: '2025-02-31' })));
  assert.equal(impossible.ok, false);
  assert.ok(impossible.errors.some((e) => e.includes('calendar date')));

  const garbageDate = validateCheque(normalizeCheque(Object.assign({}, base, { date: 'hello' })));
  assert.equal(garbageDate.ok, false);

  const longPayee = validateCheque(normalizeCheque(Object.assign({}, base, { payee: 'x'.repeat(MAX_PAYEE_LEN + 1) })));
  assert.equal(longPayee.ok, false);
  assert.ok(longPayee.errors.some((e) => e.includes('Payee name')));

  const badNo = validateCheque(normalizeCheque(Object.assign({}, base, { chequeNo: '0001/2 3' })));
  assert.equal(badNo.ok, false);

  const unparseable = validateCheque(
    normalizeCheque(Object.assign({}, base, { amount: 'twelve' })),
    { rawAmount: 'twelve' }
  );
  assert.equal(unparseable.ok, false);
  assert.ok(unparseable.errors.some((e) => e.includes('commas are allowed')));
  // An untouched, empty amount field says "required" instead of talking about formatting.
  const missing = validateCheque(normalizeCheque(Object.assign({}, base, { amount: '' })), { rawAmount: '' });
  assert.ok(missing.errors.some((e) => e.includes('Amount is required')));

  // Pasted "1,234.50" is valid, not silently dropped.
  const pasted = validateCheque(normalizeCheque(Object.assign({}, base, { amount: '1,234.50' })));
  assert.equal(pasted.ok, true);
});

test('resolveChequeDate flags BS dates it cannot convert instead of printing AD', () => {
  const ok = resolveChequeDate('2026-12-14', 'BS');
  assert.deepEqual({ display: ok.display, mode: ok.printedMode, ok: ok.ok }, { display: '28-08-2083', mode: 'BS', ok: true });

  const failed = resolveChequeDate('1800-01-01', 'BS');
  assert.equal(failed.ok, false);
  assert.equal(failed.printedMode, 'AD');
  assert.ok(failed.reason.includes('2000-2199'));

  // AD records always resolve.
  assert.equal(resolveChequeDate('2026-12-14', 'AD').ok, true);
});

test('formatPrintedAt renders a readable stamp or nothing', () => {
  assert.equal(formatPrintedAt(''), '');
  assert.equal(formatPrintedAt('not-a-date'), '');
  assert.equal(formatPrintedAt(undefined), '');
  assert.equal(formatPrintedAt('2026-12-14T09:31:00'), '14-12-2026 09:31');
});

// ---------------------------------------------------------------------------
// Duplicate cheque numbers (item 7)
// ---------------------------------------------------------------------------

test('findDuplicateCheque matches bank + cheque number, ignoring case and spaces', () => {
  const cheques = [{ id: 'a1', bankName: 'Nabil Bank', chequeNo: '000123' }];
  assert.equal(findDuplicateCheque(cheques, { bankName: 'Nabil Bank', chequeNo: '000 123' }).id, 'a1');
  assert.equal(findDuplicateCheque(cheques, { bankName: 'nabil bank', chequeNo: '000123' }).id, 'a1');
  assert.equal(findDuplicateCheque(cheques, { bankName: 'Sanima Bank', chequeNo: '000123' }), null);
  assert.equal(findDuplicateCheque(cheques, { bankName: 'Nabil Bank', chequeNo: '000124' }), null);
  // Editing the same record must not flag itself.
  assert.equal(findDuplicateCheque(cheques, { bankName: 'Nabil Bank', chequeNo: '000123' }, 'a1'), null);
  // Blank cheque numbers never count as duplicates.
  assert.equal(findDuplicateCheque(cheques, { bankName: 'Nabil Bank', chequeNo: '' }), null);
  assert.equal(normalizeChequeNo(" '000 123 "), '000123');
});

// ---------------------------------------------------------------------------
// Font fitting + overflow reporting (item 4)
// ---------------------------------------------------------------------------

test('fitTextDetailed reports text that cannot be shrunk enough to fit', () => {
  const measureAt = (px) => (s) => s.length * px * 0.6;
  assert.deepEqual(fitTextDetailed('Short name', { startPx: 14, widthPx: 500, measureAt }), { size: 14, fits: true });

  const overflow = fitTextDetailed('x'.repeat(200), { startPx: 14, widthPx: 100, measureAt });
  assert.equal(overflow.size, 8);
  assert.equal(overflow.fits, false);

  // Two-line amount-in-words that still needs three lines at the minimum size.
  const wordsOverflow = fitTextDetailed('word '.repeat(80), { startPx: 14, widthPx: 150, maxLines: 2, measureAt });
  assert.equal(wordsOverflow.fits, false);
});

// ---------------------------------------------------------------------------
// Layout merge + validation (items 6, 12)
// ---------------------------------------------------------------------------

test('blank layout fields inherit the default instead of erasing it', () => {
  const saved = { __default__: { date: { top: null }, payee: { width: null, top: 2 } } };
  const layout = getLayout(saved, null);
  assert.equal(layout.date.top, DEFAULT_LAYOUT.date.top);
  assert.equal(layout.payee.width, DEFAULT_LAYOUT.payee.width);
  assert.equal(layout.payee.top, 2);
});

test('blank layout fields on a bank profile inherit the bank preset', () => {
  const presetTop = findBankPreset('Rastriya Banijya Bank').layout.payee.top;
  const layout = getLayout({ RBB: { payee: { top: null } } }, 'RBB');
  assert.equal(layout.payee.top, presetTop);
});

test('validateLayout accepts the defaults and warns about unusable layouts', () => {
  assert.deepEqual(validateLayout(DEFAULT_LAYOUT, DEFAULT_PRINTER), { ok: true, warnings: [] });

  const boxFormat = JSON.parse(JSON.stringify(DEFAULT_LAYOUT));
  boxFormat.date.format = 'DD-MM-YYYY';
  const boxCheck = validateLayout(boxFormat, DEFAULT_PRINTER);
  assert.equal(boxCheck.ok, false);
  assert.ok(boxCheck.warnings.some((w) => w.includes('DDMMYYYY')));

  const offPage = JSON.parse(JSON.stringify(DEFAULT_LAYOUT));
  offPage.payee.left = 6;
  offPage.payee.width = 5;
  const offCheck = validateLayout(offPage, DEFAULT_PRINTER);
  assert.ok(offCheck.warnings.some((w) => w.includes('past the')));

  const zeroWidth = JSON.parse(JSON.stringify(DEFAULT_LAYOUT));
  zeroWidth.amount.width = 0;
  assert.ok(validateLayout(zeroWidth, DEFAULT_PRINTER).warnings.some((w) => w.includes('Width must be greater than 0')));

  // Leaf wider than the paper it prints on would be clipped.
  const wideLeaf = JSON.parse(JSON.stringify(DEFAULT_LAYOUT));
  wideLeaf.page = { width: 8.5, height: 3.5 };
  const wideCheck = validateLayout(wideLeaf, { paper: 'A4', align: 'center' });
  assert.ok(wideCheck.warnings.some((w) => w.includes('wider than A4')));
  // Choosing cheque-sized paper removes that warning.
  assert.deepEqual(validateLayout(wideLeaf, { paper: 'cheque' }).warnings.filter((w) => w.includes('wider than')), []);

  assert.equal(validateLayout(null).ok, false);
});

test('validateLayout checks every documented field', () => {
  assert.deepEqual(LAYOUT_FIELDS, ['date', 'payee', 'amountWords', 'amount', 'acPayee']);
  LAYOUT_FIELDS.forEach((field) => {
    const broken = JSON.parse(JSON.stringify(DEFAULT_LAYOUT));
    broken[field].left = -1;
    assert.ok(validateLayout(broken, DEFAULT_PRINTER).warnings.some((w) => w.includes('Left must not be negative')), field);
  });
});

// ---------------------------------------------------------------------------
// Print geometry (item 14)
// ---------------------------------------------------------------------------

test('buildPrintPlan maps each cheque to a sheet, position and named @page', () => {
  const cheque = normalizeCheque({ bankName: 'Nabil', payee: 'Ram', amount: '10', date: '2026-12-14' });
  const plan = buildPrintPlan([
    { cheque, layout: DEFAULT_LAYOUT, pageSize: { width: 7.5, height: 3.5 } },
    { cheque, layout: DEFAULT_LAYOUT, pageSize: { width: 8, height: 3.5 } },
    { cheque, layout: DEFAULT_LAYOUT, pageSize: { width: 7.5, height: 3.5 } },
  ], { paper: 'A4', align: 'center' });

  assert.equal(plan.pages.length, 3);
  // All three print on the same physical sheet: no named pages are needed, which is what
  // keeps Chromium from appending a blank page at the end of a named-page run.
  assert.equal(plan.pages[0].pageName, null);
  assert.equal(plan.pages[1].pageName, null);
  assert.equal(plan.namedSheets, false);
  assert.deepEqual(plan.pageRules, []);
  assert.equal(plan.fallbackCss, 'A4 portrait');

  // 7.5in leaf centred on 8.27in A4, and an 8in leaf sits further left.
  assert.deepEqual(plan.pages[0].chequeRect, { left: 0.385, top: 0, width: 7.5, height: 3.5 });
  assert.equal(plan.pages[1].chequeRect.left, 0.135);
  assert.equal(plan.pages[0].layoutCheck.ok, true);
  assert.equal(plan.pages[0].dateCheck.ok, true);

  // With cheque-sized paper each leaf size becomes its own @page rule.
  const customSheets = buildPrintPlan([
    { cheque, layout: DEFAULT_LAYOUT, pageSize: { width: 7.5, height: 3.5 } },
    { cheque, layout: DEFAULT_LAYOUT, pageSize: { width: 8, height: 3.5 } },
    { cheque, layout: DEFAULT_LAYOUT, pageSize: { width: 7.5, height: 3.5 } },
  ], { paper: 'cheque', align: 'center' });
  assert.equal(customSheets.namedSheets, true, 'only a genuinely mixed job names its pages');
  assert.deepEqual(customSheets.pages.map((p) => p.pageName), ['cheque-size-0', 'cheque-size-1', 'cheque-size-0']);
  assert.equal(customSheets.pageRules.length, 2);
  assert.ok(customSheets.pageRules[0].includes('size: 7.5in 3.5in'));
  assert.deepEqual(customSheets.pages[0].chequeRect, { left: 0, top: 0, width: 7.5, height: 3.5 });
});

test('buildPrintPlan carries date and layout problems through to the caller', () => {
  const bsCheque = normalizeCheque({ bankName: 'Nabil', payee: 'Ram', amount: '10', date: '1800-01-01', dateMode: 'BS' });
  const brokenLayout = JSON.parse(JSON.stringify(DEFAULT_LAYOUT));
  brokenLayout.payee.width = 99;
  const plan = buildPrintPlan([{ cheque: bsCheque, layout: brokenLayout, pageSize: { width: 7.5, height: 3.5 } }], DEFAULT_PRINTER);

  assert.equal(plan.pages[0].dateCheck.ok, false);
  assert.equal(plan.pages[0].layoutCheck.ok, false);
  assert.ok(plan.pages[0].layoutCheck.warnings.length > 0);
});

test('buildPrintPlan ignores incomplete items', () => {
  assert.deepEqual(buildPrintPlan([null, {}, { cheque: {} }], DEFAULT_PRINTER).pages, []);
  assert.equal(buildPrintPlan(undefined, DEFAULT_PRINTER).pageRules.length, 0);
});

// ---------------------------------------------------------------------------
// Storage: success, failure, corruption (items 2, 3)
// ---------------------------------------------------------------------------

test('saveState then loadState round-trips records, balances, layouts and printer', () => {
  const store = fakeStorage();
  const state = emptyState();
  state.cheques = [normalizeCheque({ bankName: 'Nabil', payee: 'Ram', amount: '1234.50', date: '2026-12-14', chequeNo: '000123' })];
  state.bankBalances = { Nabil: 3765.5 };
  state.layouts = { Nabil: { payee: { top: 1.5 } } };
  state.printer = { paper: 'Letter', align: 'left', offsetX: 0.1, offsetY: -0.05 };

  assert.deepEqual(saveState(state, store), { ok: true });
  const loaded = loadState(store);
  assert.equal(loaded.status.ok, true);
  assert.equal(loaded.state.cheques.length, 1);
  assert.equal(loaded.state.cheques[0].id, state.cheques[0].id, 'ids survive a reload');
  assert.equal(loaded.state.cheques[0].amount, '1234.50');
  assert.equal(loaded.state.bankBalances.Nabil, 3765.5);
  assert.deepEqual(loaded.state.layouts, { Nabil: { payee: { top: 1.5 } } });
  assert.deepEqual(loaded.state.printer, { paper: 'Letter', align: 'left', offsetX: 0.1, offsetY: -0.05, rotate: 0 });
  assert.equal(JSON.parse(store.getItem('cheque-printing-software:v1')).version, BACKUP_VERSION);
});

test('loadState reports an empty store without an error', () => {
  const loaded = loadState(fakeStorage());
  assert.equal(loaded.state, null);
  assert.deepEqual(loaded.status, { ok: true, empty: true });
});

test('loadState keeps unreadable data and reports corruption instead of discarding it', () => {
  const store = fakeStorage({ 'cheque-printing-software:v1': '{"cheques": [oops' });
  const loaded = loadState(store);
  assert.equal(loaded.state, null);
  assert.equal(loaded.status.ok, false);
  assert.equal(loaded.status.reason, 'corrupt');
  assert.match(loaded.status.message, /could not be read/);
  // The original key is left alone and a timestamped copy is kept.
  assert.equal(store.getItem('cheque-printing-software:v1'), '{"cheques": [oops');
  assert.ok(loaded.status.backupKey);
  assert.equal(store.getItem(loaded.status.backupKey), '{"cheques": [oops');
});

test('loadState treats non-object JSON as corrupt', () => {
  ['[1,2,3]', '42', '"text"', 'null'].forEach((raw) => {
    const loaded = loadState(fakeStorage({ 'cheque-printing-software:v1': raw }));
    assert.equal(loaded.status.reason, 'corrupt', raw);
  });
});

test('loadState survives storage that throws or is missing', () => {
  const throwing = {
    getItem: () => { throw new Error('blocked'); },
    setItem: () => {},
    removeItem: () => {},
  };
  assert.equal(loadState(throwing).status.reason, 'unavailable');
  assert.equal(loadState(null).state, null);
  // Explicit null storage also reports unavailable rather than pretending to have data.
  assert.equal(loadState(null).status.ok, false);
});

test('saveState reports quota/blocked failures instead of swallowing them', () => {
  const full = {
    getItem: () => null,
    setItem: () => { throw new Error('QuotaExceededError'); },
    removeItem: () => {},
  };
  const result = saveState(emptyState(), full);
  assert.equal(result.ok, false);
  assert.equal(result.reason, 'quota');
  assert.match(result.message, /could not save/);

  const missing = saveState(emptyState(), null);
  assert.equal(missing.ok, false);
  assert.equal(missing.reason, 'unavailable');
});

test('clearState removes the stored record only', () => {
  const store = fakeStorage({ 'cheque-printing-software:v1': '{"cheques":[]}', other: 'keep' });
  clearState(store);
  assert.equal(store.getItem('cheque-printing-software:v1'), null);
  assert.equal(store.getItem('other'), 'keep');
});

test('parseStoredState rejects junk payloads', () => {
  assert.ok(parseStoredState('').error);
  assert.ok(parseStoredState('nope').error);
  assert.ok(parseStoredState('[1,2]').error);
  assert.deepEqual(parseStoredState('{"cheques":[]}').state.cheques, []);
});

test('serializeState always writes a versioned, normalized payload', () => {
  const payload = serializeState({ cheques: undefined, bankBalances: undefined, printer: { paper: 'nope' } });
  assert.equal(payload.version, BACKUP_VERSION);
  assert.deepEqual(payload.cheques, []);
  assert.deepEqual(payload.bankBalances, {});
  assert.deepEqual(payload.printer, DEFAULT_PRINTER);
});

// ---------------------------------------------------------------------------
// Backup / restore (item 13)
// ---------------------------------------------------------------------------

test('createBackup and importBackup round-trip the whole state', () => {
  const state = emptyState();
  state.cheques = [normalizeCheque({ bankName: 'Nabil', payee: 'Ram', amount: '500', date: '2026-12-14' })];
  state.bankBalances = { Nabil: 9500 };
  state.layouts = { Nabil: { date: { top: 0.5 } } };
  state.printer = { paper: 'cheque', align: 'center', offsetX: 0, offsetY: 0 };

  const json = createBackup(state, '2026-12-14T00:00:00.000Z');
  const parsed = JSON.parse(json);
  assert.equal(parsed.app, 'cheque-printing-software');
  assert.equal(parsed.exportedAt, '2026-12-14T00:00:00.000Z');

  const imported = importBackup(json);
  assert.equal(imported.ok, true);
  assert.equal(imported.state.cheques.length, 1);
  assert.equal(imported.state.cheques[0].id, state.cheques[0].id);
  assert.deepEqual(imported.state.layouts, state.layouts);
  assert.deepEqual(imported.state.bankBalances, state.bankBalances);
  assert.deepEqual(imported.state.printer, normalizePrinter(state.printer));
});

test('importBackup explains why a file is rejected', () => {
  assert.equal(importBackup('').ok, false);
  assert.match(importBackup('not json').errors[0], /valid JSON/);
  assert.match(importBackup('[]').errors[0], /does not contain/);
  assert.match(importBackup('{"bankBalances":{}}').errors[0], /no "cheques"/);

  const badRecord = JSON.stringify({ cheques: [{ bankName: '', payee: '', amount: '0', date: '2025-02-31' }] });
  const result = importBackup(badRecord);
  assert.equal(result.ok, false);
  assert.match(result.errors[0], /^Record 1:/);
});

test('importBackup accepts records written before ids existed', () => {
  const legacy = JSON.stringify({ cheques: [{ bankName: 'Nabil', payee: 'Ram', amount: '100', date: '2026-12-14' }] });
  const result = importBackup(legacy);
  assert.equal(result.ok, true);
  assert.match(result.state.cheques[0].id, /^[A-Za-z0-9-]{6,40}$/);
});

// ---------------------------------------------------------------------------
// Export sanitization (item 19)
// ---------------------------------------------------------------------------

test('sanitizeForCell blocks formulas hidden behind whitespace or control characters', () => {
  assert.equal(sanitizeForCell(' =SUM(A1:A2)'), "'=SUM(A1:A2)");
  assert.equal(sanitizeForCell('\t=cmd'), "'=cmd");
  assert.equal(sanitizeForCell('NPR 100'), 'NPR 100');
  assert.equal(sanitizeForCell('  spaced name  '), 'spaced name');
  assert.equal(stripControl('a\u0000b\u001fc'), 'a b c');
  assert.equal(uniqueStrings(['a', 'b', 'a', '', null, 'b']).join(','), 'a,b');
});

test('buildExportRows includes the printed stamp and readable fields', () => {
  const rows = buildExportRows([
    normalizeCheque({ bankName: 'Nabil', payee: 'Ram', amount: '1234.5', date: '2026-12-14', printedAt: '2026-12-14T09:31:00', chequeNo: '000123' }),
  ]);
  assert.equal(rows.length, 1);
  assert.equal(rows[0]['Amount (NPR)'], '1234.50');
  assert.equal(rows[0]['Amount in Words'], numberToWords('1234.50'));
  assert.equal(rows[0].Printed, '14-12-2026 09:31');
  assert.equal(rows[0]['Cheque No'], '000123');
  assert.deepEqual(buildExportRows([]), []);
});

// ---------------------------------------------------------------------------
// BS calendar data integrity (item 20)
// ---------------------------------------------------------------------------

test('BS calendar table is internally consistent', () => {
  const years = Object.keys(BS_CAL.BS_CAL_L).map(Number);
  assert.equal(years.length, 200);
  assert.equal(Math.min(...years), 2000);
  assert.equal(Math.max(...years), 2199);
  assert.equal(BS_CAL.BS_CAL_VERIFIED_THROUGH, 2090);

  years.forEach((y) => {
    const months = BS_CAL.BS_CAL_L[y];
    assert.equal(months.length, 12, 'year ' + y);
    months.forEach((days, index) => {
      assert.ok(days >= 29 && days <= 32, 'year ' + y + ' month ' + (index + 1) + ' = ' + days);
    });
    const total = months.reduce((a, b) => a + b, 0);
    assert.ok(total === 365 || total === 366, 'year ' + y + ' totals ' + total);
  });
});

test('BS calendar conversions stay monotonic and cover the documented range', () => {
  let previous = -Infinity;
  for (let y = 2000; y <= 2199; y++) {
    const ts = BS_CAL.bsCal2ad(y, 1, 1);
    assert.ok(ts > previous, 'year ' + y + ' must start after ' + (y - 1));
    previous = ts;
    // Every year start round-trips back to Baisakh 1.
    assert.deepEqual(BS_CAL.ad2bsCal(ts), { y, m: 1, d: 1 });
  }
  // Out-of-range and invalid month/day inputs are rejected, not silently wrapped.
  assert.equal(BS_CAL.bsCal2ad(1999, 1, 1), null);
  assert.equal(BS_CAL.bsCal2ad(2200, 1, 1), null);
  assert.equal(BS_CAL.bsCal2ad(2081, 1, 32), null);
  assert.equal(BS_CAL.ad2bsCal(Date.UTC(1900, 0, 1)), null);
  assert.equal(BS_CAL.ad2bsCal(Date.UTC(2300, 0, 1)), null);
});

// ---------------------------------------------------------------------------
// Display sorting keeps records (and their numbers) intact (item 18)
// ---------------------------------------------------------------------------

test('compareCheques sorts for display without touching the records', () => {
  const a = normalizeCheque({ bankName: 'Sanima Bank', payee: 'Beta', amount: '200', date: '2026-12-15' });
  const b = normalizeCheque({ bankName: 'Nabil Bank', payee: 'Alpha', amount: '1000.50', date: '2026-12-14' });

  assert.deepEqual([a, b].sort((x, y) => compareCheques(x, y, 'amount-desc')).map((c) => c.payee), ['Alpha', 'Beta']);
  assert.deepEqual([a, b].sort((x, y) => compareCheques(x, y, 'amount-asc')).map((c) => c.payee), ['Beta', 'Alpha']);
  assert.deepEqual([a, b].sort((x, y) => compareCheques(x, y, 'date-desc')).map((c) => c.payee), ['Beta', 'Alpha']);
  assert.deepEqual([a, b].sort((x, y) => compareCheques(x, y, 'date-asc')).map((c) => c.payee), ['Alpha', 'Beta']);
  assert.deepEqual([a, b].sort((x, y) => compareCheques(x, y, 'bank')).map((c) => c.payee), ['Alpha', 'Beta']);
  // Unknown mode is a no-op, which keeps the record order stable.
  assert.equal(compareCheques(a, b, undefined), 0);
  assert.equal(compareCheques(a, b, 'record'), 0);
});

// ---------------------------------------------------------------------------
// Payee history (autocomplete), amount wording and rotated printing
// ---------------------------------------------------------------------------

test('pushRecentPayee keeps newest first, de-duplicates and caps the list', () => {
  let list = [];
  list = pushRecentPayee(list, 'Ram Bahadur', 3);
  list = pushRecentPayee(list, 'Sita Kumari', 3);
  assert.deepEqual(list, ['Sita Kumari', 'Ram Bahadur']);

  // A repeat moves to the front instead of duplicating, and matches regardless of case.
  list = pushRecentPayee(list, 'ram bahadur', 3);
  assert.deepEqual(list, ['ram bahadur', 'Sita Kumari']);

  assert.equal(pushRecentPayee(list, 'Third', 3).length, 3);
  assert.deepEqual(pushRecentPayee(['A', 'B', 'C'], 'D', 3), ['D', 'A', 'B'], 'cap drops the oldest');
  assert.deepEqual(pushRecentPayee(['A'], '   ', 3), ['A'], 'blank names are ignored');
  assert.deepEqual(pushRecentPayee(undefined, 'X'), ['X'], 'missing list starts a new one');
  assert.equal(pushRecentPayee([], 'X').length, 1);
  assert.ok(RECENT_PAYEE_LIMIT >= 10);
});

test('normalizeRecentPayees cleans stored autocomplete data', () => {
  assert.deepEqual(normalizeRecentPayees('nope'), []);
  assert.deepEqual(normalizeRecentPayees([null, '', '  ', 42]), ['42'], 'numbers become strings, blanks drop');
  assert.deepEqual(normalizeRecentPayees(['Ram', 'ram', 'RAM', 'Sita']), ['Ram', 'Sita']);
  assert.equal(normalizeRecentPayees(new Array(80).fill('X')).length, 1, 'duplicates collapse before the cap');
  assert.equal(normalizeRecentPayees(Array.from({ length: 80 }, (_, i) => 'P' + i)).length, RECENT_PAYEE_LIMIT);
});

test('recent payees survive save, reload and backup', () => {
  const state = emptyState();
  state.recentPayees = pushRecentPayee([], 'Ram Bahadur');
  state.recentPayees = pushRecentPayee(state.recentPayees, 'Sita Kumari');

  const payload = serializeState(state);
  assert.deepEqual(payload.recentPayees, ['Sita Kumari', 'Ram Bahadur']);

  const store = fakeStorage();
  saveState(state, store);
  assert.deepEqual(loadState(store).state.recentPayees, ['Sita Kumari', 'Ram Bahadur']);

  const restored = importBackup(createBackup(state, '2026-12-14T00:00:00.000Z'));
  assert.equal(restored.ok, true);
  assert.deepEqual(restored.state.recentPayees, ['Sita Kumari', 'Ram Bahadur']);

  // A backup written before this feature existed simply has no payee list.
  const legacy = importBackup(JSON.stringify({ cheques: [] }));
  assert.deepEqual(legacy.state.recentPayees, []);
});

test('describeAmount shows the figure and the words that will print', () => {
  assert.equal(describeAmount('1234.50'), 'NPR 1,234.50 \u2014 One Thousand Two Hundred Thirty Four Rupees and 50/100 Only');
  assert.equal(describeAmount('1500000'), 'NPR 15,00,000.00 \u2014 Fifteen Lakh Rupees and 00/100 Only');
  assert.equal(describeAmount(''), '');
  assert.equal(describeAmount('abc'), '');
  assert.equal(describeAmount('0'), '', 'zero cannot be printed on a cheque');
});

test('a rotated leaf is placed sideways on the sheet', () => {
  const leaf = { width: 7.5, height: 3.5 };

  assert.equal(normalizePrinter({ rotate: 90 }).rotate, 90);
  assert.equal(normalizePrinter({ rotate: 45 }).rotate, 0, 'only 0 and 90 are supported');
  assert.equal(normalizePrinter(undefined).rotate, 0);

  // Upright: leaf lies across the sheet, centred.
  const upright = getPrintSheet({ paper: 'A4', align: 'center' }, leaf);
  assert.deepEqual(upright, { width: 8.27, height: 11.69, css: 'A4 portrait', left: 0.385, top: 0, rotate: 0 });
  assert.deepEqual(chequePlacement(leaf, upright), { position: 'absolute', left: '0.385in', top: '0in', transform: null, transformOrigin: null });

  // Rotated: the footprint is the swapped leaf (3.5 wide, 7.5 tall).
  const turned = getPrintSheet({ paper: 'A4', align: 'center', rotate: 90 }, leaf);
  assert.equal(turned.width, 8.27);
  assert.equal(turned.css, 'A4 portrait', 'the sheet stays A4 portrait; only the drawing turns');
  assert.equal(turned.left, 2.385);
  assert.deepEqual(chequePlacement(leaf, turned), {
    position: 'absolute',
    left: '0in',
    top: '0in',
    // 2.385 (left) + 3.5 (leaf height) = 5.885, so the rotated corner lands on the leaf area.
    transform: 'translate(5.885in, 0in) rotate(90deg)',
    transformOrigin: '0 0',
  });

  // Cheque-size paper follows the footprint, so the page itself becomes portrait.
  assert.deepEqual(getPrintSheet({ paper: 'cheque', rotate: 90 }, leaf),
    { width: 3.5, height: 7.5, css: '3.5in 7.5in', left: 0, top: 0, rotate: 90 });
});

test('validation measures the rotated footprint', () => {
  const layout = JSON.parse(JSON.stringify(DEFAULT_LAYOUT));
  layout.page = { width: 8.5, height: 3.5 }; // an 8.5in leaf does not fit A4 upright

  const upright = validateLayout(layout, { paper: 'A4' });
  assert.equal(upright.ok, false);
  assert.match(upright.warnings.join(' '), /wider than A4/);

  const rotated = validateLayout(layout, { paper: 'A4', rotate: 90 });
  assert.equal(rotated.ok, true, 'turned sideways the same leaf fits an A4 page');

  // A leaf taller than the sheet's width cannot be rescued by rotation.
  const tooBig = JSON.parse(JSON.stringify(DEFAULT_LAYOUT));
  tooBig.page = { width: 3.5, height: 9 };
  const warning = validateLayout(tooBig, { paper: 'A4', rotate: 90 }).warnings.join(' ');
  assert.match(warning, /wider than A4/);
  assert.match(warning, /90 degree rotation/);
});

test('buildPrintPlan carries the placement for rotated pages', () => {
  const cheque = normalizeCheque({ bankName: 'Nabil', payee: 'Ram', amount: '100', date: '2026-12-14' });
  const layout = JSON.parse(JSON.stringify(DEFAULT_LAYOUT));
  const plan = buildPrintPlan([{ cheque, layout, pageSize: { width: 7.5, height: 3.5 } }],
    { paper: 'A4', align: 'center', rotate: 90 });
  assert.equal(plan.pages.length, 1);
  assert.equal(plan.pages[0].sheet.rotate, 90);
  assert.match(plan.pages[0].placement.transform, /rotate\(90deg\)$/);
  assert.deepEqual(plan.pageRules, [], 'one sheet size needs no named page');
  assert.equal(plan.fallbackCss, 'A4 portrait');

  const upright = buildPrintPlan([{ cheque, layout, pageSize: { width: 7.5, height: 3.5 } }], { paper: 'A4' });
  assert.equal(upright.pages[0].placement.transform, null);
  assert.equal(upright.pages[0].placement.left, '0.385in');
});

test('a single-sheet print job never uses named pages or a trailing break', () => {
  const cheque = normalizeCheque({ bankName: 'Nabil', payee: 'Ram', amount: '10', date: '2026-12-14' });
  const items = [1, 2, 3].map(() => ({ cheque, layout: DEFAULT_LAYOUT, pageSize: { width: 7.5, height: 3.5 } }));

  const a4 = buildPrintPlan(items, { paper: 'A4' });
  assert.equal(a4.namedSheets, false);
  assert.deepEqual(a4.pages.map((p) => p.pageName), [null, null, null]);
  assert.deepEqual(a4.pageRules, [], 'no named @page rules to switch between');
  assert.equal(a4.fallbackCss, 'A4 portrait');

  // Letter and cheque-size paper are exactly as tall as the page box, so they are the cases
  // where a page-height box can overflow by a rounding hair.
  const letter = buildPrintPlan(items, { paper: 'Letter' });
  assert.equal(letter.namedSheets, false);
  assert.equal(letter.pages[0].sheet.height, 11);

  const chequePaper = buildPrintPlan(items, { paper: 'cheque' });
  assert.equal(chequePaper.pages[0].sheet.height, 3.5);
  assert.equal(chequePaper.namedSheets, false);
  assert.equal(chequePaper.pageRules.length, 0);

  // Mixed leaf sizes on cheque-size paper still need one @page per size.
  const mixed = buildPrintPlan([
    { cheque, layout: DEFAULT_LAYOUT, pageSize: { width: 7.5, height: 3.5 } },
    { cheque, layout: DEFAULT_LAYOUT, pageSize: { width: 8, height: 3.5 } },
  ], { paper: 'cheque' });
  assert.equal(mixed.namedSheets, true);
  assert.equal(mixed.pageRules.length, 2);
});

test('the printed page box is sized to the ink so no paper size can spill a page', () => {
  const cheque = normalizeCheque({ bankName: 'Nabil', payee: 'Ram', amount: '10', date: '2026-12-14' });
  const leaf = { width: 7.5, height: 3.5 };

  const a4 = buildPrintPlan([{ cheque, layout: DEFAULT_LAYOUT, pageSize: leaf }], { paper: 'A4' });
  assert.equal(a4.pages[0].sheet.height, 11.69, 'the sheet is still A4');
  assert.equal(printedPageBoxHeight(a4.pages[0]), 3.5, 'but the page box only covers the leaf');

  // A leaf pushed down the sheet needs a taller box, still far shorter than the paper.
  const shifted = buildPrintPlan([{ cheque, layout: DEFAULT_LAYOUT, pageSize: leaf }], { paper: 'A4', offsetY: 2 });
  assert.equal(printedPageBoxHeight(shifted.pages[0]), 5.5);

  // Rotated: the leaf's 7.5in width becomes its vertical extent.
  const turned = buildPrintPlan([{ cheque, layout: DEFAULT_LAYOUT, pageSize: leaf }], { paper: 'A4', rotate: 90 });
  assert.equal(printedPageBoxHeight(turned.pages[0]), 7.5);
  const wideTurned = buildPrintPlan([{ cheque, layout: DEFAULT_LAYOUT, pageSize: { width: 8, height: 3.5 } }], { paper: 'A4', rotate: 90 });
  assert.equal(printedPageBoxHeight(wideTurned.pages[0]), 8);

  // Cheque-size paper: the page is the leaf, so stay a hair under it.
  const custom = buildPrintPlan([{ cheque, layout: DEFAULT_LAYOUT, pageSize: leaf }], { paper: 'cheque' });
  assert.equal(printedPageBoxHeight(custom.pages[0]), 3.49);

  // A leaf that runs off the sheet is capped at the sheet, never beyond it.
  const tooTall = buildPrintPlan([{ cheque, layout: DEFAULT_LAYOUT, pageSize: { width: 7.5, height: 12 } }], { paper: 'A4' });
  assert.equal(printedPageBoxHeight(tooTall.pages[0]), 11.68);
});

// ---------------------------------------------------------------------------
// Nudge all text (global offset for every printed field)
// ---------------------------------------------------------------------------

test('a global nudge defaults to zero and is clamped to a sane range', () => {
  const { DEFAULT_LAYOUT, BANK_PRESETS } = require('./app.js');

  assert.deepEqual(normalizeNudge(undefined), { x: 0, y: 0 });
  assert.deepEqual(normalizeNudge({}), { x: 0, y: 0 });
  assert.deepEqual(normalizeNudge({ x: '0.125', y: -0.0625 }), { x: 0.125, y: -0.0625 });
  assert.deepEqual(normalizeNudge({ x: NaN, y: 'abc' }), { x: 0, y: 0 });
  assert.deepEqual(normalizeNudge({ x: 99, y: -99 }), { x: 2, y: -2 }, 'clamped to +/-2 in');
  assert.deepEqual(normalizeNudge({ x: 0.123456789 }), { x: 0.1235, y: 0 }, 'rounded to 1/10000 in');

  // Every presets-free layout starts unnudged, so a nudge is always an explicit choice.
  assert.deepEqual(DEFAULT_LAYOUT.nudge, { x: 0, y: 0 });
  BANK_PRESETS.forEach((preset) => {
    assert.deepEqual(preset.layout.nudge, { x: 0, y: 0 }, preset.name + ' starts unnudged');
  });
});

test('a saved nudge is merged over the bank preset without disturbing field positions', () => {
  const { getLayout, DEFAULT_LAYOUT } = require('./app.js');

  const unnudged = getLayout({}, 'Nabil Bank');
  assert.deepEqual(unnudged.nudge, { x: 0, y: 0 });

  // Only x saved: y must inherit 0 rather than go missing.
  const partial = getLayout({ __default__: { nudge: { x: 0.1 } } }, '');
  assert.deepEqual(partial.nudge, { x: 0.1, y: 0 });

  const nudged = getLayout({ __default__: { nudge: { x: -0.25, y: 0.125 } } }, 'Nabil Bank');
  assert.deepEqual(nudged.nudge, { x: -0.25, y: 0.125 });

  // Nothing else moves: the nudge is a separate key, not baked into the field coordinates.
  const base = getLayout({}, 'Nabil Bank');
  ['date', 'payee', 'amountWords', 'amount', 'acPayee'].forEach((field) => {
    assert.deepEqual(nudged[field], base[field], field + ' keeps its calibrated position');
  });
});

test('the app reports a version so a user can tell which build they are running', () => {
  assert.match(APP_VERSION, /^\d{4}\.\d{2}\.\d{2}$/);
});

// ---------------------------------------------------------------------------
// Date boxes: some Nepali leaves have 6 boxes, not 8
// ---------------------------------------------------------------------------

test('date formats cover 6-box leaves as well as 8-box leaves', () => {
  assert.equal(dateDigitCount('DDMMYYYY'), 8);
  assert.equal(dateDigitCount('DDMMYY'), 6);
  assert.equal(dateDigitCount('DD-MM-YYYY'), 8);
  assert.equal(dateDigitCount('DD/MM/YY'), 6);
  assert.equal(dateDigitCount(undefined), 8, 'an unknown format falls back to 8 boxes');

  assert.equal(applyDateFormat('17-12-2026', 'DDMMYY'), '171226', 'the century is dropped for 6 boxes');
  assert.equal(applyDateFormat('17-12-2026', 'DD-MM-YY'), '17-12-26');
  assert.equal(applyDateFormat('17-12-2026', 'DD/MM/YY'), '17/12/26');
  assert.equal(applyDateFormat('17-12-2026', 'DDMMYYYY'), '17122026');
  assert.equal(applyDateFormat('17-12-2026', 'DD-MM-YYYY'), '17-12-2026', 'the default format is unchanged');

  DATE_FORMATS.forEach((format) => {
    const printed = applyDateFormat('17-12-2026', format);
    assert.equal(printed.length, dateDigitCount(format) + (format.length - dateDigitCount(format)),
      format + ' prints the expected number of characters');
  });
});

test('layout validation counts the boxes the chosen date format actually uses', () => {
  const { validateLayout, DEFAULT_LAYOUT, DEFAULT_PRINTER } = require('./app.js');
  const clone = () => JSON.parse(JSON.stringify(DEFAULT_LAYOUT));

  // 6 boxes of 0.25 in starting at 6.4 in: 1.5 in of boxes on a 7.5 in leaf fits.
  const six = clone();
  six.date.format = 'DDMMYY';
  six.date.boxWidth = 0.25;
  six.date.left = 5.9; // 5.9 + 6 x 0.25 = 7.4 in, inside a 7.5 in leaf
  assert.equal(validateLayout(six, DEFAULT_PRINTER).ok, true, '6 boxes fit');

  // The same geometry with 8 boxes (2 in) would run past the edge - proof the count is used.
  const eight = clone();
  eight.date.format = 'DDMMYYYY';
  eight.date.boxWidth = 0.25;
  eight.date.left = 5.9; // 5.9 + 8 x 0.25 = 7.9 in, past the 7.5 in edge
  const eightCheck = validateLayout(eight, DEFAULT_PRINTER);
  assert.equal(eightCheck.ok, false);
  assert.match(eightCheck.warnings.join(' '), /8 × 0\.250 in/);

  // A format with separators cannot fill one character per box.
  const spaced = clone();
  spaced.date.format = 'DD/MM/YY';
  spaced.date.boxWidth = 0.25;
  const spacedCheck = validateLayout(spaced, DEFAULT_PRINTER);
  assert.equal(spacedCheck.ok, false);
  assert.match(spacedCheck.warnings.join(' '), /plain digits/);
});

test('layout validation accounts for the nudge, so a clipped field is warned about', () => {
  const { validateLayout, DEFAULT_LAYOUT, DEFAULT_PRINTER } = require('./app.js');
  const clone = () => JSON.parse(JSON.stringify(DEFAULT_LAYOUT));

  // Un-nudged: the default layout is clean.
  assert.equal(validateLayout(clone(), DEFAULT_PRINTER).ok, true);

  // The same layout nudged 0.5 in to the left pushes the amount in words off the leaf.
  const leftOff = clone();
  leftOff.amountWords.left = 0.2;
  leftOff.nudge = { x: -0.5, y: 0 };
  const leftCheck = validateLayout(leftOff, DEFAULT_PRINTER);
  assert.equal(leftCheck.ok, false);
  assert.match(leftCheck.warnings.join(' '), /off the left side of the cheque/);
  assert.match(leftCheck.warnings.join(' '), /nudge/, 'the warning explains the nudge is the cause');

  // Pushed down past the bottom edge (positive Y is downwards, as in CSS), also called out.
  // The nudge is clamped to 2 in, so the field starts low enough to be pushed off the 3.5 in leaf.
  const pushedDown = clone();
  pushedDown.amountWords.top = 2;
  pushedDown.nudge = { x: 0, y: 2 };
  const downCheck = validateLayout(pushedDown, DEFAULT_PRINTER);
  assert.equal(downCheck.ok, false);
  assert.match(downCheck.warnings.join(' '), /below the bottom of the cheque/);

  // A nudge that keeps everything on the leaf stays quiet.
  const gentle = clone();
  gentle.nudge = { x: 0.06, y: -0.06 };
  assert.equal(validateLayout(gentle, DEFAULT_PRINTER).ok, true);
});
