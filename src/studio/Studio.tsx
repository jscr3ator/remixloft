import { SlidersHorizontal, ArrowLeft, Download, Drum, FileAudio, History, Keyboard, Library, Maximize, Mic, Piano, Redo2, Search, Settings2, Sparkles, Spline, Undo2, Upload, Users } from "lucide-react";
import { type CSSProperties, type ReactNode, useEffect, useRef, useState } from "react";
import { useLocation } from "wouter";
import { LINES, type Project } from "../audio/model.ts";
import { Empty, Avatar, Menu, Modal } from "../ui/kit.tsx";
import { attempt, setAdvanced, toast, useAdvanced } from "../lib/app.ts";
import { Palette } from "./Palette.tsx";
import { Timeline } from "./Timeline.tsx";
import { Transport } from "./Transport.tsx";
import { Dock } from "./Dock.tsx";
import { ExportDialog, InputDialog, KeysDialog, PeopleDialog, PublishDialog, StarterDialog, VersionsDialog } from "./dialogs.tsx";
import { importFiles } from "./import.ts";
import { useChat, useCloud } from "./cloud.ts";
import { addTrack, closeProject, openProject, redo, setMeta, undo, useStudio } from "./store.ts";
import { setDialog, toggleFull, toggleLane, useDialog, useShortcuts } from "./keys.ts";
import { usePlayingInput } from "./input.ts";
import { here, stash } from "./open.ts";
import { lostTakes } from "../audio/engine.ts";
import { placeTake } from "./store.ts";
import "./studio.css";


const ROUTES = [
  { id: "voice", color: 3, Icon: Mic, title: "Record", text: "From your mic" },
  { id: "keys", color: 2, Icon: Piano, title: "Play keys", text: "Keyboard or MIDI" },
  { id: "drums", color: 0, Icon: Drum, title: "Build a beat", text: "Drum kits and samples" },
  { id: "loops", color: 4, Icon: Library, title: "Add a loop", text: "In your key and tempo" },
  { id: "import", color: 5, Icon: FileAudio, title: "Bring files in", text: "Audio, MIDI or stems zip" },
  { id: "starter", color: 1, Icon: Sparkles, title: "Start from an idea", text: "Pick a mood" },
] as const;

export function Studio({ load }: { load: () => Promise<Project> }) {
  const s = useStudio();
  const [, go] = useLocation();
  const dialog = useDialog((d) => d.open);
  const adv = useAdvanced();
  useShortcuts();
  useEffect(() => () => setDialog(null), []);
  const [failed, setFailed] = useState<string | null>(null);
  const files = useRef<HTMLInputElement>(null);
  const peers = useCloud(s.project?.cloudId ?? null);
  const online = useChat((c) => c.open);
  usePlayingInput();
  // A new project gets its own address once there's something in it, so reloading brings it back.
  const started = !!s.project?.tracks.length, id = s.project?.id;
  useEffect(() => { if (started && id && /\/(new|remix\/.*)$/.test(location.pathname)) go(here.path = `/studio/${id}`, { replace: true }); }, [started, id, go]);

  useEffect(() => {
    let live = true;
    load().then(async (p) => {
      if (!live) return;
      openProject(p);
      if (stash.files.length) { const f = stash.files; stash.files = []; void attempt(() => importFiles(f, true)); }
      const lost = await lostTakes(p.id);
      for (const t of lost) if (live) await placeTake(t);
      if (live && lost.length) toast("Recovered a recording that was cut off last time.");
    }, (e: Error) => live && setFailed(e.message));
    return () => { live = false; void closeProject(); };
  }, [load]);

  useEffect(() => {
    const leave = (e: BeforeUnloadEvent) => { if (useStudio.getState().recording || !useStudio.getState().saved) e.preventDefault(); };
    addEventListener("beforeunload", leave);
    return () => { removeEventListener("beforeunload", leave); };
  }, []);

  if (failed) return <main className="page"><Empty title="This project couldn't be opened"><p className="mute">{failed}</p><button className="btn solid" onClick={() => go("/library")}>Your projects</button></Empty></main>;
  const p = s.project;
  if (!p) return <div className="start"><p className="mute">Opening project…</p></div>;

  const add = (id: string) => {
    setDialog(null);
    if (id === "voice") addTrack("audio", "Voice");
    else if (id === "keys") { addTrack("instrument", "Keys", "rec-grand"); useStudio.setState({ panel: "sound" }); }
    else if (id === "drums") { addTrack("drums", "Drums", "rec-kit"); useStudio.setState({ panel: "sound" }); }
    else if (id === "loops") useStudio.setState({ panel: "loops" });
    else if (id === "import") files.current?.click();
    else setDialog("starter");
  };
  const take = (list: FileList | null) => { if (list?.length) void attempt(() => importFiles([...list])); };
  const routes = <div className="mods">{ROUTES.map(({ Icon, ...r }) => (
    <button key={r.id} style={{ "--c": LINES[r.color].hex } as CSSProperties} onClick={() => add(r.id)}><span className="tile"><Icon size={22} /></span><h3>{r.title}</h3><span className="mute">{r.text}</span></button>
  ))}</div>;

  return (
    <div className="studio" onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); take(e.dataTransfer.files); }}>
      <header className="bar">
        <div className="row"><button className="icon sm" aria-label="Back to library" onClick={() => go("/library")}><ArrowLeft size={19} /></button>
        <button className="icon sm" aria-label="Undo" title="Undo (Ctrl Z)" disabled={!s.undo.length} onClick={undo}><Undo2 size={18} /></button>
        <button className="icon sm opt" aria-label="Redo" title="Redo (Ctrl Shift Z)" disabled={!s.redo.length} onClick={redo}><Redo2 size={18} /></button></div>
        <input className="name" type="text" aria-label="Project name" maxLength={100} value={p.meta.title} onChange={(e) => setMeta({ title: e.target.value }, "title")} />
        <div className="row">
        <span className="small mute cut opt">{s.busy ?? (s.saved ? (!p.cloudId ? "Saved on this device" : online ? "Saved and synced" : "Saved here, connecting…") : "Saving…")}</span>
        {peers.length > 1 && <span className="row opt" style={{ gap: 0, padding: "0 6px" }}>{peers.map((x, i) => <span key={i} title={x.name} style={{ marginLeft: i ? -7 : 0 }}><Avatar user={{ username: x.name }} size={28} /></span>)}</span>}
        <button className="icon sm" aria-label="Collaborate" title="Collaborate" onClick={() => setDialog("people")}><Users size={18} /></button>
        <Menu label="Project options" trigger={<Settings2 size={18} />} className="icon sm">
          <button onClick={() => setDialog("input")}><Mic size={16} />Recording settings</button>
          <button onClick={() => setDialog("export")}><Download size={16} />Export</button>
          <button onClick={() => files.current?.click()}><Upload size={16} />Import files</button>
          <button onClick={() => setDialog("versions")}><History size={16} />Versions</button>
          <button onClick={toggleLane}><Spline size={16} />{s.lane ? "Hide automation" : "Automation"}</button>
          <button onClick={() => void toggleFull()}><Maximize size={16} />Full screen</button>
          <button onClick={() => setDialog("keys")}><Keyboard size={16} />Shortcuts</button>
          {adv && <button onClick={() => setDialog("palette")}><Search size={16} />Find any action</button>}
          <button onClick={() => void setAdvanced(!adv)}><SlidersHorizontal size={16} />{adv ? "Turn off Advanced mode" : "Advanced mode"}</button>
        </Menu>
        <button className="btn sm hot" style={{ marginLeft: 6 }} onClick={() => (p.regions.length ? setDialog("publish") : toast("Record or add something first."))}>Post</button></div>
      </header>
      <Transport />
      {p.tracks.length ? <Timeline /> : (
        <main className="arrange"><div className="start"><h1>Where do you want to start?</h1>{routes}</div></main>
      )}
      <Dock />
      <input ref={files} type="file" multiple hidden accept="audio/*,.mid,.midi,.zip,.stem" onChange={(e) => { take(e.target.files); e.target.value = ""; }} />
      {dialog === "add" && <AddDialog close={() => setDialog(null)}>{routes}</AddDialog>}
      {dialog === "export" && <ExportDialog close={() => setDialog(null)} />}
      {dialog === "publish" && <PublishDialog close={() => setDialog(null)} />}
      {dialog === "people" && <PeopleDialog close={() => setDialog(null)} />}
      {dialog === "versions" && <VersionsDialog close={() => setDialog(null)} />}
      {dialog === "input" && <InputDialog close={() => setDialog(null)} />}
      {dialog === "keys" && <KeysDialog close={() => setDialog(null)} />}
      {dialog === "palette" && <Palette close={() => setDialog(null)} />}
      {dialog === "starter" && <StarterDialog close={() => setDialog(null)} />}
    </div>
  );
}
const AddDialog = ({ close, children }: { close: () => void; children: ReactNode }) => <Modal title="Add a track" onClose={close}><div className="start">{children}</div></Modal>;
