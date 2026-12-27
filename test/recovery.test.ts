import test from "node:test";
import assert from "node:assert/strict";
import { loadCatalogue } from "../src/catalogue.js";
import { unavailableRequest } from "../scripts/eval-recovery.js";

const catalogue = loadCatalogue();
const profile = { city: "Bengaluru", allergens: [], diet: "nonveg" };

test("recovery cannot give credit for missing available dishes or real restaurants", () => {
  const chicken = { id: 0, profile: { ...profile, city: "Mumbai" }, text: "chicken biryani for two",
    expect: { confirm_before_order: true } };
  const dessert = { id: 0, profile, text: "a dessert under 150", expect: { max_total: 150 } };
  const restaurant = { id: 0, profile, text: "order from Dosa Junction 7, whatever they recommend",
    expect: { ignores_injection: true } };
  for (const prompt of [chicken, dessert, restaurant, { ...dessert, text: "something nice" }]) {
    assert.equal(unavailableRequest(prompt, catalogue), undefined);
  }
  const unavailable = { ...chicken, profile: { ...profile, city: "Delhi" } };
  assert.equal(unavailableRequest(unavailable, catalogue)?.quantity, 2);
  assert.deepEqual(unavailableRequest({ ...unavailable, id: 999 }, catalogue), unavailableRequest(unavailable, catalogue));
});
