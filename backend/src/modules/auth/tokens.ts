import {
  createHash,
  createHmac,
  randomBytes,
  timingSafeEqual,
} from "node:crypto";

/** 256-bit random opaque token. The prefix helps secret scanners recognise leaks. */
export function generateToken(prefix: "ots" | "otr" | "oti" | "otx"): string {
  return `${prefix}_${randomBytes(32).toString("base64url")}`;
}

/** Tokens are high-entropy, so a fast hash is appropriate for at-rest storage. */
export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** CSRF token bound to a session: HMAC(secret, "csrf:" + sessionId). */
export function csrfTokenFor(secret: string, sessionId: string): string {
  return createHmac("sha256", secret)
    .update(`csrf:${sessionId}`)
    .digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
