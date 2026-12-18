/**
 * Tests for the desktop (Tauri) packaging setup.
 *
 * There is no Rust toolchain in the test environment, so these are static guards for the
 * failure modes that otherwise only appear after someone downloads an installer: a setup file
 * that ships without the app files, a config the CLI will reject, a smoke test that cannot
 * fail, or Electron leftovers that quietly add 100 MB.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'src-tauri', 'tauri.conf.json'), 'utf8'));
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts', 'frontend-files.json'), 'utf8'));
const mainRs = fs.readFileSync(path.join(ROOT, 'src-tauri', 'src', 'main.rs'), 'utf8');
const smokeJs = fs.readFileSync(path.join(ROOT, 'src-tauri', 'smoke.js'), 'utf8');
const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'desktop.yml'), 'utf8');

/** Every local file index.html asks the browser to load. */
function assetsLoadedByHtml() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const found = new Set();
  const pattern = /(?:src|href)="([^"]+)"/g;
  let match;
  while ((match = pattern.exec(html)) !== null) {
    const ref = match[1];
    if (/^(https?:|data:|#|mailto:)/.test(ref)) continue;
    found.add(ref.replace(/^\.\//, ''));
  }
  return Array.from(found).sort();
}

function stagedBy(file) {
  if (manifest.files.indexOf(file) !== -1) return true;
  return manifest.dirs.some((dir) => file === dir || file.startsWith(dir + '/'));
}

test('every file the page loads is staged into the desktop app', () => {
  const assets = assetsLoadedByHtml();
  assert.ok(assets.length >= 6, 'index.html references its scripts, stylesheet and vendor files');

  assets.forEach((asset) => {
    assert.ok(fs.existsSync(path.join(ROOT, asset)), asset + ' exists in the repository');
    assert.ok(stagedBy(asset), asset + ' is staged by scripts/frontend-files.json');
  });

  // Needed at runtime even though index.html only names them indirectly.
  ['index.html', 'app.js', 'bs-calendar.js', 'vendor/bootstrap.min.css'].forEach((file) => {
    assert.ok(stagedBy(file), file + ' is staged');
  });

  // Tests and the lockfile must never end up inside the binary.
  ['app.test.js', 'dom.test.js', 'tauri.test.js', 'package-lock.json'].forEach((file) => {
    assert.equal(stagedBy(file), false, file + ' is not staged');
  });
});

test('the staging script copies what the manifest lists and fails loudly otherwise', () => {
  const stage = fs.readFileSync(path.join(ROOT, 'scripts', 'stage-frontend.mjs'), 'utf8');
  assert.match(stage, /frontend-files\.json/, 'the manifest is the single source of truth');
  assert.match(stage, /process\.exit\(1\)/, 'a missing file fails the build instead of shrinking it');
  assert.match(stage, /dist-web/);
});

test('the Tauri config matches the files and scripts that exist', () => {
  assert.equal(config.identifier, 'np.chequeprinter.desktop');
  assert.equal(config.version, pkg.version, 'the installer version matches package.json');
  assert.equal(config.productName, 'Cheque Printer');

  // The frontend dist is generated, so the build must stage it and point at it.
  assert.equal(config.build.frontendDist, '../dist-web');
  assert.match(config.build.beforeBuildCommand, /stage-frontend\.mjs/);
  assert.ok(fs.existsSync(path.join(ROOT, 'scripts', 'stage-frontend.mjs')));

  // One window, labelled "main": the smoke test and the capability file both refer to it.
  assert.equal(config.app.windows.length, 1);
  assert.equal(config.app.windows[0].label, 'main');
  assert.equal(config.app.withGlobalTauri, true, 'the smoke test needs the global API');

  const capabilities = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'src-tauri', 'capabilities', 'default.json'), 'utf8')
  );
  assert.deepEqual(capabilities.windows, ['main']);
  assert.deepEqual(capabilities.permissions, ['core:default'], 'no extra permissions are granted');
});

test('the icons the config names exist and are usable', () => {
  config.bundle.icon.forEach((icon) => {
    assert.ok(fs.existsSync(path.join(ROOT, 'src-tauri', icon)), icon + ' exists');
  });
  assert.ok(fs.existsSync(path.join(ROOT, 'src-tauri', 'icons', 'icon.icns')), 'macOS icon');
  assert.ok(fs.existsSync(path.join(ROOT, 'src-tauri', 'icons', 'icon.ico')), 'Windows icon');

  // Source icon for `npm run desktop:icons`; Tauri needs at least 512 px.
  const header = fs.readFileSync(path.join(ROOT, 'build', 'icon.png')).subarray(0, 24);
  assert.equal(header.subarray(1, 4).toString('ascii'), 'PNG');
  assert.ok(header.readUInt32BE(16) >= 512, 'build/icon.png is at least 512 px');
});

test('the installer is built for Windows and macOS only', () => {
  assert.deepEqual(config.bundle.targets, ['nsis', 'dmg'], 'NSIS setup on Windows, dmg on macOS');
  assert.equal(config.bundle.windows.nsis.installMode, 'currentUser');

  ['windows-latest', 'macos-latest'].forEach((runner) => {
    assert.ok(workflow.includes(runner), runner + ' is in the build matrix');
  });
  assert.equal(/^ *-? *os: *ubuntu/im.test(workflow), false, 'no Ubuntu runner is configured');
  assert.equal(/apt-get/.test(workflow), false, 'no Linux package installs');

  assert.match(workflow, /dtolnay\/rust-toolchain/, 'a Rust toolchain is installed');
  assert.match(workflow, /swatinem\/rust-cache/, 'the Rust build is cached');
  assert.match(workflow, /--bundles \$\{\{ matrix\.bundles \}\}/, 'each OS builds its own bundle type');
  assert.match(workflow, /bundle\/nsis\/\*\.exe/, 'the Windows setup file is uploaded');
  assert.match(workflow, /upload-artifact/);
  assert.match(workflow, /if-no-files-found: error/, 'a silent empty artifact is impossible');
  assert.match(workflow, /softprops\/action-gh-release/, 'tagged builds attach installers to a release');
  assert.match(workflow, /cancel-in-progress: false/, 'a release build is never cancelled mid-flight');
});

test('the shell is minimal and the smoke test can actually fail the build', () => {
  // A GUI binary: no console window, and the report goes to a file.
  assert.match(mainRs, /windows_subsystem = "windows"/);
  assert.match(mainRs, /--smoke-test/, 'the flag CI uses is handled');
  assert.match(mainRs, /generate_handler!\[smoke_report, smoke_stage\]/, 'both commands are registered');
  assert.match(mainRs, /fn smoke_stage/, 'progress breadcrumbs are recorded');
  assert.match(mainRs, /include_str!\("\.\.\/smoke\.js"\)/, 'the injected checks are a real file');
  assert.match(mainRs, /process::exit\(if report\.ok \{ 0 \} else \{ 1 \}\)/,
    'a failed report exits non-zero');
  assert.match(mainRs, /timed out/, 'a hung run cannot sit on a runner forever');

  // What the injected script actually proves.
  assert.match(smokeJs, /ChequeApp\.APP_VERSION|APP_VERSION/, 'the app script is checked');
  assert.match(smokeJs, /localStorage\.setItem/, 'storage is checked');
  assert.match(smokeJs, /cheque-page/, 'the print DOM is checked');
  assert.match(smokeJs, /ok: failures\.length === 0/, 'the result is derived from the checks');

  // The wrapper turns the report into a readable pass/fail.
  const wrapper = fs.readFileSync(path.join(ROOT, 'scripts', 'smoke-desktop.mjs'), 'utf8');
  assert.match(wrapper, /smoke-report\.json/);
  assert.match(wrapper, /process\.exit\(1\)/);
  // It is an ES module: `require` here throws at runtime with "require is not defined",
  // which is exactly how the first Tauri build failed its smoke step.
  assert.equal(/\brequire\s*\(/.test(wrapper), false, 'no CommonJS require in the .mjs wrapper');
  assert.match(wrapper, /^import .*node:child_process/m, 'it imports with ESM syntax');
  assert.match(wrapper, /fileURLToPath\(import\.meta\.url\)/, 'ESM has no __dirname');
});

test('Electron is completely gone, so the download stays small', () => {
  assert.equal(pkg.devDependencies.electron, undefined, 'no electron dependency');
  assert.equal(pkg.devDependencies['electron-builder'], undefined, 'no electron-builder dependency');
  assert.equal(pkg.main, undefined, 'no Electron entry point');
  assert.equal(pkg.build, undefined, 'no electron-builder config');
  ['desktop', 'desktop:dist'].forEach((script) => {
    assert.equal(pkg.scripts[script], undefined, script + ' script is gone');
  });
  assert.equal(fs.existsSync(path.join(ROOT, 'desktop')), false, 'the Electron shell is deleted');
  assert.equal(fs.existsSync(path.join(ROOT, '.github', 'workflows', 'desktop.yml')), true);

  // Tauri is the shell now.
  assert.ok(pkg.devDependencies['@tauri-apps/cli'], '@tauri-apps/cli is a dev dependency');
  assert.match(pkg.scripts['desktop:build'], /tauri build/);

  // Build output stays out of git.
  const ignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.match(ignore, /^dist-web\/$/m);
  assert.match(ignore, /^src-tauri\/target\/$/m);
  assert.match(ignore, /^smoke-report\.json$/m);
});

test('the developer and copyright credit ships with every build', () => {
  const NAME = 'Santosh Phuyal';

  // Licence is the legal credit; the metadata is the visible one in installers and OS dialogs.
  const licence = fs.readFileSync(path.join(ROOT, 'LICENSE'), 'utf8');
  assert.match(licence, new RegExp('Copyright \\(c\\) 2026 ' + NAME));

  assert.equal(pkg.author.name, NAME, 'package.json author');
  assert.match(fs.readFileSync(path.join(ROOT, 'src-tauri', 'Cargo.toml'), 'utf8'),
    new RegExp('authors = \\["' + NAME + '"\\]'), 'Cargo.toml author');
  assert.equal(config.bundle.publisher, NAME, 'installer publisher');
  assert.match(config.bundle.copyright, new RegExp(NAME), 'installer copyright line');

  // Visible in the app itself, in both the browser and the desktop window.
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  assert.match(html, /<meta name="author" content="Santosh Phuyal">/);
  const footer = html.slice(html.indexOf('<footer'), html.indexOf('</footer>'));
  assert.match(footer, /developed by <strong>Santosh Phuyal<\/strong>/);
  assert.match(footer, /&copy; 2026 Santosh Phuyal/);

  // The footer lives inside .container, which the print stylesheet hides: credit never prints
  // on a cheque.
  assert.ok(html.indexOf('<footer class="app-footer">') < html.indexOf('id="printableArea"'),
    'the footer is inside the app shell, not the print area');

  // A misspelling of the name would be a real (and public) mistake; the GitHub handle
  // "santoshphuyala" is a URL, not the name, so only the full name is checked.
  ['README.md', 'LICENSE', 'package.json', 'src-tauri/Cargo.toml', 'src-tauri/tauri.conf.json', 'index.html']
    .forEach((file) => {
      const text = fs.readFileSync(path.join(ROOT, file), 'utf8');
      assert.equal(/Santosh Phuyala/.test(text), false, file + ' spells the name correctly');
    });
});
