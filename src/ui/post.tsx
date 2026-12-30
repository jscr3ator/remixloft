import { Heart, MessageCircle, MoreHorizontal, Share2, Shuffle } from "lucide-react";
import { type FormEvent, type ReactNode, useCallback, useEffect, useState } from "react";
import { Link, useLocation } from "wouter";
import { uploadBlob } from "../audio/files.ts";
import { api } from "../lib/api.ts";
import { attempt, signedIn, toast, useApp } from "../lib/app.ts";
import { GENRES, ago, clock } from "../lib/format.ts";
import { shrinkImage } from "../lib/image.ts";
import type { Page, Post } from "../lib/types.ts";
import { Avatar, Art, Empty, Menu, Modal } from "./kit.tsx";
import { PlayButton, Wave, stopPlayer, usePlayer } from "./player.tsx";
import { useTint } from "./tint.ts";

export function Actions({ post, onGone, onSaved }: { post: Post; onGone?: () => void; onSaved?: () => void }) {
  const me = useApp((s) => s.me);
  const [, go] = useLocation();
  const [like, setLike] = useState({ on: !!post.liked, n: post.likes });
  const [report, setReport] = useState(false);
  const [edit, setEdit] = useState(false);
  useEffect(() => setLike({ on: !!post.liked, n: post.likes }), [post]);
  const toggle = () => {
    if (!signedIn()) return;
    const was = like;
    setLike({ on: !was.on, n: was.n + (was.on ? -1 : 1) });
    api<{ liked: boolean; likes: number }>(`/posts/${post.id}/like`, { method: "POST" }).then((r) => setLike({ on: r.liked, n: r.likes }), (e: Error) => { setLike(was); toast(e.message, true); });
  };
  const link = `${location.origin}/track/${post.id}`;
  const share = () => (navigator.share ? navigator.share({ title: post.title, url: link }).catch(() => {}) : navigator.clipboard.writeText(link).then(() => toast("Link copied.")));
  return (
    <div className="acts">
      <button className={`like${like.on ? " liked" : ""}`} aria-pressed={like.on} aria-label={like.on ? "Unlike" : "Like"} onClick={toggle}><Heart size={18} fill={like.on ? "currentColor" : "none"} />{like.n || ""}</button>
      <Link className="talk" href={`/track/${post.id}`} aria-label={`${post.comments} comments`} title="Comments"><MessageCircle size={18} />{post.comments || ""}</Link>
      {!!post.forkable && <button className="remix" aria-label="Remix" title="Remix" onClick={() => signedIn() && go(`/studio/remix/${post.id}`)}><Shuffle size={17} /><span>Remix{post.forks ? ` · ${post.forks}` : ""}</span></button>}
      <button className="share" onClick={() => void share()} aria-label="Share" title="Share"><Share2 size={17} /></button>
      <span className="grow" />
      <Menu label="More" trigger={<MoreHorizontal size={18} />} className="icon sm" place="up">
        {!!post.forkable && <button className="tight" onClick={() => signedIn() && go(`/studio/remix/${post.id}`)}>Remix</button>}
        <button className="tight" onClick={() => void share()}>Share</button>
        <Link href={`/@${post.username}`}>Go to {post.display_name}</Link>
        {me?.id === post.user_id && <button onClick={() => setEdit(true)}>Edit</button>}
        {me?.id !== post.user_id && <button onClick={() => signedIn() && setReport(true)}>Report</button>}
        {(me?.id === post.user_id || me?.admin) && <button className="bad" onClick={() => { if (confirm(`Delete "${post.title}"? This can't be undone.`)) void attempt(async () => { await api(`/posts/${post.id}`, { method: "DELETE" }); if (usePlayer.getState().post?.id === post.id) stopPlayer(); toast("Deleted."); onGone?.(); }); }}>Delete track</button>}
      </Menu>
      {report && <ReportDialog kind="post" id={post.id} close={() => setReport(false)} />}
      {edit && <EditDialog post={post} close={() => setEdit(false)} onSaved={onSaved} />}
    </div>
  );
}

function EditDialog({ post, close, onSaved }: { post: Post; close: () => void; onSaved?: () => void }) {
  const [busy, setBusy] = useState(false);
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    void attempt(async () => {
      const img = f.get("cover") as File;
      const cover_id = img?.size ? await uploadBlob(await shrinkImage(img, 800)) : undefined;
      await api(`/posts/${post.id}`, { method: "PATCH", json: { title: f.get("title"), body: f.get("body"), genre: f.get("genre"), cover_id, visibility: f.get("visibility") } });
      toast("Saved.");
      close();
      onSaved?.();
    }).finally(() => setBusy(false));
  };
  return <Modal title="Edit track" onClose={close}><form className="stack" onSubmit={submit}>
    <label className="field">Title<input name="title" type="text" required maxLength={100} defaultValue={post.title} /></label>
    <label className="field">Description or lyrics<textarea name="body" maxLength={4000} defaultValue={post.body} /></label>
    <label className="field">Genre<select name="genre" defaultValue={post.genre}><option value="">None</option>{post.genre && !GENRES.includes(post.genre) && <option>{post.genre}</option>}{GENRES.map((g) => <option key={g}>{g}</option>)}</select></label>
    <label className="field">Who can hear it<select name="visibility" defaultValue={post.visibility}><option value="public">Everyone</option><option value="unlisted">Anyone with the link</option><option value="private">Only me</option></select></label>
    <label className="field">Cover image<input name="cover" type="file" accept="image/*" /></label>
    <button className="btn solid" disabled={busy}>{busy ? "Saving…" : "Save"}</button>
  </form></Modal>;
}

export function ReportDialog({ kind, id, close }: { kind: "post" | "user" | "comment"; id: string; close: () => void }) {
  const send = (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget); void attempt(async () => { await api("/reports", { json: { kind, target_id: id, reason: f.get("reason"), detail: f.get("detail") } }); toast("Report sent. Thank you."); close(); }); };
  return <Modal title="Report" onClose={close}><form className="stack" onSubmit={send}>
    <label className="field">What's wrong?<select name="reason"><option value="copyright">It uses music without permission</option><option value="abuse">Abuse or harassment</option><option value="spam">Spam</option><option value="other">Something else</option></select></label>
    <label className="field">Details<textarea name="detail" maxLength={2000} /></label><button className="btn solid">Send report</button></form></Modal>;
}

export const Facts = ({ post }: { post: Post }) => <>{[post.genre, post.bpm && `${Math.round(post.bpm)} BPM`, post.song_key].filter(Boolean).join(" · ")}</>;
export const RemixOf = ({ post }: { post: Post }) => { const [parent, by] = post.parent?.split("\u001f") ?? []; return parent ? <p className="small mute cut">Remix of <Link href={`/track/${post.parent_id}`}><u>{parent}</u></Link> by {by}</p> : null; };

function PostRow({ post, queue, onGone }: { post: Post; queue: Post[]; onGone: () => void }) {
  const on = usePlayer((s) => s.post?.id === post.id);
  const [parent] = post.parent?.split("\u001f") ?? [];
  return (
    <article className={`post${on ? " on" : ""}`} style={useTint(post)}>
      <div className="cover"><Link href={`/track/${post.id}`} tabIndex={-1} aria-hidden><Art post={post} /></Link><PlayButton post={post} queue={queue} size={34} /></div>
      <div>
        <h3 className="cut"><Link href={`/track/${post.id}`}>{post.title}</Link></h3>
        <p className="small mute cut" title={ago(post.created_at)}><Link href={`/@${post.username}`}>{post.display_name}</Link>{parent && <> · Remix of <Link href={`/track/${post.parent_id}`}>{parent}</Link></>}{post.group_slug && <> · <Link href={`/groups/${post.group_slug}`}>{post.group_name}</Link></>}{post.visibility !== "public" && ` · ${post.visibility === "private" ? "Only you" : "Link only"}`}</p>
      </div>
      <Wave post={post} queue={queue} height={34} />
      <p className="when small mono">{clock(post.duration)}{!!post.bpm && <span className="mute">{Math.round(post.bpm)} BPM</span>}</p>
      <p className="kind small"><span className="cut">{post.genre}</span><span className="mute">{post.song_key}</span></p>
      <Actions post={post} onGone={onGone} onSaved={onGone} />
    </article>
  );
}

const Cover = ({ p }: { p: Post }) => <Link href={`/track/${p.id}`} tabIndex={-1} aria-hidden><Art post={p} /></Link>;
/** The top of the chart: the first song large, the next five by number. */
export function Lead({ posts }: { posts: Post[] | null }) {
  if (!posts) return <div className="lead" aria-busy><div className="ghost" /><div className="ghost" /></div>;
  const [p, ...rest] = posts;
  return <div className="lead">
    <article className="first"><Cover p={p} /><div><div><h3><Link href={`/track/${p.id}`}>{p.title}</Link></h3><p style={{ marginTop: 8 }}><Link href={`/@${p.username}`}>{p.display_name}</Link></p><p className="small mute"><Facts post={p} /></p></div><div><PlayButton post={p} queue={posts} size={52} /><Wave post={p} queue={posts} height={56} /></div></div></article>
    {!!rest.length && <ol className="chart" start={2}>{rest.map((r, i) => <li key={r.id}><span className="mute mono">{i + 2}</span><div className="cover"><Cover p={r} /><PlayButton post={r} queue={posts} size={32} /></div><Link href={`/track/${r.id}`}><strong className="cut">{r.title}</strong><span className="small mute cut">{r.display_name}</span></Link><span className="small mute mono">{clock(r.duration)}</span></li>)}</ol>}
  </div>;
}

/** One line per song, for side columns. */
export const Slim = ({ posts }: { posts: Post[] }) => <div className="slim">{posts.map((p) => <div key={p.id}><span className="cover"><Art post={p} /><PlayButton post={p} queue={posts} size={26} /></span><Link href={`/track/${p.id}`} className="grow"><strong className="cut">{p.title}</strong><span className="small mute cut">{p.display_name}</span></Link><span className="small mute mono">{clock(p.duration)}</span></div>)}</div>;

/** A list of tracks that loads more as you ask. `path` must accept `offset`. */
export function Feed({ path, empty }: { path: string; empty: ReactNode }) {
  const [s, setS] = useState<Page | null>(null);
  const [err, setErr] = useState("");
  const load = useCallback((offset = 0) => api<Page>(`${path}${path.includes("?") ? "&" : "?"}offset=${offset}`).then((p) => { setErr(""); setS((old) => (offset && old ? { posts: [...old.posts, ...p.posts.filter((x) => !old.posts.some((y) => y.id === x.id))], next: p.next } : p)); }, (e: Error) => setErr(e.message)), [path]);
  useEffect(() => { setS(null); void load(); }, [load]);
  if (err && !s) return <Empty title="Couldn't load tracks"><p>{err}</p><button className="btn" onClick={() => void load()}>Try again</button></Empty>;
  if (!s) return <div className="feed" aria-busy>{[0, 1, 2, 3].map((i) => <div key={i} className="ghost" />)}</div>;
  return <Posts posts={s.posts} empty={empty} onGone={() => void load()} more={s.next !== null ? () => void load(s.next!) : undefined} />;
}
export function Posts({ posts, empty, onGone, more }: { posts: Post[]; empty?: ReactNode; onGone: () => void; more?: () => void }) {
  if (!posts.length) return <>{empty}</>;
  return <div className="feed">{posts.map((p) => <PostRow key={p.id} post={p} queue={posts} onGone={onGone} />)}{more && <button className="btn more" onClick={more}>Show more</button>}</div>;
}
export const PersonRow = ({ p, children, onOpen }: { p: { username: string; display_name: string; avatar_id: string | null }; children?: ReactNode; onOpen?: () => void }) => (
  <div className="row person"><Link href={`/@${p.username}`} className="row grow" onClick={onOpen}><Avatar user={p} size={44} /><span className="grow"><strong className="cut" style={{ display: "block" }}>{p.display_name}</strong><span className="small mute">{p.username}</span></span></Link>{children}</div>
);
