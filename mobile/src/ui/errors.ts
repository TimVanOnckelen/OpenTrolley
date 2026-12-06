import { AuthError } from "../core/auth";
import type { ProbeErrorCode } from "../core/health";
import { ProfileError } from "../core/profiles";
import type { QrErrorCode } from "../core/qr";
import type { MessageKey, Translator } from "../core/i18n";
import type { UrlErrorCode } from "../core/url";

export const urlErrorKey = (c: UrlErrorCode): MessageKey => `error.url.${c}`;
export const probeErrorKey = (c: ProbeErrorCode): MessageKey =>
  `error.probe.${c}`;
export const qrErrorKey = (c: QrErrorCode): MessageKey => `error.qr.${c}`;

export function describeError(t: Translator, err: unknown): string {
  if (err instanceof ProfileError) {
    if (
      err.code === "duplicate" ||
      err.code === "not_found" ||
      err.code === "name_empty"
    ) {
      return t(`error.profile.${err.code}`);
    }
    return t(urlErrorKey(err.code));
  }
  if (err instanceof AuthError) return t(`error.auth.${err.code}`);
  return t("error.generic");
}
