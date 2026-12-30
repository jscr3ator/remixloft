import { Hono } from "hono";
import { exports } from "cloudflare:workers";
import { z } from "zod";
import { type App, type Ctx, body, clean, fail, isAdmin, isBlocked, need, newId, notify, now, push } from "./lib.ts";
import { deletePost, listPosts } from "./posts.ts";

const findUser = (env: Env, username: string) =>
  env.DB.prepare("SELECT id, username, display_name, bio, tip_url, avatar_id, created_at FROM users WHERE username = ? AND banned = 0")
    .bind(username).first<{ id: string; username: string }>();

async function followList(c: Ctx, username: string, dir: "followers" | "following") {
  const me = c.get("user")?.id ?? "";
  const user = await findUser(c.env, username);
  if (!user) return fail(404, "No one with that username.");
  if (await isBlocked(c.env, me, user.id)) return c.json({ people: [], next: null });
  const offset = Math.min(Math.max(0, Number(c.req.query("offset")) || 0), 3000);
  const join = dir === "followers" ? "f.follower_id" : "f.user_id";
  const match = dir === "followers" ? "f.user_id = ?2" : "f.follower_id = ?2";
  const { results } = await c.env.DB.prepare(
    `SELECT u.id, u.username, u.display_name, u.avatar_id,
       EXISTS (SELECT 1 FROM follows f2 WHERE f2.user_id = u.id AND f2.follower_id = ?1) AS followed
     FROM follows f JOIN users u ON u.id = ${join}
     WHERE ${match} AND u.banned = 0
       AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id = ?1 AND b.blocked_id = u.id) OR (b.user_id = u.id AND b.blocked_id = ?1))
     ORDER BY f.created_at DESC, u.id DESC LIMIT 31 OFFSET ?3`,
  ).bind(me, user.id, offset).all();
  return c.json({ people: results.slice(0, 30), next: results.length > 30 && offset < 3000 ? offset + 30 : null });
}

export const socialRoutes = new Hono<App>()
  .get("/live", async (c) => {
    const u = need(c);
    if (c.req.header("upgrade") !== "websocket") fail(400, "Expected a WebSocket.");
    if (c.req.header("origin") !== new URL(c.req.url).origin) fail(403, "Cross-site request blocked.");
    return exports.UserHub.getByName(u.id).fetch(c.req.raw);
  })

  // ---- People ----
  .get("/people", async (c) => {
    // Drawn from whoever posted lately, so a growing user table never makes this slow or costly.
    const { results } = await c.env.DB.prepare(
      `SELECT u.id, u.username, u.display_name, u.avatar_id, (SELECT COUNT(*) FROM follows f WHERE f.user_id = u.id) AS followers
       FROM users u WHERE u.id IN (SELECT user_id FROM (SELECT user_id FROM posts WHERE visibility = 'public' AND removed = 0 ORDER BY created_at DESC LIMIT 100))
         AND u.banned = 0 AND u.id != ?1 AND NOT EXISTS (SELECT 1 FROM follows f WHERE f.user_id = u.id AND f.follower_id = ?1)
         AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id = ?1 AND b.blocked_id = u.id) OR (b.user_id = u.id AND b.blocked_id = ?1))
       ORDER BY followers DESC LIMIT 5`,
    ).bind(c.get("user")?.id ?? "").all();
    return c.json(results);
  })
  .get("/users/:username", async (c) => {
    const me = c.get("user")?.id ?? "";
    const user = await findUser(c.env, c.req.param("username"));
    if (!user) return fail(404, "No one with that username.");
    const unblocked = "NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id = ?2 AND b.blocked_id = u.id) OR (b.user_id = u.id AND b.blocked_id = ?2))";
    const [stats, posts, albums, groups] = await Promise.all([
      c.env.DB.prepare(
        `SELECT
          (SELECT COUNT(*) FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.user_id = ?1 AND u.banned = 0 AND ${unblocked}) AS followers,
          (SELECT COUNT(*) FROM follows f JOIN users u ON u.id = f.user_id WHERE f.follower_id = ?1 AND u.banned = 0 AND ${unblocked}) AS following,
          EXISTS (SELECT 1 FROM follows WHERE user_id = ?1 AND follower_id = ?2) AS followed,
          EXISTS (SELECT 1 FROM blocks WHERE user_id = ?2 AND blocked_id = ?1) AS blocked,
          (SELECT COALESCE(SUM(plays), 0) FROM posts WHERE user_id = ?1 AND removed = 0 AND (visibility = 'public' OR ?2 = ?1)) AS plays`,
      ).bind(user.id, me).first(),
      listPosts(c, "p.user_id = ?2", [user.id], "p.created_at DESC", me !== user.id),
      c.env.DB.prepare("SELECT id, title, about, (SELECT COUNT(*) FROM album_posts WHERE album_id = albums.id) AS tracks FROM albums WHERE user_id = ? ORDER BY created_at DESC").bind(user.id).all(),
      c.env.DB.prepare("SELECT g.slug, g.name, g.kind FROM group_members m JOIN groups g ON g.id = m.group_id WHERE m.user_id = ? LIMIT 30").bind(user.id).all(),
    ]);
    return c.json({ user: { ...user, ...stats }, ...posts, albums: albums.results, groups: groups.results });
  })
  .get("/users/:username/followers", (c) => followList(c, c.req.param("username"), "followers"))
  .get("/users/:username/following", (c) => followList(c, c.req.param("username"), "following"))
  .post("/users/:username/follow", async (c) => {
    const me = need(c);
    const u = await findUser(c.env, c.req.param("username"));
    if (!u || u.id === me.id || (await isBlocked(c.env, me.id, u.id))) return fail(404, "You can't follow that account.");
    const del = await c.env.DB.prepare("DELETE FROM follows WHERE follower_id = ? AND user_id = ?").bind(me.id, u.id).run();
    if (del.meta.changes) return c.json({ followed: false });
    await c.env.DB.prepare("INSERT OR IGNORE INTO follows (follower_id, user_id, created_at) VALUES (?,?,?)").bind(me.id, u.id, now()).run();
    await notify(c.env, u.id, me.id, "follow", me.username);
    return c.json({ followed: true });
  })
  .post("/users/:username/block", async (c) => {
    const me = need(c);
    const u = await findUser(c.env, c.req.param("username"));
    if (!u || u.id === me.id) return fail(404, "You can't block that account.");
    const del = await c.env.DB.prepare("DELETE FROM blocks WHERE user_id = ? AND blocked_id = ?").bind(me.id, u.id).run();
    if (del.meta.changes) return c.json({ blocked: false });
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT OR IGNORE INTO blocks (user_id, blocked_id) VALUES (?,?)").bind(me.id, u.id),
      c.env.DB.prepare("DELETE FROM follows WHERE (follower_id = ?1 AND user_id = ?2) OR (follower_id = ?2 AND user_id = ?1)").bind(me.id, u.id),
    ]);
    return c.json({ blocked: true });
  })

  // ---- Notifications ----
  .get("/notifications", async (c) => {
    const u = need(c);
    const { results } = await c.env.DB.prepare(
      `SELECT n.id, n.type, n.ref, n.text, n.read, n.created_at, a.username, a.display_name, a.avatar_id
       FROM notifications n JOIN users a ON a.id = n.actor_id WHERE n.user_id = ? ORDER BY n.created_at DESC LIMIT 80`,
    ).bind(u.id).all();
    await c.env.DB.prepare("UPDATE notifications SET read = 1 WHERE user_id = ? AND read = 0").bind(u.id).run();
    return c.json(results);
  })

  // ---- Direct messages ----
  .get("/messages", async (c) => {
    const u = need(c);
    const { results } = await c.env.DB.prepare(
      `SELECT o.username, o.display_name, o.avatar_id, m.body, m.created_at, m.from_id = ?1 AS mine,
        (SELECT COUNT(*) FROM messages x WHERE x.to_id = ?1 AND x.from_id = o.id AND x.read = 0) AS unread
       FROM (SELECT other, MAX(created_at) AS last FROM (
               SELECT to_id AS other, created_at FROM messages WHERE from_id = ?1 UNION ALL SELECT from_id, created_at FROM messages WHERE to_id = ?1
             ) GROUP BY other) t
       JOIN users o ON o.id = t.other
       JOIN messages m ON m.created_at = t.last AND ((m.from_id = ?1 AND m.to_id = o.id) OR (m.to_id = ?1 AND m.from_id = o.id))
       GROUP BY o.id ORDER BY t.last DESC LIMIT 100`,
    ).bind(u.id).all();
    return c.json(results);
  })
  .get("/messages/:username", async (c) => {
    const me = need(c);
    const u = await findUser(c.env, c.req.param("username"));
    if (!u) return fail(404, "No one with that username.");
    const { results } = await c.env.DB.prepare(
      `SELECT id, body, created_at, from_id = ?1 AS mine FROM messages
       WHERE (from_id = ?1 AND to_id = ?2) OR (from_id = ?2 AND to_id = ?1) ORDER BY created_at DESC LIMIT 200`,
    ).bind(me.id, u.id).all();
    await c.env.DB.prepare("UPDATE messages SET read = 1 WHERE to_id = ? AND from_id = ? AND read = 0").bind(me.id, u.id).run();
    return c.json({ user: u, messages: results.reverse() });
  })
  .post("/messages/:username", async (c) => {
    const me = need(c);
    const u = await findUser(c.env, c.req.param("username"));
    if (!u || u.id === me.id || (await isBlocked(c.env, me.id, u.id))) return fail(404, "You can't message that account.");
    const b = await body(c, z.object({ body: clean(z.string().trim().min(1).max(2000)) }));
    await c.env.DB.prepare("INSERT INTO messages (id, from_id, to_id, body, created_at) VALUES (?,?,?,?,?)").bind(newId(), me.id, u.id, b.body, now()).run();
    await push(u.id, "message");
    return c.json({ ok: true });
  })

  // ---- Albums ----
  .post("/albums", async (c) => {
    const u = need(c);
    const b = await body(c, z.object({ title: clean(z.string().trim().min(1).max(100)), about: clean(z.string().trim().max(1000)).default(""), posts: z.array(z.string()).min(1).max(60) }));
    const id = newId();
    const add = c.env.DB.prepare("INSERT OR IGNORE INTO album_posts (album_id, post_id, position) SELECT ?1, id, ?3 FROM posts WHERE id = ?2 AND user_id = ?4");
    const { results: own } = await c.env.DB.prepare("SELECT id FROM posts WHERE user_id = ? AND id IN (SELECT value FROM json_each(?))").bind(u.id, JSON.stringify(b.posts)).all();
    if (!own.length) fail(400, "Pick at least one of your own tracks.");
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO albums (id, user_id, title, about, created_at) VALUES (?,?,?,?,?)").bind(id, u.id, b.title, b.about, now()),
      ...b.posts.map((p, i) => add.bind(id, p, i, u.id)),
    ]);
    return c.json({ id });
  })
  .get("/albums/:id", async (c) => {
    const album = await c.env.DB.prepare("SELECT a.id, a.title, a.about, a.created_at, u.id AS user_id, u.username, u.display_name FROM albums a JOIN users u ON u.id = a.user_id WHERE a.id = ?")
      .bind(c.req.param("id")).first<{ user_id: string }>();
    if (!album) return fail(404, "Album not found.");
    const list = await listPosts(c, "p.id IN (SELECT post_id FROM album_posts WHERE album_id = ?2)", [c.req.param("id")], "(SELECT position FROM album_posts WHERE album_id = ?2 AND post_id = p.id)", c.get("user")?.id !== album.user_id);
    return c.json({ album, ...list });
  })
  .delete("/albums/:id", async (c) => {
    const u = need(c);
    const r = await c.env.DB.prepare("DELETE FROM albums WHERE id = ? AND user_id = ?").bind(c.req.param("id"), u.id).run();
    if (!r.meta.changes) fail(404, "Album not found.");
    return c.json({ ok: true });
  })

  // ---- Communities and bands ----
  .get("/groups", async (c) => {
    const me = c.get("user")?.id ?? "";
    const { results } = await c.env.DB.prepare(
      `SELECT g.id, g.slug, g.name, g.about, g.kind, (SELECT COUNT(*) FROM group_members WHERE group_id = g.id) AS members,
        EXISTS (SELECT 1 FROM group_members WHERE group_id = g.id AND user_id = ?) AS joined
       FROM groups g JOIN users o ON o.id = g.owner_id AND o.banned = 0 ORDER BY joined DESC, members DESC LIMIT 100`,
    ).bind(me).all();
    return c.json(results);
  })
  .post("/groups", async (c) => {
    const u = need(c);
    const b = await body(c, z.object({ name: clean(z.string().trim().min(3).max(50)), about: clean(z.string().trim().max(500)).default(""), kind: z.enum(["community", "band"]) }));
    const slug = b.name.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || newId().slice(0, 8);
    const id = newId();
    const r = await c.env.DB.prepare("INSERT INTO groups (id, slug, name, about, kind, owner_id, created_at) VALUES (?,?,?,?,?,?,?) ON CONFLICT DO NOTHING").bind(id, slug, b.name, b.about, b.kind, u.id, now()).run();
    if (!r.meta.changes) fail(409, "That name is taken.");
    await c.env.DB.prepare("INSERT INTO group_members (group_id, user_id, created_at) VALUES (?,?,?)").bind(id, u.id, now()).run();
    return c.json({ slug });
  })
  .get("/groups/:slug", async (c) => {
    const me = c.get("user")?.id ?? "";
    const g = await c.env.DB.prepare("SELECT g.id, g.slug, g.name, g.about, g.kind, g.owner_id FROM groups g JOIN users o ON o.id = g.owner_id AND o.banned = 0 WHERE g.slug = ?").bind(c.req.param("slug")).first<{ id: string }>();
    if (!g) return fail(404, "Group not found.");
    const [members, posts] = await Promise.all([
      c.env.DB.prepare("SELECT u.id, u.username, u.display_name, u.avatar_id FROM group_members m JOIN users u ON u.id = m.user_id AND u.banned = 0 WHERE m.group_id = ? ORDER BY m.created_at LIMIT 200").bind(g.id).all<{ id: string }>(),
      listPosts(c, "p.group_id = ?2", [g.id]),
    ]);
    return c.json({ group: { ...g, joined: members.results.some((m) => m.id === me) }, members: members.results, ...posts });
  })
  .post("/groups/:slug/members", async (c) => {
    const me = need(c);
    const b = await body(c, z.object({ username: z.string().max(24).optional() }));
    const g = await c.env.DB.prepare("SELECT id, kind, owner_id, name FROM groups WHERE slug = ?").bind(c.req.param("slug")).first<{ id: string; kind: string; owner_id: string; name: string }>();
    if (!g) return fail(404, "Group not found.");
    if (!b.username) {
      if (g.kind === "band") fail(403, "Bands are invite-only.");
      await c.env.DB.prepare("INSERT OR IGNORE INTO group_members (group_id, user_id, created_at) VALUES (?,?,?)").bind(g.id, me.id, now()).run();
      return c.json({ ok: true });
    }
    if (g.owner_id !== me.id) fail(403, "Only the owner can add people.");
    const u = await findUser(c.env, b.username);
    if (!u || (await isBlocked(c.env, me.id, u.id))) return fail(404, "No one with that username.");
    if (u.id === g.owner_id) return c.json({ status: "member" });
    const inserted = await c.env.DB.prepare("INSERT OR IGNORE INTO group_members (group_id, user_id, created_at) VALUES (?,?,?)").bind(g.id, u.id, now()).run();
    if (!inserted.meta.changes) return c.json({ status: "member" });
    await notify(c.env, u.id, me.id, "group", c.req.param("slug"), g.name);
    return c.json({ status: "added" });
  })
  .delete("/groups/:slug/members/:userId", async (c) => {
    const me = need(c);
    const target = c.req.param("userId");
    const g = await c.env.DB.prepare("SELECT id, owner_id FROM groups WHERE slug = ?").bind(c.req.param("slug")).first<{ id: string; owner_id: string }>();
    if (!g || (me.id !== target && me.id !== g.owner_id)) return fail(403, "Only the owner can remove people.");
    if (target === g.owner_id) {
      await c.env.DB.batch([
        c.env.DB.prepare("UPDATE posts SET group_id = NULL WHERE group_id = ?").bind(g.id),
        c.env.DB.prepare("DELETE FROM groups WHERE id = ?").bind(g.id),
      ]);
    } else await c.env.DB.prepare("DELETE FROM group_members WHERE group_id = ? AND user_id = ?").bind(g.id, target).run();
    return c.json({ ok: true });
  })

  // ---- Reports and moderation ----
  .post("/reports", async (c) => {
    const u = need(c);
    const b = await body(c, z.object({ kind: z.enum(["post", "user", "comment"]), target_id: z.string().max(40), reason: z.enum(["copyright", "abuse", "spam", "other"]), detail: z.string().trim().max(2000).default("") }));
    await c.env.DB.prepare("INSERT INTO reports (id, reporter_id, kind, target_id, reason, detail, created_at) VALUES (?,?,?,?,?,?,?)")
      .bind(newId(), u.id, b.kind, b.target_id, b.reason, b.detail, now()).run();
    return c.json({ ok: true });
  });

export const adminRoutes = new Hono<App>()
  .use(async (c, next) => {
    if (!isAdmin(c.env, c.get("user"))) fail(404, "Not found.");
    await next();
  })
  .get("/reports", async (c) => {
    const { results } = await c.env.DB.prepare(
      `SELECT r.*, u.username AS reporter,
        CASE r.kind WHEN 'post' THEN (SELECT p.title || ' by ' || pu.username FROM posts p JOIN users pu ON pu.id = p.user_id WHERE p.id = r.target_id)
          WHEN 'user' THEN (SELECT username FROM users WHERE id = r.target_id) ELSE (SELECT body FROM comments WHERE id = r.target_id) END AS target,
        CASE r.kind WHEN 'post' THEN (SELECT user_id FROM posts WHERE id = r.target_id) WHEN 'user' THEN r.target_id
          ELSE (SELECT user_id FROM comments WHERE id = r.target_id) END AS target_user
       FROM reports r JOIN users u ON u.id = r.reporter_id WHERE r.resolved = 0 ORDER BY r.created_at LIMIT 200`,
    ).all();
    return c.json(results);
  })
  .post("/reports/:id/resolve", async (c) => {
    const { action } = await body(c, z.object({ action: z.enum(["dismiss", "hide", "delete", "ban"]) }));
    const r = await c.env.DB.prepare("SELECT kind, target_id FROM reports WHERE id = ?").bind(c.req.param("id")).first<{ kind: string; target_id: string }>();
    if (!r) return fail(404, "Report not found.");
    if (r.kind === "post" && action === "hide") await c.env.DB.prepare("UPDATE posts SET removed = 1 WHERE id = ?").bind(r.target_id).run();
    if (r.kind === "post" && action === "delete") await deletePost(c.env, r.target_id);
    if (r.kind === "comment" && (action === "hide" || action === "delete")) await c.env.DB.batch([
      c.env.DB.prepare("UPDATE posts SET comments = MAX(0, comments - 1) WHERE id = (SELECT post_id FROM comments WHERE id = ?)").bind(r.target_id),
      c.env.DB.prepare("DELETE FROM comments WHERE id = ?").bind(r.target_id),
    ]);
    if (action === "ban") {
      const table = r.kind === "post" ? "posts" : "comments";
      const uid = r.kind === "user" ? r.target_id : (await c.env.DB.prepare(`SELECT user_id FROM ${table} WHERE id = ?`).bind(r.target_id).first<{ user_id: string }>())?.user_id;
      if (uid) await c.env.DB.batch([
        c.env.DB.prepare("UPDATE users SET banned = 1 WHERE id = ?").bind(uid),
        c.env.DB.prepare("UPDATE posts SET removed = 1 WHERE user_id = ?").bind(uid),
        c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(uid),
      ]);
    }
    await c.env.DB.prepare("UPDATE reports SET resolved = 1 WHERE kind = ? AND target_id = ?").bind(r.kind, r.target_id).run();
    return c.json({ ok: true });
  })
  .post("/lock", async (c) => {
    const { locked } = await body(c, z.object({ locked: z.boolean() }));
    await c.env.DB.prepare("UPDATE storage SET locked = ? WHERE id = 1").bind(locked ? 1 : 0).run();
    return c.json({ ok: true });
  });
