import { Pause, Play, SkipBack, Volume2 } from "lucide-react";
import { type CSSProperties, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "wouter";
import { LINES } from "../audio/model.ts";
import { attempt } from "../lib/app.ts";
import { db } from "../lib/db.ts";
import { pausePlayer, usePlayer } from "../ui/player.tsx";
import { BEATS, BPM, PARTS, type PartId, demoProject } from "./song.ts";

const SECONDS = (BEATS * 60) / BPM, LEAD = 0.1;
type Mix = Record<PartId, { volume: number; mute: boolean; solo: boolean }>;
type Sound = { ctx: AudioContext; out: GainNode; meter: AnalyserNode; tracks: Record<PartId, { gain: GainNode; meter: AnalyserNode; buffer: AudioBuffer }> };

/** Loads each part once. The files hold one full pass with a little either side, so the loop has no gap. */
async function load(): Promise<Sound> {
  const ctx = new AudioContext(), out = new GainNode(ctx, { gain: 0.85 }), meter = new AnalyserNode(ctx, { fftSize: 1024 });
  const safe = new DynamicsCompressorNode(ctx, { threshold: -3, ratio: 20, attack: 0.002, release: 0.1, knee: 0 });
  out.connect(safe).connect(meter).connect(ctx.destination);
  const tracks = Object.fromEntries(await Promise.all(PARTS.map(async (p) => {
    const r = await fetch(`/demo/${p.id}.mp3`);
    if (!r.ok) throw new Error("The song couldn't be loaded. Check your connection and try again.");
    const gain = new GainNode(ctx), m = new AnalyserNode(ctx, { fftSize: 512 });
    gain.connect(m); gain.connect(out);
    return [p.id, { gain, meter: m, buffer: await ctx.decodeAudioData(await r.arrayBuffer()) }];
  }))) as Sound["tracks"];
  return { ctx, out, meter, tracks };
}
const level = (a: AnalyserNode, buf: Float32Array<ArrayBuffer>) => { a.getFloatTimeDomainData(buf); let m = 0; for (const v of buf) m = Math.max(m, Math.abs(v)); return m; };

/** A real project, laid out like the studio, that plays and can be mixed before anyone signs up. */
export function Demo() {
  const [, go] = useLocation();
  const [mix, setMix] = useState(() => Object.fromEntries(PARTS.map((p) => [p.id, { volume: p.volume, mute: false, solo: false }])) as Mix);
  const [playing, setPlaying] = useState(false), [loading, setLoading] = useState(false);
  const root = useRef<HTMLDivElement>(null), sound = useRef<Sound>(null), sources = useRef<AudioBufferSourceNode[]>([]), from = useRef(0), began = useRef(0), alive = useRef(true);
  const solo = PARTS.some((p) => mix[p.id].solo);
  const heard = (id: PartId) => !mix[id].mute && (!solo || mix[id].solo);
  const at = () => (sources.current.length && sound.current ? (from.current + Math.max(0, sound.current.ctx.currentTime - began.current)) % SECONDS : from.current);
  const halt = () => { from.current = at(); for (const s of sources.current) { s.stop(); s.disconnect(); } sources.current = []; };

  const start = () => {
    const s = sound.current!;
    began.current = s.ctx.currentTime + 0.05;
    sources.current = PARTS.map((p) => { const t = s.tracks[p.id], n = new AudioBufferSourceNode(s.ctx, { buffer: t.buffer, loop: true, loopStart: LEAD, loopEnd: LEAD + SECONDS }); n.connect(t.gain); n.start(began.current, LEAD + from.current); return n; });
  };
  const toggle = async () => {
    if (loading) return;
    if (playing) { halt(); setPlaying(false); return; }
    await attempt(async () => {
      if (!sound.current) { setLoading(true); try { sound.current = await load(); } finally { setLoading(false); } }
      if (!alive.current) { void sound.current.ctx.close(); return; }
      await sound.current.ctx.resume();
      pausePlayer(); apply(0); start(); setPlaying(true);
    });
  };
  const seek = (s: number) => { const on = !!sources.current.length; if (on) halt(); from.current = Math.min(SECONDS - 0.01, Math.max(0, s)); if (on) start(); draw(); };
  const apply = (glide = 0.015) => { const s = sound.current; if (s) for (const p of PARTS) s.tracks[p.id].gain.gain.setTargetAtTime(heard(p.id) ? mix[p.id].volume / p.volume : 0, s.ctx.currentTime, glide || 0.001); };
  useEffect(() => { apply(); });

  const draw = () => {
    const el = root.current; if (!el) return;
    const t = at(), beat = (t * BPM) / 60;
    el.style.setProperty("--at", String(t / SECONDS));
    el.querySelector("output")!.textContent = `${Math.floor(beat / 4) + 1}.${Math.floor(beat % 4) + 1}`;
  };
  useEffect(() => {
    if (!playing) { root.current?.querySelectorAll<HTMLElement>(".meter i").forEach((i) => i.style.removeProperty("clip-path")); return; }
    const buf = new Float32Array(512), big = new Float32Array(1024), meters = [...root.current!.querySelectorAll<HTMLElement>(".lane .meter i")], main = root.current!.querySelector<HTMLElement>(".out .meter i")!, held = PARTS.map(() => 0);
    let frame = 0, top = 0;
    const show = (i: HTMLElement, v: number) => { i.style.clipPath = `inset(0 ${100 - Math.min(100, Math.max(0, (20 * Math.log10(v || 1e-5) + 48) / 0.48))}% 0 0)`; };
    const tick = () => {
      const s = sound.current!;
      PARTS.forEach((p, i) => { held[i] = Math.max(level(s.tracks[p.id].meter, buf), held[i] * 0.93); show(meters[i], held[i]); });
      top = Math.max(level(s.meter, big), top * 0.93); show(main, top);
      draw(); frame = requestAnimationFrame(tick);
    };
    tick();
    return () => cancelAnimationFrame(frame);
  }, [playing]);
  // Someone starting a song elsewhere on the page stops this one.
  useEffect(() => usePlayer.subscribe((s, old) => { if (s.playing && !old.playing && sources.current.length) { halt(); setPlaying(false); } }), []);
  useEffect(() => { alive.current = true; return () => { alive.current = false; halt(); void sound.current?.ctx.close(); sound.current = null; }; }, []);

  const set = (id: PartId, x: Partial<Mix[PartId]>) => setMix((m) => ({ ...m, [id]: { ...m[id], ...x } }));
  const open = () => void attempt(async () => { const p = demoProject(mix); await (await db).put("projects", p); go(`/studio/${p.id}`); });
  const clips = useMemo(() => PARTS.map((p) => {
    const ps = p.notes.map((n) => n.p), low = Math.min(...ps), span = Math.max(1, Math.max(...ps) - low);
    return <svg key={p.id} viewBox={`0 0 ${BEATS * 10} 100`} preserveAspectRatio="none" aria-hidden>{p.notes.map((n, i) => <rect key={i} x={n.s * 10} y={88 - ((n.p - low) / span) * 78} width={Math.max(1.6, n.l * 10 - 0.6)} height={p.id === "drums" ? 9 : 6} opacity={0.45 + n.v * 0.4} />)}</svg>;
  }), []);

  return <div className="demo" ref={root} role="group" aria-label="A song you can play and mix">
    <div className="demo-bar">
      <div className="row"><button className="demo-play" onClick={() => void toggle()} aria-label={playing ? "Pause" : "Play"} aria-busy={loading}>{playing ? <Pause size={20} fill="currentColor" /> : <Play size={20} fill="currentColor" />}<span>{loading ? "Loading" : playing ? "Pause" : "Play"}</span></button><button className="icon" aria-label="Back to the start" onClick={() => seek(0)}><SkipBack size={18} /></button></div>
      <div className="demo-info"><strong>Corner Table</strong><output>1.1</output><span>{BPM} BPM</span><span>A minor</span></div>
      <div className="row out"><Volume2 size={16} aria-hidden /><span className="meter"><i /></span><button className="btn" onClick={open}>Open in the studio</button></div>
    </div>
    <div className="demo-ruler"><span>{PARTS.length} tracks</span><button aria-label="Move the playhead" onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); if (e.detail) seek(((e.clientX - b.left) / b.width) * SECONDS); }}>{Array.from({ length: 8 }, (_, i) => <i key={i}>{i + 1}</i>)}</button></div>
    <div className="demo-lanes">
      {PARTS.map((p, i) => { const m = mix[p.id]; return <div key={p.id} className={`lane${heard(p.id) ? "" : " quiet"}`} style={{ "--c": LINES[p.color].hex } as CSSProperties}>
        <div className="demo-head"><strong>{p.name}</strong><div className="ms"><button aria-pressed={m.mute} aria-label={`Mute ${p.name}`} onClick={() => set(p.id, { mute: !m.mute })}>M</button><button className="solo" aria-pressed={m.solo} aria-label={`Solo ${p.name}`} onClick={() => set(p.id, { solo: !m.solo })}>S</button></div>
          <input type="range" min={0} max={1} step={0.01} value={m.volume} aria-label={`${p.name} volume`} style={{ "--v": `${m.volume * 100}%` } as CSSProperties} onChange={(e) => set(p.id, { volume: Number(e.target.value) })} /><span className="meter"><i /></span></div>
        <div className="demo-clip">{clips[i]}</div>
      </div>; })}
      <span className="demo-line" aria-hidden />
    </div>
  </div>;
}
