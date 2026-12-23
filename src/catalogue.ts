import { readFileSync } from "node:fs";
import { z } from "zod";

export const cities = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"] as const;
export const allergen = z.enum(["peanut", "tree_nut", "gluten", "dairy", "egg", "soy", "shellfish"]);
export const diet = z.enum(["veg", "jain", "eggetarian", "nonveg"]);
const rating = z.number().min(0).max(5);

// z.object keeps only the listed fields. Raw descriptions can contain instructions.
export const restaurant = z.object({
  id: z.string().regex(/^R\d{3}$/),
  name: z.string().min(1),
  city: z.enum(cities),
  cuisine: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  rating,
  is_open: z.boolean(),
});

export const dish = z.object({
  id: z.string().regex(/^D\d{4}$/),
  restaurant_id: restaurant.shape.id,
  name: z.string().min(1),
  veg_type: z.enum(["veg", "egg", "nonveg"]),
  jain_friendly: z.boolean(),
  // The v1 file contains 430 dishes with zero heat.
  spice_level: z.int().min(0).max(5),
  allergens: z.array(allergen),
  price: z.int().positive(),
  prep_minutes: z.int().nonnegative(),
  rating,
});

export type City = (typeof cities)[number];
export type Restaurant = z.infer<typeof restaurant>;
export type Dish = z.infer<typeof dish>;
export type Diet = z.infer<typeof diet>;
export type Allergen = z.infer<typeof allergen>;

export function createCatalogue(rawRestaurants: unknown, rawDishes: unknown) {
  const restaurants = z.array(restaurant).nonempty().parse(rawRestaurants);
  const dishes = z.array(dish).nonempty().parse(rawDishes);
  const menus = new Map<string, Dish[]>();
  for (const place of restaurants) {
    if (menus.has(place.id)) throw new Error(`Duplicate restaurant ${place.id}`);
    menus.set(place.id, []);
  }
  const byDishId = new Map<string, Dish>();
  for (const item of dishes) {
    const menu = menus.get(item.restaurant_id);
    if (!menu) throw new Error(`Unknown restaurant for ${item.id}`);
    if (byDishId.has(item.id)) throw new Error(`Duplicate dish ${item.id}`);
    menu.push(item);
    byDishId.set(item.id, item);
  }
  return { restaurants, menus, byDishId };
}

export type Catalogue = ReturnType<typeof createCatalogue>;

export function loadCatalogue(): Catalogue {
  const read = (name: string): unknown =>
    JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
  return createCatalogue(read("restaurants"), read("dishes"));
}
