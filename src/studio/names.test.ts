import { describe, expect, it } from "vitest";
import { uniqueTrackName } from "./names.ts";

describe("track names", () => {
  it("keeps free names and fills the first available suffix", () => {
    const tracks = [{ name: "Drums" }, { name: "Drums 2" }, { name: "Drums 4" }];
    expect(uniqueTrackName("Bass", tracks)).toBe("Bass");
    expect(uniqueTrackName("Drums", tracks)).toBe("Drums 3");
    expect(uniqueTrackName("Drums 2", tracks)).toBe("Drums 3");
    expect(uniqueTrackName("808", [{ name: "808" }])).toBe("808 2");
  });
});
