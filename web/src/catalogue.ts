import type { City, Dish, Restaurant } from "../../src/catalogue.js";

type MenuResult = { restaurant: Restaurant; dishes: (Dish & { eta_minutes: number })[] };
export type Meal = MenuResult["dishes"][number] & { place: Restaurant };

export const cities: City[] = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
export const allergenNames = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"] as const;

// One full-size photo plus seven cells from the menu photo sheet.
export const photos = [
  "Kadai Paneer", "Paneer Biryani", "Mysore Masala Dosa", "Veg Hakka Noodles",
  "Paneer Tikka Salad", "Gulab Jamun", "Idli Sambar", "Bhel Puri",
];
export const dishName = (meal: Meal) => meal.name.split(" (")[0]!;
export const photoIndex = (meal: Meal) => photos.indexOf(dishName(meal));

export async function fetchMeals(city: City, signal: AbortSignal): Promise<Meal[]> {
  const response = await fetch(`/api/restaurants?city=${encodeURIComponent(city)}`, { signal });
  if (!response.ok) throw new Error("Menu unavailable");
  const { restaurants }: { restaurants: MenuResult[] } = await response.json();
  return restaurants.flatMap(({ restaurant, dishes }) =>
    dishes.map(dish => ({ ...dish, place: restaurant })));
}

// A city may have several variants of each dish. Feature one well-rated offer per photo.
export function featuredMeals(meals: Meal[]) {
  return photos.flatMap(name => {
    const matches = meals.filter(meal => dishName(meal) === name);
    return matches.sort((a, b) =>
      Number(b.name === name) - Number(a.name === name) ||
      b.rating - a.rating || a.eta_minutes - b.eta_minutes).slice(0, 1);
  });
}
