import type {
  ActivityPage,
  Category,
  Favorite,
  Item,
  ListCategoryOrder,
  QuickAddResponse,
  ShoppingList,
  Suggestion,
} from "@opentrolley/api-client";
import {
  matchCatalogItem,
  normalizeText,
  parseQuickAdd,
} from "@opentrolley/catalog";
import { compareRanked, type Outbox } from "@opentrolley/sync";

import type { Locale } from "../i18n";
import {
  RepoError,
  type CurrentUser,
  type ItemPatch,
  type ListStatus,
  type ListsRepository,
  type Placement,
} from "../repository";
import { catalogIndex } from "../suggestions";
import type { SyncEngine } from "./engine";
import {
  appendRank,
  findEquivalent,
  openItems,
  overlay,
  sameUnit,
  visibleItems,
  visibleLists,
  type OverlayState,
} from "./overlay";
import type { ReplicaStore } from "./replica";

export interface OfflineRepoDeps {
  store: ReplicaStore;
  outbox: Outbox;
  engine: SyncEngine;
  /** Network implementation used for operations the sync protocol does not carry. */
  rest: ListsRepository;
  newId(): string;
  /** Upper bound for a REST attempt, so a dead network never blocks the UI. */
  restTimeoutMs?: number;
}

const USER_KEY = "user";
const FAVORITES_KEY = "favorites";
const SUGGESTIONS_KEY = "suggestions";

export const needsConnection = (): RepoError =>
  new RepoError(
    0,
    "needs_connection",
    "This action needs a connection to the server.",
  );

const place = (p: Placement) =>
  "beforeId" in p ? { beforeId: p.beforeId } : { afterId: p.afterId };

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      timer = setTimeout(() => reject(needsConnection()), ms);
    }),
  ]).finally(() => clearTimeout(timer));
}

/**
 * ListsRepository over the local replica (SYNC-01/02). Reads come from SQLite with unsynced
 * outbox mutations layered on top; writes are persisted in the outbox first, then pushed by
 * the sync engine. Operations the push protocol does not support (category order, favorites,
 * activity) use REST and fail with `needs_connection` while offline.
 */
export function createOfflineRepository(d: OfflineRepoDeps): ListsRepository {
  const { store, outbox, engine, rest } = d;
  const restTimeout = d.restTimeoutMs ?? 10_000;

  const online = async <T>(fn: () => Promise<T>): Promise<T> => {
    try {
      return await withTimeout(fn(), restTimeout);
    } catch (err) {
      if (
        err instanceof RepoError &&
        err.status === 0 &&
        err.code !== "needs_connection"
      )
        throw needsConnection();
      throw err;
    }
  };

  async function actor() {
    const user = await store.getJson<CurrentUser>(USER_KEY);
    return user ? { id: user.id, name: user.displayName } : null;
  }

  async function state(listId?: string): Promise<OverlayState> {
    const [lists, items, categories, who] = await Promise.all([
      store.lists(),
      store.items(listId),
      store.categories(),
      actor(),
    ]);
    return overlay(
      lists,
      items,
      // Another user's unsent work must not leak into this user's view.
      engine.writeBlock() === "user_mismatch"
        ? []
        : outbox.pending().map((e) => e.mutation),
      { categories, actor: who },
    );
  }

  function assertWritable(): void {
    const block = engine.writeBlock();
    if (block === "signed_out")
      throw new RepoError(
        401,
        "session_expired",
        "Sign in again to make changes.",
      );
    if (block === "user_mismatch")
      throw new RepoError(
        409,
        "user_mismatch",
        "Another account's unsent changes are on this device.",
      );
    if (block === "access_revoked")
      throw new RepoError(
        403,
        "access_revoked",
        "Access to this household was removed.",
      );
  }

  async function enqueue(
    entity: "item" | "list",
    entityId: string,
    op: string,
    payload: Record<string, unknown> = {},
    baseVersion?: number,
  ): Promise<void> {
    assertWritable();
    await outbox.enqueue({
      entity,
      entityId,
      op,
      payload,
      ...(baseVersion !== undefined ? { baseVersion } : {}),
    });
    engine.notifyLocalChange();
  }

  const hasPending = (entityId: string) =>
    outbox.pending().some((e) => e.mutation.entityId === entityId);

  const requireItem = (s: OverlayState, id: string): Item => {
    const item = s.items.get(id);
    if (!item || item.deletedAt)
      throw new RepoError(404, "not_found", "Item not found");
    return item;
  };

  const requireList = (s: OverlayState, id: string): ShoppingList => {
    const list = visibleLists(s).find((l) => l.id === id);
    if (!list) throw new RepoError(404, "not_found", "List not found");
    return list;
  };

  const listOp = async (
    id: string,
    op: string,
    payload: Record<string, unknown> = {},
  ) => {
    await enqueue("list", id, op, payload);
  };

  return {
    async currentUser() {
      const cached = await store.getJson<CurrentUser>(USER_KEY);
      try {
        const user = await withTimeout(
          rest.currentUser(),
          cached ? 4_000 : restTimeout,
        );
        await store.setJson(USER_KEY, user);
        return user;
      } catch (err) {
        if (
          cached &&
          !(
            err instanceof RepoError &&
            (err.status === 401 || err.status === 403)
          )
        )
          return cached; // offline: the last known role keeps the UI usable
        throw err instanceof RepoError && err.code === "needs_connection"
          ? new RepoError(0, "network_error", "Network error")
          : err;
      }
    },

    async lists(status: ListStatus) {
      return visibleLists(await state()).filter((l) =>
        status === "archived" ? !!l.archivedAt : !l.archivedAt,
      );
    },
    async list(id) {
      return requireList(await state(), id);
    },
    async createList(name) {
      const id = d.newId();
      const s = await state();
      const rank = appendRank(visibleLists(s));
      await enqueue("list", id, "create", { name, rank });
      return requireList(await state(), id);
    },
    renameList: (id, name) => listOp(id, "rename", { name }),
    moveList: (id, p) => listOp(id, "move", place(p)),
    archiveList: (id) => listOp(id, "archive"),
    unarchiveList: (id) => listOp(id, "unarchive"),
    deleteList: (id) => listOp(id, "delete"),
    restoreList: (id) => listOp(id, "restore"),

    async categories(locale: Locale) {
      return localizedCategories(await store.categories(), locale);
    },
    async categoryOrder(listId, locale): Promise<ListCategoryOrder> {
      const [categories, overrides] = await Promise.all([
        store.categories(),
        store.categoryOverrides(listId),
      ]);
      const byId = new Map(overrides.map((o) => [o.categoryId, o.rank]));
      const localized = localizedCategories(categories, locale);
      return {
        categories: localized
          .map((c) => ({
            categoryId: c.id,
            rank: byId.get(c.id) ?? c.rank,
            defaultRank: c.rank,
            overridden: byId.has(c.id),
            hidden: c.hidden,
            category: c,
          }))
          .sort((a, b) =>
            compareRanked(
              { rank: a.rank, id: a.categoryId },
              { rank: b.rank, id: b.categoryId },
            ),
          ),
      };
    },
    async setCategoryOrder(listId, categoryId, p) {
      await online(() => rest.setCategoryOrder(listId, categoryId, p));
      void engine.sync("rest");
    },
    async resetCategoryOrder(listId) {
      await online(() => rest.resetCategoryOrder(listId));
      void engine.sync("rest");
    },

    async items(listId) {
      return visibleItems(await state(listId), listId);
    },

    async quickAdd(listId, input): Promise<QuickAddResponse> {
      const parsed = parseQuickAdd(input.text);
      if (!parsed.name)
        throw new RepoError(
          400,
          "validation_error",
          "The text has no item name.",
        );
      const match = matchCatalogItem(catalogIndex, parsed.name, {
        lang: input.locale,
      });
      const name = match ? match.name[input.locale] : parsed.name.slice(0, 200);
      const catalogId = match?.id ?? null;
      const s = await state(listId);
      requireList(s, listId);
      const mode = input.onDuplicate ?? "ask";
      const twin = findEquivalent(s.items.values(), listId, {
        catalogId,
        name,
      });
      if (twin && mode !== "duplicate") {
        if (!sameUnit(twin.unit, parsed.unit))
          throw new RepoError(
            409,
            "equivalent_item_unit_mismatch",
            "An equivalent item exists with a different unit.",
            {
              existingItem: twin,
              options: ["duplicate"],
            },
          );
        if (mode === "ask")
          throw new RepoError(
            409,
            "equivalent_item_exists",
            "An equivalent active item already exists.",
            {
              existingItem: twin,
              options: ["merge", "duplicate"],
            },
          );
      }
      const id = d.newId();
      const merging = !!twin && mode === "merge";
      await enqueue("item", id, "create", {
        listId,
        name,
        ...(catalogId ? { catalogId } : {}),
        originalText: input.text.slice(0, 500),
        ...(parsed.quantityDecimal ? { quantity: parsed.quantityDecimal } : {}),
        ...(parsed.unit ? { unit: parsed.unit } : {}),
        ...(input.categoryId ? { categoryId: input.categoryId } : {}),
        onDuplicate: merging ? "merge" : "duplicate",
        rank: appendRank(openItems(s.items.values(), listId)),
      });
      const after = await state(listId);
      const item =
        merging && twin ? after.items.get(twin.id) : after.items.get(id);
      if (!item)
        throw new RepoError(500, "internal_error", "Item was not saved");
      return {
        item,
        merged: merging,
        catalogId,
        parsed: {
          quantity: parsed.quantityDecimal,
          unit: parsed.unit,
          name: parsed.name,
        },
      };
    },

    async checkItem(id, checked) {
      await enqueue("item", id, checked ? "check" : "uncheck");
    },
    async updateItem(id, patch: ItemPatch) {
      const { expectedVersion, ...fields } = patch;
      const s = await state();
      const item = requireItem(s, id);
      const payload = Object.fromEntries(
        Object.entries(fields).filter(([, v]) => v !== undefined),
      );
      // Only the first change to a synced item carries a base version: later queued edits
      // build on our own earlier ones, which the server must not treat as someone else's.
      const base =
        expectedVersion ??
        (item.version > 0 && !hasPending(id) ? item.version : undefined);
      await enqueue("item", id, "update", payload, base);
    },
    async moveItem(id, p) {
      await enqueue("item", id, "move", place(p));
    },
    async deleteItem(id) {
      await enqueue("item", id, "delete");
    },
    async restoreItem(id) {
      await enqueue("item", id, "restore");
    },
    async clearCompleted(listId) {
      const s = await state(listId);
      const done = visibleItems(s, listId).filter((i) => i.checked);
      for (const item of done) await enqueue("item", item.id, "delete");
      return { itemIds: done.map((i) => i.id) };
    },

    async suggestions(q, listId, locale): Promise<Suggestion[]> {
      try {
        const result = await online(() => rest.suggestions(q, listId, locale));
        if (!q) await store.setJson(`${SUGGESTIONS_KEY}.${locale}`, result);
        return result;
      } catch (err) {
        if (!(err instanceof RepoError) || err.status !== 0) throw err;
        const cached =
          (await store.getJson<Suggestion[]>(`${SUGGESTIONS_KEY}.${locale}`)) ??
          [];
        const needle = normalizeText(q);
        return needle
          ? cached.filter((s) => normalizeText(s.name).includes(needle))
          : cached;
      }
    },
    async favorites(): Promise<Favorite[]> {
      try {
        const result = await online(() => rest.favorites());
        await store.setJson(FAVORITES_KEY, result);
        return result;
      } catch (err) {
        const cached = await store.getJson<Favorite[]>(FAVORITES_KEY);
        if (cached && err instanceof RepoError && err.status === 0)
          return cached;
        throw err;
      }
    },
    addFavorite: (input) => online(() => rest.addFavorite(input)),

    activity(listId, cursor): Promise<ActivityPage> {
      return online(() => rest.activity(listId, cursor));
    },
  };
}

function localizedCategories(
  categories: readonly Category[],
  locale: Locale,
): Category[] {
  return categories
    .map((c) => ({ ...c, name: c.label ?? c.defaultLabel?.[locale] ?? c.name }))
    .sort(compareRanked);
}
