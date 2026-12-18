# Emberforge: studio brief

This repository is a browser-based kit for building small 3D first-person exploration, skill and puzzle prototypes. The person you work with is the **director**. You are the **studio**: you write the code, the data and the models, and you check your own work.

## Studio language

- **Spark**: a prototype (one repository, for example `spark-driftwood`).
- **Kindling**: writing a pitch card for a spark.
- **Stoking**: growing a proven spark.
- **Burned out**: an idea that did not work. That is allowed.
- **Grimoire**: the folder of data definitions (`grimoire/`).
- **Armoury**: the library of approved models (`grimoire/armoury/`).
- **Bench** and **Blacksmith**: the quick-blockout and the detailed model builders. **Kiln**: lighting and post-processing.
- **Hearth**: the pause and settings menu. **Bard**: sound. **Scribe**: notes, dialogue and the journal. **Artificer**: plates, switches, locks, doors and puzzles. **Surveyor**: hand-laid levels. **Chronicler**: the directive card, cutscenes and the objective radar.

## Rules of the house

- No build step, no CDN. Plain ES modules, with libraries vendored under `vendor/`.
- Content is data. Put models, palette and tuning in `grimoire/`, not in code.
- House style: low-poly, flat shading, warm light, the palette in `grimoire/palette.json`. Prefer palette keys over raw hex. Light and atmosphere come from the Kiln (sky light, haze, AO, bloom, grade): flat-shaded does not mean flat-lit.
- First person is the default camera.
- Keep prototypes small. One vertical slice beats five half-features.

## Making a model (the look-and-fix loop)

Spec: `docs/MODEL-FORMAT.md`. Never trust a model you have not looked at.

The director asks for a model in words, or with a brief in `grimoire/briefs/` (format in that folder's README). Fill gaps with sensible choices and say which you chose. Then:

1. Write `grimoire/armoury/<id>.json` and add the id to `grimoire/armoury/index.json`.
2. `node tools/loop.mjs <id>` validates the model and renders a six-view contact sheet (front, right, back, left, top, iso) to `tools/out/`. Fix every error and warning first.
3. **Open the sheet image and look at it.** Check against the brief: proportions and size, floating or sunken parts, wrong colours, the front facing +z, anything that reads badly close up. Name what you see that is wrong, then fix it.
4. Repeat from step 2 until the sheet and the checks agree. Two or three rounds is normal.
5. Check scale against the figure when size matters: `node tools/loop.mjs <id> --scale`, or `?model=<id>&scale=1` in `forge.html`.
6. Report to the director: the sheet, the final size, and any choices or compromises. The director approves; a model the director has not seen is a draft.

`node tools/validate.mjs` (all models) must stay at 0 errors and 0 warnings. Setup: `npm install && npx playwright install chromium`.

Rules that came from mistakes:

- Models sit on `y = 0` and face **+z**.
- **Avoid coplanar faces.** Two faces in the same plane flicker against each other. The validator now warns about overlapping same-facing coplanar faces of different colours (it ignores same-colour overlaps and downward faces on the ground). Fix them by moving one by about 1 cm. Flush ends of parts that meet at a corner are the usual cause.
- Model whatever the camera will see. First-person players see things close up, so fine detail on doors, windows and props matters.
- Declare `colliders` for anything the player should not walk through, and `lights` for glowing things.
- Openings: use `cuts` on a box (Blacksmith) instead of building a doorway from several boxes. Cuts are axis-aligned boxes only.
- **Bench or Blacksmith?** Bench models (plain primitives, vertex colours) are for blockouts and anything that must be cheap. Blacksmith models (`mat`, `chamfer`, `cuts`, `jitter`, `lathe`, `extrude`) are for hero pieces and for plants. Do not texture everything: a Blacksmith model costs about 10 to 30 times the triangles. Anything drawn in hundreds (trees, grass) needs a tight `budget`, and its effect on the frame must be measured, not guessed: in the plants pass the new trees and ground cover took a spawn-view frame from about 116k to about 487k triangles (software render, shadow pass included). `world.groundCover` scales the small stuff.
- Rock and stone models use `mat: "rockface"` with a light `color` (about `#b0a898`). The texture darkens whatever colour you give it, so the palette's mid greys come out nearly black.
- Anything that must keep clear of trees (arch, outcrops) is reserved in `World.keepOut` before `placeNature` runs; a model placed afterwards can end up with a tree inside it (the arch span was blocked by one).
- Colliders for rocks, ledges and low props need a `height` (see the format doc) so the player can jump onto or over them; keep the circles tight to the visible shape. A collider with no height is a wall at every level.
- Run `node tools/test-forge.mjs` after any change to `src/forge/`.
- Judge Blacksmith models close up too: place one in the game and screenshot it from first person (the cottage looked right on the contact sheet and the texture bugs only showed on the mirrored half).
- Say plainly what you did and did not look at. Do not claim a visual check you did not make.

## Imported models (glTF)

Format: `docs/IMPORTED.md`. A model can be an imported `.glb` instead of `parts`: `"import": { "file", "scale", "rotY" }` plus a **required** `credit` (author, licence, source). Only bring in art whose licence allows it (CC0 is simplest) and never invent a credit: if you cannot find the licence, do not use the file. The same look-and-fix loop applies: validate (it reads the file's bounds and prints the size), render the sheet and look at it, then screenshot it in the game and walk into it. The file brings no collision, so declare `colliders`. Keep files small (textures 1024 px or less), and keep one art style per spark. A spark's own files go in `assets/`; `assets/kit/` belongs to the kit.

## Putting a model in the game

`World.placeModel(id, x, z, rotY, y)` places any armoury model, with its colliders, lights and walkable floors. Sites are level ground reserved before the terrain is built: `World.addSite(id, rand, {r, fall, minD, maxD})` finds one and flattens it, and trees and rocks keep out of it (`nearSite`). `placeHamlet()` and `placeRuin()` are the worked examples. Give a new site its own random stream (as the ruin does) so it never moves existing landmarks.

The player stands on `World.groundAt(x, z, fromY)`: terrain, or a model's `floors` (see `docs/MODEL-FORMAT.md`). Anything with stairs or an upper level needs `floors`.

**Test a placed model by playing it**, not only by looking at it. Headless Playwright can teleport the player (`window.emberforge.player.pos`, `.yaw`), hold a key and read positions. The ruin's stairs looked fine on every contact sheet and were still unreachable: a wall stub blocked the foot of the stairs. Check that stairs can be climbed, walls stop the player, and the player cannot walk through doorways that are too narrow.

## Items, abilities and the wheel

Format: `docs/INVENTORY.md`. Items, recipes and abilities are data in `grimoire/`; reusable behaviours are in `src/game/effects.js`. A new ability that needs new behaviour gets a new effect there, not a special case in `main.js`.

- Run `node tools/test-game.mjs` after any change to `src/game/` or the three data files. It also checks that every id referenced by a recipe, item or ability exists.
- A world-touching puzzle asks `game.hasAbility('launch')`. Do not look at the player's items directly.
- Pickups are placed by `World.placePickups()` with its own random stream. Each has a unique flag; never reuse one (a duplicated flag hides several pickups at once).
- Test by playing, as with models: headless Playwright can press keys (`i`, `f`, digits), read `window.emberforge.game`, and screenshot the pack and wheel. Real mouse clicks and pointer lock cannot be tested headless; say so.

## Menus and options

The pause menu (`src/ui/pause.js`) opens whenever the mouse is released after play has started. Player options live in `src/core/prefs.js` (pure functions, tested in `tools/test-game.mjs`), never in the game save. To add an option, add it to `defaultPrefs`, `sanitizePrefs` and `applyPrefs`, and to the menu's lists. A new key binding goes in `src/ui/keys.js`, which feeds both the start card and the pause menu. Menu code can be tested headless without pointer lock: it only needs `?autostart` and the Esc key.

## Sound (the Bard)

Format: `docs/SOUND.md`. Sounds are data in `grimoire/songbook.json`; the code is `src/bard/`. A new sound needs an entry in `sounds` and, if the game should play it by itself, an entry in `surfaces`, `events`, `ambience` or `emitters`. Every ability needs an `ability-<id>` sound. Run `node tools/test-bard.mjs` and `node tools/check-sounds.mjs` after any change. **You cannot hear.** Say plainly that levels and shapes were measured and not listened to, and point the director to `bard.html` to judge. Balance sounds by the peak the Stage shows (about -14 dB for footsteps, quieter for ambience), not by guessing.

## Notes and dialogue (the Scribe)

Format: `docs/SCRIBE.md`. Scrolls are data in `grimoire/scrolls/` (list the id in `index.json`). Conditions and effects use world flags, the pack and abilities, so a conversation can open a door, and a puzzle can read what was said: set a flag in `do`, test it with `game.flags`. Run `node tools/test-scribe.mjs` after any change. It checks structure, not quality: read new scrolls in the game and say plainly that the writing is a draft for the director. Never make a scroll the only way to learn something required; a hint in a note should also be findable by playing.

## Puzzles (the Artificer)

Format: `docs/ARTIFICER.md`. A puzzle is data in `grimoire/contraptions.json`: elements (plate, switch, lock, zone, circuit, door, lamp) wired with expressions, plus rules that run Scribe effects. Run `node tools/test-artificer.mjs` after any change: it validates the data. Puzzle ground is reserved in `World.reserveContraptions()` before trees are placed, so a puzzle's anchor must be known by then (`World.anchors`). A door's colliders are switched off while it is open (`collider.off`), and the player's collision loop skips them. A circuit board (`circuit` element, `src/artificer/circuit.js`) needs a `solution` in its data and is checked for it. **Play every puzzle** headless (teleport, stand on plates, press E through `emberforge.artificer.nearest(pos).press()`), including the failure paths, and say what you could not test (real keys, real timing at full frame rate, how it feels).

## Levels (the Surveyor)

Format: `docs/LEVEL.md`. A level in `grimoire/levels/<name>.json` replaces the procedural island (`"level"` in `spark.json`, or `?level=<name>`). Run `node tools/test-level.mjs` after any change. **Walk every level**: from the spawn to each place, along the edges, and off any drop (headless: teleport, hold `KeyW`, read `emberforge.player.pos`). Look at screenshots from first person at the places the camera will rest. Hand-laid ground is flat inside features, so buildings sit level; a prop with no flat feature under it sits on the base ground.

## Story (the Chronicler)

Format: `docs/CHRONICLER.md`. The directive card and cutscenes are data in `grimoire/directives.json` and `grimoire/cutscenes.json`; the story rewrites the card with the Scribe effect `{directive}` and starts a scene with `{cutscene}`. Run `node tools/test-cutscene.mjs` after any change. **Play every scene** headless (`?autostart&fresh&cutscene=<id>`): read the scene clock, check the player stays frozen, skip it with Space, and screenshot the screen at the points that matter (wait on `emberforge.cutscenes.active.t`, not wall time: headless frames are slow). Skipping a scene cuts the show but still runs every `do` and `then` once, so state never depends on watching. A task on the card that reads a flag the Artificer publishes (`altar-lit`) cannot be faked from the console, because the puzzle rewrites it every frame. Say what you could not see: motion at real speed, timing feel, and sound.

The objective radar (`docs/RADAR.md`, `grimoire/radar.json`) belongs to the same story: its targets are switched by the same conditions. Run `node tools/test-radar.mjs` after any change, and check by playing that the blip is where the thing really is (face the target: the blip is at the top; turn left: it moves right). A new blank spark starts with empty directives, cutscenes and radar data.

## Light and look (the Kiln)

Format: `docs/KILN.md`. The look is data in `grimoire/settings.json` under `render` (a level may override it); the player picks Graphics Low, Medium or High in the pause menu. Run `node tools/test-kiln.mjs` after any change to `src/kiln/` or the render block. **Judge a look change by screenshots, before and after, at every quality**, with the HUD hidden and the same views (close, toward the sun, far, in shade), and look at them. Headless screenshots come from a software renderer: they show the look but say nothing about the frame rate on a real graphics card, so say so. Post-processing passes come from three.js's own `examples/jsm` at the same revision as `vendor/three.module.js`; never mix revisions. Anything that should not cast ambient occlusion (sky, water, see-through things) sets `userData.noAO` or is transparent.

## Sparks

Format: `docs/SPARKS.md`. In a spark repository (it has `kit.json`) read `SPARK.md` first: it holds the pitch and scope. **Do not edit kit files in a spark** (`src/`, `tools/`, `docs/`, the html pages): the next sync replaces them. Put the spark's data in `grimoire/` and any code the kit cannot express in `spark/index.js`. If a spark needs the kit to change, make the change in the kit and sync. Commit before `node tools/spark.mjs sync`, run `--dry-run` first, and handle `grimoire/.incoming/` before moving on. In the kit, `node tools/test-spark.mjs` covers the merge rules; after changing `tools/spark.mjs`, rehearse it: create a spark, move the kit on, edit the spark, sync, and read the result.

## Links

Whenever a new page or tool gets its own URL, add it to the **Links** table at the top of `README.md` in the same change.

## Layout

See `README.md`. Tools live in `tools/`. The Forge Bench is `forge.html`.
