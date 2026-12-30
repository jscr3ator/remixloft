import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { type App, session } from "./lib.ts";
import { authRoutes } from "./auth.ts";
import { nightly, storageRoutes } from "./storage.ts";
import { projectRoutes } from "./projects.ts";
import { postRoutes } from "./posts.ts";
import { adminRoutes, socialRoutes } from "./social.ts";
import { preview } from "./preview.ts";

export { ProjectRoom, UserHub } from "./rooms.ts";

const app = new Hono<App>().basePath("/api");
app.use(session);
app.route("/", authRoutes);
app.route("/", storageRoutes);
app.route("/", projectRoutes);
app.route("/", postRoutes);
app.route("/", socialRoutes);
app.route("/admin", adminRoutes);
app.notFound((c) => c.json({ error: "Not found." }, 404));
app.onError((err, c) => {
  if (err instanceof HTTPException) return c.json({ error: err.message }, err.status);
  console.error(err);
  return c.json({ error: "Something broke on our side. Try again." }, 500);
});

export default {
  fetch: (request, env, ctx) => {
    const path = new URL(request.url).pathname;
    return path === "/api" || path.startsWith("/api/") ? app.fetch(request, env, ctx) : preview(request, env);
  },
  scheduled: (_event, env) => nightly(env),
} satisfies ExportedHandler<Env>;
