// What the ground is made of at a point. Shared by the terrain mesh (colour, texture) and by sound (footsteps),
// so what you see under your feet and what you hear never disagree. No dependencies.
/** `up` is the surface normal's y (1 = flat). Returns 'sand', 'rock', 'snow' or 'grass'. */
export function groundKind(h, up, waterLevel, heightScale) {
  const slope = 1 - up;
  if (h < waterLevel + 0.9) return 'sand';
  if (slope > 0.3 || h > heightScale * 0.66) return (h > heightScale * 0.82 && slope < 0.5) ? 'snow' : 'rock';
  return 'grass';
}
