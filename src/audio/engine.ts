import { SAMPLED, isReady, loadSound, loadSounds, playSampled } from "./sampled.ts";
import { type Voice, playDrum } from "./instruments.ts";
import { Mixer, PREVIEW, hitPad, loadWorklets, playKey, schedule } from "./graph.ts";
import { RATE, buffers, makeBuffer } from "./files.ts";
import { type Lane, type MidiRegion, type Project, type Track, projectBeats, secPerBeat } from "./model.ts";
import { type TakeChunk, db } from "../lib/db.ts";

const LOOK = 0.25;
const LATENCY_KEY = "latency-ms";
const FIREFOX = navigator.userAgent.includes("Firefox/");

type Capture = {
  take: string; lag: number; track: string; start: number; t0: number; chunks: { at: number; ch: Float32Array[] }[];
  node: AudioWorkletNode; src: MediaStreamAudioSourceNode; stream: MediaStream; monitor: GainNode; done: Promise<void>;
};
export type Recording = { take: string; track: string; start: number; offset: number; duration: number; buffer: AudioBuffer };
export type InputOptions = { deviceId?: string; monitor: boolean; cancelled: () => boolean };

class Engine {
  ctx: AudioContext | null = null;
  mixer: Mixer | null = null;
  playing = false;
  metronome = false;
  /** True while notes are being recorded, so the song keeps rolling past its last clip. */
  performing = false;
  onStop: () => void = () => {};
  /** The mic was unplugged, or its access was taken away, while recording. */
  onMicLost: () => void = () => {};
  private project: Project | null = null;
  private voices: Voice[] = [];
  private segments: { time: number; beat: number }[] = [];
  private cursor = { time: 0, beat: 0, first: true };
  private rest = 0;
  private timer: Worker | null = null;
  private ready: Promise<void> | null = null;
  private capture: Capture | null = null;
  private held = new Map<number, Voice>();
  private click: GainNode | null = null;

  /** Must first run inside a click or key press; browsers block sound before that. */
  async start() {
    await (this.ready ??= this.boot());
    if (this.ctx!.state !== "running") await this.ctx!.resume();
  }
  private async boot() {
    const ctx = new AudioContext({ latencyHint: "interactive", sampleRate: RATE });
    this.ctx = ctx;
    await loadWorklets(ctx);
    this.mixer = new Mixer(ctx);
    this.click = new GainNode(ctx, { gain: 0.5 });
    this.click.connect(ctx.destination);
    if (this.project) this.mixer.update(this.project);
    // A worker's timer keeps ticking in background tabs, where page timers are slowed to once a second.
    this.timer = new Worker(URL.createObjectURL(new Blob(["setInterval(()=>postMessage(0),40)"], { type: "text/javascript" })));
    this.timer.onmessage = () => this.tick();
  }

  /** With `soft`, clip changes are picked up as playback reaches them instead of restarting the sound. */
  setProject(p: Project | null, soft = false) {
    const prev = this.project;
    this.project = p;
    if (!p) { this.stop(); return; }
    void loadSounds(p).catch(() => {});
    this.mixer?.update(p, undefined, this.position(prev ?? p), this.playing);
    if (!this.playing || !prev || soft) return;
    const timing = prev.meta.bpm !== p.meta.bpm || prev.meta.loop !== p.meta.loop;
    const sounds = prev.tracks !== p.tracks && p.tracks.some((t) => { const o = prev.tracks.find((x) => x.id === t.id); return !o || o.sound !== t.sound || o.pads !== t.pads || o.sample !== t.sample || o.auto !== t.auto; });
    if (!this.capture && (prev.regions !== p.regions || timing || sounds)) this.resync(this.position(prev));
  }
  refresh() { if (this.playing && !this.capture) this.resync(this.position()); }

  position(p = this.project): number {
    if (!this.playing || !this.ctx || !p) return this.rest;
    const now = this.ctx.currentTime - this.outLatency();
    let seg = this.segments[0];
    for (const s of this.segments) if (s.time <= now) seg = s;
    return Math.max(0, seg.beat + Math.max(0, now - seg.time) / secPerBeat(p.meta));
  }
  /** In Firefox, reading outputLatency can lock up the tab for good, most often while a mic is open, so it gets a typical figure. */
  private outLatency() { return FIREFOX ? 0.04 : this.ctx!.outputLatency || this.ctx!.baseLatency || 0; }
  get countingIn() { return this.playing && !!this.ctx && this.ctx.currentTime < this.segments[0].time; }
  get untilStart() { return this.countingIn ? this.segments[0].time - this.ctx!.currentTime : 0; }

  private silence() {
    const t = this.ctx!.currentTime;
    for (const v of this.voices) v.stop(t, true);
    this.voices = [];
  }
  private resync(beat: number, delay = 0.04) {
    this.silence();
    const time = this.ctx!.currentTime + delay;
    this.segments = [{ time, beat }];
    this.cursor = { time, beat, first: true };
    this.tick();
  }

  private asked = 0;
  private waiting = false;
  async play(countIn = 0) {
    const ask = ++this.asked;
    this.waiting = true;
    await this.start();
    // Recorded sounds get a few seconds to arrive, so a song never starts with parts missing.
    if (this.project && !this.project.tracks.every((t) => isReady(t.sound))) await Promise.race([loadSounds(this.project).catch(() => {}), new Promise((r) => setTimeout(r, 5000))]);
    if (ask !== this.asked) return;
    this.waiting = false;
    if (!this.project) return;
    const p = this.project;
    const { loop } = p.meta;
    if (loop.on && this.rest >= loop.end) this.rest = loop.start;
    this.playing = true;
    const lead = countIn * secPerBeat(p.meta);
    const t = this.ctx!.currentTime + 0.05;
    for (let i = 0; i < countIn; i++) this.tock(t + i * secPerBeat(p.meta), i % p.meta.beats === 0);
    this.resync(this.rest, 0.05 + lead);
  }
  /** Calls off a start that's still waiting for its sounds. */
  private callOff() { this.asked++; if (!this.waiting) return; this.waiting = false; this.onStop(); }
  pause() {
    if (!this.playing) return this.callOff();
    this.rest = this.position();
    this.playing = false;
    this.silence();
    this.settle();
    this.onStop();
  }
  /** Puts automated controls where they belong at the playhead while nothing is playing. */
  private settle() { if (this.project) this.mixer?.update(this.project, undefined, this.rest, false); }
  stop() {
    const was = this.playing;
    if (!was) this.callOff();
    this.playing = false;
    this.rest = 0;
    if (was) { this.silence(); this.settle(); this.onStop(); }
  }
  seek(beat: number) {
    this.rest = Math.max(0, beat);
    if (this.playing && !this.capture) this.resync(this.rest);
    else if (!this.playing) this.settle();
  }

  private tock(at: number, accent: boolean) {
    const o = new OscillatorNode(this.ctx!, { frequency: accent ? 1760 : 1100 });
    const g = new GainNode(this.ctx!, { gain: 0 });
    g.gain.setValueAtTime(accent ? 0.7 : 0.45, at);
    g.gain.exponentialRampToValueAtTime(0.001, at + 0.05);
    o.connect(g).connect(this.click!);
    o.start(at); o.stop(at + 0.06);
  }

  private tick() {
    const p = this.project;
    if (!this.playing || !p || !this.mixer) return;
    const now = this.ctx!.currentTime;
    const spb = secPerBeat(p.meta);
    const loop = !this.capture && p.meta.loop.on && p.meta.loop.end - p.meta.loop.start > 0.1 ? p.meta.loop : null;
    const c = this.cursor;
    if (c.time < now - 0.1) { c.beat += (now - c.time) / spb; c.time = now; c.first = true; } // The device slept; catch up.
    while (c.time < now + LOOK) {
      const inside = loop && c.beat < loop.end - 1e-6;
      const to = Math.min(c.beat + 0.1 / spb, inside ? loop.end : Infinity);
      this.voices.push(...schedule(this.mixer, p, buffers, c.beat, to, c.time, c.first, inside ? loop.end : Infinity));
      if (this.metronome) for (let b = Math.ceil(c.beat - 1e-6); b < to - 1e-6; b++) this.tock(c.time + (b - c.beat) * spb, b % p.meta.beats === 0);
      c.time += (to - c.beat) * spb;
      c.beat = to;
      c.first = false;
      if (inside && to >= loop.end) { c.beat = loop.start; c.first = true; this.segments.push({ time: c.time, beat: loop.start }); }
    }
    if (this.segments.length > 8) this.segments.splice(0, this.segments.length - 4);
    // Only sounds that have finished are forgotten; a long clip has to stay reachable or it couldn't be paused.
    if (this.voices.length > 600) this.voices = this.voices.filter((v) => (v.end ?? Infinity) > now - 0.2);
    if (!loop && !this.capture && !this.performing && this.position() > projectBeats(p) + p.meta.beats) { this.stop(); }
  }

  // ---- Playing notes by hand ----
  async noteOn(t: Track, pitch: number, vel = 0.85) {
    await this.start();
    this.noteOff(pitch);
    const ch = this.mixer!.channels.get(t.id);
    if (!ch) return;
    const at = this.ctx!.currentTime;
    if (t.kind === "drums") hitPad(this.mixer!, t, buffers, pitch, vel, at);
    else this.held.set(pitch, playKey(this.mixer!, t, buffers, this.project!.meta, pitch, vel, at));
  }
  noteOff(pitch: number) {
    this.held.get(pitch)?.stop(this.ctx!.currentTime);
    this.held.delete(pitch);
  }
  async previewKit(kit: string) {
    await Promise.all([this.start(), loadSound(kit)]);
    const t = this.ctx!.currentTime + 0.02;
    [0, 4, 1, 4].forEach((pad, i) => SAMPLED[kit]?.kit ? playSampled(this.ctx!, this.mixer!.bus, SAMPLED[kit], pad, 0.8, t + i * 0.16, undefined, undefined, pad) : playDrum(this.ctx!, this.mixer!.bus, kit, pad, 0.8, t + i * 0.16));
  }

  private audition: Voice[] = [];
  /** Plays a loop once at the song's tempo, over whatever is running, without adding it. Resolves with its length in seconds, or nothing if something else was asked for while it loaded. */
  async preview(t: Track, r: MidiRegion) {
    this.hush();
    const ask = this.heard;
    await Promise.all([this.start(), loadSound(t.sound)]);
    if (ask !== this.heard) return;
    const p = this.project!;
    const c = this.mixer!.preview();
    const own = { ...t, id: PREVIEW };
    c.update(own, p.meta, true, 0, false);
    this.audition = schedule(this.mixer!, { ...p, meta: { ...p.meta, fx: undefined }, tracks: [own], regions: [{ ...r, track: PREVIEW, start: 0 }] }, buffers, 0, r.length, this.ctx!.currentTime + 0.05, true);
    return r.length * secPerBeat(p.meta);
  }
  private heard = 0;
  hush() { this.heard++; if (this.ctx) for (const v of this.audition) v.stop(this.ctx.currentTime, true); this.audition = []; }

  /** Hands a volume or pan control to the user while they move it live. */
  hold(track: string, lane: Lane, on: boolean) {
    const c = this.mixer?.channels.get(track);
    if (!c || c.held.has(lane) === on) return;
    if (on) { c.held.add(lane); c.param(lane).cancelScheduledValues(this.ctx!.currentTime); } else c.held.delete(lane);
  }

  // ---- Recording ----
  /** Every mic has its own delay, so each keeps its own figure. One saved before that was so still counts for the rest. */
  latencyFor(mic: string): number | null { const v = localStorage.getItem(`${LATENCY_KEY}:${mic}`) ?? localStorage.getItem(LATENCY_KEY); return v === null ? null : Number(v); }
  setLatency(mic: string, v: number | null) {
    if (v !== null) return localStorage.setItem(`${LATENCY_KEY}:${mic}`, String(v));
    localStorage.removeItem(`${LATENCY_KEY}:${mic}`);
    localStorage.removeItem(LATENCY_KEY);
  }
  /** The real id of the mic behind a stream. Chrome says "default" for the system's choice. */
  async micId(stream: MediaStream): Promise<string> {
    const { deviceId = "", groupId } = stream.getAudioTracks()[0].getSettings();
    if (deviceId !== "default" && deviceId !== "communications") return deviceId;
    const all = await navigator.mediaDevices.enumerateDevices();
    return all.find((d) => d.kind === "audioinput" && d.groupId === groupId && d.deviceId !== "default" && d.deviceId !== "communications")?.deviceId ?? deviceId;
  }

  /** Opens the chosen mic, or the system's default if it isn't plugged in. */
  async openMic(deviceId?: string): Promise<MediaStream> {
    // Browsers hide the microphone on pages that aren't secure.
    if (!navigator.mediaDevices) throw new Error("Recording needs a secure page. Open the site with https.");
    // Call-style processing ruins music, so it's all off.
    const open = (id?: string) => navigator.mediaDevices.getUserMedia({ audio: { deviceId: id ? { exact: id } : undefined, echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: { ideal: 2 } } });
    try {
      return await open(deviceId);
    } catch (e) {
      const { name } = e as Error;
      if (deviceId && (name === "OverconstrainedError" || name === "NotFoundError")) return this.openMic();
      throw new Error(name === "NotAllowedError" ? "Microphone access is blocked. Allow it from the address bar, then try again."
        : name === "NotReadableError" || name === "AbortError" ? "That microphone is being used by another app, or stopped responding."
        : "No microphone found. Plug one in and try again.");
    }
  }

  /** Resolves with the microphone in use, or null if it was cancelled while the browser was still opening it. */
  async record(track: Track, projectId: string, countIn: number, opts: InputOptions): Promise<string | null> {
    await this.start();
    const ctx = this.ctx!;
    const stream = await this.openMic(opts.deviceId);
    const d = await db, id = await this.micId(stream);
    if (opts.cancelled()) { stream.getTracks().forEach((t) => t.stop()); return null; }
    const mic = stream.getAudioTracks()[0];
    mic.addEventListener("ended", () => { if (this.capture?.stream === stream) this.onMicLost(); });
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "recorder", { numberOfOutputs: 1 });
    const monitor = new GainNode(ctx, { gain: opts.monitor ? 1 : 0 });
    src.connect(node).connect(ctx.destination); // The recorder outputs silence; connecting it keeps it running.
    const input = this.mixer!.channels.get(track.id)?.input;
    if (input) src.connect(monitor).connect(input);
    const take = crypto.randomUUID();
    const start = this.rest;
    const chunks: Capture["chunks"] = [];
    const lag = this.latency(stream, id);
    let seq = 0, finish = () => {};
    const done = new Promise<void>((r) => (finish = r));
    const cap: Capture = { take, lag, track: track.id, start, t0: Infinity, chunks, node, src, stream, monitor, done };
    node.port.onmessage = (e) => {
      if (e.data === "done") return finish();
      chunks.push(e.data);
      const at = e.data.at / ctx.sampleRate;
      if (at + 0.2 > cap.t0) void d.put("takes", { take, seq: seq++, project: projectId, track: track.id, start, offset: Math.max(0, cap.t0 + lag - at), sr: ctx.sampleRate, ch: e.data.ch } satisfies TakeChunk).catch(() => {});
    };
    this.capture = cap;
    await this.play(countIn);
    if (this.capture !== cap) { this.pause(); return null; }
    cap.t0 = this.segments[0].time;
    return id;
  }

  private latency(stream: MediaStream, id: string) {
    const ms = this.latencyFor(id);
    if (ms !== null) return ms / 1000;
    const s = stream.getAudioTracks()[0]?.getSettings() as MediaTrackSettings & { latency?: number };
    return this.outLatency() + (s?.latency ?? 0.01);
  }

  async finishRecording(): Promise<Recording | null> {
    const c = this.capture;
    if (!c) return null;
    const ctx = this.ctx!;
    const end = ctx.currentTime;
    c.node.port.postMessage("stop");
    await Promise.race([c.done, new Promise((r) => setTimeout(r, 600))]);
    const { lag } = c;
    c.src.disconnect(); c.node.disconnect(); c.monitor.disconnect();
    c.stream.getTracks().forEach((t) => t.stop());
    this.capture = null;
    const back = c.start;
    this.pause();
    this.rest = back;
    if (!c.chunks.length || end - c.t0 < 0.1) { await clearTake(c.take); return null; }
    const first = c.chunks[0].at;
    const last = c.chunks.at(-1)!;
    const from = Math.max(first, Math.round((c.t0 + lag) * ctx.sampleRate));
    const n = last.at + last.ch[0].length - from;
    if (n <= 0) { await clearTake(c.take); return null; }
    const out = [new Float32Array(n), new Float32Array(n)];
    // Blocks are placed by timestamp, so a dropout leaves a gap instead of shifting everything after it.
    for (const k of c.chunks) for (let ch = 0; ch < 2; ch++) {
      const o = k.at - from;
      if (o + k.ch[ch].length <= 0) continue;
      out[ch].set(o < 0 ? k.ch[ch].subarray(-o) : k.ch[ch], Math.max(0, o));
    }
    const buffer = makeBuffer(out, ctx.sampleRate);
    return { take: c.take, track: c.track, start: c.start, offset: 0, duration: Math.min(buffer.duration, end - c.t0), buffer };
  }

  /** Plays clicks through the speakers and times how long they take to come back through the mic. */
  async calibrate(deviceId?: string): Promise<number> {
    await this.start();
    const ctx = this.ctx!;
    const stream = await this.openMic(deviceId), id = await this.micId(stream);
    const src = ctx.createMediaStreamSource(stream);
    const node = new AudioWorkletNode(ctx, "recorder");
    const chunks: Capture["chunks"] = [];
    node.port.onmessage = (e) => { if (e.data !== "done") chunks.push(e.data); };
    src.connect(node).connect(ctx.destination);
    const t0 = ctx.currentTime + 0.4;
    for (let i = 0; i < 6; i++) this.tock(t0 + i * 0.5, true);
    await new Promise((r) => setTimeout(r, 3900));
    node.port.postMessage("stop"); src.disconnect(); node.disconnect(); stream.getTracks().forEach((t) => t.stop());
    const first = chunks[0]?.at ?? 0;
    const x = new Float32Array(chunks.reduce((n, c) => Math.max(n, c.at - first + c.ch[0].length), 0));
    for (const c of chunks) x.set(c.ch[0], c.at - first);
    const found: number[] = [];
    for (let i = 0; i < 6; i++) {
      const s = Math.round((t0 + i * 0.5) * ctx.sampleRate) - first;
      let peak = 0;
      const seg = x.subarray(s, s + Math.round(ctx.sampleRate * 0.45));
      for (const v of seg) peak = Math.max(peak, Math.abs(v));
      const hit = seg.findIndex((v) => Math.abs(v) > peak * 0.4);
      if (peak > 0.01 && hit >= 0) found.push((hit / ctx.sampleRate) * 1000);
    }
    found.sort((a, b) => a - b);
    const mid = found[Math.floor(found.length / 2)];
    if (found.length < 4 || found.filter((f) => Math.abs(f - mid) < 12).length < 4) throw new Error("Couldn't hear the clicks. Turn it up, hold the mic close to your headphones or speaker, and try again.");
    this.setLatency(id, Math.round(mid));
    return Math.round(mid);
  }
}
export const engine = new Engine();

export async function clearTake(take: string) {
  const d = await db;
  await d.delete("takes", IDBKeyRange.bound([take, 0], [take, Infinity]));
}
/** Takes left behind by a crash or a closed tab. */
export async function lostTakes(project: string) {
  const all = (await (await db).getAll("takes")).filter((c) => c.project === project);
  const by = Map.groupBy(all, (c) => c.take);
  return [...by.values()].map((cs) => {
    cs.sort((a, b) => a.seq - b.seq);
    const join = (k: number) => { const o = new Float32Array(cs.reduce((n, c) => n + c.ch[k].length, 0)); let i = 0; for (const c of cs) { o.set(c.ch[k], i); i += c.ch[k].length; } return o; };
    const buffer = makeBuffer([join(0), join(1)], cs[0].sr);
    const offset = Math.min(cs[0].offset, buffer.duration / 2);
    return { take: cs[0].take, track: cs[0].track, start: cs[0].start, offset, duration: buffer.duration - offset, buffer } satisfies Recording;
  });
}
