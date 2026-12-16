# Items, recipes and abilities

All three are data in `grimoire/`. Keys starting with `_` (such as `_about`) are notes and are ignored.

## items.json

```json
"spring-boots": { "name": "Spring boots", "glyph": "B", "color": "leaf", "type": "gear",
                  "stack": 1, "weight": 1.0, "equip": "feet", "grants": ["launch"], "desc": "..." }
```

| Field | Meaning |
| --- | --- |
| `type` | `resource`, `tool`, `consumable`, `key` or `gear`. Pouches limit by type. |
| `stack` | Most per slot (slot and pouch styles). |
| `weight` | Per unit (weight style). |
| `glyph`, `color` | The icon: one character on a chip. `color` is a palette key or hex. Also tints the pickup in the world. |
| `ability` | What using the item does: an id from `abilities.json`. |
| `model` | Armoury model for a place ability (documentation only; the ability names the model). |
| `equip` | Gear slot (`feet`, ...). Equipped gear can unlock abilities. |

## recipes.json

`"lantern": { "name": "Lantern", "in": { "scrap": 3, "crystal": 1 }, "out": { "lantern": 1 } }`. Crafting is refused, with the inputs untouched, if the result would not fit.

## abilities.json

```json
"launch": { "name": "Launch", "effect": "launch", "height": 7, "cost": { "stamina": 35 },
            "cooldown": 2.0, "unlock": { "equipped": "spring-boots" } }
```

- `effect` picks a function in `src/game/effects.js`. The other fields are its parameters. Ships with: `dash`, `launch`, `slowTime`, `scan`, `restoreStamina`, `place`.
- `unlock`: `null` (always), `{ "item": id }` (owned) or `{ "equipped": id }` (worn).
- `consumes`: an item id used up on success. `cost.stamina`: needs and spends stamina. `cooldown` is in seconds.
- Not built yet: shield, grapple, area damage (they need enemies or a hook point), and the skill tree.

## Limit styles (settings.json `inventory`)

- `slots`: `slotCount` slots, one stack per slot.
- `weight`: total `weight` up to `maxWeight`.
- `pouches`: a number of stacks per item type, from `pouches`.

Switch live in the tuning panel (Tab) or the pack (I). Switching never deletes items; you just cannot add more past the new limit.

## In code

- `game.hasAbility(id)`: use this in puzzles and areas.
- `game.collect(flag, itemId, n)`: give a one-time reward. The flag is saved.
- `game.flags`: free-form saved world state (the tower sets `towerOpen`).
- `game.use(entry, { player, world, hud })` and `game.update(dt)` (real seconds). `game.timeScale()` is below 1 while slow time or the wheel is active.
- Saved under the browser storage key `emberforge.save`.
