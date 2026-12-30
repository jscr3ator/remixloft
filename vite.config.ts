import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { defineConfig, type Plugin } from "vite";

function offline(): Plugin {
  return {
    name: "offline-files",
    enforce: "post",
    apply: "build",
    generateBundle(_options, bundle) {
      if (!bundle["index.html"]) return;
      const files = Object.keys(bundle).filter((f) => f.startsWith("assets/")).map((f) => `/${f}`).concat("/icon.svg", "/manifest.webmanifest");
      const template = readFileSync("sw-template.js", "utf8");
      const version = createHash("sha256").update(template).update(files.join("\n")).update(String((bundle["index.html"] as { source: string }).source)).digest("hex").slice(0, 16);
      const source = template.replace("__VERSION__", version).replace("__ENTRY__", /assets\/index-[^"]+\.js/.exec(String((bundle["index.html"] as { source: string }).source))![0]).replace("__FILES__", JSON.stringify(files));
      this.emitFile({ type: "asset", fileName: "sw.js", source });
    },
  };
}
export default defineConfig({
  plugins: [react(), cloudflare(), offline()],
  worker: { format: "es" },
});
