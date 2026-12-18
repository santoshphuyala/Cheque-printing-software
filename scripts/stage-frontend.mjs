/**
 * Copy the app files into dist-web/, which Tauri embeds into the binary.
 *
 * The repository root holds tests, CI config and node_modules; embedding all of it would bloat
 * the installer for no reason, so the desktop build gets an explicit list instead.
 */
import { cp, mkdir, rm, stat } from 'node:fs/promises';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'dist-web');
const manifest = JSON.parse(await readFile(path.join(root, 'scripts', 'frontend-files.json'), 'utf8'));

async function exists(target) {
  try {
    await stat(target);
    return true;
  } catch (error) {
    return false;
  }
}

await rm(outDir, { recursive: true, force: true });
await mkdir(outDir, { recursive: true });

const copied = [];
for (const file of manifest.files) {
  const from = path.join(root, file);
  if (!(await exists(from))) {
    console.error(`stage-frontend: missing ${file}`);
    process.exit(1);
  }
  await cp(from, path.join(outDir, file));
  copied.push(file);
}

for (const dir of manifest.dirs) {
  const from = path.join(root, dir);
  if (!(await exists(from))) {
    console.error(`stage-frontend: missing directory ${dir}/`);
    process.exit(1);
  }
  await cp(from, path.join(outDir, dir), { recursive: true });
  copied.push(dir + '/');
}

console.log(`stage-frontend: ${copied.join(', ')} -> dist-web/`);
