// Turns downloaded free recordings into the built-in instruments: node scripts/build-sounds.mjs <folder with the recordings>
// It downloads nothing. scripts/sound-picks.json says which file is which note. Pitch is measured, never taken on trust.
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { basename, resolve, sep } from "node:path";
import { availableParallelism } from "node:os";

const run = promisify(execFile), RATE = 44100, src = resolve(process.argv[2] ?? ""), dry = process.argv.includes("--check");
const { instruments } = JSON.parse(await readFile("scripts/sound-picks.json", "utf8"));
const WIDE = new Set(["rec-grand", "rec-upright", "rec-strings"]);
/** Peak level of each drum, so the kit sits together like a mixed one. */
const PEAKS = [-1, -1.5, -3, -5, -6, -4, -3, -3, -3, -1, -4, -10, -8, -7, -9, -1];
const db = (x) => 20 * Math.log10(x || 1e-9), amp = (d) => 10 ** (d / 20);

async function decode(path) {
  const { stdout: b } = await run("ffmpeg", ["-nostdin", "-v", "error", "-protocol_whitelist", "file", "-i", path, "-vn", "-ac", "2", "-ar", String(RATE), "-f", "f32le", "-"], { encoding: "buffer", maxBuffer: 1 << 28, timeout: 60000 });
  const n = b.length >> 3, L = new Float32Array(n), R = new Float32Array(n);
  for (let i = 0; i < n; i++) { L[i] = b.readFloatLE(i * 8); R[i] = b.readFloatLE(i * 8 + 4); }
  return [L, R];
}
/** How alike a stretch of sound is to itself `lag` samples later, from -1 to 1. */
function alike(x, at, len, lag) {
  let c = 0, a = 1e-12, b = 1e-12;
  for (let i = at; i < at + len; i++) { const p = x[i], q = x[i + lag]; c += p * q; a += p * p; b += q * q; }
  return c / Math.sqrt(a * b);
}
/** The note a recording really plays, as a MIDI number with cents after the point. */
function pitchOf(x, from, guess) {
  const len = Math.min(6000, Math.floor(x.length / 4)), at = Math.min(from + Math.round(RATE * 0.25), x.length - len * 2 - 10);
  if (at < 0) return null;
  const lo = Math.max(4, Math.floor(RATE / (440 * 2 ** ((guess + 26 - 69) / 12)))), hi = Math.min(len, Math.ceil(RATE / (440 * 2 ** ((guess - 14 - 69) / 12)))), s = [];
  for (let l = lo; l <= hi; l++) s[l] = alike(x, at, len, l);
  let top = 0; for (let l = lo + 1; l < hi; l++) if (s[l] > s[l - 1] && s[l] >= s[l + 1]) top = Math.max(top, s[l]);
  if (top < 0.6) return null;
  let lag = 0; for (let l = lo + 1; l < hi && !lag; l++) if (s[l] > s[l - 1] && s[l] >= s[l + 1] && s[l] > top * 0.93) lag = l;
  // Measuring across several cycles gives the cents.
  let exact = lag;
  for (const m of [1, 2, 4, 8, 16]) {
    const mid = Math.round(exact * m), w = Math.max(2, Math.ceil(m * 0.6)); if (mid + w > len) break;
    let best = mid, v = -1; for (let l = mid - w; l <= mid + w; l++) { const c = alike(x, at, len, l); if (c > v) { v = c; best = l; } }
    const a = alike(x, at, len, best - 1), c = alike(x, at, len, best + 1); exact = (best + (a - c) / (2 * (a - 2 * v + c) || 1)) / m;
  }
  return 69 + 12 * Math.log2(RATE / exact / 440);
}
const loudest = (x, win) => { let s = 0, top = 0; for (let i = 0; i < x.length; i++) { s += x[i] * x[i]; if (i >= win) s -= x[i - win] ** 2; top = Math.max(top, s); } return Math.sqrt(top / win); };

/** Evens out swells in a held note, so a loop doesn't pulse. The first half second keeps its shape. */
function steady(chs, mono) {
  const hop = 2205, win = 6615, n = Math.max(1, Math.floor((mono.length - win) / hop)), env = Float32Array.from({ length: n }, (_, i) => { let t = 0; for (let k = i * hop; k < i * hop + win; k++) t += mono[k] * mono[k]; return Math.sqrt(t / win); });
  const aim = [...env.slice(10, 90)].sort((a, b) => a - b)[Math.min(80, Math.max(0, n - 10)) >> 1] ?? env[0], g = env.map((v, i) => (aim / (v || aim)) ** (0.85 * Math.min(1, i / 10)));
  for (let i = 0; i < n; i++) g[i] = Math.max(0.4, Math.min(2.5, g[i]));
  const at = (k) => { const t = Math.max(0, Math.min(n - 1.001, (k - win / 2) / hop)), i = Math.floor(t); return g[i] + ((g[i + 1] ?? g[i]) - g[i]) * (t - i); };
  for (const x of [...chs, mono]) for (let k = 0; k < x.length; k++) x[k] *= at(k);
}
/** Finds a stretch that repeats without a seam, and blends its end into what comes before its start. */
function loop(chs, mono, pitch) {
  const period = RATE / (440 * 2 ** ((pitch - 69) / 12)), n = mono.length, fade = Math.round(RATE * 0.12);
  let end = n; const ref = loudest(mono.subarray(0, Math.min(n, RATE * 2)), 4410);
  while (end > RATE && loudest(mono.subarray(end - 4410, end), 4400) < ref * 0.35) end -= 2205;
  end -= Math.round(RATE * 0.1); const last = Math.min(end, Math.round(RATE * 4.2)), first = Math.round(Math.min(RATE * 0.7, last * 0.3));
  let best = { v: -2 };
  for (let start = first + fade; start < last - RATE * 0.5; start += Math.round(RATE * 0.05)) for (let stop = last; stop > start + RATE * 0.5; stop -= Math.round(RATE * 0.06)) {
    const len = Math.round(Math.round((stop - start) / period) * period), tight = [-2, -1, 0, 1, 2].map((d) => [alike(mono, start - fade, Math.min(fade, 2500), len + d), len + d]).sort((a, b) => b[0] - a[0])[0];
    const level = Math.abs(db(loudest(mono.subarray(start - 3000, start + 3000), 5000)) - db(loudest(mono.subarray(start + len - 3000, start + len + 3000), 5000)));
    const v = tight[0] - level * 0.03 + Math.min(0.06, ((stop - start) / RATE) * 0.025); if (v > best.v) best = { v, start, len: tight[1], c: tight[0] };
  }
  const { start, len } = best, stop = start + len, mix = best.c > 0.7 ? (t) => [1 - t, t] : (t) => [Math.cos((t * Math.PI) / 2), Math.sin((t * Math.PI) / 2)];
  const out = chs.map((x) => { const y = x.slice(0, stop + 64); for (let i = 0; i < fade; i++) { const [a, b] = mix((i + 1) / fade); y[stop - fade + i] = x[stop - fade + i] * a + x[start - fade + i] * b; } for (let i = 0; i < 64; i++) y[stop + i] = y[start + i]; return y; });
  return { chs: out, from: start / RATE, to: stop / RATE, like: best.c };
}

async function open(f, s) {
  const path = resolve(src, basename(f.repo), f.path);
  if (!path.startsWith(src + sep) || (await stat(path)).size !== f.bytes) throw new Error(`Unexpected file: ${f.path}`);
  const chs = await decode(path), mono = chs[0].map((v, k) => (v + chs[1][k]) / 2), peak = mono.reduce((m, v) => Math.max(m, Math.abs(v)), 0);
  let on = 0; while (on < mono.length && Math.abs(mono[on]) < peak * (s.loop ? 0.08 : 0.012)) on++;
  on = Math.max(0, on - Math.round(RATE * 0.002));
  return { chs: chs.map((x) => x.slice(on)), mono: mono.slice(on), peak };
}
const middle = (v) => v.sort((a, b) => a - b)[v.length >> 1] ?? 0;
/** Libraries disagree on which octave a note name means, and one odd reading shouldn't move a single key, so the whole instrument votes. */
const octaveOf = (s) => (s.octave ??= Math.round(middle(s.files.filter((f) => f.off !== null).map((f) => f.off)) / 12) * 12);
const rest = (f) => { const r = f.off === null ? 9 : f.off - Math.round(f.off / 12) * 12; return Math.abs(r) < 0.45 ? r : null; };
const centsOf = (s, f) => rest(f) ?? s.files.map((x) => (x.root === f.root ? rest(x) : null)).find((x) => x !== null) ?? 0;

const manifest = [], jobs = [];
for (const s of instruments) {
  const out = { id: s.id, name: s.name, group: s.group, gain: s.kit ? 1.15 : s.id === "rec-808" ? 2.6 : 1.7, release: s.release, ...(s.kit ? { kit: true } : {}), zones: [] };
  manifest.push(out); s.files.forEach((f, i) => jobs.push({ s, f, i, out }));
}
let total = 0; const notes = [];
await rm("public/sounds", { recursive: true, force: true });
async function build({ s, f, i, out }) {
  let { chs, mono, peak } = await open(f, s);
  let root = f.root, loops = null, off = null;
  if (!s.kit) {
    off = f.off; root = f.root + octaveOf(s) + centsOf(s, f); notes.push({ s, f, off });
  }
  if (s.loop) { steady(chs, mono); loops = loop(chs, mono, root); chs = loops.chs; }
  else {
    // Low notes ring longer. What's cut off fades out.
    const most = s.kit ? ([5, 9, 10].includes(f.pad ?? f.root) ? 3 : 1.2) : 2.2 + 5 * Math.max(0, Math.min(1, (96 - root) / 66)); let n = Math.min(mono.length, Math.round(most * RATE));
    while (n > RATE * 0.1 && loudest(mono.subarray(n - 2205, n), 2200) < peak * 0.0008) n -= 2205;
    const cut = n < mono.length ? Math.round(n * 0.3) : Math.min(n, 441); chs = chs.map((x) => { const y = x.slice(0, n); for (let k = 0; k < cut; k++) y[n - 1 - k] *= (k / cut) ** 1.5; return y; });
  }
  if (!WIDE.has(s.id)) chs = [chs[0].map((v, k) => (v + chs[1][k]) / 2)];
  // Close mics put some piano notes far to one side. This keeps each within 3 dB of the middle, so a melody doesn't jump about.
  if (s.id === "rec-grand") { const lean = db(loudest(chs[0], 22050)) - db(loudest(chs[1], 22050)), fix = lean - Math.max(-3, Math.min(3, lean)); chs = chs.map((x, c) => x.map((v) => v * amp(c ? fix / 2 : -fix / 2))); }
  const top = Math.max(...chs.map((x) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0))), rms = Math.hypot(...chs.map((x) => loudest(x, 6615))) / Math.sqrt(chs.length);
  const g = s.kit ? amp(PEAKS[f.pad ?? f.root]) / top : Math.min(amp(-17) / rms, amp(-0.5) / top);
  const pcm = Buffer.alloc(chs[0].length * chs.length * 4); chs[0].forEach((_, k) => chs.forEach((x, c) => pcm.writeFloatLE(x[k] * g, (k * chs.length + c) * 4)));
  // Loops need exact lengths, which only FLAC keeps in every browser. The rest go smaller as AAC.
  const flac = !!loops || s.kit, ext = flac ? "flac" : "m4a", dir = `public/sounds/${s.id}`; await mkdir(dir, { recursive: true });
  const args = ["-nostdin", "-v", "error", "-f", "f32le", "-ar", String(RATE), "-ac", String(chs.length), "-i", "pipe:0", "-map_metadata", "-1", "-fflags", "+bitexact", ...(flac ? ["-c:a", "flac", "-sample_fmt", "s16", "-compression_level", "12"] : ["-c:a", "aac", "-b:a", chs.length > 1 ? "128k" : "96k", "-movflags", "+faststart"]), "-y", `${dir}/${i}.${ext}`];
  await new Promise((ok, no) => { const p = execFile("ffmpeg", args, (e) => (e ? no(e) : ok())); p.stdin.on("error", () => {}); p.stdin.end(pcm); });
  // Named after its contents, so browsers can keep a copy without ever mixing up two versions.
  const made = await readFile(`${dir}/${i}.${ext}`), file = `${i}-${createHash("sha256").update(made).digest("hex").slice(0, 8)}.${ext}`; await rename(`${dir}/${i}.${ext}`, `${dir}/${file}`);
  const size = made.length; total += size; out.size = (out.size ?? 0) + size;
  const two = s.files.some((x) => x.velocity === 2), pad = f.pad ?? f.root;
  const zone = { root: s.kit ? pad : +root.toFixed(2), low: s.kit ? pad : f.keys?.[0] ?? 0, high: s.kit ? pad : f.keys?.[1] ?? 127, velocityLow: f.range?.[0] ?? (f.velocity === 2 ? 80 : 0), velocityHigh: f.range?.[1] ?? (f.velocity === 2 || !two ? 127 : 79), file, ...(s.kit ? { pad } : {}), ...(loops ? { loop: [+loops.from.toFixed(5), +loops.to.toFixed(5)] } : {}) };
  out.zones[i] = zone; const note = notes.find((x) => x.f === f); if (note) { note.z = zone; note.like = loops?.like; note.sec = chs[0].length / RATE; }
}
const each = async (list, fn) => { const q = [...list]; await Promise.all(Array.from({ length: Math.min(8, availableParallelism()) }, async () => { for (let j; (j = q.shift()); ) await fn(j); })); };
await each(jobs.filter((j) => !j.s.kit), async ({ s, f }) => { const p = pitchOf((await open(f, s)).mono, 0, f.root); f.off = p === null ? null : p - f.root; });
await each(jobs, build);
for (const s of instruments) {
  const m = notes.filter((x) => x.s === s); if (!m.length) { console.log(s.name, (manifest.find((x) => x.id === s.id).size / 1e6).toFixed(2), "MB"); continue; }
  console.log(`${s.name}: ${(manifest.find((x) => x.id === s.id).size / 1e6).toFixed(2)} MB, off by`, m.map((x) => (x.off === null ? `?${x.f.root}` : x.off.toFixed(2))).join(" "), s.loop ? "| loop match " + m.map((x) => x.like.toFixed(2)).join(" ") : "");
}
for (const m of manifest) delete m.size;
if (total > 40e6) console.warn("Over 40 MB");
if (!dry) await writeFile("src/audio/sounds.json", JSON.stringify(manifest) + "\n");
console.log("total", (total / 1e6).toFixed(1), "MB");
