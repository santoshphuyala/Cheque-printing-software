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
  function formatChequeAmount(value) {
    const s = formatIndianNumber(value);
    return s ? s + '/-' : '';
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

  function normalizeCheque(raw) {
    return {
      bankName: String((raw && raw.bankName) || '').trim(),
      payee: String((raw && raw.payee) || '').trim(),
      amount: formatAmount(raw && raw.amount),
      date: String((raw && raw.date) || '').trim(),
      dateMode: (raw && raw.dateMode === 'BS') ? 'BS' : 'AD',
      chequeType: String((raw && raw.chequeType) || 'Bearer').trim() || 'Bearer',
      ifsc: String((raw && raw.ifsc) || '').trim(),
      accountNo: String((raw && raw.accountNo) || '').trim(),
      chequeNo: String((raw && raw.chequeNo) || '').trim(),
    };
  }

  function validateCheque(cheque) {
    const errors = [];
    if (!cheque.bankName) errors.push('Bank name is required.');
    if (!cheque.payee) errors.push('Payee name is required.');
    if (!isValidAmount(cheque.amount)) errors.push('Amount must be a number greater than 0 and at most ' + formatAmount(MAX_AMOUNT) + '.');
    if (!cheque.date) errors.push('Date is required.');
    if (!cheque.chequeType) errors.push('Cheque type is required.');
    return { ok: errors.length === 0, errors };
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

  function formatChequeDate(isoDate, dateMode) {
    if (dateMode === 'BS') {
      const bs = adIsoToBs(isoDate);
      if (bs) return formatBsDate(bs);
    }
    return formatDateDisplay(isoDate);
  }

  const DATE_FORMATS = ['DD-MM-YYYY', 'DD/MM/YYYY', 'DDMMYYYY'];

  // Apply a cheque date format to a "DD-MM-YYYY" string. DDMMYYYY suits cheques with date boxes.
  function applyDateFormat(display, format) {
    if (typeof display !== 'string' || !/^\d{2}-\d{2}-\d{4}$/.test(display)) return display;
    if (format === 'DD/MM/YYYY') return display.replace(/-/g, '/');
    if (format === 'DDMMYYYY') return display.replace(/-/g, '');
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
    let size = opts.startPx;
    while (size > minPx) {
      const measure = opts.measureAt(size);
      const fits = maxLines > 1
        ? wrapTextLines(text, opts.widthPx - indentPx, opts.widthPx, measure).length <= maxLines
        : measure(text) <= opts.widthPx;
      if (fits) return size;
      size = Math.max(minPx, size - 0.5);
    }
    return minPx;
  }

  function formatDateDisplay(isoDate) {
    // Keep ISO (YYYY-MM-DD) as the canonical stored value, but display as DD-MM-YYYY
    // which is common on Nepali cheques. If not ISO, return as-is.
    if (typeof isoDate !== 'string') return '';
    const m = isoDate.match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return isoDate;
    return m[3] + '-' + m[2] + '-' + m[1];
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function sanitizeForCell(value) {
    // Prevent spreadsheet formula injection on CSV/Excel export.
    const s = String(value == null ? '' : value);
    if (/^[=+\-@\t\r]/.test(s)) return "'" + s;
    return s;
  }

  // ---------------------------
  // Default layout (inches)
  // ---------------------------
  // Default cheque page size: 7.5in x 3.5in (190.5mm x 88.9mm), per Nepal Rastra Bank
  // cheque standards/specifications. Field defaults are NRB-inspired starting points;
  // calibrate per bank/cheque leaf in Layout Settings.
  const DEFAULT_LAYOUT = {
    page: { width: 7.5, height: 3.5 },
    date: { top: 0.30, right: 0.25, left: null, width: 2.0, fontSize: 14, align: 'right', format: 'DD-MM-YYYY', letterSpacing: 0 },
    payee: { top: 1.05, left: 0.95, right: null, width: 5.8, fontSize: 14, align: 'left' },
    // lineHeight: distance (in) between the two "Rupees" lines; indent: extra left offset of line 1 (in).
    amountWords: { top: 1.45, left: 0.95, right: null, width: 4.2, fontSize: 13, align: 'left', lineHeight: 0.40, indent: 0 },
    // Amount box sits on the first "Rupees" line so it never collides with a long payee name.
    amount: { top: 1.42, right: 0.35, left: null, width: 1.8, fontSize: 14, align: 'right' },
    // rotate (deg): crossing is printed as two transverse parallel lines.
    acPayee: { top: 0.45, left: 0.4, right: null, width: 1.4, fontSize: 12, align: 'center', rotate: -25 },
  };

  function getLayout(layouts, bankName) {
    const base = JSON.parse(JSON.stringify(DEFAULT_LAYOUT));
    const custom = layouts && (layouts[bankName] || layouts['__default__']);
    if (!custom) return base;
    // shallow-merge per field
    Object.keys(base).forEach((key) => {
      if (custom[key] && typeof custom[key] === 'object') {
        base[key] = Object.assign({}, base[key], custom[key]);
      }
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
    if (layout.letterSpacing) el.style.letterSpacing = layout.letterSpacing + 'in';
    if (layout.rotate) {
      el.style.transform = 'rotate(' + layout.rotate + 'deg)';
      el.style.transformOrigin = 'center';
    }
  }

  // ---------------------------
  // Storage
  // ---------------------------
  const STORAGE_KEY = 'cheque-printing-software:v1';

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object') return null;
      const cheques = Array.isArray(parsed.cheques) ? parsed.cheques.map(normalizeCheque) : [];
      const bankBalances = (parsed.bankBalances && typeof parsed.bankBalances === 'object') ? parsed.bankBalances : {};
      const layouts = (parsed.layouts && typeof parsed.layouts === 'object') ? parsed.layouts : {};
      // coerce balances to numbers
      const cleanBalances = {};
      Object.keys(bankBalances).forEach((k) => {
        const n = roundMoney(bankBalances[k]);
        cleanBalances[k] = Number.isFinite(n) ? n : 0;
      });
      return { cheques, bankBalances: cleanBalances, layouts };
    } catch (e) {
      return null;
    }
  }

  function saveState(state) {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({
        cheques: state.cheques,
        bankBalances: state.bankBalances,
        layouts: state.layouts || {},
      }));
    } catch (e) {
      // ignore quota/private mode errors; app still works in-memory
    }
  }

  function clearState() {
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* ignore */ }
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
    return {
      cheques,
      bankBalances: {
        'Nabil Bank': roundMoney(15000 - 5000.50 - 3000.25),
        'Sanima Bank': roundMoney(15000 - 10000.75),
      },
      layouts: {},
    };
  }

  // ---------------------------
  // DOM / UI (browser only)
  // ---------------------------

  function init() {
    if (typeof document === 'undefined') return;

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

    if (!form || !tbody || !printableArea) return;

    let state = loadState() || { cheques: [], bankBalances: {}, layouts: {} };
    let editIndex = null;

    function setStatus(message, type) {
      if (!statusEl) return;
      statusEl.textContent = message || '';
      statusEl.className = 'status-message ' + (type ? 'status-' + type : '');
      if (message) {
        clearTimeout(setStatus._t);
        setStatus._t = setTimeout(() => { statusEl.textContent = ''; statusEl.className = 'status-message'; }, 4000);
      }
    }

    function persist() { saveState(state); }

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
      if (ad) {
        bsDateHint.textContent = 'AD equivalent: ' + formatDateDisplay(ad) + ' (' + ad + ')';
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
        if (editIndex !== null && state.cheques[editIndex] && state.cheques[editIndex].bankName === bankName) {
          displayBalance = roundMoney(displayBalance + roundMoney(state.cheques[editIndex].amount));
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

    if (bsYearSelect) bsYearSelect.addEventListener('change', function () { populateBsDays(); syncBsHint(); });
    if (bsMonthSelect) bsMonthSelect.addEventListener('change', function () { populateBsDays(); syncBsHint(); });
    if (bsDaySelect) bsDaySelect.addEventListener('change', function () { syncBsHint(); });

    function resetForm() {
      form.reset();
      editIndex = null;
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
      const today = new Date();
      const todayIso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
      if (dateInput) dateInput.value = todayIso;
      if (adIsoToBs(todayIso)) {
        setBsFromAdIso(todayIso);
      }
      syncBsHint();
      updateBankDropdown();
      refreshLayoutBankOptions();
    }

    function startEdit(index) {
      const cheque = state.cheques[index];
      if (!cheque) return;
      editIndex = index;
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
      formTitle.textContent = 'Edit Cheque #' + (index + 1);
      submitBtn.textContent = 'Update Cheque';
      cancelEditBtn.style.display = 'inline-block';
      setStatus('Editing cheque #' + (index + 1) + '. Make changes and click Update Cheque.', 'info');
      form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }

    function renderCheques() {
      tbody.innerHTML = '';
      if (state.cheques.length === 0) {
        const tr = document.createElement('tr');
        const td = document.createElement('td');
        td.colSpan = 8;
        td.className = 'text-muted text-center py-3';
        td.textContent = 'No cheques yet. Add a cheque above, or load sample data.';
        tr.appendChild(td);
        tbody.appendChild(tr);
        return;
      }

      state.cheques.forEach((cheque, index) => {
        const tr = document.createElement('tr');

        const tdSelect = document.createElement('td');
        const cb = document.createElement('input');
        cb.type = 'checkbox';
        cb.className = 'cheque-select';
        cb.dataset.index = String(index);
        cb.setAttribute('aria-label', 'Select cheque ' + (index + 1));
        tdSelect.appendChild(cb);
        tr.appendChild(tdSelect);

        const values = [
          String(index + 1),
          cheque.bankName,
          cheque.payee,
          'NPR ' + formatAmount(cheque.amount),
          formatChequeDate(cheque.date, cheque.dateMode) + (cheque.dateMode === 'BS' ? ' (BS)' : ' (AD)'),
          cheque.chequeType,
        ];
        values.forEach((v) => {
          const td = document.createElement('td');
          td.textContent = v;
          tr.appendChild(td);
        });

        const tdActions = document.createElement('td');
        tdActions.className = 'actions-cell';

        const editBtn = document.createElement('button');
        editBtn.type = 'button';
        editBtn.className = 'btn btn-warning btn-sm me-1 mb-1';
        editBtn.textContent = 'Edit';
        editBtn.addEventListener('click', () => startEdit(index));

        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'btn btn-danger btn-sm me-1 mb-1';
        deleteBtn.textContent = 'Delete';
        deleteBtn.addEventListener('click', () => deleteCheque(index));

        const printBtn = document.createElement('button');
        printBtn.type = 'button';
        printBtn.className = 'btn btn-info btn-sm mb-1';
        printBtn.textContent = 'Print';
        printBtn.addEventListener('click', () => printCheques([index]));

        tdActions.appendChild(editBtn);
        tdActions.appendChild(deleteBtn);
        tdActions.appendChild(printBtn);
        tr.appendChild(tdActions);

        tbody.appendChild(tr);
      });
    }

    function deleteCheque(index) {
      const cheque = state.cheques[index];
      if (!cheque) return;
      const ok = window.confirm('Delete cheque #' + (index + 1) + ' for "' + cheque.payee + '"?');
      if (!ok) return;

      state.bankBalances = computeBalancesAfterDelete(state.bankBalances, cheque);
      state.cheques.splice(index, 1);

      // Fix editIndex after deletion
      let deletedWhileEditing = false;
      if (editIndex !== null) {
        if (editIndex === index) {
          resetForm();
          deletedWhileEditing = true;
        } else if (editIndex > index) {
          editIndex -= 1;
          formTitle.textContent = 'Edit Cheque #' + (editIndex + 1);
        }
      }

      persist();
      updateBankDropdown();
      renderCheques();
      setStatus(deletedWhileEditing
        ? 'The cheque being edited was deleted. Bank balance restored.'
        : 'Cheque deleted. Bank balance restored.', 'success');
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
      const validation = validateCheque(cheque);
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

      const amountNum = roundMoney(cheque.amount);
      const typedBank = bankNameInput.value.trim();
      const openingBalanceRaw = bankBalanceInput.value;
      const openingBalance = openingBalanceRaw === '' ? 0 : roundMoney(openingBalanceRaw);

      if (editIndex === null) {
        // ADD
        const bankExists = Object.prototype.hasOwnProperty.call(state.bankBalances, cheque.bankName);
        let baseBalance;
        if (!bankExists) {
          // New bank: initialize opening balance from the input (default 0).
          baseBalance = Number.isFinite(openingBalance) ? openingBalance : 0;
        } else if (openingBalanceRaw !== '' && Number.isFinite(openingBalance)) {
          // Existing bank: respect an explicit balance value so users can correct it.
          baseBalance = openingBalance;
        } else {
          baseBalance = roundMoney(state.bankBalances[cheque.bankName] || 0);
        }

        const currentBalance = roundMoney(baseBalance);
        if (amountNum > currentBalance) {
          const proceed = window.confirm(
            'Warning: cheque amount (NPR ' + formatAmount(amountNum) + ') exceeds the current balance (NPR ' + formatAmount(currentBalance) + ') for ' + cheque.bankName + '.\n\nDo you want to continue anyway?'
          );
          if (!proceed) return;
        }

        const nextBalances = Object.assign({}, state.bankBalances);
        nextBalances[cheque.bankName] = roundMoney(currentBalance - amountNum);
        state.bankBalances = nextBalances;
        state.cheques.push(cheque);
        setStatus('Cheque added.', 'success');
      } else {
        // EDIT
        const oldCheque = state.cheques[editIndex];
        if (!oldCheque) {
          setStatus('The cheque being edited no longer exists.', 'error');
          resetForm();
          return;
        }

        // Work on a copy so a cancelled confirmation does not mutate state.
        const baseBalances = Object.assign({}, state.bankBalances);
        const targetBankExists = Object.prototype.hasOwnProperty.call(baseBalances, cheque.bankName);
        if (!targetBankExists) {
          // Brand new bank: initialize from opening balance input.
          baseBalances[cheque.bankName] = Number.isFinite(openingBalance) ? openingBalance : 0;
        } else if (cheque.bankName !== oldCheque.bankName && openingBalanceRaw !== '' && Number.isFinite(openingBalance)) {
          // Editing to a different existing bank: allow the balance field to correct that bank.
          baseBalances[cheque.bankName] = openingBalance;
        } else if (cheque.bankName === oldCheque.bankName && openingBalanceRaw !== '' && Number.isFinite(openingBalance)) {
          // Same-bank edit: the field shows the available balance (stored balance + original amount),
          // so convert it back to a stored balance before restore+deduct.
          baseBalances[cheque.bankName] = roundMoney(openingBalance - roundMoney(oldCheque.amount));
        }

        const availableForNew = (oldCheque.bankName === cheque.bankName)
          ? roundMoney((baseBalances[oldCheque.bankName] || 0) + roundMoney(oldCheque.amount))
          : roundMoney(baseBalances[cheque.bankName] || 0);

        if (amountNum > availableForNew) {
          const proceed = window.confirm(
            'Warning: cheque amount (NPR ' + formatAmount(amountNum) + ') exceeds the available balance (NPR ' + formatAmount(availableForNew) + ') for ' + cheque.bankName + '.\n\nDo you want to continue anyway?'
          );
          if (!proceed) return;
        }

        state.bankBalances = computeBalancesAfterEdit(baseBalances, oldCheque, cheque);
        state.cheques[editIndex] = cheque;
        setStatus('Cheque updated.', 'success');
      }

      persist();
      resetForm();
      renderCheques();
    });

    cancelEditBtn.addEventListener('click', function () {
      resetForm();
      setStatus('Edit cancelled.', 'info');
    });

    const CHEQUE_FONT = "'Courier New', Courier, monospace";
    const PX_PER_IN = 96;
    let measureCtx = null;

    function measurerAt(fontPx, letterSpacingIn) {
      if (!measureCtx) measureCtx = document.createElement('canvas').getContext('2d');
      const spacingPx = (Number(letterSpacingIn) || 0) * PX_PER_IN;
      return function (str) {
        measureCtx.font = fontPx + 'px ' + CHEQUE_FONT;
        return measureCtx.measureText(str).width + spacingPx * str.length;
      };
    }

    // Shrink a single-line field so long text never spills into neighbouring fields.
    function fitSingleLine(el, text, fieldLayout) {
      el.classList.add('cheque-single-line');
      el.textContent = text;
      const widthPx = Number(fieldLayout.width) * PX_PER_IN;
      const startPx = Number(fieldLayout.fontSize) || 14;
      if (!(widthPx > 0) || !measureCtxAvailable()) return;
      const size = fitFontSize(text, {
        startPx,
        widthPx,
        maxLines: 1,
        measureAt: (px) => measurerAt(px, fieldLayout.letterSpacing),
      });
      el.style.fontSize = size + 'px';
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
      let size = Number(fieldLayout.fontSize) || 13;
      let lines = [text];
      if (widthPx > 0 && measureCtxAvailable()) {
        size = fitFontSize(text, { startPx: size, widthPx, maxLines: 2, indentPx, measureAt: (px) => measurerAt(px) });
        lines = wrapTextLines(text, widthPx - indentPx, widthPx, measurerAt(size));
      }
      el.style.fontSize = size + 'px';
      const naturalLinePx = size * 1.3;
      const lineGapPx = fieldLayout.lineHeight != null ? Number(fieldLayout.lineHeight) * PX_PER_IN - naturalLinePx : 0;
      lines.forEach((line, i) => {
        const lineEl = document.createElement('div');
        lineEl.className = 'cheque-words-line';
        lineEl.textContent = line;
        if (i === 0 && indentPx) lineEl.style.paddingLeft = indentPx + 'px';
        if (i > 0 && lineGapPx) lineEl.style.marginTop = lineGapPx + 'px';
        el.appendChild(lineEl);
      });
    }

    function buildChequePrintElement(cheque, layout, pageSize) {
      const page = document.createElement('div');
      page.className = 'cheque-page';
      page.style.width = pageSize.width + 'in';
      page.style.height = pageSize.height + 'in';

      const chequeEl = document.createElement('div');
      chequeEl.className = 'cheque';
      chequeEl.style.width = pageSize.width + 'in';
      chequeEl.style.height = pageSize.height + 'in';

      // A/C Payee crossing
      if (cheque.chequeType === 'A/c Payee') {
        const ac = document.createElement('div');
        ac.className = 'cheque-ac-payee';
        ac.textContent = 'A/C PAYEE';
        applyLayoutToElement(ac, layout.acPayee);
        chequeEl.appendChild(ac);
      }

      const dateEl = document.createElement('div');
      dateEl.className = 'cheque-field cheque-date';
      applyLayoutToElement(dateEl, layout.date);
      fitSingleLine(dateEl, applyDateFormat(formatChequeDate(cheque.date, cheque.dateMode), layout.date.format), layout.date);
      chequeEl.appendChild(dateEl);

      const payeeEl = document.createElement('div');
      payeeEl.className = 'cheque-field cheque-payee';
      applyLayoutToElement(payeeEl, layout.payee);
      fitSingleLine(payeeEl, cheque.payee, layout.payee);
      chequeEl.appendChild(payeeEl);

      const wordsEl = document.createElement('div');
      wordsEl.className = 'cheque-field cheque-amount-words';
      applyLayoutToElement(wordsEl, layout.amountWords);
      fillAmountWords(wordsEl, numberToWords(cheque.amount), layout.amountWords);
      chequeEl.appendChild(wordsEl);

      const amountEl = document.createElement('div');
      amountEl.className = 'cheque-field cheque-amount';
      applyLayoutToElement(amountEl, layout.amount);
      fitSingleLine(amountEl, formatChequeAmount(cheque.amount), layout.amount);
      chequeEl.appendChild(amountEl);

      page.appendChild(chequeEl);
      return page;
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
     * from banks with different leaf sizes print correctly in one job.
     */
    function printPages(items, options) {
      if (pendingPrintCleanup || document.body.classList.contains('printing-cheques')) cleanupAfterPrint();

      printableArea.innerHTML = '';
      const sizes = {};
      const pageRules = [];
      items.forEach(({ cheque, layout, pageSize }) => {
        const key = pageSize.width + 'x' + pageSize.height;
        if (!sizes[key]) {
          sizes[key] = 'cheque-size-' + pageRules.length;
          pageRules.push('@page ' + sizes[key] + ' { size: ' + pageSize.width + 'in ' + pageSize.height + 'in; margin: 0; }');
        }
        const pageEl = buildChequePrintElement(cheque, layout, pageSize);
        pageEl.style.setProperty('page', sizes[key]);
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
      // The unnamed @page uses the first cheque's size (fallback for browsers without named pages).
      const first = items[0].pageSize;
      const pageStyle = document.createElement('style');
      pageStyle.id = 'cheque-print-page-style';
      pageStyle.textContent = '@media print { @page { size: ' + first.width + 'in ' + first.height + 'in; margin: 0; } ' +
        pageRules.join(' ') + ' body { margin: 0 !important; padding: 0 !important; } }';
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
    }

    function printCheques(indices) {
      const items = indices
        .map((i) => state.cheques[Number(i)])
        .filter(Boolean)
        .map((cheque) => ({
          cheque,
          layout: getLayout(state.layouts, cheque.bankName),
          pageSize: getPageSize(state.layouts, cheque.bankName),
        }));

      if (items.length === 0) {
        setStatus('No valid cheques to print.', 'error');
        return;
      }
      printPages(items);
    }

    document.getElementById('printSelectedBtn').addEventListener('click', function () {
      const selected = Array.from(document.querySelectorAll('.cheque-select:checked'))
        .map((cb) => Number(cb.dataset.index))
        .filter((n) => Number.isInteger(n) && n >= 0 && n < state.cheques.length);

      if (selected.length === 0) {
        setStatus('Select at least one cheque to print.', 'error');
        return;
      }
      printCheques(selected);
    });

    // ---------------------------
    // Export
    // ---------------------------

    function getExportRows() {
      return state.cheques.map((cheque, index) => ({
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
      }));
    }

    document.getElementById('exportPdfBtn').addEventListener('click', function () {
      if (state.cheques.length === 0) {
        setStatus('There are no cheque records to export.', 'error');
        return;
      }
      if (!window.jspdf || !window.jspdf.jsPDF) {
        setStatus('PDF export library failed to load. Check your internet connection and reload.', 'error');
        return;
      }
      const { jsPDF } = window.jspdf;
      const doc = new jsPDF();
      doc.setFontSize(16);
      doc.text('Cheque Records', 14, 14);

      const tableData = state.cheques.map((cheque, index) => [
        index + 1,
        cheque.bankName,
        cheque.payee,
        'NPR ' + formatAmount(cheque.amount),
        formatChequeDate(cheque.date, cheque.dateMode) + ' (' + (cheque.dateMode || 'AD') + ')',
        cheque.chequeType,
        cheque.chequeNo || '-',
      ]);

      if (typeof doc.autoTable !== 'function') {
        setStatus('PDF table plugin failed to load. Check your internet connection and reload.', 'error');
        return;
      }

      doc.autoTable({
        startY: 22,
        head: [['#', 'Bank', 'Payee', 'Amount', 'Date', 'Type', 'Cheque No']],
        body: tableData,
        theme: 'grid',
        styles: { fontSize: 9, cellPadding: 2, overflow: 'linebreak' },
        headStyles: { fillColor: [30, 64, 136], textColor: 255 },
      });

      doc.save('cheque_records.pdf');
      setStatus('PDF exported.', 'success');
    });

    document.getElementById('exportExcelBtn').addEventListener('click', function () {
      if (state.cheques.length === 0) {
        setStatus('There are no cheque records to export.', 'error');
        return;
      }
      if (typeof XLSX === 'undefined') {
        setStatus('Excel export library failed to load. Check your internet connection and reload.', 'error');
        return;
      }
      const rows = getExportRows().map((row) => {
        const safe = {};
        Object.keys(row).forEach((k) => { safe[k] = sanitizeForCell(row[k]); });
        return safe;
      });
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Cheques');
      XLSX.writeFile(wb, 'cheque_records.xlsx');
      setStatus('Excel exported.', 'success');
    });

    // ---------------------------
    // Sample data / clear / layout
    // ---------------------------

    const loadSampleBtn = document.getElementById('loadSampleBtn');
    if (loadSampleBtn) {
      loadSampleBtn.addEventListener('click', function () {
        const ok = window.confirm('Load sample cheque data? This will replace your current cheque records in this browser.');
        if (!ok) return;
        state = sampleState();
        window.__chequeAppState = state;
        editIndex = null;
        persist();
        resetForm();
        renderCheques();
        setStatus('Sample data loaded.', 'success');
      });
    }

    const clearDataBtn = document.getElementById('clearDataBtn');
    if (clearDataBtn) {
      clearDataBtn.addEventListener('click', function () {
        const ok = window.confirm('Clear all cheque records and bank balances from this browser? This cannot be undone.');
        if (!ok) return;
        state = { cheques: [], bankBalances: {}, layouts: state.layouts || {} };
        window.__chequeAppState = state;
        editIndex = null;
        clearState();
        persist();
        resetForm();
        renderCheques();
        setStatus('All cheque data cleared.', 'success');
      });
    }

    // Layout settings (per bank / default)
    const layoutBankSelect = document.getElementById('layoutBank');
    const layoutFields = ['date', 'payee', 'amountWords', 'amount', 'acPayee'];
    const layoutProps = ['top', 'left', 'right', 'width', 'fontSize', 'letterSpacing', 'lineHeight', 'indent', 'rotate'];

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

      // Page size (cheque leaf size)
      const pageWidthEl = document.getElementById('layout_page_width');
      const pageHeightEl = document.getElementById('layout_page_height');
      layout.page = {
        width: pageWidthEl && pageWidthEl.value.trim() !== '' ? Number(pageWidthEl.value) : DEFAULT_LAYOUT.page.width,
        height: pageHeightEl && pageHeightEl.value.trim() !== '' ? Number(pageHeightEl.value) : DEFAULT_LAYOUT.page.height,
      };
      if (!Number.isFinite(layout.page.width) || layout.page.width <= 0) layout.page.width = DEFAULT_LAYOUT.page.width;
      if (!Number.isFinite(layout.page.height) || layout.page.height <= 0) layout.page.height = DEFAULT_LAYOUT.page.height;

      return layout;
    }

    function fillLayoutForm(profileName) {
      const layout = getLayout(state.layouts, profileName === '__default__' ? null : profileName);
      // For default profile, read __default__ custom if present, else DEFAULT_LAYOUT
      const source = (state.layouts && state.layouts[profileName]) ? getLayout({ [profileName]: state.layouts[profileName] }, profileName) : layout;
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

      const pageWidthEl = document.getElementById('layout_page_width');
      const pageHeightEl = document.getElementById('layout_page_height');
      if (pageWidthEl) pageWidthEl.value = String((source.page && source.page.width) || DEFAULT_LAYOUT.page.width);
      if (pageHeightEl) pageHeightEl.value = String((source.page && source.page.height) || DEFAULT_LAYOUT.page.height);
    }

    if (layoutBankSelect) {
      layoutBankSelect.addEventListener('change', function () {
        fillLayoutForm(layoutBankSelect.value || '__default__');
      });
    }

    const saveLayoutBtn = document.getElementById('saveLayoutBtn');
    if (saveLayoutBtn) {
      saveLayoutBtn.addEventListener('click', function () {
        const profile = (layoutBankSelect && layoutBankSelect.value) || '__default__';
        state.layouts = state.layouts || {};
        state.layouts[profile] = readLayoutForm();
        persist();
        setStatus('Layout saved for ' + (profile === '__default__' ? 'default profile' : profile) + '.', 'success');
      });
    }

    const testPrintLayoutBtn = document.getElementById('testPrintLayoutBtn');
    if (testPrintLayoutBtn) {
      testPrintLayoutBtn.addEventListener('click', function () {
        // Uses the values currently in the form (saved or not) so calibration is quick.
        const profile = (layoutBankSelect && layoutBankSelect.value) || '__default__';
        const formLayouts = { [profile]: readLayoutForm() };
        const today = new Date();
        const todayIso = today.getFullYear() + '-' + String(today.getMonth() + 1).padStart(2, '0') + '-' + String(today.getDate()).padStart(2, '0');
        const sample = normalizeCheque({
          bankName: profile === '__default__' ? 'Sample Bank' : profile,
          payee: 'Sample Payee Name Private Limited',
          amount: '1234567.89',
          date: todayIso,
          dateMode: getSelectedDateMode(),
          chequeType: 'A/c Payee',
        });
        printPages([{ cheque: sample, layout: getLayout(formLayouts, profile), pageSize: getPageSize(formLayouts, profile) }], { test: true });
      });
    }

    const resetLayoutBtn = document.getElementById('resetLayoutBtn');
    if (resetLayoutBtn) {
      resetLayoutBtn.addEventListener('click', function () {
        const profile = (layoutBankSelect && layoutBankSelect.value) || '__default__';
        if (state.layouts && state.layouts[profile]) {
          delete state.layouts[profile];
          persist();
        }
        fillLayoutForm('__default__');
        setStatus('Layout reset to defaults for ' + (profile === '__default__' ? 'default profile' : profile) + '.', 'success');
      });
    }

    // ---------------------------
    // Init
    // ---------------------------
    refreshLayoutBankOptions();
    updateBankDropdown();
    renderCheques();
    fillLayoutForm('__default__');

    // Expose for debugging in browser console (non-breaking).
    window.__chequeAppState = state;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }

  return {
    roundMoney,
    formatAmount,
    isValidAmount,
    numberToWords,
    MAX_AMOUNT,
    formatIndianNumber,
    formatChequeAmount,
    applyDateFormat,
    DATE_FORMATS,
    wrapTextLines,
    fitFontSize,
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
    getBsCalendar,
    BS_MONTHS,
    escapeHtml,
    sanitizeForCell,
    getLayout,
    getPageSize,
    DEFAULT_LAYOUT,
    STORAGE_KEY,
  };
});
