import { useEffect, useRef } from "react";
import { ArrowDownRight, Clock3, Sparkles, Star, Utensils } from "lucide-react";
import { dishPhotos, type Meal } from "./catalogue";

export function DishPhoto({ name }: { name: string }) {
  const index = dishPhotos.indexOf(name.split(" (")[0]!);
  if (index < 0) return <span className="no-photo"><Utensils /></span>;
  const cell = index % 16;
  return <span className="food-shot" aria-hidden="true">
    <span style={{
      aspectRatio: index < 16 ? "3 / 2" : "4 / 3",
      height: index < 16 ? "max(106cqh, 70.67cqw)" : "max(106cqh, 79.5cqw)",
      backgroundImage: `url("/images/dishes-${"abc"[Math.floor(index / 16)]}.webp")`,
      backgroundPosition: `${(cell % 4) * 100 / 3}% ${Math.floor(cell / 4) * 100 / 3}%`,
    }} />
  </span>;
}

export function FoodPhoto({ index }: { index: number }) {
  if (index === 0) return <img className="photo" alt="" src="/images/kadai-paneer.webp" />;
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

export function Hero({ city, browse, ask }: { city: string; browse: () => void; ask: () => void }) {
  const photo = useRef<HTMLImageElement>(null);
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const shift = () => {
      if (photo.current) photo.current.style.transform = motion.matches ? "none"
        : `translateY(${Math.min(30, Math.max(0, window.scrollY * .09))}px)`;
    };
    shift();
    window.addEventListener("scroll", shift, { passive: true });
    motion.addEventListener("change", shift);
    return () => { window.removeEventListener("scroll", shift); motion.removeEventListener("change", shift); };
  }, []);
  return <section className="hero" aria-labelledby="welcome-title">
    <div className="hero-image"><img ref={photo} src="/images/feast.webp" alt="" fetchPriority="high" /></div>
    <div className="hero-text">
      <h1 id="welcome-title">Hungry, <em>{city}?</em></h1>
      <p>Tell Genie what you’re craving. Find a meal that fits your taste, time and budget.</p>
      <div className="cta">
        <button className="primary" onClick={ask}><Sparkles size={19} />Ask Genie</button>
        <button onClick={browse}>Explore menu <ArrowDownRight size={18} /></button>
      </div>
    </div>
  </section>;
}
