import { type DBSchema, deleteDB, openDB } from "idb";
import { type Project, assetsOf } from "../audio/model.ts";

export type Asset = { id: string; name: string; blob: Blob; duration: number; cloudId?: string };
export type Version = { id: string; project: string; name: string; at: number; data: Project };
/** Raw audio written during recording, so a crash or a closed tab doesn't lose the take. */
export type TakeChunk = { take: string; seq: number; project: string; track: string; start: number; offset: number; sr: number; ch: Float32Array[] };
export type SyncBase = { project: string; entries: [string, string][] };

interface Schema extends DBSchema {
  projects: { key: string; value: Project };
  assets: { key: string; value: Asset };
  versions: { key: string; value: Version; indexes: { project: string } };
  takes: { key: [string, number]; value: TakeChunk };
  sync: { key: string; value: SyncBase };
}
const NAME = "remixloft", OLD_NAME = "stemline";
const STORES = ["projects", "assets", "versions", "takes", "sync"] as const;

const create = () => openDB<Schema>(NAME, 1, {
  upgrade(d) {
    d.createObjectStore("projects", { keyPath: "id" });
    d.createObjectStore("assets", { keyPath: "id" });
    d.createObjectStore("versions", { keyPath: "id" }).createIndex("project", "project");
    d.createObjectStore("takes", { keyPath: ["take", "seq"] });
    d.createObjectStore("sync", { keyPath: "project" });
  },
});

/** Opens local storage. The first time, copies projects saved under the site's old name; the old copy is left alone. */
async function open() {
  const names = (await indexedDB.databases()).map((x) => x.name);
  if (names.includes(NAME) || !names.includes(OLD_NAME)) return create();
  const old = await openDB<Schema>(OLD_NAME);
  const saved = await Promise.all(STORES.map(async (s) => [s, await old.getAll(s)] as const));
  const d = await create();
  try {
    const tx = d.transaction(STORES, "readwrite");
    for (const [s, rows] of saved) for (const r of rows) void tx.objectStore(s).put(r as never);
    await tx.done;
    old.close();
    return d;
  } catch (e) {
    // Out of space, most likely. Keep using the old copy and try again next time.
    console.warn("Couldn't copy saved projects", e);
    d.close();
    await deleteDB(NAME);
    return old;
  }
}
// The lock stops a second tab from opening the new storage before the copy is finished.
export const db = navigator.locks.request("open-db", open);

/** Removes local audio no project or saved version uses any more. */
export async function cleanAssets() {
  const d = await db;
  const used = new Set<string>();
  for (const p of await d.getAll("projects")) for (const a of assetsOf(p)) used.add(a);
  for (const v of await d.getAll("versions")) for (const a of assetsOf(v.data)) used.add(a);
  for (const id of await d.getAllKeys("assets")) if (!used.has(id)) await d.delete("assets", id);
}

/** After a sync the same audio is filed under its old and cloud ids. Drops old ones nothing uses. Only run at startup, when no clip is on the clipboard. */
export async function tidyAssets() {
  const d = await db;
  const used = new Set<string>();
  for (const p of await d.getAll("projects")) for (const a of assetsOf(p)) used.add(a);
  for (const v of await d.getAll("versions")) for (const a of assetsOf(v.data)) used.add(a);
  let cur = await d.transaction("assets").store.openCursor();
  const old: string[] = [];
  while (cur) { if (cur.value.cloudId && cur.value.cloudId !== cur.key && !used.has(cur.key)) old.push(cur.key); cur = await cur.continue(); }
  for (const id of old) await d.delete("assets", id);
}

export async function deleteLocal(id: string) {
  const d = await db;
  await d.delete("projects", id);
  await d.delete("sync", id);
  for (const v of await d.getAllKeysFromIndex("versions", "project", id)) await d.delete("versions", v);
  await cleanAssets();
}
