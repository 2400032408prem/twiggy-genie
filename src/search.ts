import type { Allergen, Catalogue, City, Diet, Dish, Restaurant } from "./catalogue.js";

type Point = { lat: number; lng: number };
export type Filters = {
  diet: Diet;
  allergens: Allergen[];
  location?: Point;
  maxPrice?: number;
  minSpice?: number;
  maxSpice?: number;
  maxEta?: number;
  q?: string;
};

export type Search = Filters & { city: City; cuisine?: string; minRating?: number };

// Search and cart writes share this rule.
export function fitsProfile(dish: Dish, profile: Pick<Filters, "diet" | "allergens">) {
  if (dish.allergens.some(a => profile.allergens.includes(a))) return false;
  switch (profile.diet) {
    case "jain": return dish.veg_type === "veg" && dish.jain_friendly;
    case "veg": return dish.veg_type === "veg";
    case "eggetarian": return dish.veg_type !== "nonveg";
    case "nonveg": return true;
    default: return false;
  }
}

// An evaluation profile may supply just a city. Use the mean restaurant
// coordinates in that city until the customer gives a delivery location.
export function cityCentre(catalogue: Catalogue, city: City): Point {
  const places = catalogue.restaurants.filter(r => r.city === city);
  return {
    lat: places.reduce((sum, r) => sum + r.lat, 0) / places.length,
    lng: places.reduce((sum, r) => sum + r.lng, 0) / places.length,
  };
}

export function travelMinutes(from: Point, to: Point) {
  // Haversine distance in kilometres, then simulated travel at 20 km/h.
  const rad = (degrees: number) => degrees * Math.PI / 180;
  const a = Math.sin(rad(to.lat - from.lat) / 2) ** 2
    + Math.cos(rad(from.lat)) * Math.cos(rad(to.lat))
    * Math.sin(rad(to.lng - from.lng) / 2) ** 2;
  const km = 2 * 6371 * Math.asin(Math.sqrt(Math.min(1, a)));
  return Math.ceil(km * 60 / 20);
}

function matchingMenu(catalogue: Catalogue, place: Restaurant, filters: Filters, target: Point) {
  const travel = travelMinutes(place, target);
  const query = filters.q?.toLowerCase() ?? "";
  const matchesPlace = place.name.toLowerCase().includes(query);
  const dishes = (catalogue.menus.get(place.id) ?? [])
    .filter(d => matchesPlace || d.name.toLowerCase().includes(query))
    .filter(d => fitsProfile(d, filters))
    .filter(d => filters.maxPrice === undefined || d.price <= filters.maxPrice)
    .filter(d => filters.minSpice === undefined || d.spice_level >= filters.minSpice)
    .filter(d => filters.maxSpice === undefined || d.spice_level <= filters.maxSpice)
    .map(d => ({ ...d, eta_minutes: d.prep_minutes + travel }))
    .filter(d => filters.maxEta === undefined || d.eta_minutes <= filters.maxEta)
    .sort((a, b) => a.eta_minutes - b.eta_minutes || a.price - b.price || a.id.localeCompare(b.id));
  return {
    restaurant: place,
    location_source: filters.location ? "coordinates" : "city_estimate",
    travel_minutes: travel,
    dishes,
  };
}

export function getMenu(catalogue: Catalogue, id: string, filters: Filters) {
  const place = catalogue.restaurants.find(r => r.id === id);
  if (!place) return undefined;
  const target = filters.location ?? cityCentre(catalogue, place.city);
  return matchingMenu(catalogue, place, filters, target);
}

export function searchRestaurants(catalogue: Catalogue, search: Search) {
  const target = search.location ?? cityCentre(catalogue, search.city);
  return catalogue.restaurants
    .filter(r => r.city === search.city && r.is_open)
    .filter(r => !search.cuisine || r.cuisine.toLowerCase() === search.cuisine.toLowerCase())
    .filter(r => search.minRating === undefined || r.rating >= search.minRating)
    .map(r => matchingMenu(catalogue, r, search, target))
    .filter(menu => menu.dishes.length > 0)
    .sort((a, b) => a.dishes[0]!.eta_minutes - b.dishes[0]!.eta_minutes);
}
