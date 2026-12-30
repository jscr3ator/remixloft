export type Reading = { e: number; peak: number; corr: number };
const lufs = (e: number) => (e > 0 ? -0.691 + 10 * Math.log10(e) : -Infinity);
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
/** Loudness over the last few tenths of a second. */
export const loudnessNow = (list: number[], tenths: number) => lufs(mean(list.slice(-tenths)));
/** Loudness of a whole song: 0.4 s windows, leaving out silence and passages far quieter than the rest (ITU-R BS.1770). */
export function loudnessAll(list: number[]) {
  const win = list.length < 4 ? [mean(list)] : list.slice(3).map((_, i) => mean(list.slice(i, i + 4)));
  const loud = win.filter((e) => lufs(e) > -70);
  if (!loud.length) return -Infinity;
  const gate = lufs(mean(loud)) - 10;
  return lufs(mean(loud.filter((e) => lufs(e) > gate)));
}
