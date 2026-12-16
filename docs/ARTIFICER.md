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
| `circuit` | input | Press **E** to open a board of wire tiles. The player turns tiles until power runs from the source to every lamp; then the element is on, for good (saved). See "The circuit board" below. `title`, `prompt`, `doneText`. |
| `door` | output | `when` is an expression. `move: [x, y, z]` is how far it travels when open (in metres, world axes: a gate sinks with `[0, -2.7, 0]`). `speed` m/s. While open, its colliders stop blocking. `snap: "anchor"` takes its height from the anchor instead of the terrain (use it for something that fills a gap in another model). |
| `lamp` | output | `when` is an expression. Its glow and lights come on. |

Expressions: an element id, `{ "all": [...] }`, `{ "any": [...] }` or `{ "not": x }`. A door or lamp may use another door or lamp.

## The circuit board

```json
{ "id": "board", "type": "circuit", "model": "circuit-console", "at": [0, -3.3],
  "title": "Standing stones relay", "prompt": "Reroute the power", "doneText": "Both lamps are lit.",
  "sounds": { "on": "solved" },
  "board": {
    "layout":   ["..E..", "..-..", "S-T-L", "....-", "....E"],
    "start":    ["00000", "00000", "01210", "00000", "00000"],
    "solution": ["00000", "00100", "00002", "00001", "00000"]
  } }
```

`layout` is 2 to 8 rows of 2 to 8 characters: `S` source (powers all four sides), `E` lamp (takes power from any side, passes none on), `.` empty, `+` a fixed crossing, `#` a burned chip (fixed, carries nothing: a blocker to route around), and the tiles the player turns: `-` straight, `L` corner, `T` tee. `start` is the turn of each tile when the player finds it, `solution` is one answer; each is a grid of digits 0 to 3, a digit being quarter turns clockwise from the shape as written (`-` sideways, `L` open north and east, `T` open north, east and west). The digit for a tile that cannot turn is ignored.

Power runs from every `S` through openings that meet: a tile passes power to a neighbour only if the neighbour opens back towards it. The board is solved when every `E` has power. Any arrangement that does so counts, not only `solution`.

**Two cells.** Use `a` and `b` instead of `S` for two separate sources (two cells, two colours). A source is a dead end for the other one's power. With both on the board a lamp only counts once **both** reach it (they must meet and feed the same bus). The screen colours wire cyan from `a`, amber from `b` and emerald where they are joined or once the board is solved, and shows a badge per source (`CELL A: LINKED` or `OPEN`) and a move counter. Name them with `labels`: `"labels": { "a": "CELL A (240V DC)", "b": "CELL B (240V DC)", "sink": "CORE BUS" }`. Mixing `S` with `a` and `b` is allowed but `S` then counts as a third source that must also reach every lamp, so the checker warns.

**Waiting for other parts.** A circuit may have `when` (the same expressions as doors) and `failText`: pressing E says `failText` until it holds. Use two `lock` elements that take a cell each, then `"when": { "all": ["slot-a", "slot-b"] }`, for a console that needs both cells fitted before its board opens. Once solved it always opens.

At the screen: arrow keys or WASD move the cursor, Enter, Space or E turn the tile clockwise (Shift+Enter or Q the other way), **H** marks the next tile that is wrong along the solution's path and says how to turn it, **R** puts the board back as found, Esc closes. The mouse works as well: click turns right, right-click turns left. A solved board locks and its element stays on; opening it again only shows it.

What is saved: only that the board is solved (`puz:<contraption>:<element>`). Half-turned tiles are not kept, so a board closed unsolved and reloaded starts from `start` again. Wire a `lamp`, a `door` or a rule to the circuit like any other input. The checker rejects a board with no source or lamp, odd shapes, a `solution` that does not power every lamp, and a `start` that is already solved.

Model: `circuit-console` (a screen on a stone stem; its bars glow while the board is solved). The Bard plays `circuit-turn` for each turn and reset.

## Rules

```json
{ "id": "found", "when": "beyond", "once": true, "do": [ { "give": "tonic" }, { "toast": "..." } ] }
```

When the expression turns true, the effects run. They are the Scribe's effects (`set`, `clear`, `give`, `take`, `toast`, `sound`). `once` remembers that the rule has run (give it an `id`; the memory is `puz:<contraption>:<id>:fired`). If a `give` does not fit in the pack, the rule says so once and tries again until there is room. A rule without `once` runs every time the expression turns true again, but not for a state that was already true when the game loaded.

## Models

Armoury models for puzzles: `rune-plate`, `rune-pillar` (switch), `lock-pedestal`, `stone-gate` (fills the rock arch), `brazier`, `circuit-console`. Anything in a model's emissive parts shows only while the element is on: the glow is hidden when it is off, and lights fade in and out. A new model for a puzzle follows the usual loop; name its glowing parts `emissive: true` and nothing else.

## Saving

State lives in the game flags as `puz:<contraption>:<element>` (switches, locks, latched plates, once-rules). Plates, zones, doors and lamps are worked out again each frame. The game flag in `publish` is a mirror for other systems (a Scribe conversation, say) and is not read back by the puzzle.

## Checking

`node tools/test-artificer.mjs` checks the rules and validates `contraptions.json`: unknown ids, items, sounds or anchors, loops in the wiring, bad numbers, and rules that would never fire. It cannot tell you whether a puzzle is fun or fair; play it.

## Sounds

`plate-down`, `plate-up`, `switch`, `lock-click`, `solved`, `gate-open`, `gate-close`, `circuit-turn` (listed on the Bard's Stage under Puzzles). Levels were measured, not listened to.
