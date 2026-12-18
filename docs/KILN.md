# The Kiln: light and look

The Kiln decides how a frame is drawn. It turns the same models and levels into a softer, deeper picture:

- **Sky light** (image-based light). The sky is baked into a light probe, so every surface is lit by the actual colours of the sky above and the darker ground below, instead of one flat ambient colour. It is re-baked when the time of day changes.
- **Surfaces that react to light.** Models, ground and water use physically based materials (`MeshStandardMaterial`) with flat shading, so the faceted look stays. Water mirrors the sky at grazing angles.
- **Ambient occlusion** (high only). Soft shade in corners, under eaves, and where things meet the ground.
- **Sun haze.** Air between the eye and what it sees: distant things get paler and take the colour of the fog, and looking toward the sun they glow.
- **Bloom.** Bright things (the sun, flames, lamps) bleed a little light.
- **Colour grade.** Saturation, contrast, warmth, lift and a vignette, applied last on screen colours.

Code: `src/kiln/kiln.js` (the passes) and `src/kiln/plan.js` (the rules, tested by `node tools/test-kiln.mjs`). The post-processing passes are three.js's own (`vendor/jsm/postprocessing/`, r170, matching `vendor/three.module.js`).

## Quality

The player picks **Graphics: Low, Medium or High** in the pause menu. It is kept with their other options.

| | Low | Medium | High |
| --- | --- | --- | --- |
| Sky light, PBR surfaces | yes | yes | yes |
| Shadow map | 1024 | 2048 | 4096 |
| Bloom, haze, grade | no | yes | yes |
| Ambient occlusion | no | no | yes |
| Antialiasing | the canvas's own | 4x multisample | 4x multisample |

Low draws straight to the screen, like the kit did before the Kiln. `?quality=low|medium|high` overrides it for one visit (testing, screenshots).

## Tuning (data)

A spark sets its look in `grimoire/settings.json` under `"render"`, and a level can override any of it with its own `"render"` block. Press **Tab** in the game and open **Kiln (light and look)** to change them live, then use *Copy settings as JSON*.

| Key | What it does | Range |
| --- | --- | --- |
| `quality` | default quality before the player picks one | `low`, `medium`, `high` |
| `exposure` | overall brightness | 0.2 to 3 |
| `envIntensity` | how strongly the sky lights the scene | 0 to 3 |
| `hemiScale` | the old flat ambient light; keep it low, the sky does this job now | 0 to 2 |
| `sunScale` | multiplies the sun | 0 to 3 |
| `shadowMapSize` | shadow detail on high (medium half, low a quarter) | 512 to 8192 |
| `ao.intensity`, `ao.radius`, `ao.thickness`, `ao.distanceFalloff` | ambient occlusion: strength, reach in metres, how thick things are assumed to be, falloff | see `plan.js` |
| `haze.density`, `haze.sunGlow`, `haze.tint` | how thick the air is, how much the sun lights it, how much distance takes the fog colour | 0 to 0.05, 0 to 3, 0 to 1 |
| `bloom.strength`, `bloom.radius`, `bloom.threshold` | bloom amount, spread, and how bright a thing must be to bloom | |
| `grade.saturation`, `grade.contrast`, `grade.warmth`, `grade.lift`, `grade.vignette` | the colour grade | |

Values out of range are clamped and unknown keys are dropped. Setting an effect's strength to 0 skips its pass entirely.

A material in `grimoire/materials.json` can set its own `roughness` (0 mirror, 1 chalk) and `metalness` (0 to 1). Without them, `metal` is fairly shiny and everything else is matte.

## Checking a look change

You cannot judge light from numbers. Screenshot the same views before and after, at each quality, with the HUD hidden: `?autostart&fresh&nostory&quality=high`, teleport the player (`emberforge.player.pos`, `.yaw`), wait a few seconds for the frame to settle, and screenshot. Compare a close view (a building and props), a view toward the sun, a far view, and a view in shade. Say plainly that headless screenshots come from a software renderer: they show the look, not the frame rate.

The Forge Bench lights models with its own studio sky, so contact sheets match the game's surfaces.
