/**
 * Cross-tab coordination. Web Locks serialize outbox writes and pushes across
 * tabs of the same user database; a BroadcastChannel tells the other tabs to
 * re-read the outbox. Both degrade to in-process behaviour when unavailable.
 */
const tails = new Map<string, Promise<unknown>>();

/** Runs `fn` exclusively for `name` across tabs (or just this page as a fallback). */
export function withLock<T>(name: string, fn: () => Promise<T>): Promise<T> {
  const locks = (
    globalThis as {
      navigator?: {
        locks?: {
          request<R>(name: string, cb: () => Promise<R>): Promise<R>;
        };
      };
    }
  ).navigator?.locks;
  if (locks) return locks.request(name, fn);
  const run = () => fn();
  const result = (tails.get(name) ?? Promise.resolve()).then(run, run);
  tails.set(
    name,
    result.catch(() => undefined),
  );
  return result;
}

export interface TabChannel {
  post(message: { type: string }): void;
  close(): void;
}

/** BroadcastChannel wrapper; messages are never delivered to the sender. */
export function openTabChannel(
  name: string,
  onMessage: (message: { type: string }) => void,
): TabChannel {
  if (typeof BroadcastChannel === "undefined")
    return { post: () => undefined, close: () => undefined };
  const channel = new BroadcastChannel(name);
  channel.onmessage = (event) => onMessage(event.data as { type: string });
  return {
    post: (message) => channel.postMessage(message),
    close: () => channel.close(),
  };
}
