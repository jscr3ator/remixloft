/** Numbers a new track when its name is taken: Drums, Drums 2, Drums 3. */
export function uniqueTrackName(name: string, tracks: { name: string }[]) {
  const used = new Set(tracks.map((t) => t.name));
  if (!used.has(name)) return name;
  name = name.replace(/ \d{1,2}$/, "") || name;
  if (!used.has(name)) return name;
  let n = 2;
  while (used.has(`${name} ${n}`)) n++;
  return `${name} ${n}`;
}
