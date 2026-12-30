import { describe, expect, it, vi } from "vitest";
import { zipSync, strToU8 } from "fflate";

vi.mock("../lib/db.ts", () => ({ db: Promise.resolve(null) }));
vi.mock("../audio/files.ts", () => ({ importAudio: vi.fn() }));
vi.mock("./store.ts", () => ({ audioRegion: vi.fn(), edit: vi.fn(), setMeta: vi.fn(), useStudio: {} }));

import { prepareFiles } from "./import.ts";

const file = (name: string, type = "") => new File(["data"], name, { type });
const zip = (name: string, entries: Record<string, Uint8Array>) => new File([zipSync(entries) as Uint8Array<ArrayBuffer>], name);

describe("prepareFiles", () => {
  it("rejects unsupported loose files and empty archives with their existing messages", async () => {
    await expect(prepareFiles([file("notes.txt")])).rejects.toThrow("That file isn't audio, MIDI or a supported archive.");
    await expect(prepareFiles([zip("stems.zip", { "notes.txt": strToU8("hello") })])).rejects.toThrow("No audio or MIDI files found in there.");
  });
  it("keeps supported loose files and extracted stems in mixed selections", async () => {
    const audio = file("sound.unknown", "audio/example"), midi = file("song.mid");
    const result = await prepareFiles([file("notes.txt"), audio, midi, zip("stems.zip", { "folder/track.wav": strToU8("audio"), "notes.txt": strToU8("hello") })]);
    expect(result.map((f) => f.name)).toEqual(["sound.unknown", "song.mid", "track.wav"]);
    expect(result[0]).toBe(audio);
  });
  it("reports unreadable archives", async () => {
    await expect(prepareFiles([file("broken.zip")])).rejects.toThrow("That zip couldn't be opened.");
  });
});
