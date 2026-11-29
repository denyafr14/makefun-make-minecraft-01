// SKYFALL — the voxel world: a seeded generator for the ground island and the inverted sky
// island above it, the flat block store they live in, ores, caves, trees, flip pads, crystal
// spots, and the block raycast mining and building aim with.

import { CONFIG, BLOCKS, AIR, MOSS, STONE, NIGHT, PALE, AMBER, LUMEN, PAD, LEAF } from './config.js';
import { fbm2, noise3, rngStream } from './random.js';

const W = CONFIG.world.width;
const D = CONFIG.world.depth;
const Y0 = CONFIG.world.yMin;
const Y1 = CONFIG.world.yMax;
const LAYER = W * D;

export class World {
  constructor(seed = CONFIG.seed) {
    this.seed = seed | 0;
    this.width = W;
    this.depth = D;
    this.yMin = Y0;
    this.yMax = Y1;
    this.blocks = new Uint8Array(LAYER * (Y1 - Y0));
    this.dirty = new Set();
    this.crystals = [];
    this.pads = [];
    this.spawn = { x: CONFIG.ground.cx + 0.5, y: 30, z: CONFIG.ground.cz + 0.5 };
  }

  index(x, y, z) {
    return ((y - Y0) * D + z) * W + x;
  }

  inside(x, y, z) {
    return x >= 0 && x < W && z >= 0 && z < D && y >= Y0 && y < Y1;
  }

  get(x, y, z) {
    if (!this.inside(x, y, z)) return AIR;
    return this.blocks[this.index(x, y, z)];
  }

  set(x, y, z, id) {
    if (!this.inside(x, y, z)) return;
    this.blocks[this.index(x, y, z)] = id;
    this.markDirty(x, z);
  }

  isSolid(x, y, z) {
    return BLOCKS[this.get(x, y, z)].solid;
  }

  markDirty(x, z) {
    const c = CONFIG.world.chunk;
    this.dirty.add(`${Math.floor(x / c)},${Math.floor(z / c)}`);
  }

  // ---- generation -------------------------------------------------------

  generate() {
    this.blocks.fill(AIR);
    this.dirty.clear();
    this.crystals = [];
    this.pads = [];
    this.buildGroundIsland();
    this.buildSkyIsland();
    this.plantTrees();
    this.placePads();
    this.placeCrystals();
    this.spawn = {
      x: CONFIG.ground.cx + 0.5,
      y: this.topSolid(CONFIG.ground.cx, CONFIG.ground.cz, 40) + 1.05,
      z: CONFIG.ground.cz + 0.5,
    };
    for (let cx = 0; cx < W / CONFIG.world.chunk; cx++) {
      for (let cz = 0; cz < D / CONFIG.world.chunk; cz++) this.dirty.add(`${cx},${cz}`);
    }
  }

  /** The ground island: a lens of rock with a rolling mossy top, caves and ore inside. */
  buildGroundIsland() {
    const g = CONFIG.ground;
    const s = this.seed;
    for (let x = 0; x < W; x++) {
      for (let z = 0; z < D; z++) {
        const r = Math.hypot(x - g.cx, z - g.cz);
        const edge = g.radius + (fbm2(x * 0.09, z * 0.09, s + 5, 2) - 0.5) * 7;
        if (r > edge) continue;
        const fall = Math.min(1, Math.max(0, 1 - r / edge));
        const hill = fbm2(x * 0.05, z * 0.05, s + 11, 3);
        const bump = fbm2(x * 0.17, z * 0.17, s + 13, 2);
        const top = Math.round(9 + hill * 9 + bump * 2.5 + Math.min(1, fall * 1.6) * 2);
        const bottom = Math.round(top - (3 + 16 * Math.pow(fall, 1.2)));
        for (let y = bottom; y <= top; y++) {
          const depth = top - y;
          let id = depth === 0 ? MOSS : depth < 4 ? STONE : NIGHT;
          if (depth > 3) {
            const ore = noise3(x * 0.23 + 3.1, y * 0.23, z * 0.23 + 7.7, s + 31);
            if (ore > 0.69) id = AMBER;
            else if (ore < 0.16 && depth > 6) id = LUMEN;
            else if (ore > 0.55 && depth > 8) id = PALE;
          }
          // Caves: tunnels carved out of the body, never breaking the surface skin.
          if (depth > 2 && y > bottom + 1) {
            const cave = noise3(x * 0.1, y * 0.15, z * 0.1, s + 77);
            if (cave > 0.615 && cave < 0.72) id = AIR;
          }
          this.blocks[this.index(x, y, z)] = id;
        }
      }
    }
  }

  /**
   * The sky island hangs above, upside down: its walkable face is its underside, so the
   * thickness grows toward the middle and the rim is a thin lip you can fall past.
   */
  buildSkyIsland() {
    const s = CONFIG.sky;
    const seed = this.seed;
    for (let x = 0; x < W; x++) {
      for (let z = 0; z < D; z++) {
        const r = Math.hypot(x - s.cx, z - s.cz);
        const edge = s.radius + (fbm2(x * 0.1, z * 0.1, seed + 41, 2) - 0.5) * 6;
        if (r > edge) continue;
        const fall = Math.min(1, Math.max(0, 1 - r / edge));
        const under = Math.round(s.underside + (fbm2(x * 0.07, z * 0.07, seed + 53, 3) - 0.5) * 7);
        const top = Math.round(under + 3 + s.thickness * Math.pow(fall, 1.15));
        for (let y = under; y <= top; y++) {
          const depth = y - under;
          let id = depth < 3 ? NIGHT : STONE;
          if (depth === 0) {
            const glow = noise3(x * 0.19, y * 0.19, z * 0.19, seed + 91);
            if (glow > 0.63) id = LUMEN;
            else if (glow < 0.2) id = AMBER;
          }
          this.blocks[this.index(x, y, z)] = id;
        }
      }
    }
  }

  plantTrees() {
    const g = CONFIG.ground;
    const rand = rngStream(this.seed + 999);
    let planted = 0;
    for (let attempt = 0; attempt < 90 && planted < 9; attempt++) {
      const x = rand.int(8, W - 9);
      const z = rand.int(8, D - 9);
      const r = Math.hypot(x - g.cx, z - g.cz);
      if (r > g.radius - 4 || r < 4) continue;
      const top = this.topSolid(x, z, 40);
      if (this.get(x, top, z) !== MOSS) continue;
      const trunk = rand.int(3, 5);
      for (let i = 1; i <= trunk; i++) this.set(x, top + i, z, PALE);
      const cy = top + trunk;
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          for (let dy = 0; dy <= 2; dy++) {
            const dist = Math.abs(dx) + Math.abs(dz) + dy;
            if (dist > 3) continue;
            if (dx === 0 && dz === 0 && dy < 2) continue;
            if (this.get(x + dx, cy + dy, z + dz) === AIR) this.set(x + dx, cy + dy, z + dz, LEAF);
          }
        }
      }
      planted++;
    }
  }

  placePads() {
    const cx = CONFIG.ground.cx;
    const cz = CONFIG.ground.cz;
    const spots = [
      { x: cx + 5, z: cz + 3 },
      { x: cx - 7, z: cz - 4 },
    ];
    for (const spot of spots) {
      const top = this.topSolid(spot.x, spot.z, 40);
      const y = top + 1;
      this.set(spot.x, y, spot.z, PAD);
      this.set(spot.x, y + 1, spot.z, AIR);
      this.pads.push({ x: spot.x + 0.5, y: y + 0.5, z: spot.z + 0.5, gravity: -1 });
    }
    const sx = CONFIG.sky.cx;
    const sz = CONFIG.sky.cz;
    const skySpots = [
      { x: sx - 4, z: sz + 3 },
      { x: sx + 6, z: sz - 5 },
    ];
    for (const spot of skySpots) {
      const under = this.bottomSolid(spot.x, spot.z, 40);
      const y = under - 1;
      this.set(spot.x, y, spot.z, PAD);
      this.set(spot.x, y + 1, spot.z, NIGHT);
      this.pads.push({ x: spot.x + 0.5, y: y + 0.5, z: spot.z + 0.5, gravity: 1 });
    }
  }

  placeCrystals() {
    const g = CONFIG.ground;
    const s = CONFIG.sky;
    const ground = [
      { x: g.cx - 12, z: g.cz + 5 },
      { x: g.cx + 9, z: g.cz - 10 },
      { x: g.cx - 1, z: g.cz + 13 },
    ];
    const sky = [
      { x: s.cx - 8, z: s.cz + 2 },
      { x: s.cx + 6, z: s.cz + 6 },
      { x: s.cx + 1, z: s.cz - 9 },
    ];
    for (const spot of ground) {
      const y = this.topSolid(spot.x, spot.z, 40);
      this.crystals.push({ x: spot.x + 0.5, y: y + 1.6, z: spot.z + 0.5, taken: false, sky: false });
    }
    for (const spot of sky) {
      const y = this.bottomSolid(spot.x, spot.z, 40);
      this.crystals.push({ x: spot.x + 0.5, y: y - 1.5, z: spot.z + 0.5, taken: false, sky: true });
    }
  }

  /** Highest solid block in a column, searched downwards from `from`. */
  topSolid(x, z, from = Y1 - 1) {
    for (let y = from; y >= Y0; y--) if (this.isSolid(x, y, z)) return y;
    return Y0;
  }

  /** Lowest solid block in a column above `from`, searched upwards. */
  bottomSolid(x, z, from = 40) {
    for (let y = from; y < Y1; y++) if (this.isSolid(x, y, z)) return y;
    return Y1 - 1;
  }

  /**
   * Voxel raycast (Amanatides/Woo): walks the grid from origin along dir and returns the first
   * solid cell plus the face normal it was entered through. Used for mining and placing.
   */
  raycast(ox, oy, oz, dx, dy, dz, maxDist = CONFIG.player.reach) {
    const len = Math.hypot(dx, dy, dz) || 1;
    dx /= len;
    dy /= len;
    dz /= len;
    let x = Math.floor(ox);
    let y = Math.floor(oy);
    let z = Math.floor(oz);
    const stepX = dx > 0 ? 1 : -1;
    const stepY = dy > 0 ? 1 : -1;
    const stepZ = dz > 0 ? 1 : -1;
    const tDeltaX = dx === 0 ? Infinity : Math.abs(1 / dx);
    const tDeltaY = dy === 0 ? Infinity : Math.abs(1 / dy);
    const tDeltaZ = dz === 0 ? Infinity : Math.abs(1 / dz);
    let tMaxX = dx === 0 ? Infinity : ((dx > 0 ? x + 1 - ox : ox - x) * tDeltaX);
    let tMaxY = dy === 0 ? Infinity : ((dy > 0 ? y + 1 - oy : oy - y) * tDeltaY);
    let tMaxZ = dz === 0 ? Infinity : ((dz > 0 ? z + 1 - oz : oz - z) * tDeltaZ);
    let normal = { x: 0, y: 0, z: 0 };
    for (let guard = 0; guard < 256; guard++) {
      if (this.isSolid(x, y, z)) return { x, y, z, normal };
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        if (tMaxX > maxDist) return null;
        x += stepX;
        tMaxX += tDeltaX;
        normal = { x: -stepX, y: 0, z: 0 };
      } else if (tMaxY < tMaxZ) {
        if (tMaxY > maxDist) return null;
        y += stepY;
        tMaxY += tDeltaY;
        normal = { x: 0, y: -stepY, z: 0 };
      } else {
        if (tMaxZ > maxDist) return null;
        z += stepZ;
        tMaxZ += tDeltaZ;
        normal = { x: 0, y: 0, z: -stepZ };
      }
    }
    return null;
  }
}
