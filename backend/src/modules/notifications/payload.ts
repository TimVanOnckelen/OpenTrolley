/**
 * Pure notification vocabulary and payload builder (SPEC 5.10, NOTIFY-08).
 * No I/O here so clients and tests can reuse the exact same rules.
 *
 * Minimum-content rules: a payload carries the list name, per-type counts and
 * opaque ids. Item names appear only when the recipient opted in
 * (`includeNames`), never notes, quantities, e-mail addresses, tokens or links.
 */
export const eventTypes = [
  "member_changes",
  "item_added",
  "item_changed",
  "item_checked",
  "list_cleared",
  "list_removed",
] as const;
export type NotificationEventType = (typeof eventTypes)[number];

/** Activity actions that notify; everything else (moves, reorders, ...) never does. */
const actionTypes: Record<string, NotificationEventType> = {
  "item.created": "item_added",
  "item.merged": "item_added",
  "item.updated": "item_changed",
  "item.deleted": "item_changed",
  "item.checked": "item_checked",
  "item.unchecked": "item_checked",
  "item.restored": "item_checked",
  "items.cleared": "list_cleared",
  "list.deleted": "list_removed",
  "list.archived": "list_removed",
};

export function notificationTypeOf(
  action: string,
): NotificationEventType | null {
  return actionTypes[action] ?? null;
}

export type DeliverySummary = {
  counts: Partial<Record<NotificationEventType, number>>;
  /** At most MAX_NAMES item names, only for recipients with includeNames. */
  names?: string[];
  /** Registration ids still to be tried after a partial failure. */
  retryTargets?: string[];
};

export const MAX_NAMES = 3;
const MAX_NAME_LENGTH = 40;

export function addToSummary(
  summary: DeliverySummary,
  type: NotificationEventType,
  name?: string,
): void {
  summary.counts[type] = (summary.counts[type] ?? 0) + 1;
  if (name && (summary.names?.length ?? 0) < MAX_NAMES) {
    (summary.names ??= []).push(name.slice(0, MAX_NAME_LENGTH));
  }
}

export type PushPayload = {
  title: string;
  body: string;
  /** Opaque routing data for the client; contains ids and counts only. */
  data: {
    v: 1;
    kind: "list" | "household";
    listId: string | null;
    counts: DeliverySummary["counts"];
    /** Origin of PUBLIC_URL; lets clients with several profiles pick the right one. */
    server?: string;
  };
};

const phrases: Record<NotificationEventType, [string, string]> = {
  member_changes: ["1 membership change", "{n} membership changes"],
  item_added: ["1 item added", "{n} items added"],
  item_changed: ["1 item changed", "{n} items changed"],
  item_checked: ["1 item checked", "{n} items checked"],
  list_cleared: ["Completed items cleared", "Completed items cleared"],
  list_removed: ["List removed", "List removed"],
};

export function buildPayload(input: {
  listId: string | null;
  listName: string;
  summary: DeliverySummary;
  /** Configured PUBLIC_URL; only its origin is sent. */
  publicUrl?: string | undefined;
}): PushPayload {
  const entries = eventTypes
    .map((type) => [type, input.summary.counts[type] ?? 0] as const)
    .filter(([, n]) => n > 0);
  const total = entries.reduce((sum, [, n]) => sum + n, 0);
  let body: string;
  const first = entries[0];
  if (entries.length === 1 && first) {
    const [type, n] = first;
    const [one, many] = phrases[type];
    body = (n === 1 ? one : many).replace("{n}", String(n));
    const names = input.summary.names;
    if (
      names &&
      names.length > 0 &&
      names.length === n &&
      type !== "list_cleared"
    )
      body = `${body}: ${names.join(", ")}`;
  } else {
    body = `${total} changes`;
  }
  return {
    title: input.listName || "OpenTrolley",
    body,
    data: {
      v: 1,
      kind: input.listId ? "list" : "household",
      listId: input.listId,
      counts: input.summary.counts,
      ...serverField(input.publicUrl),
    },
  };
}

function serverField(publicUrl: string | undefined): { server?: string } {
  if (!publicUrl) return {};
  try {
    return { server: new URL(publicUrl).origin };
  } catch {
    return {};
  }
}
