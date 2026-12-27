import { createRoot } from "react-dom/client";
import "@fontsource-variable/dm-sans";
import "@fontsource/instrument-serif/latin-400.css";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "./style.css";
import "./account.css";
import { App } from "./App";
import "./storefront.css";

createRoot(document.getElementById("root")!).render(<App />);
