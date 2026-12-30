import { loadSounds } from "./sampled.ts";
import { Mixer, loadWorklets, schedule } from "./graph.ts";
import { RATE, buffers, loadAsset } from "./files.ts";
import { type Project, assetsOf, projectBeats, secPerBeat } from "./model.ts";

export type RenderOptions = { only?: string; dry?: boolean; raw?: boolean; from?: number; to?: number; tail?: number };

/** Renders on this device, faster than real time, through the same mixer as playback. */
export async function render(p: Project, { only, dry, raw, from = 0, to = projectBeats(p), tail = 2 }: RenderOptions = {}): Promise<AudioBuffer> {
  if (to <= from) throw new Error("There's nothing to export yet. Record or add something first.");
  await Promise.all(assetsOf(p).map(loadAsset));
  const seconds = (to - from) * secPerBeat(p.meta) + tail;
  const ctx = new OfflineAudioContext(2, Math.ceil(seconds * RATE), RATE);
  await Promise.all([loadWorklets(ctx), loadSounds(p)]);
  const mix = new Mixer(ctx);
  const src: Project = only ? { ...p, meta: { ...p.meta, master: raw ? "raw" : "none", volume: 1, fx: undefined }, tracks: dry ? p.tracks.map((t) => ({ ...t, fx: [], volume: 0.845, pan: 0, auto: undefined, out: undefined, sends: undefined, duck: undefined })) : p.tracks } : p;
  mix.update(src, only, from);
  schedule(mix, src, buffers, from, to, 0, true, to);
  return ctx.startRendering();
}
