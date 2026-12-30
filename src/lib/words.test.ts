import { describe, expect, it } from "vitest";
import { badWord } from "../../worker/words.ts";

describe("word filter", () => {
  it.each(["porn", "P0RN", "p.o.r.n", "p o r n", "pооrn".replace("oo", "o"), "роrn", "pórn", "niggers", "n1gga", "n i g g e r", "nig\u200Bger", "niggggger", "f4ggot", "big_dick_99", "BigDickEnergy", "send nudes", "t1ts", "xxPornHubxx", "heil hitler", "White  Power", "slut!", "(cunt)", "ｐｏｒｎ", "dick69", "p*o*r*n"])("refuses %s", (s) => expect(badWord(s)).not.toBeNull());
  it.each(["Scunthorpe", "cocktail", "Niger", "Nigeria", "raccoon", "analog bass", "analysis", "peacock", "Dickens", "grape", "therapist", "drapes", "Essex", "document", "cucumber", "accumulate", "title", "titan", "constitution", "sniggering", "niggardly", "spice", "spicy", "chinks".slice(0, 4), "a b c d e", "x x x x", "xxx love you", "808s & heartbreak", "fuck this mix is sick", "damn shit hell", "AnalogBass", "pussycat", "circumstance", "Hancock", "retardando", "arsenal", "canal", "Pakistan", "lollipop", "🔥🔥🔥", "", "C# minor @ 140 bpm!!", "日本語の歌", "Música del corazón", "trigger", "nude".slice(0, 2)])("allows %s", (s) => expect(badWord(s)).toBeNull());
  it("stays fast on long text", () => {
    const t = performance.now();
    badWord("a b ".repeat(1000)); badWord("n".repeat(4000)); badWord("a.".repeat(2000)); badWord("i".repeat(2000) + "g".repeat(2000));
    expect(performance.now() - t).toBeLessThan(300);
  });
});
