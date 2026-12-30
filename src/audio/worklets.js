/* AudioWorklet processors. Plain JS because it is loaded by URL into the audio thread. */

/** Period of a monophonic signal in samples, or 0 when there's no clear pitch (YIN). */
function findPeriod(x, n, minP, maxP, diff) {
  const w = n - maxP;
  let run = 0;
  let best = 0;
  diff[0] = 1;
  for (let t = 1; t <= maxP; t++) {
    let d = 0;
    for (let i = 0; i < w; i += 2) { const e = x[i] - x[i + t]; d += e * e; }
    run += d;
    diff[t] = run > 0 ? (d * t) / run : 1;
  }
  for (let t = minP; t < maxP; t++) {
    if (diff[t] < 0.15) {
      while (t + 1 < maxP && diff[t + 1] < diff[t]) t++;
      best = t;
      break;
    }
  }
  if (!best) return 0;
  const a = diff[best - 1], b = diff[best], c = diff[best + 1];
  const den = a - 2 * b + c;
  return best + (den ? (0.5 * (a - c)) / den : 0);
}

/** Two crossfaded read heads over a delay line. Heads jump by whole pitch periods, which keeps voices smooth. */
class Shifter {
  constructor(size) { this.size = size; this.a = 0; }
  read(buf, mask, w, ratio, win) {
    this.a += (1 - ratio) / win;
    this.a -= Math.floor(this.a);
    const b = this.a >= 0.5 ? this.a - 0.5 : this.a + 0.5;
    const g = 0.5 - 0.5 * Math.cos(2 * Math.PI * this.a);
    return tap(buf, mask, w - 2 - this.a * win) * g + tap(buf, mask, w - 2 - b * win) * (1 - g);
  }
}
function tap(buf, mask, pos) {
  const i = Math.floor(pos);
  const f = pos - i;
  return buf[i & mask] * (1 - f) + buf[(i + 1) & mask] * f;
}

class Stoppable extends AudioWorkletProcessor {
  constructor(options) {
    super();
    this.alive = true;
    // Initial values come with construction: an offline render can start before a posted message lands.
    this.p = options.processorOptions ?? null;
    this.port.onmessage = (e) => { if (e.data === "stop") this.alive = false; else this.p = e.data; };
  }
}

class Tuner extends Stoppable {
  constructor(options) {
    super(options);
    // Pitch is analysed on a decimated copy; that keeps many tuned tracks affordable on phones.
    this.dec = 4;
    this.buf = new Float32Array(8192);
    this.mask = 8191;
    this.w = 0;
    const sr = sampleRate / this.dec;
    this.maxP = Math.floor(sr / 70);
    this.minP = Math.floor(sr / 900);
    this.n = this.maxP * 2;
    this.low = new Float32Array(this.n);
    this.scratch = new Float32Array(this.n);
    this.diff = new Float32Array(this.maxP + 2);
    this.lw = 0; this.acc = 0; this.accN = 0; this.since = 0;
    this.period = 0; this.ratio = 1; this.target = 1;
    this.main = new Shifter(); this.voices = [new Shifter(), new Shifter()];
    this.note = null;
  }
  nearest(midi, p) {
    let best = Math.round(midi), dist = 99;
    for (let n = Math.floor(midi) - 2; n <= midi + 3; n++) {
      if (!p.scale.includes((((n - p.key) % 12) + 12) % 12)) continue;
      const d = Math.abs(n - midi) - (n === this.note ? 0.15 : 0); // Prefer the held note, so vibrato doesn't flip notes.
      if (d < dist) { dist = d; best = n; }
    }
    return best;
  }
  step(note, degrees, p) {
    const deg = p.scale.indexOf((((note - p.key) % 12) + 12) % 12);
    const to = deg + degrees;
    return p.scale[to % 7] + 12 * Math.floor(to / 7) - p.scale[deg];
  }
  analyse() {
    for (let i = 0; i < this.n; i++) this.scratch[i] = this.low[(this.lw + i) % this.n];
    let e = 0;
    for (let i = 0; i < this.n; i++) e += this.scratch[i] ** 2;
    const per = e / this.n > 1e-6 ? findPeriod(this.scratch, this.n, this.minP, this.maxP, this.diff) : 0;
    this.period = per * this.dec;
    const p = this.p;
    if (!p.tune) return;
    if (!per) { this.target = 1; this.note = null; return; }
    const midi = 69 + 12 * Math.log2(sampleRate / this.period / 440);
    this.note = this.nearest(midi, p);
    this.target = 2 ** (((this.note - midi) * p.amount) / 12);
  }
  process([input], [out]) {
    const p = this.p;
    const L = input[0], R = input[1] || L;
    if (!L || !p) return this.alive;
    const ol = out[0], or = out[1];
    const glide = p.tune ? (p.speed <= 0 ? 1 : 1 - Math.exp(-1 / ((p.speed / 1000) * sampleRate))) : 1;
    const harm = p.tune && this.note !== null ? [[], [2], [4], [2, 4], [-7]][p.harmony].map((d) => (d === -7 ? -12 : this.step(this.note, d, p))) : [];
    for (let i = 0; i < L.length; i++) {
      const x = (L[i] + R[i]) * 0.5;
      this.buf[this.w & this.mask] = x;
      this.acc += x;
      if (++this.accN === this.dec) {
        this.low[this.lw] = this.acc / this.dec;
        this.lw = (this.lw + 1) % this.n;
        this.acc = 0; this.accN = 0;
      }
      if (++this.since >= 512) { this.since = 0; this.analyse(); }
      if (!p.tune) this.target = 2 ** (p.semi / 12);
      this.ratio += (this.target - this.ratio) * glide;
      const per = this.period || sampleRate / 150;
      const win = per * Math.max(2, Math.round((sampleRate * 0.022) / per));
      let y = this.main.read(this.buf, this.mask, this.w, this.ratio, win);
      if (!p.tune) y = x * (1 - p.mix) + y * p.mix;
      let l = y, r = y;
      for (let h = 0; h < harm.length; h++) {
        const v = this.voices[h].read(this.buf, this.mask, this.w, this.ratio * 2 ** (harm[h] / 12), win) * p.blend;
        l += v * (h ? 0.6 : 1); r += v * (h ? 1 : 0.6);
      }
      ol[i] = l; or[i] = r;
      this.w++;
    }
    return this.alive;
  }
}
registerProcessor("tuner", Tuner);

class Gate extends Stoppable {
  constructor(options) { super(options); this.env = 0; this.g = 0; this.hold = 0; }
  process([input], [out]) {
    const p = this.p;
    const L = input[0], R = input[1] || L;
    if (!L || !p) return this.alive;
    const open = 10 ** (p.threshold / 20);
    const rel = 1 - Math.exp(-1 / ((p.release / 1000) * sampleRate));
    for (let i = 0; i < L.length; i++) {
      const a = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      this.env = a > this.env ? a : this.env * 0.9995;
      if (this.env > open) this.hold = sampleRate * 0.05;
      else if (this.env < open * 0.7 && this.hold > 0) this.hold--;
      this.g += ((this.hold > 0 ? 1 : 0) - this.g) * (this.hold > 0 ? 0.02 : rel);
      out[0][i] = L[i] * this.g; out[1][i] = R[i] * this.g;
    }
    return this.alive;
  }
}
registerProcessor("gate", Gate);

/** Look-ahead brickwall limiter at -1 dB. Exports can't clip. */
class Limiter extends Stoppable {
  constructor(options) {
    super(options);
    this.n = Math.round(sampleRate * 0.004);
    this.d = [new Float32Array(this.n), new Float32Array(this.n)];
    this.i = 0; this.g = 1; this.need = new Float32Array(this.n).fill(1);
  }
  process([input], [out]) {
    const L = input[0], R = input[1] || L;
    if (!L) return this.alive;
    const ceil = 0.891, rel = 1 - Math.exp(-1 / (0.08 * sampleRate));
    for (let i = 0; i < L.length; i++) {
      const pk = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      this.need[this.i] = pk > ceil ? ceil / pk : 1;
      const next = (this.i + 1) % this.n;
      let min = 1;
      for (let k = 0; k < this.n; k++) if (this.need[k] < min) min = this.need[k];
      this.g = min < this.g ? this.g + (min - this.g) * (6 / this.n) : this.g + (min - this.g) * rel;
      const dl = this.d[0][next], dr = this.d[1][next];
      const g = Math.min(this.g, this.need[next]);
      out[0][i] = dl * g; if (out[1]) out[1][i] = dr * g;
      this.d[0][this.i] = L[i]; this.d[1][this.i] = R[i];
      this.i = next;
    }
    return this.alive;
  }
}
registerProcessor("limiter", Limiter);

/** Streams raw input to the main thread in ~0.1 s blocks, stamped with the frame each block began on. */
class Recorder extends Stoppable {
  constructor(options) { super(options); this.size = 4096; this.reset(); }
  reset() { this.b = [new Float32Array(this.size), new Float32Array(this.size)]; this.i = 0; this.at = currentFrame; }
  process([input]) {
    if (!this.alive) {
      if (this.i) this.port.postMessage({ at: this.at, ch: this.b.map((c) => c.slice(0, this.i)) });
      this.port.postMessage("done");
      return false;
    }
    const L = input[0];
    if (!L) return true;
    if (!this.i) this.at = currentFrame;
    this.b[0].set(L, this.i); this.b[1].set(input[1] || L, this.i);
    this.i += L.length;
    if (this.i >= this.size) {
      this.port.postMessage({ at: this.at, ch: this.b }, this.b.map((c) => c.buffer));
      this.reset();
    }
    return true;
  }
}
registerProcessor("recorder", Recorder);

class Crush extends Stoppable {
  constructor(options) { super(options); this.held = [0, 0]; this.n = 0; }
  process([input], [out]) {
    const p = this.p, L = input[0];
    if (!L || !p) return this.alive;
    const R = input[1] || L, q = 2 ** (p.bits - 1), mix = p.mix / 100;
    for (let i = 0; i < L.length; i++) {
      if (this.n++ % Math.round(p.rate) === 0) { this.held[0] = Math.round(L[i] * q) / q; this.held[1] = Math.round(R[i] * q) / q; }
      out[0][i] = L[i] * (1 - mix) + this.held[0] * mix; out[1][i] = R[i] * (1 - mix) + this.held[1] * mix;
    }
    return this.alive;
  }
}
registerProcessor("crush", Crush);

/** Splits off the top and turns only that down while it's loud. */
class DeEss extends Stoppable {
  constructor(options) { super(options); this.lp = [0, 0]; this.env = 0; this.g = 1; }
  process([input], [out]) {
    const p = this.p, L = input[0];
    if (!L || !p) return this.alive;
    const R = input[1] || L, a = 1 - Math.exp((-2 * Math.PI * p.freq) / sampleRate), th = 10 ** (p.threshold / 20), up = 1 - Math.exp(-1 / (0.001 * sampleRate)), down = 1 - Math.exp(-1 / (0.05 * sampleRate));
    for (let i = 0; i < L.length; i++) {
      this.lp[0] += (L[i] - this.lp[0]) * a; this.lp[1] += (R[i] - this.lp[1]) * a;
      const hl = L[i] - this.lp[0], hr = R[i] - this.lp[1], x = Math.max(Math.abs(hl), Math.abs(hr));
      this.env += (x - this.env) * (x > this.env ? up : down);
      this.g = this.env > th ? (th / this.env) ** (p.amount / 100) : 1;
      out[0][i] = this.lp[0] + hl * this.g; out[1][i] = this.lp[1] + hr * this.g;
    }
    return this.alive;
  }
}
registerProcessor("deess", DeEss);

/** Compares a fast and a slow view of the level to tell hits from what rings after them. */
class Punch extends Stoppable {
  constructor(options) { super(options); this.fast = 0; this.slow = 0; this.tail = 0; }
  process([input], [out]) {
    const p = this.p, L = input[0];
    if (!L || !p) return this.alive;
    const R = input[1] || L, c = (ms) => 1 - Math.exp(-1 / ((ms / 1000) * sampleRate)), f = c(1), s = c(25), fall = c(30), long = c(300);
    for (let i = 0; i < L.length; i++) {
      const x = Math.max(Math.abs(L[i]), Math.abs(R[i]));
      this.fast += (x - this.fast) * (x > this.fast ? f : fall);
      this.slow += (x - this.slow) * (x > this.slow ? s : fall);
      this.tail += (x - this.tail) * (x > this.tail ? f : long);
      const hit = Math.min(1, Math.max(0, (this.fast - this.slow) / (this.fast + 1e-5))), ring = Math.min(1, Math.max(0, (this.tail - this.fast) / (this.tail + 1e-5)));
      const g = 10 ** ((hit * p.attack * 0.12 + ring * p.sustain * 0.12) / 20);
      out[0][i] = L[i] * g; out[1][i] = R[i] * g;
    }
    return this.alive;
  }
}
registerProcessor("punch", Punch);

/** Turns the first input down whenever the second one plays. */
class Duck extends Stoppable {
  constructor(options) { super(options); this.env = 0; this.g = 1; }
  process([input, key], [out]) {
    const p = this.p, L = input[0];
    if (!L || !p) return this.alive;
    const R = input[1] || L, kl = key[0], kr = key[1] || kl, down = 1 - Math.exp(-1 / (0.003 * sampleRate)), up = 1 - Math.exp(-3 / ((p.release / 1000) * sampleRate)), fall = 1 - Math.exp(-1 / (0.02 * sampleRate));
    for (let i = 0; i < L.length; i++) {
      const k = kl ? Math.max(Math.abs(kl[i]), Math.abs(kr[i])) : 0;
      this.env += k > this.env ? k - this.env : (k - this.env) * fall;
      const want = 1 - p.amount * Math.min(1, this.env / 0.15);
      this.g += (want - this.g) * (want < this.g ? down : up);
      out[0][i] = L[i] * this.g; out[1][i] = R[i] * this.g;
    }
    return this.alive;
  }
}
registerProcessor("duck", Duck);

/** Loudness the way streaming services measure it (ITU-R BS.1770), sent as the energy of each 0.1 s. */
class Loudness extends Stoppable {
  constructor(options) {
    super(options);
    const shelf = (() => { const f = 1681.974450955533, G = 3.999843853973347, Q = 0.7071752369554196, K = Math.tan((Math.PI * f) / sampleRate), Vh = 10 ** (G / 20), Vb = Vh ** 0.4996667741545416, a0 = 1 + K / Q + K * K; return [(Vh + (Vb * K) / Q + K * K) / a0, (2 * (K * K - Vh)) / a0, (Vh - (Vb * K) / Q + K * K) / a0, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0]; })();
    const high = (() => { const f = 38.13547087602444, Q = 0.5003270373238773, K = Math.tan((Math.PI * f) / sampleRate), a0 = 1 + K / Q + K * K; return [1, -2, 1, (2 * (K * K - 1)) / a0, (1 - K / Q + K * K) / a0]; })();
    this.f = [shelf, high]; this.z = [0, 1].map(() => [[0, 0], [0, 0]]);
    this.sum = 0; this.peak = 0; this.n = 0; this.lr = 0; this.ll = 0; this.rr = 0; this.every = Math.round(sampleRate / 10);
  }
  process([input]) {
    const L = input[0];
    if (!L) return this.alive;
    const R = input[1] || L;
    for (let i = 0; i < L.length; i++) {
      for (let c = 0; c < 2; c++) {
        let x = c ? R[i] : L[i];
        for (let k = 0; k < 2; k++) { const [b0, b1, b2, a1, a2] = this.f[k], z = this.z[c][k], y = b0 * x + z[0]; z[0] = b1 * x - a1 * y + z[1]; z[1] = b2 * x - a2 * y; x = y; }
        this.sum += x * x;
      }
      this.lr += L[i] * R[i]; this.ll += L[i] ** 2; this.rr += R[i] ** 2;
      this.peak = Math.max(this.peak, Math.abs(L[i]), Math.abs(R[i]));
      if (++this.n === this.every) {
        this.port.postMessage({ e: this.sum / this.n, peak: this.peak, corr: this.ll && this.rr ? this.lr / Math.sqrt(this.ll * this.rr) : 1 });
        this.sum = this.peak = this.n = this.lr = this.ll = this.rr = 0;
      }
    }
    return this.alive;
  }
}
registerProcessor("loudness", Loudness);
