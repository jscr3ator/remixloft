/** The Android app shows the studio from here. In a browser there"s no bridge, and none of this runs. */
type Bridge = { postMessage: (message: string) => void; onmessage: ((event: MessageEvent) => void) | null };
declare global { interface Window { RemixNative?: Bridge; nativeCommand?: (kind: string, data?: string) => void } }
export const bridge = window.RemixNative;
export const send = (kind: string, data = "") => bridge?.postMessage(JSON.stringify({ kind, data }));
export const native = !!bridge;
type Go = (path: string, options?: { replace?: boolean }) => void;
export const nav: { go: Go | null } = { go: null };
let mounted = () => {};
export const navReady = new Promise<void>((done) => { mounted = done; });
export const setNativeNavigate = (go: Go | null) => { nav.go = go; if (go) mounted(); };
let reply: ((value: string) => void) | null = null;
if (bridge) bridge.onmessage = (event) => { reply?.(String(event.data)); reply = null; };
function exchange(kind: string, data = ""): Promise<void> {
  return new Promise((resolve, reject) => {
    reply = value => value === "ok" ? resolve() : reject(new Error("Download failed"));
    send(kind, data);
  });
}
export async function nativeSave(blob: Blob, name: string) {
  if (!bridge) return false;
  try {
    await exchange("downloadStart", JSON.stringify({ name, type: blob.type }));
    for (let at = 0; at < blob.size; at += 576 * 1024) {
      const bytes = new Uint8Array(await blob.slice(at, at + 576 * 1024).arrayBuffer());
      let s = ""; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
      await exchange("downloadChunk", btoa(s));
    }
    await exchange("downloadEnd");
  } catch { send("downloadAbort"); throw new Error("Could not save to Downloads."); }
  return true;
}
// Kept apart so the website never downloads the studio just to show a page.
if (bridge) void import("./host.ts");
