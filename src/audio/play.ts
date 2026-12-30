import { type Meta, type MidiRegion, type Note, type Play, type TrackKind, SCALES, inScale } from "./model.ts";

type Key = Pick<Meta, "key" | "scale">;
/** The same number from 0 to 1 for the same inputs, so "random" timing in an export matches what was heard. */
export const dice = (a: number, b = 0) => { const x = Math.sin(a * 127.1 + b * 311.7 + 74.7) * 43758.5453; return x - Math.floor(x); };

export const toScale = (p: number, m: Key) => { for (let d = 0; d < 7; d++) { if (inScale(p - d, m)) return p - d; if (inScale(p + d, m)) return p + d; } return p; };
/** Moves a note by steps of the song's scale. */
export const byScale = (p: number, steps: number, m: Key) => {
  const base = toScale(p, m), sc = SCALES[m.scale], rel = base - m.key, oct = Math.floor(rel / 12), i = sc.indexOf(rel - oct * 12) + steps;
  return m.key + 12 * (oct + Math.floor(i / 7)) + sc[((i % 7) + 7) % 7];
};

export const CHORDS = ["Single notes", "Triad", "Seventh", "Fifth", "Octave", "Sus 2", "Sus 4", "Ninth"];
const STACKS = [[0], [0, 2, 4], [0, 2, 4, 6], [0, 4], [0, 7], [0, 1, 4], [0, 3, 4], [0, 2, 4, 6, 8]];
export const chordOn = (p: number, kind: number, m: Key) => (kind ? STACKS[kind].map((d) => (kind === 4 ? p + (d ? 12 : 0) : byScale(p, d, m))) : [p]);

export const ARPS = ["Off", "Up", "Down", "Up and down", "Random", "In order"];
export const RATES: [number, string][] = [[1, "1/4"], [0.5, "1/8"], [1 / 3, "1/8 triplet"], [0.25, "1/16"], [1 / 6, "1/16 triplet"], [0.125, "1/32"]];

/** What one key plays, for playing by hand. */
export const voicing = (p: number, play: Play | undefined, m: Key) => { const q = play?.fit ? toScale(p, m) : p; return [...new Set(chordOn(q, play?.chord ?? 0, m))].filter((x) => x >= 0 && x <= 127); };

/** Applies a track's playing style to a clip's notes. The clip itself never changes. */
export function perform(notes: Note[], play: Play | undefined, m: Key, kind: TrackKind, length: number): Note[] {
  if (!play) return notes;
  let out = notes;
  if (kind !== "drums") {
    if (play.fit || play.chord) out = out.flatMap((n) => voicing(n.p, play, m).map((p) => ({ ...n, p })));
    if (play.arp) out = arpeggiate(out, play, length);
    else if (play.strum) out = strum(out, play.strum);
  }
  const { swing = 0, swingGrid = 0.5, loose = 0, echo = 0, echoRate = 0.5 } = play;
  if (swing) out = out.map((n) => (Math.round(n.s / swingGrid) % 2 && Math.abs(n.s / swingGrid - Math.round(n.s / swingGrid)) < 0.2 ? { ...n, s: n.s + swingGrid * 0.5 * (swing / 100) } : n));
  if (loose) out = out.map((n, i) => ({ ...n, s: Math.max(0, n.s + (dice(n.s, i) - 0.5) * 0.08 * (loose / 100)), v: Math.min(1, Math.max(0.05, n.v * (1 + (dice(i, n.s) - 0.5) * 0.6 * (loose / 100)))) }));
  if (echo) out = out.flatMap((n) => Array.from({ length: echo + 1 }, (_, i) => ({ ...n, s: n.s + i * echoRate, v: n.v * 0.62 ** i }))).filter((n) => n.s < length);
  return out;
}
function arpeggiate(notes: Note[], play: Play, length: number) {
  const { arp = 1, arpRate = 0.25, arpOct = 1, gate = 80 } = play, out: Note[] = [];
  let k = 0;
  for (let i = 0; i * arpRate < length - 1e-6; i++) {
    const s = i * arpRate, held = notes.filter((n) => n.s <= s + 0.02 && n.s + n.l > s + 0.02);
    if (!held.length) { k = 0; continue; }
    const base = arp === 5 ? [...held].sort((a, b) => a.s - b.s) : [...held].sort((a, b) => a.p - b.p);
    let row = Array.from({ length: arpOct }, (_, o) => base.map((n) => ({ ...n, p: n.p + 12 * o }))).flat().filter((n) => n.p <= 127);
    if (arp === 2) row.reverse();
    if (arp === 3 && row.length > 2) row = [...row, ...row.slice(1, -1).reverse()];
    const n = arp === 4 ? row[Math.floor(dice(s, k) * row.length)] : row[k % row.length];
    out.push({ ...n, s, l: Math.max(0.02, (arpRate * gate) / 100) });
    k++;
  }
  return out;
}
/** Spreads notes that start together, low to high. */
export function strum(notes: Note[], by: number) {
  const groups = Map.groupBy(notes, (n) => Math.round(n.s * 48));
  return [...groups.values()].flatMap((g) => [...g].sort((a, b) => a.p - b.p).map((n, i) => { const d = Math.min(i * by, n.l * 0.8); return { ...n, s: n.s + d, l: n.l - d }; }));
}

const cache = new WeakMap<MidiRegion, { play: Play; key: string; notes: Note[] }>();
export function played(r: MidiRegion, play: Play | undefined, m: Key, kind: TrackKind): Note[] {
  if (!play) return r.notes;
  const key = `${m.key}${m.scale}`, had = cache.get(r);
  if (had?.play === play && had.key === key) return had.notes;
  const notes = perform(r.notes, play, m, kind, r.length);
  cache.set(r, { play, key, notes });
  return notes;
}

// ---- One-off changes to notes ----
type Around = { meta: Meta; step: number; length: number };
const span = (ns: Note[]) => ({ from: Math.min(...ns.map((n) => n.s)), to: Math.max(...ns.map((n) => n.s + n.l)) });
export const CHANGES: Record<string, { name: string; drums?: true; f: (ns: Note[], a: Around) => Note[] }> = {
  legato: { name: "Join notes", f: (ns) => ns.map((n) => { const next = Math.min(...ns.filter((x) => x.s > n.s + 0.01).map((x) => x.s)); return Number.isFinite(next) ? { ...n, l: next - n.s } : n; }) },
  short: { name: "Shorten notes", f: (ns) => ns.map((n) => ({ ...n, l: Math.max(0.05, n.l / 2) })) },
  strum: { name: "Strum chords", f: (ns) => strum(ns, 0.04) },
  chop: { name: "Chop to grid", drums: true, f: (ns, { step }) => ns.flatMap((n) => { const k = Math.max(1, Math.round(n.l / step)); return Array.from({ length: k }, (_, i) => ({ ...n, s: n.s + (i * n.l) / k, l: n.l / k })); }) },
  roll: { name: "Roll", drums: true, f: (ns, { step }) => ns.flatMap((n) => [0, 1, 2, 3].map((i) => ({ ...n, s: n.s + (i * step) / 4, l: Math.min(n.l, step / 4), v: n.v * (0.55 + i * 0.15) }))) },
  reverse: { name: "Reverse", drums: true, f: (ns) => { const { from, to } = span(ns); return ns.map((n) => ({ ...n, s: from + to - n.s - n.l })); } },
  invert: { name: "Flip upside down", f: (ns, { meta }) => { const ps = ns.map((n) => n.p), sum = Math.min(...ps) + Math.max(...ps); return ns.map((n) => ({ ...n, p: toScale(sum - n.p, meta) })); } },
  double: { name: "Twice as fast", drums: true, f: (ns) => { const { from } = span(ns); return ns.map((n) => ({ ...n, s: from + (n.s - from) / 2, l: n.l / 2 })); } },
  half: { name: "Half as fast", drums: true, f: (ns) => { const { from } = span(ns); return ns.map((n) => ({ ...n, s: from + (n.s - from) * 2, l: n.l * 2 })); } },
  fit: { name: "Fit to key", f: (ns, { meta }) => ns.map((n) => ({ ...n, p: toScale(n.p, meta) })) },
  harmony: { name: "Add harmony", f: (ns, { meta }) => [...ns, ...ns.map((n) => ({ ...n, p: byScale(n.p, 2, meta), v: n.v * 0.8 }))] },
  rise: { name: "Fade up", drums: true, f: (ns) => { const { from, to } = span(ns); return ns.map((n) => ({ ...n, v: 0.25 + 0.75 * ((n.s - from) / Math.max(0.01, to - from)) })); } },
  fall: { name: "Fade down", drums: true, f: (ns) => { const { from, to } = span(ns); return ns.map((n) => ({ ...n, v: 1 - 0.75 * ((n.s - from) / Math.max(0.01, to - from)) })); } },
  fill: { name: "Repeat to end of clip", drums: true, f: (ns, { step, length }) => { const { from, to } = span(ns), by = [0.25, 0.5, 1, 2, 4, 8, 16].find((x) => x >= to - from - 0.02) ?? Math.ceil((to - from) / step) * step, out: Note[] = []; for (let k = 0; from + k * by < length; k++) for (const n of ns) if (n.s + k * by < length) out.push({ ...n, s: n.s + k * by }); return out; } },
};

/** Spreads hits as evenly as they'll go over a number of steps. */
export const euclid = (hits: number, steps: number, turn = 0) => Array.from({ length: steps }, (_, i) => (((((i - turn) % steps) + steps) % steps) * hits) % steps < hits);

const some = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
/** Starting points written from music theory, in the song's key. */
export const IDEAS: Record<string, { name: string; f: (a: Around) => Note[] }> = {
  chords: { name: "Chords", f: ({ meta, length }) => { const minor = SCALES[meta.scale][2] === 3, prog = some(minor ? [[0, 5, 2, 6], [0, 3, 5, 4], [0, 5, 3, 4], [0, 6, 5, 6]] : [[0, 4, 5, 3], [5, 3, 0, 4], [0, 5, 3, 4], [0, 3, 0, 4]]), root = 48 + meta.key, out: Note[] = [];
    for (let b = 0, i = 0; b < length; b += meta.beats, i++) for (const d of [0, 2, 4, ...(Math.random() < 0.4 ? [6] : [])]) { const p = byScale(root, prog[i % 4] + d, meta); out.push({ p: p > 69 + meta.key / 2 ? p - 12 : p, s: b, l: Math.min(meta.beats, length - b), v: 0.75 }); }
    return out; } },
  melody: { name: "Melody", f: ({ meta, step, length }) => { let d = some([0, 2, 4]); const out: Note[] = [], bar = meta.beats;
    const shape: number[] = []; for (let s = 0; s < bar; ) { shape.push(s); s += some([step * 2, step * 2, step * 4, step * 3]); }
    for (let b = 0; b < length; b += bar) shape.forEach((s, i) => { if (b + s >= length || Math.random() < 0.15) return; const strong = Math.abs(s % 1) < 0.01; d = Math.max(-3, Math.min(9, d + some([-2, -1, -1, 0, 1, 1, 2]))); if (strong && i === 0) d = some([0, 2, 4]); out.push({ p: byScale(60 + meta.key, d, meta), s: b + s, l: Math.max(step, (shape[i + 1] ?? bar) - s), v: strong ? 0.9 : 0.7 }); });
    return out; } },
  bass: { name: "Bass line", f: ({ meta, length }) => { const prog = some([[0, 5, 3, 4], [0, 0, 5, 4], [0, 3, 0, 4]]), hits = some([[0, 1.5, 2.5], [0, 0.75, 2, 3.5], [0, 2, 3], [0, 1, 2, 3]]), out: Note[] = [];
    for (let b = 0, i = 0; b < length; b += meta.beats, i++) for (const h of hits) if (h < meta.beats && b + h < length) out.push({ p: byScale(36 + meta.key, prog[i % 4], meta) + (h && Math.random() < 0.2 ? 12 : 0), s: b + h, l: 0.45, v: h ? 0.75 : 0.95 });
    return out; } },
};
