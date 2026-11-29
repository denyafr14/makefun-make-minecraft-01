// SKYFALL — turns the voxel array into render meshes.
//
// Every chunk becomes one geometry holding only the faces that touch open air. No lights
// exist in the scene: each face gets a baked shade, each corner a baked ambient-occlusion
// factor, and each block a tiny deterministic brightness grain, which is enough to make a
// flat-colour voxel world read three-dimensionally.

import * as THREE from '../vendor/three.min.js';
import { BLOCKS, FACE_SHADE, AIR, CONFIG } from './config.js';

// A face: which axis it points along, its shade slot, its four corners (counter-clockwise
// seen from outside), and — filled in below — the neighbour offsets used for AO.
const RAW_FACES = [
  { axis: 1, sign: 1, shade: 0, corners: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { axis: 1, sign: -1, shade: 1, corners: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { axis: 0, sign: 1, shade: 2, corners: [[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0]] },
  { axis: 0, sign: -1, shade: 3, corners: [[0, 0, 1], [0, 0, 0], [0, 1, 0], [0, 1, 1]] },
  { axis: 2, sign: 1, shade: 4, corners: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { axis: 2, sign: -1, shade: 5, corners: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];

const FACES = RAW_FACES.map((face) => {
  const normal = [0, 0, 0];
  normal[face.axis] = face.sign;
  const tangents = [0, 1, 2].filter((axis) => axis !== face.axis);

  // For each corner, which two outside cells touch it (in the face's plane) and which
  // diagonal cell meets both. Cached so the hot meshing loop allocates nothing.
  const ao = face.corners.map((p) => {
    const bias = [p[tangents[0]] === 1 ? 1 : -1, p[tangents[1]] === 1 ? 1 : -1];
    const side1 = normal.slice();
    side1[tangents[0]] += bias[0];
    const side2 = normal.slice();
    side2[tangents[1]] += bias[1];
    const corner = normal.slice();
    corner[tangents[0]] += bias[0];
    corner[tangents[1]] += bias[1];
    return [side1, side2, corner];
  });

  return { ...face, normal, ao };
});

// Brightness per number of occluding neighbours (0..3).
const AO_LEVEL = [1.0, 0.86, 0.74, 0.6];
// The triangle order that turns a corner quad into two triangles.
const QUAD = [0, 1, 2, 0, 2, 3];

const BASE = BLOCKS.map((definition) => {
  const color = new THREE.Color(definition.color);
  return [color.r, color.g, color.b];
});

// A cheap per-cell hash, so each block is a hair lighter or darker than its neighbours.
function grainOf(x, y, z, id) {
  let h = Math.imul(x | 0, 0x2c1b3c6d) ^ Math.imul(y | 0, 0x297a2d39);
  h = Math.imul(h ^ (z | 0), 0x1b56c4e9) ^ Math.imul(h ^ (id | 0), 0x9e3779b1);
  h ^= h >>> 15;
  return 0.94 + ((h >>> 8) & 15) * (0.12 / 15);
}

export class ChunkMesher {
  constructor(world, scene) {
    this.world = world;
    this.scene = scene;
    this.size = CONFIG.world.chunk;
    this.chunksX = Math.ceil(world.width / this.size);
    this.chunksZ = Math.ceil(world.depth / this.size);
    this.material = new THREE.MeshBasicMaterial({
      vertexColors: true,
      side: THREE.DoubleSide,
    });
    this.meshes = new Map();
  }

  buildAll() {
    for (let cx = 0; cx < this.chunksX; cx++) {
      for (let cz = 0; cz < this.chunksZ; cz++) this.buildChunk(cx, cz);
    }
    this.world.dirty.clear();
  }

  /** Rebuild just the chunks the world marked dirty. */
  refresh() {
    if (this.world.dirty.size === 0) return;
    const pending = [...this.world.dirty];
    this.world.dirty.clear();
    for (const key of pending) {
      const [cx, cz] = key.split(',').map(Number);
      if (cx < 0 || cz < 0 || cx >= this.chunksX || cz >= this.chunksZ) continue;
      this.buildChunk(cx, cz);
    }
  }

  buildChunk(cx, cz) {
    const world = this.world;
    const size = this.size;
    const x0 = cx * size;
    const z0 = cz * size;
    const x1 = Math.min(x0 + size, world.width);
    const z1 = Math.min(z0 + size, world.depth);
    const positions = [];
    const colors = [];
    // One quad's four corners land here first; the triangles are then emitted from it, so
    // every face contributes exactly six vertices.
    const cornerPos = new Float64Array(12);
    const cornerCol = new Float64Array(12);

    for (let x = x0; x < x1; x++) {
      for (let z = z0; z < z1; z++) {
        const { min, max } = world.columnRange(x, z);
        for (let y = min; y <= max; y++) {
          const id = world.get(x, y, z);
          if (id === AIR) continue;
          const base = BASE[id];
          const grain = grainOf(x, y, z, id);

          for (let f = 0; f < FACES.length; f++) {
            const face = FACES[f];
            const n = face.normal;
            if (world.isSolid(x + n[0], y + n[1], z + n[2])) continue;

            const light = FACE_SHADE[face.shade] * grain;
            const r = base[0] * light;
            const g = base[1] * light;
            const b = base[2] * light;

            // Four corner colours, then the two triangles that use them.
            for (let corner = 0; corner < 4; corner++) {
              const [side1, side2, diag] = face.ao[corner];
              const a = world.isSolid(x + side1[0], y + side1[1], z + side1[2]) ? 1 : 0;
              const b2 = world.isSolid(x + side2[0], y + side2[1], z + side2[2]) ? 1 : 0;
              // Two touching walls close the corner completely; otherwise the diagonal
              // still darkens it a little.
              const occluded = a && b2
                ? 3
                : a + b2 + (world.isSolid(x + diag[0], y + diag[1], z + diag[2]) ? 1 : 0);
              const ao = AO_LEVEL[occluded];
              const p = face.corners[corner];
              const at = corner * 3;
              cornerPos[at] = x + p[0];
              cornerPos[at + 1] = y + p[1];
              cornerPos[at + 2] = z + p[2];
              cornerCol[at] = r * ao;
              cornerCol[at + 1] = g * ao;
              cornerCol[at + 2] = b * ao;
            }

            for (let i = 0; i < 6; i++) {
              const at = QUAD[i] * 3;
              positions.push(cornerPos[at], cornerPos[at + 1], cornerPos[at + 2]);
              colors.push(cornerCol[at], cornerCol[at + 1], cornerCol[at + 2]);
            }
          }
        }
      }
    }

    const key = `${cx},${cz}`;
    this.dropChunk(key);
    if (positions.length === 0) return;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeBoundingSphere();

    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.matrixAutoUpdate = false;
    mesh.frustumCulled = true;
    this.scene.add(mesh);
    this.meshes.set(key, mesh);
  }

  dropChunk(key) {
    const previous = this.meshes.get(key);
    if (!previous) return;
    this.scene.remove(previous);
    previous.geometry.dispose();
    this.meshes.delete(key);
  }

  /** Remove every mesh and free its geometry; used when a new world replaces this one. */
  dispose() {
    for (const key of [...this.meshes.keys()]) this.dropChunk(key);
    this.material.dispose();
  }
}
