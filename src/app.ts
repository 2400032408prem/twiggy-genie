import express, { type ErrorRequestHandler } from "express";
import { accountRoutes } from "./account-routes.js";
import type { Accounts } from "./accounts.js";
import type { Orders } from "./orders.js";
import { CommerceError } from "./cart.js";
import { z } from "zod";
import { allergen, cities, diet, type Catalogue } from "./catalogue.js";
import { getMenu, searchRestaurants } from "./search.js";
import { mcpEndpoint } from "./mcp.js";
import type { interpret } from "./genie-intent.js";

// HTTP query parameters arrive as strings. Reject unknown filters and bad
// values so a misspelled restriction cannot silently broaden the results.
const numberParam = z.string().trim().min(1).pipe(z.coerce.number());
const menuFields = {
  diet: diet.default("nonveg"),
  allergens: z.string().transform(s => s.split(",").map(a => a.trim()))
    .pipe(z.array(allergen)).default([]),
  q: z.string().trim().min(1).max(100).optional(),
  minSpice: numberParam.pipe(z.int().min(0).max(5)).optional(),
  maxPrice: numberParam.pipe(z.int().nonnegative()).optional(),
  maxEta: numberParam.pipe(z.int().nonnegative()).optional(),
  lat: numberParam.pipe(z.number().min(-90).max(90)).optional(),
  lng: numberParam.pipe(z.number().min(-180).max(180)).optional(),
};

type Coordinates = { lat?: number; lng?: number };
const paired = ({ lat, lng }: Coordinates) => (lat === undefined) === (lng === undefined);
const pairError = "Provide both lat and lng, or omit both.";
function withLocation<T extends Coordinates>({ lat, lng, ...rest }: T) {
  const location = lat === undefined || lng === undefined ? undefined : { lat, lng };
  return { ...rest, location };
}

const menuQuery = z.strictObject(menuFields).refine(paired, pairError).transform(withLocation);
const searchQuery = z.strictObject({
  ...menuFields,
  city: z.enum(cities),
  cuisine: z.string().trim().min(1).max(60).optional(),
  minRating: numberParam.pipe(z.number().min(0).max(5)).optional(),
}).refine(paired, pairError).transform(withLocation);

export function createApp(catalogue: Catalogue, accounts?: Accounts, orders?: Orders, planner?: typeof interpret) {
  const app = express();
  app.disable("x-powered-by");
  if (process.env.RENDER === "true" || process.env.VERCEL === "1") app.set("trust proxy", 1);
  app.use(express.json({ limit: "16kb" }));

  app.get("/api/health", (_req, res) => {
    res.json({ status: "ok", restaurants: catalogue.restaurants.length, dishes: catalogue.byDishId.size });
  });

  app.get("/api/restaurants", (req, res) => {
    const parsed = searchQuery.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ issues: parsed.error.issues });
    res.json({ restaurants: searchRestaurants(catalogue, parsed.data) });
  });

  app.get("/api/restaurants/:id/menu", (req, res) => {
    const parsed = menuQuery.safeParse(req.query);
    if (!parsed.success) return res.status(400).json({ issues: parsed.error.issues });
    const menu = getMenu(catalogue, req.params.id, parsed.data);
    if (!menu) return res.status(404).json({ error: "Restaurant not found" });
    res.json(menu);
  });
  if (accounts) app.use("/api", accountRoutes(accounts, orders, catalogue, planner));
  if (accounts && orders) app.all("/mcp", mcpEndpoint({ catalogue, accounts, orders }));
  const handleError: ErrorRequestHandler = (error, _req, res, _next) => {
    if (error instanceof CommerceError) {
      res.status(error.status).json({ code: error.code, error: error.message });
    } else if (error instanceof z.ZodError) {
      res.status(400).json({ code: "INVALID_INPUT", error: "Check the submitted fields.",
        fields: error.issues.map(issue => issue.path.join(".")) });
    } else if (error.type === "entity.parse.failed" || error.type === "entity.too.large") {
      res.status(error.status).json({ error: "Invalid JSON or request too large." });
    } else {
      res.status(500).json({ error: "Could not complete the request. Please try again." });
    }
  };
  app.use(handleError);
  return app;
}
