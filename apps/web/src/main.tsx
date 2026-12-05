import "@fontsource-variable/inter";
import "@fontsource-variable/vazirmatn";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import App from "./App";
import { WidgetApp } from "./features/widget/WidgetApp";
import { I18nProvider } from "./lib/i18n";
import "./index.css";

const container = document.getElementById("root");
if (!container) {
  throw new Error("Root element #root is missing from index.html");
}

/** `?widget=1` renders the frameless always-on-top companion window. */
const params = new URLSearchParams(window.location.search);
const isWidget = params.get("widget") === "1" || window.location.hash.includes("widget=1");

if (!isWidget) {
  document.documentElement.dataset.surface = "app";
} else {
  // Applied before the first paint so the frameless window never flashes an
  // opaque rectangle over the call. `data-surface="widget"` is the CSS hook
  // that scopes transparency to `?widget=1` and nothing else.
  document.body.classList.add("widget-root");
  document.documentElement.dataset.surface = "widget";
  document.documentElement.style.background = "transparent";
}

createRoot(container).render(
  <StrictMode>
    <I18nProvider>{isWidget ? <WidgetApp /> : <App />}</I18nProvider>
  </StrictMode>,
);
