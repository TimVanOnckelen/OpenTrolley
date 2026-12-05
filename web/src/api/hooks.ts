import type {
  ActivityPage,
  Category,
  CreateItemResponse,
  Favorite,
  Item,
  QuickAddResponse,
  ShoppingList,
  Suggestion,
} from "@opentrolley/api-client";
import { useToast } from "@opentrolley/ui";
import {
  useInfiniteQuery,
  useMutation,
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { useCallback } from "react";

import { useI18n, type Locale } from "../i18n/index.js";
import { activeItems, optimisticRank } from "../lib/items.js";
import { api, ApiError, unwrap } from "./client.js";

export type ListStatus = "active" | "archived";
type Placement = { beforeId?: string; afterId?: string };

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

/** Returns a handler that shows a localized error toast. */
export function useErrorToast() {
  const toast = useToast();
  const { t } = useI18n();
  return useCallback(
    (error: unknown) => {
      const status = error instanceof ApiError ? error.status : -1;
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

/* ------------------------------------------------------------------ lists */

export function useLists(status: ListStatus) {
  return useQuery({
    queryKey: keys.lists(status),
    queryFn: async () =>
      (
        await unwrap(
          api().GET("/api/v1/lists", { params: { query: { status } } }),
        )
      ).lists,
  });
}

export function useList(id: string) {
  return useQuery({
    queryKey: keys.list(id),
    enabled: id !== "",
    queryFn: () =>
      unwrap(api().GET("/api/v1/lists/{id}", { params: { path: { id } } })),
  });
}

function invalidateLists(qc: QueryClient) {
  return Promise.all([
    qc.invalidateQueries({ queryKey: ["lists"] }),
    qc.invalidateQueries({ queryKey: ["list"] }),
  ]);
}

export function useCreateList() {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (name: string) =>
      unwrap(api().POST("/api/v1/lists", { body: { name } })),
    onError,
    onSettled: () => invalidateLists(qc),
  });
}

export function useRenameList() {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (v: { id: string; name: string }) =>
      unwrap(
        api().PATCH("/api/v1/lists/{id}", {
          params: { path: { id: v.id } },
          body: { name: v.name },
        }),
      ),
    onError,
    onSettled: () => invalidateLists(qc),
  });
}

export function useMoveList() {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (v: { id: string } & Placement) =>
      unwrap(
        api().POST("/api/v1/lists/{id}/move", {
          params: { path: { id: v.id } },
          body: v.beforeId ? { beforeId: v.beforeId } : { afterId: v.afterId },
        }),
      ),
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
        const idx = rest.findIndex((l) => l.id === (v.beforeId ?? v.afterId));
        if (idx < 0) return lists;
        rest.splice(v.beforeId ? idx : idx + 1, 0, moving);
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

type ListAction = "archive" | "unarchive" | "restore";

export function useListAction(action: ListAction) {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (id: string) => {
      const path = { params: { path: { id } } };
      const c = api();
      return unwrap(
        action === "archive"
          ? c.POST("/api/v1/lists/{id}/archive", path)
          : action === "unarchive"
            ? c.POST("/api/v1/lists/{id}/unarchive", path)
            : c.POST("/api/v1/lists/{id}/restore", path),
      );
    },
    onError,
    onSettled: () => invalidateLists(qc),
  });
}

export function useDeleteList() {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (id: string) =>
      unwrap(api().DELETE("/api/v1/lists/{id}", { params: { path: { id } } })),
    onError,
    onSettled: () => invalidateLists(qc),
  });
}

/* ------------------------------------------------------------- categories */

export function useCategories(locale: Locale) {
  return useQuery({
    queryKey: keys.categories(locale),
    queryFn: async () =>
      (
        await unwrap(
          api().GET("/api/v1/categories", {
            params: { query: { locale } },
          }),
        )
      ).categories as Category[],
    staleTime: 60_000,
  });
}

export function useCategoryOrder(listId: string, locale: Locale) {
  return useQuery({
    queryKey: keys.categoryOrder(listId, locale),
    queryFn: () =>
      unwrap(
        api().GET("/api/v1/lists/{id}/category-order", {
          params: { path: { id: listId }, query: { locale } },
        }),
      ),
  });
}

export function useSetCategoryOrder(listId: string) {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (v: { categoryId: string } & Placement) =>
      unwrap(
        api().PUT("/api/v1/lists/{id}/category-order/{categoryId}", {
          params: { path: { id: listId, categoryId: v.categoryId } },
          body: v.beforeId ? { beforeId: v.beforeId } : { afterId: v.afterId },
        }),
      ),
    onError,
    onSettled: () =>
      qc.invalidateQueries({ queryKey: ["category-order", listId] }),
  });
}

export function useResetCategoryOrder(listId: string) {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: () =>
      unwrap(
        api().DELETE("/api/v1/lists/{id}/category-order", {
          params: { path: { id: listId } },
        }),
      ),
    onError,
    onSettled: () =>
      qc.invalidateQueries({ queryKey: ["category-order", listId] }),
  });
}

/* ------------------------------------------------------------------ items */

export function useItems(listId: string, options: { poll?: number } = {}) {
  const qc = useQueryClient();
  return useQuery({
    queryKey: keys.items(listId),
    queryFn: async () =>
      (
        await unwrap(
          api().GET("/api/v1/lists/{listId}/items", {
            params: { path: { listId }, query: { status: "all" } },
          }),
        )
      ).items,
    // Do not poll while local changes are in flight: the response could predate them.
    refetchInterval: options.poll
      ? () =>
          qc.isMutating({ mutationKey: itemMutationKey(listId) }) > 0
            ? false
            : options.poll!
      : false,
    refetchOnWindowFocus: true,
  });
}

/** Debounced-by-caller suggestions; an empty query returns favorites and recents. */
export function useSuggestions(q: string, listId: string, locale: Locale) {
  return useQuery({
    queryKey: keys.suggestions(q, listId, locale),
    queryFn: async () =>
      (
        await unwrap(
          api().GET("/api/v1/suggestions", {
            params: { query: { q, listId, locale, limit: q ? 8 : 12 } },
          }),
        )
      ).suggestions as Suggestion[],
    staleTime: 15_000,
    placeholderData: (previous) => previous,
  });
}

export function useFavorites() {
  return useQuery({
    queryKey: keys.favorites,
    queryFn: async () =>
      (await unwrap(api().GET("/api/v1/favorites"))).favorites as Favorite[],
  });
}

export function useAddFavorite() {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (item: {
      name: string;
      catalogId?: string | null;
      iconKey?: string | null;
      unit?: string | null;
      categoryId?: string | null;
    }) =>
      unwrap(
        api().POST("/api/v1/favorites", {
          body: {
            name: item.name,
            ...(item.catalogId ? { catalogId: item.catalogId } : {}),
            ...(item.iconKey ? { iconKey: item.iconKey } : {}),
            ...(item.unit ? { unit: item.unit } : {}),
            ...(item.categoryId ? { categoryId: item.categoryId } : {}),
          },
        }),
      ),
    onError,
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.favorites }),
        qc.invalidateQueries({ queryKey: ["suggestions"] }),
      ]),
  });
}

const itemMutationKey = (listId: string) => ["item-mutation", listId] as const;

function patchItems(
  qc: QueryClient,
  listId: string,
  fn: (items: Item[]) => Item[],
) {
  qc.setQueryData<Item[]>(keys.items(listId), (items) =>
    items ? fn(items) : items,
  );
}

/** Shared optimistic wrapper: patch cache, roll back + toast on error, refetch when settled. */
function useOptimisticItem<V>(
  listId: string,
  mutationFn: (v: V) => Promise<unknown>,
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
      if (ctx?.previous) qc.setQueryData(keys.items(listId), ctx.previous);
      onError(error);
    },
    // Refetch only once the last in-flight mutation settles; an earlier refetch
    // would overwrite the optimistic state of the mutations still running.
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
  return useOptimisticItem(
    listId,
    (v: { id: string; checked: boolean }) => {
      const params = { params: { path: { id: v.id } } };
      return unwrap(
        v.checked
          ? api().POST("/api/v1/items/{id}/check", params)
          : api().POST("/api/v1/items/{id}/uncheck", params),
      );
    },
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

export interface ItemPatch {
  name?: string;
  quantity?: string | null;
  unit?: string | null;
  note?: string | null;
  categoryId?: string | null;
  iconKey?: string | null;
  expectedVersion?: number;
}

export function useUpdateItem(listId: string) {
  return useOptimisticItem(
    listId,
    (v: { id: string; patch: ItemPatch }) =>
      unwrap(
        api().PATCH("/api/v1/items/{id}", {
          params: { path: { id: v.id } },
          body: v.patch,
        }),
      ),
    (items, v) => {
      const { expectedVersion: _ignored, ...rest } = v.patch;
      void _ignored;
      return mapItem(items, v.id, rest as Partial<Item>);
    },
  );
}

export function useMoveItem(listId: string) {
  return useOptimisticItem(
    listId,
    (v: { id: string } & Placement) =>
      unwrap(
        api().POST("/api/v1/items/{id}/move", {
          params: { path: { id: v.id } },
          body: v.beforeId ? { beforeId: v.beforeId } : { afterId: v.afterId },
        }),
      ),
    (items, v) => {
      const rank = optimisticRank(activeItems(items), v.id, v);
      return rank ? mapItem(items, v.id, { rank }) : items;
    },
  );
}

export function useDeleteItem(listId: string) {
  return useOptimisticItem(
    listId,
    (id: string) =>
      unwrap(api().DELETE("/api/v1/items/{id}", { params: { path: { id } } })),
    (items, id) => items.filter((i) => i.id !== id),
  );
}

export function useRestoreItem(listId: string) {
  return useOptimisticItem(
    listId,
    (id: string) =>
      unwrap(
        api().POST("/api/v1/items/{id}/restore", {
          params: { path: { id } },
        }),
      ),
    (items) => items,
  );
}

export function useClearCompleted(listId: string) {
  return useOptimisticItem(
    listId,
    () =>
      unwrap(
        api().POST("/api/v1/lists/{listId}/items/clear-completed", {
          params: { path: { listId } },
        }),
      ),
    (items) => items.filter((i) => !i.checked),
  );
}

/** Restore many tombstoned items (undo for clear completed). */
export function useRestoreItems(listId: string) {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: (ids: string[]) =>
      Promise.all(
        ids.map((id) =>
          unwrap(
            api().POST("/api/v1/items/{id}/restore", {
              params: { path: { id } },
            }),
          ),
        ),
      ),
    onError,
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: keys.items(listId) }),
        qc.invalidateQueries({ queryKey: ["lists"] }),
      ]),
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

export function useQuickAdd(listId: string, locale: Locale) {
  const qc = useQueryClient();
  const onError = useErrorToast();
  return useMutation({
    mutationFn: async (v: {
      text: string;
      categoryId?: string | null;
      onDuplicate?: "ask" | "merge" | "duplicate";
    }): Promise<AddResult> => {
      try {
        const response = await unwrap(
          api().POST("/api/v1/lists/{listId}/quick-add", {
            params: { path: { listId } },
            body: {
              text: v.text,
              locale,
              onDuplicate: v.onDuplicate ?? "ask",
              ...(v.categoryId ? { categoryId: v.categoryId } : {}),
            },
          }),
        );
        return { kind: "added", response };
      } catch (error) {
        if (
          error instanceof ApiError &&
          error.status === 409 &&
          error.code.startsWith("equivalent_item")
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

export type { CreateItemResponse };

/* --------------------------------------------------------------- activity */

export function useActivity(listId: string | null) {
  return useInfiniteQuery({
    queryKey: keys.activity(listId),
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
