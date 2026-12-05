import type { Item } from "@opentrolley/api-client";

/**
 * Equivalent-item (409) flow for quick add, identical to the PWA: the first attempt asks
 * (`onDuplicate: "ask"`); a 409 `equivalent_item*` opens a dialog; the user then picks
 * merge (only when allowed), add as a separate item, or cancels.
 */
export type DuplicateChoice = "merge" | "duplicate";

export interface PendingDuplicate {
  text: string;
  categoryId: string | null;
  code: string;
  existing: Item | null;
  options: DuplicateChoice[];
}

export type DuplicateFlow =
  { state: "idle" } | { state: "prompting"; pending: PendingDuplicate };

export const idleFlow: DuplicateFlow = { state: "idle" };

export function isEquivalentItemError(code: string): boolean {
  return code.startsWith("equivalent_item");
}

export function openDuplicate(p: {
  text: string;
  categoryId: string | null;
  code: string;
  existing: Item | null;
  options: readonly string[];
}): DuplicateFlow {
  const options = p.options.filter(
    (o): o is DuplicateChoice => o === "merge" || o === "duplicate",
  );
  return {
    state: "prompting",
    pending: {
      text: p.text,
      categoryId: p.categoryId,
      code: p.code,
      existing: p.existing,
      // Adding a separate item is always possible.
      options: options.includes("duplicate")
        ? options
        : [...options, "duplicate"],
    },
  };
}

export function canMerge(flow: DuplicateFlow): boolean {
  return flow.state === "prompting" && flow.pending.options.includes("merge");
}

export function isUnitMismatch(flow: DuplicateFlow): boolean {
  return (
    flow.state === "prompting" &&
    flow.pending.code === "equivalent_item_unit_mismatch"
  );
}

/** Retry request for the chosen resolution; null when not allowed or nothing is pending. */
export function resolveDuplicate(
  flow: DuplicateFlow,
  choice: DuplicateChoice,
): {
  text: string;
  categoryId: string | null;
  onDuplicate: DuplicateChoice;
} | null {
  if (flow.state !== "prompting") return null;
  if (!flow.pending.options.includes(choice)) return null;
  return {
    text: flow.pending.text,
    categoryId: flow.pending.categoryId,
    onDuplicate: choice,
  };
}
