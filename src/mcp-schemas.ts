import { z } from "zod";
import { allergen, cities, diet, dish, restaurant } from "./catalogue.js";
import { stages } from "./order-types.js";

const amount = z.int().nonnegative();
const spice = z.int().min(0).max(5);
const quantity = z.int().min(1).max(99);
const city = z.enum(cities);
const filters = {
  q: z.string().trim().min(1).max(100).optional().describe("Part of a dish or restaurant name"),
  diet: diet.optional().describe("An additional restriction. Saved dietary rules always apply."),
  allergens: z.array(allergen).max(7).optional().describe("Additional exclusions, combined with saved allergies"),
  max_price: amount.optional().describe("Inclusive rupees per portion"),
  min_spice: spice.optional(), max_spice: spice.optional(),
  max_eta: amount.optional().describe("Maximum preparation plus travel time in minutes"),
};

export const searchInput = z.strictObject({
  ...filters, city: city.optional().describe("Defaults to the delivery city and must match it"),
  cuisine: z.string().trim().min(1).max(60).optional(), min_rating: z.number().min(0).max(5).optional(),
  limit: z.int().min(1).max(10).default(5), offset: amount.default(0),
});
export const menuInput = z.strictObject({ restaurant_id: restaurant.shape.id, ...filters });
const menu = z.strictObject({
  restaurant: restaurant.omit({ lat: true, lng: true }),
  location_source: z.enum(["coordinates", "city_estimate"]), travel_minutes: amount,
  dishes: z.array(dish.extend({ eta_minutes: amount })),
});
export const searchOutput = z.strictObject({
  restaurants: z.array(menu.extend({ matching_dishes: amount })), next_offset: amount.nullable(),
});
export const menuOutput = menu;

export const editInput = z.strictObject({
  action: z.enum(["add", "set", "swap", "remove", "clear"]).default("add"),
  dish_id: dish.shape.id.optional().describe("Required except for clear. For swap, the existing dish."),
  quantity: quantity.optional().describe("Add defaults to one. Set requires the new total quantity."),
  replacement_id: dish.shape.id.optional().describe("Required only for swap. Keeps the existing quantity."),
});
export const emptyInput = z.strictObject({});
export const placeInput = z.strictObject({
  confirmation_id: z.uuid().describe("Latest single-use review ID. Wait for explicit user approval first."),
  accept_over_budget: z.boolean().default(false).describe("True only after explicit approval of the budget overrun"),
});
export const orderInput = z.strictObject({ order_id: z.uuid() });

const cart = z.strictObject({
  items: z.array(z.strictObject({
    dish_id: dish.shape.id, name: z.string(), quantity, price: amount, subtotal: amount,
    restaurant_id: restaurant.shape.id, restaurant: z.string(), prep_minutes: amount,
  })),
  count: amount, total: amount, eta_minutes: amount.nullable(),
  over_budget: z.boolean(), needs_extra_confirmation: z.boolean(),
});
export const cartOutput = z.strictObject({ cart, budget: amount });
export const previewOutput = cartOutput.extend({
  delivery: z.strictObject({ address: z.string(), city }),
  confirmation_id: z.uuid(), stage: z.enum(["review", "second"]),
  expires_at: amount.describe("Unix milliseconds"),
});
export const orderOutput = cartOutput.extend({
  order_id: z.uuid(), status: z.enum([...stages.map(s => s.status), "CANCELLED"]),
  placed_at: amount, cancelled_at: amount.nullable(), can_cancel: z.boolean(),
  next_update_at: amount.nullable(),
});
export const placeOutput = z.strictObject({
  kind: z.enum(["placed", "second"]).describe("second means there is no order yet. Show preview and ask again."),
  order: orderOutput.nullable(), preview: previewOutput.nullable(),
});
