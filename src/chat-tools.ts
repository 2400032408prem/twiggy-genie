import { Client, InMemoryTransport, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { serverFor } from "./mcp.js";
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

type Services = Parameters<typeof serverFor>[0];
export async function openTools(port: number, token: string, emit: Emit, signal: AbortSignal, local?: Services) {
  const newClient = () => new Client({ name: "twiggy-genie-web", version: "1.0.0" });
  const client = newClient();
  if (!local) {
    // A listening Node server can use the public protocol over loopback.
    const transport = new StreamableHTTPClientTransport(new URL("http://127.0.0.1:" + port + "/mcp"), {
      requestInit: { headers: { Authorization: "Bearer " + token }, redirect: "error" },
    });
    try { await client.connect(transport, { signal, timeout: 10_000 }); }
    catch (error) { await client.close(); throw error; }
  }
  async function invoke(name: string, args: Record<string, unknown>) {
    const request = { name, arguments: args };
    const options = { signal, timeout: 12_000 };
    if (!local) return client.callTool(request, options);
    // Functions have no persistent listening port. Use the SDK's linked transports
    // and re-authenticate for each call, including after an earlier bag mutation.
    const server = serverFor(local, await local.accounts.authenticate(token));
    const peer = newClient();
    const [left, right] = InMemoryTransport.createLinkedPair();
    try {
      await server.connect(right);
      await peer.connect(left, options);
      return await peer.callTool(request, options);
    } finally { await Promise.allSettled([peer.close(), server.close()]); }
  }
  return {
    close: () => local ? Promise.resolve() : client.close(),
    async call<K extends Tool>(name: K, args: Record<string, unknown> = {}): Promise<z.output<(typeof outputs)[K]>> {
      signal.throwIfAborted();
      const result = await invoke(name, args);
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
