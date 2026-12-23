import { createApp } from "./app.js";
import { loadCatalogue } from "./catalogue.js";
import { randomBytes } from "node:crypto";
import { Accounts } from "./accounts.js";
import { openDatabase } from "./database.js";
import { Orders } from "./orders.js";
import { fileURLToPath } from "node:url";
import { static as serveStatic } from "express";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "127.0.0.1";
const production = process.env.NODE_ENV === "production";
const secret = process.env.JWT_SECRET || (production ? "" : randomBytes(48).toString("base64url"));
if (Buffer.byteLength(secret) < 32) throw new Error("Configure a JWT_SECRET of at least 32 bytes.");
if (production && !process.env.MONGODB_URI?.trim()) throw new Error("Configure MONGODB_URI in production.");
const catalogue = loadCatalogue();
const db = await openDatabase().catch(() => {
  // Driver errors may contain parts of a connection string. Never log those credentials.
  throw new Error(process.env.MONGODB_URI
    ? "MongoDB connection failed. Check the URI, database permissions and Atlas network access."
    : "Local MongoDB could not start. Check the binary download and that the database is not already open.");
});
const app = createApp(catalogue, new Accounts(db.users, catalogue, secret), new Orders(db, catalogue));
// A single origin lets the free preview use the same secure cookies as the final app.
if (production) app.use(serveStatic(fileURLToPath(new URL("../web/dist/", import.meta.url))));
const server = app.listen(port, host, () => {
  console.log(`Twiggy API with ${process.env.MONGODB_URI ? "configured" : "local"} MongoDB at http://${host}:${port}/api/health`);
});
server.on("error", async error => { await db.close(); throw error; });
for (const signal of ["SIGTERM", "SIGINT"] as const) {
  process.once(signal, () => server.close(async () => { await db.close(); }));
}
