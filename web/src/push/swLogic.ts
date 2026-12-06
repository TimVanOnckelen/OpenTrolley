/**
 * Pure service worker logic (push display and notification click routing).
 * Kept free of service worker globals so it is unit-testable; `sw.ts` wires it up.
 */

export interface PushData {
  v?: number;
  kind?: "list" | "household";
  listId?: string | null;
}

export interface PushMessage {
  title: string;
  body: string;
  data: PushData;
}

export interface NotificationSpec {
  title: string;
  options: {
    body: string;
    tag: string;
    renotify: false;
    icon: string;
    badge: string;
    data: { url: string };
  };
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Same-origin path to open for a payload; only ever `/lists` or `/lists/<uuid>`. */
export function targetUrl(data: PushData | undefined): string {
  const id = data?.listId;
  return typeof id === "string" && UUID.test(id) ? `/lists/${id}` : "/lists";
}

/** Tolerant parse: a malformed payload still produces a generic notification. */
export function parsePush(text: string | null | undefined): PushMessage {
  const fallback: PushMessage = { title: "OpenTrolley", body: "", data: {} };
  if (!text) return fallback;
  try {
    const raw = JSON.parse(text) as Partial<PushMessage> | null;
    if (!raw || typeof raw !== "object") return fallback;
    return {
      title:
        typeof raw.title === "string" && raw.title
          ? raw.title.slice(0, 200)
          : "OpenTrolley",
      body: typeof raw.body === "string" ? raw.body.slice(0, 500) : "",
      data:
        raw.data && typeof raw.data === "object" && !Array.isArray(raw.data)
          ? raw.data
          : {},
    };
  } catch {
    return fallback;
  }
}

/** `tag` is the topic (one notification per list), so a newer one replaces an older one silently. */
export function buildNotification(message: PushMessage): NotificationSpec {
  const topic =
    targetUrl(message.data) !== "/lists"
      ? `list-${message.data.listId}`
      : "household";
  return {
    title: message.title,
    options: {
      body: message.body,
      tag: topic,
      renotify: false,
      icon: "/icon.svg",
      badge: "/icon.svg",
      data: { url: targetUrl(message.data) },
    },
  };
}

export interface ClientLike {
  url: string;
  focus(): Promise<unknown>;
  navigate?(url: string): Promise<unknown>;
}

/** Only ever `/lists` or `/lists/<uuid>` on our own origin; anything else becomes `/lists`. */
export function safeTarget(url: string, origin: string): string {
  try {
    const u = new URL(url, origin);
    if (
      u.origin === origin &&
      /^\/lists(\/[0-9a-f-]{36})?$/i.test(u.pathname)
    ) {
      const id = u.pathname.split("/")[2];
      if (!id || UUID.test(id)) return u.pathname;
    }
  } catch {
    // fall through
  }
  return "/lists";
}

/** Focus an open window (navigating it to the target) or open a new one. */
export async function handleNotificationClick(
  url: string,
  origin: string,
  clients: {
    matchAll(): Promise<readonly ClientLike[]>;
    openWindow(url: string): Promise<unknown>;
  },
): Promise<void> {
  const target = new URL(safeTarget(url, origin), origin).href;
  const open = await clients.matchAll();
  const own = open.find((c) => new URL(c.url).origin === origin);
  if (own) {
    try {
      if (own.navigate && own.url !== target) await own.navigate(target);
    } catch {
      // navigation can fail for uncontrolled clients; focusing is still useful
    }
    await own.focus();
    return;
  }
  await clients.openWindow(target);
}
