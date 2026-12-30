import "./ui/base.css";
import "./lib/native.ts";
import { createRoot } from "react-dom/client";
import { App } from "./App.tsx";
import { tidyAssets } from "./lib/db.ts";

// Recording and sign-in only work on a secure page.
if (location.protocol === "http:" && !/(^|\.)localhost$|^127\./.test(location.hostname)) location.replace(`https:${location.href.slice(5)}`);

document.documentElement.dataset.theme = localStorage.getItem("theme") ?? "dark";
createRoot(document.getElementById("root")!).render(<App />);
void tidyAssets().catch(() => {});

if (import.meta.env.PROD && "serviceWorker" in navigator) {
  addEventListener("load", () => void navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).then((r) => r.waiting?.postMessage("ready")).catch(() => {}));
}
