import { Hono } from "hono";
import { exports } from "cloudflare:workers";
import { z } from "zod";
import { type App, type Ctx, body, fail, isBlocked, need, newId, notify, now } from "./lib.ts";
import { addRefs, dropRefs } from "./storage.ts";
import { opsSchema } from "../shared/sync.ts";

const room = (id: string) => exports.ProjectRoom.getByName(id);

export async function deleteProject(env: Env, id: string) {
  await room(id).destroy();
  await dropRefs(env, ["project"], id);
  await env.DB.prepare("DELETE FROM projects WHERE id = ?").bind(id).run();
}

async function access(c: Ctx, owner = false) {
  const user = need(c);
  const id = c.req.param("id")!;
  const row = await c.env.DB.prepare(
    "SELECT p.owner_id, m.role FROM projects p JOIN project_members m ON m.project_id = p.id AND m.user_id = ? WHERE p.id = ?",
  ).bind(user.id, id).first<{ owner_id: string; role: string }>();
  if (!row) return fail(404, "It was deleted, or it isn't shared with you any more.");
  if (owner && row.owner_id !== user.id) fail(403, "Only the project owner can do that.");
  return { user, id, ownerId: row.owner_id };
}

export const projectRoutes = new Hono<App>()
  .get("/projects", async (c) => {
    const u = need(c);
    const { results } = await c.env.DB.prepare(
      `SELECT p.id, p.title, p.updated_at, p.owner_id = ?1 AS mine, o.username AS owner,
        (SELECT COUNT(*) FROM project_members WHERE project_id = p.id) AS members,
        (SELECT COALESCE(SUM(a.size), 0) FROM asset_refs r JOIN assets a ON a.id = r.asset_id WHERE r.kind = 'project' AND r.ref_id = p.id) AS bytes
       FROM project_members m JOIN projects p ON p.id = m.project_id JOIN users o ON o.id = p.owner_id
       WHERE m.user_id = ?1 ORDER BY p.updated_at DESC LIMIT 200`,
    ).bind(u.id).all();
    return c.json(results);
  })
  .post("/projects", async (c) => {
    const u = need(c);
    const b = await body(c, z.object({ title: z.string().trim().min(1).max(100), assets: z.array(z.string()).max(400), ops: opsSchema, forked_from: z.string().max(40).nullish() }));
    const id = newId();
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO projects (id, owner_id, title, forked_from, created_at, updated_at) VALUES (?1,?2,?3,?4,?5,?5)").bind(id, u.id, b.title, b.forked_from ?? null, now()),
      c.env.DB.prepare("INSERT INTO project_members (project_id, user_id, role) VALUES (?,?,'owner')").bind(id, u.id),
    ]);
    try {
      await addRefs(c, b.assets, "project", id);
      await room(id).seed(b.ops);
    } catch (e) {
      await deleteProject(c.env, id);
      throw e;
    }
    return c.json({ id });
  })
  .get("/projects/:id", async (c) => {
    const { id, ownerId } = await access(c);
    const p = await c.env.DB.prepare("SELECT id, title, forked_from FROM projects WHERE id = ?").bind(id).first();
    const { results: members } = await c.env.DB.prepare(
      "SELECT u.id, u.username, u.display_name, u.avatar_id, m.role FROM project_members m JOIN users u ON u.id = m.user_id WHERE m.project_id = ?",
    ).bind(id).all();
    return c.json({ ...p, ownerId, members, state: await room(id).snapshot() });
  })
  .patch("/projects/:id", async (c) => {
    const { id } = await access(c);
    const b = await body(c, z.object({ title: z.string().trim().min(1).max(100) }));
    await c.env.DB.prepare("UPDATE projects SET title = ?, updated_at = ? WHERE id = ?").bind(b.title, now(), id).run();
    return c.json({ ok: true });
  })
  .post("/projects/:id/assets", async (c) => {
    const { id } = await access(c);
    const b = await body(c, z.object({ assets: z.array(z.string()).min(1).max(400) }));
    await addRefs(c, b.assets, "project", id);
    await c.env.DB.prepare("UPDATE projects SET updated_at = ? WHERE id = ?").bind(now(), id).run();
    return c.json({ ok: true });
  })
  .delete("/projects/:id", async (c) => {
    const { id } = await access(c, true);
    await deleteProject(c.env, id);
    return c.json({ ok: true });
  })
  .post("/projects/:id/members", async (c) => {
    const { id, user } = await access(c, true);
    const b = await body(c, z.object({ username: z.string().max(24) }));
    const other = await c.env.DB.prepare("SELECT id FROM users WHERE username = ? AND banned = 0").bind(b.username).first<{ id: string }>();
    if (!other || (await isBlocked(c.env, user.id, other.id))) return fail(404, "No one with that username.");
    if (other.id === user.id) return c.json({ status: "owner" });
    const inserted = await c.env.DB.prepare("INSERT OR IGNORE INTO project_members (project_id, user_id, role) VALUES (?,?,'editor')").bind(id, other.id).run();
    if (!inserted.meta.changes) return c.json({ status: "member" });
    await notify(c.env, other.id, user.id, "invite", id);
    return c.json({ status: "invited" });
  })
  .delete("/projects/:id/members/:userId", async (c) => {
    const { id, user, ownerId } = await access(c);
    const target = c.req.param("userId");
    if (target === ownerId) fail(400, "The owner can't leave. Delete the project instead.");
    if (target !== user.id && user.id !== ownerId) fail(403, "Only the project owner can remove people.");
    await c.env.DB.prepare("DELETE FROM project_members WHERE project_id = ? AND user_id = ?").bind(id, target).run();
    await room(id).kick(target);
    return c.json({ ok: true });
  })
  .get("/projects/:id/live", async (c) => {
    const { id, user } = await access(c);
    if (c.req.header("upgrade") !== "websocket") fail(400, "Expected a WebSocket.");
    if (c.req.header("origin") !== new URL(c.req.url).origin) fail(403, "Cross-site request blocked.");
    const headers = new Headers(c.req.raw.headers);
    headers.set("x-user", JSON.stringify({ id: user.id, name: user.username }));
    return room(id).fetch(new Request(c.req.raw, { headers }));
  });
