/** Minimal synchronous event bus. Event names and payloads are listed in docs/ARCHITECTURE.md. */
export class Bus {
  #map = new Map();
  on(type, fn) { (this.#map.get(type) ?? this.#map.set(type, new Set()).get(type)).add(fn); return () => this.off(type, fn); }
  off(type, fn) { this.#map.get(type)?.delete(fn); }
  emit(type, payload) { for (const fn of [...(this.#map.get(type) ?? [])]) fn(payload); }
}
