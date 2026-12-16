// Reusable ability effects. Each takes (ctx, def) and returns { ok, msg? }.
// ctx = { player, world, hud, game }. Add a new effect here, then point an ability in abilities.json at it.
export const effects = {
  dash({ player }, def) {
    player.dash(def.speed, def.time);
    return { ok: true };
  },
  launch({ player, world }, def) {
    const g = player.s.player.gravity;
    player.vel.y = Math.sqrt(2 * g * def.height);
    player.onGround = false;
    return { ok: true };
  },
  slowTime({ game }, def) {
    game.slow = { scale: def.scale, left: def.time };
    return { ok: true, msg: 'Time slows.' };
  },
  scan({ game }, def) {
    game.scan = { radius: def.radius, left: def.time };
    return { ok: true, msg: 'The scanner pings.' };
  },
  restoreStamina({ player }, def) {
    const max = player.s.player.maxStamina;
    player.stamina = Math.min(max, player.stamina + def.amount);
    return { ok: true, msg: 'Stamina restored.' };
  },
  place({ player, world, game }, def) {
    const d = def.distance ?? 2;
    const x = player.pos.x - Math.sin(player.yaw) * d, z = player.pos.z - Math.cos(player.yaw) * d;
    if (world.terrain.heightAt(x, z) < world.settings.world.waterLevel + 0.2) return { ok: false, msg: 'Too wet to place that.' };
    const y = world.groundAt(x, z, player.pos.y + 0.5);
    game.placed.push({ model: def.model, x, z, y, rotY: player.yaw, seed: world.settings.world.seed });
    world.placeModel(def.model, x, z, player.yaw, y);
    return { ok: true, msg: 'Placed.' };
  },
};
