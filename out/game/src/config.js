// SKYFALL — shared constants: world size, block kinds, player feel, palette.
// One place for every tuning number so the other modules stay about behaviour, not magic values.

export const CONFIG = {
  seed: 7,

  world: {
    width: 64,
    depth: 64,
    yMin: -8,
    yMax: 88,
    chunk: 16,
  },

  ground: { cx: 32, cz: 32, radius: 25 },
  sky: { cx: 36, cz: 28, radius: 16, underside: 62, thickness: 11 },

  player: {
    width: 0.62,
    height: 1.8,
    eye: 1.62,
    walk: 5.6,
    accel: 42,
    airAccel: 16,
    jump: 8.6,
    gravity: 26,
    terminal: 46,
    reach: 6.5,
    sensitivity: 0.0022,
    maxPitch: Math.PI / 2 - 0.02,
    flipCooldown: 0.45,
    breakRepeat: 0.22,
  },

  lives: 3,
  crystals: 6,
  voidLow: -22,
  voidHigh: 104,

  palette: {
    skyLow: 0x12918f,
    skyHigh: 0x52217d,
    horizon: 0x8f5fd0,
    skyRim: 0x35e4cd,
    fog: 0x3b2f70,
    fogNear: 54,
    fogFar: 196,
    crystal: 0x8ff8ff,
    crystalCore: 0xe6ffff,
    highlight: 0xfff1a8,
  },
};

// Block kinds. The index in this table is the block id stored in the voxel array.
// `placeable` decides which shows in the number-key picker; `shade` tints the top face.
export const BLOCKS = [
  { id: 0, name: 'Air', color: 0x000000, solid: false },
  { id: 1, name: 'Mossrock', color: 0x7ec257, solid: true, placeable: true },
  { id: 2, name: 'Greystone', color: 0x8e95ab, solid: true, placeable: true },
  { id: 3, name: 'Nightstone', color: 0x474d6c, solid: true, placeable: true },
  { id: 4, name: 'Palewood', color: 0xe7cd96, solid: true, placeable: true },
  { id: 5, name: 'Amberite', color: 0xffab3c, solid: true, placeable: true },
  { id: 6, name: 'Lumenblock', color: 0x74e9ff, solid: true, placeable: true },
  { id: 7, name: 'Flip Pad', color: 0xf4459b, solid: true },
  { id: 8, name: 'Skyglass', color: 0x9fe6ff, solid: true, placeable: true },
  { id: 9, name: 'Leaf', color: 0x4fa95f, solid: true },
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

// Face brightness, baked into the mesh colours: flat shading with no lights in the scene.
export const FACE_SHADE = [1.0, 0.62, 0.9, 0.74, 0.84, 0.68]; // +Y -Y +X -X +Z -Z

export const PLACEABLE = BLOCKS.filter((b) => b.placeable);
