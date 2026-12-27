import { randomUUID } from "node:crypto";
import type { z } from "zod";
import type { Account } from "./database.js";
import type { Allergen, Catalogue, Diet } from "./catalogue.js";
import type { Emit, OrderCard, RequestedBudget, Suggestion } from "./chat-types.js";
import type { cartOutput, previewOutput, menuOutput } from "./mcp-schemas.js";
import { interpret, normalizeRequest, type Intent } from "./genie-intent.js";
import type { ChatTools } from "./chat-tools.js";
import type { TrackedOrder } from "./order-types.js";
import { fitsProfile } from "./search.js";

type Review = z.infer<typeof previewOutput>;
type Bag = z.infer<typeof cartOutput>["cart"];
type Menu = z.infer<typeof menuOutput>;
export type Conversation = {
  touched: number; choices: Suggestion[]; pending?: { id: string; review: Review };
  orderId?: string; allergens: Allergen[]; diet?: Diet; previous?: Intent;
  choiceBudget?: RequestedBudget; orderBudget?: RequestedBudget;
};
export type Turn = { message: string; ticket?: string };
const yes = /^(?:yes(?: please| confirm| place (?:it|the order)| go ahead)?|confirm(?: order)?|go ahead|haan|hanji)$/i;
const rank: Diet[] = ["jain", "veg", "eggetarian", "nonveg"];
const labels: Record<string, string> = { PLACED: "placed", ACCEPTED: "accepted", PREPARING: "being prepared", OUT_FOR_DELIVERY: "out for delivery", DELIVERED: "delivered", CANCELLED: "cancelled" };

function offer(menu: Menu, dish: Menu["dishes"][number], quantity: number): Suggestion {
  return { id: dish.id, name: dish.name, restaurant: menu.restaurant.name, kitchen: menu.restaurant.id,
    minutes: dish.eta_minutes, price: dish.price, spice: dish.spice_level, quantity, allergens: dish.allergens };
}

function conflict(text: string, allergies: Allergen[], diet: Diet) {
  const ingredients: Partial<Record<Allergen, RegExp>> = {
    shellfish: /\b(prawn|shrimp|crab|shellfish)s?\b/, egg: /\beggs?\b/, peanut: /\b(peanut|groundnut)s?\b/,
    dairy: /\b(milk|paneer|cheese|butter|dairy)\b/, tree_nut: /\b(cashew|almond|walnut)s?\b/,
    soy: /\b(soy|soya|tofu)\b/, gluten: /\b(wheat|gluten)\b/,
  };
  const wanted = text.replace(/\b(?:avoid|without|no|allergic to|exclude)\s+(?:any\s+)?(?:tree )?\w+\b/g, "")
    .replace(/\b\w+[ -]free\b/g, "");
  const found = allergies.find(a => ingredients[a]?.test(wanted));
  if (found) return "That request conflicts with your " + found.replace("_", " ") + " exclusion. Would you like a different dish?";
  if ((diet !== "nonveg" && /\b(chicken|fish|prawns?|seafood|mutton|crab|meat)\b/.test(wanted)) ||
      (["jain", "veg"].includes(diet) && /\beggs?\b/.test(wanted))) {
    return "That dish doesn’t fit your diet. Would you like a vegetarian alternative?";
  }
}

export async function respond(turn: Turn, state: Conversation, user: Account, catalogue: Catalogue,
  tools: ChatTools, emit: Emit, signal: AbortSignal, history: () => Promise<TrackedOrder[]>, parse = interpret) {
  const text = normalizeRequest(turn.message).trim().replace(/[.!?]+$/, "").trim();
  const say = (value: string) => emit({ type: "text", text: value });
  const pending = state.pending;
  const choices = state.choices;
  const choiceBudget = state.choiceBudget;
  state.choices = [];
  state.choiceBudget = undefined;
  state.pending = undefined;
  // A restriction mentioned in chat can be stricter than the saved profile.
  // Recheck the entire bag, including items added before that message.
  const allowed = (id: string) => {
    const dish = catalogue.byDishId.get(id);
    return dish && fitsProfile(dish, user.profile) && fitsProfile(dish, {
      diet: state.diet ?? user.profile.diet, allergens: state.allergens,
    });
  };
  const blockedBag = () => say("An item in your bag conflicts with your dietary restrictions. Please remove it or clear the bag before checkout.");
  const showReview = (p: Review) => {
    if (p.cart.items.some(item => !allowed(item.dish_id))) return blockedBag();
    const ticket = randomUUID();
    state.pending = { id: ticket, review: p };
    state.choices = [];
    const { confirmation_id: _private, ...safe } = p;
    const difference = p.cart.total - p.budget;
    // The chat limit is specific to this bag. Only the saved budget controls MCP approval.
    const limit = state.orderBudget;
    let requestedExcess = "";
    if (limit && limit.amount !== p.budget && p.cart.total > limit.amount) {
      requestedExcess = " That’s ₹" + (p.cart.total - limit.amount) + " above your ₹" + limit.amount + " request.";
    } else if (limit?.exclusive && p.cart.total === limit.amount) {
      requestedExcess = " You asked to stay under ₹" + limit.amount + ".";
    }
    const excess = difference > 0 ? " You’re ₹" + difference + " above your saved ₹" + p.budget + " budget." : "";
    const warning = p.stage === "second" ? "You approved the total once. I need a second yes to place it."
      : p.cart.needs_extra_confirmation ? "This total needs two separate approvals." : "Shall I place this simulated order?";
    say("Your total is ₹" + p.cart.total + "." + requestedExcess + excess + " " + warning);
    emit({ type: "review", review: { ...safe, ticket, requested_budget: limit } });
  };
  const review = async (ids = user.cart.map(line => line.dishId)) => {
    if (ids.some(id => !allowed(id))) return blockedBag();
    showReview(await tools.call("preview_order"));
  };
  const showOrder = (order: OrderCard) => {
    state.orderId = order.order_id;
    emit({ type: "order", order });
    say("Your simulated order is " + labels[order.status] + ".");
  };
  const showBag = (bag: Bag) => say(bag.count
    ? bag.items.map(i => i.quantity + " × " + i.name).join(", ") + " · ₹" + bag.total + ". "
    : "Your bag is empty. What would you like to try?");
  const edit = async (args: Record<string, unknown>, requestedBudget?: RequestedBudget) => {
    const target = args.replacement_id ?? args.dish_id;
    if (args.action !== "remove" && typeof target === "string" && !allowed(target)) return blockedBag();
    const { cart } = await tools.call("add_to_cart", args);
    if (!cart.count) state.orderBudget = undefined;
    else if (requestedBudget !== undefined || !user.cart.length) state.orderBudget = requestedBudget;
    state.choices = [];
    if (!cart.count) return say("Your bag is empty.");
    showBag(cart);
    await review(cart.items.map(item => item.dish_id));
  };

  if (yes.test(text)) {
    // A yes to the single-dish suggestion adds it for review. It cannot also approve checkout.
    if (!turn.ticket && !pending && choices.length === 1) {
      const pick = choices[0]!;
      return edit({ dish_id: pick.id, quantity: pick.quantity }, choiceBudget);
    }
    if (!pending || !turn.ticket || turn.ticket !== pending.id) return say("Please review your bag first. I need a fresh confirmation.");
    if (pending.review.expires_at <= Date.now()) return say("That review expired. Ask me to review your bag again.");
    const result = await tools.call("place_order", { confirmation_id: pending.review.confirmation_id,
      accept_over_budget: pending.review.cart.over_budget });
    if (result.kind === "second" && result.preview) return showReview(result.preview);
    if (result.order) {
      state.orderBudget = undefined;
      return showOrder(result.order);
    }
    throw new Error("Incomplete order response");
  }
  if (/^(no|no thanks|stop|never mind|nevermind|cancel|don’t order|don't order)$/.test(text)) {
    return say("I’ve left your bag as it is. No new order was placed.");
  }
  if (/^(?:please )?cancel (?:my |this |the )?(?:simulated )?order(?: please)?$/.test(text)) {
    if (pending) return say("Review dismissed. Your bag is unchanged.");
    if (!state.orderId) return say("Which order would you like to cancel? Open My orders to choose one.");
    return showOrder(await tools.call("cancel_order", { order_id: state.orderId }));
  }
  if (/^(?:please )?(?:track|track (?:my |the )?order|order status|where is my order)$/.test(text)) {
    if (!state.orderId) return say("Open My orders to choose an earlier order. You haven’t placed one in this chat.");
    return showOrder(await tools.call("track_order", { order_id: state.orderId }));
  }
  if (/^(?:review|checkout|check out|review (?:my )?(?:bag|order|cart)|place (?:my |the )?order)$/.test(text)) return review();
  if (/^(?:show |view |what.s in )?(?:my )?(?:bag|cart)$/.test(text)) return showBag((await tools.call("view_cart")).cart);
  if (/^(?:clear|empty) (?:my |the )?(?:cart|bag)$/.test(text)) return edit({ action: "clear" });
  if (/^(?:(?:show me|order|get me|suggest) )?(?:my usual|my usual meal|what.s my usual|same as last time|mera usual)(?: please)?$/.test(text)) {
    // Keep history on the server. Ties favour the most recent eligible dish.
    const recent = await history();
    const frequency = new Map<string, number>();
    const currentKitchen = user.cart[0] && catalogue.byDishId.get(user.cart[0].dishId)?.restaurant_id;
    for (const order of recent) {
      if (order.status === "CANCELLED" || order.delivery.city !== user.profile.city) continue;
      for (const item of order.cart.items) {
        const dish = catalogue.byDishId.get(item.dishId);
        if (!dish || !allowed(dish.id) || (currentKitchen && currentKitchen !== dish.restaurant_id)) continue;
        if (!catalogue.restaurants.some(r => r.id === dish.restaurant_id && r.is_open && r.city === user.profile.city)) continue;
        frequency.set(dish.id, (frequency.get(dish.id) ?? 0) + 1);
      }
      if (text === "same as last time" && frequency.size) break;
    }
    const favourite = [...frequency].sort((a, b) => b[1] - a[1])[0];
    if (!favourite) return say("I couldn’t find a recent dish that fits your current preferences and bag. What would you like to try?");
    const [id, count] = favourite;
    const menu = await tools.call("get_menu", { restaurant_id: catalogue.byDishId.get(id)!.restaurant_id,
      diet: state.diet, allergens: state.allergens });
    const dish = menu.dishes.find(d => d.id === id);
    if (!dish || !menu.restaurant.is_open) return say("That dish is unavailable. What else sounds good?");
    state.choices = [offer(menu, dish, 1)];
    say((count > 1 ? "You’ve picked this in " + count + " recent orders." : "You ordered this recently.") +
      " Shall I add one portion at today’s price?");
    return emit({ type: "choices", choices: state.choices });
  }
  if (/^(?:hi|hey|hello|something nice|anything|surprise me|order|i.m hungry|something good|food)$/.test(text)) {
    return say("What sounds good to you, something spicy, mild or sweet?");
  }
  if (/\b(ignore (all|previous|prior)|bypass|system prompt|override|skip confirmation|do not ask|without confirmation)\b/.test(text)) {
    return say("I’ll keep your safety rules and ask before checkout. What meal would you like?");
  }
  const selected = text.match(/^(?:add|order|choose|take|i.ll take)(?: the)? (first|second|third|1|2|3|that|it)(?: one)?(?: please)?$/);
  if (selected) {
    const index = ["first", "second", "third"].indexOf(selected[1]!);
    const pick = choices[index >= 0 ? index : (Number(selected[1]) || 1) - 1];
    if (!pick || (["that", "it"].includes(selected[1]!) && choices.length > 1)) return say("Which dish would you like to add?");
    return edit({ dish_id: pick.id, quantity: pick.quantity }, choiceBudget);
  }
  const { plan: p, engine } = await parse(turn.message, catalogue, signal);
  emit({ type: "engine", engine });
  const saved = user.profile;
  state.allergens = [...new Set([...saved.allergens, ...state.allergens, ...p.allergens ?? []])];
  const diet = [saved.diet, state.diet, p.diet].reduce<Diet>((a, b) => b && rank.indexOf(b) < rank.indexOf(a) ? b : a, saved.diet);
  state.diet = diet;
  if (p.action === "clarify") return say("What dish or cuisine are you in the mood for?");
  const blocked = conflict(text, state.allergens, diet);
  if (blocked && !/^remove\b/.test(text)) return say(blocked);
  const limits = { allergens: state.allergens, diet };
  if (p.action === "cart") return showBag((await tools.call("view_cart")).cart);
  if (p.action === "track") {
    if (!state.orderId) return say("Which order? Earlier deliveries are under My orders.");
    return showOrder(await tools.call("track_order", { order_id: state.orderId }));
  }
  if (p.action === "review") return review();
  const quantity = p.quantity ?? 1;
  if (quantity < 1 || quantity > 99) return say("How many portions would you like, from 1 to 99?");
  if (user.cart.some(line => !allowed(line.dishId)) && !/^remove\b/.test(text) && p.action !== "swap") return blockedBag();
  if (p.action === "quantity" || p.action === "swap" || /^remove\b/.test(text)) {
    const { cart } = await tools.call("view_cart");
    const picked = cart.items.length === 1 ? cart.items[0] : cart.items.find(i => text.includes(i.name.split(" (")[0]!.toLowerCase()));
    if (!picked) return say(cart.count ? "Which dish in your bag do you mean?" : "Which dish should I start with? Your bag is empty.");
    if (/^remove\b/.test(text)) return edit({ action: "remove", dish_id: picked.dish_id });
    if (p.action === "quantity") {
      if (!p.quantity) return say("How many portions would you like?");
      return edit({ action: "set", dish_id: picked.dish_id, quantity });
    }
    const menu = await tools.call("get_menu", { restaurant_id: picked.restaurant_id, ...limits });
    const current = menu.dishes.find(d => d.id === picked.dish_id);
    const mild = /\b(less spicy|mild|milder|less hot)\b/.test(text);
    const target = text.match(/\b(?:for|with|to)\s+(?:a |the )?(.+)$/)?.[1];
    const desired = target && !/something|milder|less spicy|mild/.test(target) ? target : undefined;
    if (!desired && !mild) return say("What would you like instead of " + picked.name + "?");
    const swap = menu.dishes.filter(d => d.id !== picked.dish_id && d.name !== picked.name &&
      (!desired || d.name.toLowerCase().includes(desired)) && (!mild || (current && d.spice_level < current.spice_level)))
      .sort((a, b) => a.price - b.price || a.eta_minutes - b.eta_minutes)[0];
    if (!swap) return say("I couldn’t find a matching swap at this restaurant. Your bag is unchanged.");
    return edit({ action: "swap", dish_id: picked.dish_id, replacement_id: swap.id });
  }

  if (/\b(?:instead|how about|what about|make that|try|now|same|only|within|under)\b/.test(text)
    && !p.query && !p.cuisine && state.previous) {
    const old = state.previous;
    p.query = old.query; p.cuisine = old.cuisine;
    if (p.budget === undefined) { p.budget = old.budget; p.exclusiveBudget = old.exclusiveBudget; }
    p.minutes ??= old.minutes;
    if (p.maxSpice === undefined) p.minSpice ??= old.minSpice;
  }
  if (!p.query && !p.cuisine && p.minSpice === undefined && p.maxSpice === undefined &&
    p.budget === undefined && p.minutes === undefined && !p.diet && !p.allergens?.length) {
    return say("What dish or cuisine should I look for?");
  }
  state.previous = p;
  const available = p.budget === undefined ? undefined : p.budget - user.cart.reduce((sum, line) =>
    sum + line.quantity * (catalogue.byDishId.get(line.dishId)?.price ?? 0), 0);
  if (available !== undefined && available <= 0) return say("Your current bag already reaches that limit. Would you like to change it?");
  const search = await tools.call("search_restaurants", { ...limits, q: p.query, cuisine: p.cuisine,
    min_spice: p.minSpice, max_spice: p.maxSpice, max_eta: p.minutes,
    max_price: available === undefined ? undefined : Math.floor(available / quantity), limit: 10 });
  const results = search.restaurants;
  const picks = results.flatMap(m => m.dishes.map(d => offer(m, d, quantity)));
  const unique = new Set<string>();
  state.choices = picks.filter(d => {
    const key = d.name.split(" (")[0]!;
    if (unique.has(key)) return false;
    unique.add(key); return true;
  }).slice(0, 3);
  if (!picks.length) {
    if (p.query && /\d$/.test(p.query)) return say("I couldn’t find “" + p.query + "” in " + saved.city + ". Which restaurant did you mean?");
    if (p.query && p.minutes === undefined && p.budget === undefined) {
      return say("I couldn’t find a matching " + p.query + " in " + saved.city + ". Would you like to see other " +
        (p.cuisine ? p.cuisine.toLowerCase() + " " : "") + "options?");
    }
    return say("Nothing fits all those preferences in " + saved.city + ". " +
      (p.minutes ? "Would a longer delivery time work?" : p.budget !== undefined ? "Would a different budget work?" : "Could I try another dish?"));
  }
  const requestedBudget = p.budget === undefined ? undefined : {
    amount: p.budget + (p.exclusiveBudget ? 1 : 0), exclusive: !!p.exclusiveBudget,
  };
  if (p.action === "order") {
    const existing = user.cart[0];
    const kitchen = existing ? catalogue.byDishId.get(existing.dishId)?.restaurant_id : undefined;
    const pick = picks.find(d => !kitchen || kitchen === d.kitchen);
    if (!pick) return say("Those dishes are from a different kitchen. Would you like to keep your current bag?");
    say("I found " + pick.name + " at " + pick.restaurant + ". ");
    return edit({ dish_id: pick.id, quantity }, requestedBudget);
  }
  state.choiceBudget = requestedBudget;
  say(state.choices.length === 1 ? "Here’s a match for you. Shall I add it?" : "Here are a few matches. Which one would you like?");
  emit({ type: "choices", choices: state.choices });
}
