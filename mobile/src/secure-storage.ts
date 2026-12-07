import * as SecureStore from "expo-secure-store";
import type { SessionStorage } from "./session";

export const secureOptions: SecureStore.SecureStoreOptions = {
  keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
};

function storageFor(namespace: string, origin: string): SessionStorage {
  const key =
    `nexapay.${namespace}.` +
    Array.from(origin, (c) =>
      c.charCodeAt(0).toString(16).padStart(2, "0"),
    ).join("");
  return {
    async read() {
      const value = await SecureStore.getItemAsync(key, secureOptions);
      if (value == null) return null;
      try {
        return JSON.parse(value) as unknown;
      } catch {
        return {};
      }
    },
    write: (value) => SecureStore.setItemAsync(key, value, secureOptions),
    clear: () => SecureStore.deleteItemAsync(key, secureOptions),
  };
}

export const secureSessionStorage = (origin: string) =>
  storageFor("session", origin);
export const secureRecoveryStorage = (origin: string) =>
  storageFor("commands", origin);
