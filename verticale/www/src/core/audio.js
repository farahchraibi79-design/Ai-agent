/** Procedural sound. (bootstrap: silent) */
export class Audio {
  constructor(ctx) { this.ctx = ctx; }
  /** Must be called from a user gesture on iOS. */
  async unlock() {}
  play(name, opt) {}
  setScene(name) {}      // 'menu' | 'run' | 'results' | 'silent'
  update(dt, state) {}
}
