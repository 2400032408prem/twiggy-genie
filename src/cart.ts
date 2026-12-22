import { z } from "zod";
import { allergen, cities, diet, type Catalogue } from "./catalogue.js";
import { cityCentre, fitsProfile, travelMinutes } from "./search.js";

export const evalProfile = z.strictObject({
  diet,
  allergens: z.array(allergen).max(allergen.options.length).transform(list => [...new Set(list)]),
  city: z.enum(cities),
  budget: z.int().min(1).max(1_000_000).default(500),
});
export const profileSchema = evalProfile.extend({
  address: z.string().trim().min(3).max(250),
  location: z.strictObject({
    lat: z.number().min(-90).max(90),
    lng: z.number().min(-180).max(180),
  }).optional(),
});
export type Profile = z.infer<typeof profileSchema>;
export type Line = { dishId: string; quantity: number };
export type CartAction =
  | { type: "add" | "set"; dishId: string; quantity: number }
  | { type: "remove"; dishId: string }
  | { type: "swap"; dishId: string; replacementId: string }
  | { type: "clear" };

export class CommerceError extends Error {
  constructor(readonly code: string, message: string, readonly status = 422) {
    super(message);
  }
}

// Look up real catalogue records for every operation, including direct ID requests.
export function describeCart(catalogue: Catalogue, profile: Profile, lines: Line[]) {
  const items = lines.map(({ dishId, quantity }) => {
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      throw new CommerceError("INVALID_QUANTITY", "Choose a quantity from 1 to 99.");
    }
    const dish = catalogue.byDishId.get(dishId);
    if (!dish) throw new CommerceError("DISH_NOT_FOUND", "Dish not found.", 404);
    const place = catalogue.restaurants.find(r => r.id === dish.restaurant_id);
    if (!place?.is_open) throw new CommerceError("CLOSED", "This restaurant is closed.");
    if (place.city !== profile.city) throw new CommerceError("WRONG_CITY", "This dish is outside your delivery city.");
    if (!fitsProfile(dish, profile)) {
      const conflict = dish.allergens.find(a => profile.allergens.includes(a));
      if (conflict) throw new CommerceError("ALLERGEN", `${dish.name} contains ${conflict.replace("_", " ")}.`);
      throw new CommerceError("DIET", `${dish.name} does not match your diet.`);
    }
    return { dishId, name: dish.name, quantity, price: dish.price, subtotal: dish.price * quantity,
      restaurantId: place.id, restaurant: place.name, prepMinutes: dish.prep_minutes };
  });
  const first = items[0];
  if (items.some(i => i.restaurantId !== first?.restaurantId)) {
    throw new CommerceError("MIXED_RESTAURANTS", "Choose one restaurant per bag.");
  }
  const place = catalogue.restaurants.find(r => r.id === first?.restaurantId);
  const total = items.reduce((sum, i) => sum + i.subtotal, 0);
  const etaMinutes = place
    ? Math.max(...items.map(i => i.prepMinutes)) + travelMinutes(place, profile.location ?? cityCentre(catalogue, profile.city))
    : null;
  return { items, total, etaMinutes, count: items.reduce((sum, i) => sum + i.quantity, 0),
    overBudget: total > profile.budget, needsExtraConfirmation: total > 2000 };
}

export type Cart = ReturnType<typeof describeCart>;

// A swap is one proposal. Validate the complete result before writing anything.
export function changeCart(lines: Line[], action: CartAction): Line[] {
  const quantities = new Map(lines.map(line => [line.dishId, line.quantity]));
  if (action.type === "clear") return [];
  const old = quantities.get(action.dishId);
  if (action.type !== "add" && old === undefined) {
    throw new CommerceError("NOT_IN_CART", "That dish is no longer in your bag.", 404);
  }
  switch (action.type) {
    case "add": quantities.set(action.dishId, (old ?? 0) + action.quantity); break;
    case "set": quantities.set(action.dishId, action.quantity); break;
    case "remove": quantities.delete(action.dishId); break;
    case "swap":
      if (action.dishId === action.replacementId) throw new CommerceError("SAME_DISH", "Choose a different dish.");
      quantities.delete(action.dishId);
      quantities.set(action.replacementId, (quantities.get(action.replacementId) ?? 0) + old!);
      break;
  }
  return Array.from(quantities, ([dishId, quantity]) => ({ dishId, quantity }));
}
