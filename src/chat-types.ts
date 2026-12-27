import type { z } from "zod";
import type * as schemas from "./mcp-schemas.js";
import type { Engine } from "./genie-intent.js";
export type Suggestion = {
  id: string; name: string; restaurant: string; kitchen: string; price: number;
  minutes: number; spice: number; quantity: number; allergens: string[];
};
export type RequestedBudget = { amount: number; exclusive: boolean };
export type ReviewCard = Omit<z.infer<typeof schemas.previewOutput>, "confirmation_id"> & {
  ticket: string; requested_budget?: RequestedBudget;
};
export type OrderCard = z.infer<typeof schemas.orderOutput>;
export type ChatEvent =
  | { type: "text"; text: string }
  | { type: "engine"; engine: Engine }
  | { type: "tool"; name: string; detail: string; failed: boolean }
  | { type: "choices"; choices: Suggestion[] }
  | { type: "alternatives"; label: string }
  | { type: "review"; review: ReviewCard }
  | { type: "order"; order: OrderCard }
  | { type: "error"; text: string }
  | { type: "done" };
export type Emit = (event: ChatEvent) => void;
