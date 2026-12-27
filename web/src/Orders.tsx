import { useEffect, useState } from "react";
import { ArrowLeft, Check, ChevronRight, Clock3, CookingPot, House, MapPin, PackageCheck, Bike, ReceiptText } from "lucide-react";
import { stages, type Preview, type Receipt, type TrackedOrder } from "../../src/order-types";
import { ApiError, changeSession, request, type Session } from "./api";
import "./orders.css";
import { Illustration } from "./Hero";
import { DeliveryRoute } from "./DeliveryRoute";

export type Placement = { kind: "second"; preview: Preview } | { kind: "placed"; order: TrackedOrder; session: Session };
const statusLabel = (order: TrackedOrder) => stages.find(s => s.status === order.status)?.label ?? "Cancelled";
const date = new Intl.DateTimeFormat("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const orderNumber = (order: TrackedOrder) => "#" + order.id.slice(0, 8).toUpperCase();
const icons = [ReceiptText, PackageCheck, CookingPot, Bike, House];

function Summary({ receipt }: { receipt: Receipt }) {
  const { cart, delivery } = receipt;
  return <div className="receipt">
    <div className="kitchen"><strong>{cart.items[0]?.restaurant}</strong>
      <span><Clock3 size={15} />{cart.etaMinutes} min estimate</span></div>
    {cart.items.map(line => <div className="receipt-item" key={line.dishId}>
      <span>{line.quantity} × {line.name}</span><span>₹{line.subtotal}</span>
    </div>)}
    <div className="receipt-total"><strong>Total</strong><strong>₹{cart.total}</strong></div>
    <div className="destination"><MapPin size={18} /><span>{delivery.address}, {delivery.city}</span></div>
  </div>;
}

type ReviewProps = {
  preview: Preview;
  busy: boolean;
  confirm: (approval: { confirmationId: string; acceptOverBudget: boolean }) => void;
  back: () => void;
};

export function Review({ preview, busy, confirm, back }: ReviewProps) {
  const { cart, budget, confirmationId, expiresAt } = preview;
  const second = preview.stage === "second";
  const [accept, setAccept] = useState(second && cart.overBudget);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const left = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const extra = cart.needsExtraConfirmation;
  return <>
    <div className="order-note">Simulation only · No payment or delivery</div>
    <Summary receipt={preview} />
    {cart.overBudget && !second && <label className="budget-choice">
      <input type="checkbox" checked={accept} onChange={e => setAccept(e.currentTarget.checked)} />
      <span>Allow ₹{cart.total - budget} above my ₹{budget} budget for this order only.</span>
    </label>}
    {extra && <div className="warning" role="status">{second
      ? `You approved ₹${cart.total} once. Confirm the same total again to place the simulated order.`
      : "This total is above ₹2,000. You’ll need to confirm it twice."}</div>}
    <div className="review-time">{left ? `Review expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`
      : "Review expired. Return to your bag for a fresh total."}</div>
    <button className="primary" disabled={busy || !left || (cart.overBudget && !accept)}
      onClick={() => confirm({ confirmationId, acceptOverBudget: accept })}>
      {busy ? "Checking…" : second ? "Confirm again & place" : extra ? "Confirm total" : "Place simulated order"} · ₹{cart.total}
    </button>
    <button className="link order-back" disabled={busy} onClick={back}><ArrowLeft size={16} />Back to bag</button>
  </>;
}

type Owner = { session: Session; refresh: () => void };
function readForOwner<T>(session: Session, path: string, signal: AbortSignal) {
  return request<T>("/orders" + path, { headers: { "If-Match": `"${session.id}:${session.revision}"` }, signal });
}
const changed = (e: unknown) => e instanceof ApiError && ["UNAUTHORIZED", "STALE_VERSION"].includes(e.code);

export function OrderHistory({ session, refresh, open, browse }: Owner & { open: (order: TrackedOrder) => void; browse: () => void }) {
  const [rows, setRows] = useState<TrackedOrder[]>();
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    let timer: number;
    async function load() {
      try {
        const { orders } = await readForOwner<{ orders: TrackedOrder[] }>(session, "", controller.signal);
        if (controller.signal.aborted) return;
        setRows(orders);
        setError(false);
        if (orders.some(o => o.nextUpdateAt)) timer = window.setTimeout(load, 5000);
      } catch (e) {
        if (!controller.signal.aborted) { if (changed(e)) refresh(); else setError(true); }
      }
    }
    void load();
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [session, refresh, attempt]);

  if (error) return <><p>Couldn’t refresh your orders.</p><button className="link" onClick={() => setAttempt(n => n + 1)}>Retry</button></>;
  if (!rows) return <p role="status">Loading orders…</p>;
  if (!rows.length) return <><div className="empty"><Illustration cell={14} /><h3>No orders yet</h3><p>Your simulated deliveries will appear here.</p></div>
    <button className="primary" onClick={browse}>Explore menu</button></>;
  return <>
    <div className="order-note">Recent simulated orders</div>
    {rows.map(o => <button className="history-row" key={o.id} onClick={() => open(o)}>
      <span><strong>{o.cart.items[0]?.restaurant} · ₹{o.cart.total}</strong>
        <small>{date.format(o.placedAt)} · {orderNumber(o)}</small><span className="order-state">{statusLabel(o)}</span></span>
      <ChevronRight size={19} />
    </button>)}
  </>;
}

type TrackerProps = Owner & {
  initial: TrackedOrder;
  history: () => void;
  busy: boolean;
  setBusy: (value: boolean) => void;
};
export function Tracker({ initial, session, history, refresh, busy, setBusy }: TrackerProps) {
  const [order, setOrder] = useState(initial);
  const [checking, setChecking] = useState(false);
  const [failure, setFailure] = useState("");
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (busy || !order.nextUpdateAt) return;
    const controller = new AbortController();
    const delay = Math.max(750, Math.min(order.nextUpdateAt - Date.now() + 150, 5000));
    const timer = window.setTimeout(async () => {
      try {
        const updated = await readForOwner<TrackedOrder>(session, "/" + order.id, controller.signal);
        if (!controller.signal.aborted) { setOrder(updated); setFailure(""); }
      } catch (e) {
        if (!controller.signal.aborted) {
          if (changed(e)) refresh();
          else setFailure("Tracking paused. Check your connection and retry.");
        }
      }
    }, delay);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [order, session, refresh, busy, retry]);

  async function cancel() {
    if (busy) return;
    setBusy(true);
    try {
      const result = await changeSession<TrackedOrder>({ method: "POST", path: `/orders/${order.id}/cancel`, body: {} }, session);
      setOrder(result);
      setFailure("");
    } catch (e) {
      if (changed(e)) refresh();
      else setFailure(e instanceof ApiError ? e.message : "Couldn’t confirm cancellation. Check My orders.");
    } finally { setBusy(false); setChecking(false); }
  }
  const active = stages.findIndex(s => s.status === order.status);
  return <>
    <div className="order-note">Simulation {orderNumber(order)} · {date.format(order.placedAt)}</div>
    <div className="live-status" aria-live="polite">{statusLabel(order)}</div>
    {active >= 0 && <DeliveryRoute step={active} placedAt={order.placedAt} />}
    {active >= 0 && <ol className="delivery-steps" aria-label="Order progress">
      {stages.map((step, index) => {
        const Icon = index < active ? Check : icons[index]!;
        return <li key={step.status} aria-current={index === active ? "step" : undefined}
          className={index <= active ? "reached" : ""}>
          <span><Icon size={17} /></span>{step.label}
        </li>;
      })}
    </ol>}
    <Summary receipt={order} />
    {failure && <div role="alert" className="warning">{failure}
      <button className="link" onClick={() => setRetry(n => n + 1)}>Retry tracking</button></div>}
    {order.canCancel && <div className="cancel-area">
      {checking ? <><strong>Cancel this simulated order?</strong><div className="line-actions">
        <button className="link" disabled={busy} onClick={cancel}>Yes, cancel order</button>
        <button className="link" disabled={busy} onClick={() => setChecking(false)}>Keep order</button>
      </div></> : <><button className="link" disabled={busy} onClick={() => setChecking(true)}>Cancel order</button>
        <small>Available until preparation starts.</small></>}
    </div>}
    <button className="link order-back" disabled={busy} onClick={history}><ArrowLeft size={16} />My orders</button>
  </>;
}
