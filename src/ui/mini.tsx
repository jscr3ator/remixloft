import type { CSSProperties } from "react";
import { LINES, type Project, projectBeats, regionBeats } from "../audio/model.ts";

/** The arrangement in miniature. */
export const Mini = ({ p }: { p: Project }) => {
  const len = Math.max(8, projectBeats(p)), h = 100 / Math.max(6, Math.min(7, p.tracks.length));
  return <span className="mini" aria-hidden>{p.tracks.slice(0, 7).flatMap((t, i) => p.regions.filter((r) => r.track === t.id).map((r) => <i key={r.id} style={{ "--c": LINES[t.color].hex, left: `${(r.start / len) * 100}%`, width: `${(regionBeats(r, p.meta) / len) * 100}%`, top: `${i * h}%`, height: `${h}%` } as CSSProperties} />))}</span>;
};
