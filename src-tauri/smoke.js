(function () {
  var attempts = 0;
  function stage(name) {
    try {
      window.__TAURI__.core.invoke('smoke_stage', { stage: name });
    } catch (error) {
      // The watchdog in main.rs reports the timeout instead.
    }
  }
  stage('in-page');
  function finish(report) {
    try {
      window.__TAURI__.core.invoke('smoke_report', { report: report });
    } catch (error) {
      // Nothing else to do: the watchdog in main.rs will fail the run.
    }
  }
  function run() {
    attempts += 1;
    if (!window.ChequeApp) {
      if (attempts < 80) return setTimeout(run, 250);
      return finish({ ok: false, failures: ['app.js did not load'] });
    }
    stage('app-loaded');
    var failures = [];
    var version = window.ChequeApp.APP_VERSION || '';
    var badge = document.getElementById('appVersion');
    if (!version) failures.push('APP_VERSION is missing');
    if (!badge || badge.textContent.indexOf(version) === -1) failures.push('version badge is missing');
    if (!document.getElementById('nudgePanel')) failures.push('the all-text nudge panel is missing');
    if (!document.getElementById('fieldSelect')) failures.push('the field nudge controls are missing');
    try {
      localStorage.setItem('smoke-test-key', 'kept');
      if (localStorage.getItem('smoke-test-key') !== 'kept') failures.push('localStorage did not return what was stored');
      localStorage.removeItem('smoke-test-key');
    } catch (error) {
      failures.push('localStorage threw: ' + error);
    }
    // Stub the dialog away, then build the print DOM exactly as the Print button does.
    window.print = function () {};
    window.confirm = function () { return true; };
    var load = document.getElementById('loadSampleBtn');
    if (load) load.click();
    var all = document.getElementById('selectAllCheques');
    if (all) {
      all.checked = true;
      all.dispatchEvent(new Event('change', { bubbles: true }));
    }
    var print = document.getElementById('printSelectedBtn');
    if (print) print.click();
    var pages = document.querySelectorAll('#printableArea .cheque-page');
    if (!pages.length) failures.push('the print DOM did not build');
    finish({
      ok: failures.length === 0,
      failures: failures,
      origin: String(location.origin),
      pages: pages.length,
      pageHeight: pages.length ? pages[0].style.height : null
    });
  }
  run();
})();
