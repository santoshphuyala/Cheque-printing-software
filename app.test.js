const test = require('node:test');
const assert = require('node:assert/strict');

require('./bs-calendar.js');

const {
  numberToWords,
  MAX_AMOUNT,
  formatIndianNumber,
  formatChequeAmount,
  applyDateFormat,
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
} = require('./app.js');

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
  assert.deepEqual(getPrintSheet(undefined, cheque), { width: 8.27, height: 11.69, css: 'A4 portrait', left: 0.385, top: 0 });
  assert.equal(getPrintSheet({ paper: 'A4', align: 'left' }, cheque).left, 0);
  assert.equal(getPrintSheet({ paper: 'A4', align: 'right' }, cheque).left, 0.77);
  assert.deepEqual(getPrintSheet({ paper: 'Letter', align: 'center', offsetX: '-0.1', offsetY: 0.05 }, cheque),
    { width: 8.5, height: 11, css: 'letter portrait', left: 0.4, top: 0.05 });
  assert.deepEqual(getPrintSheet({ paper: 'cheque', align: 'right', offsetX: 0.02 }, { width: 8, height: 3.667 }),
    { width: 8, height: 3.667, css: '8in 3.667in', left: 0.02, top: 0 });
  assert.deepEqual(normalizePrinter({ paper: 'B5', align: 'middle', offsetX: 'x', offsetY: 9 }), { paper: 'A4', align: 'center', offsetX: 0, offsetY: 3 });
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
