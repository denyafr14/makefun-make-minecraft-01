// SKYFALL — the hand-in program. Node 22+ (erasable TypeScript, standard library only).
//
//   node main.ts
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// It copies the playable game/ and the four screenshots/ into the output directory, then
// writes dossier.json with the kit's vendored library. The caps below are the bounty's
// gate: dossier text 160 KiB, 3–4 screenshots at 256 KiB each, 993 entries and 48 MiB under
// game/, and 1000 bytes for any path there. Nothing is fetched: every byte the game loads
// ships inside game/.

import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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

const DOSSIER_LIMIT = 1536 * 1024; // dossier.json itself must stay under 1.5 MiB
const MAX_SCREENSHOT_BYTES = caps.screenshots?.max_bytes ?? 256 * 1024;
const MAX_SCREENSHOTS = caps.screenshots?.max ?? 4;
// The brief asks for 1280×720 captures; a mismatch is worth reporting even though the
// dossier gate itself only checks file size and count.
const WANTED = { width: 1280, height: 720 };

function fail(message: string): never {
  console.error(`main.ts: ${message}`);
  process.exit(1);
}

function mib(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function copyDir(from: string, to: string): void {
  if (!statSync(from).isDirectory()) throw new Error(`${from} is not a directory`);
  mkdirSync(to, { recursive: true });
  for (const entry of readdirSync(from, { withFileTypes: true })) {
    const source = join(from, entry.name);
    const target = join(to, entry.name);
    if (entry.isDirectory()) copyDir(source, target);
    else if (entry.isFile()) copyFileSync(source, target);
    else throw new Error(`${source} is not a plain file or directory`);
  }
}

/** Read the pixel size out of a JPEG (SOF marker) or PNG (IHDR) header. */
function imageSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length > 24 && bytes[0] === 0x89 && bytes[1] === 0x50) {
    return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
  }
  if (bytes.length > 4 && bytes[0] === 0xff && bytes[1] === 0xd8) {
    let offset = 2;
    while (offset + 9 < bytes.length) {
      if (bytes[offset] !== 0xff) {
        offset++;
        continue;
      }
      const marker = bytes[offset + 1];
      const length = bytes.readUInt16BE(offset + 2);
      // SOF0..SOF15, excluding the DHT/JPG/DAC markers that share the range.
      const isFrameHeader = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
      if (isFrameHeader) {
        return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
      }
      offset += 2 + length;
    }
  }
  return null;
}

type ScreenshotReport = { problems: string[]; warnings: string[]; count: number; bytes: number };

function inspectScreenshots(): ScreenshotReport {
  const report: ScreenshotReport = { problems: [], warnings: [], count: 0, bytes: 0 };
  const dir = join(here, 'screenshots');
  if (!existsSync(dir)) {
    report.problems.push('screenshots/: missing (3 or 4 real renders of the game go here)');
    return report;
  }
  if (!statSync(dir).isDirectory()) {
    report.problems.push('screenshots/: not a directory');
    return report;
  }

  const names = readdirSync(dir).filter((name) => !name.startsWith('.')).sort();
  report.count = names.length;
  if (names.length < 3 || names.length > MAX_SCREENSHOTS) {
    report.problems.push(`screenshots/: ${names.length} images (the gate wants 3 or 4)`);
  }

  for (const name of names) {
    const path = join(dir, name);
    const bytes = readFileSync(path);
    report.bytes += bytes.length;
    if (bytes.length > MAX_SCREENSHOT_BYTES) {
      report.problems.push(`screenshots/${name}: ${bytes.length.toLocaleString('en-US')} bytes, over 256 KiB`);
    }
    const png = bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50;
    const jpeg = bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
    if (!png && !jpeg) {
      report.problems.push(`screenshots/${name}: not a PNG or JPEG`);
      continue;
    }
    const size = imageSize(bytes);
    if (!size) report.warnings.push(`screenshots/${name}: could not read its pixel size`);
    else if (size.width !== WANTED.width || size.height !== WANTED.height) {
      report.warnings.push(`screenshots/${name}: ${size.width}×${size.height}, expected ${WANTED.width}×${WANTED.height}`);
    }
  }
  return report;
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

// ---- run ----------------------------------------------------------------

mkdirSync(out, { recursive: true });

// Start from a clean copy so a stale file can never leak into the dossier.
rmSync(join(out, 'game'), { recursive: true, force: true });
rmSync(join(out, 'screenshots'), { recursive: true, force: true });
try {
  copyDir(join(here, 'game'), join(out, 'game'));
  copyDir(join(here, 'screenshots'), join(out, 'screenshots'));
} catch (error) {
  fail(`copy failed: ${error instanceof Error ? error.message : String(error)}`);
}

const shots = inspectScreenshots();
if (shots.problems.length > 0) fail(`nothing written:\n  ${shots.problems.join('\n  ')}`);
for (const warning of shots.warnings) console.warn(`warning: ${warning}`);

if (!existsSync(join(here, '.makefun', 'owner.json'))) {
  console.warn('warning: .makefun/owner.json is missing; the entry may not be claimable');
}

let tree;
try {
  tree = readGameTree(join(out, 'game'), caps);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
}
console.log(`game/        ${tree.count} entries, ${tree.files.length} files, ${mib(tree.totalBytes)}`);

let dossier: Uint8Array;
try {
  dossier = buildDossier(out, caps);
} catch (error) {
  if (error instanceof DossierError) {
    fail(`buildDossier refused the entry${error.limit ? ` (${error.limit})` : ''}: ${error.message}`);
  }
  throw error;
}
if (dossier.byteLength > DOSSIER_LIMIT) {
  fail(`dossier.json is ${mib(dossier.byteLength)}, over the 1.5 MiB the gate allows`);
}
writeFileSync(join(out, 'dossier.json'), dossier);

console.log(`screenshots/ ${shots.count} images, ${mib(shots.bytes)}`);
console.log(`dossier.json ${dossier.byteLength.toLocaleString('en-US')} bytes`);
console.log(`written to ${out}`);

// Keep the final total available for a quick eyeball when the output directory is large.
console.log(`out/ total   ${mib(directoryBytes(out))}`);
