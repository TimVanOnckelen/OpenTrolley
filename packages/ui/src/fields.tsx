import {
  forwardRef,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
} from "react";

import { cx } from "./cx.js";

export interface TextFieldProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "id"
> {
  label: string;
  hint?: string;
  /** Error message; presence marks the field invalid. Rendered as text, not only color. */
  error?: string;
  id?: string;
}

export const TextField = forwardRef<HTMLInputElement, TextFieldProps>(
  function TextField(
    { label, hint, error, id, className, required, ...rest },
    ref,
  ) {
    const generated = useId();
    const inputId = id ?? generated;
    const hintId = hint ? `${inputId}-hint` : undefined;
    const errorId = error ? `${inputId}-error` : undefined;
    const describedBy = [hintId, errorId, rest["aria-describedby"]]
      .filter(Boolean)
      .join(" ");

    return (
      <div className={cx("ot-field", className)}>
        <label htmlFor={inputId} className="ot-field__label">
          {label}
          {required ? <span aria-hidden="true"> *</span> : null}
        </label>
        {hint ? (
          <p id={hintId} className="ot-field__hint">
            {hint}
          </p>
        ) : null}
        <input
          ref={ref}
          id={inputId}
          className="ot-input"
          required={required}
          aria-invalid={error ? true : undefined}
          {...rest}
          aria-describedby={describedBy || undefined}
        />
        {error ? (
          <p id={errorId} className="ot-field__error">
            {error}
          </p>
        ) : null}
      </div>
    );
  },
);

export interface CheckboxProps extends Omit<
  InputHTMLAttributes<HTMLInputElement>,
  "type"
> {
  label: ReactNode;
}

/** Native checkbox (keyboard, form and screen-reader behavior for free) with themed styling. */
export const Checkbox = forwardRef<HTMLInputElement, CheckboxProps>(
  function Checkbox({ label, className, ...rest }, ref) {
    return (
      <label className={cx("ot-checkbox", className)}>
        <input
          ref={ref}
          type="checkbox"
          className="ot-checkbox__input"
          {...rest}
        />
        <span className="ot-checkbox__label">{label}</span>
      </label>
    );
  },
);
