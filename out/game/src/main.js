// SKYFALL — boot and the game loop: scene and two-tone sky, the fixed-step simulation, the
// gravity flip and its camera roll, mining/building through the block raycast, crystals, lives,
// the fail/win/restart flow, and the hook that lets shots.js stage a deterministic screenshot.

import * as THREE from '../vendor/three.min.js';
import { CONFIG, PLACEABLE, PAD, AIR } from './config.js';
import { World } from './world.js';
import { ChunkMesher } from './mesher.js';
import { Player } from './player.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { Sound } from './audio.js';
import { applyShot } from './shots.js';

const params = new URLSearchParams(location.search);
const requestedSeed = Number(params.get('seed'));
const SEED = Number.isFinite(requestedSeed) && requestedSeed > 0 ? Math.floor(requestedSeed) : CONFIG.seed;
const SHOT = params.get('shot');

class Game {
  constructor() {
    this.canvas = document.getElementById('view');
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setClearColor(CONFIG.palette.fog, 1);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(CONFIG.palette.fog, CONFIG.palette.fogNear, CONFIG.palette.fogFar);
    this.camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.08, 620);
    this.camera.rotation.order = 'YXZ';

    this.sound = new Sound();
    this.state = 'title';
    this.frozen = false;
    this.stopped = false;
    this.flipCount = 0;
    this.roll = 0;
    this.elapsed = 0;
    this.acc = 0;
    this.lastTime = 0;
    this.crystalMeshes = [];

    this.buildSky();
    this.world = new World(SEED);
    this.world.generate();
    this.mesher = new ChunkMesher(this.world, this.scene);
    this.mesher.buildAll();
    this.player = new Player(this.world);
    this.buildCrystals();
    this.buildMotes();
    this.buildHighlight();

    this.stats = { crystals: 0, lives: CONFIG.lives, flips: 0, placed: 0, broken: 0 };
    this.hud = new Hud(() => this.startPlay(), () => this.restart());
    this.hud.setSeed(SEED);

    this.input = new Input(this.canvas, {
      onFlip: () => this.flipGravity(),
      onRestart: () => this.restart(),
      onSelect: (i) => this.hud.setSelection(i),
      onLockChange: (locked) => this.onLockChange(locked),
      onCanvasClick: () => this.state === 'play',
    });
    this.hud.setSelection(0);
    this.hud.setGravity(false);
    this.hud.setLives(CONFIG.lives);
    this.hud.setCrystals(0);

    window.addEventListener('resize', () => this.onResize());

    if (SHOT) {
      this.state = 'shot';
      applyShot(this, SHOT);
    } else {
      this.hud.showScreen('title');
    }
    this.lastTime = performance.now();
    requestAnimationFrame((t) => this.loop(t));
  }

  buildSky() {
    const uniforms = {
      low: { value: new THREE.Color(CONFIG.palette.skyLow) },
      high: { value: new THREE.Color(CONFIG.palette.skyHigh) },
      horizon: { value: new THREE.Color(CONFIG.palette.horizon) },
      rim: { value: new THREE.Color(CONFIG.palette.skyRim) },
    };
    const material = new THREE.ShaderMaterial({
      uniforms,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vPos;
        void main() {
          vPos = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 low;
        uniform vec3 high;
        uniform vec3 horizon;
        uniform vec3 rim;
        varying vec3 vPos;
        void main() {
          float h = normalize(vPos).y;
          // Two-tone sky: teal below the horizon, violet above it, so a flipped view reads at once.
          vec3 below = mix(low, rim, smoothstep(-0.85, 0.0, h));
          vec3 above = mix(horizon, high, smoothstep(0.0, 0.62, h));
          vec3 col = mix(below, above, smoothstep(-0.02, 0.02, h));
          float band = exp(-pow(h * 5.5, 2.0));
          col += rim * band * 0.07;
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(400, 32, 24), material);
    this.sky.renderOrder = -100;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
  }

  buildCrystals() {
    const geoCore = new THREE.OctahedronGeometry(0.34, 0);
    const geoHalo = new THREE.OctahedronGeometry(0.6, 0);
    const coreMat = new THREE.MeshBasicMaterial({ color: CONFIG.palette.crystalCore });
    const haloMat = new THREE.MeshBasicMaterial({
      color: CONFIG.palette.crystal,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ringMat = new THREE.MeshBasicMaterial({
      color: CONFIG.palette.crystal,
      transparent: true,
      opacity: 0.5,
      depthWrite: false,
    });
    for (const crystal of this.world.crystals) {
      const group = new THREE.Group();
      group.position.set(crystal.x, crystal.y, crystal.z);
      const core = new THREE.Mesh(geoCore, coreMat);
      const halo = new THREE.Mesh(geoHalo, haloMat);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.72, 0.03, 6, 22), ringMat);
      ring.rotation.x = Math.PI / 2;
      group.add(core, halo, ring);
      this.scene.add(group);
      this.crystalMeshes.push({ group, crystal, spin: Math.random() * Math.PI });
    }
  }

  /** Slow drifting motes, so the open air between the islands feels like weather, not a gap. */
  buildMotes() {
    const count = 420;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = 4 + Math.random() * 56;
      positions[i * 3 + 1] = -4 + Math.random() * 88;
      positions[i * 3 + 2] = 4 + Math.random() * 56;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: 0xd6c8ff,
      size: 0.16,
      transparent: true,
      opacity: 0.5,
      sizeAttenuation: true,
      depthWrite: false,
    });
    this.motes = new THREE.Points(geometry, material);
    this.scene.add(this.motes);
  }

  buildHighlight() {
    const box = new THREE.BoxGeometry(1.004, 1.004, 1.004);
    const edges = new THREE.EdgesGeometry(box);
    this.highlight = new THREE.LineSegments(
      edges,
      new THREE.LineBasicMaterial({ color: CONFIG.palette.highlight, transparent: true, opacity: 0.9 }),
    );
    this.highlight.visible = false;
    this.scene.add(this.highlight);
  }

  // ---- flow -------------------------------------------------------------

  startPlay() {
    this.sound.ensure();
    this.state = 'play';
    this.hud.showScreen('play');
    this.hud.resetCache();
    this.hud.setGravity(this.player.inverted);
    this.hud.setLives(this.stats.lives);
    this.hud.setCrystals(this.stats.crystals);
    this.hud.setSelection(this.input.selected);
    this.input.lock();
    this.hud.flash('Collect six sky-crystals — G flips gravity', 3.4);
  }

  onLockChange(locked) {
    if (this.state !== 'play') return;
    this.hud.showScreen(locked ? 'play' : 'pause');
  }

  restart() {
    if (this.state === 'shot' || this.state === 'title') return;
    this.world = new World(SEED);
    this.world.generate();
    this.scene.remove(...this.mesher.meshes.values());
    this.mesher = new ChunkMesher(this.world, this.scene);
    this.mesher.buildAll();
    this.player = new Player(this.world);
    for (const entry of this.crystalMeshes) this.scene.remove(entry.group);
    this.crystalMeshes = [];
    this.buildCrystals();
    this.stats = { crystals: 0, lives: CONFIG.lives, flips: 0, placed: 0, broken: 0 };
    this.flipCount = 0;
    this.roll = 0;
    this.elapsed = 0;
    this.input.clear();
    this.state = 'play';
    this.hud.resetCache();
    this.hud.setGravity(false);
    this.hud.setLives(CONFIG.lives);
    this.hud.setCrystals(0);
    this.hud.showScreen('play');
    this.input.lock();
    this.hud.flash('New island, same seed — go again', 2.4);
  }

  flipGravity() {
    if (this.state !== 'play' && this.state !== 'shot') return;
    if (!this.player.flip()) return;
    this.flipCount++;
    this.stats.flips++;
    this.rollTarget = this.flipCount * Math.PI;
    this.hud.setGravity(this.player.inverted);
    this.sound.flip();
    this.hud.flash(this.player.inverted ? 'Falling up — the sky island is the floor now' : 'Falling down — the ground island is under you', 2.4);
  }

  loseLife() {
    this.sound.hurt();
    this.stats.lives--;
    this.hud.setLives(this.stats.lives);
    if (this.stats.lives <= 0) {
      this.state = 'dead';
      this.hud.showFail(this.stats);
      if (document.exitPointerLock) document.exitPointerLock();
      return;
    }
    this.player.reset(this.world.spawn);
    this.flipCount = 0;
    this.roll = 0;
    this.rollTarget = 0;
    this.hud.resetCache();
    this.hud.setGravity(false);
    this.hud.flash(`Void took a life — ${this.stats.lives} left`, 2.6);
  }

  win() {
    this.state = 'won';
    this.sound.win();
    if (document.exitPointerLock) document.exitPointerLock();
    const mins = Math.floor(this.elapsed / 60);
    const secs = Math.floor(this.elapsed % 60);
    this.hud.showWin({ ...this.stats, time: `${mins}:${String(secs).padStart(2, '0')}` });
  }

  // ---- simulation -------------------------------------------------------

  loop(now) {
    if (this.stopped) return;
    requestAnimationFrame((t) => this.loop(t));
    const dt = Math.min(0.1, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.acc += dt;
    const stepSize = 1 / 60;
    let guard = 0;
    while (this.acc >= stepSize && guard < 8) {
      this.step(stepSize);
      this.acc -= stepSize;
      guard++;
    }
    if (guard === 8) this.acc = 0;
    this.updateCamera(dt);
    this.animate(dt);
    this.hud.tick(dt);
    this.renderer.render(this.scene, this.camera);
  }

  step(dt) {
    if (this.state !== 'play' || this.frozen) return;
    this.elapsed += dt;

    const look = this.input.takeLook();
    if (look.x !== 0 || look.y !== 0) this.player.look(look.x, look.y);

    const result = this.player.step(dt, this.input.controls(), this.world);
    if (result.pad && result.pad.id === PAD) this.flipGravity();

    for (const action of this.input.takeActions(dt)) {
      if (action === 'break') this.breakBlock();
      else this.placeBlock();
    }

    this.updateTarget();
    this.collectCrystals();
    this.updateNearest();

    if (this.player.center.y < CONFIG.voidLow || this.player.center.y > CONFIG.voidHigh) this.loseLife();
    if (this.mesher.world.dirty.size) this.mesher.refresh();
  }

  updateTarget() {
    const eye = this.player.eye();
    const dir = this.player.forward();
    const hit = this.world.raycast(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, CONFIG.player.reach);
    this.targetHit = hit;
    if (!hit) {
      this.highlight.visible = false;
      return;
    }
    this.highlight.visible = true;
    this.highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
  }

  breakBlock() {
    const hit = this.targetHit;
    if (!hit) return;
    this.world.set(hit.x, hit.y, hit.z, AIR);
    this.stats.broken++;
    this.sound.mine();
    this.mesher.refresh();
  }

  placeBlock() {
    const hit = this.targetHit;
    if (!hit) return;
    const x = hit.x + hit.normal.x;
    const y = hit.y + hit.normal.y;
    const z = hit.z + hit.normal.z;
    if (!this.world.inside(x, y, z)) return;
    if (this.world.get(x, y, z) !== AIR) return;
    if (this.player.intersectsBlock(x, y, z)) return;
    if (this.stats.placed % 7 === 0 && this.stats.placed > 0) this.hud.flash('Bridge pieces stack toward the sky island', 2);
    this.world.set(x, y, z, PLACEABLE[this.input.selected].id);
    this.stats.placed++;
    this.sound.place();
    this.mesher.refresh();
  }

  collectCrystals() {
    if (this.stats.crystals >= CONFIG.crystals) return;
    const c = this.player.center;
    for (const entry of this.crystalMeshes) {
      if (entry.crystal.taken) continue;
      const dx = c.x - entry.crystal.x;
      const dy = c.y - entry.crystal.y;
      const dz = c.z - entry.crystal.z;
      if (dx * dx + dy * dy + dz * dz > 2.6) continue;
      entry.crystal.taken = true;
      entry.group.visible = false;
      this.stats.crystals++;
      this.hud.setCrystals(this.stats.crystals);
      this.sound.crystal();
      if (this.stats.crystals >= CONFIG.crystals) {
        this.win();
      } else {
        this.hud.flash(`Sky-crystal ${this.stats.crystals} of ${CONFIG.crystals}`, 2.2);
      }
    }
  }

  updateNearest() {
    let best = Infinity;
    for (const entry of this.crystalMeshes) {
      if (entry.crystal.taken) continue;
      const d = Math.hypot(
        this.player.center.x - entry.crystal.x,
        this.player.center.y - entry.crystal.y,
        this.player.center.z - entry.crystal.z,
      );
      if (d < best) best = d;
    }
    this.hud.setNearest(best === Infinity ? null : best);
  }

  // ---- presentation -----------------------------------------------------

  updateCamera(dt) {
    if (this.frozen) {
      this.sky.position.copy(this.camera.position);
      return;
    }
    if (this.state === 'title' || this.state === 'dead' || this.state === 'won') {
      this.titleCamera(dt);
      return;
    }
    const eye = this.player.eye();
    const bob = this.player.grounded ? Math.sin(this.player.walkTime * 7.5) * 0.028 : 0;
    this.camera.position.set(eye.x, eye.y + bob, eye.z);
    this.roll += (this.rollTarget - this.roll) * Math.min(1, dt * 9);
    this.camera.rotation.set(this.player.pitch, this.player.yaw, this.roll);
    this.sky.position.copy(this.camera.position);
  }

  titleCamera(dt) {
    this.elapsed += 0;
    const t = performance.now() / 1000;
    const angle = t * 0.045;
    this.camera.position.set(34 + Math.sin(angle) * 30, 40 + Math.sin(t * 0.11) * 4, 74 + Math.cos(angle) * 6);
    this.camera.lookAt(34, 40, 28);
    this.roll = 0;
    this.rollTarget = 0;
    this.sky.position.copy(this.camera.position);
  }

  animate(dt) {
    const t = performance.now() / 1000;
    for (const entry of this.crystalMeshes) {
      if (entry.crystal.taken) continue;
      entry.group.rotation.y = t * 0.9 + entry.spin;
      entry.group.rotation.x = Math.sin(t * 0.7 + entry.spin) * 0.22;
      entry.group.position.y = entry.crystal.y + Math.sin(t * 1.4 + entry.spin) * 0.16;
    }
    if (this.motes) {
      this.motes.rotation.y = t * 0.012;
      this.motes.position.y = Math.sin(t * 0.2) * 1.4;
    }
    if (this.highlight.visible) {
      this.highlight.material.opacity = 0.62 + Math.sin(t * 6) * 0.28;
    }
  }

  onResize() {
    this.camera.aspect = window.innerWidth / window.innerHeight;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(window.innerWidth, window.innerHeight);
  }
}

const game = new Game();
window.__skyfall = game;
