import { Stack } from "expo-router";
import { ActivityIndicator, StyleSheet, Text, View } from "react-native";
import {
  BusinessContext,
  noMerchant,
  PersonalSwitch,
  useMerchant,
} from "../../../src/business";
import { Banner, BrandHeader, Button, Screen } from "../../../src/components";
import { describe } from "../../../src/personal";
import {
  fontFamilies,
  palette,
  spacing,
  typography,
} from "../../../src/theme/tokens";

export default function BusinessLayout() {
  const merchant = useMerchant();

  if (merchant.isPending) {
    return (
      <Screen>
        <BrandHeader title="Business workspace" />
        <View style={styles.busyRow} accessibilityLiveRegion="polite">
          <ActivityIndicator color={palette.brandDeep} />
          <Text style={styles.busyText}>Checking business access…</Text>
        </View>
        <PersonalSwitch />
      </Screen>
    );
  }

  if (merchant.isError) {
    const missing = noMerchant(merchant.error);
    return (
      <Screen>
        <BrandHeader title="Business workspace" />
        <Banner tone="error">
          {missing
            ? "An owner account is required to open Business."
            : describe(merchant.error)}
        </Banner>
        {!missing && (
          <Button label="Try again" onPress={() => void merchant.refetch()} />
        )}
        <PersonalSwitch />
      </Screen>
    );
  }

  return (
    <BusinessContext.Provider value={merchant.data}>
      <Stack
        screenOptions={{
          headerTitle: "",
          headerStyle: { backgroundColor: palette.canvas },
          headerTintColor: palette.brandDeep,
          headerTitleStyle: {
            fontFamily: fontFamilies.bold,
            fontSize: 17,
          },
          headerShadowVisible: false,
          contentStyle: { backgroundColor: palette.canvas },
        }}
      >
        <Stack.Screen name="business/index" options={{ headerShown: false }} />
      </Stack>
    </BusinessContext.Provider>
  );
}

const styles = StyleSheet.create({
  busyRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingVertical: spacing.md,
  },
  busyText: {
    ...typography.body,
    color: palette.inkSecondary,
  },
});
