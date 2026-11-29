// SKYFALL — deterministic screenshot staging: `?shot=start|play|flip|end&seed=N` puts the camera,
// the player's gravity, the HUD and a few staged blocks in a fixed pose, then sets
// window.__shotReady so the capture script knows the frame is the one it asked for.

import { CONFIG, MOSS, STONE, NIGHT, AMBER, LUMEN, PAD, GLASS, LEAF, AIR } from './config.js';

/** Point the camera at a world position in this game's yaw/pitch/roll convention. */
function aim(camera, x, y, z, roll = 0) {
  const dx = x - camera.position.x;
  const dy = y - camera.position.y;
  const dz = z - camera.position.z;
  const len = Math.hypot(dx, dy, dz) || 1;
  const pitch = Math.asin(Math.max(-1, Math.min(1, dy / len)));
  const yaw = Math.atan2(-dx / len, -dz / len);
  camera.rotation.set(pitch, yaw, roll);
}

function standAt(game, x, z, lift = 1.05) {
  const top = game.world.topSolid(Math.floor(x), Math.floor(z), 40);
  game.player.center = { x, y: top + lift + CONFIG.player.height / 2, z };
  game.player.velocity = { x: 0, y: 0, z: 0 };
  game.player.grounded = true;
  return game.player.eye();
}

function setGravity(game, inverted) {
  game.player.downY = inverted ? 1 : -1;
  game.flipCount = inverted ? 1 : 0;
  game.roll = inverted ? Math.PI : 0;
  game.rollTarget = game.roll;
  game.hud.setGravity(inverted);
}

function paint(game, x, y, z, id) {
  if (!game.world.inside(x, y, z)) return;
  game.world.set(x, y, z, id);
}

/** Trees can land on any spot, so staging clears the leaves and trunks it would look through. */
function clearAround(game, cx, cz, radius) {
  for (let x = cx - radius; x <= cx + radius; x++) {
    for (let z = cz - radius; z <= cz + radius; z++) {
      if (Math.hypot(x - cx, z - cz) > radius) continue;
      for (let y = 17; y < 34; y++) {
        const id = game.world.get(x, y, z);
        if (id === LEAF) game.world.set(x, y, z, AIR);
        else if (id === 4 && y > 17) game.world.set(x, y, z, AIR);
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
    for (let j = 0; j <= i; j++) paint(game, cx + 4 + i, top + 1 + j, cz - 2, j === i ? MOSS : STONE);
  }
  for (let i = 0; i <= 3; i++) paint(game, cx + 4 + i, top + 1, cz - 4, i === 3 ? GLASS : STONE);
  paint(game, cx + 7, top + 1, cz - 4, LUMEN);
  game.mesher.refresh();
}

/** A tower from the ground island up toward the sky island: the build the twist asks for. */
function stageBridge(game, ox, oz) {
  const base = game.world.topSolid(ox, oz, 40);
  const under = game.world.bottomSolid(ox, oz, 40);
  for (let y = base + 1; y < under - 1; y++) {
    const level = y - base;
    const radius = level % 11 === 0 ? 2 : 1;
    // Stone shaft with banded nightstone, amber every sixth course and a lumen seam every thirteenth.
    const id = level % 13 === 12 ? LUMEN : level % 6 === 5 ? AMBER : level % 4 === 3 ? NIGHT : STONE;
    for (let dx = -radius; dx <= radius; dx++) {
      for (let dz = -radius; dz <= radius; dz++) {
        if (radius > 1 && Math.abs(dx) === 2 && Math.abs(dz) === 2) continue;
        paint(game, ox + dx, y, oz + dz, id);
      }
    }
  }
  paint(game, ox, under - 1, oz, PAD);
  paint(game, ox + 2, under - 1, oz, GLASS);
  paint(game, ox - 2, under - 1, oz, GLASS);
  game.mesher.refresh();
}

export function applyShot(game, name) {
  game.frozen = true;
  game.hud.resetCache();
  game.hud.setLives(3);
  game.player.yaw = 0;
  game.player.pitch = 0;

  if (name === 'start') {
    setGravity(game, false);
    game.stats.crystals = 1;
    game.hud.setCrystals(1);
    game.hud.setSelection(0);
    stageBridge(game, 46, 38);
    game.camera.position.set(30, 39, 92);
    aim(game.camera, 10, 41, 30);
    game.roll = 0;
    game.rollTarget = 0;
    game.sky.position.copy(game.camera.position);
    game.hud.showScreen('title');
  } else if (name === 'play') {
    setGravity(game, false);
    const target = game.world.crystals.find((c) => !c.sky);
    const cx = Math.floor(target.x);
    const cz = Math.floor(target.z);
    clearAround(game, cx, cz + 6, 4);
    stageMineScene(game, cx, cz);
    const top = game.world.topSolid(cx, cz + 7, 40);
    game.player.center = { x: target.x, y: top + 1.95, z: cz + 7.5 };
    game.player.grounded = true;
    game.hud.setNearest(7);
    game.camera.position.set(target.x, top + 2.62, cz + 7.5);
    aim(game.camera, cx - 1.5, target.y - 1.2, cz - 2);
    game.stats.crystals = 2;
    game.hud.setCrystals(2);
    game.hud.setSelection(4);
    game.hud.showScreen('play');
    game.hud.flash('Mining Amberite · placing a stair to the sky island', 6);
    game.highlight.visible = true;
    game.highlight.position.set(cx - 5.5, top - 0.5, cz + 0.5);
  } else if (name === 'flip') {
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
  } else if (name === 'end') {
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

  // Two frames are enough for the staged frame to be rendered. Stop the loop afterwards so a
  // headless capture's network-idle wait can settle while the still frame stays on screen.
  let frames = 0;
  const tick = () => {
    frames++;
    if (frames >= 2) {
      window.__shotReady = true;
      game.stopped = true;
    } else requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
