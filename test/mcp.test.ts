import "./storage.js";
import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { once } from "node:events";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { MongoMemoryReplSet } from "mongodb-memory-server-core";
import { Accounts } from "../src/accounts.js";
import { createApp } from "../src/app.js";
import { loadCatalogue } from "../src/catalogue.js";
import { connectMongo } from "../src/database.js";
import { Orders } from "../src/orders.js";
import * as schemas from "../src/mcp-schemas.js";

const catalogue = loadCatalogue();
const profile = { diet: "veg", allergens: ["peanut"], city: "Bengaluru", budget: 500 };
let mongo: MongoMemoryReplSet;
let db: Awaited<ReturnType<typeof connectMongo>>;
let server: Server;
let base: string;
let now = Date.now();
const clients: Client[] = [];
before(async () => {
  mongo = await MongoMemoryReplSet.create({
    instanceOpts: [{ launchTimeout: 60_000 }], replSet: { count: 1, storageEngine: "wiredTiger" },
  });
  db = await connectMongo(mongo.getUri(), "test_mcp");
  const accounts = new Accounts(db.users, catalogue, randomBytes(32).toString("hex"));
  server = createApp(catalogue, accounts, new Orders(db, catalogue, () => now)).listen(0, "127.0.0.1");
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address === "object");
  base = "http://127.0.0.1:" + address.port;
});
after(async () => {
  await Promise.all(clients.map(c => c.close()));
  server?.close();
  await db?.close();
  await mongo?.stop();
});

async function identity(overrides = {}) {
  const response = await fetch(base + "/api/eval/token", {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ ...profile, ...overrides }),
  });
  assert.equal(response.status, 200);
  return (await response.json()).token as string;
}
async function connect(token: string, modern = false) {
  const client = new Client({ name: "mcp-tests", version: "1.0.0" },
    modern ? { versionNegotiation: { mode: { pin: "2026-07-28" } } } : {});
  clients.push(client);
  await client.connect(new StreamableHTTPClientTransport(new URL(base + "/mcp"), {
    requestInit: { headers: { Authorization: "Bearer " + token } },
  }));
  return client;
}
type Args = Record<string, unknown>;
async function call(client: Client, name: string, args: Args = {}) {
  const r = await client.callTool({ name, arguments: args });
  assert.ok(!r.isError && r.structuredContent, name + " should succeed");
  const first = r.content[0];
  assert.ok(first?.type === "text");
  assert.deepEqual(JSON.parse(first.text), r.structuredContent);
  return r.structuredContent;
}
async function blocked(client: Client, name: string, args: Args, code?: string) {
  const r = await client.callTool({ name, arguments: args });
  assert.equal(r.isError, true, name + " should be blocked");
  if (code) assert.ok(r.content.some(c => c.type === "text" && c.text.includes(code)), "Expected " + code);
}
const add = (c: Client, dish_id = "D0001", quantity = 1) => call(c, "add_to_cart", { dish_id, quantity });
const cart = async (c: Client) => schemas.cartOutput.parse(await call(c, "view_cart")).cart;
const review = async (c: Client) => schemas.previewOutput.parse(await call(c, "preview_order"));

test("MCP requires bearer auth on every request and rejects foreign origins", async () => {
  const token = await identity();
  const post = (headers: Record<string, string>) => fetch(base + "/mcp", {
    method: "POST", headers: { "Content-Type": "application/json", ...headers }, body: "{}",
  });
  const missing = await post({ Cookie: "twiggy_session=" + token });
  assert.equal(missing.status, 401);
  assert.match(missing.headers.get("www-authenticate") ?? "", /Bearer/);
  assert.equal((await post({ Authorization: "Bearer bad" })).status, 401);
  const auth = { Authorization: "Bearer " + token };
  assert.equal((await post({ ...auth, Origin: "https://foreign.example" })).status, 403);
  assert.equal((await fetch(base + "/mcp", { headers: auth })).status, 405);
  const c = await connect(token);
  await cart(c);
  await fetch(base + "/api/auth/logout", { method: "POST", body: "{}", headers: { ...auth, "Content-Type": "application/json" } });
  assert.equal((await post(auth)).status, 401);
});

test("both protocol generations advertise exactly eight typed tools and enforce the saved profile", async () => {
  const token = await identity();
  for (const modern of [false, true]) {
    const c = await connect(token, modern);
    const { tools } = await c.listTools();
    assert.deepEqual(tools.map(t => t.name).sort(), ["add_to_cart", "cancel_order", "get_menu", "place_order",
      "preview_order", "search_restaurants", "track_order", "view_cart"]);
    assert.ok(tools.every(t => t.inputSchema.type === "object" && t.outputSchema?.type === "object"));
    const results = schemas.searchOutput.parse(await call(c, "search_restaurants", {
      diet: "nonveg", allergens: [], min_spice: 4, max_eta: 30, max_price: 299, limit: 1,
    }));
    assert.equal(results.next_offset, 1);
    const best = results.restaurants[0]!;
    assert.equal(best.dishes[0]?.id, "D2114");
    assert.equal(best.dishes[0]?.eta_minutes, 19);
    assert.equal("description" in best.restaurant, false);
    const menu = schemas.menuOutput.parse(await call(c, "get_menu", { restaurant_id: "R001", max_spice: 3 }));
    assert.ok(menu.dishes.length > 0);
    assert.ok(menu.dishes.every(d => d.veg_type === "veg" && !d.allergens.includes("peanut") && d.spice_level <= 3));
    await blocked(c, "search_restaurants", { city: "Delhi" }, "WRONG_CITY");
    await blocked(c, "add_to_cart", { dish_id: "D0010" }, "ALLERGEN");
    await blocked(c, "add_to_cart", { dish_id: "D0002" }, "DIET");
    assert.equal((await cart(c)).count, 0);
  }
});

test("MCP edits share the REST bag and cannot override prices or stale approvals", async () => {
  const token = await identity();
  const c = await connect(token);
  await blocked(c, "add_to_cart", { dish_id: "D0001", price: 1, owner: "other" });
  await blocked(c, "place_order", {});
  await blocked(c, "add_to_cart", { action: "set", dish_id: "D0001" }, "INVALID_INPUT");
  await add(c);
  const old = await review(c);
  await call(c, "add_to_cart", { action: "set", dish_id: "D0001", quantity: 2 });
  await blocked(c, "place_order", { confirmation_id: old.confirmation_id }, "INVALID_CONFIRMATION");
  await blocked(c, "add_to_cart", { action: "swap", dish_id: "D0001", replacement_id: "D0010" }, "ALLERGEN");
  assert.equal((await cart(c)).total, 686);
  const alternate = catalogue.menus.get("R001")!.find(d => d.id !== "D0001" && d.veg_type === "veg" && !d.allergens.includes("peanut"))!;
  await call(c, "add_to_cart", { action: "swap", dish_id: "D0001", replacement_id: alternate.id });
  const rest = await fetch(base + "/api/cart", { headers: { Authorization: "Bearer " + token } });
  assert.equal((await rest.json()).total, 2 * alternate.price);
  await call(c, "add_to_cart", { action: "remove", dish_id: alternate.id });
  assert.equal((await cart(c)).count, 0);
  await add(c);
  await call(c, "add_to_cart", { action: "clear" });
  await blocked(c, "preview_order", {}, "EMPTY_CART");
});

test("a fresh review is required after expiry and a high total needs two separate approvals", async () => {
  const a = await connect(await identity());
  const b = await connect(await identity());
  await add(a, "D0001", 6);
  const first = await review(a);
  now = first.expires_at;
  await blocked(a, "place_order", { confirmation_id: first.confirmation_id }, "EXPIRED");
  const fresh = await review(a);
  const id = { confirmation_id: fresh.confirmation_id };
  await blocked(a, "place_order", id, "OVER_BUDGET");
  await blocked(b, "place_order", id, "INVALID_CONFIRMATION");
  const approve = { ...id, accept_over_budget: true };
  const second = schemas.placeOutput.parse(await call(a, "place_order", approve));
  assert.equal(second.kind, "second");
  assert.equal(second.order, null);
  assert.equal(second.preview?.expires_at, fresh.expires_at);
  assert.equal(await db.orders.countDocuments({}), 0);
  await blocked(a, "place_order", approve, "INVALID_CONFIRMATION");
  const final = { confirmation_id: second.preview!.confirmation_id, accept_over_budget: true };
  const race = await Promise.all([1, 2].map(() => a.callTool({ name: "place_order", arguments: final })));
  assert.equal(race.filter(r => !r.isError).length, 1);
  const placed = schemas.placeOutput.parse(race.find(r => !r.isError)?.structuredContent);
  assert.equal(placed.order?.cart.total, 2058);
  assert.equal((await cart(a)).count, 0);
  assert.equal((await cart(b)).count, 0);
  const ref = { order_id: placed.order!.order_id };
  await blocked(a, "place_order", final, "INVALID_CONFIRMATION");
  await blocked(b, "track_order", ref, "ORDER_NOT_FOUND");
  await blocked(b, "cancel_order", ref, "ORDER_NOT_FOUND");
  await blocked(a, "cancel_order", { order_id: randomUUID() }, "ORDER_NOT_FOUND");
  assert.equal(schemas.orderOutput.parse(await call(a, "track_order", ref)).status, "PLACED");
  assert.equal(schemas.orderOutput.parse(await call(a, "cancel_order", ref)).status, "CANCELLED");
  assert.equal(schemas.orderOutput.parse(await call(a, "track_order", ref)).status, "CANCELLED");
});
