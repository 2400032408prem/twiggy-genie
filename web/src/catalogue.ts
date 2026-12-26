import type { City, Dish, Restaurant } from "../../src/catalogue.js";
import { request } from "./api.js";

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

export async function fetchMeals(city: City, signal: AbortSignal, signedIn = false): Promise<Meal[]> {
  const path = signedIn ? "/profile/menu" : `/restaurants?city=${encodeURIComponent(city)}`;
  async function publicMenu() {
    const response = await fetch(`/menus/${encodeURIComponent(city)}.json`, { signal });
    if (!response.ok) throw new Error("Public menu unavailable");
    return await response.json() as { restaurants: MenuResult[] };
  }
  const live = () => request<{ restaurants: MenuResult[] }>(path, { signal });
  const { restaurants } = await (signedIn ? live() : publicMenu().catch(error => {
    if (signal.aborted) throw error;
    return live();
  }));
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

// Four rows per sheet, ordered from left to right. Variants share the base dish photo.
export const dishPhotos = [
  "Masala Dosa", "Kadai Paneer", "Veg Hakka Noodles", "Pav Bhaji",
  "Gulab Jamun", "Idli Sambar", "Pani Puri", "Dal Makhani",
  "Butter Chicken", "Chocolate Brownie", "Chilli Paneer", "Medu Vada",
  "Bhel Puri", "Mysore Masala Dosa", "Chole Bhature", "Hyderabadi Chicken Biryani",
  "Chettinad Chicken", "Rava Upma", "Lemon Rice", "Veg Manchurian",
  "Kung Pao Chicken", "Schezwan Fried Rice", "Egg Fried Rice", "Paneer Biryani",
  "Egg Biryani", "Veg Dum Biryani", "Mutton Biryani", "Vada Pav",
  "Dabeli", "Chicken Kathi Roll", "Sprouts Chaat", "Paneer Tikka Salad",
  "Millet Khichdi", "Grilled Chicken Bowl", "Quinoa Salad", "Rasmalai",
  "Fruit Custard", "Peanut Chikki", "Jeera Rice", "Aloo Paratha",
  "Rogan Josh", "Paneer Butter Masala", "Veg Thali", "Fish Fry",
  "Crab Masala", "Prawn Curry",
];

const groups: { name: string; image: number | string; matches: (meal: Meal) => boolean }[] = [
  { name: "Biryani", image: 1, matches: m => m.place.cuisine === "Biryani" },
  { name: "South Indian", image: 2, matches: m => m.place.cuisine === "South Indian" },
  { name: "North Indian", image: 0, matches: m => m.place.cuisine === "North Indian" },
  { name: "Chinese", image: 3, matches: m => m.place.cuisine === "Chinese" },
  { name: "Street Food", image: 7, matches: m => m.place.cuisine === "Street Food" },
  { name: "Healthy", image: 4, matches: m => m.place.cuisine === "Healthy" },
  { name: "Breakfast", image: 6, matches: m => /Idli|Dosa|Upma|Vada|Paratha/.test(m.name) },
  { name: "Seafood", image: "Prawn Curry", matches: m => m.place.cuisine === "Seafood" },
  { name: "Desserts", image: 5, matches: m => m.place.cuisine === "Desserts" },
  { name: "Rice", image: "Lemon Rice", matches: m => m.name.includes("Rice") },
  { name: "Paneer", image: "Chilli Paneer", matches: m => m.name.includes("Paneer") },
  { name: "Chicken", image: "Butter Chicken", matches: m => m.name.includes("Chicken") },
];

export function menuCategories(meals: Meal[]) {
  return groups.filter(group => meals.some(group.matches)).slice(0, 8);
}
