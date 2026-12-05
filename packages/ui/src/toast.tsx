import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { IconButton } from "./button.js";
import { Icon } from "./icons.js";
import { cx } from "./cx.js";

export type ToastTone = "info" | "success" | "danger";

export interface ToastOptions {
  message: string;
  tone?: ToastTone;
  /** Milliseconds before auto-dismiss; 0 keeps it until dismissed. Default 5000. */
  duration?: number;
  /** Optional action button (for example "Undo"); the toast is dismissed after it runs. */
  action?: { label: string; onClick: () => void };
}

interface ToastItem extends Required<Omit<ToastOptions, "action">> {
  action?: { label: string; onClick: () => void };
  id: number;
}

export interface ToastApi {
  show: (options: ToastOptions) => number;
  dismiss: (id: number) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

const toneIcon = { info: "alert", success: "check", danger: "alert" } as const;

function ToastView({
  toast,
  onDismiss,
  dismissLabel,
}: {
  toast: ToastItem;
  onDismiss: (id: number) => void;
  dismissLabel: string;
}) {
  const [paused, setPaused] = useState(false);
  const { id, duration } = toast;

  useEffect(() => {
    if (duration === 0 || paused) return;
    const timer = setTimeout(() => onDismiss(id), duration);
    return () => clearTimeout(timer);
  }, [id, duration, paused, onDismiss]);

  return (
    <div
      // Errors interrupt (alert); other messages are announced politely (status).
      role={toast.tone === "danger" ? "alert" : "status"}
      className={cx("ot-toast", `ot-toast--${toast.tone}`)}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
    >
      <Icon name={toneIcon[toast.tone]} />
      <span className="ot-toast__message">{toast.message}</span>
      {toast.action ? (
        <button
          type="button"
          className="ot-toast__action"
          onClick={() => {
            toast.action?.onClick();
            onDismiss(id);
          }}
        >
          {toast.action.label}
        </button>
      ) : null}
      <IconButton
        label={dismissLabel}
        icon={<Icon name="close" size={18} />}
        onClick={() => onDismiss(id)}
      />
    </div>
  );
}

export function ToastProvider({
  children,
  dismissLabel = "Dismiss",
  regionLabel = "Notifications",
}: {
  children: ReactNode;
  dismissLabel?: string;
  regionLabel?: string;
}) {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const nextId = useRef(1);

  const dismiss = useCallback((id: number) => {
    setToasts((all) => all.filter((t) => t.id !== id));
  }, []);

  const show = useCallback((options: ToastOptions) => {
    const id = nextId.current++;
    // Keep at most two visible so a burst never covers the page on small screens.
    setToasts((all) =>
      [...all, { tone: "info" as const, duration: 5000, ...options, id }].slice(
        -2,
      ),
    );
    return id;
  }, []);

  const api = useMemo(() => ({ show, dismiss }), [show, dismiss]);

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div role="region" aria-label={regionLabel} className="ot-toast-region">
        {toasts.map((t) => (
          <ToastView
            key={t.id}
            toast={t}
            onDismiss={dismiss}
            dismissLabel={dismissLabel}
          />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used inside <ToastProvider>");
  return ctx;
}
