import { create } from "zustand";
import { api, live } from "./api.ts";

export type Me = {
  id: string; username: string; display_name: string; avatar_id: string | null; bytes: number; bio: string; tip_url: string;
  unread: number; unread_messages: number; admin: boolean; advanced: number; email: string; email_ok: number;
};
type AppState = { me: Me | null; ready: boolean; toasts: { id: number; text: string; bad: boolean }[]; auth: boolean };
export const useApp = create<AppState>(() => ({ me: null, ready: false, toasts: [], auth: false }));

let n = 0;
export function toast(text: string, bad = false) {
  const id = ++n;
  useApp.setState((s) => ({ toasts: [...s.toasts.slice(-2), { id, text, bad }] }));
  setTimeout(() => useApp.setState((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) })), bad ? 7000 : 3500);
}
/** Runs something that can fail and tells the user why if it does. */
export async function attempt<T>(f: () => Promise<T>): Promise<T | undefined> {
  try { return await f(); } catch (e) { toast((e as Error).message, true); return undefined; }
}
export const askSignIn = () => { if (window.RemixNative) window.RemixNative.postMessage(JSON.stringify({ kind: "auth", data: "" })); else useApp.setState({ auth: true }); };
export const signedIn = () => { if (useApp.getState().me) return true; askSignIn(); return false; };

/** Extra studio tools. Saved on the account rather than the device, so it needs a sign-in. */
export const useAdvanced = () => useApp((s) => !!s.me?.advanced);
export const isAdvanced = () => !!useApp.getState().me?.advanced;
export async function setAdvanced(on: boolean) {
  if (!signedIn()) return toast("Sign in to use Advanced mode.");
  const put = (v: number) => useApp.setState((s) => ({ me: s.me && { ...s.me, advanced: v } }));
  put(on ? 1 : 0);
  try { await api("/me/advanced", { method: "PATCH", json: { on } }); } catch (e) { put(on ? 0 : 1); toast((e as Error).message, true); }
}

let hub: ReturnType<typeof live> | null = null;
export async function refreshMe() {
  const { user } = await api<{ user: Me | null }>("/me").catch(() => ({ user: null }));
  useApp.setState({ me: user, ready: true });
  if (user && !hub) hub = live("/live", (e) => { void refreshMe(); window.dispatchEvent(new Event(`hub-${e}`)); });
  if (!user) { hub?.close(); hub = null; }
}
