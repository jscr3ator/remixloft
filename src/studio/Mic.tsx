import { Check, ChevronDown } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { engine } from "../audio/engine.ts";
import { attempt, toast } from "../lib/app.ts";
import { Menu } from "../ui/kit.tsx";
import { useStudio } from "./store.ts";

const choose = (deviceId: string) => { localStorage.setItem("mic", deviceId); useStudio.setState({ deviceId }); };

/** Every microphone, with a live level on the chosen one. Opening it asks for access, which is what lets the browser name them. */
export function MicList() {
  const deviceId = useStudio((s) => s.deviceId);
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [error, setError] = useState("");
  const [live, setLive] = useState<string | null>(null);
  const level = useRef<HTMLElement>(null);
  const refresh = useCallback(async () => {
    const all = (await navigator.mediaDevices?.enumerateDevices()) ?? [];
    // Chrome lists the default mic twice, once under a made-up id.
    setMics(all.filter((d) => d.kind === "audioinput" && d.deviceId && d.deviceId !== "default" && d.deviceId !== "communications"));
  }, []);
  useEffect(() => {
    navigator.mediaDevices?.addEventListener("devicechange", refresh);
    return () => navigator.mediaDevices?.removeEventListener("devicechange", refresh);
  }, [refresh]);
  useEffect(() => {
    let gone = false, frame = 0, stream: MediaStream | null = null, ctx: AudioContext | null = null;
    const close = () => { cancelAnimationFrame(frame); stream?.getTracks().forEach((t) => t.stop()); void ctx?.close(); stream = null; ctx = null; };
    void (async () => {
      try {
        stream = await engine.openMic(deviceId || undefined);
        if (gone) return close();
        setError("");
        await refresh();
        const id = await engine.micId(stream);
        if (gone) return;
        setLive(id);
        ctx = new AudioContext();
        const an = ctx.createAnalyser(), x = new Float32Array(an.fftSize);
        ctx.createMediaStreamSource(stream).connect(an);
        let shown = 0;
        const draw = () => {
          an.getFloatTimeDomainData(x);
          let peak = 0;
          for (const v of x) peak = Math.max(peak, Math.abs(v));
          shown = Math.max(peak, shown * 0.9);
          // -60 dB to 0 dB across the bar.
          if (level.current) level.current.style.transform = `scaleX(${Math.max(0, Math.min(1, 1 + (20 * Math.log10(shown || 1e-6)) / 60))})`;
          frame = requestAnimationFrame(draw);
        };
        draw();
      } catch (e) { if (!gone) { setError((e as Error).message); void refresh(); } }
    })();
    return () => { gone = true; setLive(null); close(); };
  }, [deviceId, refresh]);
  const missing = !!deviceId && mics.length > 0 && mics.some((m) => m.label) && !mics.some((m) => m.deviceId === deviceId);
  const row = (id: string, name: string) => {
    const on = id === deviceId || (id === "" && missing);
    return <button key={id || "default"} type="button" role="radio" aria-checked={on} onClick={() => choose(id)}><span className="grow">{name}{on && !error && <span className="miclevel" aria-hidden><i ref={level} /></span>}</span>{on && <Check size={16} />}</button>;
  };
  return <div className="mics" role="radiogroup" aria-label="Microphone">
    {row("", "System default")}
    {mics.filter((m) => m.label).map((m) => row(m.deviceId, m.label))}
    {missing && <p className="small mute">Your usual mic isn't plugged in.</p>}
    {error && <p className="small" style={{ color: "var(--bad)" }}>{error}</p>}
    {live !== null && !error && <Delay key={live} mic={live} />}
  </div>;
}

/** Times a few clicks through this mic, so its takes land on the beat. */
function Delay({ mic }: { mic: string }) {
  const [ms, setMs] = useState(() => engine.latencyFor(mic));
  const [busy, setBusy] = useState(false);
  const save = (v: number | null) => { engine.setLatency(mic, v); setMs(v); };
  const test = async () => {
    setBusy(true);
    engine.pause();
    const v = await attempt(() => engine.calibrate(mic || undefined));
    setBusy(false);
    if (v !== undefined) { setMs(v); toast(`Fixed. This mic is ${v} ms behind, and takes will be moved back to match.`); }
  };
  return <div className="delay"><span className="row"><button type="button" className="btn sm solid" disabled={busy} onClick={() => void test()}>{busy ? "Listening…" : "Fix delay"}</button>
    <label><input type="number" aria-label="Delay in milliseconds" min={0} max={1000} value={ms ?? ""} placeholder="Auto" disabled={busy} onChange={(e) => save(e.target.value === "" ? null : Math.max(0, Math.min(1000, Number(e.target.value))))} />ms</label></span>
    <span className="small mute">Hold this mic to your headphones or speaker. It plays six clicks.</span></div>;
}

export const MicPicker = () => {
  const recording = useStudio((s) => !!s.recording);
  return <Menu label="Choose microphone" trigger={<ChevronDown size={15} />} className="micb" place="mid">{recording ? <p className="small mute">Stop recording to change mics.</p> : <div onClick={(e) => e.stopPropagation()}><MicList /></div>}</Menu>;
};
