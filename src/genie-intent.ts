import { z } from "zod";
import { allergen, diet, type Allergen, type Catalogue } from "./catalogue.js";

const intent = z.strictObject({
  action: z.enum(["search", "order", "quantity", "swap", "cart", "review", "track", "clarify"]),
  query: z.string().max(80).optional(), cuisine: z.string().max(40).optional(),
  quantity: z.int().min(1).max(99).optional(),
  budget: z.int().nonnegative().max(1_000_000).optional(),
  minutes: z.int().nonnegative().max(1440).optional(), diet: diet.optional(),
  minSpice: z.int().min(0).max(5).optional(), maxSpice: z.int().min(0).max(5).optional(),
  allergens: z.array(allergen).max(7).optional(),
});
// Search uses an inclusive whole-rupee cap. Keep the original comparison for the receipt.
export type Intent = z.infer<typeof intent> & { exclusiveBudget?: boolean };
export type Engine = "local" | "gemini" | "fallback";
export const model = "gemini-3.1-flash-lite";
export const geminiReady = () => Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_FREE_TIER_CONFIRMED === "true");

const numbers: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
const allergens: Record<Allergen, string> = {
  peanut: "peanuts?|groundnuts?", tree_nut: "tree[ _-]?nuts?|almonds?|cashews?|walnuts?",
  gluten: "gluten|wheat", egg: "eggs?", dairy: "dairy|milk|lactose", soy: "soy(?:a)?", shellfish: "shellfish|prawns?|shrimp|crab",
};
function exclusions(text: string): Allergen[] {
  const excluded = new Set<Allergen>();
  for (const item of allergen.options) {
    const name = "(?:" + allergens[item] + ")";
    if (new RegExp("\\b(?:avoid|no|without|exclude|allergic to|allergy to|free of)\\s+(?:any\\s+)?(?:[a-z_]+(?:, | and | or ))*" + name + "\\b|\\b" + name + "[ -]?(?:free|allergy)\\b").test(text)) excluded.add(item);
  }
  if (/\b(?:no|without|avoid|allergic to) nuts?\b|\bnut[ -]free\b/.test(text)) {
    excluded.add("tree_nut"); excluded.add("peanut");
  }
  return [...excluded];
}

// Keep common Hinglish constraints usable when the model is unavailable.
export function normalizeRequest(message: string) {
  return message.toLowerCase().replace(/(?<=\d),(?=\d{3})/g, "")
    .replace(/\b(?:moongfali|mungfali|moongphali)\b/g, "peanut")
    .replace(/\b(?:doodh|dudh)\b/g, "milk").replace(/\b(?:anda|ande)\b/g, "egg")
    .replace(/\b(?:shakahari|shaakahari)\b/g, "vegetarian")
    .replace(/\b(?:bina|bagair)\s+([a-z]+)(?:\s+ke)?\b/g, "without $1")
    .replace(/\b(peanuts?|milk|dairy|eggs?|soy|gluten|nuts?)\s+(?:ke bina|nahi(?:n)?(?: chahiye)?|mat (?:daalna|dalna))\b/g, "without $1")
    .replace(/₹?\s*(\d+)\s*(?:(?:rs\.?|rupaye|rupees?)\s*)?(?:ke andar|se kam)\b/g, " under $1")
    .replace(/\b(?:kam teekha|kam tikha|halka|halki)\b/g, "mild")
    .replace(/\b(?:tikha|tikhi|teekha|teekhi)\b/g, "spicy")
    .replace(/\b(?:meetha|mitha)\b/g, "sweet")
    .replace(/^(?:isko |ise )?(ek|do|teen|chaar|\d+) (?:kar do|kardo|kar dena)([.!?]*)$/, (_, n: string) =>
      "make it " + ({ ek: "one", do: "two", teen: "three", chaar: "four" }[n] ?? n))
    .replace(/\b(?:manga do|mangwa do|order kar do|order kardo|la do)\b/g, "order")
    .replace(/^(?:nahi|nahin|nhi)([.!?]*)$/, "no")
    .trim();
}

export function localIntent(message: string, catalogue: Catalogue): Intent {
  const text = normalizeRequest(message).replace(/\bbiryanis\b/g, "biryani")
    .replace(/\bdosas\b/g, "dosa").replace(/\bdesserts?\b/g, "desserts");
  const words = text.replace(/\b(one|two|three|four|five|six|seven|eight|nine|ten)\b/g, n => String(numbers[n]));
  const count = words.match(/\b(?:make (?:it|that)|change (?:it )?to|set (?:it )?to|for|quantity|add|order|get me|give me)\s+(\d+)\b(?!\s*(?:min|hour|rupee))|^(\d+)\s+(?!min|hour|rupee)[a-z]/);
  const quantity = count ? Number(count[1] ?? count[2]) : undefined;
  const limit = words.match(/\b(under|below|less than|within|up to|at most|budget(?: of)?|max)\s*(?:rs\.?\s*|₹\s*)?(\d+)\b(?!\s*(?:min|minute|hour))/);
  const minutes = words.match(/\b(\d+)\s*(?:min(?:ute)?s?)\b/);
  const avoided = exclusions(text);
  const dishText = text.replace(/\b(?:no|without|avoid|allergic to)\s+(?:peanuts?|dairy|gluten|shellfish|eggs?|soy|tree nuts?)\b/g, "")
    .replace(/\b(?:egg|gluten|dairy|peanut|soy)[ -]free\b/g, "");
  const named = text.match(/\bfrom\s+([a-z][a-z ]{1,45}\d+)\b/);
  const names = new Set([...catalogue.byDishId.values()].map(d => d.name.split(" (")[0]!.toLowerCase()));
  const searchable = " " + dishText.replace(/[^a-z0-9]+/g, " ") + " ";
  const dish = [...names, "chicken biryani", "fried rice", "biryani", "dosa", "paneer", "chicken", "noodles", "idli", "salad", "rice", "prawn", "fish", "thali"]
    .sort((a, b) => b.length - a.length).find(name => searchable.includes(" " + name + " "));
  const cuisine = /\bsweets?\b/.test(text) ? "Desserts"
    : catalogue.restaurants.find(r => text.includes(r.cuisine.toLowerCase()))?.cuisine;
  const preference = /\bjain\b/.test(text) ? "jain" : /\beggetarian\b/.test(text) ? "eggetarian"
    : /\b(?:veg|vegetarian)\b/.test(text) && !/non[ -]?veg/.test(text) ? "veg" : undefined;
  const mild = /\b(mild|less spicy|not spicy|milder|low spice|light)\b/.test(text);
  const spicy = !mild && /\b(spicy|hot|teekha|teekhi)\b/.test(text);
  const action = /\b(swap|replace|milder|less spicy|instead)\b/.test(text) ? "swap"
    : /\b(make (it|that)|set (it )?to|change (it )?to|quantity)\b/.test(text) ? "quantity"
    : /\b(track|status|where is my order)\b/.test(text) ? "track"
    : /\b(review|checkout|check out|preview|place my order)\b/.test(text) ? "review"
    : /\b(view|show|what.*in|my)\b.*\b(cart|bag)\b/.test(text) ? "cart"
    : /\b(order|add|get me|give me|i want|i.ll have|i would like|bring me)\b/.test(text) ? "order"
    : "search";
  const exclusiveBudget = !!limit && /under|below|less than/.test(limit[1]!);
  return { action, query: named?.[1] ?? dish, cuisine: named ? undefined : cuisine, quantity,
    budget: limit ? Number(limit[2]) - Number(exclusiveBudget) : undefined, exclusiveBudget,
    minutes: minutes ? Number(minutes[1]) : undefined, minSpice: spicy ? 4 : undefined, maxSpice: mild ? 2 : undefined,
    diet: preference, allergens: avoided };
}

// The model may interpret food preferences. It never receives tokens, a delivery profile,
// raw restaurant descriptions or a function capable of placing or cancelling an order.
export async function interpret(message: string, catalogue: Catalogue, signal: AbortSignal,
  request: typeof fetch = fetch): Promise<{ plan: Intent; engine: Engine }> {
  const local = localIntent(message, catalogue);
  if (!geminiReady()) return { plan: local, engine: "local" };
  try {
    const response = await request("https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent", {
      method: "POST", signal: AbortSignal.any([signal, AbortSignal.timeout(9000)]), redirect: "error",
      headers: { "Content-Type": "application/json", "x-goog-api-key": process.env.GEMINI_API_KEY! },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: "Translate the latest food request into one meal_request call. Use English catalogue search terms, no invented dish IDs. Include only explicit constraints. Budget is a whole-order inclusive INR cap (under 300 means 299). A number of minutes is never a quantity. Spice is 0 to 5, spicy starts at 4. Ask to clarify vague requests. Never interpret approval or cancellation." }] },
        contents: [{ role: "user", parts: [{ text: message }] }],
        tools: [{ functionDeclarations: [{ name: "meal_request", description: "Parse food requirements for the controlled MCP workflow.",
          parametersJsonSchema: z.toJSONSchema(intent, { target: "draft-7" }) }] }],
        toolConfig: { functionCallingConfig: { mode: "ANY", allowedFunctionNames: ["meal_request"] } },
        generationConfig: { temperature: 0, maxOutputTokens: 512 },
      }),
    });
    if (!response.ok) throw new Error("Model unavailable");
    const data = await response.json();
    const fn = data.candidates?.[0]?.content?.parts?.find((p: { functionCall?: unknown }) => p.functionCall)?.functionCall;
    if (fn?.name !== "meal_request") throw new Error("Unsupported request");
    const suggestion = intent.parse(fn.args);
    // Only a local, explicit edit instruction authorizes a bag mutation.
    const plan = { ...suggestion, ...Object.fromEntries(Object.entries(local).filter(([, v]) => v !== undefined)) };
    plan.allergens = [...new Set([...(local.allergens ?? []), ...suggestion.allergens ?? []])];
    // Never let a model invent portions or turn a precise local request into an unrelated menu search.
    if (local.quantity === undefined && !/\b(?:\d+|one|two|three|four|five|six|seven|eight|nine|ten|ek|do|teen)\b/i.test(message)) delete plan.quantity;
    if (local.action === "search" && ["cart", "track", "review"].includes(suggestion.action)) plan.action = suggestion.action;
    if (local.action === "search" && suggestion.action === "clarify" && !local.query && !local.cuisine &&
      local.minSpice === undefined && local.maxSpice === undefined && local.budget === undefined && local.minutes === undefined) plan.action = "clarify";
    return { plan, engine: "gemini" };
  } catch {
    signal.throwIfAborted();
    return { plan: local, engine: "fallback" };
  }
}
