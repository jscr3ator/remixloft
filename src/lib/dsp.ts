import type { Note } from "../audio/model.ts";

export function peaksOf(data: Float32Array, buckets: number, from = 0, to = data.length) {
  const out = new Array<number>(buckets).fill(0);
  const step = (to - from) / buckets;
  for (let b = 0; b < buckets; b++) {
    let m = 0;
    const end = Math.min(to, Math.floor(from + (b + 1) * step) + 1);
    const start = Math.floor(from + b * step);
    const stride = Math.max(1, Math.floor((end - start) / 200));
    for (let i = start; i < end; i += stride) { const a = Math.abs(data[i]); if (a > m) m = a; }
    out[b] = m;
  }
  return out;
}

/** Loudness over time for drawing. Peaks of a mastered track are all near the limit, which would draw as a solid bar. */
export function shapeOf(data: Float32Array, buckets: number) {
  const n = data.length / buckets;
  const rms = Array.from({ length: buckets }, (_, b) => { let e = 0, c = 0; for (let i = Math.floor(b * n); i < (b + 1) * n && i < data.length; i += 4, c++) e += data[i] ** 2; return Math.sqrt(e / Math.max(1, c)); });
  const top = Math.max(...rms, 1e-6);
  return rms.map((v) => Math.round((v / top) ** 1.6 * 100) / 100);
}
export const rmsDb = (chs: Float32Array[]) => {
  // Ignores near-silence, so a sparse part isn't judged quiet just because it has rests.
  let sum = 0, n = 0;
  const block = 4096;
  for (const c of chs) for (let i = 0; i + block <= c.length; i += block) {
    let s = 0;
    for (let k = i; k < i + block; k++) s += c[k] * c[k];
    if (s / block > 1e-5) { sum += s; n += block; }
  }
  return n ? 10 * Math.log10(sum / n) : -Infinity;
};

/** Monophonic pitch in Hz (YIN), or 0 when there is none. */
export function detectPitch(x: Float32Array, sr: number, min = 60, max = 1200) {
  const maxP = Math.min(Math.floor(sr / min), Math.floor(x.length / 2) - 1);
  const minP = Math.floor(sr / max);
  let e = 0;
  for (const v of x) e += v * v;
  if (e / x.length < 1e-5) return 0;
  const w = x.length - maxP;
  const d = new Float32Array(maxP + 2);
  d[0] = 1;
  let run = 0;
  for (let t = 1; t <= maxP; t++) {
    let s = 0;
    for (let i = 0; i < w; i++) { const q = x[i] - x[i + t]; s += q * q; }
    run += s;
    d[t] = run ? (s * t) / run : 1;
  }
  for (let t = minP; t < maxP; t++) {
    if (d[t] >= 0.15) continue;
    while (t + 1 < maxP && d[t + 1] < d[t]) t++;
    const den = d[t - 1] - 2 * d[t] + d[t + 1];
    return sr / (t + (den ? (0.5 * (d[t - 1] - d[t + 1])) / den : 0));
  }
  return 0;
}

/** Turns a single-voice recording into notes. */
export function audioToNotes(input: Float32Array, sr: number, bpm: number): Note[] {
  const dec = Math.max(1, Math.floor(sr / 11025));
  const n = Math.floor(input.length / dec);
  const x = new Float32Array(n);
  for (let i = 0; i < n; i++) { let s = 0; for (let k = 0; k < dec; k++) s += input[i * dec + k]; x[i] = s / dec; }
  const r = sr / dec, size = 512, hop = 128;
  const toBeat = (frame: number) => ((frame * hop) / r) * (bpm / 60);
  const notes: Note[] = [];
  let cur: { p: number; from: number; peak: number; miss: number } | null = null;
  const close = (f: number) => {
    if (cur && f - cur.from >= 5) notes.push({ p: cur.p, s: toBeat(cur.from), l: toBeat(f - cur.from), v: Math.min(1, 0.35 + cur.peak) });
    cur = null;
  };
  const total = Math.floor((n - size) / hop);
  for (let f = 0; f < total; f++) {
    const win = x.subarray(f * hop, f * hop + size);
    const hz = detectPitch(win, r, 65, 1100);
    let pk = 0;
    for (const v of win) pk = Math.max(pk, Math.abs(v));
    const midi = hz ? 69 + 12 * Math.log2(hz / 440) : 0;
    const c = cur as { p: number; from: number; peak: number; miss: number } | null;
    if (c && hz && Math.abs(midi - c.p) < 0.65) { c.peak = Math.max(c.peak, pk); c.miss = 0; }
    else if (c && ++c.miss < 3) continue;
    else { close(f); if (hz) cur = { p: Math.round(midi), from: f, peak: pk, miss: 0 }; }
  }
  close(total);
  return notes;
}

/** Changes length without changing pitch (WSOLA). ratio 2 = twice as long. */
export const stretch = (chs: Float32Array[], ratio: number, sr: number) => warp(chs, Math.floor(chs[0].length * ratio), (o) => o / ratio, sr);
/** The same, but following any path: `source` says which input sample belongs at each output sample. */
export function warp(chs: Float32Array[], len: number, source: (o: number) => number, sr: number): Float32Array[] {
  const win = Math.round(sr * 0.05) & ~1, half = win / 2, seek = Math.round(sr * 0.012);
  const out = chs.map(() => new Float32Array(len + win));
  const hann = Float32Array.from({ length: win }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / win));
  const ref = chs[0];
  let prev = 0;
  for (let o = 0; o < len; o += half) {
    const ideal = Math.floor(source(o));
    let best = ideal;
    if (o > 0) {
      const want = prev + half;
      let top = -Infinity;
      for (let s = -seek; s <= seek; s += 4) {
        const a = ideal + s;
        if (a < 0 || a + half >= ref.length || want + half >= ref.length) continue;
        let c = 0;
        for (let i = 0; i < half; i += 8) c += ref[a + i] * ref[want + i];
        if (c > top) { top = c; best = a; }
      }
    }
    for (let c = 0; c < chs.length; c++) for (let i = 0; i < win; i++) {
      const v = chs[c][best + i];
      if (v !== undefined) out[c][o + i] += v * (o === 0 && i < half ? 1 : hann[i]);
    }
    prev = best;
  }
  return out.map((c) => c.subarray(0, len));
}

export function resample(chs: Float32Array[], ratio: number): Float32Array[] {
  return chs.map((c) => {
    const n = Math.floor(c.length / ratio);
    const o = new Float32Array(n);
    for (let i = 0; i < n; i++) { const p = i * ratio, k = Math.floor(p), f = p - k; o[i] = c[k] * (1 - f) + (c[k + 1] ?? 0) * f; }
    return o;
  });
}
export const pitchShift = (chs: Float32Array[], semis: number, sr: number) => {
  const r = 2 ** (semis / 12);
  return resample(stretch(chs, r, sr), r);
};

function fft(re: Float32Array, im: Float32Array, inverse = false) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inverse ? 2 : -2) * Math.PI) / len;
    const wr = Math.cos(ang), wi = Math.sin(ang), h = len / 2;
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = i; k < i + h; k++) {
        const xr = re[k + h] * cr - im[k + h] * ci, xi = re[k + h] * ci + im[k + h] * cr;
        re[k + h] = re[k] - xr; im[k + h] = im[k] - xi;
        re[k] += xr; im[k] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
  if (inverse) for (let i = 0; i < n; i++) { re[i] /= n; im[i] /= n; }
}

/** Runs `f` over overlapping spectra and rebuilds the signal. */
function spectral(chs: Float32Array[], f: (re: Float32Array[], im: Float32Array[], frame: number) => void) {
  const N = 2048, hop = 512;
  const win = Float32Array.from({ length: N }, (_, i) => Math.sin((Math.PI * (i + 0.5)) / N));
  const out = chs.map((c) => new Float32Array(c.length));
  const re = chs.map(() => new Float32Array(N)), im = chs.map(() => new Float32Array(N));
  for (let o = -N + hop, frame = 0; o < chs[0].length; o += hop, frame++) {
    chs.forEach((c, k) => { for (let i = 0; i < N; i++) { re[k][i] = (c[o + i] ?? 0) * win[i]; im[k][i] = 0; } fft(re[k], im[k]); });
    f(re, im, frame);
    chs.forEach((_, k) => { fft(re[k], im[k], true); for (let i = 0; i < N; i++) if (o + i >= 0 && o + i < out[k].length) out[k][o + i] += re[k][i] * win[i] * 0.5; });
  }
  return out;
}
const HALF = 1025;
const eachBin = (g: (k: number) => number, re: Float32Array, im: Float32Array) => {
  for (let k = 0; k < HALF; k++) { const v = g(k); re[k] *= v; im[k] *= v; if (k && k < 1024) { re[2048 - k] *= v; im[2048 - k] *= v; } }
};

/** Learns the noise from the quietest tenth of the recording, then subtracts it. */
export function denoise(chs: Float32Array[], strength = 1): Float32Array[] {
  const mags: Float32Array[] = [];
  spectral([chs[0]], (re, im) => {
    const m = new Float32Array(HALF);
    let e = 0;
    for (let k = 0; k < HALF; k++) { m[k] = Math.hypot(re[0][k], im[0][k]); e += m[k]; }
    if (e > 1e-4) mags.push(m);
  });
  if (mags.length < 10) return chs;
  const energy = mags.map((m, i) => [m.reduce((a, b) => a + b, 0), i] as const).sort((a, b) => a[0] - b[0]);
  const quiet = energy.slice(0, Math.max(4, Math.floor(mags.length * 0.1)));
  const floor = new Float32Array(HALF);
  for (const [, i] of quiet) for (let k = 0; k < HALF; k++) floor[k] += mags[i][k] / quiet.length;
  const prev = chs.map(() => new Float32Array(HALF).fill(1));
  return spectral(chs, (re, im) => {
    for (let c = 0; c < re.length; c++) eachBin((k) => {
      const m = Math.hypot(re[c][k], im[c][k]);
      const g = Math.max(0.06, 1 - (2.2 * strength * floor[k]) / (m + 1e-9));
      return (prev[c][k] = g > prev[c][k] ? g * 0.7 + prev[c][k] * 0.3 : g * 0.25 + prev[c][k] * 0.75);
    }, re[c], im[c]);
  });
}

/** Splits a stereo mix into what sits in the centre (usually lead vocal, kick, bass) and everything else. */
export function splitCentre(L: Float32Array, R: Float32Array, sr: number) {
  const centre = spectral([L, R], (re, im) => {
    const g = new Float32Array(HALF);
    for (let k = 0; k < HALF; k++) {
      const hz = (k * sr) / 2048;
      const dot = re[0][k] * re[1][k] + im[0][k] * im[1][k];
      const e = re[0][k] ** 2 + im[0][k] ** 2 + re[1][k] ** 2 + im[1][k] ** 2;
      const same = e > 0 ? Math.max(0, (2 * dot) / e) : 0;
      g[k] = hz < 130 || hz > 14000 ? 0 : same ** 4; // Leave the bass and kick in the backing.
    }
    for (let k = 0; k < HALF; k++) {
      const mr = (re[0][k] + re[1][k]) / 2, mi = (im[0][k] + im[1][k]) / 2;
      re[0][k] = re[1][k] = mr; im[0][k] = im[1][k] = mi;
      if (k && k < 1024) { re[0][2048 - k] = re[1][2048 - k] = mr; im[0][2048 - k] = im[1][2048 - k] = -mi; }
    }
    eachBin((k) => g[k], re[0], im[0]);
    eachBin((k) => g[k], re[1], im[1]);
  });
  return { centre, sides: [L.map((v, i) => v - centre[0][i]), R.map((v, i) => v - centre[1][i])] };
}

/** Tempo from how evenly notes start, 70–180 BPM. NaN when there's no steady beat, or under two bars of it. */
export function detectTempo(x: Float32Array, sr: number) {
  const hop = Math.round(sr / 200), n = Math.min(Math.floor(x.length / hop), 200 * 90), raw = new Float32Array(n);
  // Differences between samples bring out attacks over steady low notes, and averaging four steps hides the wobble inside a held one.
  for (let i = 0; i < n; i++) { let s = 0; for (let k = Math.max(1, i * hop); k < (i + 1) * hop; k++) s += (x[k] - x[k - 1]) ** 2 + 0.02 * x[k] * x[k]; raw[i] = s / hop; }
  const env = raw.map((v, i) => Math.sqrt((v + (raw[i - 1] ?? v) + (raw[i - 2] ?? v) + (raw[i - 3] ?? v)) / 4)), peak = env.reduce((a, b) => Math.max(a, b), 0);
  if (peak < 1e-4) return NaN;
  const level = env.map((v) => Math.log(0.02 + v / peak)), rise = level.map((v, i) => Math.max(0, v - (level[i - 4] ?? v) - 0.3));
  const on = rise.map((v, i) => ((rise[i - 2] ?? 0) + 2 * (rise[i - 1] ?? 0) + 3 * v + 2 * (rise[i + 1] ?? 0) + (rise[i + 2] ?? 0)) / 9), mean = on.reduce((s, v) => s + v, 0) / n;
  const like = (lag: number) => { let s = 0; for (let i = 0; i + lag < n; i++) s += (on[i] - mean) * (on[i + lag] - mean); return s / (n - lag); };
  const all = like(0), known = new Map<number, number>();
  if (!(all > 0)) return NaN;
  const at = (lag: number) => { let v = known.get(lag); if (v === undefined) known.set(lag, (v = like(lag) / all)); return v; };
  let best = NaN, top = 0, sure = 0;
  for (let bpm = 70; bpm <= 180; bpm += 0.5) {
    const beat = 12000 / bpm;
    if (n < beat * 7.9) continue;
    // A real beat also lines up two beats, one bar and two bars later.
    let s = 0, w = 0;
    for (const k of [1, 2, 4, 8]) { const l = beat * k, a = Math.floor(l); if (l < n * 0.8) { s += at(a) * (1 - l + a) + at(a + 1) * (l - a); w++; } }
    const fit = s / w, score = fit * Math.exp(-0.5 * (Math.log2(bpm / 115) / 0.9) ** 2);
    if (score > top) { top = score; best = bpm; sure = fit; }
  }
  return sure > 0.25 ? best : NaN;
}

/** Where sounds begin, in samples. `sense` from 0 to 1 picks up quieter hits. */
export function onsets(x: Float32Array, sr: number, sense = 0.5): number[] {
  const hop = Math.round(sr / 200), n = Math.floor(x.length / hop), env = new Float32Array(n);
  // Differences between samples bring out attacks over steady low notes.
  for (let i = 0; i < n; i++) { let s = 0; for (let k = Math.max(1, i * hop); k < (i + 1) * hop; k++) s += (x[k] - x[k - 1]) ** 2 + 0.02 * x[k] * x[k]; env[i] = Math.sqrt(s / hop); }
  const top = env.reduce((a, b) => Math.max(a, b), 0), floor = top * (0.12 - sense * 0.11), rise = 2.6 - sense * 1.2, out: number[] = [];
  let last = -100;
  for (let i = 0; i < n; i++) {
    let before = 0;
    for (let k = 1; k <= 6; k++) before += env[i - k] ?? 0;
    before /= 6;
    if (env[i] > floor && env[i] > before * rise + floor * 0.2 && i - last > 12) {
      let at = Math.max(0, (i - 1) * hop);
      const peak = env[i];
      while (at < (i + 1) * hop && Math.abs(x[at]) < peak * 0.2) at++;
      out.push(Math.max(0, at - Math.round(sr * 0.002)));
      last = i;
    }
  }
  return out;
}
/** Moves each hit onto a grid (in samples) by stretching the sound between hits. */
export function tighten(chs: Float32Array[], sr: number, grid: number, origin = 0, amount = 1): Float32Array[] {
  const len = chs[0].length, pins: [out: number, src: number][] = [[0, 0]], hits: [out: number, src: number][] = [];
  for (const s of onsets(chs[0], sr)) {
    const want = Math.round((s + origin) / grid) * grid - origin, to = Math.round(s + (want - s) * amount), last = pins.at(-1)!;
    // A first hit that's just late for the start: the gap before it is dropped instead of squeezed.
    if (!hits.length && to >= 0 && to <= sr * 0.03 && s >= to) { pins[0] = [0, s - to]; hits.push([to, s]); continue; }
    // Two hits can't share a slot, and nothing is squeezed or pulled beyond double.
    if (to <= last[0] + sr * 0.03 || to >= len - 1) continue;
    const r = (to - last[0]) / (s - last[1] || 1);
    if (r > 0.5 && r < 2) { pins.push([to, s]); hits.push([to, s]); }
  }
  pins.push([len, len]);
  let i = 0;
  const out = warp(chs, len, (o) => { while (i < pins.length - 2 && pins[i + 1][0] <= o) i++; const [a, b] = [pins[i], pins[i + 1]]; return a[1] + ((o - a[0]) / (b[0] - a[0] || 1)) * (b[1] - a[1]); }, sr);
  // The hits themselves are laid back in untouched, so their attack stays sharp.
  const keep = Math.round(sr * 0.03), fade = Math.round(sr * 0.004);
  for (const [to, s] of hits) for (let c = 0; c < chs.length; c++) for (let k = -fade; k < keep; k++) {
    const g = k < 0 ? 1 + k / fade : k > keep - fade ? (keep - k) / fade : 1, o = to + k;
    if (o >= 0 && o < len && s + k >= 0 && s + k < len) out[c][o] = out[c][o] * (1 - g) + chs[c][s + k] * g;
  }
  return out;
}
