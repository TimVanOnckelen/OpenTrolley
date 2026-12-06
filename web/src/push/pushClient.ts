import { api, unwrap } from "../api/client.js";

/** Web Push client logic (NOTIFY-04). Browser APIs are read lazily so tests can stub them. */

export type PushSupport = "supported" | "unsupported" | "needs-install";

export function pushSupport(): PushSupport {
  const hasApis =
    typeof navigator !== "undefined" &&
    "serviceWorker" in navigator &&
    typeof window !== "undefined" &&
    "PushManager" in window &&
    "Notification" in window;
  if (hasApis) return "supported";
  // iOS Safari only exposes Web Push to a PWA added to the home screen.
  const ua = typeof navigator === "undefined" ? "" : navigator.userAgent;
  const standalone =
    typeof window !== "undefined" &&
    (window.matchMedia?.("(display-mode: standalone)").matches === true ||
      (navigator as { standalone?: boolean }).standalone === true);
  if (/iPad|iPhone|iPod/.test(ua) && !standalone) return "needs-install";
  return "unsupported";
}

export function urlBase64ToUint8Array(value: string): Uint8Array<ArrayBuffer> {
  const padded = value + "=".repeat((4 - (value.length % 4)) % 4);
  const raw = atob(padded.replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

function sameKey(a: ArrayBuffer | null | undefined, b: Uint8Array): boolean {
  if (!a) return false;
  const x = new Uint8Array(a);
  return x.length === b.length && x.every((v, i) => v === b[i]);
}

/** `serviceWorker.ready` never settles without a registered worker (dev, private mode): bound it. */
function swReady(timeoutMs = 4000): Promise<ServiceWorkerRegistration> {
  return Promise.race([
    navigator.serviceWorker.ready,
    new Promise<never>((_, reject) =>
      setTimeout(
        () => reject(new Error("service worker not ready")),
        timeoutMs,
      ),
    ),
  ]);
}

interface Stored {
  id: string;
  endpoint: string;
}
const storageKey = (userId: string) => `opentrolley.webpush.${userId}`;

function readStored(userId: string): Stored | null {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    return raw ? (JSON.parse(raw) as Stored) : null;
  } catch {
    return null;
  }
}
function writeStored(userId: string, value: Stored | null): void {
  try {
    if (value)
      window.localStorage.setItem(storageKey(userId), JSON.stringify(value));
    else window.localStorage.removeItem(storageKey(userId));
  } catch {
    // ignore unavailable storage
  }
}

export type PushStatus =
  "unsupported" | "needs-install" | "denied" | "subscribed" | "unsubscribed";

export async function getPushStatus(): Promise<PushStatus> {
  const support = pushSupport();
  if (support !== "supported") return support;
  if (Notification.permission === "denied") return "denied";
  try {
    const reg = await swReady();
    return (await reg.pushManager.getSubscription())
      ? "subscribed"
      : "unsubscribed";
  } catch {
    return "unsubscribed";
  }
}

export type EnableResult =
  "subscribed" | "denied" | "unsupported" | "needs-install" | "not_configured";

async function register(userId: string, sub: PushSubscription): Promise<void> {
  const json = sub.toJSON();
  const p256dh = json.keys?.p256dh;
  const auth = json.keys?.auth;
  if (!json.endpoint || !p256dh || !auth)
    throw new Error("incomplete subscription");
  const result = await unwrap(
    api().POST("/api/v1/push/web/subscriptions", {
      body: {
        endpoint: json.endpoint,
        keys: { p256dh, auth },
        userAgent: navigator.userAgent.slice(0, 300),
      },
    }),
  );
  writeStored(userId, { id: result.id, endpoint: json.endpoint });
}

/** Ask permission, subscribe with the server's VAPID key (re-subscribing on key change) and register. */
export async function enablePush(userId: string): Promise<EnableResult> {
  const support = pushSupport();
  if (support !== "supported") return support;
  let permission: NotificationPermission = Notification.permission;
  if (permission === "default")
    permission = await Notification.requestPermission();
  if (permission !== "granted") return "denied";

  let publicKey: string;
  try {
    publicKey = (await unwrap(api().GET("/api/v1/push/web/vapid-public-key")))
      .publicKey;
  } catch (error) {
    if ((error as { status?: number }).status === 503) return "not_configured";
    throw error;
  }
  const key = urlBase64ToUint8Array(publicKey);
  const reg = await swReady();
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub.options?.applicationServerKey, key)) {
    // Server VAPID key changed: the old subscription can never receive anything.
    await forgetRegistration(userId, sub.endpoint);
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey: key,
  });
  await register(userId, sub);
  return "subscribed";
}

async function forgetRegistration(
  userId: string,
  endpoint?: string,
): Promise<void> {
  const stored = readStored(userId);
  if (!stored || (endpoint && stored.endpoint !== endpoint)) return;
  try {
    await unwrap(
      api().DELETE("/api/v1/push/web/subscriptions/{id}", {
        params: { path: { id: stored.id } },
      }),
    );
  } catch (error) {
    // Already gone on the server is fine; other failures must not block local cleanup.
    void error;
  }
  writeStored(userId, null);
}

/** Remove the server registration and the browser subscription (disable, and on sign-out). */
export async function disablePush(userId: string): Promise<void> {
  await forgetRegistration(userId);
  if (pushSupport() !== "supported") return;
  try {
    const reg = await swReady();
    const sub = await reg.pushManager.getSubscription();
    await sub?.unsubscribe();
  } catch {
    // best effort
  }
}
