import { useEffect, useId, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";

import { IconButton } from "./button.js";
import { Icon } from "./icons.js";
import { cx } from "./cx.js";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: string;
  children?: ReactNode;
  footer?: ReactNode;
  closeLabel?: string;
  /** Visual presentation. `sheet-*` slide in from an edge (drawer / bottom sheet). */
  placement?: "center" | "sheet-bottom" | "sheet-left" | "sheet-right";
  className?: string;
}

/**
 * Modal dialog: role=dialog + aria-modal, labelled by its title, focus moves in on open,
 * Tab is trapped, Escape and backdrop click close, focus returns to the opener on close.
 */
export function Dialog({
  open,
  onClose,
  title,
  children,
  footer,
  closeLabel = "Close",
  placement = "center",
  className,
}: DialogProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) return;
    const opener = document.activeElement as HTMLElement | null;
    const panel = panelRef.current;
    const focusables = () =>
      panel ? Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE)) : [];
    // Prefer the first content control over the close button for quick input.
    const initial = focusables().find(
      (el) => !el.hasAttribute("data-ot-dialog-close"),
    );
    (initial ?? focusables()[0] ?? panel)?.focus();

    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key !== "Tab") return;
      const items = focusables();
      if (items.length === 0) {
        e.preventDefault();
        panel?.focus();
        return;
      }
      const first = items[0]!;
      const last = items[items.length - 1]!;
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", onKeyDown, true);

    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.body.style.overflow = previousOverflow;
      opener?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      className={cx("ot-overlay", `ot-overlay--${placement}`)}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={cx("ot-dialog", `ot-dialog--${placement}`, className)}
      >
        <header className="ot-dialog__header">
          <h2 id={titleId} className="ot-dialog__title">
            {title}
          </h2>
          <IconButton
            label={closeLabel}
            icon={<Icon name="close" />}
            onClick={onClose}
            data-ot-dialog-close=""
          />
        </header>
        <div className="ot-dialog__body">{children}</div>
        {footer ? (
          <footer className="ot-dialog__footer">{footer}</footer>
        ) : null}
      </div>
    </div>,
    document.body,
  );
}

export interface SheetProps extends Omit<DialogProps, "placement"> {
  side?: "bottom" | "left" | "right";
}

/** Sheet / drawer: a Dialog anchored to an edge. */
export function Sheet({ side = "bottom", ...rest }: SheetProps) {
  return <Dialog placement={`sheet-${side}`} {...rest} />;
}
