import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { useEffect, useRef, useState } from "react";
import { AppState } from "react-native";
import { secureOptions } from "./secure-storage";

const key = "nexapay.device-lock";

export function useDeviceLock() {
  const [ready, setReady] = useState(false);
  const [supported, setSupported] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [locked, setLocked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string>();
  const prompt = useRef(false);

  useEffect(() => {
    let active = true;
    SecureStore.getItemAsync(key, secureOptions).then(
      (saved) => {
        if (!active) return;
        setLocked(saved === "enabled");
        setEnabled(saved === "enabled");
        setReady(true);
      },
      () => {
        if (!active) return;
        setLocked(true);
        setMessage(
          "Could not read the app lock setting. Sign out to protect your wallet.",
        );
        setReady(true);
      },
    );
    Promise.all([
      LocalAuthentication.hasHardwareAsync(),
      LocalAuthentication.isEnrolledAsync(),
    ]).then(
      ([hardware, enrolled]) => {
        if (active) setSupported(hardware && enrolled);
      },
      () => undefined,
    );
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background" && !prompt.current) setLocked(true);
    });
    return () => subscription.remove();
  }, [enabled]);

  async function change(action: "unlock" | "enable" | "disable") {
    if (prompt.current) return;
    prompt.current = true;
    setBusy(true);
    setMessage(undefined);
    try {
      const result = await LocalAuthentication.authenticateAsync({
        promptMessage: "Unlock NexPay",
        fallbackLabel: "Use device passcode",
        biometricsSecurityLevel: "strong",
      });
      if (!result.success) {
        setMessage("Device authentication was not completed.");
        return;
      }
      if (action === "enable") {
        await SecureStore.setItemAsync(key, "enabled", secureOptions);
        setEnabled(true);
      } else if (action === "disable") {
        await SecureStore.deleteItemAsync(key, secureOptions);
        setEnabled(false);
      }
      setLocked(AppState.currentState === "background" && action !== "disable");
    } catch {
      setMessage(
        "Could not complete device authentication. Try again or sign out.",
      );
    } finally {
      prompt.current = false;
      setBusy(false);
    }
  }

  return { ready, supported, enabled, locked, busy, message, change };
}
