import type {
  ActivityPage,
  Category,
  CreateItemResponse,
  Favorite,
  Item,
  ListCategoryOrder,
  QuickAddResponse,
  ShoppingList,
  Suggestion,
} from "@opentrolley/api-client";
import { randomId } from "@opentrolley/sync";
import { useToast } from "@opentrolley/ui";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { useCallback, useMemo, useState, useSyncExternalStore } from "react";

import { useI18n, type Locale } from "../i18n/index.js";
import {
  areEquivalent,
  interpretQuickAdd,
  localSuggestions,
  sameUnit,
} from "../sync/local.js";
import {
  listCategoryOrder,
  localizeCategory,
  rankForAppend,
  ReadOnlyError,
} from "../sync/replica.js";
import {
  useReplicaView,
  useSync,
  useSyncStatus,
} from "../sync/SyncProvider.js";
import { api, ApiError, unwrap } from "./client.js";

export type ListStatus = "active" | "archived";
type Placement = { beforeId?: string; afterId?: string };

export const keys = {
  suggestions: (q: string, listId: string, locale: Locale) =>
    ["suggestions", listId, locale, q] as const,
  favorites: ["favorites"] as const,
  activity: (listId: string | null) => ["activity", listId] as const,
};

/** Returns a handler that shows a localized error toast. */
export function useErrorToast() {
  const toast = useToast();
  const { t } = useI18n();
  return useCallback(
    (error: unknown) => {
      const status =
        error instanceof ReadOnlyError
          ? 403
          : error instanceof ApiError
            ? error.status
            : -1;
      const message =
        status === 0
          ? t("error.network")
          : status === 403
            ? t("error.forbidden")
            : status === 404
              ? t("error.notFound")
              : status === 409
                ? t("error.conflict")
                : t("error.generic");
      toast.show({ message, tone: "danger" });
    },
    [toast, t],
  );
}

/* ------------------------------------------------- local replica queries */

interface LocalQuery<T> {
  data: T | undefined;
  error: ApiError | null;
  isPending: boolean;
  isError: boolean;
  isSuccess: boolean;
  isFetching: boolean;
  refetch: () => Promise<void>;
}

/** Before the first server state arrived: loading, or failed when the server is unreachable. */
function useBootState() {
  const view = useReplicaView();
  const { engine } = useSync();
  const status = useSyncExternalStore(engine.subscribe, engine.getStatus);
  const failed = !view.synced && (status.error !== null || !status.online);
  return { view, engine, failed };
}

function bootError(): ApiError {
  return new ApiError(0, "network_error", "Cannot reach the server.");
}

const notFound = () => new ApiError(404, "not_found", "Not found");

/* ------------------------------------------------------------------ lists */

export function useLists(status: ListStatus) {
  const { view, engine, failed } = useBootState();
  return useMemo<LocalQuery<ShoppingList[]>>(
    () => ({
      data: view.synced
        ? view.lists.filter(
            (l) =>
              !l.deletedAt &&
              (status === "archived" ? l.archivedAt : !l.archivedAt),
          )
        : undefined,
      error: failed ? bootError() : null,
      isPending: !view.synced && !failed,
      isError: failed,
      isSuccess: view.synced,
      isFetching: false,
      refetch: () => engine.syncNow(),
    }),
    [view, status, engine, failed],
  );
}

export function useList(id: string) {
  const { view, engine, failed } = useBootState();
  return useMemo<LocalQuery<ShoppingList>>(() => {
    const list = view.listsById.get(id);
    const missing = view.synced && (!list || Boolean(list.deletedAt));
    return {
      data: missing ? undefined : list,
      error: missing ? notFound() : failed ? bootError() : null,
      isPending: !view.synced && !failed,
      isError: missing || failed,
      isSuccess: view.synced && !missing,
      isFetching: false,
      refetch: () => engine.syncNow(),
    };
  }, [view, id, engine, failed]);
}

/** Generic queue-backed mutation: persists to the outbox, then triggers a sync. */
function useQueued<V, R = void>(
  run: (v: V, view: ReturnType<typeof useReplicaView>) => Promise<R>,
) {
  const { replica, engine } = useSync();
  const onError = useErrorToast();
  const [pending, setPending] = useState(0);
  const mutateAsync = useCallback(
    async (v: V): Promise<R> => {
      setPending((n) => n + 1);
      try {
        const result = await run(v, replica.getView());
        engine.request();
        return result;
      } catch (error) {
        onError(error);
        throw error;
      } finally {
        setPending((n) => n - 1);
      }
    },
    // `run` is recreated per render by design; the replica is the source of truth.
    [replica, engine, onError],
  );
  const mutate = useCallback(
    (v: V, options?: { onSuccess?: (result: R) => void }) => {
      void mutateAsync(v).then(
        (r) => options?.onSuccess?.(r),
        () => undefined,
      );
    },
    [mutateAsync],
  );
  return { mutate, mutateAsync, isPending: pending > 0 };
}

export function useCreateList() {
  const { replica } = useSync();
  return useQueued(async (name: string, view) => {
    const id = randomId();
    const siblings = view.lists.filter((l) => !l.deletedAt && !l.archivedAt);
    await replica.enqueue({
      entity: "list",
      entityId: id,
      op: "create",
      payload: { name, rank: rankForAppend(siblings) },
    });
    return { id };
  });
}

export function useRenameList() {
  const { replica } = useSync();
  return useQueued(async (v: { id: string; name: string }) => {
    await replica.enqueue({
      entity: "list",
      entityId: v.id,
      op: "rename",
      payload: { name: v.name },
    });
  });
}

export function useMoveList() {
  const { replica } = useSync();
  return useQueued(async (v: { id: string } & Placement) => {
    await replica.enqueue({
      entity: "list",
      entityId: v.id,
      op: "move",
      payload: placementPayload(v),
    });
  });
}

type ListAction = "archive" | "unarchive" | "restore";

export function useListAction(action: ListAction) {
  const { replica } = useSync();
  return useQueued(async (id: string) => {
    await replica.enqueue({ entity: "list", entityId: id, op: action });
  });
}

export function useDeleteList() {
  const { replica } = useSync();
  return useQueued(async (id: string) => {
    await replica.enqueue({ entity: "list", entityId: id, op: "delete" });
  });
}

function placementPayload(p: Placement): Record<string, string> {
  return p.beforeId ? { beforeId: p.beforeId } : { afterId: p.afterId! };
}

/* ------------------------------------------------------------- categories */

export function useCategories(locale: Locale) {
  const { view, engine, failed } = useBootState();
  return useMemo<LocalQuery<Category[]>>(
    () => ({
      data: view.synced
        ? view.categories.map((c) => localizeCategory(c, locale))
        : undefined,
      error: failed ? bootError() : null,
      isPending: !view.synced && !failed,
      isError: failed,
      isSuccess: view.synced,
      isFetching: false,
      refetch: () => engine.syncNow(),
    }),
    [view, locale, engine, failed],
  );
}

export function useCategoryOrder(listId: string, locale: Locale) {
  const { view, engine, failed } = useBootState();
  return useMemo<LocalQuery<ListCategoryOrder>>(
    () => ({
      data: view.synced ? listCategoryOrder(view, listId, locale) : undefined,
      error: failed ? bootError() : null,
      isPending: !view.synced && !failed,
      isError: failed,
      isSuccess: view.synced,
      isFetching: false,
      refetch: () => engine.syncNow(),
    }),
    [view, listId, locale, engine, failed],
  );
}

/** Online-only action (SYNC-03): fails fast with a network error while offline. */
function useOnlineOnly() {
  const status = useSyncStatus();
  return useCallback(() => {
    if (!status.online)
      throw new ApiError(0, "offline", "This needs a connection.");
  }, [status.online]);
}

export function useSetCategoryOrder(listId: string) {
  const { engine } = useSync();
  const onError = useErrorToast();
  const requireOnline = useOnlineOnly();
  return useMutation({
    networkMode: "always",
    mutationFn: (v: { categoryId: string } & Placement) => {
      requireOnline();
      return unwrap(
        api().PUT("/api/v1/lists/{id}/category-order/{categoryId}", {
          params: { path: { id: listId, categoryId: v.categoryId } },
          body: v.beforeId ? { beforeId: v.beforeId } : { afterId: v.afterId },
        }),
      );
    },
    onError,
    onSettled: () => engine.syncNow(),
  });
}

export function useResetCategoryOrder(listId: string) {
  const { engine } = useSync();
  const onError = useErrorToast();
  const requireOnline = useOnlineOnly();
  return useMutation({
    networkMode: "always",
    mutationFn: () => {
      requireOnline();
      return unwrap(
        api().DELETE("/api/v1/lists/{id}/category-order", {
          params: { path: { id: listId } },
        }),
      );
    },
    onError,
    onSettled: () => engine.syncNow(),
  });
}

/* ------------------------------------------------------------------ items */

export function useItems(listId: string, _options: { poll?: number } = {}) {
  void _options; // realtime hints replace polling
  const { view, engine, failed } = useBootState();
  return useMemo<LocalQuery<Item[]>>(
    () => ({
      data: view.synced
        ? view.itemsOf(listId).filter((i) => !i.deletedAt)
        : undefined,
      error: failed ? bootError() : null,
      isPending: !view.synced && !failed,
      isError: failed,
      isSuccess: view.synced,
      isFetching: false,
      refetch: () => engine.syncNow(),
    }),
    [view, listId, engine, failed],
  );
}

/** Suggestions: server ranking while online, bundled catalog search offline. */
export function useSuggestions(q: string, listId: string, locale: Locale) {
  const { replica } = useSync();
  const view = useReplicaView();
  return useQuery({
    queryKey: keys.suggestions(q, listId, locale),
    networkMode: "always",
    queryFn: async (): Promise<Suggestion[]> => {
      const cacheKey = `suggestions:${locale}`;
      try {
        const suggestions = (
          await unwrap(
            api().GET("/api/v1/suggestions", {
              params: { query: { q, listId, locale, limit: q ? 8 : 12 } },
            }),
          )
        ).suggestions as Suggestion[];
        if (!q)
          void replica.db.setKv(cacheKey, suggestions).catch(() => undefined);
        return suggestions;
      } catch (error) {
        if (!(error instanceof ApiError) || error.status !== 0) throw error;
        const cached = (await replica.db.getKv<Suggestion[]>(cacheKey)) ?? [];
        return localSuggestions({
          q,
          locale,
          limit: 8,
          items: replica.getView().itemsOf(listId),
          categories: view.categories,
          cached,
        });
      }
    },
    staleTime: 15_000,
    placeholderData: (previous) => previous,
  });
}

export function useFavorites() {
  return useQuery({
    queryKey: keys.favorites,
    networkMode: "always",
    queryFn: async () =>
      (await unwrap(api().GET("/api/v1/favorites"))).favorites as Favorite[],
  });
}

export function useAddFavorite() {
  const qc = useQueryClient();
  const onError = useErrorToast();
  const requireOnline = useOnlineOnly();
  return useMutation({
    networkMode: "always",
    mutationFn: (item: {
      name: string;
      catalogId?: string | null;
      iconKey?: string | null;
      unit?: string | null;
      categoryId?: string | null;
    }) => {
      requireOnline();
      return unwrap(
        api().POST("/api/v1/favorites", {
          body: {
            name: item.name,
            ...(item.catalogId ? { catalogId: item.catalogId } : {}),
            ...(item.iconKey ? { iconKey: item.iconKey } : {}),
            ...(item.unit ? { unit: item.unit } : {}),
            ...(item.categoryId ? { categoryId: item.categoryId } : {}),
          },
        }),
      );
    },
    onError,
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.favorites }),
        qc.invalidateQueries({ queryKey: ["suggestions"] }),
      ]),
  });
}

export function useCheckItem(
  _listId: string,
  _actor: { id: string; name: string } | null,
) {
  void _listId;
  void _actor;
  const { replica } = useSync();
  return useQueued(async (v: { id: string; checked: boolean }) => {
    await replica.enqueue({
      entity: "item",
      entityId: v.id,
      op: v.checked ? "check" : "uncheck",
    });
  });
}

export interface ItemPatch {
  name?: string;
  quantity?: string | null;
  unit?: string | null;
  note?: string | null;
  categoryId?: string | null;
  iconKey?: string | null;
  expectedVersion?: number;
}

export function useUpdateItem(_listId: string) {
  void _listId;
  const { replica } = useSync();
  return useQueued(async (v: { id: string; patch: ItemPatch }) => {
    const { expectedVersion: _ignored, ...fields } = v.patch;
    void _ignored;
    const payload = Object.fromEntries(
      Object.entries(fields).filter(([, value]) => value !== undefined),
    );
    if (Object.keys(payload).length === 0) return;
    await replica.enqueue({
      entity: "item",
      entityId: v.id,
      op: "update",
      payload,
    });
  });
}

export function useMoveItem(_listId: string) {
  void _listId;
  const { replica } = useSync();
  return useQueued(async (v: { id: string } & Placement) => {
    await replica.enqueue({
      entity: "item",
      entityId: v.id,
      op: "move",
      payload: placementPayload(v),
    });
  });
}

export function useDeleteItem(_listId: string) {
  void _listId;
  const { replica } = useSync();
  return useQueued(async (id: string) => {
    await replica.enqueue({ entity: "item", entityId: id, op: "delete" });
  });
}

export function useRestoreItem(_listId: string) {
  void _listId;
  const { replica } = useSync();
  return useQueued(async (id: string) => {
    await replica.enqueue({ entity: "item", entityId: id, op: "restore" });
  });
}

/** Completed items are deleted one by one (the sync protocol has no bulk op). */
export function useClearCompleted(listId: string) {
  const { replica } = useSync();
  return useQueued(async (_v: void, view) => {
    const done = view
      .itemsOf(listId)
      .filter((i) => i.checked && !i.deletedAt)
      .map((i) => i.id);
    for (const id of done)
      await replica.enqueue({ entity: "item", entityId: id, op: "delete" });
    return { cleared: done.length, itemIds: done };
  });
}

/** Restore many tombstoned items (undo for clear completed). */
export function useRestoreItems(_listId: string) {
  void _listId;
  const { replica } = useSync();
  return useQueued(async (ids: string[]) => {
    for (const id of ids)
      await replica.enqueue({ entity: "item", entityId: id, op: "restore" });
  });
}

export type AddResult =
  | { kind: "added"; response: QuickAddResponse }
  | {
      kind: "duplicate";
      code: string;
      existing: Item | null;
      options: string[];
    };

const MAX_QUANTITY = 100000;

/** Quick add runs locally (bundled catalog + replica) so it works offline. */
export function useQuickAdd(listId: string, locale: Locale) {
  const { replica } = useSync();
  return useQueued(
    async (
      v: {
        text: string;
        categoryId?: string | null;
        onDuplicate?: "ask" | "merge" | "duplicate";
      },
      view,
    ): Promise<AddResult> => {
      const parsed = interpretQuickAdd(
        v.text,
        locale,
        view.categories,
        v.categoryId,
      );
      if (!parsed)
        throw new ApiError(
          400,
          "validation_error",
          "The text has no item name.",
        );
      const mode = v.onDuplicate ?? "ask";
      const items = view.itemsOf(listId);
      const open = items
        .filter((i) => !i.deletedAt && !i.checked)
        .sort((a, b) => (a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0));
      const existing = open.find((i) => areEquivalent(i, parsed));
      const response = (item: Item, merged: boolean): AddResult => ({
        kind: "added",
        response: {
          item,
          merged,
          catalogId: parsed.catalogId,
          parsed: {
            quantity: parsed.quantity,
            unit: parsed.unit,
            name: parsed.name,
          },
        } as unknown as QuickAddResponse,
      });

      if (existing && mode !== "duplicate") {
        if (!sameUnit(existing.unit, parsed.unit))
          return {
            kind: "duplicate",
            code: "equivalent_item_unit_mismatch",
            existing,
            options: ["duplicate"],
          };
        if (mode === "ask")
          return {
            kind: "duplicate",
            code: "equivalent_item_exists",
            existing,
            options: ["merge", "duplicate"],
          };
        const total =
          Math.round(
            (Number(existing.quantity ?? 1) + Number(parsed.quantity ?? 1)) *
              1e6,
          ) / 1e6;
        if (total > MAX_QUANTITY)
          throw new ApiError(400, "validation_error", "Quantity too large.");
        await replica.enqueue({
          entity: "item",
          entityId: existing.id,
          op: "update",
          payload: {
            quantity: String(total),
            ...(existing.unit === null && parsed.unit
              ? { unit: parsed.unit }
              : {}),
          },
        });
        return response(
          replica
            .getView()
            .itemsOf(listId)
            .find((i) => i.id === existing.id) ?? existing,
          true,
        );
      }

      const id = randomId();
      await replica.enqueue({
        entity: "item",
        entityId: id,
        op: "create",
        payload: {
          listId,
          name: parsed.name,
          catalogId: parsed.catalogId,
          originalText: parsed.originalText,
          iconKey: parsed.iconKey,
          quantity: parsed.quantity,
          unit: parsed.unit,
          categoryId: parsed.categoryId,
          rank: rankForAppend(open),
        },
      });
      const created = replica
        .getView()
        .itemsOf(listId)
        .find((i) => i.id === id);
      return response(created as Item, false);
    },
  );
}

export type { CreateItemResponse };

/* --------------------------------------------------------------- activity */

export function useActivity(listId: string | null) {
  return useInfiniteQuery({
    queryKey: keys.activity(listId),
    networkMode: "always",
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }): Promise<ActivityPage> =>
      unwrap(
        api().GET("/api/v1/activity", {
          params: {
            query: {
              limit: 30,
              ...(pageParam ? { cursor: pageParam } : {}),
              ...(listId ? { listId } : {}),
            },
          },
        }),
      ),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}
