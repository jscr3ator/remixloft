import { useEffect } from "react";
import { create } from "zustand";
import { playsNote } from "./input.ts";
import { busyTyping } from "./typing.ts";
import { engine } from "../audio/engine.ts";
import { db } from "../lib/db.ts";
import { attempt, isAdvanced, toast } from "../lib/app.ts";
import { uid } from "../audio/model.ts";
import {
  addMarker, jump, muteClips,
  changeNotes, copyNotes, copyPicked, duplicateNotes, duplicatePicked, duplicateTrack, moveNotes, nudgePicked, openClip, pasteClips, pasteNotes, persist, pick, playFromTrack,
  record, redo, removeNotes, removePicked, removeTrack, setMeta, setTrack, splitHere, toStart, toggleMetronome, togglePlay, undo, useStudio,
} from "./store.ts";

export type Dialog = "add" | "export" | "publish" | "people" | "versions" | "input" | "starter" | "keys" | "palette" | null;
export const useDialog = create<{ open: Dialog }>(() => ({ open: null }));
export const setDialog = (open: Dialog) => useDialog.setState({ open });

const get = useStudio.getState, set = useStudio.setState;
/** True when editing keys should act on notes: a note clip is open and was the last thing clicked. */
const inNotes = () => { const s = get(); return s.panel === "clip" && s.area === "notes" && !!openClip(); };
const track = () => { const s = get(); return s.project?.tracks.find((t) => t.id === s.track); };
const step = () => get().snap || 0.25;
const seekBy = (b: number) => engine.seek(b < 0 ? Math.max(0, Math.ceil(engine.position() / -b - 1 - 1e-6) * -b) : Math.floor(engine.position() / b + 1 + 1e-6) * b);
export const zoomBy = (f: number) => set((s) => ({ zoom: Math.min(200, Math.max(4, s.zoom * f)) }));
let lastSnap = 1;
export const toggleSnap = () => { const { snap } = get(); if (snap) lastSnap = snap; set({ snap: snap ? 0 : lastSnap }); };
export const toggleLoop = () => { const { loop } = get().project!.meta; setMeta({ loop: { ...loop, on: !loop.on } }); };
export const toggleLane = () => set((s) => ({ lane: s.lane ? null : "volume" }));
export const toggleArmed = () => { set((s) => ({ armed: !s.armed, lane: s.lane ?? "volume" })); toast(get().armed ? "Armed. Press play and move a volume or pan control to record it." : "Automation recording is off."); };
export const toggleFull = () => attempt(() => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()));
export const quantise = () => { const s = get().step; changeNotes((n) => ({ ...n, s: Math.round(n.s / s) * s })); };
export const saveVersion = () => attempt(async () => {
  await persist();
  const p = get().project!;
  await (await db).put("versions", { id: uid(), project: p.id, name: "Saved version", at: Date.now(), data: p });
  toast("Version saved. Find it under Versions in the project menu.");
});
const selectTrack = (by: number) => {
  const { project, track: t } = get(), i = project!.tracks.findIndex((x) => x.id === t), next = project!.tracks[i + by];
  if (next) { set({ track: next.id, region: null }); document.querySelector(`[data-track="${next.id}"]`)?.scrollIntoView({ block: "nearest" }); }
};
const cut = () => (inNotes() ? (copyNotes(), removeNotes()) : (copyPicked(), removePicked()));
const all = () => { const r = openClip(); inNotes() && r ? set({ notes: r.notes.map((_, i) => i) }) : pick(get().project!.regions.map((r) => r.id)); };

/** `on` lists key combinations: modifiers in the order mod, shift, alt, then the physical key. `mod` is Ctrl, or Cmd on a Mac. */
type Key = { name: string; on: string[]; run?: () => unknown; repeat?: boolean; show?: string; /** Only in Advanced mode. */ adv?: true };
export const KEYS: Record<string, Key[]> = {
  Playback: [
    { name: "Play or pause", on: ["Space"], run: togglePlay },
    { name: "Play from start of track or loop", on: ["shift+Space"], run: playFromTrack },
    { name: "Record or stop", on: ["KeyR"], run: record },
    { name: "Back to start", on: ["Enter", "NumpadEnter", "Home"], show: "Enter", run: toStart },
    { name: "Move playhead, or selected notes", on: ["ArrowLeft"], show: "← →", repeat: true, run: () => (inNotes() && get().notes.length ? moveNotes(-get().step, 0) : seekBy(-step())) },
    { name: "", on: ["ArrowRight"], repeat: true, run: () => (inNotes() && get().notes.length ? moveNotes(get().step, 0) : seekBy(step())) },
    { name: "Loop on or off", on: ["KeyC"], run: toggleLoop },
    { name: "Start a section here", on: ["KeyN"], adv: true, run: addMarker },
    { name: "Previous or next section", on: ["BracketLeft"], show: "[ ]", adv: true, run: () => jump(-1) },
    { name: "", on: ["BracketRight"], adv: true, run: () => jump(1) },
    { name: "Metronome", on: ["KeyM"], run: toggleMetronome },
  ],
  Editing: [
    { name: "Undo", on: ["mod+KeyZ"], repeat: true, run: undo },
    { name: "Redo", on: ["mod+shift+KeyZ", "mod+KeyY"], repeat: true, run: redo },
    { name: "Copy", on: ["mod+KeyC"], run: () => (inNotes() ? copyNotes() : copyPicked()) },
    { name: "Cut", on: ["mod+KeyX"], run: cut },
    { name: "Paste at playhead", on: ["mod+KeyV"], repeat: true, run: () => (inNotes() ? pasteNotes() : pasteClips()) },
    { name: "Duplicate", on: ["mod+KeyD"], repeat: true, run: () => (inNotes() ? duplicateNotes() : duplicatePicked()) },
    { name: "Duplicate by dragging", on: [], show: "Alt Drag" },
    { name: "Select all", on: ["mod+KeyA"], run: all },
    { name: "Add to selection", on: [], show: "Shift Click" },
    { name: "Clear selection", on: ["Escape"], run: () => (get().notes.length ? set({ notes: [] }) : set({ region: null })) },
    { name: "Delete", on: ["Backspace", "Delete"], show: "Backspace / Delete", run: () => (inNotes() ? removeNotes() : removePicked()) },
    { name: "Split at playhead", on: ["KeyS"], run: splitHere },
    { name: "Mute clips", on: ["alt+KeyM"], adv: true, run: muteClips },
    { name: "Nudge clips", on: ["alt+ArrowLeft"], show: "Alt ← →", repeat: true, run: () => nudgePicked(-step()) },
    { name: "", on: ["alt+ArrowRight"], repeat: true, run: () => nudgePicked(step()) },
    { name: "Ignore snap while dragging", on: [], show: "Ctrl Hold" },
  ],
  Notes: [
    { name: "Up or down a semitone, or change track", on: ["ArrowUp"], show: "↑ ↓", repeat: true, run: () => (inNotes() && get().notes.length ? moveNotes(0, track()?.kind === "drums" ? -1 : 1) : selectTrack(-1)) },
    { name: "", on: ["ArrowDown"], repeat: true, run: () => (inNotes() && get().notes.length ? moveNotes(0, track()?.kind === "drums" ? 1 : -1) : selectTrack(1)) },
    { name: "Up or down an octave", on: ["shift+ArrowUp"], show: "Shift ↑ ↓", repeat: true, run: () => inNotes() && track()?.kind !== "drums" && moveNotes(0, 12) },
    { name: "", on: ["shift+ArrowDown"], repeat: true, run: () => inNotes() && track()?.kind !== "drums" && moveNotes(0, -12) },
    { name: "Quantise", on: ["KeyQ"], run: quantise },
    { name: "Velocity mode", on: ["KeyV"], run: () => set((s) => ({ velocity: !s.velocity })) },
    { name: "Taller or shorter rows", on: ["alt+Equal", "alt+NumpadAdd"], show: "Alt + −", repeat: true, run: () => set((s) => ({ rows: Math.min(2.2, s.rows * 1.2) })) },
    { name: "", on: ["alt+Minus", "alt+NumpadSubtract"], repeat: true, run: () => set((s) => ({ rows: Math.max(0.6, s.rows / 1.2) })) },
    { name: "Play notes with letter keys", on: ["mod+KeyK"], run: () => { const on = !(get().typing && get().panel === "sound"); set({ typing: on, ...(on && track()?.kind !== "audio" ? { panel: "sound" } : {}) }); } },
    { name: "Octave down or up while playing", on: [], show: "Z X" },
  ],
  Tracks: [
    { name: "Add track", on: ["shift+KeyT"], run: () => setDialog("add") },
    { name: "Duplicate track", on: ["shift+KeyD"], run: () => { const t = track(); if (t) duplicateTrack(t.id); } },
    { name: "Delete track", on: ["shift+Delete", "shift+Backspace"], show: "Shift Delete", run: () => { const t = track(); if (t) removeTrack(t.id); } },
    { name: "Mute", on: ["shift+KeyM"], run: () => { const t = track(); if (t) setTrack(t.id, { mute: !t.mute }); } },
    { name: "Solo", on: ["shift+KeyS"], run: () => { const t = track(); if (t) setTrack(t.id, { solo: !t.solo }); } },
    { name: "Show automation", on: ["KeyA"], run: toggleLane },
    { name: "Arm automation recording", on: ["shift+KeyA"], run: toggleArmed },
    { name: "Compact tracks, on a track name", on: [], show: "Alt Click" },
    { name: "Fold effects, on an effect name", on: [], show: "Alt Click" },
  ],
  View: [
    { name: "Loop library", on: ["KeyL"], run: () => set((s) => ({ panel: s.panel === "loops" ? null : "loops" })) },
    { name: "Snap on or off", on: ["KeyG"], run: toggleSnap },
    { name: "Zoom in or out", on: ["mod+Equal", "mod+shift+Equal", "mod+NumpadAdd"], show: "Ctrl + −", repeat: true, run: () => zoomBy(1.25) },
    { name: "", on: ["mod+Minus", "mod+NumpadSubtract"], repeat: true, run: () => zoomBy(1 / 1.25) },
    { name: "Full screen", on: ["shift+KeyF"], run: toggleFull },
    { name: "Save a version", on: ["mod+KeyS"], run: saveVersion },
    { name: "Find any action", on: ["mod+KeyP"], adv: true, run: () => setDialog("palette") },
    { name: "Shortcuts", on: ["mod+Slash"], run: () => setDialog("keys") },
    { name: "Fine-tune a knob", on: [], show: "Shift Drag" },
  ],
};
const table = new Map(Object.values(KEYS).flat().flatMap((k) => k.on.map((c) => [c, k] as const)));
const mac = /Mac|iPhone|iPad/.test(navigator.platform);
export const label = (k: Key) => (k.show ?? k.on[0].split("+").map((x) => (x === "mod" ? "Ctrl" : x === "Slash" ? "/" : x.replace(/^Key/, "").replace(/^./, (c) => c.toUpperCase()))).join(" ")).replace("Ctrl", mac ? "⌘" : "Ctrl").split(" ");

export function useShortcuts() {
  useEffect(() => {
    let mouse = false, ate = false;
    const changed = new WeakSet<Element>();
    const down = (e: KeyboardEvent) => {
      mouse = false;
      const el = e.target as HTMLElement;
      // Once a dropdown's new value is in, Space is for the song again.
      const done = e.code === "Space" && changed.has(el);
      if (done) el.blur();
      if ((!done && busyTyping(e)) || !get().project) return;
      const mod = e.ctrlKey || e.metaKey;
      const combo = `${mod ? "mod+" : ""}${e.shiftKey ? "shift+" : ""}${e.altKey ? "alt+" : ""}${e.code}`;
      const k = table.get(combo);
      if (!k?.run || (k.adv && !isAdvanced())) return;
      if (playsNote(combo)) return;
      if (/^(Numpad)?Enter$/.test(combo) && el.closest("button, a, [role=button]")) return;
      if (/Arrow|Home/.test(combo) && el.matches("[type=range]")) return;
      if (combo === "Escape" && document.querySelector(".menu")) return;
      e.preventDefault();
      if (combo === "Space") ate = true;
      if (!e.repeat || k.repeat) void k.run();
    };
    // Firefox presses a focused button when Space comes back up.
    const up = (e: KeyboardEvent) => { if (e.code === "Space" && ate) { e.preventDefault(); ate = false; } const el = e.target as HTMLElement; if (e.key === "Enter" && el.matches("select") && changed.has(el)) { changed.delete(el); el.blur(); } };
    // After a mouse click, focus goes back to the page so keys keep controlling the song. Keyboard users keep their place.
    const point = () => { mouse = true; };
    const leave = (e: FocusEvent) => { if (e.target instanceof Element) changed.delete(e.target); };
    const free = (e: Event) => { const el = document.activeElement as HTMLElement | null; if (!mouse && e.type === "change" && el?.matches(".studio select")) changed.add(el); if (mouse && !document.querySelector("dialog[open]") && el?.closest(".studio") && (e.type === "change" ? el.matches("select") : el.matches("button, [role=button], [type=range]"))) el.blur(); };
    addEventListener("keydown", down); addEventListener("keyup", up); addEventListener("pointerdown", point, true); addEventListener("click", free); addEventListener("change", free); addEventListener("focusout", leave);
    return () => { removeEventListener("keydown", down); removeEventListener("keyup", up); removeEventListener("pointerdown", point, true); removeEventListener("click", free); removeEventListener("change", free); removeEventListener("focusout", leave); };
  }, []);
}
