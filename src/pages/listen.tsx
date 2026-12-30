import { MoreHorizontal } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useSearchParams } from "wouter";
import type { Project } from "../audio/model.ts";
import { api } from "../lib/api.ts";
import { attempt, signedIn, toast, useApp } from "../lib/app.ts";
import { db } from "../lib/db.ts";
import { GENRES, ago, clock, count } from "../lib/format.ts";
import type { Comment, FollowPerson, Group, Page, Person, Post } from "../lib/types.ts";
import { Session } from "../ui/session.tsx";
import { Avatar, Badge, Art, Empty, Menu, Modal, shape } from "../ui/kit.tsx";
import { PlayButton, Wave, play, usePlayer } from "../ui/player.tsx";
import { Mini } from "../ui/mini.tsx";
import { Actions, Facts, Feed, Lead, PersonRow, Posts, RemixOf, ReportDialog, Slim } from "../ui/post.tsx";
import { useTint, useTints } from "../ui/tint.ts";

export function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const load = useCallback(() => (path ? api<T>(path).then((d) => { setData(d); setError(""); }, (e: Error) => setError(e.message)) : Promise.resolve()), [path]);
  useEffect(() => { setData(null); void load(); }, [load]);
  return { data, error, load, setData };
}
const joinPosts = (posts: Post[], add: Post[]) => [...posts, ...add.filter((x) => !posts.some((y) => y.id === x.id))];
const pageAt = (path: string, offset: number) => `${path}${path.includes("?") ? "&" : "?"}offset=${offset}`;
/** A list that comes in pages. Reloading keeps as many as were showing, and answers for an older address are ignored. */
function usePaged<T extends Page>(path: string | null, all = false) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState("");
  const shown = useRef(0), turn = useRef(0);
  const load = useCallback(async () => {
    const mine = ++turn.current;
    if (!path) return;
    try {
      let d = await api<T>(pageAt(path, 0));
      while (d.next !== null && (all || d.posts.length < shown.current)) {
        const p = await api<T>(pageAt(path, d.next));
        d = { ...d, posts: joinPosts(d.posts, p.posts), next: p.next };
      }
      if (mine === turn.current) { setData(d); setError(""); }
    } catch (e) { if (mine === turn.current) setError((e as Error).message); }
  }, [path, all]);
  const loadMore = () => void attempt(async () => {
    const mine = turn.current;
    if (!path || !data || data.next === null) return;
    const p = await api<T>(pageAt(path, data.next));
    if (mine === turn.current) setData((old) => old && { ...old, posts: joinPosts(old.posts, p.posts), next: p.next });
  });
  useEffect(() => { shown.current = data?.posts.length ?? 0; }, [data]);
  useEffect(() => { setData(null); shown.current = 0; void load(); }, [load]);
  return { data, error, load, more: data && data.next !== null ? loadMore : undefined };
}
export const Missing = ({ text }: { text: string }) => <main className="page"><Empty title={text || "Loading…"}>{text && <Link className="btn" href="/">Go home</Link>}</Empty></main>;

export function Home() {
  const me = useApp((s) => s.me);
  const ready = useApp((s) => s.ready);
  const [tab, setTab] = useState("fresh");
  const [genre, setGenre] = useState("");
  const { data: top } = useLoad<Page>("/feed?tab=trending");
  const byGenre = tab === "trending" || tab === "fresh";
  const tabs = [["fresh", "New"], ["trending", "Trending"], ...(me ? [["following", "Following"], ["liked", "Liked"]] : [])];
  return (
    <main className="page wide home">
      {ready && !me ? <Hero /> : <h1 className="sr">Listen</h1>}
      {(!top || !!top.posts.length) && <section><h2>Trending</h2><Lead posts={top && top.posts.slice(0, 6)} /></section>}
      <Recent />
      <section>
        <header className="browse"><div className="tabs" role="group" aria-label="Songs">{tabs.map(([id, l]) => <button key={id} className={tab === id ? "on" : ""} aria-pressed={tab === id} onClick={() => setTab(id)}>{l}</button>)}</div>
          {byGenre && <select aria-label="Genre" value={genre} onChange={(e) => setGenre(e.target.value)}><option value="">All genres</option>{GENRES.map((g) => <option key={g}>{g}</option>)}</select>}</header>
        <Feed key={tab + genre + me?.id} path={`/feed?tab=${tab}${genre && byGenre ? `&genre=${encodeURIComponent(genre)}` : ""}`}
          empty={<Empty title={tab === "following" ? "You're not following anyone yet" : tab === "liked" ? "No likes yet" : genre ? `No ${genre} yet` : "No songs yet"}>{byGenre ? <Link className="btn solid" href="/studio/new">Make the first one</Link> : <button className="btn" onClick={() => setTab("trending")}>See trending</button>}</Empty>} />
      </section>
      <People />
    </main>
  );
}

/** Your latest projects, one tap from where you left off. */
function Recent() {
  const [mine, setMine] = useState<Project[]>([]);
  useEffect(() => { void db.then((d) => d.getAll("projects")).then((all) => setMine(all.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 4))); }, []);
  if (!mine.length) return null;
  return <section><h2>Your projects</h2><div className="recent">{mine.map((p) => <Link key={p.id} href={`/studio/${p.id}`}><Mini p={p} /><span className="grow"><strong className="cut">{p.meta.title || "Untitled"}</strong><span className="small mute">{ago(p.updatedAt)}</span></span></Link>)}</div></section>;
}
function People() {
  const me = useApp((s) => s.me);
  const { data, load } = useLoad<(Person & { followers: number })[]>("/people");
  const people = data?.filter((p) => p.id !== me?.id);
  if (!people?.length) return null;
  return <section><h2>New people</h2><div className="cards">{people.map((p) => <PersonRow key={p.id} p={p}><button className="btn sm" aria-label={`Follow ${p.display_name}`} onClick={() => signedIn() && void attempt(async () => { await api(`/users/${p.username}/follow`, { method: "POST" }); await load(); })}>Follow</button></PersonRow>)}</div></section>;
}

const Hero = () => (
  <section className="hero">
    <h1>Record, mix and release songs from your browser</h1>
    <div><p>The studio is free and opens without an account</p>
      <div className="row wrap"><Link className="btn solid" href="/studio/new">Open the studio</Link><Link className="btn" href="/library?import">Move over from BandLab</Link></div></div>
    <Session />
  </section>
);

export function Search() {
  const [params, setParams] = useSearchParams();
  const q = params.get("q") ?? "";
  const { data, error, load, more } = usePaged<Page & { users: Person[]; groups: Group[] }>(q ? `/search?q=${encodeURIComponent(q)}` : null);
  return (
    <main className="page wide">
      <form role="search" onSubmit={(e) => { e.preventDefault(); setParams({ q: String(new FormData(e.currentTarget).get("q")) }); }} className="row here" style={{ marginBottom: 20 }}>
        <input name="q" type="search" aria-label="Search" placeholder="Tracks, people, groups" defaultValue={q} key={q} autoFocus={innerWidth <= 1000} /><button className="btn solid">Search</button></form>
      {!q && <><h2 style={{ marginBottom: 12 }}>Browse by genre</h2><div className="genres">{GENRES.map((g) => <button key={g} onClick={() => setParams({ q: g })}>{g}</button>)}</div></>}
      {error && <p>{error}</p>}
      {data && <div className="stack" style={{ gap: 26 }}>
        {!!data.users.length && <section className="stack"><h2>People</h2><div className="cards">{data.users.map((u) => <PersonRow key={u.id} p={u} />)}</div></section>}
        {!!data.groups.length && <section className="stack"><h2>Groups</h2><div className="cards">{data.groups.map((g) => <GroupCard key={g.slug} g={g} />)}</div></section>}
        <section className="stack"><h2>Tracks</h2><Posts posts={data.posts} onGone={load} more={more} empty={<p className="mute">No tracks match “{q}”.</p>} /></section>
      </div>}
    </main>
  );
}

export function Track({ id }: { id: string }) {
  const { data, error, load } = useLoad<{ post: Post; comments: Comment[]; remixes: Post[]; theirs: Post[]; near: Post[]; artist: { bio: string; followers: number; followed: number } }>(`/posts/${id}`);
  const me = useApp((s) => s.me);
  const [, go] = useLocation();
  const [timed, setTimed] = useState(true);
  const [report, setReport] = useState<string | null>(null);
  const now = usePlayer((s) => (s.post?.id === id ? s.time : 0));
  useEffect(() => { if (data) document.title = `${data.post.title} by ${data.post.display_name} · Remixloft`; return () => { document.title = "Remixloft"; }; }, [data]);
  const tint = useTint(data?.post ?? null);
  if (!data) return <Missing text={error} />;
  const { post: p, comments, remixes, artist, theirs, near } = data;
  const send = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = e.currentTarget;
    if (!signedIn()) return;
    void attempt(async () => { await api(`/posts/${id}/comments`, { json: { body: new FormData(f).get("body"), at_sec: timed && now > 0 ? now : null } }); f.reset(); await load(); });
  };
  return (
    <main className="page wide">
      <section className="track" style={tint}>
        <div className="cover"><Art post={p} /></div>
        <div className="about">
          <div><h1>{p.title}</h1>
          <p style={{ marginTop: 12, fontSize: 17 }}><Link className="by" href={`/@${p.username}`}>{p.display_name}</Link></p>
          <p className="mute"><Facts post={p} /></p><p className="mute">{ago(p.created_at)} · {count(p.plays, "play")}</p></div>
          <RemixOf post={p} />
          <div className="row listen"><PlayButton post={p} size={60} /><div className="grow"><Wave post={p} height={96} marks={comments.filter((c) => c.at_sec !== null).map((c) => ({ at: c.at_sec!, label: `${c.display_name}: ${c.body}` }))} /><div className="row small mute mono"><span className="grow">{clock(now)}</span>{clock(p.duration)}</div></div></div>
          <Actions post={p} onGone={() => go("/")} onSaved={load} />
        </div>
      </section>
      <div className="cols two"><div className="stack gap">
        <section className="stack">
          {p.body && <p className="prose" style={{ whiteSpace: "pre-wrap" }}>{p.body}</p>}
          <h2>{comments.length ? count(comments.length, "comment") : "Comments"}</h2>
          <form className="stack" onSubmit={send}><div className="row">{me && <Avatar user={me} size={40} />}<input name="body" type="text" aria-label="Comment" placeholder={now > 0 && timed ? `Say something about ${clock(now)}` : "Say something about this track"} maxLength={1000} required autoComplete="off" /><button className="btn solid">Comment</button></div>
            {now > 0 && <label className="check small"><input type="checkbox" checked={timed} onChange={(e) => setTimed(e.target.checked)} />Pin to {clock(now)}</label>}</form>
          {comments.map((c) => <div key={c.id} className="row comment"><Link href={`/@${c.username}`}><Avatar user={c} size={40} /></Link>
            <div className="grow"><p className="small mute"><Link className="by" href={`/@${c.username}`}>{c.display_name}</Link> · {ago(c.created_at)}</p><p style={{ overflowWrap: "anywhere" }}>{c.at_sec !== null && <button className="at" aria-label={`Play from ${clock(c.at_sec)}`} onClick={() => play(p, [p], c.at_sec!)}>{clock(c.at_sec)}</button>}{c.body}</p></div>
            <Menu label="Comment options" trigger={<MoreHorizontal size={18} />} className="icon sm">{me && (me.id === c.user_id || me.id === p.user_id || me.admin) ? <button className="bad" onClick={() => void attempt(async () => { await api(`/comments/${c.id}`, { method: "DELETE" }); await load(); })}>Delete</button> : <button onClick={() => signedIn() && setReport(c.id)}>Report</button>}</Menu></div>)}
        </section>
        {!!remixes.length && <section className="stack"><h2>Remixes</h2><Posts posts={remixes} onGone={load} /></section>}
      </div>
      <aside className="rail">
        <section className="stack"><Link href={`/@${p.username}`} className="row"><Avatar user={p} size={52} /><span className="grow"><strong className="cut">{p.display_name}</strong><span className="small mute">{count(artist.followers, "follower")}</span></span></Link>
          {artist.bio && <p className="small bio">{artist.bio}</p>}
          {me?.id !== p.user_id && <button className={`btn ${artist.followed ? "" : "solid"}`} onClick={() => signedIn() && void attempt(async () => { await api(`/users/${p.username}/follow`, { method: "POST" }); await load(); })}>{artist.followed ? "Following" : "Follow"}</button>}</section>
        {!!theirs.length && <section className="stack"><h2>More from {p.display_name}</h2><Slim posts={theirs} /></section>}
        {!!near.length && <section className="stack"><h2>More {p.genre}</h2><Slim posts={near} /></section>}
      </aside></div>
      {report && <ReportDialog kind="comment" id={report} close={() => setReport(null)} />}
    </main>
  );
}

type ProfileData = Page & { user: Person & { bio: string; tip_url: string; followers: number; following: number; followed: number; blocked: number; plays: number }; albums: { id: string; title: string; tracks: number }[]; groups: Group[] };

function FollowList({ username, kind, close, onChanged }: { username: string; kind: "followers" | "following"; close: () => void; onChanged: () => Promise<void> }) {
  const me = useApp((s) => s.me);
  const [people, setPeople] = useState<FollowPerson[] | null>(null);
  const [next, setNext] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const loaded = useRef(0);
  const path = `/users/${encodeURIComponent(username)}/${kind}`;
  const load = useCallback(async () => {
    try {
      let r = await api<{ people: FollowPerson[]; next: number | null }>(`${path}?offset=0`);
      let list = r.people;
      while (r.next !== null && list.length < loaded.current) {
        r = await api<{ people: FollowPerson[]; next: number | null }>(`${path}?offset=${r.next}`);
        list = [...list, ...r.people.filter((x) => !list.some((y) => y.id === x.id))];
      }
      loaded.current = list.length;
      setPeople(list); setNext(r.next); setError("");
    } catch (e) { setError((e as Error).message); }
  }, [path]);
  useEffect(() => { loaded.current = 0; setPeople(null); setNext(null); setError(""); void load(); }, [load]);
  const more = async () => {
    if (next === null) return;
    try {
      const r = await api<{ people: FollowPerson[]; next: number | null }>(`${path}?offset=${next}`);
      setPeople((old) => {
        if (!old) return r.people;
        const list = [...old, ...r.people.filter((x) => !old.some((y) => y.id === x.id))];
        loaded.current = list.length;
        return list;
      });
      setNext(r.next); setError("");
    } catch (e) { setError((e as Error).message); }
  };
  const toggle = (p: FollowPerson) => {
    if (!signedIn()) return;
    setBusy(p.id);
    void attempt(async () => { await api(`/users/${encodeURIComponent(p.username)}/follow`, { method: "POST" }); await load(); await onChanged(); }).finally(() => setBusy(""));
  };
  return <Modal title={kind === "followers" ? "Followers" : "Following"} onClose={close}>
    {people === null ? <p className="mute">{error || "Loading…"}</p> : people.length === 0 ? <Empty title={kind === "followers" ? "No followers yet" : "Not following anyone yet"} /> : <>
      <div className="cards">{people.map((p) => <PersonRow key={p.id} p={p} onOpen={close}>
        {me?.id !== p.id && <button className={`btn sm${p.followed ? "" : " solid"}`} disabled={!!busy} aria-label={`${p.followed ? "Unfollow" : "Follow"} ${p.display_name}`} onClick={() => toggle(p)}>{p.followed ? "Following" : "Follow"}</button>}
      </PersonRow>)}</div>
      {next !== null && <button className="btn" onClick={() => void more()}>Show more</button>}
    </>}
    {error && people && <p className="small mute">{error}</p>}
  </Modal>;
}

function AlbumDialog({ username, close, go }: { username: string; close: () => void; go: (to: string) => void }) {
  const { data } = usePaged<ProfileData>(`/users/${encodeURIComponent(username)}`, true);
  const posts = data?.posts ?? [];
  return <Modal title="New album" onClose={close}><form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void attempt(async () => { const picked = f.getAll("p"); if (!picked.length) throw new Error("Pick at least one track."); const r = await api<{ id: string }>("/albums", { json: { title: f.get("title"), about: f.get("about"), posts: picked } }); go(`/album/${r.id}`); }); }}>
    <label className="field">Title<input name="title" type="text" required maxLength={100} /></label><label className="field">About<textarea name="about" maxLength={1000} /></label>
    {data === null ? <p className="mute">Loading…</p> : posts.length ? posts.map((p) => <label key={p.id} className="check"><input type="checkbox" name="p" value={p.id} />{p.title}</label>) : <p className="mute">Post a track first.</p>}
    <button className="btn solid" disabled={!posts.length}>Create album</button></form></Modal>;
}
/** Your songs laid end to end like clips on a timeline, each as wide as it is long. */
function Banner({ posts }: { posts: Post[] }) {
  const from = posts.filter((p) => p.peaks.length).slice(0, 6), tints = useTints(from), all = from.reduce((n, p) => n + p.duration, 0) || 1;
  let x = 0;
  return <svg className="banner" viewBox="0 0 1200 100" preserveAspectRatio="none" aria-hidden>{from.map((p, i) => { const w = (p.duration / all) * 1200, at = x; x += w; return <g key={p.id}><rect x={at} width={w - (i < from.length - 1 ? 3 : 0)} height="100" fill={tints[i]} /><path d={shape(p.peaks, at, w - 3, 50, 78)} fill="#141413" opacity="0.82" /></g>; })}</svg>;
}

export function Profile({ username }: { username: string }) {
  const { data, error, load, more } = usePaged<ProfileData>(`/users/${encodeURIComponent(username)}`);
  const me = useApp((s) => s.me);
  const [, go] = useLocation();
  const [dialog, setDialog] = useState<"report" | "album" | "followers" | "following" | null>(null);
  if (!data) return <Missing text={error} />;
  const u = data.user, mine = me?.id === u.id;
  const act = (what: string) => signedIn() && void attempt(async () => { await api(`/users/${u.username}/${what}`, { method: "POST" }); await load(); });
  return (
    <main className="page wide">
      <section className="who">
        <Banner posts={data.posts} />
        <div className="id"><Avatar user={u} size={124} />
          <div className="grow"><h1>{u.display_name}</h1><p className="mute">@{u.username} · <button className="linkbtn" onClick={() => setDialog("followers")}>{count(u.followers, "follower")}</button> · <button className="linkbtn" onClick={() => setDialog("following")}>{u.following.toLocaleString()} following</button> · {count(u.plays, "play")}</p></div>
          <div className="row wrap">
            {mine ? <><Link className="btn" href="/settings">Edit profile</Link><button className="btn" onClick={() => setDialog("album")}>New album</button></> : <>
              <button className={`btn ${u.followed ? "" : "solid"}`} onClick={() => act("follow")}>{u.followed ? "Following" : "Follow"}</button>
              <button className="btn" onClick={() => signedIn() && go(`/messages/${u.username}`)}>Message</button>
              {/^https:\/\//.test(u.tip_url) && <a className="btn" href={u.tip_url} target="_blank" rel="noopener noreferrer nofollow">Send a tip</a>}
              <Menu label="More" trigger={<MoreHorizontal size={18} />} className="icon key"><button onClick={() => act("block")}>{u.blocked ? "Unblock" : "Block"}</button><button onClick={() => signedIn() && setDialog("report")}>Report</button></Menu></>}
          </div></div>
      </section>
      <div className="stack" style={{ gap: 34 }}>
        {u.bio && <p className="bio prose" style={{ whiteSpace: "pre-wrap" }}>{u.bio}</p>}
        <Posts posts={data.posts} onGone={load} more={more} empty={<Empty title="No tracks yet">{mine && <Link className="btn solid" href="/studio/new">Make one</Link>}</Empty>} />
        {!!data.albums.length && <section className="stack"><h2>Albums</h2><div className="cards">{data.albums.map((a, i) => <Link key={a.id} href={`/album/${a.id}`} className="row person"><Badge text={a.title} color={i} size={44} square /><span className="grow"><strong className="cut" style={{ display: "block" }}>{a.title}</strong><span className="small mute">{count(a.tracks, "track")}</span></span></Link>)}</div></section>}
        {!!data.groups.length && <section className="stack"><h2>Groups</h2><div className="row wrap">{data.groups.map((g) => <Link key={g.slug} className="btn sm" href={`/groups/${g.slug}`}>{g.name}</Link>)}</div></section>}
      </div>
      {dialog === "report" && <ReportDialog kind="user" id={u.id} close={() => setDialog(null)} />}
      {dialog === "followers" && <FollowList username={u.username} kind="followers" close={() => setDialog(null)} onChanged={load} />}
      {dialog === "following" && <FollowList username={u.username} kind="following" close={() => setDialog(null)} onChanged={load} />}
      {dialog === "album" && <AlbumDialog username={u.username} close={() => setDialog(null)} go={go} />}
    </main>
  );
}

export function Album({ id }: { id: string }) {
  const { data, error, load } = usePaged<Page & { album: { id: string; title: string; about: string; user_id: string; username: string; display_name: string } }>(`/albums/${id}`, true);
  const me = useApp((s) => s.me);
  const [, go] = useLocation();
  if (!data) return <Missing text={error} />;
  const a = data.album;
  return <main className="page wide"><header className="stack" style={{ marginBottom: 24 }}><h1>{a.title}</h1><p>By <Link href={`/@${a.username}`}><u>{a.display_name}</u></Link> · {count(data.posts.length, "track")}, {clock(data.posts.reduce((n, p) => n + p.duration, 0))}</p>{a.about && <p className="prose">{a.about}</p>}
    <div className="row">{data.posts[0] && <button className="btn solid" onClick={() => play(data.posts[0], data.posts)}>Play all</button>}{me?.id === a.user_id && <button className="btn" onClick={() => { if (confirm("Delete this album? The tracks stay.")) void attempt(async () => { await api(`/albums/${id}`, { method: "DELETE" }); go(`/@${a.username}`); }); }}>Delete album</button>}</div></header>
    <Posts posts={data.posts} onGone={load} empty={<p className="mute">No tracks here that you can hear.</p>} /></main>;
}

const GroupCard = ({ g }: { g: Group }) => <Link href={`/groups/${g.slug}`} className="card stack" style={{ gap: 4 }}><div className="row"><Badge text={g.name} color={g.name.length} size={40} /><div><h3>{g.name}</h3><span className="small mute">{g.kind === "band" ? "Band" : "Community"}{g.members !== undefined && ` · ${count(g.members, "member")}`}{g.joined ? " · Joined" : ""}</span></div></div>{g.about && <p className="small">{g.about}</p>}</Link>;
export function Groups() {
  const { data, error } = useLoad<Group[]>("/groups");
  const [open, setOpen] = useState(false);
  const [, go] = useLocation();
  return <main className="page wide"><header className="row" style={{ marginBottom: 20 }}><h1 className="grow">Groups</h1><button className="btn solid" onClick={() => signedIn() && setOpen(true)}>Start a group</button></header>
    {error && <p>{error}</p>}
    {data && (data.length ? <div className="cards">{data.map((g) => <GroupCard key={g.id} g={g} />)}</div> : <Empty title="No groups yet"><button className="btn" onClick={() => signedIn() && setOpen(true)}>Start the first one</button></Empty>)}
    {open && <Modal title="Start a group" onClose={() => setOpen(false)}><form className="stack" onSubmit={(e) => { e.preventDefault(); const f = new FormData(e.currentTarget); void attempt(async () => { const r = await api<{ slug: string }>("/groups", { json: Object.fromEntries(f) }); go(`/groups/${r.slug}`); }); }}>
      <label className="field">Name<input name="name" type="text" required minLength={3} maxLength={50} /></label><label className="field">Type<select name="kind"><option value="community">Community: anyone can join</option><option value="band">Band: you invite members</option></select></label>
      <label className="field">About<textarea name="about" maxLength={500} /></label><button className="btn solid">Create</button></form></Modal>}</main>;
}
export function GroupPage({ slug }: { slug: string }) {
  const { data, error, load, more } = usePaged<Page & { group: Group; members: Person[] }>(`/groups/${encodeURIComponent(slug)}`);
  const me = useApp((s) => s.me);
  const [, go] = useLocation();
  if (!data) return <Missing text={error} />;
  const { group: g, members } = data, owner = me?.id === g.owner_id;
  const leave = (id: string, end = false) => void attempt(async () => { await api(`/groups/${slug}/members/${id}`, { method: "DELETE" }); end ? go("/groups") : await load(); });
  return <main className="page wide"><header className="stack" style={{ marginBottom: 24 }}><h1>{g.name}</h1><p className="mute">{g.kind === "band" ? "Band" : "Community"} · {count(members.length, "member")}</p>{g.about && <p className="prose">{g.about}</p>}
    <div className="row">{owner ? <button className="btn" onClick={() => confirm(`Delete ${g.name}? Tracks stay on their owners' profiles.`) && leave(me!.id, true)}>Delete group</button> : g.joined ? <button className="btn" onClick={() => leave(me!.id)}>Leave</button> : g.kind === "community" && <button className="btn solid" onClick={() => signedIn() && void attempt(async () => { await api(`/groups/${slug}/members`, { json: {} }); await load(); })}>Join</button>}</div></header>
    <Posts posts={data.posts} onGone={load} more={more} empty={<Empty title="No tracks here yet">{g.joined && <Link className="btn" href="/library">Post a track</Link>}</Empty>} />
    <section className="stack" style={{ marginTop: 30 }}><h2>Members</h2>
      {owner && <form className="row" onSubmit={(e) => { e.preventDefault(); const f = e.currentTarget; void attempt(async () => { const result = await api<{ status: string }>(`/groups/${slug}/members`, { json: { username: new FormData(f).get("u") } }); f.reset(); await load(); toast(result.status === "member" ? "Already a member" : "Added."); }); }}><input name="u" type="text" aria-label="Username" placeholder="Add someone by username" required /><button className="btn solid">Add</button></form>}
      <div className="cards">{members.map((m) => <PersonRow key={m.id} p={m}>{owner && m.id !== me!.id && <button className="btn sm" onClick={() => leave(m.id)}>Remove</button>}</PersonRow>)}</div></section></main>;
}
