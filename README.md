# Twiggy Genie

[Open the live preview](https://twiggy-genie-tpon.onrender.com/) · [Check API health](https://twiggy-genie-tpon.onrender.com/api/health) · [See the architecture](ARCHITECTURE.md)

The free server sleeps after 15 minutes of inactivity. Give the first visit about a minute to load. Sign up with fictional details to try the bag and checkout.

Twiggy Genie is a food-ordering project for the India AI Open, AI Engineer Build round. Search 3,000 dishes across 120 restaurants in six cities.

**Day 4** — Browse the storefront or [connect an MCP client](#connect-an-mcp-client) to search, edit a private bag, review, place, track and cancel a simulated order. All eight tools use the same commerce rules as the storefront. No money changes hands and no restaurant receives a request. Gemini chat and agent evaluation are next on the [roadmap](ROADMAP.md).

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

## Configure storage

Copy [.env.example](.env.example) to `.env` if the file does not already exist. Keep it private. Generate a random `JWT_SECRET` with the command below, then save the result in `.env`. Without a local key, server restarts sign everyone out.

```sh
node -e "console.log(require('node:crypto').randomBytes(48).toString('base64url'))"
```

- **Local development** — Leave `MONGODB_URI` blank. The first start downloads a MongoDB binary if needed. A single-member replica set on `127.0.0.1:27028` supports checkout transactions and keeps data under `data/mongo/` across restarts. Run one API instance against this directory at a time. An external MongoDB deployment must also support transactions.
- **MongoDB Atlas** — Put the cluster's driver connection string with the database user's credentials in `MONGODB_URI`. Set `MONGODB_DB` to a dedicated database (default `twiggy_genie`). Grant that user read/write access to this database and allow the API host's IP in Atlas. Restart the API. Switching databases leaves existing local accounts on this computer. The API stops on connection failure.
- **Production** — Set `NODE_ENV=production`, `MONGODB_URI` and a random `JWT_SECRET` of at least 32 bytes in the backend environment. Set `HOST=0.0.0.0` on a hosted service that expects it. Serve the app over HTTPS and forward `/api` on the same origin for secure session cookies. Never use `VITE_` for secrets.

## Open the storefront

After installing and seeding, start `npm run dev` in one terminal and `npm run dev:web` in a second terminal. Open the local URL printed by Vite, normally [127.0.0.1:5173](http://127.0.0.1:5173/). Vite forwards requests under `/api` to Express on port 3000. If you change the API address, set `API_ORIGIN` in the Vite terminal too.

Scroll slowly to see the featured dish shrink as the restaurant and timing appear. Click **Explore menu** to skip the animation. Try searching for “Mysore” in Bengaluru with **Under ₹300** and **Within 30 min** selected. Open the result to see its listed allergens and preview a quantity change in the bag.

For a test login, choose **Sign in → Create account** with a unique email such as `demo-1@example.test`, a throwaway password of at least eight characters and a fictional delivery address. No email verification or shared password is required. Try Bengaluru, vegetarian, peanut excluded and a ₹500 budget. Select **Profile** to change those choices or sign out. On a phone, use the person icon.

The bag follows the account across sign-ins. A swap keeps the quantity and combines duplicate lines. Clear incompatible items before changing city or diet. Saved hearts remain browser-local, separated by account and filtered by city.

## Try a simulated checkout

1. Add two ₹272 portions of Kadai Paneer from Dosa Co 25 in Bengaluru. With a ₹500 budget, **Review order** shows the delivery address, ETA, ₹544 total and a ₹44 overrun.
2. Approve the difference for this order or return to the bag. Approving leaves the saved budget unchanged. Totals above ₹2,000 require another confirmation.
3. Place the simulated order. Open **Orders** or use the order history in the bag. Cancel before preparation starts or watch the five stages finish in 105 seconds. The menu ETA estimates a real trip, while the demo runs on an accelerated clock.

With the API running, execute `npm run demo:order` in another terminal. The [demo](scripts/demo-order.ts) requests a temporary user, previews one dosa, then changes the quantity to two. It checks that the old approval fails, verifies the budget block, supplies approval for the ₹686 total, retries the same confirmation, and verifies that cancellation persists.

To run the same checks on the public preview from PowerShell, use the following commands after `npm ci`. Each demo uses fresh temporary accounts.

```powershell
$env:API_ORIGIN = 'https://twiggy-genie-tpon.onrender.com'
npm run demo:cart
npm run demo:order
npm run demo:mcp
Remove-Item Env:API_ORIGIN
```

## Explore the API

Run `npm run dev` and open one of these local links. The server reads optional `HOST` and `PORT` overrides from `.env`. Public browsing needs no login or model key.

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

## Try the two-user demo

With the API running, execute `npm run demo:cart` in a second terminal. The [script](scripts/demo-cart.ts) creates two temporary vegetarian accounts with identical preferences. Two dosas cost ₹686 in A's bag. B still sees an empty bag. Sending the IDs for chicken and a peanut-containing dish directly returns HTTP 422 and leaves A's bag unchanged. Set `API_ORIGIN` in the demo terminal if using another port.

### Get a test token

Send a JSON profile to `POST /api/eval/token`. Each call returns exactly `{"token":"…"}` for a new user with a fixed profile, an empty cart and a one-hour lifetime. Use that token for MCP and the protected HTTP routes below. Keep the same token for the entire task. A new request creates another user. The following PowerShell example keeps the token out of console output.

```powershell
$origin = 'https://twiggy-genie-tpon.onrender.com'
# For local testing use $origin = 'http://127.0.0.1:3000'
$api = "$origin/api"
$profile = '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
$session = Invoke-RestMethod -Method Post -Uri "$api/eval/token" -ContentType 'application/json' -Body $profile
$headers = @{ Authorization = "Bearer $($session.token)" }
Invoke-RestMethod -Method Get -Uri "$api/cart" -Headers $headers
```

## Connect an MCP client

Use **Streamable HTTP** at `https://twiggy-genie-tpon.onrender.com/mcp` or `http://127.0.0.1:3000/mcp`. Send `Authorization: Bearer <token>` on every request. An unauthenticated visit returns 401. The endpoint supports stateless POST requests, so an authenticated GET returns 405. The health link above can wake the free server before connecting.

**Quick check.** After `npm ci`, run `npm run demo:mcp` against the local API or set `API_ORIGIN` to the live origin in the example above. The [demo](scripts/demo-mcp.ts) uses the official MCP client, discovers all eight schemas, creates two temporary users and exercises one simulated checkout. It checks isolation, blocked dishes, approval reuse, tracking and cancellation. No model key is required.

**Independent check with [MCP Inspector](https://github.com/modelcontextprotocol/inspector).** Run the token example above first. With Node 22.24.0 or another [supported runtime](https://www.npmjs.com/package/@modelcontextprotocol/inspector), use this PowerShell command to list tools. It passes the bearer token in a temporary configuration file, then removes the file.

```powershell
$config = New-TemporaryFile
try {
  $settings = @{ mcpServers = @{ twiggy = @{ type = 'http'; url = "$origin/mcp"; headers = $headers } } }
  [IO.File]::WriteAllText($config.FullName, ($settings | ConvertTo-Json -Depth 6))
  $cli = @('--cli', '--config', $config.FullName, '--server', 'twiggy')
  npx --yes --package=@modelcontextprotocol/inspector@2.20.0 mcp-inspector @cli --method tools/list
  npx --yes --package=@modelcontextprotocol/inspector@2.20.0 mcp-inspector @cli --method tools/call --tool-name view_cart
} finally {
  Remove-Item -LiteralPath $config.FullName
}
```

### Eight tools in one meal

The examples below use a Bengaluru vegetarian profile with peanut excluded. Identifiers come from previous results. Successful calls include both structured data and a text equivalent. Check `isError` before reading a result. A rejected operation reports a reason such as `ALLERGEN`, `OVER_BUDGET`, `INVALID_CONFIRMATION` or `ORDER_NOT_FOUND`.

| Tool | Example arguments | What to do next |
| --- | --- | --- |
| `search_restaurants` | `{"min_spice":4,"max_price":299,"max_eta":30}` | Read `restaurants[].restaurant.id` and eligible dish IDs. Use `next_offset` for another page. |
| `get_menu` | `{"restaurant_id":"R085"}` | Check price, allergens, ETA and open status. |
| `add_to_cart` | `{"dish_id":"D2114","quantity":1}` | Review the returned cart and budget. |
| `view_cart` | `{}` | Verify the user's items and total. |
| `preview_order` | `{}` | Show the receipt, address, budget and ETA. Wait for explicit approval. |
| `place_order` | `{"confirmation_id":"<from preview_order>"}` | When `kind` is `placed`, use `order.order_id`. With `second`, ask again before using `preview.confirmation_id`. |
| `track_order` | `{"order_id":"<from place_order>"}` | Check `status`, `next_update_at` and `can_cancel`. |
| `cancel_order` | `{"order_id":"<from place_order>"}` | Cancel only when requested, before preparation begins. |

Search accepts `q`, `city`, `cuisine`, `min_rating`, `diet`, `allergens`, `min_spice`, `max_spice`, `max_price`, `max_eta`, `limit` and `offset`. A requested diet or allergy can narrow the saved profile. Search shows up to three dishes per restaurant. Use `get_menu` for the full eligible menu. An empty list means no match.

`add_to_cart` also supports `{"action":"set","dish_id":"D2114","quantity":2}`, `{"action":"swap","dish_id":"<old>","replacement_id":"<new>"}`, `{"action":"remove","dish_id":"<id>"}` and `{"action":"clear"}`. Swaps keep quantity. Each edit invalidates the review.

Use `accept_over_budget: true` only after the person approves the exact difference. Totals above ₹2,000 require two approvals, even if within budget. The first approval produces a new ID without placing an order. The second uses the same deadline. Keep confirmation IDs private and never retry a placement blindly.

### Accounts and carts

Send JSON for writes other than DELETE. Use the browser session cookie or an `Authorization: Bearer <token>` header. Successful login, signup, profile edits and cart mutations return the session view with `id`, `profile`, `revision`, `cart` and, for registered accounts, `email`. The browser sends `If-Match: "<id>:<revision>"` with edits. A stale write returns 409. Reload the session before deciding whether to retry.

| Method and route | Input or response |
| --- | --- |
| `POST /api/auth/signup` | `email`, `password` (8 characters minimum, 72 bytes maximum) and `profile`. Use the evaluation fields plus `address` and optional `location` with numeric `lat` and `lng`. Budget defaults to ₹500. |
| `POST /api/auth/login` | `email` and `password`. Sets a 24-hour HTTP-only cookie. |
| `GET /api/auth/session` | Current session or `null` for a guest. Invalid or expired credentials return 401. |
| `POST /api/auth/logout` | Send `{}`. Clears the cookie and revokes this account's existing sessions on all devices. |
| `GET /api/profile`, `PUT /api/profile` | Read or replace the full profile. Incompatible bag contents produce 409. Evaluation profiles are read-only. |
| `GET /api/profile/menu` | Open restaurants and dishes filtered by the stored city, diet and allergens. |
| `GET /api/cart`, `DELETE /api/cart` | View or clear the authenticated user's bag. |
| `POST /api/cart/items` | `{"dishId":"D0001","quantity":2}`. Quantity defaults to 1. Each dish allows 1–99 portions. |
| `PATCH /api/cart/items/:id`, `DELETE /api/cart/items/:id` | Set `{"quantity":3}` or remove the entire line. |
| `POST /api/cart/swap` | `{"dishId":"D0001","replacementId":"D0005"}`. A rejected replacement leaves the original intact. |

### Orders

Use the same authentication as the cart. All timestamps in these responses are Unix milliseconds.

| Method and route | Input or response |
| --- | --- |
| `POST /api/orders/preview` | Send `{}`. Returns the cart, delivery details, budget, `confirmationId`, `stage` and `expiresAt`. Only the newest review is valid, for at most five minutes. |
| `POST /api/orders/place` | Send `{"confirmationId":"<id>"}`. Include `"acceptOverBudget":true` only after permission. A 202 response supplies a new `preview` for a second approval above ₹2,000. A 201 response includes the placed `order` and updated `session`. |
| `GET /api/orders` | The signed-in user's latest 20 orders, newest first. |
| `GET /api/orders/:id` | Receipt, current status, cancellation eligibility and next transition time. |
| `POST /api/orders/:id/cancel` | Send `{}` before 40 seconds elapse. Repeating a successful cancellation returns the same result. |

An expired, edited, replaced or consumed review returns 409. Review the current bag again before confirming. Another user's order appears as 404. If a response is lost, check order history before trying again.

## Free Render preview

[render.yaml](render.yaml) describes one Free Node web service in Singapore with automatic deploys disabled. It installs build tools, checks the dataset, builds Express and React, and starts the compiled API. In production, Express serves `web/dist` at the same address as `/api` so the browser can use secure cookies. Health checks use `/api/health`.

Use a workspace with no payment method, a free Atlas cluster and a database user restricted to this app. For a Blueprint deployment, enter `MONGODB_URI` privately when prompted. Render generates `JWT_SECRET`. For a manual service, supply both as private environment variables or in a Render secret file named `.env`. Keep both out of Git and the frontend. Use only one of these deployment methods to avoid duplicate services.

[Render Free](https://render.com/docs/free) sleeps after 15 minutes without inbound traffic. The first request after sleep can take about a minute. Free hours are shared across the workspace. Without a payment method, exhausting the included bandwidth can suspend the service and exhausting build minutes can block new builds until the monthly reset. MongoDB Atlas holds accounts and orders across restarts.

## Verify the build

```sh
npm run check
npm run build
npm run build:web
npm start
```

`check` type-checks both applications and tests the catalogue, HTTP routes, accounts, carts and order lifecycle. The integration tests use isolated local databases even when Atlas is configured. They run serially to limit temporary disk usage. The first run needs network access for the database binary. `build` compiles the API to JavaScript. `start` runs that compiled API. Stop the development server before reusing its port.

**Evaluation status.** Automated checks cover commerce, HTTP and both generations of the MCP client. The Inspector and SDK demos exercise the tools directly. The required end-to-end natural-language evaluation is pending. There are no agent success, latency or cost figures yet.

## AI usage log

| Date | Tool | Contribution |
| --- | --- | --- |
| 21 Dec 2026 | OpenAI Codex | Inspected the supplied data, drafted the plan, implemented the TypeScript catalogue API and demo, wrote tests and documentation, and ran local checks. |
| 21 Dec 2026 | OpenAI Codex and built-in ImageGen | Adapted the [scroll reference](https://www.youtube.com/shorts/ntMr6DpXiP0) into an original React storefront, generated [illustrative food imagery](web/IMAGES.md), and checked desktop and mobile interactions. |
| 22 Dec 2026 | OpenAI Codex | Implemented MongoDB storage, authentication, profiles, evaluation tokens, cart validation and storefront controls. Added tests and a two-user demo, exercised the browser flow locally and updated the walkthrough. |
| 23 Dec 2026 | OpenAI Codex | Built simulated checkout, approval checks, tracking, history and cancellation. Tested concurrent requests, fixed local persistence and temporary disk usage, exercised the browser flow and deployed the preview on Render Free. Verified both cart and order demos against the hosted API with Atlas. |
| 23 Dec 2026 | OpenAI Codex | Implemented the Day 4 MCP tools and authentication, added the SDK demo and integration tests, checked all eight tools with MCP Inspector, updated the local MongoDB test dependency and documented client setup. |
