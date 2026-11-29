// SKYFALL — deterministic randomness.
//
// The islands, their caves and ore seams, the trees, the pads and the crystal spots are all
// derived from one integer seed. Nothing in this file calls Math.random: a seed always
// rebuilds the same world, which is what makes `?seed=N` screenshots reproducible.

/**
 * Mulberry32, a small fast PRNG. Returns floats in [0,1) and holds its whole state in one
 * 32-bit integer, so two streams with different seeds never interact.
 */
export function mulberry32(seed) {
  let state = seed >>> 0;
  return function next() {
    state = (state + 0x6d2b79f5) >>> 0;
    let z = state;
    z = Math.imul(z ^ (z >>> 15), z | 1);
    z ^= z + Math.imul(z ^ (z >>> 7), z | 61);
    return ((z ^ (z >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Mix three lattice coordinates with a seed into one well-spread 32-bit value. This is the
 * only hash the noise below uses, so 2D noise is just 3D noise with y pinned to zero.
 */
function hash3(ix, iy, iz, seed) {
  let h = Math.imul(ix | 0, 0x1b873593);
  h = Math.imul(h ^ (iy | 0), 0x85ebca6b);
  h = Math.imul(h ^ (iz | 0), 0xc2b2ae35);
  h = Math.imul(h ^ (seed | 0), 0x27d4eb2f);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2545f491);
  h ^= h >>> 13;
  return h >>> 0;
}

const unit = (h) => h / 4294967296;

// Smoothstep on the fractional part of a lattice cell: C1-continuous, so surfaces curve
// instead of showing the lattice's grid.
const fade = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

/** Smooth value noise sampled on a 2D lattice; returns 0..1. */
export function noise2(x, z, seed) {
  const x0 = Math.floor(x);
  const z0 = Math.floor(z);
  const tx = fade(x - x0);
  const tz = fade(z - z0);
  const a = unit(hash3(x0, 0, z0, seed));
  const b = unit(hash3(x0 + 1, 0, z0, seed));
  const c = unit(hash3(x0, 0, z0 + 1, seed));
  const d = unit(hash3(x0 + 1, 0, z0 + 1, seed));
  return lerp(lerp(a, b, tx), lerp(c, d, tx), tz);
}

/** Smooth value noise sampled on a 3D lattice; returns 0..1. */
export function noise3(x, y, z, seed) {
  const x0 = Math.floor(x);
  const y0 = Math.floor(y);
  const z0 = Math.floor(z);
  const tx = fade(x - x0);
  const ty = fade(y - y0);
  const tz = fade(z - z0);

  const c000 = unit(hash3(x0, y0, z0, seed));
  const c100 = unit(hash3(x0 + 1, y0, z0, seed));
  const c010 = unit(hash3(x0, y0 + 1, z0, seed));
  const c110 = unit(hash3(x0 + 1, y0 + 1, z0, seed));
  const c001 = unit(hash3(x0, y0, z0 + 1, seed));
  const c101 = unit(hash3(x0 + 1, y0, z0 + 1, seed));
  const c011 = unit(hash3(x0, y0 + 1, z0 + 1, seed));
  const c111 = unit(hash3(x0 + 1, y0 + 1, z0 + 1, seed));

  const lower = lerp(lerp(c000, c100, tx), lerp(c010, c110, tx), ty);
  const upper = lerp(lerp(c001, c101, tx), lerp(c011, c111, tx), ty);
  return lerp(lower, upper, tz);
}

/** How much weight of the whole fractal each successive octave contributes. */
const OCTAVE_GAIN = 0.5;
/** How much finer each octave is than the one below it. */
const OCTAVE_LACUNARITY = 2.03;

/**
 * Fractal value noise on a 2D lattice. `octaves` layers at halving amplitude and roughly
 * doubling frequency, summed and renormalised so the result stays in 0..1.
 */
export function fbm2(x, z, seed, octaves = 3) {
  let total = 0;
  let amplitude = 1;
  let norm = 0;
  let px = x;
  let pz = z;
  for (let i = 0; i < octaves; i++) {
    total += noise2(px, pz, seed + i * 1013) * amplitude;
    norm += amplitude;
    amplitude *= OCTAVE_GAIN;
    px *= OCTAVE_LACUNARITY;
    pz *= OCTAVE_LACUNARITY;
  }
  return total / norm;
}

/** 3D fractal value noise, used for cave worms and ore pockets. Returns 0..1. */
export function fbm3(x, y, z, seed, octaves = 2) {
  let total = 0;
  let amplitude = 1;
  let norm = 0;
  let scale = 1;
  for (let i = 0; i < octaves; i++) {
    total += noise3(x * scale, y * scale, z * scale, seed + i * 733) * amplitude;
    norm += amplitude;
    amplitude *= OCTAVE_GAIN;
    scale *= OCTAVE_LACUNARITY - 0.02;
  }
  return total / norm;
}

/**
 * An independent seeded stream with the draws generation code actually asks for: floats in
 * a range, inclusive integers, a probability test, and a pick from a list.
 */
export function rngStream(seed) {
  const next = mulberry32(seed);
  return {
    next,
    range: (lo, hi) => lo + next() * (hi - lo),
    int: (lo, hi) => Math.floor(lo + next() * (hi - lo + 1)),
    chance: (p) => next() < p,
    pick: (list) => list[Math.floor(next() * list.length)],
  };
}
