import type { paths } from "@opentrolley/api-client";
import type { Client } from "openapi-fetch";

import { AuthError } from "./auth";
import { RepoError, type ListsRepository, type Placement } from "./repository";

interface Result<D> {
  data?: D | undefined;
  error?: unknown;
  response: Response;
}

/** Unwraps an openapi-fetch result: returns `data` or throws a RepoError. */
export async function unwrap<D>(promise: Promise<Result<D>>): Promise<D> {
  let result: Result<D>;
  try {
    result = await promise;
  } catch (cause) {
    // A revoked session surfaces as AuthError("signed_out"); everything else is a network failure.
    if (cause instanceof AuthError && cause.code === "signed_out") {
      throw new RepoError(401, "unauthenticated", "Signed out");
    }
    throw new RepoError(0, "network_error", "Network error", cause);
  }
  if (!result.response.ok) {
    const body = result.error as
      | { error?: { code?: string; message?: string; details?: unknown } }
      | undefined;
    throw new RepoError(
      result.response.status,
      body?.error?.code ?? "unknown_error",
      body?.error?.message ?? `HTTP ${result.response.status}`,
      body?.error?.details,
    );
  }
  return result.data as D;
}

const place = (p: Placement) =>
  "beforeId" in p ? { beforeId: p.beforeId } : { afterId: p.afterId };

/** REST implementation of the repository against the bearer-authenticated API client. */
export function createRestRepository(client: Client<paths>): ListsRepository {
  const idParams = (id: string) => ({ params: { path: { id } } });
  const listParams = (listId: string) => ({ params: { path: { listId } } });
  const done = async (p: Promise<Result<unknown>>) => {
    await unwrap(p);
  };

  return {
    async currentUser() {
      const { user } = await unwrap(client.GET("/api/v1/auth/session"));
      return { id: user.id, displayName: user.displayName, role: user.role };
    },

    async lists(status) {
      const res = await unwrap(
        client.GET("/api/v1/lists", { params: { query: { status } } }),
      );
      return res.lists;
    },
    list: (id) => unwrap(client.GET("/api/v1/lists/{id}", idParams(id))),
    createList: (name) =>
      unwrap(client.POST("/api/v1/lists", { body: { name } })),
    renameList: (id, name) =>
      done(
        client.PATCH("/api/v1/lists/{id}", { ...idParams(id), body: { name } }),
      ),
    moveList: (id, p) =>
      done(
        client.POST("/api/v1/lists/{id}/move", {
          ...idParams(id),
          body: place(p),
        }),
      ),
    archiveList: (id) =>
      done(client.POST("/api/v1/lists/{id}/archive", idParams(id))),
    unarchiveList: (id) =>
      done(client.POST("/api/v1/lists/{id}/unarchive", idParams(id))),
    deleteList: (id) => done(client.DELETE("/api/v1/lists/{id}", idParams(id))),
    restoreList: (id) =>
      done(client.POST("/api/v1/lists/{id}/restore", idParams(id))),

    async categories(locale) {
      const res = await unwrap(
        client.GET("/api/v1/categories", { params: { query: { locale } } }),
      );
      return res.categories;
    },
    categoryOrder: (listId, locale) =>
      unwrap(
        client.GET("/api/v1/lists/{id}/category-order", {
          params: { path: { id: listId }, query: { locale } },
        }),
      ),
    setCategoryOrder: (listId, categoryId, p) =>
      done(
        client.PUT("/api/v1/lists/{id}/category-order/{categoryId}", {
          params: { path: { id: listId, categoryId } },
          body: place(p),
        }),
      ),
    resetCategoryOrder: (listId) =>
      done(
        client.DELETE("/api/v1/lists/{id}/category-order", idParams(listId)),
      ),

    async items(listId) {
      const res = await unwrap(
        client.GET("/api/v1/lists/{listId}/items", {
          params: { path: { listId }, query: { status: "all" } },
        }),
      );
      return res.items;
    },
    quickAdd: (listId, input) =>
      unwrap(
        client.POST("/api/v1/lists/{listId}/quick-add", {
          ...listParams(listId),
          body: {
            text: input.text,
            locale: input.locale,
            onDuplicate: input.onDuplicate ?? "ask",
            ...(input.categoryId ? { categoryId: input.categoryId } : {}),
          },
        }),
      ),
    checkItem: (id, checked) =>
      done(
        checked
          ? client.POST("/api/v1/items/{id}/check", idParams(id))
          : client.POST("/api/v1/items/{id}/uncheck", idParams(id)),
      ),
    updateItem: (id, patch) =>
      done(
        client.PATCH("/api/v1/items/{id}", { ...idParams(id), body: patch }),
      ),
    moveItem: (id, p) =>
      done(
        client.POST("/api/v1/items/{id}/move", {
          ...idParams(id),
          body: place(p),
        }),
      ),
    deleteItem: (id) => done(client.DELETE("/api/v1/items/{id}", idParams(id))),
    restoreItem: (id) =>
      done(client.POST("/api/v1/items/{id}/restore", idParams(id))),
    clearCompleted: (listId) =>
      unwrap(
        client.POST(
          "/api/v1/lists/{listId}/items/clear-completed",
          listParams(listId),
        ),
      ),

    async suggestions(q, listId, locale) {
      const res = await unwrap(
        client.GET("/api/v1/suggestions", {
          params: { query: { q, listId, locale, limit: q ? 8 : 12 } },
        }),
      );
      return res.suggestions;
    },
    async favorites() {
      return (await unwrap(client.GET("/api/v1/favorites"))).favorites;
    },
    addFavorite: (item) =>
      done(
        client.POST("/api/v1/favorites", {
          body: {
            name: item.name,
            ...(item.catalogId ? { catalogId: item.catalogId } : {}),
            ...(item.iconKey ? { iconKey: item.iconKey } : {}),
            ...(item.unit ? { unit: item.unit } : {}),
            ...(item.categoryId ? { categoryId: item.categoryId } : {}),
          },
        }),
      ),

    activity: (listId, cursor) =>
      unwrap(
        client.GET("/api/v1/activity", {
          params: {
            query: {
              limit: 30,
              ...(cursor ? { cursor } : {}),
              ...(listId ? { listId } : {}),
            },
          },
        }),
      ),
  };
}
