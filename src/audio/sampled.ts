import manifest from "./sounds.json";
import { holdAt } from "./hold.ts";
import type { Voice } from "./instruments.ts";
import type { Project, Tweak } from "./model.ts";

/** `root` is the note a recording really plays, cents included. `loop` is the stretch, in seconds, that repeats while a note is held. */
export type Zone = { root: number; low: number; high: number; velocityLow: number; velocityHigh: number; file: string; pad?: number; loop?: number[] };
export type Sampled = { id: string; name: string; group: string; gain: number; release: number; kit?: boolean; zones: Zone[] };
/** Built-in recordings, made by scripts/build-sounds.mjs. They're part of the site, so they never count as a project's own audio. */
export const SAMPLED: Record<string, Sampled> = Object.fromEntries((manifest as Sampled[]).map((s) => [s.id, s]));

export function chooseZone(zones: Zone[], pitch: number, velocity: number, pad?: number): Zone | undefined {
  const off = (z: Zone) => Math.max(z.velocityLow - velocity, 0, velocity - z.velocityHigh);
  return zones.filter((z) => z.pad === pad && pitch >= z.low && pitch <= z.high).sort((a, b) => off(a) - off(b) || Math.abs(a.root - pitch) - Math.abs(b.root - pitch))[0];
}

type Take = { buffer: AudioBuffer; start: number };
const ready = new Map<string, Map<string, Take>>(), loading = new Map<string, Promise<void>>();
/** Compressed files can gain a sliver of silence when decoded, and how much depends on the browser. Skipping it keeps notes on time. */
const startOf = (b: AudioBuffer) => { const x = b.getChannelData(0), n = Math.min(x.length, b.sampleRate / 5); let i = 0; while (i < n && Math.abs(x[i]) < 0.002) i++; return i < n ? Math.max(0, i / b.sampleRate - 0.001) : 0; };
export const isReady = (id: string) => !SAMPLED[id] || ready.has(id);
/** Loads one instrument, once. A failed load can be tried again. */
export function loadSound(id: string): Promise<void> {
  const s = SAMPLED[id];
  if (!s || ready.has(id)) return Promise.resolve();
  let p = loading.get(id);
  if (!p) {
    p = (async () => {
      const ctx = new OfflineAudioContext(2, 1, 44100), files = [...new Set(s.zones.map((z) => z.file))];
      ready.set(id, new Map(await Promise.all(files.map(async (f) => {
        const r = await fetch(`/sounds/${id}/${f}`);
        if (!r.ok || r.headers?.get("content-type")?.includes("html")) throw new Error(`${s.name} couldn't be loaded. Check your connection and try again.`);
        const buffer = await ctx.decodeAudioData(await r.arrayBuffer());
        return [f, { buffer, start: f.endsWith(".flac") ? 0 : startOf(buffer) }] as const;
      }))));
    })().finally(() => loading.delete(id));
    loading.set(id, p);
  }
  return p;
}
export const loadSounds = (p: Pick<Project, "tracks">) => Promise.all([...new Set(p.tracks.map((t) => t.sound))].map(loadSound));

/** Plays one recorded note or, with `pad`, one drum. Silent until its instrument has loaded. */
export function playSampled(ctx: BaseAudioContext, out: AudioNode, s: Sampled, pitch: number, vel: number, at: number, dur?: number, tweak?: Tweak, pad?: number): Voice {
  const drum = pad !== undefined, note = pitch + 12 * (tweak?.octave ?? 0), z = chooseZone(s.zones, note, Math.round(vel * 127), pad), take = z && ready.get(s.id)?.get(z.file);
  if (!z || !take) return { stop: () => {}, end: at };
  const rate = drum ? 1 : 2 ** ((note - z.root) / 12);
  const src = new AudioBufferSourceNode(ctx, { buffer: take.buffer, playbackRate: rate, ...(z.loop ? { loop: true, loopStart: z.loop[0], loopEnd: z.loop[1] } : {}) });
  const attack = Math.max(0.001, tweak?.attack ?? 0.002), peak = s.gain * vel ** 1.4, g = new GainNode(ctx, { gain: 0 });
  g.gain.setValueAtTime(0, at); g.gain.linearRampToValueAtTime(peak, at + attack);
  // The filter is only there when it's been asked for. Soft playing also sounds a little darker.
  const tone = tweak?.tone ?? 0, reso = tweak?.reso ?? 0;
  if (tone < 0 || reso > 0) src.connect(new BiquadFilterNode(ctx, { type: "lowpass", frequency: Math.min(20000, 16000 * 2 ** (tone / 18)), Q: 0.7 + reso })).connect(g);
  else if (tone > 0) src.connect(new BiquadFilterNode(ctx, { type: "highshelf", frequency: 3000, gain: tone * 0.12 })).connect(g);
  else src.connect(g);
  g.connect(out);
  src.start(at, take.start);
  src.onended = () => g.disconnect();
  const release = tweak?.release ?? s.release;
  const stop = (t: number, fast = false) => {
    if (drum && !fast) return;
    const r = fast ? 0.01 : Math.max(0.02, release);
    holdAt(g.gain, t, at, attack, peak); g.gain.setTargetAtTime(0, t, r / 4); src.stop(t + r * 1.6 + 0.02);
  };
  if (dur !== undefined && !drum) stop(at + Math.max(dur, attack));
  const rings = at + (take.buffer.duration - take.start) / rate + 0.1, off = dur === undefined ? Infinity : at + Math.max(dur, attack) + release * 1.6 + 0.1;
  return { stop, end: drum ? rings : z.loop ? off : Math.min(rings, off) };
}
