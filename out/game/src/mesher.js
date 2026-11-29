// SKYFALL — chunk meshing: every 16x16 column of the world becomes one buffer geometry, with
// only the faces that touch open air emitted, and a flat shade baked into each face's colour.

import * as THREE from '../vendor/three.min.js';
import { BLOCKS, FACE_SHADE, AIR, CONFIG } from './config.js';

const FACES = [
  { n: [0, 1, 0], shade: 0, v: [[0, 1, 1], [1, 1, 1], [1, 1, 0], [0, 1, 0]] },
  { n: [0, -1, 0], shade: 1, v: [[0, 0, 0], [1, 0, 0], [1, 0, 1], [0, 0, 1]] },
  { n: [1, 0, 0], shade: 2, v: [[1, 0, 0], [1, 0, 1], [1, 1, 1], [1, 1, 0]] },
  { n: [-1, 0, 0], shade: 3, v: [[0, 0, 1], [0, 0, 0], [0, 1, 0], [0, 1, 1]] },
  { n: [0, 0, 1], shade: 4, v: [[0, 0, 1], [1, 0, 1], [1, 1, 1], [0, 1, 1]] },
  { n: [0, 0, -1], shade: 5, v: [[1, 0, 0], [0, 0, 0], [0, 1, 0], [1, 1, 0]] },
];

const COLORS = BLOCKS.map((b) => new THREE.Color(b.color));

function faceColor(id, shadeIndex, out) {
  const base = COLORS[id];
  const k = FACE_SHADE[shadeIndex];
  out[0] = base.r * k;
  out[1] = base.g * k;
  out[2] = base.b * k;
}

export class ChunkMesher {
  constructor(world, scene) {
    this.world = world;
    this.scene = scene;
    this.chunkSize = CONFIG.world.chunk;
    this.chunksX = Math.floor(world.width / this.chunkSize);
    this.chunksZ = Math.floor(world.depth / this.chunkSize);
    this.material = new THREE.MeshBasicMaterial({ vertexColors: true, side: THREE.DoubleSide });
    this.meshes = new Map();
  }

  key(cx, cz) {
    return `${cx},${cz}`;
  }

  buildAll() {
    for (let cx = 0; cx < this.chunksX; cx++) {
      for (let cz = 0; cz < this.chunksZ; cz++) this.buildChunk(cx, cz);
    }
    this.world.dirty.clear();
  }

  /** Rebuild the chunks the world says changed, and drop the rest of its dirty set. */
  refresh() {
    if (this.world.dirty.size === 0) return;
    for (const key of this.world.dirty) {
      const [cx, cz] = key.split(',').map(Number);
      this.buildChunk(cx, cz);
    }
    this.world.dirty.clear();
  }

  buildChunk(cx, cz) {
    const world = this.world;
    const size = this.chunkSize;
    const x0 = cx * size;
    const z0 = cz * size;
    const positions = [];
    const colors = [];
    const color = [0, 0, 0];

    for (let x = x0; x < x0 + size; x++) {
      for (let z = z0; z < z0 + size; z++) {
        for (let y = world.yMin; y < world.yMax; y++) {
          const id = world.get(x, y, z);
          if (id === AIR) continue;
          for (let f = 0; f < 6; f++) {
            const face = FACES[f];
            const nx = x + face.n[0];
            const ny = y + face.n[1];
            const nz = z + face.n[2];
            if (world.isSolid(nx, ny, nz)) continue;
            faceColor(id, face.shade, color);
            const v = face.v;
            for (const tri of [0, 1, 2, 0, 2, 3]) {
              const p = v[tri];
              positions.push(x + p[0], y + p[1], z + p[2]);
              colors.push(color[0], color[1], color[2]);
            }
          }
        }
      }
    }

    const key = this.key(cx, cz);
    const old = this.meshes.get(key);
    if (old) {
      this.scene.remove(old);
      old.geometry.dispose();
      this.meshes.delete(key);
    }
    if (positions.length === 0) return;

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    geometry.computeBoundingSphere();
    const mesh = new THREE.Mesh(geometry, this.material);
    mesh.frustumCulled = true;
    mesh.matrixAutoUpdate = false;
    this.scene.add(mesh);
    this.meshes.set(key, mesh);
  }
}
