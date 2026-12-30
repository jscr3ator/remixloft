import { type Ctx, now, randomHex, sha256 } from "./lib.ts";

const HOUR = 3600_000, DAY = 24 * HOUR;
const LETTERS = {
  confirm: { life: 3 * DAY, subject: "Confirm your email for Remixloft", line: (u: string) => `Confirm this email for ${u} on Remixloft, so you can use it if you forget your password.`, button: "Confirm email", lasts: "The link works for 3 days." },
  reset: { life: HOUR, subject: "Reset your Remixloft password", line: (u: string) => `Someone asked to reset the password for ${u} on Remixloft.`, button: "Choose a new password", lasts: "The link works once, for an hour." },
};

/** Sends a link, unless the same one went to the same person in the last minute. Says whether it went out. */
export async function sendLink(c: Ctx, kind: keyof typeof LETTERS, u: { id: string; username: string; email: string }): Promise<boolean> {
  const token = randomHex(32), hash = await sha256(token), t = now(), k = LETTERS[kind];
  const made = await c.env.DB.prepare(
    `INSERT INTO email_tokens (token_hash, user_id, kind, email, created_at, expires_at) SELECT ?1, ?2, ?3, ?4, ?5, ?6
     WHERE NOT EXISTS (SELECT 1 FROM email_tokens WHERE user_id = ?2 AND kind = ?3 AND email = ?4 AND created_at > ?5 - 60000)`,
  ).bind(hash, u.id, kind, u.email, t, t + k.life).run();
  if (!made.meta.changes) return false;
  // Everything after # stays in the browser, so the token never reaches a server log.
  const link = `${new URL(c.req.url).origin}/${kind}#${u.username}.${token}`;
  const end = `${k.lasts} If this wasn't you, ignore this email.`;
  try {
    await c.env.EMAIL.send({
      from: { email: "noreply@remixloft.com", name: "Remixloft" }, to: u.email, subject: k.subject,
      text: `${k.line(u.username)}\n\n${link}\n\n${end}`,
      html: `<div style="font:16px/1.5 system-ui,sans-serif;color:#111;max-width:480px"><p>${k.line(`<b>${u.username}</b>`)}</p><p><a href="${link}" style="display:inline-block;background:#111;color:#fff;padding:10px 18px;border-radius:8px;text-decoration:none">${k.button}</a></p><p style="color:#666;font-size:14px">${end}</p></div>`,
    });
    return true;
  } catch (e) {
    console.error("email failed", (e as { code?: string }).code ?? (e as Error).name);
    return false;
  }
}

/** Uses up a link. Only one request can win, and only while the account still has the address it was sent to. */
export const useToken = async (c: Ctx, kind: keyof typeof LETTERS, token: string) =>
  c.env.DB.prepare(
    `UPDATE email_tokens SET used = 1 WHERE token_hash = ?1 AND kind = ?2 AND used = 0 AND expires_at > ?3
     AND EXISTS (SELECT 1 FROM users u WHERE u.id = email_tokens.user_id AND u.email = email_tokens.email AND u.banned = 0) RETURNING user_id, email`,
  ).bind(await sha256(token), kind, now()).first<{ user_id: string; email: string }>();
