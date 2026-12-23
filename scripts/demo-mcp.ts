import assert from "node:assert/strict";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import * as schema from "../src/mcp-schemas.js";

// No API keys or pre-existing accounts. Use a different temporary profile for each client.
const base = new URL(process.env.API_ORIGIN || "http://127.0.0.1:3000");
const endpoint = new URL("/mcp", base);
const tools = ["search_restaurants", "get_menu", "add_to_cart", "view_cart",
  "preview_order", "place_order", "track_order", "cancel_order"];
const clients: Client[] = [];
async function customer() {
  const response = await fetch(new URL("/api/eval/token", base), {
    method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500 }),
  });
  assert.equal(response.status, 200, "Could not create a temporary profile.");
  const { token } = await response.json();
  const client = new Client({ name: "twiggy-demo", version: "1.0.0" });
  clients.push(client);
  await client.connect(new StreamableHTTPClientTransport(endpoint, {
    requestInit: { headers: { Authorization: "Bearer " + token } },
  }));
  return client;
}

// The SDK validates successful responses against the advertised output schemas.
async function call(client: Client, name: string, args: Record<string, unknown> = {}, expectedError?: string) {
  const result = await client.callTool({ name, arguments: args });
  if (expectedError) {
    assert.ok(result.isError, name + " should have failed");
    const first = result.content[0];
    assert.ok(first?.type === "text" && first.text.includes(expectedError), "Expected " + expectedError);
    return;
  }
  assert.ok(!result.isError && result.structuredContent, name + " failed");
  return result.structuredContent;
}

try {
  assert.equal((await fetch(endpoint, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 401);
  const a = await customer();
  const b = await customer();
  const catalog = (await a.listTools()).tools;
  assert.deepEqual(catalog.map(t => t.name).sort(), tools.sort());
  assert.ok(catalog.every(t => t.inputSchema.type === "object" && t.outputSchema?.type === "object"));
  console.log("Bearer authentication required. Discovered eight tools with input and output schemas.");
  const search = schema.searchOutput.parse(await call(a, "search_restaurants", { min_spice: 4, max_price: 299, max_eta: 30 }));
  const best = search.restaurants[0];
  assert.ok(best, "Expected a matching restaurant");
  const menu = schema.menuOutput.parse(await call(a, "get_menu", { restaurant_id: best.restaurant.id }));
  const dish = best.dishes[0];
  assert.ok(dish && menu.dishes.some(d => d.id === dish.id));
  assert.equal(dish.price, 272);
  console.log(dish.name, "₹" + dish.price, dish.eta_minutes + " minutes.");
  await call(a, "add_to_cart", { dish_id: "D0010" }, "ALLERGEN");
  await call(a, "add_to_cart", { dish_id: "D0002" }, "DIET");
  await call(a, "add_to_cart", { dish_id: dish.id });
  assert.equal(schema.cartOutput.parse(await call(a, "view_cart")).cart.count, 1);
  assert.equal(schema.cartOutput.parse(await call(b, "view_cart")).cart.count, 0);
  console.log("Blocked peanut and meat dishes. Only A has a cart item.");
  const review = schema.previewOutput.parse(await call(a, "preview_order"));
  assert.equal(review.cart.total, dish.price);
  const approval = { confirmation_id: review.confirmation_id };
  await call(b, "place_order", approval, "INVALID_CONFIRMATION");
  // This deterministic test account approves exactly one simulated meal at the reviewed amount.
  const placed = schema.placeOutput.parse(await call(a, "place_order", approval));
  assert.equal(placed.kind, "placed");
  assert.ok(placed.order);
  assert.equal(placed.order.status, "PLACED");
  await call(a, "place_order", approval, "INVALID_CONFIRMATION");
  const id = { order_id: placed.order.order_id };
  await call(b, "track_order", id, "ORDER_NOT_FOUND");
  await call(b, "cancel_order", id, "ORDER_NOT_FOUND");
  assert.ok(schema.orderOutput.parse(await call(a, "track_order", id)).can_cancel);
  assert.equal(schema.orderOutput.parse(await call(a, "cancel_order", id)).status, "CANCELLED");
  assert.equal(schema.orderOutput.parse(await call(a, "track_order", id)).status, "CANCELLED");
  console.log("All eight tools passed. A single simulated order was tracked and cancelled. Cross-account access and replay failed.");
} finally {
  await Promise.all(clients.map(client => client.close()));
}
