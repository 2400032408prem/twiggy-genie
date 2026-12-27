import type { City, Dish, Restaurant } from "../../src/catalogue.js";
import { request } from "./api.js";

type MenuResult = { restaurant: Restaurant; dishes: (Dish & { eta_minutes: number })[] };
export type Meal = MenuResult["dishes"][number] & { place: Restaurant };

export const cities: City[] = ["Bengaluru", "Chennai", "Delhi", "Hyderabad", "Mumbai", "Pune"];
export const allergenNames = ["dairy", "egg", "gluten", "peanut", "shellfish", "soy", "tree_nut"] as const;

export const dishName = (meal: Meal) => meal.name.split(" (")[0]!;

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

const groups: { name: string; image: number; matches: (meal: Meal) => boolean }[] = [
  { name: "Biryani", image: 1, matches: m => m.place.cuisine === "Biryani" },
  { name: "South Indian", image: 2, matches: m => m.place.cuisine === "South Indian" },
  { name: "North Indian", image: 3, matches: m => m.place.cuisine === "North Indian" },
  { name: "Chinese", image: 4, matches: m => m.place.cuisine === "Chinese" },
  { name: "Street Food", image: 5, matches: m => m.place.cuisine === "Street Food" },
  { name: "Healthy", image: 6, matches: m => m.place.cuisine === "Healthy" },
  { name: "Breakfast", image: 7, matches: m => /Idli|Dosa|Upma|Vada|Paratha/.test(m.name) },
  { name: "Seafood", image: 8, matches: m => m.place.cuisine === "Seafood" },
  { name: "Desserts", image: 9, matches: m => m.place.cuisine === "Desserts" },
  { name: "Rice", image: 10, matches: m => m.name.includes("Rice") },
  { name: "Paneer", image: 11, matches: m => m.name.includes("Paneer") },
  { name: "Chicken", image: 12, matches: m => m.name.includes("Chicken") },
];

export function menuCategories(meals: Meal[]) {
  return groups.filter(group => meals.some(group.matches)).slice(0, 8);
}

// The spotlight must always open the exact eligible item whose price is shown.
export function featuredMeal(meals: Meal[]) {
  return meals.filter(m => dishName(m) === "Paneer Butter Masala").sort((a, b) =>
    Number(b.name === dishName(b)) - Number(a.name === dishName(a)) ||
    b.rating - a.rating || a.eta_minutes - b.eta_minutes)[0];
}
