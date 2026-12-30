import { useEffect } from "react";
import { create } from "zustand";
import type { ChatLine, Op, ServerMsg } from "../../shared/sync.ts";
import { type Project, applyOps, assetsOf, diff, flatten, mapAssets } from "../audio/model.ts";
import { uploadAsset } from "../audio/files.ts";
import { ApiError, api, live } from "../lib/api.ts";
import { toast, useApp } from "../lib/app.ts";
import { db } from "../lib/db.ts";
import { applyRemote, useStudio } from "./store.ts";

type Peer = { name: string; track: string | null };
export const useChat = create<{ lines: ChatLine[]; open: boolean; peers: Peer[] }>(() => ({ lines: [], open: false, peers: [] }));

let sock: ReturnType<typeof live> | null = null;
export const sendChat = (text: string) => sock?.send({ t: "chat", text }) || (toast("Reconnecting. Try again in a moment.", true), false);

/** Uploads audio that only exists here, then re-points the project at the cloud copies. */
async function uploadAll(p: Project, check = false): Promise<Map<string, string>> {
  const d = await db;
  const rename = new Map<string, string>();
  const ids = assetsOf(p);
  for (const [i, id] of ids.entries()) {
    const rec = await d.get("assets", id);
    if (!rec) continue;
    // A file synced before may have gone when its cloud copy was deleted, so a new sync checks it's still there.
    const again = check && !!rec.cloudId && (await fetch(`/api/assets/${rec.cloudId}`, { method: "HEAD", cache: "no-store" })).status === 404;
    if (rec.cloudId === id && !again) continue;
    useStudio.setState({ busy: `Uploading audio ${i + 1} of ${ids.length}…` });
    rename.set(id, await uploadAsset(id, again));
  }
  return rename;
}

/** First sync: creates the cloud copy of a device-only project. */
export async function shareProject(): Promise<string> {
  const { project: p } = useStudio.getState();
  if (!p) throw new Error("Open a project first.");
  if (p.cloudId) return p.cloudId;
  try {
    const rename = await uploadAll(p, true);
    const now = useStudio.getState().project!;
    const next = mapAssets(now, (a) => rename.get(a) ?? a);
    const ops = diff(new Map(), flatten(next));
    const { id } = await api<{ id: string }>("/projects", { json: { title: next.meta.title || "Untitled", assets: assetsOf(next), ops, forked_from: p.parentPost ?? null } });
    await (await db).put("sync", { project: p.id, entries: ops as [string, string][] });
    applyRemote(flatten(next), rename);
    const s = useStudio.getState().project!;
    useStudio.setState({ project: { ...s, cloudId: id } });
    await (await db).put("projects", useStudio.getState().project!);
    return id;
  } finally { useStudio.setState({ busy: null }); }
}

/**
 * Keeps an open project in step with its cloud copy. `base` is the last state both sides agreed on, so
 * edits made offline are whatever differs from it. For the same clip or track, the newest edit wins.
 */
export function useCloud(cloudId: string | null) {
  const me = useApp((s) => s.me?.id);
  useEffect(() => {
    if (!cloudId || !me) return;
    const local = useStudio.getState().project!.id;
    let base = new Map<string, string>();
    let ready = false, sending = false, again = false, closed = false, seq = 0, timer = 0;
    let title = useStudio.getState().project!.meta.title;
    const waiting = new Map<number, Op[]>();
    const project = () => { const p = useStudio.getState().project; return p?.id === local ? p : null; };
    // The song is saved in the same step. Saved later, a reload in between would make the older copy look like a new edit.
    const saveBase = async () => {
      const entries = [...base], p = project();
      const tx = (await db).transaction(["projects", "sync"], "readwrite");
      void tx.objectStore("sync").put({ project: local, entries });
      if (p) void tx.objectStore("projects").put(p);
      await tx.done;
    };

    const flush = async () => {
      const p = project();
      if (!p || !ready || closed) return;
      if (sending || waiting.size) { again = true; return; }
      sending = true;
      try {
        const rename = await uploadAll(p);
        if (rename.size) applyRemote(flatten(mapAssets(project()!, (a) => rename.get(a) ?? a)), rename);
        const now = project();
        if (!now || closed) return;
        const known = new Set([...base.values()].join().match(/"asset":"[^"]+"/g));
        const fresh = assetsOf(now).filter((a) => !known.has(`"asset":"${a}"`));
        if (fresh.length) await api(`/projects/${cloudId}/assets`, { json: { assets: fresh } });
        const ops = diff(base, flatten(now));
        for (let i = 0; i < ops.length; i += 80) {
          const part = ops.slice(i, i + 80);
          if (sock?.send({ t: "ops", id: ++seq, ops: part })) waiting.set(seq, part);
        }
        if (now.meta.title !== title && now.meta.title.trim()) { title = now.meta.title; await api(`/projects/${cloudId}`, { method: "PATCH", json: { title } }); }
      } catch (e) { toast((e as Error).message, true); } finally {
        sending = false;
        useStudio.setState({ busy: null });
        if (again) { again = false; queue(); }
      }
    };
    /** The cloud copy is gone or closed to this person: carry on with the copy on this device. */
    const detach = async (why: string) => {
      const p = project();
      if (!p || closed) return;
      const mine = { ...p, cloudId: undefined };
      useStudio.setState({ project: mine });
      const d = await db;
      await d.put("projects", mine);
      await d.delete("sync", local);
      toast(why, true);
    };
    const lost = async (code?: number) => {
      if (closed) return;
      if (code === 4003) return detach("You were removed from this project. Your copy is still on this device.");
      if (code === 4004) return detach("The shared copy was deleted. Yours is still on this device.");
      // A refused connection looks the same as a dropped one, so ask whether the project is still there.
      try { await api(`/projects/${cloudId}`); } catch (e) {
        if (e instanceof ApiError && e.status === 404) await detach("This project isn't shared with you any more. Your copy is still on this device.");
      }
    };
    const queue = () => { clearTimeout(timer); timer = window.setTimeout(flush, 500); };

    const receive = (raw: string) => {
      const m = JSON.parse(raw) as ServerMsg;
      const p = project();
      if (!p) return;
      if (m.t === "snap") {
        const mine = diff(base, flatten(p));
        base = new Map(m.state as [string, string][]);
        waiting.clear();
        ready = true;
        applyRemote(applyOps(base, mine));
        useChat.setState({ lines: m.chat });
        void saveBase().catch(() => {});
        queue();
      } else if (m.t === "ops") {
        const unsent = new Set(diff(base, flatten(p)).map((o) => o[0]));
        base = applyOps(base, m.ops);
        applyRemote(applyOps(flatten(p), m.ops.filter((o) => !unsent.has(o[0]))));
        void saveBase().catch(() => {});
      } else if (m.t === "ack") {
        base = applyOps(base, waiting.get(m.id) ?? []);
        waiting.delete(m.id);
        void saveBase().catch(() => {});
        if (!waiting.size && again) { again = false; queue(); }
      } else if (m.t === "peers") useChat.setState({ peers: m.peers });
      else if (m.t === "chat") {
        useChat.setState((s) => ({ lines: [...s.lines, m] }));
        if (useStudio.getState().panel !== "chat" && m.name !== useApp.getState().me?.username) toast(`${m.name}: ${m.text}`);
      } else { if (!m.chat) waiting.clear(); toast(m.message, true); }
    };

    let un = () => {};
    void (async () => {
      const saved = await (await db).get("sync", local);
      if (closed) return;
      if (saved) base = new Map(saved.entries);
      sock = live(`/projects/${cloudId}/live`, receive, (open, code) => { useChat.setState({ open }); if (!open) { ready = false; useChat.setState({ peers: [] }); void lost(code); } });
      un = useStudio.subscribe((s, prev) => {
        if (s.project !== prev.project && s.project?.id === local) queue();
        if (s.track !== prev.track) sock?.send({ t: "focus", track: s.track });
      });
    })();
    return () => { closed = true; clearTimeout(timer); un(); sock?.close(); sock = null; useChat.setState({ lines: [], peers: [], open: false }); };
  }, [cloudId, me]);
  return useChat((s) => s.peers);
}
