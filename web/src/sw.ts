/// <reference lib="webworker" />
import {
  cleanupOutdatedCaches,
  createHandlerBoundToURL,
  precacheAndRoute,
} from "workbox-precaching";
import { NavigationRoute, registerRoute } from "workbox-routing";

import {
  buildNotification,
  handleNotificationClick,
  parsePush,
} from "./push/swLogic.js";

declare const self: ServiceWorkerGlobalScope & {
  __WB_MANIFEST: Array<string | { url: string; revision: string | null }>;
};

precacheAndRoute(self.__WB_MANIFEST);
cleanupOutdatedCaches();

// App shell for client-side routes, never for API/admin/ops endpoints.
registerRoute(
  new NavigationRoute(
    // Precache keys carry a revision query, so a plain caches.match would miss.
    createHandlerBoundToURL("/index.html"),
    {
      denylist: [
        /^\/api\//,
        /^\/admin(\/|$)/,
        /^\/healthz/,
        /^\/readyz/,
        /^\/metrics/,
      ],
    },
  ),
);

self.addEventListener("message", (event) => {
  if ((event.data as { type?: string } | null)?.type === "SKIP_WAITING") {
    void self.skipWaiting();
  }
});
self.skipWaiting();
self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  const spec = buildNotification(parsePush(event.data?.text()));
  event.waitUntil(self.registration.showNotification(spec.title, spec.options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url =
    (event.notification.data as { url?: string } | null)?.url ?? "/lists";
  event.waitUntil(
    handleNotificationClick(url, self.location.origin, {
      matchAll: () =>
        self.clients.matchAll({ type: "window", includeUncontrolled: true }),
      openWindow: (u) => self.clients.openWindow(u),
    }),
  );
});
