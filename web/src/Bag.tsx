import { useState } from "react";
import { ArrowLeft, ArrowLeftRight, Clock3, Minus, Plus, Trash2 } from "lucide-react";
import type { Change, Session } from "./api";
import type { Meal } from "./catalogue";
import { DishPhoto, FoodMark, Illustration } from "./Hero";

type Props = {
  session: Session;
  meals: Meal[];
  busy: boolean;
  browse: () => void;
  checkout: () => void;
  history: () => void;
  edit: (change: Change) => Promise<boolean>;
  clearError: () => void;
};

export function Bag({ session, meals, busy, browse, edit, clearError, checkout, history }: Props) {
  const { cart, profile } = session;
  const [swapId, setSwapId] = useState("");
  const [confirmClear, setConfirmClear] = useState(false);
  const current = cart.items.find(i => i.dishId === swapId);
  const alternatives = current ? meals.filter(m => m.restaurant_id === current.restaurantId && m.id !== swapId) : [];

  function adjust(dishId: string, quantity: number) {
    const path = "/cart/items/" + dishId;
    setConfirmClear(false);
    void edit(quantity ? { path, method: "PATCH", body: { quantity } } : { path, method: "DELETE" });
  }
  async function swap(replacementId: string) {
    const ok = await edit({ path: "/cart/swap", method: "POST", body: { dishId: swapId, replacementId } });
    if (ok) setSwapId("");
  }
  if (current) return <>
    <button className="link" disabled={busy} onClick={() => { clearError(); setSwapId(""); }}><ArrowLeft size={16} />Back to bag</button>
    <p>Replace {current.quantity} × {current.name} with another dish from {current.restaurant}.</p>
    {!alternatives.length && <p>No other dishes here match your preferences.</p>}
    {alternatives.map(m => <button className="swap-option" key={m.id} disabled={busy} onClick={() => swap(m.id)}>
      <FoodMark meal={m} /><span>{m.name}<small>Spice {m.spice_level}/5 · {m.eta_minutes} min</small></span>
      <strong>₹{m.price * current.quantity}</strong>
    </button>)}
  </>;
  return <>
    {cart.count ? <>
      <div className="kitchen"><strong>{cart.items[0]?.restaurant}</strong>
        <span><Clock3 size={15} />{cart.etaMinutes} min</span></div>
      {cart.items.map(item => <div className="line bag-line" key={item.dishId}>
        <div className="bag-thumb"><DishPhoto name={item.name} /></div>
        <div><strong>{item.name}</strong><small>{item.quantity} × ₹{item.price} · ₹{item.subtotal}</small>
          <div className="line-actions">
            <button className="link" disabled={busy} onClick={() => { clearError(); setConfirmClear(false); setSwapId(item.dishId); }}>
              <ArrowLeftRight size={14} />Swap</button>
            <button className="link" disabled={busy} onClick={() => adjust(item.dishId, 0)}><Trash2 size={14} />Remove</button>
          </div>
        </div>
        <div className="stepper">
          <button disabled={busy} aria-label={`Remove one ${item.name}`} onClick={() => adjust(item.dishId, item.quantity - 1)}><Minus /></button>
          {item.quantity}
          <button disabled={busy || item.quantity >= 99} aria-label={`Add one ${item.name}`}
            onClick={() => adjust(item.dishId, item.quantity + 1)}><Plus /></button>
        </div>
      </div>)}
      <div className="row subtotal" aria-live="polite"><h3>Subtotal</h3><h3>₹{cart.total}</h3></div>
      {cart.overBudget && <div className="warning" role="status">₹{cart.total - profile.budget} over your ₹{profile.budget} budget.</div>}
      {cart.needsExtraConfirmation && <div className="warning">Orders above ₹2,000 will need a second confirmation.</div>}
      <p>Deliver to {profile.address}, {profile.city}</p>
      <button className="primary" disabled={busy} onClick={checkout}>Review order · ₹{cart.total}</button>
      {confirmClear ? <div className="line-actions">
        <button className="link" disabled={busy} onClick={async () => {
          if (await edit({ path: "/cart", method: "DELETE" })) setConfirmClear(false);
        }}>Remove all items</button>
        <button className="link" onClick={() => setConfirmClear(false)}>Keep items</button>
      </div> : <button className="link clear-bag" disabled={busy} onClick={() => setConfirmClear(true)}>Clear bag</button>}
    </> : <div className="empty"><Illustration cell={13} /><h3>Your bag is empty</h3><p>Pick a dish from the {profile.city} menu to get started.</p></div>}
    <div className="bag-nav">
      <button className="link" disabled={busy} onClick={history}>My orders</button>
      <button className="link" disabled={busy} onClick={browse}>Explore menu</button>
    </div>
  </>;
}
