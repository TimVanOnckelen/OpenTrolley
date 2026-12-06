import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scrypt as scryptCb,
  type BinaryLike,
  type ScryptOptions,
} from "node:crypto";

import { z } from "zod";

import { ENCRYPTED_FORMAT, backupError } from "./format.js";

const SCRYPT = { N: 32768, r: 8, p: 1 } as const;
// Upper bounds accepted when decrypting, so a hostile envelope cannot demand
// absurd memory/CPU from the KDF.
const SCRYPT_MAX = { N: 1 << 16, r: 8, p: 2 } as const;
const SCRYPT_MAXMEM = 128 * 1024 * 1024;

function deriveKey(
  passphrase: string,
  salt: Buffer,
  params: { N: number; r: number; p: number },
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const options: ScryptOptions = {
      N: params.N,
      r: params.r,
      p: params.p,
      maxmem: SCRYPT_MAXMEM,
    };
    (
      scryptCb as (
        password: BinaryLike,
        salt: BinaryLike,
        keylen: number,
        options: ScryptOptions,
        callback: (error: Error | null, key: Buffer) => void,
      ) => void
    )(passphrase, salt, 32, options, (error, key) =>
      error ? reject(error) : resolve(key),
    );
  });
}

const envelopeSchema = z.object({
  format: z.literal(ENCRYPTED_FORMAT),
  formatVersion: z.literal(1),
  kdf: z.literal("scrypt"),
  kdfParams: z.object({
    N: z.number().int().min(1024).max(SCRYPT_MAX.N),
    r: z.number().int().min(1).max(SCRYPT_MAX.r),
    p: z.number().int().min(1).max(SCRYPT_MAX.p),
    salt: z.string().max(100),
  }),
  cipher: z.literal("aes-256-gcm"),
  iv: z.string().max(100),
  tag: z.string().max(100),
  ciphertext: z.string(),
});

export type EncryptedEnvelope = z.infer<typeof envelopeSchema>;

export function isEncryptedEnvelope(value: unknown): boolean {
  return (
    value !== null &&
    typeof value === "object" &&
    (value as Record<string, unknown>).format === ENCRYPTED_FORMAT
  );
}

const aad = (envelope: Omit<EncryptedEnvelope, "tag" | "ciphertext">) =>
  Buffer.from(
    JSON.stringify([
      envelope.format,
      envelope.formatVersion,
      envelope.kdf,
      [
        envelope.kdfParams.N,
        envelope.kdfParams.r,
        envelope.kdfParams.p,
        envelope.kdfParams.salt,
      ],
      envelope.cipher,
      envelope.iv,
    ]),
  );

/** Encrypts a serialized backup with AES-256-GCM, key from scrypt(passphrase). */
export async function encryptBackup(
  plaintext: string,
  passphrase: string,
): Promise<EncryptedEnvelope> {
  const salt = randomBytes(16);
  const iv = randomBytes(12);
  const key = await deriveKey(passphrase, salt, SCRYPT);
  const header = {
    format: ENCRYPTED_FORMAT as typeof ENCRYPTED_FORMAT,
    formatVersion: 1 as const,
    kdf: "scrypt" as const,
    kdfParams: { ...SCRYPT, salt: salt.toString("base64") },
    cipher: "aes-256-gcm" as const,
    iv: iv.toString("base64"),
  };
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(aad(header));
  const ciphertext = Buffer.concat([
    cipher.update(plaintext, "utf8"),
    cipher.final(),
  ]);
  return {
    ...header,
    tag: cipher.getAuthTag().toString("base64"),
    ciphertext: ciphertext.toString("base64"),
  };
}

/** Decrypts an envelope; a wrong passphrase or tampering fails authentication. */
export async function decryptBackup(
  raw: unknown,
  passphrase: string,
): Promise<string> {
  const parsed = envelopeSchema.safeParse(raw);
  if (!parsed.success) {
    throw backupError(
      "backup_invalid",
      "The encrypted backup header is invalid.",
    );
  }
  const envelope = parsed.data;
  const salt = Buffer.from(envelope.kdfParams.salt, "base64");
  const iv = Buffer.from(envelope.iv, "base64");
  const tag = Buffer.from(envelope.tag, "base64");
  // Reject truncated GCM tags (tag-length forgery) and odd nonce/salt sizes.
  if (salt.length < 8 || iv.length !== 12 || tag.length !== 16) {
    throw backupError(
      "backup_invalid",
      "The encrypted backup header is invalid.",
    );
  }
  try {
    const key = await deriveKey(passphrase, salt, envelope.kdfParams);
    const decipher = createDecipheriv("aes-256-gcm", key, iv, {
      authTagLength: 16,
    });
    decipher.setAAD(aad(envelope));
    decipher.setAuthTag(tag);
    return Buffer.concat([
      decipher.update(Buffer.from(envelope.ciphertext, "base64")),
      decipher.final(),
    ]).toString("utf8");
  } catch {
    throw backupError(
      "backup_decrypt_failed",
      "The backup could not be decrypted: wrong passphrase or damaged file.",
    );
  }
}
