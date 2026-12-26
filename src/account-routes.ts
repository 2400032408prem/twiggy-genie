import { parseCookie } from "cookie";
import { Router, type Request, type Response } from "express";
import { rateLimit } from "express-rate-limit";
import { z } from "zod";
import { Accounts, sessionSeconds } from "./accounts.js";
import { CommerceError, evalProfile, profileSchema } from "./cart.js";
import type { Account } from "./database.js";
import type { Orders } from "./orders.js";
import { chatRoutes } from "./chat-routes.js";
import type { Catalogue } from "./catalogue.js";
import type { interpret } from "./genie-intent.js";

const credentials = z.strictObject({
  email: z.string().trim().toLowerCase().pipe(z.email().max(254)),
  password: z.string().min(8).max(72).refine(s => Buffer.byteLength(s) <= 72, "Use at most 72 bytes."),
});
const signup = credentials.extend({ profile: profileSchema });
const dishId = z.string().regex(/^D\d{4}$/);
const quantity = z.int().min(1).max(99);
const cookie = "twiggy_session";

function requestToken(req: Request) {
  const header = req.get("authorization");
  if (header !== undefined) {
    const value = /^Bearer ([^\s]+)$/i.exec(header)?.[1];
    if (!value) throw new CommerceError("UNAUTHORIZED", "Invalid authorization header.", 401);
    return value;
  }
  return parseCookie(req.headers.cookie ?? "")[cookie];
}

export function accountRoutes(accounts: Accounts, orders?: Orders, catalogue?: Catalogue, planner?: typeof interpret) {
  const router = Router();
  const cookieOptions = {
    httpOnly: true, sameSite: "lax" as const, secure: process.env.NODE_ENV === "production", path: "/api",
  };
  const authLimit = rateLimit({ limit: 25, windowMs: 15 * 60_000, standardHeaders: true, legacyHeaders: false,
    message: { error: "Too many sign-in attempts. Please try again later." } });
  const evalLimit = rateLimit({ limit: 150, windowMs: 15 * 60_000, standardHeaders: true, legacyHeaders: false,
    message: { error: "Too many evaluation requests. Please try again later." } });

  async function signedIn(res: Response, user: Account) {
    const token = await accounts.token(user);
    const maxAge = user.expiresAt ? user.expiresAt.getTime() - Date.now() : sessionSeconds * 1000;
    res.cookie(cookie, token, { ...cookieOptions, maxAge });
    res.json(accounts.view(user));
  }

  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    if (req.method !== "GET" && req.method !== "HEAD") {
      if (req.get("sec-fetch-site") === "cross-site" && !req.get("authorization")) {
        throw new CommerceError("CROSS_SITE", "Cross-site session changes are not allowed.", 403);
      }
      if (req.method !== "DELETE" && !req.is("application/json")) {
        throw new CommerceError("JSON_REQUIRED", "Send the request as JSON.", 415);
      }
    }
    next();
  });

  router.post("/eval/token", evalLimit, async (req, res) => {
    const profile = evalProfile.parse(req.body);
    const token = await accounts.evaluationToken({ ...profile, address: `Evaluation address, ${profile.city}` });
    res.json({ token });
  });
  router.post("/auth/demo", authLimit, async (req, res) => {
    if (requestToken(req)) {
      const active = await accounts.authenticate(requestToken(req)).catch(error => {
        if (!(error instanceof CommerceError && error.code === "UNAUTHORIZED")) throw error;
      });
      if (active) throw new CommerceError("STALE_VERSION", "You already have an active session.", 409);
    }
    const { city } = evalProfile.pick({ city: true }).strict().parse(req.body);
    await signedIn(res.status(201), await accounts.demo(city));
  });
  router.post("/auth/signup", authLimit, async (req, res) => {
    const { email, password, profile } = signup.parse(req.body);
    await signedIn(res.status(201), await accounts.signup(email, password, profile));
  });
  router.post("/auth/login", authLimit, async (req, res) => {
    const { email, password } = credentials.parse(req.body);
    await signedIn(res, await accounts.login(email, password));
  });
  router.get("/auth/session", async (req, res) => {
    const token = requestToken(req);
    res.json(token ? accounts.view(await accounts.authenticate(token)) : null);
  });
  router.post("/auth/logout", async (req, res) => {
    res.clearCookie(cookie, cookieOptions);
    const token = requestToken(req);
    if (token) await accounts.logout(await accounts.authenticate(token));
    res.sendStatus(204);
  });

  router.use(["/profile", "/cart", "/orders", "/chat"], async (req, res, next) => {
    const user = await accounts.authenticate(requestToken(req));
    // A stale tab must not change another user's bag after a sign-out and sign-in.
    if (req.get("if-match") && req.get("if-match") !== `"${user._id}:${user.revision}"`) {
      throw new CommerceError("STALE_VERSION", "Your account or bag changed. Refresh and try again.", 409);
    }
    res.locals.account = user;
    next();
  });
  const user = (res: Response): Account => res.locals.account;
  if (orders && catalogue) router.use("/chat", chatRoutes(catalogue, requestToken, orders, accounts, planner));
  router.get("/profile", (_req, res) => { res.json(user(res).profile); });
  router.get("/profile/menu", (_req, res) => { res.json({ restaurants: accounts.menu(user(res)) }); });
  router.put("/profile", async (req, res) => {
    res.json(await accounts.saveProfile(user(res), profileSchema.parse(req.body)));
  });
  router.get("/cart", (_req, res) => { res.json(accounts.view(user(res)).cart); });
  router.post("/cart/items", async (req, res) => {
    const item = z.strictObject({ dishId, quantity: quantity.default(1) }).parse(req.body);
    res.json(await accounts.editCart(user(res), { type: "add", ...item }));
  });
  router.patch("/cart/items/:id", async (req, res) => {
    const item = z.strictObject({ quantity }).parse(req.body);
    res.json(await accounts.editCart(user(res), { type: "set", dishId: dishId.parse(req.params.id), ...item }));
  });
  router.delete("/cart/items/:id", async (req, res) => {
    res.json(await accounts.editCart(user(res), { type: "remove", dishId: dishId.parse(req.params.id) }));
  });
  router.post("/cart/swap", async (req, res) => {
    const swap = z.strictObject({ dishId, replacementId: dishId }).parse(req.body);
    res.json(await accounts.editCart(user(res), { type: "swap", ...swap }));
  });
  router.delete("/cart", async (_req, res) => {
    res.json(await accounts.editCart(user(res), { type: "clear" }));
  });
  if (orders) {
    const noFields = z.strictObject({});
    const approval = z.strictObject({ confirmationId: z.uuid(), acceptOverBudget: z.boolean().default(false) });
    router.post("/orders/preview", async (req, res) => {
      noFields.parse(req.body);
      res.json(await orders.preview(user(res)));
    });
    router.post("/orders/place", async (req, res) => {
      const { confirmationId, acceptOverBudget } = approval.parse(req.body);
      const account = user(res);
      const result = await orders.place(account, confirmationId, acceptOverBudget);
      if (result.kind === "second") return res.status(202).json(result);
      res.status(201).json({ ...result, session: accounts.view({ ...account, cart: [], revision: account.revision + 1 }) });
    });
    router.get("/orders", async (_req, res) => {
      res.json({ orders: await orders.list(user(res)) });
    });
    router.get("/orders/:id", async (req, res) => {
      res.json(await orders.track(user(res), z.uuid().parse(req.params.id)));
    });
    router.post("/orders/:id/cancel", async (req, res) => {
      noFields.parse(req.body);
      res.json(await orders.cancel(user(res), z.uuid().parse(req.params.id)));
    });
  }
  return router;
}
