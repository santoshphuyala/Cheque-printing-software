/**
 * Run the packaged desktop app in smoke-test mode and assert it reported success.
 *
 * `tauri build` produces `src-tauri/target/release/cheque-printer` (plus the bundle), and that
 * binary accepts `--smoke-test`: it loads the embedded app, runs the in-page checks from
 * src-tauri/smoke.js, writes `smoke-report.json` and exits 0 or 1.
 *
 * This wrapper exists so CI (and a developer) gets a readable failure instead of a silent
 * non-zero exit, and so the macOS app-bundle path is handled in one place.
 */
const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const REPORT = path.join(ROOT, 'smoke-report.json');
const TIMEOUT_MS = 90000;

function candidates() {
  const release = path.join(ROOT, 'src-tauri', 'target', 'release');
  if (process.platform === 'win32') {
    return [path.join(release, 'cheque-printer.exe')];
  }
  return [
    path.join(release, 'cheque-printer'),
    path.join(release, 'bundle', 'macos', 'Cheque Printer.app', 'Contents', 'MacOS', 'Cheque Printer'),
  ];
}

const binary = candidates().find((candidate) => fs.existsSync(candidate));
if (!binary) {
  console.error('smoke-desktop: no built binary found. Run `npm run desktop:build` first.');
  console.error('looked for:\n  ' + candidates().join('\n  '));
  process.exit(1);
}

try {
  fs.rmSync(REPORT, { force: true });
} catch (error) {
  // A stale report would be worse than none; if this fails the write below will complain.
}

console.log('smoke-desktop: running ' + path.relative(ROOT, binary) + ' --smoke-test');

const child = spawn(binary, ['--smoke-test'], { cwd: ROOT, stdio: 'inherit' });

const timer = setTimeout(() => {
  console.error('smoke-desktop: timed out after ' + TIMEOUT_MS / 1000 + ' s');
  child.kill('SIGKILL');
  process.exit(1);
}, TIMEOUT_MS);

child.on('error', (error) => {
  clearTimeout(timer);
  console.error('smoke-desktop: could not start the app: ' + error.message);
  process.exit(1);
});

child.on('exit', (code) => {
  clearTimeout(timer);
  if (!fs.existsSync(REPORT)) {
    console.error('smoke-desktop: the app exited (' + code + ') without writing ' + path.basename(REPORT));
    process.exit(1);
  }
  let report;
  try {
    report = JSON.parse(fs.readFileSync(REPORT, 'utf8'));
  } catch (error) {
    console.error('smoke-desktop: the report is not valid JSON: ' + error.message);
    process.exit(1);
  }
  if (!report.ok) {
    console.error('smoke-desktop: FAILED — ' + (report.failures || []).join('; '));
    process.exit(1);
  }
  console.log('smoke-desktop: ok — origin ' + report.origin + ', ' + report.pages + ' printed page(s)');
  console.log('smoke-desktop: report ' + JSON.stringify(report));
});
