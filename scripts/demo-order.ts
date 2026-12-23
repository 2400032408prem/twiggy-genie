import assert from "node:assert/strict";

// Use a short-lived test identity. Neither credentials nor confirmations are printed.
const base = process.env.API_ORIGIN || "http://127.0.0.1:3000";
let token: string | undefined;
async function send(path: string, body?: object, status = 200, method = body ? "POST" : "GET") {
  const headers = new Headers({ "Content-Type": "application/json" });
  if (token) headers.set("Authorization", "Bearer " + token);
  const result = await fetch(base + "/api" + path, {
    method, headers, body: JSON.stringify(body), signal: AbortSignal.timeout(90000),
  });
  const data = await result.json();
  assert.equal(result.status, status, `${path} returned ${result.status} ${data.code ?? ""}`);
  return data;
}

token = (await send("/eval/token", { diet: "veg", city: "Bengaluru", allergens: ["peanut"], budget: 500 })).token;
await send("/cart/items", { dishId: "D0001" });
const original = await send("/orders/preview", {});
console.log(`One dosa costs ₹${original.cart.total}. Estimated delivery in ${original.cart.etaMinutes} minutes.`);
await send("/cart/items/D0001", { quantity: 2 }, 200, "PATCH");
const stale = await send("/orders/place", { confirmationId: original.confirmationId }, 409);
assert.equal(stale.code, "INVALID_CONFIRMATION");
console.log("The old approval failed after the quantity changed.");
const updated = await send("/orders/preview", {});
const approval = { confirmationId: updated.confirmationId };
const blocked = await send("/orders/place", approval, 409);
assert.equal(blocked.code, "OVER_BUDGET");
console.log(`The new total is ₹${updated.cart.total}. The simulator needs permission to exceed ₹${updated.budget}.`);
const approved = { ...approval, acceptOverBudget: true };
const { order } = await send("/orders/place", approved, 201);
await send("/orders/place", approved, 409);
assert.equal((await send("/orders")).orders.length, 1);
assert.equal((await send("/cart")).count, 0);
const path = "/orders/" + order.id;
const current = await send(path);
console.log(`One simulated order is ${current.status}. A second use of the confirmation was rejected.`);
assert.equal((await send(path + "/cancel", {})).status, "CANCELLED");
assert.equal((await send(path)).status, "CANCELLED");
console.log("Cancellation persisted. No payment or real delivery was made.");
