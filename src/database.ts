import { mkdir } from "node:fs/promises";
import { resolve } from "node:path";
import { MongoClient } from "mongodb";
import type { Line, Profile } from "./cart.js";

// The account, preferences and small active cart share a single write boundary.
export type Account = {
  _id: string;
  email?: string;
  passwordHash?: string;
  profile: Profile;
  cart: Line[];
  revision: number;
  sessionVersion: number;
  expiresAt?: Date;
};

export async function connectMongo(uri: string, name: string) {
  const client = new MongoClient(uri, { serverSelectionTimeoutMS: 10000, maxPoolSize: 12 });
  try {
    await client.connect();
    const users = client.db(name).collection<Account>("twiggy_users");
    await users.createIndex({ email: 1 }, { unique: true, sparse: true });
    // MongoDB eventually removes evaluation accounts. Auth also checks expiry on every request.
    await users.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
    return { users, close: () => client.close() };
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
  const local = await MongoMemoryServer.create({ instance: { dbPath, ip: "127.0.0.1", storageEngine: "wiredTiger" } });
  const stop = () => local.stop({ doCleanup: false, force: false });
  try {
    const mongo = await connectMongo(local.getUri(), name);
    return { users: mongo.users, async close() { await mongo.close(); await stop(); } };
  } catch (error) {
    await stop();
    throw error;
  }
}
