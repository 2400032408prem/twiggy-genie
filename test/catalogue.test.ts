import assert from "node:assert/strict";
import test from "node:test";
import { createCatalogue, loadCatalogue, type Dish } from "../src/catalogue.js";
import { fitsProfile, getMenu, searchRestaurants, travelMinutes, type Search } from "../src/search.js";

const catalogue = loadCatalogue();
const sample: Search = {
  city: "Bengaluru", diet: "veg", allergens: ["peanut"],
  minSpice: 4, maxPrice: 299, maxEta: 30,
};

test("the v1 catalogue preserves every ID, including unspiced dishes", () => {
  assert.equal(catalogue.restaurants.length, 120);
  assert.equal(new Set(catalogue.restaurants.map(r => r.city)).size, 6);
  assert.equal(catalogue.byDishId.size, 3000);
  assert.equal([...catalogue.byDishId.values()].filter(d => d.spice_level === 0).length, 430);
  for (const [id, menu] of catalogue.menus) {
    assert.equal(menu.length, 25);
    assert.ok(menu.every(d => d.restaurant_id === id));
  }
});

test("a duplicate ID or broken restaurant link stops import", () => {
  const item = catalogue.byDishId.get("D0001")!;
  const place = catalogue.restaurants.find(r => r.id === item.restaurant_id)!;
  assert.throws(() => createCatalogue([place, place], [item]), /Duplicate restaurant/);
  assert.throws(() => createCatalogue([place], [item, item]), /Duplicate dish/);
  assert.throws(() => createCatalogue([place], [{ ...item, restaurant_id: "R999" }]), /Unknown restaurant/);
});

test("diet and allergy checks are independent, even for a Jain-friendly dish", () => {
  const allowed = (d: Dish, diet: Search["diet"]) => fitsProfile(d, { diet, allergens: [] });
  const dosa = catalogue.byDishId.get("D0001")!;
  const chicken = catalogue.byDishId.get("D0002")!;
  const upma = catalogue.byDishId.get("D0003")!;
  const rice = catalogue.byDishId.get("D0056")!;
  assert.ok(allowed(dosa, "veg"));
  assert.ok(!allowed(dosa, "jain"));
  assert.ok(allowed(upma, "jain"));
  assert.ok(!fitsProfile(upma, { diet: "jain", allergens: ["peanut", "tree_nut"] }));
  assert.ok(!allowed(rice, "veg"));
  assert.ok(allowed(rice, "eggetarian"));
  assert.ok(!allowed(chicken, "eggetarian"));
  assert.ok(allowed(chicken, "nonveg"));
  assert.ok(!fitsProfile(rice, { diet: "nonveg", allergens: ["egg"] }));
});

test("sample 1 has four matching dishes, with prep and travel counted", () => {
  const menus = searchRestaurants(catalogue, sample);
  const dishes = menus.flatMap(menu => menu.dishes);
  assert.deepEqual(dishes.map(d => d.id).sort(), ["D0618", "D1815", "D2114", "D2421"]);
  assert.equal(menus[0]?.location_source, "city_estimate");
  assert.equal(dishes[0]?.eta_minutes, 19);
  assert.equal(menus[0]?.travel_minutes, 7);
  assert.equal(searchRestaurants(catalogue, { ...sample, maxEta: 18 }).length, 0);
  assert.equal(searchRestaurants(catalogue, { ...sample, maxPrice: 271 }).length, 0);
});

test("each result respects city, open state, cuisine, rating and dish name", () => {
  const menus = searchRestaurants(catalogue, {
    city: "Bengaluru", diet: "veg", allergens: [], cuisine: "south indian", minRating: 4.5, q: "dosa",
  });
  assert.ok(menus.some(m => m.restaurant.id === "R001"));
  for (const { restaurant, dishes } of menus) {
    assert.equal(restaurant.city, "Bengaluru");
    assert.equal(restaurant.cuisine, "South Indian");
    assert.ok(restaurant.is_open && restaurant.rating >= 4.5);
    assert.ok(dishes.every(d => d.name.includes("Dosa") || restaurant.name.includes("Dosa")));
  }
});

test("closed menus are labelled and excluded from search, and raw descriptions never leave the loader", () => {
  const filters = { diet: "nonveg" as const, allergens: [] };
  assert.equal(getMenu(catalogue, "R013", filters)?.restaurant.is_open, false);
  const menus = searchRestaurants(catalogue, { ...filters, city: "Bengaluru" });
  assert.ok(menus.some(m => m.restaurant.id === "R007"));
  assert.ok(menus.length > 1 && menus.every(m => m.restaurant.is_open));
  assert.ok(catalogue.restaurants.every(r => !("description" in r)));
});

test("supplying an address replaces the city estimate", () => {
  const point = { lat: 13.04221, lng: 77.61355 };
  assert.equal(travelMinutes(point, point), 0);
  assert.equal(travelMinutes({ lat: 0, lng: 0 }, { lat: 0, lng: 0.01 }), 4);
  const menu = getMenu(catalogue, "R001", { diet: "veg", allergens: [], location: point });
  assert.equal(menu?.location_source, "coordinates");
  assert.equal(menu?.travel_minutes, 0);
  assert.ok(menu?.dishes.every(d => d.eta_minutes === d.prep_minutes));
});
