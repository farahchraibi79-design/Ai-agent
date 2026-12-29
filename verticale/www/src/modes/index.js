/** Game modes registry. Each mode: enter(), fixedUpdate(dt, state), update(dt), exit(), hud() -> plain object for the UI. (bootstrap) */
class RaceMode {
  constructor(game, course) { this.game = game; this.course = course; this.time = 0; this.next = 0; this.done = false; }
  enter() { const [x, z, h] = this.course.start; this.game.ctx.props.setCourse(this.course); this.game.physics.reset(x, z, h, 2); }
  fixedUpdate(dt, s) { if (this.done) return; this.time += dt; const [x, z] = this.course.finish; if (Math.hypot(s.pos.x - x, s.pos.z - z) < 25) { this.done = true; this.game.ctx.bus.emit('run:end', { time: this.time }); } }
  update() {} exit() { this.game.ctx.props.setCourse(null); }
  hud() { return { time: this.time }; }
}
export function createMode(game, { course }) { return new RaceMode(game, game.ctx.map.json.courses.find((c) => c.id === course) ?? game.ctx.map.json.courses[0]); }
