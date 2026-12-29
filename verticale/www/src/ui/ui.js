/** All 2D interface. (bootstrap: speed read-out, auto start) */
export class UI {
  constructor(game, root) { this.game = game; this.root = root; this.hud = document.createElement('div'); this.hud.style.cssText = 'position:absolute;right:20px;bottom:16px;font-size:34px;font-weight:700'; root.append(this.hud); }
  async boot() { await this.game.loadWorld('chamonix', { time: 'afternoon', weather: 'clear' }); this.game.startRun({ mode: 'race' }); }
  update(dt) { const s = this.game.physics?.state; if (s) this.hud.textContent = `${Math.round(s.speed * 3.6)} km/h`; }
}
