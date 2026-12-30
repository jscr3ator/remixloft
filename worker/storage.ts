import { Hono } from "hono";
import { type App, type Ctx, fail, need, newId, now } from "./lib.ts";

const MB = 1024 * 1024;
const MIMES = new Set(["audio/mpeg", "audio/flac", "audio/mp4", "audio/wav", "image/webp", "image/jpeg"]);

const limits = (env: Env) => ({
  cap: Number(env.STORAGE_CAP_GB) * 1024 * MB,
  quota: Number(env.USER_QUOTA_MB) * MB,
  maxFile: Number(env.MAX_FILE_MB) * MB,
});

/** Claims bytes against both limits before anything is written to R2. */
async function reserve(env: Env, userId: string, size: number) {
  const { cap, quota } = limits(env);
  const [site, mine] = await env.DB.batch([
    env.DB.prepare("UPDATE storage SET bytes = bytes + ?1 WHERE id = 1 AND locked = 0 AND (?2 = 0 OR bytes + ?1 <= ?2)").bind(size, cap),
    env.DB.prepare("UPDATE users SET bytes = bytes + ?1 WHERE id = ?2 AND bytes + ?1 <= ?3").bind(size, userId, quota),
  ]);
  const siteOk = site.meta.changes > 0;
  const mineOk = mine.meta.changes > 0;
  if (siteOk && mineOk) return;
  if (siteOk) await env.DB.prepare("UPDATE storage SET bytes = bytes - ? WHERE id = 1").bind(size).run();
  if (mineOk) await env.DB.prepare("UPDATE users SET bytes = bytes - ? WHERE id = ?").bind(size, userId).run();
  if (!mineOk) fail(413, "That would go over your cloud storage. Your project is still safe on this device.");
  fail(507, "Uploads are paused right now. Your project is still safe on this device.");
}

const release = (env: Env, userId: string, size: number) =>
  env.DB.batch([
    env.DB.prepare("UPDATE storage SET bytes = MAX(0, bytes - ?) WHERE id = 1").bind(size),
    env.DB.prepare("UPDATE users SET bytes = MAX(0, bytes - ?) WHERE id = ?").bind(size, userId),
  ]);

/** Deletes any of the given assets that nothing points at any more. */
export async function collect(env: Env, ids: string[]) {
  for (const id of new Set(ids)) {
    const gone = await env.DB.prepare(
      "DELETE FROM assets WHERE id = ?1 AND NOT EXISTS (SELECT 1 FROM asset_refs WHERE asset_id = ?1) RETURNING user_id, size",
    ).bind(id).first<{ user_id: string; size: number }>();
    if (!gone) continue;
    await env.BUCKET.delete(id);
    await release(env, gone.user_id, gone.size);
  }
}

export async function dropRefs(env: Env, kinds: string[], refId: string) {
  const ids: string[] = [];
  for (const kind of kinds) {
    const { results } = await env.DB.prepare("DELETE FROM asset_refs WHERE kind = ? AND ref_id = ? RETURNING asset_id")
      .bind(kind, refId).all<{ asset_id: string }>();
    ids.push(...results.map((r) => r.asset_id));
  }
  await collect(env, ids);
}

/** Every asset must be readable by the caller before they can attach it to something. */
export async function addRefs(c: Ctx, assetIds: string[], kind: string, refId: string) {
  const ids = [...new Set(assetIds)];
  for (const id of ids) if (!(await canRead(c, id))) fail(403, "One of those files isn't yours to use.");
  const stmt = c.env.DB.prepare("INSERT OR IGNORE INTO asset_refs (asset_id, kind, ref_id) VALUES (?,?,?)");
  if (ids.length) await c.env.DB.batch(ids.map((id) => stmt.bind(id, kind, refId)));
}

const PUBLIC_REF = `EXISTS (SELECT 1 FROM asset_refs r WHERE r.asset_id = ?1 AND (
  r.kind = 'avatar'
  OR (r.kind = 'post' AND EXISTS (SELECT 1 FROM posts p WHERE p.id = r.ref_id AND p.removed = 0 AND p.visibility != 'private'))
  OR (r.kind = 'source' AND EXISTS (SELECT 1 FROM posts p WHERE p.id = r.ref_id AND p.removed = 0 AND p.visibility != 'private' AND p.source_json IS NOT NULL))))`;

async function readAccess(c: Ctx, id: string): Promise<"public" | "private" | null> {
  const uid = c.get("user")?.id ?? "";
  const row = await c.env.DB.prepare(
    `SELECT ${PUBLIC_REF} AS pub,
      (EXISTS (SELECT 1 FROM assets WHERE id = ?1 AND user_id = ?2)
       OR EXISTS (SELECT 1 FROM asset_refs r JOIN project_members m ON m.project_id = r.ref_id
                  WHERE r.asset_id = ?1 AND r.kind = 'project' AND m.user_id = ?2)) AS mine`,
  ).bind(id, uid).first<{ pub: number; mine: number }>();
  return row?.pub ? "public" : row?.mine ? "private" : null;
}
const canRead = async (c: Ctx, id: string) => (await readAccess(c, id)) !== null;

export const storageRoutes = new Hono<App>()
  .get("/storage", async (c) => {
    const row = await c.env.DB.prepare("SELECT bytes, locked FROM storage WHERE id = 1").first<{ bytes: number; locked: number }>();
    const { cap, quota, maxFile } = limits(c.env);
    return c.json({
      used: row?.bytes ?? 0, cap, locked: !!row?.locked, quota, maxFile,
      mine: c.get("user")?.bytes ?? 0, donateUrl: c.env.DONATE_URL, contact: c.env.CONTACT_EMAIL,
    });
  })
  .put("/assets/:hash", async (c) => {
    const user = need(c);
    const hash = c.req.param("hash");
    const mime = c.req.header("content-type") ?? "";
    const size = Number(c.req.header("content-length"));
    if (!/^[0-9a-f]{64}$/.test(hash)) fail(400, "Bad file hash.");
    if (!MIMES.has(mime)) fail(400, "That file type can't be uploaded.");
    if (!Number.isSafeInteger(size) || size <= 0 || !c.req.raw.body) fail(411, "Missing file size.");
    if (size > (mime.startsWith("image/") ? MB : limits(c.env).maxFile)) fail(413, "That file is too large to upload.");

    const find = () => c.env.DB.prepare("SELECT id FROM assets WHERE user_id = ? AND hash = ?").bind(user.id, hash).first<{ id: string }>();
    const existing = await find();
    if (existing) return c.json({ id: existing.id });

    await reserve(c.env, user.id, size);
    const id = newId();
    try {
      await c.env.BUCKET.put(id, c.req.raw.body, { sha256: hash, httpMetadata: { contentType: mime } });
      const ins = await c.env.DB.prepare(
        "INSERT INTO assets (id, user_id, hash, mime, size, created_at) VALUES (?,?,?,?,?,?) ON CONFLICT DO NOTHING",
      ).bind(id, user.id, hash, mime, size, now()).run();
      if (ins.meta.changes) return c.json({ id });
    } catch {
      await c.env.BUCKET.delete(id);
      await release(c.env, user.id, size);
      return fail(400, "The upload didn't finish. Try again.");
    }
    // The same file finished uploading twice at once; keep the first copy.
    await c.env.BUCKET.delete(id);
    await release(c.env, user.id, size);
    return c.json({ id: (await find())!.id });
  })
  .get("/assets/:id", async (c) => {
    const id = c.req.param("id");
    const access = await readAccess(c, id);
    if (!access) fail(404, "File not found.");
    const obj = await c.env.BUCKET.get(id, { range: c.req.raw.headers, onlyIf: c.req.raw.headers });
    if (!obj) return fail(404, "File not found.");
    const h = new Headers({
      "accept-ranges": "bytes",
      etag: obj.httpEtag,
      "cache-control": access === "public" ? "public, max-age=3600" : "private, max-age=3600",
      "x-content-type-options": "nosniff",
    });
    obj.writeHttpMetadata(h);
    if (!("body" in obj)) return new Response(null, { status: 304, headers: h });
    const r = obj.range as { offset?: number; length?: number; suffix?: number } | undefined;
    if (c.req.header("range") && r) {
      const start = r.suffix !== undefined ? obj.size - r.suffix : (r.offset ?? 0);
      const length = r.suffix ?? r.length ?? obj.size - start;
      h.set("content-range", `bytes ${start}-${start + length - 1}/${obj.size}`);
      h.set("content-length", String(length));
      return new Response(obj.body, { status: 206, headers: h });
    }
    h.set("content-length", String(obj.size));
    return new Response(obj.body, { headers: h });
  });

/** Nightly: drop abandoned uploads and expired sessions, then recount from the source of truth. */
export async function nightly(env: Env) {
  const { results } = await env.DB.prepare(
    "SELECT id FROM assets a WHERE created_at < ? AND NOT EXISTS (SELECT 1 FROM asset_refs WHERE asset_id = a.id) LIMIT 300",
  ).bind(now() - 86400_000).all<{ id: string }>();
  await collect(env, results.map((r) => r.id));
  await env.DB.batch([
    env.DB.prepare("DELETE FROM sessions WHERE expires_at < ?").bind(now()),
    env.DB.prepare("DELETE FROM email_tokens WHERE expires_at < ?1 AND created_at < ?1").bind(now() - 86400_000),
    env.DB.prepare("DELETE FROM notifications WHERE created_at < ?").bind(now() - 90 * 86400_000),
    env.DB.prepare("UPDATE storage SET bytes = (SELECT COALESCE(SUM(size), 0) FROM assets) WHERE id = 1"),
    env.DB.prepare("UPDATE users SET bytes = (SELECT COALESCE(SUM(size), 0) FROM assets WHERE user_id = users.id)"),
  ]);
}
