import { useEffect, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Compass, Heart, MapPin, ReceiptText, Search, ShoppingBag, UserRound, X } from "lucide-react";
import { cities, featuredMeal, fetchMeals, type Meal } from "./catalogue";
import { DishPhoto, FoodMark, Hero, Illustration, Stats } from "./Hero";
import { Menu } from "./Menu";
import { AccountForm } from "./AccountForm";
import { Bag } from "./Bag";
import { Genie } from "./Genie";
import { OrderHistory, Review, Tracker, type Placement } from "./Orders";
import type { Preview, TrackedOrder } from "../../src/order-types";
import { ApiError, changeSession, request, type Change, type Session } from "./api";

function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const current = dialog.current!;
    current.showModal();
    return () => current.close();
  }, []);
  return <dialog ref={dialog} aria-label={title} onCancel={e => { e.preventDefault(); close(); }}
    onClick={e => { if (e.target === e.currentTarget) close(); }}>
    <div className="sheet">
      <div className="row"><h2>{title}</h2><button aria-label="Close" className="round" onClick={close}><X /></button></div>
      {children}
    </div>
  </dialog>;
}

function useLocal<T,>(key: string, initial: T) {
  const [value, set] = useState<T>(() => {
    try { return JSON.parse(localStorage.getItem(key) ?? "null") ?? initial; }
    catch { return initial; }
  });
  useEffect(() => {
    try { localStorage.setItem(key, JSON.stringify(value)); }
    catch { /* When browser storage is blocked, keep this session in memory. */ }
  }, [key, value]);
  return [value, set] as const;
}

type Page = "city" | "bag" | "saved" | "account" | "signup" | "review" | "orders" | "tracking" | "genie" | Meal | null;

export function App() {
  const [session, setSession] = useState<Session | null>();
  const [offline, setOffline] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [resume, setResume] = useState<string | null>(null);
  const [question, setQuestion] = useState("");
  function refresh() {
    setQuestion("");
    setResume(null);
    setSession(undefined);
    setOffline(false);
    setAttempt(old => old + 1);
  }
  useEffect(() => {
    const requestController = new AbortController();
    const { signal } = requestController;
    request<Session | null>("/auth/session", { signal }).then(data => {
      if (!signal.aborted) setSession(data);
    }).catch(error => {
      if (signal.aborted) return;
      if (error instanceof ApiError && error.code === "UNAUTHORIZED") setSession(null);
      else setOffline(true);
    });
    return () => requestController.abort();
  }, [attempt]);
  // Recreate all local UI state at account and preference boundaries, never on a quantity edit.
  return <Storefront key={JSON.stringify([session?.id, session?.profile])} session={session ?? null}
    connecting={session === undefined} offline={offline} question={question} setQuestion={setQuestion} resume={resume} refresh={refresh} update={(next, dish) => {
      if (dish !== "genie") setQuestion("");
      setResume(dish);
      setSession(next);
    }} />;
}

type StoreProps = {
  question: string;
  setQuestion: (value: string) => void;
  connecting: boolean;
  offline: boolean;
  session: Session | null;
  resume: string | null;
  update: (session: Session | null, resume: string | null) => void;
  refresh: () => void;
};

function Storefront({ session, update, resume, refresh, connecting, offline, question, setQuestion }: StoreProps) {
  const [guestCity, setCity] = useLocal("twiggy.city", cities[0]!);
  const city = session?.profile.city ?? guestCity;
  const [saved, setSaved] = useLocal<string[]>(session ? "twiggy.saved." + session.id : "twiggy.saved", []);
  const [page, show] = useState<Page>(resume === "bag" || resume === "genie" || resume === "orders" ? resume : null);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [tracking, setTracking] = useState<TrackedOrder>();
  const [failure, setFailure] = useState("");
  const pending = useRef<string | null>(null);
  const returnTo = useRef(resume);
  const [meals, setMeals] = useState<Meal[]>([]);
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(true);
  const [reload, setReload] = useState(0);
  const [atMenu, setAtMenu] = useState(false);
  const menu = useRef<HTMLElement>(null);
  const [query, setQuery] = useState("");
  const search = useRef<HTMLInputElement>(null);
  const [searching, setSearching] = useState(false);
  const [menuVersion, setMenuVersion] = useState(0);
  function startSearch() {
    setSearching(true);
    window.requestAnimationFrame(() => search.current?.focus());
  }
  function closeSearch() {
    setSearching(false);
    setQuery("");
  }
  function home() {
    closeSearch();
    setMenuVersion(n => n + 1);
    window.scrollTo({ top: 0 });
  }
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey || document.querySelector("dialog[open]")) return;
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
      event.preventDefault();
      startSearch();
    }
    window.addEventListener("keydown", shortcut);
    return () => window.removeEventListener("keydown", shortcut);
  }, []);
  const signedIn = Boolean(session);

  useEffect(() => {
    const request = new AbortController();
    setError(false);
    setMeals([]);
    setLoading(true);
    fetchMeals(city, request.signal, signedIn)
      .then(items => {
        if (request.signal.aborted) return;
        setMeals(items);
        const id = returnTo.current;
        returnTo.current = null;
        if (id && id !== "bag" && id !== "genie" && id !== "orders") {
          const selected = items.find(m => m.id === id);
          show(selected ?? "bag");
          if (!selected) setFailure("This dish is unavailable for your city or preferences. Choose another from the menu.");
        }
      })
      .catch(() => { if (!request.signal.aborted) setError(true); })
      .finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [city, reload, signedIn]);

  useEffect(() => {
    // Refresh on return from another tab if an account or bag changed there.
    const controller = new AbortController();
    async function recheck() {
      try {
        const state = await request<Session | null>("/auth/session", { signal: controller.signal });
        if (!controller.signal.aborted && (state?.id !== session?.id || state?.revision !== session?.revision)) refresh();
      } catch (error) {
        if (!controller.signal.aborted && error instanceof ApiError && error.code === "UNAUTHORIZED" && session) refresh();
      }
    }
    if (!busy && !connecting) window.addEventListener("focus", recheck);
    return () => { controller.abort(); window.removeEventListener("focus", recheck); };
  }, [session, busy, refresh, connecting]);

  useEffect(() => {
    const update = () => setAtMenu((menu.current?.getBoundingClientRect().top ?? Infinity) <= 132);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  const favourites = meals.filter(m => saved.includes(m.id));
  const count = session?.cart.count ?? 0;
  const bagLabel = `Bag, ${count} ${count === 1 ? "item" : "items"}`;
  const toggle = (id: string) => setSaved(old => old.includes(id) ? old.filter(v => v !== id) : [...old, id]);
  function setPage(next: Page) {
    if (busy) return;
    setFailure("");
    if (next !== "genie" && next !== "account" && next !== "signup") setQuestion("");
    if (next !== "account" && next !== "signup") pending.current = null;
    show(next);
  }
  async function edit(change: Change, nextPage?: Page) {
    if (busy) return false;
    if (connecting) {
      setFailure(offline ? "Ordering is offline. Reconnect to continue." : "Connecting to your account. Try again in a moment.");
      return false;
    }
    setBusy(true);
    setFailure("");
    try {
      const next = await changeSession(change, session);
      update(next, !session && next ? pending.current : null);
      if (nextPage !== undefined) show(nextPage);
      return true;
    } catch (error) {
      if (error instanceof ApiError && ["STALE_VERSION", "UNAUTHORIZED"].includes(error.code)) {
        refresh();
      } else {
        setFailure(error instanceof ApiError ? error.message : "Couldn’t reach Twiggy. Check your connection and try again.");
      }
      return false;
    } finally { setBusy(false); }
  }
  async function checkout(approval?: { confirmationId: string; acceptOverBudget: boolean }) {
    if (busy || !session) return;
    setBusy(true);
    setFailure("");
    try {
      if (!approval) {
        const review = await changeSession<Preview>({ path: "/orders/preview", method: "POST", body: {} }, session);
        setPreview(review);
        show("review");
        return;
      }
      const result = await changeSession<Placement>({ path: "/orders/place", method: "POST", body: approval }, session);
      if (result.kind === "second") {
        setPreview(result.preview);
      } else {
        setPreview(undefined);
        update(result.session, null);
        setTracking(result.order);
        show("tracking");
      }
    } catch (error) {
      if (error instanceof ApiError && ["STALE_VERSION", "UNAUTHORIZED"].includes(error.code)) {
        refresh();
      } else {
        if (approval) show("bag");
        setFailure(error instanceof ApiError ? error.message : approval
          ? "Couldn’t verify the result. Check My orders before trying again." : "Couldn’t load your review. Please try again.");
      }
    } finally { setBusy(false); }
  }
  function browse() {
    setPage(null);
    menu.current?.scrollIntoView({ block: "start" });
  }
  function pickCity(next: typeof city) {
    if (city !== next) {
      setMeals([]);
      setCity(next);
    }
    setPage(null);
  }
  function ask(prompt = "") {
    if (busy) return;
    setQuestion(prompt);
    setPage("genie");
  }
  function demo() {
    void edit({ path: "/auth/demo", method: "POST", body: { city } });
  }
  function add(meal: Meal) {
    if (!session) { pending.current = meal.id; setPage("account"); return; }
    if (session.cart.items.length && session.cart.items[0]!.restaurantId !== meal.restaurant_id) {
      setPage(meal);
      return;
    }
    setPage("bag");
    void edit({ path: "/cart/items", method: "POST", body: { dishId: meal.id } });
  }
  const meal = typeof page === "object" ? page : null;
  const firstItem = session?.cart.items[0];
  const differentKitchen = meal && firstItem && firstItem.restaurantId !== meal.restaurant_id;
  const warning = failure && <div className="warning" role="alert">{failure}</div>;

  return <>
    <header className="topbar">
      <div className="top-inner">
        <button className="brand" aria-label="Twiggy Genie" onClick={home}>
          <img src="/genie.svg" alt="" />Twiggy<em>Genie</em>
        </button>
        <button className="city" onClick={() => setPage(session ? "account" : "city")}>
          <MapPin /><span><small>Deliver to</small><strong>{city}<ChevronDown /></strong></span>
        </button>
        <nav className="actions" aria-label="Main">
          <button className="nav-icon" aria-expanded={searching} aria-label="Search menu" onClick={searching ? closeSearch : startSearch}>
            <Search /><span>Search</span></button>
          <button className="nav-icon desktop" aria-label="Saved dishes" onClick={() => setPage("saved")}>
            <Heart className={favourites.length ? "liked" : ""} /><span>Saved</span></button>
          <button className="nav-icon desktop" aria-label="My orders" onClick={() => setPage("orders")}>
            <ReceiptText /><span>Orders</span></button>
          <button className="account" aria-label={session ? "Your profile" : "Sign in"} onClick={() => setPage("account")}>
            <UserRound /><span>{session ? (session.email ? "Profile" : "Guest") : "Sign in"}</span>
          </button>
          <button className="bag desktop" aria-label={bagLabel} onClick={() => setPage("bag")}>
            <ShoppingBag />Bag <b>{count}</b>
          </button>
        </nav>
      </div>
      {searching && <div className="search-tray"><div className="search">
        <Search size={20} />
        <input ref={search} aria-label="Search menu" type="search" value={query} placeholder="Search dishes, restaurants or cuisines"
          onChange={e => { setQuery(e.target.value); if (!atMenu) browse(); }}
          onKeyDown={e => {
            if (e.key === "Enter") { browse(); search.current?.blur(); }
            if (e.key === "Escape") { e.preventDefault(); closeSearch(); }
          }} />
        <button aria-label="Close search" onClick={closeSearch}><X size={19} /></button>
      </div></div>}
    </header>
    <nav className="mobile-nav" aria-label="Mobile menu">
      <button onClick={home}><Compass />Explore</button>
      <button onClick={() => setPage("saved")}><Heart className={favourites.length ? "liked" : ""} />Saved</button>
      <button onClick={() => ask()} className="mobile-genie"><img src="/genie.svg" alt="" />Ask Genie</button>
      <button onClick={() => setPage("orders")}><ReceiptText />Orders</button>
      <button aria-label={bagLabel} onClick={() => setPage("bag")}><ShoppingBag />Bag{count > 0 && <b>{count}</b>}</button>
    </nav>
    <main className="shop">
      {offline && <div className="offline" role="status">You can browse while ordering reconnects.
        <button className="link" onClick={refresh}>Reconnect</button></div>}
      <Hero ask={ask} featured={featuredMeal(meals)} open={setPage} />
      <section id="menu" ref={menu}>
        <Menu key={city + menuVersion} query={query} resetQuery={() => setQuery("")} add={add} busy={busy} meals={meals} city={city} saved={saved} toggle={toggle} open={setPage}
          error={error} loading={loading} profile={session?.profile} retry={() => setReload(n => n + 1)} />
      </section>
      <footer><span><img src="/genie.svg" alt="" />Twiggy Genie</span>Simulated delivery · No payment or real orders<button onClick={home}>Back to top ↑</button></footer>
    </main>
    {atMenu && <button className="genie-float" onClick={() => ask()}><img src="/genie.svg" alt="" />Ask Genie</button>}
    <Genie meals={meals} question={question} consume={() => setQuestion("")} demo={() => { pending.current = "genie"; demo(); }} connecting={connecting} failure={failure} open={page === "genie"} city={city} session={session} close={() => setPage(null)}
      login={() => { pending.current = "genie"; setPage("account"); }} orders={() => setPage("orders")}
      update={next => update(next, null)} refresh={refresh} busy={busy} setBusy={setBusy} />
    {(page === "account" || page === "signup") && <Modal title={session ? "Your profile" : page === "signup" ? "Join Twiggy" : "Welcome back"} close={() => setPage(null)}>
      {!session && !offline && !connecting && <div className="guest-intro">
        <button className="primary" disabled={busy} onClick={demo}>Continue as guest</button>
        <small>Try a one-hour demo in {city}. No email or payment needed.</small>
      </div>}
      {connecting ? <><p role="status">{offline ? "Ordering is offline." : "Connecting to your account…"}</p>
        {offline && <button className="primary" onClick={refresh}>Reconnect</button>}</> :
      <AccountForm session={session} city={city} signup={page === "signup"} busy={busy} error={failure}
        switchMode={() => setPage(page === "account" ? "signup" : "account")} submit={change => void edit(change, null)} />}
    </Modal>}
    {page === "city" && <Modal title="Choose your city" close={() => setPage(null)}>
      <p>Menus and saved dishes are specific to each city.</p>
      {cities.map(c => <button className="city-row" key={c} onClick={() => pickCity(c)}>
        <MapPin size={18} />{c}{c === city && <Check size={20} />}</button>)}
    </Modal>}
    {page === "saved" && <Modal title="Saved dishes" close={() => setPage(null)}>
      {favourites.length === 0 && <div className="empty"><Illustration cell={15} /><h3>Keep your favourites here</h3><p>Tap a heart on any dish in {city} to save it.</p></div>}
      {favourites.map(m => <div key={m.id} className="line">
        <span className="saved-thumb"><DishPhoto name={m.name} /></span><button className="saved-name" onClick={() => setPage(m)}>{m.name}<small>{m.place.name} · ₹{m.price}</small></button>
        <button aria-label={`Unsave ${m.name}`} onClick={() => toggle(m.id)}><Heart fill="currentColor" /></button>
      </div>)}
      <button className="primary" onClick={browse}><Search size={18} />Browse menu</button>
    </Modal>}
    {meal && <Modal title="Dish details" close={() => setPage(null)}>
      <div className="detail-art"><DishPhoto name={meal.name} /></div>
      <h3><FoodMark meal={meal} /> {meal.name}</h3>
      <p>{meal.place.name} · {meal.place.city} · {meal.place.cuisine}</p>
      <Stats meal={meal} />
      <dl>
        <div><dt>Diet</dt><dd>{meal.jain_friendly ? "Vegetarian · Jain-friendly" : { veg: "Vegetarian", egg: "Egg", nonveg: "Non-vegetarian" }[meal.veg_type]}</dd></div>
        <div><dt>Spice level</dt><dd>{meal.spice_level} / 5</dd></div>
        <div><dt>Listed allergens</dt><dd>{meal.allergens.map(a => a.replace("_", " ")).join(", ") || "None listed"}</dd></div>
      </dl>
      {differentKitchen && <p>Your bag has dishes from {firstItem.restaurant}. Remove those items to switch restaurants.</p>}
      {warning}
      <div className="row">
        <button className="round" aria-label="Save dish" aria-pressed={saved.includes(meal.id)} onClick={() => toggle(meal.id)}>
          <Heart fill={saved.includes(meal.id) ? "currentColor" : "none"} /></button>
        <button className="primary" disabled={busy} onClick={() => {
          if (!session) { pending.current = meal.id; setPage("account"); }
          else if (differentKitchen) setPage("bag");
          else void edit({ path: "/cart/items", method: "POST", body: { dishId: meal.id } }, "bag");
        }}>
          {!session ? "Continue to add" : differentKitchen ? "View bag" : `Add to bag · ₹${meal.price}`}</button>
      </div>
    </Modal>}
    {page === "bag" && <Modal title="Your bag" close={() => setPage(null)}>
      {warning}
      {session ? <Bag session={session} meals={meals} busy={busy} browse={browse} edit={edit} clearError={() => setFailure("")}
        checkout={() => void checkout()} history={() => setPage("orders")} />
        : <><div className="empty"><Illustration cell={13} /><h3>Ready for your first pick?</h3><p>Browse the menu or sign in to see your saved bag.</p></div>
          <button className="link" onClick={browse}>Explore menu</button>
          <button className="primary" onClick={() => { pending.current = "bag"; setPage("account"); }}>Continue</button></>}
    </Modal>}
    {page === "review" && preview && <Modal key={preview.confirmationId}
      title={preview.stage === "second" ? "Confirm once more" : "Review order"} close={() => setPage("bag")}>
      <Review preview={preview} busy={busy} back={() => setPage("bag")} confirm={checkout} />
    </Modal>}
    {page === "orders" && !session && <Modal title="My orders" close={() => setPage(null)}>
      <div className="empty"><Illustration cell={14} /><h3>Follow your delivery</h3>
        <p>Sign in to track an order or revisit a previous meal.</p></div>
      <button className="primary" onClick={() => { pending.current = "orders"; setPage("account"); }}>Sign in</button>
    </Modal>}
    {page === "orders" && session && <Modal title="My orders" close={() => setPage(null)}>
      <OrderHistory session={session} browse={browse} refresh={refresh} open={order => {
        setTracking(order);
        setPage("tracking");
      }} />
    </Modal>}
    {page === "tracking" && tracking && session && <Modal title="Track order" close={() => setPage(null)}>
      <Tracker initial={tracking} session={session} refresh={refresh} history={() => setPage("orders")}
        busy={busy} setBusy={setBusy} />
    </Modal>}
  </>;
}
