import { type Meta, type Note, SCALES, type Track, newTrack } from "../audio/model.ts";
import { makeFx } from "../audio/fx.ts";
import { STYLES } from "./starter.ts";

export type Loop = { id: string; name: string; style: string; kind: "Drums" | "Bass" | "Chords" | "Melody"; color: number; length: number; track: () => Track; notes: (m: Meta) => Note[] };

/** Steady pseudo-random numbers, so a loop is the same every time and for everyone. */
const seeded = (s: number) => () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 2 ** 32; };
const BARS = 4;

/** Loops are written from the same patterns as the idea starter. They follow the song's key and tempo. */
export const LOOPS: Loop[] = Object.entries(STYLES).flatMap(([id, s], si) => {
  const sw = (b: number) => b + (Math.round(b * 4) % 2 ? s.swing : 0);
  const at = (m: Meta) => (d: number, oct: number) => { const sc = SCALES[m.scale]; return 12 * (oct + 1) + m.key + sc[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7); };
  const make = (name: string, kind: Loop["kind"], color: number, track: () => Track, notes: Loop["notes"]): Loop => ({ id: `${id}-${name}`, name: `${s.name} ${name}`, style: s.name, kind, color, length: BARS * 4, track, notes });
  const kit = () => newTrack("drums", 0, "Drums", s.kit);
  const hits = (keep: (pad: number, step: number, bar: number) => boolean, fill: boolean) => () => {
    const rnd = seeded(si * 97 + 5), out: Note[] = [];
    for (let bar = 0; bar < BARS; bar++) {
      for (const [pad, steps] of Object.entries(s.beat)) [...steps].forEach((c, i) => {
        const roll = rnd();
        if (c === "." || (c === "?" && roll < 0.5) || !keep(Number(pad), i, bar)) return;
        out.push({ p: Number(pad), s: bar * 4 + sw(i / 4), l: 0.25, v: c === "x" ? 0.88 : 0.45 });
      });
      if (fill && bar === BARS - 1) [1, 1, 8, 7, 7, 6].forEach((p, i) => out.push({ p, s: bar * 4 + 2.5 + i * 0.25, l: 0.25, v: 0.55 + i * 0.07 }));
    }
    return out;
  };
  const loops = [
    make("beat", "Drums", 0, kit, hits(() => true, false)),
    make("beat with fill", "Drums", 0, kit, hits((_, i, bar) => bar < BARS - 1 || i < 10, true)),
    make("hats and perc", "Drums", 0, kit, hits((p) => p > 3, false)),
  ];
  s.chords.slice(0, 2).forEach((prog, v) => {
    const n = v ? " 2" : "";
    loops.push(
      make(`bass${n}`, "Bass", 2, () => newTrack("instrument", 0, "Bass", s.bass), (m) => prog.flatMap((root, bar) => s.bassline.map((r, i) => ({ p: at(m)(root + (i === s.bassline.length - 1 && bar % 2 ? 4 : 0), 1), s: bar * 4 + sw(r), l: Math.max(0.3, ((s.bassline[i + 1] ?? 4) - r) * 0.85), v: 0.8 })))),
      make(`chords${n}`, "Chords", 1, () => ({ ...newTrack("instrument", 0, "Chords", s.keys, [makeFx("reverb", { mix: 22 })]), volume: 0.6 }), (m) => prog.flatMap((root, bar) => s.rhythm.flatMap((r, i) => [0, 2, 4, 6].map((d) => { const p = at(m)(root + d, 3); return { p: p > 67 ? p - 12 : p, s: bar * 4 + sw(r), l: ((s.rhythm[i + 1] ?? 4) - r) * 0.92, v: 0.6 }; })))),
      make(`arp${n}`, "Melody", 5, () => ({ ...newTrack("instrument", 0, "Arp", s.lead, [makeFx("delay", { mix: 20 })]), volume: 0.5 }), (m) => prog.flatMap((root, bar) => Array.from({ length: 8 }, (_, i) => ({ p: at(m)(root + [0, 2, 4, 7, 4, 2, 4, 2][i], 4), s: bar * 4 + sw(i / 2), l: 0.42, v: i % 4 ? 0.55 : 0.75 })))),
      make(`melody${n}`, "Melody", 6, () => ({ ...newTrack("instrument", 0, "Melody", s.lead, [makeFx("delay", { mix: 22 }), makeFx("reverb", { mix: 20 })]), volume: 0.5 }), (m) => {
        const rnd = seeded(si * 31 + v * 7 + 3), motif = Array.from({ length: 8 }, (_, i) => ({ s: i, on: i % 4 === 0 || rnd() < 0.55, d: [0, 1, 2, 2, 4][Math.floor(rnd() * 5)], half: rnd() < 0.35 }));
        return prog.flatMap((root, bar) => motif.filter((x) => x.on && Math.floor(x.s / 4) === bar % 2).map((x) => ({ p: at(m)(root + x.d + (bar === 3 && x.s % 4 === 3 ? 1 : 0), 4), s: bar * 4 + sw((x.s % 4) + (x.half ? 0.5 : 0)), l: x.half ? 0.45 : 0.8, v: 0.72 })));
      }),
    );
  });
  return loops;
});
