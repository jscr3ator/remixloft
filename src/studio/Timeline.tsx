import { AudioLines, Copy, Drum, Pencil, Piano, Plus, Trash2, ArrowUp, ArrowDown, MoreHorizontal, Spline, ZoomIn, ZoomOut, Disc, FolderPlus, Flag, Repeat, CopyPlus, X } from "lucide-react";
import { type CSSProperties, type PointerEvent as RPE, type ReactNode, useEffect, useRef, useState } from "react";
import { engine } from "../audio/engine.ts";
import { buffers } from "../audio/files.ts";
import { FX, fromLane, movable, toLane } from "../audio/fx.ts";
import { useAdvanced } from "../lib/app.ts";
import { type Lane, LINES, type Point, type Project, type Region, type Track, projectBeats, regionBeats, uid } from "../audio/model.ts";
import { peaksOf } from "../lib/dsp.ts";
import { Menu, Slider } from "../ui/kit.tsx";
import { setDialog, toggleArmed, toggleLane, zoomBy } from "./keys.ts";
import { addBus, addMarker, bounce, reshape, sections, setMarker, duplicateTrack, midiRegion, addRegions, levelNow, moveTrack, pick, removeTrack, setLane, setLevel, setMeta, setTrack, togglePick, useStudio, edit } from "./store.ts";

export const useFrame = (f: () => void) => {
  const ref = useRef(f);
  ref.current = f;
  useEffect(() => {
    let id = 0;
    const loop = () => { ref.current(); id = requestAnimationFrame(loop); };
    loop();
    return () => cancelAnimationFrame(id);
  }, []);
};
const laneSize = () => (useStudio.getState().compact ? 40 : 72);
const snapTo = (b: number, s: number) => (s ? Math.round(b / s) * s : b);

/** Holding Ctrl (or Cmd) while dragging turns snapping off. */
export const free = (e: { ctrlKey: boolean; metaKey: boolean }, snap: number) => (e.ctrlKey || e.metaKey ? 0 : snap);

/** Follows a pointer until release. `move` gets the distance from where the drag began. */
export function drag(e: RPE, move: (dx: number, dy: number, e: PointerEvent) => void, end?: (moved: boolean) => void) {
  e.stopPropagation();
  const el = e.currentTarget as HTMLElement;
  const { clientX: x, clientY: y } = e;
  let moved = false;
  el.setPointerCapture(e.pointerId);
  const onMove = (m: PointerEvent) => { if (!moved && Math.hypot(m.clientX - x, m.clientY - y) < 4) return; moved = true; move(m.clientX - x, m.clientY - y, m); };
  const up = () => { el.removeEventListener("pointermove", onMove); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); end?.(moved); };
  el.addEventListener("pointermove", onMove);
  el.addEventListener("pointerup", up);
  el.addEventListener("pointercancel", up);
}

const level = new Uint8Array(1024);
/** Level lights. `id` is a track, null is the whole mix, or pass a `node` directly. */
export function Meter({ id, node: given, flat }: { id?: string | null; node?: () => AnalyserNode | undefined; flat?: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const hold = useRef(0);
  useFrame(() => {
    const node = given ? given() : id ? engine.mixer?.channels.get(id)?.meter : engine.mixer?.meter;
    let v = 0;
    if (node && engine.ctx?.state === "running") {
      node.getByteTimeDomainData(level);
      for (let i = 0; i < 1024; i += 2) v = Math.max(v, Math.abs(level[i] - 128) / 128);
    }
    hold.current = Math.max(v, hold.current * 0.9);
    const db = hold.current > 0.004 ? 1 + (20 * Math.log10(hold.current)) / 48 : 0;
    if (ref.current) {
      const off = 100 - Math.max(0, Math.min(1, db)) * 100;
      ref.current.style.clipPath = flat ? `inset(0 ${off}% 0 0)` : `inset(${off}% 0 0 0)`;
    }
  });
  return <span className="meter"><i ref={ref} /></span>;
}

function ClipArt({ r, width, bpm }: { r: Region; width: number; bpm: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const [tick, setTick] = useState(0);
  useEffect(() => { const f = () => setTick((n) => n + 1); addEventListener("audio-loaded", f); return () => removeEventListener("audio-loaded", f); }, []);
  const buf = r.type === "audio" ? buffers.get(r.asset) : null;
  useEffect(() => {
    const c = ref.current!;
    const w = Math.min(4000, Math.max(1, Math.round(width))), h = 66;
    c.width = w; c.height = h;
    const g = c.getContext("2d")!;
    g.fillStyle = "rgba(12,12,14,0.78)";
    if (r.type === "audio") {
      if (!buf) return;
      const n = Math.ceil(w / 3), sr = buf.sampleRate;
      peaksOf(buf.getChannelData(0), n, r.offset * sr, Math.min(buf.length, (r.offset + r.duration) * sr)).forEach((v, i) => {
        const t = (i / n) * r.duration;
        const fade = Math.min(1, r.fadeIn ? t / r.fadeIn : 1, r.fadeOut ? (r.duration - t) / r.fadeOut : 1);
        const y = Math.max(1, Math.min(1, v * r.gain * fade) * 40);
        g.fillRect(i * 3 + 2, 42 - y / 2, 2, y);
      });
    } else if (r.notes.length) {
      const ps = r.notes.map((n) => n.p), lo = Math.min(...ps), span = Math.max(8, Math.max(...ps) - lo + 1);
      for (const n of r.notes) if (n.s < r.length) { g.globalAlpha = 0.45 + n.v * 0.55; g.beginPath(); g.roundRect((n.s / r.length) * w + 1, 61 - ((n.p - lo + 1) / span) * 38, Math.max(3, (Math.min(n.l, r.length - n.s) / r.length) * w - 2), Math.max(2.5, Math.min(5, 34 / span)), 1.5); g.fill(); }
    }
  }, [r, width, buf, tick, bpm]);
  return <canvas ref={ref} />;
}

function Clip({ r, p, zoom, snap, on }: { r: Region; p: Project; zoom: number; snap: number; on: boolean }) {
  const spb = 60 / p.meta.bpm;
  const len = regionBeats(r, p.meta);
  const key = `clip${r.id}`;
  const update = (f: (x: Region) => Region, k: string) => edit((q) => ({ regions: q.regions.map((x) => (x.id === r.id ? f(x) : x)) }), key + k);
  /** Moves every selected clip together. With Alt, copies move and the originals stay. */
  const move = (e: RPE) => {
    if (e.button) return;
    e.stopPropagation();
    if (e.shiftKey) return togglePick(r.id);
    const { picked } = useStudio.getState();
    if (!picked.includes(r.id)) pick([r.id]); else useStudio.setState({ region: r.id, track: r.track, area: "clips" });
    let mine = p.regions.filter((x) => useStudio.getState().picked.includes(x.id));
    const copy = e.altKey, least = Math.min(...mine.map((x) => x.start));
    const row = (id: string) => p.tracks.findIndex((t) => t.id === id);
    const group = `move${uid()}`;
    let begun = false;
    drag(e, (dx, dy, m) => {
      if (copy && !begun) { mine = mine.map((x) => ({ ...x, id: uid() })); const made = mine; edit((q) => ({ regions: [...q.regions, ...made] }), group); pick(made.map((x) => x.id)); }
      begun = true;
      const by = Math.max(-least, snapTo(r.start + dx / zoom, free(m, snap)) - r.start), down = Math.round(dy / laneSize());
      const to = mine.map((x) => p.tracks[row(x.track) + down]);
      const fits = mine.every((x, i) => { const from = p.tracks[row(x.track)], t = to[i]; return t && (t.kind === from.kind || (x.type === "midi" && t.kind !== "audio" && from.kind !== "drums" && t.kind !== "drums")); });
      const at = new Map(mine.map((x, i) => [x.id, { start: x.start + by, track: fits ? to[i].id : x.track }]));
      edit((q) => ({ regions: q.regions.map((x) => (at.has(x.id) ? { ...x, ...at.get(x.id) } : x)) }), group);
    }, (moved) => { if (!moved) pick([r.id]); });
  };
  const trim = (e: RPE, side: 0 | 1) => {
    pick([r.id]);
    const full = r.type === "audio" ? (buffers.get(r.asset)?.duration ?? r.offset + r.duration) : 0;
    drag(e, (dx, _, m) => update((x) => {
      if (side) {
        const end = Math.max(r.start + 0.125, snapTo(r.start + len + dx / zoom, free(m, snap)));
        if (x.type === "midi") return { ...x, length: end - r.start };
        return { ...x, duration: Math.min(full - x.offset, (end - r.start) * spb) };
      }
      let start = Math.min(r.start + len - 0.125, Math.max(0, snapTo(r.start + dx / zoom, free(m, snap))));
      if (x.type === "midi" && r.type === "midi") {
        const d = start - r.start;
        return { ...x, start, length: len - d, notes: r.notes.map((n) => ({ ...n, s: n.s - d })).filter((n) => n.s >= 0) };
      }
      if (x.type === "audio" && r.type === "audio") {
        start = Math.max(start, r.start - r.offset / spb);
        const d = (start - r.start) * spb;
        return { ...x, start, offset: r.offset + d, duration: r.duration - d };
      }
      return x;
    }, side ? "r" : "l"));
  };
  return (
    <div className={`clip${on ? " on" : ""}${r.mute ? " off" : ""}`} title={r.mute ? `${r.name}, muted` : r.name} role="button" tabIndex={0} aria-label={`${r.name} clip`} aria-pressed={on} style={{ left: r.start * zoom, width: Math.max(6, len * zoom) }}
      onPointerDown={move} onDoubleClick={() => useStudio.setState({ panel: "clip" })}
      onKeyDown={(e) => { if (e.key === "Enter") useStudio.setState({ region: r.id, track: r.track, panel: "clip" }); }}>
      <ClipArt r={r} width={len * zoom} bpm={p.meta.bpm} />
      <span>{r.name}{r.type === "audio" && r.takes?.length ? ` · ${r.takes.length + 1} takes` : ""}</span>
      <i onPointerDown={(e) => trim(e, 0)} /><i onPointerDown={(e) => trim(e, 1)} />
    </div>
  );
}

/** What a lane shows on one track, or null if it belongs to another track's effect. */
function laneInfo(t: Track, lane: string): { name: string; pts: Point[]; low: number; fixed: number; tell: (v: number) => string } | null {
  if (lane === "volume") return { name: "volume", pts: t.auto?.volume ?? [], low: 0, fixed: t.volume, tell: (x) => `${Math.round(x * 100)}%` };
  if (lane === "pan") return { name: "pan", pts: t.auto?.pan ?? [], low: -1, fixed: t.pan, tell: (x) => (Math.abs(x) < 0.01 ? "centre" : `${Math.round(Math.abs(x) * 100)}% ${x < 0 ? "left" : "right"}`) };
  const [id, key] = lane.split(":"), f = t.fx.find((x) => x.id === id), d = f && movable(f.type).find((x) => x.key === key);
  if (!d) return null;
  return { name: `${FX[f.type].name} ${d.label.toLowerCase()}`, pts: t.autoFx?.[lane] ?? [], low: 0, fixed: toLane(d, f.p[key]), tell: (x) => { const v = fromLane(d, x); return `${Math.abs(v) >= 100 ? Math.round(v) : Math.round(v * 100) / 100} ${d.unit ?? ""}`; } };
}

/** A control over time, drawn over a track. Click to add a point, drag to move it, double-click to remove it. */
function AutoLane({ t, lane, zoom, snap, width }: { t: Track; lane: string; zoom: number; snap: number; width: number }) {
  const h = laneSize(), info = laneInfo(t, lane);
  if (!info) return null;
  const { pts, low, fixed, tell } = info;
  const y = (v: number) => 6 + (1 - (v - low) / (1 - low)) * (h - 12), v = (py: number) => Math.min(1, Math.max(low, low + (1 - (py - 6) / (h - 12)) * (1 - low)));
  const line = pts.length ? [[0, pts[0][1]], ...pts, [width / zoom, pts.at(-1)![1]]] : [[0, fixed], [width / zoom, fixed]];
  const grab = (e: RPE, i: number, from: Point[]) => {
    const [b, val] = from[i], key = `auto${uid()}`;
    // Points stay between their neighbours, so a drag can't scramble the curve.
    drag(e, (dx, dy, m) => setLane(t.id, lane, from.map((p, k): Point => (k === i ? [Math.min(from[i + 1]?.[0] ?? Infinity, Math.max(from[i - 1]?.[0] ?? 0, snapTo(b + dx / zoom, free(m, Math.min(snap, 0.25))))), v(y(val) + dy)] : p)), key));
  };
  const add = (e: RPE<SVGSVGElement>) => {
    if (e.button) return;
    e.stopPropagation();
    useStudio.setState({ track: t.id });
    const box = e.currentTarget.getBoundingClientRect();
    const at: Point = [Math.max(0, snapTo((e.clientX - box.left) / zoom, free(e, Math.min(snap, 0.25)))), v(e.clientY - box.top)];
    const next = [...pts, at].sort((a, b) => a[0] - b[0]);
    setLane(t.id, lane, next);
    grab(e, next.indexOf(at), next);
  };
  return (
    <svg className="auto" width={width} height={h} aria-label={`${t.name} ${info.name} automation`} onPointerDown={add}>
      <title>Click to add a point. Double-click a point to remove it.</title>
      <polyline points={line.map(([b, x]) => `${b * zoom},${y(x)}`).join(" ")} />
      {pts.map(([b, x], i) => <circle key={i} cx={b * zoom} cy={y(x)} r={5} onPointerDown={(e) => !e.button && grab(e, i, pts)} onDoubleClick={(e) => { e.stopPropagation(); setLane(t.id, lane, pts.filter((_, k) => k !== i)); }}><title>{tell(x)}</title></circle>)}
    </svg>
  );
}

/** Fader or pan for a track. An automated one follows its lane as the song plays. */
export function Level({ t, lane, children }: { t: Track; lane: Lane; children: (v: number, set: (v: number) => void) => ReactNode }) {
  const [v, setV] = useState(t[lane]);
  const live = !!t.auto?.[lane]?.length;
  useFrame(() => { if (live) { const n = Math.round(levelNow(t, lane) * 100) / 100; if (n !== v) setV(n); } });
  return children(live ? v : t[lane], (x) => setLevel(t.id, lane, live && !useStudio.getState().armed ? t[lane] + x - v : x));
}

function Head({ t, index, count }: { t: Track; index: number; count: number }) {
  const { lane } = useStudio();
  const adv = useAdvanced();
  return (
    <div className="head" data-track={t.id} onPointerDown={(e) => { if (e.altKey) useStudio.setState((s) => ({ compact: !s.compact })); useStudio.setState({ track: t.id, area: "clips" }); }}>
      <button className="kind" aria-label={`Change colour of ${t.name}`} title="Change colour" onClick={() => setTrack(t.id, { color: (t.color + 1) % LINES.length })}>{t.kind === "audio" ? <AudioLines size={17} /> : t.kind === "drums" ? <Drum size={17} /> : <Piano size={17} />}</button>
      <strong className="cut" title={t.name}>{t.name}</strong>
      <div className="btns">
        <button className={`ms${t.mute ? " m" : ""}`} aria-pressed={t.mute} aria-label={`Mute ${t.name}`} title="Mute" onClick={() => setTrack(t.id, { mute: !t.mute })}>M</button>
        <button className={`ms${t.solo ? " s" : ""}`} aria-pressed={t.solo} aria-label={`Solo ${t.name}`} title="Solo" onClick={() => setTrack(t.id, { solo: !t.solo })}>S</button>
        <Menu label={`${t.name} options`} trigger={<MoreHorizontal size={16} />} className="ms" place="left">
          <button onClick={() => { const n = prompt("Track name", t.name)?.trim(); if (n) setTrack(t.id, { name: n.slice(0, 40) }); }}><Pencil size={16} />Rename</button>
          <button onClick={() => duplicateTrack(t.id)}><Copy size={16} />Duplicate</button>
          {index > 0 && <button onClick={() => moveTrack(t.id, -1)}><ArrowUp size={16} />Move up</button>}
          {index < count - 1 && <button onClick={() => moveTrack(t.id, 1)}><ArrowDown size={16} />Move down</button>}
          {adv && <button onClick={() => addBus("Group", [], (_, out) => ({ out }), t.id)}><FolderPlus size={16} />Put in a new group</button>}
          {adv && <button onClick={() => void bounce(t.id)}><Disc size={16} />Bounce to audio</button>}
          {!!t.auto?.volume?.length && <button onClick={() => setLane(t.id, "volume", [])}>Clear volume automation</button>}
          {!!t.auto?.pan?.length && <button onClick={() => setLane(t.id, "pan", [])}>Clear pan automation</button>}
          <button className="bad" onClick={() => removeTrack(t.id)}><Trash2 size={16} />Delete track</button>
        </Menu>
      </div>
      <div className="fader">{lane === "pan"
        ? <Level t={t} lane="pan">{(v, set) => <Slider hide label={`${t.name} pan`} min={-1} max={1} step={0.01} value={v} reset={0} onChange={set} />}</Level>
        : <Level t={t} lane="volume">{(v, set) => <Slider hide label={`${t.name} volume`} min={0} max={1} step={0.01} value={v} reset={0.8} onChange={set} />}</Level>}<Meter id={t.id} flat /></div>
    </div>
  );
}

/** Song sections along the top: drag one to move where it starts. */
function Sections({ p, zoom, snap }: { p: Project; zoom: number; snap: number }) {
  return <div className="sections">
    <div className="corner"><span className="small">Sections</span><button className="btn sm" title="Start a section at the playhead (N)" onClick={addMarker}><Flag size={14} />Add</button></div>
    <div className="blocks">{sections(p).map((s) => <div key={s.id} style={{ left: s.at * zoom, width: Math.max(26, (s.to - s.at) * zoom - 2) }}>
      <button className="cut" title={`${s.name}. Click to go there, drag to move its start.`} onDoubleClick={() => rename(s)} onPointerDown={(e) => drag(e, (dx, _, m) => setMarker(s.id, { at: Math.max(0, snapTo(s.at + dx / zoom, free(m, Math.max(snap, 1)))) }), (moved) => { if (!moved) engine.seek(s.at); })}>{s.name}</button>
      <Menu label={`${s.name} options`} trigger={<MoreHorizontal size={14} />} className="more" place="left">
        <button onClick={() => { setMeta({ loop: { on: true, start: s.at, end: s.to } }); engine.seek(s.at); }}><Repeat size={16} />Loop section</button>
        <button onClick={() => reshape(s.id, "repeat")}><CopyPlus size={16} />Repeat section</button>
        <button onClick={() => rename(s)}><Pencil size={16} />Rename</button>
        <button onClick={() => setMarker(s.id, null)}><X size={16} />Remove label</button>
        <button className="bad" onClick={() => reshape(s.id, "remove")}><Trash2 size={16} />Delete section and its music</button>
      </Menu></div>)}</div>
  </div>;
}
const rename = (s: { id: string; name: string }) => { const n = prompt("Section name", s.name)?.trim(); if (n) setMarker(s.id, { name: n.slice(0, 30) }); };

/** Picks which control the automation lanes show, including any effect knob on the selected track. */
function LanePicker({ t, lane }: { t?: Track; lane: string }) {
  const fx = t?.fx.filter((f) => movable(f.type).length) ?? [];
  if (!fx.length) return null;
  return <select aria-label="Effect knob to automate" value={lane.includes(":") ? lane : ""} onChange={(e) => useStudio.setState({ lane: e.target.value || "volume" })}>
    <option value="">Effect knobs</option>
    {fx.map((f) => <optgroup key={f.id} label={FX[f.type].name}>{movable(f.type).map((d) => <option key={d.key} value={`${f.id}:${d.key}`}>{FX[f.type].name}: {d.label}{t!.autoFx?.[`${f.id}:${d.key}`]?.length ? " •" : ""}</option>)}</optgroup>)}
  </select>;
}

export function Timeline() {
  const adv = useAdvanced();
  const { project: p, zoom, snap, picked, track, recording, lane, armed, compact } = useStudio();
  const [box2, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const line = useRef<HTMLDivElement>(null);
  const live = useRef<HTMLDivElement>(null);
  const [from, setFrom] = useState(0);
  useEffect(() => { if (recording) setFrom(engine.position()); }, [recording]);
  const was = useRef(0);
  useFrame(() => {
    const b = engine.position();
    if (!b && was.current && box.current) box.current.scrollLeft = 0;
    was.current = b;
    const x = b * useStudio.getState().zoom;
    if (line.current) line.current.style.transform = `translateX(${x}px)`;
    if (live.current) live.current.style.width = `${Math.max(0, b - from) * useStudio.getState().zoom}px`;
    const el = box.current;
    if (el && engine.playing && useStudio.getState().follow) {
      const head = innerWidth > 900 ? 264 : 122;
      if (x > el.scrollLeft + el.clientWidth - head - 40 || x < el.scrollLeft) el.scrollLeft = Math.max(0, x - 60);
    }
  });
  if (!p) return null;
  const { beats, loop } = p.meta;
  const total = Math.max(beats * 32, Math.ceil(projectBeats(p) / beats + 12) * beats);
  const every = Math.max(1, Math.ceil(44 / (beats * zoom)));
  const beatAt = (e: { clientX: number }, el: HTMLElement) => (e.clientX - el.getBoundingClientRect().left) / zoom;
  const scrub = (e: RPE) => {
    const el = e.currentTarget as HTMLElement;
    const at = beatAt(e, el);
    engine.seek(snapTo(at, snap));
    drag(e, (dx, _, m) => engine.seek(Math.max(0, snapTo(at + dx / zoom, free(m, snap)))));
  };
  /** Click empty space to move the playhead there; drag across it to select clips. */
  const sweep = (e: RPE<HTMLDivElement>, row: number) => {
    if (e.target !== e.currentTarget || e.button) return;
    const t = p.tracks[row], b = e.currentTarget.getBoundingClientRect(), size = laneSize();
    const x = e.clientX - b.left, y = row * size + e.clientY - b.top, keep = e.shiftKey ? picked : [];
    useStudio.setState({ track: t.id, area: "clips", ...(e.shiftKey ? {} : { region: null }) });
    if (e.pointerType !== "mouse") return;
    if (!e.shiftKey) engine.seek(snapTo(x / zoom, free(e, snap)));
    drag(e, (dx, dy) => {
      const r = { x: Math.max(0, Math.min(x, x + dx)), y: Math.max(0, Math.min(y, y + dy)), w: Math.abs(dx), h: Math.abs(dy) };
      setBox(r);
      const rows = p.tracks.slice(Math.floor(r.y / size), Math.floor((r.y + r.h) / size) + 1).map((k) => k.id);
      const hit = p.regions.filter((c) => rows.includes(c.track) && c.start * zoom < r.x + r.w && (c.start + regionBeats(c, p.meta)) * zoom > r.x).map((c) => c.id);
      pick([...new Set([...keep, ...hit])]);
    }, () => setBox(null));
  };
  const setLoop = (e: RPE, side: "start" | "end") => drag(e, (dx, _, m) => {
    const v = Math.max(0, snapTo(loop[side] + dx / zoom, free(m, snap) || 0.25));
    setMeta({ loop: { ...loop, on: true, [side]: side === "start" ? Math.min(v, loop.end - 0.5) : Math.max(v, loop.start + 0.5) } }, "loop");
  });
  const grid: CSSProperties = { backgroundSize: `${zoom * beats * every}px 100%, ${zoom * (zoom > 14 ? 1 : beats)}px 100%` };
  return (
    <div className={`arrange${compact ? " compact" : ""}`} ref={box}>
      <div className="canvas" style={{ width: `calc(var(--head) + ${total * zoom}px)` }}>
        <div className="ruler">
          <div className="corner">
            <button className="btn sm" title="Add track (Shift+T), or drop in audio, MIDI or a stems zip" onClick={() => setDialog("add")}><Plus size={16} />Add track</button>
            <span className="row" style={{ gap: 0 }}>
              <button className="icon sm" aria-label="Automation" title="Automation (A)" aria-pressed={!!lane} onClick={toggleLane}><Spline size={16} /></button>
              <button className="icon sm" aria-label="Zoom out" title="Zoom out (Ctrl −)" onClick={() => zoomBy(1 / 1.4)}><ZoomOut size={16} /></button>
              <button className="icon sm" aria-label="Zoom in" title="Zoom in (Ctrl +)" onClick={() => zoomBy(1.4)}><ZoomIn size={16} /></button>
            </span>
          </div>
          <div className="ticks" onPointerDown={scrub}>
            {Array.from({ length: Math.ceil(total / beats / every) }, (_, i) => <i key={i} data-n={i * every + 1} style={{ left: i * every * beats * zoom }} />)}
            <div className={`loop${loop.on ? "" : " off"}`} style={{ left: loop.start * zoom, width: (loop.end - loop.start) * zoom }}>
              <span style={{ left: -4 }} onPointerDown={(e) => setLoop(e, "start")} /><span style={{ right: -4 }} onPointerDown={(e) => setLoop(e, "end")} />
            </div>
          </div>
        </div>
        {adv && <Sections p={p} zoom={zoom} snap={snap} />}
        {lane && <div className="autobar"><div className="group">{(["volume", "pan"] as const).map((l) => <button key={l} aria-pressed={lane === l} onClick={() => useStudio.setState({ lane: l })}>{l === "pan" ? "Pan" : "Volume"}</button>)}</div>
          <button className={`btn sm${armed ? " hot" : " line"}`} aria-pressed={armed} title="Record automation (Shift+A)" onClick={toggleArmed}>{armed ? "Armed" : "Record moves"}</button>{adv && <LanePicker t={p.tracks.find((t) => t.id === track)} lane={lane} />}
          {lane.includes(":") && p.tracks.map((t) => !!t.autoFx?.[lane]?.length && <button key={t.id} className="btn sm line" onClick={() => setLane(t.id, lane, [])}>Clear</button>)}</div>}
        {p.tracks.map((t, i) => (
          <div key={t.id} className={`lane${t.id === track ? " sel" : ""}`} style={{ "--c": LINES[t.color].hex } as CSSProperties}>
            <Head t={t} index={i} count={p.tracks.length} />
            <div className="strip" style={grid} title={t.kind === "audio" ? undefined : "Double-click to add a clip"}
              onPointerDown={(e) => sweep(e, i)}
              onDoubleClick={(e) => { if (t.kind !== "audio" && e.target === e.currentTarget) { addRegions([midiRegion(t.id, t.name, Math.floor(beatAt(e, e.currentTarget) / beats) * beats, beats * (t.kind === "drums" ? 1 : 2))]); useStudio.setState({ panel: "clip" }); } }}>
              {p.regions.filter((r) => r.track === t.id).map((r) => <Clip key={r.id} r={r} p={p} zoom={zoom} snap={snap} on={picked.includes(r.id)} />)}
              {lane && <AutoLane t={t} lane={lane} zoom={zoom} snap={snap} width={total * zoom} />}
              {recording === t.id && <div className="clip live" ref={live} style={{ left: from * zoom }}><span>Recording</span></div>}
            </div>
          </div>
        ))}
        {box2 && <div className="sweep" style={{ left: `calc(var(--head) + ${box2.x}px)`, top: box2.y + 36 + (lane ? 44 : 0) + (adv ? 30 : 0), width: box2.w, height: box2.h }} />}
        <div className="head-line" ref={line}><div className="knob-top" /></div>
      </div>
    </div>
  );
}
