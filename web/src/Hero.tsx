import { useEffect, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, Clock3, Flame, Leaf, Sparkles, Star, Utensils } from "lucide-react";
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

export function Illustration({ cell }: { cell: number }) {
  return <span aria-hidden="true" className="illustration" style={{
    backgroundPosition: `${(cell % 4) * 100 / 3}% ${Math.floor(cell / 4) * 100 / 3}%`,
  }} />;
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

const suggestions = [
  { label: "Spicy under ₹300", icon: Flame, prompt: "Show me something spicy under ₹300" },
  { label: "Veg picks", icon: Leaf, prompt: "Find me a vegetarian meal under ₹300" },
  { label: "Quick bites", icon: Clock3, prompt: "Show me a meal within 30 minutes" },
];

type HeroProps = {
  ask: (prompt: string) => void;
  featured?: Meal;
  open: (meal: Meal) => void;
};

export function Hero({ ask, featured, open }: HeroProps) {
  const photo = useRef<HTMLImageElement>(null);
  const [draft, setDraft] = useState("");
  useEffect(() => {
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const shift = () => {
      if (photo.current) photo.current.style.transform = motion.matches ? "none"
        : `translateY(${Math.min(24, Math.max(0, window.scrollY * .08))}px)`;
    };
    shift();
    window.addEventListener("scroll", shift, { passive: true });
    motion.addEventListener("change", shift);
    return () => { window.removeEventListener("scroll", shift); motion.removeEventListener("change", shift); };
  }, []);

  return <section className="hero" aria-labelledby="welcome-title">
    <div className="hero-image"><img ref={photo} src="/images/karahi.webp" alt="" fetchPriority="high" /></div>
    <div className="hero-text">
      <div className="eyebrow"><Sparkles aria-hidden="true" size={17} />Your AI food assistant</div>
      <h1 id="welcome-title">What are you <em>craving?</em></h1>
      <form className="ask-bar" onSubmit={e => { e.preventDefault(); ask(draft.trim()); setDraft(""); }}>
        <img src="/genie.svg" alt="" />
        <input aria-label="Tell Genie what you want to eat" value={draft} onChange={e => setDraft(e.target.value)}
          autoComplete="off" maxLength={500} placeholder="Try “Spicy veg food under ₹300”" />
        <button type="submit" aria-label="Ask Genie">Ask Genie <ArrowRight size={17} /></button>
      </form>
      <div className="inspiration" role="group" aria-label="Try a suggestion">
        {suggestions.map(({ label, icon: Icon, prompt }) =>
          <button key={label} onClick={() => ask(prompt)}><Icon size={15} />{label}</button>)}
      </div>
    </div>
    {featured && <button className="table-pick" onClick={() => open(featured)}>
      <span>Paneer Butter Masala</span><b>₹{featured.price}</b><ArrowUpRight size={17} />
    </button>}
  </section>;
}
