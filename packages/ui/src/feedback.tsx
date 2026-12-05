import type { ReactNode } from "react";

import { cx } from "./cx.js";

export interface SpinnerProps {
  size?: number;
  /** Accessible name announced to assistive tech. */
  label?: string;
  className?: string;
}

/** Indeterminate progress indicator. Animation is disabled under reduced motion (see CSS). */
export function Spinner({
  size = 24,
  label = "Loading",
  className,
}: SpinnerProps) {
  return (
    <span role="status" className={cx("ot-spinner", className)}>
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        aria-hidden="true"
        focusable="false"
        className="ot-spinner__svg"
      >
        <circle
          cx="12"
          cy="12"
          r="9"
          stroke="currentColor"
          strokeOpacity="0.25"
          strokeWidth="3"
        />
        <path
          d="M21 12a9 9 0 0 0-9-9"
          stroke="currentColor"
          strokeWidth="3"
          strokeLinecap="round"
        />
      </svg>
      <span className="ot-visually-hidden">{label}</span>
    </span>
  );
}

export interface SkeletonProps {
  width?: string | number;
  height?: string | number;
  className?: string;
}

/** Placeholder block. Hidden from assistive tech; announce loading state on the container instead. */
export function Skeleton({
  width = "100%",
  height = "1rem",
  className,
}: SkeletonProps) {
  return (
    <span
      aria-hidden="true"
      className={cx("ot-skeleton", className)}
      style={{ width, height, display: "block" }}
    />
  );
}

export interface EmptyStateProps {
  title: string;
  description?: string;
  icon?: ReactNode;
  action?: ReactNode;
}

export function EmptyState({
  title,
  description,
  icon,
  action,
}: EmptyStateProps) {
  return (
    <section className="ot-state">
      {icon ? (
        <div className="ot-state__icon" aria-hidden="true">
          {icon}
        </div>
      ) : null}
      <h2 className="ot-state__title">{title}</h2>
      {description ? <p className="ot-state__text">{description}</p> : null}
      {action ? <div className="ot-state__action">{action}</div> : null}
    </section>
  );
}

export interface ErrorStateProps {
  title: string;
  description?: string;
  icon?: ReactNode;
  /** Typically a retry Button. */
  action?: ReactNode;
}

/** Error panel announced to assistive tech (role=alert); uses text and icon, not only color. */
export function ErrorState({
  title,
  description,
  icon,
  action,
}: ErrorStateProps) {
  return (
    <section role="alert" className="ot-state ot-state--error">
      {icon ? (
        <div className="ot-state__icon" aria-hidden="true">
          {icon}
        </div>
      ) : null}
      <h2 className="ot-state__title">{title}</h2>
      {description ? <p className="ot-state__text">{description}</p> : null}
      {action ? <div className="ot-state__action">{action}</div> : null}
    </section>
  );
}
