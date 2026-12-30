import { type ReactNode, Suspense, lazy } from "react";
import { Link } from "wouter";

const Demo = lazy(() => import("../demo/Demo.tsx").then((m) => ({ default: m.Demo })));

const Phone = ({ src, alt, className = "" }: { src: string; alt: string; className?: string }) => <span className={`handset ${className}`}><img src={`/shots/${src}.webp`} alt={alt} width={780} height={1600} loading="lazy" /></span>;
const Start = ({ children }: { children?: ReactNode }) => <div className="row wrap"><Link className="btn solid big" href="/studio/new">Open the studio</Link>{children}</div>;

const Down = () => <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d="M12 3v12m-5-5 5 5 5-5M4 20h16" /></svg>;
const CODE = "https://github.com/jscr3ator/remixloft";

/** What people who aren't signed in see first. The song at the top is a real project, and every picture is the real studio. */
export const Intro = () => <>
  <section className="intro">
    <header><h1>A full music studio, free in your browser</h1><div><p>Record, make beats, mix and release. You don't need an account to start.</p><Start><Link className="btn big" href="/library?import">Move over from BandLab</Link></Start></div></header>
    <Suspense fallback={<div className="demo wait" />}><Demo /></Suspense>
    <div className="under"><p className="small mute">A real project. Play it, mute a track, change the mix.</p><nav className="links"><a className="oss" href="/android"><Down />Android app</a><a className="oss" href={CODE} target="_blank" rel="noreferrer"><svg viewBox="0 0 16 16" width="18" height="18" fill="currentColor" aria-hidden><path d="M8 0a8 8 0 0 0-2.53 15.59c.4.07.55-.17.55-.38v-1.33c-2.23.48-2.7-1.07-2.7-1.07-.36-.93-.89-1.17-.89-1.17-.73-.5.05-.49.05-.49.8.06 1.23.83 1.23.83.71 1.22 1.87.87 2.33.66.07-.52.28-.87.5-1.07-1.77-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82a7.6 7.6 0 0 1 4 0c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48v2.19c0 .21.15.46.55.38A8 8 0 0 0 8 0Z" /></svg>Open source on GitHub</a></nav></div>
  </section>
  <section className="wide-shot">
    <div><h2>Make it together</h2><p>Invite friends into a project and work on it at the same time. You see each other's changes as they happen, and there's a chat right under the song.</p></div>
    <img className="screen" src="/shots/together.webp" width={2560} height={1600} loading="lazy" alt="Two people working on one song, with their chat open under the tracks" />
  </section>
  <section className="pair">
    <div><h2>Write every note</h2><p>Play it in on your keyboard or a MIDI controller, or draw it. Fix the timing, move it an octave, or slice it up.</p></div>
    <img className="screen" src="/shots/notes.webp" width={1760} height={1100} loading="lazy" alt="Chords being edited note by note" />
  </section>
  <section className="pair flip">
    <div><h2>Start on your laptop, finish on your phone</h2><p>It's the same studio on both. Save a project to the cloud and open it anywhere.</p></div>
    <div className="duo"><Phone src="phone-pads" alt="Drum pads on a phone" /><Phone src="phone-mixer" alt="Mastering styles on a phone" /></div>
  </section>
  <section className="wide-shot">
    <div><h2>Mix it and master it</h2><p>Balance every track, add effects, then pick a mastering style. Export MP3, WAV or stems.</p></div>
    <img className="screen" src="/shots/mixer.webp" width={2480} height={678} loading="lazy" alt="Mastering styles beside faders for eight tracks" />
  </section>
</>;

/** Heads the real feed, so what's below it is whatever people have posted. */
export const Community = () => <header className="community"><h2>Post it. Let someone remix it.</h2><p>Follow artists, leave comments and start groups. When an artist allows remixes, you can open their song in the studio and make your own version.</p></header>;

export const Outro = () => <>
  <section className="app">
    <div><h2>Remixloft for Android</h2><p>Listen, message people and carry on with a song from your phone.</p>
      <a className="btn solid big" href="/android"><Down />Download the app</a><p className="small mute">Android 10 or newer, 5 MB</p></div>
    <div className="trio"><Phone src="app-search" alt="Genres to browse in the Android app" /><Phone src="app-home" alt="Trending songs in the Android app" /><Phone src="app-studio" alt="A beat playing in the Android app's studio" /></div>
  </section>
  <section className="move">
    <div><h2>Coming from BandLab?</h2><p>Bring your songs with you.</p><Link className="btn solid big" href="/library?import">Import a project</Link></div>
    <ol><li>Open your project in BandLab and download its stems</li><li>Drop the zip into Remixloft</li><li>Every stem lands on its own track, ready to mix</li></ol>
  </section>
  <section className="outro"><h2>Make something today</h2><Start><Link className="btn big" href="/promise">Why it stays free</Link></Start></section>
</>;
