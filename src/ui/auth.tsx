import { type FormEvent, useState } from "react";
import { api, passwordKey } from "../lib/api.ts";
import { attempt, refreshMe, toast, useApp } from "../lib/app.ts";
import { useLocation } from "wouter";
import { Missing } from "../pages/listen.tsx";
import { Modal } from "./kit.tsx";

export function AuthDialog() {
  const [mode, setMode] = useState<"signup" | "login" | "forgot" | "recover">("signup");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const close = () => useApp.setState({ auth: false });
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const username = String(f.get("username")).trim(), password = String(f.get("password"));
    setBusy(true);
    void attempt(async () => {
      if (mode === "forgot") { await api("/forgot", { json: { who: username } }); return setSent(true); }
      if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) throw new Error("Usernames are 3–24 letters, numbers or underscores.");
      if (mode !== "login" && password.length < 10) throw new Error("Use a password with at least 10 characters.");
      const key = await passwordKey(username, password);
      await api(`/${mode}`, { json: mode === "signup" ? { username, key, email: f.get("email"), agree: true } : mode === "login" ? { username, key } : { username, key, code: f.get("code") } });
      await refreshMe();
      close();
      toast(mode === "signup" ? "You're in." : mode === "login" ? "Welcome back." : "Password changed.");
    }).finally(() => setBusy(false));
  };
  return (
    <Modal title={mode === "signup" ? "Create your account" : mode === "login" ? "Sign in" : "Reset your password"} onClose={close}>
      {sent ? <p>If that account has a confirmed email, a reset link is on its way. Check your spam folder too.</p> : <form className="stack" onSubmit={submit} key={mode}>
        <label className="field">{mode === "forgot" ? "Username or email" : "Username"}<input name="username" type="text" required autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={mode === "forgot" ? 200 : 24} autoFocus /></label>
        {mode === "recover" && <label className="field">Recovery code<input name="code" type="text" required autoComplete="off" /></label>}
        {mode !== "forgot" && <label className="field">{mode === "recover" ? "New password" : "Password"}<input name="password" type="password" required autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "login" ? 1 : 10} /></label>}
        {mode === "signup" && <label className="field">Email (optional, to reset your password)<input name="email" type="email" autoComplete="email" maxLength={200} /></label>}
        {mode === "signup" && <label className="check"><input type="checkbox" required /><span>I'm 13 or older and agree to the <a href="/terms" target="_blank"><u>terms</u></a> and <a href="/privacy" target="_blank"><u>privacy policy</u></a>.</span></label>}
        <button className="btn solid" disabled={busy}>{busy ? "One moment…" : mode === "signup" ? "Create account" : mode === "login" ? "Sign in" : mode === "forgot" ? "Email me a link" : "Set new password"}</button>
      </form>}
      <div className="row small wrap">{mode === "signup" ? <button onClick={() => setMode("login")}><u>I already have an account</u></button> : <button onClick={() => { setSent(false); setMode("signup"); }}><u>Create an account</u></button>}<span className="grow" />{mode === "forgot" ? <button onClick={() => { setSent(false); setMode("recover"); }}><u>Use a recovery code</u></button> : <button onClick={() => { setSent(false); setMode("forgot"); }}><u>Forgot password</u></button>}</div>
    </Modal>
  );
}

/** Where the links in emails land. The username and token sit after the #, which never leaves the browser. */
export function EmailLink({ kind }: { kind: "confirm" | "reset" }) {
  const [, go] = useLocation();
  const [link] = useState(() => { const [username, token] = location.hash.slice(1).split("."); return { username, token }; });
  const [state, setState] = useState<"" | "busy" | "done">("");
  const act = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const password = String(new FormData(e.currentTarget).get("password"));
    setState("busy");
    void attempt(async () => {
      if (kind === "confirm") await api("/email/confirm", { json: { token: link.token } });
      else await api("/reset", { json: { token: link.token, key: await passwordKey(link.username, password) } });
      history.replaceState(null, "", location.pathname);
      await refreshMe();
      toast(kind === "confirm" ? "Email confirmed." : "Password changed.");
      setState("done");
      go("/");
    }).finally(() => setState((s) => (s === "done" ? s : "")));
  };
  if (!/^\w{3,24}$/.test(link.username) || !/^[0-9a-f]{64}$/.test(link.token ?? "")) return <Missing text="This link isn't complete. Open it from the email again" />;
  return <main className="page narrow stack"><h1>{kind === "confirm" ? "Confirm your email" : "Choose a new password"}</h1>
    <form className="stack" onSubmit={act}><p>Account: {link.username}</p>
      {kind === "reset" && <><input type="text" name="username" autoComplete="username" value={link.username} readOnly hidden /><label className="field">New password<input name="password" type="password" required minLength={10} autoComplete="new-password" autoFocus /></label></>}
      <button className="btn solid" disabled={!!state}>{state ? "One moment…" : kind === "confirm" ? "Confirm email" : "Set new password"}</button></form></main>;
}
