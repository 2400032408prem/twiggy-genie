import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { z } from "zod";
import type { Emit } from "./chat-types.js";
import * as s from "./mcp-schemas.js";

const outputs = {
  search_restaurants: s.searchOutput, get_menu: s.menuOutput, add_to_cart: s.cartOutput,
  view_cart: s.cartOutput, preview_order: s.previewOutput, place_order: s.placeOutput,
  track_order: s.orderOutput, cancel_order: s.orderOutput,
};
type Tool = keyof typeof outputs;
export class ToolProblem extends Error {
  constructor(public code: string, message: string) { super(message); }
}

export async function openTools(port: number, token: string, emit: Emit, signal: AbortSignal) {
  const client = new Client({ name: "twiggy-genie-web", version: "1.0.0" });
  // The target comes from the listening socket, never an incoming Host header or a model URL.
  const transport = new StreamableHTTPClientTransport(new URL("http://127.0.0.1:" + port + "/mcp"), {
    requestInit: { headers: { Authorization: "Bearer " + token }, redirect: "error" },
  });
  try { await client.connect(transport, { signal, timeout: 10_000 }); }
  catch (error) { await client.close(); throw error; }
  return {
    close: () => client.close(),
    async call<K extends Tool>(name: K, args: Record<string, unknown> = {}): Promise<z.output<(typeof outputs)[K]>> {
      signal.throwIfAborted();
      const result = await client.callTool({ name, arguments: args }, { signal, timeout: 12_000 });
      if (result.isError) {
        emit({ type: "tool", name, detail: "Request blocked", failed: true });
        const first = result.content[0];
        if (first?.type === "text" && first.text.startsWith("{")) {
          const { code, message } = JSON.parse(first.text);
          if (typeof message === "string" && typeof code === "string") throw new ToolProblem(code, message);
        }
        throw new ToolProblem("INVALID", "I couldn’t apply those details. Please check your request.");
      }
      const data = outputs[name].parse(result.structuredContent);
      const detail = "restaurants" in data ? data.restaurants.length + " restaurants"
        : "dishes" in data ? data.dishes.length + " menu items"
        : "kind" in data ? data.kind === "second" ? "Second approval needed" : "Simulated order placed"
        : "status" in data ? String(data.status).toLowerCase().replaceAll("_", " ")
        : "₹" + data.cart.total + " · " + data.cart.count + " items";
      emit({ type: "tool", name, detail, failed: false });
      return data as z.output<(typeof outputs)[K]>;
    },
  };
}
export type ChatTools = Awaited<ReturnType<typeof openTools>>;
