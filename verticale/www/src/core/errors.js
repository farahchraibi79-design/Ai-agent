/**
 * Why a mountain did not load. Game.loadWorld() (and startRun(), attract() when they load one) rejects with this and nothing else:
 *   kind 'network'  a file did not arrive (after two more tries)      'worker'   a worker did not start or died
 *        'stalled'  nothing has moved for a minute                    'aborted'  cancelLoad() was called: say nothing
 *        'internal' a fault of the game, see `cause`
 */
export class LoadError extends Error {
  constructor(kind, message = kind, cause = null) { super(message); this.name = 'LoadError'; this.kind = kind; if (cause) this.cause = cause; }
  static of(e) { return e instanceof LoadError ? e : new LoadError(e?.kind ?? 'internal', String(e?.message ?? e), e); }
}
