# How Twiggy finds a meal

Day 1 implements a read-only catalogue. The demo and the HTTP API call the same search functions. This lets us test a food rule once and reuse it when we add MCP and chat.

```mermaid
flowchart LR
    ZIP[Official ZIP] --> Seed[Verify and import]
    Seed --> JSON[Local JSON files]
    JSON --> Loader[Validate and index records]
    Loader --> Catalogue[In-memory catalogue]
    Browser[React storefront] --> API[Express and Zod]
    API --> Search[Search and menu functions]
    Demo[Terminal demo] --> Search
    Search --> Catalogue
    Search --> Rules[Diet, allergens and ETA]
```

## Walk through a real request

1. **Start with the question.** [The demo](scripts/demo.ts) turns “spicy vegetarian food under ₹300, no peanuts, within 30 minutes” into explicit values. Prices are whole rupees, so the largest price under ₹300 is ₹299.
2. **Check the inputs.** [The HTTP layer](src/app.ts) accepts strings from a URL. Zod checks the allowed values and converts text such as `"30"` to a number. A typo like `allergen` instead of `allergens` returns 400.
3. **Find the restaurant.** [The loader](src/catalogue.ts) groups dishes by `restaurant_id`. For example, dish `D2114` belongs to `R085`, Sweet Corner 85. Names can repeat, so IDs identify the records.
4. **Apply the rules.** [Search](src/search.ts) looks at open restaurants in the city, then checks every dish. A dish must pass every constraint. The dosa is vegetarian, has no listed peanuts, has spice level 4 and costs ₹272.
5. **Estimate delivery.** The dosa needs 12 minutes of preparation. Travel takes an estimated 7 minutes, so the result is 19 minutes. The same dish disappears with an 18-minute limit.

## Data model and trade-offs

Each restaurant has many dishes. A map keyed by restaurant ID gives its menu. Another map keyed by dish ID supports direct lookups for a future cart. The import rejects duplicate IDs and unknown restaurant references.

The dataset is small and read-only, so the server validates it once at startup and keeps it in memory. Every process has a copy. Account, cart and order data will need shared, persistent storage because they change between requests.

The loader only retains the restaurant fields the application uses. This removes instructions embedded in the source descriptions before they can reach a future model. The real file also contains spice level 0, so validation accepts 0–5.

Travel uses straight-line distance over the Earth’s surface (the Haversine formula) and a simulated speed of 20 km/h, rounding travel minutes up. It ignores roads and traffic. If a request only supplies a city, the mean of that city’s restaurant coordinates stands in for a delivery point. The response identifies that choice with `location_source: "city_estimate"`.

## Storefront and scroll effect

[React](web/src/App.tsx) requests a city’s catalogue from Express. The menu shares the pure `fitsProfile` function with the API. Switching cities cancels the previous request so an old response cannot replace the new menu. Dish images are illustrative. Prices, ratings, restaurant names and estimated delivery times come from the catalogue.

[The hero component](web/src/Hero.tsx) reads the distance travelled inside a sticky section. Dividing it by the available scroll distance gives a number from 0 to 1. At 0 the full plate separates the words of the headline. At 1 the plate has rotated 38 degrees and shrunk to 74% of its original width. The restaurant and timing take the place of the headline.

The scroll listener schedules at most one update per animation frame. [CSS](web/src/style.css) moves the ingredients at different speeds. The dark menu scrolls over the next screen naturally. Reduced motion disables pinning time and transitions. The menu button jumps directly to the catalogue.

## Technology decisions

| Component | Decision | Status |
| --- | --- | --- |
| Frontend | React, Vite and TypeScript with native CSS transforms | Local |
| Commerce | Node.js, Express, Zod and the validated v1 dataset | Local |
| Storage and identity | MongoDB Atlas for mutable data. Short-lived JWTs identify users. Keep credentials and signing keys on the server. | Planned |
| Assistant | Gemini function calling on the server, with the official MCP TypeScript SDK connecting the agent to the tools | Planned |
| Transports | Server-Sent Events for browser chat and status updates. Authenticated Streamable HTTP at `/mcp` for MCP clients. | Planned |
| Hosting | Vercel web build and Render API. Route `/api` and `/mcp` from the submitted origin and test first-request latency after idle time. | Planned |

## Planned ordering flow

Genie and external assistants will use one authenticated MCP endpoint. Its tools will call the commerce layer. The server will read the authenticated profile, recalculate prices and enforce diet, allergies and availability again on every cart mutation and checkout.

A preview will create a short-lived confirmation tied to the cart version and user. Changing the quantity must invalidate it. Order creation and consumption of the confirmation must be one transaction so retries cannot place two orders. None of these write operations are exposed in the Day 1 API.
