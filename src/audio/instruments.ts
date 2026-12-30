import { holdAt } from "./hold.ts";
export { holdAt } from "./hold.ts";
import { SAMPLED } from "./sampled.ts";
import type { Tweak } from "./model.ts";
/** These sounds are synthesised in code, so there is nothing to download. Recorded instruments join them from sampled.ts. */
type Synth = {
  name: string; group: string;
  osc: { type: OscillatorType; ratio?: number; detune?: number; gain?: number }[];
  a: number; d: number; s: number; r: number;
  cutoff: number; track?: number; env?: number; q?: number; gain: number;
  fm?: { ratio: number; depth: number; decay: number };
  glideFrom?: number; vibrato?: number; noise?: number; drive?: number;
};

export const SYNTHS: Record<string, Synth> = {
  piano: { name: "Soft keys", group: "Keys", osc: [{ type: "triangle" }, { type: "sine", ratio: 2, gain: 0.35 }, { type: "sine", ratio: 3, gain: 0.12 }], a: 0.004, d: 1.6, s: 0.08, r: 0.25, cutoff: 2600, track: 2, env: 2500, gain: 0.5 },
  epiano: { name: "Old electric piano", group: "Keys", osc: [{ type: "sine" }], fm: { ratio: 14, depth: 0.7, decay: 0.25 }, a: 0.003, d: 1.8, s: 0.15, r: 0.3, cutoff: 6000, gain: 0.5 },
  organ: { name: "Organ", group: "Keys", osc: [{ type: "sine", ratio: 0.5, gain: 0.6 }, { type: "sine" }, { type: "sine", ratio: 2, gain: 0.5 }, { type: "sine", ratio: 3, gain: 0.35 }, { type: "sine", ratio: 4, gain: 0.2 }], a: 0.01, d: 0.1, s: 0.9, r: 0.08, cutoff: 8000, vibrato: 4, gain: 0.25 },
  bell: { name: "Glass bell", group: "Keys", osc: [{ type: "sine" }], fm: { ratio: 3.5, depth: 2.4, decay: 1.2 }, a: 0.002, d: 2.4, s: 0, r: 1.2, cutoff: 9000, gain: 0.35 },
  mallet: { name: "Mallet", group: "Keys", osc: [{ type: "sine" }, { type: "sine", ratio: 4, gain: 0.25 }], a: 0.002, d: 0.5, s: 0, r: 0.3, cutoff: 5000, gain: 0.6 },
  pluck: { name: "Pluck", group: "Synth", osc: [{ type: "sawtooth" }, { type: "square", detune: 7, gain: 0.5 }], a: 0.002, d: 0.3, s: 0, r: 0.2, cutoff: 500, env: 4500, q: 4, gain: 0.35 },
  lead: { name: "Saw lead", group: "Synth", osc: [{ type: "sawtooth", detune: -8 }, { type: "sawtooth", detune: 8 }], a: 0.01, d: 0.3, s: 0.7, r: 0.15, cutoff: 3200, env: 1800, q: 2, vibrato: 8, gain: 0.25 },
  square: { name: "Chip lead", group: "Synth", osc: [{ type: "square" }], a: 0.002, d: 0.1, s: 0.6, r: 0.05, cutoff: 9000, gain: 0.2 },
  super: { name: "Super stack", group: "Synth", osc: [-18, -9, 0, 9, 18].map((detune) => ({ type: "sawtooth" as const, detune, gain: 0.5 })), a: 0.02, d: 0.5, s: 0.7, r: 0.35, cutoff: 5200, env: 1500, gain: 0.2 },
  brass: { name: "Synth brass", group: "Synth", osc: [{ type: "sawtooth", detune: -5 }, { type: "sawtooth", detune: 5 }], a: 0.06, d: 0.3, s: 0.7, r: 0.2, cutoff: 700, env: 2600, q: 1, gain: 0.25 },
  pad: { name: "Warm pad", group: "Pads", osc: [{ type: "sawtooth", detune: -10 }, { type: "sawtooth", detune: 10 }, { type: "triangle", ratio: 0.5 }], a: 0.6, d: 1, s: 0.8, r: 1.4, cutoff: 1100, env: 500, gain: 0.2 },
  strings: { name: "Strings", group: "Pads", osc: [{ type: "sawtooth", detune: -12 }, { type: "sawtooth" }, { type: "sawtooth", detune: 12 }], a: 0.25, d: 0.5, s: 0.85, r: 0.6, cutoff: 3000, vibrato: 6, gain: 0.17 },
  choir: { name: "Air choir", group: "Pads", osc: [{ type: "triangle", detune: -6 }, { type: "triangle", detune: 6 }, { type: "sine", ratio: 2, gain: 0.3 }], a: 0.4, d: 0.5, s: 0.9, r: 1.1, cutoff: 1800, vibrato: 10, noise: 0.03, gain: 0.3 },
  bass: { name: "Finger bass", group: "Bass", osc: [{ type: "triangle" }, { type: "sawtooth", gain: 0.25 }], a: 0.004, d: 0.6, s: 0.4, r: 0.1, cutoff: 500, env: 900, gain: 0.7 },
  sub: { name: "Old 808", group: "Bass", osc: [{ type: "sine" }, { type: "triangle", gain: 0.15 }], a: 0.002, d: 1.8, s: 0.2, r: 0.25, cutoff: 1500, glideFrom: 12, gain: 0.9 },
  acid: { name: "Acid", group: "Bass", osc: [{ type: "sawtooth" }], a: 0.002, d: 0.25, s: 0.2, r: 0.06, cutoff: 300, env: 3200, q: 14, gain: 0.35 },
  reese: { name: "Reese", group: "Bass", osc: [{ type: "sawtooth", detune: -20 }, { type: "sawtooth", detune: 20 }, { type: "sine", ratio: 0.5 }], a: 0.01, d: 0.4, s: 0.8, r: 0.12, cutoff: 700, q: 2, gain: 0.35 },
  grand: { name: "Grand piano", group: "Keys", osc: [{ type: "triangle" }, { type: "sine", ratio: 2, gain: 0.4 }, { type: "sine", ratio: 3, gain: 0.18 }, { type: "sine", ratio: 4.01, gain: 0.08 }], a: 0.003, d: 2.2, s: 0.06, r: 0.3, cutoff: 3400, track: 2, env: 3200, gain: 0.46 },
  felt: { name: "Felt piano", group: "Keys", osc: [{ type: "triangle" }, { type: "sine", ratio: 2, gain: 0.2 }], a: 0.008, d: 1.5, s: 0.05, r: 0.35, cutoff: 1300, track: 1.5, env: 700, gain: 0.5 },
  clav: { name: "Clavinet", group: "Keys", osc: [{ type: "square" }, { type: "sawtooth", ratio: 2, gain: 0.2 }], a: 0.002, d: 0.22, s: 0.05, r: 0.08, cutoff: 900, env: 4000, q: 2, gain: 0.3 },
  musicbox: { name: "Music box", group: "Keys", osc: [{ type: "sine" }, { type: "sine", ratio: 3.98, gain: 0.2 }], fm: { ratio: 2.76, depth: 1.2, decay: 0.18 }, a: 0.002, d: 1.3, s: 0, r: 0.7, cutoff: 8000, gain: 0.4 },
  harpsichord: { name: "Harpsichord", group: "Keys", osc: [{ type: "sawtooth" }, { type: "triangle", ratio: 2, gain: 0.35 }], a: 0.002, d: 0.65, s: 0.05, r: 0.1, cutoff: 4500, env: 1800, gain: 0.3 },
  nylon: { name: "Old nylon guitar", group: "Guitar", osc: [{ type: "triangle" }, { type: "sine", ratio: 2, gain: 0.3 }, { type: "sine", ratio: 3, gain: 0.12 }], a: 0.004, d: 0.8, s: 0.06, r: 0.2, cutoff: 1800, track: 2, env: 1800, gain: 0.5 },
  electricpluck: { name: "Electric pluck", group: "Guitar", osc: [{ type: "sawtooth" }, { type: "triangle", detune: 4, gain: 0.5 }], a: 0.003, d: 0.8, s: 0.1, r: 0.15, cutoff: 1800, env: 2200, drive: 8, gain: 0.3 },
  distorted808: { name: "Distorted sub", group: "Bass", osc: [{ type: "sine" }, { type: "triangle", gain: 0.2 }], a: 0.003, d: 1.6, s: 0.3, r: 0.2, cutoff: 2600, glideFrom: 9, drive: 18, gain: 0.55 },
  sliding808: { name: "Sliding sub", group: "Bass", osc: [{ type: "sine" }, { type: "triangle", gain: 0.12 }], a: 0.003, d: 2, s: 0.3, r: 0.3, cutoff: 1200, glideFrom: 24, gain: 0.8 },
  analogbass: { name: "Analog bass", group: "Bass", osc: [{ type: "sawtooth" }, { type: "square", detune: 5, gain: 0.45 }, { type: "sine", ratio: 0.5, gain: 0.3 }], a: 0.004, d: 0.45, s: 0.45, r: 0.12, cutoff: 350, env: 1800, q: 3, gain: 0.4 },
  slapbass: { name: "Slap bass", group: "Bass", osc: [{ type: "triangle" }, { type: "sawtooth", gain: 0.4 }], a: 0.002, d: 0.3, s: 0.18, r: 0.08, cutoff: 550, env: 3600, q: 2, gain: 0.55 },
  hyperlead: { name: "Hyper lead", group: "Synth", osc: [{ type: "sawtooth", detune: -18 }, { type: "sawtooth", detune: -6 }, { type: "sawtooth", detune: 6 }, { type: "sawtooth", detune: 18 }, { type: "square", gain: 0.25 }], a: 0.008, d: 0.25, s: 0.65, r: 0.16, cutoff: 5000, env: 2400, gain: 0.16 },
  flute: { name: "Flute", group: "World", osc: [{ type: "sine" }, { type: "triangle", ratio: 2, gain: 0.12 }], a: 0.08, d: 0.2, s: 0.8, r: 0.16, cutoff: 3500, vibrato: 5, noise: 0.025, gain: 0.4 },
  trapbell: { name: "Dark bell", group: "Keys", osc: [{ type: "sine" }, { type: "sine", ratio: 2.01, gain: 0.3 }], fm: { ratio: 3, depth: 1.8, decay: 0.6 }, a: 0.002, d: 2, s: 0, r: 0.9, cutoff: 5500, gain: 0.35 },
  drone: { name: "Dark drone", group: "Pads", osc: [{ type: "sawtooth", detune: -9 }, { type: "sawtooth", detune: 9 }, { type: "triangle", ratio: 0.5, gain: 0.6 }], a: 0.8, d: 1.5, s: 0.8, r: 1.8, cutoff: 500, env: 300, q: 1.5, gain: 0.2 },
};

for (const s of Object.values(SAMPLED)) if (!s.kit) SYNTHS[s.id] = { ...SYNTHS.piano, a: 0.002, r: s.release, name: s.name, group: s.group };

const midiHz = (p: number) => 440 * 2 ** ((p - 69) / 12);

let noiseCache = new WeakMap<BaseAudioContext, AudioBuffer>();
function noise(ctx: BaseAudioContext) {
  let b = noiseCache.get(ctx);
  if (!b) {
    b = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
    const d = b.getChannelData(0);
    let s = 99991;
    for (let i = 0; i < d.length; i++) { s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff; d[i] = s / 0x3fffffff - 1; }
    noiseCache.set(ctx, b);
  }
  return b;
}

/** `end` is when it's certainly silent, so finished sounds can be forgotten. */
export type Voice = { stop: (at: number, fast?: boolean) => void; end?: number };

const shaped = new WeakMap<Tweak, { from: Synth; y: Synth }>();
/** A built-in instrument with the user's own settings on top. */
const shape = (from: Synth, w?: Tweak): Synth => {
  if (!w) return from;
  const had = shaped.get(w);
  if (had?.from === from) return had.y;
  const f = 2 ** ((w.tone ?? 0) / 25), wide = w.wide ?? 0;
  const y: Synth = {
    ...from, a: w.attack ?? from.a, r: w.release ?? from.r, cutoff: from.cutoff * f, env: (from.env ?? 0) * f, track: (from.track ?? 1) * Math.min(1, f), q: (from.q ?? 0.7) + (w.reso ?? 0),
    osc: [
      ...(wide ? from.osc.flatMap((o) => [-wide, wide].map((d) => ({ ...o, detune: (o.detune ?? 0) + d, gain: (o.gain ?? 1) * 0.65 }))) : from.osc),
      ...(w.sub ? [{ type: "sine" as const, ratio: 0.5, gain: w.sub }] : []),
    ],
  };
  shaped.set(w, { from, y });
  return y;
};

/** Starts a note. With a duration it also schedules the release; without one, call stop(). */
export function playSynth(ctx: BaseAudioContext, out: AudioNode, id: string, pitch: number, vel: number, at: number, dur?: number, tweak?: Tweak): Voice {
  const y = shape(SYNTHS[id] ?? SYNTHS.piano, tweak);
  const hz = midiHz(pitch + 12 * (tweak?.octave ?? 0));
  const amp = new GainNode(ctx, { gain: 0 });
  const lp = new BiquadFilterNode(ctx, { type: "lowpass", Q: y.q ?? 0.7 });
  const base = Math.min(18000, y.cutoff + hz * (y.track ?? 1));
  lp.frequency.setValueAtTime(Math.min(18000, base + (y.env ?? 0) * (0.4 + vel * 0.6)), at);
  lp.frequency.setTargetAtTime(base, at + y.a, Math.max(0.03, y.d / 3));
  lp.connect(amp).connect(out);
  const peak = y.gain * (0.25 + 0.75 * vel);
  amp.gain.setValueAtTime(0, at);
  amp.gain.linearRampToValueAtTime(peak, at + y.a);
  amp.gain.setTargetAtTime(peak * y.s, at + y.a, y.d / 3);

  const src: (OscillatorNode | AudioBufferSourceNode)[] = [];
  let mod: AudioNode | null = null;
  if (y.fm) {
    const m = new OscillatorNode(ctx, { frequency: hz * y.fm.ratio });
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(hz * y.fm.depth * (0.3 + vel), at);
    g.gain.setTargetAtTime(hz * y.fm.depth * 0.05, at, y.fm.decay);
    m.connect(g);
    src.push(m);
    mod = g;
  }
  let vib: AudioNode | null = null;
  if (y.vibrato) {
    const l = new OscillatorNode(ctx, { frequency: 5.2 });
    const g = new GainNode(ctx, { gain: 0 });
    g.gain.setValueAtTime(0, at);
    g.gain.linearRampToValueAtTime(y.vibrato, at + 0.6);
    l.connect(g);
    src.push(l);
    vib = g;
  }
  for (const o of y.osc) {
    const n = new OscillatorNode(ctx, { type: o.type, frequency: hz * (o.ratio ?? 1), detune: o.detune ?? 0 });
    if (y.glideFrom) { n.detune.setValueAtTime(y.glideFrom * 100, at); n.detune.setTargetAtTime(0, at, 0.018); }
    mod?.connect(n.frequency);
    vib?.connect(n.detune);
    const og = new GainNode(ctx, { gain: o.gain ?? 1 });
    if (y.drive) n.connect(new WaveShaperNode(ctx, { curve: crunch(y.drive), oversample: "4x" })).connect(og);
    else n.connect(og);
    og.connect(lp);
    src.push(n);
  }
  if (y.noise) {
    const n = new AudioBufferSourceNode(ctx, { buffer: noise(ctx), loop: true });
    n.connect(new GainNode(ctx, { gain: y.noise })).connect(lp);
    src.push(n);
  }
  for (const s of src) s.start(at);
  src.at(-1)!.onended = () => amp.disconnect();
  const stop = (t: number, fast = false) => {
    const rel = fast ? 0.01 : y.r;
    holdAt(amp.gain, t, at, y.a, peak);
    amp.gain.setTargetAtTime(0, t, rel / 4);
    for (const s of src) s.stop(t + rel * 1.6 + 0.02);
  };
  if (dur !== undefined) stop(at + Math.max(dur, y.a));
  return { stop };
}

// ---- Drums ----
export const PADS = ["Kick", "Snare", "Clap", "Rim", "Closed hat", "Open hat", "Low tom", "Mid tom", "High tom", "Crash", "Ride", "Shaker", "Cowbell", "Perc", "Snap", "Boom"];
type Kit = { name: string; tune: number; decay: number; bright: number; crunch: number; body: number; drive?: number; kick?: [number, number, number, number]; snare?: [number, number, number]; click?: number };
export const KITS: Record<string, Kit> = {
  studio: { name: "Studio", tune: 1, decay: 1, bright: 1, crunch: 0, body: 1 },
  eight: { name: "Deep 808", tune: 0.8, decay: 2.2, bright: 1.15, crunch: 0, body: 1.2 },
  nine: { name: "House 909", tune: 1.05, decay: 0.9, bright: 1.25, crunch: 12, body: 1 },
  trap: { name: "Trap", tune: 0.88, decay: 1.7, bright: 1.35, crunch: 25, body: 1.1 },
  dust: { name: "Dusty", tune: 0.92, decay: 0.75, bright: 0.55, crunch: 30, body: 0.9 },
  tiny: { name: "Pocket", tune: 1.6, decay: 0.4, bright: 1.1, crunch: 0, body: 0.6 },
  hardtrap: { name: "Hard trap", tune: 1, decay: 1, bright: 1.2, crunch: 0, body: 1, drive: 8, kick: [170, 58, 0.055, 0.7], snare: [220, 185, 0.22], click: 0.4 },
  drill: { name: "Drill", tune: 1, decay: 1, bright: 1.1, crunch: 0, body: 1, drive: 9, kick: [125, 50, 0.18, 1.15], snare: [230, 190, 0.18], click: 0.32 },
  phonk: { name: "Hard phonk", tune: 1, decay: 0.85, bright: 1.25, crunch: 18, body: 1, drive: 14, kick: [190, 62, 0.055, 0.55], snare: [245, 205, 0.17], click: 0.5 },
  boombap: { name: "Boom bap", tune: 1, decay: 0.85, bright: 0.7, crunch: 0, body: 1, drive: 7, kick: [130, 70, 0.045, 0.48], snare: [210, 180, 0.24], click: 0.22 },
  modernpop: { name: "Modern pop", tune: 1, decay: 0.9, bright: 1.15, crunch: 0, body: 1, drive: 6, kick: [150, 65, 0.05, 0.5], snare: [250, 210, 0.2], click: 0.32 },
  liverock: { name: "Live rock", tune: 1, decay: 1.05, bright: 0.9, crunch: 0, body: 1, drive: 6, kick: [145, 72, 0.045, 0.42], snare: [235, 195, 0.26], click: 0.3 },
};

for (const s of Object.values(SAMPLED)) if (s.kit) KITS[s.id] = { ...KITS.studio, name: s.name };

export function playDrum(ctx: BaseAudioContext, out: AudioNode, kitId: string, pad: number, vel: number, at: number): Voice {
  const k = KITS[kitId] ?? KITS.studio;
  const bus = new GainNode(ctx, { gain: vel * 0.9 });
  if (k.drive) {
    const clip = new WaveShaperNode(ctx, { curve: crunch(k.drive), oversample: "4x" });
    bus.connect(clip).connect(new GainNode(ctx, { gain: 0.72 })).connect(out);
  } else bus.connect(out);
  const ends: AudioScheduledSourceNode[] = [];
  let longest = 0;
  const shape = (g: GainNode, level: number, decay: number, delay = 0) => {
    g.gain.setValueAtTime(0, at);
    if (k.drive) { g.gain.setValueAtTime(0, at + delay); g.gain.linearRampToValueAtTime(level, at + delay + 0.001); }
    else g.gain.setValueAtTime(level, at + delay);
    g.gain.exponentialRampToValueAtTime(0.0001, at + delay + decay);
  };
  const run = (n: AudioScheduledSourceNode, len: number) => { n.start(at); n.stop(at + len + 0.02); ends.push(n); longest = Math.max(longest, len); };
  const tone = (from: number, to: number, sweep: number, decay: number, level: number, type: OscillatorType = "sine") => {
    const d = decay * k.decay;
    const o = new OscillatorNode(ctx, { type });
    o.frequency.setValueAtTime(from * k.tune, at);
    o.frequency.exponentialRampToValueAtTime(to * k.tune, at + sweep);
    const g = new GainNode(ctx, { gain: 0 });
    shape(g, level * k.body, d);
    if (k.crunch) {
      const w = new WaveShaperNode(ctx, { curve: crunch(k.crunch) });
      o.connect(w).connect(g);
    } else o.connect(g);
    g.connect(bus);
    run(o, d);
  };
  const hiss = (type: BiquadFilterType, freq: number, decay: number, level: number, q = 0.8, delay = 0) => {
    const n = new AudioBufferSourceNode(ctx, { buffer: noise(ctx), loop: true });
    const f = new BiquadFilterNode(ctx, { type, frequency: Math.min(16000, freq * k.bright), Q: q });
    const g = new GainNode(ctx, { gain: 0 });
    shape(g, level, decay, delay);
    n.connect(f).connect(g).connect(bus);
    run(n, decay + delay);
  };
  const metal = (freq: number, decay: number, level: number) => {
    const f = new BiquadFilterNode(ctx, { type: "highpass", frequency: Math.min(14000, freq * k.bright) });
    const g = new GainNode(ctx, { gain: 0 });
    shape(g, level, decay);
    f.connect(g).connect(bus);
    for (const r of [2, 3, 4.16, 5.43, 6.79, 8.21]) {
      const o = new OscillatorNode(ctx, { type: "square", frequency: 41 * r * k.tune * 2 });
      o.connect(f);
      run(o, decay);
    }
  };
  switch (pad % 16) {
    case 0: if (k.kick) { tone(...k.kick, 1.8); hiss("highpass", 3000, 0.012, k.click ?? 0.3); } else { tone(150, 48, 0.07, 0.42, 1); hiss("highpass", 3000, 0.012, 0.25); } break;
    case 1: if (k.snare) { tone(k.snare[0], k.snare[1], 0.03, k.snare[2], 1.4, "triangle"); hiss("highpass", 1800, k.snare[2], 1.2); hiss("highpass", 5000, 0.025, 0.7); } else { tone(240, 170, 0.03, 0.13, 0.55, "triangle"); hiss("highpass", 1500, 0.2 * Math.min(1.4, k.decay), 0.6); } break;
    case 2: for (const d of [0, 0.011, 0.023]) hiss("bandpass", 1500, d === 0.023 ? 0.18 : 0.012, 0.9, 1.2, d); break;
    case 3: tone(820, 780, 0.01, 0.045, 0.5, "triangle"); hiss("bandpass", 2500, 0.03, 0.5, 3); break;
    case 4: metal(7500, 0.05, 0.14); hiss("highpass", 8000, 0.045, 0.22); break;
    case 5: metal(7000, 0.34, 0.12); hiss("highpass", 7500, 0.3, 0.16); break;
    case 6: tone(130, 75, 0.1, 0.38, 0.8); break;
    case 7: tone(190, 112, 0.09, 0.32, 0.75); break;
    case 8: tone(270, 165, 0.08, 0.26, 0.7); break;
    case 9: metal(5200, 1.3, 0.12); hiss("highpass", 5500, 1.1, 0.2); break;
    case 10: metal(6000, 0.7, 0.09); tone(5200, 5150, 0.02, 0.2, 0.04); break;
    case 11: hiss("bandpass", 7000, 0.07, 0.5, 1.5, 0.012); break;
    case 12: tone(800, 795, 0.01, 0.22, 0.25, "square"); tone(540, 536, 0.01, 0.22, 0.25, "square"); break;
    case 13: tone(520, 330, 0.04, 0.12, 0.6); break;
    case 14: hiss("bandpass", 2300, 0.06, 1.1, 4); break;
    case 15: tone(85, 32, 0.3, 1.5, 1); break;
  }
  // The parts of a hit end at different times, so it's let go only once all of them have.
  let left = ends.length;
  for (const e of ends) e.onended = () => { if (!--left) bus.disconnect(); };
  return { stop: (t, fast) => { if (fast) { bus.gain.setTargetAtTime(0, t, 0.005); for (const e of ends) e.stop(t + 0.03); } } };
}
const curves = new Map<number, Float32Array<ArrayBuffer>>();
function crunch(a: number) {
  let c = curves.get(a);
  if (!c) {
    c = new Float32Array(1024);
    const k = 1 + a / 8;
    for (let i = 0; i < 1024; i++) c[i] = Math.tanh(k * (i / 511.5 - 1));
    curves.set(a, c);
  }
  return c;
}
