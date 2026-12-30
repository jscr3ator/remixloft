import { SAMPLED, isReady, playSampled } from "./sampled.ts";
import { FX, type FxNode, buildFx, buildMaster, fromLane } from "./fx.ts";
import { holdAt, type Voice, playDrum, playSynth } from "./instruments.ts";
import { type Fx, type Lane, type Meta, type Point, type Project, type Track, heard, laneAt, regionBeats, safeRoutes, secPerBeat } from "./model.ts";
import { dice, played, voicing } from "./play.ts";
import workletUrl from "./worklets.js?url";

const loaded = new WeakMap<BaseAudioContext, Promise<void>>();
export const loadWorklets = (ctx: BaseAudioContext) => {
  let p = loaded.get(ctx);
  if (!p) loaded.set(ctx, (p = ctx.audioWorklet.addModule(workletUrl)));
  return p;
};

/** A row of effects between two points. Rebuilt only when effects are added, removed or moved. */
class Chain {
  list: { fx: Fx; node: FxNode }[] = [];
  private shape: string | null = null;
  constructor(private ctx: BaseAudioContext, private from: AudioNode, private to: AudioNode) {}
  update(all: Fx[], meta: Meta, now?: (f: Fx) => Record<string, number>) {
    const fx = all.filter((f) => f.on && FX[f.type]), shape = fx.map((f) => f.id + f.type).join();
    if (shape !== this.shape) {
      this.shape = shape;
      this.from.disconnect();
      this.stop();
      this.list = fx.map((f) => ({ fx: f, node: buildFx(this.ctx, f.type, now?.(f) ?? f.p, meta) }));
      let tail = this.from;
      for (const c of this.list) { tail.connect(c.node.input); tail = c.node.output; }
      tail.connect(this.to);
    }
    this.list.forEach((c, i) => { c.fx = fx[i]; c.node.set(now?.(fx[i]) ?? fx[i].p, meta); });
  }
  stop() { for (const c of this.list) { c.node.output.disconnect(); c.node.stop(); } }
}
/** An effect's knobs at a beat, with any automation in place of the fixed values. */
const knobs = (f: Fx, lanes: Track["autoFx"], beat: number) => {
  let p = f.p;
  if (lanes) for (const d of FX[f.type].params) { const pts = lanes[`${f.id}:${d.key}`]; if (pts?.length) p = { ...p, [d.key]: fromLane(d, laneAt(pts, beat)) }; }
  return p;
};
const lanesOf = (f: Fx, lanes: Track["autoFx"]): Point[][] => (lanes ? FX[f.type].params.flatMap((d) => { const pts = lanes[`${f.id}:${d.key}`]; return pts?.length ? [pts] : []; }) : []);

class Channel {
  input: GainNode;
  /** Track volume, fixed or automated. */
  level: GainNode;
  /** Mute and solo. */
  fader: GainNode;
  /** Lanes being moved by hand right now; automation leaves them alone. */
  held = new Set<Lane>();
  panner: StereoPannerNode;
  meter: AnalyserNode;
  chain: Chain;
  /** Turns the track down when another one plays. */
  duck: { node: AudioWorkletNode; from: Channel } | null = null;
  sends = new Map<string, GainNode>();
  private routes = "";
  constructor(private ctx: BaseAudioContext, out: AudioNode) {
    this.input = new GainNode(ctx);
    this.level = new GainNode(ctx);
    this.fader = new GainNode(ctx);
    this.panner = new StereoPannerNode(ctx);
    this.meter = new AnalyserNode(ctx, { fftSize: 1024 });
    this.fader.connect(this.panner).connect(out);
    this.panner.connect(this.meter);
    this.level.connect(this.fader);
    this.chain = new Chain(ctx, this.input, this.level);
  }
  param(lane: Lane) { return lane === "volume" ? this.level.gain : this.panner.pan; }
  private put(a: AudioParam, v: number) { if (this.ctx instanceof OfflineAudioContext) a.value = v; else a.setTargetAtTime(v, this.ctx.currentTime, 0.01); }
  update(t: Track, meta: Meta, audible: boolean, beat: number, running: boolean) {
    this.chain.update(t.fx, meta, t.autoFx && ((f) => knobs(f, t.autoFx, beat)));
    this.put(this.fader.gain, audible ? 1 : 0);
    for (const lane of ["volume", "pan"] as const) {
      const pts = t.auto?.[lane];
      if (pts?.length && running && !this.held.has(lane)) continue; // schedule() is driving it.
      this.put(this.param(lane), curve(lane, pts?.length && !this.held.has(lane) ? laneAt(pts, beat) : t[lane]));
    }
  }
  /** Connects the track to its group, its sends and the track it dips for. Runs once every channel exists. */
  route(t: Track, bus: AudioNode, channels: Map<string, Channel>) {
    const to = Object.keys(t.sends ?? {}), routes = `${t.out}|${to}|${t.duck?.from}`;
    if (routes !== this.routes) {
      this.routes = routes;
      this.panner.disconnect();
      this.panner.connect(this.meter);
      this.panner.connect((t.out && channels.get(t.out)?.input) || bus);
      for (const g of this.sends.values()) g.disconnect();
      this.sends = new Map(to.map((id) => { const g = new GainNode(this.ctx, { gain: 0 }); this.panner.connect(g).connect(channels.get(id)!.input); return [id, g]; }));
      const from = t.duck && channels.get(t.duck.from);
      if (this.duck?.from !== from) {
        this.unduck();
        this.level.disconnect(this.fader);
        if (from) {
          const node = new AudioWorkletNode(this.ctx, "duck", { numberOfInputs: 2, outputChannelCount: [2], processorOptions: t.duck });
          this.level.connect(node).connect(this.fader);
          from.level.connect(node, 0, 1);
          this.duck = { node, from };
        } else this.level.connect(this.fader);
      }
    }
    for (const [id, g] of this.sends) this.put(g.gain, t.sends![id] ** 2);
    if (this.duck) this.duck.node.port.postMessage(t.duck);
  }
  private unduck() {
    if (!this.duck) return;
    const { node, from } = this.duck;
    this.level.disconnect(node); from.level.disconnect(node); node.disconnect(); node.port.postMessage("stop");
    this.level.connect(this.fader);
    this.duck = null;
  }
  dispose() {
    this.unduck();
    this.chain.stop();
    for (const g of this.sends.values()) g.disconnect();
    this.panner.disconnect();
  }
}

const curve = (lane: Lane, v: number) => (lane === "volume" ? v ** 2 * 1.4 : v);

/** The mixer. Live playback and export both use this class, so what you hear is what you export. */
export class Mixer {
  channels = new Map<string, Channel>();
  bus: GainNode;
  meter: AnalyserNode;
  /** Effects on the whole mix, between the bus and mastering. */
  private pre: GainNode;
  private fx: Chain;
  private master: ReturnType<typeof buildMaster> | null = null;
  private masterId = "";
  constructor(public ctx: BaseAudioContext) {
    this.bus = new GainNode(ctx);
    this.pre = new GainNode(ctx);
    this.fx = new Chain(ctx, this.bus, this.pre);
    this.meter = new AnalyserNode(ctx, { fftSize: 2048 });
    this.meter.connect(ctx.destination);
  }
  /** Every effect in use, with the automation that drives it. */
  effects(p: Project) { return [...p.tracks.flatMap((t) => (this.channels.get(t.id)?.chain.list ?? []).map((c) => ({ ...c, lanes: t.autoFx }))), ...(p.meta.fx ? this.fx.list : []).map((c) => ({ ...c, lanes: undefined }))]; }
  preview() { this.channels.get(PREVIEW)?.dispose(); const c = new Channel(this.ctx, this.bus); this.channels.set(PREVIEW, c); return c; }
  update(p: Project, only?: string, beat = 0, running = false) {
    const tracks = safeRoutes(p.tracks), on = heard(tracks, only);
    // Tracks that lose a connection let go of it before the track at the other end goes away.
    const gone = [...this.channels].filter(([id]) => id !== PREVIEW && !tracks.some((t) => t.id === id));
    for (const [id] of gone) this.channels.delete(id);
    for (const t of tracks) if (!this.channels.has(t.id)) this.channels.set(t.id, new Channel(this.ctx, this.bus));
    for (const t of tracks) this.channels.get(t.id)!.route(t, this.bus, this.channels);
    for (const [, ch] of gone) ch.dispose();
    for (const t of tracks) this.channels.get(t.id)!.update(t, p.meta, on.has(t.id), beat, running);
    this.fx.update(p.meta.fx ?? [], p.meta);
    this.bus.gain.value = p.meta.volume;
    if (this.masterId !== p.meta.master || !this.master) {
      this.pre.disconnect();
      this.master?.output.disconnect();
      this.master = buildMaster(this.ctx, (this.masterId = p.meta.master));
      this.pre.connect(this.master.input);
      this.master.output.connect(this.meter);
    }
  }
}

/** Channel used to audition loops, outside the project. */
export const PREVIEW = "~preview";
export type Buffers = Map<string, AudioBuffer>;

/**
 * Starts everything whose start falls in beats [from, to), where `from` plays at `at` seconds.
 * With `first`, also picks up audio clips already under way at `from`. `end` cuts clips at the loop point.
 */
export function schedule(mix: Mixer, p: Project, buffers: Buffers, from: number, to: number, at: number, first: boolean, end = Infinity): Voice[] {
  const { ctx } = mix;
  const spb = secPerBeat(p.meta);
  const time = (beat: number) => at + (beat - from) * spb;
  const voices: Voice[] = [];
  const tracks = new Map(p.tracks.map((t) => [t.id, t]));
  for (const t of p.tracks) for (const lane of ["volume", "pan"] as const) {
    const pts = t.auto?.[lane], ch = mix.channels.get(t.id);
    if (!pts?.length || !ch || ch.held.has(lane)) continue;
    const a = ch.param(lane);
    if (first) a.setValueAtTime(curve(lane, laneAt(pts, from)), at);
    const stop = Math.min(to, end), step = 0.1 / spb;
    // Short straight pieces, plus every point, so curves and sudden jumps both land where they were drawn.
    const beats = pts.map((x) => x[0]).filter((b) => b > from && b < stop);
    if (pts.length > 1) for (let b = from + step; b < Math.min(stop, pts.at(-1)![0] + step); b += step) beats.push(b);
    for (const b of [...beats, stop].sort((x, y) => x - y)) if (Number.isFinite(b)) a.linearRampToValueAtTime(curve(lane, laneAt(pts, b)), time(b));
    if (!(ctx instanceof OfflineAudioContext)) voices.push({ stop: (x) => void (a.cancelAndHoldAtTime ? a.cancelAndHoldAtTime(x) : a.cancelScheduledValues(x)), end: time(Math.min(stop, to)) });
  }
  for (const { fx, node, lanes } of mix.effects(p)) {
    const pts = lanesOf(fx, lanes), stop = Math.min(to, end);
    if (!pts.length && !node.beat) continue;
    if (pts.length) {
      const beats = pts.flat().map((x) => x[0]).filter((b) => b > from && b < stop);
      for (let b = from; b < stop - 1e-9; b += 0.03 / spb) beats.push(b);
      let last: Record<string, number> | null = null;
      for (const b of beats.sort((x, y) => x - y)) { const now = knobs(fx, lanes, b); if (!last || Object.keys(now).some((k) => now[k] !== last![k])) node.set(now, p.meta, time(b)); last = now; }
    }
    node.beat?.(fx.p, p.meta, from, stop, at);
    if (!(ctx instanceof OfflineAudioContext)) voices.push({ stop: (x) => node.hush(x), end: time(stop) + 0.1 });
  }
  for (const r of p.regions) {
    const t = tracks.get(r.track);
    const out = mix.channels.get(r.track)?.input;
    if (!t || !out || r.mute || r.start >= to || r.start + regionBeats(r, p.meta) <= from) continue;
    if (r.type === "audio") {
      if (r.start < from && !first) continue;
      const buffer = buffers.get(r.asset);
      if (!buffer) continue;
      const skip = Math.max(0, (from - r.start) * spb);
      const when = Math.max(at, time(r.start));
      const dur = Math.min(r.duration - skip, (end - Math.max(from, r.start)) * spb);
      if (dur <= 0.002) continue;
      const src = new AudioBufferSourceNode(ctx, { buffer });
      const g = new GainNode(ctx, { gain: r.gain });
      const fadeIn = Math.max(0.003, r.fadeIn);
      const fadeOut = Math.max(0.003, r.fadeOut);
      if (skip < fadeIn) {
        g.gain.setValueAtTime(r.gain * (skip / fadeIn), when);
        g.gain.linearRampToValueAtTime(r.gain, when + fadeIn - skip);
      }
      const fo = when + Math.max(0, r.duration - skip - fadeOut);
      if (fo < when + dur) { g.gain.setValueAtTime(r.gain, Math.max(fo, when + Math.max(0, fadeIn - skip))); g.gain.linearRampToValueAtTime(0, when + r.duration - skip); }
      src.connect(g).connect(out);
      src.start(when, r.offset + skip, dur);
      src.onended = () => g.disconnect();
      voices.push({ stop: (x) => { g.gain.cancelScheduledValues(x); g.gain.setTargetAtTime(0, x, 0.004); src.stop(x + 0.03); }, end: when + dur + 0.1 });
    } else {
      for (const n of played(r, t.play, p.meta, t.kind)) {
        const s = r.start + n.s;
        if (n.s >= r.length || s < from || s >= to) continue;
        if (n.c !== undefined && dice(s, n.p) >= n.c) continue;
        const l = Math.min(n.l, r.length - n.s, end - s) * spb;
        const v = t.kind === "drums" ? hitPad(mix, t, buffers, n.p, n.v, time(s)) : playNote(mix, t, buffers, n.p, n.v, time(s), l);
        voices.push({ stop: v.stop, end: v.end ?? time(s) + l + 10 });
      }
    }
  }
  return voices;
}

/** What a key plays by hand, including the chord a track may be set to. */
export function playKey(mix: Mixer, t: Track, buffers: Buffers, meta: Meta, pitch: number, vel: number, at: number): Voice {
  const all = voicing(pitch, t.play, meta).map((p, i) => playNote(mix, t, buffers, p, vel, at + i * (t.play?.strum ?? 0) * secPerBeat(meta)));
  return { stop: (x, fast) => { for (const v of all) v.stop(x, fast); } };
}

const STANDIN: Record<string, string> = { "rec-grand": "grand", "rec-upright": "grand", "rec-egrand": "grand", "rec-tines": "epiano", "rec-reeds": "epiano", "rec-pianet": "epiano", "rec-nylon": "nylon", "rec-808": "sub", "rec-bass": "bass" };
/** Plays an instrument note: a synth sound, or the user's own sample at a new speed. */
export function playNote(mix: Mixer, t: Track, buffers: Buffers, pitch: number, vel: number, at: number, dur?: number): Voice {
  const { ctx } = mix;
  const out = mix.channels.get(t.id)!.input;
  // Until a recording has loaded, playing along uses the closest built-in sound. Exports always wait.
  if (!isReady(t.sound) && STANDIN[t.sound]) return playSynth(ctx, out, STANDIN[t.sound], pitch, vel, at, dur, t.tweak);
  if (SAMPLED[t.sound] && !SAMPLED[t.sound].kit) return playSampled(ctx, out, SAMPLED[t.sound], pitch, vel, at, dur, t.tweak);
  if (t.sound !== "sample" || !t.sample) return playSynth(ctx, out, t.sound, pitch, vel, at, dur, t.tweak);
  const buffer = buffers.get(t.sample.asset);
  if (!buffer) return { stop: () => {} };
  const { root, start, end } = t.sample;
  const src = new AudioBufferSourceNode(ctx, { buffer, playbackRate: 2 ** ((pitch - root) / 12) });
  const g = new GainNode(ctx, { gain: 0 });
  g.gain.setValueAtTime(0, at);
  g.gain.linearRampToValueAtTime(vel, at + 0.003);
  src.connect(g).connect(out);
  src.start(at, start, Math.max(0.01, end - start));
  src.onended = () => g.disconnect();
  const stop = (x: number, fast = false) => { const r = fast ? 0.005 : 0.05; holdAt(g.gain, x, at, 0.003, vel); g.gain.setTargetAtTime(0, x, r); src.stop(x + r * 6); };
  if (dur !== undefined) stop(at + Math.max(dur, 0.01));
  return { stop };
}

export function hitPad(mix: Mixer, t: Track, buffers: Buffers, pad: number, vel: number, at: number): Voice {
  const out = mix.channels.get(t.id)!.input;
  const own = t.pads?.[pad];
  const buffer = own && buffers.get(own.asset);
  // A recorded kit borrows a built-in sound for any drum it doesn't have.
  if (!own && SAMPLED[t.sound]?.kit && isReady(t.sound) && SAMPLED[t.sound].zones.some((z) => z.pad === pad)) return playSampled(mix.ctx, out, SAMPLED[t.sound], pad, vel, at, undefined, undefined, pad);
  if (!own) return playDrum(mix.ctx, out, t.sound, pad, vel, at);
  if (!buffer) return { stop: () => {} };
  const src = new AudioBufferSourceNode(mix.ctx, { buffer });
  const g = new GainNode(mix.ctx, { gain: vel });
  src.connect(g).connect(out);
  const len = (own.end ?? buffer.duration) - (own.start ?? 0);
  if (own.end !== undefined) { g.gain.setValueAtTime(vel, at + Math.max(0, len - 0.005)); g.gain.linearRampToValueAtTime(0, at + len); }
  src.start(at, own.start ?? 0, len);
  src.onended = () => g.disconnect();
  return { end: at + len + 0.1, stop: (x, fast) => { if (fast) { g.gain.setTargetAtTime(0, x, 0.005); src.stop(x + 0.03); } } };
}
