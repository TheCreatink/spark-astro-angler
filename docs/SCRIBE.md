# The Scribe: notes, dialogue and the journal

Text and branching are data in `grimoire/scrolls/`. The rules are in `src/scribe/scribe.js` (no browser in it, tested in Node) and the screens are in `src/ui/scroll.js`. A spark writes its own scrolls and never touches the code.

- `grimoire/scrolls/index.json` lists the scroll ids. The order is the journal's order.
- Each scroll is `grimoire/scrolls/<id>.json`.

## Notes

```json
{
  "id": "ledger", "type": "note", "style": "paper",
  "at": "hamlet", "prompt": "Read the ledger on the table",
  "title": "Ferryman's ledger",
  "text": ["First paragraph.", "Second paragraph."]
}
```

`style` is `paper`, `stone` or `sign` (how the note looks). `text` is one string or a list of paragraphs (keep it under about 1400 characters). A note is added to the **journal** (press **J**) the first time it is read. Optional `do` runs once, on that first read.

## Where a scroll comes from

- `"at": "<poi id>"`: pressing **E** at that point of interest opens it (`hamlet`, `ruin`, `stones`, ...). `prompt` is the line shown when you are near. If several scrolls share a point, the first whose `if` holds wins, so you can show one note, then another once something has happened.
- `"found": { "near": "spawn" | "<poi id>", "range": [min, max] }`: a glowing page lies that many metres from the place, and reading it is just walking over it. Notes only. Each page has its own random stream, so it never moves other things.

A point of interest without a scroll keeps its built-in action (the shrine, the tower).

## Conversations

```json
{
  "id": "stones-listener", "type": "dialogue", "at": "stones", "speaker": "The Listener",
  "start": [ { "if": [ { "flag": "stones-gift" } ], "node": "return" }, { "node": "hello" } ],
  "nodes": {
    "hello": { "say": "Warm hands.", "choices": [
        { "text": "Who is speaking?", "next": "who" },
        { "text": "I brought a light.", "if": [ { "has": "lantern" } ], "next": "light" },
        { "text": "Leave quietly." } ] },
    "who":   { "say": ["Line one.", "Line two."], "next": "hello" },
    "light": { "say": "Take this.", "do": [ { "give": "crystal", "n": 1 }, { "set": "stones-gift" } ], "next": "return" }
  }
}
```

- `start` is a node id, or a list tried in order (the first whose `if` holds). Make the last one plain.
- A node has `say` (a line or a list), then either `choices` or `next`. A node with neither ends the talk. A choice with no `next` ends it.
- `speaker` can be set on the scroll or on a node.
- Up to six choices per node. In play, press **1** to **6** to pick, **Enter**, **Space** or **E** to continue, **Esc** to close. A choice whose `if` fails is hidden.

## Conditions (`if`) and effects (`do`)

`if` is a list, and every entry must hold:

| Entry | True when |
| --- | --- |
| `{ "flag": "x" }` / `{ "noFlag": "x" }` | the world flag is set / not set |
| `{ "has": "item", "n": 2 }` / `{ "lacks": "item" }` | the pack has at least `n` (default 1) / does not |
| `{ "ability": "dash" }` | the ability is unlocked |
| `{ "not": ... }`, `{ "any": [ ... ] }` | negation; at least one of a list |

`do` is a list, run in order:

| Entry | Does |
| --- | --- |
| `{ "set": "x" }` / `{ "clear": "x" }` | set or clear a world flag (saved with the game, so puzzles can read it) |
| `{ "give": "item", "n": 1 }` / `{ "take": "item" }` | add to or remove from the pack |
| `{ "toast": "text" }` | a message on screen |
| `{ "sound": "name" }` | an event or a sound from the songbook |

A step that would fail is checked first and nothing happens: if the pack has no room for a `give`, or a `take` is not held, the talk stays where it is and says why ("Your pack is full."). Flags are plain names shared by the whole game; prefix a spark's own flags (`driftwood-bridge`).

## Checking

`node tools/test-scribe.mjs` checks every scroll: ids, types, missing nodes, unreachable nodes, unknown items, abilities and points of interest, over-long text, and a speaker for every line. It also tests the rules with a stand-in game. It cannot judge whether the writing is any good; read it in the game.
