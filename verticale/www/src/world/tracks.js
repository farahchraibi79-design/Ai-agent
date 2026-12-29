/** Ski tracks pressed into the snow. addSegment() is called once per ski per physics frame while in contact. (bootstrap: no-op) */
export class Tracks {
  constructor(ctx) { this.ctx = ctx; }
  async init() {}
  /** a, b: Vector3 previous/current contact; width metres (skidding widens it); depth 0..1; side -1|1 where snow piles up. */
  addSegment(a, b, width, depth, side) {}
  update() {}
  dispose() {}
}
