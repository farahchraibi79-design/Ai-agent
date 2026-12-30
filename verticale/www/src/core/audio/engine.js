/**
 * WebAudio plumbing: buses, master chain, baked buffers, looping layers, one-shots and a light listener model.
 * Works on any BaseAudioContext, so tools/audio/render.mjs can run the very same code offline.
 *
 *   world (skis, wind, places) -> worldTone (low-pass) -> worldGain --\
 *   ui (clicks, beeps, rewards) ---------------------------------------+-> sfx (volume) --\
 *   echo (send) -> valley convolver -> world                                               +-> glue compressor -> limiter -> soft clip -> out
 *   music -> musicTone (low-pass) -> musicDuck -> musicGain (volume) ---------------------/
 */
const clamp = (x, a, b) => (x < a ? a : x > b ? b : x);
export const BASE = new URL('../../../assets/audio/', import.meta.url).href;

/** AudioParam that is only written when the value really moves: keeps the automation lists short. */
export class Fader {
  constructor(param, value, eps = 0.012) { this.p = param; this.v = value; this.eps = eps; param.value = value; }
  to(v, now, tau = 0.06) { const d = Math.abs(v - this.v); if (d === 0 || (d < this.eps * Math.max(Math.abs(this.v), 0.05) && v !== 0)) return; this.v = v; this.p.setTargetAtTime(v, now, tau); }
}

/** Fetches now, decodes later. */
export function prefetch(names, bytes) {
  for (const n of names) if (!bytes.has(n)) bytes.set(n, fetch(`${BASE}${n}.mp3`).then((r) => { if (!r.ok) throw new Error(`${n} ${r.status}`); return r.arrayBuffer(); }).catch((e) => { bytes.delete(n); console.warn('audio', e.message); return null; }));
}

export class Engine {
  constructor(ac, bytes = new Map()) {
    this.ac = ac; this.bytes = bytes; this.buffers = new Map(); this.info = null; this.infoReady = new Promise((ok) => { this.setInfo = (i) => { this.info = i; ok(i); }; }); this.tasks = []; this.voices = 0; this.last = new Map(); const g = (v = 1) => { const n = ac.createGain(); n.gain.value = v; return n; }, lp = (f) => { const n = ac.createBiquadFilter(); n.type = 'lowpass'; n.frequency.value = f; n.Q.value = 0.4; return n; };
    this.world = g(); this.ui = g(); this.echo = g(0.9); this.music = g();
    const worldTone = lp(20000), worldGain = g(), sfx = g(), musicTone = lp(20000), duck = g(), musicGain = g(), sum = g();
    this.world.connect(worldTone).connect(worldGain).connect(sfx).connect(sum); this.ui.connect(sfx); this.music.connect(musicTone).connect(duck).connect(musicGain).connect(sum);
    const valley = ac.createConvolver(); valley.normalize = false; valley.buffer = this.#valley(); this.echo.connect(valley).connect(worldTone);
    const glue = ac.createDynamicsCompressor(); glue.threshold.value = -17; glue.knee.value = 12; glue.ratio.value = 2; glue.attack.value = 0.008; glue.release.value = 0.22;
    const limit = ac.createDynamicsCompressor(); limit.threshold.value = -4; limit.knee.value = 0; limit.ratio.value = 20; limit.attack.value = 0.001; limit.release.value = 0.09;
    const trim = g(0.64), clip = ac.createWaveShaper(), curve = new Float32Array(1025); for (let i = 0; i <= 1024; i++) { const x = i / 512 - 1, a = Math.abs(x); curve[i] = a < 0.8 ? x : Math.sign(x) * (0.8 + 0.18 * Math.tanh((a - 0.8) / 0.18)); } clip.curve = curve;
    sum.connect(glue).connect(trim).connect(limit).connect(clip).connect(ac.destination); this.out = clip;
    this.f = { worldTone: new Fader(worldTone.frequency, 20000, 0.03), world: new Fader(worldGain.gain, 1), sfx: new Fader(sfx.gain, 1), musicTone: new Fader(musicTone.frequency, 20000, 0.03), duck: new Fader(duck.gain, 1), music: new Fader(musicGain.gain, 1) };
  }
  get now() { return this.ac.currentTime; }
  /** Runs fn after `seconds` of audio time; tick() is called at every update. */
  after(seconds, fn) { const k = { t: this.now + seconds, fn }; this.tasks.push(k); return k; }
  cancel(k) { const i = this.tasks.indexOf(k); if (i >= 0) this.tasks.splice(i, 1); }
  tick() { const t = this.now; for (let i = this.tasks.length - 1; i >= 0; i--) if (this.tasks[i].t <= t) { const { fn } = this.tasks[i]; this.tasks.splice(i, 1); fn(); } }

  /** What a horn or a gate brings back from the other side of the valley: sparse, dark, late reflections. */
  #valley() {
    const { ac } = this, sr = ac.sampleRate, n = Math.floor(sr * 1.7), b = ac.createBuffer(2, n, sr); let seed = 9; const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647 * 2 - 1;
    for (let c = 0; c < 2; c++) {
      const d = b.getChannelData(c); let low = 0; for (let i = 0; i < n; i++) { const t = i / sr, k = 0.06 + 0.10 * Math.exp(-t * 3); low += (r() - low) * k; d[i] = t < 0.07 ? 0 : low * 0.055 * Math.exp(-t * 3.4) * (1 + 0.8 * Math.sin(t * 9 + c)); }
      for (const [t, a] of c ? [[0.29, 0.10], [0.61, 0.07], [1.02, 0.035]] : [[0.23, 0.11], [0.52, 0.07], [0.9, 0.04]]) for (let i = 0, s = Math.floor(t * sr); i < 180 && s + i < n; i++) d[s + i] += a * Math.sin((i / 180) * Math.PI) ** 2 * 0.06;
    }
    return b;
  }

  // ---- buffers ----
  /** Compressed bytes are kept, so music can be dropped from memory and decoded again. */
  prefetch(names) { prefetch(names, this.bytes); }
  async load(name, rate = 0) {
    if (this.buffers.has(name)) return this.buffers.get(name); this.prefetch([name]); const job = (async () => {
      const raw = await this.bytes.get(name); if (!raw) return null; const copy = raw.slice(0); let dec = this.ac; // half-band decoding halves the memory of sounds without treble
      if (rate && rate < this.ac.sampleRate) try { dec = new (globalThis.OfflineAudioContext ?? globalThis.webkitOfflineAudioContext)(1, 1, rate); } catch { dec = this.ac; }
      try { return await new Promise((ok, no) => { const p = dec.decodeAudioData(copy, ok, no); p?.then?.(ok, no); }); } catch { try { return await this.ac.decodeAudioData(raw.slice(0)); } catch (e) { console.warn('audio', name, e?.message); return null; } }
    })(); this.buffers.set(name, job); const b = await job; if (this.buffers.get(name) === job) { if (b) this.buffers.set(name, b); else this.buffers.delete(name); } return b;
  }
  ready(name) { const b = this.buffers.get(name); return b && !b.then ? b : null; }
  drop(name) { this.buffers.delete(name); }

  /** The codec shifts everything by a few milliseconds, differently on every platform: a marker at the start of the sprite tells by how much. */
  async loadShots() {
    const b = await this.load('shots', 32000); if (!b) return; const d = b.getChannelData(0), n = Math.floor(b.sampleRate * 0.16); let k = 0; for (let i = 0; i < n; i++) if (d[i] > d[k]) k = i;
    this.shift = clamp(k / b.sampleRate - this.info.click, 0, 0.1);
  }

  // ---- one-shots ----
  /** Plays a slice of the sprite. bus: node; o: { gain, rate, pan, delay, cut, echo } */
  shot(name, bus, { gain = 1, rate = 1, pan = 0, delay = 0, cut = 0, echo = 0 } = {}) {
    const b = this.ready('shots'), s = this.info?.shots[name]; if (!b || !s || this.voices > 26 || gain < 0.003) return null; const { ac } = this, t = ac.currentTime + delay, src = ac.createBufferSource(), g = ac.createGain(); let n = src;
    src.buffer = b; src.playbackRate.value = rate; g.gain.value = gain; if (cut) { const f = ac.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = cut; f.Q.value = 0.3; n = n.connect(f); }
    n = n.connect(g); if (pan && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = clamp(pan, -1, 1); n = n.connect(p); } n.connect(bus); if (echo) { const e = ac.createGain(); e.gain.value = echo; n.connect(e).connect(this.echo); }
    this.voices++; src.onended = () => { this.voices--; n.disconnect(); }; src.start(t, s[0] + this.shift, s[1] + 0.02); return src;
  }
  /** One of `count` variants, never the same twice in a row. */
  variant(stem, count) { let i = Math.floor(Math.random() * count); if (count > 1 && i === this.last.get(stem)) i = (i + 1) % count; this.last.set(stem, i); return stem + i; }
}

/**
 * A continuous layer: two decorrelated copies of a seamless loop, spread in stereo, slightly detuned so that they never line up again.
 * Sources exist only while the layer can be heard.
 */
export class Layer {
  constructor(eng, name, bus, { spread = 0.7, copies = 2, rate = 32000, type = 'lowpass', q = 0.35 } = {}) {
    Object.assign(this, { eng, name, spread, copies, rate }); const { ac } = eng; this.src = []; this.quiet = 0; this.gainNode = ac.createGain(); this.tone = ac.createBiquadFilter(); this.tone.type = type; this.tone.Q.value = q;
    this.tone.connect(this.gainNode); this.out = this.gainNode; if (ac.createStereoPanner) { this.panNode = ac.createStereoPanner(); this.gainNode.connect(this.panNode); this.out = this.panNode; this.pan = new Fader(this.panNode.pan, 0, 0.05); } this.out.connect(bus);
    this.gain = new Fader(this.gainNode.gain, 0); this.cut = new Fader(this.tone.frequency, 12000, 0.03); this.speed = 1; this.level = 0;
  }
  load() { return this.eng.load(this.name, this.rate); }
  #start(now) {
    const { eng, eng: { ac, info } } = this, b = eng.ready(this.name), L = info?.loops[this.name]?.length; if (!b || !L) return false; const s0 = info.loopStart, detune = this.copies > 1 ? [0.983, 1.021] : [1];
    for (let i = 0; i < this.copies; i++) {
      const s = ac.createBufferSource(); s.buffer = b; s.loop = true; s.loopStart = s0; s.loopEnd = s0 + L; s.playbackRate.value = this.speed * detune[i]; let n = s;
      if (this.copies > 1 && ac.createStereoPanner) { const p = ac.createStereoPanner(); p.pan.value = (i ? 1 : -1) * this.spread; n = n.connect(p); } n.connect(this.tone); s.start(now, s0 + Math.random() * L); this.src.push({ s, k: detune[i], end: n });
    }
    return true;
  }
  stop() { for (const { s, end } of this.src) { try { s.stop(); } catch { /* not started */ } end.disconnect(); } this.src.length = 0; }
  /** gain 0..~1.5, rate = playback speed, cut = low-pass frequency, pan -1..1 */
  set(gain, rate = 1, cut = 0, now = this.eng.now, tau = 0.07, pan = 0) {
    this.level = gain; const on = gain > 0.0025;
    if (on) { this.quiet = 0; if (!this.src.length && !this.#start(now)) return; } else if (!this.src.length) return; else if (this.gain.v === 0 && (this.quiet += 1) > 90) { this.stop(); return; }
    this.gain.to(on ? gain : 0, now, tau); if (cut) this.cut.to(clamp(cut, 60, 15500), now, tau * 1.3); if (this.pan) this.pan.to(clamp(pan, -1, 1), now, 0.08);
    if (Math.abs(rate - this.speed) > 0.012) { this.speed = rate; for (const { s, k } of this.src) s.playbackRate.setTargetAtTime(rate * k, now, tau * 1.6); }
  }
}

/** Direction and distance of a place as heard from the camera. */
export function hear(camera, x, y, z, out) {
  const e = camera.matrixWorld.elements, dx = x - e[12], dy = y - e[13], dz = z - e[14], d = Math.sqrt(dx * dx + dy * dy + dz * dz), k = 1 / Math.max(d, 1e-3), right = (dx * e[0] + dy * e[1] + dz * e[2]) * k, front = -(dx * e[8] + dy * e[9] + dz * e[10]) * k;
  out.d = d; out.pan = right * Math.min(1, d / 6) * 0.9; out.shade = front < 0 ? 1 + 0.35 * front : 1; out.cut = 14000 * Math.exp(-d / 260) * out.shade + 500; return out;   // air, snow and the helmet eat the treble
}
