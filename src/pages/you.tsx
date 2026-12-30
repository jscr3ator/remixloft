import { FileUp, MoreHorizontal, Plus } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "wouter";
import { type Project, projectBeats, secPerBeat, uid } from "../audio/model.ts";
import { uploadBlob } from "../audio/files.ts";
import { api, passwordKey } from "../lib/api.ts";
import { askSignIn, attempt, refreshMe, signedIn, toast, setAdvanced, useApp } from "../lib/app.ts";
import { db, deleteLocal } from "../lib/db.ts";
import { ago, clock, count, size } from "../lib/format.ts";
import { shrinkImage } from "../lib/image.ts";
import type { Person, Storage } from "../lib/types.ts";
import { importProjectFile, prepareFiles } from "../studio/import.ts";
import { stash } from "../studio/open.ts";
import { Avatar, Empty, Menu, Modal } from "../ui/kit.tsx";
import { Mini } from "../ui/mini.tsx";
import { PersonRow } from "../ui/post.tsx";
import { useLoad } from "./listen.tsx";

export async function duplicateProject(p: Project) {
  await (await db).put("projects", { ...p, id: uid(), cloudId: undefined, meta: { ...p.meta, title: `${p.meta.title} copy`.slice(0, 100) }, updatedAt: Date.now() });
}
export async function openProjectFiles(files: File[], go: (path: string) => void) {
  if (!files.length) return;
  if (files.length === 1 && /\.(remixloft|stemline)\.zip$/.test(files[0].name)) return go(`/studio/${(await importProjectFile(files[0])).id}`);
  stash.files = await prepareFiles(files);
  go("/studio/new");
}
type CloudProject = { id: string; title: string; updated_at: number; mine: number; owner: string; members: number; bytes: number };
export function Library() {
  const [local, setLocal] = useState<Project[] | null>(null);
  const [cloud, setCloud] = useState<CloudProject[]>([]);
  const me = useApp((s) => s.me);
  const [, go] = useLocation();
  const file = useRef<HTMLInputElement>(null);
  const [move, setMove] = useState(new URLSearchParams(location.search).has("import"));
  const load = useCallback(async () => {
    setLocal((await (await db).getAll("projects")).sort((a, b) => b.updatedAt - a.updatedAt));
    if (me) setCloud(await api<CloudProject[]>("/projects").catch(() => [])); else setCloud([]);
  }, [me]);
  useEffect(() => { void load(); }, [load]);
  const [reading, setReading] = useState(false);
  const open = (files: File[]) => {
    if (!files.length || reading) return;
    setReading(true);
    void attempt(async () => {
      await openProjectFiles(files, go);
    }).finally(() => setReading(false));
  };
  const here = new Set(local?.map((p) => p.cloudId));
  const away = cloud.filter((c) => !here.has(c.id));
  const removeCloud = (id: string, title: string, mine: boolean) => confirm(mine ? `Delete the cloud copy of "${title}" for everyone in it? This can't be undone.` : `Leave "${title}"?`) && void attempt(async () => { await api(mine ? `/projects/${id}` : `/projects/${id}/members/${me!.id}`, { method: "DELETE" }); const p = local?.find((x) => x.cloudId === id); if (p) { await (await db).put("projects", { ...p, cloudId: undefined }); await (await db).delete("sync", p.id); } await load(); });
  return (
    <main className="page wide" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); open([...e.dataTransfer.files]); }}>
      <header className="row wrap" style={{ marginBottom: 22 }}><h1 className="grow">Your projects</h1><button className="btn" disabled={reading} onClick={() => setMove(true)}><FileUp size={18} />{reading ? "Reading files…" : "Import"}</button><Link className="btn hot" href="/studio/new"><Plus size={18} />New project</Link></header>
      {local && !local.length && !away.length && <Empty title="No projects yet"><Link className="btn solid" href="/studio/new">Start one</Link></Empty>}
      <div className="projects">
        {local?.map((p) => { const c = cloud.find((x) => x.id === p.cloudId); return <article key={p.id}><Link href={`/studio/${p.id}`}><Mini p={p} /></Link><div className="row"><div className="grow"><h3 className="cut"><Link href={`/studio/${p.id}`}>{p.meta.title || "Untitled"}</Link></h3><p className="small mute">{ago(p.updatedAt)} · {clock(projectBeats(p) * secPerBeat(p.meta))}{p.cloudId ? c && c.members > 1 ? ` · ${count(c.members, "person", "people")}` : " · Synced" : ""}</p></div>
          <Menu label={`${p.meta.title} options`} trigger={<MoreHorizontal size={18} />} place="up">
            <button onClick={() => void (async () => { await duplicateProject(p); await load(); })()}>Duplicate</button>
            <button className="bad" onClick={() => { if (confirm(`Remove "${p.meta.title}" from this device?${p.cloudId ? " The cloud copy stays." : " There's no other copy, and this can't be undone."}`)) void deleteLocal(p.id).then(load); }}>Remove from this device</button>
            {c && <button className="bad" onClick={() => removeCloud(c.id, p.meta.title, !!c.mine)}>{c.mine ? "Delete cloud copy" : "Leave project"}</button>}</Menu></div></article>; })}
        {away.map((c) => <article key={c.id}><Link href={`/studio/cloud/${c.id}`} className="mini away">In the cloud</Link><div className="row"><div className="grow"><h3 className="cut"><Link href={`/studio/cloud/${c.id}`}>{c.title}</Link></h3><p className="small mute">{ago(c.updated_at)} · {c.mine ? size(c.bytes) : `with ${c.owner}`}</p></div><Menu label={`${c.title} options`} trigger={<MoreHorizontal size={18} />} place="up"><button className="bad" onClick={() => removeCloud(c.id, c.title, !!c.mine)}>{c.mine ? "Delete" : "Leave project"}</button></Menu></div></article>)}
      </div>
      {local?.some((p) => !p.cloudId) && <p className="small mute" style={{ marginTop: 26 }}>Saved only in this browser. Not backed up to the cloud.</p>}
      <input ref={file} type="file" multiple hidden accept="audio/*,.mid,.midi,.zip,.stem" onChange={(e) => { open([...e.target.files!]); e.target.value = ""; }} />
      {move && <Modal title="Bring your music over" onClose={() => setMove(false)}>
        <ol className="steps"><li>In BandLab, open the project and download its stems.</li><li>Choose that zip here.</li></ol>
        <p className="small mute">Audio, MIDI and Remixloft projects work too.</p>
        <button className="btn solid" disabled={reading} onClick={() => file.current?.click()}>{reading ? "Reading files…" : "Choose files"}</button></Modal>}
    </main>
  );
}

type Note = { id: string; type: string; ref: string; text: string; read: number; created_at: number } & Person;
export function Notifications() {
  const me = useApp((s) => s.me);
  const { data, error, load } = useLoad<Note[]>(me ? "/notifications" : null);
  useEffect(() => { const f = () => void load(); addEventListener("hub-notification", f); return () => removeEventListener("hub-notification", f); }, [load]);
  useEffect(() => { if (data) void refreshMe(); }, [data]);
  if (!me) return <SignInFirst title="Notifications" />;
  const say: Record<string, [string, (n: Note) => string]> = { like: ["liked", (n) => `/track/${n.ref}`], comment: ["commented:", (n) => `/track/${n.ref}`], remix: ["remixed your track as", (n) => `/track/${n.ref}`], follow: ["followed you", (n) => `/@${n.username}`], invite: ["invited you to a project", (n) => `/studio/cloud/${n.ref}`], group: ["added you to", (n) => `/groups/${n.ref}`] };
  return <main className="page"><h1 style={{ marginBottom: 20 }}>Notifications</h1>{error && <p>{error}</p>}{data && !data.length && <Empty title="Nothing new" />}
    <div className="list">{data?.map((n) => { const [verb, to] = say[n.type] ?? ["did something", () => "/"]; return <Link key={n.id} href={to(n)} className={`row${n.read ? "" : " new"}`}><Avatar user={n} size={42} /><span className="grow"><strong>{n.display_name}</strong> {verb} {n.type === "follow" ? "" : n.text}</span><span className="small mute">{ago(n.created_at)}</span></Link>; })}</div></main>;
}
const SignInFirst = ({ title }: { title: string }) => <main className="page"><Empty title={title}><button className="btn solid" onClick={askSignIn}>Sign in or create an account</button></Empty></main>;

type Thread = { username: string; display_name: string; avatar_id: string | null; body: string; created_at: number; mine: number; unread: number };
export function Messages({ username }: { username?: string }) {
  const me = useApp((s) => s.me);
  const list = useLoad<Thread[]>(me ? "/messages" : null);
  const chat = useLoad<{ user: Person; messages: { id: string; body: string; created_at: number; mine: number }[] }>(me && username ? `/messages/${encodeURIComponent(username)}` : null);
  const end = useRef<HTMLDivElement>(null);
  const { load: a } = list, { load: b } = chat;
  useEffect(() => { const f = () => { void b().then(a); }; addEventListener("hub-message", f); return () => removeEventListener("hub-message", f); }, [a, b]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); if (chat.data) void refreshMe(); }, [chat.data]);
  if (!me) return <SignInFirst title="Messages" />;
  return <main className={`page wide dms${username ? " open" : ""}`}>
    <section><h1 style={{ marginBottom: 16, fontSize: 28 }}>Messages</h1><div className="list">{list.data?.map((t) => <Link key={t.username} href={`/messages/${t.username}`} className={`row${t.unread ? " new" : ""}${t.username === username ? " on" : ""}`}><Avatar user={t} size={42} /><span className="grow"><strong className="cut" style={{ display: "block" }}>{t.display_name}</strong><span className="small mute cut" style={{ display: "block" }}>{t.mine ? "You: " : ""}{t.body}</span></span></Link>)}</div>{list.data && !list.data.length && !username && <Empty title="No messages yet"><Link className="btn" href="/search">Find people</Link></Empty>}</section>
    {username && <section className="convo">{chat.error && <p>{chat.error}</p>}{chat.data && <>
      <header className="row"><Link className="btn sm back" href="/messages">Back</Link><Link href={`/@${chat.data.user.username}`} className="row"><Avatar user={chat.data.user} /><strong>{chat.data.user.display_name}</strong></Link></header>
      <div className="bubbles">{chat.data.messages.map((m) => <p key={m.id} className={m.mine ? "mine" : ""} title={new Date(m.created_at).toLocaleString()}>{m.body}</p>)}<div ref={end} /></div>
      <form className="row" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; const body = String(new FormData(f).get("m")).trim(); if (body) void attempt(async () => { await api(`/messages/${username}`, { json: { body } }); f.reset(); await b(); await a(); }); }}><input name="m" type="text" aria-label="Message" placeholder="Write a message" maxLength={2000} autoComplete="off" /><button className="btn solid">Send</button></form></>}</section>}
  </main>;
}

export function Settings() {
  const me = useApp((s) => s.me);
  const [, go] = useLocation();
  const [theme, setTheme] = useState(localStorage.getItem("theme") ?? "dark");
  const [busy, setBusy] = useState(false);
  const [gone, setGone] = useState(false);
  const [rescue, setRescue] = useState<string | null>(null);
  const [pw, setPw] = useState(false);
  const [mail, setMail] = useState(false);
  const { data: st } = useLoad<Storage>(me ? "/storage" : null);
  const blocked = useLoad<Person[]>(me ? "/blocks" : null);
  const unblocking = useRef(new Set<string>());
  const pick = (t: string) => { localStorage.setItem("theme", t); document.documentElement.dataset.theme = t; setTheme(t); };
  const unblock = (username: string) => {
    if (unblocking.current.has(username)) return;
    unblocking.current.add(username);
    void attempt(async () => {
      try {
        const r = await api<{ blocked: boolean }>(`/users/${encodeURIComponent(username)}/block`, { method: "POST" });
        if (r.blocked) throw new Error("Couldn't unblock.");
        blocked.setData((all) => all && all.filter((p) => p.username !== username));
      } finally { unblocking.current.delete(username); }
    });
  };
  const saveProfile = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    void attempt(async () => {
      const img = f.get("avatar") as File;
      const avatar_id = img.size ? await uploadBlob(await shrinkImage(img, 400)) : me!.avatar_id;
      await api("/me", { method: "PATCH", json: { display_name: f.get("display_name"), bio: f.get("bio"), tip_url: f.get("tip_url"), avatar_id } });
      await refreshMe();
      toast("Saved.");
    }).finally(() => setBusy(false));
  };
  return <main className="page narrow stack" style={{ gap: 30 }}><h1>Settings</h1>
    {me && <section className="stack"><h2>Password reset</h2>{me.email && <p>{me.email}{!me.email_ok && <span className="mute"> · not confirmed</span>}</p>}<div className="row wrap"><button className={me.email ? "btn" : "btn solid"} onClick={() => setMail(true)}>{!me.email ? "Add your email" : me.email_ok ? "Change email" : "Change or resend"}</button><button className="btn" onClick={() => setRescue("")}>Get a recovery code</button></div></section>}
    {me ? <form className="stack" onSubmit={saveProfile} key={me.id}><h2>Profile</h2>
      <div className="row"><Avatar user={me} size={64} /><label className="field grow">Picture<input name="avatar" type="file" accept="image/*" /></label></div>
      <label className="field">Name<input name="display_name" type="text" required maxLength={40} defaultValue={me.display_name} /></label>
      <label className="field">Bio<textarea name="bio" maxLength={400} defaultValue={me.bio} /></label>
      <label className="field">Tip link<input name="tip_url" type="url" placeholder="https://" maxLength={200} defaultValue={me.tip_url} /></label>
      <button className="btn solid" style={{ justifySelf: "start" }} disabled={busy}>{busy ? "Saving…" : "Save profile"}</button></form>
      : <div className="stack"><button className="btn solid" style={{ justifySelf: "start" }} onClick={signedIn}>Sign in or create an account</button></div>}
    <section className="stack"><h2>Appearance</h2><div className="tabs">{["light", "dark"].map((t) => <button key={t} className={theme === t ? "on" : ""} aria-pressed={theme === t} onClick={() => pick(t)}>{t === "light" ? "Light" : "Dark"}</button>)}</div></section>
    <section className="stack"><h2>Studio</h2><label className="check"><input type="checkbox" checked={!!me?.advanced} onChange={(e) => void setAdvanced(e.target.checked)} />Advanced mode</label></section>
    {me && st && <section className="stack"><h2>Your cloud space</h2><Gauge used={st.mine} cap={st.quota} /><p className="small mute">{size(st.mine)} of {size(st.quota)} used</p></section>}
    {me && <section className="stack"><h2>Account</h2><div className="row wrap"><button className="btn" onClick={() => setPw(true)}>Change password</button><button className="btn" onClick={() => void attempt(async () => { await api("/logout", { method: "POST" }); await refreshMe(); go("/"); })}>Sign out</button><button className="btn" style={{ color: "var(--bad)" }} onClick={() => setGone(true)}>Delete account</button></div></section>}
    {me && !!blocked.data?.length && <section className="stack"><h2>Blocked</h2><div className="cards">{blocked.data.map((p) => <PersonRow key={p.id} p={p}><button className="btn sm" onClick={() => unblock(p.username)}>Unblock</button></PersonRow>)}</div></section>}
    {pw && <Modal title="Change password" onClose={() => setPw(false)}><form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const current = String(f.get("current")), next = String(f.get("new")); setBusy(true); void attempt(async () => { await api("/password", { json: { key: await passwordKey(me!.username, current), new_key: await passwordKey(me!.username, next) } }); setPw(false); toast("Password changed."); }).finally(() => setBusy(false)); }}>
      <label className="field">Current password<input name="current" type="password" required autoComplete="current-password" minLength={1} /></label>
      <label className="field">New password<input name="new" type="password" required autoComplete="new-password" minLength={10} /></label>
      <button className="btn solid" disabled={busy}>Change password</button></form></Modal>}
    {mail && <Modal title="Your email" onClose={() => setMail(false)}><form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget), email = String(f.get("email")).trim(); setBusy(true); void attempt(async () => { await api("/email", { json: { email, key: await passwordKey(me!.username, String(f.get("password"))) } }); setMail(false); toast(email ? "Check your inbox to confirm it." : "Email removed."); }).finally(() => { setBusy(false); void refreshMe(); }); }}>
      <label className="field">Email<input name="email" type="email" autoComplete="email" maxLength={200} defaultValue={me!.email} required={!me!.email} /></label>
      <label className="field">Password<input name="password" type="password" required autoComplete="current-password" /></label>
      <button className="btn solid" disabled={busy}>Save</button></form></Modal>}
    {rescue !== null && <Modal title="Recovery code" onClose={() => setRescue(null)}>{rescue ? <>
      <p>Keep this somewhere safe. It works once, and replaces any code you made before.</p>
      <output className="code">{rescue}</output>
      <div className="row"><button className="btn grow" onClick={() => void navigator.clipboard.writeText(rescue).then(() => toast("Copied."))}>Copy</button><button className="btn solid grow" onClick={() => setRescue(null)}>Done</button></div></>
      : <><p>Optional. It lets you back in if you forget your password.</p>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); const pw = String(new FormData(e.currentTarget).get("password")); void attempt(async () => { const r = await api<{ code: string }>("/recovery-code", { json: { key: await passwordKey(me!.username, pw) } }); setRescue(r.code.match(/.{4}/g)!.join("-")); }); }}><label className="field">Password<input name="password" type="password" required autoComplete="current-password" /></label><button className="btn solid">Make a code</button></form></>}</Modal>}
    {gone && <Modal title="Delete your account" onClose={() => setGone(false)}><p>This removes your profile, tracks, comments, messages and cloud projects for good. Projects on this device stay.</p>
      <form className="stack" onSubmit={(e) => { e.preventDefault(); const pw = String(new FormData(e.currentTarget).get("password")); void attempt(async () => { await api("/me", { method: "DELETE", json: { key: await passwordKey(me!.username, pw) } }); await refreshMe(); toast("Your account is deleted."); go("/"); }); }}><label className="field">Password<input name="password" type="password" required autoComplete="current-password" /></label><button className="btn danger">Delete everything</button></form></Modal>}
  </main>;
}
export const Gauge = ({ used, cap }: { used: number; cap: number }) => <div className="gauge" role="meter" aria-label="Space used" aria-valuenow={used} aria-valuemin={0} aria-valuemax={cap}><i style={{ width: `${Math.min(100, (used / cap) * 100)}%` }} /></div>;
