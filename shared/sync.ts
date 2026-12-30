import { z } from "zod";

/** One change to a project: an entity key and its new JSON, or null to delete it. */
export type Op = [key: string, value: string | null];
export const MAX_ENTITIES = 6000;

const op = z.tuple([z.string().regex(/^(meta|[tr]:[\w-]{1,40})$/), z.string().max(400_000).nullable()]);
export const opsSchema = z.array(op).max(MAX_ENTITIES);

export const clientMsgSchema = z.discriminatedUnion("t", [
  z.object({ t: z.literal("ops"), id: z.number(), ops: opsSchema }),
  z.object({ t: z.literal("chat"), text: z.string().trim().min(1).max(1000) }),
  z.object({ t: z.literal("focus"), track: z.string().max(40).nullable() }),
]);
export type ClientMsg = z.infer<typeof clientMsgSchema>;

export type ChatLine = { name: string; text: string; at: number };
export type ServerMsg =
  | { t: "snap"; state: Op[]; chat: ChatLine[] }
  | { t: "ops"; ops: Op[]; from: string }
  | { t: "ack"; id: number }
  | { t: "peers"; peers: { name: string; track: string | null }[] }
  | ({ t: "chat" } & ChatLine)
  | { t: "error"; message: string; chat?: boolean };
