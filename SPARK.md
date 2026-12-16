# Astro-Angler

*Spark `astro-angler`, built on the Emberforge kit. Source design: [design/AstroAngler_GDD.pdf](design/AstroAngler_GDD.pdf) (v2.0, the full-game vision).*

## Pitch card

You are a stubborn, sarcastic fishing droid waking up in a sand-filled depot after everyone has left. The sea is gone, the sun has swollen into a red giant, and your only instruction is "Fish, feed people". Every discovery forces you to rewrite that directive, shown in the corner of the screen with a CRT glitch. A first-person walk through a dead coastal city, told by wreckage and archive logs, ending in a small repair puzzle that gets a dead machine talking again.

**What this spark must prove:** the opening of Astro-Angler holds attention for 12 to 15 minutes with no tutorial text beyond the directive, and the *directive rewrite* lands as the emotional beat.

## The slice: "Awakening to the mainframe" (GDD Act 1, up to v1.4)

1. **Cold boot** in Storage Depot 04 (CRT boot screen, camera rises, sand gust). Directive 1.0: `EXIT DEPOT → FIND WATER → FISH → FEED PEOPLE`.
2. **Walk the city** along the avenues to the Seafront Overlook. Environmental storytelling only.
3. **Sea discovery** at the seawall: dry basin, red giant, a blue moon. Directive rewrites to v1.1: `FIND COMMAND → POWER DATA → REACH MOON → FISH`.
4. **Reach the Harbor Command Centre.** The mainframe is dead; inspecting it brings the **proximity radar** online. Directive v1.2.
5. **Find 2 power cells** in derelict wrecks (2 of 4 sites, random each run). The radar shows only what the current objective needs.
6. **Fix the mainframe**: the wire-track circuit puzzle (5×5 board, two cells, one core bus).
7. **Mainframe boots.** LOG-001 decrypts, the jetpack schematics download, directive v1.4: `FIND COMMAND → POWER DATA → BUILD JETPACK → REACH MOON`. The slice ends here.

### Status: playable draft (director has not played it)

Everything above runs end to end, headless, with real key presses: cold boot, walk, sea scene, Command Centre, radar, cells, sockets, board, boot scene, LOG-001. Where things are:

- Level: `grimoire/levels/city.json` (300 m world; terrace at 2.4 m, seawall cliff at z = -64 into a dry basin, Depot 04 at (-24, 84), Command Centre at (79.5, -4), four wreck sites, tide gauge at the Overlook).
- Story data: `directives.json` (v1.0 `fish`, v1.1 `rewritten`, v1.2 `power`, `slot`, v1.4 `launch`), `cutscenes.json` (`intro_boot`, `sea_discovery`, `mainframe_boot`), `radar.json` (offline until the mainframe has been inspected), `scrolls/` (10 notes, the writing is a first draft).
- Puzzle: `contraptions.json` (`mainframe`: two cell sockets, then the 7 x 5 board with two cells and a core bus; `story-*` zones set the flags that move the story).
- Models: 15 new Bench-level blockouts (depot, command centre, mainframe, towers, low block, lamp, sedan, rail, bollard, tide gauge, gantry, four wrecks, blue moon). Flat colours, no textures yet. The Blacksmith pass (windows with glass, door detail, plaster and concrete textures) is not done.
- Choices made: directive card only, no spoken subtitles (the scenes use short captions); wreck sites picked by world seed (2 of 4); the mainframe stands 2.5 m deeper in the hall than the GDD's (74, -4) because the console and sockets need a clear doorway; the board is 7 wide (two source columns, five matrix columns, one bus column) rather than a strict 5 x 5 matrix; extra directive stage v1.3 (`slot`) between fitting the cells and solving the board.

**Not tested:** how it feels at a real frame rate, the sun-and-sky look on a real GPU (everything was seen through a software renderer), real mouse clicks and pointer lock, any sound (the spark has no sounds of its own yet: only the kit's), timing of the scenes at full speed.

**Not in this slice:** fishing, the moon, crafting, cassettes, the mini-biome, the space RV, the jetpack build and launch. They stay in the GDD for later sparks or for stoking this one.

## What the kit has and what it lacks

| Slice needs | Kit today | Gap |
| --- | --- | --- |
| First person, sprint, jump, collision | Yes | None |
| Notes, archive logs, journal (LOG-001, LOG-041) | The Scribe | None (writing only) |
| Power cells as items, a pack | Items and pickups | Pickups must be placed by the level, not scattered |
| Interact with a mainframe, doors | The Artificer | Needs a **circuit board** element for the wire puzzle |
| A hand-laid city: depot, avenues, seawall drop, plaza, command centre | Procedural island only | **Level data** (hand-placed layout with flat zones and heights) |
| Directive chain in the corner, CRT glitch on rewrite | Nothing | **Directive** system (data stages, triggered by flags) |
| Boot cutscene, seawall camera pan | Nothing | **Cutscene** system (skippable camera and screen sequences) |
| Radar that shows only the current objective | Nothing | **Objective radar** (blips filtered by active directive) |
| Terracotta palette, rust, concrete, brass | Palette is data | Spark palette and sky colours |
| Depot, command centre, 4 wreck types, towers, sedans, lamps, gantry | Blacksmith | About 12 new models |
| Servo steps, CRT hum, wind bed, relay clicks | The Bard | New sounds in this spark's songbook |

The four gaps (level data, directive, cutscenes, objective radar) and the circuit element are **kit work**: other sparks will want them, so they go into the kit and this spark pulls them in with `node tools/spark.mjs sync`. Models, sounds, writing and the layout are this spark's own.

## Order of work

1. Kit: **level data** (done).
2. Kit: **directive** and **cutscene** systems (done).
3. Kit: **objective radar** and the **circuit board** element (done).
4. Spark: palette and sky; blockout of the city with the Bench (done); the depot and command centre in Blacksmith (not yet).
5. Spark: writing, directive chain, logs, wiring (done, draft); the spark's own sounds (not yet).
6. Play it through, cut what does not earn its place (the director's turn).

## Success and burn-out

- **Catches** if a player who has never seen it finishes the slice without asking what to do, and says the directive rewrite was the moment.
- **Burns out** if the walk to the seawall is boring on its own, or the radar still leaves people lost. Both are findings.

## Open questions

- Handedness of tone: the slice uses the directive card plus a few scene captions. Is that enough voice for the droid, or does it want spoken lines?
- Randomised wreck sites (2 of 4 each run) add replay but make the story beat less authored. Keep for the slice, or fix the sites?
