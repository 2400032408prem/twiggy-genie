import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, Clock3, Star, Utensils } from "lucide-react";
import { dishName, photoIndex, type Meal } from "./catalogue";

export function FoodPhoto({ index }: { index: number }) {
  if (index === 0) return <img className="photo" alt="" src="/images/kadai-paneer.webp" />;
  if (index < 0) return <span className="no-photo"><Utensils /></span>;
  const cell = index - 1;
  const position = `${(cell % 3) * 50}% ${Math.floor(cell / 3) * 50}%`;
  return <span className="photo sprite" style={{ backgroundPosition: position }} aria-hidden="true" />;
}

export function Stats({ meal }: { meal: Meal }) {
  return <span className="stats">
    <strong>₹{meal.price}</strong><i />
    <span><Clock3 />{meal.eta_minutes} min</span><i />
    <span><Star fill="currentColor" />{meal.rating.toFixed(1)}</span>
  </span>;
}

export function FoodMark({ meal }: { meal: Meal }) {
  return <span title={meal.veg_type} aria-label={meal.veg_type} role="img" className={`food-mark ${meal.veg_type}`} />;
}

type HeroProps = {
  featured: Meal[];
  open: (meal: Meal) => void;
  browse: () => void;
  ask: () => void;
  error: boolean;
  loading: boolean;
  retry: () => void;
};

export function Hero({ featured, open, browse, ask, error, loading, retry }: HeroProps) {
  const [index, setIndex] = useState(0);
  const section = useRef<HTMLElement>(null);
  const meal = featured[index % featured.length];

  useEffect(() => {
    const element = section.current!;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    function update() {
      frame = 0;
      const height = element.offsetHeight - window.innerHeight;
      const progress = reduced.matches || height <= 0 ? 0
        : Math.min(1, Math.max(0, -element.getBoundingClientRect().top / height));
      // Separate speeds create depth. Write to CSS instead of rerendering the menu per frame.
      element.style.setProperty("--scroll", String(progress));
      element.style.setProperty("--title", String(Math.max(0, 1 - progress * 2.4)));
      element.style.setProperty("--details", String(Math.min(1, Math.max(0, (progress - 0.33) * 2.6))));
    }
    function schedule() {
      if (!frame) frame = requestAnimationFrame(update);
    }
    update();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", schedule);
    reduced.addEventListener("change", schedule);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      reduced.removeEventListener("change", schedule);
    };
  }, []);

  function change(step: number) {
    setIndex(old => (old + featured.length + step) % featured.length);
  }

  return <section ref={section} className="hero" id="discover" aria-label="Featured dishes">
    <div className="stage">
      <div className="stage-inner">
        <h1><span>Taste</span> <em>magic<span>.</span></em></h1>
        <div className="garnish herb"><FoodPhoto index={9} /></div>
        <div className="garnish chilli"><FoodPhoto index={8} /></div>
        <div className="garnish leaf"><FoodPhoto index={9} /></div>
        {meal ? <>
          <div className="details left" aria-hidden="true">
            <small>{meal.place.cuisine}</small><h2>{dishName(meal)}</h2>
            <p>{meal.place.name} · {meal.place.city}</p>
          </div>
          <button className="hero-plate" aria-label={`View ${meal.name}`} onClick={() => open(meal)}>
            <span className="turn" key={meal.id}><FoodPhoto index={photoIndex(meal)} /></span>
          </button>
          <div className="details right" aria-hidden="true">
            <small>Estimated delivery</small><h2>{meal.eta_minutes} min</h2>
            <p>{meal.prep_minutes} min prep + {meal.eta_minutes - meal.prep_minutes} min travel</p>
          </div>
        </> : <div className="status" role="status">
          {error ? <>Couldn’t load the menu.<button onClick={retry}>Try again</button></>
            : loading ? "Finding dishes…" : "No dishes match your profile in this city."}
        </div>}
      </div>
      <div className="hero-foot">
        {meal && <button className="caption" onClick={() => open(meal)} aria-live="polite">
          <span className="caption-name"><FoodMark meal={meal} />{meal.name}</span>
          <Stats meal={meal} />
        </button>}
        <div className="explore hero-choices">
          <button className="primary" onClick={ask}><img src="/genie.svg" alt="" />Ask Genie</button>
          <button className="menu-shortcut" onClick={browse}>Explore menu</button>
        </div>
        {meal && featured.length > 1 && <div className="carousel">
          <button className="round" aria-label="Previous dish" onClick={() => change(-1)}><ChevronLeft /></button>
          <span>{String(index + 1).padStart(2, "0")} <span>/ {String(featured.length).padStart(2, "0")}</span></span>
          <button className="round" aria-label="Next dish" onClick={() => change(1)}><ChevronRight /></button>
        </div>}
      </div>
    </div>
  </section>;
}
