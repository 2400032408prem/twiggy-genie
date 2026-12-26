import "./storage.js";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import { MongoMemoryServer } from "mongodb-memory-server-core";
import { Accounts } from "../src/accounts.js";
import { createApp } from "../src/app.js";
import { loadCatalogue } from "../src/catalogue.js";
import { connectMongo } from "../src/database.js";

let mongo: MongoMemoryServer;
let db: Awaited<ReturnType<typeof connectMongo>>;
let server: Server;
let base: string;
const secret = randomBytes(48).toString("base64url");
const catalogue = loadCatalogue();
const profile = { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500 };
const delivery = { ...profile, address: "123 Test Street" };

before(async () => {
  // Always isolated, even when the developer has Atlas configured.
  mongo = await MongoMemoryServer.create({ instance: { launchTimeout: 60_000 } });
  db = await connectMongo(mongo.getUri(), "test_twiggy");
  server = createApp(catalogue, new Accounts(db.users, catalogue, secret)).listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  base = `http://127.0.0.1:${address.port}/api`;
});

after(async () => {
  server?.close();
  await db?.close();
  await mongo?.stop();
});

type Headers = Record<string, string>;
async function call(method: string, path: string, headers: Headers = {}, body?: unknown, status = 200) {
  const res = await fetch(base + path, {
    method, headers: { "Content-Type": "application/json", ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = res.status === 204 ? null : await res.json();
  assert.equal(res.status, status, `${method} ${path} returned ${res.status} ${data?.code ?? ""}`);
  return { data, cookie: res.headers.get("set-cookie") };
}
async function evaluator(overrides = {}) {
  const { data, cookie } = await call("POST", "/eval/token", {}, { ...profile, ...overrides });
  assert.deepEqual(Object.keys(data), ["token"]);
  assert.equal(cookie, null);
  return { authorization: `Bearer ${data.token}` };
}

test("sign-up stores a hash, handles duplicates, persists a cart and revokes the session on logout", async () => {
  const login = { email: "Demo@example.test", password: randomBytes(18).toString("hex") };
  const signup = await call("POST", "/auth/signup", {}, { ...login, profile: delivery }, 201);
  assert.match(signup.cookie!, /HttpOnly/);
  assert.match(signup.cookie!, /SameSite=Lax/i);
  assert.equal(signup.data.email, "demo@example.test");
  assert.equal(signup.data.passwordHash, undefined);
  const user = await db.users.findOne({ _id: signup.data.id });
  assert.ok(user?.passwordHash && user.passwordHash !== login.password);
  const auth = { cookie: signup.cookie!.split(";")[0]! };
  await call("POST", "/auth/signup", {}, { ...login, email: login.email.toLowerCase(), profile: delivery }, 409);
  await call("POST", "/auth/login", {}, { ...login, password: "incorrect" }, 401);
  await call("POST", "/cart/items", auth, { dishId: "D0001" });
  await call("POST", "/auth/logout", auth, {}, 204);
  await call("GET", "/cart", auth, undefined, 401);
  const signedIn = await call("POST", "/auth/login", {}, login);
  assert.equal(signedIn.data.cart.total, 343);
  const second = { cookie: signedIn.cookie!.split(";")[0]! };
  await call("PUT", "/profile", second, { ...delivery, diet: "jain" }, 409);
  assert.deepEqual((await call("GET", "/profile", second)).data, delivery);
  await call("DELETE", "/cart", second);
  const changed = { ...delivery, diet: "jain", budget: 800, location: { lat: 13.04, lng: 77.61 } };
  await call("PUT", "/profile", second, changed);
  assert.deepEqual((await call("GET", "/profile", second)).data, changed);
  const { restaurants } = (await call("GET", "/profile/menu?diet=nonveg", second)).data;
  assert.ok(restaurants.length > 0);
  for (const menu of restaurants) {
    assert.equal(menu.restaurant.city, "Bengaluru");
    assert.equal(menu.location_source, "coordinates");
    for (const dish of menu.dishes) {
      assert.equal(dish.jain_friendly, true);
      assert.equal(dish.veg_type, "veg");
      assert.equal(dish.allergens.includes("peanut"), false);
    }
  }
  await call("POST", "/cart/items", second, { dishId: "D0001" }, 422);
  await call("POST", "/cart/items", second, { dishId: "D0005" });
});

test("each evaluation token gets an independent cart and survives a database reconnect", async () => {
  const first = await evaluator();
  const second = await evaluator();
  const state = (await call("POST", "/cart/items", first, { dishId: "D0001", quantity: 2 })).data;
  assert.equal(state.cart.total, 686);
  assert.equal(state.cart.overBudget, true);
  assert.equal((await call("GET", "/cart", second)).data.count, 0);
  await call("DELETE", "/cart/items/D0001", second, undefined, 404);
  await call("PUT", "/profile", first, delivery, 403);
  const reconnect = await connectMongo(mongo.getUri(), "test_twiggy");
  try {
    const accounts = new Accounts(reconnect.users, catalogue, secret);
    const user = await accounts.authenticate(first.authorization.slice(7));
    assert.equal(accounts.view(user).cart.total, 686);
  } finally { await reconnect.close(); }
});

test("a saved cart survives a real database restart and a fresh service instance", async () => {
  const local = await MongoMemoryServer.create({ instance: { storageEngine: "wiredTiger", launchTimeout: 60_000 } });
  try {
    const initial = await connectMongo(local.getUri(), "test_restart");
    const service = new Accounts(initial.users, catalogue, secret);
    let token: string;
    try {
      token = await service.evaluationToken({ ...delivery, city: "Bengaluru", diet: "veg", allergens: ["peanut"] });
      await service.editCart(await service.authenticate(token), { type: "add", dishId: "D0001", quantity: 2 });
    } finally { await initial.close(); }
    await local.stop({ doCleanup: false });
    await local.start();
    const reopened = await connectMongo(local.getUri(), "test_restart");
    try {
      const next = new Accounts(reopened.users, catalogue, secret);
      const restored = next.view(await next.authenticate(token));
      assert.equal(restored.cart.total, 686);
      assert.equal(restored.revision, 1);
      assert.deepEqual(restored.profile, delivery);
    } finally { await reopened.close(); }
  } finally { await local.stop(); }
});

test("a stale tab cannot use a different account's cookie or bypass a bad bearer header", async () => {
  const a = await evaluator();
  const b = await evaluator();
  const first = (await call("GET", "/auth/session", a)).data;
  const cookie = { cookie: "twiggy_session=" + b.authorization.slice(7) };
  await call("GET", "/cart", { ...cookie, authorization: "Bearer invalid" }, undefined, 401);
  const conflict = await call("POST", "/cart/items", { ...cookie, "If-Match": `"${first.id}:0"` }, { dishId: "D0001" }, 409);
  assert.equal(conflict.data.code, "STALE_VERSION");
  assert.equal((await call("GET", "/cart", b)).data.count, 0);
  assert.equal((await call("GET", "/cart", a)).data.count, 0);
});

test("direct IDs cannot bypass city, availability, diet, allergens or restaurant boundaries", async () => {
  const auth = await evaluator();
  await call("POST", "/cart/items", auth, { dishId: "D0001" });
  for (const [dishId, code] of Object.entries({
    D0002: "DIET", D0010: "ALLERGEN", D0301: "CLOSED", D0026: "WRONG_CITY", D2101: "MIXED_RESTAURANTS",
  })) {
    const response = await call("POST", "/cart/items", auth, { dishId }, 422);
    assert.equal(response.data.code, code);
  }
  await call("POST", "/cart/items", auth, { dishId: "D9999" }, 404);
  assert.equal((await call("GET", "/cart", auth)).data.total, 343);
});

test("quantity edits, atomic swaps, merges, removal and high-value warnings", async () => {
  const auth = await evaluator();
  await call("POST", "/cart/items", auth, { dishId: "D0001", quantity: 2 });
  const first = (await call("PATCH", "/cart/items/D0001", auth, { quantity: 6 })).data;
  assert.equal(first.cart.needsExtraConfirmation, true);
  assert.equal(first.cart.total, 2058);
  await call("POST", "/cart/swap", auth, { dishId: "D0001", replacementId: "D0010" }, 422);
  assert.deepEqual((await call("GET", "/cart", auth)).data, first.cart);
  await call("POST", "/cart/items", auth, { dishId: "D0005" });
  const merged = await call("POST", "/cart/swap", auth, { dishId: "D0001", replacementId: "D0005" });
  assert.equal(merged.data.cart.items.length, 1);
  assert.equal(merged.data.cart.items[0].quantity, 7);
  assert.equal(merged.data.cart.total, 2002);
  const removed = await call("DELETE", "/cart/items/D0005", auth);
  assert.equal(removed.data.cart.total, 0);
  assert.equal(removed.data.cart.etaMinutes, null);
});

test("invalid credentials, expired users, forged prices and malformed inputs are rejected", async () => {
  await call("GET", "/cart", {}, undefined, 401);
  await call("GET", "/profile", { authorization: "Bearer invalid" }, undefined, 401);
  await call("POST", "/auth/signup", { "sec-fetch-site": "cross-site" }, {}, 403);
  for (const extra of [{ diet: "vegan" }, { budget: -1 }, { city: "Unknown" }, { allergens: ["bad"] }]) {
    await call("POST", "/eval/token", {}, { ...profile, ...extra }, 400);
  }
  const auth = await evaluator({ diet: "eggetarian" });
  for (const extra of [{ quantity: 0 }, { quantity: 1.5 }, { quantity: 100 }, { price: 1 }, { userId: "other" }]) {
    await call("POST", "/cart/items", auth, { dishId: "D0001", ...extra }, 400);
  }
  const state = (await call("GET", "/auth/session", auth)).data;
  await db.users.updateOne({ _id: state.id }, { $set: { expiresAt: new Date(0) } });
  await call("GET", "/cart", auth, undefined, 401);
});

test("parallel edits with the same revision cannot overwrite each other", async () => {
  const auth = await evaluator();
  const session = (await call("GET", "/auth/session", auth)).data;
  const edit = () => fetch(base + "/cart/items", {
    method: "POST", headers: { ...auth, "Content-Type": "application/json", "If-Match": `"${session.id}:0"` },
    body: JSON.stringify({ dishId: "D0001" }),
  });
  const results = await Promise.all([edit(), edit()]);
  assert.deepEqual(results.map(r => r.status).sort(), [200, 409]);
  await Promise.all(results.map(r => r.text()));
  assert.equal((await call("GET", "/cart", auth)).data.count, 1);
});

test("guest sessions are private, fixed, short-lived and never replace an active login", async () => {
  await call("POST", "/auth/demo", {}, { city: "Anywhere" }, 400);
  await call("POST", "/auth/demo", {}, { city: "Delhi", budget: 1000 }, 400);
  const guest = await call("POST", "/auth/demo", {}, { city: "Delhi" }, 201);
  assert.match(guest.cookie!, /HttpOnly/);
  assert.match(guest.cookie!, /Max-Age=3[56]\d{2}/);
  assert.equal(guest.data.profile.city, "Delhi");
  assert.equal(guest.data.profile.budget, 500);
  assert.equal(guest.data.email, undefined);
  const auth = { cookie: guest.cookie!.split(";")[0]! };
  await call("POST", "/auth/demo", auth, { city: "Mumbai" }, 409);
  await call("PUT", "/profile", auth, delivery, 403);
  const other = await call("POST", "/auth/demo", {}, { city: "Delhi" }, 201);
  assert.notEqual(guest.data.id, other.data.id);
  const user = await db.users.findOne({ _id: guest.data.id });
  assert.ok(user?.expiresAt && user.expiresAt.getTime() <= Date.now() + 3_600_000);
  await call("POST", "/auth/logout", auth, {}, 204);
  await call("GET", "/auth/session", auth, undefined, 401);
});
