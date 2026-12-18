# Imported models (glTF)

The Bench and the Blacksmith build models from shapes written as data. That is quick, but it cannot reach the detail of art made in a 3D program. An **imported model** brings that art in: a glTF 2.0 file (`.glb`, or `.gltf` with its files beside it) made in Blender or taken from a free pack, placed in the armoury beside the hand-written models. It keeps its own textures and materials, and the Kiln lights it like everything else.

## The armoury entry

```json
{
  "name": "Lantern post",
  "import": { "file": "assets/kit/models/lantern.glb", "scale": 0.11, "rotY": 0 },
  "credit": { "title": "Lantern", "author": "sbtron (Microsoft)", "licence": "CC0-1.0", "source": "https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Lantern" },
  "colliders": [{ "pos": [0, 0], "radius": 0.28 }],
  "lights": [{ "pos": [1.05, 1.85, 0], "color": "ember", "intensity": 4, "distance": 9 }]
}
```

| Key | Meaning |
| --- | --- |
| `import.file` | Path of the `.glb` or `.gltf` from the repository root. |
| `import.scale` | Uniform scale. Files are often in centimetres (`0.01`) or arbitrary units: check the size the validator prints. |
| `import.rotY` | Turn about y, in degrees, so the model's front faces **+z** like every other model. |
| `import.ground` | Default `true`: the lowest point is lifted or lowered to y = 0. `false` keeps the file's own height. |
| `import.center` | `true` centres the model on x and z. Default `false` (keep the file's origin, often the base of a post or a door). |
| `import.offset` | `[x, y, z]` moved after all of the above. |
| `import.weather` | `{ "dust": "#b8a080", "amount": 0.4, "fade": 0.6 }`: makes bright store-bought colours fit the spark. `fade` (0 to 1) drains colour toward grey, then `amount` (0 to 1) mixes in the dust colour, darker where the art is darker. Applied to textures and material colours once per file, shared by every copy. |
| `import.roughness` | 0 to 1: replaces the file's roughness (and roughness map). `0.9` takes the shine off plastic-looking art. |
| `import.shadows` | Default `true`. `false` stops the model casting shadows (cheaper for small clutter). |
| `credit` | **Required**: `author`, `licence`, `source` (and optionally `title`, `changes`). Only use art whose licence allows it; CC0 is simplest. |
| `colliders`, `floors`, `lights`, `budget` | Exactly as in `docs/MODEL-FORMAT.md`. The file brings no collision: declare it. |

An imported model cannot also have `parts`, and cannot be used inside another model's `use` yet. Place it in the world as usual: `World.placeModel`, or a level's `props`.

## Where files live

- **A spark's own art:** `assets/` in the spark (for example `assets/models/depot-door.glb`). The kit never touches it on sync.
- **The kit's examples:** `assets/kit/`, which the kit owns and syncs into every spark.

Keep files small. Resize textures to 1024 px or less and use JPEG where there is no transparency: the example lantern went from 9.6 MB to 1.8 MB that way. Draco, Meshopt and KTX2 compression need decoders the kit does not vendor, so the validator refuses files that require them; export without them.

## Checking an import

1. `node tools/validate.mjs <id>` reads the file's bounds without a browser and prints the size after `scale`, `rotY` and grounding. It is an error to leave out `credit` or point at a missing file, and a warning when the size looks like the wrong units.
2. `node tools/loop.mjs <id>` renders the contact sheet. **Look at it**: size against the figure (`--scale`), the front facing +z, nothing floating.
3. Put it in the game and screenshot it from first person, and walk into it to check the colliders.

## Where to find art

CC0 sources that suit the kit: [Kenney](https://kenney.nl/assets), [Quaternius](https://quaternius.com), [Poly Haven](https://polyhaven.com/models), and the [Khronos glTF sample assets](https://github.com/KhronosGroup/glTF-Sample-Assets) (check each model's licence there). Mixing styles is the main risk: a photoreal prop next to flat-shaded houses looks pasted in. Pick one source or style per spark.
