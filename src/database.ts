import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { MongoClient, MongoServerError } from "mongodb";
import type { Line, Profile } from "./cart.js";
import type { Preview, Receipt } from "./order-types.js";
import type { Conversation } from "./genie.js";

// The account, preferences and small active cart share a single write boundary.
export type Account = {
  _id: string;
  email?: string;
  passwordHash?: string;
  profile: Profile;
  cart: Line[];
  revision: number;
  sessionVersion: number;
  chatLease?: { id: string; until: number };
  threads?: { id: string; state: Conversation }[];
  preview?: Preview & { revision: number };
  expiresAt?: Date;
};

export type OrderRecord = Receipt & {
  _id: string;
  owner: string;
  placedAt: number;
  cancelledAt?: number;
  expiresAt?: Date;
};

export async function connectMongo(uri: string, name: string) {
  const client = new MongoClient(uri, {
    serverSelectionTimeoutMS: 10000, maxPoolSize: 12,
    // A successful cart response must survive even an abrupt local process stop.
    writeConcern: { w: "majority", journal: true },
  });
  try {
    await client.connect();
    const users = client.db(name).collection<Account>("twiggy_users");
    await users.createIndex({ email: 1 }, { unique: true, sparse: true });
    // MongoDB eventually removes evaluation accounts. Auth also checks expiry on every request.
    await users.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    const orders = client.db(name).collection<OrderRecord>("twiggy_orders");
    await orders.createIndex({ owner: 1, placedAt: -1, _id: -1 });
    await orders.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    return { client, users, orders, close: () => client.close() };
  } catch (error) {
    await client.close();
    throw error;
  }
}

export async function openDatabase() {
  const uri = process.env.MONGODB_URI?.trim();
  const name = process.env.MONGODB_DB || "twiggy_genie";
  if (uri) return connectMongo(uri, name);
  if (process.env.NODE_ENV === "production") throw new Error("Missing MONGODB_URI");

  // Development only. Start a real mongod on loopback and keep its files across restarts.
  const { MongoMemoryServer } = await import("mongodb-memory-server-core");
  const dbPath = resolve("data", "mongo");
  await mkdir(dbPath, { recursive: true });
  // Transactions need a replica set. Keep its member address stable between restarts.
  const member = "127.0.0.1:27028";
  const local = await MongoMemoryServer.create({ instance: {
    dbPath, ip: "127.0.0.1", port: 27028, portGeneration: false, launchTimeout: 60_000,
    replSet: "twiggy", storageEngine: "wiredTiger",
  } });
  const stop = () => local.stop({ doCleanup: false, force: false });
  try {
    const bootstrap = new MongoClient(local.getUri(), { directConnection: true, serverSelectionTimeoutMS: 15000 });
    try {
      const admin = bootstrap.db("admin");
      try {
        await admin.command({ replSetGetConfig: 1 });
      } catch (error) {
        if (!(error instanceof MongoServerError) || error.code !== 94) throw error;
        await admin.command({ replSetInitiate: { _id: "twiggy", members: [{ _id: 0, host: member }] } });
      }
    } finally { await bootstrap.close(); }
    const mongo = await connectMongo(local.getUri() + "?replicaSet=twiggy", name);
    return { ...mongo, async close() { await mongo.close(); await stop(); } };
  } catch (error) {
    await stop();
    throw error;
  }
}
