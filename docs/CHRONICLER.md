# The Chronicler: the directive card and cutscenes

Two small systems that carry a story. Both are data (`grimoire/directives.json`, `grimoire/cutscenes.json`), both are driven by the Scribe's conditions and effects, and neither needs code in a spark.

Code: `src/directive/directive.js`, `src/cutscene/cutscene.js` (pure logic, tested in Node), `src/ui/directive.js` (the DOM), wiring in `src/main.js`. Test: `node tools/test-cutscene.mjs`.

## The directive card

A card in the top left that says what the player is doing now. The story rewrites it.

```json
{
  "start": "explore",
  "stages": {
    "explore": {
      "label": "DIRECTIVE // EXPLORE",
      "chain": ["FIND THE SEALED ARCH", "OPEN THE GATE"],
      "tasks": [
        { "text": "Open the sealed arch", "done": [{ "flag": "arch-gate-open" }] },
        { "text": "Find power cells", "progress": { "item": "power-cell", "of": 2 } }
      ]
    }
  }
}
```

- `start`: the stage a new game begins in. It appears without a glitch.
- `label`: the card's heading (the directive version, for example `DIRECTIVE v1.4`).
- `chain`: the arrow-linked headline steps.
- `tasks`: optional ticks under the chain. `done` is a list of Scribe conditions; `progress` counts an item in the pack and shows `(have/of)`.
- The current stage is saved with the game (`directive` in the save).

Rewriting: the effect `{ "directive": "<stage>" }` (in a scroll node's `do`, a contraption rule's `do`, or a cutscene event's `do`) moves to that stage. The card glitches for 1.5 s, the `directive-glitch` sound plays and chain steps that were not in the old chain are shown in amber and scramble before they settle. A condition `{ "directive": "<stage>" }` is true while that stage is current. Setting the stage you are already in does nothing.

Reduced-motion players get the new text with no scramble.

## Cutscenes

A scene takes the camera and the screen for a few seconds. The player is frozen (no movement, no pickups, no prompts) and the HUD is hidden. **Space** skips (`"skippable": false` stops that).

```json
{
  "startup": "boot",
  "scenes": {
    "boot": {
      "duration": 12,
      "fadeStart": 1,
      "crt": { "until": 6.5, "fade": 1, "lines": [{ "at": 0.3, "text": "SYSTEM RECOVERY" }] },
      "camera": [
        { "t": 0, "eye": 0.5, "pitch": 0.1 },
        { "t": 10, "eye": 1.7, "pitch": 0.35 }
      ],
      "events": [
        { "at": 0, "do": [{ "sound": "uiOpen" }] },
        { "at": 6.5, "fade": { "to": 0, "over": 2 } },
        { "at": 8, "say": "Optical cortex online.", "for": 3 },
        { "at": 9, "shake": { "amp": 0.05, "dur": 0.6 } }
      ],
      "then": [{ "directive": "explore" }]
    }
  }
}
```

- `startup`: scene played when the game starts, once per save.
- `duration`: seconds. `fadeStart`: opening fade alpha (1 starts black). `fadeColor` defaults to black.
- `crt`: a boot screen of typed `lines` (each shown from `at`) from time 0 to `until`, fading out over `fade`. It is drawn over the black fade.
- `camera`: keys sorted by `t`. A key has `eye` (height above the player's feet) or `at: [x,y,z]`; `yaw`/`pitch` or `look: [x,y,z]`; optional `fov` and `ease`. Anything left out follows the player's own position and view, so a scene with no keys stays where the player was.
- `events`: `do` (Scribe effects: sound, give, flag, directive ...), `say` + `for` (caption), `fade` `{ to, over }`, `shake` `{ amp, dur }`.
- `then`: Scribe effects run when the scene ends or is skipped. Skipping cuts only the show (captions, fades, camera, shakes). Every `do` effect that has not run yet still runs, once, and so does `then`, so a skipped scene leaves the same game state as a watched one.
- `repeat: true` lets a scene play every time it is asked for. Otherwise the flag `cutscene:<id>` is set when it ends (or is skipped) and it never plays again in that save.
- `hideHud: false` keeps the HUD up.
- A scene closes any note, conversation or circuit board that is open when it starts, so a puzzle's `{ "cutscene" }` rule can fire the moment the board is solved. Do not start a scene from the `do` of the note being read: the note would close before the player sees it.

Playing a scene: the effect `{ "cutscene": "<id>" }` from any Scribe, contraption or scene `do`. Scenes asked for during a scene wait in a queue. When a scene ends the player keeps facing the way the last camera frame did.

URL flags (tests and development): `?cutscene=<id>` forces a scene to play on start; `?nostory` skips the startup scene.

The opening scene waits until the player has taken the mouse (or `?autostart`), so it is not played behind the start card.

## Testing it

`node tools/test-cutscene.mjs` checks the engine (timing, skip, queue, once per save) and validates both data files: unknown ids, scenes that do nothing, text after the screen has gone. Then **play it**: headless Playwright can load `?autostart&fresh&cutscene=<id>`, read `emberforge.cutscenes.active.t`, hold `KeyW` to prove the player stays frozen, press Space, and screenshot the boot screen and a world frame. Say what you could not see: motion at a real frame rate, and the feel of the timing.
