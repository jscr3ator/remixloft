import { ArrowLeft, ArrowRight, AudioLines, ChevronDown, ClipboardPaste, Copy, CopyPlus, Library, Drum, MessageSquare, NotebookPen, Piano, Scissors, SlidersVertical, Sparkles, Spline, Volume2, VolumeX, Wand2, Trash2, Upload, X } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { engine } from "../audio/engine.ts";
import { buffers, channelsOf, importAudio, makeBuffer, saveBuffer } from "../audio/files.ts";
import { FX, FX_PRESETS, MASTERS, fromLane, makeFx, movable, toLane } from "../audio/fx.ts";
import { KITS, PADS, SYNTHS } from "../audio/instruments.ts";
import { type AudioRegion, type Fx, type FxType, LINES, type Point, type Track, laneAt, noteName } from "../audio/model.ts";
import { attempt, toast, useAdvanced } from "../lib/app.ts";
import { tighten, audioToNotes, denoise, detectTempo, pitchShift, rmsDb, splitCentre, stretch } from "../lib/dsp.ts";
import { Empty, Knob, Slider } from "../ui/kit.tsx";
import { EqCurve, Meters, RouteCard, StylePanel } from "./Advanced.tsx";
import { Level, Meter, drag } from "./Timeline.tsx";
import { SAMPLED, isReady, loadSound } from "../audio/sampled.ts";
import { LoopBrowser } from "./LoopBrowser.tsx";
import { SampleEditor, SamplePicker, sampleFrom } from "./Sampler.tsx";
import { Roll } from "./Roll.tsx";
import { connectMidi, letterFor, padKey, press, release, useKeys } from "./input.ts";
import { muteClips, setLane, sliceToClips, sliceToPads, addRegions, addTrack, audioRegion, copyPicked, duplicatePicked, midiRegion, pasteClips, removePicked, setMeta, setRegion, setTrack, splitHere, useStudio, edit } from "./store.ts";
import { sendChat, useChat } from "./cloud.ts";
import { setDialog } from "./keys.ts";

/** What you can do to the selected clips, for anyone not using the keyboard. */
export const ClipTools = () => <>
  <MuteClip />
  <button className="btn sm line" title="Split at playhead (S)" onClick={splitHere}><Scissors size={15} />Split</button>
  <button className="btn sm line" title="Duplicate (Ctrl D)" onClick={duplicatePicked}><CopyPlus size={15} />Duplicate</button>
  <button className="btn sm line" title="Copy clip" onClick={copyPicked}><Copy size={15} />Copy</button>
  <button className="btn sm line" title="Paste clip at playhead" onClick={pasteClips}><ClipboardPaste size={15} />Paste</button>
  <button className="btn sm line" title="Delete clip" onClick={removePicked}><Trash2 size={15} />Delete</button>
</>;

function MuteClip() {
  const adv = useAdvanced(), off = useStudio((s) => s.project!.regions.find((r) => r.id === s.region)?.mute);
  return adv && <button className="btn sm line" title="Mute clip (Alt M)" aria-pressed={!!off} onClick={muteClips}>{off ? <VolumeX size={15} /> : <Volume2 size={15} />}{off ? "Muted" : "Mute"}</button>;
}

// ---- Audio clip ----
function ClipEditor({ r }: { r: AudioRegion }) {
  const bpm = useStudio((s) => s.project!.meta.bpm);
  const [semis, setSemis] = useState(0);
  const [target, setTarget] = useState(String(Math.round(bpm)));
  const [grid, setGrid] = useState(0.25);
  const adv = useAdvanced();

  /** Runs a tool over just this clip's audio and swaps in the result; undo brings the original back. */
  const process = (label: string, f: (chs: Float32Array[], sr: number) => Float32Array[]) => attempt(async () => {
    const b = buffers.get(r.asset);
    if (!b) throw new Error("This clip's audio is still loading.");
    useStudio.setState({ busy: `${label}…` });
    await new Promise((res) => setTimeout(res, 30));
    try {
      const from = Math.floor(r.offset * b.sampleRate), to = Math.floor((r.offset + r.duration) * b.sampleRate);
      const out = makeBuffer(f(channelsOf(b).map((c) => c.slice(from, to)), b.sampleRate), b.sampleRate);
      const asset = await saveBuffer(out, `${r.name} ${label}`);
      setRegion(r.id, { asset, offset: 0, duration: out.duration });
    } finally { useStudio.setState({ busy: null }); }
  });
  const data = () => {
    const b = buffers.get(r.asset);
    if (!b) { toast("This clip's audio is still loading."); return null; }
    const cut = (c: Float32Array) => c.slice(Math.floor(r.offset * b.sampleRate), Math.floor((r.offset + r.duration) * b.sampleRate));
    return { b, chs: channelsOf(b).map(cut) };
  };
  const toMidi = () => {
    const d = data();
    if (!d) return;
    const notes = audioToNotes(d.chs[0], d.b.sampleRate, bpm);
    if (!notes.length) return toast("Couldn't find a clear melody. This works on one note at a time, like humming or a bass line.");
    const t = addTrack("instrument", `${r.name} notes`, "rec-grand");
    if (t) addRegions([midiRegion(t.id, r.name, r.start, Math.ceil((r.duration * bpm) / 60), notes)]);
  };
  const toKeys = () => {
    if (!data()) return;
    const sample = sampleFrom(r.asset, r.name, r.offset, r.offset + r.duration), t = addTrack("instrument", r.name, "sample");
    if (t) { setTrack(t.id, { sample }); useStudio.setState({ panel: "sound" }); }
  };
  const split = () => attempt(async () => {
    const d = data();
    if (!d) return;
    if (d.chs.length < 2) throw new Error("This only works on stereo mixes. This clip is mono.");
    useStudio.setState({ busy: "Splitting…" });
    await new Promise((res) => setTimeout(res, 30));
    try {
      const { centre, sides } = splitCentre(d.chs[0], d.chs[1], d.b.sampleRate);
      for (const [name, chs] of [["Centre", centre], ["Backing", sides]] as const) {
        const buf = makeBuffer(chs, d.b.sampleRate);
        const t = addTrack("audio", name);
        if (t) addRegions([audioRegion(t.id, await saveBuffer(buf, name), name, r.start, buf.duration)]);
      }
      setTrack(r.track, { mute: true });
    } finally { useStudio.setState({ busy: null }); }
  });
  const tempo = () => { const d = data(); if (d) { const bpm = detectTempo(d.chs[0], d.b.sampleRate); if (Number.isFinite(bpm)) setMeta({ bpm: Math.round(bpm) }); else toast("Couldn't find a steady tempo"); } };

  return (
    <div className="clipedit">
      <div className="stack">
        <label className="field">Clip name<input type="text" value={r.name} maxLength={60} onChange={(e) => setRegion(r.id, { name: e.target.value }, "name")} /></label>
        <div className="row wrap">
          <ClipTools />
        </div>
        {!!r.takes?.length && <div className="stack" style={{ gap: 6 }}><h3>Takes</h3><div className="row wrap">
          <button className="btn sm solid">Current</button>
          {r.takes.map((t, i) => <button key={t.asset} className="btn sm line" onClick={() => setRegion(r.id, { ...t, takes: [{ asset: r.asset, offset: r.offset, duration: r.duration }, ...r.takes!.filter((_, k) => k !== i)] })}>Take {r.takes!.length - i}</button>)}
        </div></div>}
      </div>
      <div className="dials" style={{ alignContent: "start" }}>
        <Knob label="Volume" min={0} max={3} step={0.01} value={r.gain} reset={1} text={`${(20 * Math.log10(Math.max(0.001, r.gain))).toFixed(1)} dB`} onChange={(gain) => setRegion(r.id, { gain }, "gain")} />
        <Knob label="Fade in" min={0} max={Math.min(10, r.duration)} step={0.05} unit="s" value={r.fadeIn} reset={0} onChange={(fadeIn) => setRegion(r.id, { fadeIn }, "fi")} />
        <Knob label="Fade out" min={0} max={Math.min(10, r.duration)} step={0.05} unit="s" value={r.fadeOut} reset={0} onChange={(fadeOut) => setRegion(r.id, { fadeOut }, "fo")} />
      </div>
      <div className="stack">
        <div className="row"><div className="grow"><Slider label="Pitch" min={-12} max={12} unit="st" value={semis} reset={0} onChange={setSemis} /></div><button className="btn sm line" disabled={!semis} onClick={() => { void process("Pitch", (c, sr) => pitchShift(c, semis, sr)); setSemis(0); }}>Apply</button></div>
        <div className="row"><label className="field grow">Recorded at (BPM)<input type="text" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} /></label>
          <button className="btn sm line" style={{ alignSelf: "end" }} disabled={!(Number(target) >= 20) || Number(target) === bpm} onClick={() => void process("Stretch", (c, sr) => stretch(c, Math.min(4, Math.max(0.25, Number(target) / bpm)), sr))}>Fit to {Math.round(bpm)}</button></div>
        <button className="btn sm line" onClick={tempo}>Set song tempo from this clip</button>
        {adv && <div className="row"><label className="field grow">Tighten timing<select value={grid} onChange={(e) => setGrid(Number(e.target.value))}><option value={1}>To 1/4 notes</option><option value={0.5}>To 1/8 notes</option><option value={0.25}>To 1/16 notes</option><option value={1 / 3}>To 1/8 triplets</option></select></label>
          <button className="btn sm line" style={{ alignSelf: "end" }} onClick={() => void process("Tight", (c, sr) => tighten(c, sr, (grid * 60 * sr) / bpm, (r.start * 60 * sr) / bpm))}>Apply</button></div>}
      </div>
      <div className="stack" style={{ alignContent: "start" }}>
        <button className="btn sm line" onClick={() => void process("Clean", (c) => denoise(c))}>Clean up noise</button>
        <button className="btn sm line" onClick={() => void process("Level", (c) => { let m = 0; for (const x of c) for (const v of x) m = Math.max(m, Math.abs(v)); return m ? c.map((x) => x.map((v) => (v / m) * 0.95)) : c; })}>Normalise</button>
        <button className="btn sm line" onClick={() => void process("Reverse", (c) => c.map((x) => x.reverse()))}>Reverse</button>
        {adv && <button className="btn sm line" title="Puts each hit on its own pad" onClick={() => sliceToPads(r)}>Slice onto drum pads</button>}
        {adv && <button className="btn sm line" onClick={() => sliceToClips(r)}>Slice into clips</button>}
        <button className="btn sm line" onClick={toKeys}>Play it on the keys</button>
        <button className="btn sm line" onClick={toMidi}>Turn melody into notes</button>
        <button className="btn sm line" onClick={split} title="Separates what sits in the middle of a stereo mix, usually the lead vocal">Split vocal from backing</button>
      </div>
    </div>
  );
}

// ---- Instruments ----
/** Made-up versions of instruments that now have a recording. Songs that use them keep them. */
const REPLACED = ["piano", "grand", "flute", "epiano", "nylon", "sub", "studio", "eight", "nine", "trap"];
function Sound({ t }: { t: Track }) {
  const { octave, down, midi } = useKeys();
  const typing = useStudio((s) => s.typing), [wait, setWait] = useState<string | null>(null);
  const style = { "--c": LINES[t.color].hex } as CSSProperties;
  if (t.kind === "audio") return <Empty title="No instrument on a recording track"><button className="btn sm line" onClick={() => setDialog("add")}>Add a track</button></Empty>;
  if (t.kind === "drums") {
    const load = (i: number, f?: File) => f && attempt(async () => { const a = await importAudio(f, f.name); setTrack(t.id, { pads: { ...t.pads, [i]: { asset: a.id, name: f.name.replace(/\.\w+$/, "").slice(0, 24) } } }); });
    return (
      <div className="sounds" style={style}>
        <div className="soundlist">{Object.entries(KITS).filter(([id]) => !REPLACED.includes(id) || t.sound === id).sort(([a], [b]) => Number(!!SAMPLED[b]) - Number(!!SAMPLED[a])).map(([id, k]) => <button key={id} className={t.sound === id ? "on" : ""} onClick={() => { setTrack(t.id, { sound: id }); void attempt(() => engine.previewKit(id)); }}>{k.name}</button>)}</div>
        <div className="pads">{PADS.map((name, i) => {
          const own = t.pads?.[i];
          return <div key={name}>
            <button className={`pad${down.has(i) ? " down" : ""}${own ? " own" : ""}`} onPointerDown={() => press(i)} onPointerUp={() => release(i)} onPointerLeave={() => down.has(i) && release(i)}>{own?.name ?? name}<br /><span className="small mute">{padKey(i)}</span></button>
            {own ? <label><button className="icon sm" aria-label={`Remove sample from ${name}`} onClick={() => { const { [i]: _, ...pads } = t.pads!; setTrack(t.id, { pads }); }}><X size={14} /></button></label>
              : <label className="icon sm" title="Load your own sound"><Upload size={13} /><span className="sr">Load a sound for {name}</span><input type="file" hidden accept="audio/*" onChange={(e) => void load(i, e.target.files?.[0])} /></label>}
          </div>;
        })}</div>
      </div>
    );
  }
  const groups = Map.groupBy(Object.entries(SYNTHS).filter(([id]) => !REPLACED.includes(id) || t.sound === id).sort(([a], [b]) => Number(!!SAMPLED[b]) - Number(!!SAMPLED[a])), ([, s]) => s.group);
  const pick = (id: string) => { setTrack(t.id, { sound: id }); setWait(id); void attempt(async () => { await Promise.all([loadSound(id), new Promise((r) => setTimeout(r, 20))]); if (useStudio.getState().project?.tracks.find((x) => x.id === t.id)?.sound !== id) return; press(60); setTimeout(() => release(60), 350); }).finally(() => setWait((w) => (w === id ? null : w))); };
  const base = 12 * (octave + 1);
  const keys = Array.from({ length: innerWidth > 900 ? 29 : 17 }, (_, i) => base + i);
  return (
    <div className="sounds" style={style}>
      <div className="soundlist"><SamplePicker t={t} />{[...groups].map(([g, list]) => [<h4 key={g}>{g}</h4>, ...list.map(([id, s]) => <button key={id} className={t.sound === id ? "on" : ""} aria-busy={wait === id && !isReady(id)} onClick={() => pick(id)}>{s.name}</button>)])}</div>
      <div className="grow" style={{ display: "grid", gridTemplateRows: "auto minmax(0,1fr)", gap: 8 }}>
        <div className="stack" style={{ gap: 8 }}>{t.sound === "sample" && t.sample && <SampleEditor t={t} />}<div className="row small">
          <button className="btn sm line" onClick={() => useKeys.setState({ octave: Math.max(1, octave - 1) })}>−</button><span style={{ whiteSpace: "nowrap" }}>Octave {octave}</span><button className="btn sm line" onClick={() => useKeys.setState({ octave: Math.min(7, octave + 1) })}>+</button>
          <button className="letters btn sm line" aria-pressed={typing} title="Play with letter keys (Ctrl K)" onClick={() => useStudio.setState({ typing: !typing })}>Letter keys {typing ? "on" : "off"}</button><span className="grow" />{midi ? <span className="mute cut">{midi}</span> : <button className="btn sm line" onClick={() => void attempt(connectMidi)}>Connect MIDI</button>}
        </div></div>
        <div className="keys">{keys.map((p, i) => (
          <button key={p} aria-label={noteName(p)} className={`${[1, 3, 6, 8, 10].includes(p % 12) ? "b" : ""}${down.has(p) ? " down" : ""}`}
            onPointerDown={(e) => { (e.target as HTMLElement).releasePointerCapture(e.pointerId); press(p); }} onPointerUp={() => release(p)} onPointerLeave={() => down.has(p) && release(p)}
            onPointerEnter={(e) => { if (e.buttons) press(p); }}>{typing && ![1, 3, 6, 8, 10].includes(p % 12) && (letterFor(i) ?? "")}</button>))}</div>
      </div>
    </div>
  );
}

// ---- Effects ----
function Effects({ t }: { t: Track }) {
  const adv = useAdvanced(), [song, setSong] = useState(false), main = adv && song, meta = useStudio((s) => s.project!.meta);
  const list = main ? (meta.fx ?? []) : t.fx;
  const set = (fx: Fx[], key?: string) => (main ? setMeta({ fx }, key) : setTrack(t.id, { fx }, key));
  const lanes = main ? undefined : t.autoFx;
  const patch = (id: string, f: Partial<Fx>, key?: string) => set(list.map((x) => (x.id === id ? { ...x, ...f } : x)), key);
  const move = (i: number, by: number) => { const l = [...list]; l.splice(i + by, 0, ...l.splice(i, 1)); set(l); };
  const [folded, setFolded] = useState(false);
  const groups = Map.groupBy(FX_PRESETS, (p) => p.group);
  return (
    <div className="fxrow">
      <div className="fxcard bare">
        {adv && <div className="group two"><button aria-pressed={!song} onClick={() => setSong(false)}>{t.name}</button><button aria-pressed={song} onClick={() => setSong(true)}>Whole song</button></div>}
        <label className="field">Preset<select value="" onChange={(e) => { const p = FX_PRESETS.find((x) => x.name === e.target.value); if (p) set(p.fx()); }}>
          <option value="">Choose a preset</option>
          {[...groups].map(([g, l]) => <optgroup key={g} label={g}>{l.map((p) => <option key={p.name}>{p.name}</option>)}</optgroup>)}
        </select></label>
        <label className="field">Add effect<select value="" onChange={(e) => { if (e.target.value) set([...list, makeFx(e.target.value as FxType)]); }}>
          <option value="">Choose an effect</option>
          {Object.entries(FX).filter(([, d]) => adv || !d.adv).map(([id, d]) => <option key={id} value={id}>{d.name}: {d.hint.toLowerCase()}</option>)}
        </select></label>
      </div>
      {adv && !main && <RouteCard key={t.id} t={t} />}
      {list.map((f, i) => {
        const d = FX[f.type];
        return !!d && <section key={f.id} className={`fxcard${f.on ? "" : " off"}${folded ? " folded" : ""}${f.type === "eqx" ? " wide" : ""}`} aria-label={d.name}>
          <header onClick={(e) => e.altKey && setFolded(!folded)}><button className="switch" role="switch" aria-checked={f.on} aria-label={`${d.name} on`} onClick={() => patch(f.id, { on: !f.on })} /><h3 style={{ marginLeft: 6 }}>{d.name}</h3>
            <button className="icon sm" aria-label="Move earlier" disabled={!i} onClick={() => move(i, -1)}><ArrowLeft size={14} /></button><button className="icon sm" aria-label="Move later" disabled={i === list.length - 1} onClick={() => move(i, 1)}><ArrowRight size={14} /></button>
            <button className="icon sm" aria-label={`Remove ${d.name}`} onClick={() => set(list.filter((x) => x.id !== f.id))}><X size={14} /></button></header>
          {f.type === "eqx" && !folded && <EqCurve f={f} color={main ? "#eeece7" : LINES[t.color].hex} node={() => (main ? engine.mixer?.meter : engine.mixer?.channels.get(t.id)?.meter)} set={(x) => patch(f.id, { p: { ...f.p, ...x } }, `${f.id}curve`)} />}
          <div className="dials">{d.params.map((p) => {
            const lane = `${f.id}:${p.key}`, pts = lanes?.[lane];
            // An automated knob shows its first value, and turning it shifts the whole line.
            if (pts?.length) { const now = fromLane(p, laneAt(pts, 0)), step = p.step ?? 1; return <Knob key={p.key} label={`${p.label} ~`} min={p.min} max={p.max} step={step} unit={p.unit} value={Math.round(now / step) * step} onChange={(v) => { const by = toLane(p, v) - toLane(p, now); setLane(t.id, lane, pts.map(([b, x]): Point => [b, Math.min(1, Math.max(0, x + by))]), lane); }} />; }
            const on = (v: number) => patch(f.id, { p: { ...f.p, [p.key]: v } }, f.id + p.key);
            return p.options ? <label key={p.key} className="field" style={{ fontWeight: 450 }}>{p.label}<select value={f.p[p.key]} onChange={(e) => on(Number(e.target.value))}>{p.options.map((o, k) => <option key={o} value={k + p.min}>{o}</option>)}</select></label>
              : <Knob key={p.key} label={p.label} min={p.min} max={p.max} step={p.step ?? 1} unit={p.unit} value={f.p[p.key]} reset={p.def} onChange={on} />;
          })}</div>
          {adv && !main && !folded && !!movable(f.type).length && <label className="automate"><Spline size={14} /><select aria-label={`Automate a ${d.name} knob`} value="" onChange={(e) => { if (e.target.value) useStudio.setState({ lane: `${f.id}:${e.target.value}` }); }}><option value="">Automate</option>{movable(f.type).map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select></label>}
        </section>;
      })}
    </div>
  );
}

// ---- Mixer ----
const ROLES: [RegExp, number][] = [[/vo[ck]|voice|sing|rap|lead|take/i, -17], [/drum|beat|kick|perc/i, -18], [/bass|808|sub/i, -20], [/pad|string|choir|chord|key|piano|guitar/i, -24]];
function autoMix() {
  const p = useStudio.getState().project!;
  let n = 0;
  edit(() => ({ tracks: p.tracks.map((t) => {
    const want = ROLES.find(([re]) => re.test(t.name))?.[1] ?? -22;
    if (t.kind !== "audio") return { ...t, volume: Math.min(1, Math.max(0.3, 0.8 + (want + 20) / 40)) };
    const bufs = p.regions.filter((r) => r.type === "audio" && r.track === t.id).map((r) => buffers.get((r as AudioRegion).asset)).filter((b) => !!b);
    const db = Math.max(...bufs.map((b) => rmsDb([b.getChannelData(0)])));
    if (!Number.isFinite(db)) return t;
    n++;
    return { ...t, volume: Math.min(1, Math.max(0.15, Math.sqrt(10 ** ((want - db) / 20) / 1.4))) };
  }) }));
  toast(n ? "Levels set." : "Levels set.");
}
function MixerPanel() {
  const p = useStudio((s) => s.project!);
  const adv = useAdvanced();
  const strip = (id: string | null, name: string, color: string, v: number, onV: (v: number) => void, pan?: ReactNode) => (
    <div key={id ?? "master"} className="strip-v" style={{ "--c": color } as CSSProperties}>
      {pan ?? <span className="small mute" style={{ height: 39, display: "grid", placeItems: "center" }}>OUT</span>}
      <div className="vert"><Slider hide label={`${name} volume`} min={0} max={1} step={0.01} value={v} color={color} onChange={onV} /><Meter id={id} /></div>
      <span className="name cut">{name}</span>
      {adv && id && <span className="small mute cut to">{(p.tracks.find((x) => x.id === p.tracks.find((y) => y.id === id)?.out)?.name) ?? ""}</span>}
    </div>);
  return (
    <div className="mixer">
      {adv && <Meters />}
      <div className="stack" style={{ flex: "0 0 min(470px, 76vw)", paddingRight: 8, alignContent: "start" }}>
        <div className="row"><h3 className="grow">Mastering</h3><button className="btn sm line" onClick={autoMix}>Balance levels for me</button></div>
        <div className="masters">{Object.entries(MASTERS).map(([id, m]) => <button key={id} className={p.meta.master === id ? "on" : ""} aria-pressed={p.meta.master === id} onClick={() => setMeta({ master: id })}><strong>{m.name}</strong><div className="small mute">{m.hint}</div></button>)}</div>
      </div>
      {strip(null, "Main", "#eeece7", p.meta.volume, (volume) => setMeta({ volume }, "mv"))}
      {p.tracks.map((t) => <Level key={t.id} t={t} lane="volume">{(v, set) => strip(t.id, t.name, LINES[t.color].hex, v, set,
        <Level t={t} lane="pan">{(x, put) => <Knob bare label={`${t.name} pan`} min={-1} max={1} step={0.05} size={36} value={x} reset={0} text={x ? `${Math.round(Math.abs(x) * 100)}% ${x < 0 ? "left" : "right"}` : "centre"} onChange={put} />}</Level>)}</Level>)}
    </div>
  );
}

function Chat() {
  const { lines, open } = useChat();
  const end = useRef<HTMLLIElement>(null);
  const cloud = useStudio((s) => s.project!.cloudId);
  useEffect(() => { void end.current?.scrollIntoView(); }, [lines.length]);
  if (!cloud) return <Empty title="Chat with collaborators"><button className="btn sm line" onClick={() => setDialog("people")}>Invite people</button></Empty>;
  return <div className="chat"><ol>{lines.map((l, i) => <li key={i}><strong>{l.name}</strong> {l.text}</li>)}<li ref={end} /></ol>
    <form className="row" onSubmit={(e) => { e.preventDefault(); const i = e.currentTarget.elements.namedItem("m") as HTMLInputElement; if (i.value.trim() && sendChat(i.value.trim())) i.value = ""; }}><input name="m" type="text" aria-label="Message" placeholder={open ? "Message your collaborators" : "Reconnecting…"} maxLength={1000} autoComplete="off" /><button className="btn solid">Send</button></form></div>;
}

/** An empty clip in the bar under the playhead. */
function addClip(t: Track) {
  const { beats } = useStudio.getState().project!.meta;
  addRegions([midiRegion(t.id, t.name, Math.floor(engine.position() / beats + 1e-6) * beats, beats * (t.kind === "drums" ? 1 : 2))]);
}

export function Dock() {
  const all = useStudio(), adv = useAdvanced();
  const p = all.project!;
  const t = p.tracks.find((x) => x.id === all.track);
  // Recorded tracks have no Style tab, so moving onto one shows its effects instead of nothing.
  const s = { ...all, panel: all.panel === "style" && (!adv || t?.kind === "audio") ? "fx" as const : all.panel };
  const r = p.regions.find((x) => x.id === s.region);
  if (!p.tracks.length && s.panel !== "loops") return <span />;
  const tabs = [["clip", "Clip", AudioLines], ["sound", t?.kind === "drums" ? "Pads" : "Instrument", t?.kind === "drums" ? Drum : Piano], ...(adv && t && t.kind !== "audio" ? [["style", "Style", Wand2] as const] : []), ["fx", "Effects", Sparkles], ["mixer", "Mixer", SlidersVertical], ["loops", "Loops", Library], ["notes", "Lyrics", NotebookPen], ["chat", "Chat", MessageSquare]] as const;
  const owner = r && p.tracks.find((x) => x.id === r.track);
  const flush = s.panel === "clip" && r?.type === "midi";
  return (
    <section className="dock" aria-label="Tools">
      {s.panel && <div className="grip" title="Drag to resize. Double-click to reset." onDoubleClick={() => { useStudio.setState({ dock: 0 }); localStorage.removeItem("dock"); }} onPointerDown={(e) => { const h = e.currentTarget.parentElement!.querySelector<HTMLElement>(".panel")!.offsetHeight; drag(e, (_, dy) => { const dock = Math.round(Math.min(innerHeight * 0.7, Math.max(160, h - dy))); useStudio.setState({ dock }); localStorage.setItem("dock", String(dock)); }); }} />}
      <div className="dockbar"><nav className="tabs" aria-label="Panels">
        {tabs.map(([id, name, Icon]) => <button key={id} className={s.panel === id ? "on" : ""} aria-pressed={s.panel === id} onClick={() => useStudio.setState({ panel: s.panel === id ? null : id })}><Icon size={17} />{name}</button>)}
      </nav><span className="grow" />{s.panel && <button className="icon sm" aria-label="Close panel" onClick={() => useStudio.setState({ panel: null })}><ChevronDown size={18} /></button>}</div>
      {s.panel && <div className={`panel${flush ? " flush" : ""}`} style={s.dock ? { height: `min(${s.dock}px, 70dvh)` } : adv ? { height: "min(340px, 46dvh)" } : undefined}>
        {s.panel === "clip" && (r && owner ? r.type === "midi" ? <Roll key={r.id} r={r} t={owner} /> : <ClipEditor r={r} /> : <Empty title="No clip selected">{t && t.kind !== "audio" && <button className="btn sm line" onClick={() => addClip(t)}>New clip</button>}</Empty>)}
        {s.panel === "sound" && t && <Sound t={t} />}
        {s.panel === "style" && t && adv && <StylePanel t={t} />}
        {s.panel === "fx" && t && <Effects t={t} />}
        {s.panel === "mixer" && <MixerPanel />}
        {s.panel === "loops" && <LoopBrowser />}
        {s.panel === "notes" && <textarea aria-label="Lyrics and notes" placeholder="Lyrics, chords, ideas" style={{ height: "100%", resize: "none" }} value={p.meta.notes} onChange={(e) => setMeta({ notes: e.target.value }, "notes")} />}
        {s.panel === "chat" && <Chat />}
      </div>}
    </section>
  );
}
