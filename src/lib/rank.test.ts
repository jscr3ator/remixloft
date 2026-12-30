import { describe, expect, it } from "vitest";
import { type Candidate, type Taste, rank } from "../../shared/rank.ts";

const now = 1_800_000_000_000, HOUR = 3_600_000;
const song = (id: string, o: Partial<Candidate> & { age?: number } = {}): Candidate => ({ id, user_id: `artist-${id}`, genre: "Pop", group_id: null, plays: 50, likes: 0, comments: 0, forks: 0, liked: 0, friends: 0, created_at: now - (o.age ?? 24) * HOUR, ...o });
const taste = (o: Partial<Taste> = {}): Taste => ({ genres: new Map(), artists: new Map(), follows: new Set(), groups: new Set(), ...o });

describe("For you", () => {
  it("gives two listeners different first songs", () => {
    const songs = [song("house", { genre: "House" }), song("metal", { genre: "Metal" }), song("pop")];
    expect(rank(songs, taste({ genres: new Map([["house", 6]]) }), "me", now)[0]).toBe("house");
    expect(rank(songs, taste({ genres: new Map([["metal", 6]]) }), "me", now)[0]).toBe("metal");
  });
  it("puts followed artists ahead of strangers", () => expect(rank([song("a"), song("b")], taste({ follows: new Set(["artist-b"]) }), "me", now)[0]).toBe("b"));
  it("falls back to fresh and well liked for someone new", () => expect(rank([song("old", { age: 2000 }), song("new", { age: 2 }), song("loved", { age: 2, likes: 9 })], taste(), "me", now)).toEqual(["loved", "new", "old"]));
  it("moves liked songs down and your own last, but keeps them", () => expect(rank([song("mine", { user_id: "me", likes: 99 }), song("liked", { liked: 1, likes: 5 }), song("other")], taste(), "me", now)).toEqual(["other", "liked", "mine"]));
  it("doesn't let one artist fill the top", () => {
    const songs = [...Array.from({ length: 6 }, (_, i) => song(`big${i}`, { user_id: "big", likes: 40 })), ...Array.from({ length: 6 }, (_, i) => song(`s${i}`, { likes: 3 }))];
    expect(rank(songs, taste(), "me", now).slice(0, 5).filter((x) => x.startsWith("big")).length).toBeLessThanOrEqual(3);
  });
  it("saves every fifth place for a new song few have heard", () => {
    const songs = [...Array.from({ length: 12 }, (_, i) => song(`hit${i}`, { likes: 60, plays: 900 })), song("quiet", { plays: 0, age: 100 })];
    expect(rank(songs, taste(), "me", now)[4]).toBe("quiet");
  });
  it("can't be won with plays alone", () => expect(rank([song("spun", { plays: 1_000_000 }), song("liked", { likes: 20, comments: 10 })], taste(), "me", now)[0]).toBe("liked"));
  it("returns every song once, quickly", () => {
    const songs = Array.from({ length: 700 }, (_, i) => song(`x${i}`, { user_id: `u${i % 9}`, genre: ["Pop", "House", "Metal"][i % 3], likes: i % 17, plays: i % 60, age: i }));
    const t = performance.now(), out = rank(songs, taste({ genres: new Map([["house", 3]]) }), "u1", now);
    expect(new Set(out).size).toBe(700);
    expect(performance.now() - t).toBeLessThan(400);
  });
});
