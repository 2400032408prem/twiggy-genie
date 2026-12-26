import { mkdir, writeFile } from "node:fs/promises";
import { cities, loadCatalogue } from "../src/catalogue.js";
import { searchRestaurants } from "../src/search.js";

// Only the public, validated menu goes to the CDN. Personal filters and cart
// eligibility are always recomputed on the server.
const catalogue = loadCatalogue();
await mkdir("web/public/menus", { recursive: true });
for (const city of cities) {
  const restaurants = searchRestaurants(catalogue, { city, diet: "nonveg", allergens: [] });
  await writeFile(`web/public/menus/${city}.json`, JSON.stringify({ restaurants }));
}
