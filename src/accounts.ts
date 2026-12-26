import { randomBytes, randomUUID } from "node:crypto";
import { compare, hash } from "bcryptjs";
import { jwtVerify, SignJWT } from "jose";
import { MongoServerError, type Collection } from "mongodb";
import { CommerceError, changeCart, describeCart, type CartAction, type Profile } from "./cart.js";
import type { Catalogue } from "./catalogue.js";
import type { Account } from "./database.js";
import { searchRestaurants } from "./search.js";
import type { Conversation } from "./genie.js";

const issuer = "twiggy-genie";
const audience = "twiggy-commerce";
export const sessionSeconds = 24 * 60 * 60;
const evaluationSeconds = 60 * 60;
const unauthorized = () => new CommerceError("UNAUTHORIZED", "Please sign in again.", 401);

export class Accounts {
  private readonly key: Uint8Array;
  // Keep a failed login comparable in cost even if the address is unknown.
  private readonly dummyHash = hash(randomBytes(24).toString("hex"), 12);

  constructor(private users: Collection<Account>, private catalogue: Catalogue, secret: string) {
    if (Buffer.byteLength(secret) < 32) throw new Error("JWT_SECRET must contain at least 32 bytes");
    this.key = new TextEncoder().encode(secret);
  }

  private async create(profile: Profile, credentials?: { email: string; passwordHash: string }) {
    const account: Account = {
      _id: randomUUID(), profile, revision: 0, sessionVersion: 0, cart: [],
      ...(credentials ?? { expiresAt: new Date(Date.now() + evaluationSeconds * 1000) }),
    };
    try {
      await this.users.insertOne(account);
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) {
        throw new CommerceError("EMAIL_TAKEN", "That email is registered. Try signing in.", 409);
      }
      throw error;
    }
    return account;
  }

  async signup(email: string, password: string, profile: Profile) {
    return this.create(profile, { email, passwordHash: await hash(password, 12) });
  }

  async login(email: string, password: string) {
    const account = await this.users.findOne({ email });
    const valid = await compare(password, account?.passwordHash ?? await this.dummyHash);
    if (!account || !valid) throw new CommerceError("BAD_LOGIN", "Email or password is incorrect.", 401);
    return account;
  }

  async evaluationToken(profile: Profile) {
    return this.token(await this.create(profile));
  }

  async demo(city: Profile["city"]) {
    return this.create({ city, address: "Demo delivery address", diet: "nonveg", allergens: [], budget: 500 });
  }

  async token(account: Account) {
    const lifetime = account.expiresAt ? evaluationSeconds : sessionSeconds;
    return new SignJWT({ version: account.sessionVersion })
      .setProtectedHeader({ alg: "HS256", typ: "JWT" })
      .setIssuer(issuer).setAudience(audience).setSubject(account._id)
      .setIssuedAt().setJti(randomUUID()).setExpirationTime(`${lifetime}s`).sign(this.key);
  }

  async authenticate(token?: string) {
    if (!token) throw unauthorized();
    const verified = await jwtVerify(token, this.key, {
      algorithms: ["HS256"], issuer, audience, typ: "JWT", requiredClaims: ["exp", "sub", "iat"],
    }).catch(() => { throw unauthorized(); });
    const { sub, version } = verified.payload;
    if (!sub || typeof version !== "number") throw unauthorized();
    const account = await this.users.findOne({ _id: sub, sessionVersion: version }, { projection: { passwordHash: 0 } });
    if (!account || (account.expiresAt && account.expiresAt <= new Date())) throw unauthorized();
    return account;
  }

  async logout(account: Account) {
    await this.users.updateOne({ _id: account._id, sessionVersion: account.sessionVersion },
      { $inc: { sessionVersion: 1 }, $unset: { preview: "", threads: "", chatLease: "" } });
  }

  // A different serverless instance can receive every turn. Acquire a short, owner-bound
  // lease and keep a bounded set of structured choices, never a transcript or JWT.
  async beginChat(user: Account, id: string) {
    const now = Date.now();
    const lease = randomUUID();
    const owned = { _id: user._id, sessionVersion: user.sessionVersion };
    const snapshot = await this.users.findOneAndUpdate({
      ...owned, revision: user.revision,
      $or: [{ chatLease: { $exists: false } }, { "chatLease.until": { $lte: now } }],
    }, { $set: { chatLease: { id: lease, until: now + 120_000 } } },
    { projection: { threads: 1 } });
    if (!snapshot) throw new CommerceError("STALE_VERSION", "Your bag changed or another message is in progress. Please refresh.", 409);
    const recent = (snapshot.threads ?? []).filter(t => t.state.touched + 30 * 60_000 > now);
    const state: Conversation = recent.find(t => t.id === id)?.state ?? { touched: now, choices: [], allergens: [] };
    state.touched = now;
    return {
      state,
      finish: async () => {
        const threads = [...recent.filter(t => t.id !== id).slice(-4), { id, state }];
        const result = await this.users.updateOne({ ...owned, "chatLease.id": lease },
          { $set: { threads }, $unset: { chatLease: "" } }, { ignoreUndefined: true });
        if (!result.matchedCount) throw unauthorized();
      },
    };
  }

  view(account: Account) {
    const { _id: id, email, profile, revision } = account;
    return { id, email, profile, revision, cart: describeCart(this.catalogue, profile, account.cart) };
  }

  menu({ profile }: Account) {
    return searchRestaurants(this.catalogue, profile);
  }

  async saveProfile(account: Account, profile: Profile) {
    if (!account.email) throw new CommerceError("READ_ONLY_PROFILE", "Evaluation profiles are fixed.", 403);
    try {
      describeCart(this.catalogue, profile, account.cart);
    } catch (error) {
      if (!(error instanceof CommerceError)) throw error;
      throw new CommerceError("CART_CONFLICT", `${error.message} Remove incompatible items before changing your profile.`, 409);
    }
    return this.save(account, { profile });
  }

  async editCart(account: Account, action: CartAction) {
    const cart = changeCart(account.cart, action);
    describeCart(this.catalogue, account.profile, cart);
    return this.save(account, { cart });
  }

  private async save(account: Account, changes: Partial<Pick<Account, "profile" | "cart">>) {
    // A second request cannot overwrite an intervening profile change, cart edit or logout.
    const { _id, revision, sessionVersion } = account;
    const result = await this.users.updateOne({ _id, revision, sessionVersion }, {
      $set: changes, $inc: { revision: 1 }, $unset: { preview: "" },
    });
    if (!result.matchedCount) {
      throw new CommerceError("STALE_VERSION", "Your bag or profile changed. Refresh and try again.", 409);
    }
    return this.view({ ...account, ...changes, revision: revision + 1 });
  }
}
