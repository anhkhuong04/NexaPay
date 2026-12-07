import { Redirect } from "expo-router";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { useCheckoutNavigation } from "../src/checkout-navigation";
import {
  Banner,
  BrandHeader,
  BrandLogo,
  Button,
  Screen,
} from "../src/components";
import { useClient, useSession } from "../src/runtime";
import { palette, spacing, typography } from "../src/theme/tokens";

export default function Index() {
  const client = useClient();
  const state = useSession();
  const { pendingRef } = useCheckoutNavigation();

  if (state.kind === "signed-in") {
    return pendingRef ? (
      <Redirect
        href={{ pathname: "/checkout/[ref]", params: { ref: pendingRef } }}
      />
    ) : (
      <Redirect href="/wallet" />
    );
  }

  if (state.kind === "signed-out") return <Redirect href="/sign-in" />;

  if (state.kind === "loading") {
    return (
      <Screen contentStyle={styles.centered}>
        <View style={styles.splash}>
          <BrandLogo variant="icon" size="lg" />
          <BrandLogo size="md" />
          <View style={styles.loadingRow} accessibilityLiveRegion="polite">
            <ActivityIndicator size="small" color={palette.brandDeep} />
            <Text style={styles.loadingText}>Checking your session…</Text>
          </View>
        </View>
      </Screen>
    );
  }

  return (
    <Screen>
      <BrandHeader
        title="Session unavailable"
        subtitle="Could not verify your saved session with NexPay."
      />
      <Banner tone="error">{state.message}</Banner>
      <Button label="Try again" onPress={() => void client.restore()} />
      <Button
        variant="secondary"
        label="Clear session"
        onPress={() => void client.signOut()}
      />
    </Screen>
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
    paddingVertical: spacing.xxxl,
  },
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    marginTop: spacing.xs,
  },
  loadingText: {
    ...typography.body,
    color: palette.inkSecondary,
  },
});
