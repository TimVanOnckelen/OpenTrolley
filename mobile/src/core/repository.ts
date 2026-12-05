import type {
  ActivityPage,
  Category,
  Favorite,
  Item,
  ListCategoryOrder,
  QuickAddResponse,
  Role,
  ShoppingList,
  Suggestion,
} from "@opentrolley/api-client";

import type { Locale } from "./i18n";

/**
 * Data access boundary for lists, items and activity. The screens only talk to this
 * interface, so the offline layer (issue #20: SQLite + outbox) can replace the REST
 * implementation without touching UI code.
 */
export type ListStatus = "active" | "archived";
export type Placement = { beforeId: string } | { afterId: string };

export interface ItemPatch {
  name?: string;
  quantity?: string | null;
  unit?: string | null;
  note?: string | null;
  categoryId?: string | null;
  iconKey?: string | null;
  expectedVersion?: number;
}

export interface QuickAddInput {
  text: string;
  locale: Locale;
  categoryId?: string | null;
  onDuplicate?: "ask" | "merge" | "duplicate";
}

export interface FavoriteInput {
  name: string;
  catalogId?: string | null;
  iconKey?: string | null;
  unit?: string | null;
  categoryId?: string | null;
}

export interface CurrentUser {
  id: string;
  displayName: string;
  role: Role | null;
}

/** Failure of a repository call; `status` 0 means the server could not be reached. */
export class RepoError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: unknown;
  constructor(
    status: number,
    code: string,
    message: string,
    details?: unknown,
  ) {
    super(message);
    this.name = "RepoError";
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface ListsRepository {
  currentUser(): Promise<CurrentUser>;

  lists(status: ListStatus): Promise<ShoppingList[]>;
  list(id: string): Promise<ShoppingList>;
  createList(name: string): Promise<ShoppingList>;
  renameList(id: string, name: string): Promise<void>;
  moveList(id: string, placement: Placement): Promise<void>;
  archiveList(id: string): Promise<void>;
  unarchiveList(id: string): Promise<void>;
  deleteList(id: string): Promise<void>;
  restoreList(id: string): Promise<void>;

  categories(locale: Locale): Promise<Category[]>;
  categoryOrder(listId: string, locale: Locale): Promise<ListCategoryOrder>;
  setCategoryOrder(
    listId: string,
    categoryId: string,
    placement: Placement,
  ): Promise<void>;
  resetCategoryOrder(listId: string): Promise<void>;

  /** Active, completed and (not) deleted items of one list. */
  items(listId: string): Promise<Item[]>;
  quickAdd(listId: string, input: QuickAddInput): Promise<QuickAddResponse>;
  checkItem(id: string, checked: boolean): Promise<void>;
  updateItem(id: string, patch: ItemPatch): Promise<void>;
  moveItem(id: string, placement: Placement): Promise<void>;
  deleteItem(id: string): Promise<void>;
  restoreItem(id: string): Promise<void>;
  clearCompleted(listId: string): Promise<{ itemIds: string[] }>;

  suggestions(q: string, listId: string, locale: Locale): Promise<Suggestion[]>;
  favorites(): Promise<Favorite[]>;
  addFavorite(input: FavoriteInput): Promise<void>;

  activity(
    listId: string | null,
    cursor: string | undefined,
  ): Promise<ActivityPage>;
}
