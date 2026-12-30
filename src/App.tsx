import { Bell, Headphones, Layers, MessageSquare, Plus, Search as SearchIcon, Users, Wrench } from "lucide-react";
import { Component, type ReactNode, Suspense, lazy, useEffect, useState, useRef } from "react";
import { Link, Route, Switch, useLocation, useSearchParams } from "wouter";
import { newProject } from "./audio/model.ts";
import { refreshMe, signedIn, useApp } from "./lib/app.ts";
import { Album, GroupPage, Groups, Home, Missing, Profile, Search, Track } from "./pages/listen.tsx";
import { here, openCloud, openLocal, openRemix } from "./studio/open.ts";
import { AuthDialog, EmailLink } from "./ui/auth.tsx";
import { Avatar, Menu } from "./ui/kit.tsx";
import { PlayerBar, stopPlayer } from "./ui/player.tsx";
import "./ui/site.css";
import { native, send, setNativeNavigate } from "./lib/native.ts";

const Studio = lazy(() => import("./studio/Studio.tsx").then((m) => ({ default: m.Studio })));
const you = () => import("./pages/you.tsx");
const more = () => import("./pages/more.tsx");
const Library = lazy(() => you().then((m) => ({ default: m.Library })));
const Messages = lazy(() => you().then((m) => ({ default: m.Messages })));
const Notifications = lazy(() => you().then((m) => ({ default: m.Notifications })));
const Settings = lazy(() => you().then((m) => ({ default: m.Settings })));
const Tools = lazy(() => more().then((m) => ({ default: m.Tools })));
const Support = lazy(() => more().then((m) => ({ default: m.Support })));
const Admin = lazy(() => more().then((m) => ({ default: m.Admin })));
const Doc = lazy(() => more().then((m) => ({ default: m.Doc })));
const Credits = lazy(() => more().then((m) => ({ default: m.Credits })));

const Logo = () => <Link href="/" className="logo" aria-label="Remixloft home"><svg width="24" height="20" viewBox="0 0 24 20" fill="currentColor" aria-hidden><path d="M0 0h14v5H0zM6 7.5h18v5H6zM3 15h10v5H3z" /></svg>Remixloft</Link>;
function Top() {
  const me = useApp((s) => s.me);
  const ready = useApp((s) => s.ready);
  const [at, go] = useLocation();
  const [params] = useSearchParams(), q = at === "/search" ? params.get("q") ?? "" : "";
  const nav: [string, string, ReactNode][] = [["/", "Listen", <Headphones key="h" size={19} />], ["/search", "Search", <SearchIcon key="s" size={19} />], ["/library", "Projects", <Layers key="l" size={19} />], ["/groups", "Groups", <Users key="g" size={19} />], ["/tools", "Tools", <Wrench key="t" size={18} />]];
  return (
    <header className="top">
      <Logo />
      <nav aria-label="Main">{nav.map(([to, l, i]) => <Link key={to} href={to} className={`${at === to ? "on" : ""}${to === "/groups" || to === "/tools" ? " far" : ""}${to === "/search" ? " near" : ""}`} aria-current={at === to ? "page" : undefined}>{i}<span>{l}</span></Link>)}<Link href="/studio/new" className="fab" aria-label="New project"><Plus size={24} /></Link></nav>
      <form className="find" role="search" onSubmit={(e) => { e.preventDefault(); const q = String(new FormData(e.currentTarget).get("q")).trim(); if (q) go(`/search?q=${encodeURIComponent(q)}`); }}><SearchIcon size={17} /><input name="q" type="search" aria-label="Search" placeholder="Search" autoComplete="off" defaultValue={q} key={q} /></form>
      {at !== "/library" && <Link className="btn solid sm new" href="/studio/new"><Plus size={16} />New project</Link>}
      {me ? <>
        <Link className="icon" href="/messages" aria-label={`Messages${me.unread_messages ? `, ${me.unread_messages} unread` : ""}`}><MessageSquare size={20} />{!!me.unread_messages && <b>{Math.min(99, me.unread_messages)}</b>}</Link>
        <Link className="icon" href="/notifications" aria-label={`Notifications${me.unread ? `, ${me.unread} new` : ""}`}><Bell size={20} />{!!me.unread && <b>{Math.min(99, me.unread)}</b>}</Link>
        <Menu label="Your account" trigger={<Avatar user={me} size={34} />}><Link href={`/@${me.username}`}>Your profile</Link><Link className="phone" href="/groups">Groups</Link><Link className="phone" href="/tools">Tools</Link><Link href="/settings">Settings</Link>{me.admin && <Link href="/admin">Moderation</Link>}</Menu>
      </> : ready && <button className="btn sm signin" onClick={signedIn}>Sign in</button>}
    </header>
  );
}
/** Signed out there's no account menu, so its links sit here instead. */
const Foot = () => {
  const me = useApp((s) => s.me);
  return <footer className="foot">{!me && <><Link className="phone" href="/groups">Groups</Link><Link className="phone" href="/tools">Tools</Link><Link href="/settings">Settings</Link></>}{[["/promise", "Our promise"], ["/support", "Support"], ["/terms", "Terms"], ["/privacy", "Privacy"], ["/copyright", "Copyright"], ["/rules", "Rules"], ["/credits", "Credits"]].map(([to, l]) => <Link key={to} href={to}>{l}</Link>)}<a href="/android">Android app</a><a href="https://github.com/jscr3ator/remixloft" target="_blank" rel="noreferrer">GitHub</a></footer>;
};

const opener = (path: string) => {
  const [, , kind, id] = path.split("/");
  return kind === "new" || !kind ? () => Promise.resolve(newProject()) : kind === "cloud" ? () => openCloud(id) : kind === "remix" ? () => openRemix(id) : () => openLocal(kind);
};
function Open() {
  const [at] = useLocation();
  const [now, setNow] = useState(() => ({ at, load: opener(at) }));
  if (at !== now.at) setNow({ at, load: at === here.path ? now.load : opener(at) });
  useEffect(stopPlayer, []);
  return <Studio load={now.load} />;
}
class Catch extends Component<{ children: ReactNode }, { bad: boolean }> {
  state = { bad: false };
  static getDerivedStateFromError = () => ({ bad: true });
  render() { return this.state.bad ? <main className="page"><div className="empty"><h1>Something broke</h1><p>Your work is saved on this device. Reload to carry on.</p><button className="btn solid" onClick={() => location.reload()}>Reload</button></div></main> : this.props.children; }
}

function NativeApp() {
  const [at, go] = useLocation();
  useEffect(() => { setNativeNavigate(go); return () => setNativeNavigate(null); }, [go]);
  useEffect(() => {
    send("at", at);
    if (at !== "/app" && !at.startsWith("/studio/") && at !== "/tools") {
      send("route", at + location.search);
      go("/app", { replace: true });
    }
  }, [at, go]);
  return <Suspense fallback={null}>{at.startsWith("/studio/") ? <Open /> : at === "/tools" ? <Tools /> : null}</Suspense>;
}

export function App() {
  const toasts = useApp((s) => s.toasts);
  const tray = useRef<HTMLDivElement>(null);
  // Shown again for each message, which puts it above any open dialog.
  useEffect(() => { tray.current?.hidePopover(); if (toasts.length) tray.current?.showPopover(); }, [toasts]);
  const auth = useApp((s) => s.auth);
  const [at] = useLocation();
  const studio = at.startsWith("/studio");
  useEffect(() => { void refreshMe(); }, []);
  useEffect(() => { scrollTo(0, 0); }, [at]);
  return (
    <Catch>
      {native ? <NativeApp /> : <>
      {!studio && <Top />}
      <Suspense fallback={<main className="page"><p className="mute">Loading…</p></main>}>
        <Switch>
          <Route path="/" component={Home} />
          <Route path="/search" component={Search} />
          <Route path="/library" component={Library} />
          <Route path="/track/:id">{(p) => <Track key={p.id} id={p.id} />}</Route>
          <Route path="/album/:id">{(p) => <Album id={p.id} />}</Route>
          <Route path="/groups" component={Groups} />
          <Route path="/groups/:slug">{(p) => <GroupPage slug={p.slug} />}</Route>
          <Route path="/messages/:username?">{(p) => <Messages username={p.username} />}</Route>
          <Route path="/notifications" component={Notifications} />
          <Route path="/settings" component={Settings} />
          <Route path="/tools" component={Tools} />
          <Route path="/support" component={Support} />
          <Route path="/admin" component={Admin} />
          <Route path="/confirm"><EmailLink kind="confirm" /></Route>
          <Route path="/reset"><EmailLink kind="reset" /></Route>
          <Route path="/credits"><Credits /></Route>
          {["promise", "terms", "privacy", "copyright", "rules"].map((d) => <Route key={d} path={`/${d}`}><Doc id={d} /></Route>)}
          <Route path="/studio/*?" component={Open} />
          <Route path={/^\/(?:@|%40)(?<username>\w+)\/?$/}>{(p) => <Profile key={p.username} username={p.username!} />}</Route>
          <Route><Missing text="Page not found" /></Route>
        </Switch>
      </Suspense>
      {!studio && !native && <><Foot /><PlayerBar /></>}
      {auth && <AuthDialog />}
      </>}
      <div className="toasts" role="status" popover="manual" ref={tray}>{toasts.map((t) => <div key={t.id} className={t.bad ? "bad" : ""}>{t.text.replace(/^([^.]*)\.$/, "$1")}</div>)}</div>
    </Catch>
  );
}
