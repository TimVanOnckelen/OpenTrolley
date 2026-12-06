import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from "react";

import { Spinner } from "./feedback.js";
import { cx } from "./cx.js";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export interface ButtonProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: ButtonVariant;
  /** Shows a spinner and blocks activation while keeping the button focusable. */
  loading?: boolean;
  loadingLabel?: string;
  startIcon?: ReactNode;
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(
  function Button(
    {
      variant = "primary",
      loading = false,
      loadingLabel = "Loading",
      startIcon,
      className,
      children,
      onClick,
      type = "button",
      ...rest
    },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type={type}
        className={cx("ot-button", `ot-button--${variant}`, className)}
        aria-busy={loading || undefined}
        aria-disabled={loading || undefined}
        onClick={(e) => {
          if (loading) {
            e.preventDefault();
            return;
          }
          onClick?.(e);
        }}
        {...rest}
      >
        {loading ? <Spinner size={16} label={loadingLabel} /> : startIcon}
        {children}
      </button>
    );
  },
);

export interface IconButtonProps extends Omit<
  ButtonHTMLAttributes<HTMLButtonElement>,
  "children"
> {
  /** Required accessible name: icon-only buttons have no visible text. */
  label: string;
  icon: ReactNode;
  variant?: ButtonVariant;
}

export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(
  function IconButton(
    { label, icon, variant = "ghost", className, type = "button", ...rest },
    ref,
  ) {
    return (
      <button
        ref={ref}
        type={type}
        aria-label={label}
        title={label}
        className={cx(
          "ot-button",
          "ot-icon-button",
          `ot-button--${variant}`,
          className,
        )}
        {...rest}
      >
        {icon}
      </button>
    );
  },
);
