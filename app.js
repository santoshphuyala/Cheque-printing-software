/**
 * Cheque Printer - core logic + UI wiring.
 * Works as a browser script (window.ChequeApp) and as a Node module (for tests).
 */
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) {
    module.exports = api;
  }
  root.ChequeApp = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  // ---------------------------
  // Pure helpers (testable)
  // ---------------------------

  // Shown in the header and the About dialog so a user can tell which build they are running.
  const APP_VERSION = '2026.12.18';

  const MAX_AMOUNT = 999999999999.99;

  function roundMoney(value) {
    const n = Number(value);
    if (!Number.isFinite(n)) return NaN;
    const abs = Math.abs(n);
    if (abs >= 1e15) return n;
    // Shift via exponent notation to avoid binary float errors (e.g. 10.075 * 100 = 1007.4999...).
    const rounded = Number(Math.round(Number(abs + 'e2')) + 'e-2');
    return n < 0 ? -rounded : rounded;
  }

  function formatAmount(value) {
    const n = roundMoney(value);
    if (!Number.isFinite(n)) return '';
    return n.toFixed(2);
  }

  /**
   * Parse what people actually type or paste: "1,234.50", "NPR 5000", "Rs. 1,000", " 250.5 ".
   * Returns NaN (not 0) for anything that is not a number after cleanup, so callers can tell
   * "missing" from "malformed".
   */
  function parseAmount(value) {
    if (typeof value === 'number') return value;
    let s = String(value == null ? '' : value).trim();
    if (!s) return NaN;
    s = s.replace(/^(?:npr|rs|inr|रु)\.?\s*/i, '');
    s = s.replace(/[\s,_]/g, '');
    if (s === '' || s === '-' || s === '.' || s === '-.') return NaN;
    return Number(s);
  }

  // Strict YYYY-MM-DD that also exists on the calendar (rejects 2025-02-31).
  function isValidDateIso(value) {
    if (typeof value !== 'string') return false;
    const m = value.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return false;
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (y < 1900 || y > 2199 || mo < 1 || mo > 12 || d < 1 || d > 31) return false;
    const dt = new Date(Date.UTC(y, mo - 1, d));
    return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
  }

  // ISO date for the browser's local "today" (not UTC, so a Kathmandu evening is not yesterday).
  function nowIsoDate(date) {
    const d = date || new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  function generateId() {
    try {
      if (typeof crypto !== 'undefined' && crypto && typeof crypto.randomUUID === 'function') {
        return crypto.randomUUID();
      }
    } catch (e) { /* ignore */ }
    return 'c' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10);
  }

  function normalizeId(value) {
    const s = String(value == null ? '' : value).trim();
    return /^[A-Za-z0-9-]{6,40}$/.test(s) ? s : generateId();
  }

  function formatIndianNumber(value) {
    const fixed = formatAmount(value);
    if (!fixed) return '';
    const negative = fixed.charAt(0) === '-';
    const parts = (negative ? fixed.slice(1) : fixed).split('.');
    let intPart = parts[0];
    if (intPart.length > 3) {
      const last3 = intPart.slice(-3);
      const rest = intPart.slice(0, -3).replace(/\B(?=(\d{2})+(?!\d))/g, ',');
      intPart = rest + ',' + last3;
    }
    return (negative ? '-' : '') + intPart + '.' + parts[1];
  }

  // Amount in figures as printed on the cheque, e.g. "12,34,567.89/-".
  // With stars (anti-tamper, as printed by most Nepali cheque writers): "**12,34,567.89**".
  function formatChequeAmount(value, stars) {
    const s = formatIndianNumber(value);
    if (!s) return '';
    return stars ? withStars(s) : s + '/-';
  }

  function withStars(text) {
    const t = String(text == null ? '' : text).trim();
    return t ? '**' + t + '**' : '';
  }

  function isValidAmount(value) {
    const n = roundMoney(value);
    return Number.isFinite(n) && n > 0 && n <= MAX_AMOUNT;
  }

  function below100(n) {
    const units = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
    const teens = ['Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
    const tens = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
    if (n === 0) return '';
    if (n < 10) return units[n];
    if (n < 20) return teens[n - 10];
    return (tens[Math.floor(n / 10)] + (n % 10 ? ' ' + units[n % 10] : '')).trim();
  }

  function below1000(n) {
    const units = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine'];
    let parts = [];
    const h = Math.floor(n / 100);
    const rest = n % 100;
    if (h > 0) parts.push(units[h] + ' Hundred');
    const restWords = below100(rest);
    if (restWords) parts.push(restWords);
    return parts.join(' ');
  }

  /**
   * Convert a number to Indian/Nepali cheque words.
   * Grouping: Crore, Lakh, Thousand, Hundred (last 3 digits, then groups of 2).
   * Returns '' for invalid/negative input.
   */
  function integerToIndianWords(integer) {
    const words = [];
    const crore = Math.floor(integer / 10000000);
    integer = integer % 10000000;
    const lakh = Math.floor(integer / 100000);
    integer = integer % 100000;
    const thousand = Math.floor(integer / 1000);
    integer = integer % 1000;
    const hundredRest = integer; // 0-999

    // Crore can exceed 999 (e.g. 1000 Crore), so convert it recursively.
    if (crore > 0) words.push(integerToIndianWords(crore) + ' Crore');
    if (lakh > 0) words.push(below100(lakh) + ' Lakh');
    if (thousand > 0) words.push(below100(thousand) + ' Thousand');
    if (hundredRest > 0) words.push(below1000(hundredRest));
    return words.join(' ').trim();
  }

  function numberToWords(num) {
    const n = Number(num);
    if (!Number.isFinite(n) || n < 0) return '';
    const rounded = roundMoney(n);
    if (rounded > Number.MAX_SAFE_INTEGER / 100) return '';
    const fixed = rounded.toFixed(2);
    const parts = fixed.split('.');
    const integer = parseInt(parts[0], 10);
    const decimal = parts[1];

    const rupeeLabel = integer === 1 ? 'Rupee' : 'Rupees';

    if (integer === 0 && decimal === '00') return 'Zero Rupees Only';
    if (integer === 0) return 'Zero Rupees and ' + decimal + '/100 Only';

    return integerToIndianWords(integer) + ' ' + rupeeLabel + ' and ' + decimal + '/100 Only';
  }

  /**
   * One-line description of an amount for the entry form: the printed figure plus the words
   * that will go on the cheque, so the user can check both before spending a leaf.
   */
  function describeAmount(amount) {
    const n = roundMoney(amount);
    if (!isValidAmount(n)) return '';
    const figure = formatIndianNumber(n) || formatAmount(n);
    return 'NPR ' + figure + ' \u2014 ' + numberToWords(n);
  }

  const MAX_NAME_LEN = 80;
  const MAX_PAYEE_LEN = 120;
  const CHEQUE_NO_PATTERN = /^[A-Za-z0-9-]{1,30}$/;

  function normalizeCheque(raw) {
    const src = raw && typeof raw === 'object' ? raw : {};
    return {
      id: normalizeId(src.id),
      bankName: String(src.bankName || '').trim(),
      payee: String(src.payee || '').trim(),
      amount: formatAmount(parseAmount(src.amount)),
      date: String(src.date || '').trim(),
      dateMode: src.dateMode === 'BS' ? 'BS' : 'AD',
      chequeType: String(src.chequeType || 'Bearer').trim() || 'Bearer',
      ifsc: String(src.ifsc || '').trim(),
      accountNo: String(src.accountNo || '').trim(),
      chequeNo: String(src.chequeNo || '').trim(),
      printedAt: String(src.printedAt || '').trim(),
    };
  }

  function validateCheque(cheque, options) {
    const errors = [];
    const rawAmount = options && options.rawAmount != null ? String(options.rawAmount).trim() : '';
    if (!cheque.bankName) errors.push('Bank name is required.');
    else if (cheque.bankName.length > MAX_NAME_LEN) errors.push('Bank name must be ' + MAX_NAME_LEN + ' characters or fewer.');

    if (!cheque.payee) errors.push('Payee name is required.');
    else if (cheque.payee.length > MAX_PAYEE_LEN) errors.push('Payee name must be ' + MAX_PAYEE_LEN + ' characters or fewer.');

    if (cheque.amount === '' || cheque.amount == null) {
      errors.push(rawAmount
        ? 'Amount must be a number, for example 5000.50 (commas are allowed).'
        : 'Amount is required.');
    } else if (!Number.isFinite(roundMoney(cheque.amount))) {
      errors.push('Amount must be a number, for example 5000.50 (commas are allowed).');
    } else if (!isValidAmount(cheque.amount)) {
      errors.push('Amount must be greater than 0 and at most ' + formatAmount(MAX_AMOUNT) + '.');
    }

    if (!cheque.date) errors.push('Date is required.');
    else if (!isValidDateIso(cheque.date)) errors.push('Date must be a real calendar date in YYYY-MM-DD form.');

    if (!cheque.chequeType) errors.push('Cheque type is required.');
    if (cheque.chequeNo && !CHEQUE_NO_PATTERN.test(cheque.chequeNo)) {
      errors.push('Cheque number may only contain letters, digits and dashes (max 30 characters).');
    }
    return { ok: errors.length === 0, errors };
  }

  /**
   * Finds another record with the same bank + cheque number, so the same leaf is not printed twice.
   * Cheque numbers are compared ignoring case, spaces and leading apostrophes.
   */
  function findDuplicateCheque(cheques, cheque, ignoreId) {
    const wantedNo = normalizeChequeNo(cheque && cheque.chequeNo);
    if (!wantedNo) return null;
    const wantedBank = normalizeBankKey(cheque && cheque.bankName);
    return (cheques || []).find((c) => {
      if (!c || c.id === ignoreId) return false;
      return normalizeChequeNo(c.chequeNo) === wantedNo && normalizeBankKey(c.bankName) === wantedBank;
    }) || null;
  }

  function normalizeChequeNo(value) {
    return String(value == null ? '' : value).replace(/[\s'"]/g, '').toLowerCase();
  }

  /**
   * Balance helpers. Balances are numbers keyed by bank name.
   * These return a NEW balances object (no mutation).
   */
  function computeBalancesAfterAdd(balances, bankName, openingBalance, amount) {
    const next = Object.assign({}, balances);
    const amt = roundMoney(amount);
    if (!Object.prototype.hasOwnProperty.call(next, bankName)) {
      const opening = roundMoney(openingBalance);
      next[bankName] = Number.isFinite(opening) ? opening : 0;
    }
    next[bankName] = roundMoney((next[bankName] || 0) - amt);
    return next;
  }

  function computeBalancesAfterEdit(balances, oldCheque, newCheque) {
    const next = Object.assign({}, balances);
    const oldBank = oldCheque.bankName;
    const newBank = newCheque.bankName;
    const oldAmt = roundMoney(oldCheque.amount);
    const newAmt = roundMoney(newCheque.amount);

    // restore old
    if (!Object.prototype.hasOwnProperty.call(next, oldBank)) next[oldBank] = 0;
    next[oldBank] = roundMoney((next[oldBank] || 0) + oldAmt);

    // ensure new bank exists
    if (!Object.prototype.hasOwnProperty.call(next, newBank)) next[newBank] = 0;

    // deduct new
    next[newBank] = roundMoney((next[newBank] || 0) - newAmt);
    return next;
  }

  function computeBalancesAfterDelete(balances, cheque) {
    const next = Object.assign({}, balances);
    const bank = cheque.bankName;
    const amt = roundMoney(cheque.amount);
    if (!Object.prototype.hasOwnProperty.call(next, bank)) next[bank] = 0;
    next[bank] = roundMoney((next[bank] || 0) + amt);
    return next;
  }

  const BS_MONTHS = ['Baisakh', 'Jestha', 'Ashadh', 'Shrawan', 'Bhadra', 'Ashwin', 'Kartik', 'Mangsir', 'Poush', 'Magh', 'Falgun', 'Chaitra'];

  function getBsCalendar() {
    const g = typeof globalThis !== 'undefined' ? globalThis : {};
    if (typeof g.ad2bsCal === 'function' && typeof g.bsCal2ad === 'function' && typeof g.bsCalLens === 'function') {
      return {
        ad2bsCal: g.ad2bsCal,
        bsCal2ad: g.bsCal2ad,
        bsCalLens: g.bsCalLens,
        y0: Number(g.BS_CAL_Y0) || 2000,
        y1: Number(g.BS_CAL_Y1) || 2199,
        verifiedThrough: Number(g.BS_CAL_VERIFIED_THROUGH) || 0,
      };
    }
    return null;
  }

  function adIsoToBs(adIso) {
    const cal = getBsCalendar();
    if (!cal || typeof adIso !== 'string') return null;
    const m = adIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return null;
    const ts = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
    return cal.ad2bsCal(ts);
  }

  function bsToAdIso(y, m, d) {
    const cal = getBsCalendar();
    if (!cal) return null;
    const ts = cal.bsCal2ad(Number(y), Number(m), Number(d));
    if (ts === null || ts === undefined) return null;
    const dt = new Date(ts);
    const yy = dt.getUTCFullYear();
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    return `${yy}-${mm}-${dd}`;
  }

  function formatBsDate(bs) {
    if (!bs) return '';
    const dd = String(bs.d).padStart(2, '0');
    const mm = String(bs.m).padStart(2, '0');
    const yy = String(bs.y);
    return `${dd}-${mm}-${yy}`;
  }

  /**
   * Resolve the date that will be printed. `ok: false` means the record asks for BS but the
   * bundled calendar cannot convert it, so the caller must NOT silently print the AD date.
   */
  function resolveChequeDate(isoDate, dateMode) {
    if (dateMode === 'BS') {
      const bs = adIsoToBs(isoDate);
      if (bs) return { display: formatBsDate(bs), printedMode: 'BS', ok: true, reason: '' };
      return {
        display: formatDateDisplay(isoDate),
        printedMode: 'AD',
        ok: false,
        reason: 'BS conversion is unavailable for ' + (isoDate || 'this date') + ' (calendar data covers 2000-2199 BS).',
      };
    }
    return { display: formatDateDisplay(isoDate), printedMode: 'AD', ok: true, reason: '' };
  }

  function formatChequeDate(isoDate, dateMode) {
    return resolveChequeDate(isoDate, dateMode).display;
  }

  // "14-12-2026 09:31" for the printed stamp, or '' when there is none.
  function formatPrintedAt(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    const d = new Date(value);
    if (!Number.isFinite(d.getTime())) return '';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const mi = String(d.getMinutes()).padStart(2, '0');
    return dd + '-' + mm + '-' + d.getFullYear() + ' ' + hh + ':' + mi;
  }

  // Nepali leaves use 8 pre-printed date boxes (DDMMYYYY) or 6 (DDMMYY, no century).
  const DATE_FORMATS = ['DD-MM-YYYY', 'DD/MM/YYYY', 'DD-MM-YY', 'DD/MM/YY', 'DDMMYYYY', 'DDMMYY'];

  // Number of pre-printed boxes a format fills, i.e. the digits it prints.
  function dateDigitCount(format) {
    const digits = String(format == null ? '' : format).replace(/[^DMY]/g, '').length;
    return digits === 6 || digits === 8 ? digits : 8;
  }

  // Apply a cheque date format to a "DD-MM-YYYY" string. The digit-only formats suit date boxes.
  function applyDateFormat(display, format) {
    if (typeof display !== 'string' || !/^\d{2}-\d{2}-\d{4}$/.test(display)) return display;
    if (format === 'DD/MM/YYYY') return display.replace(/-/g, '/');
    if (format === 'DDMMYYYY') return display.replace(/-/g, '');
    // 6-box leaves carry the century already, so only the last two year digits are written.
    const dayMonth = display.slice(0, 5); // "DD-MM"
    const year2 = display.slice(8, 10);   // "YY"
    if (format === 'DD-MM-YY') return dayMonth + '-' + year2;
    if (format === 'DD/MM/YY') return dayMonth.replace('-', '/') + '/' + year2;
    if (format === 'DDMMYY') return (dayMonth + year2).replace(/-/g, '');
    return display;
  }

  /**
   * Greedy word wrap. `measure(str)` returns the rendered width in px.
   * The first line can be narrower (first-line indent).
   */
  function wrapTextLines(text, firstLineWidth, otherLineWidth, measure) {
    const words = String(text || '').split(/\s+/).filter(Boolean);
    const lines = [];
    let current = '';
    words.forEach((word) => {
      const candidate = current ? current + ' ' + word : word;
      const limit = lines.length === 0 ? firstLineWidth : otherLineWidth;
      if (current && measure(candidate) > limit) {
        lines.push(current);
        current = word;
      } else {
        current = candidate;
      }
    });
    if (current) lines.push(current);
    return lines;
  }

  /**
   * Largest font size (px, in 0.5 steps, >= minPx) at which `text` fits in `widthPx`
   * on at most `maxLines` lines. `measureAt(px)` returns a measure(str) function.
   */
  function fitFontSize(text, opts) {
    const minPx = opts.minPx || 8;
    const maxLines = opts.maxLines || 1;
    const indentPx = opts.indentPx || 0;
    const otherWidthPx = opts.otherWidthPx || opts.widthPx;
    let size = opts.startPx;
    while (size > minPx) {
      const measure = opts.measureAt(size);
      const fits = maxLines > 1
        ? wrapTextLines(text, opts.widthPx - indentPx, otherWidthPx, measure).length <= maxLines
        : measure(text) <= opts.widthPx;
      if (fits) return size;
      size = Math.max(minPx, size - 0.5);
    }
    return minPx;
  }

  /**
   * fitFontSize plus a "did it really fit?" answer. At minPx the text can still be too wide,
   * so printing code must warn instead of silently letting it overlap the next field.
   */
  function fitTextDetailed(text, opts) {
    const size = fitFontSize(text, opts);
    const measure = opts.measureAt(size);
    const maxLines = opts.maxLines || 1;
    const indentPx = opts.indentPx || 0;
    const otherWidthPx = opts.otherWidthPx || opts.widthPx;
    const fits = maxLines > 1
      ? wrapTextLines(text, opts.widthPx - indentPx, otherWidthPx, measure).length <= maxLines
        && wrapTextLines(text, opts.widthPx - indentPx, otherWidthPx, measure).every((line, i) => measure(line) <= (i === 0 ? opts.widthPx - indentPx : otherWidthPx))
      : measure(text) <= opts.widthPx;
    return { size, fits };
  }

  function formatDateDisplay(isoDate) {
    // Keep ISO (YYYY-MM-DD) as the canonical stored value, but display as DD-MM-YYYY
    // which is common on Nepali cheques. If not ISO, return as-is.
    if (typeof isoDate !== 'string') return '';
    const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return isoDate;
    return m[3] + '-' + m[2] + '-' + m[1];
  }

  // Removes control characters that would corrupt a PDF text run or a spreadsheet cell.
  function stripControl(value) {
    return String(value == null ? '' : value).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  }

  /**
   * Prevents spreadsheet formula injection. A leading space or tab before "=" is as dangerous
   * as a leading "=", so the guard inspects the first visible character and keeps the text.
   */
  function sanitizeForCell(value) {
    const s = stripControl(value);
    if (!s) return '';
    return /^[=+\-@]/.test(s) ? "'" + s : s;
  }

  // De-duplicates warning strings while keeping the order they were found in.
  function uniqueStrings(list) {
    const seen = Object.create(null);
    const out = [];
    (list || []).forEach((item) => {
      const key = String(item == null ? '' : item).trim();
      if (!key || seen[key]) return;
      seen[key] = true;
      out.push(key);
    });
    return out;
  }

  // ---------------------------
  // Default layout (inches)
  // ---------------------------
  // Default cheque page size: 7.5in x 3.5in (190.5mm x 88.9mm), per Nepal Rastra Bank
  // cheque standards/specifications. Field defaults are NRB-inspired starting points;
  // calibrate per bank/cheque leaf in Layout Settings.
  // Text box top for a given baseline: fields use line-height 1.2, so the baseline of
  // Courier New sits 0.866em below the box top.
  const BASELINE_EM = 0.866;

  // "Nudge all text": one offset that moves every printed field together, in inches.
  // It lives in the layout profile, so it is per bank and travels in backups.
  const NUDGE_LIMIT_IN = 2;
  function normalizeNudge(value) {
    const src = value && typeof value === 'object' ? value : {};
    const clamp = (v) => {
      const n = Number(v);
      if (!Number.isFinite(n)) return 0;
      const c = Math.max(-NUDGE_LIMIT_IN, Math.min(NUDGE_LIMIT_IN, n));
      return Math.round(c * 10000) / 10000;
    };
    return { x: clamp(src.x), y: clamp(src.y) };
  }
  function topFromBaseline(baselineIn, fontPx) {
    return Math.round((baselineIn - (BASELINE_EM * fontPx) / 96) * 100) / 100;
  }

  /**
   * Builds a layout from positions measured on printed sample cheques (inches from the
   * cheque's top-left corner; y values are text baselines).
   *   date:   first box left edge, box width (0 = plain text), baseline
   *   payee:  left, width, baseline
   *   words:  left of line 2, line-1 indent, line-1 box width (from `left`), line-2 width, baselines
   *   amount: box left, box width, baseline (centred in the box)
   */
  function measuredLayout(m) {
    const FONT = 14;
    return {
      page: { width: 7.5, height: 3.5 },
      nudge: { x: 0, y: 0 },
      date: {
        top: topFromBaseline(m.date.base, FONT), left: m.date.left, right: null,
        width: m.date.box ? Math.round(m.date.box * 8 * 1000) / 1000 : m.date.width,
        fontSize: FONT, align: m.date.box ? 'left' : 'right',
        format: m.date.box ? 'DDMMYYYY' : 'DD-MM-YYYY', boxWidth: m.date.box || 0,
      },
      payee: { top: topFromBaseline(m.payee.base, FONT), left: m.payee.left, right: null, width: m.payee.width, fontSize: FONT, align: 'left' },
      amountWords: {
        top: topFromBaseline(m.words.base1, FONT), left: m.words.left, right: null, width: m.words.width,
        fontSize: FONT, align: 'left',
        lineHeight: Math.round((m.words.base2 - m.words.base1) * 100) / 100,
        indent: m.words.indent || 0, line2Width: m.words.line2Width,
      },
      amount: { top: topFromBaseline(m.amount.base, FONT), left: m.amount.left, right: null, width: m.amount.width, fontSize: FONT, align: 'center' },
      // Crossing across the top-left corner, two parallel lines with "A/C PAYEE ONLY" between them.
      acPayee: { top: 0.33, left: 0, right: null, width: 1.25, fontSize: 11, align: 'center', rotate: -35 },
      style: { stars: true },
    };
  }

  // NRB-standard 7.5 x 3.5 in leaf used by most commercial banks: 8 date boxes 0.25 in wide,
  // "Pay ... or bearer" line, two "Rupees" lines and the amount box beside the first one.
  const NRB_STANDARD = {
    date: { left: 5.375, box: 0.25, base: 0.52 },
    payee: { left: 1.5, width: 5.2, base: 0.97 },
    words: { left: 0.8, width: 4.45, line2Width: 3.2, base1: 1.19, base2: 1.43 },
    amount: { left: 5.4, width: 1.95, base: 1.39 },
  };

  function variant(overrides) {
    const m = JSON.parse(JSON.stringify(NRB_STANDARD));
    Object.keys(overrides).forEach((k) => Object.assign(m[k], overrides[k]));
    return measuredLayout(m);
  }

  const DEFAULT_LAYOUT = measuredLayout(NRB_STANDARD);

  /**
   * Built-in layouts measured from printed sample cheques published at
   * https://freechequewriter.com/download/cheque-writing-printing-software-for-nepal-banks
   * `match` entries must appear in the bank name (lower-case, spaces/punctuation removed);
   * `abbr` entries must be the whole name, optionally followed by "bank" (e.g. "RBB", "RBB Bank").
   * Starting points only: always confirm with a plain-paper test print.
   */
  const BANK_PRESETS = [
    {
      id: 'nrb-standard',
      name: 'NRB standard (Nabil, Global IME, NIC Asia, NMB, Everest, Kumari, Prabhu, Sanima, Siddhartha, Laxmi, Citizens, Civil, Century, Mega, NCC, NB, Nepal Bank, NIBL, SBI, Machhapuchchhre, Sunrise, Jyoti, Shine Resunga…)',
      match: [],
      layout: DEFAULT_LAYOUT,
    },
    {
      id: 'bok-prime',
      name: 'Bank of Kathmandu Lumbini / Prime Bank',
      match: ['bankofkathmandu', 'primebank', 'primecommercial'],
      abbr: ['bok'],
      layout: variant({
        payee: { left: 1.55 },
        words: { left: 0.29, indent: 0.51, width: 4.11, line2Width: 3.9, base1: 1.22, base2: 1.52 },
        amount: { base: 1.41 },
      }),
    },
    {
      id: 'scb-adbl',
      name: 'Standard Chartered / Agricultural Development Bank',
      match: ['standardchartered', 'agriculturaldevelopment'],
      abbr: ['adbl', 'adb'],
      layout: variant({ payee: { base: 1.0 }, words: { left: 0.28, width: 4.95, line2Width: 3.8, base1: 1.2, base2: 1.44 } }),
    },
    {
      id: 'himalayan',
      name: 'Himalayan Bank',
      match: ['himalayan'],
      layout: variant({ words: { left: 0.62, width: 4.63, line2Width: 3.4 } }),
    },
    {
      id: 'rbb',
      name: 'Rastriya Banijya Bank',
      match: ['rastriyabanijya'],
      abbr: ['rbb'],
      layout: variant({
        date: { left: 5.385 },
        payee: { left: 1.85, width: 4.9, base: 0.96 },
        words: { left: 1.03, width: 4.3, line2Width: 3.5, base1: 1.21, base2: 1.45 },
        amount: { left: 5.4, base: 1.35 },
      }),
    },
    {
      id: 'tewa',
      name: 'Tewa Multipurpose Co-operative',
      match: ['tewa'],
      layout: variant({
        date: { left: 5.85, box: 0, width: 1.45, base: 0.44 },
        payee: { left: 1.48, base: 0.96 },
        words: { left: 0.79, base1: 1.22, base2: 1.47 },
        amount: { base: 1.41 },
      }),
    },
    {
      id: 'arunodaya',
      name: 'Arunodaya Milk Product Co-operative',
      match: ['arunodaya'],
      layout: variant({
        date: { left: 5.37, box: 0.245, base: 0.62 },
        payee: { left: 1.4, base: 1.07 },
        words: { left: 0.71, width: 4.55, line2Width: 3.7, base1: 1.32, base2: 1.58 },
        amount: { base: 1.52 },
      }),
    },
    {
      id: 'bhanjyang',
      name: 'Bhanjyang Saving & Credit Co-operative',
      match: ['bhanjyang'],
      layout: variant({
        date: { left: 5.11, box: 0.273, base: 0.67 },
        payee: { left: 0.64, width: 5.6, base: 1.19 },
        words: { left: 0.89, indent: 0.28, width: 5.4, line2Width: 3.95, base1: 1.48, base2: 1.87 },
        amount: { left: 5.55, width: 1.8, base: 1.87 },
      }),
    },
    {
      id: 'digo-bikash',
      name: 'Digo Bikash Agriculture Co-operative',
      match: ['digobikash'],
      layout: variant({
        date: { left: 5.11, box: 0.277, base: 0.79 },
        payee: { left: 0.81, width: 5.6, base: 1.28 },
        words: { left: 0.84, indent: 0.47, width: 4.77, line2Width: 4.1, base1: 1.57, base2: 1.96 },
        amount: { left: 5.6, width: 1.75, base: 1.96 },
      }),
    },
    {
      id: 'manank',
      name: 'Manank Saving & Credit Co-operative',
      match: ['manank'],
      layout: variant({
        date: { left: 4.95, box: 0.284, base: 0.63 },
        payee: { left: 0.76, width: 5.6, base: 1.08 },
        words: { left: 0.88, indent: 0.19, width: 4.69, line2Width: 3.95, base1: 1.42, base2: 1.79 },
        amount: { left: 5.5, width: 1.8, base: 1.79 },
      }),
    },
    {
      id: 'national-coop',
      name: 'National Co-operative Bank',
      match: ['nationalcooperative'],
      layout: variant({
        date: { left: 5.95, box: 0, width: 1.45, base: 0.72 },
        payee: { left: 0.67, width: 5.6, base: 1.26 },
        words: { left: 0.91, indent: 0.31, width: 5.06, line2Width: 4.0, base1: 1.63, base2: 2.01 },
        amount: { left: 5.63, width: 1.75, base: 2.01 },
      }),
    },
    {
      id: 'navajeevan',
      name: 'Navajeevan Co-operatives',
      match: ['navajeevan'],
      layout: variant({
        date: { left: 5.26, box: 0.263, base: 0.51 },
        payee: { left: 0.8, width: 5.6, base: 0.9 },
        words: { left: 0.92, indent: 0.36, width: 4.26, line2Width: 3.25, base1: 1.21, base2: 1.56 },
        amount: { left: 5.72, width: 1.65, base: 1.56 },
      }),
    },
    {
      id: 'nawa-bishwas',
      name: 'Nawa Bishwas Saving & Credit Co-operative',
      match: ['nawabishwas'],
      layout: variant({
        date: { left: 5.18, box: 0.273, base: 0.57 },
        payee: { left: 0.5, width: 5.8, base: 1.2 },
        words: { left: 0.17, indent: 0.62, width: 5.22, line2Width: 3.6, base1: 1.51, base2: 1.87 },
        amount: { left: 5.65, width: 1.7, base: 1.79 },
      }),
    },
    {
      id: 'om-manab',
      name: 'OM Manab Shanti Saving & Credit Co-operative',
      match: ['ommanab', 'manabshanti'],
      layout: variant({
        date: { left: 5.49, box: 0.226, base: 0.49 },
        payee: { left: 0.89, width: 5.4, base: 1.14 },
        words: { left: 1.09, indent: 0.24, width: 4.34, line2Width: 4.0, base1: 1.41, base2: 1.71 },
        amount: { left: 5.85, width: 1.55, base: 1.71 },
      }),
    },
  ];

  // Converts a ruler reading (mm from the leaf's top or left edge) into layout values.
  function mmToLayoutInches(mm) {
    const n = Number(mm);
    if (!Number.isFinite(n) || n < 0 || String(mm).trim() === '') return null;
    const r = (v) => Math.round(v * 100) / 100;
    const inches = n / 25.4;
    // Three decimals: date box widths need thousandths (an error per box repeats across all 8 boxes).
    return { inches: Math.round(inches * 1000) / 1000, topForLine: r(Math.max(0, inches - 0.15)), topForBoxMiddle: r(Math.max(0, inches - 0.09)) };
  }

  function describeMeasurement(mm) {
    const v = mmToLayoutInches(mm);
    if (!v) return 'Enter a value to convert.';
    return v.inches.toFixed(3) + ' in (use for Left / Width / Box width). As a Top value: ' +
      v.topForLine.toFixed(2) + ' in if this is a writing line, ' +
      v.topForBoxMiddle.toFixed(2) + ' in if this is the middle of a box.';
  }

  function normalizeBankKey(name) {
    return String(name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  function findBankPreset(bankName) {
    const key = normalizeBankKey(bankName);
    if (!key) return null;
    return BANK_PRESETS.find((p) =>
      p.match.some((m) => key.indexOf(m) !== -1) ||
      (p.abbr || []).some((a) => key === a || key === a + 'bank' || key === a + 'bankltd')
    ) || null;
  }

  function getPresetById(id) {
    return BANK_PRESETS.find((p) => p.id === id) || null;
  }

  // Priority: saved bank profile > saved default profile > built-in bank preset > NRB standard.
  // A saved default wins over presets so existing calibrations are never changed silently.
  function getLayout(layouts, bankName) {
    const bankProfile = layouts && bankName ? layouts[bankName] : null;
    const defaultProfile = layouts ? layouts['__default__'] : null;
    const custom = bankProfile || defaultProfile;
    // A bank-specific profile inherits that bank's preset; a shared default profile inherits
    // the NRB standard, so adding a bank profile cannot silently re-align other banks.
    const preset = (bankProfile || !custom) ? findBankPreset(bankName) : null;
    const base = JSON.parse(JSON.stringify(preset ? preset.layout : DEFAULT_LAYOUT));
    if (!custom) return base;
    // Merge per field, skipping blank (null) values: the form says "leave blank to use the
    // default", so a blank input must inherit the base value instead of erasing it.
    Object.keys(base).forEach((key) => {
      const saved = custom[key];
      if (!saved || typeof saved !== 'object') return;
      const merged = Object.assign({}, base[key]);
      Object.keys(saved).forEach((prop) => {
        if (saved[prop] !== null && saved[prop] !== undefined) merged[prop] = saved[prop];
      });
      base[key] = merged;
    });
    return base;
  }

  function getPageSize(layouts, bankName) {
    const layout = getLayout(layouts, bankName);
    const w = Number(layout.page && layout.page.width);
    const h = Number(layout.page && layout.page.height);
    return {
      width: Number.isFinite(w) && w > 0 ? w : DEFAULT_LAYOUT.page.width,
      height: Number.isFinite(h) && h > 0 ? h : DEFAULT_LAYOUT.page.height,
    };
  }

  function applyLayoutToElement(el, layout) {
    if (!el || !layout) return;
    el.style.top = layout.top != null ? layout.top + 'in' : '';
    if (layout.left != null) {
      el.style.left = layout.left + 'in';
      el.style.right = 'auto';
    } else if (layout.right != null) {
      el.style.right = layout.right + 'in';
      el.style.left = 'auto';
    }
    if (layout.width != null) el.style.width = layout.width + 'in';
    if (layout.fontSize != null) el.style.fontSize = layout.fontSize + 'px';
    if (layout.align) el.style.textAlign = layout.align;
    if (layout.rotate) {
      el.style.transform = 'rotate(' + layout.rotate + 'deg)';
      el.style.transformOrigin = 'center';
    }
  }

  // ---------------------------
  // Printer paper
  // ---------------------------
  // Most printer drivers have no 7.5 x 3.5 in paper size. Chrome then puts the small cheque
  // page on the printer's default paper (often A4 landscape), so nothing lines up with a leaf.
  // Printing on a standard portrait sheet with the cheque where the leaf is fed avoids that.
  const PAPER_SIZES = {
    A4: { width: 8.27, height: 11.69, css: 'A4 portrait' },
    Letter: { width: 8.5, height: 11, css: 'letter portrait' },
  };
  const PRINTER_ALIGNS = ['center', 'left', 'right'];
  // rotate: 0 = the cheque lies across the sheet (normal). 90 = the cheque is drawn sideways,
  // for printers that will only take a leaf with its short side leading.
  const PRINTER_ROTATIONS = [0, 90];
  // Height taken off each printed page box so it can never equal or exceed the page box.
  const PAGE_SLACK_IN = 0.01;
  const DEFAULT_PRINTER = { paper: 'A4', align: 'center', offsetX: 0, offsetY: 0, rotate: 0 };

  function normalizePrinter(printer) {
    const p = printer && typeof printer === 'object' ? printer : {};
    const num = (v) => (Number.isFinite(Number(v)) && String(v).trim() !== '' ? Math.max(-3, Math.min(3, Number(v))) : 0);
    return {
      paper: p.paper === 'cheque' || PAPER_SIZES[p.paper] ? p.paper : DEFAULT_PRINTER.paper,
      align: PRINTER_ALIGNS.indexOf(p.align) !== -1 ? p.align : DEFAULT_PRINTER.align,
      offsetX: num(p.offsetX),
      offsetY: num(p.offsetY),
      rotate: Number(p.rotate) === 90 ? 90 : 0,
    };
  }

  // Sheet the browser prints on, and where the cheque sits on it (inches from the sheet's top-left).
  // A rotated cheque takes its footprint from the swapped leaf dimensions.
  function getPrintSheet(printer, pageSize) {
    const p = normalizePrinter(printer);
    const r = (v) => Math.round(v * 1000) / 1000;
    const rotated = p.rotate === 90;
    const footW = rotated ? pageSize.height : pageSize.width;
    const footH = rotated ? pageSize.width : pageSize.height;
    if (p.paper === 'cheque') {
      return {
        width: footW, height: footH, css: footW + 'in ' + footH + 'in',
        left: r(p.offsetX), top: r(p.offsetY), rotate: p.rotate,
      };
    }
    const sheet = PAPER_SIZES[p.paper];
    let left = 0;
    if (p.align === 'center') left = (sheet.width - footW) / 2;
    else if (p.align === 'right') left = sheet.width - footW;
    return { width: sheet.width, height: sheet.height, css: sheet.css, left: r(left + p.offsetX), top: r(p.offsetY), rotate: p.rotate };
  }

  /**
   * Height a printed page box needs: just tall enough for the ink (the leaf's extent below the
   * sheet's top edge), never more than the sheet itself. Keeping it short is what stops a
   * blank page when the print dialog's paper is smaller than the app's sheet.
   */
  function printedPageBoxHeight(pagePlan) {
    const extent = pagePlan.sheet.rotate === 90 ? pagePlan.pageSize.width : pagePlan.pageSize.height;
    const inkBottom = Number(pagePlan.sheet.top) + Number(extent);
    const max = Number(pagePlan.sheet.height) - PAGE_SLACK_IN;
    return Math.round(Math.max(0.1, Math.min(inkBottom, max)) * 1000) / 1000;
  }

  /**
   * CSS transform that draws a cheque of `pageSize` at (left, top) on its sheet.
   * A 90 degree rotation is taken about the element's top-left corner, which moves the drawing
   * up and to the left of the origin, so the translation adds the leaf height back.
   */
  function chequePlacement(pageSize, sheet) {
    const r = (v) => Math.round(v * 1000) / 1000;
    if (sheet.rotate !== 90) {
      return { position: 'absolute', left: sheet.left + 'in', top: sheet.top + 'in', transform: null, transformOrigin: null };
    }
    return {
      position: 'absolute',
      left: '0in',
      top: '0in',
      transform: 'translate(' + r(sheet.left + pageSize.height) + 'in, ' + r(sheet.top) + 'in) rotate(90deg)',
      transformOrigin: '0 0',
    };
  }

  // ---------------------------
  // Layout validation + print geometry (pure, so print output can be tested in Node)
  // ---------------------------
  const LAYOUT_FIELDS = ['date', 'payee', 'amountWords', 'amount', 'acPayee'];
  const LAYOUT_FIELD_LABELS = {
    date: 'Date',
    payee: 'Payee',
    amountWords: 'Amount in words',
    amount: 'Amount',
    acPayee: 'A/C Payee mark',
  };

  /**
   * Catches layouts that would print something unusable or land off the leaf.
   * Returns warnings (not errors): the caller decides whether to block a save.
   */
  function validateLayout(layout, printer) {
    const warnings = [];
    if (!layout || typeof layout !== 'object') return { ok: false, warnings: ['Layout is missing.'] };
    const page = layout.page || {};
    const pageW = Number(page.width);
    const pageH = Number(page.height);
    if (!(pageW > 0)) warnings.push('Cheque width must be greater than 0.');
    if (!(pageH > 0)) warnings.push('Cheque height must be greater than 0.');

    // A global nudge moves every field, so the edge checks below are done on the nudged
    // position: a shift that pushes text off the leaf is a clipped, unreadable cheque.
    const nudge = normalizeNudge(layout.nudge);
    const nudged = nudge.x !== 0 || nudge.y !== 0;
    const nudgeNote = nudged
      ? ' after the ' + nudge.x + ' in / ' + nudge.y + ' in nudge'
      : '';

    LAYOUT_FIELDS.forEach((key) => {
      const field = layout[key] || {};
      const label = LAYOUT_FIELD_LABELS[key];
      const left = field.left == null ? NaN : Number(field.left);
      const top = field.top == null ? NaN : Number(field.top);
      const width = field.width == null ? NaN : Number(field.width);
      if (Number.isFinite(left) && left < 0) warnings.push(label + ': Left must not be negative.');
      if (Number.isFinite(top) && top < 0) warnings.push(label + ': Top must not be negative.');
      if (Number.isFinite(width) && width <= 0) warnings.push(label + ': Width must be greater than 0.');
      // With date boxes the boxes, not the field width, decide how far the date prints, so the
      // edge check below uses the box extent (the dedicated check further down names the boxes).
      const boxMode = key === 'date' && Number(layout.date && layout.date.boxWidth) > 0;
      const effectiveWidth = boxMode
        ? Number(layout.date.boxWidth) * dateDigitCount(layout.date.format)
        : width;
      const effLeft = Number.isFinite(left) ? left + nudge.x : NaN;
      const effTop = Number.isFinite(top) ? top + nudge.y : NaN;
      if (pageW > 0 && Number.isFinite(effLeft) && Number.isFinite(width) && width > 0 && effLeft + effectiveWidth > pageW + 1e-9) {
        warnings.push(label + ': right edge (' + (effLeft + effectiveWidth).toFixed(2) + ' in' + nudgeNote + ') is past the ' + pageW.toFixed(2) + ' in cheque edge.');
      }
      if (pageW > 0 && Number.isFinite(effLeft) && effLeft < 0) {
        warnings.push(label + ': left edge (' + effLeft.toFixed(2) + ' in' + nudgeNote + ') is off the left side of the cheque.');
      }
      if (pageH > 0 && Number.isFinite(effTop) && effTop > pageH) {
        warnings.push(label + ': top (' + effTop.toFixed(2) + ' in' + nudgeNote + ') is below the bottom of the cheque.');
      }
    });

    // Date boxes print one character per box, so the format must be plain digits.
    const date = layout.date || {};
    const boxWidth = Number(date.boxWidth);
    const boxes = dateDigitCount(date.format);
    if (boxWidth > 0) {
      if (String(date.format || '').replace(/[DMY]/g, '') !== '') {
        warnings.push('Date boxes print one character per box, so the format must be plain digits (DDMMYYYY or DDMMYY); ' + date.format + ' does not fit.');
      }
      if (pageW > 0 && Number.isFinite(Number(date.left)) && Number(date.left) + boxWidth * boxes > pageW + 1e-9) {
        warnings.push('Date boxes (' + boxes + ' × ' + boxWidth.toFixed(3) + ' in) run past the right edge of the cheque.');
      }
    }

    const words = layout.amountWords || {};
    if (Number(words.line2Width) > 0 && pageW > 0 && Number(words.left) + nudge.x + Number(words.line2Width) > pageW + 1e-9) {
      warnings.push('Amount in words: line 2 width runs past the right edge of the cheque.');
    }

    // A leaf larger than the paper it is printed on gets clipped at the sheet edge.
    const p = normalizePrinter(printer);
    const sheet = PAPER_SIZES[p.paper];
    const rotated = p.rotate === 90;
    const footW = rotated ? pageH : pageW;
    const footH = rotated ? pageW : pageH;
    const turned = rotated ? ' after the 90 degree rotation' : '';
    if (sheet && pageW > 0) {
      if (footW > sheet.width + 1e-9) {
        warnings.push('Cheque width (' + footW.toFixed(2) + ' in' + turned + ') is wider than ' + p.paper + ' (' + sheet.width + ' in), so the edge will be clipped. Use "Cheque size" paper or a wider sheet.');
      }
      if (footH > sheet.height + 1e-9) {
        warnings.push('Cheque height (' + footH.toFixed(2) + ' in' + turned + ') is taller than ' + p.paper + ', so the edge will be clipped.');
      }
    }
    return { ok: warnings.length === 0, warnings };
  }

  /**
   * Pure print plan: the physical sheet for each cheque, where the cheque sits on it, the
   * @page rules to inject, and per-cheque warnings. The DOM printer consumes this, so the
   * geometry can be regression-tested without a browser.
   */
  function buildPrintPlan(items, printer) {
    const p = normalizePrinter(printer);
    const pages = [];
    const sizeNames = {};
    (items || []).forEach((item) => {
      if (!item || !item.cheque || !item.layout || !item.pageSize) return;
      const sheet = getPrintSheet(p, item.pageSize);
      if (!sizeNames[sheet.css]) {
        sizeNames[sheet.css] = 'cheque-size-' + Object.keys(sizeNames).length;
      }
      pages.push({
        cheque: item.cheque,
        layout: item.layout,
        pageSize: item.pageSize,
        sheet,
        pageName: sizeNames[sheet.css],
        chequeRect: {
          left: sheet.left,
          top: sheet.top,
          width: item.pageSize.width,
          height: item.pageSize.height,
        },
        placement: chequePlacement(item.pageSize, sheet),
        layoutCheck: validateLayout(item.layout, p),
        dateCheck: resolveChequeDate(item.cheque.date, item.cheque.dateMode),
      });
    });
    // Chromium emits a break when a named-page run ends and the document returns to the
    // default page name, which shows up as an extra blank page at the end of the job. One
    // sheet size needs no named pages at all: the unnamed @page below covers it.
    const sheetCssList = Object.keys(sizeNames);
    const namedSheets = sheetCssList.length > 1;
    if (!namedSheets) pages.forEach((page) => { page.pageName = null; });
    return {
      printer: p,
      pages,
      namedSheets,
      pageRules: namedSheets
        ? sheetCssList.map((css) => '@page ' + sizeNames[css] + ' { size: ' + css + '; margin: 0; }')
        : [],
      fallbackCss: pages.length ? pages[0].sheet.css : 'A4 portrait',
    };
  }

  // ---------------------------
  // Storage
  // ---------------------------
  // Every storage function takes an optional `storage` (localStorage-compatible) so the
  // persistence and recovery paths can be tested in Node with a fake.
  const STORAGE_KEY = 'cheque-printing-software:v1';
  const BACKUP_VERSION = 1;

  const RECENT_PAYEE_LIMIT = 25;

  /**
   * Most-recently-used payee list for the entry form's autocomplete. Pure: returns a new
   * list, de-duplicated case-insensitively, newest first, capped at `limit`.
   */
  function pushRecentPayee(list, payee, limit) {
    const max = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Math.floor(Number(limit)) : RECENT_PAYEE_LIMIT;
    const name = String(payee == null ? '' : payee).trim();
    const clean = (Array.isArray(list) ? list : [])
      .map((p) => String(p == null ? '' : p).trim())
      .filter(Boolean);
    if (!name) return clean.slice(0, max);
    const key = name.toLowerCase();
    const out = [name].concat(clean.filter((p) => p.toLowerCase() !== key));
    return out.slice(0, max);
  }

  function normalizeRecentPayees(value, limit) {
    const max = Number.isFinite(Number(limit)) && Number(limit) > 0 ? Math.floor(Number(limit)) : RECENT_PAYEE_LIMIT;
    if (!Array.isArray(value)) return [];
    const seen = {};
    const out = [];
    value.forEach((entry) => {
      const name = String(entry == null ? '' : entry).trim();
      if (!name) return;
      const key = name.toLowerCase();
      if (seen[key]) return;
      seen[key] = true;
      out.push(name);
    });
    return out.slice(0, max);
  }

  function emptyState() {
    return {
      cheques: [], bankBalances: {}, layouts: {}, recentPayees: [],
      printer: normalizePrinter(DEFAULT_PRINTER),
    };
  }

  function defaultStorage() {
    try {
      if (typeof localStorage === 'undefined' || !localStorage) return null;
      return localStorage;
    } catch (e) {
      // Access can throw when storage is blocked by browser settings.
      return null;
    }
  }

  function coerceState(parsed) {
    const src = parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    const cheques = Array.isArray(src.cheques) ? src.cheques.map(normalizeCheque) : [];
    const bankBalances = (src.bankBalances && typeof src.bankBalances === 'object' && !Array.isArray(src.bankBalances)) ? src.bankBalances : {};
    const layouts = (src.layouts && typeof src.layouts === 'object' && !Array.isArray(src.layouts)) ? src.layouts : {};
    const cleanBalances = {};
    Object.keys(bankBalances).forEach((k) => {
      const n = roundMoney(bankBalances[k]);
      cleanBalances[k] = Number.isFinite(n) ? n : 0;
    });
    // Older records have no id; normalizeCheque assigns one so edits/prints can be keyed by id.
    return {
      cheques,
      bankBalances: cleanBalances,
      layouts,
      recentPayees: normalizeRecentPayees(src.recentPayees),
      printer: normalizePrinter(src.printer),
    };
  }

  function parseStoredState(raw) {
    if (typeof raw !== 'string' || !raw.trim()) return { error: 'There is no saved data.' };
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch (e) {
      return { error: 'The saved data is not valid JSON.' };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { error: 'The saved data is not a cheque record store.' };
    }
    return { state: coerceState(parsed) };
  }

  function loadState(storage) {
    const store = storage || defaultStorage();
    if (!store) {
      return {
        state: null,
        status: {
          ok: false,
          reason: 'unavailable',
          message: 'Browser storage is not available in this browser or window, so nothing will be saved. Download a backup before closing the tab.',
        },
      };
    }
    let raw = null;
    try {
      raw = store.getItem(STORAGE_KEY);
    } catch (e) {
      return { state: null, status: { ok: false, reason: 'unavailable', message: 'Browser storage could not be read, so nothing will be saved.' } };
    }
    if (!raw) return { state: null, status: { ok: true, empty: true } };

    const parsed = parseStoredState(raw);
    if (parsed.error) {
      // Keep the unreadable payload so a later save cannot destroy the only copy.
      const backupKey = STORAGE_KEY + ':corrupt:' + Date.now();
      let backedUp = false;
      try {
        store.setItem(backupKey, raw);
        backedUp = true;
      } catch (e) { /* ignore: quota already exceeded */ }
      return {
        state: null,
        status: {
          ok: false,
          reason: 'corrupt',
          backupKey: backedUp ? backupKey : null,
          message: 'Saved cheque data could not be read (' + parsed.error + ')' +
            (backedUp ? ' A copy was kept under "' + backupKey + '".' : '') +
            ' Starting empty; restore a backup if you have one.',
        },
      };
    }
    return { state: parsed.state, status: { ok: true } };
  }

  function serializeState(state) {
    const src = state || {};
    return {
      version: BACKUP_VERSION,
      cheques: Array.isArray(src.cheques) ? src.cheques : [],
      bankBalances: src.bankBalances || {},
      layouts: src.layouts || {},
      recentPayees: normalizeRecentPayees(src.recentPayees),
      printer: normalizePrinter(src.printer),
    };
  }

  function saveState(state, storage) {
    const store = storage || defaultStorage();
    if (!store) return { ok: false, reason: 'unavailable', message: 'Browser storage is not available.' };
    try {
      store.setItem(STORAGE_KEY, JSON.stringify(serializeState(state)));
      return { ok: true };
    } catch (e) {
      return {
        ok: false,
        reason: 'quota',
        message: 'the browser could not save (storage may be full or blocked in private mode).',
      };
    }
  }

  function clearState(storage) {
    const store = storage || defaultStorage();
    if (!store) return;
    try { store.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
  }

  /**
   * Display-order comparator for the records table. Never mutates state: each row keeps its
   * stable id and its original record number, so sorting cannot misfile a cheque.
   */
  function compareCheques(a, b, mode) {
    switch (mode) {
      case 'date-asc': return String(a.date).localeCompare(String(b.date));
      case 'date-desc': return String(b.date).localeCompare(String(a.date));
      case 'amount-asc': return roundMoney(a.amount) - roundMoney(b.amount);
      case 'amount-desc': return roundMoney(b.amount) - roundMoney(a.amount);
      case 'bank': return String(a.bankName).localeCompare(String(b.bankName)) || String(a.payee).localeCompare(String(b.payee));
      default: return 0;
    }
  }

  // Rows for the PDF/Excel exports. Pure so the export contract can be tested.
  function buildExportRows(cheques) {
    return (cheques || []).map((cheque, index) => ({
      '#': index + 1,
      Bank: cheque.bankName,
      Payee: cheque.payee,
      'Amount (NPR)': formatAmount(cheque.amount),
      'Amount in Words': numberToWords(cheque.amount),
      'Date Mode': cheque.dateMode || 'AD',
      'Date (AD ISO)': cheque.date,
      'Date (Display)': formatChequeDate(cheque.date, cheque.dateMode),
      Type: cheque.chequeType,
      IFSC: cheque.ifsc,
      'Account No': cheque.accountNo,
      'Cheque No': cheque.chequeNo,
      Printed: formatPrintedAt(cheque.printedAt),
    }));
  }

  // Full-state backup: records + balances + layout calibrations + printer settings.
  // The PDF/Excel exports deliberately contain only records, so this is the recoverable copy.
  function createBackup(state, exportedAt) {
    const payload = serializeState(state);
    return JSON.stringify(Object.assign({
      app: 'cheque-printing-software',
      exportedAt: exportedAt || new Date().toISOString(),
    }, payload), null, 2);
  }

  function importBackup(text) {
    if (typeof text !== 'string' || !text.trim()) return { ok: false, errors: ['The backup file is empty.'] };
    let parsed;
    try {
      parsed = JSON.parse(text);
    } catch (e) {
      return { ok: false, errors: ['The backup file is not valid JSON.'] };
    }
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, errors: ['The backup file does not contain a cheque backup.'] };
    }
    if (!Array.isArray(parsed.cheques)) {
      return { ok: false, errors: ['The backup file has no "cheques" list.'] };
    }
    const state = coerceState(parsed);
    const errors = [];
    state.cheques.forEach((cheque, index) => {
      const check = validateCheque(cheque);
      if (!check.ok) errors.push('Record ' + (index + 1) + ': ' + check.errors.join(' '));
    });
    if (errors.length) return { ok: false, errors: errors.slice(0, 10) };
    return { ok: true, state };
  }

  // ---------------------------
  // Sample data (opt-in)
  // ---------------------------
  function sampleState() {
    const cheques = [
      { bankName: 'Nabil Bank', payee: 'John Doe', amount: '5000.50', date: '2025-04-08', chequeType: 'A/c Payee', ifsc: 'NBL0001234', accountNo: '987654321098', chequeNo: '000001' },
      { bankName: 'Sanima Bank', payee: 'Jane Smith', amount: '10000.75', date: '2025-05-01', chequeType: 'Bearer', ifsc: 'SNB0005678', accountNo: '123456789012', chequeNo: '000002' },
      { bankName: 'Nabil Bank', payee: 'Alice Brown', amount: '3000.25', date: '2025-06-01', chequeType: 'Order', ifsc: 'NBL0001234', accountNo: '987654321098', chequeNo: '000003' },
    ].map(normalizeCheque);
    // Records + balances only: the caller keeps the user's saved layout profiles.
    return {
      cheques,
      bankBalances: {
        'Nabil Bank': roundMoney(15000 - 5000.50 - 3000.25),
        'Sanima Bank': roundMoney(15000 - 10000.75),
      },
    };
  }

  // ---------------------------
  // DOM / UI (browser only)
  // ---------------------------

  function init() {
    if (typeof document === 'undefined') return;

    const appVersionEl = document.getElementById('appVersion');
    if (appVersionEl) appVersionEl.textContent = 'v' + APP_VERSION;

    const form = document.getElementById('chequeForm');
    const bankNameInput = document.getElementById('bankNameInput');
    const bankSelect = document.getElementById('bankName');
    const bankBalanceDiv = document.getElementById('bankBalanceDiv');
    const bankBalanceInput = document.getElementById('bankBalance');
    const bankBalanceHint = document.getElementById('bankBalanceHint');
    const payeeInput = document.getElementById('payee');
    const amountInput = document.getElementById('amount');
    const dateInput = document.getElementById('date');
    const chequeTypeInput = document.getElementById('chequeType');
    const ifscInput = document.getElementById('ifsc');
    const accountNoInput = document.getElementById('accountNo');
    const chequeNoInput = document.getElementById('chequeNo');
    const tbody = document.getElementById('chequeTableBody');
    const filterInput = document.getElementById('chequeFilter');
    const sortSelect = document.getElementById('chequeSort');
    const selectAll = document.getElementById('selectAllCheques');
    const printableArea = document.getElementById('printableArea');
    const formTitle = document.getElementById('formTitle');
    const submitBtn = document.getElementById('submitBtn');
    const cancelEditBtn = document.getElementById('cancelEditBtn');
    const statusEl = document.getElementById('statusMessage');
    const dateModeAD = document.getElementById('dateModeAD');
    const dateModeBS = document.getElementById('dateModeBS');
    const adDateGroup = document.getElementById('adDateGroup');
    const bsDateGroup = document.getElementById('bsDateGroup');
    const bsYearSelect = document.getElementById('bsYear');
    const bsMonthSelect = document.getElementById('bsMonth');
    const bsDaySelect = document.getElementById('bsDay');
    const bsDateHint = document.getElementById('bsDateHint');
    const payeeHistory = document.getElementById('payeeHistory');
    const amountWordsHint = document.getElementById('amountWordsHint');
    const previewStage = document.getElementById('chequePreviewStage');
    const previewScaler = document.getElementById('chequePreviewScaler');
    const previewMeta = document.getElementById('chequePreviewMeta');
    const previewNote = document.getElementById('chequePreviewNote');

    if (!form || !tbody || !printableArea) return;

    const loaded = loadState();
    let state = loaded.state || emptyState();
    let editId = null;

    function setStatus(message, type) {
      if (!statusEl) return;
      const prefix = type === 'error' ? 'Error: ' : (type === 'warn' ? 'Warning: ' : '');
      statusEl.textContent = message ? prefix + message : '';
      statusEl.className = 'status-message ' + (type ? 'status-' + type : '');
      // Errors interrupt a screen reader; everything else is announced politely.
      statusEl.setAttribute('aria-live', type === 'error' ? 'assertive' : 'polite');
      if (message) {
        clearTimeout(setStatus._t);
        setStatus._t = setTimeout(() => { statusEl.textContent = ''; statusEl.className = 'status-message'; }, 8000);
      }
    }

    // Returns true when the state reached storage. Never claims success when it did not.
    function persist() {
      const result = saveState(state);
      if (!result.ok) {
        setStatus('Not saved: ' + result.message + ' Download a backup (Records → Download Backup) before closing this tab.', 'error');
      }
      return result.ok;
    }

    // Sets the success message only if the data actually reached storage (persist() reports
    // the failure itself when it does not).
    function persistThen(successMessage) {
      if (!persist()) return false;
      setStatus(successMessage, 'success');
      return true;
    }

    function chequeById(id) {
      return state.cheques.find((c) => c.id === id) || null;
    }

    function getAllBankNames() {
      const names = new Set(Object.keys(state.bankBalances || {}));
      state.cheques.forEach((c) => { if (c.bankName) names.add(c.bankName); });
      return Array.from(names).sort((a, b) => a.localeCompare(b));
    }

    function getSelectedDateMode() {
      return (dateModeBS && dateModeBS.checked) ? 'BS' : 'AD';
    }

    function setDateMode(mode) {
      const isBs = mode === 'BS';
      if (dateModeAD) dateModeAD.checked = !isBs;
      if (dateModeBS) dateModeBS.checked = isBs;
      if (adDateGroup) adDateGroup.style.display = isBs ? 'none' : 'block';
      if (bsDateGroup) bsDateGroup.style.display = isBs ? 'block' : 'none';
    }

    function populateBsYearMonth() {
      if (!bsYearSelect || !bsMonthSelect) return;
      const cal = getBsCalendar();
      const y0 = cal ? cal.y0 : 2000;
      const y1 = cal ? cal.y1 : 2199;
      bsYearSelect.innerHTML = '';
      for (let y = y0; y <= y1; y++) {
        const opt = document.createElement('option');
        opt.value = String(y);
        opt.textContent = String(y);
        bsYearSelect.appendChild(opt);
      }
      bsMonthSelect.innerHTML = '';
      for (let m = 1; m <= 12; m++) {
        const opt = document.createElement('option');
        opt.value = String(m);
        opt.textContent = String(m).padStart(2, '0') + ' - ' + BS_MONTHS[m - 1];
        bsMonthSelect.appendChild(opt);
      }
    }

    function getBsDaysInMonth(y, m) {
      const cal = getBsCalendar();
      if (cal && typeof cal.bsCalLens === 'function') {
        const lens = cal.bsCalLens(Number(y));
        if (lens && lens[m - 1]) return lens[m - 1];
      }
      return 32;
    }

    function populateBsDays(preferredDay) {
      if (!bsDaySelect || !bsYearSelect || !bsMonthSelect) return;
      const y = Number(bsYearSelect.value);
      const m = Number(bsMonthSelect.value);
      const days = getBsDaysInMonth(y, m);
      const prev = preferredDay != null ? Number(preferredDay) : Number(bsDaySelect.value);
      bsDaySelect.innerHTML = '';
      for (let d = 1; d <= days; d++) {
        const opt = document.createElement('option');
        opt.value = String(d);
        opt.textContent = String(d).padStart(2, '0');
        bsDaySelect.appendChild(opt);
      }
      const target = (prev >= 1 && prev <= days) ? prev : 1;
      bsDaySelect.value = String(target);
    }

    function syncBsHint() {
      if (!bsDateHint) return;
      const y = Number(bsYearSelect && bsYearSelect.value);
      const m = Number(bsMonthSelect && bsMonthSelect.value);
      const d = Number(bsDaySelect && bsDaySelect.value);
      const ad = bsToAdIso(y, m, d);
      const cal = getBsCalendar();
      const projected = cal && cal.verifiedThrough && y > cal.verifiedThrough
        ? ' — projected calendar (verified through ' + cal.verifiedThrough + ' BS)'
        : '';
      if (ad) {
        bsDateHint.textContent = 'AD equivalent: ' + formatDateDisplay(ad) + ' (' + ad + ')' + projected;
      } else {
        bsDateHint.textContent = 'Select a valid BS date (calendar data covers 2000-2199 BS).';
      }
    }

    function setBsFromAdIso(adIso) {
      const bs = adIsoToBs(adIso);
      if (bs && bsYearSelect && bsMonthSelect && bsDaySelect) {
        bsYearSelect.value = String(bs.y);
        bsMonthSelect.value = String(bs.m);
        populateBsDays(bs.d);
        bsDaySelect.value = String(bs.d);
        syncBsHint();
        return true;
      }
      return false;
    }

    function setAdFromBs() {
      const y = Number(bsYearSelect && bsYearSelect.value);
      const m = Number(bsMonthSelect && bsMonthSelect.value);
      const d = Number(bsDaySelect && bsDaySelect.value);
      const ad = bsToAdIso(y, m, d);
      if (ad && dateInput) {
        dateInput.value = ad;
        return ad;
      }
      return '';
    }

    function setFormDate(isoDate, mode) {
      const safeMode = mode === 'BS' ? 'BS' : 'AD';
      if (safeMode === 'BS') {
        const ok = setBsFromAdIso(isoDate);
        if (ok) {
          setDateMode('BS');
          return;
        }
        // fallback to AD if conversion fails
      }
      if (dateInput) dateInput.value = isoDate || '';
      setDateMode('AD');
    }

    function readCanonicalDateFromForm() {
      if (getSelectedDateMode() === 'BS') {
        return setAdFromBs() || '';
      }
      return dateInput ? dateInput.value : '';
    }

    function updateBankDropdown() {
      const current = bankSelect.value;
      bankSelect.innerHTML = '<option value="">Select existing bank</option>';
      getAllBankNames().forEach((bank) => {
        const option = document.createElement('option');
        option.value = bank;
        const bal = roundMoney(state.bankBalances[bank]);
        const balLabel = Number.isFinite(bal) ? formatAmount(bal) : '0.00';
        option.textContent = bank + ' (Balance: NPR ' + balLabel + ')';
        bankSelect.appendChild(option);
      });
      // restore selection if still present
      if (current && getAllBankNames().indexOf(current) !== -1) {
        bankSelect.value = current;
      }
      refreshLayoutBankOptions();
    }

    function showBankBalanceForSelection() {
      const typed = bankNameInput.value.trim();
      const selected = bankSelect.value;
      const bankName = typed || selected;
      if (bankName) {
        bankBalanceDiv.style.display = 'block';
        const existing = Object.prototype.hasOwnProperty.call(state.bankBalances, bankName);
        let displayBalance = existing ? roundMoney(state.bankBalances[bankName]) : 0;

        // When editing the same bank, show the balance available for this cheque
        // (current stored balance + the old cheque amount being edited).
        const editing = editId !== null ? chequeById(editId) : null;
        if (editing && editing.bankName === bankName) {
          displayBalance = roundMoney(displayBalance + roundMoney(editing.amount));
          bankBalanceHint.textContent = 'Available balance for this bank (current balance + this cheque\'s original amount). The updated amount will be deducted on save.';
        } else if (typed) {
          bankBalanceHint.textContent = existing
            ? 'Existing bank detected. You can correct its current balance here before saving.'
            : 'Set an opening balance for this new bank (optional, defaults to 0).';
        } else {
          bankBalanceHint.textContent = 'Current balance for the selected bank. You can adjust it here if needed.';
        }

        bankBalanceInput.value = existing ? formatAmount(displayBalance) : (typed ? '' : formatAmount(displayBalance));
        bankBalanceInput.disabled = false;
      } else {
        bankBalanceDiv.style.display = 'none';
        bankBalanceInput.value = '';
        bankBalanceInput.disabled = false;
        bankBalanceHint.textContent = '';
      }
    }

    bankSelect.addEventListener('change', function () {
      if (bankSelect.value) {
        // if user picks an existing bank, clear typed name to avoid ambiguity
        bankNameInput.value = '';
      }
      showBankBalanceForSelection();
    });

    bankNameInput.addEventListener('input', function () {
      if (bankNameInput.value.trim()) {
        bankSelect.value = '';
      }
      showBankBalanceForSelection();
    });

    // Date mode (AD/BS)
    populateBsYearMonth();
    populateBsDays(1);
    // Pre-fill BS selectors to today's BS date (if convertible) for smoother toggling.
    (function initBsDefault() {
      const today = new Date();
      const todayIso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
      if (adIsoToBs(todayIso)) {
        setBsFromAdIso(todayIso);
      } else {
        if (bsYearSelect) bsYearSelect.value = '2081';
        if (bsMonthSelect) bsMonthSelect.value = '1';
        populateBsDays(1);
      }
      if (dateInput && !dateInput.value) dateInput.value = todayIso;
      setDateMode('AD');
      syncBsHint();
    })();

    function onDateModeChange(mode) {
      if (mode === 'BS') {
        const ad = dateInput ? dateInput.value : '';
        const ok = setBsFromAdIso(ad);
        if (!ok) {
          // fallback to today's BS date
          const today = new Date();
          const todayIso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
          if (!setBsFromAdIso(todayIso)) {
            if (bsYearSelect) bsYearSelect.value = '2081';
            if (bsMonthSelect) bsMonthSelect.value = '1';
            populateBsDays(1);
            syncBsHint();
          }
        }
        setDateMode('BS');
        syncBsHint();
      } else {
        setAdFromBs();
        setDateMode('AD');
      }
    }

    if (dateModeAD) dateModeAD.addEventListener('change', function () { if (dateModeAD.checked) onDateModeChange('AD'); });
    if (dateModeBS) dateModeBS.addEventListener('change', function () { if (dateModeBS.checked) onDateModeChange('BS'); });

    if (form) {
      form.addEventListener('input', renderPreview);
      form.addEventListener('change', renderPreview);
    }
    if (typeof window !== 'undefined' && window.addEventListener) {
      window.addEventListener('resize', function () {
        if (typeof requestAnimationFrame === 'function') requestAnimationFrame(renderPreview);
        else renderPreview();
      });
    }

    if (bsYearSelect) bsYearSelect.addEventListener('change', function () { populateBsDays(); syncBsHint(); });
    if (bsMonthSelect) bsMonthSelect.addEventListener('change', function () { populateBsDays(); syncBsHint(); });
    if (bsDaySelect) bsDaySelect.addEventListener('change', function () { syncBsHint(); });

    function resetForm() {
      form.reset();
      editId = null;
      formTitle.textContent = 'Create Cheque';
      submitBtn.textContent = 'Add Cheque';
      cancelEditBtn.style.display = 'none';
      chequeTypeInput.value = 'Bearer';
      bankBalanceDiv.style.display = 'none';
      bankBalanceInput.value = '';
      bankBalanceInput.disabled = false;
      bankBalanceHint.textContent = '';
      setDateMode('AD');
      // Keep BS selectors in sync with today's date for convenience.
      const todayIso = nowIsoDate();
      if (dateInput) dateInput.value = todayIso;
      if (adIsoToBs(todayIso)) {
        setBsFromAdIso(todayIso);
      }
      syncBsHint();
      updateBankDropdown();
      refreshLayoutBankOptions();
    }

    function rowNumberFor(id) {
      return state.cheques.findIndex((c) => c.id === id) + 1;
    }

    function startEdit(id) {
      const cheque = chequeById(id);
      if (!cheque) return;
      editId = cheque.id;
      bankNameInput.value = '';
      updateBankDropdown();
      bankSelect.value = cheque.bankName;
      payeeInput.value = cheque.payee;
      amountInput.value = cheque.amount;
      setFormDate(cheque.date, cheque.dateMode);
      chequeTypeInput.value = cheque.chequeType;
      ifscInput.value = cheque.ifsc;
      accountNoInput.value = cheque.accountNo;
      chequeNoInput.value = cheque.chequeNo;
      showBankBalanceForSelection();
      const rowNo = rowNumberFor(cheque.id);
      formTitle.textContent = 'Edit Cheque #' + rowNo;
      submitBtn.textContent = 'Update Cheque';
      cancelEditBtn.style.display = 'inline-block';
      setStatus('Editing cheque #' + rowNo + '. Make changes and click Update Cheque.', 'info');
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function matchesFilter(cheque, needle) {
      if (!needle) return true;
      return [cheque.bankName, cheque.payee, cheque.chequeNo, cheque.amount, cheque.chequeType]
        .some((value) => String(value == null ? '' : value).toLowerCase().indexOf(needle) !== -1);
    }

    function renderPayeeHistory() {
      if (!payeeHistory) return;
      payeeHistory.textContent = '';
      normalizeRecentPayees(state.recentPayees).forEach((name) => {
        const opt = document.createElement('option');
        opt.value = name;
        payeeHistory.appendChild(opt);
      });
    }

    function renderAmountWords() {
      if (!amountWordsHint) return;
      const description = describeAmount(amountInput ? amountInput.value : '');
      // describeAmount returns "NPR 1,234.50 \u2014 One Thousand ..."; the form shows the words.
      const split = description.indexOf(' \u2014 ');
      amountWordsHint.textContent = split === -1 ? '' : 'In words: ' + description.slice(split + 3);
    }

    /**
     * Live preview: builds exactly the element the printer receives (same layout, same
     * shrink-to-fit, same overflow marks), scaled to fit the card, so a leaf is never risked
     * on an unchecked layout.
     */
    // ---------------------------
    // Nudge all text: one offset that moves every printed field together
    // ---------------------------
    const nudgePanel = document.getElementById('nudgePanel');
    const nudgeStepEl = document.getElementById('nudgeStep');
    const nudgeXEl = document.getElementById('nudgeX');
    const nudgeYEl = document.getElementById('nudgeY');
    const nudgeReadEl = document.getElementById('nudgeRead');
    const nudgeProfileEl = document.getElementById('nudgeProfile');
    const DEFAULT_NUDGE_STEP = 0.0625;

    function nudgeProfileName() {
      const typed = bankNameInput ? bankNameInput.value.trim() : '';
      const selected = bankSelect ? bankSelect.value : '';
      return typed || selected || '__default__';
    }

    function nudgeStepInches() {
      const step = Number(nudgeStepEl && nudgeStepEl.value);
      return Number.isFinite(step) && step > 0 ? step : DEFAULT_NUDGE_STEP;
    }

    function currentNudge() {
      const profile = nudgeProfileName();
      return normalizeNudge(getLayout(state.layouts, profile === '__default__' ? null : profile).nudge);
    }

    function nudgeInchesText(value) {
      return (Math.abs(value) < 0.0005 ? 0 : value).toFixed(3);
    }

    function renderNudgeControls() {
      const nudge = currentNudge();
      const focused = typeof document.activeElement !== 'undefined' ? document.activeElement : null;
      if (nudgeXEl && focused !== nudgeXEl) nudgeXEl.value = nudgeInchesText(nudge.x);
      if (nudgeYEl && focused !== nudgeYEl) nudgeYEl.value = nudgeInchesText(nudge.y);
      if (nudgeReadEl) {
        const moved = nudge.x !== 0 || nudge.y !== 0;
        nudgeReadEl.textContent = 'X ' + nudgeInchesText(nudge.x) + ' in, Y ' + nudgeInchesText(nudge.y) + ' in (' +
          (nudge.x * 25.4).toFixed(1) + ' mm, ' + (nudge.y * 25.4).toFixed(1) + ' mm)' +
          (moved ? '' : ' - no shift');
      }
      if (nudgeProfileEl) {
        const profile = nudgeProfileName();
        nudgeProfileEl.textContent = profile === '__default__' ? 'Default (all banks)' : profile;
      }
    }

    // Store the offset on the current bank's layout profile, so it is per bank, persists,
    // and travels in Download Backup. The rest of that profile is left untouched.
    function setNudge(x, y) {
      const profile = nudgeProfileName();
      const next = normalizeNudge({ x, y });
      const existing = state.layouts && state.layouts[profile] && typeof state.layouts[profile] === 'object'
        ? state.layouts[profile] : {};
      const updated = Object.assign({}, existing);
      if (next.x === 0 && next.y === 0) delete updated.nudge;
      else updated.nudge = next;
      state.layouts = state.layouts || {};
      if (Object.keys(updated).length === 0) delete state.layouts[profile];
      else state.layouts[profile] = updated;
      persist();
      renderPreview();
    }

    function nudgeBy(dx, dy, multiplier) {
      const now = currentNudge();
      const step = nudgeStepInches() * (multiplier || 1);
      setNudge(now.x + dx * step, now.y + dy * step);
    }

    function readTypedNudge() {
      const now = currentNudge();
      const read = (el, fallback) => {
        if (!el) return fallback;
        const raw = String(el.value).trim();
        if (raw === '') return 0;
        const n = Number(raw);
        return Number.isFinite(n) ? n : fallback;
      };
      setNudge(read(nudgeXEl, now.x), read(nudgeYEl, now.y));
    }

    if (nudgePanel) {
      const wire = (id, handler) => {
        const el = document.getElementById(id);
        if (el) el.addEventListener('click', handler);
      };
      wire('nudgeUp', function () { nudgeBy(0, -1); });
      wire('nudgeDown', function () { nudgeBy(0, 1); });
      wire('nudgeLeft', function () { nudgeBy(-1, 0); });
      wire('nudgeRight', function () { nudgeBy(1, 0); });
      wire('nudgeZero', function () { setNudge(0, 0); });
      [nudgeXEl, nudgeYEl].forEach((el) => {
        if (!el) return;
        el.addEventListener('change', readTypedNudge);
        el.addEventListener('blur', readTypedNudge);
      });
      // Arrow keys while the arrows (or the panel itself) have focus: Shift nudges 4 steps.
      nudgePanel.addEventListener('keydown', function (e) {
        if (e.target === nudgeXEl || e.target === nudgeYEl) return;
        const mult = e.shiftKey ? 4 : 1;
        if (e.key === 'ArrowUp') nudgeBy(0, -1, mult);
        else if (e.key === 'ArrowDown') nudgeBy(0, 1, mult);
        else if (e.key === 'ArrowLeft') nudgeBy(-1, 0, mult);
        else if (e.key === 'ArrowRight') nudgeBy(1, 0, mult);
        else return;
        e.preventDefault();
      });
    }

    // ---------------------------
    // Nudge one field: click it in the preview, then arrow-key it
    // ---------------------------
    const fieldSelectEl = document.getElementById('fieldSelect');
    const fieldReadEl = document.getElementById('fieldRead');
    let selectedField = null;
    const MIN_HIT_IN = 0.3;
    // Which printed element each layout field draws as; a field that is not drawn (an A/C Payee
    // crossing on a Bearer cheque) gets no click target.
    const CHEQUE_FIELD_SELECTOR = {
      date: '.cheque-date',
      payee: '.cheque-payee',
      amountWords: '.cheque-amount-words',
      amount: '.cheque-amount',
      acPayee: '.cheque-ac-payee',
    };

    function previewLayout() {
      const profile = nudgeProfileName();
      return getLayout(state.layouts, profile === '__default__' ? null : profile);
    }

    function inchText(value) {
      const n = Number(value);
      return Number.isFinite(n) ? (Math.round(n * 1000) / 1000).toFixed(3) : '-';
    }

    function renderFieldNudge() {
      if (fieldSelectEl) fieldSelectEl.value = selectedField || '';
      if (!fieldReadEl) return;
      if (!selectedField) {
        fieldReadEl.textContent = 'No field selected.';
        return;
      }
      const field = previewLayout()[selectedField] || {};
      fieldReadEl.textContent = LAYOUT_FIELD_LABELS[selectedField] + ': left ' + inchText(field.left) +
        ' in, top ' + inchText(field.top) + ' in';
    }

    function setSelectedField(key) {
      selectedField = key || null;
      renderPreview();
    }

    /**
     * One click target per printed field, drawn inside the ink layer so the global nudge
     * transform carries the targets along with the text. Boxes come from the layout (not
     * from measured pixels), so they line up with what actually prints.
     */
    function mountFieldPicker(chequeEl, layout) {
      if (!chequeEl || !layout) return;
      const ink = chequeEl.querySelector('.cheque-ink');
      if (!ink) return;
      const layer = document.createElement('div');
      layer.className = 'cheque-hits';
      Object.keys(LAYOUT_FIELD_LABELS).forEach((key) => {
        if (!ink.querySelector(CHEQUE_FIELD_SELECTOR[key])) return;
        const field = layout[key] || {};
        const left = Number(field.left);
        const top = Number(field.top);
        if (!Number.isFinite(left) || !Number.isFinite(top)) return;
        const fontSizeIn = (Number(field.fontSize) || 14) / 96;
        const lines = key === 'amountWords' ? 2 : 1;
        // Grow each box to a minimum size so a single line of small text is easy to hit.
        const width = Math.max(Number(field.width) || 0, MIN_HIT_IN);
        const height = Math.max(fontSizeIn * 1.5 * lines, MIN_HIT_IN);
        const hit = document.createElement('div');
        hit.className = 'cheque-hit' + (key === selectedField ? ' is-selected' : '');
        hit.dataset.field = key;
        hit.dataset.label = LAYOUT_FIELD_LABELS[key];
        hit.style.left = left + 'in';
        hit.style.top = top + 'in';
        hit.style.width = width + 'in';
        hit.style.height = height + 'in';
        hit.setAttribute('role', 'button');
        hit.setAttribute('tabindex', '-1');
        hit.setAttribute('aria-label', 'Select ' + LAYOUT_FIELD_LABELS[key] + ' to nudge');
        hit.addEventListener('click', function (e) {
          e.stopPropagation();
          setSelectedField(key);
        });
        layer.appendChild(hit);
      });
      ink.appendChild(layer);
    }

    // The layout table shows the same profile: keep its Left/Top inputs in step.
    function syncLayoutFormField(key, left, top) {
      if (layoutFormProfile() !== nudgeProfileName()) return;
      const leftEl = document.getElementById('layout_' + key + '_left');
      const topEl = document.getElementById('layout_' + key + '_top');
      if (leftEl) leftEl.value = String(left);
      if (topEl) topEl.value = String(top);
    }

    function nudgeFieldBy(dx, dy, multiplier) {
      const key = selectedField;
      if (!key) return false;
      const profile = nudgeProfileName();
      const layout = getLayout(state.layouts, profile === '__default__' ? null : profile);
      const field = layout[key] || {};
      const left = Number(field.left);
      const top = Number(field.top);
      if (!Number.isFinite(left) || !Number.isFinite(top)) return false;
      const page = layout.page || {};
      const maxLeft = Math.max(0, (Number(page.width) || 0) - 0.05);
      const maxTop = Math.max(0, (Number(page.height) || 0) - 0.05);
      const step = nudgeStepInches() * (multiplier || 1);
      const round = (v) => Math.round(v * 10000) / 10000;
      // Keep the field on the leaf: a field that starts off the edge could never print.
      const nextLeft = round(Math.min(Math.max(left + dx * step, 0), maxLeft));
      const nextTop = round(Math.min(Math.max(top + dy * step, 0), maxTop));
      if (nextLeft === left && nextTop === top) return false;

      const existing = state.layouts && state.layouts[profile] && typeof state.layouts[profile] === 'object'
        ? state.layouts[profile] : {};
      const updated = Object.assign({}, existing);
      updated[key] = Object.assign({},
        existing[key] && typeof existing[key] === 'object' ? existing[key] : {},
        { left: nextLeft, top: nextTop });
      state.layouts = state.layouts || {};
      state.layouts[profile] = updated;
      persist();
      syncLayoutFormField(key, nextLeft, nextTop);
      renderPreview();
      return true;
    }

    if (fieldSelectEl) {
      fieldSelectEl.addEventListener('change', function () { setSelectedField(fieldSelectEl.value); });
    }
    const fieldClearBtn = document.getElementById('fieldClear');
    if (fieldClearBtn) {
      fieldClearBtn.addEventListener('click', function () { setSelectedField(null); });
    }
    [['fieldLeft', -1, 0], ['fieldRight', 1, 0], ['fieldUp', 0, -1], ['fieldDown', 0, 1]].forEach((spec) => {
      const el = document.getElementById(spec[0]);
      if (el) el.addEventListener('click', function () { nudgeFieldBy(spec[1], spec[2]); });
    });

    /**
     * Arrow keys move the selected field. Text inputs, selects and the global nudge panel
     * keep their own keys, so typing and the all-text nudge are never hijacked.
     */
    if (typeof document !== 'undefined' && document.addEventListener) {
      document.addEventListener('keydown', function (e) {
        if (!selectedField) return;
        if (e.key === 'Escape') { setSelectedField(null); return; }
        const active = document.activeElement;
        const tag = active && active.tagName ? String(active.tagName).toUpperCase() : '';
        if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA' || (active && active.isContentEditable)) return;
        if (nudgePanel && active && nudgePanel.contains(active)) return;
        const mult = e.shiftKey ? 4 : 1;
        let dx = 0;
        let dy = 0;
        if (e.key === 'ArrowLeft') dx = -1;
        else if (e.key === 'ArrowRight') dx = 1;
        else if (e.key === 'ArrowUp') dy = -1;
        else if (e.key === 'ArrowDown') dy = 1;
        else return;
        if (nudgeFieldBy(dx, dy, mult)) e.preventDefault();
      });
    }

    function renderPreview() {
      renderAmountWords();
      renderNudgeControls();
      renderFieldNudge();
      if (!previewStage || !previewScaler) return;
      const cheque = getFormCheque();
      const previewable = !!(String(cheque.payee).trim() || String(cheque.amount).trim());
      previewScaler.innerHTML = '';
      if (!previewable) {
        previewStage.style.height = '';
        previewScaler.style.transform = '';
        if (previewMeta) previewMeta.textContent = '';
        if (previewNote) {
          previewNote.className = 'small-note mb-0 text-muted';
          previewNote.textContent = 'Enter a payee and an amount to see the cheque as it will print.';
        }
        return;
      }

      const layout = getLayout(state.layouts, cheque.bankName);
      const pageSize = getPageSize(state.layouts, cheque.bankName);
      const built = buildChequePrintElement(cheque, layout, pageSize);
      const chequeEl = built.page.querySelector('.cheque');
      if (!chequeEl) return;
      previewScaler.appendChild(chequeEl);
      mountFieldPicker(chequeEl, layout);

      const pxPerIn = 96;
      const widthPx = pageSize.width * pxPerIn;
      const heightPx = pageSize.height * pxPerIn;
      const room = previewStage.clientWidth - 16;
      const scale = room > 0 ? Math.min(1, room / widthPx) : 1;
      previewScaler.style.width = widthPx + 'px';
      previewScaler.style.height = heightPx + 'px';
      previewScaler.style.transform = 'scale(' + Math.round(scale * 1000) / 1000 + ')';
      previewStage.style.height = Math.round(heightPx * scale + 16) + 'px';

      const printer = normalizePrinter(state.printer);
      if (previewMeta) {
        previewMeta.textContent = pageSize.width + ' \u00d7 ' + pageSize.height + ' in leaf on ' +
          (printer.paper === 'cheque' ? 'cheque-size paper' : printer.paper + ' portrait') +
          (printer.rotate === 90 ? ', rotated 90\u00b0' : '');
      }

      const notes = [];
      built.warnings.forEach((w) => notes.push(w));
      validateLayout(layout, printer).warnings.forEach((w) => notes.push(w));
      if (String(cheque.date).trim()) {
        const dateCheck = resolveChequeDate(cheque.date, cheque.dateMode);
        if (!dateCheck.ok) notes.push(dateCheck.error || 'The date cannot be printed.');
      }
      if (!previewNote) return;
      if (notes.length) {
        previewNote.className = 'small-note mb-0 text-danger';
        previewNote.textContent = 'Check before printing: ' + notes.slice(0, 2).join(' ');
      } else {
        previewNote.className = 'small-note mb-0 text-muted';
        previewNote.textContent = 'Ready to print. Run a plain-paper test print before using a real leaf.';
      }
    }

    function renderCheques() {
      renderPreview();
      renderPayeeHistory();
      tbody.innerHTML = '';
      const needle = (filterInput && filterInput.value ? filterInput.value : '').trim().toLowerCase();
      const rows = state.cheques
        .map((cheque, index) => ({ cheque, index }))
        .filter((row) => matchesFilter(row.cheque, needle));
      const sortMode = (sortSelect && sortSelect.value) || 'record';
      if (sortMode !== 'record') rows.sort((a, b) => compareCheques(a.cheque, b.cheque, sortMode));

      if (state.cheques.length === 0 || rows.length === 0) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 9;
        td.className = 'text-muted text-center py-3';
        td.textContent = state.cheques.length === 0
          ? 'No cheques yet. Add a cheque above, or load sample data.'
          : 'No cheques match "' + (filterInput ? filterInput.value.trim() : '') + '".';
        tr.appendChild(td);
        tbody.appendChild(tr);
        if (selectAll) selectAll.checked = false;
        return;
      }

      rows.forEach(({ cheque, index }) => {
        const tr = document.createElement('tr');

        const tdSelect = document.createElement('td');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'form-check-input cheque-select';
        cb.dataset.id = cheque.id;
        cb.setAttribute('aria-label', 'Select cheque ' + (index + 1) + ' for ' + cheque.bankName);
        tdSelect.appendChild(cb);
        tr.appendChild(tdSelect);

        const printed = formatPrintedAt(cheque.printedAt);
        const values = [
          String(index + 1),
          cheque.bankName,
          cheque.payee,
          'NPR ' + formatAmount(cheque.amount),
          formatChequeDate(cheque.date, cheque.dateMode) + (cheque.dateMode === 'BS' ? ' (BS)' : ' (AD)'),
          cheque.chequeType,
          printed || '—',
        ];
        values.forEach((v, valueIndex) => {
          const td = document.createElement('td');
          td.textContent = v;
          if (valueIndex === 6) {
            td.className = printed ? 'printed-cell text-success' : 'printed-cell text-muted';
            td.title = printed ? 'Marked as printed when the print dialog opened.' : 'Not printed yet.';
          }
          tr.appendChild(td);
        });

        const tdActions = document.createElement('td');
        tdActions.className = 'actions-cell';
        const id = cheque.id;

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn btn-warning btn-sm me-1 mb-1';
        editBtn.textContent = 'Edit';
        editBtn.addEventListener('click', () => startEdit(id));

        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'btn btn-danger btn-sm me-1 mb-1';
        deleteBtn.textContent = 'Delete';
        deleteBtn.addEventListener('click', () => deleteCheque(id));

        const printBtn = document.createElement('button');
        printBtn.type = 'button';
        printBtn.className = 'btn btn-info btn-sm mb-1';
        printBtn.textContent = 'Print';
        printBtn.addEventListener('click', () => printCheques([id]));

        tdActions.appendChild(editBtn);
        tdActions.appendChild(deleteBtn);
        tdActions.appendChild(printBtn);
        tr.appendChild(tdActions);

        tbody.appendChild(tr);
      });

      if (selectAll) {
        const boxes = Array.from(tbody.querySelectorAll('.cheque-select'));
        selectAll.checked = boxes.length > 0 && boxes.every((b) => b.checked);
      }
    }

    function deleteCheque(id) {
      const cheque = chequeById(id);
      if (!cheque) return;
      const rowNo = rowNumberFor(id);
      const ok = window.confirm('Delete cheque #' + rowNo + ' for "' + cheque.payee + '"?' +
        (formatPrintedAt(cheque.printedAt) ? '\n\nIt is marked as printed (' + formatPrintedAt(cheque.printedAt) + ').' : ''));
      if (!ok) return;

      state.bankBalances = computeBalancesAfterDelete(state.bankBalances, cheque);
      state.cheques = state.cheques.filter((c) => c.id !== id);

      const deletedWhileEditing = editId === id;
      if (deletedWhileEditing) resetForm();

      updateBankDropdown();
      renderCheques();
      persistThen(deletedWhileEditing
        ? 'The cheque being edited was deleted. Bank balance restored.'
        : 'Cheque deleted. Bank balance restored.');
    }

    function getFormCheque() {
      const typedBank = bankNameInput.value.trim();
      const selectedBank = bankSelect.value;
      const bankName = typedBank || selectedBank;
      const dateMode = getSelectedDateMode();
      const date = readCanonicalDateFromForm();
      return normalizeCheque({
        bankName,
        payee: payeeInput.value,
        amount: amountInput.value,
        date,
        dateMode,
        chequeType: chequeTypeInput.value,
        ifsc: ifscInput.value,
        accountNo: accountNoInput.value,
        chequeNo: chequeNoInput.value,
      });
    }

    form.addEventListener('submit', function (e) {
      e.preventDefault();

      const cheque = getFormCheque();
      const validation = validateCheque(cheque, { rawAmount: amountInput.value });
      if (!validation.ok) {
        // Make BS date error clearer
        if (!cheque.date && cheque.dateMode === 'BS') {
          const idx = validation.errors.indexOf('Date is required.');
          if (idx !== -1) validation.errors[idx] = 'A valid BS date is required (check year/month/day).';
        }
        setStatus(validation.errors.join(' '), 'error');
        // focus first invalid field
        if (!cheque.bankName) bankNameInput.focus();
        else if (!cheque.payee) payeeInput.focus();
        else if (!isValidAmount(cheque.amount)) amountInput.focus();
        else if (!cheque.date) {
          if (cheque.dateMode === 'BS' && bsYearSelect) bsYearSelect.focus();
          else if (dateInput) dateInput.focus();
        }
        return;
      }

      const editing = editId !== null ? chequeById(editId) : null;
      if (editId !== null && !editing) {
        setStatus('The cheque being edited no longer exists.', 'error');
        resetForm();
        return;
      }

      // Same bank + same cheque number on another record usually means the same leaf twice.
      const duplicate = findDuplicateCheque(state.cheques, cheque, editing ? editing.id : null);
      if (duplicate) {
        const printedLabel = formatPrintedAt(duplicate.printedAt);
        const proceed = window.confirm(
          'Cheque No ' + cheque.chequeNo + ' is already recorded for ' + duplicate.bankName +
          ' (row ' + rowNumberFor(duplicate.id) + (printedLabel ? ', marked printed ' + printedLabel : '') + ').\n\n' +
          'Recording the same cheque number twice is usually a mistake. Save it anyway?'
        );
        if (!proceed) return;
      }

      const amountNum = roundMoney(cheque.amount);
      const openingBalanceRaw = bankBalanceInput.value == null ? '' : String(bankBalanceInput.value).trim();
      const openingBalance = roundMoney(parseAmount(openingBalanceRaw));
      const hasOpening = openingBalanceRaw !== '' && Number.isFinite(openingBalance);

      if (!editing) {
        // ADD: computeBalancesAfterAdd owns the "new bank vs existing bank" rule.
        const bankExists = Object.prototype.hasOwnProperty.call(state.bankBalances, cheque.bankName);
        const baseBalances = Object.assign({}, state.bankBalances);
        if (bankExists && hasOpening) baseBalances[cheque.bankName] = openingBalance;
        const available = bankExists
          ? roundMoney(baseBalances[cheque.bankName] || 0)
          : roundMoney(hasOpening ? openingBalance : 0);

        if (amountNum > available) {
          const proceed = window.confirm(
            'Warning: cheque amount (NPR ' + formatAmount(amountNum) + ') exceeds the current balance (NPR ' + formatAmount(available) + ') for ' + cheque.bankName + '.\n\nDo you want to continue anyway?'
          );
          if (!proceed) return;
        }

        state.bankBalances = computeBalancesAfterAdd(baseBalances, cheque.bankName, hasOpening ? openingBalance : 0, amountNum);
        state.cheques = state.cheques.concat([cheque]);
        state.recentPayees = pushRecentPayee(state.recentPayees, cheque.payee, RECENT_PAYEE_LIMIT);
        resetForm();
        renderCheques();
        persistThen('Cheque added.');
        return;
      }

      // EDIT
      const baseBalances = Object.assign({}, state.bankBalances);
      const targetBankExists = Object.prototype.hasOwnProperty.call(baseBalances, cheque.bankName);
      if (!targetBankExists) {
        // Brand new bank: initialize from opening balance input.
        baseBalances[cheque.bankName] = hasOpening ? openingBalance : 0;
      } else if (cheque.bankName !== editing.bankName && hasOpening) {
        // Editing to a different existing bank: allow the balance field to correct that bank.
        baseBalances[cheque.bankName] = openingBalance;
      } else if (cheque.bankName === editing.bankName && hasOpening) {
        // Same-bank edit: the field shows the available balance (stored balance + original amount),
        // so convert it back to a stored balance before restore+deduct.
        baseBalances[cheque.bankName] = roundMoney(openingBalance - roundMoney(editing.amount));
      }

      const availableForNew = (editing.bankName === cheque.bankName)
        ? roundMoney((baseBalances[editing.bankName] || 0) + roundMoney(editing.amount))
        : roundMoney(baseBalances[cheque.bankName] || 0);

      if (amountNum > availableForNew) {
        const proceed = window.confirm(
          'Warning: cheque amount (NPR ' + formatAmount(amountNum) + ') exceeds the available balance (NPR ' + formatAmount(availableForNew) + ') for ' + cheque.bankName + '.\n\nDo you want to continue anyway?'
        );
        if (!proceed) return;
      }

      // Keep the record's identity and print stamp; only the form fields change.
      const updated = Object.assign({}, editing, cheque, { id: editing.id, printedAt: editing.printedAt });
      state.bankBalances = computeBalancesAfterEdit(baseBalances, editing, updated);
      state.cheques = state.cheques.map((c) => (c.id === editing.id ? updated : c));
      state.recentPayees = pushRecentPayee(state.recentPayees, updated.payee, RECENT_PAYEE_LIMIT);
      resetForm();
      renderCheques();
      persistThen('Cheque updated.');
    });

    cancelEditBtn.addEventListener('click', function () {
      resetForm();
      setStatus('Edit cancelled.', 'info');
    });

    const CHEQUE_FONT = "'Courier New', Courier, monospace";
    const PX_PER_IN = 96;
    let measureCtx = null;

    function measurerAt(fontPx) {
      return function (str) {
        measureCtx.font = fontPx + 'px ' + CHEQUE_FONT;
        return measureCtx.measureText(str).width;
      };
    }

    // Keep the text baseline on the cheque's writing line when the font is shrunk.
    function baselineShiftPx(startPx, size) {
      return (startPx - size) * BASELINE_EM;
    }

    // Shrink a single-line field so long text never spills into neighbouring fields.
    // Returns { fits } so the caller can warn when even the minimum size is too wide.
    function fitSingleLine(el, text, fieldLayout) {
      el.classList.add('cheque-single-line');
      el.textContent = text;
      const widthPx = Number(fieldLayout.width) * PX_PER_IN;
      const startPx = Number(fieldLayout.fontSize) || 14;
      if (!(widthPx > 0) || !measureCtxAvailable()) return { fits: true, size: startPx };
      const fitted = fitTextDetailed(text, { startPx, widthPx, maxLines: 1, measureAt: measurerAt });
      el.style.fontSize = fitted.size + 'px';
      if (fitted.size < startPx) el.style.paddingTop = baselineShiftPx(startPx, fitted.size) + 'px';
      if (!fitted.fits) {
        el.classList.add('is-overflow');
        el.dataset.overflow = '1';
      }
      return fitted;
    }

    // One character per pre-printed date box, centred in the box.
    function fillDateBoxes(el, text, boxWidthIn) {
      el.textContent = '';
      el.classList.add('cheque-single-line');
      String(text).split('').forEach((ch) => {
        const box = document.createElement('span');
        box.className = 'cheque-date-box';
        box.style.width = boxWidthIn + 'in';
        box.textContent = ch;
        el.appendChild(box);
      });
    }

    function measureCtxAvailable() {
      try {
        if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
      } catch (e) { measureCtx = null; }
      return !!measureCtx;
    }

    // Amount in words: max 2 lines; line 2 is placed `lineHeight` inches below line 1.
    function fillAmountWords(el, text, fieldLayout) {
      el.textContent = '';
      const widthPx = Number(fieldLayout.width) * PX_PER_IN;
      const indentPx = (Number(fieldLayout.indent) || 0) * PX_PER_IN;
      const line2Px = Number(fieldLayout.line2Width) > 0 ? Number(fieldLayout.line2Width) * PX_PER_IN : widthPx;
      const startPx = Number(fieldLayout.fontSize) || 14;
      let size = startPx;
      let lines = [text];
      let fits = true;
      if (widthPx > 0 && measureCtxAvailable()) {
        const fitted = fitTextDetailed(text, { startPx, widthPx, otherWidthPx: line2Px, maxLines: 2, indentPx, measureAt: measurerAt });
        size = fitted.size;
        fits = fitted.fits;
        lines = wrapTextLines(text, widthPx - indentPx, line2Px, measurerAt(size));
      }
      el.style.fontSize = size + 'px';
      if (!fits) {
        el.classList.add('is-overflow');
        el.dataset.overflow = '1';
      }
      // Baseline-to-baseline distance between the two "Rupees" lines.
      const gapPx = Number(fieldLayout.lineHeight) > 0 ? Number(fieldLayout.lineHeight) * PX_PER_IN : size * 1.2;
      lines.forEach((line, i) => {
        const lineEl = document.createElement('div');
        lineEl.className = 'cheque-words-line';
        lineEl.textContent = line;
        if (i === 0) {
          if (indentPx) lineEl.style.paddingLeft = indentPx + 'px';
          if (size < startPx) lineEl.style.marginTop = baselineShiftPx(startPx, size) + 'px';
        } else {
          lineEl.style.marginTop = (gapPx - size * 1.2) + 'px';
        }
        el.appendChild(lineEl);
      });
      return { fits, size };
    }

    /**
     * Builds one cheque page. Returns { page, warnings } where warnings describe text that
     * could not be made to fit (so the user hears about it before the leaf is wasted).
     */
    function buildChequePrintElement(cheque, layout, pageSize) {
      const warnings = [];
      const page = document.createElement('div');
      page.className = 'cheque-page';
      page.style.width = pageSize.width + 'in';
      page.style.height = pageSize.height + 'in';

      const chequeEl = document.createElement('div');
      chequeEl.className = 'cheque';
      chequeEl.style.width = pageSize.width + 'in';
      chequeEl.style.height = pageSize.height + 'in';

      // Every printed field sits in one ink layer so "Nudge all text" can move them
      // together - in the preview and in print - without moving the leaf itself.
      const inkEl = document.createElement('div');
      inkEl.className = 'cheque-ink';
      const nudge = normalizeNudge(layout.nudge);
      if (nudge.x !== 0 || nudge.y !== 0) {
        inkEl.style.transform = 'translate(' + nudge.x + 'in, ' + nudge.y + 'in)';
      }
      chequeEl.appendChild(inkEl);

      // A/C Payee crossing
      if (cheque.chequeType === 'A/c Payee') {
        const ac = document.createElement('div');
        ac.className = 'cheque-ac-payee';
        ac.textContent = 'A/C PAYEE ONLY';
        applyLayoutToElement(ac, layout.acPayee);
        inkEl.appendChild(ac);
      }

      const dateEl = document.createElement('div');
      dateEl.className = 'cheque-field cheque-date';
      applyLayoutToElement(dateEl, layout.date);
      const dateText = applyDateFormat(formatChequeDate(cheque.date, cheque.dateMode), layout.date.format);
      if (Number(layout.date.boxWidth) > 0) {
        const boxes = dateDigitCount(layout.date.format);
        if (dateText.length !== boxes) {
          warnings.push('The date prints ' + dateText.length + ' characters but the layout has ' + boxes + ' date boxes.');
        }
        fillDateBoxes(dateEl, dateText, Number(layout.date.boxWidth));
      } else {
        const dateFit = fitSingleLine(dateEl, dateText, layout.date);
        if (!dateFit.fits) warnings.push('The date is too wide for its field even at the smallest font size.');
      }
      inkEl.appendChild(dateEl);

      const payeeEl = document.createElement('div');
      payeeEl.className = 'cheque-field cheque-payee';
      applyLayoutToElement(payeeEl, layout.payee);
      const stars = !!(layout.style && layout.style.stars);
      const payeeFit = fitSingleLine(payeeEl, stars ? withStars(cheque.payee) : cheque.payee, layout.payee);
      if (!payeeFit.fits) warnings.push('The payee name is too long to fit its field; it may overlap the amount.');
      inkEl.appendChild(payeeEl);

      const wordsEl = document.createElement('div');
      wordsEl.className = 'cheque-field cheque-amount-words';
      applyLayoutToElement(wordsEl, layout.amountWords);
      const words = numberToWords(cheque.amount);
      const wordsFit = fillAmountWords(wordsEl, stars ? withStars(words) : words, layout.amountWords);
      if (!wordsFit.fits) warnings.push('The amount in words needs more than two lines at the smallest font size.');
      inkEl.appendChild(wordsEl);

      const amountEl = document.createElement('div');
      amountEl.className = 'cheque-field cheque-amount';
      applyLayoutToElement(amountEl, layout.amount);
      const amountFit = fitSingleLine(amountEl, formatChequeAmount(cheque.amount, stars), layout.amount);
      if (!amountFit.fits) warnings.push('The amount in figures is too wide for its field.');
      inkEl.appendChild(amountEl);

      page.appendChild(chequeEl);
      return { page, warnings };
    }

    let pendingPrintCleanup = null;
    let printFallbackTimer = null;

    function cleanupAfterPrint() {
      printableArea.innerHTML = '';
      printableArea.classList.remove('is-printing', 'cheque-test');
      document.body.classList.remove('printing-cheques');
      const pageStyle = document.getElementById('cheque-print-page-style');
      if (pageStyle) pageStyle.remove();
      if (cleanupAfterPrint._originalTitle != null) {
        document.title = cleanupAfterPrint._originalTitle;
        cleanupAfterPrint._originalTitle = null;
      }
      if (pendingPrintCleanup) {
        window.removeEventListener('afterprint', pendingPrintCleanup);
        pendingPrintCleanup = null;
      }
      if (printFallbackTimer) {
        clearTimeout(printFallbackTimer);
        printFallbackTimer = null;
      }
    }

    /**
     * items: [{ cheque, layout, pageSize }]. Each cheque gets its own named @page so cheques
     * from banks with different leaf sizes print correctly in one job. Geometry comes from
     * buildPrintPlan() so it can be tested outside the browser.
     */
    function printPages(items, options) {
      if (pendingPrintCleanup || document.body.classList.contains('printing-cheques')) cleanupAfterPrint();

      printableArea.innerHTML = '';
      const printer = (options && options.printer) || state.printer;
      const plan = buildPrintPlan(items, printer);
      if (plan.pages.length === 0) {
        setStatus('Nothing to print.', 'error');
        return null;
      }

      const warnings = [];
      plan.pages.forEach((pagePlan) => {
        pagePlan.layoutCheck.warnings.forEach((w) => warnings.push(w));
        const built = buildChequePrintElement(pagePlan.cheque, pagePlan.layout, pagePlan.pageSize);
        built.warnings.forEach((w) => warnings.push(w));
        const pageEl = built.page;
        pageEl.style.width = pagePlan.sheet.width + 'in';
        // Size the page box to the ink, not to the paper. A box as tall as the sheet spills a
        // blank page whenever the paper in the print dialog is even slightly shorter than the
        // sheet the app assumed (Letter instead of A4, or a driver that reports smaller
        // margins). The cheque only occupies `top .. top + leaf extent`, so the box needs no
        // more than that, and it then fits any paper the dialog hands us.
        pageEl.style.height = printedPageBoxHeight(pagePlan) + 'in';
        const chequeEl = pageEl.querySelector('.cheque');
        const place = pagePlan.placement;
        chequeEl.style.position = place.position;
        chequeEl.style.left = place.left;
        chequeEl.style.top = place.top;
        if (place.transform) {
          chequeEl.style.transformOrigin = place.transformOrigin;
          chequeEl.style.transform = place.transform;
        }
        if (pagePlan.pageName) pageEl.style.setProperty('page', pagePlan.pageName);
        printableArea.appendChild(pageEl);
      });

      // Defensive: print CSS hides .container; ensure the print area is not inside it.
      const appContainer = document.querySelector('.container');
      if (appContainer && appContainer.contains(printableArea)) {
        appContainer.insertAdjacentElement('afterend', printableArea);
      }

      printableArea.classList.add('is-printing');
      printableArea.classList.toggle('cheque-test', !!(options && options.test));
      document.body.classList.add('printing-cheques');

      // Temporarily clear title to reduce browser header/footer text in print dialogs.
      cleanupAfterPrint._originalTitle = document.title;
      document.title = ' ';

      // Inject @page rules only during cheque printing so normal Ctrl+P is unaffected.
      // The unnamed @page uses the first sheet's size (fallback for browsers without named pages).
      const pageStyle = document.createElement('style');
      pageStyle.id = 'cheque-print-page-style';
      pageStyle.textContent = '@media print { @page { size: ' + plan.fallbackCss + '; margin: 0; } ' +
        plan.pageRules.join(' ') + ' body { margin: 0 !important; padding: 0 !important; } }';
      document.head.appendChild(pageStyle);

      pendingPrintCleanup = function () {
        cleanupAfterPrint();
      };
      window.addEventListener('afterprint', pendingPrintCleanup, { once: true });

      // Give the browser a frame to lay out before printing.
      requestAnimationFrame(() => {
        requestAnimationFrame(() => {
          try {
            window.print();
          } catch (err) {
            cleanupAfterPrint();
            setStatus('Printing failed. Please try again from your browser print menu.', 'error');
            return;
          }
          // Fallback if afterprint never fires (rare); long delay so the dialog is not affected.
          printFallbackTimer = setTimeout(() => {
            printFallbackTimer = null;
            if (document.body.classList.contains('printing-cheques') && !window.matchMedia('print').matches) {
              cleanupAfterPrint();
            }
          }, 60000);
        });
      });

      return { plan, warnings: uniqueStrings(warnings) };
    }

    // Notes the print so the same leaf is not printed twice without a warning.
    function markPrinted(ids) {
      if (!ids || ids.length === 0) return;
      const stamp = new Date().toISOString();
      state.cheques = state.cheques.map((c) => (ids.indexOf(c.id) !== -1 ? Object.assign({}, c, { printedAt: stamp }) : c));
      renderCheques();
      persist();
    }

    function printCheques(ids) {
      const cheques = (ids || []).map((id) => chequeById(id)).filter(Boolean);
      if (cheques.length === 0) {
        setStatus('No valid cheques to print.', 'error');
        return;
      }

      // Never silently print an AD date for a record that says BS.
      const unconvertible = cheques
        .map((cheque) => ({ cheque, date: resolveChequeDate(cheque.date, cheque.dateMode) }))
        .filter((row) => !row.date.ok);
      if (unconvertible.length > 0) {
        setStatus('Cannot print: ' + unconvertible[0].date.reason +
          ' Set the date mode to AD, or choose a date inside 2000-2199 BS.', 'error');
        return;
      }

      const alreadyPrinted = cheques.filter((c) => c.printedAt);
      if (alreadyPrinted.length > 0) {
        const preview = alreadyPrinted.slice(0, 3)
          .map((c) => '#' + rowNumberFor(c.id) + ' (' + formatPrintedAt(c.printedAt) + ')')
          .join(', ');
        const proceed = window.confirm(
          alreadyPrinted.length + ' of the selected cheque(s) are already marked as printed: ' + preview +
          (alreadyPrinted.length > 3 ? ', …' : '') + '.\n\nPrint them again?'
        );
        if (!proceed) return;
      }

      const items = cheques.map((cheque) => ({
        cheque,
        layout: getLayout(state.layouts, cheque.bankName),
        pageSize: getPageSize(state.layouts, cheque.bankName),
      }));

      const result = printPages(items);
      if (!result) return;

      if (result.warnings.length === 0) {
        setStatus('Sending ' + cheques.length + ' cheque(s) to the printer.', 'info');
      } else {
        setStatus('Check before printing: ' + result.warnings.slice(0, 3).join(' ') +
          (result.warnings.length > 3 ? ' (+' + (result.warnings.length - 3) + ' more)' : ''), 'warn');
      }
      markPrinted(cheques.map((c) => c.id));
    }

    document.getElementById('printSelectedBtn').addEventListener('click', function () {
      const selected = Array.from(document.querySelectorAll('.cheque-select:checked'))
        .map((cb) => cb.dataset.id)
        .filter((id) => state.cheques.some((c) => c.id === id));

      if (selected.length === 0) {
        setStatus('Select at least one cheque to print.', 'error');
        return;
      }
      printCheques(selected);
    });

    if (selectAll) {
      selectAll.addEventListener('change', function () {
        Array.from(tbody.querySelectorAll('.cheque-select')).forEach((cb) => { cb.checked = selectAll.checked; });
      });
    }

    if (filterInput) {
      filterInput.addEventListener('input', renderCheques);
    }

    if (sortSelect) {
      sortSelect.addEventListener('change', renderCheques);
    }

    // ---------------------------
    // Export (records only)
    // ---------------------------

    document.getElementById('exportPdfBtn').addEventListener('click', function () {
      if (state.cheques.length === 0) {
        setStatus('There are no cheque records to export.', 'error');
        return;
      }
      if (!window.jspdf || !window.jspdf.jsPDF) {
        setStatus('PDF export library did not load. Reload the page and try again.', 'error');
        return;
      }
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF();
      doc.setFontSize(16);
      doc.text('Cheque Records', 14, 14);

      const tableData = buildExportRows(state.cheques).map((row) => ([
        row['#'],
        stripControl(row.Bank),
        stripControl(row.Payee),
        'NPR ' + row['Amount (NPR)'],
        row['Date (Display)'] + ' (' + row['Date Mode'] + ')',
        stripControl(row.Type),
        row['Cheque No'] || '-',
        row.Printed || '-',
      ]));

      if (typeof doc.autoTable !== 'function') {
        setStatus('PDF table plugin did not load. Reload the page and try again.', 'error');
        return;
      }

      doc.autoTable({
        startY: 22,
        head: [['#', 'Bank', 'Payee', 'Amount', 'Date', 'Type', 'Cheque No', 'Printed']],
        body: tableData,
        theme: 'grid',
        styles: { fontSize: 9, cellPadding: 2, overflow: 'linebreak' },
        headStyles: { fillColor: [30, 64, 136], textColor: 255 },
      });

      doc.save('cheque_records.pdf');
      setStatus('PDF exported (records only — use Download Backup for a restorable copy).', 'success');
    });

    document.getElementById('exportExcelBtn').addEventListener('click', function () {
      if (state.cheques.length === 0) {
        setStatus('There are no cheque records to export.', 'error');
        return;
      }
      if (typeof XLSX === 'undefined') {
        setStatus('Excel export library did not load. Reload the page and try again.', 'error');
        return;
      }
      const rows = buildExportRows(state.cheques).map((row) => {
        const safe = {};
        Object.keys(row).forEach((k) => { safe[k] = sanitizeForCell(row[k]); });
        return safe;
      });
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Cheques');
      XLSX.writeFile(wb, 'cheque_records.xlsx');
      setStatus('Excel exported (records only — use Download Backup for a restorable copy).', 'success');
    });

    // ---------------------------
    // Full backup / restore
    // ---------------------------

    const backupBtn = document.getElementById('backupBtn');
    if (backupBtn) {
      backupBtn.addEventListener('click', function () {
        const json = createBackup(state);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = 'cheque-backup-' + nowIsoDate() + '.json';
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
        setStatus('Backup downloaded: records, balances, layout profiles and printer settings.', 'success');
      });
    }

    const restoreBtn = document.getElementById('restoreBtn');
    const restoreFile = document.getElementById('restoreFile');
    if (restoreBtn && restoreFile) {
      restoreBtn.addEventListener('click', function () { restoreFile.click(); });
      restoreFile.addEventListener('change', function () {
        const file = restoreFile.files && restoreFile.files[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = function () {
          restoreFile.value = '';
          const imported = importBackup(String(reader.result == null ? '' : reader.result));
          if (!imported.ok) {
            setStatus('Restore failed: ' + imported.errors.join(' '), 'error');
            return;
          }
          const ok = window.confirm(
            'Restore ' + imported.state.cheques.length + ' cheque(s), ' +
            Object.keys(imported.state.layouts).length + ' layout profile(s) and the printer settings from this file?\n\n' +
            'This replaces everything currently stored in this browser.'
          );
          if (!ok) return;
          state = imported.state;
          editId = null;
          resetForm();
          renderCheques();
          fillPrinterForm();
          fillLayoutForm(layoutBankSelect && layoutBankSelect.value ? layoutBankSelect.value : '__default__');
          persistThen('Backup restored.');
        };
        reader.onerror = function () {
          restoreFile.value = '';
          setStatus('Restore failed: the file could not be read.', 'error');
        };
        reader.readAsText(file);
      });
    }

    // ---------------------------
    // Sample data / clear / layout
    // ---------------------------

    const loadSampleBtn = document.getElementById('loadSampleBtn');
    if (loadSampleBtn) {
      loadSampleBtn.addEventListener('click', function () {
        const ok = window.confirm(
          'Load sample cheque data?\n\nThis replaces the current cheque records and bank balances. ' +
          'Your saved print layout profiles and printer settings are kept.'
        );
        if (!ok) return;
        state = Object.assign(emptyState(), sampleState(), { layouts: state.layouts || {}, printer: state.printer });
        editId = null;
        resetForm();
        renderCheques();
        persistThen('Sample data loaded (layout profiles kept).');
      });
    }

    const clearDataBtn = document.getElementById('clearDataBtn');
    if (clearDataBtn) {
      clearDataBtn.addEventListener('click', function () {
        const ok = window.confirm(
          'Clear all cheque records and bank balances from this browser? This cannot be undone.\n\n' +
          'Layout profiles are kept. Download a backup first if you may need these records.'
        );
        if (!ok) return;
        // Payee names are customer data, so clearing records clears the autocomplete too.
        state = {
          cheques: [], bankBalances: {}, layouts: state.layouts || {}, recentPayees: [],
          printer: state.printer,
        };
        editId = null;
        clearState();
        resetForm();
        renderCheques();
        persistThen('All cheque records and balances cleared. Layout profiles kept.');
      });
    }
    // Layout settings (per bank / default)
    const layoutBankSelect = document.getElementById('layoutBank');
    const layoutFields = ['date', 'payee', 'amountWords', 'amount', 'acPayee'];
    const layoutProps = ['top', 'left', 'right', 'width', 'fontSize', 'boxWidth', 'lineHeight', 'indent', 'line2Width', 'rotate'];

    function refreshLayoutBankOptions() {
      if (!layoutBankSelect) return;
      const current = layoutBankSelect.value || '__default__';
      layoutBankSelect.innerHTML = '<option value="__default__">Default (all banks)</option>';
      getAllBankNames().forEach((bank) => {
        const opt = document.createElement('option');
        opt.value = bank;
        opt.textContent = bank;
        layoutBankSelect.appendChild(opt);
      });
      if (Array.from(layoutBankSelect.options).some(o => o.value === current)) {
        layoutBankSelect.value = current;
      }
    }

    function readLayoutForm() {
      const layout = {};
      layoutFields.forEach((field) => {
        layout[field] = {};
        layoutProps.forEach((prop) => {
          const el = document.getElementById('layout_' + field + '_' + prop);
          if (!el) return;
          const raw = el.value.trim();
          if (raw === '') {
            layout[field][prop] = null;
          } else {
            const n = Number(raw);
            layout[field][prop] = Number.isFinite(n) ? n : null;
          }
        });
        // align
        const alignEl = document.getElementById('layout_' + field + '_align');
        if (alignEl) layout[field].align = alignEl.value;
      });
      const dateFormatEl = document.getElementById('layout_date_format');
      if (dateFormatEl) layout.date.format = DATE_FORMATS.indexOf(dateFormatEl.value) !== -1 ? dateFormatEl.value : DATE_FORMATS[0];
      const starsEl = document.getElementById('layout_style_stars');
      layout.style = { stars: starsEl ? starsEl.checked : DEFAULT_LAYOUT.style.stars };

      // Page size (cheque leaf size)
      const pageWidthEl = document.getElementById('layout_page_width');
      const pageHeightEl = document.getElementById('layout_page_height');
      layout.page = {
        width: pageWidthEl && pageWidthEl.value.trim() !== '' ? Number(pageWidthEl.value) : DEFAULT_LAYOUT.page.width,
        height: pageHeightEl && pageHeightEl.value.trim() !== '' ? Number(pageHeightEl.value) : DEFAULT_LAYOUT.page.height,
      };
      if (!Number.isFinite(layout.page.width) || layout.page.width <= 0) layout.page.width = DEFAULT_LAYOUT.page.width;
      if (!Number.isFinite(layout.page.height) || layout.page.height <= 0) layout.page.height = DEFAULT_LAYOUT.page.height;

      // "Nudge all text" is edited in the preview panel, not in this table, so carry the saved
      // offset through: saving a layout must never wipe a calibrated nudge.
      const nudgeProfile = layoutFormProfile();
      layout.nudge = normalizeNudge(getLayout(state.layouts, nudgeProfile === '__default__' ? null : nudgeProfile).nudge);

      return layout;
    }

    function layoutFormProfile() {
      return (layoutBankSelect && layoutBankSelect.value) || '__default__';
    }

    function fillLayoutForm(profileName) {
      const layout = getLayout(state.layouts, profileName === '__default__' ? null : profileName);
      // For default profile, read __default__ custom if present, else DEFAULT_LAYOUT
      const source = (state.layouts && state.layouts[profileName]) ? getLayout({ [profileName]: state.layouts[profileName] }, profileName) : layout;
      fillLayoutFormFrom(source);
    }

    function fillLayoutFormFrom(source) {
      layoutFields.forEach((field) => {
        layoutProps.forEach((prop) => {
          const el = document.getElementById('layout_' + field + '_' + prop);
          if (!el) return;
          const v = source[field] ? source[field][prop] : null;
          el.value = (v === null || v === undefined) ? '' : String(v);
        });
        const alignEl = document.getElementById('layout_' + field + '_align');
        if (alignEl && source[field]) alignEl.value = source[field].align || 'left';
      });
      const dateFormatEl = document.getElementById('layout_date_format');
      if (dateFormatEl) dateFormatEl.value = (source.date && source.date.format) || DATE_FORMATS[0];
      const starsEl = document.getElementById('layout_style_stars');
      if (starsEl) starsEl.checked = !!(source.style ? source.style.stars : DEFAULT_LAYOUT.style.stars);

      const pageWidthEl = document.getElementById('layout_page_width');
      const pageHeightEl = document.getElementById('layout_page_height');
      if (pageWidthEl) pageWidthEl.value = String((source.page && source.page.width) || DEFAULT_LAYOUT.page.width);
      if (pageHeightEl) pageHeightEl.value = String((source.page && source.page.height) || DEFAULT_LAYOUT.page.height);
    }

    const measureMm = document.getElementById('measureMm');
    const measureResult = document.getElementById('measureResult');
    if (measureMm && measureResult) {
      measureMm.addEventListener('input', function () {
        measureResult.textContent = describeMeasurement(measureMm.value);
      });
    }

    const layoutPresetSelect = document.getElementById('layoutPreset');
    if (layoutPresetSelect) {
      BANK_PRESETS.forEach((preset) => {
        const opt = document.createElement('option');
        opt.value = preset.id;
        opt.textContent = preset.name;
        layoutPresetSelect.appendChild(opt);
      });
      layoutPresetSelect.addEventListener('change', function () {
        const preset = getPresetById(layoutPresetSelect.value);
        if (!preset) return;
        fillLayoutFormFrom(JSON.parse(JSON.stringify(preset.layout)));
        layoutPresetSelect.value = '';
        setStatus('Loaded "' + preset.name.split(' (')[0] + '" layout. Run a test print, then click Save Layout Profile.', 'success');
      });
    }

    if (layoutBankSelect) {
      layoutBankSelect.addEventListener('change', function () {
        fillLayoutForm(layoutBankSelect.value || '__default__');
      });
    }

    const printerInputs = {
      paper: document.getElementById('printerPaper'),
      align: document.getElementById('printerAlign'),
      offsetX: document.getElementById('printerOffsetX'),
      offsetY: document.getElementById('printerOffsetY'),
      rotate: document.getElementById('printerRotate'),
    };

    function readPrinterForm() {
      const raw = {};
      Object.keys(printerInputs).forEach((k) => { if (printerInputs[k]) raw[k] = printerInputs[k].value; });
      return normalizePrinter(raw);
    }

    function fillPrinterForm() {
      const p = normalizePrinter(state.printer);
      Object.keys(printerInputs).forEach((k) => { if (printerInputs[k]) printerInputs[k].value = p[k]; });
      if (printerInputs.align) printerInputs.align.disabled = p.paper === 'cheque';
    }

    Object.keys(printerInputs).forEach((k) => {
      if (!printerInputs[k]) return;
      printerInputs[k].addEventListener('change', function () {
        state.printer = readPrinterForm();
        fillPrinterForm();
        renderPreview();
        persistThen('Printer paper setting saved.');
      });
    });
    fillPrinterForm();
    renderPreview();

    const saveLayoutBtn = document.getElementById('saveLayoutBtn');
    if (saveLayoutBtn) {
      saveLayoutBtn.addEventListener('click', function () {
        const profile = (layoutBankSelect && layoutBankSelect.value) || '__default__';
        const label = profile === '__default__' ? 'the default profile' : profile;
        const layout = readLayoutForm();
        const check = validateLayout(layout, readPrinterForm());
        if (!check.ok) {
          const proceed = window.confirm(
            'This layout has ' + check.warnings.length + ' problem(s):\n\n• ' + check.warnings.slice(0, 6).join('\n• ') +
            (check.warnings.length > 6 ? '\n…' : '') + '\n\nSave it anyway?'
          );
          if (!proceed) return;
        }
        state.layouts = state.layouts || {};
        state.layouts[profile] = layout;
        if (!persist()) return;
        renderPreview();
        setStatus('Layout saved for ' + label + '.', check.ok ? 'success' : 'warn');
      });
    }

    const testPrintLayoutBtn = document.getElementById('testPrintLayoutBtn');
    if (testPrintLayoutBtn) {
      testPrintLayoutBtn.addEventListener('click', function () {
        // Uses the values currently in the form (saved or not) so calibration is quick.
        const profile = (layoutBankSelect && layoutBankSelect.value) || '__default__';
        const formLayouts = { [profile]: readLayoutForm() };
        const printerNow = readPrinterForm();
        const todayIso = nowIsoDate();
        const requestedMode = getSelectedDateMode();
        const sampleDate = resolveChequeDate(todayIso, requestedMode);
        const sample = normalizeCheque({
          bankName: profile === '__default__' ? 'Sample Bank' : profile,
          payee: 'Sample Payee Name Private Limited',
          amount: '1234567.89',
          date: todayIso,
          dateMode: sampleDate.ok ? requestedMode : 'AD',
          chequeType: 'A/c Payee',
        });
        const result = printPages([{
          cheque: sample,
          layout: getLayout(formLayouts, profile),
          pageSize: getPageSize(formLayouts, profile),
        }], { test: true, printer: printerNow });
        if (!result) return;
        if (result.warnings.length > 0) {
          setStatus('Test print sent with ' + result.warnings.length + ' warning(s): ' +
            result.warnings.slice(0, 2).join(' '), 'warn');
        } else {
          setStatus('Test print sent. Hold it against a real leaf, then click Save Layout Profile.', 'info');
        }
      });
    }

    const resetLayoutBtn = document.getElementById('resetLayoutBtn');
    if (resetLayoutBtn) {
      resetLayoutBtn.addEventListener('click', function () {
        const profile = (layoutBankSelect && layoutBankSelect.value) || '__default__';
        const label = profile === '__default__' ? 'the default profile' : profile;
        if (!window.confirm('Reset the saved layout for ' + label + ' to the built-in default?')) return;
        if (state.layouts && state.layouts[profile]) delete state.layouts[profile];
        fillLayoutForm(profile);
        if (!persist()) return;
        setStatus('Layout reset to the built-in default for ' + label + '.', 'success');
      });
    }

    // ---------------------------
    // Init
    // ---------------------------
    refreshLayoutBankOptions();
    updateBankDropdown();
    renderCheques();
    fillLayoutForm('__default__');

    // Tell the user up front when storage is blocked or previously unreadable.
    if (loaded.status && !loaded.status.ok) {
      setStatus(loaded.status.message, 'error');
    }

    // Console access to state only when explicitly asked for (?debug=1), so payee and
    // account data is not exposed to every script running on the page.
    try {
      if (/[?&]debug=1\b/.test(window.location.search || '')) window.__chequeAppState = state;
    } catch (e) { /* ignore */ }
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  return {
    APP_VERSION,
    normalizeNudge,
    dateDigitCount,
    roundMoney,
    formatAmount,
    parseAmount,
    isValidAmount,
    isValidDateIso,
    nowIsoDate,
    generateId,
    numberToWords,
    MAX_AMOUNT,
    MAX_PAYEE_LEN,
    formatIndianNumber,
    formatChequeAmount,
    applyDateFormat,
    DATE_FORMATS,
    wrapTextLines,
    fitFontSize,
    fitTextDetailed,
    normalizeCheque,
    validateCheque,
    findDuplicateCheque,
    normalizeChequeNo,
    compareCheques,
    computeBalancesAfterAdd,
    computeBalancesAfterEdit,
    computeBalancesAfterDelete,
    formatDateDisplay,
    formatChequeDate,
    resolveChequeDate,
    formatPrintedAt,
    adIsoToBs,
    bsToAdIso,
    formatBsDate,
    getBsCalendar,
    BS_MONTHS,
    stripControl,
    sanitizeForCell,
    uniqueStrings,
    getLayout,
    getPageSize,
    getPrintSheet,
    validateLayout,
    buildPrintPlan,
    printedPageBoxHeight,
    chequePlacement,
    pushRecentPayee,
    normalizeRecentPayees,
    describeAmount,
    RECENT_PAYEE_LIMIT,
    normalizePrinter,
    DEFAULT_PRINTER,
    DEFAULT_LAYOUT,
    BANK_PRESETS,
    LAYOUT_FIELDS,
    findBankPreset,
    topFromBaseline,
    withStars,
    mmToLayoutInches,
    emptyState,
    coerceState,
    parseStoredState,
    loadState,
    saveState,
    clearState,
    serializeState,
    createBackup,
    importBackup,
    buildExportRows,
    BACKUP_VERSION,
    STORAGE_KEY,
  };
});
