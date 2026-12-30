import { flushSync } from 'react-dom';
import { db, deleteLocal } from './db.ts';
import { refreshMe } from './app.ts';
import { closeProject, persist, stopRecording, useStudio } from '../studio/store.ts';
import { engine } from '../audio/engine.ts';
import { setDialog, useDialog } from '../studio/keys.ts';

type Bridge = { postMessage: (message: string) => void; onmessage: ((event: MessageEvent) => void) | null };
declare global { interface Window { RemixNative?: Bridge; nativeCommand?: (kind: string, data?: string) => void } }
const bridge = window.RemixNative;
export const send = (kind: string, data = '') => bridge?.postMessage(JSON.stringify({ kind, data }));
export const native = !!bridge;
let navigate: ((path: string, options?: { replace?: boolean }) => void) | null = null;
export const setNativeNavigate = (go: typeof navigate) => { navigate = go; };
let reply: ((value: string) => void) | null = null;
if (bridge) bridge.onmessage = (event) => { reply?.(String(event.data)); reply = null; };
function exchange(kind: string, data = ''): Promise<void> {
  return new Promise((resolve, reject) => {
    reply = value => value === 'ok' ? resolve() : reject(new Error('Download failed'));
    send(kind, data);
  });
}
export async function nativeSave(blob: Blob, name: string) {
  if (!bridge) return false;
  try {
    await exchange('downloadStart', JSON.stringify({ name, type: blob.type }));
    for (let at = 0; at < blob.size; at += 576 * 1024) {
      const bytes = new Uint8Array(await blob.slice(at, at + 576 * 1024).arrayBuffer());
      let s = ''; for (let i = 0; i < bytes.length; i += 8192) s += String.fromCharCode(...bytes.subarray(i, i + 8192));
      await exchange('downloadChunk', btoa(s));
    }
    await exchange('downloadEnd');
  } catch { send('downloadAbort'); throw new Error('Could not save to Downloads.'); }
  return true;
}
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
    flushSync(() => navigate?.('/app', { replace: true }));
    await closeProject();
  }
}
if (bridge) {
  document.documentElement.dataset.native = 'true';
  const style = document.createElement('style'); style.textContent = '[data-native] button:has(.lucide-maximize){display:none}'; document.head.appendChild(style);
  void projects();
  if (!navigator.share) navigator.share = async (data) => { send('share', [data?.title, data?.text, data?.url].filter(Boolean).join('\n')); };
  document.addEventListener('click', (e) => { const target = e.target as Element | null; if (target?.closest('[aria-label="Back to library"]')) { e.preventDefault(); e.stopPropagation(); window.nativeCommand?.('back'); } }, true);
  useStudio.subscribe((s, old) => { if (s.saved && (!old.saved || s.project !== old.project)) void projects(); if (s.playing !== old.playing || s.recording !== old.recording) send('awake', String(!!(s.playing || s.recording))); });
  window.nativeCommand = (kind, data = '') => { void (async () => {
    if (kind === 'open') { await leaveStudio(); navigate?.(data); }
    else if (kind === 'back') {
      const pop = document.querySelector<HTMLElement>(':popover-open:not(.toasts)');
      if (pop) { document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); if (pop.matches(':popover-open')) pop.hidePopover(); return; }
      const modal = document.querySelector<HTMLDialogElement>('dialog[open]');
      if (modal) { modal.close(); return; }
      if (useDialog.getState().open) { setDialog(null); return; }
      if (useStudio.getState().panel) { useStudio.setState({ panel: null }); return; }
      await leaveStudio(); send('leave');
    } else if (kind === 'theme' && (data === 'light' || data === 'dark')) { localStorage.setItem('theme', data); document.documentElement.dataset.theme = data; }
    else if (kind === 'pause') { if (useStudio.getState().recording) await stopRecording(); engine.stop(); useStudio.setState({ playing: false }); await persist(); }
    else if (kind === 'refresh') await refreshMe();
    else if (kind === 'projects') await projects();
    else if (kind === 'remove') { await deleteLocal(data); await projects(); }
    else if (kind === 'duplicate') { const p = await (await db).get('projects', data); if (p) { const { duplicateProject } = await import('../pages/you.tsx'); await duplicateProject(p); await projects(); } }
    else if (kind === 'unlink') { const d = await db; const all = await d.getAll('projects'); for (const p of all.filter(p => p.cloudId === data)) { await d.put('projects', { ...p, cloudId: undefined }); await d.delete('sync', p.id); } await projects(); }
    else if (kind === 'import') { const list = JSON.parse(data) as {url: string; name: string; type: string}[]; const files = await Promise.all(list.map(async f => { const r = await fetch(f.url); if (!r.ok) throw new Error('Import failed'); return new File([await r.blob()], f.name, { type: f.type }); })); await leaveStudio(); const { openProjectFiles } = await import('../pages/you.tsx'); await openProjectFiles(files, path => navigate?.(path)); send('imported'); }
  })().catch(() => { if (kind === 'import') send('imported'); send('error', 'Something went wrong. Try again.'); }); };
}
