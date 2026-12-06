import { Button } from "@opentrolley/ui";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { useI18n } from "../i18n/index.js";

/** Rows rendered up front and added per step; keeps 1,000+ item lists responsive. */
export const INITIAL_ROWS = 60;
export const ROW_STEP = 60;

/**
 * Incremental list rendering for large lists (SPEC 9.1): only the first rows are in the DOM,
 * more are added as the "Show more" row nears the viewport (IntersectionObserver) or when it is
 * activated with the keyboard, mouse or a screen reader. Order and semantics are unchanged; the
 * rows are `<li>` children of the surrounding `<ul>`.
 */
export function ProgressiveItems<T extends { id: string }>({
  items,
  renderItem,
  initial = INITIAL_ROWS,
  step = ROW_STEP,
  showAll = false,
}: {
  items: readonly T[];
  renderItem: (item: T, index: number) => ReactNode;
  initial?: number;
  step?: number;
  /** Render every row (reorder mode: move/drag targets must exist in the DOM). */
  showAll?: boolean;
}) {
  const { t, formatNumber } = useI18n();
  const [shown, setShown] = useState(initial);
  const moreRef = useRef<HTMLLIElement>(null);
  const remaining = showAll ? 0 : items.length - shown;

  useEffect(() => {
    const el = moreRef.current;
    if (!el || remaining <= 0 || typeof IntersectionObserver === "undefined") {
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setShown((n) => n + step);
        }
      },
      { rootMargin: "600px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [remaining, step, shown]);

  const visible = remaining > 0 ? items.slice(0, shown) : items;
  return (
    <>
      {visible.map((item, i) => renderItem(item, i))}
      {remaining > 0 ? (
        <li ref={moreRef} className="items__more">
          <Button variant="secondary" onClick={() => setShown((n) => n + step)}>
            {t("list.showMore", { count: formatNumber(remaining) })}
          </Button>
        </li>
      ) : null}
    </>
  );
}
