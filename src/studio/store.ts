import { uniqueTrackName } from "./names.ts";
import { create } from "zustand";
import type { Op } from "../../shared/sync.ts";
import { type AudioRegion, type Meta, type MidiRegion, type Project, type Lane, type Note, type Point, type Region, type Track, type TrackKind, MAX_TRACKS, type Marker, type Take, projectBeats, laneAt, layMove, regionBeats, applyOps, assetsOf, diff, flatten, newTrack, uid, unflatten } from "../audio/model.ts";
import { type Recording, clearTake, engine } from "../audio/engine.ts";
import { buffers, loadAsset, saveBuffer } from "../audio/files.ts";
import { played } from "../audio/play.ts";
import { render } from "../audio/render.ts";
import { onsets } from "../lib/dsp.ts";
import { db } from "../lib/db.ts";
import { attempt, toast } from "../lib/app.ts";

export type Panel = "clip" | "sound" | "style" | "fx" | "mixer" | "notes" | "chat" | "loops" | null;
type Entry = { back: Op[]; fwd: Op[]; key?: string; at: number };

type State = {
  project: Project | null;
  track: string | null;
  /** The clip being edited, and every selected clip (it's always one of them). */
  region: string | null;
  picked: string[];
  /** Selected notes in the open clip, by index. */
  notes: number[];
  /** Where editing keys apply: whichever of the two was clicked last. */
  area: "clips" | "notes";
  panel: Panel;
  playing: boolean;
  recording: string | null;
  metronome: boolean;
  countIn: boolean;
  monitor: boolean;
  /** Record notes into the clip already there, and round their timing to this many beats (0 leaves it alone). */
  overdub: boolean;
  tidy: number;
  /** Letter keys play the open instrument. */
  typing: boolean;
  follow: boolean;
  compact: boolean;
  /** Automation lane on show (volume, pan, or an effect knob as "effect:knob"), and whether live moves are written to it. */
  lane: string | null;
  armed: boolean;
  velocity: boolean;
  /** Notes from other tracks, faintly, behind the ones being edited. */
  ghosts: boolean;
  /** What one click adds in the note editor: a single note, or a chord. */
  stamp: number;
  dock: number;
  /** Note step and row size in the clip editor. */
  step: number;
  rows: number;
  deviceId: string;
  zoom: number;
  snap: number;
  busy: string | null;
  undo: Entry[];
  redo: Entry[];
  saved: boolean;
};
export const useStudio = create<State>(() => ({
  project: null, track: null, region: null, picked: [], notes: [], area: "clips", panel: null, playing: false, recording: null, metronome: false,
  overdub: true, tidy: 0, typing: true, follow: true, compact: false, lane: null, armed: false, velocity: false, step: 0.25, rows: 1, ghosts: true, stamp: 0, dock: Number(localStorage.getItem("dock")) || 0,
  countIn: true, monitor: false,
  deviceId: localStorage.getItem("mic") ?? "", zoom: 28, snap: 1, busy: null, undo: [], redo: [], saved: true,
}));
const { getState: get, setState: set } = useStudio;
// Choosing a clip anywhere selects just that clip, unless the change also says what's picked.
useStudio.subscribe((s, was) => {
  if (s.region === was.region) return;
  const fix: Partial<State> = { notes: [] };
  if (s.region ? !s.picked.includes(s.region) : s.picked.length) fix.picked = s.region ? [s.region] : [];
  set(fix);
});

let saveTimer = 0;
export async function persist() {
  clearTimeout(saveTimer);
  const p = get().project;
  if (!p) return;
  try {
    await (await db).put("projects", p);
    if (get().project === p) set({ saved: true });
  } catch {
    toast("This device is out of space, so changes aren't being saved. Export your project now.", true);
  }
}
/** Every project change goes through here: engine, autosave and sync all follow. */
export function setProject(p: Project, soft = false) {
  set({ project: p, saved: false });
  engine.setProject(p, soft);
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(persist, 500);
}
const withState = (p: Project, m: Map<string, string>): Project => ({ ...p, ...unflatten(m, p.meta), updatedAt: Date.now() });

/** Applies an undoable edit. Edits sharing a `key` within a second merge into one undo step, e.g. a knob drag. */
export function edit(fn: (p: Project) => Partial<Pick<Project, "meta" | "tracks" | "regions">>, key?: string, soft = false) {
  const { project: p, undo } = get();
  if (!p) return;
  const next = { ...p, ...fn(p), updatedAt: Date.now() };
  const a = flatten(p), b = flatten(next);
  const fwd = diff(a, b);
  if (!fwd.length) return;
  const back = diff(b, a);
  const last = undo.at(-1);
  const now = Date.now();
  if (key && last?.key === key && now - last.at < 1000) {
    const had = new Set(last.back.map((o) => o[0]));
    const merged: Entry = { key, at: now, back: [...last.back, ...back.filter((o) => !had.has(o[0]))], fwd: diff(new Map(), applyOps(new Map(last.fwd.filter((o): o is [string, string] => o[1] !== null)), fwd)).concat([...last.fwd, ...fwd].filter((o) => o[1] === null)) };
    set({ undo: [...undo.slice(0, -1), merged], redo: [] });
  } else set({ undo: [...undo.slice(-199), { back, fwd, key, at: now }], redo: [] });
  setProject(next, soft);
}
function travel(from: "undo" | "redo", to: "undo" | "redo", dir: "back" | "fwd") {
  const s = get();
  const e = s[from].at(-1);
  if (!e || !s.project || s.recording) return;
  set({ [from]: s[from].slice(0, -1), [to]: [...s[to], { ...e, at: 0 }], notes: [] } as Partial<State>);
  const next = withState(s.project, applyOps(flatten(s.project), e[dir]));
  setProject(next);
  const has = (id: string | null) => !!id && next.regions.some((r) => r.id === id);
  if (!has(s.region) || !s.picked.every(has)) { const picked = s.picked.filter(has); set({ picked, region: has(s.region) ? s.region : (picked.at(-1) ?? null) }); }
  if (!next.tracks.some((t) => t.id === s.track)) set({ track: next.tracks[0]?.id ?? null });
}
export const undo = () => travel("undo", "redo", "back");
export const redo = () => travel("redo", "undo", "fwd");

/** Takes in someone else's edits, or renamed assets, without touching undo order. */
export function applyRemote(m: Map<string, string>, rename?: Map<string, string>) {
  const { project: p, undo: u, redo: r } = get();
  if (!p) return;
  if (rename?.size) {
    const fix = (ops: Op[]) => ops.map(([k, v]) => [k, v && [...rename].reduce((s, [a, b]) => s.replaceAll(`"${a}"`, `"${b}"`), v)] as Op);
    const all = (es: Entry[]) => es.map((e) => ({ ...e, back: fix(e.back), fwd: fix(e.fwd) }));
    set({ undo: all(u), redo: all(r) });
  }
  const next = withState(p, m);
  setProject(next);
  void preload(next);
}

const preload = async (p: Project) => {
  const res = await Promise.allSettled(assetsOf(p).map(loadAsset));
  if (res.some((r) => r.status === "rejected")) toast("Some audio in this project couldn't be loaded.", true);
  set({}); // Redraw waveforms now their audio is here.
  engine.refresh();
  window.dispatchEvent(new Event("audio-loaded"));
};

export function openProject(p: Project) {
  engine.stop();
  rides.clear();
  set({ project: p, track: p.tracks[0]?.id ?? null, region: null, picked: [], notes: [], lane: null, armed: false, panel: null, undo: [], redo: [], playing: false, recording: null, saved: true });
  engine.setProject(p);
  void preload(p);
}
export async function closeProject() {
  if (get().recording) await stopRecording();
  if (!get().saved) await persist();
  engine.setProject(null);
  set({ project: null, playing: false });
}

// ---- Edits ----
export const setMeta = (m: Partial<Meta>, key?: string) => edit((p) => ({ meta: { ...p.meta, ...m } }), key);
export const setTrack = (id: string, t: Partial<Track>, key?: string) => edit((p) => ({ tracks: p.tracks.map((x) => (x.id === id ? { ...x, ...t } : x)) }), key && key + id);
export const setRegion = (id: string, r: Partial<AudioRegion> | Partial<MidiRegion>, key?: string) =>
  edit((p) => ({ regions: p.regions.map((x) => (x.id === id ? ({ ...x, ...r } as Region) : x)) }), key && key + id);

export function addTrack(kind: TrackKind, name: string, sound = "") {
  const p = get().project!;
  if (p.tracks.length >= MAX_TRACKS) { toast(`Projects hold up to ${MAX_TRACKS} tracks.`, true); return null; }
  const t = newTrack(kind, Math.max(-1, ...p.tracks.map((x) => x.order)) + 1, uniqueTrackName(name, p.tracks), sound);
  edit((q) => ({ tracks: [...q.tracks, t] }));
  set({ track: t.id, region: null });
  return t;
}
export function removeTrack(id: string) {
  // Anything routed to it goes back to the main output.
  const free = (t: Track): Track => {
    if (t.out !== id && !(id in (t.sends ?? {})) && t.duck?.from !== id) return t;
    const { [id]: _, ...sends } = t.sends ?? {};
    return { ...t, out: t.out === id ? undefined : t.out, sends, duck: t.duck?.from === id ? undefined : t.duck };
  };
  edit((p) => ({ tracks: p.tracks.filter((t) => t.id !== id).map(free), regions: p.regions.filter((r) => r.track !== id) }));
  set({ track: get().project!.tracks[0]?.id ?? null, region: null });
}
export function duplicateTrack(id: string) {
  const p = get().project!;
  const t = p.tracks.find((x) => x.id === id)!;
  if (p.tracks.length >= MAX_TRACKS) return;
  const nid = uid();
  edit((q) => ({
    tracks: [...q.tracks.map((x) => (x.order > t.order ? { ...x, order: x.order + 1 } : x)), { ...t, id: nid, name: uniqueTrackName(t.name, q.tracks), order: t.order + 1 }].sort((a, b) => a.order - b.order),
    regions: [...q.regions, ...q.regions.filter((r) => r.track === id).map((r) => ({ ...r, id: uid(), track: nid }))],
  }));
}
export const moveTrack = (id: string, by: number) => edit((p) => {
  const list = [...p.tracks];
  const i = list.findIndex((t) => t.id === id), j = Math.max(0, Math.min(list.length - 1, i + by));
  list.splice(j, 0, ...list.splice(i, 1));
  return { tracks: list.map((t, order) => (t.order === order ? t : { ...t, order })) };
});
export function addRegions(rs: Region[]) {
  edit((p) => ({ regions: [...p.regions, ...rs] }));
  set({ region: rs.at(-1)?.id ?? null, track: rs.at(-1)?.track ?? get().track });
}

// ---- Selected clips ----
const pickedRegions = () => { const { project, picked } = get(); return project!.regions.filter((r) => picked.includes(r.id)); };
export const pick = (ids: string[]) => { const r = get().project!.regions.find((x) => x.id === ids.at(-1)); set({ picked: ids, region: r?.id ?? null, area: "clips", ...(r ? { track: r.track } : {}) }); };
export const togglePick = (id: string) => { const { picked } = get(); pick(picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]); };
export function removePicked() {
  const { picked } = get();
  if (!picked.length) return;
  edit((p) => ({ regions: p.regions.filter((r) => !picked.includes(r.id)) }));
  set({ region: null });
}
let clips: { list: Region[]; from: number; to: number } | null = null;
export function copyPicked() {
  const list = pickedRegions();
  if (!list.length) return;
  const m = get().project!.meta;
  clips = { list, from: Math.min(...list.map((r) => r.start)), to: Math.max(...list.map((r) => r.start + regionBeats(r, m))) };
}
/** Pastes at the playhead. A single track's clips go to the selected track when it can hold them, otherwise back where they came from. */
export function pasteClips() {
  const p = get().project!;
  if (!clips) return toast("Copy a clip first.");
  const here = p.tracks.find((t) => t.id === get().track), one = clips.list.every((r) => r.track === clips!.list[0].track);
  const from = p.tracks.find((t) => t.id === clips!.list[0].track);
  const fits = one && here && (clips.list.every((r) => r.type === "audio") ? here.kind === "audio" : here.kind !== "audio" && (!from || (from.kind === "drums") === (here.kind === "drums")));
  const at = engine.position();
  const made = clips.list.map((r): Region => ({ ...r, id: uid(), track: fits ? here.id : r.track, start: at + r.start - clips!.from })).filter((r) => p.tracks.some((t) => t.id === r.track));
  if (!made.length) return toast("Pick a track of the same kind, then paste.");
  edit((q) => ({ regions: [...q.regions, ...made] }));
  pick(made.map((r) => r.id));
  if (!get().playing) engine.seek(at + clips.to - clips.from); // Paste again to continue where this one ends.
}
export function duplicatePicked() {
  const list = pickedRegions();
  if (!list.length) return;
  const m = get().project!.meta, from = Math.min(...list.map((r) => r.start)), to = Math.max(...list.map((r) => r.start + regionBeats(r, m)));
  const by = list.every((r) => r.type === "midi") ? to - from : Math.ceil(to - from - 1e-3);
  const made = list.map((r): Region => ({ ...r, id: uid(), start: r.start + by }));
  edit((q) => ({ regions: [...q.regions, ...made] }));
  pick(made.map((r) => r.id));
}
export function nudgePicked(beats: number) {
  const { picked } = get(), least = Math.min(...pickedRegions().map((r) => r.start));
  if (picked.length) edit((p) => ({ regions: p.regions.map((r) => (picked.includes(r.id) ? { ...r, start: r.start + Math.max(-least, beats) } : r)) }), "nudge");
}
/** Each half of a cut keeps its own part of every take, so the best bits of several can be picked piece by piece. */
const cutTakes = (takes: Take[] | undefined, from: number, to: number) => takes?.map((t) => ({ ...t, offset: t.offset + from, duration: Math.min(to, t.duration) - from })).filter((t) => t.duration > 0.05);
export const muteClips = () => { const { picked } = get(), on = pickedRegions().some((r) => !r.mute); if (picked.length) edit((p) => ({ regions: p.regions.map((r) => (picked.includes(r.id) ? { ...r, mute: on || undefined } : r)) })); };
/** Cuts the selected clips at the playhead, or whatever the current track has there. */
export function splitHere() {
  const { project, picked, track } = get(), at = engine.position();
  const under = project!.regions.filter((r) => r.start < at - 0.01 && r.start + regionBeats(r, project!.meta) > at + 0.01);
  const cut = under.filter((r) => (picked.length ? picked.includes(r.id) : r.track === track));
  if (!cut.length) return toast("Move the playhead inside a clip, then split.");
  const spb = 60 / project!.meta.bpm, right: string[] = [];
  const halves = (r: Region): Region[] => {
    const d = at - r.start, id = uid();
    right.push(id);
    return r.type === "midi"
      ? [{ ...r, length: d, notes: r.notes.filter((n) => n.s < d).map((n) => ({ ...n, l: Math.min(n.l, d - n.s) })) }, { ...r, id, start: at, length: r.length - d, notes: r.notes.filter((n) => n.s >= d).map((n) => ({ ...n, s: n.s - d })) }]
      : [{ ...r, duration: d * spb, fadeOut: 0, takes: cutTakes(r.takes, 0, d * spb) }, { ...r, id, start: at, offset: r.offset + d * spb, duration: r.duration - d * spb, fadeIn: 0, takes: cutTakes(r.takes, d * spb, Infinity) }];
  };
  edit((p) => ({ regions: p.regions.flatMap((r) => (cut.includes(r) ? halves(r) : [r])) }));
  pick(right);
}

// ---- Selected notes ----
export const openClip = () => { const { project, region } = get(); const r = project?.regions.find((x) => x.id === region); return r?.type === "midi" ? r : null; };
let copied: Note[] = [];
/** Changes the selected notes, or every note when none are selected. */
export function changeNotes(f: (n: Note) => Note, key?: string) {
  const r = openClip(), { notes } = get();
  if (r) setRegion(r.id, { notes: r.notes.map((n, i) => (!notes.length || notes.includes(i) ? f(n) : n)) }, key);
}
export function moveNotes(ds: number, dp: number) {
  const r = openClip(), { notes, project } = get();
  if (!r || !notes.length) return;
  const mine = notes.map((i) => r.notes[i]).filter(Boolean), drums = project!.tracks.find((t) => t.id === r.track)?.kind === "drums";
  const top = drums ? 15 : 108, low = drums ? 0 : 12;
  // The group stops together at the edges, so chords keep their shape.
  const s = Math.max(-Math.min(...mine.map((n) => n.s)), Math.min(ds, r.length - 0.05 - Math.max(...mine.map((n) => n.s))));
  if (mine.some((n) => n.p + dp > top || n.p + dp < low)) return;
  changeNotes((n) => ({ ...n, s: n.s + s, p: n.p + dp }), "keymove");
}
export function removeNotes() {
  const r = openClip(), { notes } = get();
  if (r && notes.length) { setRegion(r.id, { notes: r.notes.filter((_, i) => !notes.includes(i)) }); set({ notes: [] }); }
}
export function copyNotes() {
  const r = openClip(), list = r ? get().notes.map((i) => r.notes[i]).filter(Boolean) : [];
  if (list.length) { const from = Math.min(...list.map((n) => n.s)); copied = list.map((n) => ({ ...n, s: n.s - from })); }
}
/** Adds copies of notes to the open clip, making it longer if they need the room, and selects them. */
function putNotes(list: Note[], at: number) {
  const r = openClip();
  if (!r) return;
  const beats = get().project!.meta.beats, made = list.map((n) => ({ ...n, s: n.s + at }));
  const need = Math.max(...made.map((n) => n.s + Math.min(n.l, 0.25)));
  setRegion(r.id, { notes: [...r.notes, ...made], length: need > r.length ? Math.ceil(need / beats - 1e-6) * beats : r.length });
  set({ notes: made.map((_, i) => r.notes.length + i) });
}
export function pasteNotes() {
  const r = openClip();
  if (!r) return;
  if (!copied.length) return toast("Copy some notes first.");
  const at = engine.position() - r.start;
  if (at < 0 || at > r.length) return toast("Move the playhead inside this clip, then paste.");
  const step = get().step;
  putNotes(copied, Math.round(at / step) * step);
}
export function duplicateNotes() {
  const r = openClip(), list = r ? get().notes.map((i) => r.notes[i]).filter(Boolean) : [];
  if (!list.length) return;
  const { step } = get(), from = Math.min(...list.map((n) => n.s)), to = Math.max(...list.map((n) => n.s + n.l));
  putNotes(list, Math.max(step, Math.ceil((to - from) / step - 1e-6) * step));
}

// ---- Volume and pan over time ----
type Ride = { track: string; lane: Lane; pts: Point[] };
const rides = new Map<string, Ride>();
/** The one way faders and pan knobs change a track. Armed and playing, the move is recorded; otherwise an automated lane shifts as a whole. */
export function setLevel(id: string, lane: Lane, v: number) {
  const { armed, playing, project } = get();
  const t = project!.tracks.find((x) => x.id === id)!;
  if (armed && playing) {
    const key = id + lane, at = engine.position();
    let r = rides.get(key);
    if (r && at < r.pts.at(-1)![0]) { land(r); r = undefined; } // The loop came round.
    if (!r) rides.set(key, (r = { track: id, lane, pts: [] }));
    engine.hold(id, lane, true);
    r.pts.push([at, v]);
    set({ lane });
    return setTrack(id, { [lane]: v }, lane);
  }
  const pts = t.auto?.[lane], min = lane === "pan" ? -1 : 0, by = v - t[lane];
  setTrack(id, { [lane]: v, ...(pts?.length ? { auto: { ...t.auto, [lane]: pts.map(([b, x]): Point => [b, Math.min(1, Math.max(min, x + by))]) } } : {}) }, lane);
}
function land(r: Ride) {
  rides.delete(r.track + r.lane);
  const t = get().project?.tracks.find((x) => x.id === r.track);
  engine.hold(r.track, r.lane, false);
  if (t) setTrack(r.track, { auto: { ...t.auto, [r.lane]: layMove(t.auto?.[r.lane] ?? [], r.pts) } });
}
export const setLane = (id: string, lane: string, pts: Point[], key?: string) => {
  const t = get().project!.tracks.find((x) => x.id === id)!, sorted = [...pts].sort((a, b) => a[0] - b[0]);
  if (lane === "volume" || lane === "pan") return setTrack(id, { auto: { ...t.auto, [lane]: sorted } }, key);
  const { [lane]: _, ...rest } = t.autoFx ?? {};
  setTrack(id, { autoFx: sorted.length ? { ...rest, [lane]: sorted } : rest }, key);
};
export const levelNow = (t: Track, lane: Lane) => { const p = t.auto?.[lane]; return p?.length ? laneAt(p, engine.position()) : t[lane]; };
export const audioRegion = (track: string, asset: string, name: string, start: number, duration: number, offset = 0): AudioRegion =>
  ({ id: uid(), type: "audio", track, asset, name, start, duration, offset, gain: 1, fadeIn: 0, fadeOut: 0 });
export const midiRegion = (track: string, name: string, start: number, length: number, notes: MidiRegion["notes"] = []): MidiRegion =>
  ({ id: uid(), type: "midi", track, name, start, length, notes });

// ---- Groups, sections and turning things into audio ----
/** Volume at which a track passes sound through unchanged. */
const UNITY = 0.845;
/** Makes a track for others to play into, and connects one to it in the same step. */
export function addBus(name: string, fx: Track["fx"], join: (t: Track, id: string) => Partial<Track>, from: string) {
  const p = get().project!;
  if (p.tracks.length >= MAX_TRACKS) return toast(`Projects hold up to ${MAX_TRACKS} tracks.`, true);
  const bus = { ...newTrack("audio", Math.max(-1, ...p.tracks.map((x) => x.order)) + 1, uniqueTrackName(name, p.tracks), "", fx), volume: UNITY };
  edit((q) => ({ tracks: [...q.tracks.map((t) => (t.id === from ? { ...t, ...join(t, bus.id) } : t)), bus] }));
}
/** Turns a track into a recording of itself, effects included, and mutes the original. */
export const bounce = (id: string) => attempt(async () => {
  const p = get().project!, t = p.tracks.find((x) => x.id === id)!, mine = p.regions.filter((r) => r.track === id && !r.mute);
  if (!mine.length) throw new Error("There's nothing on this track to bounce.");
  if (p.tracks.length >= MAX_TRACKS) throw new Error(`Projects hold up to ${MAX_TRACKS} tracks.`);
  set({ busy: "Bouncing…" });
  try {
    const from = Math.min(...mine.map((r) => r.start)), to = Math.max(...mine.map((r) => r.start + regionBeats(r, p.meta)));
    const own = { ...p, tracks: p.tracks.map((x) => (x.id === id ? { ...x, out: undefined, sends: undefined } : x)) };
    const buf = await render(own, { only: id, raw: true, from, to }), peak = Math.max(1, ...Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c).reduce((m, v) => Math.max(m, Math.abs(v)), 0)));
    // Files can't hold anything over full volume, so a hot track is saved lower and turned back up in its clip.
    if (peak > 1) for (let c = 0; c < buf.numberOfChannels; c++) buf.getChannelData(c).forEach((v, i, a) => { a[i] = v / peak; });
    const asset = await saveBuffer(buf, `${t.name} bounced`);
    const made: Track = { ...newTrack("audio", t.order + 1, uniqueTrackName(`${t.name} audio`.slice(0, 40), get().project!.tracks)), color: t.color, volume: UNITY, out: t.out, sends: t.sends };
    edit((q) => ({
      tracks: [...q.tracks.map((x) => (x.id === id ? { ...x, mute: true } : x.order > t.order ? { ...x, order: x.order + 1 } : x)), made].sort((a, b) => a.order - b.order),
      regions: [...q.regions, { ...audioRegion(made.id, asset, `${t.name} audio`, from, buf.duration), gain: peak }],
    }));
    set({ track: made.id });
  } finally { set({ busy: null }); }
});
/** Writes a track's playing style into its clips as ordinary notes. */
export const printStyle = (id: string) => edit((p) => { const t = p.tracks.find((x) => x.id === id)!; return {
  tracks: p.tracks.map((x) => (x.id === id ? { ...x, play: undefined } : x)),
  regions: p.regions.map((r) => (r.track === id && r.type === "midi" ? { ...r, notes: played(r, t.play, p.meta, t.kind) } : r)),
}; });
/** Finds the hits in a clip and puts each on its own pad, with a clip that plays them back as they were. */
export function sliceToPads(r: AudioRegion) {
  const b = buffers.get(r.asset);
  if (!b) return toast("This clip's audio is still loading.");
  const p = get().project!, spb = 60 / p.meta.bpm, cuts = hitsIn(r).slice(0, 16);
  if (cuts.length < 2) return toast("Couldn't find separate hits in this clip.");
  if (p.tracks.length >= MAX_TRACKS) return toast(`Projects hold up to ${MAX_TRACKS} tracks.`, true);
  const ends = cuts.map((_, i) => cuts[i + 1] ?? r.duration), t = { ...newTrack("drums", Math.max(...p.tracks.map((x) => x.order)) + 1, uniqueTrackName(`${r.name} slices`.slice(0, 40), p.tracks), "studio"), volume: UNITY };
  t.pads = Object.fromEntries(cuts.map((c, i) => [i, { asset: r.asset, name: `Slice ${i + 1}`, start: r.offset + c, end: r.offset + ends[i] }]));
  const clip = midiRegion(t.id, t.name, r.start, Math.ceil(r.duration / spb / p.meta.beats - 0.01) * p.meta.beats, cuts.map((c, i) => ({ p: i, s: c / spb, l: Math.max(0.1, (ends[i] - c) / spb), v: Math.min(1, r.gain) })));
  edit((q) => ({ tracks: [...q.tracks, t], regions: [...q.regions.map((x) => (x.id === r.id ? { ...x, mute: true } : x)), clip] }));
  set({ track: t.id, region: clip.id, panel: "sound" });
}
const hitsIn = (r: AudioRegion) => { const b = buffers.get(r.asset)!, sr = b.sampleRate; return onsets(b.getChannelData(0).slice(Math.floor(r.offset * sr), Math.floor((r.offset + r.duration) * sr)), sr).map((x) => x / sr); };
export function sliceToClips(r: AudioRegion) {
  if (!buffers.has(r.asset)) return toast("This clip's audio is still loading.");
  const cuts = [0, ...hitsIn(r).filter((c) => c > 0.03)], spb = 60 / get().project!.meta.bpm;
  if (cuts.length < 2) return toast("Couldn't find separate hits in this clip.");
  if (cuts.length > 400) return toast("That's too many hits. Trim the clip first.");
  const parts = cuts.map((c, i): AudioRegion => { const d = (cuts[i + 1] ?? r.duration) - c; return { ...r, id: i ? uid() : r.id, start: r.start + c / spb, offset: r.offset + c, duration: d, fadeIn: i ? 0 : r.fadeIn, fadeOut: i === cuts.length - 1 ? r.fadeOut : 0, takes: undefined }; });
  edit((p) => ({ regions: p.regions.flatMap((x) => (x.id === r.id ? parts : [x])) }));
  pick(parts.map((x) => x.id));
}

export const sections = (p: Project) => { const m = [...(p.meta.markers ?? [])].sort((a, b) => a.at - b.at), bar = p.meta.beats, last = Math.ceil(projectBeats(p) / bar - 1e-6) * bar; return m.map((x, i) => ({ ...x, to: m[i + 1]?.at ?? Math.max(last, x.at + bar * 4) })); };
const NAMES = ["Intro", "Verse", "Chorus", "Verse 2", "Chorus 2", "Bridge", "Outro"];
export function addMarker() {
  const m = get().project!.meta, at = Math.round(engine.position() / m.beats) * m.beats, had = m.markers ?? [];
  if (had.some((x) => Math.abs(x.at - at) < 0.01)) return toast("There's already a section here. Move the playhead first.");
  setMeta({ markers: [...had, { id: uid(), at, name: NAMES.find((n) => !had.some((x) => x.name === n)) ?? "Section" }] });
}
export const setMarker = (id: string, x: Partial<Marker> | null) => { const had = get().project!.meta.markers ?? []; setMeta({ markers: x ? had.map((m) => (m.id === id ? { ...m, ...x } : m)) : had.filter((m) => m.id !== id) }, x?.at !== undefined ? "marker" : undefined); };
export const jump = (by: 1 | -1) => { const at = engine.position(), all = sections(get().project!).map((s) => s.at), to = by > 0 ? all.find((x) => x > at + 0.05) : all.findLast((x) => x < at - (get().playing ? 1 : 0.05)); if (to !== undefined) engine.seek(to); };
/** Repeats a section straight after itself, or takes it out. Everything later moves along, automation included. */
export function reshape(id: string, how: "repeat" | "remove") {
  const p = get().project!, sec = sections(p).find((s) => s.id === id)!, { at: a, to: b } = sec, len = b - a;
  const line = (pts: Point[]): Point[] => {
    if (!pts.length) return pts;
    const before = pts.filter((x) => x[0] < a), after = pts.filter((x) => x[0] >= b), va = laneAt(pts, a), vb = laneAt(pts, b);
    if (how === "remove") return [...before, [a, vb], ...after.map(([t, v]): Point => [t - len, v])];
    return [...pts.filter((x) => x[0] < b), [b, vb], [b, va], ...pts.filter((x) => x[0] >= a && x[0] < b).map(([t, v]): Point => [t + len, v]), [b + len, vb], ...after.map(([t, v]): Point => [t + len, v])];
  };
  const by = how === "repeat" ? len : -len;
  edit((q) => ({
    meta: { ...q.meta, markers: (q.meta.markers ?? []).flatMap((m) => (m.id === id ? (how === "repeat" ? [m, { ...m, id: uid(), at: b }] : []) : [m.at >= b ? { ...m, at: m.at + by } : m])) },
    tracks: q.tracks.map((t) => (t.auto || t.autoFx ? { ...t, ...(t.auto ? { auto: Object.fromEntries(Object.entries(t.auto).map(([k, v]) => [k, line(v)])) } : {}), ...(t.autoFx ? { autoFx: Object.fromEntries(Object.entries(t.autoFx).map(([k, v]) => [k, line(v)])) } : {}) } : t)),
    regions: q.regions.flatMap((r): Region[] => (r.start >= b - 1e-6 ? [{ ...r, start: r.start + by }] : r.start >= a - 1e-6 ? (how === "repeat" ? [r, { ...r, id: uid(), start: r.start + len }] : []) : [r])),
  }));
  set({ region: null });
}

// ---- Transport ----
engine.onStop = () => { set({ playing: false }); for (const r of [...rides.values()]) land(r); };
export async function togglePlay() {
  if (get().recording) return stopRecording();
  if (get().playing) return engine.pause();
  set({ playing: true });
  await engine.play();
}
export async function toStart() {
  if (get().recording) return stopRecording();
  const was = get().playing;
  engine.seek(0);
  if (!was) engine.stop();
}
/** Plays from the start of the loop when it's on, otherwise from the first clip on this track. */
export async function playFromTrack() {
  if (get().recording) return stopRecording();
  const { project, track, playing } = get();
  if (playing) engine.pause();
  const { loop } = project!.meta, starts = project!.regions.filter((r) => r.track === track).map((r) => r.start);
  engine.seek(loop.on ? loop.start : starts.length ? Math.min(...starts) : 0);
  set({ playing: true });
  await engine.play();
}
export const toggleMetronome = () => { engine.metronome = !engine.metronome; set({ metronome: engine.metronome }); };

type Played = { p: number; v: number; s: number; l: number };
/** Notes being recorded. Positions are song beats, so they land right even when the loop wraps. */
let perform: { track: string; from: number; open: Map<number, Omit<Played, "l">>; done: Played[]; last: number; region: string | null; timer: number } | null = null;
export function performOn(t: Track, pitch: number, vel?: number) {
  void engine.noteOn(t, pitch, vel);
  if (!perform || perform.track !== t.id) return;
  // A hit just before the count-in ends is meant for beat one.
  if (engine.countingIn && engine.untilStart > 0.15) return;
  perform.open.set(pitch, { p: pitch, s: engine.position(), v: vel ?? 0.85 });
}
export function performOff(pitch: number) {
  engine.noteOff(pitch);
  const n = perform?.open.get(pitch);
  if (!n || !perform) return;
  perform.open.delete(pitch);
  const { loop } = get().project!.meta;
  let l = engine.position() - n.s;
  if (l < 0) l = Math.max(0.1, loop.end - n.s);
  perform.done.push({ ...n, l: Math.max(0.1, l) });
}
/** Writes what's been played so far into a clip: the one already there when overdubbing, otherwise a new one. */
function writeNotes() {
  if (!perform?.done.length) return;
  const { tidy, overdub, project } = get(), { beats } = project!.meta;
  const played = perform.done.splice(0).map((n) => (tidy ? { ...n, s: Math.round(n.s / tidy) * tidy } : n));
  const first = Math.min(...played.map((n) => n.s)), last = Math.max(...played.map((n) => n.s + Math.min(n.l, 0.25)));
  const { track, from, region } = perform;
  const into = project!.regions.find((r): r is MidiRegion => r.type === "midi" && r.track === track && (r.id === region || (overdub && !region && r.start <= first && r.start + r.length > first)));
  const start = into ? Math.min(into.start, first) : Math.floor(Math.min(from, first) / beats + 1e-6) * beats;
  const length = Math.max(into ? into.start + into.length - start : 0, Math.ceil((last - start) / beats - 1e-6) * beats, beats);
  const notes = [...(into ? into.notes.map((n) => ({ ...n, s: n.s + into.start - start })) : []), ...played.map((n) => ({ ...n, s: n.s - start }))];
  if (into) { perform.region = into.id; edit((p) => ({ regions: p.regions.map((r) => (r.id === into.id ? { ...into, start, length, notes } : r)) }), undefined, true); }
  else { const r = midiRegion(track, "Performance", start, length, notes); perform.region = r.id; edit((p) => ({ regions: [...p.regions, r] }), undefined, true); }
}

/** The recording the browser is still opening a mic for. */
let opening: { cancelled: boolean } | null = null;

export async function record() {
  if (get().recording) return stopRecording();
  let t = get().project!.tracks.find((x) => x.id === get().track) ?? null;
  if (!t) t = addTrack("audio", "Voice");
  if (!t) return;
  if (get().playing) engine.pause();
  const { countIn, monitor, deviceId, project } = get();
  const lead = countIn ? project!.meta.beats : 0;
  set({ recording: t.id, playing: true });
  try {
    if (t.kind === "audio") {
      const mine = (opening = { cancelled: false });
      try {
        const used = await engine.record(t, project!.id, lead, { deviceId, monitor, cancelled: () => mine.cancelled });
        if (deviceId && used && used !== deviceId) toast("Your usual mic isn't plugged in, so this is using the system default.");
      } catch (e) { if (mine.cancelled) return; throw e; } finally { if (opening === mine) opening = null; }
    }
    else {
      const from = engine.position();
      // Each time the loop comes round, the last pass is written so it's heard under the next one.
      const timer = window.setInterval(() => { if (!perform) return; const at = engine.position(); if (at < perform.last - 0.2) writeNotes(); perform.last = at; }, 40);
      perform = { track: t.id, from, open: new Map(), done: [], last: from, region: null, timer };
      engine.performing = true;
      set({ panel: "sound", typing: true });
      await engine.play(lead);
    }
  } catch (e) {
    clearInterval(perform?.timer); perform = null; engine.performing = false;
    set({ recording: null, playing: false });
    toast((e as Error).message, true);
  }
}
engine.onMicLost = () => { toast("Your mic disconnected. Everything up to then is kept."); void stopRecording(); };
export async function stopRecording() {
  const id = get().recording;
  if (!id) return;
  if (perform) {
    for (const k of [...perform.open.keys()]) performOff(k);
    clearInterval(perform.timer);
    writeNotes();
    const { from, region } = perform;
    perform = null;
    engine.performing = false;
    engine.pause();
    engine.seek(from);
    set({ recording: null, playing: false, ...(region ? { region } : {}) });
    return;
  }
  if (opening) { opening.cancelled = true; opening = null; set({ recording: null, playing: false }); return; }
  const rec = await engine.finishRecording();
  set({ recording: null, playing: false });
  if (rec) await placeTake(rec);
}
/** Adds a recording. Clips it fully covers on that track become alternate takes instead of being lost. */
export async function placeTake(rec: Recording) {
  const asset = await saveBuffer(rec.buffer, "Recording");
  await clearTake(rec.take);
  const p = get().project!;
  const track = p.tracks.some((t) => t.id === rec.track) ? rec.track : addTrack("audio", "Recovered")!.id;
  const spb = 60 / p.meta.bpm;
  const end = rec.start + rec.duration / spb;
  const covered = p.regions.filter((r): r is AudioRegion => r.type === "audio" && r.track === track && r.start >= rec.start - 0.01 && r.start + r.duration / spb <= end + 0.25);
  const same = covered.filter((r) => Math.abs(r.start - rec.start) < 0.01);
  const takes = same.flatMap((r) => [{ asset: r.asset, offset: r.offset, duration: r.duration }, ...(r.takes ?? [])]);
  const region = { ...audioRegion(track, asset, "Take", rec.start, rec.duration, rec.offset), ...(takes.length ? { takes } : {}) };
  edit((q) => ({ regions: [...q.regions.filter((r) => !same.some((x) => x.id === r.id)), region] }));
  set({ region: region.id });
  await persist();
}
