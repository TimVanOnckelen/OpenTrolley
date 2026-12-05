import "@opentrolley/design-tokens/tokens.css";
import "@opentrolley/ui/styles.css";
import "./app.css";
import "./shopping.css";

import { ThemeProvider } from "@opentrolley/ui";
import { QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { registerSW } from "virtual:pwa-register";

import { App } from "./App.js";
import { createQueryClient } from "./api/queryClient.js";
import { I18nProvider } from "./i18n/index.js";

const queryClient = createQueryClient();

registerSW({ immediate: true });

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <ThemeProvider>
      <I18nProvider>
        <QueryClientProvider client={queryClient}>
          <BrowserRouter>
            <App />
          </BrowserRouter>
        </QueryClientProvider>
      </I18nProvider>
    </ThemeProvider>
  </StrictMode>,
);
