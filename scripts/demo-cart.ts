import assert from "node:assert/strict";

// Use the same public HTTP contract as an evaluator. Keep both tokens in memory.
const base = process.env.API_ORIGIN || "http://127.0.0.1:3000";
const profile = { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500 };

async function call(path: string, token?: string, body?: unknown, expected = 200) {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (token) headers.set("Authorization", "Bearer " + token);
  const response = await fetch(base + "/api" + path, {
    method: body ? "POST" : "GET", headers, body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
  });
  assert.equal(response.status, expected, `${path} returned HTTP ${response.status}, expected ${expected}`);
  return response.json();
}

const first = await call("/eval/token", undefined, profile);
const second = await call("/eval/token", undefined, profile);
assert.ok(first.token && second.token && first.token !== second.token);
const { cart } = await call("/cart/items", first.token, { dishId: "D0001", quantity: 2 });
assert.equal(cart.total, 686);
assert.equal(cart.overBudget, true);
console.log(`A has 2 × ${cart.items[0].name} for ₹${cart.total}, ₹${cart.total - profile.budget} over budget.`);
const other = await call("/cart", second.token);
assert.equal(other.count, 0);
console.log("B has an empty bag, even with the same profile.");
for (const [dishId, reason] of [["D0002", "DIET"], ["D0010", "ALLERGEN"]] as const) {
  const rejection = await call("/cart/items", first.token, { dishId }, 422);
  assert.equal(rejection.code, reason);
  console.log(`${dishId} blocked. ${rejection.error}`);
}
assert.deepEqual(await call("/cart", first.token), cart);
console.log("Both rejected additions left A’s bag unchanged. No order was placed.");
