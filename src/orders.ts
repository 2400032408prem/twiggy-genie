import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import type { Catalogue } from "./catalogue.js";
import { CommerceError, describeCart } from "./cart.js";
import type { Account, connectMongo, OrderRecord } from "./database.js";
import { stages, type Preview, type Receipt, type TrackedOrder } from "./order-types.js";

type Store = Pick<Awaited<ReturnType<typeof connectMongo>>, "users" | "orders" | "client">;
const lifetime = 5 * 60_000;
const cancellationWindow = stages[2].seconds * 1000;
const invalid = () => new CommerceError("INVALID_CONFIRMATION", "Your review is no longer valid. Review your bag again.", 409);
const missing = () => new CommerceError("ORDER_NOT_FOUND", "Order not found.", 404);

// Read the clock instead of relying on timers that disappear when the host sleeps.
export function trackAt(record: OrderRecord, now: number): TrackedOrder {
  const { _id: id, cart, delivery, budget, placedAt, cancelledAt } = record;
  const elapsed = now - placedAt;
  const stage = stages.findLast(s => elapsed >= s.seconds * 1000) ?? stages[0];
  const next = stages.find(s => elapsed < s.seconds * 1000);
  const cancelled = cancelledAt !== undefined;
  return {
    id, cart, delivery, budget, placedAt, cancelledAt,
    status: cancelled ? "CANCELLED" : stage.status,
    canCancel: !cancelled && elapsed < cancellationWindow,
    nextUpdateAt: !cancelled && next ? placedAt + next.seconds * 1000 : null,
  };
}

export class Orders {
  constructor(private db: Store, private catalogue: Catalogue, private now = Date.now) {}

  private receipt(user: Account): Receipt {
    const { address, city, location, budget } = user.profile;
    const cart = describeCart(this.catalogue, user.profile, user.cart);
    if (!cart.count) throw new CommerceError("EMPTY_CART", "Add a dish before checkout.", 409);
    return { cart, delivery: { address, city, ...(location ? { location } : {}) }, budget };
  }

  async preview(user: Account): Promise<Preview> {
    const { _id, revision, sessionVersion } = user;
    const preview: Preview = {
      ...this.receipt(user), confirmationId: randomUUID(), stage: "review",
      expiresAt: Math.min(this.now() + lifetime, user.expiresAt?.getTime() ?? Infinity),
    };
    const saved = await this.db.users.updateOne({ _id, revision, sessionVersion },
      { $set: { preview: { ...preview, revision } } });
    if (!saved.matchedCount) throw invalid();
    return preview;
  }

  async place(user: Account, confirmationId: string, acceptOverBudget: boolean) {
    const { _id, revision, sessionVersion } = user;
    const match = { _id, revision, sessionVersion, "preview.confirmationId": confirmationId, "preview.revision": revision };
    // Retry a write conflict by reading the current account again inside the transaction.
    return this.db.client.withSession(session => session.withTransaction(async () => {
      const account = await this.db.users.findOne(match, { session, projection: { passwordHash: 0 } });
      if (!account?.preview) throw invalid();
      const { expiresAt, stage, cart, delivery, budget } = account.preview;
      if (expiresAt <= this.now()) throw new CommerceError("EXPIRED", "Review expired. Please check the total again.", 409);
      const receipt = this.receipt(account);
      if (!isDeepStrictEqual(receipt, { cart, delivery, budget })) throw invalid();
      if (cart.overBudget && !acceptOverBudget) {
        throw new CommerceError("OVER_BUDGET", `This order is ₹${cart.total - budget} over budget. Approve the difference or edit your bag.`, 409);
      }
      const live = { ...match, "preview.expiresAt": { $gt: this.now() } };
      if (cart.needsExtraConfirmation && stage === "review") {
        // Issue a new challenge only after the first approval. No client flag can skip it.
        const preview: Preview = { ...receipt, expiresAt, stage: "second", confirmationId: randomUUID() };
        const first = await this.db.users.updateOne(live, { $set: { preview: { ...preview, revision } } }, { session });
        if (!first.matchedCount) throw invalid();
        return { kind: "second" as const, preview };
      }
      const saved = await this.db.users.updateOne(live,
        { $unset: { preview: "" }, $set: { cart: [] }, $inc: { revision: 1 } }, { session });
      if (!saved.matchedCount) throw invalid();
      const order: OrderRecord = {
        ...receipt, _id: randomUUID(), owner: _id, placedAt: this.now(),
        ...(account.expiresAt ? { expiresAt: account.expiresAt } : {}),
      };
      await this.db.orders.insertOne(order, { session });
      return { kind: "placed" as const, order: trackAt(order, order.placedAt) };
    }, { readConcern: { level: "snapshot" }, writeConcern: { w: "majority" } }));
  }

  async list(user: Account) {
    const rows = await this.db.orders.find({ owner: user._id }).sort({ placedAt: -1, _id: -1 }).limit(20).toArray();
    const now = this.now();
    return rows.map(order => trackAt(order, now));
  }

  async track(user: Account, id: string) {
    const record = await this.db.orders.findOne({ _id: id, owner: user._id });
    if (!record) throw missing();
    return trackAt(record, this.now());
  }

  async cancel(user: Account, id: string) {
    const now = this.now();
    const record = await this.db.orders.findOneAndUpdate(
      { _id: id, owner: user._id, cancelledAt: { $exists: false }, placedAt: { $gt: now - cancellationWindow } },
      { $set: { cancelledAt: now } }, { returnDocument: "after" });
    if (record) return trackAt(record, now);
    const current = await this.track(user, id);
    if (current.status === "CANCELLED") return current;
    throw new CommerceError("TOO_LATE", "The kitchen has started preparing this order. It can no longer be cancelled.", 409);
  }
}
