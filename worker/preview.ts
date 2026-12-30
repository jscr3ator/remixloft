type Song = {
  id: string; title: string; body: string; genre: string; bpm: number | null; song_key: string | null;
  cover_id: string | null; visibility: string; artist: string;
};
type Profile = { username: string; display_name: string; bio: string; avatar_id: string | null };
type Meta = { title: string; description: string; type: string; url: string; image: string | null; noindex?: boolean };

const cut = (s: string, n = 200) => {
  const one = [...s.replace(/\s+/g, " ").trim()];
  return one.length > n ? `${one.slice(0, n - 1).join("").trimEnd()}…` : one.join("");
};

async function meta(request: Request, env: Env): Promise<Meta | null> {
  const url = new URL(request.url), path = url.pathname;
  if (path.startsWith("/track/")) {
    const match = /^\/track\/([^/]+)\/?$/.exec(path);
    if (!match) return null;
    let id = match[1];
    try { id = decodeURIComponent(id); } catch { return null; }
    const row = await env.DB.prepare(
      `SELECT p.id, p.title, p.body, p.genre, p.bpm, p.song_key, (SELECT id FROM assets WHERE id = p.cover_id AND mime LIKE 'image/%') AS cover_id, p.visibility, u.display_name AS artist
       FROM posts p JOIN users u ON u.id = p.user_id
       WHERE p.id = ? AND p.removed = 0 AND p.visibility IN ('public', 'unlisted') AND u.banned = 0`,
    ).bind(id).first<Song>();
    if (!row) return null;
    const facts = [row.genre, row.bpm ? `${Math.round(row.bpm)} BPM` : "", row.song_key].filter(Boolean).join(" · ");
    return {
      title: `${row.title} by ${row.artist}`,
      description: cut(row.body) || facts,
      type: "music.song",
      url: `${url.origin}/track/${encodeURIComponent(row.id)}`,
      image: row.cover_id ? `${url.origin}/api/assets/${encodeURIComponent(row.cover_id)}` : null,
      ...(row.visibility === "unlisted" ? { noindex: true } : {}),
    };
  }
  const match = /^\/(?:@|%40)([^/]+)\/?$/.exec(path);
  if (!match) return null;
  let username = match[1];
  try { username = decodeURIComponent(username); } catch { return null; }
  const row = await env.DB.prepare(
    "SELECT username, display_name, bio, (SELECT id FROM assets WHERE id = avatar_id AND mime LIKE 'image/%') AS avatar_id FROM users WHERE username = ? AND banned = 0",
  ).bind(username).first<Profile>();
  if (!row) return null;
  return {
    title: row.display_name,
    description: cut(row.bio),
    type: "profile",
    url: `${url.origin}/@${encodeURIComponent(row.username)}`,
    image: row.avatar_id ? `${url.origin}/api/assets/${encodeURIComponent(row.avatar_id)}` : null,
  };
}

function rewrite(asset: Response, m: Meta): Response {
  const first = new HTMLRewriter()
    .on("title", { element(el) { el.setInnerContent(m.title); } })
    .on('meta[name="description"]', { element(el) { el.setAttribute("content", m.description); } })
    .on('meta[property="og:title"]', { element(el) { el.setAttribute("content", m.title); } })
    .on('meta[property="og:description"]', { element(el) { el.setAttribute("content", m.description); } })
    .on('meta[property="og:type"]', { element(el) { el.setAttribute("content", m.type); } })
    .on('meta[property="og:url"]', { element(el) { el.setAttribute("content", m.url); } })
    .on('meta[property="og:site_name"]', { element(el) { el.setAttribute("content", "Remixloft"); } })
    .on('meta[property="og:image"]', { element(el) { if (!m.image) el.remove(); } })
    .on('meta[name="twitter:card"]', { element(el) { el.setAttribute("content", m.image && m.type === "music.song" ? "summary_large_image" : "summary"); } })
    .on("head", { element(el) {
      if (m.image) el.append('<meta property="og:image" content="">', { html: true });
      if (m.noindex) el.append('<meta name="robots" content="noindex">', { html: true });
    } })
    .transform(asset);
  if (!m.image) return first;
  return new HTMLRewriter()
    .on('meta[property="og:image"]', { element(el) { el.setAttribute("content", m.image!); } })
    .transform(first);
}

const headers = (asset: Response) => {
  const h = new Headers(asset.headers);
  h.delete("etag");
  h.delete("content-length");
  h.delete("content-encoding");
  h.set("cache-control", "no-cache");
  return h;
};

export async function preview(request: Request, env: Env): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  const asset = await env.ASSETS.fetch(new Request(new URL("/", request.url).href));
  const h = headers(asset);
  let m: Meta | null = null;
  try { m = await meta(request, env); } catch { m = null; }
  if (!m || request.method === "HEAD") {
    const body = request.method === "HEAD" ? null : asset.body?.pipeThrough(new TransformStream());
    return new Response(body ?? null, { status: asset.status, statusText: asset.statusText, headers: h });
  }
  const transformed = rewrite(asset, m);
  return new Response(transformed.body, { status: transformed.status, statusText: transformed.statusText, headers: h });
}
