import { type MidiRegion, type Note, type Project, type Track } from "../audio/model.ts";

const PPQ = 480;
/** General MIDI drum notes for our 16 pads, in pad order. */
const GM = [36, 38, 39, 37, 42, 46, 45, 47, 50, 49, 51, 70, 56, 63, 40, 35];

const varint = (n: number) => { const b = [n & 127]; while ((n >>= 7)) b.unshift((n & 127) | 128); return b; };
const be = (n: number, bytes: number) => Array.from({ length: bytes }, (_, i) => (n >> (8 * (bytes - 1 - i))) & 255);
const chunk = (id: string, data: number[]) => [...[...id].map((c) => c.charCodeAt(0)), ...be(data.length, 4), ...data];
const text = (type: number, s: string) => { const b = [...new TextEncoder().encode(s)]; return [0, 0xff, type, ...varint(b.length), ...b]; };

export function toMidi(p: Pick<Project, "meta" | "regions">, tracks: Track[]): Uint8Array<ArrayBuffer> {
  const out = [chunk("MTrk", [0, 0xff, 0x51, 3, ...be(Math.round(60_000_000 / p.meta.bpm), 3), 0, 0xff, 0x58, 4, p.meta.beats, 2, 24, 8, 0, 0xff, 0x2f, 0])];
  tracks.forEach((t, i) => {
    const ch = t.kind === "drums" ? 9 : [0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 11, 12, 13, 14, 15][i % 15];
    const ev: { at: number; on: boolean; b: number[] }[] = [];
    for (const r of p.regions) if (r.type === "midi" && r.track === t.id) for (const n of r.notes) {
      if (n.s >= r.length) continue;
      const note = t.kind === "drums" ? GM[n.p % 16] : n.p;
      const s = Math.round((r.start + n.s) * PPQ);
      const e = Math.max(s + 1, Math.round((r.start + Math.min(r.length, n.s + n.l)) * PPQ));
      ev.push({ at: s, on: true, b: [0x90 | ch, note, Math.max(1, Math.round(n.v * 127))] }, { at: e, on: false, b: [0x80 | ch, note, 0] });
    }
    ev.sort((a, b) => a.at - b.at || Number(a.on) - Number(b.on));
    let last = 0;
    const data = text(3, t.name);
    for (const e of ev) { data.push(...varint(e.at - last), ...e.b); last = e.at; }
    data.push(0, 0xff, 0x2f, 0);
    out.push(chunk("MTrk", data));
  });
  return new Uint8Array([...chunk("MThd", [...be(1, 2), ...be(out.length, 2), ...be(PPQ, 2)]), ...out.flat()]);
}

export type MidiFile = { bpm: number | null; tracks: { name: string; drums: boolean; notes: Note[] }[] };
export function parseMidi(buf: ArrayBuffer): MidiFile {
  const d = new DataView(buf);
  let o = 0;
  const id = () => { const s = String.fromCharCode(d.getUint8(o), d.getUint8(o + 1), d.getUint8(o + 2), d.getUint8(o + 3)); o += 4; return s; };
  const vlq = () => { let v = 0, b; do { b = d.getUint8(o++); v = (v << 7) | (b & 127); } while (b & 128); return v; };
  if (id() !== "MThd") throw new Error("That isn't a MIDI file.");
  const head = d.getUint32(o); o += 4;
  const count = d.getUint16(o + 2), div = d.getUint16(o + 4);
  if (div & 0x8000) throw new Error("This MIDI file uses film timecode, which isn't supported.");
  o += head;
  let bpm: number | null = null;
  const tracks: MidiFile["tracks"] = [];
  for (let t = 0; t < count && o + 8 <= buf.byteLength; t++) {
    const kind = id();
    const end = d.getUint32(o) + o + 4; o += 4;
    if (kind !== "MTrk") { o = end; continue; }
    let tick = 0, status = 0, name = "";
    const open = new Map<number, { s: number; v: number }>();
    const parts = new Map<boolean, Note[]>();
    while (o < end) {
      tick += vlq();
      if (d.getUint8(o) & 128) status = d.getUint8(o++);
      if (status === 0xff) {
        const type = d.getUint8(o++), len = vlq();
        if (type === 0x51 && bpm === null) bpm = 60_000_000 / ((d.getUint8(o) << 16) | d.getUint16(o + 1));
        if (type === 3) name = new TextDecoder().decode(new Uint8Array(buf, o, len));
        o += len;
      } else if (status >= 0xf0) o += vlq();
      else {
        const cmd = status & 0xf0, ch = status & 15, a = d.getUint8(o++);
        const b = cmd === 0xc0 || cmd === 0xd0 ? 0 : d.getUint8(o++);
        const k = ch * 128 + a;
        if (cmd === 0x90 || cmd === 0x80) {
          const was = open.get(k);
          if (was) {
            const drums = ch === 9;
            if (!parts.has(drums)) parts.set(drums, []);
            parts.get(drums)!.push({ p: drums ? Math.max(0, GM.indexOf(a)) : a, s: was.s / div, l: Math.max(0.05, (tick - was.s) / div), v: was.v });
            open.delete(k);
          }
          if (cmd === 0x90 && b) open.set(k, { s: tick, v: b / 127 });
        }
      }
    }
    o = end;
    for (const [drums, notes] of parts) tracks.push({ name: name || (drums ? "Drums" : `Track ${tracks.length + 1}`), drums, notes });
  }
  return { bpm, tracks };
}

export const notesToRegion = (track: string, name: string, notes: Note[], beats: number, id: string): MidiRegion => ({
  id, track, name, type: "midi", start: 0, notes, length: Math.max(beats, Math.ceil(Math.max(0, ...notes.map((n) => n.s + n.l)) / beats) * beats),
});
