import type { KeyValueStore, SecretStore } from "./namespacing";

export function memoryKv(): KeyValueStore & { dump(): Record<string, string> } {
  const m = new Map<string, string>();
  return {
    async getItem(k) {
      return m.get(k) ?? null;
    },
    async setItem(k, v) {
      m.set(k, v);
    },
    async removeItem(k) {
      m.delete(k);
    },
    async getAllKeys() {
      return [...m.keys()];
    },
    dump: () => Object.fromEntries(m),
  };
}

/** In-memory stand-in for expo-secure-store; rejects keys it would reject on device. */
export function memorySecrets(): SecretStore & { keys(): string[] } {
  const m = new Map<string, string>();
  const check = (k: string) => {
    if (!/^[A-Za-z0-9._-]+$/.test(k))
      throw new Error(`invalid secure-store key: ${k}`);
  };
  return {
    async getItemAsync(k) {
      check(k);
      return m.get(k) ?? null;
    },
    async setItemAsync(k, v) {
      check(k);
      m.set(k, v);
    },
    async deleteItemAsync(k) {
      check(k);
      m.delete(k);
    },
    keys: () => [...m.keys()],
  };
}
