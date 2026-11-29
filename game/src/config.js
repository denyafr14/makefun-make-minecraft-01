// SKYFALL — the single source of truth for tuning numbers and block definitions.
//
// Gameplay code never invents a literal: the world asks config how big it is, the player
// asks how fast it may move, the renderer asks how wide its lens is. Change a number here
// and every system follows. Block ids are array indices, so table order is load-bearing.

export const CONFIG = {
  // The seed used when the URL carries no `?seed=`; the same seed rebuilds the world.
  seed: 7,

  // One flat byte array of width × depth × (yMax - yMin) voxels.
  world: {
    width: 64,
    depth: 64,
    yMin: -8,
    yMax: 88,
    chunk: 16,
  },

  // The two islands. Both are generated as radial lenses, one of them upside down.
  ground: { cx: 32, cz: 32, radius: 25 },
  sky: { cx: 36, cz: 28, radius: 16, underside: 62, thickness: 11 },

  player: {
    width: 0.62,
    height: 1.8,
    eye: 1.62,
    walk: 5.4,
    sprint: 7.1,
    accel: 46,
    airAccel: 15,
    jump: 8.4,
    gravity: 25,
    terminal: 44,
    reach: 6.5,
    sensitivity: 0.0021,
    maxPitch: Math.PI / 2 - 0.02,
    flipCooldown: 0.45,
    breakRepeat: 0.2,
    stepHeight: 0.52,
    coyote: 0.09,
    jumpBuffer: 0.12,
    bob: 0.03,
  },

  // Camera and renderer. A single wide-ish lens keeps the rim of each island in frame.
  view: {
    fov: 72,
    near: 0.08,
    far: 640,
    pixelRatioCap: 2,
    skyRadius: 420,
  },

  // How fast the camera rolls through its half turn after a flip (higher = snappier).
  rollSpeed: 8.5,

  lives: 3,
  crystals: 6,

  // Leaving this band vertically means the player fell into the void and loses a life.
  voidLow: -20,
  voidHigh: 104,

  audio: { volume: 0.15 },

  palette: {
    skyLow: 0x11908d,
    skyHigh: 0x4e1f7a,
    horizon: 0x8a5bd0,
    skyRim: 0x38e8cf,
    fog: 0x352a69,
    fogNear: 52,
    fogFar: 190,
    crystal: 0x8ff8ff,
    crystalCore: 0xe9ffff,
    highlight: 0xfff2a6,
    motes: 0xd8ccff,
  },
};

// `solid` blocks stop the player and get meshed. `placeable` blocks appear in the hotbar.
// `hardness` is the seconds of holding the mouse before the next bite, so tougher rock
// slows a dig rather than cycling at one fixed rate.
export const BLOCKS = [
  { id: 0, name: 'Air', color: 0x000000, solid: false, hardness: 0 },
  { id: 1, name: 'Mossrock', color: 0x7ec257, solid: true, placeable: true, hardness: 0.16 },
  { id: 2, name: 'Greystone', color: 0x8e95ab, solid: true, placeable: true, hardness: 0.3 },
  { id: 3, name: 'Nightstone', color: 0x474d6c, solid: true, placeable: true, hardness: 0.42 },
  { id: 4, name: 'Palewood', color: 0xe7cd96, solid: true, placeable: true, hardness: 0.24 },
  { id: 5, name: 'Amberite', color: 0xffab3c, solid: true, placeable: true, hardness: 0.34 },
  { id: 6, name: 'Lumenblock', color: 0x74e9ff, solid: true, placeable: true, hardness: 0.34 },
  { id: 7, name: 'Flip Pad', color: 0xf4459b, solid: true, hardness: 0.5 },
  { id: 8, name: 'Skyglass', color: 0x9fe6ff, solid: true, placeable: true, hardness: 0.2 },
  { id: 9, name: 'Leaf', color: 0x4fa95f, solid: true, hardness: 0.1 },
];

export const AIR = 0;
export const MOSS = 1;
export const STONE = 2;
export const NIGHT = 3;
export const PALE = 4;
export const AMBER = 5;
export const LUMEN = 6;
export const PAD = 7;
export const GLASS = 8;
export const LEAF = 9;

// One baked brightness per cube face: +Y, -Y, +X, -X, +Z, -Z. The scene has no lights,
// so a face's shade is just its base colour multiplied by one of these.
export const FACE_SHADE = [1.0, 0.6, 0.9, 0.73, 0.84, 0.67];

export const PLACEABLE = BLOCKS.filter((block) => block.placeable);

/** Look up a block definition by id, falling back to air for out-of-range ids. */
export function block(id) {
  return BLOCKS[id] ?? BLOCKS[AIR];
}
