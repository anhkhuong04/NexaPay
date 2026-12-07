import "react-native-url-polyfill/auto";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { apiOrigin } from "./api";

export function isLanBuild() {
  const config = Constants.expoConfig;
  return (
    config?.extra?.devLan === true &&
    ((Platform.OS === "android" &&
      config.android?.package === "vn.nexapay.mobile.dev") ||
      (Platform.OS === "ios" &&
        __DEV__ &&
        config.ios?.bundleIdentifier === "vn.nexapay.mobile.dev"))
  );
}

export function checkoutConfig() {
  const devLan = isLanBuild();
  const configured = Constants.expoConfig?.extra?.checkoutOrigin;
  let origin: string | undefined;
  if (typeof configured === "string" && configured) {
    try {
      origin = apiOrigin(configured, devLan);
    } catch {
      // Keep the wallet available if the separately configured checkout origin is invalid.
    }
  }
  return { origin, scheme: devLan ? "nexapay-dev" : "nexapay" };
}
