// Which anchors and points of interest exist in this repository's world, for the data checkers.
// The kit's own world is the procedural island; a spark with a "level" in spark.json has that level's places instead.
import { readFileSync, existsSync } from 'node:fs';
import { levelIds } from '../src/world/level.js';

const root = new URL('../', import.meta.url);
const KIT = { anchors: ['rock-arch', 'stones', 'spawn', 'hamlet', 'ruin'], pois: ['hamlet', 'ruin', 'ember-shrine', 'watchtower', 'stones'] };

export function worldIds() {
  if (!existsSync(new URL('spark.json', root))) return { ...KIT, level: null };
  const name = JSON.parse(readFileSync(new URL('spark.json', root))).level;
  if (!name) return { ...KIT, level: null };
  const file = new URL(`grimoire/levels/${name}.json`, root);
  return existsSync(file) ? { ...levelIds(JSON.parse(readFileSync(file))), level: name } : { ...KIT, level: null };
}
