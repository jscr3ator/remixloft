import type { Context, MiddlewareHandler } from "hono";
import { exports } from "cloudflare:workers";
import { HTTPException } from "hono/http-exception";
import { getCookie } from "hono/cookie";
import type { z } from "zod";
import { badWord, hidden } from "./words.ts";

export type User = {
  id: string;
  username: string;
  display_name: string;
  avatar_id: string | null;
  bytes: number;
};
export type App = { Bindings: Env; Variables: { user: User | null } };
export type Ctx = Context<App>;

export const now = () => Date.now();
export const newId = () => crypto.randomUUID().replaceAll("-", "").slice(0, 20);
export const fail = (status: 400 | 401 | 403 | 404 | 409 | 411 | 413 | 429 | 507, message: string): never => {
  throw new HTTPException(status, { message });
};

const hex = (b: ArrayBuffer | Uint8Array) => Array.from(new Uint8Array(b as ArrayBuffer), (x) => x.toString(16).padStart(2, "0")).join("");
export const randomHex = (bytes: number) => hex(crypto.getRandomValues(new Uint8Array(bytes)));
export const sha256 = async (s: string) => hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s)));

export const safeEqual = (a: string, b: string) => {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
};

export const isAdmin = (env: Env, u: User | null) =>
  !!u && env.ADMIN_USERNAMES.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean).includes(u.username.toLowerCase());

export const SESSION_COOKIE = "sid";

/** Loads the signed-in user, rejects cross-site writes and rate-limits all writes. */
export const session: MiddlewareHandler<App> = async (c, next) => {
  const token = getCookie(c, SESSION_COOKIE);
  const user = token
    ? await c.env.DB.prepare(
        `SELECT u.id, u.username, u.display_name, u.avatar_id, u.bytes FROM sessions s JOIN users u ON u.id = s.user_id
         WHERE s.token_hash = ? AND s.expires_at > ? AND u.banned = 0`,
      ).bind(await sha256(token), now()).first<User>()
    : null;
  c.set("user", user);

  if (c.req.method !== "GET" && c.req.method !== "HEAD") {
    if (c.req.header("origin") !== new URL(c.req.url).origin) fail(403, "Cross-site request blocked.");
    const { success } = await c.env.WRITE_LIMIT.limit({ key: user?.id ?? clientIp(c) });
    if (!success) fail(429, "You're going a bit fast. Try again in a minute.");
  }
  await next();
};

export const clientIp = (c: Ctx) => c.req.header("cf-connecting-ip") ?? "local";
export const need = (c: Ctx): User => c.get("user") ?? fail(401, "Sign in to do that.");

export async function body<T extends z.ZodType>(c: Ctx, schema: T): Promise<z.infer<T>> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return fail(400, issue ? `${issue.path.join(".") || "Request"}: ${issue.message}` : "Invalid request.");
  }
  return parsed.data;
}

/** Text other people can see: refuses slurs and sexual words. */
export const clean = <T extends z.ZodType<string>>(schema: T) => schema.superRefine((s, c) => {
  const w = badWord(s);
  if (w) c.addIssue({ code: "custom", message: `“${hidden(w)}” isn't allowed here.` });
});

export const like = (q: string) => `%${q.replace(/[\\%_]/g, "\\$&")}%`;

export const isBlocked = async (env: Env, a: string, b: string) =>
  !!(await env.DB.prepare("SELECT 1 FROM blocks WHERE (user_id = ?1 AND blocked_id = ?2) OR (user_id = ?2 AND blocked_id = ?1)").bind(a, b).first());

export async function push(userId: string, event: string) {
  await exports.UserHub.getByName(userId).push(event);
}

export async function notify(env: Env, to: string, actor: string, type: string, ref: string | null = null, text: string | null = null) {
  if (to === actor || (await isBlocked(env, to, actor))) return;
  await env.DB.prepare("INSERT INTO notifications (id, user_id, actor_id, type, ref, text, created_at) VALUES (?,?,?,?,?,?,?)")
    .bind(newId(), to, actor, type, ref, text, now()).run();
  await push(to, "notification");
}
