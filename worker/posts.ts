import { Hono } from "hono";
import { z } from "zod";
import { type App, type Ctx, type User, body, clean, fail, isAdmin, like, need, newId, notify, now } from "./lib.ts";
import { addRefs, collect, dropRefs } from "./storage.ts";
import { type Candidate, type Taste, genreKey, rank } from "../shared/rank.ts";
import { opsSchema } from "../shared/sync.ts";

const COLUMNS = `p.id, p.title, p.body, p.genre, p.audio_id, p.cover_id, p.hue, p.duration, p.peaks, p.bpm, p.song_key, p.visibility,
  p.plays, p.likes, p.comments, p.forks, p.created_at, p.parent_id, p.source_json IS NOT NULL AS forkable,
  u.id AS user_id, u.username, u.display_name, u.avatar_id,
  g.slug AS group_slug, g.name AS group_name,
  (SELECT pp.title || char(31) || pu.username FROM posts pp JOIN users pu ON pu.id = pp.user_id WHERE pp.id = p.parent_id AND pp.removed = 0) AS parent,
  EXISTS (SELECT 1 FROM likes l WHERE l.post_id = p.id AND l.user_id = ?1) AS liked`;
const FROM = "FROM posts p JOIN users u ON u.id = p.user_id LEFT JOIN groups g ON g.id = p.group_id";
const NOT_BLOCKED = "NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id = ?1 AND b.blocked_id = p.user_id) OR (b.user_id = p.user_id AND b.blocked_id = ?1))";
const PAGE = 20;

type Row = Record<string, unknown> & { peaks: string };
const shape = (r: Row) => ({ ...r, peaks: JSON.parse(r.peaks) as number[] });

export async function deletePost(env: Env, id: string) {
  await dropRefs(env, ["post", "source"], id);
  await env.DB.prepare("DELETE FROM posts WHERE id = ?").bind(id).run();
}

export async function listPosts(c: Ctx, where: string, args: unknown[], order = "p.created_at DESC", publicOnly = true) {
  const offset = Math.min(Math.max(0, Number(c.req.query("offset")) || 0), 2000);
  const n = args.length + 1;
  const { results } = await c.env.DB.prepare(
    `SELECT ${COLUMNS} ${FROM} WHERE p.removed = 0 AND ${publicOnly ? "p.visibility = 'public'" : "1"} AND ${NOT_BLOCKED} AND (${where})
     ORDER BY ${order} LIMIT ${PAGE + 1} OFFSET ?${n + 1}`,
  ).bind(c.get("user")?.id ?? "", ...args, offset).all<Row>();
  return { posts: results.slice(0, PAGE).map(shape), next: results.length > PAGE && offset < 2000 ? offset + PAGE : null };
}

/** Songs picked for one listener, from what they've liked, commented on, remixed, posted, followed and joined. Nothing extra is recorded about them. */
async function forYou(c: Ctx, me: string) {
  const offset = Math.min(Math.max(0, Number(c.req.query("offset")) || 0), 700);
  const db = c.env.DB, pick = `p.id, p.user_id, p.genre, p.group_id, p.created_at, p.plays, p.likes, p.comments, p.forks,
    EXISTS (SELECT 1 FROM likes l WHERE l.post_id = p.id AND l.user_id = ?1) AS liked,
    (SELECT COUNT(*) FROM likes l JOIN follows f ON f.user_id = l.user_id AND f.follower_id = ?1 WHERE l.post_id = p.id) AS friends`;
  const open = `p.removed = 0 AND p.visibility = 'public' AND ${NOT_BLOCKED}`;
  const [acts, follows, groups, recent, shared] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT genre, user_id, w FROM (SELECT p.genre, p.user_id, 3 AS w FROM likes l JOIN posts p ON p.id = l.post_id WHERE l.user_id = ?1 ORDER BY l.created_at DESC LIMIT 150)
      UNION ALL SELECT genre, user_id, 2 FROM (SELECT DISTINCT p.id, p.genre, p.user_id FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.user_id = ?1 LIMIT 80)
      UNION ALL SELECT genre, user_id, 4 FROM (SELECT p.genre, p.user_id FROM posts m JOIN posts p ON p.id = m.parent_id WHERE m.user_id = ?1 LIMIT 50)
      UNION ALL SELECT genre, user_id, 2 FROM (SELECT genre, user_id FROM posts WHERE user_id = ?1 ORDER BY created_at DESC LIMIT 30)`).bind(me),
    db.prepare("SELECT user_id FROM follows WHERE follower_id = ?1 LIMIT 1000").bind(me),
    db.prepare("SELECT group_id FROM group_members WHERE user_id = ?1 LIMIT 200").bind(me),
    db.prepare(`SELECT ${pick} FROM posts p WHERE ${open} ORDER BY p.created_at DESC LIMIT 600`).bind(me),
    db.prepare(`SELECT ${pick} FROM posts p WHERE ${open} AND p.id IN (SELECT l.post_id FROM follows f JOIN likes l ON l.user_id = f.user_id WHERE f.follower_id = ?1 ORDER BY l.created_at DESC LIMIT 100)`).bind(me),
  ]);
  const taste: Taste = { genres: new Map(), artists: new Map(), follows: new Set(follows.results.map((r) => r.user_id as string)), groups: new Set(groups.results.map((r) => r.group_id as string)) };
  for (const { genre, user_id, w } of acts.results as { genre: string; user_id: string; w: number }[]) {
    if (genre) taste.genres.set(genreKey(genre), (taste.genres.get(genreKey(genre)) ?? 0) + w);
    if (user_id !== me) taste.artists.set(user_id, (taste.artists.get(user_id) ?? 0) + w);
  }
  const songs = [...new Map([...recent.results, ...shared.results].map((r) => [r.id, r as Candidate])).values()];
  const order = rank(songs, taste, me, now()), ids = order.slice(offset, offset + PAGE);
  const { results } = await db.prepare(`SELECT ${COLUMNS} ${FROM} WHERE p.id IN (SELECT value FROM json_each(?2)) AND ${open}`).bind(me, JSON.stringify(ids)).all<Row & { id: string }>();
  return { posts: ids.flatMap((id) => results.filter((r) => r.id === id)).map(shape), next: order.length > offset + PAGE ? offset + PAGE : null };
}

async function visible(c: Ctx) {
  const id = c.req.param("id")!;
  const uid = c.get("user")?.id ?? "";
  const row = await c.env.DB.prepare(
    `SELECT ${COLUMNS} ${FROM} WHERE p.id = ?2 AND p.removed = 0 AND (p.visibility != 'private' OR p.user_id = ?1) AND ${NOT_BLOCKED}`,
  ).bind(uid, id).first<Row & { user_id: string; title: string }>();
  return row ?? fail(404, "That track isn't available.");
}

const canManage = (c: Ctx, user: User, ownerId: string) => user.id === ownerId || isAdmin(c.env, user);

export const postRoutes = new Hono<App>()
  .get("/feed", async (c) => {
    const tab = c.req.query("tab");
    if (tab === "foryou") return c.json(await forYou(c, need(c).id));
    if (tab === "following") {
      const u = need(c);
      return c.json(await listPosts(c, "p.user_id = ?1 OR p.user_id IN (SELECT user_id FROM follows WHERE follower_id = ?1) OR p.group_id IN (SELECT group_id FROM group_members WHERE user_id = ?2)", [u.id]));
    }
    if (tab === "liked") {
      const u = need(c);
      return c.json(await listPosts(c, "p.id IN (SELECT post_id FROM likes WHERE user_id = ?2)", [u.id]));
    }
    const genre = c.req.query("genre");
    if (tab === "fresh") return c.json(await listPosts(c, genre ? "p.genre = ?2" : "1", genre ? [genre] : []));
    // Recent activity, divided by age, so new tracks get a turn. Plays are capped by how many people reacted, so replaying a song can't push it up. No paid placement.
    const score = `(p.likes * 3 + p.comments * 4 + p.forks * 6 + MIN(p.plays, 50 + 20 * (p.likes + p.comments + p.forks)) * 0.2 + 2) / ((${now()} - p.created_at) / 3600000.0 + 6)`;
    return c.json(await listPosts(c, genre ? "p.genre = ?2" : "1", genre ? [genre] : [], `${score} DESC`));
  })
  .get("/search", async (c) => {
    const q = (c.req.query("q") ?? "").trim().slice(0, 60);
    if (!q) return c.json({ posts: [], next: null, users: [], groups: [] });
    const [posts, users, groups] = await Promise.all([
      listPosts(c, "p.title LIKE ?2 ESCAPE '\\' OR p.genre LIKE ?2 ESCAPE '\\' OR u.username LIKE ?2 ESCAPE '\\'", [like(q)], "p.likes DESC, p.created_at DESC"),
      c.env.DB.prepare("SELECT id, username, display_name, avatar_id FROM users WHERE banned = 0 AND (username LIKE ?1 ESCAPE '\\' OR display_name LIKE ?1 ESCAPE '\\') LIMIT 12").bind(like(q)).all(),
      c.env.DB.prepare("SELECT slug, name, about, kind FROM groups WHERE name LIKE ?1 ESCAPE '\\' LIMIT 12").bind(like(q)).all(),
    ]);
    return c.json({ ...posts, users: users.results, groups: groups.results });
  })
  .post("/posts", async (c) => {
    const u = need(c);
    const b = await body(c, z.object({
      title: clean(z.string().trim().min(1).max(100)),
      body: clean(z.string().trim().max(4000)).default(""),
      genre: clean(z.string().trim().max(30)).default(""),
      audio_id: z.string().max(40),
      cover_id: z.string().max(40).nullish(),
      duration: z.number().positive().max(3600),
      peaks: z.array(z.number().min(0).max(1)).min(8).max(200),
      bpm: z.number().min(20).max(400).nullish(),
      song_key: z.string().max(20).nullish(),
      visibility: z.enum(["public", "unlisted", "private"]),
      group_id: z.string().max(40).nullish(),
      parent_id: z.string().max(40).nullish(),
      source: opsSchema.nullish(),
      source_assets: z.array(z.string()).max(400).default([]),
      rights: z.literal(true),
    }));
    const source = b.source ? JSON.stringify(b.source) : null;
    if (source && source.length > 1_500_000) fail(413, "This project is too large to share for remixing. Post it without remixing turned on.");
    if (b.group_id && !(await c.env.DB.prepare("SELECT 1 FROM group_members WHERE group_id = ? AND user_id = ?").bind(b.group_id, u.id).first())) fail(403, "Join that group before posting to it.");
    const parent = b.parent_id
      ? await c.env.DB.prepare("SELECT id, user_id FROM posts WHERE id = ? AND removed = 0").bind(b.parent_id).first<{ id: string; user_id: string }>()
      : null;
    const id = newId();
    await c.env.DB.prepare(
      `INSERT INTO posts (id, user_id, group_id, title, body, genre, audio_id, cover_id, hue, duration, peaks, bpm, song_key, source_json, parent_id, visibility, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    ).bind(id, u.id, b.group_id ?? null, b.title, b.body, b.genre, b.audio_id, b.cover_id ?? null, Math.floor(Math.random() * 8), b.duration,
      JSON.stringify(b.peaks), b.bpm ?? null, b.song_key ?? null, source, parent?.id ?? null, b.visibility, now()).run();
    try {
      await addRefs(c, b.cover_id ? [b.audio_id, b.cover_id] : [b.audio_id], "post", id);
      if (source) await addRefs(c, b.source_assets, "source", id);
    } catch (e) {
      await deletePost(c.env, id);
      throw e;
    }
    if (parent) {
      await c.env.DB.prepare("UPDATE posts SET forks = forks + 1 WHERE id = ?").bind(parent.id).run();
      await notify(c.env, parent.user_id, u.id, "remix", id, b.title);
    }
    return c.json({ id });
  })
  .get("/posts/:id", async (c) => {
    const p = await visible(c);
    const mine = c.get("user")?.id ?? "";
    const [comments, remixes, artist, theirs, near] = await Promise.all([
      c.env.DB.prepare(
        `SELECT c.id, c.body, c.at_sec, c.created_at, u.id AS user_id, u.username, u.display_name, u.avatar_id
         FROM comments c JOIN users u ON u.id = c.user_id
         WHERE c.post_id = ?2 AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id = ?1 AND b.blocked_id = c.user_id) OR (b.user_id = c.user_id AND b.blocked_id = ?1))
         ORDER BY c.created_at LIMIT 300`,
      ).bind(mine, c.req.param("id")).all(),
      listPosts(c, "p.parent_id = ?2", [c.req.param("id")]),
      c.env.DB.prepare("SELECT bio, (SELECT COUNT(*) FROM follows f JOIN users f2 ON f2.id = f.follower_id WHERE f.user_id = ?1 AND f2.banned = 0 AND NOT EXISTS (SELECT 1 FROM blocks b WHERE (b.user_id = ?2 AND b.blocked_id = f2.id) OR (b.user_id = f2.id AND b.blocked_id = ?2))) AS followers, EXISTS (SELECT 1 FROM follows WHERE user_id = ?1 AND follower_id = ?2) AS followed FROM users WHERE id = ?1").bind(p.user_id, mine).first(),
      listPosts(c, "p.user_id = ?2 AND p.id != ?3", [p.user_id, c.req.param("id")]),
      listPosts(c, "p.genre = ?2 AND p.genre != '' AND p.user_id != ?3", [p.genre, p.user_id]),
    ]);
    return c.json({ post: shape(p), comments: comments.results, remixes: remixes.posts, artist, theirs: theirs.posts.slice(0, 5), near: near.posts.slice(0, 5) });
  })
  .patch("/posts/:id", async (c) => {
    const u = need(c);
    const id = c.req.param("id");
    const p = await c.env.DB.prepare("SELECT user_id, audio_id, cover_id, title, body, genre, visibility FROM posts WHERE id = ? AND removed = 0")
      .bind(id).first<{ user_id: string; audio_id: string; cover_id: string | null; title: string; body: string; genre: string; visibility: string }>();
    if (!p || p.user_id !== u.id) return fail(404, "Track not found.");
    const b = await body(c, z.object({
      title: clean(z.string().trim().min(1).max(100)).optional(),
      body: clean(z.string().trim().max(4000)).optional(),
      genre: clean(z.string().trim().max(30)).optional(),
      cover_id: z.string().max(40).nullish(),
      visibility: z.enum(["public", "unlisted", "private"]).optional(),
    }));
    const swap = b.cover_id !== undefined && b.cover_id !== p.cover_id, cover = swap ? b.cover_id! : p.cover_id;
    if (swap && cover) await addRefs(c, [cover], "post", id);
    // Lets go of a file only if the song isn't using it, whichever of two edits at once came last.
    const unref = (asset: string | null) => c.env.DB.prepare("DELETE FROM asset_refs WHERE asset_id = ?1 AND kind = 'post' AND ref_id = ?2 AND NOT EXISTS (SELECT 1 FROM posts WHERE id = ?2 AND (audio_id = ?1 OR cover_id = ?1))").bind(asset, id);
    const tidy = (asset: string | null) => (asset ? collect(c.env, [asset]).catch((e) => console.error(e)) : undefined);
    let saved = false;
    try {
      const [r] = await c.env.DB.batch([
        c.env.DB.prepare("UPDATE posts SET title = ?1, body = ?2, genre = ?3, visibility = ?4, cover_id = CASE WHEN ?5 THEN ?6 ELSE cover_id END WHERE id = ?7 AND (NOT ?5 OR cover_id IS ?8)")
          .bind(b.title ?? p.title, b.body ?? p.body, b.genre ?? p.genre, b.visibility ?? p.visibility, swap ? 1 : 0, cover, id, p.cover_id),
        ...(swap ? [unref(p.cover_id)] : []),
      ]);
      saved = !!r.meta.changes;
    } finally {
      if (swap && !saved && cover) { await unref(cover).run(); await tidy(cover); }
    }
    if (!saved) fail(409, "This track was just changed somewhere else. Try again.");
    if (swap) await tidy(p.cover_id);
    return c.json({ ok: true });
  })
  .delete("/posts/:id", async (c) => {
    const u = need(c);
    const p = await c.env.DB.prepare("SELECT user_id FROM posts WHERE id = ?").bind(c.req.param("id")).first<{ user_id: string }>();
    if (!p || !canManage(c, u, p.user_id)) return fail(404, "Track not found.");
    await deletePost(c.env, c.req.param("id"));
    return c.json({ ok: true });
  })
  .get("/posts/:id/source", async (c) => {
    need(c);
    const p = await visible(c);
    const row = await c.env.DB.prepare("SELECT source_json FROM posts WHERE id = ?").bind(c.req.param("id")).first<{ source_json: string | null }>();
    if (!row?.source_json) return fail(403, "The artist hasn't opened this track for remixing.");
    return c.json({ title: p.title, ops: JSON.parse(row.source_json) });
  })
  .post("/posts/:id/play", async (c) => {
    await c.env.DB.prepare("UPDATE posts SET plays = plays + 1 WHERE id = ? AND removed = 0").bind(c.req.param("id")).run();
    return c.json({ ok: true });
  })
  .post("/posts/:id/like", async (c) => {
    const u = need(c);
    const p = await visible(c);
    const id = c.req.param("id");
    const del = await c.env.DB.prepare("DELETE FROM likes WHERE post_id = ? AND user_id = ?").bind(id, u.id).run();
    const liked = !del.meta.changes;
    if (liked) await c.env.DB.prepare("INSERT OR IGNORE INTO likes (post_id, user_id, created_at) VALUES (?,?,?)").bind(id, u.id, now()).run();
    const row = await c.env.DB.prepare("UPDATE posts SET likes = (SELECT COUNT(*) FROM likes WHERE post_id = ?1) WHERE id = ?1 RETURNING likes").bind(id).first<{ likes: number }>();
    if (liked) await notify(c.env, p.user_id, u.id, "like", id, p.title);
    return c.json({ liked, likes: row?.likes ?? 0 });
  })
  .post("/posts/:id/comments", async (c) => {
    const u = need(c);
    const p = await visible(c);
    const b = await body(c, z.object({ body: clean(z.string().trim().min(1).max(1000)), at_sec: z.number().min(0).max(3600).nullish() }));
    const id = c.req.param("id");
    await c.env.DB.batch([
      c.env.DB.prepare("INSERT INTO comments (id, post_id, user_id, body, at_sec, created_at) VALUES (?,?,?,?,?,?)").bind(newId(), id, u.id, b.body, b.at_sec ?? null, now()),
      c.env.DB.prepare("UPDATE posts SET comments = comments + 1 WHERE id = ?").bind(id),
    ]);
    await notify(c.env, p.user_id, u.id, "comment", id, b.body.slice(0, 120));
    return c.json({ ok: true });
  })
  .delete("/comments/:id", async (c) => {
    const u = need(c);
    const row = await c.env.DB.prepare("SELECT c.user_id, c.post_id, p.user_id AS owner FROM comments c JOIN posts p ON p.id = c.post_id WHERE c.id = ?")
      .bind(c.req.param("id")).first<{ user_id: string; post_id: string; owner: string }>();
    if (!row || !(canManage(c, u, row.user_id) || row.owner === u.id)) return fail(404, "Comment not found.");
    await c.env.DB.batch([
      c.env.DB.prepare("DELETE FROM comments WHERE id = ?").bind(c.req.param("id")),
      c.env.DB.prepare("UPDATE posts SET comments = MAX(0, comments - 1) WHERE id = ?").bind(row.post_id),
    ]);
    return c.json({ ok: true });
  });
