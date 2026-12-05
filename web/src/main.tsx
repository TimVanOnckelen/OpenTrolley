import "@opentrolley/design-tokens/tokens.css";
import "@opentrolley/ui/styles.css";
import "./app.css";

import { ThemeProvider } from "@opentrolley/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { registerSW } from "virtual:pwa-register";

import { App } from "./App.js";
import { I18nProvider } from "./i18n/index.js";

registerSW({ immediate: true });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <BrowserRouter>
          <App />
        </BrowserRouter>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>,
);
