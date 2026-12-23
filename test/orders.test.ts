import "./storage.js";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { Accounts } from "../src/accounts.js";
import { createApp } from "../src/app.js";
import { loadCatalogue } from "../src/catalogue.js";
import { connectMongo } from "../src/database.js";
import { Orders } from "../src/orders.js";

let mongo: MongoMemoryReplSet;
let db: Awaited<ReturnType<typeof connectMongo>>;
let accounts: Accounts;
let server: Server;
let base: string;
let now = Date.now();
const catalogue = loadCatalogue();
const profile = { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500, address: "12 Sample Road" } as const;

before(async () => {
  mongo = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 60_000 }], replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  db = await connectMongo(mongo.getUri(), "test_checkout");
  accounts = new Accounts(db.users, catalogue, randomBytes(32).toString("hex"));
  server = createApp(catalogue, accounts, new Orders(db, catalogue, () => now)).listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const addr = server.address();
  assert.ok(addr && typeof addr === "object");
  base = `http://127.0.0.1:${addr.port}/api`;
});
after(async () => {
  server?.close();
  await db?.close();
  await mongo?.stop();
});

async function send(token: string, path: string, body?: unknown, method = body ? "POST" : "GET") {
  const res = await fetch(base + path, {
    method, body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: "Bearer " + token } : {}) },
  });
  return { status: res.status, data: await res.json() };
}
async function call(token: string, path: string, body?: unknown, status = 200, method?: string) {
  const res = await send(token, path, body, method);
  assert.equal(res.status, status, `${path} returned ${res.status} ${res.data.code ?? ""}`);
  return res.data;
}
async function customer(quantity = 1, budget = 500) {
  const token = await accounts.evaluationToken({ ...profile, allergens: ["peanut"], budget });
  if (quantity) await call(token, "/cart/items", { dishId: "D0001", quantity });
  return token;
}
const review = (token: string) => call(token, "/orders/preview", {});
const place = (token: string, confirmationId: string, status = 201, acceptOverBudget = false) =>
  call(token, "/orders/place", { confirmationId, acceptOverBudget }, status);
const orderFor = async (token: string) => (await place(token, (await review(token)).confirmationId)).order;

test("all order operations require an owner and a valid preview", async () => {
  const empty = await customer(0);
  for (const path of ["/orders", "/orders/" + randomUUID()]) await call("", path, undefined, 401);
  for (const path of ["/orders/preview", "/orders/place", "/orders/" + randomUUID() + "/cancel"]) {
    await call("", path, {}, 401);
  }
  assert.equal((await call(empty, "/orders/preview", {}, 409)).code, "EMPTY_CART");
  await call(empty, "/orders/place", {}, 400);
  await place(empty, randomUUID(), 409);
  const token = await customer();
  await call(token, "/orders/preview", { total: 1 }, 400);
  const p = await review(token);
  assert.equal(p.cart.total, 343);
  assert.equal(p.delivery.address, profile.address);
  assert.equal(p.delivery.city, profile.city);
  assert.ok(p.cart.etaMinutes > 0);
  assert.equal(p.expiresAt - now, 300000);
  await call(token, "/orders/place", { confirmationId: p.confirmationId, total: 1 }, 400);
  await place(empty, p.confirmationId, 409);
  const receipt = await place(token, p.confirmationId);
  assert.deepEqual(receipt.order.cart, p.cart);
  assert.equal(receipt.session.cart.count, 0);
  await place(token, p.confirmationId, 409);
  const path = "/orders/" + receipt.order.id;
  await call(empty, path, undefined, 404);
  await call(empty, path + "/cancel", {}, 404);
  assert.deepEqual((await call(empty, "/orders")).orders, []);
  assert.equal((await call(token, path)).status, "PLACED");
});

test("refresh, expiry, edit and logout each invalidate the old review", async () => {
  const token = await customer();
  const first = await review(token);
  const newer = await review(token);
  await place(token, first.confirmationId, 409);
  now = newer.expiresAt;
  assert.equal((await place(token, newer.confirmationId, 409)).code, "EXPIRED");
  const beforeEdit = await review(token);
  await call(token, "/cart/items/D0001", { quantity: 2 }, 200, "PATCH");
  await place(token, beforeEdit.confirmationId, 409, true);
  const last = await review(token);
  const owner = await accounts.authenticate(token);
  await accounts.logout(owner);
  await place(token, last.confirmationId, 401);
  assert.equal((await db.users.findOne({ _id: owner._id }))?.preview, undefined);
});

test("address edits invalidate a review and leave placed order snapshots untouched", async () => {
  const owner = await accounts.signup("receipt@example.test", randomUUID(), { ...profile, allergens: [] });
  const token = await accounts.token(owner);
  await call(token, "/cart/items", { dishId: "D0001" });
  const old = await review(token);
  await call(token, "/profile", { ...profile, address: "44 New Lane" }, 200, "PUT");
  await place(token, old.confirmationId, 409);
  const order = await orderFor(token);
  await call(token, "/profile", profile, 200, "PUT");
  assert.equal((await call(token, "/orders/" + order.id)).delivery.address, "44 New Lane");
});

test("over-budget checkout needs explicit approval and does not raise the saved budget", async () => {
  const token = await customer(2);
  const p = await review(token);
  assert.equal(p.cart.overBudget, true);
  assert.equal((await place(token, p.confirmationId, 409)).code, "OVER_BUDGET");
  assert.equal((await call(token, "/cart")).total, 686);
  const done = await place(token, p.confirmationId, 201, true);
  assert.equal(done.session.profile.budget, 500);
  assert.equal(done.order.cart.total, 686);
});

test("a high total needs two separate approvals with the same deadline", async () => {
  const token = await customer(6);
  const first = await review(token);
  assert.equal(first.cart.total, 2058);
  await call(token, "/orders/place", { confirmationId: first.confirmationId, confirmedTwice: true }, 400);
  const second = (await place(token, first.confirmationId, 202, true)).preview;
  assert.equal(second.stage, "second");
  assert.notEqual(second.confirmationId, first.confirmationId);
  assert.equal(second.expiresAt, first.expiresAt);
  assert.equal((await call(token, "/orders")).orders.length, 0);
  await place(token, first.confirmationId, 409, true);
  await place(token, second.confirmationId, 201, true);
  await place(token, second.confirmationId, 409, true);
  const high = await customer(6, 5000);
  const again = (await place(high, (await review(high)).confirmationId, 202)).preview;
  now = again.expiresAt;
  await place(high, again.confirmationId, 409);
});

test("simultaneous approvals create one order, consume the review and clear the cart once", async () => {
  const token = await customer();
  const { confirmationId } = await review(token);
  const replies = await Promise.all([1, 2, 3].map(() => send(token, "/orders/place", { confirmationId })));
  assert.deepEqual(replies.map(r => r.status).sort(), [201, 409, 409]);
  assert.equal((await call(token, "/orders")).orders.length, 1);
  assert.equal((await call(token, "/cart")).count, 0);
  const user = await accounts.authenticate(token);
  assert.equal(user.revision, 2);
  assert.equal(user.preview, undefined);
  assert.ok((await db.orders.findOne({ owner: user._id }))?.expiresAt instanceof Date);
});

test("price, restaurant availability and allergy labels are checked again when placing", async () => {
  const token = await customer();
  const p = await review(token);
  const dish = catalogue.byDishId.get("D0001")!;
  const shop = catalogue.restaurants.find(r => r.id === dish.restaurant_id)!;
  const original = { ...dish };
  try {
    dish.price++;
    await place(token, p.confirmationId, 409);
    dish.price = original.price;
    shop.is_open = false;
    assert.equal((await place(token, p.confirmationId, 422)).code, "CLOSED");
    shop.is_open = true;
    dish.allergens = ["peanut"];
    assert.equal((await place(token, p.confirmationId, 422)).code, "ALLERGEN");
    dish.allergens = [];
    dish.veg_type = "nonveg";
    assert.equal((await place(token, p.confirmationId, 422)).code, "DIET");
  } finally { Object.assign(dish, original); shop.is_open = true; }
  assert.equal((await call(token, "/orders")).orders.length, 0);
  assert.equal((await call(token, "/cart")).total, 343);
});

test("stored timestamps drive all five stages even after starting a fresh service", async () => {
  const token = await customer();
  const order = await orderFor(token);
  const path = "/orders/" + order.id;
  const expected = [[0, "PLACED"], [15, "ACCEPTED"], [40, "PREPARING"], [75, "OUT_FOR_DELIVERY"], [105, "DELIVERED"]] as const;
  for (const [seconds, status] of expected) {
    now = order.placedAt + seconds * 1000;
    const current = await call(token, path);
    assert.equal(current.status, status);
    assert.equal(current.canCancel, seconds < 40);
    if (seconds >= 40) await call(token, path + "/cancel", {}, 409);
  }
  const fresh = new Orders(db, catalogue, () => now);
  assert.equal((await fresh.track(await accounts.authenticate(token), order.id)).status, "DELIVERED");
});

test("cancellation before preparation is idempotent and terminal", async () => {
  const token = await customer();
  const order = await orderFor(token);
  now += 39999;
  const path = "/orders/" + order.id;
  const cancelled = await call(token, path + "/cancel", {});
  assert.equal(cancelled.status, "CANCELLED");
  now += 120000;
  assert.deepEqual(await call(token, path + "/cancel", {}), cancelled);
  assert.deepEqual(await call(token, path), cancelled);
  assert.equal(cancelled.nextUpdateAt, null);
});
