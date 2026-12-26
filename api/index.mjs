import { createApp } from "../dist/app.js";
import { loadCatalogue } from "../dist/catalogue.js";
import { Accounts } from "../dist/accounts.js";
import { openDatabase } from "../dist/database.js";
import { Orders } from "../dist/orders.js";

async function initialize() {
  const secret = process.env.JWT_SECRET;
  if (!process.env.MONGODB_URI?.trim() || !secret || Buffer.byteLength(secret) < 32)
    throw new Error("Missing production configuration");
  const catalogue = loadCatalogue();
  const db = await openDatabase();
  return createApp(catalogue, new Accounts(db.users, catalogue, secret), new Orders(db, catalogue));
}

// Share the in-flight connection between concurrent requests in the same worker.
let ready;
export default async function handler(req, res) {
  // A named Vercel rewrite adds its capture to the query. Remove this internal
  // parameter before Express applies the strict, public restaurant filters.
  const separator = req.url.indexOf("?");
  if (separator !== -1) {
    const query = new URLSearchParams(req.url.slice(separator + 1));
    query.delete("twiggyRoute");
    req.url = req.url.slice(0, separator) + (query.size ? "?" + query : "");
  }
  if (req.query) delete req.query.twiggyRoute;
  ready ??= initialize().catch(error => {
    ready = undefined;
    throw error;
  });
  let app;
  try { app = await ready; }
  catch {
    res.writeHead(503, { "Content-Type": "application/json", "Cache-Control": "no-store", "Retry-After": "3" });
    res.end(JSON.stringify({ error: "Ordering is temporarily unavailable. Please retry." }));
    return;
  }
  return app(req, res);
}
