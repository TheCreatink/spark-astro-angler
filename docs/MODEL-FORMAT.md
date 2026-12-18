# Emberforge model format (v3: Bench and Blacksmith)

> A model can also be **imported** from a glTF file made in a 3D program instead of built from parts: see `docs/IMPORTED.md`.

A model is one JSON file in `grimoire/armoury/`, listed in `grimoire/armoury/index.json`. It is a tree of primitive shapes. The forge bakes it into flat-shaded meshes. **Bench** models are plain primitives with vertex colours (fast, blocky, perfect for blockouts). **Blacksmith** models add procedural textures, bevels, carved openings and hand-made wobble on top of the same format. There are no image files: textures are painted from numbers in `grimoire/materials.json`. Every v2 model still works unchanged.

Look at your work in the **Forge Bench** (`forge.html`) or with `node tools/sheet.mjs <id>`.

## Coordinate rules

- Units are metres. The ground is `y = 0`. A model sits **on** the ground: its lowest point should be at `y = 0`.
- Right-handed, y up. The **front** of a model faces **+z**.
- Rotations are radians, Euler order XYZ.
- Origin: the centre of the footprint, unless the model is a scene (see `tags`).

## Model

```json
{
  "name": "Cottage",
  "tags": ["building"],
  "colliders": [{ "pos": [0, 0], "radius": 2.4 }],
  "lights":    [{ "pos": [0, 1, 0], "color": "ember", "intensity": 6, "distance": 12, "flicker": 0.15 }],
  "parts": [ ... ]
}
```

| Field | Meaning |
| --- | --- |
| `name` | Display name. Also names the meshes, so exports are readable. |
| `tags` | Free labels. `"scene"` skips the floating-parts check (for models that are several buildings or props). |
| `parts` | The list of parts (below). Required. |
| `colliders` | Circles on the ground, `pos: [x, z]` and `radius`, plus an optional `height` (metres above the model's base). Without `height` a collider blocks at every level. With it the collider is a low obstacle: the player is only stopped while their feet are below its top, and can jump onto it and stand there (keep `height` under about 1.2 m, the jump). Use several small circles with a `height` along a slab or ledge, not one big one. The game uses them to stop the player. They follow the model when it is placed, rotated or reused through `use`. |
| `floors` | Walkable surfaces for the game: `{ "pos": [x, z], "size": [width, depth], "y": height, "y1": height }`. A flat floor has only `y`. With `y1` it is a ramp: height `y` at the model's -z end and `y1` at its +z end. Use them for mezzanines, stairs and bridges. Terrain is always walkable, so a ground floor needs none. A floor more than 0.5 m above the player is ignored, so players can walk under it. Rotation about y and uniform scale only. |
| `grime` | `{ "height": 0.9, "amount": 0.4 }` darkens everything below `height` metres, as if damp and mud had crept up it. |
| `budget` | Triangle budget for the validator's info line (default 3000). Blacksmith buildings can ask for more. |
| `lights` | Point lights. `color` is a palette key or hex. `flicker` 0 to 1 varies the intensity. They follow the model like colliders. |

## Part

Each part has **exactly one** of `shape`, `use` or `children`.

| Field | Meaning |
| --- | --- |
| `id` | Optional name, used in warnings. |
| `shape` | One of the shapes below. |
| `use` | The id of another armoury model to include (cycles and nesting deeper than the limit are errors). |
| `children` | A list of parts, grouped. They share this part's transform, colour and emissive setting. |
| `size` | Numbers for the shape (below). |
| `pos` | `[x, y, z]`, the centre of the part. |
| `rot` | `[rx, ry, rz]` in radians. |
| `scale` | A number, or `[x, y, z]`. |
| `color` | A palette key (`grimoire/palette.json`) or a hex colour. Inherited by `children`. |
| `emissive` | `true` to glow and ignore lighting. |
| `mirror` | `"x"`, `"z"`, `"xz"` and so on. Adds mirrored copies across those axes. A part that sits on the axis is not duplicated. |
| `mat` | A material name from `grimoire/materials.json` (Blacksmith). Inherited by `children`. The part's `color` tints the texture. |
| `texRot` | `true` turns the texture a quarter turn (for vertical planks or roof rows). |
| `jitter` | Metres. Nudges every corner a little so edges are no longer machine-straight (try 0.005 to 0.03). |
| `vary` | 0 to 0.3. A random shade per triangle, like hand-painted facets. |
| `cuts` | Boxes only. Carve openings out: `[{ "pos": [x,y,z], "size": [w,h,d] }]` in the box's own space. A cut that goes through is a doorway; one that stops inside is a recess. |
| `profile`, `outline` | Point lists for `lathe` and `extrude` (below). |
| `repeat` | `{ "count": 1..200, "offset": [x,y,z], "rotate": [rx,ry,rz] }`. Each copy adds one more step of offset and rotation. |

Order of operations for each copy: mirror, then repeat step, then the part's own `pos`, `rot`, `scale`.

## Shapes and `size`

| Shape | `size` |
| --- | --- |
| `box` | `[width, height, depth]` |
| `sphere` | `[radius, widthSegments, heightSegments]` (segments optional, default 8 and 6) |
| `cylinder` | `[topRadius, bottomRadius, height, segments]` (segments optional, default 8) |
| `cone` | `[radius, height, segments]` |
| `pyramid` | `[baseWidth, height]` (four sides, base is square) |
| `icosahedron` | `[radius, detail]` (detail 0 is a rock-like 20 faces) |
| `torus` | `[radius, tube, radialSegments, tubularSegments]` |
| `capsule` | `[radius, length, capSegments, radialSegments]` |
| `wedge` | `[width, height, depth]`: a triangular prism, ridge along z. For roofs and ramps. |
| `chamfer` | `[width, height, depth, bevel]`: a box with every edge bevelled (default 0.04). 44 triangles, so keep it for the pieces people look at. |
| `lathe` | `[segments]` (default 8) plus `profile: [[radius, y], ...]` from bottom to top. A solid of revolution for barrels, pots, columns. It closes itself at both ends. |
| `extrude` | `[depth, bevel]` plus `outline: [[x, y], ...]`. A flat outline pushed out into a solid, centred on its depth. Beams, arches, patches, brackets. |
| `box` with 4 to 6 numbers | `[w, h, d, segX, segY, segZ]` splits a face into cells, so `jitter` can bend it. |

## Materials (Blacksmith)

`grimoire/materials.json` names each material and gives its recipe:

```json
"planks": { "type": "planks", "tile": [1.0, 1.0], "seed": 5, "boards": 4, "vary": 0.02 }
```

Types: `plaster`, `planks`, `grain`, `stone`, `shingle`, `moss`, `metal`, `bark`, `birch`, `foliage`, `needles`, `grass`, `sand`, `rockface`, `snow`, `noise`. `tile` is metres per repeat, so a stone block is the same size on a small step and a big wall. `seed` changes the picture. The texture is near white, so the part's `color` supplies the hue. `pixel: true` keeps the pixels crisp. Textures are painted the first time a model uses them and shared after that. Texture coordinates come from projecting each face along the axis it faces, in the part's own space, so they continue around a cut opening instead of breaking at it.

The terrain uses `ground-grass`, `ground-sand`, `ground-rock` and `ground-snow` (256 px, about 3.5 m per repeat) the same way; `rockface` is for rock models. `rockface` takes `bands` (strata) and `cracks`. Painter strokes scale with `size`, so a bigger texture is sharper, not busier.

Solid parts are merged into one mesh per material, so a textured model costs a handful of draw calls.

## Plants and instancing

Plants are Blacksmith models too (`pine-smith`, `oak`, `birch`, `bush`, `wildflowers`, `fern`, `mushrooms`, `grass-tuft`). The world draws them in hundreds with `Armoury.buildInstanced`, one instanced mesh per material, so their triangle budgets matter: roughly 450 for a tree, 300 for a fern or flower drift, 80 for a grass tuft. Leaves are `icosahedron` clumps with `jitter` and `vary` and the `foliage` material; trunks are `lathe` solids with `bark`.

## What the validator checks

Run `node tools/validate.mjs` (all models) or `node tools/validate.mjs cottage`.

- **Errors** (exit code 1): unknown shape, bad `size`, bad colour, missing `use` target, bad `repeat` or `mirror`.
- **Warnings**: pieces that do not touch each other (probably floating), a model more than 5 cm above the ground or more than 0.35 m below it, and parts that share an overlapping flat face of different colours (z-fighting).
- **Errors** also cover an unknown `mat`, a `lathe` without `profile`, an `extrude` without `outline`, and `cuts` on something that is not a box.
- **Info**: more triangles than the model's `budget` (default 3000).

**Z-fighting**: two faces in the same plane flicker against each other. The validator reports the pairs; offset one of each pair by about 1 cm. It ignores overlaps of the same colour (they look identical) and downward faces resting on the ground (never seen).

## Limits of colliders and floors

Colliders are circles on the ground with no height: they block at every level. A collider for something on an upper floor (a planter on a mezzanine) also blocks the ground beneath it. Keep upper-floor props clear of the path, or leave their colliders out. Stairs are modelled as steps for the eye and a ramp for the player, so keep the two in step. Leave walking room at the foot of stairs: players are 0.4 m wide.

## Not supported yet

- **General boolean cuts.** `cuts` only subtracts axis-aligned boxes from an unrotated box. That covers doors and windows. Cutting curves or rotated shapes is not supported.
- Image textures. Materials are procedural on purpose: no asset files, and they stay editable as numbers.

## Exporting

The Bench exports **GLB** (keeps colours; the glowing parts use `KHR_materials_unlit`) and **OBJ** (shape only, because OBJ has no vertex colours).
