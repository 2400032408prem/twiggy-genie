import type { Cart, Profile } from "./cart.js";

// The estimate is in real meal minutes. The demo advances on a shorter clock.
export const stages = [
  { status: "PLACED", label: "Order placed", seconds: 0 },
  { status: "ACCEPTED", label: "Restaurant accepted", seconds: 15 },
  { status: "PREPARING", label: "Preparing your meal", seconds: 40 },
  { status: "OUT_FOR_DELIVERY", label: "Out for delivery", seconds: 75 },
  { status: "DELIVERED", label: "Delivered", seconds: 105 },
] as const;
export type OrderStatus = typeof stages[number]["status"] | "CANCELLED";
export type Receipt = {
  cart: Cart;
  delivery: Pick<Profile, "address" | "city" | "location">;
  budget: number;
};
export type Preview = Receipt & {
  confirmationId: string;
  expiresAt: number;
  stage: "review" | "second";
};
export type TrackedOrder = Receipt & {
  id: string;
  placedAt: number;
  status: OrderStatus;
  cancelledAt?: number;
  canCancel: boolean;
  nextUpdateAt: number | null;
};
