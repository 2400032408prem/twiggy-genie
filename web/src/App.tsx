import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Check, ChevronDown, Heart, MapPin, Minus, Plus, Search, ShoppingBag, X } from "lucide-react";
import { cities, featuredMeals, fetchMeals, photoIndex, type Meal } from "./catalogue";
import { FoodMark, FoodPhoto, Hero, Stats } from "./Hero";
import { Menu } from "./Menu";

function Modal({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const current = dialog.current!;
    current.showModal();
    return () => current.close();
  }, []);
  return <dialog ref={dialog} aria-label={title} onCancel={close}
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

type Page = "city" | "bag" | "saved" | Meal | null;
type Bag = Record<string, number>;

export function App() {
  const [city, setCity] = useLocal("twiggy.city", cities[0]!);
  const [saved, setSaved] = useLocal<string[]>("twiggy.saved", []);
  const [bag, setBag] = useLocal<Bag>("twiggy.draft", {});
  const [page, setPage] = useState<Page>(null);
  const [meals, setMeals] = useState<Meal[]>([]);
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const [atMenu, setAtMenu] = useState(false);
  const menu = useRef<HTMLElement>(null);
  const featured = useMemo(() => featuredMeals(meals), [meals]);

  useEffect(() => {
    const request = new AbortController();
    setError(false);
    setMeals([]);
    fetchMeals(city, request.signal)
      .then(items => { if (!request.signal.aborted) setMeals(items); })
      .catch(() => { if (!request.signal.aborted) setError(true); });
    return () => request.abort();
  }, [city, reload]);

  useEffect(() => {
    const update = () => setAtMenu((menu.current?.getBoundingClientRect().top ?? Infinity) <= 72);
    update();
    window.addEventListener("scroll", update, { passive: true });
    return () => window.removeEventListener("scroll", update);
  }, []);

  const favourites = meals.filter(m => saved.includes(m.id));
  const draft = meals.filter(m => bag[m.id]);
  const count = draft.reduce((n, m) => n + bag[m.id]!, 0);
  const total = draft.reduce((n, m) => n + m.price * bag[m.id]!, 0);
  const toggle = (id: string) => setSaved(old => old.includes(id) ? old.filter(v => v !== id) : [...old, id]);
  function adjust(id: string, by: number) {
    setBag(old => {
      const next = { ...old, [id]: (old[id] ?? 0) + by };
      if (!next[id]) delete next[id];
      return next;
    });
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
  const meal = typeof page === "object" ? page : null;
  const differentKitchen = meal && draft[0] && draft[0].restaurant_id !== meal.restaurant_id;

  return <>
    <header className={atMenu ? "in-menu" : ""}>
      <button className="brand" onClick={() => window.scrollTo({ top: 0 })}>
        <img src="/genie.svg" alt="" />Twiggy <em>Genie</em>
      </button>
      <nav aria-label="Main">
        <button className={!atMenu ? "active" : ""} onClick={() => window.scrollTo({ top: 0 })}>Discover</button>
        <button className={atMenu ? "active" : ""} onClick={browse}>Menu</button>
        <button onClick={() => setPage("saved")}>Saved{favourites.length ? ` (${favourites.length})` : ""}</button>
      </nav>
      <div className="actions">
        <button className="city" onClick={() => setPage("city")}><MapPin />{city}<ChevronDown /></button>
        <button className="mobile-saved" aria-label="Saved dishes" onClick={() => setPage("saved")}><Heart /></button>
        <button className="bag" aria-label={`Bag, ${count} items`} onClick={() => setPage("bag")}>
          <ShoppingBag /> <span>Bag</span><b>{count}</b>
        </button>
      </div>
    </header>
    <main>
      <Hero key={city} featured={featured} open={setPage} browse={browse} error={error} retry={() => setReload(n => n + 1)} />
      <section id="menu" ref={menu}>
        <Menu key={city} meals={meals} city={city} saved={saved} toggle={toggle} open={setPage}
          error={error} retry={() => setReload(n => n + 1)} />
      </section>
    </main>
    {page === "city" && <Modal title="Choose your city" close={() => setPage(null)}>
      <p>Menus, saved dishes and your draft bag are specific to each city.</p>
      {cities.map(c => <button className="city-row" key={c} onClick={() => pickCity(c)}>
        <MapPin size={18} />{c}{c === city && <Check size={20} />}</button>)}
    </Modal>}
    {page === "saved" && <Modal title="Saved dishes" close={() => setPage(null)}>
      {favourites.length === 0 && <p>Tap a heart in the menu to save a dish in {city}.</p>}
      {favourites.map(m => <div key={m.id} className="line">
        <button onClick={() => setPage(m)}>{m.name}<small>{m.place.name} · ₹{m.price}</small></button>
        <button aria-label={`Unsave ${m.name}`} onClick={() => toggle(m.id)}><Heart fill="currentColor" /></button>
      </div>)}
      <button className="primary" onClick={browse}><Search size={18} />Browse menu</button>
    </Modal>}
    {meal && <Modal title="Dish details" close={() => setPage(null)}>
      {photoIndex(meal) >= 0 && <div className="detail-art"><FoodPhoto index={photoIndex(meal)} /></div>}
      <h3><FoodMark meal={meal} /> {meal.name}</h3>
      <p>{meal.place.name} · {meal.place.city} · {meal.place.cuisine}</p>
      <Stats meal={meal} />
      <dl>
        <div><dt>Diet</dt><dd>{meal.jain_friendly ? "Vegetarian · Jain-friendly" : { veg: "Vegetarian", egg: "Egg", nonveg: "Non-vegetarian" }[meal.veg_type]}</dd></div>
        <div><dt>Spice level</dt><dd>{meal.spice_level} / 5</dd></div>
        <div><dt>Listed allergens</dt><dd>{meal.allergens.map(a => a.replace("_", " ")).join(", ") || "None listed"}</dd></div>
      </dl>
      {differentKitchen && <p>Your bag has dishes from {draft[0]?.place.name}. Remove those items to switch restaurants.</p>}
      <div className="row">
        <button className="round" aria-label="Save dish" aria-pressed={saved.includes(meal.id)} onClick={() => toggle(meal.id)}>
          <Heart fill={saved.includes(meal.id) ? "currentColor" : "none"} /></button>
        <button className="primary" onClick={() => { if (!differentKitchen) adjust(meal.id, 1); setPage("bag"); }}>
          {differentKitchen ? "View bag" : `Add to bag · ₹${meal.price}`}</button>
      </div>
    </Modal>}
    {page === "bag" && <Modal title="Your bag" close={() => setPage(null)}>
      {draft.length ? <>
        <p>{draft[0]?.place.name} · {city}</p>
        {draft.map(m => <div className="line" key={m.id}>
          <button onClick={() => setPage(m)}>{m.name}<small>₹{m.price * bag[m.id]!}</small></button>
          <div className="stepper"><button aria-label={`Remove one ${m.name}`} onClick={() => adjust(m.id, -1)}><Minus /></button>
            {bag[m.id]}<button aria-label={`Add one ${m.name}`} onClick={() => adjust(m.id, 1)}><Plus /></button></div>
        </div>)}
        <div className="row"><h3>Subtotal</h3><h3>₹{total}</h3></div>
        <p>This draft is saved on this device. Checkout isn’t available yet.</p>
      </> : <p>Your {city} bag is empty. Pick a dish to get started.</p>}
      <button className="primary" onClick={browse}>Explore menu</button>
    </Modal>}
  </>;
}
