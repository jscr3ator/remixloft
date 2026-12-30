import { uniqueTrackName } from "./names.ts";
import { unzip } from "fflate";
import { importAudio } from "../audio/files.ts";
import { type Project, MAX_TRACKS, assetsOf, mapAssets, newTrack, uid } from "../audio/model.ts";
import { toast } from "../lib/app.ts";
import { db } from "../lib/db.ts";
import { notesToRegion, parseMidi } from "../lib/midi.ts";
import { audioRegion, edit, setMeta, useStudio } from "./store.ts";

const AUDIO = /\.(wav|mp3|m4a|aac|ogg|opus|flac|aiff?|webm)$/i;
const MIDI = /\.midi?$/i;
const MAX_ZIP = 1.5e9;

const openZip = (f: File) => new Promise<File[]>((ok, no) => {
  void f.arrayBuffer().then((b) => {
    let total = 0;
    unzip(new Uint8Array(b), {
      // Sizes are checked before unpacking, so a hostile zip can't exhaust memory.
      filter: (e) => { total += e.originalSize; return total < MAX_ZIP && !/__MACOSX|\/\./.test(e.name) && (AUDIO.test(e.name) || MIDI.test(e.name) || e.name === "project.json"); },
    }, (err, files) => (err ? no(new Error("That zip couldn't be opened.")) : ok(Object.entries(files).map(([n, d]) => new File([d as Uint8Array<ArrayBuffer>], n.split("/").pop()!)))));
  }, no);
});

/** Opens archives and selects files once, before a new studio is opened. */
export async function prepareFiles(input: File[]) {
  const files: File[] = [];
  for (const f of input) files.push(...(/\.(zip|stem)$/i.test(f.name) ? await openZip(f) : [f]));
  const good = files.filter((f) => AUDIO.test(f.name) || MIDI.test(f.name) || f.type.startsWith("audio/"));
  if (!good.length) throw new Error(input.some((f) => /\.(zip|stem)$/i.test(f.name)) ? "No audio or MIDI files found in there." : "That file isn't audio, MIDI or a supported archive.");
  return good;
}

/** Puts each audio or MIDI file on its own track. */
export async function importFiles(input: File[], prepared = false) {
  const busy = (t: string | null) => useStudio.setState({ busy: t });
  try {
    busy("Reading files…");
    const good = prepared ? input : await prepareFiles(input);
    const p = useStudio.getState().project!;
    let order = Math.max(-1, ...p.tracks.map((t) => t.order)) + 1;
    const tracks: Project["tracks"] = [], regions: Project["regions"] = [], failed: string[] = [];
    let bpm: number | null = null;
    for (const [i, f] of good.entries()) {
      busy(`Importing ${i + 1} of ${good.length}…`);
      const name = f.name.replace(/\.\w+$/, "").slice(0, 40);
      try {
        if (MIDI.test(f.name)) {
          const m = parseMidi(await f.arrayBuffer());
          bpm ??= m.bpm;
          for (const part of m.tracks) {
            const t = newTrack(part.drums ? "drums" : "instrument", order++, uniqueTrackName(part.name.slice(0, 40), [...p.tracks, ...tracks]), part.drums ? "rec-kit" : "rec-grand");
            tracks.push(t);
            regions.push(notesToRegion(t.id, t.name, part.notes, p.meta.beats, uid()));
          }
        } else {
          const { id, buffer } = await importAudio(f, f.name);
          const t = newTrack("audio", order++, uniqueTrackName(name, [...p.tracks, ...tracks]));
          tracks.push(t);
          regions.push(audioRegion(t.id, id, name, 0, buffer.duration));
        }
      } catch { failed.push(f.name); }
    }
    const room = MAX_TRACKS - p.tracks.length;
    const keep = tracks.slice(0, room), ids = new Set(keep.map((t) => t.id));
    if (keep.length) edit((q) => ({ tracks: [...q.tracks, ...keep], regions: [...q.regions, ...regions.filter((r) => ids.has(r.track))] }));
    if (bpm && !p.tracks.length) setMeta({ bpm: Math.round(bpm * 100) / 100 });
    if (keep[0]) useStudio.setState({ track: keep[0].id });
    if (tracks.length > room) toast(`Only the first ${room} tracks fit. Projects hold up to ${MAX_TRACKS}.`, true);
    else if (failed.length) toast(`Couldn't open ${failed.join(", ")}.`, true);
    else toast(`Added ${keep.length} ${keep.length === 1 ? "track" : "tracks"}.`);
  } finally { busy(null); }
}

/** Opens a project file exported from here, as a new project. */
export async function importProjectFile(f: File): Promise<Project> {
  const files = await openZip(f);
  const json = files.find((x) => x.name === "project.json");
  if (!json) throw new Error("That isn't a Remixloft project file.");
  let p = JSON.parse(await json.text()) as Project;
  if (!p?.meta || !Array.isArray(p.tracks) || !Array.isArray(p.regions)) throw new Error("That project file is damaged.");
  const map = new Map<string, string>();
  for (const a of assetsOf(p)) {
    const x = files.find((q) => q.name.replace(/\.\w+$/, "") === a);
    if (x) map.set(a, (await importAudio(x, x.name)).id);
  }
  p = mapAssets({ ...p, id: uid(), cloudId: undefined, updatedAt: Date.now() }, (a) => map.get(a) ?? a);
  await (await db).put("projects", p);
  return p;
}
