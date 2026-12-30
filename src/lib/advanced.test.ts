import { describe, expect, it } from "vitest";
import { heard, newProject, newTrack, reaches, safeRoutes, type Note, type Track } from "../audio/model.ts";
import { byScale, CHANGES, dice, euclid, IDEAS, perform, toScale } from "../audio/play.ts";
import { onsets, tighten } from "./dsp.ts";
import { loudnessAll } from "../audio/loudness.ts";

const tr = (id: string, x: Partial<Track> = {}): Track => ({ ...newTrack("audio", 0, id), id, ...x });
const meta = newProject().meta, n = (p: number, s: number, l = 1): Note => ({ p, s, l, v: 0.8 });

describe("routing", () => {
  it("never leaves a loop, whichever way it's closed", () => {
    for (const t of [
      [tr("a", { out: "b" }), tr("b", { out: "a" })], [tr("a", { out: "b" }), tr("b", { sends: { a: 1 } })], [tr("a", { out: "a" })],
      [tr("a", { duck: { from: "b", amount: 1, release: 100 }, out: "b" }), tr("b")], [tr("a", { out: "b" }), tr("b", { out: "c" }), tr("c", { sends: { a: 0.5 } })],
    ]) { const s = safeRoutes(t); for (const x of s) for (const y of [x.out, ...Object.keys(x.sends ?? {})]) if (y) expect(reaches({ tracks: s }, y, x.id)).toBe(false); for (const x of s) if (x.duck) expect(reaches({ tracks: s }, x.id, x.duck.from)).toBe(false); }
  });
  it("drops connections to tracks that are gone", () => expect(safeRoutes([tr("a", { out: "zzz", sends: { q: 1 }, duck: { from: "w", amount: 1, release: 1 } })])[0]).toMatchObject({ out: undefined, sends: undefined, duck: undefined }));
  it("keeps good ones", () => expect(safeRoutes([tr("a", { out: "g", sends: { r: 0.5 } }), tr("g"), tr("r", { duck: { from: "a", amount: 1, release: 9 } })])).toMatchObject([{ out: "g", sends: { r: 0.5 } }, {}, { duck: { from: "a" } }]));
  it("solo follows groups both ways", () => {
    const t = [tr("a", { out: "g" }), tr("b", { out: "g" }), tr("g"), tr("c")];
    const solo = (id: string) => [...heard(t.map((x) => ({ ...x, solo: x.id === id })))].sort().join("");
    expect([solo("a"), solo("g"), solo("c"), solo("")]).toEqual(["ag", "abg", "c", "abcg"]);
  });
});
describe("notes", () => {
  it("scale steps", () => { expect([byScale(60, 2, meta), byScale(60, 7, meta), byScale(60, -1, meta), toScale(61, meta)]).toEqual([64, 72, 59, 60]); expect(byScale(62, -1, { key: 2, scale: "harmonic minor" })).toBe(61); });
  it("arpeggiates only while keys are held", () => { const o = perform([n(60, 0), n(64, 0), n(67, 0)], { arp: 1, arpRate: 0.25 }, meta, "instrument", 4); expect(o.map((x) => x.p)).toEqual([60, 64, 67, 60]); expect(o.at(-1)!.s).toBe(0.75); });
  it("chords, swing and echoes", () => {
    expect(perform([n(62, 0)], { chord: 1 }, meta, "instrument", 4).map((x) => x.p)).toEqual([62, 65, 69]);
    expect(perform([n(0, 0.5)], { swing: 100, swingGrid: 0.5 }, meta, "drums", 4)[0].s).toBe(0.75);
    expect(perform([n(0, 0)], { echo: 3, echoRate: 0.5 }, meta, "drums", 1).length).toBe(2);
  });
  it("leaves the clip alone", () => { const src = [n(60, 0)]; perform(src, { chord: 2, loose: 100, swing: 50 }, meta, "instrument", 4); expect(src).toEqual([n(60, 0)]); });
  it("changes stay sensible", () => {
    const src = [n(60, 0, 1), n(64, 1, 0.5), n(67, 2, 1)], a = { meta, step: 0.25, length: 8 };
    for (const [k, c] of Object.entries(CHANGES)) for (const x of c.f(src, a)) { expect(Number.isFinite(x.s + x.l + x.p + x.v), k).toBe(true); expect(x.s >= 0 && x.l > 0 && x.v > 0 && x.v <= 1, k).toBe(true); }
    expect(CHANGES.reverse.f(CHANGES.reverse.f(src, a), a)).toEqual(src);
    expect(CHANGES.fill.f(src, a).length).toBe(6);
  });
  it("spreads hits", () => { expect(euclid(3, 8).map(Number).join("")).toBe("10010010"); expect(euclid(5, 16).filter(Boolean).length).toBe(5); });
  it("ideas stay in key and in the clip", () => { for (const scale of ["major", "phrygian", "harmonic minor"] as const) for (const i of Object.values(IDEAS)) for (let k = 0; k < 20; k++) { const o = i.f({ meta: { ...meta, scale, key: 3 }, step: 0.25, length: 16 }); expect(o.length).toBeGreaterThan(3); for (const x of o) { expect(toScale(x.p, { key: 3, scale })).toBe(x.p); expect(x.s >= 0 && x.s < 16 && x.p > 20 && x.p < 100).toBe(true); } } });
  it("chance is steady and even", () => { const hits = Array.from({ length: 4000 }, (_, i) => dice(i * 0.25, 38)).filter((x) => x < 0.3).length / 4000; expect(hits).toBeGreaterThan(0.25); expect(hits).toBeLessThan(0.35); });
});
describe("audio", () => {
  const sr = 44100, at = [0.1, 0.53, 1.02, 1.46, 2.04], x = new Float32Array(sr * 2.6);
  for (const t of at) for (let i = 0; i < sr * 0.2; i++) x[Math.round(t * sr) + i] += Math.sin(i * 0.05) * Math.exp(-i / 1500) * 0.8;
  it("finds hits", () => { const o = onsets(x, sr); expect(o.length).toBe(5); o.forEach((v, i) => expect(Math.abs(v / sr - at[i])).toBeLessThan(0.008)); });
  it("tightens them onto the beat", () => { const y = tighten([x], sr, sr / 2); expect(y[0].length).toBe(x.length); const o = onsets(y[0], sr).slice(1); o.forEach((v) => expect(Math.abs(v / sr - Math.round((v / sr) * 2) / 2)).toBeLessThan(0.012)); expect(o.length).toBe(4); });
  it("pulls a late first hit to the start", () => { const late = new Float32Array(sr); for (const t of [0.02, 0.52]) for (let i = 0; i < 3000; i++) late[Math.round(t * sr) + i] += Math.sin(i * 0.1) * Math.exp(-i / 700); const o = onsets(tighten([late], sr, sr / 2)[0], sr); expect(o.length).toBe(2); expect(o[0] / sr).toBeLessThan(0.004); expect(Math.abs(o[1] / sr - 0.5)).toBeLessThan(0.006); });
  it("measures loudness", () => { expect(loudnessAll(Array(50).fill(1))).toBeCloseTo(-0.691, 2); expect(loudnessAll([...Array(50).fill(1), ...Array(50).fill(1e-9)])).toBeCloseTo(-0.691, 0); });
});
