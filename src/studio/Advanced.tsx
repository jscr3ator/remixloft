import { type CSSProperties, type PointerEvent as RPE, useEffect, useRef, useState } from "react";
import { engine } from "../audio/engine.ts";
import { eqxBands, eqxSet, makeFx } from "../audio/fx.ts";
import { SYNTHS } from "../audio/instruments.ts";
import { type Reading, loudnessAll, loudnessNow } from "../audio/loudness.ts";
import { type Fx, type Play, type Track, type Tweak, reaches } from "../audio/model.ts";
import { SAMPLED } from "../audio/sampled.ts";
import { ARPS, CHORDS, RATES } from "../audio/play.ts";
import { render } from "../audio/render.ts";
import { attempt } from "../lib/app.ts";
import { Knob } from "../ui/kit.tsx";
import { drag, useFrame } from "./Timeline.tsx";
import { addBus, printStyle, setTrack, useStudio } from "./store.ts";

// ---- Routing ----
/** Where a track plays to, what it's sent to, and what makes it dip. Choices that would loop back on themselves aren't offered. */
export function RouteCard({ t }: { t: Track }) {
  const p = useStudio((s) => s.project!);
  const others = p.tracks.filter((x) => x.id !== t.id), name = (id: string) => p.tracks.find((x) => x.id === id)?.name;
  const feeds = others.filter((x) => !reaches(p, x.id, t.id)), sends = t.sends ?? {};
  const put = (x: Partial<Track>, key?: string) => setTrack(t.id, x, key);
  const duck = t.duck && name(t.duck.from) ? t.duck : undefined;
  return <section className="fxcard" aria-label="Routing"><header><h3 style={{ marginLeft: 0 }}>Routing</h3></header>
    <label className="field">Plays into<select value={t.out && name(t.out) ? t.out : ""} onChange={(e) => (e.target.value === "+" ? addBus("Group", [], (_, out) => ({ out }), t.id) : put({ out: e.target.value || undefined }))}>
      <option value="">Main output</option>{feeds.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="+">New group</option></select></label>
    <label className="field">Dips when this plays<select value={duck?.from ?? ""} onChange={(e) => put({ duck: e.target.value ? { amount: 0.8, release: 250, ...duck, from: e.target.value } : undefined })}>
      <option value="">Nothing</option>{others.filter((x) => x.id === duck?.from || !reaches(p, t.id, x.id)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></label>
    {duck && <div className="dials">
      <Knob label="Dip" min={0} max={100} unit="%" value={Math.round(duck.amount * 100)} reset={80} onChange={(v) => put({ duck: { ...duck, amount: v / 100 } }, "duck")} />
      <Knob label="Recover" min={30} max={1200} step={10} unit="ms" value={duck.release} reset={250} onChange={(release) => put({ duck: { ...duck, release } }, "duck")} /></div>}
    <label className="field">Also send to<select value="" onChange={(e) => { const v = e.target.value; if (v === "+") addBus("Shared reverb", [makeFx("reverb", { mix: 100, size: 2.5 })], (x, id) => ({ sends: { ...x.sends, [id]: 0.5 } }), t.id); else if (v) put({ sends: { ...sends, [v]: 0.5 } }); }}>
      <option value="">Add a send</option>{feeds.filter((x) => !(x.id in sends)).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}<option value="+">New shared reverb</option></select></label>
    <div className="dials">{Object.entries(sends).filter(([id]) => name(id)).map(([id, v]) => <div key={id} className="stack" style={{ gap: 2, justifyItems: "center" }}>
      <Knob label={name(id)!} min={0} max={100} unit="%" value={Math.round(v * 100)} reset={50} onChange={(x) => put({ sends: { ...sends, [id]: x / 100 } }, "send" + id)} />
      <button className="small mute" onClick={() => { const { [id]: _, ...rest } = sends; put({ sends: rest }); }}>Remove</button></div>)}</div>
  </section>;
}

// ---- Instrument shape and playing style ----
export function StylePanel({ t }: { t: Track }) {
  if (t.kind === "audio") return null;
  const y = SYNTHS[t.sound], w = t.tweak ?? {}, s = t.play ?? {}, keys = t.kind === "instrument";
  const tweak = (x: Partial<Tweak>) => setTrack(t.id, { tweak: { ...w, ...x } }, "tweak");
  const play = (x: Partial<Play>) => setTrack(t.id, { play: { ...s, ...x } }, "play");
  const rates = RATES.map(([v, l]) => <option key={l} value={v}>{l}</option>);
  return <div className="fxrow">
    {keys && y && t.sound !== "sample" && <section className="fxcard" aria-label="Sound shape" style={{ width: 330 }}><header><h3 style={{ marginLeft: 0 }}>Sound shape</h3>{t.tweak && <button className="btn sm line" onClick={() => setTrack(t.id, { tweak: undefined })}>Reset</button>}</header>
      <div className="dials">
        <Knob label="Tone" min={-100} max={100} value={w.tone ?? 0} reset={0} onChange={(tone) => tweak({ tone })} />
        <Knob label="Resonance" min={0} max={20} step={0.5} value={w.reso ?? 0} reset={0} onChange={(reso) => tweak({ reso })} />
        <Knob label="Attack" min={0.002} max={2} step={0.002} unit="s" value={w.attack ?? y.a} reset={y.a} onChange={(attack) => tweak({ attack })} />
        <Knob label="Release" min={0.02} max={4} step={0.02} unit="s" value={w.release ?? y.r} reset={y.r} onChange={(release) => tweak({ release })} />
        {!SAMPLED[t.sound] && <><Knob label="Detune" min={0} max={50} unit="ct" value={w.wide ?? 0} reset={0} onChange={(wide) => tweak({ wide })} />
        <Knob label="Sub" min={0} max={100} unit="%" value={Math.round((w.sub ?? 0) * 100)} reset={0} onChange={(v) => tweak({ sub: v / 100 })} /></>}
        <Knob label="Octave" min={-3} max={3} value={w.octave ?? 0} reset={0} onChange={(octave) => tweak({ octave })} />
      </div></section>}
    {keys && <section className="fxcard" aria-label="Chords"><header><h3 style={{ marginLeft: 0 }}>Chords</h3></header>
      <label className="field">Each key plays<select value={s.chord ?? 0} onChange={(e) => play({ chord: Number(e.target.value) || undefined })}>{CHORDS.map((c, i) => <option key={c} value={i}>{i ? c : "One note"}</option>)}</select></label>
      <label className="check"><input type="checkbox" checked={!!s.fit} onChange={(e) => play({ fit: e.target.checked || undefined })} />Keep notes in the song's key</label>
      <div className="dials"><Knob label="Strum" min={0} max={0.25} step={0.005} unit="beats" value={s.strum ?? 0} reset={0} onChange={(strum) => play({ strum })} /></div></section>}
    {keys && <section className="fxcard" aria-label="Arpeggiator"><header><h3 style={{ marginLeft: 0 }}>Arpeggiator</h3></header>
      <label className="field">Order<select value={s.arp ?? 0} onChange={(e) => play({ arp: Number(e.target.value) || undefined })}>{ARPS.map((c, i) => <option key={c} value={i}>{c}</option>)}</select></label>
      {!!s.arp && <><label className="field">Speed<select value={s.arpRate ?? 0.25} onChange={(e) => play({ arpRate: Number(e.target.value) })}>{rates}</select></label>
      <div className="dials"><Knob label="Octaves" min={1} max={4} value={s.arpOct ?? 1} reset={1} onChange={(arpOct) => play({ arpOct })} /><Knob label="Length" min={10} max={150} unit="%" value={s.gate ?? 80} reset={80} onChange={(gate) => play({ gate })} /></div></>}</section>}
    <section className="fxcard" aria-label="Groove"><header><h3 style={{ marginLeft: 0 }}>Groove</h3></header>
      <label className="field">Swing<select value={s.swingGrid ?? 0.5} onChange={(e) => play({ swingGrid: Number(e.target.value) })}><option value={0.5}>1/8 notes</option><option value={0.25}>1/16 notes</option></select></label>
      <div className="dials"><Knob label="Swing" min={0} max={100} unit="%" value={s.swing ?? 0} reset={0} onChange={(swing) => play({ swing })} /><Knob label="Looseness" min={0} max={100} unit="%" value={s.loose ?? 0} reset={0} onChange={(loose) => play({ loose })} /></div></section>
    <section className="fxcard" aria-label="Note echo"><header><h3 style={{ marginLeft: 0 }}>Note echo</h3></header>
      <label className="field">Spacing<select value={s.echoRate ?? 0.5} onChange={(e) => play({ echoRate: Number(e.target.value) })}>{rates}</select></label>
      <div className="dials"><Knob label="Repeats" min={0} max={6} value={s.echo ?? 0} reset={0} onChange={(echo) => play({ echo })} /></div></section>
    {t.play && <div className="fxcard bare"><button className="btn sm line" title="Turns the style into ordinary notes you can edit" onClick={() => printStyle(t.id)}>Write into clips</button><button className="btn sm line" onClick={() => setTrack(t.id, { play: undefined })}>Reset style</button></div>}
  </div>;
}

// ---- Drawing sound ----
const LOW = 20, HIGH = 20000, xOf = (hz: number, w: number) => (Math.log(hz / LOW) / Math.log(HIGH / LOW)) * w, hzAt = (x: number, w: number) => LOW * (HIGH / LOW) ** (x / w);
/** Sizes a canvas to its box and returns what's needed to draw in it. */
function pen(c: HTMLCanvasElement) {
  const r = devicePixelRatio || 1, w = c.clientWidth, h = c.clientHeight;
  if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) { c.width = Math.round(w * r); c.height = Math.round(h * r); }
  const g = c.getContext("2d")!;
  g.setTransform(r, 0, 0, r, 0, 0);
  g.clearRect(0, 0, w, h);
  return { g, w, h };
}
function drawSpectrum(g: CanvasRenderingContext2D, w: number, h: number, node: AnalyserNode | undefined, bins: Float32Array<ArrayBuffer>, fill: string) {
  g.strokeStyle = "#333331"; g.fillStyle = "#9f9d96"; g.font = "11px 'Instrument Sans Variable', sans-serif"; g.lineWidth = 1;
  for (const [hz, l] of [[100, "100"], [1000, "1k"], [10000, "10k"]] as const) { const x = Math.round(xOf(hz, w)) + 0.5; g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); g.fillText(l, x + 4, h - 5); }
  if (!node || engine.ctx?.state !== "running") return;
  node.getFloatFrequencyData(bins);
  const step = node.context.sampleRate / node.fftSize, n = node.frequencyBinCount;
  g.beginPath(); g.moveTo(0, h);
  for (let x = 0; x <= w; x += 2) {
    const a = hzAt(x, w) / step, b = Math.max(a, hzAt(x + 2, w) / step);
    let v = -140;
    if (b - a < 1) { const i = Math.min(n - 2, Math.floor(a)), f = a - i; v = bins[i] * (1 - f) + bins[i + 1] * f; } else for (let i = Math.floor(a); i <= b && i < n; i++) v = Math.max(v, bins[i]);
    // Tilted so a balanced mix reads as roughly level.
    const y = (v + 96 + 3 * Math.log2(Math.max(LOW, a * step) / 1000)) / 86;
    g.lineTo(x, h - Math.max(0, Math.min(1, y)) * h);
  }
  g.lineTo(w, h); g.fillStyle = fill; g.fill();
}

const HANDLES = [{ f: "hp" }, { f: "lsf", g: "lsg" }, { f: "b1f", g: "b1g", q: "b1q" }, { f: "b2f", g: "b2g", q: "b2q" }, { f: "hsf", g: "hsg" }, { f: "lp" }] as { f: string; g?: string; q?: string }[];
let bands: BiquadFilterNode[] | null = null;
/** The graphic EQ: its curve over the sound going through, with a point to drag for each band. Scrolling over a point changes its width. */
export function EqCurve({ f, node, color, set }: { f: Fx; node: () => AnalyserNode | undefined; color: string; set: (p: Record<string, number>) => void }) {
  const ref = useRef<HTMLCanvasElement>(null), bins = useRef(new Float32Array(2048)), box = useRef<HTMLDivElement>(null), [size, setSize] = useState([440, 150]);
  useEffect(() => { const o = new ResizeObserver(([e]) => setSize([e.contentRect.width, e.contentRect.height])); o.observe(box.current!); return () => o.disconnect(); }, []);
  const [w, h] = size, y = (db: number) => h / 2 - (db / 20) * (h / 2);
  const wheel = useRef<(e: WheelEvent) => void>(() => {});
  wheel.current = (e) => { const i = (e.target as HTMLElement).dataset.band, q = i && HANDLES[Number(i)].q; if (!q) return; e.preventDefault(); set({ [q]: Math.min(10, Math.max(0.2, Number((f.p[q] * (e.deltaY < 0 ? 1.12 : 0.89)).toFixed(2)))) }); };
  useEffect(() => { const el = box.current!, on = (e: WheelEvent) => wheel.current(e); el.addEventListener("wheel", on, { passive: false }); return () => el.removeEventListener("wheel", on); }, []);
  useFrame(() => {
    const { g, w, h } = pen(ref.current!);
    drawSpectrum(g, w, h, node(), bins.current, "#ffffff14");
    bands ??= eqxBands(new OfflineAudioContext(1, 1, 44100));
    eqxSet(bands, f.p, (a, v) => void (a.value = v));
    const n = Math.floor(w / 2) + 1, hz = new Float32Array(n).map((_, i) => hzAt(i * 2, w)), sum = new Float32Array(n), mag = new Float32Array(n), ph = new Float32Array(n);
    for (const b of bands) { b.getFrequencyResponse(hz, mag, ph); for (let i = 0; i < n; i++) sum[i] += 20 * Math.log10(Math.max(1e-6, mag[i])); }
    g.beginPath(); sum.forEach((v, i) => g.lineTo(i * 2, h / 2 - (v / 20) * (h / 2))); g.strokeStyle = f.on ? color : "#9f9d96"; g.lineWidth = 2; g.stroke();
  });
  const grab = (e: RPE, b: (typeof HANDLES)[number]) => { const x0 = xOf(f.p[b.f], w), g0 = b.g ? f.p[b.g] : 0; drag(e, (dx, dy) => set({ [b.f]: Math.round(Math.min(HIGH, Math.max(LOW, hzAt(x0 + dx, w)))), ...(b.g ? { [b.g]: Math.round(Math.min(18, Math.max(-18, g0 - (dy / (h / 2)) * 20)) * 10) / 10 } : {}) })); };
  return <div className="eqcurve" ref={box}><canvas ref={ref} aria-label="EQ curve" />
    {HANDLES.map((b, i) => <button key={b.f} data-band={i} aria-label={["Low cut", "Low", "Mid 1", "Mid 2", "High", "High cut"][i]} title={`${["Low cut", "Low", "Mid 1", "Mid 2", "High", "High cut"][i]}: ${f.p[b.f]} Hz${b.g ? `, ${f.p[b.g]} dB` : ""}`} style={{ left: xOf(f.p[b.f], w), top: y(b.g ? f.p[b.g] : 0), "--c": color } as CSSProperties} onPointerDown={(e) => grab(e, b)} />)}
  </div>;
}

/** Listens to the main output without changing it. */
function listen(ctx: BaseAudioContext, from: AudioNode, got: (r: Reading) => void) {
  const n = new AudioWorkletNode(ctx, "loudness", { outputChannelCount: [1] });
  n.port.onmessage = (e) => got(e.data);
  from.connect(n).connect(ctx.destination); // It puts out silence; being connected keeps it running.
  return () => { from.disconnect(n); n.disconnect(); n.port.postMessage("stop"); };
}
const say = (v: number) => (v > -70 && Number.isFinite(v) ? v.toFixed(1) : "–");
export function Meters() {
  const ref = useRef<HTMLCanvasElement>(null), bins = useRef(new Float32Array(2048)), list = useRef<Reading[]>([]), nums = useRef<(HTMLElement | null)[]>([]), dot = useRef<HTMLElement>(null);
  const [song, setSong] = useState<{ l: number; peak: number } | null>(null), [busy, setBusy] = useState(false);
  const playing = useStudio((s) => s.playing);
  useEffect(() => {
    let off = () => {}, gone = false;
    // The mixer only exists once something has played.
    void (playing ? engine.start() : Promise.resolve()).then(() => {
      const mix = engine.mixer;
      if (mix && !gone) off = listen(mix.ctx, mix.meter, (r) => { list.current.push(r); if (list.current.length > 18000) list.current.shift(); });
    });
    return () => { gone = true; off(); };
  }, [playing]);
  useEffect(() => { if (playing) list.current = []; }, [playing]);
  useFrame(() => {
    const { g, w, h } = pen(ref.current!);
    drawSpectrum(g, w, h, engine.mixer?.meter, bins.current, "#eeece766");
    const e = list.current.map((x) => x.e), vals = [say(loudnessNow(e, 4)), say(loudnessNow(e, 30))];
    vals.forEach((v, i) => { const el = nums.current[i]; if (el && el.textContent !== v) el.textContent = v; });
    if (dot.current) dot.current.style.left = `${((list.current.at(-1)?.corr ?? 1) + 1) * 50}%`;
  });
  const measure = async () => {
    setBusy(true);
    await attempt(async () => {
      const buf = await render(useStudio.getState().project!), ctx = new OfflineAudioContext(2, buf.length, buf.sampleRate), all: Reading[] = [];
      const { loadWorklets } = await import("../audio/graph.ts");
      await loadWorklets(ctx);
      const src = new AudioBufferSourceNode(ctx, { buffer: buf });
      listen(ctx, src, (r) => all.push(r));
      src.start();
      await ctx.startRendering();
      // Readings arrive as messages, a moment after the render itself ends.
      for (let i = 0; i < 40 && all.length < Math.floor(buf.duration * 10) - 1; i++) await new Promise((r) => setTimeout(r, 25));
      setSong({ l: loudnessAll(all.map((x) => x.e)), peak: 20 * Math.log10(Math.max(1e-6, ...all.map((x) => x.peak))) });
    });
    setBusy(false);
  };
  return <section className="meters" aria-label="Meters">
    <canvas ref={ref} aria-label="Frequencies in the mix" />
    <dl><div><dt>Now</dt><dd><b ref={(e) => { nums.current[0] = e; }}>–</b> LUFS</dd></div><div><dt>Last 3 s</dt><dd><b ref={(e) => { nums.current[1] = e; }}>–</b> LUFS</dd></div>
      <div><dt>Whole song</dt><dd>{song ? <><b>{say(song.l)}</b> LUFS, peak {song.peak.toFixed(1)} dB</> : <button className="btn sm line" disabled={busy} onClick={() => void measure()}>{busy ? "Measuring…" : "Measure"}</button>}</dd></div>
      {song && <div><dt>{song.l > -13 ? "Louder than streaming apps play at" : song.l < -17 ? "Quieter than most released songs" : "About right for streaming"}</dt><dd><button className="btn sm line" disabled={busy} onClick={() => void measure()}>{busy ? "Measuring…" : "Again"}</button></dd></div>}</dl>
    <div className="phase" title="Left and right agreeing (mono-safe) to cancelling out"><span>Out of phase</span><i><b ref={dot} /></i><span>Mono</span></div>
  </section>;
}
