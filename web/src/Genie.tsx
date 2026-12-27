import { useEffect, useRef, useState } from "react";
import { ArrowUp, Check, ChevronDown, Clock3, Flame, MapPin, Plus, RotateCcw, ShoppingBag, Soup, Sparkles, X } from "lucide-react";
import type { ChatEvent, ReviewCard, OrderCard, Suggestion } from "../../src/chat-types";
import type { Engine } from "../../src/genie-intent";
import { request, type Session } from "./api";
import { DishPhoto, Illustration } from "./Hero";
import type { Meal } from "./catalogue";
import "./genie.css";
import { DeliveryRoute } from "./DeliveryRoute";

type Props = {
  meals: Meal[]; question: string; consume: () => void;
  demo: () => void; connecting: boolean; failure: string;
  open: boolean; session: Session | null; city: string; busy: boolean;
  close: () => void; login: () => void; orders: () => void; refresh: () => void;
  setBusy: (value: boolean) => void; update: (session: Session) => void;
};
type Message = {
  question: string; text: string; tools: Extract<ChatEvent, { type: "tool" }>[];
  choices?: Suggestion[]; alternativeLabel?: string; review?: ReviewCard; order?: OrderCard; failed?: boolean;
};
const toolNames: Record<string, string> = {
  search_restaurants: "Searched local menus", get_menu: "Checked the menu", add_to_cart: "Updated bag",
  view_cart: "Checked bag", preview_order: "Reviewed order", place_order: "Checked approval",
  track_order: "Tracked order", cancel_order: "Checked cancellation",
};
const stages = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const status = ["Order placed", "Restaurant accepted", "Preparing your meal", "Out for delivery", "Delivered"];
function mealIdeas() {
  const hour = Number(new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  const idea = hour < 6 || hour >= 22 ? ["Late-night bite", "Show me a mild meal within 30 minutes"]
    : hour < 11 ? ["Quick breakfast", "Find me a light breakfast within 30 minutes"]
    : hour < 15 ? ["A light lunch", "Find me a light lunch"]
    : hour < 18 ? ["Evening snack", "Show me a snack under ₹200"]
    : ["Dinner ideas", "Find me dinner under ₹400"];
  return [
    { label: "Spicy under ₹300", text: "Show me something spicy under ₹300 within 30 minutes", icon: Flame },
    { label: idea[0]!, text: idea[1]!, icon: Soup },
    { label: "Something sweet", text: "Show me desserts", icon: Sparkles },
    { label: "My usual", text: "Show me my usual", icon: RotateCcw },
  ];
}

async function readStream(response: Response, onEvent: (event: ChatEvent) => void) {
  if (!response.ok || !response.body) throw new Error("Connection failed");
  const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  let done = false;
  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += chunk.value;
    const frames = buffer.split("\n\n");
    buffer = frames.pop() ?? "";
    for (const frame of frames) {
      if (!frame.startsWith("data: ")) continue;
      const event: ChatEvent = JSON.parse(frame.slice(6));
      if (event.type === "done") done = true;
      onEvent(event);
    }
  }
  if (!done) throw new Error("Stream ended early");
}

function DishArt({ name }: { name: string }) {
  return <span className="genie-art"><DishPhoto name={name} /></span>;
}
function Review({ review, meals, send, active }: { review: ReviewCard; meals: Meal[]; send: (message: string) => void; active: boolean }) {
  const budget = review.requested_budget?.amount ?? review.budget;
  const remaining = budget - review.cart.total;
  const atStrictLimit = remaining === 0 && review.requested_budget?.exclusive;
  const [expired, setExpired] = useState(Date.now() >= review.expires_at);
  useEffect(() => {
    const timeout = window.setTimeout(() => setExpired(true), Math.max(0, review.expires_at - Date.now()));
    return () => window.clearTimeout(timeout);
  }, [review.expires_at]);
  return <div className="genie-receipt">
    <strong>{review.stage === "second" ? "Confirm once more" : "Review your order"}</strong>
    <small>{review.cart.items[0]?.restaurant} · {review.cart.eta_minutes} min</small>
    {review.cart.items.map(i => {
      const meal = meals.find(m => m.id === i.dish_id);
      return <div key={i.dish_id} className="receipt-meal">
        <DishArt name={i.name} />
        <span>{i.quantity} × {i.name}
          {meal && <small>
            {meal.jain_friendly && meal.veg_type === "veg" ? "Jain-friendly" : { veg: "Vegetarian", egg: "Contains egg", nonveg: "Non-vegetarian" }[meal.veg_type]}
            {" · "}Spice {meal.spice_level}/5
            <br />{meal.allergens.length ? "Listed allergens · " + meal.allergens.join(", ").replaceAll("_", " ") : "No allergens listed"}
          </small>}
        </span>
        <b>₹{i.subtotal}</b>
      </div>;
    })}
    <div><strong>Total</strong><strong>₹{review.cart.total}</strong></div>
    <small className={remaining < 0 || atStrictLimit ? "genie-error" : ""}>
      {atStrictLimit ? `You asked to stay under ₹${budget}`
        : remaining < 0 ? `₹${-remaining} over your ₹${budget} budget`
        : review.requested_budget?.exclusive ? `₹${remaining} below your ₹${budget} limit`
        : `₹${remaining} left of your ₹${budget} budget`}
    </small>
    {review.cart.over_budget && budget !== review.budget &&
      <small className="genie-error">Exceeds your saved ₹{review.budget} budget</small>}
    <small><MapPin size={14} /> {review.delivery.address}, {review.delivery.city}</small>
    {active && (expired ? <button onClick={() => send("Review bag")}>Refresh expired review</button> :
      <div className="genie-next"><button onClick={() => send("Yes")}>{review.stage === "second" ? "Yes, confirm again" :
        review.cart.needs_extra_confirmation ? "Yes, approve total" : "Yes, place order"} · ₹{review.cart.total}</button>
        <button onClick={() => send("No")}>No thanks</button></div>)}
  </div>;
}

function Progress({ order, active, send }: { order: OrderCard; active: boolean; send: (v: string) => void }) {
  const step = stages.indexOf(order.status);
  const [confirm, setConfirm] = useState(false);
  return <div className="genie-progress">
    <strong>{status[step] ?? "Order cancelled"}</strong>
    <small>#{order.order_id.slice(0, 8).toUpperCase()} · ₹{order.cart.total} · {order.cart.items[0]?.restaurant}</small>
    {step >= 0 && <DeliveryRoute step={step} placedAt={order.placed_at} />}
    {step >= 0 && <div className="genie-meter">{stages.map((s, i) => <i className={i <= step ? "reached" : ""} key={s} />)}</div>}
    {active && order.can_cancel && (confirm ? <div className="genie-next">
      <button onClick={() => send("Cancel order")}>Yes, cancel order</button>
      <button onClick={() => setConfirm(false)}>Keep order</button>
    </div> : <button className="link" onClick={() => setConfirm(true)}>Cancel order</button>)}
  </div>;
}

export function Genie({ meals, question, consume, demo, connecting, failure, open, close, city, session, busy, setBusy, update, login, orders, refresh }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [thread, setThread] = useState(() => crypto.randomUUID());
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [engine, setEngine] = useState<Engine>();
  const [expanded, setExpanded] = useState(false);
  const [live, setLive] = useState<OrderCard>();
  const [trackingFailed, setTrackingFailed] = useState(false);
  const sending = useRef(false);
  const abort = useRef<AbortController | null>(null);
  const cart = session?.cart;
  const last = messages.at(-1);
  useEffect(() => () => abort.current?.abort(), []);
  useEffect(() => {
    const modal = dialog.current!;
    if (!open) { modal.close(); return; }
    modal.showModal();
    if (session) {
      input.current?.focus();
      void request<{ engine: Engine }>("/chat/mode").then(info => setEngine(info.engine)).catch(() => {});
    }
    return () => modal.close();
  }, [open, session?.id]);
  useEffect(() => {
    if (list.current && open) list.current.scrollTop = list.current.scrollHeight;
  }, [messages, busy, open]);
  const watch = open && live?.next_update_at ? live.order_id : undefined;
  useEffect(() => {
    if (!watch) return;
    setTrackingFailed(false);
    const stream = new EventSource("/api/chat/orders/" + watch);
    stream.onmessage = e => {
      const event: ChatEvent = JSON.parse(e.data);
      if (event.type === "order") setLive(event.order);
      if (event.type === "error") setTrackingFailed(true);
      if (event.type === "done") stream.close();
    };
    stream.onerror = () => { stream.close(); setTrackingFailed(true); };
    return () => stream.close();
  }, [watch, messages.length]);

  // A homepage request can survive sign-in, but never carries an earlier order approval.
  useEffect(() => {
    if (!open || !session || !question || busy || sending.current) return;
    consume();
    void send(question, true);
  }, [open, session, question, busy]);

  async function send(raw: string, fromHome = false) {
    const message = raw.trim();
    if (!session) { login(); return; }
    if (busy || sending.current || !message) return;
    sending.current = true;
    const controller = new AbortController();
    abort.current = controller;
    setBusy(true); setText(""); setExpanded(false);
    const answer: Message = { question: message, text: "", tools: [] };
    setMessages(old => [...old.slice(-39), answer]);
    const draw = () => setMessages(old => [...old.slice(0, -1), { ...answer, tools: [...answer.tools] }]);
    try {
      const response = await fetch("/api/chat", {
        method: "POST", credentials: "same-origin", signal: controller.signal,
        headers: { "Content-Type": "application/json", "If-Match": `"${session.id}:${session.revision}"` },
        body: JSON.stringify({ message, conversation: thread, ticket: fromHome ? undefined : last?.review?.ticket }),
      });
      if ([401, 409].includes(response.status)) { refresh(); return; }
      if (response.status === 429) { answer.text = "Please wait a minute before sending another request."; draw(); return; }
      await readStream(response, event => {
        if (event.type === "engine") setEngine(event.engine);
        if (event.type === "text") answer.text += event.text;
        if (event.type === "error") { answer.failed = true; answer.text += event.text; }
        if (event.type === "tool") answer.tools = [...answer.tools, event];
        if (event.type === "choices") answer.choices = event.choices;
        if (event.type === "alternatives") answer.alternativeLabel = event.label;
        if (event.type === "review") answer.review = event.review;
        if (event.type === "order") { answer.order = event.order; setLive(event.order); }
        draw();
      });
    } catch {
      if (!controller.signal.aborted) {
        answer.failed = true;
        answer.text = "I lost the connection. Check your bag or My orders before trying again.";
        draw();
      }
    } finally {
      if (!controller.signal.aborted) {
        try {
          const latest = await request<Session | null>("/auth/session", { signal: controller.signal });
          if (latest?.id === session.id) update(latest); else refresh();
        } catch { if (!controller.signal.aborted) refresh(); }
        setBusy(false);
        window.requestAnimationFrame(() => input.current?.focus());
      }
      sending.current = false;
    }
  }

  function reset() {
    setThread(crypto.randomUUID()); setText(""); setMessages([]); setLive(undefined); setTrackingFailed(false);
    input.current?.focus();
  }
  return <dialog className="genie-window" ref={dialog} aria-label="Ask Genie" onCancel={e => { e.preventDefault(); close(); }}
    onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className="genie-body">
      <div className="genie-top">
        <img src="/genie.svg" alt="" /><div><strong>Genie</strong>
          <small>{city} · {engine === "gemini" ? "Gemini" : engine === "fallback" ? "Local fallback" : engine === "local" ? "Local mode" : "Food assistant"}</small></div>
        <div className="genie-controls">
          {session && <button className="genie-toggle" onClick={() => setExpanded(!expanded)} aria-expanded={expanded}>
            <ShoppingBag size={16} />{cart?.count ?? 0} · ₹{cart?.total ?? 0}<ChevronDown size={14} /></button>}
          {session && <button className="genie-circle" disabled={busy} aria-label="New chat" title="New chat" onClick={() => { consume(); reset(); }}><RotateCcw size={18} /></button>}
          <button className="genie-circle" disabled={busy} aria-label="Close Genie" onClick={close}><X size={20} /></button>
        </div>
      </div>
      <div className="genie-main">
        <div className="genie-conversation">
          <div className="genie-feed" ref={list} role="log" aria-label="Conversation">
            {!messages.length && <div className="genie-hello">
              <img src="/genie.svg" alt="" />
              <h2>{question ? <>Let’s find <em>your meal.</em></> : <>What are you <em>craving?</em></>}</h2>
              {question && <blockquote>{question}</blockquote>}
              <p>{session ? "Tell me your budget, timing or favourite dish. I’ll check the menu in " + city + "." : "Explore " + city + " as a guest for one hour with a ₹500 budget, or sign in for your saved preferences."}</p>
              {session && !question && <div className="genie-chips">{mealIdeas().map(s => <button key={s.label} onClick={() => send(s.text)}><s.icon size={16} />{s.label}</button>)}</div>}
            </div>}
            {messages.map((m, i) => {
              const current = i === messages.length - 1;
              const active = current && !busy;
              const latestCard = m.order && !messages.slice(i + 1).some(next => next.order?.order_id === m.order?.order_id);
              const order = latestCard ? (live?.order_id === m.order?.order_id ? live : m.order) : undefined;
              return <div className="genie-turn" key={i}>
                <p className="genie-question">{m.question}</p>
                <div className="genie-answer"><img src="/genie.svg" alt="Genie" /><div>
                  {!!m.tools.length && <details className="genie-trace"><summary>{toolNames[m.tools.at(-1)!.name]} · {m.tools.length} tool {m.tools.length === 1 ? "call" : "calls"} <ChevronDown size={13} /></summary>
                    {m.tools.map((tool, j) => <div key={j}>{tool.failed ? <X size={13} /> : <Check size={13} />}
                      <span>{toolNames[tool.name]} · {tool.detail}<small>{tool.name}</small></span></div>)}</details>}
                  {m.text && <p className={m.failed ? "genie-error" : ""}>{m.text}</p>}
                  {busy && current && !m.text && <span className="genie-wait" role="status"><i /><i /><i />{m.tools.length ? "Checking the details…" : "Checking local menus…"}</span>}
                  {active && m.alternativeLabel && <div className="genie-next">
                    <button onClick={() => send("Show alternatives")}>{m.alternativeLabel}</button>
                    <button onClick={() => send("No thanks")}>No thanks</button>
                  </div>}
                  {m.choices?.map((choice, index) => <button className="genie-pick" key={choice.id} disabled={!active}
                    onClick={() => send("Add " + ["first", "second", "third"][index])}>
                    <DishArt name={choice.name} /><span><strong>{choice.name}</strong>
                      <small>{choice.restaurant} · {choice.minutes} min · Spice {choice.spice}/5</small>
                      <small>{choice.quantity > 1 ? choice.quantity + " × ₹" + choice.price + " · " : ""}₹{choice.quantity * choice.price}
                        {choice.allergens.length ? " · Contains " + choice.allergens.join(", ").replaceAll("_", " ") : ""}</small></span>
                    {active && <Plus size={18} />}</button>)}
                  {m.review && <Review meals={meals} review={m.review} send={send} active={active} />}
                  {order && <Progress order={order} active={active} send={send} />}
                </div></div>
              </div>;
            })}
            {trackingFailed && <button className="link" disabled={busy} onClick={() => send("Track order")}>Retry live tracking</button>}
          </div>
          <div className="genie-bottom">
            {session ? <form onSubmit={e => { e.preventDefault(); void send(text); }}>
              <input ref={input} aria-label="Message Genie" placeholder="Ask for a dish or change your bag…" maxLength={500}
                value={text} onChange={e => setText(e.target.value)} autoComplete="off" />
              <button type="submit" aria-label="Send message" disabled={busy || !text.trim()}><ArrowUp size={22} /></button>
            </form> : <>
              {failure && <div className="warning" role="alert">{failure}</div>}
              <div className="chat-auth"><button className="primary" disabled={busy || connecting} onClick={demo}>
                {connecting ? "Connecting…" : busy ? "Opening…" : "Try as guest"}</button>
                <button className="link" disabled={busy} onClick={login}>Sign in</button></div>
            </>}
            <small>{engine !== "local" ? "Messages may go to Gemini · " : ""}Simulated orders only · No payment or real delivery</small>
          </div>
        </div>
        <aside aria-label="Live bag" className={"genie-bag" + (expanded ? " expanded" : "")}>
          <h3><ShoppingBag size={20} />Your bag <span>{cart?.count ?? 0}</span></h3>
          {cart?.count ? <>
            <p><strong>{cart.items[0]?.restaurant}</strong><small><Clock3 size={13} /> {cart.etaMinutes} min estimate</small></p>
            {cart.items.map(item => <div key={item.dishId} className="genie-line"><DishArt name={item.name} />
              <span>{item.name}<small>{item.quantity} × ₹{item.price}</small></span><b>₹{item.subtotal}</b></div>)}
            <div className="genie-total">Total <b>₹{cart.total}</b></div>
            {cart.overBudget && <small className="genie-error">₹{cart.total - session!.profile.budget} over budget</small>}
            <button className="genie-review" disabled={busy} onClick={() => send("Review bag")}>Review bag</button>
          </> : <div className="genie-empty"><Illustration cell={13} /><strong>Your bag is empty</strong><small>Items you add will appear here.</small></div>}
          {session && <div className="genie-profile"><p><MapPin size={15} /> {session.profile.city} · ₹{session.profile.budget} budget</p>
            <small>{{ veg: "Vegetarian", nonveg: "All dishes", jain: "Jain", eggetarian: "Eggetarian" }[session.profile.diet]}
              {session.profile.allergens.length ? " · No " + session.profile.allergens.join(", ").replaceAll("_", " ") : ""}</small>
            <button className="link" onClick={orders} disabled={busy}>My orders</button></div>}
        </aside>
      </div>
    </div>
  </dialog>;
}
