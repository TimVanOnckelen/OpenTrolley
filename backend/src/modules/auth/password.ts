import argon2 from "argon2";

// OWASP-recommended Argon2id parameters (19 MiB, t=2, p=1).
const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

export const PASSWORD_MIN_LENGTH = 10;
export const PASSWORD_MAX_LENGTH = 128;

const COMMON_PASSWORDS = new Set(
  [
    "password",
    "password1",
    "password123",
    "1234567890",
    "12345678910",
    "123456789012",
    "qwertyuiop",
    "qwerty12345",
    "qwertyuiop123",
    "iloveyou123",
    "letmein123",
    "welcome123",
    "administrator",
    "changeme123",
    "opentrolley",
    "opentrolley1",
    "shoppinglist",
    "wachtwoord",
    "wachtwoord1",
    "wachtwoord123",
  ].map((entry) => entry.toLowerCase()),
);

export type PasswordIssue = { code: string; message: string };

export function validatePassword(
  password: string,
  context: { email?: string; displayName?: string } = {},
): PasswordIssue[] {
  const issues: PasswordIssue[] = [];
  if (password.length < PASSWORD_MIN_LENGTH) {
    issues.push({
      code: "password_too_short",
      message: `Password must be at least ${PASSWORD_MIN_LENGTH} characters.`,
    });
  }
  if (password.length > PASSWORD_MAX_LENGTH) {
    issues.push({
      code: "password_too_long",
      message: `Password must be at most ${PASSWORD_MAX_LENGTH} characters.`,
    });
  }
  const lower = password.toLowerCase();
  if (COMMON_PASSWORDS.has(lower) || new Set(lower).size <= 2) {
    issues.push({
      code: "password_too_common",
      message: "Password is too common or too simple.",
    });
  }
  const emailLocal = context.email?.split("@")[0]?.toLowerCase();
  if (
    (context.email && lower === context.email.toLowerCase()) ||
    (emailLocal && emailLocal.length >= 4 && lower.includes(emailLocal))
  ) {
    issues.push({
      code: "password_contains_identity",
      message: "Password must not contain your email.",
    });
  }
  return issues;
}

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, ARGON2_OPTIONS);
}

// Verified against when the account does not exist, to equalise login timing.
let dummyHash: Promise<string> | undefined;

export async function verifyPassword(
  hash: string | null | undefined,
  password: string,
): Promise<boolean> {
  if (!hash) {
    dummyHash ??= hashPassword("opentrolley-dummy-password");
    await argon2.verify(await dummyHash, password).catch(() => false);
    return false;
  }
  try {
    return await argon2.verify(hash, password);
  } catch {
    return false;
  }
}
