import { Upload } from "lucide-react";
import { type MouseEvent as RME, useEffect, useRef, useState } from "react";
import { buffers, importAudio } from "../audio/files.ts";
import { LINES, type Sample, type Track, noteName } from "../audio/model.ts";
import { attempt } from "../lib/app.ts";
import { detectPitch, peaksOf } from "../lib/dsp.ts";
import { Knob } from "../ui/kit.tsx";
import { setTrack } from "./store.ts";

/** Makes an instrument from audio, working out which note it is so the keys play in tune. */
export function sampleFrom(asset: string, name: string, start = 0, end?: number): Sample {
  const b = buffers.get(asset)!, x = b.getChannelData(0), stop = end ?? b.duration;
  const found: number[] = [];
  for (let i = 1; i < 12; i++) {
    const at = Math.floor((start + ((stop - start) * i) / 14) * b.sampleRate), hz = at + 4096 < x.length ? detectPitch(x.subarray(at, at + 4096), b.sampleRate) : 0;
    if (hz) found.push(Math.round(69 + 12 * Math.log2(hz / 440)));
  }
  found.sort((p, q) => p - q);
  return { asset, name: name.slice(0, 40), root: found[Math.floor(found.length / 2)] ?? 60, start, end: stop };
}

export function SamplePicker({ t }: { t: Track }) {
  const load = (f?: File) => f && attempt(async () => { const a = await importAudio(f, f.name); setTrack(t.id, { sound: "sample", sample: sampleFrom(a.id, f.name.replace(/\.\w+$/, "")) }); });
  return <>
    <h4>Your own</h4>
    {t.sample && <button className={t.sound === "sample" ? "on" : ""} onClick={() => setTrack(t.id, { sound: "sample" })}>{t.sample.name}</button>}
    <label className="pickfile"><Upload size={14} />{t.sample ? "Use another sound" : "Use any sound"}<input type="file" hidden accept="audio/*" onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ""; }} /></label>
  </>;
}

export function SampleEditor({ t }: { t: Track }) {
  const s = t.sample!, ref = useRef<HTMLCanvasElement>(null), [, redraw] = useState(0);
  const buf = buffers.get(s.asset), total = buf?.duration ?? s.end;
  useEffect(() => { const f = () => redraw((n) => n + 1); addEventListener("audio-loaded", f); return () => removeEventListener("audio-loaded", f); }, []);
  const put = (p: Partial<Sample>, key?: string) => setTrack(t.id, { sample: { ...s, ...p } }, key);
  useEffect(() => {
    const c = ref.current!, g = c.getContext("2d")!;
    c.width = 600; c.height = 64;
    if (!buf) return;
    peaksOf(buf.getChannelData(0), 200).forEach((v, i) => { const at = (i / 200) * total; g.fillStyle = at >= s.start && at <= s.end ? LINES[t.color].hex : "#52514d"; const h = Math.max(1.5, v * 60); g.fillRect(i * 3, 32 - h / 2, 2, h); });
  }, [buf, s.start, s.end, t.color, total]);
  // Ctrl-click sets where the sound starts; Ctrl-double-click sets where it ends.
  const first = useRef(s.start);
  const mark = (e: RME<HTMLCanvasElement>, end: boolean) => {
    if (!e.ctrlKey && !e.metaKey) return;
    const b = e.currentTarget.getBoundingClientRect(), at = ((e.clientX - b.left) / b.width) * total;
    if (end) return put({ start: first.current, end: Math.max(first.current + 0.02, at) }, "smp");
    if (e.detail === 1) { first.current = s.start; put({ start: Math.min(at, s.end - 0.02) }, "smp"); }
  };
  return <div className="sampler">
    <canvas ref={ref} aria-label={`${s.name} waveform`} title="Ctrl-click sets the start. Ctrl-double-click sets the end." onClick={(e) => mark(e, false)} onDoubleClick={(e) => mark(e, true)} />
    <Knob label="Start" min={0} max={total} step={0.01} unit="s" reset={0} value={s.start} onChange={(v) => put({ start: Math.min(v, s.end - 0.02) }, "smp")} />
    <Knob label="End" min={0} max={total} step={0.01} unit="s" reset={total} value={s.end} onChange={(v) => put({ end: Math.max(v, s.start + 0.02) }, "smp")} />
    <Knob label="Root note" min={24} max={96} value={s.root} text={noteName(s.root)} reset={60} onChange={(root) => put({ root }, "smp")} />
  </div>;
}
