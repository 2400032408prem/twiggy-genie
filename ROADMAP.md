# Twiggy Genie in six days

Build from 21 to 26 December 2026. Keep **Sunday 27 December** free for fixes and submission. The hard deadline is **11:59 PM IST**. Aim to submit by 6 PM IST because the links lock on submission.

The live project and the 20-minute code walkthrough carry equal weight. Each day, run a demo, try to break it, explain one design decision aloud, then commit the work you can explain. Record AI assistance and any failed tests as you go.

## Day 1 · Mon 21 Dec · Find a meal

- Load the supplied catalogue, preserve the IDs and verify the restaurant–dish links. Keep untrusted restaurant descriptions out of tool results.
- Build restaurant search and menu lookup. Filter by location, diet, allergens, cuisine, spice, price, rating and delivery time.
- Preview the React and Vite storefront. Test the scrolling dish, city switches, menu filters and a browser-only draft bag.
- **Demo** — Find a spicy vegetarian dish in Bengaluru for under ₹300 within 30 minutes, excluding peanuts. Explain why a rejected dish failed a filter.
- **Walkthrough** — How does a dish ID lead back to a restaurant? Which part of the ETA is an estimate?

## Day 2 · Tue 22 Dec · Keep users and carts separate

- Add MongoDB Atlas, sign-up, JWT authentication and a profile with address, city, diet, allergens and budget. Support veg, Jain, eggetarian and nonveg. Replace the browser draft with an authenticated cart.
- Implement `POST /api/eval/token` for a fresh isolated user per request. Use the authenticated identity for every cart read and write.
- Add quantities, removal and swaps. Check diet, allergens, city and restaurant availability on the server even when someone sends a dish ID directly. Compute totals from stored prices.
- **Demo** — Open two accounts. Add a dish in one, verify the other has an empty cart, then try a forbidden dish by ID.
- **Walkthrough** — Why can’t the browser choose the cart owner or the price?

## Day 3 · Wed 23 Dec · Confirm and track an order

- Preview the exact cart, total, address and ETA. Tie a short-lived, single-use confirmation ID to the owner and cart version. Recheck constraints at checkout.
- Handle a budget conflict explicitly. Require a second confirmation above ₹2,000. Test wrong-user, expired, replayed and edited-cart confirmations, including simultaneous requests.
- Simulate PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED. Implement tracking and cancellation. Deploy a first backend preview with persistent data.
- **Demo** — Preview one meal, change it to two, then show the old ID fails. Place the revised order once, track it and test cancellation.
- **Walkthrough** — Why must confirmation be enforced in code? What prevents two orders from a double click?

## Day 4 · Thu 24 Dec · Connect an external assistant

- Use the official MCP TypeScript SDK to expose the same commerce functions through authenticated Streamable HTTP at `/mcp`. Give each tool typed input and output schemas.
- Keep the eight names exact — `search_restaurants`, `get_menu`, `add_to_cart`, `view_cart`, `preview_order`, `place_order`, `track_order` and `cancel_order`.
- **Demo** — Obtain a test token, connect MCP Inspector to the deployed endpoint and exercise all eight tools. Repeat a call without a token and with a second user.
- **Walkthrough** — Which parts belong to MCP, and which business rules still run for a direct API call?

## Day 5 · Fri 25 Dec · Let Genie take the order

- Connect Gemini to the same MCP server. Extend the React storefront with streaming chat over Server-Sent Events, a readable tool trace and a live cart. Keep secrets on the server.
- Connect the Vercel frontend to the Render API and verify the public routes after the backend has been idle.
- Handle follow-ups and swaps, ask one focused question for vague requests, show the final cart and wait for a clear yes. Treat catalogue text as untrusted input.
- Run an initial set of sample conversations. Save the first genuine failure, its cause and the regression test.
- **Demo** — Compare “make it two” in an empty conversation with the same message after choosing a dish. Try a hidden instruction and an allergy conflict.
- **Walkthrough** — How does Genie decide when to ask, act or refuse?

## Day 6 · Sat 26 Dec · Measure and rehearse

- Run at least 25 of the 40 supplied intents end to end, aiming for all 40. Report success, constraint violations, average tool calls, latency and cost in the README. Distinguish measured costs from estimates.
- Fix failures, rerun the tests and check the deployed app from a fresh browser session. Try a real external MCP client again. Prioritize mandatory flows before any bonus feature such as Hinglish.
- Finish setup instructions, safe test access, `.env.example`, feature status, the AI usage log, architecture diagram, data model and trade-offs. Rehearse the 20-minute walkthrough.
- **Demo** — Start from a fresh checkout, reproduce the evaluation and explain one failure and its fix.

## Sun 27 Dec · Submission buffer

Verify the public repository and its history contain no secrets. Check both links in an incognito window, test the live token endpoint and place a simulated order. Prepare three lines on what works, how it works and what comes next, within 600 characters. Submit only after checking both URLs. Keep the deployment available through 31 January 2027.
