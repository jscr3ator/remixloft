import { DurableObject } from "cloudflare:workers";
import { MAX_ENTITIES, type ClientMsg, type Op, type ServerMsg, clientMsgSchema } from "../shared/sync.ts";
import { badWord, hidden } from "./words.ts";

type Peer = { id: string; name: string; track: string | null };

/**
 * One per cloud project. A project is stored as small keyed entities (meta, each track, each clip) and
 * the last write to an entity wins, so two people editing different clips never overwrite each other.
 */
export class ProjectRoom extends DurableObject<Env> {
  sql = this.ctx.storage.sql;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.migrate();
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }
  private migrate() {
    this.sql.exec("CREATE TABLE IF NOT EXISTS entities (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
    this.sql.exec("CREATE TABLE IF NOT EXISTS chat (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL)");
  }

  snapshot(): Op[] {
    return this.sql.exec<{ key: string; value: string }>("SELECT key, value FROM entities").toArray().map((r) => [r.key, r.value] as Op);
  }
  seed(ops: Op[]) {
    this.write(ops);
  }
  async destroy() {
    for (const ws of this.ctx.getWebSockets()) ws.close(4004, "Project deleted");
    await this.ctx.storage.deleteAll();
    this.migrate();
  }
  kick(userId: string) {
    for (const ws of this.ctx.getWebSockets(userId)) ws.close(4003, "Removed from project");
  }

  private write(ops: Op[]) {
    this.ctx.storage.transactionSync(() => {
      for (const [key, value] of ops) {
        if (value === null) this.sql.exec("DELETE FROM entities WHERE key = ?", key);
        else this.sql.exec("INSERT INTO entities (key, value) VALUES (?1, ?2) ON CONFLICT (key) DO UPDATE SET value = ?2", key, value);
      }
      const { n } = this.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM entities").one();
      if (n > MAX_ENTITIES) throw new Error("Project is too large.");
    });
  }

  override async fetch(req: Request) {
    const user = JSON.parse(req.headers.get("x-user")!) as { id: string; name: string };
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [user.id]);
    server.serializeAttachment({ ...user, track: null } satisfies Peer);
    const chat = this.sql.exec<{ name: string; text: string; at: number }>("SELECT name, text, at FROM chat ORDER BY id DESC LIMIT 100").toArray().reverse();
    this.send(server, { t: "snap", state: this.snapshot(), chat });
    this.presence();
    return new Response(null, { status: 101, webSocket: client });
  }

  override webSocketMessage(ws: WebSocket, raw: string | ArrayBuffer) {
    let msg: ClientMsg;
    try {
      msg = clientMsgSchema.parse(JSON.parse(raw as string));
    } catch {
      return ws.close(1007, "Bad message");
    }
    const peer = ws.deserializeAttachment() as Peer;
    if (msg.t === "ops") {
      try {
        this.write(msg.ops);
      } catch (e) {
        return this.send(ws, { t: "error", message: (e as Error).message });
      }
      this.broadcast({ t: "ops", ops: msg.ops, from: peer.name }, ws);
      this.send(ws, { t: "ack", id: msg.id });
    } else if (msg.t === "chat") {
      const bad = badWord(msg.text);
      if (bad) return this.send(ws, { t: "error", message: `“${hidden(bad)}” isn't allowed here.`, chat: true });
      const at = Date.now();
      this.sql.exec("INSERT INTO chat (name, text, at) VALUES (?,?,?)", peer.name, msg.text, at);
      this.broadcast({ t: "chat", name: peer.name, text: msg.text, at });
    } else {
      ws.serializeAttachment({ ...peer, track: msg.track });
      this.presence();
    }
  }
  override webSocketClose(ws: WebSocket) {
    this.presence(ws);
  }

  private presence(leaving?: WebSocket) {
    const peers = this.ctx.getWebSockets().filter((w) => w !== leaving && w.readyState === WebSocket.OPEN).map((w) => {
      const p = w.deserializeAttachment() as Peer;
      return { name: p.name, track: p.track };
    });
    this.broadcast({ t: "peers", peers }, leaving);
  }
  private send(ws: WebSocket, msg: ServerMsg) {
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // Socket is already closing; its close handler updates presence.
    }
  }
  private broadcast(msg: ServerMsg, except?: WebSocket) {
    for (const ws of this.ctx.getWebSockets()) if (ws !== except) this.send(ws, msg);
  }
}

/** One per user. Holds their open tabs so notifications and messages arrive without polling. */
export class UserHub extends DurableObject<Env> {
  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"));
  }
  override async fetch() {
    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server);
    return new Response(null, { status: 101, webSocket: client });
  }
  push(event: string) {
    for (const ws of this.ctx.getWebSockets()) {
      try {
        ws.send(event);
      } catch {
        // Tab went away.
      }
    }
  }
}
