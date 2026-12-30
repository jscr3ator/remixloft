import { X } from "lucide-react";
import { type CSSProperties, type KeyboardEvent as RKE, type PointerEvent as RPE, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { LINES } from "../audio/model.ts";

export function Badge({ text, color, size = 36, src, square }: { text: string; color: number; size?: number; src?: string | null; square?: boolean }) {
  return (
    <span className="badge" style={{ width: size, height: size, fontSize: size * 0.44, ...(square ? { borderRadius: 8 } : {}), "--c": LINES[color % LINES.length].hex } as CSSProperties} aria-hidden>
      {src ? <img src={src} alt="" loading="lazy" /> : text.slice(0, 1).toUpperCase()}
    </span>
  );
}
const hueOf = (s: string) => [...s].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % LINES.length;
export const Avatar = ({ user, size = 36 }: { user: { username: string; avatar_id?: string | null }; size?: number }) => (
  <Badge text={user.username} color={hueOf(user.username.toLowerCase())} size={size} src={user.avatar_id && `/api/assets/${user.avatar_id}`} />
);

export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return (
    <dialog ref={ref} className={wide ? "wide" : ""} aria-label={title} onClose={(e) => e.target === ref.current && onClose()}
      onPointerDown={(e) => e.target === ref.current && ref.current.close()}>
      <div>
        <header><h2>{title}</h2><button className="icon" aria-label="Close" onClick={() => ref.current?.close()}><X size={20} /></button></header>
        {children}
      </div>
    </dialog>
  );
}

export function Menu({ label, trigger, children, className = "icon", place = "" }: { label: string; trigger: ReactNode; children: ReactNode; className?: string; place?: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null);
  // Shown in the browser's top layer, so nothing on the page can cover it or cut it off.
  useLayoutEffect(() => {
    const el = box.current, by = ref.current;
    if (!open || !el || !by) return;
    el.showPopover();
    const put = () => {
      const r = by.getBoundingClientRect(), w = el.offsetWidth, h = el.offsetHeight, gap = 6, edge = 8;
      const x = place === "left" ? r.left : place === "mid" ? r.left + r.width / 2 - w / 2 : r.right - w;
      const under = r.bottom + gap, over = r.top - gap - h;
      const y = place === "up" ? (over >= edge ? over : under) : under + h <= innerHeight - edge || over < edge ? under : over;
      el.style.left = `${Math.max(edge, Math.min(x, innerWidth - w - edge))}px`;
      el.style.top = `${Math.max(edge, Math.min(y, innerHeight - h - edge))}px`;
    };
    put();
    const size = new ResizeObserver(put);
    size.observe(el);
    addEventListener("resize", put);
    document.addEventListener("scroll", put, true);
    return () => { size.disconnect(); removeEventListener("resize", put); document.removeEventListener("scroll", put, true); };
  }, [open, place]);
  useEffect(() => {
    if (!open) return;
    const away = (e: Event) => { if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", away);
    return () => { document.removeEventListener("pointerdown", away); document.removeEventListener("keydown", away); };
  }, [open]);
  return (
    <div className="pop" ref={ref}>
      <button className={className} aria-label={label} title={label} aria-expanded={open} onClick={() => setOpen(!open)}>{trigger}</button>
      {open && <div className="menu" popover="manual" ref={box} onClick={() => setOpen(false)}>{children}</div>}
    </div>
  );
}

type SliderProps = { label: string; value: number; min: number; max: number; step?: number; unit?: string; onChange: (v: number) => void; hide?: boolean; color?: string; reset?: number; text?: string };
export function Slider({ label, value, min, max, step = 1, unit = "", onChange, hide, color, reset, text }: SliderProps) {
  const style = { "--v": `${((value - min) / (max - min)) * 100}%`, ...(color ? { "--c": color } : {}) } as CSSProperties;
  const input = (
    <input type="range" aria-label={label} aria-valuetext={text ?? `${value}${unit}`} min={min} max={max} step={step} value={value} style={style}
      onChange={(e) => onChange(Number(e.target.value))} onDoubleClick={() => reset !== undefined && onChange(reset)} />
  );
  if (hide) return input;
  return <div className="slider"><span>{label}<output>{text ?? `${Math.round(value * 100) / 100}${unit && (unit === "%" || unit.startsWith(":") ? unit : ` ${unit}`)}`}</output></span>{input}</div>;
}
type KnobProps = { label: string; value: number; min: number; max: number; step?: number; unit?: string; reset?: number; text?: string; size?: number; bare?: boolean; onChange: (v: number) => void };
const arc = (a: number, b: number) => {
  const at = (v: number) => { const r = ((v * 270 - 225) * Math.PI) / 180; return `${24 + Math.cos(r) * 20} ${24 + Math.sin(r) * 20}`; };
  return `M${at(a)}A20 20 0 ${(b - a) * 270 > 180 ? 1 : 0} 1 ${at(b)}`;
};
/** Drag up or down, scroll with the arrow keys, double-click to reset. Hold Shift for fine moves. */
export function Knob({ label, value, min, max, step = 1, unit = "", reset, text, size = 46, bare, onChange }: KnobProps) {
  const f = (value - min) / (max - min), centre = min < 0 && max > 0 ? -min / (max - min) : 0;
  const put = (v: number) => { const x = Math.round(Math.min(max, Math.max(min, v)) / step) * step; if (x !== value) onChange(Number(x.toFixed(4))); };
  const down = (e: RPE<HTMLDivElement>) => {
    const el = e.currentTarget, y = e.clientY, x = e.clientX;
    el.setPointerCapture(e.pointerId);
    el.focus({ preventScroll: true });
    const move = (m: PointerEvent) => put(value + ((y - m.clientY + (m.clientX - x) * 0.5) / (m.shiftKey ? 900 : 170)) * (max - min));
    const up = () => { el.removeEventListener("pointermove", move); el.removeEventListener("pointerup", up); el.removeEventListener("pointercancel", up); };
    el.addEventListener("pointermove", move); el.addEventListener("pointerup", up); el.addEventListener("pointercancel", up);
  };
  const key = (e: RKE) => {
    const d = { ArrowUp: 1, ArrowRight: 1, ArrowDown: -1, ArrowLeft: -1, PageUp: 10, PageDown: -10 }[e.key];
    if (d) { e.preventDefault(); e.stopPropagation(); put(value + d * Math.max(step, (max - min) / 100)); }
  };
  const said = text ?? `${Math.round(value * 100) / 100}${unit === "%" || unit.startsWith(":") ? unit : unit && ` ${unit}`}`;
  return (
    <div className="knob" role="slider" tabIndex={0} aria-label={label} aria-valuemin={min} aria-valuemax={max} aria-valuenow={value} aria-valuetext={said} title={bare ? `${label}: ${said}` : undefined}
      onPointerDown={down} onKeyDown={key} onDoubleClick={() => reset !== undefined && put(reset)}>
      <svg width={size} height={size} viewBox="0 0 48 48" fill="none" strokeWidth="3.5" strokeLinecap="round" aria-hidden>
        <path d={arc(0, 1)} stroke="currentColor" opacity=".16" />
        {Math.abs(f - centre) > 0.004 && <path d={arc(Math.min(f, centre), Math.max(f, centre))} stroke="var(--c, currentColor)" />}
        <path d="M24 13v7" stroke="currentColor" strokeWidth="2.5" transform={`rotate(${f * 270 - 135} 24 24)`} />
      </svg>
      {!bare && <><span>{label}</span><output>{said}</output></>}
    </div>
  );
}
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><h3>{title}</h3>{children}</div>;

/** A filled waveform, the way the studio draws one inside a clip. */
export function shape(peaks: number[], x: number, w: number, mid: number, h: number, from = 0, to = 1) {
  if (!peaks.length) return "";
  const n = 64, sorted = [...peaks].sort((a, b) => a - b), top = sorted.at(-1) || 1, low = sorted[Math.floor(peaks.length * 0.15)] * 0.7;
  const at = (i: number) => (0.06 + Math.max(0, (peaks[Math.min(peaks.length - 1, Math.floor((from + (i / n) * (to - from)) * peaks.length))] - low) / (top - low || 1)) * 0.94) * h * 0.5;
  const up = Array.from({ length: n + 1 }, (_, i) => `${(x + (i / n) * w).toFixed(1)} ${(mid - at(i)).toFixed(1)}`), down = Array.from({ length: n + 1 }, (_, i) => `${(x + ((n - i) / n) * w).toFixed(1)} ${(mid + at(n - i) * 0.82).toFixed(1)}`);
  return `M${up.join("L")}L${down.join("L")}Z`;
}
const SLEEVES = [["#dd9a2b", "#1d1a14"], ["#3d3170", "#eaddc4"], ["#1d5b64", "#f0d9a8"], ["#d4502f", "#f5e8d3"], ["#2a5a3e", "#ecd9a0"], ["#2a4b98", "#f1e4cf"], ["#e3a0ba", "#561830"], ["#d8d2c4", "#26241f"]];
/** Tracks without a cover get a typeset sleeve: the title, set as large as it will go. */
function Sleeve({ title, by, hue }: { title: string; by: string; hue: number }) {
  const [paper, ink] = SLEEVES[hue % SLEEVES.length], seed = [...title].reduce((a, c) => a + c.charCodeAt(0), 0) % 3;
  const words = (title.replace(/\s*[([].*?[)\]]/g, "").trim() || title).split(/\s+/), lines: string[] = [];
  for (const w of words) { const last = lines.at(-1); if (last !== undefined && (last.length + w.length < 7 || lines.length === 4)) lines[lines.length - 1] = `${last} ${w}`; else lines.push(w); }
  // Rough letter widths: an M takes far more room than an i.
  const wide = Math.max(...lines.map((l) => [...l].reduce((n, c) => n + (/[MWmw@—]/.test(c) ? 1.7 : /[ iljtfrI.,'!|]/.test(c) ? 0.65 : 1.05), 0))), size = Math.min(50, 88 / (wide * 0.45), 76 / lines.length / 0.86), step = size * 0.86, tall = step * lines.length;
  const top = seed === 1 ? 93 - tall : 6, side = seed === 2;
  return <svg viewBox="0 0 100 100" style={{ background: paper }} fill={ink}>
    <g transform={side ? "rotate(-90 50 50)" : undefined}>{lines.map((l, i) => <text key={i} x="6" y={top + step * i + size * 0.74} fontSize={size} fontWeight="650" style={{ fontStretch: "75%" }} letterSpacing={-size * 0.02}>{l}</text>)}
      <text x={side ? 94 : 6} textAnchor={side ? "end" : "start"} y={seed === 1 ? 10 : 94} fontSize="4.6" fontWeight="500">{by}</text></g>
  </svg>;
}
export const Art = ({ post: p }: { post: { title: string; display_name: string; hue: number; cover_id?: string | null } }) => (
  <span className="art" aria-hidden>{p.cover_id ? <img src={`/api/assets/${p.cover_id}`} alt="" loading="lazy" /> : <Sleeve title={p.title} by={p.display_name} hue={p.hue} />}</span>
);
