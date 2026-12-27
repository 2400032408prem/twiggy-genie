import test from "node:test";
import assert from "node:assert/strict";
import { allergen, cities, loadCatalogue } from "../src/catalogue.js";
import { searchRestaurants } from "../src/search.js";
import { allergenNames, cities as selectableCities, dishName, dishPhotos, featuredMeal, menuCategories } from "../web/src/catalogue.js";

test("the menu offers every supported city and allergen", () => {
  assert.deepEqual(new Set(selectableCities), new Set(cities));
  assert.deepEqual(new Set(allergenNames), new Set(allergen.options));
});

test("category illustrations and the hero only link to eligible meals in the selected city", () => {
  const catalogue = loadCatalogue();
  for (const city of cities) {
    const results = searchRestaurants(catalogue, { city, diet: "nonveg", allergens: [] });
    const meals = results.flatMap(({ restaurant, dishes }) => dishes.map(d => ({ ...d, place: restaurant })));
    const featured = featuredMeal(meals);
    const categories = menuCategories(meals);
    assert.ok(categories.length > 0);
    for (const category of categories) assert.ok(meals.some(category.matches));
    assert.deepEqual(menuCategories([]), []);
    if (city === "Bengaluru") assert.ok(!categories.some(category => category.name === "Biryani"));
    assert.equal(new Set(categories.map(c => c.image)).size, categories.length);
    assert.ok(categories.every(c => c.image >= 1 && c.image <= 12));
    assert.equal(!!featured, meals.some(m => dishName(m) === "Paneer Butter Masala"));
    if (featured) {
      assert.ok(featured.place.is_open && featured.place.city === city);
      assert.equal(dishName(featured), "Paneer Butter Masala");
      assert.equal(featured.price, catalogue.byDishId.get(featured.id)?.price);
    }
  }
  assert.equal(featuredMeal([]), undefined);
});

test("every base dish in the catalogue maps to a dedicated menu photograph", () => {
  const names = Array.from(loadCatalogue().byDishId.values(), dish => dish.name.split(" (")[0]);
  assert.deepEqual(new Set(dishPhotos), new Set(names));
  assert.equal(dishPhotos.length, new Set(dishPhotos).size);
});
