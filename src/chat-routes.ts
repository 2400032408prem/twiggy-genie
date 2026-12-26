import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { setTimeout as wait } from "node:timers/promises";
import type { Account } from "./database.js";
import type { Accounts } from "./accounts.js";
import type { Orders } from "./orders.js";
import type { Catalogue } from "./catalogue.js";
import type { ChatEvent } from "./chat-types.js";
import { openTools, ToolProblem } from "./chat-tools.js";
import { respond } from "./genie.js";
import { geminiReady, type interpret } from "./genie-intent.js";

const turn = z.strictObject({
  message: z.string().trim().min(1).max(500),
  conversation: z.uuid(), ticket: z.uuid().optional(),
});
function stream(res: Response) {
  const controller = new AbortController();
  res.on("close", () => controller.abort());
  res.status(200).set({
    "Content-Type": "text/event-stream; charset=utf-8", "Cache-Control": "private, no-store, no-transform",
    "X-Accel-Buffering": "no", "X-Content-Type-Options": "nosniff",
  });
  res.flushHeaders();
  const emit = (event: ChatEvent) => {
    if (!res.destroyed && !res.writableEnded) res.write("data: " + JSON.stringify(event) + "\n\n");
  };
  return { emit, signal: controller.signal };
}

export function chatRoutes(catalogue: Catalogue, tokenFor: (req: Request) => string | undefined, orders: Orders, accounts: Accounts,
  planner?: typeof interpret) {
  const router = Router();
  const services = process.env.VERCEL === "1" ? { catalogue, accounts, orders } : undefined;
  router.get("/mode", (_req, res) => { res.json({ engine: geminiReady() ? "gemini" : "local" }); });
  const throttle = rateLimit({ limit: 35, windowMs: 60_000, standardHeaders: true, legacyHeaders: false,
    keyGenerator: (_req, res) => res.locals.account._id,
    message: { error: "Slow down for a moment, then try again." } });
  router.post("/", throttle, async (req, res) => {
    const body = turn.parse(req.body);
    const user: Account = res.locals.account;
    const { state, finish } = await accounts.beginChat(user, body.conversation);
    const { emit, signal } = stream(res);
    try {
      const tools = await openTools(req.socket.localPort!, tokenFor(req)!, emit, signal, services);
      try { await respond(body, state, user, catalogue, tools, emit, signal, () => orders.list(user), planner); }
      finally { await tools.close(); }
    } catch (error) {
      state.pending = undefined;
      const detail = error instanceof ToolProblem ? error.message
        : "I couldn’t verify the result. Check your bag and order history before trying again.";
      emit({ type: "error", text: detail });
    } finally {
      try { await finish(); }
      catch { emit({ type: "error", text: "Chat interrupted. Check your bag and orders before continuing." }); }
      emit({ type: "done" });
      res.end();
    }
  });

  // Each status check goes through the same owner-bound tool, including after a reconnect.
  router.get("/orders/:id", async (req, res) => {
    const order_id = z.uuid().parse(req.params.id);
    const { emit, signal } = stream(res);
    try {
      const tools = await openTools(req.socket.localPort!, tokenFor(req)!, () => {}, signal, services);
      try {
        let last = "";
        while (!signal.aborted) {
          const order = await tools.call("track_order", { order_id });
          if (order.status !== last) emit({ type: "order", order });
          last = order.status;
          if (!order.next_update_at) break;
          await wait(Math.max(500, Math.min(6000, order.next_update_at - Date.now() + 100)), undefined, { signal });
        }
      } finally { await tools.close(); }
    } catch { emit({ type: "error", text: "Tracking paused. Ask for the order status to reconnect." }); }
    finally { emit({ type: "done" }); res.end(); }
  });
  return router;
}
