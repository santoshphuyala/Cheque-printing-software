'use strict';

/**
 * Desktop shell for Cheque Printer.
 *
 * The app itself is the same plain HTML/CSS/JS that runs in a browser: this file only gives it
 * a window, a menu and a stable origin. Nothing here is needed to use the web version.
 *
 * The page is served from a custom `app://` scheme rather than `file://` so that the origin is
 * stable between launches. localStorage is keyed by origin, so a `file://` or ephemeral-port
 * origin would silently lose the user's cheque records every time the app restarted.
 */

const { app, BrowserWindow, Menu, dialog, shell, protocol } = require('electron');
const fs = require('node:fs/promises');
const path = require('node:path');

const APP_SCHEME = 'app';
const APP_HOST = 'cheque';
const APP_ROOT = path.join(__dirname, '..');
const START_URL = APP_SCHEME + '://' + APP_HOST + '/index.html';
const PAGES_URL = 'https://santoshphuyala.github.io/Cheque-printing-software/';
const IS_SMOKE_TEST = process.argv.indexOf('--smoke-test') !== -1;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

let mainWindow = null;

// Must run before the app is ready. A standard, secure scheme gets a real origin, so
// localStorage, cookies and service-worker-style APIs behave exactly as they do in a browser.
protocol.registerSchemesAsPrivileged([
  {
    scheme: APP_SCHEME,
    privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
  },
]);

/**
 * Map a request URL onto a file inside the app directory, refusing anything that escapes it.
 * Returns null for paths outside the app (traversal, other hosts).
 */
function resolveAppFile(requestUrl) {
  let pathname;
  try {
    const url = new URL(requestUrl);
    if (url.host !== APP_HOST) return null;
    pathname = decodeURIComponent(url.pathname);
  } catch (e) {
    return null;
  }
  if (!pathname || pathname === '/') pathname = '/index.html';
  const resolved = path.normalize(path.join(APP_ROOT, pathname));
  const rootPrefix = APP_ROOT.endsWith(path.sep) ? APP_ROOT : APP_ROOT + path.sep;
  if (resolved !== APP_ROOT && !resolved.startsWith(rootPrefix)) return null;
  return resolved;
}

function registerAppProtocol() {
  protocol.handle(APP_SCHEME, async (request) => {
    const file = resolveAppFile(request.url);
    if (!file) return new Response('Not found', { status: 404 });
    try {
      const body = await fs.readFile(file);
      const type = MIME_TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
      return new Response(body, { headers: { 'content-type': type } });
    } catch (e) {
      return new Response('Not found', { status: 404 });
    }
  });
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1280,
    height: 900,
    minWidth: 960,
    minHeight: 640,
    backgroundColor: '#f8f9fa',
    title: 'Cheque Printer',
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: true,
    },
  });

  // The page is not shown until it has painted, so the app never flashes a blank frame.
  win.once('ready-to-show', () => {
    if (!IS_SMOKE_TEST) win.show();
  });

  // Links (the GitHub/Pages help links) open in the user's browser, never inside the app.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(APP_SCHEME + '://' + APP_HOST + '/')) event.preventDefault();
  });

  win.loadURL(START_URL);
  return win;
}

function printCheque(win) {
  // Backgrounds on and margins off match what the README tells browser users to pick in the
  // print dialog, so the desktop shell prints what the preview shows.
  win.webContents.print(
    { printBackground: true, margins: { marginType: 'none' } },
    (success, failureReason) => {
      if (!success && failureReason && failureReason !== 'cancelled') {
        dialog.showMessageBox(win, {
          type: 'warning',
          title: 'Printing did not start',
          message: 'The print job did not start.',
          detail: String(failureReason),
        });
      }
    }
  );
}

function showAbout(win) {
  dialog.showMessageBox(win, {
    type: 'info',
    title: 'About Cheque Printer',
    message: 'Cheque Printer ' + app.getVersion(),
    detail:
      'Offline cheque printing for Nepali banks.\n\n' +
      'Records, layouts and backups stay on this computer: nothing is sent anywhere.\n\n' +
      'Always run a plain-paper test print before using a real cheque leaf.',
    buttons: ['OK', 'Open help online'],
    defaultId: 0,
    cancelId: 0,
  }).then((result) => {
    if (result.response === 1) shell.openExternal(PAGES_URL);
  });
}

function buildMenu(win) {
  const isMac = process.platform === 'darwin';
  const template = [
    ...(isMac ? [{ role: 'appMenu' }] : []),
    {
      label: 'File',
      submenu: [
        { label: 'Print Cheque…', accelerator: 'CmdOrCtrl+P', click: () => printCheque(win) },
        { type: 'separator' },
        isMac ? { role: 'close' } : { role: 'quit' },
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { type: 'separator' },
        // Zoom is useful for checking field alignment on screen.
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
        { role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Help',
      submenu: [
        { label: 'About Cheque Printer', click: () => showAbout(win) },
        { label: 'Open help in browser', click: () => shell.openExternal(PAGES_URL) },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------------------------------------------------------------------------
// Smoke test (`npm run desktop:smoke`): proves the packaged shell loads the app,
// that storage works and survives a restart, and that the print DOM builds.
// Exits 0 on success, 1 with a reason otherwise. Used by the desktop CI job.
// ---------------------------------------------------------------------------

function onceEvent(emitter, event) {
  return new Promise((resolve) => emitter.once(event, resolve));
}

async function runSmokeTest(win) {
  const failures = [];
  const detail = {};

  await onceEvent(win.webContents, 'did-finish-load');

  const first = await win.webContents.executeJavaScript(
    `(() => {
       const badge = document.getElementById('appVersion');
       const out = {
         origin: location.origin,
         hasApp: !!(window.ChequeApp && window.ChequeApp.APP_VERSION),
         version: window.ChequeApp ? window.ChequeApp.APP_VERSION : '',
         badge: badge ? badge.textContent : '',
         nudgePanel: !!document.getElementById('nudgePanel'),
         fieldSelect: !!document.getElementById('fieldSelect'),
         storage: false,
       };
       try {
         localStorage.setItem('smoke-test-key', 'kept');
         out.storage = localStorage.getItem('smoke-test-key') === 'kept';
       } catch (e) { out.storage = false; }
       return out;
     })()`,
    true
  );
  detail.origin = first.origin;
  detail.version = first.version;
  if (!first.hasApp) failures.push('window.ChequeApp did not load');
  if (!first.badge || first.badge.indexOf(first.version) === -1) failures.push('version badge missing');
  if (!first.nudgePanel) failures.push('nudge panel missing');
  if (!first.fieldSelect) failures.push('field nudging controls missing');
  if (!first.storage) failures.push('localStorage is unavailable');
  if (first.origin !== 'app://cheque') failures.push('unexpected origin: ' + first.origin);

  // Storage must survive a reload; that is what keeps records after the app is closed.
  win.webContents.reload();
  await onceEvent(win.webContents, 'did-finish-load');
  const second = await win.webContents.executeJavaScript(
    `(() => {
       const kept = localStorage.getItem('smoke-test-key') === 'kept';
       localStorage.removeItem('smoke-test-key');
       return { kept, keys: Object.keys(localStorage).length };
     })()`,
    true
  );
  detail.storageSurvivesReload = second.kept;
  if (!second.kept) failures.push('localStorage was lost on reload');

  // The print DOM must build inside the shell. window.print is stubbed so no dialog opens.
  const printed = await win.webContents.executeJavaScript(
    `(() => {
       window.print = () => {};
       window.confirm = () => true;
       const load = document.getElementById('loadSampleBtn');
       if (load) load.click();
       const all = document.getElementById('selectAllCheques');
       if (all) { all.checked = true; all.dispatchEvent(new Event('change', { bubbles: true })); }
       const printBtn = document.getElementById('printSelectedBtn');
       if (printBtn) printBtn.click();
       const pages = document.querySelectorAll('#printableArea .cheque-page');
       return {
         pages: pages.length,
         firstHeight: pages.length ? pages[0].style.height : null,
         ink: document.querySelectorAll('#printableArea .cheque-ink').length,
       };
     })()`,
    true
  );
  detail.printPages = printed.pages;
  detail.printPageHeight = printed.firstHeight;
  if (!printed.pages) failures.push('the print DOM did not build');

  const result = { ok: failures.length === 0, failures, ...detail };
  console.log('SMOKE ' + JSON.stringify(result));
  app.exit(result.ok ? 0 : 1);
}

// ---------------------------------------------------------------------------

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!mainWindow) return;
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  });

  app.setAppUserModelId('np.chequeprinter.desktop');

  app.whenReady().then(async () => {
    registerAppProtocol();
    mainWindow = createWindow();
    buildMenu(mainWindow);

    if (IS_SMOKE_TEST) {
      try {
        await runSmokeTest(mainWindow);
      } catch (error) {
        console.log('SMOKE ' + JSON.stringify({ ok: false, failures: [String(error && error.message)] }));
        app.exit(1);
      }
      return;
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) {
        mainWindow = createWindow();
        buildMenu(mainWindow);
      }
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
