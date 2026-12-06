import {
  Button,
  Dialog,
  ErrorState,
  Icon,
  Skeleton,
  useToast,
} from "@opentrolley/ui";
import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  type ReactNode,
  type SelectHTMLAttributes,
} from "react";
import qrcode from "qrcode-generator";

import { ApiError } from "./api.js";
import { useI18n } from "./i18n.js";

export function errorCodeOf(error: unknown): string {
  return error instanceof ApiError ? error.code : "error";
}

type LoadState<T> =
  | { status: "loading" }
  | { status: "error"; error: unknown }
  | { status: "ready"; data: T };

/** Loads data on mount; `reload` refetches without flashing the skeleton. */
export function useLoad<T>(fetcher: () => Promise<T>) {
  const [state, setState] = useState<LoadState<T>>({ status: "loading" });
  const fetcherRef = useRef(fetcher);
  fetcherRef.current = fetcher;
  const reload = useCallback(async () => {
    try {
      setState({ status: "ready", data: await fetcherRef.current() });
    } catch (error) {
      setState({ status: "error", error });
    }
  }, []);
  useEffect(() => {
    void reload();
  }, [reload]);
  return { state, reload };
}

/** Renders skeleton / error / content for a `useLoad` state. */
export function Loaded<T>({
  state,
  reload,
  children,
}: {
  state: LoadState<T>;
  reload: () => void;
  children: (data: T) => ReactNode;
}) {
  const { t } = useI18n();
  if (state.status === "loading") {
    return (
      <div aria-busy="true" aria-label={t("app.loading")} role="status">
        <Skeleton height="4rem" />
      </div>
    );
  }
  if (state.status === "error") {
    return (
      <ErrorState
        icon={<Icon name="alert" size={40} />}
        title={t("app.error")}
        description={t("app.errorDetail", {
          code: errorCodeOf(state.error),
        })}
        action={<Button onClick={reload}>{t("app.retry")}</Button>}
      />
    );
  }
  return <>{children(state.data)}</>;
}

/** Runs a mutation and reports failures as a toast; returns whether it succeeded. */
export function useAction() {
  const toast = useToast();
  const { t } = useI18n();
  return useCallback(
    async (fn: () => Promise<unknown>, success?: string): Promise<boolean> => {
      try {
        await fn();
        if (success) toast.show({ message: success, tone: "success" });
        return true;
      } catch (error) {
        const detail =
          error instanceof ApiError && error.message
            ? error.message
            : t("app.errorDetail", { code: errorCodeOf(error) });
        toast.show({ message: detail, tone: "danger" });
        return false;
      }
    },
    [toast, t],
  );
}

export function ConfirmDialog({
  open,
  title,
  text,
  confirmLabel,
  danger = true,
  onConfirm,
  onClose,
}: {
  open: boolean;
  title: string;
  text: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: () => void | Promise<void>;
  onClose: () => void;
}) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      closeLabel={t("app.close")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("app.cancel")}
          </Button>
          <Button
            variant={danger ? "danger" : "primary"}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onConfirm();
              } finally {
                setBusy(false);
              }
            }}
          >
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p>{text}</p>
    </Dialog>
  );
}

/** Native select with the design-system field styling. */
export function SelectField({
  label,
  children,
  ...rest
}: { label: string } & SelectHTMLAttributes<HTMLSelectElement>) {
  const id = useId();
  return (
    <div className="ot-field">
      <label htmlFor={id} className="ot-field__label">
        {label}
      </label>
      <select id={id} className="ot-input" {...rest}>
        {children}
      </select>
    </div>
  );
}

/** Read-only text with a copy button. */
export function CopyField({ label, value }: { label: string; value: string }) {
  const { t } = useI18n();
  const toast = useToast();
  const id = useId();
  return (
    <div className="ot-field">
      <label htmlFor={id} className="ot-field__label">
        {label}
      </label>
      <div className="copy-row">
        <input
          id={id}
          className="ot-input"
          readOnly
          value={value}
          onFocus={(e) => e.currentTarget.select()}
        />
        <Button
          variant="secondary"
          onClick={async () => {
            try {
              await navigator.clipboard.writeText(value);
              toast.show({ message: t("app.copied"), tone: "success" });
            } catch {
              toast.show({ message: t("app.copyFailed"), tone: "danger" });
            }
          }}
        >
          {t("app.copy")}
        </Button>
      </div>
    </div>
  );
}

/** Locally rendered QR code (no external service); the payload never leaves the browser. */
export function QrCode({ value, label }: { value: string; label: string }) {
  const qr = qrcode(0, "M");
  qr.addData(value);
  qr.make();
  const count = qr.getModuleCount();
  const quiet = 4;
  let path = "";
  for (let row = 0; row < count; row++) {
    for (let col = 0; col < count; col++) {
      if (qr.isDark(row, col)) path += `M${col + quiet} ${row + quiet}h1v1h-1z`;
    }
  }
  const size = count + quiet * 2;
  return (
    <svg
      role="img"
      aria-label={label}
      className="qr"
      viewBox={`0 0 ${size} ${size}`}
      shapeRendering="crispEdges"
    >
      <rect width={size} height={size} fill="#fff" />
      <path d={path} fill="#000" />
    </svg>
  );
}

export function StatusBadge({
  tone,
  children,
}: {
  tone: "ok" | "warn" | "muted";
  children: ReactNode;
}) {
  return <span className={`badge badge--${tone}`}>{children}</span>;
}
