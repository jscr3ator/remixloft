import { Pause, Play, SkipBack, SkipForward, X } from "lucide-react";
import { type CSSProperties, useEffect, useRef } from "react";
import { Link } from "wouter";
import { create } from "zustand";
import { api } from "../lib/api.ts";
import { toast } from "../lib/app.ts";
import { clock } from "../lib/format.ts";
import type { Post } from "../lib/types.ts";
import { Art } from "./kit.tsx";
import { useTint } from "./tint.ts";

type S = { post: Post | null; queue: Post[]; playing: boolean; time: number };
export const usePlayer = create<S>(() => ({ post: null, queue: [], playing: false, time: 0 }));
const { setState: set, getState: get } = usePlayer;

const audio = new Audio();
let counted = "";
audio.ontimeupdate = () => {
  set({ time: audio.currentTime });
  const { post } = get();
  // A play counts after ten seconds (or half of something shorter), so skipping past doesn't inflate numbers.
  if (post && counted !== post.id && audio.currentTime > Math.min(10, post.duration / 2)) { counted = post.id; void api(`/posts/${post.id}/play`, { method: "POST" }).catch(() => {}); }
};
audio.onplay = () => set({ playing: true });
audio.onpause = () => set({ playing: false });
audio.onended = () => skip(1);
audio.onerror = () => { if (audio.src) toast("That track couldn't be played.", true); };

export function play(post: Post, queue: Post[] = [post], at = 0) {
  if (get().post?.id !== post.id) {
    counted = "";
    audio.src = `/api/assets/${post.audio_id}`;
    set({ post, queue, time: at });
    if ("mediaSession" in navigator) {
      navigator.mediaSession.metadata = new MediaMetadata({ title: post.title, artist: post.display_name, artwork: post.cover_id ? [{ src: `/api/assets/${post.cover_id}` }] : [] });
      navigator.mediaSession.setActionHandler("nexttrack", () => skip(1));
      navigator.mediaSession.setActionHandler("previoustrack", () => skip(-1));
    }
  }
  if (at) audio.currentTime = at;
  void audio.play().catch(() => {});
}
const toggle = (post: Post, queue?: Post[]) => (get().post?.id === post.id && get().playing ? audio.pause() : play(post, queue));
export const pausePlayer = () => audio.pause();
export function stopPlayer() { audio.pause(); audio.removeAttribute("src"); set({ post: null, queue: [], playing: false, time: 0 }); }
function skip(by: number) {
  const { post, queue } = get();
  if (by < 0 && audio.currentTime > 4) { audio.currentTime = 0; return; }
  const next = queue[queue.findIndex((q) => q.id === post?.id) + by];
  if (next) play(next, queue); else if (by > 0) set({ playing: false });
}

/** The track's waveform: colour fills as it plays, and comments sit at their moment. */
export function Wave({ post, queue, marks = [], height = 48 }: { post: Post; queue?: Post[]; marks?: { at: number; label: string }[]; height?: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const tint = (useTint(post) as { "--c": string })["--c"];
  const on = usePlayer((s) => s.post?.id === post.id);
  const time = usePlayer((s) => (s.post?.id === post.id ? s.time : 0));
  useEffect(() => {
    const c = ref.current!;
    const draw = () => {
      const dpr = devicePixelRatio, w = c.clientWidth, h = c.clientHeight;
      c.width = w * dpr; c.height = h * dpr;
      const g = c.getContext("2d")!;
      g.scale(dpr, dpr);
      const n = Math.ceil(w), k = post.peaks.length, done = (time / post.duration) * w, mid = h * 0.54, css = getComputedStyle(c);
      const sorted = [...post.peaks].sort((x, y) => x - y), low = sorted[Math.floor(k * 0.15)] * 0.7, top = sorted.at(-1) || 1;
      const tall = Array.from({ length: n + 1 }, (_, i) => {
        const at = (i / n) * (k - 1), a = Math.floor(at), raw = post.peaks[a] + ((post.peaks[a + 1] ?? post.peaks[a]) - post.peaks[a]) * (at - a);
        return Math.max(1, (0.06 + Math.max(0, (raw - low) / (top - low || 1)) * 0.94) * h);
      });
      const body = new Path2D();
      tall.forEach((v, i) => body.lineTo(i, mid - v * 0.54));
      for (let i = n; i >= 0; i--) body.lineTo(i, mid + tall[i] * 0.46);
      const paint = (x: number, wide: number, fill: string, alpha: number) => { g.save(); g.beginPath(); g.rect(x, 0, wide, h); g.clip(); g.fillStyle = fill; g.globalAlpha = alpha; g.fill(body); g.restore(); };
      if (on) paint(0, done, css.fill, 1);
      paint(on ? done : 0, w, css.color, 0.6);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(c);
    return () => ro.disconnect();
  }, [post, time, on, tint]);
  return (
    <div className="wave" style={{ height, "--c": tint } as CSSProperties} role="slider" tabIndex={0} aria-label={`Position in ${post.title}`} aria-valuemin={0} aria-valuemax={Math.round(post.duration)} aria-valuenow={Math.round(time)} aria-valuetext={clock(time)}
      onClick={(e) => { const b = e.currentTarget.getBoundingClientRect(); play(post, queue, Math.max(0.01, ((e.clientX - b.left) / b.width) * post.duration)); }}
      onKeyDown={(e) => { const d = e.key === "ArrowRight" ? 5 : e.key === "ArrowLeft" ? -5 : 0; if (d) { e.preventDefault(); play(post, queue, Math.max(0.01, Math.min(post.duration - 0.1, time + d))); } }}>
      <canvas ref={ref} />
      {marks.map((m, i) => <i key={i} title={m.label} style={{ left: `${(m.at / post.duration) * 100}%` }} />)}
    </div>
  );
}

export const PlayButton = ({ post, queue, size = 48 }: { post: Post; queue?: Post[]; size?: number }) => {
  const on = usePlayer((s) => s.post?.id === post.id && s.playing);
  return <button className="pb" style={{ width: size, height: size }} aria-label={`${on ? "Pause" : "Play"} ${post.title}`} onClick={() => toggle(post, queue)}>{on ? <Pause size={size * 0.42} fill="currentColor" /> : <Play size={size * 0.42} fill="currentColor" style={{ marginLeft: size * 0.05 }} />}</button>;
};

export function PlayerBar() {
  const { post, playing, time, queue } = usePlayer();
  const tint = useTint(post);
  if (!post) return null;
  return (
    <aside className="player" aria-label="Player" style={{ ...tint, "--v": `${(time / post.duration) * 100}%` } as CSSProperties}>
      <input type="range" aria-label="Position" min={0} max={post.duration} step={0.1} value={time} onChange={(e) => { audio.currentTime = Number(e.target.value); }} />
      <Link href={`/track/${post.id}`} className="thumb" aria-label={`Open ${post.title}`}><Art post={post} /></Link>
      <div className="what"><Link href={`/track/${post.id}`} className="cut">{post.title}</Link><Link href={`/@${post.username}`} className="small cut mute">{post.display_name}</Link></div>
      {queue.length > 1 && <button className="icon skip" aria-label="Previous" onClick={() => skip(-1)}><SkipBack size={18} fill="currentColor" /></button>}
      <button className="pb" style={{ width: 40, height: 40 }} aria-label={playing ? "Pause" : "Play"} onClick={() => toggle(post, queue)}>{playing ? <Pause size={18} fill="currentColor" strokeWidth={0} /> : <Play size={18} fill="currentColor" strokeWidth={0} style={{ marginLeft: 2 }} />}</button>
      {queue.length > 1 && <button className="icon" aria-label="Next" onClick={() => skip(1)}><SkipForward size={18} fill="currentColor" /></button>}
      <div className="grow pwave"><Wave post={post} queue={queue} height={32} /></div>
      <span className="small time">{clock(time)}<span className="mute"> / {clock(post.duration)}</span></span>
      <button className="icon" aria-label="Close player" onClick={stopPlayer}><X size={18} /></button>
    </aside>
  );
}
