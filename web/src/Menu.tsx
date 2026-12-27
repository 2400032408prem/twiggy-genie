import { useMemo, useState } from "react";
import { ArrowDownUp, ArrowLeft, ChevronDown, ChevronRight, Clock3, Heart, Plus, SlidersHorizontal, Star, X } from "lucide-react";
import { fitsProfile } from "../../src/search";
import type { Allergen, City, Diet } from "../../src/catalogue";
import { allergenNames, dishName, menuCategories, type Meal } from "./catalogue";
import { DishPhoto, FoodMark, Illustration } from "./Hero";
import { dietNames } from "./AccountForm";
import type { Profile } from "../../src/cart";

type MenuProps = {
  meals: Meal[];
  city: City;
  saved: string[];
  toggle: (id: string) => void;
  open: (meal: Meal) => void;
  error: boolean;
  loading: boolean;
  profile?: Profile;
  retry: () => void;
  query: string;
  resetQuery: () => void;
  add: (meal: Meal) => void;
  busy: boolean;
};

const picks = ["Masala Dosa", "Kadai Paneer", "Hyderabadi Chicken Biryani", "Veg Hakka Noodles", "Pav Bhaji",
  "Chole Bhature", "Butter Chicken", "Gulab Jamun", "Paneer Tikka Salad", "Egg Fried Rice", "Pani Puri", "Chilli Paneer"];

function compare(a: Meal, b: Meal) {
  return b.rating - a.rating || a.eta_minutes - b.eta_minutes || a.price - b.price;
}

// Surface variety before repeating a dish from another kitchen. All offers remain accessible.
function recommended(items: Meal[]) {
  const seen = new Set<string>();
  const first: Meal[] = [], rest: Meal[] = [];
  for (const item of items.sort(compare)) {
    const name = dishName(item);
    (seen.has(name) ? rest : first).push(item);
    seen.add(name);
  }
  const rank = (m: Meal) => {
    const position = picks.indexOf(dishName(m));
    return position < 0 ? picks.length : position;
  };
  return first.sort((a, b) => rank(a) - rank(b)).concat(rest);
}

export function Menu({ meals, city, saved, toggle, open, error, loading, profile, retry, query, resetQuery, add, busy }: MenuProps) {
  const [category, selectCategory] = useState("");
  const [diet, setDiet] = useState<Diet>("nonveg");
  const [budget, setBudget] = useState(false);
  const [fast, setFast] = useState(false);
  const [sort, setSort] = useState("recommended");
  const [allergens, setAllergens] = useState<Allergen[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [restaurants, setRestaurants] = useState(false);
  const [kitchen, setKitchen] = useState<Meal["place"]>();
  const [limit, setLimit] = useState(12);
  function clear() {
    resetQuery(); selectCategory(""); setKitchen(undefined); setDiet("nonveg"); setFast(false);
    setBudget(false); setAllergens([]); setLimit(12); setSort("recommended"); setExpanded(false);
  }
  const showPlaces = restaurants && !kitchen;
  const categories = useMemo(() => menuCategories(meals), [meals]);
  const matches = useMemo(() => {
    const terms = query.trim().toLowerCase().split(/\s+/);
    const selected = categories.find(c => c.name === category);
    const filtered = meals.filter(m => {
      const text = `${m.name} ${m.place.name} ${m.place.cuisine}`.toLowerCase();
      return (!kitchen || m.restaurant_id === kitchen.id)
        && (!selected || selected.matches(m))
        && terms.every(term => text.includes(term)) && fitsProfile(m, { diet, allergens })
        && (!budget || m.price < 300) && (!fast || m.eta_minutes <= 30);
    });
    const sorted = sort === "recommended" ? recommended(filtered) : filtered.sort((a, b) => {
      if (sort === "speed") return a.eta_minutes - b.eta_minutes || compare(a, b);
      if (sort === "price") return a.price - b.price || compare(a, b);
      return showPlaces ? b.place.rating - a.place.rating || compare(a, b) : compare(a, b);
    });
    if (!showPlaces) return sorted;
    const seen = new Set<string>();
    return sorted.filter(m => !seen.has(m.restaurant_id) && seen.add(m.restaurant_id));
  }, [meals, categories, query, diet, budget, fast, allergens, category, sort, kitchen, showPlaces]);
  const filterCount = Number(diet !== "nonveg") + Number(fast) + Number(budget) + allergens.length;
  const filtered = Boolean(query || category || filterCount || kitchen);
  const single = showPlaces ? "restaurant" : "dish";
  const noun = showPlaces ? "restaurants" : "dishes";
  return <>
    {loading && <div className="categories pending" role="status" aria-label="Loading categories" />}
    {categories.length > 0 && <div className="categories" role="group" aria-label="Browse by category">
      {[{ name: "", image: 0 }, ...categories].map(({ name, image }) =>
        <button key={name} aria-pressed={category === name}
          onClick={e => {
            resetQuery(); setKitchen(undefined); selectCategory(category === name ? "" : name); setLimit(12);
            e.currentTarget.scrollIntoView({ block: "nearest", inline: "center" });
          }}>
          <Illustration cell={image} /><span>{name || "All dishes"}</span>
        </button>)}
    </div>}
    <div className="menu-head">
      <div className="menu-title">
        {kitchen ? <button className="back" onClick={() => setKitchen(undefined)}><ArrowLeft size={19} />All restaurants</button>
          : <h2>{query ? "Search results" : category || (showPlaces ? "Restaurants near you" : "Popular near you")}</h2>}
        <div className="views" role="group" aria-label="Browse menu">
          {["Dishes", "Restaurants"].map((view, i) => <button key={view} aria-pressed={showPlaces === Boolean(i)}
            onClick={() => { setRestaurants(Boolean(i)); setKitchen(undefined); setLimit(12); }}>{view}</button>)}
        </div>
      </div>
      <div className="filters toolbar">
        <button className="veg-switch" aria-pressed={diet === "veg"} onClick={() => setDiet(diet === "veg" ? "nonveg" : "veg")}>
          <span className="switch" />Veg only</button>
        <label><ArrowDownUp /><select aria-label="Sort by" value={sort} onChange={e => setSort(e.target.value)}>
          <option value="recommended">Sort by</option><option value="rating">Top rated</option>
          <option value="price">Lowest price</option><option value="speed">Fastest</option>
        </select><ChevronDown /></label>
        <button aria-expanded={expanded} aria-controls="exclusions" onClick={() => setExpanded(!expanded)}>
          <SlidersHorizontal />Filters{filterCount > 0 && <b>{filterCount}</b>}
        </button>
      </div>
    </div>
    {kitchen && <h2 className="restaurant-heading">{kitchen.name}</h2>}
    <div id="exclusions" hidden={!expanded}>
      <div className="filters">
        <label>Diet<select aria-label="Diet" value={diet} onChange={e => setDiet(e.target.value as Diet)}>
          <option value="nonveg">{profile ? "All matches" : "All diets"}</option><option value="veg">Vegetarian</option>
          <option value="jain">Jain</option><option value="eggetarian">Eggetarian</option>
        </select><ChevronDown /></label>
        <button aria-pressed={budget} onClick={() => setBudget(!budget)}>Under ₹300</button>
        <button aria-pressed={fast} onClick={() => setFast(!fast)}><Clock3 />Within 30 min</button>
        <button className="clear" onClick={() => setExpanded(false)}><X />Close</button>
      </div>
      Exclude dishes containing
      <div className="filters">{allergenNames.map(a =>
        <button key={a} disabled={profile?.allergens.includes(a)} aria-pressed={allergens.includes(a) || !!profile?.allergens.includes(a)}
          onClick={() => setAllergens(current => current.includes(a) ? current.filter(v => v !== a) : [...current, a])}>
          {a.replace("_", " ")}</button>)}</div>
    </div>
    {profile && <p className="summary preferences">{dietNames[profile.diet]}
      {profile.allergens.length > 0 && " · Excluding " + profile.allergens.map(a => a.replace("_", " ")).join(", ")}
      {" · "}₹{profile.budget} budget</p>}
    {error ? <p>Couldn’t load the menu. <button className="link" onClick={retry}>Try again</button></p>
      : loading ? <div className="grid loading" role="status" aria-label="Finding dishes">{[1,2,3,4].map(n => <i key={n}/>)}</div>
      : !meals.length ? <p>No dishes in {city} match your preferences.</p>
      : <>
        <p className={filtered ? "summary" : "sr-only"} aria-live="polite">{matches.length ? `${matches.length} ${matches.length === 1 ? single : noun} in ${city}`
          : `No matches in ${city}. Try another dish or a different delivery time.`}</p>
        {filtered && <button className="reset-filters" onClick={clear}><X size={14} />Clear filters</button>}
        <div className="grid">
          {matches.slice(0, limit).map(m => {
            const view = () => {
              if (!showPlaces) return open(m);
              setKitchen(m.place); setLimit(12);
              document.getElementById("menu")?.scrollIntoView();
            };
            return <article key={m.id}>
              <button className="meal" onClick={view}>
                <span className="cover"><DishPhoto name={m.name} />
                  <span className="rating"><Star fill="currentColor" size={13} />{(showPlaces ? m.place.rating : m.rating).toFixed(1)}</span>
                  <span className="eta"><Clock3 size={14} />{m.eta_minutes} min</span>
                </span>
                <span className="card-heading">{!showPlaces && <FoodMark meal={m} />}
                  <strong>{showPlaces ? m.place.name : dishName(m)}</strong>
                  {!showPlaces && <b>₹{m.price}</b>}
                </span>
                <small>{showPlaces ? m.place.cuisine + " · " + m.place.city : [m.name.split(" (")[1]?.replace(")", ""), m.place.name].filter(Boolean).join(" · ")}</small>
              </button>
              {showPlaces ? <button className="kitchen-link" onClick={view}>View menu <ChevronRight size={16} /></button> : <>
                <button className="save" aria-label={`Save ${m.name} from ${m.place.name}`}
                  aria-pressed={saved.includes(m.id)} onClick={() => toggle(m.id)}>
                  <Heart size={19} fill={saved.includes(m.id) ? "currentColor" : "none"} />
                </button>
                <div className="price">
                  <button disabled={busy} onClick={() => add(m)} aria-label={`Add ${m.name}`}><Plus size={21} /></button>
                </div>
              </>}
            </article>;
          })}
        </div>
        {limit < matches.length && <button className="more" onClick={() => setLimit(n => n + 12)}>Show more {noun}<ChevronDown size={17} /></button>}
      </>}
  </>;
}
