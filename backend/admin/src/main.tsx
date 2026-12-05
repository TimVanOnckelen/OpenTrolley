import "@opentrolley/design-tokens/tokens.css";
import "@opentrolley/ui/styles.css";
import "./admin.css";

import { ThemeProvider, ToastProvider } from "@opentrolley/ui";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";

import { AdminApp } from "./AdminApp.js";
import { I18nProvider } from "./i18n.js";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <I18nProvider>
      <ThemeProvider storageKey="opentrolley.admin.theme">
        <ToastProvider>
          {/* Matches Vite `base: "/admin/"`; the backend serves the SPA under /admin. */}
          <BrowserRouter basename="/admin">
            <AdminApp />
          </BrowserRouter>
        </ToastProvider>
      </ThemeProvider>
    </I18nProvider>
  </StrictMode>,
);
