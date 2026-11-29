// SKYFALL — boot and the game loop.
//
// Sets up the renderer, the two-tone sky, the world and its meshes, then runs a fixed-step
// simulation: gravity flips, mining and building, crystals, lives and the fail/win/restart
// flow. `?shot=start|play|flip|end` hands control to shots.js for staged screenshots.

import * as THREE from '../vendor/three.min.js';
import { CONFIG, PLACEABLE, PAD, AIR, block } from './config.js';
import { World } from './world.js';
import { ChunkMesher } from './mesher.js';
import { Player } from './player.js';
import { Input } from './input.js';
import { Hud } from './hud.js';
import { Sound } from './audio.js';
import { applyShot } from './shots.js';

const STEP = 1 / 60;

function seedFromUrl() {
  const raw = new URLSearchParams(location.search).get('seed');
  if (raw == null || raw.trim() === '') return CONFIG.seed;
  const value = Number(raw);
  return Number.isFinite(value) ? Math.floor(value) : CONFIG.seed;
}

class Game {
  constructor() {
    const params = new URLSearchParams(location.search);
    this.seed = seedFromUrl();
    this.shotName = params.get('shot');

    this.canvas = document.getElementById('view');
    this.renderer = new THREE.WebGLRenderer({
      canvas: this.canvas,
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setPixelRatio(Math.min(CONFIG.view.pixelRatioCap, window.devicePixelRatio || 1));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.setClearColor(CONFIG.palette.fog, 1);

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.Fog(CONFIG.palette.fog, CONFIG.palette.fogNear, CONFIG.palette.fogFar);
    this.camera = new THREE.PerspectiveCamera(
      CONFIG.view.fov,
      window.innerWidth / window.innerHeight,
      CONFIG.view.near,
      CONFIG.view.far,
    );
    this.camera.rotation.order = 'YXZ';

    this.sound = new Sound();
    this.state = 'title';
    this.frozen = false;
    this.stopped = false;
    this.roll = 0;
    this.rollTarget = 0;
    this.flipCount = 0;
    this.elapsed = 0;
    this.acc = 0;
    this.lastTime = performance.now();
    this.crystalMeshes = [];
    this.padLatch = false;
    this.targetHit = null;
    this.eyeVec = { x: 0, y: 0, z: 0 };
    this.forwardVec = { x: 0, y: 0, z: 0 };

    this.buildSky();
    this.loadWorld(this.seed);
    this.buildCrystals();
    this.buildMotes();
    this.buildHighlight();

    this.stats = { crystals: 0, lives: CONFIG.lives, flips: 0, placed: 0, broken: 0 };
    this.hud = new Hud({ onStart: () => this.start(), onRestart: () => this.restart() });
    this.hud.setSeed(this.seed);

    this.input = new Input(this.canvas, {
      onFlip: () => this.flipGravity(),
      onRestart: () => this.restart(),
      onSelect: (index) => this.hud.setSelection(index),
      onLockChange: (locked) => this.onLockChange(locked),
      onCanvasClick: () => this.state === 'play' || this.state === 'pause',
    });

    this.syncHud();
    this.hud.setNearest(null);

    // The pause card is a full-screen click target: clicking the world takes the mouse back.
    document.getElementById('pauseScreen').addEventListener('click', () => {
      if (this.state !== 'pause') return;
      this.resumePlay();
    });

    window.addEventListener('resize', () => this.onResize());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden && this.state === 'play') this.pausePlay();
    });

    this.state = 'shot';
    if (!this.shotName || !applyShot(this, this.shotName)) {
      this.state = 'title';
      this.hud.showScreen('title');
    }
    requestAnimationFrame((now) => this.loop(now));
  }

  // ---- world ------------------------------------------------------------

  loadWorld(seed) {
    if (this.mesher) this.mesher.dispose();
    this.world = new World(seed);
    this.world.generate();
    this.mesher = new ChunkMesher(this.world, this.scene);
    this.mesher.buildAll();
    this.player = new Player(this.world);
    this.targetHit = null;
    this.padLatch = false;
  }

  buildSky() {
    const palette = CONFIG.palette;
    const material = new THREE.ShaderMaterial({
      uniforms: {
        low: { value: new THREE.Color(palette.skyLow) },
        high: { value: new THREE.Color(palette.skyHigh) },
        horizon: { value: new THREE.Color(palette.horizon) },
        rim: { value: new THREE.Color(palette.skyRim) },
      },
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      vertexShader: `
        varying vec3 vDirection;
        void main() {
          vDirection = position;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: `
        uniform vec3 low;
        uniform vec3 high;
        uniform vec3 horizon;
        uniform vec3 rim;
        varying vec3 vDirection;
        void main() {
          float h = normalize(vDirection).y;
          // Teal below the horizon, violet above it: the two gravities read at a glance.
          vec3 under = mix(low, rim, smoothstep(-0.9, 0.0, h));
          vec3 over = mix(horizon, high, smoothstep(0.0, 0.66, h));
          vec3 color = mix(under, over, smoothstep(-0.025, 0.025, h));
          color += rim * exp(-pow(h * 5.5, 2.0)) * 0.07;
          gl_FragColor = vec4(color, 1.0);
        }
      `,
    });

    this.sky = new THREE.Mesh(new THREE.SphereGeometry(CONFIG.view.skyRadius, 32, 24), material);
    this.sky.renderOrder = -100;
    this.sky.frustumCulled = false;
    this.scene.add(this.sky);
  }

  buildCrystals() {
    for (const entry of this.crystalMeshes) this.scene.remove(entry.group);
    this.crystalMeshes = [];

    const palette = CONFIG.palette;
    const coreGeometry = new THREE.OctahedronGeometry(0.32, 0);
    const haloGeometry = new THREE.OctahedronGeometry(0.58, 0);
    const ringGeometry = new THREE.TorusGeometry(0.74, 0.028, 6, 22);
    const coreMaterial = new THREE.MeshBasicMaterial({ color: palette.crystalCore });
    const haloMaterial = new THREE.MeshBasicMaterial({
      color: palette.crystal,
      transparent: true,
      opacity: 0.26,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ringMaterial = new THREE.MeshBasicMaterial({
      color: palette.crystal,
      transparent: true,
      opacity: 0.48,
      depthWrite: false,
    });

    this.world.crystals.forEach((crystal, index) => {
      const group = new THREE.Group();
      group.position.set(crystal.x, crystal.y, crystal.z);
      const core = new THREE.Mesh(coreGeometry, coreMaterial);
      const halo = new THREE.Mesh(haloGeometry, haloMaterial);
      const ring = new THREE.Mesh(ringGeometry, ringMaterial);
      ring.rotation.x = Math.PI / 2;
      group.add(core, halo, ring);
      group.visible = !crystal.taken;
      this.scene.add(group);
      // Phases come from the index, not Math.random, so a staged frame is repeatable.
      this.crystalMeshes.push({ group, crystal, phase: index * 1.7 });
    });
  }

  buildMotes() {
    const count = 380;
    const positions = new Float32Array(count * 3);
    for (let i = 0; i < count; i++) {
      positions[i * 3] = 2 + Math.random() * 60;
      positions[i * 3 + 1] = CONFIG.world.yMin + 2 + Math.random() * 92;
      positions[i * 3 + 2] = 2 + Math.random() * 60;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const material = new THREE.PointsMaterial({
      color: CONFIG.palette.motes,
      size: 0.15,
      transparent: true,
      opacity: 0.46,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.motes = new THREE.Points(geometry, material);
    this.scene.add(this.motes);
  }

  buildHighlight() {
    this.highlight = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(1.006, 1.006, 1.006)),
      new THREE.LineBasicMaterial({
        color: CONFIG.palette.highlight,
        transparent: true,
        opacity: 0.9,
      }),
    );
    this.highlight.visible = false;
    this.scene.add(this.highlight);
  }

  // ---- flow -------------------------------------------------------------

  /** Push every HUD value from the current game state, ignoring its cache. */
  syncHud() {
    this.hud.resetCache();
    this.hud.setGravity(this.player.inverted);
    this.hud.setLives(this.stats.lives);
    this.hud.setCrystals(this.stats.crystals);
    this.hud.setSelection(this.input.selected);
  }

  start() {
    if (this.state !== 'title') return;
    this.sound.ensure();
    this.state = 'play';
    this.syncHud();
    this.hud.showScreen('play');
    this.input.lock();
    this.hud.flash('Six sky-crystals: three below, three above · G flips gravity', 3.6);
  }

  pausePlay() {
    if (this.state !== 'play') return;
    this.state = 'pause';
    this.hud.showScreen('pause');
    this.sound.hush();
    if (document.exitPointerLock) document.exitPointerLock();
  }

  resumePlay() {
    if (this.state !== 'pause') return;
    this.state = 'play';
    this.hud.showScreen('play');
    this.sound.wake();
    this.input.lock();
  }

  onLockChange(locked) {
    if (locked) {
      if (this.state === 'pause') this.resumePlay();
      return;
    }
    if (this.state === 'play') this.pausePlay();
  }

  /** Put the world and the run counters back to their starting values. */
  resetRun() {
    this.loadWorld(this.seed);
    this.buildCrystals();
    this.stats = { crystals: 0, lives: CONFIG.lives, flips: 0, placed: 0, broken: 0 };
    this.flipCount = 0;
    this.roll = 0;
    this.rollTarget = 0;
    this.elapsed = 0;
    this.acc = 0;
    this.padLatch = false;
    this.targetHit = null;
  }

  restart() {
    if (this.state !== 'dead' && this.state !== 'won') return;
    this.resetRun();
    this.input.clear();
    this.state = 'play';
    this.syncHud();
    this.hud.showScreen('play');
    this.hud.setNearest(null);
    this.input.lock();
    this.hud.flash('Same seed, fresh island — go again', 2.4);
  }

  flipGravity() {
    if (this.state !== 'play' && this.state !== 'shot') return;
    if (!this.player.flip()) return;
    this.flipCount++;
    this.stats.flips++;
    this.rollTarget = this.flipCount * Math.PI;
    this.hud.setGravity(this.player.inverted);
    this.sound.flip();
    this.hud.flash(
      this.player.inverted
        ? 'Falling up — the sky island is the floor now'
        : 'Falling down — the ground island is under you',
      2.4,
    );
  }

  loseLife() {
    this.stats.lives--;
    this.sound.hurt();
    this.hud.setLives(this.stats.lives);
    if (this.stats.lives <= 0) {
      this.state = 'dead';
      this.sound.hush();
      this.hud.showFail(this.stats);
      if (document.exitPointerLock) document.exitPointerLock();
      return;
    }

    this.player.reset(this.world.spawn);
    this.flipCount = 0;
    this.roll = 0;
    this.rollTarget = 0;
    this.padLatch = false;
    this.targetHit = null;
    this.hud.resetCache();
    this.hud.setGravity(false);
    this.hud.setLives(this.stats.lives);
    this.hud.flash(`The void took a life — ${this.stats.lives} left`, 2.6);
  }

  win() {
    this.state = 'won';
    this.sound.win();
    this.hud.setNearest(null);
    if (document.exitPointerLock) document.exitPointerLock();
    const minutes = Math.floor(this.elapsed / 60);
    const seconds = Math.floor(this.elapsed % 60);
    this.hud.showWin({
      ...this.stats,
      time: `${minutes}:${String(seconds).padStart(2, '0')}`,
    });
  }

  // ---- simulation -------------------------------------------------------

  loop(now) {
    if (this.stopped) return;
    requestAnimationFrame((time) => this.loop(time));

    const dt = Math.min(0.1, Math.max(0, (now - this.lastTime) / 1000));
    this.lastTime = now;
    this.acc += dt;

    let steps = 0;
    while (this.acc >= STEP && steps < 8) {
      this.update(STEP);
      this.acc -= STEP;
      steps++;
    }
    // Never let a long stall build an unpayable debt of steps.
    if (steps === 8) this.acc = 0;

    this.present(dt);
    this.animate(dt);
    this.hud.tick(dt);
    this.renderer.render(this.scene, this.camera);
  }

  update(dt) {
    if (this.state !== 'play' || this.frozen) return;
    this.elapsed += dt;

    const look = this.input.takeLook();
    if (look.x !== 0 || look.y !== 0) this.player.look(look.x, look.y);

    const result = this.player.step(dt, this.input.controls(), this.world);
    if (result.pad && result.pad.id === PAD) {
      if (!this.padLatch) {
        this.padLatch = true;
        this.flipGravity();
      }
    } else {
      this.padLatch = false;
    }

    for (const action of this.input.takeActions(dt)) {
      if (action === 'mine') this.mine();
      else this.place();
    }

    this.updateTarget();
    this.collectCrystals();
    this.updateNearest();
    if (this.world.dirty.size) this.mesher.refresh();

    const y = this.player.center.y;
    if (y < CONFIG.voidLow || y > CONFIG.voidHigh) this.loseLife();
  }

  updateTarget() {
    const eye = this.player.eye(this.eyeVec);
    const dir = this.player.forward(this.forwardVec);
    this.targetHit = this.world.raycast(eye.x, eye.y, eye.z, dir.x, dir.y, dir.z, CONFIG.player.reach);
    if (!this.targetHit) {
      this.highlight.visible = false;
      return;
    }
    const hit = this.targetHit;
    this.highlight.visible = true;
    this.highlight.position.set(hit.x + 0.5, hit.y + 0.5, hit.z + 0.5);
  }

  mine() {
    const hit = this.targetHit;
    if (!hit) return;
    this.world.set(hit.x, hit.y, hit.z, AIR);
    this.stats.broken++;
    this.sound.mine();
    this.mesher.refresh();
    // Tougher blocks make the next bite wait a little longer.
    this.input.mineTimer = Math.max(CONFIG.player.breakRepeat, block(hit.id).hardness + 0.09);
    this.updateTarget();
  }

  place() {
    const hit = this.targetHit;
    if (!hit) return;
    const x = hit.x + hit.nx;
    const y = hit.y + hit.ny;
    const z = hit.z + hit.nz;
    if (!this.world.inside(x, y, z)) return;
    if (this.world.get(x, y, z) !== AIR) return;
    if (this.player.intersectsBlock(x, y, z)) return;

    const definition = PLACEABLE[this.input.selected];
    if (!definition) return;
    this.world.set(x, y, z, definition.id);
    this.stats.placed++;
    this.sound.place();
    this.mesher.refresh();
    if (this.stats.placed === 1) this.hud.flash('Build a stair or bridge toward the sky island', 2.4);
    this.updateTarget();
  }

  collectCrystals() {
    if (this.stats.crystals >= CONFIG.crystals) return;
    const center = this.player.center;
    for (const entry of this.crystalMeshes) {
      if (entry.crystal.taken) continue;
      const dx = center.x - entry.crystal.x;
      const dy = center.y - entry.crystal.y;
      const dz = center.z - entry.crystal.z;
      if (dx * dx + dy * dy + dz * dz > 2.9) continue;

      entry.crystal.taken = true;
      entry.group.visible = false;
      this.stats.crystals++;
      this.hud.setCrystals(this.stats.crystals);
      this.sound.crystal(this.stats.crystals - 1);
      if (this.stats.crystals >= CONFIG.crystals) {
        this.win();
        return;
      }
      this.hud.flash(`Sky-crystal ${this.stats.crystals} of ${CONFIG.crystals}`, 2.2);
    }
  }

  updateNearest() {
    let nearest = Infinity;
    for (const entry of this.crystalMeshes) {
      if (entry.crystal.taken) continue;
      const distance = Math.hypot(
        this.player.center.x - entry.crystal.x,
        this.player.center.y - entry.crystal.y,
        this.player.center.z - entry.crystal.z,
      );
      if (distance < nearest) nearest = distance;
    }
    this.hud.setNearest(nearest === Infinity ? null : nearest);
  }

  // ---- presentation -----------------------------------------------------

  present(dt) {
    if (this.frozen) {
      this.sky.position.copy(this.camera.position);
      return;
    }
    if (this.state === 'title' || this.state === 'dead' || this.state === 'won') {
      this.titleCamera();
      return;
    }
    const eye = this.player.eye(this.eyeVec);
    const bob = this.player.grounded ? Math.sin(this.player.walkTime * 7.2) * CONFIG.player.bob : 0;
    this.camera.position.set(eye.x, eye.y + bob, eye.z);
    this.roll += (this.rollTarget - this.roll) * Math.min(1, dt * CONFIG.rollSpeed);
    this.camera.rotation.set(this.player.pitch, this.player.yaw, this.roll);
    this.sky.position.copy(this.camera.position);
  }

  titleCamera() {
    const t = performance.now() / 1000;
    const angle = t * 0.05;
    this.camera.position.set(
      34 + Math.sin(angle) * 30,
      43 + Math.sin(t * 0.13) * 3,
      86 + Math.cos(angle) * 9,
    );
    this.camera.lookAt(34, 43, 30);
    this.roll = 0;
    this.rollTarget = 0;
    this.sky.position.copy(this.camera.position);
  }

  animate(dt) {
    const t = performance.now() / 1000;
    for (const entry of this.crystalMeshes) {
      if (entry.crystal.taken) continue;
      entry.group.rotation.y = t * 0.85 + entry.phase;
      entry.group.rotation.x = Math.sin(t * 0.7 + entry.phase) * 0.2;
      entry.group.position.y = entry.crystal.y + Math.sin(t * 1.5 + entry.phase) * 0.15;
    }
    if (this.motes) {
      this.motes.rotation.y = t * 0.01;
      this.motes.position.y = Math.sin(t * 0.18) * 1.2;
    }
    if (this.highlight.visible) {
      this.highlight.material.opacity = 0.62 + Math.sin(t * 6.5) * 0.28;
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
