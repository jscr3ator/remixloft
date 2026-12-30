import { ALL_FORMATS, AudioBufferSource, AudioSample, AudioSampleSource, BlobSource, BufferTarget, FlacOutputFormat, Input, Mp3OutputFormat, Output, canEncodeAudio } from "mediabunny";
import { type Asset, db } from "../lib/db.ts";
import { api, sha256 } from "../lib/api.ts";
import { uid } from "./model.ts";
import type { Buffers } from "./graph.ts";

export const RATE = 44100;
/** Decoded audio by asset id, shared by playback, waveforms and export. */
export const buffers: Buffers = new Map();

async function encode(buffer: AudioBuffer, kind: "mp3" | "flac", bitrate = 192_000): Promise<Blob> {
  if (!(await canEncodeAudio(kind))) {
    if (kind === "mp3") (await import("@mediabunny/mp3-encoder")).registerMp3Encoder();
    else (await import("@mediabunny/flac-encoder")).registerFlacEncoder();
  }
  const target = new BufferTarget();
  const output = new Output({ format: kind === "mp3" ? new Mp3OutputFormat() : new FlacOutputFormat(), target });
  const source = new AudioBufferSource(kind === "mp3" ? { codec: "mp3", bitrate } : { codec: "flac" });
  output.addAudioTrack(source);
  await output.start();
  await source.add(buffer);
  source.close();
  await output.finalize();
  return new Blob([target.buffer!], { type: kind === "mp3" ? "audio/mpeg" : "audio/flac" });
}
export const toMp3 = (b: AudioBuffer, bitrate?: number) => encode(b, "mp3", bitrate);
export const toFlac = (b: AudioBuffer) => encode(b, "flac");

/** 16-bit (CD quality) FLAC. About half the size of `toFlac`, which keeps 24 bits for the copy on this device. */
async function toFlac16(b: AudioBuffer): Promise<Blob> {
  if (!(await canEncodeAudio("flac"))) (await import("@mediabunny/flac-encoder")).registerFlacEncoder();
  const target = new BufferTarget();
  const output = new Output({ format: new FlacOutputFormat(), target });
  const source = new AudioSampleSource({ codec: "flac" });
  output.addAudioTrack(source);
  await output.start();
  const ch = b.numberOfChannels, data = channelsOf(b), step = b.sampleRate;
  // Seeded, so the same audio always makes the same file and the server can spot repeats.
  let seed = 1;
  const rand = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  for (let at = 0; at < b.length; at += step) {
    const n = Math.min(step, b.length - at), out = new Int16Array(n * ch);
    // Dither hides rounding in quiet parts. Digital silence stays silent, so it still packs to nothing.
    for (let c = 0; c < ch; c++) for (let i = 0; i < n; i++) { const v = data[c][at + i]; out[i * ch + c] = v ? Math.max(-32768, Math.min(32767, Math.round(v * 32767 + rand() - rand()))) : 0; }
    const s = new AudioSample({ data: out, format: "s16", numberOfChannels: ch, sampleRate: b.sampleRate, timestamp: at / b.sampleRate });
    await source.add(s);
    s.close();
  }
  source.close();
  await output.finalize();
  return new Blob([target.buffer!], { type: "audio/flac" });
}
/** What goes to the cloud: 24-bit FLAC is cut to 16-bit when that's smaller, anything else goes as it is. */
export async function forCloud(blob: Blob): Promise<Blob> {
  if (blob.type !== "audio/flac") return blob;
  const h = new Uint8Array(await blob.slice(0, 22).arrayBuffer());
  const bits = (((h[20] & 1) << 4) | (h[21] >> 4)) + 1;
  if (String.fromCharCode(...h.slice(0, 4)) !== "fLaC" || bits <= 16) return blob;
  const small = await toFlac16(await decode(blob));
  return small.size < blob.size ? small : blob;
}

export function toWav(b: AudioBuffer, bits: 16 | 24 = 24): Blob {
  const ch = b.numberOfChannels, bytes = bits / 8, size = b.length * ch * bytes;
  const buf = new ArrayBuffer(44 + size);
  const v = new DataView(buf);
  const str = (o: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  str(0, "RIFF"); v.setUint32(4, 36 + size, true); str(8, "WAVEfmt "); v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, ch, true);
  v.setUint32(24, b.sampleRate, true); v.setUint32(28, b.sampleRate * ch * bytes, true); v.setUint16(32, ch * bytes, true); v.setUint16(34, bits, true);
  str(36, "data"); v.setUint32(40, size, true);
  const data = Array.from({ length: ch }, (_, c) => b.getChannelData(c));
  const max = 2 ** (bits - 1) - 1;
  let o = 44;
  for (let i = 0; i < b.length; i++) for (let c = 0; c < ch; c++) {
    const s = Math.round(Math.max(-1, Math.min(1, data[c][i])) * max);
    v.setInt16(o, bits === 16 ? s : s & 0xffff, true);
    if (bits === 24) { v.setUint8(o, s & 255); v.setInt16(o + 1, s >> 8, true); }
    o += bytes;
  }
  return new Blob([buf], { type: "audio/wav" });
}

export const makeBuffer = (chs: Float32Array[], sampleRate: number) => {
  // Mono mics arrive as two identical channels. Keeping one halves memory and storage.
  const same = chs.length > 1 && chs[0].every((v, i) => v === chs[1][i]);
  const use = same ? chs.slice(0, 1) : chs;
  const b = new AudioBuffer({ length: Math.max(1, use[0].length), numberOfChannels: use.length, sampleRate });
  use.forEach((c, i) => b.copyToChannel(c as Float32Array<ArrayBuffer>, i));
  return b;
};
export const channelsOf = (b: AudioBuffer) => Array.from({ length: b.numberOfChannels }, (_, i) => b.getChannelData(i));

const decode = async (blob: Blob) => new OfflineAudioContext(2, 1, RATE).decodeAudioData(await blob.arrayBuffer());

export async function saveBuffer(buffer: AudioBuffer, name: string): Promise<string> {
  const id = uid();
  buffers.set(id, buffer);
  await (await db).put("assets", { id, name, blob: await toFlac(buffer), duration: buffer.duration });
  return id;
}

/** The type to store a file as untouched, or null if it should become FLAC. */
async function compactType(file: Blob, name: string): Promise<string | null> {
  if (/\.mp3$/i.test(name) || file.type === "audio/mpeg") return "audio/mpeg";
  if (/\.flac$/i.test(name) || file.type === "audio/flac") return "audio/flac";
  if (!/\.m4a$/i.test(name) && !/^audio\/(mp4|x-m4a)$/.test(file.type)) return null;
  // M4A can also hold Apple Lossless, which only some browsers can play.
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try { return (await input.getPrimaryAudioTrack())?.codec === "aac" ? "audio/mp4" : null; } catch { return null; } finally { input.dispose(); }
}
/** File ending for stored audio, used in project backups. */
export const extOf = (b: Blob) => (b.type === "audio/mpeg" ? "mp3" : b.type === "audio/mp4" ? "m4a" : "flac");

export async function importAudio(file: Blob, name: string): Promise<{ id: string; buffer: AudioBuffer }> {
  let buffer: AudioBuffer;
  try {
    buffer = await decode(file);
  } catch {
    throw new Error(`${name} isn't an audio file this browser can open.`);
  }
  // MP3, AAC and FLAC are already compact; anything else becomes FLAC.
  const mime = await compactType(file, name);
  if (!mime) return { id: await saveBuffer(buffer, name), buffer };
  const id = uid();
  buffers.set(id, buffer);
  await (await db).put("assets", { id, name, blob: new Blob([await file.arrayBuffer()], { type: mime }), duration: buffer.duration });
  return { id, buffer };
}

const loading = new Map<string, Promise<void>>();
/** Makes audio playable, from this device first and the cloud second. */
export function loadAsset(id: string): Promise<void> {
  if (buffers.has(id)) return Promise.resolve();
  let p = loading.get(id);
  if (!p) {
    p = (async () => {
      const d = await db;
      let rec = await d.get("assets", id);
      if (!rec) {
        const res = await fetch(`/api/assets/${id}`);
        if (!res.ok) throw new Error("Some audio in this project couldn't be loaded.");
        const blob = await res.blob();
        rec = { id, name: "audio", blob, duration: 0, cloudId: id };
        await d.put("assets", rec);
      }
      buffers.set(id, await decode(rec.blob));
    })().finally(() => loading.delete(id));
    loading.set(id, p);
  }
  return p;
}

export async function uploadBlob(blob: Blob): Promise<string> {
  const hash = await sha256(await blob.arrayBuffer());
  return (await api<{ id: string }>(`/assets/${hash}`, { method: "PUT", body: blob, headers: { "content-type": blob.type } })).id;
}

/** Uploads local audio and returns its cloud id. The local copy is re-filed under that id. */
export async function uploadAsset(id: string, again = false): Promise<string> {
  const d = await db;
  const rec: Asset | undefined = await d.get("assets", id);
  if (!rec) return id; // Already a cloud asset that was never downloaded here.
  if (rec.cloudId && !again) return rec.cloudId;
  const cloudId = await uploadBlob(await forCloud(rec.blob));
  await d.put("assets", { ...rec, id: cloudId, cloudId });
  if (cloudId !== id) await d.put("assets", { ...rec, cloudId }); // Undo and saved versions may still use the old id. tidyAssets drops it later.
  const buf = buffers.get(id);
  if (buf) buffers.set(cloudId, buf);
  return cloudId;
}
