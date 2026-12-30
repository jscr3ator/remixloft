import { Pause, Play } from "lucide-react";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { LINES, type MidiRegion, type Project, keyName, newProject, uid } from "../audio/model.ts";
import { attempt } from "../lib/app.ts";
import { db } from "../lib/db.ts";
import { clock } from "../lib/format.ts";
import { LOOPS } from "../studio/loops.ts";
import { pausePlayer, usePlayer } from "./player.tsx";

/** [track, colour, [loop, start bar, bars][]] */
const PARTS: [string, number, [string, number, number][]][] = [
  ["Keys", 1, [["chords", 0, 4], ["chords", 4, 4], ["chords 2", 8, 4], ["chords", 12, 4], ["chords 2", 16, 4]]],
  ["Drums", 0, [["hats and perc", 2, 2], ["beat", 4, 4], ["beat with fill", 8, 4], ["beat", 13, 3], ["beat with fill", 16, 4]]],
  ["Bass", 2, [["bass", 4, 4], ["bass 2", 8, 4], ["bass 2", 16, 4]]],
  ["Arp", 5, [["arp", 6, 2], ["arp 2", 8, 4], ["arp 2", 18, 2]]],
  ["Lead", 6, [["melody 2", 9, 3], ["melody", 12, 4], ["melody 2", 16, 3]]],
];
const BARS = 20;

/** A short song made of the studio's own loops, so it opens there exactly as it plays here. */
const compose = (): Project => {
  const p = newProject("Late Checkout"), meta = { ...p.meta, bpm: 82, key: 2, scale: "minor" as const, loop: { on: true, start: 0, end: BARS * 4 } };
  const regions: MidiRegion[] = [];
  const tracks = PARTS.map(([name, color, clips], order) => {
    const from = (id: string) => LOOPS.find((l) => l.id === `lofi-${id}`)!;
    const track = { ...from(clips[0][0]).track(), name, color, order };
    for (const [loop, bar, bars] of clips) regions.push({ id: uid(), type: "midi", track: track.id, name, start: bar * 4, length: bars * 4, notes: from(loop).notes(meta).filter((n) => n.s < bars * 4) });
    return track;
  });
  return { ...p, meta, tracks, regions };
};

function Clip({ r, color }: { r: MidiRegion; color: number }) {
  const ps = r.notes.map((n) => n.p), low = Math.min(...ps), span = Math.max(6, Math.max(...ps) - low);
  return <div className="sclip" style={{ "--c": LINES[color].hex, left: `${(r.start / (BARS * 4)) * 100}%`, width: `${(r.length / (BARS * 4)) * 100}%` } as CSSProperties}>
    <svg viewBox={`0 0 ${r.length} 100`} preserveAspectRatio="none" aria-hidden>{r.notes.map((n, i) => <rect key={i} x={n.s} width={Math.max(0.16, Math.min(n.l, r.length - n.s) - 0.06)} y={88 - ((n.p - low) / span) * 76} height="6" />)}</svg></div>;
}

/** The front page's demo is the product: a song, open, with every part yours to switch off. */
export function Session() {
  const [p, setP] = useState(useMemo(compose, []));
  const [on, setOn] = useState(false);
  const [beat, setBeat] = useState(0);
  const [, go] = useLocation();
  const engine = useRef<typeof import("../audio/engine.ts").engine | null>(null);
  useEffect(() => () => engine.current?.setProject(null), []);
  useEffect(() => { engine.current?.setProject(p); }, [p]);
  useEffect(() => {
    if (!on) return;
    let id = 0;
    const step = () => { setBeat(engine.current!.position()); id = requestAnimationFrame(step); };
    step();
    return () => cancelAnimationFrame(id);
  }, [on]);
  const other = usePlayer((s) => s.playing);
  useEffect(() => { if (other) engine.current?.pause(); }, [other]);
  const toggle = () => void attempt(async () => {
    if (on) { engine.current?.pause(); setOn(false); return; }
    pausePlayer();
    const e = engine.current ??= (await import("../audio/engine.ts")).engine;
    e.onStop = () => setOn(false);
    e.setProject(p);
    await e.play();
    setOn(true);
  });
  const seek = (x: number, box: DOMRect) => { const b = Math.max(0, Math.min(0.999, (x - box.left) / box.width)) * BARS * 4; setBeat(b); engine.current?.seek(b); if (!on) void (async () => { const e = engine.current ??= (await import("../audio/engine.ts")).engine; e.setProject(p); e.seek(b); toggle(); })(); };
  const flip = (id: string, k: "mute" | "solo") => setP({ ...p, tracks: p.tracks.map((t) => (t.id === id ? { ...t, [k]: !t[k] } : t)) });
  const open = () => void attempt(async () => {
    const mine = { ...p, id: uid(), updatedAt: Date.now(), meta: { ...p.meta, loop: { ...p.meta.loop, on: false } } };
    await (await db).put("projects", mine);
    go(`/studio/${mine.id}`);
  });
  const solo = p.tracks.some((t) => t.solo), at = `${(beat / (BARS * 4)) * 100}%`;
  return (
    <section className="session" aria-label="Demo song">
      <header>
        <button className="pb" style={{ width: 44, height: 44 }} aria-label={on ? "Pause the song" : "Play the song"} onClick={toggle}>{on ? <Pause size={18} fill="currentColor" strokeWidth={0} /> : <Play size={18} fill="currentColor" strokeWidth={0} style={{ marginLeft: 2 }} />}</button>
        <div className="grow"><strong>{p.meta.title}</strong><p className="small mute">{p.meta.bpm} BPM · {keyName(p.meta)}</p></div>
        <span className="mono mute stime">{clock((beat * 60) / p.meta.bpm)} / {clock((BARS * 240) / p.meta.bpm)}</span>
        <button className="btn" onClick={open}>Open this song</button>
      </header>
      <div className="sgrid">
        <i className="shead" /><div className="sruler" onClick={(e) => seek(e.clientX, e.currentTarget.getBoundingClientRect())}>{Array.from({ length: BARS / 4 }, (_, i) => <span key={i} style={{ left: `${(i * 400) / BARS}%` }}>{i * 4 + 1}</span>)}</div>
        {p.tracks.map((t) => <div key={t.id} className={`slane${t.mute || (solo && !t.solo) ? " off" : ""}`}>
          <div className="shead"><span className="grow cut">{t.name}</span><button className="sms" aria-pressed={t.mute} aria-label={`Mute ${t.name}`} onClick={() => flip(t.id, "mute")}>M</button><button className="sms s" aria-pressed={t.solo} aria-label={`Solo ${t.name}`} onClick={() => flip(t.id, "solo")}>S</button></div>
          <div className="sstrip" onClick={(e) => seek(e.clientX, e.currentTarget.getBoundingClientRect())}>{p.regions.filter((r) => r.track === t.id).map((r) => <Clip key={r.id} r={r as MidiRegion} color={t.color} />)}</div>
        </div>)}
        <div className="splay" aria-hidden><i style={{ left: at }} /></div>
      </div>
    </section>
  );
}
