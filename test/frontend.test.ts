import test from "node:test";
import assert from "node:assert/strict";
import { allergen, cities, loadCatalogue } from "../src/catalogue.js";
import { searchRestaurants } from "../src/search.js";
import { allergenNames, cities as selectableCities, dishPhotos, featuredMeals, menuCategories, photoIndex } from "../web/src/catalogue.js";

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
    const categories = menuCategories(meals);
    assert.ok(categories.length > 0);
    for (const category of categories) assert.ok(meals.some(category.matches));
    assert.deepEqual(menuCategories([]), []);
    if (city === "Bengaluru") assert.ok(!categories.some(category => category.name === "Biryani"));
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

test("every base dish in the catalogue maps to a dedicated menu photograph", () => {
  const names = Array.from(loadCatalogue().byDishId.values(), dish => dish.name.split(" (")[0]);
  assert.deepEqual(new Set(dishPhotos), new Set(names));
  assert.equal(dishPhotos.length, new Set(dishPhotos).size);
});
