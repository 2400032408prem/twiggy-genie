import assert from "node:assert/strict";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { createApp } from "../src/app.js";
import { loadCatalogue } from "../src/catalogue.js";

const server = createApp(loadCatalogue()).listen(0, "127.0.0.1");
let base: string;
before(async () => {
  if (!server.listening) await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  base = `http://127.0.0.1:${address.port}/api`;
});
after(() => { server.close(); });

test("the API loads the real dataset and returns the original menu IDs", async () => {
  const health = await fetch(`${base}/health`);
  assert.deepEqual(await health.json(), { status: "ok", restaurants: 120, dishes: 3000 });
  const response = await fetch(`${base}/restaurants/R001/menu`);
  const menu = await response.json();
  assert.equal(response.status, 200);
  assert.equal(menu.restaurant.id, "R001");
  assert.equal(menu.dishes.length, 25);
  assert.ok(menu.dishes.some((d: { id: string }) => d.id === "D0001"));
  assert.equal((await fetch(`${base}/restaurants/R999/menu`)).status, 404);
});

test("the API applies simultaneous filters and never returns raw descriptions", async () => {
  const query = "city=Bengaluru&diet=veg&allergens=peanut&maxPrice=299&maxEta=30&minSpice=4";
  const response = await fetch(`${base}/restaurants?${query}`);
  const data = await response.json();
  assert.equal(response.status, 200);
  assert.equal(data.restaurants.length, 4);
  assert.equal(data.restaurants[0].dishes[0].id, "D2114");
  assert.ok(!JSON.stringify(data).includes("description"));
  const menu = await fetch(`${base}/restaurants/R001/menu?diet=jain&allergens=gluten,tree_nut`);
  const filtered = await menu.json();
  assert.equal(menu.status, 200);
  assert.ok(!filtered.dishes.some((d: { id: string }) => d.id === "D0003"));
});

test("malformed and misspelled filters return 400 instead of silently loosening constraints", async () => {
  for (const query of ["", "city=Paris", "city=Pune&diet=unknown", "city=Pune&allergens=xyz",
    "city=Pune&allergen=peanut", "city=Pune&lat=18", "city=Pune&maxPrice=-1",
    "city=Pune&maxEta=", "city=Pune&diet=veg&diet=nonveg", "city=Pune&minSpice=6"]) {
    const response = await fetch(`${base}/restaurants?${query}`);
    assert.equal(response.status, 400, query);
    await response.text();
  }
});
