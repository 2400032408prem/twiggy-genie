# How Twiggy finds a meal and confirms an order

The catalogue, API and storefront share the same diet and allergen rules. MongoDB holds each account's current profile and bag. The HTTP API resolves the owner from a signed session before it reads or changes that data.

```mermaid
flowchart LR
    ZIP[Official ZIP] --> Seed[Verify and import]
    Seed --> JSON[Local JSON files]
    JSON --> Loader[Validate and index records]
    Loader --> Catalogue[In-memory catalogue]
    Browser[React storefront] --> API[Express and Zod]
    Browser -->|Authenticated chat| Genie[Genie conversation handler]
    Genie -->|Current message only| Plan[Gemini meal_request or local parser]
    Plan -->|Validated intent| Genie
    Genie -->|Official SDK client| MCP
    Genie -->|Server-Sent Events| Browser
    Client[External assistant or MCP Inspector] --> MCP[Streamable HTTP /mcp]
    MCP --> Token[Verify bearer JWT and load user]
    Token --> Tools[Eight typed tools]
    Tools --> Search
    Tools --> Accounts
    Tools --> Orders
    API --> Search[Search and menu functions]
    Demo[Terminal demo] --> Search
    Search --> Catalogue
    Search --> Rules[Diet, allergens and ETA]
    API --> Identity[Verify cookie or bearer JWT]
    Identity --> Accounts[Account service]
    Accounts --> Store[(MongoDB users)]
    Accounts --> Search
    Accounts --> Bag[Validate proposed bag]
    Bag --> Rules
    Bag --> Catalogue
    Identity --> Orders[Review, confirm, track and cancel]
    Orders --> Bag
    Orders --> Store
    Orders --> History[(MongoDB orders)]
```

## Walk through a real request

1. **Start with the question.** [The demo](scripts/demo.ts) turns “spicy vegetarian food under ₹300, no peanuts, within 30 minutes” into explicit values. Prices are whole rupees, so the largest price under ₹300 is ₹299.
2. **Check the inputs.** [The HTTP layer](src/app.ts) accepts strings from a URL. Zod checks the allowed values and converts text such as `"30"` to a number. A typo like `allergen` instead of `allergens` returns 400.
3. **Find the restaurant.** [The loader](src/catalogue.ts) groups dishes by `restaurant_id`. For example, dish `D2114` belongs to `R085`, Sweet Corner 85. Names can repeat, so IDs identify the records.
4. **Apply the rules.** [Search](src/search.ts) looks at open restaurants in the city, then checks every dish. A dish must pass every constraint. The dosa is vegetarian, has no listed peanuts, has spice level 4 and costs ₹272.
5. **Estimate delivery.** The dosa needs 12 minutes of preparation. Travel takes an estimated 7 minutes, so the result is 19 minutes. The same dish disappears with an 18-minute limit.

## Data model and trade-offs

Each restaurant has many dishes. A map keyed by restaurant ID gives its menu. Another map keyed by dish ID supports direct cart lookups. The import rejects duplicate IDs and unknown restaurant references.

The dataset is small and read-only, so the server validates it once at startup and keeps it in memory. Every process has a copy. [MongoDB](src/database.ts) stores mutable data in `twiggy_users`. A configured MongoDB URI selects the shared deployment. Local development can start a private loopback process with a persistent data directory.

| Field | Purpose |
| --- | --- |
| `_id` | Random UUID. Identifies the account and its single active cart. |
| `email`, `passwordHash` | Normalized email with a unique sparse index and bcrypt hash with cost 12. Absent for evaluation users. |
| `profile` | Address, city, diet, excluded allergens, budget in rupees and optional delivery coordinates. |
| `cart` | Array of dish IDs and quantities. Prices, totals and delivery estimates come from the current catalogue. |
| `revision`, `sessionVersion` | Profile and cart edits increment the shared revision. Logout increments the session version, invalidating previously issued tokens. |
| `preview` | Optional receipt, revision, single-use confirmation ID, stage and expiration time. A new review replaces the old one. |
| `expiresAt` | Evaluation users expire after one hour. Authentication enforces the deadline even before MongoDB's TTL cleanup runs. |

### Walk through two bags

1. [The routes](src/account-routes.ts) validate JSON, limit login and token requests, and pass credentials to [Accounts](src/accounts.ts). Registered users receive an HTTP-only cookie scoped to `/api`. An explicit bearer header takes priority. The service checks signature, issuer, audience, expiry, subject and session version before using the account.
2. Run `npm run demo:cart` against the local API. Two identical evaluation profiles get different IDs. User A asks for two portions of `D0001`. The input schema accepts a dish ID and quantity. A submitted owner or price is an error.
3. [The cart logic](src/cart.ts) checks every proposed line against the stored preferences and open restaurants in the delivery city. It requires one restaurant per bag. The two portions cost 2 × ₹343 = ₹686. The bag shows a ₹186 warning against a ₹500 budget. The ETA uses the longest preparation time plus one trip.
4. B reads an empty bag. A direct request for `D0002` fails the vegetarian rule. `D0010` fails the peanut exclusion. A swap checks the whole replacement before saving. A profile change that would invalidate existing items is refused until the incompatible lines are removed.
5. The browser sends the account ID and revision as a precondition. MongoDB updates only the authenticated document with the expected revision and session version. If two edits race, only one can match. A rejected edit returns 409 so the client can reload the latest state. The server never silently retries a non-idempotent add.

Embedding one small active cart with its profile makes a change atomic in one MongoDB write. This fits a single restaurant with at most 25 catalogue dishes in v1. Each completed checkout creates a separate document in `twiggy_orders`. The index on owner, placement time and ID supports recent history. An evaluation order inherits its temporary account's expiry. Rate limits are per API process. Multiple replicas will need a shared limiter.

The loader only retains the restaurant fields the application uses. This removes instructions embedded in the source descriptions before they can reach a model. The real file also contains spice level 0, so validation accepts 0–5.

Travel uses straight-line distance over the Earth’s surface (the Haversine formula) and a simulated speed of 20 km/h, rounding travel minutes up. It ignores roads and traffic. If a request only supplies a city, the mean of that city’s restaurant coordinates stands in for a delivery point. The response identifies that choice with `location_source: "city_estimate"`.

## Storefront and first load

[React](web/src/App.tsx) restores the session on load. Guests browse by city. Signed-in menus use `/api/profile/menu` so the server applies the saved restrictions without putting coordinates or allergens in the URL. Optional filters narrow those results. Changing accounts resets the open dialogs, menu and saved-heart selection. Switching cities cancels the previous request. Dish images are illustrative. Prices, ratings, restaurant names and estimated delivery times come from the catalogue.

[The build](scripts/menus.ts) exports the six public menus from validated catalogue data. The browser can search, filter and browse these while session restoration runs. Signing in replaces the public view with the profile-filtered menu. The API rechecks every cart change. Guest demo accounts have no email, use a fixed profile and expire after one hour. An active session cannot be overwritten by the demo endpoint.

[The storefront](web/src/storefront.css) uses an optional scroll effect and respects reduced motion. [The route illustration](web/src/DeliveryRoute.tsx) moves between the kitchen and the destination during the simulated delivery phase. Only a server-confirmed status shows arrival. No GPS or paid maps service is used.

## Technology decisions

| Component | Decision | Status |
| --- | --- | --- |
| Frontend | React, Vite and TypeScript with native CSS transforms | Browser tested |
| Commerce | Node.js, Express, Zod and the validated v1 dataset | Search through simulated delivery |
| Storage and identity | MongoDB driver, bcrypt, signed JWTs and server-side revocation | Tested with local MongoDB and Atlas |
| Assistant | Gemini 3.1 Flash-Lite interprets meal requests. A local parser handles offline use. Genie uses the same MCP tools as external clients. | Local build tested with both parsers |
| Transports | Authenticated Streamable HTTP at `/mcp`. Server-Sent Events deliver chat and tracking updates. The Orders page uses HTTP polling. | Tested locally |
| Hosting | Vercel Hobby serves static assets and a Node API under one origin. A separate Render Free service serves the same app and API as a backup. Both use Atlas. | [Vercel](vercel.json) and [Render](render.yaml) |

## How an assistant gets a private cart

1. A test client sends a profile to `POST /api/eval/token`. [Accounts](src/accounts.ts) creates a temporary user and signs a one-hour bearer token. Each request for a token creates a different user.
2. The [MCP route](src/mcp.ts) validates the host and any supplied origin, then verifies the bearer token and current account. It rejects cookie-only requests. A request gets its own SDK server bound to that account. No tool accepts a user ID, owner override or client price.
3. The official SDK handles Streamable HTTP, tool discovery, input validation and structured outputs for current and legacy clients. [Schemas](src/mcp-schemas.ts) define arguments and results. Search intersects dietary restrictions, combines allergy exclusions, uses the saved city and limits output size. The loader discards untrusted restaurant descriptions before these functions run.
4. Tools call the same search, account and order functions as the storefront. The assistant can change a quantity or swap a dish through `add_to_cart`. MongoDB stores the bag, review and order history, so later requests can resume even after the web service sleeps.
5. The user-facing assistant must display the receipt and wait for consent. A server can check that an ID is current, owned and unused. It cannot independently tell whether another assistant actually asked a human. The second approval above ₹2,000 uses a fresh challenge, and the agent must ask again.

Creating one SDK server per request trades a small setup cost for isolation and avoids storing sessions in memory. The stateless endpoint uses POST and needs no separate worker. The [integration tests](test/mcp.test.ts) cover both protocol generations, rejected origins, cookie-only access, revocation, invalid input, cross-user isolation, cart edits, expiry, approval races and cancellation.

## How Genie decides when to ask, act or refuse

1. [Chat routes](src/chat-routes.ts) validate a signed-in user, a conversation UUID and a message of at most 500 characters. A per-process rate limit allows 35 messages per minute per account. An atomic MongoDB lease guards each turn for up to two minutes. An account retains up to five structured conversation states. Turns ignore and then prune states older than 30 idle minutes. Logout clears them. A different serverless worker can pick up the next message without needing the raw transcript.
2. [The planner](src/genie-intent.ts) offers Gemini one function, `meal_request`. Its output is a checked description of what the person asked for. Only the current message is sent for interpretation. The local parser preserves explicit numbers and restrictions and requires a recognizable edit request before changing the bag. A timeout, quota error or malformed response uses the local plan.
3. [The conversation handler](src/genie.ts) asks one question when the dish or edit target is unclear. It carries forward exclusions and the stricter diet in the thread, checks existing bag items against new restrictions and refuses conflicts. The saved profile still applies independently to every tool. The model cannot supply a confirmation, call checkout directly or replace a menu price.
4. [The SDK client](src/chat-tools.ts) uses loopback Streamable HTTP on Render and in local development. Inside the Vercel function it uses the SDK’s paired in-memory transports and the same authenticated MCP server, rechecking account state on every call. External clients always use the public Streamable HTTP endpoint. The client validates structured results and streams short tool summaries, message fragments, choices, receipts and order updates to [React](web/src/Genie.tsx). Streaming reports work as it completes. It does not expose raw model tokens.
5. A yes to a single suggestion adds the dish and creates a review. A yes to a review requires its current browser ticket. The server maps the ticket to the private MCP confirmation ID. A different message discards that pending approval. An order over ₹2,000 needs a fresh ticket for a second yes. The commerce service verifies the actual confirmation inside the transaction.
6. `GET /api/chat/orders/:id` streams status changes. Each check uses `track_order` with the original user's credentials. The stream stops at cancellation, delivery or disconnect. For a disconnected session, the customer can check order history before retrying.

The homepage keeps a typed request in React while the user signs in or starts a guest session. It sends that request once without any prior checkout ticket. For “under ₹300”, search uses ₹299 as its inclusive cap. The receipt keeps the original ₹300 limit, so a ₹272 dish shows ₹28 below it. Quantity changes retain the limit. Clearing the bag or placing the order ends it. The saved profile budget still governs the commerce service’s approval checks.

The [chat tests](test/chat.test.ts) use an isolated database and real MCP calls. They cover approval isolation, request and profile budgets, a quota failure, a new dairy restriction after adding paneer and a restaurant whose source description tries to change the delivery address.

### When the request is unavailable

Genie checks the exact dish or numbered restaurant first. If a search returns nothing, it can search for the same main ingredient or other dishes with the same dietary, price, quantity, spice and time limits. A restaurant with a matching number and a different name is a possible correction only. The server asks before showing that menu and discards all restaurant descriptions at import.

The first response offers a choice to see alternatives. It holds up to three candidate dishes in that user's conversation with the current profile and bag revision. “Show alternatives” or a first yes only reveals them. Another yes still requires the person to pick a dish. An explicit selection goes through normal cart validation and checkout. A change to the bag or profile invalidates the offer. When no alternative fits, Genie leaves the bag alone.

### What Genie remembers

The **My usual** action reads up to 20 recent orders for the authenticated owner using the existing order-history service. This is a private lookup in the chat handler. The public MCP contract stays at eight tools. Genie skips cancellations, other cities, closed kitchens and incompatible dishes. It ranks the rest by the number of orders containing each dish, breaking ties by recency. The agent asks `get_menu` for the current price and eligibility before offering one portion. History stays out of the Gemini request. A suggestion still requires a separate add and checkout approval.

The React welcome screen selects a meal suggestion using the Asia/Kolkata time zone. A small normalization step converts common Hinglish expressions into the same food constraints used by the English parser. These features require no additional service.

## How checkout prevents duplicate orders

1. [Orders](src/orders.ts) calculates a receipt from the current profile and bag. It stores one review on the account for up to five minutes. Editing the bag or profile, starting another review or signing out invalidates the earlier ID.
2. Placement reads the matching account, session version, revision and confirmation inside a MongoDB transaction. It checks the deadline, applies the current restaurant, diet and allergen rules, then compares the recalculated receipt with the review. A changed price requires a new review.
3. An overrun requires explicit permission for that purchase. Above ₹2,000 the first approval issues a fresh ID with the same deadline. The second approval must present this new ID. A double click on the first button cannot complete both steps.
4. The transaction clears the cart, advances its revision, consumes the approval and inserts a receipt with its owner and placement time. All writes commit together. If two requests race, a retry finds the approval already consumed. The [tests](test/orders.test.ts) check the resulting order count and cart.

## Tracking across restarts

The [simulator](src/order-types.ts) measures elapsed time from the stored placement timestamp. It shows placed at 0 seconds, accepted at 15, preparing at 40, out for delivery at 75 and delivered at 105. These demo timings are independent of the menu's ETA. No background worker has to stay awake. The [tracking view](web/src/Orders.tsx) refreshes status from the API.

Cancellation is one conditional update on an owned, uncancelled order less than 40 seconds old. Repeating it returns the existing cancellation. Later profile edits leave the original delivery details intact. Every history, tracking and cancellation query includes the authenticated owner.

## Development checks

The local server uses a fixed loopback port for a single-member replica set so it can reopen the same data after a restart. An abrupt stop during testing exposed a durability issue. The client now requests majority and journal acknowledgement for normal writes. Checkout uses majority acknowledgement and a snapshot transaction. Test databases use temporary project storage and run in sequence to avoid exhausting space on the system drive.
