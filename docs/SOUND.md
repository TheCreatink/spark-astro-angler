# The Bard: sound

All sound is made in the browser from `grimoire/songbook.json`. There are no audio files. The code is in `src/bard/` (`rules.js` has no browser in it and is tested in Node; `voices.js` is the synthesiser; `bard.js` is the runtime). To hear everything, open **bard.html** (Bard's Stage).

A spark changes how it sounds by editing the songbook, not the code.

## Sounds

```json
"step-grass": {
  "pitchVar": 0.18, "gainVar": 0.25, "gain": 0.8,
  "layers": [
    { "noise": "brown", "filter": { "type": "bandpass", "freq": 650, "q": 0.7 }, "env": { "a": 0.004, "d": 0.09 }, "gain": 0.55 },
    { "tone": "sine", "freq": [110, 70], "env": { "a": 0.002, "d": 0.07 }, "gain": 0.3 }
  ]
}
```

A sound is a list of **layers** played together. Each layer is either `noise` (`white`, `pink` or `brown`) or a `tone` (`sine`, `triangle`, `square`, `sawtooth`) with `freq` in Hz.

| Field | Meaning |
| --- | --- |
| `freq` | Tones only. A number, or `[from, to]` to glide. |
| `filter`, `filter2` | `{ type, freq, q }`. Types: `lowpass`, `highpass`, `bandpass`, `notch`, `peaking`. `freq` can glide too. This is how noise becomes wind, a footfall or a splash. |
| `env` | `a` attack and `d` decay, in seconds. It sets how long the layer lasts. |
| `at` | Delay before the layer starts (up to 3 s), for notes in a row. |
| `gain` | Layer loudness, above 0 up to 4. Filtered noise is quiet, so it often needs more than 1. Judge by the peak the Stage shows. |
| `pitchVar`, `gainVar`, `gain` (on the sound) | Random pitch and loudness change each time it plays, so repeated steps are never identical. |

One-shots must be under 4 seconds.

## What plays when

- `surfaces`: footstep sound for each ground (`grass`, `sand`, `rock`, `snow`, `wood`, `shallows`, `swim`). The ground comes from the same rule as the terrain texture (`src/world/ground.js`), so what you see and hear agree. Standing on a model floor is `wood`; on a low rock collider, `rock`.
- `events`: `pickup`, `craft`, `deny`, `equip`, `uiOpen`, `uiClose`, `uiTick`, `unlock`, `shrine`, `jump`, `land`. Each names a sound.
- Abilities play `ability-<id>` (for example `ability-dash`), or the generic `ability` if there is none. The tests warn when an ability has no sound of its own.

From code: `bard.play("name")`, `bard.event("pickup")`, `bard.ability("dash")`.

## Ambience and emitters

`ambience` beds follow where you are. `drive` picks what controls the volume: `wind` (higher ground is windier), `sea` (near sea level, or swimming), `day`, `night`. A bed is either a `loop` (layers that run continuously and may have an `lfo` swell) or a `scatter` (random one-shots from a list, `every: [min, max]` seconds, placed somewhere around you).

`emitters` are sources fixed in the world, keyed by a point-of-interest id (`ember-shrine`, `hamlet`, `stones`). They are 3D: louder and panned as you get close, and switched off beyond `radius` metres so far-off ones cost nothing. A spark adds an emitter by giving a point of interest an entry here.

## Volume, pause and browsers

- Volume is `settings.audio.master` (the pause menu slider). Pausing ducks the sound; the tab being hidden suspends it.
- Browsers only allow audio after a click or key press, so it wakes on the first one.

## Checking

- `node tools/test-bard.mjs`: the songbook's rules and every cross-reference (every surface, event and ability has a sound).
- `node tools/check-sounds.mjs`: renders every sound offline and fails on silence, clipping or NaN.
- These cannot tell whether a sound is **pleasant**. Open bard.html and listen, and tell the studio what to change.
