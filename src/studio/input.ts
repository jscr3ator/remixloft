import { useEffect } from "react";
import { create } from "zustand";
import { busyTyping } from "./typing.ts";
import { performOff, performOn, useStudio } from "./store.ts";

/** Octave for the on-screen keys and computer keyboard, plus which notes are held. */
export const useKeys = create<{ octave: number; down: Set<number>; midi: string | null }>(() => ({ octave: 4, down: new Set(), midi: null }));
const LETTERS = "KeyA KeyW KeyS KeyE KeyD KeyF KeyT KeyG KeyY KeyH KeyU KeyJ KeyK KeyO KeyL KeyP Semicolon".split(" ");
const PAD_KEYS = "Digit1 Digit2 Digit3 Digit4 Digit5 Digit6 Digit7 Digit8 KeyA KeyS KeyD KeyF KeyG KeyH KeyJ KeyK".split(" ");
/** Keys that make sound right now, which shortcuts must leave alone. */
export const playsNote = (code: string) => {
  const s = useStudio.getState(), t = current();
  return s.typing && s.panel === "sound" && !!t && (t.kind === "drums" ? PAD_KEYS : [...LETTERS, "KeyZ", "KeyX"]).includes(code);
};
export const letterFor = (i: number) => LETTERS[i]?.replace("Key", "").replace("Semicolon", ";");
export const padKey = (i: number) => PAD_KEYS[i].replace(/Key|Digit/, "");

const current = () => { const s = useStudio.getState(); return s.project?.tracks.find((t) => t.id === s.track && t.kind !== "audio"); };
export function press(pitch: number, vel?: number) {
  const t = current();
  if (!t || (t.kind === "drums" && (pitch < 0 || pitch > 15))) return;
  performOn(t, pitch, vel);
  useKeys.setState((s) => ({ down: new Set(s.down).add(pitch) }));
}
export function release(pitch: number) {
  performOff(pitch);
  useKeys.setState((s) => { const d = new Set(s.down); d.delete(pitch); return { down: d }; });
}

let access: Promise<MIDIAccess> | null = null;
export async function connectMidi() {
  if (!navigator.requestMIDIAccess) throw new Error("This browser doesn't support MIDI controllers. Chrome, Edge and Firefox do.");
  const m = await (access ??= navigator.requestMIDIAccess()).catch(() => { access = null; throw new Error("MIDI access was blocked. Allow it from the address bar and try again."); });
  const bind = () => {
    const inputs = [...m.inputs.values()];
    for (const i of inputs) i.onmidimessage = (e) => {
      const [status, note, vel] = e.data!;
      const cmd = status & 0xf0;
      const p = current()?.kind === "drums" ? (note - 36 + 160) % 16 : note;
      if (cmd === 0x90 && vel) press(p, vel / 127);
      else if (cmd === 0x80 || cmd === 0x90) release(p);
    };
    useKeys.setState({ midi: inputs.map((i) => i.name).join(", ") || null });
  };
  m.onstatechange = bind;
  bind();
  if (!m.inputs.size) throw new Error("No MIDI controller found. Plug one in; it will connect by itself.");
}

/** Lets the computer keyboard play whichever instrument is open. */
export function usePlayingInput() {
  useEffect(() => {
    const held = new Map<string, number>();
    const down = (e: KeyboardEvent) => {
      if (e.repeat || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey || !useStudio.getState().typing || useStudio.getState().panel !== "sound") return;
      if (busyTyping(e)) return;
      const t = current();
      if (!t) return;
      if (t.kind === "instrument" && (e.code === "KeyZ" || e.code === "KeyX")) return useKeys.setState((s) => ({ octave: Math.max(1, Math.min(7, s.octave + (e.code === "KeyZ" ? -1 : 1))) }));
      const i = (t.kind === "drums" ? PAD_KEYS : LETTERS).indexOf(e.code);
      if (i < 0) return;
      const pitch = t.kind === "drums" ? i : 12 * (useKeys.getState().octave + 1) + i;
      held.set(e.code, pitch);
      press(pitch);
    };
    const up = (e: KeyboardEvent) => { const p = held.get(e.code); if (p !== undefined) { held.delete(e.code); release(p); } };
    const clear = () => { for (const p of held.values()) release(p); held.clear(); };
    addEventListener("keydown", down); addEventListener("keyup", up); addEventListener("blur", clear);
    return () => { removeEventListener("keydown", down); removeEventListener("keyup", up); removeEventListener("blur", clear); clear(); };
  }, []);
}
