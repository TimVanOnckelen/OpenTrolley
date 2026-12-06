import type { Item, Role, ShoppingList } from "@opentrolley/api-client";
import { generateNKeysBetween } from "@opentrolley/sync";
import { vi } from "vitest";

/** In-memory fake of the OpenTrolley REST API, installed as `globalThis.fetch`. */

export const CAT = {
  produce: "00000000-0000-4000-8000-000000000001",
  dairy: "00000000-0000-4000-8000-000000000002",
  bakery: "00000000-0000-4000-8000-000000000003",
};

const categories = [
  { id: CAT.produce, name: "Fruit & vegetables", iconKey: "category-produce" },
  { id: CAT.dairy, name: "Dairy & eggs", iconKey: "category-dairy-eggs" },
  { id: CAT.bakery, name: "Bakery", iconKey: "category-bakery" },
].map((c, i) => ({
  ...c,
  catalogKey: null,
  label: null,
  defaultLabel: null,
  hidden: false,
  rank: `a${i}`,
  version: 1,
  serverSeq: "1",
}));

let counter = 0;
const RANKS = generateNKeysBetween(null, null, 500);
const uuid = () =>
  `10000000-0000-4000-8000-${String(++counter).padStart(12, "0")}`;

export function makeItem(
  listId: string,
  name: string,
  extra: Partial<Item> = {},
): Item {
  const categoryId = extra.categoryId ?? CAT.produce;
  return {
    id: uuid(),
    listId,
    name,
    catalogId: null,
    originalText: null,
    iconKey: null,
    quantity: null,
    unit: null,
    note: null,
    categoryId,
    effectiveCategoryId: categoryId,
    checked: false,
    checkedAt: null,
    checkedBy: null,
    rank: RANKS[counter] ?? "z",
    createdBy: null,
    createdAt: "2026-01-01T10:00:00.000Z",
    updatedAt: "2026-01-01T10:00:00.000Z",
    deletedAt: null,
    version: 1,
    serverSeq: "1",
    ...extra,
  };
}

export function makeList(name: string, extra: Partial<ShoppingList> = {}) {
  return {
    id: uuid(),
    name,
    rank: RANKS[counter] ?? "z",
    archivedAt: null,
    deletedAt: null,
    createdBy: null,
    createdAt: "2026-01-01T10:00:00.000Z",
    updatedAt: "2026-01-01T10:00:00.000Z",
    version: 1,
    serverSeq: "1",
    ...extra,
  } as ShoppingList;
}

export interface FakeServer {
  lists: ShoppingList[];
  items: Item[];
  events: unknown[];
  /** Recorded requests as "METHOD /path" with the parsed JSON body. */
  calls: { key: string; body: unknown; search: URLSearchParams }[];
  categoryRanks: Record<string, string>;
  session: { role: Role | null };
  failItems: boolean;
  /** Every fetch rejects like a dropped connection. */
  offline: boolean;
  /** Mutations the sync endpoint received (including duplicates). */
  pushed: Record<string, unknown>[];
  /** Apply the next N pushes but drop the response (network failure mid-push). */
  dropPushResponses: number;
  /** Answer pushes with this HTTP status (server trouble) instead of processing them. */
  failPush: number | null;
  /** Next pull answers 410 resync_required once. */
  resyncRequired: boolean;
  /** Return a rejection code to reject a mutation. */
  reject: ((m: Record<string, unknown>) => string | null) | null;
  seq: number;
  /** Apply a change on the server as another device would (bumps serverSeq). */
  touch(entity: Item | ShoppingList): void;
  fetch: ReturnType<typeof vi.fn>;
  called(key: string): FakeServer["calls"];
  /** Pushed mutations matching op and entity id (any duplicates included). */
  pushedOps(op: string, entityId?: string): Record<string, unknown>[];
}

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
const err = (status: number, code: string, message = code, details?: unknown) =>
  json(status, { error: { code, message, details } });

const notifTypes = [
  "member_changes",
  "item_added",
  "item_changed",
  "item_checked",
  "list_cleared",
  "list_removed",
];
const notifPrefs = {
  enabled: true,
  includeNames: false,
  events: Object.fromEntries(notifTypes.map((t) => [t, true])) as Record<
    string,
    boolean
  >,
  eventTypes: notifTypes,
  serverEnabled: true,
};

export function installFakeServer(
  init: { role?: Role | null; lists?: ShoppingList[]; items?: Item[] } = {},
): FakeServer {
  const server: FakeServer = {
    lists: init.lists ?? [],
    items: init.items ?? [],
    events: [],
    calls: [],
    categoryRanks: {},
    session: { role: init.role === undefined ? "editor" : init.role },
    failItems: false,
    offline: false,
    pushed: [],
    dropPushResponses: 0,
    failPush: null,
    resyncRequired: false,
    reject: null,
    seq: 1,
    touch: (entity) => {
      entity.serverSeq = String(++server.seq);
      (entity as { version: number }).version += 1;
    },
    fetch: vi.fn(),
    called: (key) => server.calls.filter((c) => c.key === key),
    pushedOps: (op, entityId) =>
      server.pushed.filter(
        (m) =>
          m.op === op && (entityId === undefined || m.entityId === entityId),
      ),
  };

  const counts = () => {
    for (const l of server.lists) {
      const mine = server.items.filter(
        (i) => i.listId === l.id && !i.deletedAt,
      );
      (l as ShoppingList).itemCount = mine.length;
      (l as ShoppingList).checkedCount = mine.filter((i) => i.checked).length;
    }
  };

  const seen = new Map<string, Record<string, unknown>>();
  const changeOf = (entity: "item" | "list", row: Item | ShoppingList) => ({
    entity,
    id: row.id,
    serverSeq: row.serverSeq,
    deleted: Boolean(row.deletedAt),
    data: row,
  });
  const allChanges = () => [
    ...server.lists.map((l) => changeOf("list", l)),
    ...server.items.map((i) => changeOf("item", i)),
  ];
  const categoryChanges = () =>
    categories.map((c) => ({
      entity: "category",
      id: c.id,
      serverSeq: c.serverSeq,
      deleted: false,
      data: c,
    }));

  function applyMutation(m: Record<string, unknown>) {
    const p = (m.payload ?? {}) as Record<string, unknown>;
    const id = String(m.entityId);
    const stamp = (row: Item | ShoppingList) => {
      row.serverSeq = String(++server.seq);
      (row as { version: number }).version += 1;
    };
    const deny = server.reject?.(m);
    if (deny) return { status: "rejected", code: deny, message: deny };
    if (server.session.role === "viewer")
      return {
        status: "rejected",
        code: "insufficient_role",
        message: "read only",
      };
    if (m.entity === "list") {
      if (m.op === "create") {
        const list = makeList(String(p.name), {
          id,
          rank: String(p.rank ?? "n"),
        });
        server.lists.push(list);
        stamp(list);
        return { status: "accepted", change: changeOf("list", list) };
      }
      const list = server.lists.find((l) => l.id === id);
      if (!list)
        return {
          status: "rejected",
          code: "entity_not_found",
          message: "gone",
        };
      if (m.op === "rename") list.name = String(p.name);
      else if (m.op === "archive") list.archivedAt = "2026-02-01T00:00:00.000Z";
      else if (m.op === "unarchive") list.archivedAt = null;
      else if (m.op === "delete") list.deletedAt = "2026-02-01T00:00:00.000Z";
      else if (m.op === "restore") list.deletedAt = null;
      else if (m.op === "move") {
        const target = server.lists.find(
          (l) => l.id === (p.beforeId ?? p.afterId),
        );
        if (target) list.rank = target.rank + (p.beforeId ? "0" : "V");
      }
      stamp(list);
      return { status: "accepted", change: changeOf("list", list) };
    }
    if (m.op === "create") {
      if (server.items.some((i) => i.id === id))
        return { status: "rejected", code: "id_exists", message: "exists" };
      const item = makeItem(String(p.listId), String(p.name), {
        id,
        quantity: (p.quantity as string | null) ?? null,
        unit: (p.unit as string | null) ?? null,
        note: (p.note as string | null) ?? null,
        catalogId: (p.catalogId as string | null) ?? null,
        iconKey: (p.iconKey as string | null) ?? null,
        ...(p.categoryId
          ? {
              categoryId: String(p.categoryId),
              effectiveCategoryId: String(p.categoryId),
            }
          : {}),
        ...(p.rank ? { rank: String(p.rank) } : {}),
      });
      server.items.push(item);
      stamp(item);
      return { status: "accepted", change: changeOf("item", item) };
    }
    const item = server.items.find((i) => i.id === id);
    if (!item)
      return { status: "rejected", code: "entity_not_found", message: "gone" };
    if (m.op === "check") {
      item.checked = true;
      item.checkedAt = new Date().toISOString();
      item.checkedBy = { id: "u1", name: "Sam" };
    } else if (m.op === "uncheck") {
      item.checked = false;
      item.checkedAt = null;
      item.checkedBy = null;
    } else if (m.op === "delete") item.deletedAt = "2026-02-01T00:00:00.000Z";
    else if (m.op === "restore") item.deletedAt = null;
    else if (m.op === "update") Object.assign(item, p);
    else if (m.op === "move") {
      const target = server.items.find(
        (i) => i.id === (p.beforeId ?? p.afterId),
      );
      if (target) item.rank = target.rank + (p.beforeId ? "0" : "V");
    }
    stamp(item);
    return { status: "accepted", change: changeOf("item", item) };
  }

  function handleSync(
    path: string,
    method: string,
    url: URL,
    body: Record<string, unknown> | undefined,
  ): Response {
    if (path === "/sync/snapshot") {
      counts();
      const live = allChanges().filter((c) => !c.deleted);
      return json(200, {
        cursor: String(server.seq),
        serverTime: Date.now(),
        lists: live.filter((c) => c.entity === "list"),
        items: live.filter((c) => c.entity === "item"),
        categories: categoryChanges(),
        listCategoryOrders: server.lists.flatMap((l) =>
          Object.entries(server.categoryRanks).map(([categoryId, rank]) => ({
            entity: "listCategoryOrder",
            id: `${l.id}:${categoryId}`,
            serverSeq: "1",
            deleted: false,
            data: {
              listId: l.id,
              categoryId,
              rank,
              version: 1,
              serverSeq: "1",
            },
          })),
        ),
      });
    }
    if (path === "/sync/pull") {
      if (server.resyncRequired) {
        server.resyncRequired = false;
        return err(410, "resync_required", "stale");
      }
      counts();
      const cursor = Number(url.searchParams.get("cursor") ?? 0);
      return json(200, {
        changes: allChanges().filter((c) => Number(c.serverSeq) > cursor),
        cursor: String(server.seq),
        hasMore: false,
        serverTime: Date.now(),
      });
    }
    if (path === "/sync/push" && method === "POST") {
      if (server.failPush) return err(server.failPush, "unavailable");
      const results = (
        (body?.mutations ?? []) as Record<string, unknown>[]
      ).map((m) => {
        server.pushed.push(m);
        const key = String(m.mutationId);
        const previous = seen.get(key);
        if (previous) return { ...previous, duplicate: true };
        const result = { mutationId: key, ...applyMutation(m) };
        seen.set(key, result);
        return result;
      });
      if (server.dropPushResponses > 0) {
        server.dropPushResponses--;
        throw new TypeError("network dropped");
      }
      return json(200, {
        results,
        cursor: String(server.seq),
        serverTime: Date.now(),
      });
    }
    return err(404, "not_found", "unhandled " + path);
  }

  async function handle(request: Request): Promise<Response> {
    if (server.offline) throw new TypeError("offline");
    const url = new URL(request.url);
    const path = url.pathname.replace(/^\/api\/v1/, "");
    const method = request.method;
    let body: Record<string, unknown> | undefined;
    if (method !== "GET" && method !== "DELETE") {
      const text = await request.text();
      body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
    }
    server.calls.push({
      key: `${method} ${path}`,
      body,
      search: url.searchParams,
    });
    let m: RegExpMatchArray | null;

    if (path === "/auth/session") {
      if (!server.session.role) return err(401, "unauthorized");
      return json(200, {
        user: {
          id: "u1",
          email: "sam@example.test",
          displayName: "Sam",
          householdId: "h1",
          role: server.session.role,
        },
        session: {},
        csrfToken: "csrf-token",
      });
    }
    if (
      method !== "GET" &&
      request.headers.get("x-csrf-token") !== "csrf-token"
    ) {
      return err(403, "csrf_invalid");
    }
    if (server.session.role === "viewer" && method !== "GET") {
      return err(403, "forbidden");
    }

    if (path.startsWith("/sync/")) return handleSync(path, method, url, body);
    if (path === "/notifications/preferences") {
      if (method === "PUT") {
        const b = body as {
          enabled?: boolean;
          includeNames?: boolean;
          events?: Record<string, boolean>;
        };
        if (b.enabled !== undefined) notifPrefs.enabled = b.enabled;
        if (b.includeNames !== undefined)
          notifPrefs.includeNames = b.includeNames;
        Object.assign(notifPrefs.events, b.events);
      }
      return json(200, notifPrefs);
    }
    if (path === "/auth/logout") {
      server.session.role = null;
      return json(200, {});
    }

    if (path === "/lists" && method === "GET") {
      counts();
      const status = url.searchParams.get("status") ?? "active";
      const lists = server.lists.filter((l) =>
        l.deletedAt
          ? false
          : status === "archived"
            ? l.archivedAt
            : !l.archivedAt,
      );
      return json(200, { lists });
    }
    if (path === "/lists" && method === "POST") {
      const list = makeList(String(body?.name));
      server.lists.push(list);
      return json(201, list);
    }
    if ((m = path.match(/^\/lists\/([^/]+)$/))) {
      const list = server.lists.find((l) => l.id === m![1]);
      if (!list) return err(404, "not_found");
      counts();
      if (method === "GET") return json(200, list);
      if (method === "PATCH") {
        list.name = String(body?.name);
        return json(200, list);
      }
      if (method === "DELETE") {
        list.deletedAt = "2026-02-01T00:00:00.000Z";
        return json(200, list);
      }
    }
    if ((m = path.match(/^\/lists\/([^/]+)\/(archive|unarchive|restore)$/))) {
      const list = server.lists.find((l) => l.id === m![1]);
      if (!list) return err(404, "not_found");
      if (m[2] === "archive") list.archivedAt = "2026-02-01T00:00:00.000Z";
      else if (m[2] === "unarchive") list.archivedAt = null;
      else list.deletedAt = null;
      return json(200, list);
    }
    if ((m = path.match(/^\/lists\/([^/]+)\/move$/))) {
      const list = server.lists.find((l) => l.id === m![1])!;
      const target = String(body?.beforeId ?? body?.afterId);
      server.lists = server.lists.filter((l) => l !== list);
      const idx = server.lists.findIndex((l) => l.id === target);
      server.lists.splice(body?.beforeId ? idx : idx + 1, 0, list);
      return json(200, list);
    }
    if ((m = path.match(/^\/lists\/([^/]+)\/category-order$/))) {
      if (method === "GET") {
        return json(200, {
          categories: categories
            .map((c) => ({
              categoryId: c.id,
              rank: server.categoryRanks[c.id] ?? c.rank,
              defaultRank: c.rank,
              overridden: c.id in server.categoryRanks,
              hidden: false,
              category: c,
            }))
            .sort((a, b) => a.rank.localeCompare(b.rank)),
        });
      }
      server.categoryRanks = {};
      return json(200, { categories: [] });
    }
    if ((m = path.match(/^\/lists\/([^/]+)\/category-order\/([^/]+)$/))) {
      // Put the category first or after the named neighbour (enough for tests).
      server.categoryRanks[m[2]!] = body?.beforeId ? "Z0" : "z9";
      return json(200, { categories: [] });
    }
    if ((m = path.match(/^\/lists\/([^/]+)\/items$/)) && method === "GET") {
      if (server.failItems) return err(500, "boom");
      return json(200, {
        items: server.items.filter((i) => i.listId === m![1]),
      });
    }
    if ((m = path.match(/^\/lists\/([^/]+)\/quick-add$/))) {
      const listId = m[1]!;
      const text = String(body?.text);
      const parsed = /^(\d+(?:[.,]\d+)?)\s+(?:(kg|g|l)\s+)?(.+)$/i.exec(text);
      const name = parsed ? parsed[3]! : text;
      const quantity = parsed ? parsed[1]!.replace(",", ".") : null;
      const unit = parsed?.[2] ?? null;
      const existing = server.items.find(
        (i) =>
          i.listId === listId &&
          !i.checked &&
          !i.deletedAt &&
          i.name.toLowerCase() === name.toLowerCase(),
      );
      const mode = body?.onDuplicate ?? "ask";
      if (existing && mode === "ask") {
        return err(409, "equivalent_item_exists", "exists", {
          existingItem: existing,
          options: ["merge", "duplicate"],
        });
      }
      if (existing && mode === "merge") {
        existing.quantity = String(
          Number(existing.quantity ?? 1) + Number(quantity ?? 1),
        );
        return json(200, {
          item: existing,
          merged: true,
          catalogId: null,
          parsed: { quantity, unit, name },
        });
      }
      const item = makeItem(listId, name, {
        quantity,
        unit,
        originalText: text,
        ...(body?.categoryId ? { categoryId: String(body.categoryId) } : {}),
      });
      server.items.push(item);
      return json(201, {
        item,
        merged: false,
        catalogId: null,
        parsed: { quantity, unit, name },
      });
    }
    if ((m = path.match(/^\/lists\/([^/]+)\/items\/clear-completed$/))) {
      const done = server.items.filter(
        (i) => i.listId === m![1] && i.checked && !i.deletedAt,
      );
      done.forEach((i) => (i.deletedAt = "2026-02-01T00:00:00.000Z"));
      return json(200, {
        cleared: done.length,
        itemIds: done.map((i) => i.id),
      });
    }
    if (
      (m = path.match(/^\/items\/([^/]+)(?:\/(check|uncheck|restore|move))?$/))
    ) {
      const item = server.items.find((i) => i.id === m![1]);
      if (!item) return err(404, "not_found");
      const action = m[2];
      if (action === "check") {
        item.checked = true;
        item.checkedAt = new Date().toISOString();
        item.checkedBy = { id: "u1", name: "Sam" };
      } else if (action === "uncheck") {
        item.checked = false;
        item.checkedAt = null;
        item.checkedBy = null;
      } else if (action === "restore") {
        item.deletedAt = null;
      } else if (action === "move") {
        const target = server.items.find(
          (i) => i.id === (body?.beforeId ?? body?.afterId),
        )!;
        item.rank = body?.beforeId ? target.rank + "0" : target.rank + "V";
      } else if (method === "PATCH") {
        Object.assign(item, body);
        delete (item as Partial<Item> & { expectedVersion?: number })
          .expectedVersion;
        item.version += 1;
      } else if (method === "DELETE") {
        item.deletedAt = "2026-02-01T00:00:00.000Z";
      }
      return json(200, item);
    }
    if (path === "/suggestions") {
      const q = (url.searchParams.get("q") ?? "").toLowerCase();
      const catalog = [
        {
          name: "Apples",
          iconKey: "apple",
          categoryId: CAT.produce,
          fav: true,
        },
        {
          name: "Bananas",
          iconKey: "banana",
          categoryId: CAT.produce,
          fav: false,
        },
        { name: "Milk", iconKey: "milk", categoryId: CAT.dairy, fav: true },
      ];
      const listId = url.searchParams.get("listId");
      const hits = catalog.filter((c) =>
        q ? c.name.toLowerCase().includes(q) : c.fav,
      );
      return json(200, {
        suggestions: hits.map((c, i) => ({
          key: c.name.toLowerCase(),
          name: c.name,
          catalogId: null,
          iconKey: c.iconKey,
          categoryId: c.categoryId,
          unit: null,
          isFavorite: c.fav,
          recentCount: 0,
          matchedAlias: false,
          activeItemId:
            server.items.find(
              (it) => it.listId === listId && !it.checked && it.name === c.name,
            )?.id ?? null,
          score: 100 - i,
        })),
      });
    }
    if (path === "/favorites") return json(200, { favorites: [] });
    if (path === "/categories") return json(200, { categories });
    if (path === "/activity") {
      const cursor = Number(url.searchParams.get("cursor") ?? 0);
      const all = server.events as { serverSeq: string }[];
      const page = all.slice(cursor, cursor + 2);
      const next = cursor + 2 < all.length ? String(cursor + 2) : null;
      return json(200, { events: page, nextCursor: next });
    }
    return err(404, "not_found", `unhandled ${method} ${path}`);
  }

  server.fetch.mockImplementation((input: Request | string) =>
    handle(typeof input === "string" ? new Request(input) : input),
  );
  vi.stubGlobal("fetch", server.fetch);
  return server;
}
