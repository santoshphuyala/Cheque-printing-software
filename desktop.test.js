/**
 * Tests for the desktop packaging setup.
 *
 * These are cheap guards, not a build: they catch the failure modes that would otherwise only
 * show up after someone downloads an installer — a setup file that ships without the app files,
 * a `main` that does not exist, an Electron window that is opened unsafely, or an icon that
 * electron-builder cannot use.
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = __dirname;
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const mainSource = fs.readFileSync(path.join(ROOT, 'desktop', 'main.js'), 'utf8');

/** Minimal matcher for the glob shapes electron-builder is actually given here. */
function matchesFile(entry, file) {
  const normalised = entry.replace(/\\/g, '/').replace(/^!/, '');
  if (!normalised.includes('*')) return normalised === file;
  const base = normalised.split('*')[0].replace(/\/$/, '');
  return file === base || file.startsWith(base + '/');
}

function covers(files, file) {
  const includes = files.filter((entry) => !entry.startsWith('!'));
  const excludes = files.filter((entry) => entry.startsWith('!'));
  if (excludes.some((entry) => matchesFile(entry, file))) return false;
  return includes.some((entry) => matchesFile(entry, file));
}

/** Every local file the page asks the browser to load. */
function assetsIndexedByHtml() {
  const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
  const found = new Set();
  const attributePattern = /(?:src|href)="([^"]+)"/g;
  let match;
  while ((match = attributePattern.exec(html)) !== null) {
    const ref = match[1];
    if (/^(https?:|data:|#|mailto:)/.test(ref)) continue;
    found.add(ref.replace(/^\.\//, ''));
  }
  return Array.from(found).sort();
}

test('the desktop entry point exists and every entry file is packaged', () => {
  assert.equal(typeof pkg.main, 'string', 'package.json points Electron at a main file');
  assert.ok(fs.existsSync(path.join(ROOT, pkg.main)), pkg.main + ' exists');

  const files = pkg.build.files;
  const needed = ['index.html', 'app.js', 'bs-calendar.js', pkg.main]
    .concat(assetsIndexedByHtml());

  needed.forEach((file) => {
    assert.ok(fs.existsSync(path.join(ROOT, file)), file + ' exists in the repository');
    assert.ok(covers(files, file), file + ' is included by build.files');
  });

  // Vendor libraries are what the app cannot run without after a fresh install.
  assert.ok(covers(files, 'vendor/bootstrap.min.css'));
  assert.ok(covers(files, 'vendor/jspdf.umd.min.js'));
  assert.ok(covers(files, 'vendor/xlsx.full.min.js'));

  // Tests and the lockfile have no business inside an installer.
  assert.equal(covers(files, 'app.test.js'), false, 'tests are excluded');
  assert.equal(covers(files, 'dom.test.js'), false);
  assert.equal(covers(files, 'package-lock.json'), false);
});

test('the setup file targets are the ones the workflow uploads', () => {
  const build = pkg.build;
  assert.equal(build.win.target[0].target, 'nsis', 'Windows gets an NSIS setup, not a bare exe');
  assert.match(build.win.artifactName, /Setup/, 'the Windows file is named as a setup file');
  assert.equal(build.mac.target[0].target, 'dmg');
  assert.deepEqual(build.linux.target, ['AppImage', 'deb']);
  assert.equal(build.directories.output, 'dist-desktop');

  // electron-builder keeps installers out of git; the workflow uploads them as artifacts.
  const ignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
  assert.match(ignore, /^dist-desktop\/$/m, 'build output is git-ignored');

  const workflow = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'desktop.yml'), 'utf8');
  ['windows-latest', 'ubuntu-latest', 'macos-latest'].forEach((runner) => {
    assert.ok(workflow.includes(runner), runner + ' is in the build matrix');
  });
  assert.match(workflow, /upload-artifact/, 'installers are published as artifacts');
  assert.match(workflow, /dist-desktop\/\*\.exe/, 'the Windows setup file is uploaded');
});

test('the app icon is a usable size for the installer icons', () => {
  const iconPath = path.join(ROOT, 'build', 'icon.png');
  assert.ok(fs.existsSync(iconPath), 'build/icon.png exists');

  // PNG IHDR: width and height are two 32-bit big-endian values at offsets 16 and 20.
  const header = fs.readFileSync(iconPath).subarray(0, 24);
  assert.equal(header.subarray(1, 4).toString('ascii'), 'PNG');
  const width = header.readUInt32BE(16);
  const height = header.readUInt32BE(20);
  assert.ok(width >= 512 && height >= 512, 'icon is at least 512x512 (electron-builder needs it)');
  assert.equal(width, height, 'the icon is square');

  assert.ok(fs.existsSync(path.join(ROOT, 'build', 'icon.ico')), 'a Windows .ico is provided too');
});

test('the desktop window is opened with the app files sandboxed', () => {
  assert.match(mainSource, /nodeIntegration:\s*false/, 'the page gets no Node access');
  assert.match(mainSource, /contextIsolation:\s*true/);
  assert.match(mainSource, /sandbox:\s*true/);
  assert.equal(/nodeIntegration:\s*true/.test(mainSource), false);

  // The privileged scheme must be registered before the app is ready, or storage loses its origin.
  const schemeIndex = mainSource.indexOf('registerSchemesAsPrivileged');
  const readyIndex = mainSource.indexOf('app.whenReady()');
  assert.ok(schemeIndex !== -1 && readyIndex !== -1);
  assert.ok(schemeIndex < readyIndex, 'the app:// scheme is registered before ready');

  // Navigation away from the app is refused, and links go to the real browser.
  assert.match(mainSource, /will-navigate/);
  assert.match(mainSource, /setWindowOpenHandler/);
  assert.match(mainSource, /shell\.openExternal/);

  // Path traversal out of the app directory is refused by the protocol handler.
  assert.match(mainSource, /startsWith\(rootPrefix\)/, 'requests cannot escape the app directory');
});

test('the desktop scripts are wired and CI can run them', () => {
  assert.equal(pkg.scripts.desktop, 'electron .');
  assert.match(pkg.scripts['desktop:smoke'], /--smoke-test/);
  assert.match(pkg.scripts['desktop:dist'], /electron-builder/);
  assert.equal(pkg.devDependencies.electron !== undefined, true, 'electron is a dev dependency');
  assert.equal(pkg.devDependencies['electron-builder'] !== undefined, true);

  // The test job must not download Electron's binary; the desktop job does that.
  const ci = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'ci.yml'), 'utf8');
  assert.match(ci, /ELECTRON_SKIP_BINARY_DOWNLOAD/, 'the test job skips the Electron download');

  // The smoke test must be able to report a failure, not just log.
  assert.match(mainSource, /app\.exit\(result\.ok \? 0 : 1\)/);
});
