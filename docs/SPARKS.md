# Sparks: one repository per prototype

A **spark** is a prototype with its own repository (for example `spark-driftwood`) and its own playable link. It carries a full copy of the kit, so it runs on GitHub Pages with no build step and every tool works inside it unchanged. What makes it a spark is its own **grimoire** (data) and, if it needs it, a little code of its own. When the kit improves, the spark takes the new kit in with one command.

## Who owns what

| Owned by the kit (replaced on every sync) | Owned by the spark (never overwritten) |
| --- | --- |
| `src/`, `vendor/`, `tools/`, `docs/` | `grimoire/` (merged, see below) |
| `index.html`, `forge.html`, `bard.html` | `spark/` (the spark's own code) |
| `package.json`, `CLAUDE.md`, `.gitignore` | `spark.json`, `SPARK.md`, `README.md` |
| | `kit.json` (written by the tool) |

Do not edit kit files in a spark. If a spark needs the kit to behave differently, change the kit (a data option or a hook) and sync, so every spark benefits. `node tools/spark.mjs status` lists any kit file you edited here.

## Starting a spark

From the kit:

```
node tools/spark.mjs new driftwood --title "Driftwood" --blank --git
```

- `--dir path` where to create it (default `spark-<id>`).
- `--blank` starts with no notes, puzzles, directives, cutscenes or radar targets. Without it the spark starts with the kit's example island, notes and puzzles to edit or delete.
- `--git` makes the first commit. Commit the kit first, or the spark has no earlier kit version to compare against.

Then create an empty repository (`TheCreatink/spark-driftwood`), push, and turn on GitHub Pages (branch `main`, root). The playable link goes in the spark's README Links table.

## The spark's identity: `spark.json`

```json
{ "id": "driftwood", "title": "Driftwood", "tagline": "...", "code": false, "level": "city" }
```

`id` keys the **save**: sparks on one GitHub Pages site share browser storage, so each spark saves under `emberforge.<id>.save` (the kit's own id, `emberforge`, keeps the original key). `level` (optional) names a hand-laid level in `grimoire/levels/` that replaces the procedural island (`docs/LEVEL.md`). Player options (mouse sensitivity, volume) are shared between all sparks on purpose. `title` and `tagline` are the start card and the tab title.

## The spark's own code

Set `"code": true` and write `spark/index.js`:

```js
export default function (ef, { spark, onFrame }) {
  // ef is window.emberforge: world, player, game, scribe, artificer, bard, hud, ...
  onFrame((dt, worldDt) => { /* runs every frame */ });
}
```

New abilities, puzzles and sounds should still be data. This file is for what the kit cannot say in data. If something in it would help every spark, move it into the kit.

## Taking in a newer kit

From the spark, with the work committed:

```
node tools/spark.mjs sync --dry-run      # see what would change
node tools/spark.mjs sync                # fetch the kit from its GitHub repository (or --from ../emberforge)
npm test
```

- **Kit files** (the left column above) are replaced; files the kit deleted are removed.
- **Grimoire files** are merged three ways, using the kit as it was at the last sync (`kit.json` records the commit): a file you never touched takes the kit's version; a file only you changed stays; a file you both changed is merged key by key (`songbook.json` keeps your sounds and gains the kit's new ones). New kit files are added, and new model and scroll ids are added to your `index.json` lists. A file you deleted on purpose stays deleted.
- **Conflicts**: where you and the kit changed the *same* value, yours stays and the kit's version of the whole file is written to `grimoire/.incoming/` for you to compare. Delete that folder when done.
- If the earlier kit commit is not available, changed grimoire files are reported, never overwritten.

## Tests in a spark

`npm test` runs the same checks as the kit. Tests of the kit's own example content (the stones conversation, the sealed arch) skip themselves when a spark has removed it. The data checks (models, songbook, scrolls, puzzles) always run on the spark's own grimoire.

## What this does not do

It does not create the GitHub repository or turn on Pages: that is a browser step. Syncing never rewrites a spark's history. Nothing merges `spark/` code with kit changes: if the kit changes `window.emberforge`, check the spark's code after a sync.
