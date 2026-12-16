# The Surveyor: hand-laid levels

The kit's default world is a procedural island. A **level** replaces it with ground, props, places and pickups that you lay out by hand, as data in `grimoire/levels/<name>.json`. The pure rules are in `src/world/level.js` (tested in Node); `World.generateLevel()` builds it.

Use a level by adding `"level": "<name>"` to `spark.json`, or for a quick look open the game with `?level=<name>`. The kit ships `grimoire/levels/demo.json` (open `index.html?level=demo`).

## The file

```json
{
 "world": { "size": 520, "resolution": 260, "waterLevel": -30, "fogDensity": 0.003, "timeOfDay": 0.3 },
 "terrain": {
  "base": -6, "relief": 0.6, "kind": "sand",
  "features": [ { "shape": "rect", "x": 0, "z": 20, "w": 120, "d": 100, "h": 2.4, "fall": 1.5 } ],
  "paint": [ { "shape": "rect", "x": 0, "z": 20, "w": 120, "d": 100, "kind": "rock" } ]
 },
 "spawn": { "x": -30, "z": 52, "face": [0, 20] },
 "anchors": { "plaza": { "x": 79, "z": -4, "rot": 0 } },
 "props": [ { "id": "depot", "model": "cottage-smith", "at": [-12, 40], "rot": 3.14 } ],
 "pois": [ { "id": "overlook", "at": [0, -27], "radius": 6, "prompt": "Look out over the basin" } ],
 "pickups": [ { "id": "cell-a", "item": "scrap", "at": [-40, 20], "group": "cells" } ],
 "choose": [ { "group": "cells", "count": 2 } ]
}
```

- **`world`**: overrides for `settings.json`'s `world` (size is the diameter in metres; the player is held inside a circle of radius `size / 2 - 2`). Keep `resolution` near `size / 2` or the ground gets coarse (a cliff needs cells of 2 m or less to look like a cliff).
- **`terrain.base`**: the ground height everywhere. `relief` adds gentle noise (metres) so open ground is not perfectly flat.
- **`terrain.features`**: applied in order. A `rect` (`x`, `z`, `w`, `d`, optional `rot`) or `circle` (`x`, `z`, `r`) pulls the ground to `h`, or raises it by `add` (negative digs). It eases back to the surrounding ground over `fall` metres outside its edge: `fall: 0` is a cliff (a seawall), `fall: 20` a gentle hillside. Ground inside is flat, so buildings and plates sit level.
- **`terrain.paint`**: ground kind (`grass`, `sand`, `rock`, `snow`) for a shape; the last shape that contains a point wins, then `terrain.kind`. The kind picks the ground texture and the footstep sound. Add `"color"` (a palette key or hex) to tint it (the texture darkens what you give it, so use light colours). Faces steeper than about 40 degrees count as rock whatever is painted, so a drop reads as a wall; set `"cliff": false` to turn that off.
- **`spawn`**: where the player starts, facing `face: [x, z]` or `yaw` (radians).
- **`anchors`**: named frames (`x`, `z`, optional `y`, `rot`) that puzzles in `contraptions.json` can attach to (`place.anchor`). `spawn` is always one. A prop with an `id` is an anchor too, at its own position and turn.
- **`props`**: armoury models. `at: [x, z]`, `rot` (radians), optional `y` (default: the ground there). Their colliders, lights and floors come along.
- **`pois`**: points of interest, the places the Scribe's notes and conversations attach to (`at` in a scroll) and where the E prompt shows. `height` is how far above the ground the point sits (default 1 m).
- **`pickups`**: items lying about. `id` is unique; the save flag is derived from it. `group` plus a `choose` entry means "place `count` of this group, picked by the world seed": the same save always gets the same ones, and `?seed=` or a new save with a different seed picks others.
- **`nature`**: `true` also runs the kit's tree, rock and ground-cover scatter over the level (they keep out of puzzle ground). Off by default.
- A level has no ember shrine, watchtower, hamlet, ruin or standing stones. The kit's own example puzzles need those, so they are skipped with a console note; a spark's `contraptions.json` should anchor to the level's own anchors.

## Checking

In a spark with a `level`, the Artificer and Scribe checkers take their anchors and points of interest from that level (`tools/world-ids.mjs`), so a contraption can anchor to `anchors` and a scroll can sit at a `pois` id. In the kit itself they use the procedural island's.

`node tools/test-level.mjs` checks every file in `grimoire/levels/`: shapes, unknown models and items, duplicate ids, positions outside the world, and bad `choose` counts. It also tests the ground rules. It cannot tell you whether the level is good to walk through: play it, and from the edges too. Not measured: the cost of a very large `size` on a real GPU (the demo is 260 m across).
