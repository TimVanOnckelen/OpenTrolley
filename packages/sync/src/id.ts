type CryptoLike = {
  randomUUID?: () => string;
  getRandomValues?: <T extends ArrayBufferView>(array: T) => T;
};

/**
 * RFC 4122 version 4 UUID for client-generated ids (items, mutations, devices).
 *
 * `crypto.randomUUID` exists only in secure contexts (HTTPS or localhost), so a
 * self-hosted server opened over plain HTTP on a LAN address would have none.
 * `crypto.getRandomValues` is available in every context, so it is the fallback.
 */
export function randomId(
  crypto: CryptoLike | undefined = (globalThis as { crypto?: CryptoLike })
    .crypto,
): string {
  if (typeof crypto?.randomUUID === "function") return crypto.randomUUID();
  if (typeof crypto?.getRandomValues !== "function")
    throw new Error(
      "No secure random source (crypto.getRandomValues) available",
    );
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 0x0f) | 0x40; // version 4
  bytes[8] = (bytes[8]! & 0x3f) | 0x80; // variant 10xx
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join(
    "",
  );
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}
