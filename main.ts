// SKYFALL — the hand-in program. Node 22 (erasable TypeScript, standard library only).
//
//   node main.ts                      writes /output
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// It stages the playable game/ and the four screenshots/ into the output directory and
// writes dossier.json with the kit's vendored library. The caps below are the bounty's
// gate: the dossier text (160 KiB), 3-4 screenshots at 256 KiB each, 993 entries and
// 48 MiB under game/, and 1000 bytes for a path there. Nothing is fetched: every byte
// the game loads ships in game/.

import { copyFileSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { buildDossier, DossierError, readGameTree, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

const caps: DossierCaps = {
  text_max_bytes: 160 * 1024,
  screenshots: { max: 4, max_bytes: 256 * 1024 },
  game_max_files: 993,
  game_max_bytes: 48 * 1024 * 1024,
  game_path_max_bytes: 1000,
};

const DOSSIER_LIMIT = 1536 * 1024; // the gate holds dossier.json to 1.5 MiB
const PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG = [0xff, 0xd8, 0xff];

function stop(message: string): never {
  console.error(`main.ts: ${message}`);
  process.exit(1);
}

function imageProblems(): string[] {
  const dir = join(here, 'screenshots');
  let info;
  try {
    info = statSync(dir);
  } catch {
    return ['screenshots/: missing (3 or 4 real renders of the game go here)'];
  }
  if (!info.isDirectory()) return ['screenshots/: not a directory'];
  const names = readdirSync(dir)
    .filter((name) => !name.startsWith('.'))
    .sort();
  const problems: string[] = [];
  if (names.length < 3 || names.length > (caps.screenshots?.max ?? 4)) {
    problems.push(`screenshots/: ${names.length} images (the gate wants 3 or 4)`);
  }
  for (const name of names) {
    const path = join(dir, name);
    const size = statSync(path).size;
    if (size > (caps.screenshots?.max_bytes ?? 256 * 1024)) {
      problems.push(`screenshots/${name}: ${size.toLocaleString('en-US')} bytes, over 256 KiB`);
    }
    const head = readFileSync(path).subarray(0, 8);
    const isPng = PNG.every((byte, i) => head[i] === byte);
    const isJpeg = JPEG.every((byte, i) => head[i] === byte);
    if (!isPng && !isJpeg) problems.push(`screenshots/${name}: not a PNG or JPEG`);
  }
  return problems;
}

mkdirSync(out, { recursive: true });

// Start from a clean copy so a stale file in out/ can never end up in the dossier.
rmSync(join(out, 'game'), { recursive: true, force: true });
rmSync(join(out, 'screenshots'), { recursive: true, force: true });
copyDir(join(here, 'game'), join(out, 'game'));
copyDir(join(here, 'screenshots'), join(out, 'screenshots'));

const problems = imageProblems();
if (problems.length > 0) stop(`nothing written:\n  ${problems.join('\n  ')}`);

let tree;
try {
  tree = readGameTree(join(out, 'game'), caps);
} catch (err) {
  stop(err instanceof Error ? err.message : String(err));
}
console.log(
  `game/       ${tree.count} entries, ${tree.files.length} files, ${megabytes(tree.totalBytes)}`,
);

let dossier: Uint8Array;
try {
  dossier = buildDossier(out, caps);
} catch (err) {
  if (err instanceof DossierError) stop(`buildDossier refused the entry${err.limit ? ` (${err.limit})` : ''}: ${err.message}`);
  throw err;
}
if (dossier.byteLength > DOSSIER_LIMIT) {
  stop(`dossier.json is ${megabytes(dossier.byteLength)}, over the 1.5 MiB the gate allows`);
}
writeFileSync(join(out, 'dossier.json'), dossier);

const images = (dossier.length > 0 ? readdirSync(join(out, 'screenshots')).length : 0);
console.log(`screenshots/ ${images} images, ${megabytes(directoryBytes(join(out, 'screenshots')))}`);
console.log(`dossier.json ${dossier.byteLength.toLocaleString('en-US')} bytes`);
console.log(`written to ${out}`);

/** Copy a directory tree of plain files, creating the destination directories as it goes. */
function copyDir(from: string, to: string): void {
  const info = statSync(from);
  if (!info.isDirectory()) throw new Error(`${from} is not a directory`);
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) copyDir(source, target);
    else if (entry.isFile()) copyFileSync(source, target);
    else throw new Error(`${source} is not a plain file or directory`);
  }
}

function directoryBytes(dir: string): number {
  let total = 0;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) total += directoryBytes(path);
    else if (entry.isFile()) total += statSync(path).size;
  }
  return total;
}

function megabytes(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}
