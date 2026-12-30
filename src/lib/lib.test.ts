import { describe, expect, it } from "vitest";
import { audioToNotes, denoise, detectPitch, detectTempo, pitchShift, splitCentre, stretch } from "./dsp.ts";
import { parseMidi, toMidi } from "./midi.ts";
import { type MidiRegion, applyOps, diff, flatten, laneAt, layMove, mapAssets, newProject, newTrack, unflatten } from "../audio/model.ts";
import { opsSchema } from "../../shared/sync.ts";

const SR = 44100;
const sine = (hz: number, sec: number, amp = 0.5) => Float32Array.from({ length: SR * sec }, (_, i) => amp * Math.sin((2 * Math.PI * hz * i) / SR));
const noise = (sec: number, amp: number) => Float32Array.from({ length: SR * sec }, () => (Math.random() * 2 - 1) * amp);

describe("audio tools", () => {
  it("finds pitch", () => {
    for (const hz of [82.4, 220, 440, 880]) expect(detectPitch(sine(hz, 0.1), SR)).toBeCloseTo(hz, -0.5);
    expect(detectPitch(new Float32Array(4096), SR)).toBe(0);
  });
  it("shifts pitch by the right interval and keeps the length", () => {
    const [y] = pitchShift([sine(220, 1)], 12, SR);
    expect(y.length / SR).toBeCloseTo(1, 1);
    expect(detectPitch(y.subarray(10000, 14096), SR)).toBeGreaterThan(432);
    expect(detectPitch(y.subarray(10000, 14096), SR)).toBeLessThan(448);
  });
  it("stretches time without moving pitch", () => {
    const [y] = stretch([sine(330, 1)], 1.5, SR);
    expect(y.length).toBe(Math.floor(SR * 1.5));
    expect(Math.abs(detectPitch(y.subarray(20000, 24096), SR) - 330)).toBeLessThan(4);
  });
  it("transcribes a melody", () => {
    const x = new Float32Array(SR * 1.5);
    [261.63, 329.63, 392].forEach((hz, i) => x.set(sine(hz, 0.45), Math.round(i * 0.5 * SR)));
    const n = audioToNotes(x, SR, 120);
    expect(n.map((k) => k.p)).toEqual([60, 64, 67]);
    expect(n[1].s).toBeCloseTo(1, 0);
  });
  it("lowers noise far more than the voice", () => {
    const x = noise(2, 0.02);
    sine(440, 1).forEach((v, i) => (x[i + SR / 2] += v));
    const [y] = denoise([x]);
    const level = (z: Float32Array) => 10 * Math.log10(z.reduce((a, v) => a + v * v, 0) / z.length);
    const drop = (from: number, to: number) => level(x.slice(from, to)) - level(y.slice(from, to));
    expect(drop(4096, SR / 3)).toBeGreaterThan(12);
    expect(Math.abs(drop(SR * 0.7, SR * 1.3))).toBeLessThan(1);
  });
  it("separates centre from sides", () => {
    const v = sine(800, 1), l = sine(500, 1), r = sine(1300, 1);
    const { centre, sides } = splitCentre(v.map((x, i) => x + l[i]), v.map((x, i) => x + r[i]), SR);
    const at = (x: Float32Array, hz: number) => { let a = 0, b = 0; for (let i = 8000; i < 36000; i++) { a += x[i] * Math.sin((2 * Math.PI * hz * i) / SR); b += x[i] * Math.cos((2 * Math.PI * hz * i) / SR); } return Math.hypot(a, b); };
    expect(at(centre[0], 800)).toBeGreaterThan(at(centre[0], 500) * 5);
    expect(at(sides[0], 500)).toBeGreaterThan(at(sides[0], 800) * 5);
  });
  it("guesses tempo", () => {
    const x = new Float32Array(SR * 12);
    for (let b = 0; b < 24; b++) x.set(noise(0.04, 0.6), Math.round(b * (60 / 124) * SR));
    expect(Math.abs(detectTempo(x, SR) - 124)).toBeLessThan(2);
  });
});

describe("project format", () => {
  const p = newProject("Test");
  const keys = newTrack("instrument", 0, "Keys", "piano");
  const drums = newTrack("drums", 1, "Drums", "studio");
  const midi = (track: string, notes: MidiRegion["notes"]): MidiRegion => ({ id: track + "r", track, name: "x", type: "midi", start: 4, length: 4, notes });
  p.tracks = [keys, drums];
  p.regions = [midi(keys.id, [{ p: 60, s: 0, l: 1, v: 0.8 }, { p: 64, s: 1.5, l: 0.5, v: 0.5 }]), midi(drums.id, [{ p: 1, s: 1, l: 0.25, v: 1 }])];

  it("round-trips MIDI", () => {
    const f = parseMidi(toMidi(p, p.tracks).buffer);
    expect(f.bpm).toBeCloseTo(120, 1);
    expect(f.tracks.map((t) => [t.name, t.drums])).toEqual([["Keys", false], ["Drums", true]]);
    expect(f.tracks[0].notes.map((n) => [n.p, n.s, n.l])).toEqual([[60, 4, 1], [64, 5.5, 0.5]]);
    expect(f.tracks[1].notes[0].p).toBe(1);
  });
  it("syncs edits as small operations", () => {
    const a = flatten(p);
    const edited = { ...p, tracks: p.tracks.map((t) => (t.id === keys.id ? { ...t, volume: 0.2 } : t)), regions: p.regions.slice(0, 1) };
    const ops = diff(a, flatten(edited));
    expect(ops.map((o) => o[0]).sort()).toEqual([`r:${drums.id}r`, `t:${keys.id}`]);
    expect(opsSchema.safeParse([...ops, ...diff(new Map(), a)]).success).toBe(true);
    const back = unflatten(applyOps(a, ops), p.meta);
    expect(back.tracks[0].volume).toBe(0.2);
    expect(back.regions).toHaveLength(1);
  });
  it("drops clips whose track someone else deleted", () => {
    const m = applyOps(flatten(p), [[`t:${drums.id}`, null]]);
    expect(unflatten(m, p.meta).regions.map((r) => r.track)).toEqual([keys.id]);
  });
  it("rewrites every audio reference, including takes and pads", () => {
    const q = { tracks: [{ ...drums, pads: { 0: { asset: "a", name: "k" } } }], regions: [{ id: "r", track: "t", name: "n", type: "audio" as const, start: 0, asset: "b", offset: 0, duration: 1, gain: 1, fadeIn: 0, fadeOut: 0, takes: [{ asset: "c", offset: 0, duration: 1 }] }] };
    expect(JSON.stringify(mapAssets(q, (x) => x.toUpperCase()))).toMatch(/"A".*|"B".*"C"/);
  });
});

describe("automation", () => {
  it("reads straight lines between points and holds the ends", () => {
    const pts: [number, number][] = [[4, 0], [8, 1]];
    expect([0, 4, 6, 8, 99].map((b) => laneAt(pts, b))).toEqual([0, 0, 0.5, 1, 1]);
  });
  it("replaces only what a recorded move covers and thins straight runs", () => {
    const move = Array.from({ length: 41 }, (_, i): [number, number] => [4 + i / 10, i / 40]);
    expect(layMove([[0, 0.5], [6, 0.9], [12, 0.2]], move)).toEqual([[0, 0.5], [4, 0], [8, 1], [12, 0.2]]);
  });
});

describe("steady tempo", () => {
  const hits = (secs: number, at: number[]) => { const x = new Float32Array(SR * secs); for (const t of at) for (let i = 0; i < 2000 && t * SR + i < x.length; i++) x[Math.floor(t * SR) + i] += Math.sin(i * 0.3) * Math.exp(-i / 400) * 0.6; return x; };
  it("isn't fooled by offbeats", () => {
    // Kick on 1 and the "and" of 2, snare on 2 and 4: easy to mistake for 112.
    const beat = 60 / 84, x = hits(12, Array.from({ length: 4 }, (_, bar) => [0, 1, 1.75, 2.5, 3].map((b) => (bar * 4 + b) * beat)).flat());
    expect(Math.abs(detectTempo(x, SR) - 84)).toBeLessThan(2);
  });
  it("finds none in scattered hits", () => {
    let seed = 11; const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    expect(detectTempo(hits(20, Array.from({ length: 40 }, () => random() * 19)), SR)).toBeNaN();
  });
  it("rejects silence, a tone, noise and short clips", () => {
    let seed = 5;
    const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    const tone = Float32Array.from({ length: SR * 8 }, (_, i) => Math.sin(2 * Math.PI * 440 * i / SR) * 0.5);
    const noise = Float32Array.from({ length: SR * 8 }, () => random() * 2 - 1);
    for (const x of [new Float32Array(SR * 8), tone, noise, new Float32Array(SR * 2)]) expect(Number.isNaN(detectTempo(x, SR))).toBe(true);
  });
});
