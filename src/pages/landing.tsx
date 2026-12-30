import type { ReactNode } from "react";
import { Link } from "wouter";

const Phone = ({ src, alt, className = "" }: { src: string; alt: string; className?: string }) => <span className={`handset ${className}`}><img src={`/shots/${src}.webp`} alt={alt} width={780} height={1600} loading="lazy" /></span>;
const Start = ({ children }: { children?: ReactNode }) => <div className="row wrap"><Link className="btn solid big" href="/studio/new">Open the studio</Link>{children}</div>;

/** What people who aren't signed in see first. Every picture is the real studio with one of our own songs open. */
export const Intro = () => <>
  <section className="intro">
    <h1>The whole studio is free</h1>
    <p>Record, make beats, mix and release in your browser. You don't need an account to start.</p>
    <Start><Link className="btn big" href="/library?import">Move over from BandLab</Link></Start>
    <div className="stage">
      <img className="screen" src="/shots/studio.webp" srcSet="/shots/studio-1x.webp 1360w, /shots/studio.webp 2720w" sizes="(max-width: 1320px) 100vw, 1280px" width={2720} height={1700} alt="The Remixloft studio with eight tracks playing" fetchPriority="high" />
      <Phone src="phone" alt="The same song open in the studio on a phone" />
    </div>
  </section>
  <ul className="facts">{[["54", "instruments"], ["17", "drum kits"], ["66", "loops"], ["21", "effects"], ["7", "mastering styles"]].map(([n, l]) => <li key={l}><strong>{n}</strong>{l}</li>)}</ul>
  <section className="pair">
    <div><h2>Write every note</h2><p>Play it in on your keyboard or a MIDI controller, or draw it. Fix the timing, move it an octave, or slice it up.</p></div>
    <img className="screen" src="/shots/notes.webp" width={1760} height={1100} loading="lazy" alt="Chords being edited note by note" />
  </section>
  <section className="pair flip">
    <div><h2>Start on your laptop, finish on your phone</h2><p>It's the same studio on both. Save a project to the cloud to open it anywhere, or to work on it live with friends.</p></div>
    <div className="duo"><Phone src="phone-pads" alt="Drum pads on a phone" /><Phone src="phone-mixer" alt="Mastering styles on a phone" /></div>
  </section>
  <section className="wide-shot">
    <div><h2>Mix it and master it</h2><p>Balance every track, add effects, then pick a mastering style. Export MP3, WAV or stems.</p></div>
    <img className="screen" src="/shots/mixer.webp" width={2480} height={678} loading="lazy" alt="Mastering styles beside faders for eight tracks" />
  </section>
</>;

export const Outro = () => <>
  <section className="move">
    <div><h2>Coming from BandLab?</h2><p>Bring your songs with you.</p><Link className="btn solid big" href="/library?import">Import a project</Link></div>
    <ol><li>Open your project in BandLab and download its stems</li><li>Drop the zip into Remixloft</li><li>Every stem lands on its own track, ready to mix</li></ol>
  </section>
  <section className="outro"><h2>Make something today</h2><Start><Link className="btn big" href="/promise">Why it stays free</Link></Start></section>
</>;
