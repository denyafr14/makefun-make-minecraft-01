// SKYFALL — deterministic screenshot staging.
//
// `?shot=start|play|flip|end&seed=N` puts the camera, the player's gravity, the HUD and a
// few staged blocks into a fixed pose, renders two frames, then sets window.__shotReady so
// the capture script knows this is the frame it asked for.

import {
  CONFIG,
  MOSS,
  STONE,
  NIGHT,
  PALE,
  AMBER,
  LUMEN,
  PAD,
  GLASS,
  LEAF,
  AIR,
} from './config.js';

const SHOTS = new Set(['start', 'play', 'flip', 'end']);

/** Point the camera at a world position in this game's yaw/pitch/roll convention. */
function aim(camera, x, y, z, roll = 0) {
  const dx = x - camera.position.x;
  const dy = y - camera.position.y;
  const dz = z - camera.position.z;
  const length = Math.hypot(dx, dy, dz) || 1;
  const pitch = Math.asin(Math.max(-1, Math.min(1, dy / length)));
  const yaw = Math.atan2(-dx / length, -dz / length);
  camera.rotation.set(pitch, yaw, roll);
}

function setGravity(game, inverted) {
  game.player.downY = inverted ? 1 : -1;
  game.flipCount = inverted ? 1 : 0;
  game.stats.flips = game.flipCount;
  game.roll = inverted ? Math.PI : 0;
  game.rollTarget = game.roll;
  game.player.velocity.y = 0;
  game.hud.setGravity(inverted);
}

function paint(game, x, y, z, id) {
  if (game.world.inside(x, y, z)) game.world.set(x, y, z, id);
}

/** Trees can land on any spot, so staging clears the leaves and trunks it would look through. */
function clearAround(game, cx, cz, radius) {
  for (let x = cx - radius; x <= cx + radius; x++) {
    for (let z = cz - radius; z <= cz + radius; z++) {
      if (Math.hypot(x - cx, z - cz) > radius) continue;
      for (let y = 17; y < 34; y++) {
        const id = game.world.get(x, y, z);
        if (id === LEAF || (id === PALE && y > 17)) game.world.set(x, y, z, AIR);
      }
    }
  }
}

/**
 * A mine in progress beside a crystal: a dug pit with an ore seam showing, a stair of placed
 * blocks and a short wall on the other side, so one frame shows both halves of the loop.
 */
function stageMineScene(game, cx, cz) {
  const top = game.world.topSolid(cx, cz, 40);
  for (let dx = -2; dx <= 0; dx++) {
    for (let dz = -1; dz <= 1; dz++) {
      paint(game, cx - 6 + dx, top, cz + dz, AIR);
      paint(game, cx - 6 + dx, top - 1, cz + dz, AIR);
      paint(game, cx - 6 + dx, top - 2, cz + dz, dz === 0 ? AMBER : STONE);
    }
  }
  for (let i = 0; i < 4; i++) {
    for (let j = 0; j <= i; j++) {
      paint(game, cx + 4 + i, top + 1 + j, cz - 2, j === i ? MOSS : STONE);
    }
  }
  for (let i = 0; i <= 3; i++) paint(game, cx + 4 + i, top + 1, cz - 4, i === 3 ? GLASS : STONE);
  paint(game, cx + 7, top + 1, cz - 4, LUMEN);
  game.mesher.refresh();
}

/** A tower from the ground island up toward the sky island: the build the twist asks for. */
function stageBridge(game, ox, oz) {
  const base = game.world.topSolid(ox, oz, 40);
  const underside = game.world.bottomSolid(ox, oz, 40);
  for (let y = base + 1; y < underside - 1; y++) {
    const level = y - base;
    const radius = level % 11 === 0 ? 2 : 1;
    // Stone shaft with banded nightstone, amber every sixth course, a lumen seam every thirteenth.
    const id = level % 13 === 12 ? LUMEN : level % 6 === 5 ? AMBER : level % 4 === 3 ? NIGHT : STONE;
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        if (radius > 1 && Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
        paint(game, ox + dx, y, oz + dz, id);
      }
    }
  }
  paint(game, ox, underside - 1, oz, PAD);
  paint(game, ox + 2, underside - 1, oz, GLASS);
  paint(game, ox - 2, underside - 1, oz, GLASS);
  game.mesher.refresh();
}

function stageStart(game) {
  setGravity(game, false);
  game.stats.crystals = 1;
  game.hud.setCrystals(1);
  game.hud.setSelection(0);
  stageBridge(game, 46, 38);
  game.camera.position.set(30, 39, 92);
  aim(game.camera, 10, 41, 30);
  game.hud.showScreen('title');
}

function stagePlay(game) {
  setGravity(game, false);
  const target = game.world.crystals.find((crystal) => !crystal.sky);
  const cx = Math.floor(target.x);
  const cz = Math.floor(target.z);
  clearAround(game, cx, cz + 6, 4);
  stageMineScene(game, cx, cz);

  const top = game.world.topSolid(cx, cz + 7, 40);
  game.player.center = { x: target.x, y: top + 1.95, z: cz + 7.5 };
  game.player.grounded = true;
  game.stats.crystals = 2;
  game.hud.setCrystals(2);
  game.hud.setNearest(7);
  game.hud.setSelection(4);
  game.camera.position.set(target.x, top + 2.62, cz + 7.5);
  aim(game.camera, cx - 1.5, target.y - 1.2, cz - 2);
  game.hud.showScreen('play');
  game.hud.flash('Mining Amberite · placing a stair to the sky island', 6);
  game.highlight.visible = true;
  game.highlight.position.set(cx - 5.5, top - 0.5, cz + 0.5);
}

function stageFlip(game) {
  setGravity(game, true);
  stageBridge(game, 27, 31);
  game.camera.position.set(39, 50, 51);
  aim(game.camera, 34, 59, 24, Math.PI);
  game.stats.crystals = 3;
  game.hud.setCrystals(3);
  game.hud.setNearest(9);
  game.hud.setSelection(2);
  game.hud.showScreen('play');
  game.hud.flash('Gravity flipped — falling up to the sky island', 6);
}

function stageEnd(game) {
  setGravity(game, false);
  stageBridge(game, 39, 31);
  game.camera.position.set(78, 35, 78);
  aim(game.camera, 39, 37, 31);
  game.stats.crystals = 4;
  game.stats.placed = 46;
  game.hud.setCrystals(4);
  game.hud.setNearest(6);
  game.hud.setSelection(1);
  game.hud.showScreen('play');
  game.hud.flash('Crystal 4 of 6 — the bridge reaches the sky island', 6);
}

/**
 * Stage one of the four screenshots. Returns false for an unknown name so the caller can
 * fall back to the title screen instead of hanging the capture.
 */
export function applyShot(game, name) {
  if (!SHOTS.has(name)) return false;

  game.frozen = true;
  game.hud.resetCache();
  game.hud.setLives(CONFIG.lives);
  game.player.yaw = 0;
  game.player.pitch = 0;

  if (name === 'start') stageStart(game);
  else if (name === 'play') stagePlay(game);
  else if (name === 'flip') stageFlip(game);
  else stageEnd(game);

  // Two frames are enough to render the staged scene, then stop the loop so a headless
  // capture's network-idle wait can settle on a still frame.
  let frames = 0;
  const tick = () => {
    frames++;
    if (frames >= 2) {
      window.__shotReady = true;
      game.stopped = true;
    } else {
      requestAnimationFrame(tick);
    }
  };
  requestAnimationFrame(tick);
  return true;
}
