import { Pause, Play, Repeat, SkipBack, Timer } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { engine } from "../audio/engine.ts";
import { NOTE_NAMES, SCALES, type Scale } from "../audio/model.ts";
import { useAdvanced } from "../lib/app.ts";
import { Meter, useFrame } from "./Timeline.tsx";
import { MicPicker } from "./Mic.tsx";
import { toggleLoop } from "./keys.ts";
import { record, setMeta, toStart, toggleMetronome, togglePlay, useStudio } from "./store.ts";

function Tempo() {
  const bpm = useStudio((s) => s.project!.meta.bpm);
  const [text, setText] = useState(String(bpm));
  const taps = useRef<number[]>([]);
  useEffect(() => setText(String(Math.round(bpm * 100) / 100)), [bpm]);
  const commit = () => { const v = Number(text); if (v >= 20 && v <= 400) setMeta({ bpm: v }); else setText(String(bpm)); };
  const tap = () => {
    const now = performance.now();
    taps.current = [...taps.current.filter((t) => now - t < 2500), now].slice(-6);
    if (taps.current.length > 2) setMeta({ bpm: Math.round(Math.min(400, Math.max(20, (60000 * (taps.current.length - 1)) / (now - taps.current[0])))) }, "tap");
  };
  return <><label><input aria-label="Tempo" inputMode="decimal" value={text} onChange={(e) => setText(e.target.value)} onBlur={commit} onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()} />BPM</label><button onClick={tap} title="Tap in time to set the tempo">Tap</button></>;
}

function Clock() {
  const bar = useRef<HTMLElement>(null), time = useRef<HTMLSpanElement>(null);
  useFrame(() => {
    const m = useStudio.getState().project?.meta;
    if (!m || !bar.current || !time.current) return;
    const b = engine.position(), s = (b * 60) / m.bpm;
    time.current.textContent = `${Math.floor(s / 60)}:${(Math.floor(s * 10) / 10 % 60).toFixed(1).padStart(4, "0")}`;
    bar.current.textContent = engine.countingIn ? "Count in" : `${Math.floor(b / m.beats) + 1}.${Math.floor(b % m.beats) + 1}`;
  });
  return <div className="now"><span ref={time}>0:00.0</span><small ref={bar} title="Bar and beat">1.1</small></div>;
}

/** Left and right output, split from the mixer's own meter so nothing in the sound path changes. */
function Output() {
  const taps = useRef<{ from: AudioNode; lr: AnalyserNode[] } | null>(null);
  const tap = (i: number) => () => {
    const from = engine.mixer?.meter;
    if (!from) return undefined;
    if (taps.current?.from !== from) {
      const split = from.context.createChannelSplitter(2);
      from.connect(split);
      taps.current = { from, lr: [0, 1].map((c) => { const a = from.context.createAnalyser(); a.fftSize = 2048; split.connect(a, c); return a; }) };
    }
    return taps.current.lr[i];
  };
  return <div className="out" aria-hidden><Meter flat node={tap(0)} /><Meter flat node={tap(1)} /></div>;
}

export function Transport() {
  const { playing, recording, metronome, snap } = useStudio();
  const meta = useStudio((s) => s.project!.meta);
  const { loop, beats } = meta;
  const adv = useAdvanced();
  const scales = (Object.keys(SCALES) as Scale[]).filter((s) => adv || s === "major" || s === "minor" || s === meta.scale);
  return (
    <section className="transport" aria-label="Transport">
      <div className="row"><div className="group">
        <Tempo />
        <label title="Beats per bar"><select aria-label="Beats per bar" style={{ backgroundImage: "none" }} value={beats} onChange={(e) => setMeta({ beats: Number(e.target.value) })}>{[2, 3, 4, 5, 6, 7].map((n) => <option key={n} value={n}>{n}/4</option>)}</select></label>
        <label title="Key"><select aria-label="Key" className="key" style={{ backgroundImage: "none" }} value={`${meta.key}-${meta.scale}`} onChange={(e) => { const [k, scale] = e.target.value.split("-"); setMeta({ key: Number(k), scale: scale as Scale }); }}>
          {scales.map((sc) => { const list = NOTE_NAMES.map((n, i) => <option key={sc + n} value={`${i}-${sc}`}>{n} {sc === "minor" ? "min" : sc === "major" ? "maj" : sc}</option>); return scales.length > 2 ? <optgroup key={sc} label={sc[0].toUpperCase() + sc.slice(1)}>{list}</optgroup> : list; })}
        </select></label>
      </div></div>
      <div className="group">
        <button aria-label="Back to start" title="Back to start (Enter)" onClick={toStart}><SkipBack size={17} fill="currentColor" /></button>
        <button aria-label={playing ? "Pause" : "Play"} title="Play or pause (Space)" onClick={togglePlay}>{playing ? <Pause size={18} fill="currentColor" strokeWidth={0} /> : <Play size={18} fill="currentColor" strokeWidth={0} />}</button>
        <button className={`recb${recording ? " on" : ""}`} aria-label={recording ? "Stop recording" : "Record"} title="Record (R)" onClick={record} />
        <MicPicker />
        <Clock />
        <button aria-label="Loop" aria-pressed={loop.on} title="Loop (C)" onClick={toggleLoop}><Repeat size={17} /></button>
        <button aria-label="Metronome" aria-pressed={metronome} title="Metronome (M)" onClick={toggleMetronome}><Timer size={17} /></button>
      </div>
      <div className="row side-r"><Output /><div className="group"><label>Snap <select aria-label="Snap" style={{ backgroundImage: "none" }} value={snap} onChange={(e) => useStudio.setState({ snap: Number(e.target.value) })}><option value={beats}>Bar</option><option value={1}>Beat</option><option value={0.5}>1/2</option><option value={0.25}>1/4</option><option value={0}>Off</option></select></label></div></div>
    </section>
  );
}
