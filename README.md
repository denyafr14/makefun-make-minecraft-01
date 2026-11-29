[![make.fun · make-minecraft-01](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![rank](https://make.fun/badge/make-minecraft-01/denyafr14/makefun-make-minecraft-01/rank.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![reward](https://make.fun/badge/make-minecraft-01/denyafr14/makefun-make-minecraft-01/reward.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)

# SKYFALL

**A voxel sandbox with two islands and one rule you can turn over.**

A mossy slab of rock floats in a teal sea of sky. Above it hangs a broken, upside-down
island in the violet. Press **G** and gravity flips: you fall *up*, the sky island becomes
your floor, its underside becomes your ceiling, and the whole world reads upside-down.
Mine and build in both orientations, bridge the two islands with your own blocks, and
gather all **six sky-crystals** — three below, three above — to win.

Made for make.fun's **Make Minecraft (with a twist!)** bounty. Everything is original: the
name, the two-tone world, the block palette, the HUD and the synthesised sounds. No
Minecraft names, art or assets.

![SKYFALL title screen](screenshots/1-start.jpg)
![Mining and building on the ground island](screenshots/2-play.jpg)
![Gravity flipped, falling up to the sky island](screenshots/3-flip.jpg)
![The bridge between the islands](screenshots/4-end.jpg)

## How to play

```
node serve.ts        # serves game/ at http://localhost:8080
```

Open **http://localhost:8080** in desktop Chrome and click **Click to play**. No build step
and no network: the game is static ES modules under `game/`, with three.js 0.187.0
vendored at `game/vendor/three.min.js`. It works fully offline.

| Input | Action |
|---|---|
| Mouse | look around (pointer lock) |
| WASD / arrows | move |
| Space | jump; in flipped gravity you jump away from the sky island |
| Left click (hold) | mine the highlighted block |
| Right click (hold) | place the selected block |
| 1–7 / mouse wheel | choose a block |
| G | flip gravity |
| R | restart after a win or a fall |
| Esc | release the mouse (the game pauses) |

**The goal.** Six crystals float between the islands. Walk, jump and dig for the three on
the ground island; flip gravity or ride a **flip pad** to reach the underside of the sky
island for the other three. There are three lives: stepping off either island's rim drops
you into the void and costs one. Running out ends the run; collecting all six ends it in
your favour. Both end screens show your crystals, flips, blocks placed and time.

## The twist

- **Two islands, two gravities.** The ground island is a cave-riddled lens with a rolling
  moss cap. The sky island hangs upside down above it, so its walkable face is its
  underside and its ore glows along the bottom edge.
- **One body, both directions.** Player movement is a single AABB whose `down` is a signed
  Y direction. Walking, step-ups, jumping, coyote time, head bumps and collision are the
  same code on a floor as on a ceiling; only `downY` changes. The camera rolls a half turn
  when gravity flips and mouse look inverts with it.
- **A build that matters.** A bridge from the ground island to the sky island needs a flip
  in the middle of it. Flip pads on both islands (pink, glowing) give a route without one.
- **A seeded world.** Terrain, rims, caves, ore seams, trees, pads and crystal spots all
  come from one seed, so `?seed=N` rebuilds the same islands. Chunks are meshed once with
  face culling and remeshed only when a block near them changes — including the neighbouring
  chunk when the edit lands on a chunk border.
- **Baked light, no lamps.** The scene has no lights: each face gets a fixed shade, each
  corner gets ambient occlusion, and each block gets a small deterministic brightness grain,
  so flat colours still read as cubes.
- **Synthesised sound.** Mining, placing, flipping, crystals, a lost life and the win are all
  Web Audio gestures (oscillators plus filtered noise) — no audio files, and the crystal cue
  climbs a tone with each pickup.

## Code layout

One job per file under `game/src/`:

| File | Responsibility |
|---|---|
| `config.js` | Every tunable number, the palette and the block table (ids are array indices). |
| `random.js` | Seeded PRNG, 2D/3D value noise and fractal noise. |
| `world.js` | Voxel store, seeded island/cave/ore generation, per-column extents, block raycast. |
| `mesher.js` | Chunk meshing: face culling, baked face shade, ambient occlusion, block grain. |
| `player.js` | Gravity-oriented AABB movement, collision, step-up, jump buffer, camera basis. |
| `input.js` | Pointer lock, keys, mouse look, held mine/place, block picker, G/R. |
| `hud.js` | HUD, hotbar, toast, and the title, pause, fail and win screens. |
| `audio.js` | Web Audio synthesis for every cue. |
| `main.js` | Boot, renderer, two-tone sky, fixed-step loop, flip, mining/building, crystals, lives. |
| `shots.js` | Deterministic staging for `?shot=start\|play\|flip\|end&seed=N`. |

`serve.ts` is a tiny static server for that directory (GET/HEAD only, `--port` or `PORT`).

## Screenshots and hand-in

Each screenshot is a real render of a staged scene from the game itself, captured at
1280×720 with a headless browser against `node serve.ts`:

```
http://localhost:8080/?shot=start&seed=7
http://localhost:8080/?shot=play&seed=7
http://localhost:8080/?shot=flip&seed=7
http://localhost:8080/?shot=end&seed=7
```

The stage sets `window.__shotReady` after it has rendered, so a capture tool can wait for
the exact frame. `?seed=` accepts any integer; the default is the seed in `config.js`.

`main.ts` builds the hand-in output: it copies `game/` and `screenshots/`, validates the
images (count, size, real JPEG/PNG, expected pixel size), checks the caps, and writes
`dossier.json` with the kit's vendored `vendor/makefun-game.ts`:

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see [LICENSE](LICENSE).
