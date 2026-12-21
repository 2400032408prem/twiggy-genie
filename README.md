# Twiggy Genie

Twiggy Genie is a food-ordering project for the India AI Open, AI Engineer Build round. The first working feature searches 3,000 dishes across 120 restaurants in six cities.

**Working locally** — A React storefront reads the Express catalogue. Search, menus, dietary filters, estimated delivery times, saved dishes and a browser-only draft bag are available. Accounts, shared storage, server-side carts, checkout, the Model Context Protocol (MCP) server, Genie chat and the public deployment are planned. See the [six-day roadmap](ROADMAP.md) and [architecture](ARCHITECTURE.md).

## Run the first example

Use Node.js 22.17 or later and npm. From the repository root, run the following commands.

```sh
npm ci
npm run seed
npm run demo
```

The seed command downloads the [official dataset](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832421911-twiggy_genie_v1.zip), verifies the archive against the v1 checksum and imports the three JSON files into the ignored `data/` directory. To use an existing ZIP instead, run `npm run seed -- "../1797832421911-twiggy_genie_v1.zip"` with the path to your copy.

The demo translates the first sample request into filters by hand. It uses Bengaluru, vegetarian food, no peanuts, spice level 4 or higher, a price below ₹300 and delivery within 30 minutes. It never places an order.

| Delivery limit | Command | Expected result with the v1 data |
| --- | --- | --- |
| 30 minutes | `npm run demo` | Four dishes. The quickest is a ₹272 Mysore Masala Dosa at 19 minutes. |
| 20 minutes | `npm run demo -- 20` | Only the dosa qualifies. |
| 18 minutes | `npm run demo -- 18` | No match. The demo asks whether more time would work. |

The last run demonstrates an important rule. If no meal fits, ask the user which preference can change. Keep allergies and diet in force.

## Open the storefront

After installing and seeding, start `npm run dev` in one terminal and `npm run dev:web` in a second terminal. Open the local URL printed by Vite, normally [127.0.0.1:5173](http://127.0.0.1:5173/). Vite forwards requests under `/api` to Express on port 3000. If you change the API address, set `API_ORIGIN` in the Vite terminal too.

Scroll slowly to see the featured dish shrink as the restaurant and timing appear. Click **Explore menu** to skip the animation. Try searching for “Mysore” in Bengaluru with **Under ₹300** and **Within 30 min** selected. Open the result to see its listed allergens and preview a quantity change in the bag.

Saved items and drafts stay in the current browser and are grouped by city. They are visible to anyone using that browser profile. Menu filters apply to browsing. This prototype has no authenticated dietary profile and cannot send an order.

Run `npm run build:web` for the production web bundle in `web/dist`. Hosting must route `/api` to the backend. Only put public configuration in the frontend bundle.

## Explore the API

Run `npm run dev` and open one of these local links. The server reads optional `HOST` and `PORT` overrides from `.env`. No credentials or model key are needed for this stage.

- [Health and dataset counts](http://127.0.0.1:3000/api/health)
- [The four matches for the first example](http://127.0.0.1:3000/api/restaurants?city=Bengaluru&diet=veg&allergens=peanut&minSpice=4&maxPrice=299&maxEta=30)
- [Full menu for R001](http://127.0.0.1:3000/api/restaurants/R001/menu)

| Route | What it returns |
| --- | --- |
| `GET /api/health` | Readiness and record counts |
| `GET /api/restaurants` | Open restaurants with matching dishes, sorted by the earliest ETA. Requires `city`. Optional `cuisine` and `minRating` apply to the restaurant. |
| `GET /api/restaurants/:id/menu` | A restaurant and its dishes. A closed restaurant remains viewable with `is_open: false`. Unknown IDs return 404. |

Both catalogue routes accept the following filters. Invalid or unknown parameters return HTTP 400.

| Parameter | Meaning |
| --- | --- |
| `q` | Part of a dish or restaurant name |
| `diet` | `veg`, `jain`, `eggetarian` or `nonveg`. The default allows all dish types for public browsing. |
| `allergens` | Comma-separated exclusions from `peanut`, `tree_nut`, `egg`, `gluten`, `soy`, `dairy` and `shellfish` |
| `maxPrice`, `minSpice`, `maxEta` | Inclusive limits in whole rupees per dish, spice units (0–5) and minutes |
| `lat`, `lng` | Supply both for a delivery point. With neither, the API labels its city-based estimate. |

Cities are Bengaluru, Mumbai, Delhi, Hyderabad, Chennai and Pune. The filters use the supplied food labels. This simulator cannot verify ingredients or kitchen cross-contact.

## Verify the build

```sh
npm run check
npm run build
npm start
```

`check` type-checks the code and runs catalogue and HTTP tests. `build` compiles the API to JavaScript. `start` runs that compiled API. Stop the development server before reusing its port.

**Evaluation status.** The current tests cover deterministic search and HTTP behaviour. The required end-to-end agent evaluation is pending. There are no agent success, latency or cost figures yet.

## AI usage log

| Date | Tool | Contribution |
| --- | --- | --- |
| 21 Dec 2026 | OpenAI Codex | Inspected the supplied data, drafted the plan, implemented the TypeScript catalogue API and demo, wrote tests and documentation, and ran local checks. |
| 21 Dec 2026 | OpenAI Codex and built-in ImageGen | Adapted the [scroll reference](https://www.youtube.com/shorts/ntMr6DpXiP0) into an original React storefront, generated [illustrative food imagery](web/IMAGES.md), and checked desktop and mobile interactions. |
