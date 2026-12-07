import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { randomUUID } from "expo-crypto";
import { Stack } from "expo-router";
import { Lock } from "lucide-react-native";
import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import {
  Banner,
  BrandHeader,
  BrandLogo,
  Button,
  Screen,
} from "../../src/components";
import { useDeviceLock } from "../../src/device-lock";
import { MoneyActions } from "../../src/money-actions";
import type { Scope } from "../../src/money-contract";
import { PersonalContext } from "../../src/personal";
import { useClient, useSession } from "../../src/runtime";
import {
  fontFamilies,
  palette,
  radii,
  spacing,
  typography,
} from "../../src/theme/tokens";

function PersonalSession({ scope }: { scope: Scope }) {
  const client = useClient();
  const lock = useDeviceLock();
  const [queries] = useState(
    () => new QueryClient({ defaultOptions: { queries: { retry: false } } }),
  );
  const [money] = useState(() => {
    if (!client.journal)
      throw new Error("Secure command storage is unavailable.");
    return new MoneyActions(client, client.journal, scope, randomUUID);
  });
  useEffect(() => () => queries.clear(), [queries]);

  if (!lock.ready) {
    return (
      <Screen contentStyle={styles.centered}>
        <View style={styles.splash}>
          <BrandLogo variant="icon" size="lg" />
          <View style={styles.busyRow} accessibilityLiveRegion="polite">
            <ActivityIndicator size="small" color={palette.brandDeep} />
            <Text style={styles.busyText}>Opening your wallet…</Text>
          </View>
        </View>
      </Screen>
    );
  }

  if (lock.locked) {
    return (
      <Screen
        footer={
          <>
            <Button
              label="Unlock wallet"
              pending={lock.busy}
              onPress={() => void lock.change("unlock")}
            />
            <Button
              variant="ghost"
              label="Sign out"
              disabled={lock.busy}
              onPress={() => void client.signOut()}
            />
          </>
        }
      >
        <BrandHeader />
        <View style={styles.lockCenter}>
          <View style={styles.lockCircle}>
            <Lock size={30} color={palette.brandDeep} strokeWidth={2.1} />
          </View>
          <Text accessibilityRole="header" style={styles.lockTitle}>
            NexPay is locked
          </Text>
          <Text style={styles.lockSubtitle}>
            Verify your identity on this device to view balances and make
            payments.
          </Text>
          {!!lock.message && <Banner tone="warning">{lock.message}</Banner>}
        </View>
      </Screen>
    );
  }

  return (
    <PersonalContext.Provider value={{ money, lock }}>
      <QueryClientProvider client={queries}>
        <Stack
          screenOptions={{
            headerStyle: { backgroundColor: palette.canvas },
            headerTintColor: palette.brandDeep,
            headerTitleStyle: {
              fontFamily: fontFamilies.bold,
              fontSize: 17,
              color: palette.inkPrimary,
            },
            headerShadowVisible: false,
            contentStyle: { backgroundColor: palette.canvas },
          }}
        >
          <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
          <Stack.Screen name="(business)" options={{ headerShown: false }} />
          <Stack.Screen name="fund" options={{ title: "Add funds" }} />
          <Stack.Screen name="bank" options={{ title: "Bank transfer" }} />
          <Stack.Screen
            name="bank-submit"
            options={{ title: "Bank transfer" }}
          />
          <Stack.Screen
            name="bank-operation"
            options={{ title: "Bank operation" }}
          />
          <Stack.Screen name="send" options={{ title: "Send money" }} />
          <Stack.Screen name="scan" options={{ headerShown: false }} />
          <Stack.Screen
            name="checkout/[ref]"
            options={{ title: "Payment checkout" }}
          />
          <Stack.Screen name="saved" options={{ title: "Saved Commands" }} />
          <Stack.Screen
            name="transaction"
            options={{ title: "Transaction details" }}
          />
        </Stack>
      </QueryClientProvider>
    </PersonalContext.Provider>
  );
}

export default function PersonalLayout() {
  const state = useSession();
  if (state.kind !== "signed-in") return null;
  return (
    <PersonalSession
      key={state.generation}
      scope={{ actorId: state.session.userId, generation: state.generation }}
    />
  );
}

const styles = StyleSheet.create({
  centered: {
    flex: 1,
    justifyContent: "center",
  },
  splash: {
    alignItems: "center",
    gap: spacing.lg,
  },
  busyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  busyText: {
    ...typography.body,
    color: palette.inkSecondary,
  },
  lockCenter: {
    alignItems: "center",
    paddingTop: spacing.xxxl,
    gap: spacing.md,
  },
  lockCircle: {
    width: 72,
    height: 72,
    borderRadius: radii.pill,
    backgroundColor: palette.brandSoft,
    borderWidth: 1,
    borderColor: palette.borderSubtle,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.xs,
  },
  lockTitle: {
    ...typography.screenTitle,
    color: palette.inkPrimary,
    textAlign: "center",
  },
  lockSubtitle: {
    ...typography.body,
    color: palette.inkSecondary,
    textAlign: "center",
    maxWidth: 300,
  },
});
