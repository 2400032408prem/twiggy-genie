import { createApp } from "./app.js";
import { loadCatalogue } from "./catalogue.js";

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? "127.0.0.1";
createApp(loadCatalogue()).listen(port, host, () => {
  console.log(`Twiggy Commerce API listening on http://${host}:${port}/api/health`);
});
