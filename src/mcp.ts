import { createMcpHandler, McpServer, type CallToolResult } from "@modelcontextprotocol/server";
import { hostHeaderValidation, originValidation, toNodeHandler } from "@modelcontextprotocol/node";
import type { RequestHandler } from "express";
import type { z } from "zod";
import type { Accounts } from "./accounts.js";
import { CommerceError, type Cart, type CartAction, type Profile } from "./cart.js";
import type { Catalogue, Diet } from "./catalogue.js";
import type { Account } from "./database.js";
import type { Orders } from "./orders.js";
import type { Preview, TrackedOrder } from "./order-types.js";
import { getMenu, searchRestaurants } from "./search.js";
import * as schema from "./mcp-schemas.js";

type Services = { catalogue: Catalogue; accounts: Accounts; orders: Orders };
type SearchArgs = z.infer<typeof schema.searchInput>;
type MenuArgs = z.infer<typeof schema.menuInput>;
const invalid = (message: string) => new CommerceError("INVALID_INPUT", message, 400);

// These diets form nested sets, from the narrowest to the broadest allowed menu.
const diets: Diet[] = ["jain", "veg", "eggetarian", "nonveg"];
function filters(profile: Profile, input: SearchArgs | MenuArgs) {
  if (input.min_spice !== undefined && input.max_spice !== undefined && input.min_spice > input.max_spice) {
    throw invalid("Minimum spice cannot exceed maximum spice.");
  }
  const requested = input.diet ?? profile.diet;
  return {
    diet: diets.indexOf(requested) < diets.indexOf(profile.diet) ? requested : profile.diet,
    allergens: [...new Set([...profile.allergens, ...input.allergens ?? []])],
    location: profile.location, q: input.q, maxPrice: input.max_price,
    minSpice: input.min_spice, maxSpice: input.max_spice, maxEta: input.max_eta,
  };
}

function cartAction({ action, dish_id, quantity, replacement_id }: z.infer<typeof schema.editInput>): CartAction {
  if (replacement_id && action !== "swap") throw invalid("Only a swap takes a replacement_id.");
  if (quantity !== undefined && action !== "add" && action !== "set") throw invalid("Only add and set take quantity.");
  if (action === "clear") {
    if (dish_id) throw invalid("Clear takes no dish_id. Use remove for one dish.");
    return { type: action };
  }
  if (!dish_id) throw invalid("Choose a dish_id from the menu.");
  switch (action) {
    case "add": return { type: action, dishId: dish_id, quantity: quantity ?? 1 };
    case "set":
      if (!quantity) throw invalid("Set requires a quantity.");
      return { type: action, dishId: dish_id, quantity };
    case "remove": return { type: action, dishId: dish_id };
    case "swap":
      if (!replacement_id) throw invalid("Choose a replacement_id from the same menu.");
      return { type: action, dishId: dish_id, replacementId: replacement_id };
  }
}

// Construct public results explicitly. Account records, tokens and coordinates stay on the server.
function cartView(cart: Cart, budget: number) {
  return { budget, cart: {
    items: cart.items.map(i => ({
      dish_id: i.dishId, name: i.name, quantity: i.quantity, price: i.price, subtotal: i.subtotal,
      restaurant_id: i.restaurantId, restaurant: i.restaurant, prep_minutes: i.prepMinutes,
    })),
    count: cart.count, total: cart.total, eta_minutes: cart.etaMinutes,
    over_budget: cart.overBudget, needs_extra_confirmation: cart.needsExtraConfirmation,
  } };
}
function previewView(p: Preview) {
  return { ...cartView(p.cart, p.budget), delivery: { address: p.delivery.address, city: p.delivery.city },
    confirmation_id: p.confirmationId, expires_at: p.expiresAt, stage: p.stage };
}
function orderView(o: TrackedOrder) {
  return { ...cartView(o.cart, o.budget), order_id: o.id, status: o.status,
    placed_at: o.placedAt, cancelled_at: o.cancelledAt ?? null, can_cancel: o.canCancel, next_update_at: o.nextUpdateAt };
}

// Older clients read the text block. Modern clients can validate structuredContent directly.
async function result(work: () => object | Promise<object>): Promise<CallToolResult> {
  try {
    const data = await work();
    return { content: [{ type: "text", text: JSON.stringify(data) }], structuredContent: { ...data } };
  } catch (error) {
    const failure = error instanceof CommerceError
      ? { code: error.code, message: error.message }
      : { code: "UNAVAILABLE", message: "Could not verify the result. Check the current state before retrying." };
    return { isError: true, content: [{ type: "text", text: JSON.stringify(failure) }] };
  }
}

export function serverFor({ catalogue, accounts, orders }: Services, user: Account) {
  const server = new McpServer({ name: "twiggy-genie", version: "1.0.0" }, {
    instructions: "Simulated food orders only. Preserve allergies and diet. Clarify ambiguous requests. Show the complete review and wait for explicit approval before each placement attempt. Never silently exceed a budget.",
  });
  const { profile } = user;
  const read = { readOnlyHint: true, openWorldHint: false };
  const write = { readOnlyHint: false, openWorldHint: false, idempotentHint: false };
  server.registerTool("search_restaurants", {
    description: "Find open restaurants in the delivery city. Returns the fastest three matching dishes per restaurant. Use next_offset to page and get_menu for all matches.",
    inputSchema: schema.searchInput, outputSchema: schema.searchOutput, annotations: read,
  }, input => result(() => {
    if (input.city && input.city !== profile.city) throw new CommerceError("WRONG_CITY", "Use the saved delivery city.");
    const matches = searchRestaurants(catalogue, { ...filters(profile, input),
      city: profile.city, cuisine: input.cuisine, minRating: input.min_rating });
    const end = input.offset + input.limit;
    const restaurants = matches.slice(input.offset, end).map(menu => ({
      ...menu, matching_dishes: menu.dishes.length, dishes: menu.dishes.slice(0, 3),
    }));
    return schema.searchOutput.parse({ restaurants, next_offset: end < matches.length ? end : null });
  }));
  server.registerTool("get_menu", {
    description: "List eligible dishes, prices, allergens, heat and ETA for a restaurant. Closed menus are browse-only.",
    inputSchema: schema.menuInput, outputSchema: schema.menuOutput, annotations: read,
  }, input => result(() => {
    const menu = getMenu(catalogue, input.restaurant_id, filters(profile, input));
    if (!menu || menu.restaurant.city !== profile.city) throw new CommerceError("NOT_FOUND", "No such restaurant in your city.", 404);
    return schema.menuOutput.parse(menu);
  }));
  server.registerTool("add_to_cart", {
    description: "Edit the signed-in user's single-restaurant cart. Add increments quantity, set replaces it, swap keeps it, remove drops one line, clear empties the cart. Edits invalidate the current review.",
    inputSchema: schema.editInput, outputSchema: schema.cartOutput, annotations: write,
  }, input => result(async () => cartView((await accounts.editCart(user, cartAction(input))).cart, profile.budget)));
  server.registerTool("view_cart", {
    description: "Read the current cart, total, budget warnings and ETA.",
    inputSchema: schema.emptyInput, outputSchema: schema.cartOutput, annotations: read,
  }, () => result(() => cartView(accounts.view(user).cart, profile.budget)));
  server.registerTool("preview_order", {
    description: "Replace any previous review. Show items, total, delivery, ETA and overrun. Wait for an explicit yes before using the single-use confirmation_id.",
    inputSchema: schema.emptyInput, outputSchema: schema.previewOutput, annotations: write,
  }, () => result(async () => previewView(await orders.preview(user))));
  server.registerTool("place_order", {
    description: "Place a simulation only after approval. For totals above ₹2,000, kind=second means ask again and use the new preview.confirmation_id. Never automate that second approval.",
    inputSchema: schema.placeInput, outputSchema: schema.placeOutput, annotations: write,
  }, input => result(async () => {
    const placed = await orders.place(user, input.confirmation_id, input.accept_over_budget);
    return placed.kind === "second"
      ? { kind: placed.kind, preview: previewView(placed.preview), order: null }
      : { kind: placed.kind, order: orderView(placed.order), preview: null };
  }));
  server.registerTool("track_order", {
    description: "Read your simulated order's status and cancellation window.",
    inputSchema: schema.orderInput, outputSchema: schema.orderOutput, annotations: read,
  }, input => result(async () => orderView(await orders.track(user, input.order_id))));
  server.registerTool("cancel_order", {
    description: "Cancel your simulated order on request before preparation starts. Repeating a cancellation is safe.",
    inputSchema: schema.orderInput, outputSchema: schema.orderOutput, annotations: { ...write, destructiveHint: true, idempotentHint: true },
  }, input => result(async () => orderView(await orders.cancel(user, input.order_id))));
  return server;
}

export function mcpEndpoint(services: Services): RequestHandler {
  const hosts = ["localhost", "127.0.0.1", "[::1]"];
  if (process.env.RENDER_EXTERNAL_HOSTNAME) hosts.push(process.env.RENDER_EXTERNAL_HOSTNAME);
  if (process.env.VERCEL === "1") {
    for (const name of [process.env.VERCEL_URL, process.env.VERCEL_PROJECT_PRODUCTION_URL, process.env.VERCEL_BRANCH_URL]) {
      if (name) hosts.push(name);
    }
  }
  const validHost = hostHeaderValidation(hosts);
  const validOrigin = originValidation(hosts);
  return async (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!validHost(req, res) || !validOrigin(req, res)) return;
    const token = /^Bearer ([^\s]+)$/i.exec(req.get("authorization") ?? "")?.[1];
    if (!token) {
      res.set("WWW-Authenticate", 'Bearer realm="twiggy-genie"').status(401).json({ error: "Bearer token required." });
      return;
    }
    const user = await services.accounts.authenticate(token).catch(error => {
      if (error instanceof CommerceError && error.status === 401) res.set("WWW-Authenticate", 'Bearer error="invalid_token"');
      throw error;
    });
    // Bind this request alone to the verified account. The SDK handles modern and 2025 clients.
    const handler = createMcpHandler(() => serverFor(services, user), { legacy: "stateless" });
    try {
      await toNodeHandler(handler, { maxRequestBodySize: 16 * 1024 })(req, res, req.body);
    } finally {
      await handler.close();
    }
  };
}
