import {
  PlusJakartaSans_400Regular,
  PlusJakartaSans_500Medium,
  PlusJakartaSans_600SemiBold,
  PlusJakartaSans_700Bold,
  PlusJakartaSans_800ExtraBold,
  useFonts,
} from "@expo-google-fonts/plus-jakarta-sans";
import { Stack } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { CheckoutNavigationProvider } from "../src/checkout-navigation";
import { Banner, BrandHeader, Screen, ToastProvider } from "../src/components";
import { ClientContext, configureClient, useSession } from "../src/runtime";

function Routes() {
  const state = useSession();
  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="index" />
      <Stack.Screen name="pay/[ref]" />
      <Stack.Protected guard={state.kind === "signed-in"}>
        <Stack.Screen name="(personal)" />
      </Stack.Protected>
      <Stack.Protected guard={state.kind === "signed-out"}>
        <Stack.Screen name="sign-in" />
        <Stack.Screen name="sign-up" />
      </Stack.Protected>
    </Stack>
  );
}

export default function RootLayout() {
  useFonts({
    PlusJakartaSans_400Regular,
    PlusJakartaSans_500Medium,
    PlusJakartaSans_600SemiBold,
    PlusJakartaSans_700Bold,
    PlusJakartaSans_800ExtraBold,
  });

  const [configuration] = useState(() => {
    try {
      return { client: configureClient(), error: undefined };
    } catch (error) {
      return {
        client: null,
        error:
          error instanceof Error ? error.message : "Invalid app configuration.",
      };
    }
  });

  useEffect(() => {
    void configuration.client?.restore();
  }, [configuration]);

  return (
    <SafeAreaProvider>
      <ToastProvider>
        <StatusBar style="dark" />
        {configuration.client ? (
          <ClientContext.Provider value={configuration.client}>
            <CheckoutNavigationProvider>
              <Routes />
            </CheckoutNavigationProvider>
          </ClientContext.Provider>
        ) : (
          <Screen>
            <BrandHeader
              title="Connection setup"
              subtitle="Configuration is required before NexPay can connect."
            />
            <Banner tone="error">{configuration.error}</Banner>
          </Screen>
        )}
      </ToastProvider>
    </SafeAreaProvider>
  );
}
