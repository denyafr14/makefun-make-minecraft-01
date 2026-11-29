// SKYFALL — the voxel world.
//
// One flat byte array holds both islands. This module generates them from the seed, keeps
// the filled vertical range of every column (so meshing never walks empty sky), and answers
// the block raycast that mining and building aim with.

import { CONFIG, AIR, MOSS, STONE, NIGHT, PALE, AMBER, LUMEN, PAD, LEAF } from './config.js';
import { fbm2, fbm3, noise3, rngStream } from './random.js';

const W = CONFIG.world.width;
const D = CONFIG.world.depth;
const Y0 = CONFIG.world.yMin;
const Y1 = CONFIG.world.yMax;
const SPAN = Y1 - Y0;
const COLUMNS = W * D;
const CHUNK = CONFIG.world.chunk;
const CHUNKS_X = Math.ceil(W / CHUNK);
const CHUNKS_Z = Math.ceil(D / CHUNK);

export class World {
  constructor(seed = CONFIG.seed) {
    this.seed = seed | 0;
    this.width = W;
    this.depth = D;
    this.yMin = Y0;
    this.yMax = Y1;
    this.blocks = new Uint8Array(COLUMNS * SPAN);
    // Filled [low, high) range per column, in y-relative indices. The mesher uses these to
    // skip the empty sky above and below an island; set() keeps them current on edits.
    this.low = new Int16Array(COLUMNS).fill(SPAN);
    this.high = new Int16Array(COLUMNS).fill(-1);
    // Chunk keys touched since the last mesh refresh.
    this.dirty = new Set();
    this.crystals = [];
    this.spawn = { x: CONFIG.ground.cx + 0.5, y: 30, z: CONFIG.ground.cz + 0.5 };
  }

  /** Column index, for the two horizontal axes only. */
  column(x, z) {
    return z * W + x;
  }

  index(x, y, z) {
    return (y - Y0) * COLUMNS + z * W + x;
  }

  inside(x, y, z) {
    return x >= 0 && x < W && z >= 0 && z < D && y >= Y0 && y < Y1;
  }

  get(x, y, z) {
    return this.inside(x, y, z) ? this.blocks[this.index(x, y, z)] : AIR;
  }

  isSolid(x, y, z) {
    return this.inside(x, y, z) && this.blocks[this.index(x, y, z)] !== AIR;
  }

  /**
   * Write one block and keep the column extents and the dirty-chunk set in step. A no-op
   * write (same id) is ignored so held tools cannot thrash the mesher.
   */
  set(x, y, z, id) {
    if (!this.inside(x, y, z)) return;
    const at = this.index(x, y, z);
    if (this.blocks[at] === id) return;
    this.blocks[at] = id;

    const c = this.column(x, z);
    const rel = y - Y0;
    if (id !== AIR) {
      if (rel < this.low[c]) this.low[c] = rel;
      if (rel > this.high[c]) this.high[c] = rel;
    } else if (rel === this.low[c] || rel === this.high[c]) {
      // We just removed an extreme block, so the real extent may have shrunk.
      this.rescanColumn(x, z);
    }
    this.markDirty(x, z);
  }

  /**
   * Mark the chunk holding a column dirty. A block on a chunk border also changes which
   * faces the neighbouring chunk should draw, so that chunk is rebuilt too.
   */
  markDirty(x, z) {
    const cx = Math.floor(x / CHUNK);
    const cz = Math.floor(z / CHUNK);
    this.dirty.add(`${cx},${cz}`);
    const lx = x % CHUNK;
    const lz = z % CHUNK;
    if (lx === 0 && cx > 0) this.dirty.add(`${cx - 1},${cz}`);
    if (lx === CHUNK - 1 && cx + 1 < CHUNKS_X) this.dirty.add(`${cx + 1},${cz}`);
    if (lz === 0 && cz > 0) this.dirty.add(`${cx},${cz - 1}`);
    if (lz === CHUNK - 1 && cz + 1 < CHUNKS_Z) this.dirty.add(`${cx},${cz + 1}`);
  }

  /** The filled y range of a column as absolute world coordinates (empty when min > max). */
  columnRange(x, z) {
    const c = this.column(x, z);
    if (this.high[c] < 0) return { min: Y0, max: Y0 - 1 };
    return { min: this.low[c] + Y0, max: this.high[c] + Y0 };
  }

  rescanColumn(x, z) {
    const c = this.column(x, z);
    let lo = -1;
    let hi = -1;
    for (let rel = 0; rel < SPAN; rel++) {
      if (this.blocks[rel * COLUMNS + c] !== AIR) {
        if (lo < 0) lo = rel;
        hi = rel;
      }
    }
    this.low[c] = lo < 0 ? SPAN : lo;
    this.high[c] = hi;
  }

  rescanAll() {
    for (let x = 0; x < W; x++) {
      for (let z = 0; z < D; z++) this.rescanColumn(x, z);
    }
  }

  // ---- generation -------------------------------------------------------

  generate() {
    this.blocks.fill(AIR);
    this.low.fill(SPAN);
    this.high.fill(-1);
    this.dirty.clear();
    this.crystals = [];

    this.buildGround();
    this.buildSky();
    this.plantTrees();
    this.placePads();
    this.placeCrystals();
    // Everything above wrote raw blocks, so rebuild the per-column extents once, here.
    this.rescanAll();

    const gx = CONFIG.ground.cx;
    const gz = CONFIG.ground.cz;
    this.spawn = {
      x: gx + 0.5,
      y: this.topSolid(gx, gz, 48) + 1.05,
      z: gz + 0.5,
    };
    for (let cx = 0; cx < CHUNKS_X; cx++) {
      for (let cz = 0; cz < CHUNKS_Z; cz++) this.dirty.add(`${cx},${cz}`);
    }
    return this;
  }

  /** Write a generated block without touching extents; generate() rescans at the end. */
  put(x, y, z, id) {
    if (this.inside(x, y, z)) this.blocks[this.index(x, y, z)] = id;
  }

  /** A rounded lens of rock with a rolling moss cap; caves and ore seams live inside it. */
  buildGround() {
    const g = CONFIG.ground;
    const s = this.seed;
    for (let x = 0; x < W; x++) {
      for (let z = 0; z < D; z++) {
        const dist = Math.hypot(x - g.cx, z - g.cz);
        const edge = g.radius + (fbm2(x * 0.085, z * 0.085, s + 5, 2) - 0.5) * 8;
        if (dist > edge) continue;

        const rim = Math.min(1, Math.max(0, 1 - dist / edge));
        const swell = fbm2(x * 0.05, z * 0.05, s + 11, 3);
        const grain = fbm2(x * 0.18, z * 0.18, s + 13, 2);
        const top = Math.round(9 + swell * 9 + grain * 2.4 + Math.min(1, rim * 1.7) * 2);
        const bottom = Math.round(top - (3 + 17 * Math.pow(rim, 1.25)));

        for (let y = bottom; y <= top; y++) {
          const depth = top - y;
          let id = depth === 0 ? MOSS : depth < 4 ? STONE : NIGHT;
          if (depth > 3) id = this.oreAt(x, y, z, depth, id);
          if (depth > 2 && y > bottom + 1 && this.caveAt(x, y, z, s + 77)) id = AIR;
          this.put(x, y, z, id);
        }
      }
    }
  }

  /** Pick an ore for one deep cell, or keep the stone it already was. */
  oreAt(x, y, z, depth, fallback) {
    const s = this.seed;
    const vein = noise3(x * 0.21 + 3.1, y * 0.21, z * 0.21 + 7.7, s + 31);
    const pocket = fbm3(x * 0.11, y * 0.11, z * 0.11, s + 37, 2);
    if (vein > 0.7 && pocket > 0.42) return AMBER;
    if (vein < 0.15 && depth > 5) return LUMEN;
    if (vein > 0.58 && depth > 7 && pocket < 0.55) return PALE;
    return fallback;
  }

  /** True where a tunnel should be carved: a narrow band around a noise iso-surface. */
  caveAt(x, y, z, seed) {
    if (y < Y0 + 2) return false;
    const tunnel = fbm3(x * 0.085, y * 0.16, z * 0.085, seed, 2);
    if (Math.abs(tunnel - 0.5) > 0.055) return false;
    const chamber = noise3(x * 0.07, y * 0.11, z * 0.07, seed + 401);
    return chamber > 0.28;
  }

  /**
   * The sky island is flipped: its underside is the walking surface, so it grows thicker
   * toward the middle and thins to a lip at the rim. Its top is where a bridge from below
   * would arrive.
   */
  buildSky() {
    const s = CONFIG.sky;
    const seed = this.seed;
    for (let x = 0; x < W; x++) {
      for (let z = 0; z < D; z++) {
        const dist = Math.hypot(x - s.cx, z - s.cz);
        const edge = s.radius + (fbm2(x * 0.1, z * 0.1, seed + 41, 2) - 0.5) * 7;
        if (dist > edge) continue;

        const rim = Math.min(1, Math.max(0, 1 - dist / edge));
        const underside = Math.round(
          s.underside + (fbm2(x * 0.07, z * 0.07, seed + 53, 3) - 0.5) * 8,
        );
        const ceiling = Math.round(underside + 3 + s.thickness * Math.pow(rim, 1.15));

        for (let y = underside; y <= ceiling; y++) {
          const depth = y - underside;
          let id = depth < 3 ? NIGHT : STONE;
          if (depth === 0) {
            const glow = noise3(x * 0.19, y * 0.19, z * 0.19, seed + 91);
            if (glow > 0.64) id = LUMEN;
            else if (glow < 0.2) id = AMBER;
          } else if (depth > 2 && this.caveAt(x, y, z, seed + 211)) {
            id = AIR;
          }
          this.put(x, y, z, id);
        }
      }
    }
  }

  plantTrees() {
    const g = CONFIG.ground;
    const rand = rngStream(this.seed + 999);
    let planted = 0;
    for (let attempt = 0; attempt < 120 && planted < 10; attempt++) {
      const x = rand.int(7, W - 8);
      const z = rand.int(7, D - 8);
      const dist = Math.hypot(x - g.cx, z - g.cz);
      if (dist > g.radius - 5 || dist < 4) continue;
      const top = this.topSolid(x, z, 48);
      if (this.get(x, top, z) !== MOSS) continue;

      const trunk = rand.int(3, 5);
      for (let i = 1; i <= trunk; i++) this.set(x, top + i, z, PALE);

      const crown = top + trunk;
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          for (let dy = 0; dy <= 2; dy++) {
            if (Math.abs(dx) + Math.abs(dz) + dy > 3) continue;
            if (dx === 0 && dz === 0 && dy < 2) continue;
            if (this.get(x + dx, crown + dy, z + dz) === AIR) {
              this.set(x + dx, crown + dy, z + dz, LEAF);
            }
          }
        }
      }
      planted++;
    }
  }

  /** Pads near the middle of each island, so a flip is always close at hand. */
  placePads() {
    const g = CONFIG.ground;
    const groundSpots = [
      { x: g.cx + 5, z: g.cz + 3 },
      { x: g.cx - 7, z: g.cz - 4 },
    ];
    for (const spot of groundSpots) {
      const y = this.topSolid(spot.x, spot.z, 48) + 1;
      this.set(spot.x, y, spot.z, PAD);
    }

    const s = CONFIG.sky;
    const skySpots = [
      { x: s.cx - 4, z: s.cz + 3 },
      { x: s.cx + 6, z: s.cz - 5 },
    ];
    for (const spot of skySpots) {
      const y = this.bottomSolid(spot.x, spot.z, 40);
      // Replace the underside block itself: from below, the pad is the floor you land on.
      this.set(spot.x, y, spot.z, PAD);
      this.set(spot.x, y - 1, spot.z, AIR);
    }
  }

  placeCrystals() {
    const g = CONFIG.ground;
    const s = CONFIG.sky;
    const onGround = [
      { x: g.cx - 10, z: g.cz + 6 },
      { x: g.cx + 8, z: g.cz - 9 },
      { x: g.cx - 2, z: g.cz + 12 },
    ];
    const inSky = [
      { x: s.cx - 7, z: s.cz + 2 },
      { x: s.cx + 5, z: s.cz + 5 },
      { x: s.cx + 1, z: s.cz - 8 },
    ];

    for (const spot of onGround) {
      const y = this.topSolid(spot.x, spot.z, 48);
      this.clearPocket(spot.x, y + 1, spot.z);
      this.crystals.push({ x: spot.x + 0.5, y: y + 1.6, z: spot.z + 0.5, taken: false, sky: false });
    }
    for (const spot of inSky) {
      const y = this.bottomSolid(spot.x, spot.z, 40);
      this.clearPocket(spot.x, y - 1, spot.z);
      this.crystals.push({ x: spot.x + 0.5, y: y - 1.5, z: spot.z + 0.5, taken: false, sky: true });
    }
  }

  /** Make sure a crystal has air around it instead of a tree trunk or a stone lip. */
  clearPocket(x, y, z) {
    for (let dy = 0; dy <= 1; dy++) {
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          if (this.get(x + dx, y + dy, z + dz) !== AIR) this.set(x + dx, y + dy, z + dz, AIR);
        }
      }
    }
  }

  /** Highest solid block in a column, searched down from `from`. */
  topSolid(x, z, from = Y1 - 1) {
    for (let y = Math.min(from, Y1 - 1); y >= Y0; y--) if (this.isSolid(x, y, z)) return y;
    return Y0;
  }

  /** Lowest solid block in a column, searched up from `from`. */
  bottomSolid(x, z, from = 40) {
    for (let y = Math.max(from, Y0); y < Y1; y++) if (this.isSolid(x, y, z)) return y;
    return Y1 - 1;
  }

  /**
   * Grid raycast (Amanatides & Woo). Returns the first solid cell, the face normal the ray
   * entered through, and the block id, or null when nothing is hit within maxDist.
   */
  raycast(ox, oy, oz, dx, dy, dz, maxDist = CONFIG.player.reach) {
    const mag = Math.hypot(dx, dy, dz) || 1;
    dx /= mag;
    dy /= mag;
    dz /= mag;

    let x = Math.floor(ox);
    let y = Math.floor(oy);
    let z = Math.floor(oz);
    const stepX = dx >= 0 ? 1 : -1;
    const stepY = dy >= 0 ? 1 : -1;
    const stepZ = dz >= 0 ? 1 : -1;
    const deltaX = dx === 0 ? Infinity : Math.abs(1 / dx);
    const deltaY = dy === 0 ? Infinity : Math.abs(1 / dy);
    const deltaZ = dz === 0 ? Infinity : Math.abs(1 / dz);
    let tX = dx === 0 ? Infinity : (dx > 0 ? x + 1 - ox : ox - x) * deltaX;
    let tY = dy === 0 ? Infinity : (dy > 0 ? y + 1 - oy : oy - y) * deltaY;
    let tZ = dz === 0 ? Infinity : (dz > 0 ? z + 1 - oz : oz - z) * deltaZ;
    let nx = 0;
    let ny = 0;
    let nz = 0;

    for (let guard = 0; guard < 256; guard++) {
      if (this.isSolid(x, y, z)) {
        return { x, y, z, nx, ny, nz, id: this.get(x, y, z) };
      }
      if (tX <= tY && tX <= tZ) {
        if (tX > maxDist) return null;
        x += stepX;
        tX += deltaX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else if (tY <= tZ) {
        if (tY > maxDist) return null;
        y += stepY;
        tY += deltaY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        if (tZ > maxDist) return null;
        z += stepZ;
        tZ += deltaZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    }
    return null;
  }
}
