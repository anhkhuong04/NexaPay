import type { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { hapticLight } from "../haptics";
import {
  elevation,
  palette,
  radii,
  spacing,
  typography,
} from "../theme/tokens";

export type QuickActionItem = {
  id: string;
  label: string;
  icon: ReactNode;
  onPress: () => void;
  disabled?: boolean;
  highlight?: boolean;
};

export function QuickActionRow({
  items,
}: {
  items: readonly QuickActionItem[];
}) {
  return (
    <View style={styles.row}>
      {items.map((item) => (
        <Pressable
          key={item.id}
          accessibilityRole="button"
          accessibilityLabel={item.label}
          accessibilityState={{ disabled: !!item.disabled }}
          disabled={item.disabled}
          onPress={() => {
            hapticLight();
            item.onPress();
          }}
          style={({ pressed }) => [
            styles.item,
            pressed && !item.disabled && styles.pressed,
            item.disabled && styles.disabled,
          ]}
        >
          <View
            style={[
              styles.iconBox,
              item.highlight ? styles.iconBoxHighlight : styles.iconBoxDefault,
              elevation.card,
            ]}
          >
            {item.icon}
          </View>
          <Text numberOfLines={2} style={styles.label}>
            {item.label}
          </Text>
        </Pressable>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: "row",
    alignItems: "flex-start",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  item: {
    flex: 1,
    alignItems: "center",
    gap: spacing.sm,
    minHeight: 76,
  },
  iconBox: {
    width: 56,
    height: 56,
    borderRadius: radii.lg,
    alignItems: "center",
    justifyContent: "center",
    borderWidth: 1,
  },
  iconBoxDefault: {
    backgroundColor: palette.card,
    borderColor: palette.borderSubtle,
  },
  iconBoxHighlight: {
    backgroundColor: palette.brandDeep,
    borderColor: palette.brandDeep,
  },
  label: {
    ...typography.captionBold,
    fontSize: 12,
    lineHeight: 16,
    color: palette.inkPrimary,
    textAlign: "center",
  },
  pressed: {
    opacity: 0.78,
    transform: [{ scale: 0.96 }],
  },
  disabled: {
    opacity: 0.42,
  },
});
