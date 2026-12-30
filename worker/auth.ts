import { Hono } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { z } from "zod";
import { type App, type Ctx, SESSION_COOKIE, body, clean, clientIp, fail, isAdmin, need, newId, now, randomHex, safeEqual, sha256 } from "./lib.ts";
import { addRefs, collect, dropRefs } from "./storage.ts";
import { sendLink, useToken } from "./email.ts";
import { deletePost } from "./posts.ts";
import { deleteProject } from "./projects.ts";

/*
 * The browser stretches the password (PBKDF2, 600k rounds, salted by username) and sends only the
 * 256-bit result, so a leaked database still costs 600k rounds per guess while this Worker stays
 * inside the free plan's CPU budget. Usernames are therefore permanent.
 */
const username = z.string().regex(/^[a-zA-Z0-9_]{3,24}$/, "use 3–24 letters, numbers or underscores");
const key = z.string().regex(/^[0-9a-f]{64}$/);
const hashKey = (salt: string, k: string) => sha256(`${salt}:${k}`);
const email = z.string().trim().toLowerCase().max(200).pipe(z.union([z.literal(""), z.email("that email doesn't look right")]));
const YEAR = 365 * 86400_000;

/** `hash` is the password hash that was just checked, so a password changed in the same moment wins. */
async function startSession(c: Ctx, userId: string, hash: string) {
  const token = randomHex(32);
  const made = await c.env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at) SELECT ?, id, ? FROM users WHERE id = ? AND pass_hash = ?").bind(await sha256(token), now() + YEAR, userId, hash).run();
  if (!made.meta.changes) fail(401, "Wrong username or password.");
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true, sameSite: "Lax", path: "/", maxAge: YEAR / 1000, secure: new URL(c.req.url).protocol === "https:",
  });
}
const throttle = async (c: Ctx) => {
  if (!(await c.env.AUTH_LIMIT.limit({ key: clientIp(c) })).success) fail(429, "Too many attempts. Wait a minute and try again.");
};

export const authRoutes = new Hono<App>()
  .get("/me", async (c) => {
    const u = c.get("user");
    if (!u) return c.json({ user: null });
    const row = await c.env.DB.prepare(
      `SELECT bio, tip_url, advanced, email, email_ok, (SELECT COUNT(*) FROM notifications WHERE user_id = ?1 AND read = 0) AS unread,
        (SELECT COUNT(*) FROM messages WHERE to_id = ?1 AND read = 0) AS unread_messages FROM users WHERE id = ?1`,
    ).bind(u.id).first();
    return c.json({ user: { ...u, ...row, admin: isAdmin(c.env, u) } });
  })
  .get("/blocks", async (c) => {
    const u = need(c);
    const { results } = await c.env.DB.prepare(
      "SELECT u.id, u.username, u.display_name, u.avatar_id FROM blocks b JOIN users u ON u.id = b.blocked_id WHERE b.user_id = ? AND u.banned = 0 ORDER BY u.username",
    ).bind(u.id).all();
    return c.json(results);
  })
  .post("/signup", async (c) => {
    await throttle(c);
    const b = await body(c, z.object({ username: clean(username), key, email: email.default(""), agree: z.literal(true) }));
    const id = newId();
    const salt = randomHex(16), hash = await hashKey(salt, b.key);
    const res = await c.env.DB.prepare(
      "INSERT INTO users (id, username, display_name, pass_salt, pass_hash, recovery_hash, email, created_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT DO NOTHING",
    ).bind(id, b.username, b.username, salt, hash, "", b.email, now()).run();
    if (!res.meta.changes) fail(409, "That username is taken.");
    await startSession(c, id, hash);
    if (b.email) c.executionCtx.waitUntil(sendLink(c, "confirm", { id, username: b.username, email: b.email }));
    return c.json({ ok: true });
  })
  /** Adds, changes or (when empty) removes the email. Needs the password, because the email can replace it. */
  .post("/email", async (c) => {
    await throttle(c);
    const u = need(c);
    const b = await body(c, z.object({ key, email }));
    const row = await c.env.DB.prepare("SELECT pass_salt, pass_hash FROM users WHERE id = ?").bind(u.id).first<{ pass_salt: string; pass_hash: string }>();
    if (!row || !safeEqual(row.pass_hash, await hashKey(row.pass_salt, b.key))) return fail(401, "Wrong password.");
    await c.env.DB.prepare("UPDATE users SET email_ok = CASE WHEN email = ?1 THEN email_ok ELSE 0 END, email = ?1 WHERE id = ?2").bind(b.email, u.id).run();
    if (b.email && !(await sendLink(c, "confirm", { ...u, email: b.email }))) fail(429, "Saved, but the email couldn't be sent. Try again in a minute.");
    return c.json({ ok: true });
  })
  .post("/email/confirm", async (c) => {
    await throttle(c);
    const { token } = await body(c, z.object({ token: key }));
    const t = await useToken(c, "confirm", token);
    if (!t) return fail(400, "This link has expired or was already used.");
    await c.env.DB.prepare("UPDATE users SET email_ok = 1 WHERE id = ? AND email = ?").bind(t.user_id, t.email).run();
    return c.json({ ok: true });
  })
  /** Always answers the same and at the same speed, so it can't be used to find out who has an account or what their email is. */
  .post("/forgot", async (c) => {
    await throttle(c);
    const { who } = await body(c, z.object({ who: z.string().trim().toLowerCase().min(3).max(200) }));
    c.executionCtx.waitUntil((async () => {
      const { results } = await c.env.DB.prepare("SELECT id, username, email FROM users WHERE (username = ?1 OR email = ?1) AND email != '' AND email_ok = 1 AND banned = 0 LIMIT 5").bind(who).all<{ id: string; username: string; email: string }>();
      for (const u of results) await sendLink(c, "reset", u);
    })());
    return c.json({ ok: true });
  })
  .post("/reset", async (c) => {
    await throttle(c);
    const b = await body(c, z.object({ token: key, key }));
    const t = await useToken(c, "reset", b.token);
    if (!t) return fail(400, "This link has expired or was already used.");
    const salt = randomHex(16), hash = await hashKey(salt, b.key);
    await c.env.DB.batch([
      c.env.DB.prepare("UPDATE users SET pass_salt = ?, pass_hash = ? WHERE id = ?").bind(salt, hash, t.user_id),
      c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(t.user_id),
      c.env.DB.prepare("UPDATE email_tokens SET used = 1 WHERE user_id = ? AND kind = 'reset'").bind(t.user_id),
    ]);
    await startSession(c, t.user_id, hash);
    return c.json({ ok: true });
  })
  // Optional, from Settings. Making a new code replaces the old one; an empty hash never matches.
  .post("/recovery-code", async (c) => {
    await throttle(c);
    const u = need(c);
    const { key: k } = await body(c, z.object({ key }));
    const row = await c.env.DB.prepare("SELECT pass_salt, pass_hash FROM users WHERE id = ?").bind(u.id).first<{ pass_salt: string; pass_hash: string }>();
    if (!row || !safeEqual(row.pass_hash, await hashKey(row.pass_salt, k))) fail(401, "Wrong password.");
    const code = randomHex(16);
    await c.env.DB.prepare("UPDATE users SET recovery_hash = ? WHERE id = ?").bind(await sha256(code), u.id).run();
    return c.json({ code });
  })
  .post("/password", async (c) => {
    await throttle(c);
    const u = need(c);
    const b = await body(c, z.object({ key, new_key: key }));
    const row = await c.env.DB.prepare("SELECT pass_salt, pass_hash FROM users WHERE id = ?").bind(u.id).first<{ pass_salt: string; pass_hash: string }>();
    if (!row || !safeEqual(row.pass_hash, await hashKey(row.pass_salt, b.key))) return fail(401, "Wrong password.");
    const salt = randomHex(16), hash = await hashKey(salt, b.new_key);
    const [saved] = await c.env.DB.batch([
      c.env.DB.prepare("UPDATE users SET pass_salt = ?, pass_hash = ? WHERE id = ? AND pass_hash = ?").bind(salt, hash, u.id, row.pass_hash),
      c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?1 AND token_hash != ?2 AND EXISTS (SELECT 1 FROM users WHERE id = ?1 AND pass_hash = ?3)").bind(u.id, await sha256(getCookie(c, SESSION_COOKIE)!), hash),
    ]);
    if (!saved.meta.changes) fail(409, "Your password was just changed somewhere else.");
    return c.json({ ok: true });
  })
  .post("/login", async (c) => {
    await throttle(c);
    const b = await body(c, z.object({ username, key }));
    const u = await c.env.DB.prepare("SELECT id, pass_salt, pass_hash, banned FROM users WHERE username = ?").bind(b.username)
      .first<{ id: string; pass_salt: string; pass_hash: string; banned: number }>();
    if (!u || !safeEqual(u.pass_hash, await hashKey(u.pass_salt, b.key))) return fail(401, "Wrong username or password.");
    if (u.banned) fail(403, "This account has been suspended.");
    await startSession(c, u.id, u.pass_hash);
    return c.json({ ok: true });
  })
  .post("/recover", async (c) => {
    await throttle(c);
    const b = await body(c, z.object({ username, code: z.string().max(80), key }));
    const salt = randomHex(16), hash = await hashKey(salt, b.key);
    const u = await c.env.DB.prepare(
      "UPDATE users SET pass_salt = ?, pass_hash = ?, recovery_hash = '' WHERE username = ? AND recovery_hash = ? RETURNING id",
    ).bind(salt, hash, b.username, await sha256(b.code.replace(/[^0-9a-f]/gi, "").toLowerCase())).first<{ id: string }>();
    if (!u) return fail(401, "That username and recovery code don't match.");
    await c.env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(u.id).run();
    await startSession(c, u.id, hash);
    return c.json({ ok: true });
  })
  .post("/logout", async (c) => {
    const token = getCookie(c, SESSION_COOKIE);
    if (token) await c.env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?").bind(await sha256(token)).run();
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.json({ ok: true });
  })
  .patch("/me", async (c) => {
    const u = need(c);
    const b = await body(c, z.object({
      display_name: clean(z.string().trim().min(1).max(40)),
      bio: clean(z.string().trim().max(400)),
      tip_url: z.union([z.literal(""), z.url({ protocol: /^https$/ }).max(200)]),
      avatar_id: z.string().max(40).nullable(),
    }));
    if (b.avatar_id !== u.avatar_id) {
      if (b.avatar_id) await addRefs(c, [b.avatar_id], "avatar", u.id);
      if (u.avatar_id) {
        await c.env.DB.prepare("DELETE FROM asset_refs WHERE asset_id = ? AND kind = 'avatar' AND ref_id = ?").bind(u.avatar_id, u.id).run();
        await collect(c.env, [u.avatar_id]);
      }
    }
    await c.env.DB.prepare("UPDATE users SET display_name = ?, bio = ?, tip_url = ?, avatar_id = ? WHERE id = ?")
      .bind(b.display_name, b.bio, b.tip_url, b.avatar_id, u.id).run();
    return c.json({ ok: true });
  })
  .patch("/me/advanced", async (c) => {
    const u = need(c);
    const { on } = await body(c, z.object({ on: z.boolean() }));
    await c.env.DB.prepare("UPDATE users SET advanced = ? WHERE id = ?").bind(on ? 1 : 0, u.id).run();
    return c.json({ ok: true });
  })
  .delete("/me", async (c) => {
    const u = need(c);
    const { key: k } = await body(c, z.object({ key }));
    const row = await c.env.DB.prepare("SELECT pass_salt, pass_hash FROM users WHERE id = ?").bind(u.id).first<{ pass_salt: string; pass_hash: string }>();
    if (!row || !safeEqual(row.pass_hash, await hashKey(row.pass_salt, k))) fail(401, "Wrong password.");
    const posts = await c.env.DB.prepare("SELECT id FROM posts WHERE user_id = ?").bind(u.id).all<{ id: string }>();
    for (const p of posts.results) await deletePost(c.env, p.id);
    const projects = await c.env.DB.prepare("SELECT id FROM projects WHERE owner_id = ?").bind(u.id).all<{ id: string }>();
    for (const p of projects.results) await deleteProject(c.env, p.id);
    await dropRefs(c.env, ["avatar"], u.id);
    // Files other people still use in shared projects or remixes would vanish with the account, so
    // the row is anonymised instead of deleted when any remain.
    const left = await c.env.DB.prepare("SELECT 1 FROM assets a JOIN asset_refs r ON r.asset_id = a.id WHERE a.user_id = ?").bind(u.id).first();
    if (left) {
      await c.env.DB.batch([
        c.env.DB.prepare("UPDATE users SET username = ?1, display_name = 'Deleted user', bio = '', tip_url = '', avatar_id = NULL, pass_hash = '', recovery_hash = '', email = '', email_ok = 0, banned = 1 WHERE id = ?2").bind(`deleted_${u.id.slice(0, 12)}`, u.id),
        ...["sessions", "likes", "comments", "blocks", "project_members", "group_members", "notifications", "email_tokens"].map((t) => c.env.DB.prepare(`DELETE FROM ${t} WHERE user_id = ?`).bind(u.id)),
        c.env.DB.prepare("DELETE FROM follows WHERE user_id = ?1 OR follower_id = ?1").bind(u.id),
        c.env.DB.prepare("DELETE FROM messages WHERE from_id = ?1 OR to_id = ?1").bind(u.id),
        c.env.DB.prepare("DELETE FROM groups WHERE owner_id = ?").bind(u.id),
      ]);
    } else {
      const mine = await c.env.DB.prepare("SELECT id FROM assets WHERE user_id = ?").bind(u.id).all<{ id: string }>();
      await collect(c.env, mine.results.map((a) => a.id));
      await c.env.DB.prepare("DELETE FROM users WHERE id = ?").bind(u.id).run();
    }
    deleteCookie(c, SESSION_COOKIE, { path: "/" });
    return c.json({ ok: true });
  });
