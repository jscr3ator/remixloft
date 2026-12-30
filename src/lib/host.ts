import { flushSync } from "react-dom";
import { db, deleteLocal } from "./db.ts";
import { refreshMe } from "./app.ts";
import { closeProject, persist, stopRecording, useStudio } from "../studio/store.ts";
import { engine } from "../audio/engine.ts";
import { setDialog, useDialog } from "../studio/keys.ts";
import { nav, navReady, send } from "./native.ts";

async function projects() {
  const all = await (await db).getAll('projects');
  const storage = await navigator.storage?.estimate().catch(() => undefined);
  send('projects', JSON.stringify({ projects: all.map(p => ({ id: p.id, title: p.meta.title || 'Untitled', updatedAt: p.updatedAt, cloudId: p.cloudId, bpm: p.meta.bpm, tracks: p.tracks.length })), bytes: storage?.usage ?? 0 }));
}
async function leaveStudio() {
  if (location.pathname !== '/app') {
    // Finish saving before unmount; the cleanup then has no outstanding project to save.
    await closeProject();
    engine.stop();
    flushSync(() => nav.go?.('/app', { replace: true }));
    await closeProject();
  }
}
{
  document.documentElement.dataset.native = 'true';
  const style = document.createElement('style'); style.textContent = '[data-native] button:has(.lucide-maximize){display:none}'; document.head.appendChild(style);
  void projects();
  if (!navigator.share) navigator.share = async (data) => { send('share', [data?.title, data?.text, data?.url].filter(Boolean).join('\n')); };
  document.addEventListener('click', (e) => { const target = e.target as Element | null; if (target?.closest('[aria-label="Back to library"]')) { e.preventDefault(); e.stopPropagation(); window.nativeCommand?.('leave'); } }, true);
  useStudio.subscribe((s, old) => { if (s.saved && (!old.saved || s.project !== old.project)) void projects(); if (s.playing !== old.playing || s.recording !== old.recording) send('awake', String(!!(s.playing || s.recording))); });
  window.nativeCommand = (kind, data = '') => { void (async () => {
    if (kind === 'open') { await leaveStudio(); nav.go?.(data); }
    else if (kind === 'back') {
      const pop = document.querySelector<HTMLElement>(':popover-open:not(.toasts)');
      if (pop) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); if (pop.matches(':popover-open')) pop.hidePopover(); return; }
      const modal = document.querySelector<HTMLDialogElement>('dialog[open]');
      if (modal) { modal.close(); return; }
      if (useDialog.getState().open) { setDialog(null); return; }
      if (useStudio.getState().panel) { useStudio.setState({ panel: null }); return; }
      await leaveStudio(); send('leave');
    } else if (kind === 'leave') { await leaveStudio(); send('leave'); }
    else if (kind === 'theme' && (data === 'light' || data === 'dark')) { localStorage.setItem('theme', data); document.documentElement.dataset.theme = data; }
    else if (kind === 'pause') { if (useStudio.getState().recording) await stopRecording(); engine.stop(); useStudio.setState({ playing: false }); await persist(); }
    else if (kind === 'refresh') await refreshMe();
    else if (kind === 'projects') await projects();
    else if (kind === 'remove') { await deleteLocal(data); await projects(); }
    else if (kind === 'duplicate') { const p = await (await db).get('projects', data); if (p) { const { duplicateProject } = await import('../pages/you.tsx'); await duplicateProject(p); await projects(); } }
    else if (kind === 'unlink') { const d = await db; const all = await d.getAll('projects'); for (const p of all.filter(p => p.cloudId === data)) { await d.put('projects', { ...p, cloudId: undefined }); await d.delete('sync', p.id); } await projects(); }
    else if (kind === 'import') { const list = JSON.parse(data) as {url: string; name: string; type: string}[]; const files = await Promise.all(list.map(async f => { const r = await fetch(f.url); if (!r.ok) throw new Error('Import failed'); return new File([await r.blob()], f.name, { type: f.type }); })); await leaveStudio(); const { openProjectFiles } = await import('../pages/you.tsx'); await openProjectFiles(files, path => nav.go?.(path)); send('imported'); }
  })().catch(() => { if (kind === 'import') send('imported'); send('error', 'Something went wrong. Try again.'); }); };
}
// Opening a project needs the page's router, which is up a moment after this file.
void navReady.then(() => send("ready"));
