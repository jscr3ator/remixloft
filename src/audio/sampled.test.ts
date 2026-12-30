import { describe, expect, it, vi } from "vitest";
import { SAMPLED, type Zone, chooseZone, isReady, loadSound } from "./sampled.ts";
import { KITS, SYNTHS } from "./instruments.ts";
import { assetsOf } from "./model.ts";

const zone = (root: number, velocityLow = 0, velocityHigh = 127): Zone => ({ root, low: 0, high: 127, velocityLow, velocityHigh, file: `${root}.flac` });
const files = Object.keys(import.meta.glob("/public/sounds/**/*.*"));
const all = Object.values(SAMPLED);
describe("recorded instruments", () => {
  it("picks the nearest note at the right strength", () => {
    const zones = [zone(60, 0, 79), zone(60, 80), zone(64, 0, 79)];
    expect(chooseZone(zones, 63, 30)).toBe(zones[2]);
    expect(chooseZone(zones, 60, 100)).toBe(zones[1]);
  });
  it("lists files that exist, with sane notes and loops", () => {
    expect(all.length).toBe(27);
    for (const s of all) for (const z of s.zones) {
      expect(files.includes(`/public/sounds/${s.id}/${z.file}`), `${s.id}/${z.file}`).toBe(true);
      expect(z.root).toBeGreaterThanOrEqual(s.kit ? 0 : 20); expect(z.root).toBeLessThan(110);
      if (z.loop) expect(z.loop[1] - z.loop[0]).toBeGreaterThan(0.4);
    }
  });
  it("joins the pickers without clashing", () => {
    for (const s of all) expect((s.kit ? KITS : SYNTHS)[s.id].name).toBe(s.name);
    for (const list of [KITS, SYNTHS]) { const n = Object.values(list).map((x) => x.name); expect(new Set(n).size).toBe(n.length); }
  });
  it("never counts as the user's own audio", () => expect(assetsOf({ tracks: all.map((s) => ({ sound: s.id })), regions: [] } as never)).toEqual([]));
  it("loads once, and can retry", async () => {
    const id = all.find((s) => !s.kit)!.id, files = SAMPLED[id].zones.length;
    const get = vi.fn().mockResolvedValueOnce({ ok: false }).mockResolvedValue({ ok: true, arrayBuffer: async () => new ArrayBuffer(4) });
    vi.stubGlobal("fetch", get);
    vi.stubGlobal("OfflineAudioContext", class { decodeAudioData = async () => ({ getChannelData: () => new Float32Array(9), length: 9, sampleRate: 44100 }); });
    const first = loadSound(id);
    expect(loadSound(id)).toBe(first);
    await expect(first).rejects.toThrow("couldn't be loaded");
    await loadSound(id); await loadSound(id);
    expect(isReady(id)).toBe(true);
    expect(get).toHaveBeenCalledTimes(files * 2);
    vi.unstubAllGlobals();
  });
});
