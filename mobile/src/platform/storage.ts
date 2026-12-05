import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";

import type { KeyValueStore, SecretStore } from "../core/namespacing";

/** Non-secret persistence (profile list, preferences, per-profile caches). */
export const kvStore: KeyValueStore = {
  getItem: (k) => AsyncStorage.getItem(k),
  setItem: (k, v) => AsyncStorage.setItem(k, v),
  removeItem: (k) => AsyncStorage.removeItem(k),
  getAllKeys: async () => AsyncStorage.getAllKeys(),
};

/** Keychain (iOS) / Keystore-backed encrypted prefs (Android). Secrets never leave this device. */
export const secretStore: SecretStore = {
  getItemAsync: (k) => SecureStore.getItemAsync(k),
  setItemAsync: (k, v) =>
    SecureStore.setItemAsync(k, v, {
      keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
    }),
  deleteItemAsync: (k) => SecureStore.deleteItemAsync(k),
};
