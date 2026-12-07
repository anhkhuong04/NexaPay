import type { PropsWithChildren, ReactNode } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
  type Edge,
} from "react-native-safe-area-context";
import { palette, spacing } from "../../theme/tokens";

export function Screen({
  children,
  stack = false,
  tab = false,
  footer,
  refreshing,
  onRefresh,
  contentStyle,
  edges,
}: PropsWithChildren<{
  stack?: boolean;
  tab?: boolean;
  footer?: ReactNode;
  refreshing?: boolean;
  onRefresh?: () => void;
  contentStyle?: StyleProp<ViewStyle>;
  edges?: readonly Edge[];
}>) {
  const insets = useSafeAreaInsets();
  const resolvedEdges: readonly Edge[] =
    edges ??
    (stack
      ? ["left", "right", "bottom"]
      : tab
        ? ["top", "left", "right"]
        : ["top", "left", "right", "bottom"]);

  const scrollPaddingBottom = footer
    ? spacing.xl
    : tab
      ? spacing.xxl
      : spacing.xxxl;

  return (
    <SafeAreaView style={styles.safe} edges={resolvedEdges}>
      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === "ios" ? "padding" : undefined}
      >
        <ScrollView
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
          contentContainerStyle={[
            styles.scroll,
            { paddingBottom: scrollPaddingBottom },
          ]}
          refreshControl={
            onRefresh ? (
              <RefreshControl
                refreshing={!!refreshing}
                onRefresh={onRefresh}
                tintColor={palette.brandDeep}
                colors={[palette.brandDeep, palette.brandMintDark]}
              />
            ) : undefined
          }
        >
          <View style={[styles.page, contentStyle]}>{children}</View>
        </ScrollView>
        {footer && (
          <View
            style={[
              styles.footer,
              !resolvedEdges.includes("bottom") && {
                paddingBottom: Math.max(insets.bottom, spacing.lg),
              },
            ]}
          >
            <View style={styles.footerInner}>{footer}</View>
          </View>
        )}
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safe: {
    flex: 1,
    backgroundColor: palette.canvas,
  },
  flex: {
    flex: 1,
  },
  scroll: {
    flexGrow: 1,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.lg,
  },
  page: {
    width: "100%",
    maxWidth: 500,
    alignSelf: "center",
    gap: spacing.lg,
  },
  footer: {
    backgroundColor: palette.card,
    borderTopWidth: 1,
    borderTopColor: palette.borderSubtle,
    paddingHorizontal: spacing.lg,
    paddingTop: spacing.md,
    paddingBottom: spacing.md,
  },
  footerInner: {
    width: "100%",
    maxWidth: 500,
    alignSelf: "center",
    gap: spacing.sm,
  },
});
