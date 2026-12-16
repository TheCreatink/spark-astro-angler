# The objective radar

A small scope in the top right that shows only what the current objective needs, so a player who is lost has somewhere to look and a player who is not is not buried in markers. The story decides what it may show: every target has conditions (the same ones the Scribe uses), so it follows the directive card.

Code: `src/radar/radar.js` (pure, tested in Node), `src/ui/radar.js` (the canvas scope), wiring in `src/main.js`. Data: `grimoire/radar.json`. Test: `node tools/test-radar.mjs`.

```json
{
  "range": 140,
  "unlock": [{ "flag": "radar-online" }],
  "targets": [
    { "poi": "command-centre", "label": "Command Centre", "when": [{ "directive": "reach-centre" }] },
    { "pickup": { "group": "cells" }, "label": "Power cell", "when": [{ "directive": "find-cells" }] },
    { "anchor": "seawall", "label": "Seawall", "when": [{ "directive": "explore" }, { "noFlag": "sea-seen" }] },
    { "at": [120, -40], "label": "Signal", "when": [{ "flag": "signal-heard" }] }
  ]
}
```

- With no `targets` at all the scope is not drawn (a spark that does not use the radar). With targets but none active at the moment it shows an empty scope reading NO SIGNAL.
- `range`: metres from the centre to the rim of the scope (default 100).
- `unlock`: optional conditions. Until they hold the scope is not drawn at all. When it first comes on during play, the player sees the toast "Proximity radar online". Set the flag from a scroll, a puzzle rule or a cutscene with `{ "set": "radar-online" }`. Leave `unlock` out for a radar that is always on.
- `targets`: each has exactly one place to point at:
  - `poi`: the id of a point of interest (`pois` in a level, or a landmark of the default island).
  - `anchor`: the id of an anchor (`anchors`, or a prop with an `id`, in a level).
  - `pickup`: `{ "group": "..." }` for every pickup of a level group still lying about, `{ "item": "..." }` for every pickup of an item, or `{ "id": "..." }` for one. Collected pickups drop off the scope.
  - `at`: `[x, z]` in metres.
- `label`: shown under the scope for the nearest target (`NAME  84 m`). Defaults to the place's or item's name.
- `when`: Scribe conditions (`flag`, `noFlag`, `has`, `lacks`, `ability`, `directive`, `not`, `any`). All must hold. Leaving `when` out means always shown, which the checker warns about: it does not follow the objective.
- `kind`: free text (`place` or `pickup` by default); not used for drawing yet.

## What the player sees

The scope turns with the player: straight ahead is the top. A target inside the range is an amber diamond; one outside it is a dimmer arrow pinned to the rim in its direction. The label under the scope names the nearest target and its distance. The sweep is switched off for players who ask for reduced motion. The scope is hidden during cutscenes with the rest of the HUD.

Only the horizontal distance counts; the scope does not show height.

## Testing it

`node tools/test-radar.mjs` checks the geometry (ahead, left, behind, past the range), the filtering by objective, pickup groups, unlocking and the checker. Then play it: headless Playwright can load a level, read `#radar .rd-read`, move `emberforge.player.pos`, set the directive through `emberforge.scribe.st.setDirective(id)` and screenshot the scope. `emberforge.radarDefs` is the live data, so a test can try a target without editing the file. Say what you could not see: how the scope reads at a real frame rate, and whether players find it enough.
