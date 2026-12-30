import { ChevronRight, Layers, Magnet, Trash2 } from "lucide-react";
import { type CSSProperties, type PointerEvent as RPE, type ReactNode, useEffect, useRef, useState } from "react";
import { engine } from "../audio/engine.ts";
import { PADS } from "../audio/instruments.ts";
import { LINES, type MidiRegion, type Note, type Track, inScale, noteName } from "../audio/model.ts";
import { CHANGES, CHORDS, IDEAS, chordOn, euclid } from "../audio/play.ts";
import { useAdvanced } from "../lib/app.ts";
import { ClipTools } from "./Dock.tsx";
import { drag, free, useFrame } from "./Timeline.tsx";
import { quantise } from "./keys.ts";
import { press, release } from "./input.ts";
import { setRegion, useStudio } from "./store.ts";

const GRID: [number, string][] = [[1, "1/4 notes"], [0.5, "1/8 notes"], [0.25, "1/16 notes"], [0.125, "1/32 notes"], [1 / 3, "Triplets"]];
const FINE: [number, string][] = [[1 / 6, "1/16 triplets"], [0.0625, "1/64 notes"]];

/** Note editor. Drum tracks show one row per pad; instruments show the piano, with the song's key shaded in. */
/** One line of tools that scrolls sideways, with an arrow while there's more to the right. */
function ToolRow({ more, children }: { more?: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null), [rest, setRest] = useState(false), [left, setLeft] = useState(false);
  const look = () => { const e = ref.current; if (e) { setRest(e.scrollWidth - e.clientWidth - e.scrollLeft > 4); setLeft(e.scrollLeft > 4); } };
  useEffect(look);
  useEffect(() => { const o = new ResizeObserver(look); o.observe(ref.current!); return () => o.disconnect(); }, []);
  return <div className={`toolwrap${more ? " more" : ""}`} data-more={rest || undefined} data-left={left || undefined}><div className="toolrow" ref={ref} onScroll={look}>{children}</div>{rest && <button className="icon sm" aria-label="More tools" onClick={() => ref.current!.scrollBy({ left: ref.current!.clientWidth * 0.7, behavior: "smooth" })}><ChevronRight size={18} /></button>}</div>;
}

export function Roll({ r, t }: { r: MidiRegion; t: Track }) {
  const meta = useStudio((s) => s.project!.meta);
  const drums = t.kind === "drums";
  const { step, notes: on, velocity, rows: size, ghosts, stamp } = useStudio();
  const adv = useAdvanced(), [pad, setPad] = useState(0);
  const p0 = useStudio((s) => s.project!);
  // What other instruments play during this clip.
  const behind = adv && ghosts && !drums ? p0.regions.flatMap((x) => (x.type === "midi" && x.id !== r.id && x.track !== r.track && !x.mute && x.start < r.start + r.length && x.start + x.length > r.start && p0.tracks.some((k) => k.id === x.track && k.kind === "instrument") ? x.notes.filter((n) => n.s < x.length).map((n) => ({ ...n, s: n.s + x.start - r.start })).filter((n) => n.s + n.l > 0 && n.s < r.length) : [])) : [];
  const setOn = (notes: number[]) => useStudio.setState({ notes });
  const [box2, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [zoom, setZoom] = useState(drums ? 120 : 80);
  const box = useRef<HTMLDivElement>(null), line = useRef<HTMLDivElement>(null);
  const h = Math.round((drums ? 26 : 18) * size);
  const rows = drums ? PADS.map((_, i) => i) : Array.from({ length: 73 }, (_, i) => 96 - i);
  const yOf = (p: number) => (drums ? p : 96 - p) * h;
  const width = r.length * zoom;

  useEffect(() => {
    if (drums || !box.current) return;
    const mid = r.notes.length ? r.notes.reduce((a, n) => a + n.p, 0) / r.notes.length : 62;
    box.current.scrollTop = (96 - mid) * h - box.current.clientHeight / 2;
  }, [r.id, drums]);
  useFrame(() => {
    const b = engine.position() - r.start;
    if (line.current) { line.current.style.transform = `translateX(${b * zoom}px)`; line.current.hidden = b < 0 || b > r.length; }
  });

  const set = (notes: Note[], key?: string) => setRegion(r.id, { notes }, key);
  const tapNote = (p: number) => { if (drums) setPad(p); press(p); setTimeout(() => release(p), 180); };

  const add = (e: RPE<HTMLDivElement>) => {
    if (e.target !== e.currentTarget || e.button) return;
    const b = e.currentTarget.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    if (e.shiftKey || velocity) {
      const keep = e.shiftKey ? on : [];
      setOn(keep);
      return drag(e, (dx, dy) => {
        const q = { x: Math.min(x, x + dx), y: Math.min(y, y + dy), w: Math.abs(dx), h: Math.abs(dy) };
        setBox(q);
        const hit = r.notes.flatMap((n, i) => (n.s * zoom < q.x + q.w && (n.s + (drums ? step : n.l)) * zoom > q.x && yOf(n.p) < q.y + q.h && yOf(n.p) + h > q.y ? [i] : []));
        setOn([...new Set([...keep, ...hit])]);
      }, () => setBox(null));
    }
    const row = Math.floor(y / h), grid = free(e, step);
    const p = drums ? row : 96 - row, s = grid ? Math.floor(x / zoom / grid) * grid : x / zoom;
    if (row < 0 || row >= rows.length || s >= r.length) return;
    const base = r.notes, key = `add${s}${p}`;
    const made: Note[] = (adv && !drums ? chordOn(p, stamp, meta) : [p]).filter((x) => x <= 108).map((x) => ({ p: x, s, l: step, v: 0.85 }));
    set([...base, ...made], key);
    setOn(made.map((_, i) => base.length + i));
    tapNote(p);
    if (!drums) drag(e, (dx) => set([...base, ...made.map((n) => ({ ...n, l: Math.max(step, Math.ceil((dx / zoom + step / 2) / step) * step) }))], key));
  };
  const grab = (e: RPE, i: number, resize: boolean) => {
    if (e.button) return;
    e.stopPropagation();
    if (e.shiftKey) return setOn(on.includes(i) ? on.filter((x) => x !== i) : [...on, i]);
    let ids = on.includes(i) ? on : [i], base = r.notes;
    setOn(ids);
    const n = base[i], copy = e.altKey && !resize && !velocity, key = `drag${Math.random()}`;
    const mine = ids.map((k) => base[k]), left = Math.min(...mine.map((x) => x.s)), right = Math.max(...mine.map((x) => x.s));
    const high = Math.max(...mine.map((x) => x.p)), low = Math.min(...mine.map((x) => x.p));
    let begun = false;
    drag(e, (dx, dy, m) => {
      if (copy && !begun) { base = [...base, ...mine]; ids = mine.map((_, k) => r.notes.length + k); setOn(ids); }
      begun = true;
      const g = free(m, step), to = (x: number) => (g ? Math.round(x / g) * g : x);
      const all = (f: (x: Note) => Note) => set(base.map((x, k) => (ids.includes(k) ? f(x) : x)), key);
      if (velocity) return all((x) => ({ ...x, v: Math.max(0.05, Math.min(1, x.v - dy / 120)) }));
      if (resize) { const by = Math.max((g || 0.05) / 2, to(n.l + dx / zoom)) - n.l; return all((x) => ({ ...x, l: Math.max(0.05, x.l + by) })); }
      const ds = Math.max(-left, Math.min(r.length - 0.05 - right, to(n.s + dx / zoom) - n.s)), rowsBy = Math.round(dy / h);
      const dp = drums ? Math.max(-low, Math.min(15 - high, rowsBy)) : Math.max(24 - low, Math.min(96 - high, -rowsBy));
      all((x) => ({ ...x, s: x.s + ds, p: x.p + dp }));
    }, (moved) => { if (moved) return; if (drums && !velocity && on.length < 2) { set(r.notes.filter((_, k) => k !== i)); setOn([]); } else { setOn([i]); tapNote(n.p); } });
  };
  const sel = on.map((i) => r.notes[i]).filter(Boolean);
  /** Changes the selected notes, or all of them, and leaves the results selected. */
  const change = (id: string) => {
    const mine = sel.length ? sel : r.notes, rest = sel.length ? r.notes.filter((_, k) => !on.includes(k)) : [];
    if (!mine.length) return;
    const made = CHANGES[id].f(mine, { meta, step, length: r.length }).filter((n) => n.s < r.length && (drums || (n.p >= 12 && n.p <= 108))).map((n) => ({ ...n, s: Math.max(0, n.s) }));
    set([...rest, ...made]);
    if (sel.length) setOn(made.map((_, i) => rest.length + i));
  };
  const spread = (hits: number) => { const row = euclid(hits, 16), notes: Note[] = []; for (let i = 0; i * 0.25 < r.length; i++) if (row[i % 16]) notes.push({ p: pad, s: i * 0.25, l: 0.25, v: 0.85 }); set([...r.notes.filter((n) => n.p !== pad), ...notes]); setOn([]); };
  const remove = () => { set(r.notes.filter((_, k) => !on.includes(k))); setOn([]); };

  return (
    <div style={{ height: "100%", display: "grid", gridTemplateRows: adv ? "auto auto minmax(0,1fr)" : "auto minmax(0,1fr)" }} onPointerDown={() => useStudio.setState({ area: "notes" })}>
      <ToolRow>
        <select aria-label="Note length" value={step} onChange={(e) => useStudio.setState({ step: Number(e.target.value) })}>{(adv ? [...GRID, ...FINE] : GRID).map(([v, l]) => <option key={l} value={v}>{l}</option>)}</select>
        <button className="btn sm line" title="Quantise (Q)" onClick={quantise}><Magnet size={15} />Quantise</button>
        <button className="btn sm line" onClick={() => set(r.notes.map((n) => ({ ...n, s: Math.max(0, n.s + (Math.random() - 0.5) * 0.03), v: Math.max(0.1, Math.min(1, n.v + (Math.random() - 0.5) * 0.2)) })))}>Humanise</button>
        {!drums && <button className="btn sm line" onClick={() => set(r.notes.map((n) => ({ ...n, p: n.p + 12 })).filter((n) => n.p <= 108))}>Octave up</button>}
        {!drums && <button className="btn sm line" onClick={() => set(r.notes.map((n) => ({ ...n, p: n.p - 12 })).filter((n) => n.p >= 12))}>Octave down</button>}
        <select aria-label="Clip length" value={r.length} onChange={(e) => setRegion(r.id, { length: Number(e.target.value) })}>{[...new Set([1, 2, 4, 8, 16].map((b) => b * meta.beats).concat(r.length))].sort((a, b) => a - b).map((b) => <option key={b} value={b}>{Math.round((b / meta.beats) * 100) / 100} bars</option>)}</select>
        <button className="btn sm line" onClick={() => setZoom(zoom > 160 ? 40 : zoom * 1.5)}>Zoom</button>
        <button className="btn sm line" aria-pressed={velocity} title="Drag notes up or down to change how hard they hit (V)" onClick={() => useStudio.setState({ velocity: !velocity })}>Velocity</button>
        <ClipTools />
        {!!sel.length && <><label className="row small" style={{ width: 180 }}>Velocity<input type="range" min={0.05} max={1} step={0.01} value={sel[0].v} style={{ "--v": `${sel[0].v * 100}%` } as CSSProperties} onChange={(e) => { const v = Number(e.target.value); set(r.notes.map((n, k) => (on.includes(k) ? { ...n, v } : n)), "vel"); }} /></label>
          <button className="icon sm" aria-label="Delete selected notes" onClick={remove}><Trash2 size={16} /></button></>}
        {!r.notes.length && <span className="small mute" style={{ whiteSpace: "nowrap" }}>{drums ? "Tap to add hits" : "Tap to add notes"}</span>}
      </ToolRow>
      {adv && <ToolRow more>
        <select aria-label="Change notes" value="" onChange={(e) => change(e.target.value)}><option value="">{sel.length ? "Change selected" : "Change notes"}</option>{Object.entries(CHANGES).filter(([, c]) => !drums || c.drums).map(([k, c]) => <option key={k} value={k}>{c.name}</option>)}</select>
        {drums ? <select aria-label="Spread hits evenly" value="" onChange={(e) => spread(Number(e.target.value))}><option value="">Spread {t.pads?.[pad]?.name ?? PADS[pad]}</option>{[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13].map((n) => <option key={n} value={n}>{n} hits in 16</option>)}</select>
          : <><select aria-label="What a click adds" value={stamp} onChange={(e) => useStudio.setState({ stamp: Number(e.target.value) })}>{CHORDS.map((c, i) => <option key={c} value={i}>{i ? `Draw: ${c.toLowerCase()}` : "Draw: single notes"}</option>)}</select>
          <select aria-label="Write an idea" value="" onChange={(e) => { set(IDEAS[e.target.value].f({ meta, step, length: r.length })); setOn([]); }}><option value="">Write an idea</option>{Object.entries(IDEAS).map(([k, i]) => <option key={k} value={k}>{i.name}</option>)}</select>
          <button className="btn sm line" aria-pressed={ghosts} title="Show notes from other tracks" onClick={() => useStudio.setState({ ghosts: !ghosts })}><Layers size={15} />Other tracks</button></>}
        <label className="row small" style={{ width: 210, opacity: sel.length ? 1 : 0.45 }} title="How often the selected notes play">Chance<input type="range" disabled={!sel.length} min={0.05} max={1} step={0.05} value={sel[0]?.c ?? 1} style={{ "--v": `${(sel[0]?.c ?? 1) * 100}%` } as CSSProperties} onChange={(e) => { const c = Number(e.target.value); set(r.notes.map((n, k) => (on.includes(k) ? { ...n, c: c < 1 ? c : undefined } : n)), "chance"); }} /><output>{Math.round((sel[0]?.c ?? 1) * 100)}%</output></label>
      </ToolRow>}
      <div ref={box} style={{ overflow: "auto" }}>
        <div className={`roll${drums ? " dr" : ""}`} style={{ "--c": LINES[t.color].hex } as CSSProperties}>
          <div className="rollkeys">{rows.map((p) => <button key={p} className={!drums && [1, 3, 6, 8, 10].includes(p % 12) ? "k" : ""} style={{ height: h }} onClick={() => tapNote(p)}>{drums ? (t.pads?.[p]?.name ?? PADS[p]) : p % 12 === 0 ? noteName(p) : ""}</button>)}</div>
          <div className="grid" style={{ width, height: rows.length * h }} onPointerDown={add} onContextMenu={(e) => e.preventDefault()}>
            <div style={{ position: "absolute", inset: 0, pointerEvents: "none" }} className="grid">
              {rows.map((p) => <div key={p} className={`rowbg${!drums && !inScale(p, meta) ? " out" : ""}`} style={{ top: yOf(p), height: h }} />)}
              {Array.from({ length: Math.ceil(r.length / step) }, (_, i) => <div key={i} className={`col${Math.abs((i * step) % meta.beats) < 1e-6 ? " bar" : ""}`} style={{ left: i * step * zoom, opacity: Math.abs((i * step) % 1) < 1e-6 ? 1 : 0.5 }} />)}
            </div>
            {behind.map((n, i) => <div key={`g${i}`} className="ghost" style={{ left: n.s * zoom, top: yOf(n.p) + 2, width: Math.max(4, n.l * zoom - 1), height: h - 4 }} />)}
            {r.notes.map((n, i) => n.s < r.length && (
              <div key={i} className={`note${on.includes(i) ? " on" : ""}${n.c !== undefined ? " maybe" : ""}`} style={{ left: n.s * zoom, top: yOf(n.p) + 1, width: Math.max(8, (drums ? step : n.l) * zoom - 1), height: h - 2, opacity: 0.45 + n.v * 0.55 }}
                onPointerDown={(e) => grab(e, i, false)} onDoubleClick={() => { if (!drums) { set(r.notes.filter((_, k) => k !== i)); setOn([]); } }}>
                {!drums && <i onPointerDown={(e) => grab(e, i, true)} />}
              </div>
            ))}
            {box2 && <div className="sweep" style={{ left: box2.x, top: box2.y, width: box2.w, height: box2.h }} />}
            <div ref={line} style={{ position: "absolute", top: 0, bottom: 0, width: 2, background: "#fff", pointerEvents: "none" }} />
          </div>
        </div>
      </div>
    </div>
  );
}
