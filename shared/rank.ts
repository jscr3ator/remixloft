/** What someone has done on the site, turned into how much they lean towards each genre and artist. */
export type Taste = { genres: Map<string, number>; artists: Map<string, number>; follows: Set<string>; groups: Set<string> };
export type Candidate = {
  id: string; user_id: string; genre: string; group_id: string | null; created_at: number;
  plays: number; likes: number; comments: number; forks: number;
  /** Liked by the listener, and by how many people they follow. */
  liked: number; friends: number;
};

const HOUR = 3_600_000;
const half = (hours: number, life: number) => 0.5 ** (Math.max(0, hours) / life);
export const genreKey = (g: string) => g.trim().toLowerCase();

/** Interest builds up with diminishing returns, so one busy evening doesn't take over the feed. */
export function score(p: Candidate, t: Taste, now: number) {
  const age = (now - p.created_at) / HOUR, top = Math.max(1, ...t.genres.values());
  // Plays are the easiest number to inflate, so they count least. The logarithm keeps a huge song from always winning.
  const reaction = Math.log2(1 + p.likes * 3 + p.comments * 4 + p.forks * 6 + Math.min(p.plays, 500) * 0.2);
  return reaction * 0.7
    + 3 * half(age, 72) + 1.5 * half(age, 720)
    + 4 * ((t.genres.get(genreKey(p.genre)) ?? 0) / top)
    + 3 * Math.min(1, (t.artists.get(p.user_id) ?? 0) / 6)
    + (t.follows.has(p.user_id) ? 3 : 0)
    + (p.group_id && t.groups.has(p.group_id) ? 2 : 0)
    + 1.5 * Math.min(2, p.friends)
    - (p.liked ? 6 : 0);
}

/**
 * Orders songs for one listener. The best match goes first, artists and genres are kept from bunching up,
 * and every fifth place goes to a recent song few people have heard. Their own songs come last.
 */
export function rank(songs: Candidate[], t: Taste, me: string, now: number): string[] {
  const left = songs.filter((p) => p.user_id !== me).map((p) => ({ p, s: score(p, t, now) })).sort((a, b) => b.s - a.s || (a.p.id < b.p.id ? -1 : 1));
  const out: Candidate[] = [];
  const unheard = (p: Candidate) => !p.liked && p.plays < 30 && now - p.created_at < 14 * 24 * HOUR && !t.follows.has(p.user_id) && !t.artists.has(p.user_id);
  while (left.length) {
    const near = out.slice(-4), want = out.length % 5 === 4 && left.some(({ p }) => unheard(p));
    let best = -1, most = -Infinity;
    for (let i = 0; i < left.length; i++) {
      const { p, s } = left[i];
      // Sorted by score, and the penalties below only lower it, so nothing further down can win.
      if (s <= most) break;
      if (want && !unheard(p)) continue;
      const v = s - near.filter((x) => x.user_id === p.user_id).length * 2.5 - near.slice(-3).filter((x) => p.genre && genreKey(x.genre) === genreKey(p.genre)).length * 0.6;
      if (v > most) { most = v; best = i; }
    }
    out.push(left.splice(best, 1)[0].p);
  }
  return [...out, ...songs.filter((p) => p.user_id === me).sort((a, b) => b.created_at - a.created_at)].map((p) => p.id);
}
