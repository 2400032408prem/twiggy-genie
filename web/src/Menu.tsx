import { useMemo, useState } from "react";
import { ChevronDown, Heart, Search, SlidersHorizontal, X } from "lucide-react";
import { fitsProfile } from "../../src/search";
import type { Allergen, City, Diet } from "../../src/catalogue";
import { allergenNames, featuredMeals, photoIndex, type Meal } from "./catalogue";
import { FoodMark, FoodPhoto, Stats } from "./Hero";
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
};

export function Menu({ meals, city, saved, toggle, open, error, loading, profile, retry }: MenuProps) {
  const [query, setQuery] = useState("");
  const [diet, setDiet] = useState<Diet>("nonveg");
  const [budget, setBudget] = useState(false);
  const [fast, setFast] = useState(false);
  const [allergens, setAllergens] = useState<Allergen[]>([]);
  const [expanded, setExpanded] = useState(false);
  const [limit, setLimit] = useState(12);
  function clear() {
    setQuery(""); setDiet("nonveg"); setFast(false); setBudget(false); setAllergens([]); setLimit(12);
  }
  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    const filtered = meals.filter(m => {
      const text = `${m.name} ${m.place.name} ${m.place.cuisine}`.toLowerCase();
      return text.includes(q) && fitsProfile(m, { diet, allergens })
        && (!budget || m.price < 300) && (!fast || m.eta_minutes <= 30);
    });
    const picks = featuredMeals(filtered);
    return [...picks, ...filtered.filter(m => !picks.includes(m)).sort((a, b) => a.eta_minutes - b.eta_minutes)];
  }, [meals, query, diet, budget, fast, allergens]);
  return <div className="menu-inner">
    <div className="menu-head">
      <h2>On the <em>menu.</em></h2>
      <label className="search"><Search />
        <input aria-label="Search menu" type="search" value={query} placeholder="Dish, restaurant or cuisine"
          onChange={e => { setQuery(e.target.value); setLimit(12); }} />
      </label>
    </div>
    <div className="filters">
      <label className="diet">
        <select aria-label="Diet" value={diet} onChange={e => setDiet(e.target.value as Diet)}>
          <option value="nonveg">{profile ? "All matches" : "All diets"}</option><option value="veg">Vegetarian</option>
          <option value="jain">Jain</option><option value="eggetarian">Eggetarian</option>
        </select><ChevronDown />
      </label>
      <button aria-pressed={budget} onClick={() => setBudget(!budget)}>Under ₹300</button>
      <button aria-pressed={fast} onClick={() => setFast(!fast)}>Within 30 min</button>
      <button aria-expanded={expanded} aria-controls="exclusions" onClick={() => setExpanded(!expanded)}>
        <SlidersHorizontal />Allergens{allergens.length > 0 && ` (${allergens.length})`}
      </button>
      {(query || diet !== "nonveg" || fast || budget || allergens.length > 0) &&
        <button className="clear" onClick={clear}><X /> Reset</button>}
    </div>
    <div id="exclusions" hidden={!expanded}>Exclude dishes containing
      <div className="filters">{allergenNames.map(a =>
        <button key={a} disabled={profile?.allergens.includes(a)} aria-pressed={allergens.includes(a) || !!profile?.allergens.includes(a)}
          onClick={() => setAllergens(current => current.includes(a) ? current.filter(v => v !== a) : [...current, a])}>
          {a.replace("_", " ")}</button>)}</div>
    </div>
    {profile && <p>{dietNames[profile.diet]}
      {profile.allergens.length > 0 && " · Excluding " + profile.allergens.map(a => a.replace("_", " ")).join(", ")}
      {" · "}₹{profile.budget} budget</p>}
    {error ? <p>Couldn’t load the menu. <button className="retry" onClick={retry}>Try again</button></p>
      : loading ? <p>Finding dishes…</p>
      : !meals.length ? <p>No dishes in {city} match your preferences.</p>
      : <>
        <p aria-live="polite">{matches.length ? `${matches.length} ${matches.length === 1 ? "dish" : "dishes"} in ${city}`
          : `No matches in ${city}. Try another dish or a different delivery time.`}</p>
        <div className="grid">
          {matches.slice(0, limit).map(m => <article key={m.id}>
            <button className="meal" onClick={() => open(m)}>
              <FoodPhoto index={photoIndex(m)} />
              <span className="meal-copy">
                <small><FoodMark meal={m} />{m.place.name}</small>
                <strong>{m.name}</strong>
                <Stats meal={m} />
              </span>
            </button>
            <button className="save" aria-label={`Save ${m.name} from ${m.place.name}`}
              aria-pressed={saved.includes(m.id)} onClick={() => toggle(m.id)}>
              <Heart fill={saved.includes(m.id) ? "currentColor" : "none"} />
            </button>
          </article>)}
        </div>
        {limit < matches.length && <button className="more" onClick={() => setLimit(n => n + 12)}>Show more dishes</button>}
      </>}
  </div>;
}
