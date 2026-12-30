import { type CSSProperties, useEffect, useState } from "react";
import { LINES } from "../audio/model.ts";
import type { Post } from "../lib/types.ts";

const seen = new Map<string, Promise<string | null>>();
/** The strongest colour in a cover, evened out so text and waveforms stay readable on any artwork. */
const pick = (src: string) => {
  let job = seen.get(src);
  if (!job) seen.set(src, job = (async () => {
    const img = new Image();
    img.src = src;
    await img.decode();
    const n = 24, c = document.createElement("canvas");
    c.width = c.height = n;
    const g = c.getContext("2d", { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, n, n);
    const px = g.getImageData(0, 0, n, n).data, bins = Array.from({ length: 24 }, () => ({ w: 0, x: 0, y: 0, s: 0 }));
    let all = 0;
    for (let i = 0; i < px.length; i += 4) {
      const r = px[i] / 255, gr = px[i + 1] / 255, b = px[i + 2] / 255, hi = Math.max(r, gr, b), d = hi - Math.min(r, gr, b);
      if (d < 0.04 || hi < 0.12) continue;
      const h = (((hi === r ? (gr - b) / d : hi === gr ? (b - r) / d + 2 : (r - gr) / d + 4) * 60) + 360) % 360, a = (h * Math.PI) / 180, bin = bins[Math.floor(h / 15) % 24];
      bin.w += d; bin.x += Math.cos(a) * d; bin.y += Math.sin(a) * d; bin.s += (d / hi) * d; all += d;
    }
    const top = bins.reduce((a, b) => (b.w > a.w ? b : a));
    // Black-and-white covers get a quiet grey instead of a colour the artist didn't choose.
    if (all < 12) return "hsl(45 5% 68%)";
    return `hsl(${Math.round(((Math.atan2(top.y, top.x) * 180) / Math.PI + 360) % 360)} ${Math.round(Math.min(85, Math.max(22, (top.s / top.w) * 100)))}% 66%)`;
  })().catch(() => null));
  return job;
};

const own = (p: Pick<Post, "hue">) => LINES[p.hue % LINES.length].hex, WAIT = "hsl(45 5% 60%)";
type Song = Pick<Post, "cover_id" | "hue">;

/** Each song's own colour: from its cover when it has one, from its track colour when it doesn't. */
export function useTints(posts: Song[]): string[] {
  const [found, setFound] = useState<Record<string, string>>({});
  const ids = posts.map((p) => p.cover_id ?? "").join();
  useEffect(() => {
    let live = true;
    for (const p of posts) if (p.cover_id) { const id = p.cover_id; void pick(`/api/assets/${id}`).then((c) => { if (live) setFound((f) => ({ ...f, [id]: c ?? own(p) })); }); }
    return () => { live = false; };
  }, [ids]);
  return posts.map((p) => (p.cover_id ? found[p.cover_id] ?? WAIT : own(p)));
}
export const useTint = (post: Song | null) => ({ "--c": useTints(post ? [post] : [])[0] ?? WAIT }) as CSSProperties;
