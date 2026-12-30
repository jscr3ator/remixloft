import { type Note, type Project, type Track, newProject, newTrack, uid } from "../audio/model.ts";
import { makeFx } from "../audio/fx.ts";

/** The song on the front page. public/demo holds each part, rendered from this project by our own mixer. */
export type PartId = "drums" | "bass" | "keys" | "guitar" | "marimba" | "sax" | "record";
type Part = { id: PartId; name: string; track: string; sound: string; color: number; volume: number; pan: number; fx: () => Track["fx"]; notes: Note[] };

export const BPM = 84, BEATS = 32;
/** Pushes the notes between beats a little late, so it leans back. */
const sw = (b: number) => { const f = Math.round((b % 1) * 4) / 4; return b + (f === 0.5 ? 0.09 : f ? 0.045 : 0); };
const CHORDS = [[53, 57, 60, 64], [53, 57, 59, 64], [52, 55, 59, 62], [52, 55, 57, 60], [53, 57, 59, 62], [53, 56, 59, 62], [55, 59, 60, 64], [55, 57, 60, 64]];
const ROOTS = [38, 31, 36, 29, 35, 28, 33, 33];
const bars = (f: (bar: number, at: number) => Note[]) => Array.from({ length: 8 }, (_, i) => f(i, i * 4)).flat();
const hits = (at: number, p: number, steps: number[], v: number | number[], l = 0.25) => steps.map((s, i) => ({ p, s: at + sw(s), l, v: Array.isArray(v) ? v[i % v.length] : v }));
const tune = (rows: [number, number, number, number?][]) => rows.map(([s, p, l, v = 0.72]) => ({ s: sw(s), p, l, v }));

export const PARTS: Part[] = [
  { id: "drums", name: "Drums", track: "Drums", sound: "rec-kit", color: 0, volume: 0.78, pan: 0, fx: () => [makeFx("reverb", { mix: 10 })],
    notes: bars((b, at) => [...hits(at, 0, b % 2 ? [0, 1.75, 2.5] : [0, 2.5], [0.86, 0.55, 0.74]), ...hits(at, 1, [1, 3], [0.7, 0.76]), ...hits(at, 1, b % 2 ? [2.25, 3.75] : [], 0.2), ...hits(at, 4, [0, 0.5, 1, 1.5, 2, 2.5, 3], [0.62, 0.36, 0.52, 0.34]), ...hits(at, b === 7 ? 5 : 4, [3.5], 0.42)]) },
  { id: "bass", name: "Upright bass", track: "Bass", sound: "rec-upright-bass", color: 2, volume: 0.86, pan: 0, fx: () => [makeFx("comp")],
    notes: bars((b, at) => { const r = ROOTS[b], next = ROOTS[(b + 1) % 8], step = next > r ? next - 1 : next + 1; return [{ p: r, s: at, l: 1.3, v: 0.84 }, { p: r + 12, s: at + sw(1.5), l: 0.35, v: 0.56 }, { p: b === 4 ? r + 6 : r + 7, s: at + 2, l: 1.1, v: 0.72 }, { p: step, s: at + sw(3.5), l: 0.4, v: 0.62 }]; }) },
  { id: "keys", name: "Electric piano", track: "Keys", sound: "rec-tines", color: 1, volume: 0.66, pan: -0.18, fx: () => [makeFx("chorus", { mix: 24 }), makeFx("reverb", { mix: 18 })],
    notes: bars((b, at) => ([[0, 1.35, 0.6], [1.5, 0.35, 0.42], [2.5, 1.3, 0.52]] as const).flatMap(([s, l, v]) => CHORDS[b].map((p, i) => ({ p, s: at + sw(s) + i * 0.012, l, v: v + i * 0.02 })))) },
  { id: "guitar", name: "Nylon guitar", track: "Guitar", sound: "rec-nylon", color: 3, volume: 0.7, pan: 0.34, fx: () => [makeFx("reverb", { mix: 20 })],
    notes: bars((b, at) => { const c = CHORDS[b].map((p) => p + 12); return (b % 2 ? [[0.5, 0], [1, 1], [1.5, 2], [2, 3], [3, 2], [3.5, 1]] : [[2, 3], [2.5, 2], [3.5, 1]]).map(([s, i]) => ({ p: c[i], s: at + sw(s), l: 0.9, v: 0.5 + (i % 2) * 0.1 })); }) },
  { id: "marimba", name: "Marimba", track: "Marimba", sound: "rec-marimba", color: 4, volume: 0.86, pan: -0.42, fx: () => [makeFx("delay", { mix: 14 }), makeFx("reverb", { mix: 16 })],
    notes: bars((b, at) => { const c = CHORDS[b].map((p) => p + 24); return [[0.5, 0], [0.75, 2], [1.5, 3], [2.25, 1], [2.75, 2], [3.5, 0]].map(([s, i]) => ({ p: c[i], s: at + sw(s), l: 0.3, v: 0.46 + (i === 3 ? 0.14 : 0) })); }) },
  { id: "sax", name: "Sax", track: "Sax", sound: "rec-sax", color: 6, volume: 0.76, pan: 0.1, fx: () => [makeFx("delay", { mix: 14 }), makeFx("reverb", { mix: 28 })],
    notes: tune([[0.5, 69, 0.95], [1.5, 72, 0.45], [2, 76, 1.8, 0.8], [4.5, 74, 0.45], [5, 71, 1.2], [6.5, 69, 0.45], [7, 67, 0.9], [8, 71, 2.6, 0.76], [12.5, 69, 0.45], [13, 72, 0.45], [13.5, 76, 1.3, 0.8], [15, 79, 0.85, 0.84], [16, 77, 1.4, 0.82], [17.5, 76, 0.45], [18, 74, 1.6], [20.5, 74, 0.45], [21, 71, 0.45], [21.5, 68, 1.3], [23, 71, 0.9], [24, 72, 0.5], [24.5, 71, 0.45], [25, 69, 3.4, 0.68], [30.5, 64, 0.45, 0.6], [31, 67, 0.85, 0.66]]) },
  { id: "record", name: "Pad", track: "Pad", sound: "pad", color: 5, volume: 0.42, pan: 0, fx: () => [makeFx("filter", { type: 0, freq: 1800, q: 0.5 }), makeFx("reverb", { mix: 34 })],
    notes: bars((b, at) => [CHORDS[b][0], CHORDS[b][2], CHORDS[b][3]].map((p) => ({ p, s: at, l: 3.9, v: 0.5 }))) },
];

/** The same song as an ordinary project, with the mix someone made on the front page. */
export function demoProject(mix: Partial<Record<PartId, { volume: number; mute: boolean; solo: boolean }>> = {}): Project {
  const p = newProject("Corner Table");
  const tracks = PARTS.map((x, i): Track => ({ ...newTrack(x.id === "drums" ? "drums" : "instrument", i, x.track, x.sound, x.fx()), color: x.color, pan: x.pan, volume: x.volume, ...mix[x.id] }));
  return {
    ...p, meta: { ...p.meta, bpm: BPM, key: 9, scale: "minor", loop: { on: true, start: 0, end: BEATS } },
    tracks,
    regions: tracks.map((t, i) => ({ id: uid(), type: "midi", track: t.id, name: PARTS[i].track, start: 0, length: BEATS, notes: PARTS[i].notes })),
  };
}
