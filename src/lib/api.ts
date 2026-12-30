export class ApiError extends Error {
  constructor(message: string, public status: number) { super(message); }
}
export async function api<T = unknown>(path: string, init: Omit<RequestInit, "body"> & { json?: unknown; body?: BodyInit } = {}): Promise<T> {
  const { json, ...rest } = init;
  const res = await fetch(`/api${path}`, {
    ...rest,
    method: init.method ?? (json === undefined ? "GET" : "POST"),
    ...(json === undefined ? {} : { body: JSON.stringify(json), headers: { "content-type": "application/json" } }),
  }).catch(() => { throw new ApiError("You're offline. Your projects still work on this device.", 0); });
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError((data as { error?: string } | null)?.error ?? "Something went wrong. Try again.", res.status);
  return data as T;
}

const hex = (b: ArrayBuffer) => Array.from(new Uint8Array(b), (x) => x.toString(16).padStart(2, "0")).join("");
export const sha256 = async (b: ArrayBuffer) => hex(await crypto.subtle.digest("SHA-256", b));

/** Stretches the password on this device; the server never sees it. See worker/auth.ts. */
export async function passwordKey(username: string, password: string) {
  const enc = new TextEncoder();
  const base = await crypto.subtle.importKey("raw", enc.encode(password.normalize("NFKC")), "PBKDF2", false, ["deriveBits"]);
  return hex(await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", iterations: 600_000, salt: enc.encode(`remixloft:${username.toLowerCase()}`) }, base, 256));
}

/** A WebSocket that reconnects with backoff until closed. */
export function live(path: string, onMessage: (data: string) => void, onState?: (open: boolean, code?: number) => void) {
  let ws: WebSocket, timer = 0, tries = 0, done = false;
  const ping = setInterval(() => { if (ws?.readyState === 1) ws.send("ping"); }, 30_000);
  const connect = () => {
    ws = new WebSocket(`${location.origin.replace(/^http/, "ws")}/api${path}`);
    ws.onopen = () => { tries = 0; onState?.(true); };
    ws.onmessage = (e) => { if (e.data !== "pong") onMessage(e.data); };
    ws.onclose = (e) => {
      onState?.(false, e.code);
      if (!done && e.code < 4000) timer = window.setTimeout(connect, Math.min(30_000, 1000 * 2 ** tries++));
    };
  };
  connect();
  return {
    send: (m: unknown) => { if (ws.readyState !== 1) return false; ws.send(JSON.stringify(m)); return true; },
    close: () => { done = true; clearInterval(ping); clearTimeout(timer); ws.close(); },
  };
}
