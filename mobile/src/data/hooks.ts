import type { Item, ShoppingList } from "@opentrolley/api-client";
import {
  useInfiniteQuery,
  useMutation,
  useMutationState,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useCallback } from "react";

import { isEquivalentItemError } from "../core/duplicate";
import type { Locale } from "../core/i18n";
import { activeItems, optimisticRank } from "../core/items";
import {
  RepoError,
  type ItemPatch,
  type ListStatus,
  type Placement,
  type QuickAddInput,
} from "../core/repository";
import { mergeSuggestions, localSuggestions } from "../core/suggestions";
import { useApp } from "../state/AppProvider";
import { useSnackbar } from "../ui/Snackbar";
import { useRepo } from "./DataProvider";
import { useSyncStatus } from "./syncHooks";

export const keys = {
  lists: (status: string) => ["lists", status] as const,
  list: (id: string) => ["list", id] as const,
  items: (listId: string) => ["items", listId] as const,
  categories: (locale: Locale) => ["categories", locale] as const,
  categoryOrder: (listId: string, locale: Locale) =>
    ["category-order", listId, locale] as const,
  suggestions: (q: string, listId: string, locale: Locale) =>
    ["suggestions", listId, locale, q] as const,
  favorites: ["favorites"] as const,
  activity: (listId: string | null) => ["activity", listId] as const,
};

/** Localized, user-facing text for a failed call. */
export function useErrorMessage() {
  const { t } = useApp();
  return useCallback(
    (error: unknown) => {
      const status = error instanceof RepoError ? error.status : -1;
      const code = error instanceof RepoError ? error.code : "";
      return code === "needs_connection"
        ? t("error.needsConnection")
        : code === "session_expired"
          ? t("error.sessionExpired")
          : code === "user_mismatch"
            ? t("sync.userMismatch")
            : code === "access_revoked"
              ? t("error.accessRevoked")
              : status === 0
                ? t("error.network")
                : status === 403
                  ? t("error.forbidden")
                  : status === 404
                    ? t("error.notFound")
                    : status === 409
                      ? t("error.conflict")
                      : t("error.generic");
    },
    [t],
  );
}

/** Returns a handler that shows a localized error snackbar. */
export function useErrorToast() {
  const snackbar = useSnackbar();
  const message = useErrorMessage();
  return useCallback(
    (error: unknown) =>
      snackbar.show({ message: message(error), tone: "danger" }),
    [snackbar, message],
  );
}

/* ------------------------------------------------------------------ lists */

export function useLists(status: ListStatus) {
  const repo = useRepo();
  return useQuery({
    queryKey: keys.lists(status),
    queryFn: () => repo.lists(status),
  });
}

export function useList(id: string) {
  const repo = useRepo();
  return useQuery({
    queryKey: keys.list(id),
    enabled: id !== "",
    queryFn: () => repo.list(id),
  });
}

function invalidateLists(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ["lists"] }),
    qc.invalidateQueries({ queryKey: ["list"] }),
  ]);
}

export function useCreateList() {
  const repo = useRepo();
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (name: string) => repo.createList(name),
    onError,
    onSettled: () => invalidateLists(qc),
  });
}

export function useRenameList() {
  const repo = useRepo();
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (v: { id: string; name: string }) =>
      repo.renameList(v.id, v.name),
    onError,
    onSettled: () => invalidateLists(qc),
  });
}

export function useMoveList() {
  const repo = useRepo();
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (v: { id: string; placement: Placement }) =>
      repo.moveList(v.id, v.placement),
    onMutate: async (v) => {
      await qc.cancelQueries({ queryKey: ["lists"] });
      const snapshot = qc.getQueriesData<ShoppingList[]>({
        queryKey: ["lists"],
      });
      qc.setQueriesData<ShoppingList[]>({ queryKey: ["lists"] }, (lists) => {
        if (!lists) return lists;
        const moving = lists.find((l) => l.id === v.id);
        if (!moving) return lists;
        const rest = lists.filter((l) => l.id !== v.id);
        const targetId =
          "beforeId" in v.placement
            ? v.placement.beforeId
            : v.placement.afterId;
        const idx = rest.findIndex((l) => l.id === targetId);
        if (idx < 0) return lists;
        rest.splice("beforeId" in v.placement ? idx : idx + 1, 0, moving);
        return rest;
      });
      return { snapshot };
    },
    onError: (error, _v, ctx) => {
      ctx?.snapshot.forEach(([key, data]) => qc.setQueryData(key, data));
      onError(error);
    },
    onSettled: () => invalidateLists(qc),
  });
}

export type ListAction = "archive" | "unarchive" | "restore";

export function useListAction(action: ListAction) {
  const repo = useRepo();
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (id: string) =>
      action === "archive"
        ? repo.archiveList(id)
        : action === "unarchive"
          ? repo.unarchiveList(id)
          : repo.restoreList(id),
    onError,
    onSettled: () => invalidateLists(qc),
  });
}

export function useDeleteList() {
  const repo = useRepo();
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (id: string) => repo.deleteList(id),
    onError,
    onSettled: () => invalidateLists(qc),
  });
}

/* ------------------------------------------------------------- categories */

export function useCategories(locale: Locale) {
  const repo = useRepo();
  return useQuery({
    queryKey: keys.categories(locale),
    queryFn: () => repo.categories(locale),
    staleTime: 60_000,
  });
}

export function useCategoryOrder(listId: string, locale: Locale) {
  const repo = useRepo();
  return useQuery({
    queryKey: keys.categoryOrder(listId, locale),
    queryFn: () => repo.categoryOrder(listId, locale),
  });
}

export function useSetCategoryOrder(listId: string) {
  const repo = useRepo();
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (v: { categoryId: string; placement: Placement }) =>
      repo.setCategoryOrder(listId, v.categoryId, v.placement),
    onError,
    onSettled: () =>
      qc.invalidateQueries({ queryKey: ["category-order", listId] }),
  });
}

export function useResetCategoryOrder(listId: string) {
  const repo = useRepo();
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: () => repo.resetCategoryOrder(listId),
    onError,
    onSettled: () =>
      qc.invalidateQueries({ queryKey: ["category-order", listId] }),
  });
}

/* ------------------------------------------------------------------ items */

const itemMutationKey = (listId: string) => ["item-mutation", listId] as const;

export function useItems(listId: string, options: { poll?: number } = {}) {
  const repo = useRepo();
  const qc = useQueryClient();
  return useQuery({
    queryKey: keys.items(listId),
    queryFn: () => repo.items(listId),
    // Do not poll while local changes are in flight: the response could predate them.
    refetchInterval: options.poll
      ? () =>
          qc.isMutating({ mutationKey: itemMutationKey(listId) }) > 0
            ? false
            : (options.poll ?? false)
      : false,
  });
}

/**
 * Suggestions for the typed text: server results (favorites, recents, on-list flags) merged with
 * instant local catalog hits, so typing stays useful while the server is slow or unreachable.
 */
export function useSuggestions(q: string, listId: string, locale: Locale) {
  const repo = useRepo();
  const query = useQuery({
    queryKey: keys.suggestions(q, listId, locale),
    queryFn: () => repo.suggestions(q, listId, locale),
    staleTime: 15_000,
    placeholderData: (previous) => previous,
  });
  const data = q
    ? mergeSuggestions(query.data ?? [], localSuggestions(q, locale))
    : (query.data ?? []);
  return { ...query, data };
}

function patchItems(
  qc: QueryClient,
  listId: string,
  fn: (items: Item[]) => Item[],
) {
  qc.setQueryData<Item[]>(keys.items(listId), (items) =>
    items ? fn(items) : items,
  );
}

/** Shared optimistic wrapper: patch the cache, roll back + notify on error, refetch when settled. */
function useOptimisticItem<V, R = unknown>(
  listId: string,
  mutationFn: (v: V) => Promise<R>,
  apply: (items: Item[], v: V) => Item[],
) {
  const qc = useQueryClient();
  const onError = useErrorToast();
  const mutationKey = itemMutationKey(listId);
  return useMutation({
    mutationKey,
    mutationFn,
    onMutate: async (v: V) => {
      await qc.cancelQueries({ queryKey: keys.items(listId) });
      const previous = qc.getQueryData<Item[]>(keys.items(listId));
      patchItems(qc, listId, (items) => apply(items, v));
      return { previous };
    },
    onError: (error, _v, ctx) => {
      // With other changes in flight the snapshot would also undo their optimistic state;
      // the refetch after the last one settles restores the server truth instead.
      if (ctx?.previous && qc.isMutating({ mutationKey }) <= 1)
        qc.setQueryData(keys.items(listId), ctx.previous);
      onError(error);
    },
    // Refetch only once the last in-flight mutation settles; an earlier refetch would
    // overwrite the optimistic state of mutations still running.
    onSettled: () => {
      if (qc.isMutating({ mutationKey }) > 1) return;
      return Promise.all([
        qc.invalidateQueries({ queryKey: keys.items(listId) }),
        qc.invalidateQueries({ queryKey: ["lists"] }),
        qc.invalidateQueries({ queryKey: ["suggestions"] }),
      ]);
    },
  });
}

const mapItem = (items: Item[], id: string, patch: Partial<Item>) =>
  items.map((i) => (i.id === id ? { ...i, ...patch } : i));

export function useCheckItem(
  listId: string,
  actor: { id: string; name: string } | null,
) {
  const repo = useRepo();
  return useOptimisticItem(
    listId,
    (v: { id: string; checked: boolean }) => repo.checkItem(v.id, v.checked),
    (items, v) =>
      mapItem(
        items,
        v.id,
        v.checked
          ? {
              checked: true,
              checkedAt: new Date().toISOString(),
              checkedBy: actor,
            }
          : { checked: false, checkedAt: null, checkedBy: null },
      ),
  );
}

export function useUpdateItem(listId: string) {
  const repo = useRepo();
  return useOptimisticItem(
    listId,
    (v: { id: string; patch: ItemPatch }) => repo.updateItem(v.id, v.patch),
    (items, v) => {
      const { expectedVersion, ...rest } = v.patch;
      void expectedVersion;
      return mapItem(items, v.id, rest as Partial<Item>);
    },
  );
}

export function useMoveItem(listId: string) {
  const repo = useRepo();
  return useOptimisticItem(
    listId,
    (v: { id: string; placement: Placement }) =>
      repo.moveItem(v.id, v.placement),
    (items, v) => {
      const rank = optimisticRank(activeItems(items), v.id, v.placement);
      return rank ? mapItem(items, v.id, { rank }) : items;
    },
  );
}

export function useDeleteItem(listId: string) {
  const repo = useRepo();
  return useOptimisticItem(
    listId,
    (id: string) => repo.deleteItem(id),
    (items, id) => items.filter((i) => i.id !== id),
  );
}

export function useRestoreItem(listId: string) {
  const repo = useRepo();
  return useOptimisticItem(
    listId,
    (id: string) => repo.restoreItem(id),
    (items) => items,
  );
}

export function useClearCompleted(listId: string) {
  const repo = useRepo();
  return useOptimisticItem<void, { itemIds: string[] }>(
    listId,
    () => repo.clearCompleted(listId),
    (items) => items.filter((i) => !i.checked),
  );
}

/** Restores many tombstoned items (undo for "clear completed"). */
export function useRestoreItems(listId: string) {
  const repo = useRepo();
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (ids: string[]) =>
      Promise.all(ids.map((id) => repo.restoreItem(id))),
    onError,
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.items(listId) }),
        qc.invalidateQueries({ queryKey: ["lists"] }),
      ]),
  });
}

export type AddResult =
  | {
      kind: "added";
      response: Awaited<ReturnType<ReturnType<typeof useRepo>["quickAdd"]>>;
    }
  | {
      kind: "duplicate";
      code: string;
      existing: Item | null;
      options: string[];
    };

export function useQuickAdd(listId: string, locale: Locale) {
  const repo = useRepo();
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: async (
      v: Omit<QuickAddInput, "locale">,
    ): Promise<AddResult> => {
      try {
        return {
          kind: "added",
          response: await repo.quickAdd(listId, { ...v, locale }),
        };
      } catch (error) {
        if (
          error instanceof RepoError &&
          error.status === 409 &&
          isEquivalentItemError(error.code)
        ) {
          const details = error.details as
            { existingItem?: Item; options?: string[] } | undefined;
          return {
            kind: "duplicate",
            code: error.code,
            existing: details?.existingItem ?? null,
            options: details?.options ?? ["merge", "duplicate"],
          };
        }
        throw error;
      }
    },
    onError,
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.items(listId) }),
        qc.invalidateQueries({ queryKey: ["lists"] }),
        qc.invalidateQueries({ queryKey: ["suggestions"] }),
      ]),
  });
}

export function useAddFavorite() {
  const repo = useRepo();
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (item: Parameters<typeof repo.addFavorite>[0]) =>
      repo.addFavorite(item),
    onError,
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.favorites }),
        qc.invalidateQueries({ queryKey: ["suggestions"] }),
      ]),
  });
}

/* --------------------------------------------------------------- activity */

export function useActivity(listId: string | null) {
  const repo = useRepo();
  return useInfiniteQuery({
    queryKey: keys.activity(listId),
    initialPageParam: undefined as string | undefined,
    queryFn: ({ pageParam }) => repo.activity(listId, pageParam),
    getNextPageParam: (last) => last.nextCursor ?? undefined,
  });
}

/** Ids of items with a change still being saved (shown as "Saving" on the row). */
export function usePendingItemIds(listId: string): ReadonlySet<string> {
  const queued = useSyncStatus().pendingIds;
  const inFlight = useInFlightItemIds(listId);
  if (queued.size === 0) return inFlight;
  return new Set([...inFlight, ...queued]);
}

function useInFlightItemIds(listId: string): Set<string> {
  const vars = useMutationState({
    filters: { mutationKey: itemMutationKey(listId), status: "pending" },
    select: (m) => m.state.variables as unknown,
  });
  const ids = new Set<string>();
  for (const v of vars) {
    if (typeof v === "string") ids.add(v);
    else if (
      v &&
      typeof v === "object" &&
      "id" in v &&
      typeof v.id === "string"
    )
      ids.add(v.id);
  }
  return ids;
}
