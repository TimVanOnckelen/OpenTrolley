import { ThemeProvider } from "@opentrolley/ui";
import { QueryClientProvider } from "@tanstack/react-query";
import { render } from "@testing-library/react";
import axe from "axe-core";
import { MemoryRouter } from "react-router";

import { App } from "../App.js";
import { createQueryClient } from "../api/queryClient.js";
import { I18nProvider, type Locale } from "../i18n/index.js";

export function renderApp(path: string, locale: Locale = "en") {
  const client = createQueryClient();
  client.setDefaultOptions({
    queries: { retry: false, staleTime: 0, gcTime: 0 },
  });
  return render(
    <ThemeProvider>
      <I18nProvider initialLocale={locale}>
        <QueryClientProvider client={client}>
          <MemoryRouter initialEntries={[path]}>
            <App />
          </MemoryRouter>
        </QueryClientProvider>
      </I18nProvider>
    </ThemeProvider>,
  );
}

export async function violations(node: Element) {
  const results = await axe.run(node, {
    rules: { "color-contrast": { enabled: false } },
  });
  return results.violations.map((v) => `${v.id}: ${v.nodes[0]?.html}`);
}
