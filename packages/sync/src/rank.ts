/**
 * Fractional-index ranks (ORG-07): a rank is a string whose plain code-unit
 * ordering is the sibling order. Inserting between two siblings creates one new
 * rank and never rewrites other siblings. Concurrent inserts may produce equal
 * ranks; always sort with `compareRanked` (rank, then id) so every replica
 * converges on the same order.
 *
 * Keys are an order-preserving integer part (a length-prefix head letter plus
 * base-62 digits) followed by an optional fractional part without trailing zeros.
 */

export const RANK_DIGITS =
  "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";
const SMALLEST_INTEGER = `A${"0".repeat(26)}`;
export const MAX_RANK_LENGTH = 128;

function integerLength(head: string): number {
  if (head >= "a" && head <= "z") return head.charCodeAt(0) - 97 + 2;
  if (head >= "A" && head <= "Z") return 90 - head.charCodeAt(0) + 2;
  throw new Error(`invalid rank head: ${head}`);
}

function integerPart(key: string): string {
  const length = integerLength(key.charAt(0));
  if (length > key.length) throw new Error(`invalid rank: ${key}`);
  return key.slice(0, length);
}

function validateRank(key: string): void {
  if (key === SMALLEST_INTEGER) throw new Error(`invalid rank: ${key}`);
  const int = integerPart(key);
  if (key.slice(int.length).endsWith("0"))
    throw new Error(`invalid rank: ${key}`);
}

/** True when `value` is a well-formed rank produced by this module. */
export function isValidRank(value: unknown): value is string {
  if (typeof value !== "string" || value.length === 0) return false;
  if (value.length > MAX_RANK_LENGTH) return false;
  for (const ch of value) if (!RANK_DIGITS.includes(ch)) return false;
  try {
    validateRank(value);
    return true;
  } catch {
    return false;
  }
}

function digitIndex(char: string | undefined): number {
  return char === undefined ? 0 : RANK_DIGITS.indexOf(char);
}

/** Midpoint of fractional strings a < b (a may be ""; b null means +infinity). */
function midpoint(a: string, b: string | null): string {
  if (b !== null) {
    let n = 0;
    while ((a[n] ?? "0") === b[n]) n++;
    if (n > 0) return b.slice(0, n) + midpoint(a.slice(n), b.slice(n));
  }
  const digitA = a ? digitIndex(a[0]) : 0;
  const digitB = b !== null ? digitIndex(b[0]) : RANK_DIGITS.length;
  if (digitB - digitA > 1) {
    return RANK_DIGITS.charAt(Math.round(0.5 * (digitA + digitB)));
  }
  if (b !== null && b.length > 1) return b.slice(0, 1);
  return RANK_DIGITS.charAt(digitA) + midpoint(a.slice(1), null);
}

function incrementInteger(x: string): string | null {
  const head = x.charAt(0);
  const digits = x.slice(1).split("");
  let carry = true;
  for (let i = digits.length - 1; carry && i >= 0; i--) {
    const d = digitIndex(digits[i]) + 1;
    if (d === RANK_DIGITS.length) digits[i] = RANK_DIGITS.charAt(0);
    else {
      digits[i] = RANK_DIGITS.charAt(d);
      carry = false;
    }
  }
  if (!carry) return head + digits.join("");
  if (head === "Z") return `a${RANK_DIGITS.charAt(0)}`;
  if (head === "z") return null;
  const next = String.fromCharCode(head.charCodeAt(0) + 1);
  if (next > "a") digits.push(RANK_DIGITS.charAt(0));
  else digits.pop();
  return next + digits.join("");
}

function decrementInteger(x: string): string | null {
  const head = x.charAt(0);
  const digits = x.slice(1).split("");
  const last = RANK_DIGITS.charAt(RANK_DIGITS.length - 1);
  let borrow = true;
  for (let i = digits.length - 1; borrow && i >= 0; i--) {
    const d = digitIndex(digits[i]) - 1;
    if (d === -1) digits[i] = last;
    else {
      digits[i] = RANK_DIGITS.charAt(d);
      borrow = false;
    }
  }
  if (!borrow) return head + digits.join("");
  if (head === "a") return `Z${last}`;
  if (head === "A") return null;
  const next = String.fromCharCode(head.charCodeAt(0) - 1);
  if (next < "Z") digits.push(last);
  else digits.pop();
  return next + digits.join("");
}

/**
 * A rank strictly between `a` and `b` (either may be null for "no bound").
 * Throws when `a >= b` or an input is not a valid rank.
 */
export function generateKeyBetween(a: string | null, b: string | null): string {
  if (a !== null) validateRank(a);
  if (b !== null) validateRank(b);
  if (a !== null && b !== null && a >= b) throw new Error(`${a} >= ${b}`);
  if (a === null) {
    if (b === null) return `a${RANK_DIGITS.charAt(0)}`;
    const ib = integerPart(b);
    const fb = b.slice(ib.length);
    if (ib === SMALLEST_INTEGER) return ib + midpoint("", fb);
    if (ib < b) return ib;
    const res = decrementInteger(ib);
    if (res === null) throw new Error("cannot decrement any more");
    return res;
  }
  if (b === null) {
    const ia = integerPart(a);
    const fa = a.slice(ia.length);
    const i = incrementInteger(ia);
    return i === null ? ia + midpoint(fa, null) : i;
  }
  const ia = integerPart(a);
  const fa = a.slice(ia.length);
  const ib = integerPart(b);
  const fb = b.slice(ib.length);
  if (ia === ib) return ia + midpoint(fa, fb);
  const i = incrementInteger(ia);
  if (i === null) throw new Error("cannot increment any more");
  if (i < b) return i;
  return ia + midpoint(fa, null);
}

/** `n` ascending ranks strictly between `a` and `b`. */
export function generateNKeysBetween(
  a: string | null,
  b: string | null,
  n: number,
): string[] {
  if (n <= 0) return [];
  if (n === 1) return [generateKeyBetween(a, b)];
  if (b === null) {
    let c = generateKeyBetween(a, b);
    const result = [c];
    for (let i = 0; i < n - 1; i++) {
      c = generateKeyBetween(c, b);
      result.push(c);
    }
    return result;
  }
  if (a === null) {
    let c = generateKeyBetween(a, b);
    const result = [c];
    for (let i = 0; i < n - 1; i++) {
      c = generateKeyBetween(a, c);
      result.push(c);
    }
    return result.reverse();
  }
  const mid = Math.floor(n / 2);
  const c = generateKeyBetween(a, b);
  return [
    ...generateNKeysBetween(a, c, mid),
    c,
    ...generateNKeysBetween(c, b, n - mid - 1),
  ];
}

/** Code-unit comparison (locale independent, identical on every platform). */
export function compareRank(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

/** Deterministic sibling order: rank, then id as the tie-breaker. */
export function compareRanked(
  a: { rank: string; id: string },
  b: { rank: string; id: string },
): number {
  return compareRank(a.rank, b.rank) || compareRank(a.id, b.id);
}

/**
 * Rank for inserting at `index` of siblings already sorted with
 * `compareRanked` (index = siblings.length appends).
 */
export function rankAtIndex(
  siblings: readonly { rank: string }[],
  index: number,
): string {
  const i = Math.max(0, Math.min(index, siblings.length));
  const before = i > 0 ? (siblings[i - 1]?.rank ?? null) : null;
  let after = siblings[i]?.rank ?? null;
  // With tied neighbours no rank fits strictly between; slide past the tie.
  if (before !== null && after !== null && before >= after) {
    after = siblings.slice(i).find((s) => s.rank > before)?.rank ?? null;
  }
  return generateKeyBetween(before, after);
}
