[![make.fun · make-minecraft-01](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![rank](https://make.fun/badge/make-minecraft-01/denyafr14/makefun-make-minecraft-01/rank.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![reward](https://make.fun/badge/make-minecraft-01/denyafr14/makefun-make-minecraft-01/reward.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)

# SKYFALL

**A voxel sandbox with two islands and one rule you can turn over.** A mossy slab of
rock floats in a teal sea of sky. Above it hangs a broken, upside-down island in the
violet. Press **G** and gravity flips: you fall *up*, the sky island becomes your
floor, its underside becomes your ceiling, and the world reads upside-down. Mine and
build in both orientations; bridge the two islands with your own blocks; gather the
six sky-crystals, three on each island, to win.

Made for make.fun's **Make Minecraft (with a twist!)** bounty. Everything is original:
the name, the two-tone world, the block palette, the HUD and the synthesised sounds.
No Minecraft names, art or assets.

![SKYFALL title screen](screenshots/1-start.jpg)
![Mining and building on the ground island](screenshots/2-play.jpg)
![Gravity flipped, falling up to the sky island](screenshots/3-flip.jpg)
![The bridge between the islands](screenshots/4-end.jpg)

## Play it

```
node serve.ts        # serves game/ at http://localhost:8080
```

Open **http://localhost:8080** in desktop Chrome and click **Click to play**. No build
step and no network: the game is static ES modules under `game/`, with three.js 0.187.0
vendored at `game/vendor/three.min.js`. Works fully offline.

| Keys | |
|---|---|
| Mouse | look (pointer lock) |
| WASD / arrows | move |
| Space | jump — in flipped gravity, away from the sky island |
| Left click | mine the highlighted block |
| Right click | place the selected block |
| 1–7 / wheel | pick a block |
| G | flip gravity |
| R | restart |

## The twist

- **Two islands, two gravities.** The ground island's underside is a cave-riddled lens;
  the sky island hangs upside down over it, its walkable face on the bottom. Its flip
  pads send you up, the ground pads send you back down.
- **The same physics both ways.** One AABB body and one collision routine; `downY` is
  +1 or -1, so walking, jumping, mining and placing all work on tops or undersides.
  The camera rolls a half turn when gravity flips, and mouse look inverts with it.
- **A build that matters.** Void below and void above: step off either rim and a life
  is gone. The six crystals sit on both islands, so a winning run needs a bridge and a
  flip in the middle of it.
- **A world that generates.** A seeded generator draws rolling terrain, caves, ore
  seams, trees, both islands' rims, pads and crystal spots. Every seed rebuilds the
  same world, every chunk is meshed with face culling, and every block broken or placed
  remeshes just its chunk.
- **Sound and feedback.** All sounds are synthesised with Web Audio (no files): mining,
  placing, flipping, crystals, a lost life and the win. The HUD tracks crystals, lives,
  nearest crystal, the selected block and which way is down.

## Code layout

One job per file under `game/src/`:

- `main.js` — boot, renderer, two-tone sky, fixed-step game loop, flip, mining/building,
  crystals, lives, fail/win/restart, and the `?shot=` staging hook.
- `world.js` — seeded generation, the flat voxel store, block raycast.
- `mesher.js` — chunk meshing with face culling and baked flat shading.
- `player.js` — gravity-oriented movement, collision, jump and camera basis.
- `input.js` — pointer lock, keys, mouse look, break/place, block picker, G/R.
- `hud.js` — HUD, title, pause, fail and win screens.
- `shots.js` — deterministic screenshot scenes: `?shot=start|play|flip|end&seed=N`.
- `config.js`, `random.js` — constants and seeded noise/RNG.
- `audio.js` — synthesised sound effects.

`main.ts` is the hand-in program: it copies `game/` and `screenshots/` to `/output` and
writes `dossier.json` with the kit's vendored `vendor/makefun-game.ts`. The four
screenshots are real renders of the game's own `?shot=` scenes at 1280×720.

```
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## License

MIT — see [LICENSE](LICENSE).
