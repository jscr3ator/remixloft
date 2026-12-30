import type { Op } from "../../shared/sync.ts";

/** Clip and note positions are in beats. Audio lengths are in seconds, so tempo changes never warp a recording. */
/** `c` is the chance a note plays, from 0 to 1. Missing means always. */
export type Note = { p: number; s: number; l: number; v: number; c?: number };
export type Take = { asset: string; offset: number; duration: number };
type RegionBase = { id: string; track: string; name: string; start: number; mute?: boolean };
export type AudioRegion = RegionBase & Take & { type: "audio"; gain: number; fadeIn: number; fadeOut: number; takes?: Take[] };
export type MidiRegion = RegionBase & { type: "midi"; length: number; notes: Note[] };
export type Region = AudioRegion | MidiRegion;

export type FxType = "eq" | "comp" | "gate" | "drive" | "chorus" | "delay" | "reverb" | "filter" | "tune" | "voice"
  | "eqx" | "phaser" | "flanger" | "pulse" | "sweep" | "crush" | "width" | "deess" | "limit" | "pingpong" | "punch";
export type Fx = { id: string; type: FxType; on: boolean; p: Record<string, number> };
export type TrackKind = "audio" | "instrument" | "drums";
export type Track = {
  id: string; order: number; name: string; kind: TrackKind; color: number;
  volume: number; pan: number; mute: boolean; solo: boolean;
  /** Synth preset or drum kit id. */
  sound: string;
  /** Sampler: the user's own audio on numbered pads, replacing the kit sound there. */
  pads?: Record<number, { asset: string; name: string; start?: number; end?: number }>;
  /** An instrument made from the user's own audio. Used when `sound` is "sample". `start` and `end` are seconds. */
  sample?: Sample;
  /** Volume and pan moves over time, in beat order. A lane with points replaces the fixed setting. */
  auto?: Partial<Record<Lane, Point[]>>;
  fx: Fx[];
  /** Effect knobs over time, keyed by effect id and knob, each point from 0 to 1 across the knob's range. */
  autoFx?: Record<string, Point[]>;
  /** The track this one plays into instead of the main output. Any track can act as a group. */
  out?: string;
  /** Copies sent to other tracks, by track id, from 0 to 1. */
  sends?: Record<string, number>;
  /** Dips this track whenever another one plays. */
  duck?: { from: string; amount: number; release: number };
  /** Changes how notes are played without changing the notes. */
  play?: Play;
  /** Adjusts a built-in instrument. */
  tweak?: Tweak;
};
export type Play = { swing?: number; swingGrid?: number; loose?: number; fit?: boolean; chord?: number; strum?: number; arp?: number; arpRate?: number; arpOct?: number; gate?: number; echo?: number; echoRate?: number };
export type Tweak = { tone?: number; reso?: number; attack?: number; release?: number; wide?: number; sub?: number; octave?: number };
export type Marker = { id: string; at: number; name: string };
export type Sample = { asset: string; name: string; root: number; start: number; end: number };
export type Lane = "volume" | "pan";
export type Point = [beat: number, value: number];
export type Meta = {
  title: string; bpm: number; beats: number; key: number; scale: Scale;
  loop: { on: boolean; start: number; end: number };
  volume: number; master: string; notes: string;
  /** Song sections, each running to the next one. */
  markers?: Marker[];
  /** Effects on the whole mix, before mastering. */
  fx?: Fx[];
};
export type Project = {
  id: string; meta: Meta; tracks: Track[]; regions: Region[]; updatedAt: number;
  cloudId?: string; forkedFrom?: string; parentPost?: string;
};

export const MAX_TRACKS = 32;
export const uid = () => crypto.randomUUID().slice(0, 13).replace("-", "");

export const LINES = [
  { name: "Amber", hex: "#f2a531" }, { name: "Violet", hex: "#9d82ff" }, { name: "Teal", hex: "#35c4d3" }, { name: "Coral", hex: "#ff7a60" },
  { name: "Green", hex: "#4ccb7f" }, { name: "Blue", hex: "#639dff" }, { name: "Pink", hex: "#f074bb" }, { name: "Slate", hex: "#a3b3c2" },
];

export const NOTE_NAMES = ["C", "C♯", "D", "E♭", "E", "F", "F♯", "G", "A♭", "A", "B♭", "B"];
export const noteName = (p: number) => `${NOTE_NAMES[p % 12]}${Math.floor(p / 12) - 1}`;
export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11], minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10], phrygian: [0, 1, 3, 5, 7, 8, 10], lydian: [0, 2, 4, 6, 7, 9, 11], mixolydian: [0, 2, 4, 5, 7, 9, 10], locrian: [0, 1, 3, 5, 6, 8, 10],
  "harmonic minor": [0, 2, 3, 5, 7, 8, 11], "melodic minor": [0, 2, 3, 5, 7, 9, 11],
};
export type Scale = keyof typeof SCALES;
/** The closest plain key, for parts written only in major and minor. */
export const plainScale = (s: Scale): "major" | "minor" => (SCALES[s][2] === 4 ? "major" : "minor");
export const inScale = (p: number, m: Pick<Meta, "key" | "scale">) => SCALES[m.scale].includes((((p - m.key) % 12) + 12) % 12);
export const keyName = (m: Pick<Meta, "key" | "scale">) => `${NOTE_NAMES[m.key]} ${m.scale}`;

export const newProject = (title = "Untitled"): Project => ({
  id: uid(),
  meta: { title, bpm: 120, beats: 4, key: 0, scale: "major", loop: { on: false, start: 0, end: 16 }, volume: 0.9, master: "none", notes: "" },
  tracks: [], regions: [], updatedAt: Date.now(),
});

export const newTrack = (kind: TrackKind, order: number, name: string, sound = "", fx: Fx[] = []): Track => ({
  id: uid(), order, name, kind, color: order % LINES.length, volume: 0.8, pan: 0, mute: false, solo: false, sound, fx,
});

/** The value of an automation lane at a beat, in a straight line between points. */
export const laneAt = (pts: Point[], beat: number) => {
  let i = 0;
  while (i < pts.length && pts[i][0] <= beat) i++;
  if (!i) return pts[0][1];
  if (i === pts.length) return pts[i - 1][1];
  const [a, b] = [pts[i - 1], pts[i]];
  return a[1] + ((b[1] - a[1]) * (beat - a[0])) / (b[0] - a[0]);
};
/** Swaps everything a recorded move covers for the move itself, dropping points that sit on a straight line. */
export const layMove = (old: Point[], move: Point[]): Point[] => {
  const from = move[0][0], to = move.at(-1)![0];
  const thin: Point[] = [];
  move.forEach((p, i) => { const a = thin.at(-1), b = move[i + 1]; if (!a || !b || Math.abs(laneAt([a, b], p[0]) - p[1]) > 0.004) thin.push(p); });
  return [...old.filter((p) => p[0] < from), ...thin, ...old.filter((p) => p[0] > to)];
};

export const secPerBeat = (m: Pick<Meta, "bpm">) => 60 / m.bpm;
export const regionBeats = (r: Region, m: Pick<Meta, "bpm">) => (r.type === "midi" ? r.length : r.duration / secPerBeat(m));
export const projectBeats = (p: Project) => p.regions.reduce((e, r) => Math.max(e, r.start + regionBeats(r, p.meta)), 0);

export const assetsOf = (p: Pick<Project, "tracks" | "regions">) => {
  const s = new Set<string>();
  for (const r of p.regions) if (r.type === "audio") for (const t of [r, ...(r.takes ?? [])]) s.add(t.asset);
  for (const t of p.tracks) for (const a of [...Object.values(t.pads ?? {}), ...(t.sample ? [t.sample] : [])]) s.add(a.asset);
  return [...s];
};

export const mapAssets = <T extends Pick<Project, "tracks" | "regions">>(p: T, f: (id: string) => string): T => ({
  ...p,
  regions: p.regions.map((r) => (r.type === "audio" ? { ...r, asset: f(r.asset), takes: r.takes?.map((t) => ({ ...t, asset: f(t.asset) })) } : r)),
  tracks: p.tracks.map((t) => (t.pads || t.sample ? {
    ...t,
    ...(t.pads ? { pads: Object.fromEntries(Object.entries(t.pads).map(([k, v]) => [k, { ...v, asset: f(v.asset) }])) } : {}),
    ...(t.sample ? { sample: { ...t.sample, asset: f(t.sample.asset) } } : {}),
  } : t)),
});

// Edits replace objects rather than mutate them, so an unchanged object keeps its cached JSON.
const cache = new WeakMap<object, string>();
const json = (o: object) => { let s = cache.get(o); if (!s) cache.set(o, (s = JSON.stringify(o))); return s; };

/** Splits a project into keyed entities for syncing and undo. See worker/rooms.ts. */
export const flatten = (p: Pick<Project, "meta" | "tracks" | "regions">) => {
  const m = new Map<string, string>([["meta", json(p.meta)]]);
  for (const t of p.tracks) m.set(`t:${t.id}`, json(t));
  for (const r of p.regions) m.set(`r:${r.id}`, json(r));
  return m;
};
export const unflatten = (m: Map<string, string>, fallback: Meta): Pick<Project, "meta" | "tracks" | "regions"> => {
  const tracks: Track[] = [];
  const regions: Region[] = [];
  for (const [k, v] of m) {
    if (k.startsWith("t:")) tracks.push(JSON.parse(v));
    else if (k.startsWith("r:")) regions.push(JSON.parse(v));
  }
  const ids = new Set(tracks.map((t) => t.id));
  return {
    meta: m.has("meta") ? JSON.parse(m.get("meta")!) : fallback,
    tracks: tracks.sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1)),
    regions: regions.filter((r) => ids.has(r.track)),
  };
};
export const diff = (from: Map<string, string>, to: Map<string, string>): Op[] => {
  const ops: Op[] = [];
  for (const [k, v] of to) if (from.get(k) !== v) ops.push([k, v]);
  for (const k of from.keys()) if (!to.has(k)) ops.push([k, null]);
  return ops;
};
export const applyOps = (m: Map<string, string>, ops: Op[]) => {
  const out = new Map(m);
  for (const [k, v] of ops) v === null ? out.delete(k) : out.set(k, v);
  return out;
};

// ---- Routing ----
/** Everything a track's sound reaches: its output, its sends, and tracks that dip when it plays. */
const next = (p: Pick<Project, "tracks">, id: string) => {
  const t = p.tracks.find((x) => x.id === id);
  return [...(t?.out ? [t.out] : []), ...Object.keys(t?.sends ?? {}), ...p.tracks.filter((x) => x.duck?.from === id).map((x) => x.id)];
};
export const reaches = (p: Pick<Project, "tracks">, from: string, to: string, seen = new Set<string>()): boolean => {
  if (from === to) return true;
  if (seen.has(from)) return false;
  seen.add(from);
  return next(p, from).some((id) => reaches(p, id, to, seen));
};
/** Drops connections to missing tracks, and any that would feed a track back into itself, which two people editing at once could make. */
export const safeRoutes = (tracks: Track[]): Track[] => {
  if (!tracks.some((t) => t.out || t.sends || t.duck)) return tracks;
  const has = new Set(tracks.map((t) => t.id));
  let done: Track[] = tracks.map((t) => ({ ...t, out: undefined, sends: undefined, duck: undefined }));
  const add = (i: number, change: Partial<Track>, from: string, to: string) => {
    if (has.has(from) && has.has(to) && !reaches({ tracks: done }, to, from)) done = done.map((t, k) => (k === i ? { ...t, ...change } : t));
  };
  tracks.forEach((t, i) => {
    if (t.out) add(i, { out: t.out }, t.id, t.out);
    for (const [to, v] of Object.entries(t.sends ?? {})) add(i, { sends: { ...done[i].sends, [to]: v } }, t.id, to);
    if (t.duck) add(i, { duck: t.duck }, t.duck.from, t.id);
  });
  return done;
};
/** Which tracks are heard. Soloing a track keeps its group on, and soloing a group keeps what feeds it on. */
export const heard = (tracks: Track[], only?: string): Set<string> => {
  const by = new Map(tracks.map((t) => [t.id, t]));
  const feeds = (t: Track) => [...(t.out ? [t.out] : []), ...Object.keys(t.sends ?? {})];
  const down = (id: string, s: Set<string>) => { if (s.has(id)) return; s.add(id); const t = by.get(id); if (t) for (const n of feeds(t)) down(n, s); };
  const up = (id: string, s: Set<string>) => { if (s.has(id)) return; s.add(id); for (const t of tracks) if (feeds(t).includes(id)) up(t.id, s); };
  const lead = only ? [only] : tracks.filter((t) => t.solo).map((t) => t.id);
  if (!lead.length) return new Set(tracks.filter((t) => !t.mute).map((t) => t.id));
  const on = new Set<string>();
  for (const id of lead) { const d = new Set<string>(), u = new Set<string>(); down(id, d); up(id, u); for (const x of [...d, ...u]) on.add(x); }
  return new Set([...on].filter((id) => only ? id === only || !by.get(id)!.mute : !by.get(id)!.mute));
};
