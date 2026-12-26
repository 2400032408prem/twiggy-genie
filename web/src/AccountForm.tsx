import { useState, type FormEvent } from "react";
import { Check, LogOut } from "lucide-react";
import type { Allergen, City } from "../../src/catalogue";
import type { Change, Session } from "./api";
import { allergenNames, cities } from "./catalogue";

export const dietNames = {
  nonveg: "All diets", veg: "Vegetarian", eggetarian: "Eggetarian", jain: "Jain",
};

type Props = {
  session: Session | null;
  city: City;
  signup: boolean;
  switchMode: () => void;
  submit: (change: Change) => void;
  error: string;
  busy: boolean;
};

export function AccountForm({ session, city, signup, switchMode, submit, error, busy }: Props) {
  const profile = session?.profile;
  const [excluded, setExcluded] = useState<Allergen[]>(profile?.allergens ?? []);
  const [validation, setValidation] = useState("");

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setValidation("");
    const form = new FormData(event.currentTarget);
    const email = String(form.get("email") ?? "").trim();
    const password = String(form.get("password") ?? "");
    if (new TextEncoder().encode(password).length > 72) {
      setValidation("Please use a shorter password (up to 72 bytes).");
      return;
    }
    if (!signup && !session) {
      submit({ path: "/auth/login", method: "POST", body: { email, password } });
      return;
    }
    const address = String(form.get("address")).trim();
    if (address.length < 3) {
      setValidation("Enter your delivery address.");
      return;
    }
    const lat = form.get("lat"), lng = form.get("lng");
    if (Boolean(lat) !== Boolean(lng)) {
      setValidation("Fill in both coordinates or leave both blank.");
      return;
    }
    const next = { city: form.get("city"), address, diet: form.get("diet"), allergens: excluded,
      budget: Number(form.get("budget")), location: lat ? { lat: Number(lat), lng: Number(lng) } : undefined };
    submit(session ? { path: "/profile", method: "PUT", body: next }
      : { path: "/auth/signup", method: "POST", body: { email, password, profile: next } });
  }

  if (session && !session.email) return <>
    <p>Guest session in {city} · ₹{session.profile.budget} budget · All diets</p>
    <p>This demo lasts one hour. Sign out to change city or use a personal account. Your guest bag and orders won’t carry over.</p>
    {error && <div className="warning" role="alert">{error}</div>}
    <button className="primary" disabled={busy} onClick={() => submit({ path: "/auth/logout", method: "POST", body: {} })}>
      <LogOut size={16} />Sign out</button>
  </>;
  return <form className="account-form" onSubmit={save}>
    {session ? <div className="signed-in"><span>{session.email}</span>
      <button className="link" type="button" disabled={busy}
        onClick={() => submit({ path: "/auth/logout", method: "POST", body: {} })}><LogOut size={15} />Sign out</button>
    </div> : <>
      <div className="mode">
        <button type="button" aria-pressed={!signup} disabled={busy || !signup} onClick={switchMode}>Existing account</button>
        <button type="button" aria-pressed={signup} disabled={busy || signup} onClick={switchMode}>Create account</button>
      </div>
      <label>Email<input required autoComplete="email" type="email" name="email" maxLength={254}
        placeholder="you@example.com" /></label>
      <label>Password<input required autoComplete={signup ? "new-password" : "current-password"}
        type="password" name="password" minLength={8} maxLength={72} placeholder="At least 8 characters" /></label>
    </>}
    {(signup || session) && <>
      <label>Delivery address<input required name="address" minLength={3} maxLength={250}
        autoComplete="street-address" defaultValue={profile?.address} placeholder="Flat, street and neighbourhood" /></label>
      <div className="pair">
        <label>City<select name="city" defaultValue={city} onChange={event => {
          // An old delivery point would give the new city's dishes incorrect travel times.
          const form = event.currentTarget.form!;
          for (const name of ["lat", "lng"]) {
            const field = form.elements.namedItem(name);
            if (field instanceof HTMLInputElement) field.value = "";
          }
        }}>{cities.map(c => <option key={c}>{c}</option>)}</select></label>
        <label>Budget (₹)<input required name="budget" type="number" min="1" max="1000000" step="1"
          defaultValue={profile?.budget ?? 500} /></label>
      </div>
      <label>Diet preference<select name="diet" defaultValue={profile?.diet ?? "nonveg"}>
        {Object.entries(dietNames).map(([id, name]) => <option key={id} value={id}>
          {id === "nonveg" ? "Non-vegetarian (all dishes)" : name}</option>)}
      </select></label>
      <fieldset><legend>Allergens to avoid</legend>
        <div className="choices">{allergenNames.map(a => <button key={a} type="button" aria-pressed={excluded.includes(a)}
          onClick={() => setExcluded(old => old.includes(a) ? old.filter(item => item !== a) : [...old, a])}>
          {excluded.includes(a) && <Check size={14} />}{a.replace("_", " ")}</button>)}</div>
      </fieldset>
      {session && <details open={Boolean(profile?.location)}>
        <summary>Delivery coordinates (optional)</summary>
        <small>Leave blank for a city-based delivery estimate.</small>
        <div className="pair">
          <label>Latitude<input type="number" step="any" min="-90" max="90" name="lat" defaultValue={profile?.location?.lat} /></label>
          <label>Longitude<input type="number" step="any" min="-180" max="180" name="lng" defaultValue={profile?.location?.lng} /></label>
        </div>
      </details>}
    </>}
    {(validation || error) && <div className="warning" role="alert">{validation || error}</div>}
    <button className="primary" disabled={busy} type="submit">
      {busy ? "One moment…" : session ? "Save preferences" : signup ? "Create my account" : "Sign in"}</button>
  </form>;
}
