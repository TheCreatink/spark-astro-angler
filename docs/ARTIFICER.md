# The Artificer: switches, plates, locks and gates

Puzzles are data in `grimoire/contraptions.json`. The rules are in `src/artificer/artificer.js` (no browser in it, tested in Node). `src/artificer/runtime.js` places the models and shows the result. A spark makes its own puzzles by editing the data, not the code.

## A contraption

```json
"arch-gate": {
  "name": "The sealed arch",
  "place": { "anchor": "rock-arch", "clear": 5 },
  "elements": [ ... ],
  "rules": [ ... ]
}
```

`place.anchor` is where its local frame sits: `rock-arch`, `stones`, `hamlet`, `ruin` or `spawn` (see `World.anchors`). Every `at: [x, z]` is metres in that frame, turned with the anchor (+z is the side the anchor faces). `place.clear` keeps trees and rocks out of a circle that size. Each element with a `model` also keeps a patch of ground clear. A contraption whose anchor does not exist in this world is skipped.

## Elements

Every element has `id`, `type`, `at`, and usually `model` (an armoury id). Optional: `rot`, `sounds` (`{ "on": "...", "off": "..." }`, positional), `publish` (a game flag that mirrors the element's state).

| Type | Kind | Behaviour |
| --- | --- | --- |
| `plate` | input | On while you stand on it. `linger` seconds (0 to 60) keeps it on after you step off, so a puzzle can ask for two plates a run apart. `latch: true` keeps it down for good. |
| `switch` | input | Press **E**. `mode`: `toggle` (default, saved) or `pulse` (on for `time` seconds). `prompt`, `onText`, `offText`, `text`. |
| `lock` | input | Press **E**. `needs` is a Scribe condition list. `take` / `takeN` is the price. Opens once, for good (saved). `prompt`, `okText`, `failText`, `doneText`. |
| `zone` | input | No model. On while you are within `radius` metres. |
| `door` | output | `when` is an expression. `move: [x, y, z]` is how far it travels when open (in metres, world axes: a gate sinks with `[0, -2.7, 0]`). `speed` m/s. While open, its colliders stop blocking. `snap: "anchor"` takes its height from the anchor instead of the terrain (use it for something that fills a gap in another model). |
| `lamp` | output | `when` is an expression. Its glow and lights come on. |

Expressions: an element id, `{ "all": [...] }`, `{ "any": [...] }` or `{ "not": x }`. A door or lamp may use another door or lamp.

## Rules

```json
{ "id": "found", "when": "beyond", "once": true, "do": [ { "give": "tonic" }, { "toast": "..." } ] }
```

When the expression turns true, the effects run. They are the Scribe's effects (`set`, `clear`, `give`, `take`, `toast`, `sound`). `once` remembers that the rule has run (give it an `id`; the memory is `puz:<contraption>:<id>:fired`). If a `give` does not fit in the pack, the rule says so once and tries again until there is room. A rule without `once` runs every time the expression turns true again, but not for a state that was already true when the game loaded.

## Models

Armoury models for puzzles: `rune-plate`, `rune-pillar` (switch), `lock-pedestal`, `stone-gate` (fills the rock arch), `brazier`. Anything in a model's emissive parts shows only while the element is on: the glow is hidden when it is off, and lights fade in and out. A new model for a puzzle follows the usual loop; name its glowing parts `emissive: true` and nothing else.

## Saving

State lives in the game flags as `puz:<contraption>:<element>` (switches, locks, latched plates, once-rules). Plates, zones, doors and lamps are worked out again each frame. The game flag in `publish` is a mirror for other systems (a Scribe conversation, say) and is not read back by the puzzle.

## Checking

`node tools/test-artificer.mjs` checks the rules and validates `contraptions.json`: unknown ids, items, sounds or anchors, loops in the wiring, bad numbers, and rules that would never fire. It cannot tell you whether a puzzle is fun or fair; play it.

## Sounds

`plate-down`, `plate-up`, `switch`, `lock-click`, `solved`, `gate-open`, `gate-close` (listed on the Bard's Stage under Puzzles). Levels were measured, not listened to.
