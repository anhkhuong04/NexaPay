import { Redirect, router, useLocalSearchParams } from "expo-router";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import { checkoutRef } from "../../src/checkout-link";
import { Banner, BrandHeader, Button, Screen } from "../../src/components";
import { useClient, useSession } from "../../src/runtime";
import { palette, spacing, typography } from "../../src/theme/tokens";

export default function PaymentLink() {
  const { ref } = useLocalSearchParams<{ ref: string }>();
  const client = useClient();
  const state = useSession();
  const valid = checkoutRef(ref);
  if (valid && state.kind === "signed-in") {
    return (
      <Redirect
        href={{ pathname: "/checkout/[ref]", params: { ref: valid } }}
      />
    );
  }

  return (
    <Screen>
      <BrandHeader
        title="Payment link"
        subtitle="Open merchant checkout securely in your NexPay wallet."
      />
      {!valid ? (
        <>
          <Banner tone="error">This payment reference is invalid.</Banner>
          <Button label="Back to wallet" onPress={() => router.replace("/")} />
        </>
      ) : state.kind === "loading" ? (
        <View style={styles.loadingRow} accessibilityLiveRegion="polite">
          <ActivityIndicator color={palette.brandDeep} />
          <Text style={styles.loadingText}>Checking your session…</Text>
        </View>
      ) : state.kind === "unavailable" ? (
        <>
          <Banner tone="error">{state.message}</Banner>
          <Button label="Try again" onPress={() => void client.restore()} />
        </>
      ) : (
        <>
          <Banner tone="info">
            Sign in to your NexPay account to review merchant details and pay.
          </Banner>
          <Button
            label="Sign in to pay"
            onPress={() =>
              router.push({ pathname: "/sign-in", params: { checkout: valid } })
            }
          />
        </>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  loadingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.lg,
  },
  loadingText: {
    ...typography.body,
    color: palette.inkSecondary,
  },
});
