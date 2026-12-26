import type { Cart, Profile } from "../../src/cart.js";

export type Session = { id: string; email?: string; profile: Profile; cart: Cart; revision: number };
export type Change = { path: string; method: "POST" | "PUT" | "PATCH" | "DELETE"; body?: unknown };

export class ApiError extends Error {
  constructor(readonly code: string, message: string) { super(message); }
}

export async function request<T>(path: string, options: RequestInit = {}): Promise<T> {
  const response = await fetch("/api" + path, { credentials: "same-origin", ...options });
  if (response.status === 204) return null as T;
  const result = await response.json();
  if (!response.ok) throw new ApiError(result.code, result.error ?? "Please try again.");
  return result;
}

export function changeSession<T = Session | null>({ path, method, body }: Change, session: Session | null) {
  const headers = new Headers();
  if (body !== undefined) headers.set("Content-Type", "application/json");
  if (session) headers.set("If-Match", `"${session.id}:${session.revision}"`);
  return request<T>(path, { method, headers, body: JSON.stringify(body) });
}
