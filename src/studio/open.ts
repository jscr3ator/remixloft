import type { Op } from "../../shared/sync.ts";
import { type Project, applyOps, newProject, unflatten } from "../audio/model.ts";
import { api } from "../lib/api.ts";
import { db } from "../lib/db.ts";

/** Files picked on another page, waiting for the studio to open. */
export const stash: { files: File[] } = { files: [] };
/** The open project's own address. Moving to it from /studio/new must not reload the studio. */
export const here = { path: "" };

export async function openLocal(id: string): Promise<Project> {
  const p = await (await db).get("projects", id);
  if (!p) throw new Error("It isn't on this device. If you synced it, sign in and open it from your library.");
  return p;
}
/** Opens the copy on this device if there is one, otherwise makes one from the cloud. */
export async function openCloud(id: string): Promise<Project> {
  const d = await db;
  const mine = (await d.getAll("projects")).find((p) => p.cloudId === id);
  if (mine) return mine;
  const r = await api<{ title: string; state: Op[] }>(`/projects/${id}`);
  const map = applyOps(new Map(), r.state);
  const blank = newProject(r.title);
  const p: Project = { ...blank, ...unflatten(map, blank.meta), cloudId: id };
  await d.put("sync", { project: p.id, entries: [...map] });
  await d.put("projects", p);
  return p;
}
export async function openRemix(post: string): Promise<Project> {
  const r = await api<{ title: string; ops: Op[] }>(`/posts/${post}/source`);
  const blank = newProject(`${r.title} (remix)`.slice(0, 100));
  const made = unflatten(applyOps(new Map(), r.ops), blank.meta);
  return { ...blank, ...made, meta: { ...made.meta, title: blank.meta.title }, parentPost: post };
}
