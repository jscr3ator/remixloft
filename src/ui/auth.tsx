import { type FormEvent, useState } from "react";
import { api, passwordKey } from "../lib/api.ts";
import { attempt, refreshMe, toast, useApp } from "../lib/app.ts";
import { Modal } from "./kit.tsx";

export function AuthDialog() {
  const [mode, setMode] = useState<"signup" | "login" | "recover">("signup");
  const [busy, setBusy] = useState(false);
  const close = () => useApp.setState({ auth: false });
  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const username = String(f.get("username")).trim(), password = String(f.get("password"));
    setBusy(true);
    void attempt(async () => {
      if (!/^[a-zA-Z0-9_]{3,24}$/.test(username)) throw new Error("Usernames are 3–24 letters, numbers or underscores.");
      if (mode !== "login" && password.length < 10) throw new Error("Use a password with at least 10 characters.");
      const key = await passwordKey(username, password);
      await api(`/${mode}`, { json: mode === "signup" ? { username, key, agree: true } : mode === "login" ? { username, key } : { username, key, code: f.get("code") } });
      await refreshMe();
      close();
      toast(mode === "signup" ? "You're in." : mode === "login" ? "Welcome back." : "Password changed.");
    }).finally(() => setBusy(false));
  };
  return (
    <Modal title={mode === "signup" ? "Create your account" : mode === "login" ? "Sign in" : "Reset your password"} onClose={close}>
      <form className="stack" onSubmit={submit} key={mode}>
        <label className="field">Username<input name="username" type="text" required autoComplete="username" autoCapitalize="none" spellCheck={false} maxLength={24} autoFocus /></label>
        {mode === "recover" && <p className="small mute">You need a recovery code made earlier in Settings. We don't have your email, so there's no other way to reset it.</p>}
        {mode === "recover" && <label className="field">Recovery code<input name="code" type="text" required autoComplete="off" /></label>}
        <label className="field">{mode === "recover" ? "New password" : "Password"}<input name="password" type="password" required autoComplete={mode === "login" ? "current-password" : "new-password"} minLength={mode === "login" ? 1 : 10} /></label>
        {mode === "signup" && <><p><b>Save your password. It can't be reset by email.</b> Your username can't be changed later.</p><label className="check"><input type="checkbox" required /><span>I'm 13 or older and agree to the <a href="/terms" target="_blank"><u>terms</u></a> and <a href="/privacy" target="_blank"><u>privacy notes</u></a>.</span></label></>}
        <button className="btn solid" disabled={busy}>{busy ? "One moment…" : mode === "signup" ? "Create account" : mode === "login" ? "Sign in" : "Set new password"}</button>
      </form>
      <div className="row small wrap">{mode === "signup" ? <button onClick={() => setMode("login")}><u>I already have an account</u></button> : <button onClick={() => setMode("signup")}><u>Create an account</u></button>}<span className="grow" />{mode !== "recover" && <button onClick={() => setMode("recover")}><u>Forgot password</u></button>}</div>
    </Modal>
  );
}
