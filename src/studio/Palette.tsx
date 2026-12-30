import { useMemo, useRef, useState } from "react";
import { FX, makeFx } from "../audio/fx.ts";
import { KITS, SYNTHS } from "../audio/instruments.ts";
import type { FxType } from "../audio/model.ts";
import { engine } from "../audio/engine.ts";
import { Modal } from "../ui/kit.tsx";
import { KEYS, label } from "./keys.ts";
import { type Panel, bounce, sections, setTrack, useStudio } from "./store.ts";

type Item = { name: string; keys?: string[]; run: () => unknown };
function items(): Item[] {
  const s = useStudio.getState(), p = s.project!, t = p.tracks.find((x) => x.id === s.track), open = (panel: Panel, name: string): Item => ({ name: `Open ${name}`, run: () => useStudio.setState({ panel }) });
  return [
    ...Object.values(KEYS).flat().filter((k) => k.run && k.name && k.on[0] !== "mod+KeyP").map((k) => ({ name: k.name, keys: label(k), run: k.run! })),
    open("mixer", "the mixer"), open("fx", "effects"), open("sound", "the instrument"), open("style", "style"), open("notes", "lyrics"), open("clip", "the clip editor"),
    ...sections(p).map((x) => ({ name: `Go to ${x.name}`, run: () => engine.seek(x.at) })),
    ...p.tracks.filter((x) => x.id !== t?.id).map((x) => ({ name: `Select ${x.name}`, run: () => useStudio.setState({ track: x.id, region: null }) })),
    ...(t ? [
      { name: `Bounce ${t.name} to audio`, run: () => void bounce(t.id) },
      ...Object.entries(FX).map(([id, d]) => ({ name: `Add ${d.name} to ${t.name}`, run: () => { setTrack(t.id, { fx: [...t.fx, makeFx(id as FxType)] }); useStudio.setState({ panel: "fx" }); } })),
      ...(t.kind === "instrument" ? Object.entries(SYNTHS) : t.kind === "drums" ? Object.entries(KITS) : []).map(([id, d]) => ({ name: `Use ${d.name} on ${t.name}`, run: () => setTrack(t.id, { sound: id }) })),
    ] : []),
  ];
}
/** Every action in the studio, found by typing part of its name. */
export function Palette({ close }: { close: () => void }) {
  const all = useMemo(items, []), [q, setQ] = useState(""), [at, setAt] = useState(0), list = useRef<HTMLUListElement>(null);
  const words = q.toLowerCase().split(/\s+/).filter(Boolean), hits = all.filter((x) => words.every((w) => x.name.toLowerCase().includes(w))).slice(0, 60), on = Math.min(at, hits.length - 1);
  const go = (x?: Item) => { if (!x) return; close(); void x.run(); };
  const move = (by: number) => { const n = (on + by + hits.length) % hits.length; setAt(n); list.current?.children[n]?.scrollIntoView({ block: "nearest" }); };
  return <Modal title="Find any action" onClose={close}>
    <input type="text" ref={(el) => { el?.setAttribute("autofocus", ""); }} autoComplete="off" aria-label="Search actions" placeholder="Reverb, quantise, section" value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }}
      onKeyDown={(e) => { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (hits.length) move(e.key === "ArrowDown" ? 1 : -1); } else if (e.key === "Enter") { e.preventDefault(); go(hits[on]); } }} />
    <ul className="palette" ref={list}>{hits.map((x, i) => <li key={x.name + i}><button className={i === on ? "on" : ""} tabIndex={-1} onPointerMove={() => i !== on && setAt(i)} onClick={() => go(x)}><span>{x.name}</span>{x.keys && <span>{x.keys.map((k, n) => <kbd key={n}>{k}</kbd>)}</span>}</button></li>)}</ul>
    {!hits.length && <p className="mute">Nothing matches.</p>}
  </Modal>;
}
