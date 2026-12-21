import { loadCatalogue } from "../src/catalogue.js";
import { searchRestaurants, type Search } from "../src/search.js";

const maxEta = Number(process.argv[2] ?? 30);
if (!Number.isSafeInteger(maxEta) || maxEta < 0) {
  throw new Error("Give a whole number of minutes, for example npm run demo -- 20");
}

// A manual translation of sample request 1. Genie will do this in the chat.
const request: Search = {
  city: "Bengaluru",
  diet: "veg",
  allergens: ["peanut"],
  minSpice: 4,
  maxPrice: 299,
  maxEta,
};

const menus = searchRestaurants(loadCatalogue(), request);
console.log(`Spicy vegetarian food under Rs 300 in Bengaluru, no peanuts, within ${maxEta} min.`);
console.log("Using estimated city coordinates. Searching only, no order is placed.");
const choices = menus.flatMap(menu => menu.dishes.map(dish => ({
  id: dish.id,
  dish: dish.name,
  restaurant: menu.restaurant.name,
  rupees: dish.price,
  prep: dish.prep_minutes,
  travel: menu.travel_minutes,
  eta: dish.eta_minutes,
})));
if (choices.length) console.table(choices);
else console.log("No dish meets every requirement. Would a longer delivery time work?");
