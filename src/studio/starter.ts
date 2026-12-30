import { uniqueTrackName } from "./names.ts";
import { type MidiRegion, type Project, SCALES, newTrack } from "../audio/model.ts";
import { makeFx } from "../audio/fx.ts";
import { midiRegion } from "./store.ts";

type Style = { name: string; bpm: [number, number]; scale: "major" | "minor"; chords: number[][]; keys: string; bass: string; lead: string; kit: string; swing: number; beat: Record<number, string>; rhythm: number[]; bassline: number[] };
/** Chords are scale degrees. Beats are 16 steps: x = hit, o = soft hit, ? = sometimes. */
export const STYLES: Record<string, Style> = {
  trap: { name: "Trap", bpm: [134, 148], scale: "minor", chords: [[0, 5, 2, 6], [0, 3, 5, 4], [0, 0, 5, 6]], keys: "bell", bass: "rec-808", lead: "pluck", kit: "rec-kit-trap", swing: 0, beat: { 0: "x......x..x..?..", 1: "........x.......", 4: "x.x.x.xox.x.xxx.", 5: "..............?." }, rhythm: [0], bassline: [0, 1.75, 2.5] },
  lofi: { name: "Lo-fi", bpm: [72, 86], scale: "minor", chords: [[0, 3, 6, 2], [5, 4, 0, 0], [3, 4, 2, 5]], keys: "rec-tines", bass: "rec-upright-bass", lead: "rec-marimba", kit: "rec-kit", swing: 0.08, beat: { 0: "x......?..x.....", 1: "....x.......x...", 4: "x.o.x.o.x.o.x.o.", 11: "..?...?...?...?." }, rhythm: [0, 1.5], bassline: [0, 1.5, 2.5] },
  house: { name: "House", bpm: [120, 127], scale: "minor", chords: [[0, 5, 2, 6], [0, 2, 5, 3]], keys: "rec-egrand", bass: "rec-bass", lead: "pluck", kit: "rec-kit-house", swing: 0, beat: { 0: "x...x...x...x...", 2: "....x.......x...", 5: "..x...x...x...x.", 4: "o.o.o.o.o.o.o.o.", 11: "?.?.?.?.?.?.?.?." }, rhythm: [0, 0.75, 1.5, 2.5, 3.25], bassline: [0.5, 1.5, 2.5, 3.5] },
  pop: { name: "Pop", bpm: [98, 118], scale: "major", chords: [[0, 4, 5, 3], [5, 3, 0, 4], [0, 5, 3, 4]], keys: "rec-grand", bass: "rec-bass", lead: "lead", kit: "rec-kit", swing: 0, beat: { 0: "x.....x.x.......", 1: "....x.......x...", 4: "x.x.x.x.x.x.x.x.", 9: "" }, rhythm: [0, 1, 2, 3], bassline: [0, 1.5, 2, 3.5] },
  rnb: { name: "R&B", bpm: [64, 78], scale: "minor", chords: [[3, 4, 0, 0], [5, 6, 2, 0], [0, 3, 5, 4]], keys: "rec-tines", bass: "rec-808", lead: "choir", kit: "rec-kit-808", swing: 0.05, beat: { 0: "x.....x...x.....", 14: "....x.......x...", 4: "x.xox.x.x.xox.xo", 13: "...?......?....." }, rhythm: [0, 2.5], bassline: [0, 1.5, 2.75] },
  synth: { name: "Synthwave", bpm: [84, 108], scale: "minor", chords: [[0, 5, 2, 6], [0, 6, 5, 6]], keys: "pad", bass: "reese", lead: "super", kit: "rec-kit-house", swing: 0, beat: { 0: "x...x...x...x...", 1: "....x.......x...", 4: "x.x.x.x.x.x.x.x." }, rhythm: [0], bassline: [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5] },
};
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

/** Writes an eight-bar idea from music-theory rules. No loops are copied and no AI model is involved. */
export function startIdea(styleId: string, key: number, p: Project): Pick<Project, "meta" | "tracks" | "regions"> {
  const s = STYLES[styleId];
  const scale = SCALES[s.scale];
  const deg = (d: number, oct: number) => 12 * (oct + 1) + key + scale[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7);
  const prog = pick(s.chords);
  const order = p.tracks.length;
  const keys = newTrack("instrument", order, "Chords", s.keys, [makeFx("reverb", { mix: 22 })]);
  const bass = newTrack("instrument", order + 1, "Bass", s.bass);
  const drums = newTrack("drums", order + 2, "Drums", s.kit);
  const lead = newTrack("instrument", order + 3, "Melody", s.lead, [makeFx("delay", { mix: 22 }), makeFx("reverb", { mix: 20 })]);
  const names = [...p.tracks];
  for (const t of [drums, bass, keys, lead]) { t.name = uniqueTrackName(t.name, names); names.push(t); }
  keys.volume = 0.6; lead.volume = 0.5; bass.volume = 0.75;
  const N = { chords: [] as MidiRegion["notes"], bass: [] as MidiRegion["notes"], drums: [] as MidiRegion["notes"], lead: [] as MidiRegion["notes"] };
  const sw = (b: number) => b + (Math.round(b * 4) % 2 ? s.swing : 0);
  // A two-bar motif that repeats with small changes, which is what makes it sound written rather than random.
  const motif = Array.from({ length: 8 }, (_, i) => ({ s: i, on: Math.random() < 0.62, d: pick([0, 1, 2, 2, 4]), half: Math.random() < 0.35 }));
  for (let bar = 0; bar < 8; bar++) {
    const root = prog[bar % 4], at = bar * 4;
    s.rhythm.forEach((r, i) => { const end = s.rhythm[i + 1] ?? 4; for (const d of [0, 2, 4, 6]) N.chords.push({ p: deg(root + d, 3) + (deg(root + d, 3) > 67 ? -12 : 0), s: at + sw(r), l: (end - r) * 0.92, v: 0.55 + Math.random() * 0.1 }); });
    s.bassline.forEach((r, i) => N.bass.push({ p: deg(root + (i === s.bassline.length - 1 && bar % 2 ? 4 : 0), 1), s: at + sw(r), l: Math.max(0.3, ((s.bassline[i + 1] ?? 4) - r) * 0.85), v: 0.8 }));
    for (const [pad, steps] of Object.entries(s.beat)) [...steps].forEach((c, i) => {
      if (c === "." || (c === "?" && Math.random() < 0.5)) return;
      N.drums.push({ p: Number(pad), s: at + sw(i / 4), l: 0.25, v: c === "x" ? 0.85 + Math.random() * 0.1 : 0.45 });
    });
    if (bar >= 2) for (const m of motif) {
      if (Math.floor(m.s / 4) !== bar % 2 || !m.on) continue;
      N.lead.push({ p: deg(root + m.d + (bar >= 6 && Math.random() < 0.3 ? 1 : 0), 4), s: at + sw((m.s % 4) + (m.half ? 0.5 : 0)), l: m.half ? 0.45 : 0.8, v: 0.7 });
    }
  }
  const len = 32;
  return {
    meta: p.regions.length ? p.meta : { ...p.meta, key, scale: s.scale, beats: 4, bpm: Math.round(s.bpm[0] + Math.random() * (s.bpm[1] - s.bpm[0])), loop: { on: false, start: 0, end: len } },
    tracks: [...p.tracks, drums, bass, keys, lead].map((t, i) => ({ ...t, order: i, color: i < order ? t.color : i % 8 })),
    regions: [...p.regions, midiRegion(drums.id, "Drums", 0, len, N.drums), midiRegion(bass.id, "Bass", 0, len, N.bass), midiRegion(keys.id, "Chords", 0, len, N.chords), midiRegion(lead.id, "Melody", 0, len, N.lead)],
  };
}
