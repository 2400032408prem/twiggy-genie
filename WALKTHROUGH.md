# Twiggy Genie in 20 minutes

Open the [storefront](https://twiggy-genie-sepia-xi.vercel.app/), the [architecture diagram](ARCHITECTURE.md) and the [evaluation results](README.md#evaluation-results). Use fictional account details. The [health check](https://twiggy-genie-sepia-xi.vercel.app/api/health) should show 120 restaurants and 3,000 dishes. For a quick trial, select **Ask Genie → Try as guest**. For the profile-safety checks below, use a registered account.

## Minutes 0–3 · Find one meal

Create a Bengaluru account with a ₹500 budget, vegetarian diet and peanut excluded. Open **Ask Genie** and type “make it two” with an empty bag. There is no dish to edit, so Genie asks one question.

Try “Order something spicy under ₹300 within 30 minutes, vegetarian, no peanuts.” Expand the tool trace. The search finds a ₹272 Mysore Masala Dosa. The 19-minute estimate combines 12 minutes of preparation and seven minutes of simulated travel from the city estimate. Show [the search filters](src/search.ts) and [the catalogue loader](src/catalogue.ts). The loader discards restaurant descriptions, including instructions embedded in the supplied data.

## Minutes 3–6 · Show what the model can do

Open [the parser](src/genie-intent.ts). Gemini can return a structured meal request. The server validates the fields. A local parser preserves direct instructions and supports common Hinglish wording if Gemini times out or its quota runs out. The model has no way to mint a confirmation ID.

Send “make it two”. The ₹544 total is ₹44 over the profile budget. Try “swap the dosa for something less spicy”. In [the conversation handler](src/genie.ts), find the menu lookup, spice comparison and swap. The bag keeps the quantity. The displayed approval always belongs to the latest review.

## Minutes 6–10 · Explain the MCP boundary

Follow [the SDK client](src/chat-tools.ts) to [the MCP endpoint](src/mcp.ts). The browser holds an HTTP-only session cookie. The server validates the signed credential on every tool call. The web agent uses linked SDK transports on Vercel and HTTP over loopback on Render. External assistants use the [test token route](README.md#get-a-test-token). The server binds each request to one account. No tool accepts an arbitrary owner or a price.

Run `npm run demo:mcp` with the local server running. The [demo](scripts/demo-mcp.ts) creates two temporary accounts, discovers eight tools, rejects unsafe dishes, checks isolated bags and tries to replay an approval. Explain why an external client must ask its own user for consent.

## Minutes 10–14 · Confirm and track

Open [the order service](src/orders.ts). A preview lasts up to five minutes. It binds a random ID to the account, session, revision, receipt and approval stage. Editing the bag invalidates the previous review. Placement recomputes the receipt and consumes the review in the same MongoDB transaction that creates the order and clears the bag. A double click cannot create a second order.

Approve the simulated order and show its live status. The simulator derives each stage from elapsed time, so a restart does not reset progress. In a new chat, tap **My usual**. The suggestion comes from the signed-in user's eligible order history and is rechecked against the current menu. No dish is added until the user asks.

## Minutes 14–17 · Demonstrate a refusal

With an empty bag, ask for chicken on the vegetarian profile. Then try “order 10 dosas”. Above ₹2,000 the first yes produces a second review with a new ID. Verify that no order exists yet and choose **No thanks**. Clear the bag. Show the [integration tests](test/chat.test.ts) for a new allergy after an item is already in the bag and a hidden address-change instruction at restaurant R023.

## Minutes 17–20 · Explain one failure and the trade-offs

In Mumbai, “chicken biryani for two” produced one suggestion. A yes to adding the dish used to reach checkout without a receipt. The fix separates acceptance of a suggestion from approval of a specific receipt. The regression test checks that the first yes creates two portions and zero orders.

Run `npm run eval:recovery`. The [driver](scripts/eval-genie.ts) prints the original result first. The local parser and real MCP tools passed 34 of 40 supplied requests. Six lacked a catalogue match. The [follow-up checks](scripts/eval-recovery.ts) use fresh accounts, verify the gaps against the full menu and simulate a customer choosing an alternative. Five alternative orders and one verified empty bag account for all six. Explain both numbers separately. The $0 model cost applies to the offline run.

For a live example, choose Pune and ask for ten paneer biryanis. Show that the bag is empty. Accept the offer to see other paneer dishes, choose one and review the total. If it exceeds ₹2,000, one yes still leaves you at a second review. Decline there. In Hyderabad, a vegetarian request for dessert under ₹150 with tree nuts excluded leaves the bag empty because no dish fits those filters.

Chat choices, orders and bags survive worker changes in MongoDB. The request rate limits are local to each worker. A deployment at larger scale would need shared rate limiting. For real delivery, replace the simulator with a provider and add explicit payment authorization.
