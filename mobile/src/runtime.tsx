import "react-native-url-polyfill/auto";
import Constants from "expo-constants";
import { useContext, useSyncExternalStore, createContext } from "react";
import { Platform } from "react-native";
import { apiOrigin, mobileApi } from "./api";
import { isLanBuild } from "./checkout-config";
import { RecoveryJournal } from "./recovery";
import { secureRecoveryStorage, secureSessionStorage } from "./secure-storage";
import { SessionClient } from "./session";

export function configureClient() {
  const extra = Constants.expoConfig?.extra;
  if (Platform.OS !== "android" && Platform.OS !== "ios") {
    throw new Error("Open NexPay on Android or iOS.");
  }
  const origin = apiOrigin(
    typeof extra?.apiOrigin === "string" ? extra.apiOrigin : "",
    isLanBuild(),
  );
  const platform = Platform.OS === "android" ? "ANDROID" : "IOS";
  return new SessionClient(
    mobileApi(origin),
    secureSessionStorage(origin),
    {
      platform,
      deviceLabel: platform === "ANDROID" ? "NexPay Android" : "NexPay iOS",
    },
    new RecoveryJournal(secureRecoveryStorage(origin)),
  );
}

export const ClientContext = createContext<SessionClient | null>(null);

export function useClient() {
  const client = useContext(ClientContext);
  if (!client) throw new Error("NexPay session client is unavailable.");
  return client;
}

export function useSession() {
  const client = useClient();
  return useSyncExternalStore(client.subscribe, client.snapshot);
}
