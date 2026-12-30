import { useEffect, useRef, useState } from "react";
import { Link } from "wouter";
import { buffers, channelsOf, makeBuffer, toWav } from "../audio/files.ts";
import { MASTERS } from "../audio/fx.ts";
import { type Project, newProject, newTrack, noteName, uid } from "../audio/model.ts";
import { render } from "../audio/render.ts";
import { api } from "../lib/api.ts";
import { attempt, toast, useApp } from "../lib/app.ts";
import { denoise, detectPitch, detectTempo, pitchShift, splitCentre, stretch } from "../lib/dsp.ts";
import { ago, clock, size } from "../lib/format.ts";
import type { Storage } from "../lib/types.ts";
import { save } from "../studio/dialogs.tsx";
import { audioRegion } from "../studio/store.ts";
import { Empty, Slider } from "../ui/kit.tsx";
import { useFrame } from "../studio/Timeline.tsx";
import { Missing, useLoad } from "./listen.tsx";
import { Gauge } from "./you.tsx";

function Tuner() {
  const [on, setOn] = useState<{ ctx: AudioContext; an: AnalyserNode; stream: MediaStream } | null>(null);
  const [r, setR] = useState<{ note: number; cents: number } | null>(null);
  const last = useRef(0);
  useEffect(() => () => { on?.stream.getTracks().forEach((t) => t.stop()); void on?.ctx.close(); }, [on]);
  useFrame(() => {
    if (!on || performance.now() - last.current < 80) return;
    last.current = performance.now();
    const x = new Float32Array(on.an.fftSize);
    on.an.getFloatTimeDomainData(x);
    const hz = detectPitch(x, on.ctx.sampleRate, 38, 1200);
    if (!hz) return;
    const m = 69 + 12 * Math.log2(hz / 440);
    setR({ note: Math.round(m), cents: Math.round((m - Math.round(m)) * 100) });
  });
  const start = () => void attempt(async () => {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } }).catch(() => { throw new Error("The tuner needs your microphone. Allow it from the address bar and try again."); });
    const ctx = new AudioContext(), an = ctx.createAnalyser();
    an.fftSize = 4096;
    ctx.createMediaStreamSource(stream).connect(an);
    setOn({ ctx, an, stream });
  });
  const good = r && Math.abs(r.cents) < 6;
  return <section className="card stack"><h2>Tuner</h2><div className="tuner"><b>{r ? noteName(r.note) : "–"}</b><div className="needle"><i style={{ left: `${50 + (r?.cents ?? 0)}%`, background: good ? "#3ecf7a" : "var(--rec)" }} /></div><span className="mute">{!on ? "" : !r ? "Listening…" : good ? "In tune" : `${Math.abs(r.cents)} cents ${r.cents > 0 ? "sharp" : "flat"}`}</span></div>
    <button className="btn solid" onClick={() => { if (on) { setOn(null); setR(null); } else start(); }}>{on ? "Stop" : "Start tuner"}</button></section>;
}

function Metronome() {
  const [bpm, setBpm] = useState(100);
  const [on, setOn] = useState(false);
  const live = useRef(bpm);
  live.current = bpm;
  useEffect(() => {
    if (!on) return;
    const ctx = new AudioContext();
    let next = ctx.currentTime + 0.1, beat = 0;
    const id = setInterval(() => { while (next < ctx.currentTime + 0.3) { const o = ctx.createOscillator(), g = ctx.createGain(); o.frequency.value = beat++ % 4 ? 1000 : 1500; g.gain.setValueAtTime(0.5, next); g.gain.exponentialRampToValueAtTime(0.001, next + 0.05); o.connect(g).connect(ctx.destination); o.start(next); o.stop(next + 0.06); next += 60 / live.current; } }, 50);
    return () => { clearInterval(id); void ctx.close(); };
  }, [on]);
  return <section className="card stack"><h2>Metronome</h2><div className="tuner"><b>{bpm}</b><span className="mute">beats per minute</span></div><Slider hide label="Tempo" min={40} max={240} value={bpm} onChange={setBpm} /><button className="btn solid" onClick={() => setOn(!on)}>{on ? "Stop" : "Start"}</button></section>;
}

/** One-file jobs that run entirely on this device. */
function FileTools() {
  const [src, setSrc] = useState<{ name: string; buf: AudioBuffer } | null>(null);
  const [busy, setBusy] = useState("");
  const [out, setOut] = useState<{ label: string; url: string; blob: Blob }[]>([]);
  const [master, setMaster] = useState("balanced");
  const [semis, setSemis] = useState(0);
  const [speed, setSpeed] = useState(100);
  useEffect(() => () => out.forEach((o) => URL.revokeObjectURL(o.url)), [out]);
  const open = (f?: File) => f && void attempt(async () => { setBusy("Opening"); try { const ctx = new OfflineAudioContext(2, 1, 44100); const buf = await ctx.decodeAudioData(await f.arrayBuffer()).catch(() => { throw new Error("This browser can't open that file."); }); setSrc({ name: f.name.replace(/\.\w+$/, ""), buf }); setOut([]); } finally { setBusy(""); } });
  const run = (label: string, f: (b: AudioBuffer) => Promise<[string, AudioBuffer][]> | [string, AudioBuffer][]) => void attempt(async () => { setBusy(label); await new Promise((r) => setTimeout(r, 40)); try { setOut((await f(src!.buf)).map(([l, b]) => { const blob = toWav(b); return { label: l, blob, url: URL.createObjectURL(blob) }; })); } finally { setBusy(""); } });
  const mastered = async (b: AudioBuffer) => { const id = `tool-${uid()}`; const p: Project = newProject(); const t = newTrack("audio", 0, "Mix"); buffers.set(id, b); try { return await render({ ...p, meta: { ...p.meta, master, volume: 1 }, tracks: [{ ...t, volume: 0.85 }], regions: [audioRegion(t.id, id, "Mix", 0, b.duration)] }, { tail: 0 }); } finally { buffers.delete(id); } };
  return <section className="card stack" style={{ gridColumn: "1 / -1" }}><h2>Master, split and clean a file</h2>
    <label className="drop" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); open(e.dataTransfer.files[0]); }}><input type="file" accept="audio/*" className="sr" onChange={(e) => open(e.target.files?.[0])} />{src ? <><strong>{src.name}</strong><span className="mute">{clock(src.buf.duration)} · choose another</span></> : <strong>Choose or drop an audio file</strong>}</label>
    {src && <div className="toolgrid">
      <div className="stack"><label className="field">Mastering<select value={master} onChange={(e) => setMaster(e.target.value)}>{Object.entries(MASTERS).filter(([k]) => k !== "none").map(([k, m]) => <option key={k} value={k}>{m.name}: {m.hint.toLowerCase()}</option>)}</select></label><button className="btn solid" disabled={!!busy} onClick={() => run("Mastering", async (b) => [["Mastered", await mastered(b)]])}>Master it</button></div>
      <div className="stack"><Slider label="Pitch" min={-12} max={12} unit="st" value={semis} onChange={setSemis} /><Slider label="Speed" min={50} max={150} unit="%" value={speed} onChange={setSpeed} /><button className="btn solid" disabled={!!busy || (!semis && speed === 100)} onClick={() => run("Changing", (b) => { let c: Float32Array[] = channelsOf(b); if (semis) c = pitchShift(c, semis, b.sampleRate); if (speed !== 100) c = stretch(c, 100 / speed, b.sampleRate); return [["Changed", makeBuffer(c, b.sampleRate)]]; })}>Change pitch and speed</button></div>
      <div className="stack"><button className="btn solid" title="Works on stereo mixes. Bass and drums in the middle can come along with the voice." disabled={!!busy || src.buf.numberOfChannels < 2} onClick={() => run("Splitting", (b) => { const s = splitCentre(b.getChannelData(0), b.getChannelData(1), b.sampleRate); return [["Centre (usually the vocal)", makeBuffer(s.centre, b.sampleRate)], ["Backing", makeBuffer(s.sides, b.sampleRate)]]; })}>Split vocal from backing</button><button className="btn solid" disabled={!!busy} onClick={() => run("Cleaning", (b) => [["Cleaned", makeBuffer(denoise(channelsOf(b)), b.sampleRate)]])}>Clean up noise</button><button className="btn solid" disabled={!!busy} onClick={() => { const bpm = detectTempo(src.buf.getChannelData(0), src.buf.sampleRate); toast(Number.isFinite(bpm) ? `About ${Math.round(bpm)} BPM.` : "Couldn't find a steady tempo"); }}>Find the tempo</button></div></div>}
    {busy && <p role="status">{busy}…</p>}
    {out.map((o) => <div key={o.url} className="row wrap"><strong style={{ minWidth: 120 }}>{o.label}</strong><audio controls src={o.url} className="grow" /><button className="btn" onClick={() => save(o.blob, `${src!.name} ${o.label.split(" (")[0].toLowerCase()}.wav`)}>Download</button></div>)}
  </section>;
}
export const Tools = () => <main className="page wide"><h1 style={{ marginBottom: 20 }}>Tools</h1><div className="tools"><Tuner /><Metronome /><FileTools /></div></main>;

export function Support() {
  const { data: s, error } = useLoad<Storage>("/storage");
  if (!s) return <Missing text={error} />;
  const full = s.cap ? s.used / s.cap : 0;
  return <main className="page narrow stack" style={{ gap: 22 }}><h1>Support</h1><p>Storing posted tracks and synced projects is what costs money.</p>
    <div className="stack"><h2>Shared space</h2>{!!s.cap && <Gauge used={s.used} cap={s.cap} />}<p>{size(s.used)}{s.cap ? ` of ${size(s.cap)}` : ""} used</p></div>
    {(s.locked || !!s.cap) && <p>{s.locked ? "Uploads are paused right now." : full > 0.9 ? "Space is nearly full. New uploads will pause when it runs out." : "Uploads pause if this fills up."} Making music, listening and exporting keep working.</p>}
    {/^https:\/\//.test(s.donateUrl) ? <a className="btn hot" style={{ justifySelf: "start" }} href={s.donateUrl} target="_blank" rel="noopener noreferrer">Donate toward more space</a> : <p className="mute">Donations aren't set up yet.</p>}</main>;
}

type Report = { id: string; kind: string; reason: string; detail: string; reporter: string; target: string | null; target_id: string; created_at: number };
export function Admin() {
  const me = useApp((s) => s.me);
  const reports = useLoad<Report[]>(me?.admin ? "/admin/reports" : null);
  const st = useLoad<Storage>("/storage");
  if (!me?.admin) return <Missing text="Page not found" />;
  const act = (id: string, action: string) => (action === "dismiss" || confirm(`${action === "ban" ? "Suspend this account and hide its tracks" : action === "hide" ? "Hide this" : "Delete this for good"}?`)) && void attempt(async () => { await api(`/admin/reports/${id}/resolve`, { json: { action } }); await reports.load(); });
  return <main className="page stack" style={{ gap: 26 }}><h1>Moderation</h1>
    {st.data && <section className="card stack"><h2>Storage</h2>{!!st.data.cap && <Gauge used={st.data.used} cap={st.data.cap} />}<div className="row wrap"><span className="grow">{size(st.data.used)}{st.data.cap ? ` of ${size(st.data.cap)}` : ""} · uploads {st.data.locked ? "paused" : "open"}</span><button className="btn solid" onClick={() => void attempt(async () => { await api("/admin/lock", { json: { locked: !st.data!.locked } }); await st.load(); })}>{st.data.locked ? "Open uploads" : "Pause all uploads"}</button></div></section>}
    <section className="stack"><h2>Reports</h2>{reports.data && !reports.data.length && <Empty title="Nothing waiting" />}{reports.data?.map((r) => <article key={r.id} className="card stack"><p><strong>{r.reason}</strong> · {r.kind} · {ago(r.created_at)} · from {r.reporter}</p><p>{r.kind === "post" ? <Link href={`/track/${r.target_id}`}><u>{r.target ?? "Already gone"}</u></Link> : r.target ?? "Already gone"}</p>{r.detail && <p className="prose">{r.detail}</p>}
      <div className="row wrap"><button className="btn sm line" onClick={() => act(r.id, "dismiss")}>Dismiss</button>{r.kind !== "user" && <><button className="btn sm line" onClick={() => act(r.id, "hide")}>Hide</button><button className="btn sm line" onClick={() => act(r.id, "delete")}>Delete</button></>}<button className="btn sm line" onClick={() => act(r.id, "ban")}>Suspend account</button></div></article>)}</section></main>;
}

const DOCS: Record<string, [string, [string, string][]]> = {
  promise: ["What we promise", [
    ["The studio stays free", "Every instrument, effect, mastering style, track and export format is open to everyone. There is no paid tier to move them into."],
    ["Your music stays yours", "You own what you make. We only store and play it so the site can work, and we don't train AI models on it."],
    ["You can always leave", "Export stems, MIDI or the whole project any time, without an account. Projects live on your device first."],
    ["The feed isn't for sale", "Trending is recent likes, comments, remixes and plays, adjusted for age. For you starts from your own likes, comments, remixes, posts, follows and groups, and keeps places for new artists. Nobody can pay to be higher."],
    ["If money runs short, uploads pause", "We'd rather pause new uploads than charge for tools or delete people's work."]]],
  terms: ["Terms of service", [
    ["What Remixloft is", "Remixloft is a free online music studio and community, run by one independent developer. By using the site, you agree to these terms and to our Community rules."],
    ["Who can use it", "You must be 13 or older, or older if the law where you live requires it. We don't knowingly keep accounts of children under 13. If you think a child under 13 has an account, report it to us."],
    ["Your account", "An account is a username and a password. An email address is optional, and we don't ask for a phone number or real name. Your password is scrambled on your device before it is sent to us, and your username can't be changed later. If you forget your password, you can reset it with an email address you added and confirmed, or a recovery code you made earlier in Settings. Without either, we can't get you back in."],
    ["Your music", "You own your music. When you post a track, you give us permission only to store it, convert it, play it and show it on the site. That permission ends when you delete the track, except for copies inside remixes other people already made."],
    ["Remixes", "If you turn on \"Allow remixes\", other people here can copy your tracks into new projects and post the results on Remixloft with credit to you. This gives them no rights to your music outside the site."],
    ["Built-in sounds", "You can use the built-in loops and instruments in your own songs, including commercial songs. Some of them come from Creative Commons recordings credited on the Credits page. Don't repackage the sounds themselves as a sample pack."],
    ["What you can post", "Only post music you made or have permission to use. Covers and samples need the right permissions too. Follow the Community rules, which cover hate, harassment, sexual content, spam, impersonation, malware and private information."],
    ["Copyright", "If you believe your work has been posted without permission, follow our Copyright policy. Accounts that keep posting other people's work are suspended."],
    ["Free service and storage", "The studio, exports and posting are free. Each person gets 100 MB of cloud space. Donations may be accepted later, and they are always optional."],
    ["Content and account actions", "We can hide or delete content, suspend accounts and pause uploads. We do this to keep the site safe and working, or when someone breaks these terms or the Community rules."],
    ["Leaving and exporting", "You can export stems, MIDI or a whole project at any time. You can edit your profile and delete posts, comments, projects or your whole account yourself. Deleting your account removes your profile, tracks, comments, messages and cloud projects. Audio other people used in shared projects or remixes stays without your name."],
    ["No guarantee", "The service is provided as it is. We don't promise that it will never fail or lose something. Keep your own exports of anything important."],
    ["Limits on responsibility", "As far as the law allows, we aren't responsible for losses caused by using the site or by the site being unavailable."],
    ["Changes to these terms", "We may change these terms when we need to. When a change matters, we tell people on the site and update the date at the top."]]],
  privacy: ["Privacy policy", [
    ["What this policy covers", "This policy explains what Remixloft stores and what stays on your device. Remixloft is run by one independent developer."],
    ["Account and profile", "To use an account you pick a username and password. We never ask for a phone number or real name. On the server we keep your username, display name, bio, profile picture and tip link. A sign-in session lasts up to a year."],
    ["Your music and projects", "We store synced projects and their audio, project chat, play counts and when things were made. This lets your cloud projects load when you sign in."],
    ["Posts and community activity", "We store posts, comments, likes, follows, blocks, messages, groups, albums and reports. We also store when things were made, and notifications, which are deleted after 90 days. Your likes, comments, remixes, posts, follows and groups also decide which songs For you shows you. We don't keep a list of what you play."],
    ["What stays on your device", "Projects you haven't synced, recordings, saved versions and settings stay on your device in your browser. They aren't sent to us unless you sync or post them."],
    ["Passwords", "Your password is scrambled on your device before it is sent, so we never see it. A forgotten password can be reset by email or with a recovery code you made earlier in Settings. Keep that code safe."],
    ["Your email", "Adding an email is optional. We only use it to confirm it's yours and to send password reset links. It's never shown to other people, and we don't send marketing. You can change or remove it in Settings."],
    ["Messages", "Direct messages are not end-to-end encrypted. We don't read them as a routine. We may look when it's needed for safety, the law or fixing a fault."],
    ["Cookies and browser storage", "We use one cookie, only to keep you signed in. We keep a few small settings in your browser storage. We don't use ads, analytics or tracking, and we don't sell or share data for advertising. We don't train AI models on people's music."],
    ["Where data is hosted", "Cloudflare hosts everything, including files and the database, and delivers our emails. Cloudflare processes IP addresses, and we use your IP address briefly to limit repeated sign-in attempts. Cloudflare keeps short-lived technical logs that we can see for fixing faults. Files may be processed in countries other than yours."],
    ["Your choices and rights", "You can edit your profile, export stems, MIDI or a whole project, and delete posts, comments, projects or your whole account yourself. People in places like the EU, UK and California have rights to access, correct, export, delete or object to how their data is used. Most of this can be done in the site itself. If you can't do something yourself, use Report or the contact shown on the Copyright page."],
    ["Deleting your account", "Deleting your account removes your profile, email, tracks, comments, messages and cloud projects. Audio other people used in shared projects or remixes stays without your name. Chat you wrote in other people's projects stays there. Projects saved only on your device stay until you delete them. Database backups can hold deleted information for up to 30 days, then it is gone."],
    ["Children", "You must be 13 or older to use Remixloft, or older where local law requires it. We don't knowingly keep accounts of children under 13. If you think a child under 13 has an account, report it."],
    ["Changes to this policy", "We may update this policy when we need to. When a change matters, we tell people on the site and update the date at the top."]]],
  copyright: ["Copyright policy", [
    ["If your work is here without permission", "Use Report on the track and choose the copyright option, or write to the address below. Say which work is yours, link the track, give a way to reach you, and state that you're the owner or act for them."],
    ["What happens next", "We hide the track while we look, and tell the person who posted it. They can object if they think it's a mistake."],
    ["If you want to object", "If someone hid your track and you think it was a mistake, use Report or the contact on this page. Explain why the track is yours or why you have permission to use it."],
    ["Repeat cases", "Accounts that keep posting other people's work are suspended."]]],
  rules: ["Community rules", [
    ["The short version", "Be decent to other people. Only post music you made or have permission to use. Report anything that breaks these rules."],
    ["No racism, hate or harassment", "Don't post racism or hate. Don't harass, bully or threaten anyone."],
    ["No sexual content", "Don't post sexual content or nudity, including in cover pictures. Nothing sexual involving minors is allowed at all. We remove it and report it to the authorities."],
    ["No spam or fake activity", "Don't spam. Don't use fake plays or likes to make something look more popular."],
    ["No impersonation or malware", "Don't pretend to be someone else. Don't post malware or links to it."],
    ["Protect private information", "Don't post other people's private information, like addresses, phone numbers or private messages."],
    ["Only post music you have rights to", "Only post music you made or have permission to use. Covers and samples need rights too. If you're not sure, don't post it."],
    ["Swearing in music", "Ordinary swearing in music is allowed."],
    ["How we enforce these rules", "Anyone can report tracks, comments and people. We can hide or delete content, suspend accounts and pause uploads. A word filter automatically refuses slurs and sexual words in names, titles, descriptions, comments and messages. No filter catches everything, so reporting matters."],
    ["Changes to these rules", "We update the date at the top when these rules change. We tell people on the site when a change matters."]]],
};
export function Doc({ id }: { id: string }) {
  const { data } = useLoad<Storage>(id === "copyright" ? "/storage" : null);
  const [title, parts] = DOCS[id];
  const dated = id === "terms" || id === "privacy" || id === "copyright" || id === "rules";
  return <main className="page narrow stack" style={{ gap: 24 }}><h1>{title}</h1>{dated && <p className="small mute">Last updated 30 December 2026</p>}{parts.map(([h, t]) => <section key={h} className="stack" style={{ gap: 6 }}><h2>{h}</h2><p>{t}</p></section>)}{id === "copyright" && <p>{data?.contact ? <>Write to <a href={`mailto:${data.contact}`}><u>{data.contact}</u></a>.</> : "A contact address hasn't been added yet, so please use Report."}</p>}</main>;
}

const G = "https://github.com/";
const CREDITS: [string, string, string, [string, string]?][] = [
  ["Concert grand", "Salamander Grand Piano by Alexander Holm", G + "sfzinstruments/SalamanderGrandPiano", ["CC BY 3.0", "https://creativecommons.org/licenses/by/3.0/"]],
  ["Electric piano", "jRhodes3d by Jeffrey Learman", G + "sfzinstruments/jlearman.jRhodes3d", ["CC BY 4.0", "https://creativecommons.org/licenses/by/4.0/"]],
  ["Reed piano, Soft electric piano, Electric grand", "E-Pianos by Greg Sullivan", G + "sfzinstruments/GregSullivan.E-Pianos", ["CC BY 3.0", "https://creativecommons.org/licenses/by/3.0/"]],
  ["Harp, Marimba, Acoustic kit", "Versilian Studios: VCSL", G + "sgossner/VCSL"],
  ["Upright piano, Pipe organ, Violins, Trumpet, Trombone, Flute", "Versilian Studios: VSCO 2 CE", G + "sgossner/VSCO-2-CE"],
  ["Guitars, Basses, Cello, Sax, Acoustic kit", "Karoryfer Samples", G + "sfzinstruments"],
  ["Nylon guitar", "FreePats", G + "freepats/spanish-classical-guitar"],
  ["808, Trap and Retro kits", "Michael Fischer", G + "tidalcycles/sounds-tr808-fischer"],
  ["808 bass, 808, Trap, House and Retro kits", "MckAudio", G + "MckAudio/MckSamplePacks"],
];
export function Credits() {
  return <main className="page narrow stack" style={{ gap: 24 }}><h1>Credits</h1>
    <section className="stack" style={{ gap: 14 }}><h2>Sounds</h2>{CREDITS.map(([what, who, to, by]) => <div key={who}><strong>{what}</strong><p><a href={to} target="_blank" rel="noreferrer"><u>{who}</u></a>, {by ? <><a href={by[1]} target="_blank" rel="noreferrer"><u>{by[0]}</u></a>, edited</> : <a href="https://creativecommons.org/publicdomain/zero/1.0/" target="_blank" rel="noreferrer"><u>CC0</u></a>}</p></div>)}</section>
    <section className="stack" style={{ gap: 6 }}><h2>Software</h2><p>MP3 export uses <a href="https://lame.sourceforge.io/" target="_blank" rel="noreferrer"><u>LAME</u></a>. <a href="/licences.txt" target="_blank"><u>All software licences</u></a></p></section>
  </main>;
}
