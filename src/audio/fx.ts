import type { Fx, FxType, Meta } from "./model.ts";
import { SCALES, secPerBeat, uid } from "./model.ts";

type Param = { key: string; label: string; min: number; max: number; def: number; unit?: string; step?: number; options?: string[] };
/** `moves` lists the knobs that can be automated smoothly. `adv` keeps an effect out of the simple list. */
type FxDef = { name: string; hint: string; params: Param[]; moves?: string[]; adv?: true };

export const FX: Record<FxType, FxDef> = {
  tune: { name: "Autotune", hint: "Pulls a voice to the notes of the song's key", params: [
    { key: "amount", label: "Strength", min: 0, max: 100, def: 90, unit: "%" },
    { key: "speed", label: "Speed", min: 0, max: 200, def: 20, unit: "ms" },
    { key: "harmony", label: "Harmony", min: 0, max: 4, def: 0, step: 1, options: ["Off", "Third up", "Fifth up", "Third + fifth", "Octave down"] },
    { key: "blend", label: "Harmony level", min: 0, max: 100, def: 50, unit: "%" }] },
  voice: { name: "Voice shift", hint: "Shifts pitch without changing timing", params: [
    { key: "semi", label: "Pitch", min: -12, max: 12, def: -4, step: 1, unit: "st" },
    { key: "mix", label: "Mix", min: 0, max: 100, def: 100, unit: "%" }] },
  gate: { name: "Gate", hint: "Silences room noise between phrases", params: [
    { key: "threshold", label: "Threshold", min: -80, max: -10, def: -45, unit: "dB" },
    { key: "release", label: "Release", min: 20, max: 800, def: 160, unit: "ms" }] },
  eq: { name: "EQ", moves: ["cut", "low", "mid", "midf", "high"], hint: "Shapes lows, mids and highs", params: [
    { key: "cut", label: "Low cut", min: 20, max: 400, def: 20, unit: "Hz" },
    { key: "low", label: "Low", min: -15, max: 15, def: 0, unit: "dB", step: 0.5 },
    { key: "mid", label: "Mid", min: -15, max: 15, def: 0, unit: "dB", step: 0.5 },
    { key: "midf", label: "Mid frequency", min: 200, max: 6000, def: 1200, unit: "Hz" },
    { key: "high", label: "High", min: -15, max: 15, def: 0, unit: "dB", step: 0.5 }] },
  comp: { name: "Compressor", moves: ["threshold", "ratio", "gain"], hint: "Evens out loud and quiet parts", params: [
    { key: "threshold", label: "Threshold", min: -60, max: 0, def: -24, unit: "dB" },
    { key: "ratio", label: "Ratio", min: 1, max: 20, def: 4, step: 0.5, unit: ":1" },
    { key: "attack", label: "Attack", min: 0, max: 100, def: 5, unit: "ms" },
    { key: "release", label: "Release", min: 20, max: 1000, def: 150, unit: "ms" },
    { key: "gain", label: "Output", min: -12, max: 24, def: 0, unit: "dB", step: 0.5 }] },
  drive: { name: "Drive", moves: ["tone", "mix"], hint: "Warmth through to distortion", params: [
    { key: "amount", label: "Drive", min: 0, max: 100, def: 30, unit: "%" },
    { key: "tone", label: "Tone", min: 500, max: 16000, def: 7000, unit: "Hz" },
    { key: "mix", label: "Mix", min: 0, max: 100, def: 70, unit: "%" }] },
  chorus: { name: "Chorus", moves: ["rate", "depth", "mix"], hint: "Widens and thickens", params: [
    { key: "rate", label: "Rate", min: 0.1, max: 6, def: 0.8, step: 0.1, unit: "Hz" },
    { key: "depth", label: "Depth", min: 0, max: 100, def: 40, unit: "%" },
    { key: "mix", label: "Mix", min: 0, max: 100, def: 40, unit: "%" }] },
  filter: { name: "Filter", moves: ["freq", "q"], hint: "Low-pass or high-pass sweep", params: [
    { key: "type", label: "Type", min: 0, max: 1, def: 0, step: 1, options: ["Low-pass", "High-pass"] },
    { key: "freq", label: "Frequency", min: 40, max: 18000, def: 1200, unit: "Hz" },
    { key: "q", label: "Resonance", min: 0, max: 20, def: 2, step: 0.5 }] },
  delay: { name: "Delay", moves: ["feedback", "mix"], hint: "Echoes in time with the song", params: [
    { key: "time", label: "Time", min: 0, max: 4, def: 2, step: 1, options: ["1/16", "1/8", "1/8 dotted", "1/4", "1/2"] },
    { key: "feedback", label: "Feedback", min: 0, max: 90, def: 35, unit: "%" },
    { key: "mix", label: "Mix", min: 0, max: 100, def: 25, unit: "%" }] },
  reverb: { name: "Reverb", moves: ["tone", "mix"], hint: "Places the sound in a room", params: [
    { key: "size", label: "Size", min: 0.2, max: 8, def: 2, step: 0.1, unit: "s" },
    { key: "tone", label: "Tone", min: 1000, max: 16000, def: 6000, unit: "Hz" },
    { key: "mix", label: "Mix", min: 0, max: 100, def: 25, unit: "%" }] },
  eqx: { name: "Graphic EQ", hint: "Drag points on the curve", adv: true, moves: ["hp", "lsf", "lsg", "b1f", "b1g", "b1q", "b2f", "b2g", "b2q", "hsf", "hsg", "lp"], params: [
    { key: "hp", label: "Low cut", min: 20, max: 1000, def: 20, unit: "Hz" }, { key: "lsf", label: "Low", min: 40, max: 500, def: 110, unit: "Hz" }, { key: "lsg", label: "Low gain", min: -18, max: 18, def: 0, unit: "dB", step: 0.1 },
    { key: "b1f", label: "Mid 1", min: 60, max: 4000, def: 400, unit: "Hz" }, { key: "b1g", label: "Mid 1 gain", min: -18, max: 18, def: 0, unit: "dB", step: 0.1 }, { key: "b1q", label: "Mid 1 width", min: 0.2, max: 10, def: 1, step: 0.1 },
    { key: "b2f", label: "Mid 2", min: 300, max: 14000, def: 2500, unit: "Hz" }, { key: "b2g", label: "Mid 2 gain", min: -18, max: 18, def: 0, unit: "dB", step: 0.1 }, { key: "b2q", label: "Mid 2 width", min: 0.2, max: 10, def: 1, step: 0.1 },
    { key: "hsf", label: "High", min: 2000, max: 16000, def: 8000, unit: "Hz" }, { key: "hsg", label: "High gain", min: -18, max: 18, def: 0, unit: "dB", step: 0.1 }, { key: "lp", label: "High cut", min: 1000, max: 20000, def: 20000, unit: "Hz" }] },
  pulse: { name: "Rhythm gate", hint: "Chops, pumps or pans in time with the song", adv: true, params: [
    { key: "shape", label: "Shape", min: 0, max: 3, def: 0, step: 1, options: ["Chop", "Smooth", "Pump", "Side to side"] },
    { key: "rate", label: "Rate", min: 0, max: 5, def: 2, step: 1, options: ["1 bar", "1/2", "1/4", "1/8", "1/16", "1/8 triplet"] },
    { key: "depth", label: "Depth", min: 0, max: 100, def: 100, unit: "%" }] },
  punch: { name: "Transients", hint: "More or less attack and ring", adv: true, params: [
    { key: "attack", label: "Attack", min: -100, max: 100, def: 40, unit: "%" }, { key: "sustain", label: "Sustain", min: -100, max: 100, def: 0, unit: "%" }] },
  sweep: { name: "Auto filter", hint: "A filter that moves by itself", adv: true, moves: ["freq", "range", "rate", "q"], params: [
    { key: "type", label: "Type", min: 0, max: 2, def: 0, step: 1, options: ["Low pass", "High pass", "Band pass"] },
    { key: "freq", label: "Centre", min: 80, max: 10000, def: 900, unit: "Hz" }, { key: "range", label: "Range", min: 0, max: 4, def: 2, unit: "oct", step: 0.1 },
    { key: "rate", label: "Rate", min: 0.05, max: 12, def: 0.5, unit: "Hz", step: 0.05 }, { key: "q", label: "Resonance", min: 0.5, max: 18, def: 4, step: 0.1 }] },
  phaser: { name: "Phaser", hint: "Slow, swirling movement", adv: true, moves: ["rate", "depth", "feedback", "mix"], params: [
    { key: "rate", label: "Rate", min: 0.05, max: 8, def: 0.4, unit: "Hz", step: 0.05 }, { key: "depth", label: "Depth", min: 0, max: 100, def: 70, unit: "%" },
    { key: "feedback", label: "Feedback", min: 0, max: 85, def: 35, unit: "%" }, { key: "mix", label: "Mix", min: 0, max: 100, def: 50, unit: "%" }] },
  flanger: { name: "Flanger", hint: "Jet-like sweep", adv: true, moves: ["rate", "depth", "feedback", "mix"], params: [
    { key: "rate", label: "Rate", min: 0.05, max: 5, def: 0.25, unit: "Hz", step: 0.05 }, { key: "depth", label: "Depth", min: 0, max: 100, def: 60, unit: "%" },
    { key: "feedback", label: "Feedback", min: 0, max: 90, def: 50, unit: "%" }, { key: "mix", label: "Mix", min: 0, max: 100, def: 50, unit: "%" }] },
  pingpong: { name: "Ping-pong delay", hint: "Echoes that jump side to side", adv: true, moves: ["feedback", "mix"], params: [
    { key: "time", label: "Time", min: 0, max: 4, def: 1, step: 1, options: ["1/16", "1/8", "1/8 dotted", "1/4", "1/2"] },
    { key: "feedback", label: "Feedback", min: 0, max: 90, def: 40, unit: "%" }, { key: "mix", label: "Mix", min: 0, max: 100, def: 30, unit: "%" }] },
  crush: { name: "Bit crusher", hint: "Old sampler grit", adv: true, params: [
    { key: "bits", label: "Bits", min: 2, max: 16, def: 8, step: 1 }, { key: "rate", label: "Downsample", min: 1, max: 40, def: 6, unit: "×", step: 1 }, { key: "mix", label: "Mix", min: 0, max: 100, def: 100, unit: "%" }] },
  width: { name: "Stereo width", hint: "Mono to extra wide", adv: true, moves: ["width"], params: [{ key: "width", label: "Width", min: 0, max: 200, def: 140, unit: "%" }] },
  deess: { name: "De-esser", hint: "Softens harsh S sounds", adv: true, params: [
    { key: "freq", label: "Above", min: 3000, max: 11000, def: 6000, unit: "Hz" }, { key: "threshold", label: "Threshold", min: -60, max: -10, def: -36, unit: "dB" }, { key: "amount", label: "Amount", min: 0, max: 100, def: 60, unit: "%" }] },
  limit: { name: "Limiter", hint: "Louder without clipping", adv: true, moves: ["gain", "out"], params: [
    { key: "gain", label: "Push", min: 0, max: 24, def: 4, unit: "dB", step: 0.5 }, { key: "out", label: "Output", min: -12, max: 0, def: 0, unit: "dB", step: 0.5 }] },
};

export const makeFx = (type: FxType, p: Record<string, number> = {}): Fx => ({
  id: uid(), type, on: true, p: { ...Object.fromEntries(FX[type].params.map((x) => [x.key, x.def])), ...p },
});

type Preset = { name: string; group: string; fx: () => Fx[] };
const f = makeFx;
export const FX_PRESETS: Preset[] = [
  { group: "Vocals", name: "Clean lead", fx: () => [f("gate"), f("eq", { cut: 90, mid: -2, midf: 400, high: 3 }), f("comp", { gain: 4 }), f("reverb", { size: 1.4, mix: 12 })] },
  { group: "Vocals", name: "Tuned pop", fx: () => [f("tune", { amount: 100, speed: 10 }), f("eq", { cut: 110, high: 4 }), f("comp", { threshold: -28, ratio: 5, gain: 5 }), f("delay", { mix: 14 }), f("reverb", { mix: 16 })] },
  { group: "Vocals", name: "Hard tune", fx: () => [f("tune", { amount: 100, speed: 0 }), f("eq", { cut: 140, high: 5 }), f("comp", { threshold: -30, ratio: 8, gain: 6 }), f("reverb", { size: 2.6, mix: 20 })] },
  { group: "Vocals", name: "Rap upfront", fx: () => [f("gate"), f("eq", { cut: 100, mid: 2, midf: 3000, high: 2 }), f("comp", { threshold: -30, ratio: 7, attack: 2, gain: 6 }), f("drive", { amount: 8, mix: 25 })] },
  { group: "Vocals", name: "Stacked harmony", fx: () => [f("tune", { harmony: 3, blend: 45, speed: 25 }), f("eq", { cut: 120, high: 2 }), f("comp", { gain: 3 }), f("reverb", { size: 3, mix: 26 })] },
  { group: "Vocals", name: "Phone call", fx: () => [f("filter", { type: 1, freq: 500, q: 1 }), f("filter", { type: 0, freq: 3000, q: 1 }), f("drive", { amount: 35, mix: 60 })] },
  { group: "Vocals", name: "Deep voice", fx: () => [f("voice", { semi: -5 }), f("eq", { low: 3 }), f("comp", { gain: 3 })] },
  { group: "Guitar", name: "Clean amp", fx: () => [f("drive", { amount: 12, tone: 5000 }), f("eq", { low: 2, mid: -2, high: 2 }), f("chorus", { mix: 20 }), f("reverb", { size: 1.2, mix: 18 })] },
  { group: "Guitar", name: "Crunch", fx: () => [f("drive", { amount: 55, tone: 4200, mix: 100 }), f("eq", { cut: 80, mid: 3, midf: 900 }), f("reverb", { size: 0.9, mix: 10 })] },
  { group: "Guitar", name: "High gain", fx: () => [f("gate", { threshold: -50 }), f("drive", { amount: 95, tone: 3800, mix: 100 }), f("eq", { cut: 90, low: 3, mid: -4, midf: 700, high: 2 })] },
  { group: "Bass", name: "Round bass", fx: () => [f("comp", { threshold: -26, ratio: 5, gain: 4 }), f("eq", { low: 3, high: -4 })] },
  { group: "Bass", name: "Dirty bass", fx: () => [f("drive", { amount: 45, tone: 2500, mix: 55 }), f("comp", { gain: 3 })] },
  { group: "Creative", name: "Lo-fi", fx: () => [f("filter", { type: 0, freq: 3200, q: 1 }), f("drive", { amount: 22 }), f("chorus", { rate: 0.4, depth: 60, mix: 35 })] },
  { group: "Creative", name: "Underwater", fx: () => [f("filter", { type: 0, freq: 500, q: 6 }), f("chorus", { rate: 0.3, depth: 80, mix: 60 }), f("reverb", { size: 4, mix: 35 })] },
  { group: "Creative", name: "Big space", fx: () => [f("delay", { time: 3, feedback: 45, mix: 25 }), f("reverb", { size: 7, mix: 45 })] },
  { group: "Vocals", name: "Airy voice", fx: () => [f("eq", { cut: 100, high: 3 }), f("comp", { threshold: -22, gain: 1 }), f("reverb", { size: 2.5, mix: 18 })] },
  { group: "Vocals", name: "Warm voice", fx: () => [f("eq", { cut: 75, low: 2, high: -2 }), f("comp", { threshold: -20, ratio: 3, gain: 1 })] },
  { group: "Vocals", name: "Short slap", fx: () => [f("delay", { time: 0, feedback: 12, mix: 20 }), f("eq", { cut: 100, mid: -1, midf: 500 })] },
  { group: "Vocals", name: "Wide backing", fx: () => [f("chorus", { rate: 0.7, depth: 45, mix: 35 }), f("reverb", { size: 2.8, mix: 25 })] },
  { group: "Vocals", name: "Whisper space", fx: () => [f("eq", { cut: 180, high: 2 }), f("delay", { time: 2, feedback: 35, mix: 18 }), f("reverb", { size: 4, mix: 30 })] },
  { group: "Vocals", name: "Low harmony", fx: () => [f("tune", { harmony: 4, blend: 25, amount: 65, speed: 60 }), f("eq", { cut: 90, high: -1 })] },
  { group: "Vocals", name: "Tight speech", fx: () => [f("gate", { threshold: -40, release: 100 }), f("eq", { cut: 120, mid: 2, midf: 2500 }), f("comp", { threshold: -24, ratio: 4, gain: 1 })] },
  { group: "Guitar", name: "Glass clean", fx: () => [f("eq", { cut: 100, low: -2, high: 2 }), f("chorus", { rate: 0.5, depth: 30, mix: 25 })] },
  { group: "Guitar", name: "Warm picking", fx: () => [f("eq", { cut: 70, low: 1, mid: -2, midf: 800, high: -2 }), f("comp", { threshold: -20, ratio: 3, gain: 1 })] },
  { group: "Guitar", name: "Dry grit", fx: () => [f("drive", { amount: 35, tone: 4500, mix: 45 }), f("eq", { cut: 90, high: -2 })] },
  { group: "Guitar", name: "Room rhythm", fx: () => [f("comp", { threshold: -20, ratio: 3, gain: 0 }), f("reverb", { size: 0.6, tone: 4500, mix: 16 })] },
  { group: "Guitar", name: "Wide shimmer", fx: () => [f("chorus", { rate: 1.2, depth: 55, mix: 40 }), f("reverb", { size: 3.5, tone: 8000, mix: 25 })] },
  { group: "Guitar", name: "Dotted echo", fx: () => [f("delay", { time: 2, feedback: 32, mix: 22 }), f("reverb", { size: 1.5, mix: 12 })] },
  { group: "Guitar", name: "Dark fuzz", fx: () => [f("drive", { amount: 75, tone: 2200, mix: 65 }), f("eq", { cut: 120, mid: -2, midf: 800, high: -3 })] },
  { group: "Bass", name: "Sub control", fx: () => [f("filter", { type: 0, freq: 900, q: 0.5 }), f("comp", { threshold: -18, ratio: 4, attack: 15, gain: 0 })] },
  { group: "Bass", name: "Bass presence", fx: () => [f("eq", { cut: 30, low: -1, mid: 2, midf: 900, high: -2 }), f("comp", { threshold: -20, ratio: 3, gain: 0 })] },
  { group: "Bass", name: "Bass grit", fx: () => [f("drive", { amount: 30, tone: 1800, mix: 40 }), f("eq", { cut: 30, high: -3 })] },
  { group: "Bass", name: "Deep pulse", fx: () => [f("eq", { cut: 25, low: 2, mid: -2, midf: 500, high: -4 }), f("comp", { threshold: -18, ratio: 4, gain: 0 })] },
  { group: "Bass", name: "Bass chorus", fx: () => [f("chorus", { rate: 0.4, depth: 25, mix: 15 }), f("eq", { cut: 35, high: -2 })] },
  { group: "Bass", name: "Pick attack", fx: () => [f("eq", { cut: 35, mid: 2, midf: 1800, high: 1 }), f("comp", { threshold: -18, ratio: 3, attack: 25, gain: 0 })] },
  { group: "Creative", name: "Flutter echo", fx: () => [f("chorus", { rate: 3, depth: 60, mix: 35 }), f("delay", { time: 1, feedback: 40, mix: 25 })] },
  { group: "Creative", name: "Narrow radio", fx: () => [f("filter", { type: 1, freq: 700, q: 0.5 }), f("filter", { type: 0, freq: 2400, q: 0.5 }), f("drive", { amount: 20, mix: 30 })] },
  { group: "Creative", name: "Ghost trail", fx: () => [f("voice", { semi: 12, mix: 35 }), f("delay", { time: 3, feedback: 40, mix: 28 }), f("reverb", { size: 5, mix: 35 })] },
  { group: "Creative", name: "Dark tunnel", fx: () => [f("filter", { type: 0, freq: 1100, q: 1 }), f("delay", { time: 4, feedback: 45, mix: 30 }), f("reverb", { size: 6, tone: 2500, mix: 30 })] },
  { group: "Creative", name: "Broken speaker", fx: () => [f("drive", { amount: 65, tone: 2800, mix: 55 }), f("filter", { type: 1, freq: 300, q: 0.5 })] },
  { group: "Creative", name: "Slow wash", fx: () => [f("chorus", { rate: 0.2, depth: 75, mix: 50 }), f("reverb", { size: 7, tone: 5000, mix: 45 })] },
  { group: "Drums", name: "Kick weight", fx: () => [f("eq", { cut: 25, low: 2, mid: -2, midf: 400 }), f("comp", { threshold: -16, ratio: 4, attack: 20, release: 100, gain: 0 })] },
  { group: "Drums", name: "Snare snap", fx: () => [f("eq", { cut: 100, mid: 2, midf: 2200, high: 1 }), f("comp", { threshold: -18, ratio: 4, attack: 15, release: 100, gain: 0 })] },
  { group: "Drums", name: "Drum glue", fx: () => [f("comp", { threshold: -18, ratio: 2, attack: 30, release: 150, gain: 0 }), f("eq", { cut: 30, high: 1 })] },
  { group: "Drums", name: "Dusty drums", fx: () => [f("filter", { type: 0, freq: 5500, q: 0.5 }), f("drive", { amount: 20, tone: 5000, mix: 25 })] },
  { group: "Drums", name: "Small drum room", fx: () => [f("reverb", { size: 0.4, tone: 5000, mix: 15 }), f("eq", { cut: 40, mid: -1, midf: 500 })] },
  { group: "Drums", name: "Bright percussion", fx: () => [f("eq", { cut: 180, mid: -1, midf: 1000, high: 2 }), f("comp", { threshold: -15, ratio: 2, attack: 10, gain: 0 })] },
  { group: "Drums", name: "Parallel grit", fx: () => [f("drive", { amount: 55, tone: 6000, mix: 18 }), f("comp", { threshold: -16, ratio: 3, attack: 20, gain: 0 })] },
  { group: "Keys", name: "Piano room", fx: () => [f("eq", { cut: 50, mid: -1, midf: 400 }), f("reverb", { size: 1.2, mix: 18 })] },
  { group: "Keys", name: "Soft keys", fx: () => [f("filter", { type: 0, freq: 4500, q: 0.5 }), f("reverb", { size: 2, tone: 4000, mix: 20 })] },
  { group: "Keys", name: "Wide electric keys", fx: () => [f("chorus", { rate: 0.8, depth: 35, mix: 30 }), f("reverb", { size: 1.8, mix: 15 })] },
  { group: "Keys", name: "Keys echo", fx: () => [f("delay", { time: 1, feedback: 25, mix: 20 }), f("eq", { cut: 80, high: -1 })] },
  { group: "Keys", name: "Keys bite", fx: () => [f("drive", { amount: 18, tone: 6500, mix: 25 }), f("eq", { cut: 80, mid: 2, midf: 1800 })] },
  { group: "Keys", name: "Dream keys", fx: () => [f("chorus", { rate: 0.3, depth: 50, mix: 35 }), f("reverb", { size: 4, tone: 6000, mix: 30 })] },
  { group: "Keys", name: "Dry piano", fx: () => [f("eq", { cut: 60, low: -1, mid: 1, midf: 2500 }), f("comp", { threshold: -18, ratio: 2, attack: 25, gain: 0 })] },
];

const db = (x: number) => 10 ** (x / 20);
const DELAY_BEATS = [0.25, 0.5, 0.75, 1, 2];

function driveCurve(amount: number) {
  const k = 1 + (amount / 100) ** 2 * 60;
  const c = new Float32Array(2048);
  for (let i = 0; i < c.length; i++) c[i] = Math.tanh(k * ((i / (c.length - 1)) * 2 - 1)) / Math.tanh(k);
  return c;
}

const irs = new WeakMap<BaseAudioContext, Map<number, AudioBuffer>>();
function impulse(ctx: BaseAudioContext, size: number) {
  let cache = irs.get(ctx);
  if (!cache) irs.set(ctx, (cache = new Map()));
  let ir = cache.get(size);
  if (!ir) {
    const n = Math.ceil(size * ctx.sampleRate);
    ir = ctx.createBuffer(2, n, ctx.sampleRate);
    for (let ch = 0; ch < 2; ch++) {
      const d = ir.getChannelData(ch);
      // Seeded noise, so an export sounds identical to playback.
      let s = 1234567 + ch * 7919;
      for (let i = 0; i < n; i++) {
        s = (Math.imul(s, 1103515245) + 12345) & 0x7fffffff;
        d[i] = ((s / 0x3fffffff) - 1) * Math.exp((-6.9 * i) / n) * Math.min(1, i / 200);
      }
    }
    cache.set(size, ir);
  }
  return ir;
}

export type FxNode = {
  input: AudioNode; output: AudioNode; stop: () => void;
  /** Applies knob values, now or at a set time. */
  set: (p: Record<string, number>, m: Meta, at?: number) => void;
  /** Schedules anything tied to the beat, for beats [from, to) with `from` at `at` seconds. */
  beat?: (p: Record<string, number>, m: Meta, from: number, to: number, at: number) => void;
  /** Drops whatever was scheduled after `at`. */
  hush: (at: number) => void;
};
/** Knobs that can be automated, and what a lane value from 0 to 1 means for one. Pitch-like knobs move by octave. */
export const movable = (t: FxType) => FX[t].params.filter((p) => FX[t].moves?.includes(p.key));
export const fromLane = (p: Pick<Param, "min" | "max" | "unit">, v: number) => (p.unit === "Hz" && p.min >= 20 ? p.min * (p.max / p.min) ** v : p.min + (p.max - p.min) * v);
export const toLane = (p: Pick<Param, "min" | "max" | "unit">, x: number) => (p.unit === "Hz" && p.min >= 20 ? Math.log(x / p.min) / Math.log(p.max / p.min) : (x - p.min) / (p.max - p.min));
const PULSE = [4, 2, 1, 0.5, 0.25, 1 / 3];

/** Builds one effect. `set` updates it live, so moving a knob never interrupts playback. */
export function buildFx(ctx: BaseAudioContext, type: FxType, initial: Record<string, number>, meta: Meta): FxNode {
  const gain = (v = 1) => new GainNode(ctx, { gain: v });
  const input = gain();
  const output = gain();
  let when = 0;
  const touched = new Set<AudioParam>();
  const put = (a: AudioParam, v: number) => {
    if (when) { touched.add(a); a.setTargetAtTime(v, when, 0.015); }
    else if (ctx instanceof OfflineAudioContext) a.value = v;
    else a.setTargetAtTime(v, ctx.currentTime, 0.015);
  };
  let beat: FxNode["beat"];
  let stop = () => {};
  let set: FxNode["set"] = () => {};
  const wetDry = (wetIn: AudioNode, wetOut: AudioNode) => {
    const dry = gain();
    const wet = gain(0);
    input.connect(dry).connect(output);
    input.connect(wetIn);
    wetOut.connect(wet).connect(output);
    return (mix: number) => { put(dry.gain, 1 - mix / 100); put(wet.gain, mix / 100); };
  };

  if (type === "eq") {
    const cut = new BiquadFilterNode(ctx, { type: "highpass", Q: 0.7 });
    const low = new BiquadFilterNode(ctx, { type: "lowshelf", frequency: 160 });
    const mid = new BiquadFilterNode(ctx, { type: "peaking", Q: 0.9 });
    const high = new BiquadFilterNode(ctx, { type: "highshelf", frequency: 6500 });
    input.connect(cut).connect(low).connect(mid).connect(high).connect(output);
    set = (p) => { put(cut.frequency, p.cut); put(low.gain, p.low); put(mid.gain, p.mid); put(mid.frequency, p.midf); put(high.gain, p.high); };
  } else if (type === "comp") {
    const c = new DynamicsCompressorNode(ctx, { knee: 6 });
    input.connect(c).connect(output);
    set = (p) => { put(c.threshold, p.threshold); put(c.ratio, p.ratio); put(c.attack, p.attack / 1000); put(c.release, p.release / 1000); put(output.gain, db(p.gain)); };
  } else if (type === "drive") {
    const shaper = new WaveShaperNode(ctx, { oversample: "4x" });
    const tone = new BiquadFilterNode(ctx, { type: "lowpass", Q: 0.5 });
    const mix = wetDry(shaper, shaper.connect(tone));
    let last = -1;
    set = (p) => { if (p.amount !== last) shaper.curve = driveCurve((last = p.amount)); put(tone.frequency, p.tone); mix(p.mix); };
  } else if (type === "chorus") {
    const merge = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    const bus = gain();
    const parts = [0, 1].map((side) => {
      const d = new DelayNode(ctx, { delayTime: 0.018 + side * 0.006, maxDelayTime: 0.1 });
      const lfo = new OscillatorNode(ctx, { frequency: 1 });
      const depth = gain(0);
      lfo.connect(depth).connect(d.delayTime);
      lfo.start(side * 0.13);
      bus.connect(d);
      const mono = new GainNode(ctx, { channelCount: 1, channelCountMode: "explicit" });
      d.connect(mono).connect(merge, 0, side);
      return { lfo, depth };
    });
    const mix = wetDry(bus, merge);
    set = (p) => { for (const x of parts) { put(x.lfo.frequency, p.rate); put(x.depth.gain, (p.depth / 100) * 0.008); } mix(p.mix); };
    stop = () => parts.forEach((x) => x.lfo.stop());
  } else if (type === "filter") {
    const b = new BiquadFilterNode(ctx);
    input.connect(b).connect(output);
    set = (p) => { b.type = p.type ? "highpass" : "lowpass"; put(b.frequency, p.freq); put(b.Q, p.q); };
  } else if (type === "delay") {
    const d = new DelayNode(ctx, { maxDelayTime: 8 });
    const fb = gain(0);
    const damp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 5000 });
    d.connect(damp).connect(fb).connect(d);
    const mix = wetDry(d, d);
    set = (p, m) => { put(d.delayTime, Math.min(8, DELAY_BEATS[p.time] * secPerBeat(m))); put(fb.gain, p.feedback / 100); mix(p.mix); };
  } else if (type === "reverb") {
    const conv = new ConvolverNode(ctx);
    const tone = new BiquadFilterNode(ctx, { type: "lowpass", Q: 0.3 });
    const mix = wetDry(conv, conv.connect(tone));
    let last = 0;
    set = (p) => { if (p.size !== last) conv.buffer = impulse(ctx, (last = p.size)); put(tone.frequency, p.tone); mix(p.mix); };
  } else if (type === "eqx") {
    const b = eqxBands(ctx);
    b.reduce((x: AudioNode, n) => x.connect(n), input).connect(output);
    set = (p) => eqxSet(b, p, put);
  } else if (type === "phaser") {
    const stages = [300, 600, 1200, 2400].map((frequency) => new BiquadFilterNode(ctx, { type: "allpass", frequency, Q: 0.6 }));
    const lfo = new OscillatorNode(ctx), depth = gain(0), fb = gain(0), back = new DelayNode(ctx, { delayTime: 0.003 }), wetIn = gain();
    stages.reduce((x: AudioNode, n) => x.connect(n), wetIn).connect(fb).connect(back).connect(wetIn);
    lfo.connect(depth); for (const n of stages) depth.connect(n.detune);
    lfo.start();
    const mix = wetDry(wetIn, stages[3]);
    set = (p) => { put(lfo.frequency, p.rate); put(depth.gain, p.depth * 18); put(fb.gain, p.feedback / 100); mix(p.mix); };
    stop = () => lfo.stop();
  } else if (type === "flanger") {
    const d = new DelayNode(ctx, { delayTime: 0.0045, maxDelayTime: 0.05 }), lfo = new OscillatorNode(ctx), depth = gain(0), fb = gain(0);
    lfo.connect(depth).connect(d.delayTime); d.connect(fb).connect(d); lfo.start();
    const mix = wetDry(d, d);
    set = (p) => { put(lfo.frequency, p.rate); put(depth.gain, (p.depth / 100) * 0.0035); put(fb.gain, p.feedback / 100); mix(p.mix); };
    stop = () => lfo.stop();
  } else if (type === "sweep") {
    const b = new BiquadFilterNode(ctx), lfo = new OscillatorNode(ctx), depth = gain(0);
    lfo.connect(depth).connect(b.detune); lfo.start();
    input.connect(b).connect(output);
    set = (p) => { b.type = (["lowpass", "highpass", "bandpass"] as const)[p.type] ?? "lowpass"; put(b.frequency, p.freq); put(depth.gain, p.range * 600); put(lfo.frequency, p.rate); put(b.Q, p.q); };
    stop = () => lfo.stop();
  } else if (type === "pingpong") {
    const l = new DelayNode(ctx, { maxDelayTime: 8 }), r = new DelayNode(ctx, { maxDelayTime: 8 }), fb = gain(0), damp = new BiquadFilterNode(ctx, { type: "lowpass", frequency: 6000 });
    const mono = new GainNode(ctx, { channelCount: 1, channelCountMode: "explicit" }), merge = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    mono.connect(l).connect(r).connect(damp).connect(fb).connect(l);
    l.connect(merge, 0, 0); r.connect(merge, 0, 1);
    const mix = wetDry(mono, merge);
    set = (p, m) => { for (const d of [l, r]) put(d.delayTime, Math.min(8, DELAY_BEATS[p.time] * secPerBeat(m))); put(fb.gain, p.feedback / 100); mix(p.mix); };
  } else if (type === "width") {
    const st = new GainNode(ctx, { channelCount: 2, channelCountMode: "explicit" }), split = new ChannelSplitterNode(ctx, { numberOfOutputs: 2 }), merge = new ChannelMergerNode(ctx, { numberOfInputs: 2 });
    const same = [gain(), gain()], cross = [gain(0), gain(0)];
    input.connect(st).connect(split);
    for (const i of [0, 1]) { split.connect(same[i], i); same[i].connect(merge, 0, i); split.connect(cross[i], i); cross[i].connect(merge, 0, 1 - i); }
    merge.connect(output);
    set = (p) => { const w = p.width / 100; for (const i of [0, 1]) { put(same[i].gain, (1 + w) / 2); put(cross[i].gain, (1 - w) / 2); } };
  } else if (type === "pulse") {
    const g = gain(), pan = new StereoPannerNode(ctx);
    input.connect(g).connect(pan).connect(output);
    const rest = () => { g.gain.value = 1; pan.pan.value = 0; };
    beat = (p, m, from, to, at) => {
      touched.add(g.gain); touched.add(pan.pan);
      const every = p.rate === 0 ? m.beats : PULSE[p.rate], spb = secPerBeat(m), low = 1 - p.depth / 100, side = p.shape === 3;
      const a = side ? pan.pan : g.gain, level = (x: number) => [x < 0.5 ? 1 : low, low + (1 - low) * (0.5 + 0.5 * Math.cos(2 * Math.PI * x)), low + (1 - low) * Math.min(1, x / 0.7) ** 1.6, Math.sin(2 * Math.PI * x) * (p.depth / 100)][p.shape] ?? 1;
      // Small steps, plus the exact beat a cell turns over on.
      const step = Math.min(0.012 / spb, every / 8), marks: number[] = [];
      for (let b = from; b < to - 1e-9; b += step) marks.push(b);
      if (p.shape !== 1 && !side) for (let k = Math.ceil(from / (every / 2) - 1e-9); k * (every / 2) < to - 1e-9; k++) marks.push(k * (every / 2));
      for (const b of marks.sort((x, y) => x - y)) { const x = b / every + 1e-7; a.setTargetAtTime(level(x - Math.floor(x)), at + (b - from) * spb, side || p.shape === 1 ? 0.01 : 0.003); }
    };
    stop = rest;
  } else if (type === "limit") {
    const drive = gain(), l = new AudioWorkletNode(ctx, "limiter", { outputChannelCount: [2] });
    input.connect(drive).connect(l).connect(output);
    set = (p) => { put(drive.gain, db(p.gain)); put(output.gain, db(p.out)); };
    stop = () => l.port.postMessage("stop");
  } else if (type === "crush" || type === "deess" || type === "punch") {
    const node = new AudioWorkletNode(ctx, type, { outputChannelCount: [2], processorOptions: initial });
    input.connect(node).connect(output);
    set = (p) => node.port.postMessage(p);
    stop = () => node.port.postMessage("stop");
  } else {
    const msg = (p: Record<string, number>, m: Meta) =>
      type === "gate" ? p
        : type === "voice" ? { semi: p.semi, mix: p.mix / 100 }
          : { tune: true, amount: p.amount / 100, speed: p.speed, harmony: p.harmony, blend: p.blend / 100, key: m.key, scale: SCALES[m.scale] };
    const node = new AudioWorkletNode(ctx, type === "gate" ? "gate" : "tuner", { outputChannelCount: [2], processorOptions: msg(initial, meta) });
    input.connect(node).connect(output);
    set = (p, m) => node.port.postMessage(msg(p, m));
    stop = () => node.port.postMessage("stop");
  }
  return {
    input, output, stop, beat,
    set: (p, m, at) => { when = at ?? 0; set(p, m); when = 0; },
    hush: (at) => { for (const a of touched) a.cancelScheduledValues(at); if (type === "pulse") for (const a of touched) a.setTargetAtTime(a.maxValue === 1 ? 0 : 1, at, 0.01); touched.clear(); },
  };
}

/** The graphic EQ's filters, shared with the curve drawn on screen so the two always agree. */
export const eqxBands = (ctx: BaseAudioContext) => (["highpass", "lowshelf", "peaking", "peaking", "highshelf", "lowpass"] as const).map((type) => new BiquadFilterNode(ctx, { type, Q: 0.7 }));
export const eqxSet = ([hp, ls, b1, b2, hs, lp]: BiquadFilterNode[], p: Record<string, number>, put: (a: AudioParam, v: number) => void) => {
  put(hp.frequency, p.hp); put(ls.frequency, p.lsf); put(ls.gain, p.lsg); put(b1.frequency, p.b1f); put(b1.gain, p.b1g); put(b1.Q, p.b1q);
  put(b2.frequency, p.b2f); put(b2.gain, p.b2g); put(b2.Q, p.b2q); put(hs.frequency, p.hsf); put(hs.gain, p.hsg); put(lp.frequency, p.lp);
};

// ---- Mastering ----
type Master = { name: string; hint: string; low: number; mid: number; high: number; threshold: number; drive: number; push: number };
export const MASTERS: Record<string, Master> = {
  none: { name: "Off", hint: "Just your mix, with peaks caught", low: 0, mid: 0, high: 0, threshold: 0, drive: 0, push: 0 },
  balanced: { name: "Balanced", hint: "Gentle glue and level", low: 1, mid: 0, high: 1.5, threshold: -18, drive: 0, push: 3 },
  loud: { name: "Loud", hint: "Dense and competitive", low: 1.5, mid: 0.5, high: 2, threshold: -24, drive: 6, push: 7 },
  warm: { name: "Warm", hint: "Fuller lows, softer top", low: 2.5, mid: 0, high: -1.5, threshold: -20, drive: 8, push: 3 },
  bright: { name: "Bright", hint: "Open and airy", low: -0.5, mid: 0, high: 4, threshold: -18, drive: 0, push: 3 },
  punch: { name: "Punch", hint: "Drums and bass forward", low: 3, mid: -1.5, high: 1.5, threshold: -16, drive: 4, push: 5 },
  tape: { name: "Tape", hint: "Rounded and saturated", low: 2, mid: 0.5, high: -3, threshold: -22, drive: 14, push: 4 },
};

export function buildMaster(ctx: BaseAudioContext, id: string) {
  const m = MASTERS[id] ?? MASTERS.none;
  const input = new GainNode(ctx);
  // For audio that goes back into the song: nothing added, not even the limiter's short delay.
  if (id === "raw") return { input, output: input as AudioNode };
  const eq = [
    new BiquadFilterNode(ctx, { type: "lowshelf", frequency: 120, gain: m.low }),
    new BiquadFilterNode(ctx, { type: "peaking", frequency: 1500, Q: 0.6, gain: m.mid }),
    new BiquadFilterNode(ctx, { type: "highshelf", frequency: 8000, gain: m.high }),
  ];
  let tail: AudioNode = input;
  const add = (n: AudioNode) => { tail.connect(n); tail = n; };
  if (id in MASTERS && id !== "none") {
    eq.forEach(add);
    add(new DynamicsCompressorNode(ctx, { threshold: m.threshold, ratio: 2.5, attack: 0.02, release: 0.2, knee: 12 }));
    if (m.drive) add(new WaveShaperNode(ctx, { curve: driveCurve(m.drive), oversample: "4x" }));
    add(new GainNode(ctx, { gain: db(m.push) }));
  }
  const limiter = new AudioWorkletNode(ctx, "limiter", { outputChannelCount: [2] });
  add(limiter);
  return { input, output: limiter as AudioNode };
}
