import { type CSSProperties, useEffect, useRef, useState } from "react";
import { KITS, SYNTHS, playDrum, playSynth } from "../audio/instruments.ts";
import { SAMPLED, chooseZone } from "../audio/sampled.ts";
import { LINES } from "../audio/model.ts";
import { attempt } from "../lib/app.ts";
import { pausePlayer } from "../ui/player.tsx";

const LOW = new Set(["Bass"]), PHRASE = [0, 3, 7, 10], BEAT = [[0, 0], [4, 0.25], [1, 0.5], [4, 0.75], [0, 1], [0, 1.25], [1, 1.5], [5, 1.75]];
const groups = [...Map.groupBy(Object.entries(SYNTHS), ([, s]) => s.group)].map(([name, list]) => [name, list.map(([id, s]) => ({ id, name: s.name, kit: false }))] as const)
  .concat([["Drum kits", Object.entries(KITS).map(([id, k]) => ({ id, name: k.name, kit: true }))]]).sort((a, b) => b[1].length - a[1].length);

/** Every built-in sound, each a tap away. Only the recordings a preview needs are fetched, not the whole instrument. */
export function Sounds() {
  const [on, setOn] = useState(""), ctx = useRef<AudioContext>(null), out = useRef<GainNode>(null), files = useRef(new Map<string, AudioBuffer>()), turn = useRef(0);
  useEffect(() => () => { turn.current++; void ctx.current?.close(); ctx.current = null; }, []);
  const hear = (id: string, group: string, kit: boolean) => void attempt(async () => {
    const mine = ++turn.current, c = (ctx.current ??= new AudioContext());
    pausePlayer(); setOn(id); await c.resume();
    // A new sound cuts off the last one.
    out.current?.gain.setTargetAtTime(0, c.currentTime, 0.02);
    const g = (out.current = new GainNode(c, { gain: 0.7 })); g.connect(c.destination);
    const notes = kit ? BEAT.map(([p, t]) => ({ p, t, l: 0.3 })) : PHRASE.map((d, i) => ({ p: (LOW.has(group) ? 33 : 57) + d, t: i * 0.24, l: i === 3 ? 1.4 : 0.5 }));
    const s = SAMPLED[id];
    try {
      if (s) {
        const zones = notes.map((n) => (kit ? chooseZone(s.zones, 60, 100, n.p) : chooseZone(s.zones, Math.min(Math.max(n.p, Math.min(...s.zones.map((z) => z.low))), Math.max(...s.zones.map((z) => z.high))), 95)));
        await Promise.all([...new Set(zones.flatMap((z) => (z ? [z.file] : [])))].map(async (f) => { const k = `${id}/${f}`; if (files.current.has(k)) return; const r = await fetch(`/sounds/${k}`); if (!r.ok) throw new Error("That sound couldn't be loaded. Try again."); files.current.set(k, await c.decodeAudioData(await r.arrayBuffer())); }));
        if (mine !== turn.current) return;
        notes.forEach((n, i) => { const z = zones[i]; if (!z) return; const at = c.currentTime + 0.05 + n.t, src = new AudioBufferSourceNode(c, { buffer: files.current.get(`${id}/${z.file}`)!, playbackRate: kit ? 1 : 2 ** ((n.p - z.root) / 12) }), v = new GainNode(c, { gain: s.gain * 0.7 }); src.connect(v).connect(g); src.start(at); if (!kit) { v.gain.setTargetAtTime(0, at + n.l, 0.12); src.stop(at + n.l + 0.8); } });
      } else notes.forEach((n) => (kit ? playDrum(c, g, id, n.p, 0.8, c.currentTime + 0.05 + n.t) : playSynth(c, g, id, n.p, 0.75, c.currentTime + 0.05 + n.t, n.l)));
      setTimeout(() => mine === turn.current && setOn(""), 2300);
    } catch (e) { if (mine === turn.current) setOn(""); throw e; }
  });
  return <div className="sounds">{groups.map(([name, list], i) => <section key={name} style={{ "--c": LINES[i % LINES.length].hex } as CSSProperties}><h3>{name}</h3><ul>{list.map((s) => <li key={s.id}><button aria-pressed={on === s.id} onClick={() => hear(s.id, name, s.kit)}>{s.name}</button></li>)}</ul></section>)}</div>;
}
