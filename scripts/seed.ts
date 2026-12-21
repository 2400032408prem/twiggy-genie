import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { unzipSync } from "fflate";
import { createCatalogue } from "../src/catalogue.js";

const source = "https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip";
const expectedHash = "c05d33d4d9099778d618b759b38c6c995690047e83b50cb12ba56ad35ce5c68f";

async function download() {
  const response = await fetch(source, { signal: AbortSignal.timeout(30_000) });
  if (!response.ok) throw new Error(`Dataset download returned HTTP ${response.status}`);
  return new Uint8Array(await response.arrayBuffer());
}

const localZip = process.argv[2];
const zip = localZip ? await readFile(localZip) : await download();
if (createHash("sha256").update(zip).digest("hex") !== expectedHash) {
  throw new Error("This ZIP differs from the official v1 dataset. Check the source before importing.");
}
const files = unzipSync(zip);
function getFile(name: string) {
  const file = files[`twiggy_genie_v1/${name}.json`];
  if (!file) throw new Error(`Missing ${name}.json`);
  return new TextDecoder().decode(file);
}

const restaurants = getFile("restaurants");
const dishes = getFile("dishes");
const intents = getFile("intents");
const catalogue = createCatalogue(JSON.parse(restaurants), JSON.parse(dishes));
const cityCount = new Set(catalogue.restaurants.map(r => r.city)).size;
const intentCount = JSON.parse(intents).length;

await mkdir("data", { recursive: true });
await writeFile("data/restaurants.json", restaurants);
await writeFile("data/dishes.json", dishes);
await writeFile("data/intents.json", intents);
console.log(`Loaded ${catalogue.restaurants.length} restaurants in ${cityCount} cities, ${catalogue.byDishId.size} dishes and ${intentCount} sample requests.`);
