import test from "node:test";
import assert from "node:assert/strict";
import { allergen, cities, loadCatalogue } from "../src/catalogue.js";
import { searchRestaurants } from "../src/search.js";
import { allergenNames, cities as selectableCities, featuredMeals, photoIndex } from "../web/src/catalogue.js";

test("the menu offers every supported city and allergen", () => {
  assert.deepEqual(new Set(selectableCities), new Set(cities));
  assert.deepEqual(new Set(allergenNames), new Set(allergen.options));
});

test("each city has distinct featured dishes from its own open restaurants", () => {
  const catalogue = loadCatalogue();
  for (const city of cities) {
    const results = searchRestaurants(catalogue, { city, diet: "nonveg", allergens: [] });
    const meals = results.flatMap(({ restaurant, dishes }) => dishes.map(d => ({ ...d, place: restaurant })));
    const featured = featuredMeals(meals);
    assert.ok(featured.length > 1, city);
    assert.equal(new Set(featured.map(photoIndex)).size, featured.length);
    for (const item of featured) {
      assert.ok(item.place.is_open && item.place.city === city);
      assert.ok(photoIndex(item) >= 0 && photoIndex(item) < 8);
      assert.equal(item.price, catalogue.byDishId.get(item.id)?.price);
      assert.ok(item.eta_minutes >= item.prep_minutes);
    }
  }
  assert.deepEqual(featuredMeals([]), []);
});
