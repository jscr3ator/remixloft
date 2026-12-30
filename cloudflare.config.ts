import { bindings, defineConfig, exports, triggers } from "cf/config";
import * as entrypoint from "./worker/index.ts" with { type: "cf-worker" };

// `cf d1 … --local` only accepts IDs, so local development gets a made-up one. Deploys look the database up by name.
const LOCAL_DB = "00000000-0000-4000-8000-000000000001";

export default defineConfig(({ mode }) => ({
  worker: {
    name: "remixloft",
    compatibilityDate: "2026-12-17",
    entrypoint,
    // The public site. The workers.dev address stays behind Cloudflare Access for the owner; version links stay off because they would skip it.
    domains: ["remixloft.com"],
    workersDev: true,
    previewUrls: false,
    assets: { notFoundHandling: "single-page-application",
      // Song and profile links get their own title and picture. Not in development, where Vite's own files start with /@.
      runWorkerFirst: mode === "development" ? ["/api/*"] : ["/api/*", "/track/*", "/@*", "/%40*"] },
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1(mode === "development" ? { id: LOCAL_DB } : { name: "remixloft" }),
      BUCKET: bindings.r2({ name: "remixloft-audio" }),
      // Password reset links. 3,000 a month come with the paid plan, then $0.35 per 1,000.
      EMAIL: bindings.sendEmail({ allowedSenderAddresses: ["noreply@remixloft.com"] }),
      AUTH_LIMIT: bindings.rateLimit({ namespace: "7101", simple: { limit: 10, period: 60 } }),
      WRITE_LIMIT: bindings.rateLimit({ namespace: "7102", simple: { limit: 120, period: 60 } }),

      // ---- Storage. R2 gives 10 GB free, then bills per GB each month. ----
      // Total for the whole site. "0" means no limit, so set a billing alert; /admin can still pause uploads.
      STORAGE_CAP_GB: bindings.text("0" as string),
      USER_QUOTA_MB: bindings.text("100" as string),
      MAX_FILE_MB: bindings.text("60" as string),

      // Comma-separated usernames that can open /admin. Register the name before deploying publicly.
      ADMIN_USERNAMES: bindings.text("jscreator" as string),
      // Any https donation page (Ko-fi, Open Collective, Stripe link). Empty hides the button.
      DONATE_URL: bindings.text("" as string),
      // Where copyright and abuse notices go. Shown on the Copyright page.
      CONTACT_EMAIL: bindings.text("legal@remixloft.com" as string),
    },
    exports: {
      ProjectRoom: exports.durableObject({ storage: "sqlite" }),
      UserHub: exports.durableObject({ storage: "sqlite" }),
    },
    triggers: [triggers.scheduled({ schedule: "17 4 * * *" })],
    observability: { enabled: true },
  },
}));
