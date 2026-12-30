import { zip } from "fflate";
import { type FormEvent, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { engine } from "../audio/engine.ts";
import { MicList } from "./Mic.tsx";
import { extOf, toMp3, toWav, uploadBlob } from "../audio/files.ts";
import { MASTERS } from "../audio/fx.ts";
import { NOTE_NAMES, type Project, assetsOf, diff, flatten, keyName, uid } from "../audio/model.ts";
import { render } from "../audio/render.ts";
import { api } from "../lib/api.ts";
import { attempt, isAdvanced, signedIn, toast, useApp } from "../lib/app.ts";
import { type Version, cleanAssets, db } from "../lib/db.ts";
import { shapeOf } from "../lib/dsp.ts";
import { shrinkImage } from "../lib/image.ts";
import { toMidi } from "../lib/midi.ts";
import { Avatar, Modal } from "../ui/kit.tsx";
import { GENRES, ago } from "../lib/format.ts";
import { KEYS, label } from "./keys.ts";
import { shareProject } from "./cloud.ts";
import { STYLES, startIdea } from "./starter.ts";
import { edit, setProject, useStudio } from "./store.ts";

import { native, nativeSave } from "../lib/native.ts";

type P = { close: () => void };
const project = () => useStudio.getState().project!;
const safe = (s: string) => s.replace(/[^\p{L}\p{N} _-]/gu, "").trim() || "Untitled";
export function save(blob: Blob, name: string) {
  if (native) { void nativeSave(blob, name).catch(() => toast("Could not save to Downloads.", true)); return; }
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 30_000);
}
const makeZip = (files: Record<string, Uint8Array>) => new Promise<Blob>((ok, no) => zip(files, { level: 0 }, (e, d) => (e ? no(e) : ok(new Blob([d as Uint8Array<ArrayBuffer>], { type: "application/zip" })))));
const bytes = async (b: Blob) => new Uint8Array(await b.arrayBuffer());

export function ExportDialog({ close }: P) {
  const p = useStudio((s) => s.project!);
  const [busy, setBusy] = useState("");
  const name = safe(p.meta.title);
  const run = (label: string, f: () => Promise<void>) => async () => { setBusy(label); await attempt(f); setBusy(""); };
  const items: [string, string, () => Promise<void>][] = [
    ["MP3", "Small, for sharing", async () => save(await toMp3(await render(p), 320_000), `${name}.mp3`)],
    ["WAV", "Full quality", async () => save(toWav(await render(p)), `${name}.wav`)],
    ["Stems", "One WAV per track", async () => {
      const files: Record<string, Uint8Array> = {};
      for (const [i, t] of p.tracks.entries()) {
        if (!p.regions.some((r) => r.track === t.id)) continue; // Groups are already part of the stems that feed them.
        setBusy(`Rendering ${t.name}`);
        files[`${String(i + 1).padStart(2, "0")} ${safe(t.name)}.wav`] = await bytes(toWav(await render(p, { only: t.id })));
      }
      save(await makeZip(files), `${name} stems.zip`);
    }],
    ["MIDI", "Instrument and drum notes", async () => {
      const t = p.tracks.filter((x) => x.kind !== "audio");
      if (!t.length) throw new Error("There are no instrument or drum tracks to export.");
      save(new Blob([toMidi(p, t)], { type: "audio/midi" }), `${name}.mid`);
    }],
    ["Project file", "Backup you can reopen", async () => {
      const d = await db;
      const files: Record<string, Uint8Array> = { "project.json": new TextEncoder().encode(JSON.stringify({ ...p, cloudId: undefined })) };
      for (const a of assetsOf(p)) { const r = await d.get("assets", a); if (r) files[`audio/${a}.${extOf(r.blob)}`] = await bytes(r.blob); }
      save(await makeZip(files), `${name}.remixloft.zip`);
    }],
  ];
  return <Modal title="Export" onClose={close}>
    <div className="stack" style={{ gap: 4 }}>{items.map(([l, d, f]) => <div key={l} className="row" style={{ padding: "8px 0", borderBottom: "1px solid var(--line)" }}><div className="grow"><h3>{l}</h3><p className="small mute">{d}</p></div><button className="btn sm solid" disabled={!!busy} onClick={run(l, f)}>{busy === l || (l === "Stems" && busy.startsWith("Rendering")) ? "Working…" : "Download"}</button></div>)}</div>
    {busy && <p className="small mute" role="status">{busy.startsWith("Rendering") ? busy : `Making your ${busy}`}</p>}
  </Modal>;
}

export function PublishDialog({ close }: P) {
  const p = project();
  const me = useApp((s) => s.me);
  const [, go] = useLocation();
  const [busy, setBusy] = useState("");
  const [groups, setGroups] = useState<{ id: string; name: string; joined: number }[]>([]);
  useEffect(() => { if (me) void api<typeof groups>("/groups").then((g) => setGroups(g.filter((x) => x.joined)), () => {}); }, [me]);
  if (!me) return <Modal title="Post your track" onClose={close}><button className="btn solid" onClick={signedIn}>Sign in or create an account</button></Modal>;
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    void (async () => {
      const done = await attempt(async () => {
        setBusy("Mixing down");
        const master = f.get("master") as string;
        const mix = await render({ ...p, meta: { ...p.meta, master } });
        setBusy("Encoding");
        const mp3 = await toMp3(mix);
        const remix = f.get("remix") === "on";
        let source: Project | null = null;
        if (remix) { setBusy("Syncing tracks for remixing"); await shareProject(); await new Promise((r) => setTimeout(r, 50)); source = project(); }
        setBusy("Uploading");
        const audio_id = await uploadBlob(mp3);
        const art = f.get("cover") as File;
        const cover_id = art?.size ? await uploadBlob(await shrinkImage(art, 800)) : null;
        return api<{ id: string }>("/posts", { json: {
          title: f.get("title"), body: f.get("body"), genre: f.get("genre"), audio_id, cover_id, duration: mix.duration, peaks: shapeOf(mix.getChannelData(0), 180),
          bpm: p.meta.bpm, song_key: keyName(p.meta), visibility: f.get("visibility"), group_id: f.get("group") || null, parent_id: p.parentPost ?? null,
          source: source ? diff(new Map(), flatten(source)) : null, source_assets: source ? assetsOf(source) : [], rights: f.get("rights") === "on",
        } });
      });
      setBusy("");
      if (done) { toast("Posted."); go(`/track/${done.id}`); }
    })();
  };
  return <Modal title="Post your track" onClose={close}>
    <form className="stack" onSubmit={submit}>
      <label className="field">Title<input name="title" type="text" required maxLength={100} defaultValue={p.meta.title} /></label>
      <label className="field">Description or lyrics<textarea name="body" maxLength={4000} /></label>
      <div className="row" style={{ alignItems: "end" }}>
        <label className="field grow">Genre<select name="genre" defaultValue=""><option value="">None</option>{GENRES.map((g) => <option key={g}>{g}</option>)}</select></label>
        <label className="field grow">Mastering<select name="master" defaultValue={p.meta.master}>{Object.entries(MASTERS).map(([id, m]) => <option key={id} value={id}>{m.name}</option>)}</select></label>
      </div>
      <div className="row" style={{ alignItems: "end" }}>
        <label className="field grow">Who can hear it<select name="visibility"><option value="public">Everyone</option><option value="unlisted">Anyone with the link</option><option value="private">Only me</option></select></label>
        {!!groups.length && <label className="field grow">Post to<select name="group"><option value="">My profile</option>{groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}</select></label>}
      </div>
      <label className="field">Cover image<input name="cover" type="file" accept="image/*" /></label>
      <label className="check"><input name="remix" type="checkbox" />Allow remixes. Others get a copy of your tracks and credit you.</label>
      <label className="check"><input name="rights" type="checkbox" required />I made this, or have permission for everything in it.</label>
      <button className="btn hot" disabled={!!busy}>{busy ? `${busy}…` : "Post"}</button>
    </form>
  </Modal>;
}

type Member = { id: string; username: string; avatar_id: string | null; role: string };
export function PeopleDialog({ close }: P) {
  const cloud = useStudio((s) => s.project!.cloudId);
  const busy = useStudio((s) => s.busy);
  const me = useApp((s) => s.me);
  const [info, setInfo] = useState<{ ownerId: string; members: Member[] } | null>(null);
  const load = () => { if (cloud && me) void attempt(async () => setInfo(await api(`/projects/${cloud}`))); };
  useEffect(load, [cloud, me]);
  if (!me) return <Modal title="Make it together" onClose={close}><button className="btn solid" onClick={signedIn}>Sign in or create an account</button></Modal>;
  if (!cloud) return <Modal title="Make it together" onClose={close}>
    <p>Syncing uploads this project so you can invite people and open it on other devices.</p>
    <button className="btn solid" disabled={!!busy} onClick={() => void attempt(shareProject)}>{busy ?? "Sync this project"}</button></Modal>;
  const mine = info?.ownerId === me.id;
  return <Modal title="Make it together" onClose={close}>
    {mine && <form className="row" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; void attempt(async () => { const result = await api<{ status: string }>(`/projects/${cloud}/members`, { json: { username: new FormData(f).get("u") } }); f.reset(); load(); toast(result.status === "owner" ? "You're already the owner" : result.status === "member" ? "Already a member" : "Invited."); }); }}>
      <input name="u" type="text" aria-label="Username" placeholder="Username" title="People you invite can edit" required /><button className="btn solid">Invite</button></form>}
    <div className="stack">{info?.members.map((m) => <div className="row" key={m.id}><Avatar user={m} /><span className="grow">{m.username}{m.role === "owner" && <span className="mute"> · owner</span>}</span>
      {m.id !== info.ownerId && (mine || m.id === me.id) && <button className="btn sm line" onClick={() => void attempt(async () => { await api(`/projects/${cloud}/members/${m.id}`, { method: "DELETE" }); m.id === me.id ? close() : load(); })}>{m.id === me.id ? "Leave" : "Remove"}</button>}</div>)}</div>
  </Modal>;
}

export function VersionsDialog({ close }: P) {
  const id = useStudio((s) => s.project!.id);
  const [list, setList] = useState<Version[]>([]);
  const load = async () => setList((await (await db).getAllFromIndex("versions", "project", id)).sort((a, b) => b.at - a.at));
  useEffect(() => { void load(); }, [id]);
  const keep = async (name: string) => { await (await db).put("versions", { id: uid(), project: id, name, at: Date.now(), data: project() }); await load(); };
  return <Modal title="Versions on this device" onClose={close}>
    <form className="row" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; void keep(String(new FormData(f).get("n") || "Version")).then(() => f.reset()); }}><input name="n" type="text" aria-label="Version name" placeholder="Name this version" maxLength={60} /><button className="btn solid">Save version</button></form>
    <div className="stack">{list.map((v) => <div className="row" key={v.id}><div className="grow"><h3>{v.name}</h3><p className="small mute">{ago(v.at)} · {v.data.tracks.length} tracks</p></div>
      <button className="btn sm line" onClick={() => void (async () => { await keep(`Before going back to ${v.name}`); edit(() => ({ meta: v.data.meta, tracks: v.data.tracks, regions: v.data.regions })); close(); })()}>Go back to this</button>
      <button className="btn sm line" onClick={() => void (async () => { const copy: Project = { ...v.data, id: uid(), cloudId: undefined, meta: { ...v.data.meta, title: `${v.data.meta.title} (${v.name})`.slice(0, 100) }, updatedAt: Date.now() }; await (await db).put("projects", copy); toast("Saved as a new project in your library."); })()}>Branch</button>
      <button className="btn sm line" onClick={() => void (async () => { await (await db).delete("versions", v.id); await cleanAssets(); await load(); })()}>Delete</button></div>)}</div>
  </Modal>;
}

export const KeysDialog = ({ close }: P) => <Modal wide title="Shortcuts" onClose={close}>
  <div className="keylist">{Object.entries(KEYS).map(([group, list]) => <section key={group}><h3>{group}</h3>
    {list.filter((k) => k.name && (!k.adv || isAdvanced())).map((k) => <div key={k.name}><span>{k.name}</span><span>{label(k).map((x, i) => (x === "/" && label(k).length > 2 ? " or " : <kbd key={i}>{x}</kbd>))}</span></div>)}</section>)}</div>
</Modal>;

export function InputDialog({ close }: P) {
  const { countIn, monitor, overdub, tidy, follow } = useStudio();
  return <Modal title="Recording settings" onClose={close}>
    <div className="stack" style={{ gap: 6 }}><h3>Microphone</h3><MicList /></div>
    <label className="check"><input type="checkbox" checked={countIn} onChange={(e) => useStudio.setState({ countIn: e.target.checked })} />Count in one bar</label>
    <label className="check"><input type="checkbox" checked={monitor} onChange={(e) => useStudio.setState({ monitor: e.target.checked })} />Hear yourself while recording. Use wired headphones, or it will feed back.</label>
    <label className="check"><input type="checkbox" checked={overdub} onChange={(e) => useStudio.setState({ overdub: e.target.checked })} />Record notes into the existing clip</label>
    <label className="check"><input type="checkbox" checked={follow} onChange={(e) => useStudio.setState({ follow: e.target.checked })} />Follow the playhead</label>
    <label className="field">Snap recorded notes<select value={tidy} onChange={(e) => useStudio.setState({ tidy: Number(e.target.value) })}><option value={0}>Leave as played</option><option value={0.5}>To 1/8 notes</option><option value={0.25}>To 1/16 notes</option><option value={0.125}>To 1/32 notes</option></select></label>
  </Modal>;
}

export function StarterDialog({ close }: P) {
  const [style, setStyle] = useState("lofi");
  const [key, setKey] = useState(() => Math.floor(Math.random() * 12));
  const [before] = useState(project);
  const [made, setMade] = useState(false);
  const go = () => { const next = startIdea(style, key, before); edit(() => next, "starter"); useStudio.setState({ track: next.tracks[0].id }); setMade(true); engine.stop(); void engine.play().then(() => useStudio.setState({ playing: true })); };
  const cancel = () => { if (made) { engine.stop(); setProject({ ...project(), meta: before.meta, tracks: before.tracks, regions: before.regions }); } close(); };
  return <Modal title="Start from an idea" onClose={close}>
    <div className="masters">{Object.entries(STYLES).map(([id, s]) => <button key={id} className={style === id ? "on" : ""} aria-pressed={style === id} onClick={() => setStyle(id)}><strong>{s.name}</strong><div className="small mute">{s.bpm[0]}–{s.bpm[1]} BPM, {s.scale}</div></button>)}</div>
    <label className="field">Key<select value={key} onChange={(e) => setKey(Number(e.target.value))}>{NOTE_NAMES.map((n, i) => <option key={n} value={i}>{n}</option>)}</select></label>
    <div className="row"><button className="btn solid grow" onClick={go}>{made ? "Try another" : "Make an idea"}</button>{made && <><button className="btn line" onClick={cancel}>Discard</button><button className="btn hot" onClick={close}>Keep it</button></>}</div>
  </Modal>;
}
