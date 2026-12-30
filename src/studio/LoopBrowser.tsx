import { uniqueTrackName } from "./names.ts";
import { Play, Plus, Square } from "lucide-react";
import { type CSSProperties, type KeyboardEvent as RKE, useEffect, useRef, useState } from "react";
import { engine } from "../audio/engine.ts";
import { LINES, MAX_TRACKS } from "../audio/model.ts";
import { attempt, toast } from "../lib/app.ts";
import { LOOPS, type Loop } from "./loops.ts";
import { edit, midiRegion, pick, useStudio } from "./store.ts";

const KINDS = ["All", "Drums", "Bass", "Chords", "Melody"] as const;

/** Adds a loop at the playhead's bar: to the selected track when that has the same sound and room, otherwise on a new one. */
export function addLoop(l: Loop) {
  const { project, track } = useStudio.getState(), p = project!, { beats } = p.meta;
  const start = Math.floor(engine.position() / beats + 1e-6) * beats;
  const fresh = l.track(), here = p.tracks.find((t) => t.id === track);
  const fits = here && here.kind === fresh.kind && here.sound === fresh.sound && !p.regions.some((r) => r.track === here.id && r.start < start + l.length && r.start + (r.type === "midi" ? r.length : Infinity) > start);
  if (!fits && p.tracks.length >= MAX_TRACKS) return toast(`Projects hold up to ${MAX_TRACKS} tracks.`, true);
  const order = Math.max(-1, ...p.tracks.map((t) => t.order)) + 1;
  const t = fits ? here : { ...fresh, name: uniqueTrackName(fresh.name, p.tracks), order, color: l.color };
  const r = midiRegion(t.id, l.name, start, l.length, l.notes(p.meta));
  edit((q) => ({ tracks: fits ? q.tracks : [...q.tracks, t], regions: [...q.regions, r] }));
  pick([r.id]);
}

export function LoopBrowser() {
  const [kind, setKind] = useState<string>("All"), [style, setStyle] = useState("");
  const [on, setOn] = useState<string | null>(null);
  const timer = useRef(0);
  const stop = () => { clearTimeout(timer.current); engine.hush(); setOn(null); };
  useEffect(() => () => { clearTimeout(timer.current); engine.hush(); }, []);
  const hear = (l: Loop) => {
    if (on === l.id) return stop();
    clearTimeout(timer.current);
    setOn(l.id);
    void attempt(async () => { const s = await engine.preview(l.track(), midiRegion("", l.name, 0, l.length, l.notes(useStudio.getState().project!.meta))).catch((e) => { setOn((was) => (was === l.id ? null : was)); throw e; }); if (s) timer.current = window.setTimeout(() => setOn(null), s * 1000); });
  };
  const list = LOOPS.filter((l) => (kind === "All" || l.kind === kind) && (!style || l.style === style));
  const key = (e: RKE) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[e.key];
    if (!by || (e.target as HTMLElement).tagName === "SELECT") return;
    e.preventDefault(); e.stopPropagation();
    const i = list.findIndex((l) => l.id === (on ?? (document.activeElement as HTMLElement)?.dataset.loop)), l = list[Math.max(0, Math.min(list.length - 1, i + by))];
    if (l && l.id !== on) { hear(l); document.querySelector<HTMLElement>(`[data-loop="${l.id}"]`)?.focus(); }
  };
  return <div className="loops" onKeyDown={key}>
    <div className="row wrap">{KINDS.map((k) => <button key={k} className={`btn sm ${kind === k ? "solid" : "line"}`} aria-pressed={kind === k} onClick={() => setKind(k)}>{k}</button>)}
      <select aria-label="Style" value={style} style={{ width: "auto" }} onChange={(e) => setStyle(e.target.value)}><option value="">Every style</option>{[...new Set(LOOPS.map((l) => l.style))].map((s) => <option key={s}>{s}</option>)}</select></div>
    <div className="looplist">{list.map((l) => <div key={l.id} className={on === l.id ? "on" : ""} style={{ "--c": LINES[l.color].hex } as CSSProperties}>
      <button className="hear" data-loop={l.id} aria-label={on === l.id ? `Stop ${l.name}` : `Preview ${l.name}`} onClick={(e) => { hear(l); e.currentTarget.focus(); }}><span className="tile">{on === l.id ? <Square size={13} fill="currentColor" /> : <Play size={14} fill="currentColor" />}</span><span className="cut">{l.name}</span></button>
      <button className="icon sm" aria-label={`Add ${l.name} to the song`} title="Add at the playhead" onClick={() => { stop(); addLoop(l); }}><Plus size={17} /></button></div>)}</div>
  </div>;
}
