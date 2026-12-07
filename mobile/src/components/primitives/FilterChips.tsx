import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { hapticLight } from "../../haptics";
import { palette, radii, spacing, typography } from "../../theme/tokens";

export function FilterChips<T extends string>({
  label,
  value,
  options,
  setValue,
  scrollable = false,
}: {
  label: string;
  value: T;
  options: readonly (readonly [T, string])[];
  setValue: (value: T) => void;
  scrollable?: boolean;
}) {
  const chips = options.map(([key, name]) => {
    const selected = value === key;
    return (
      <Pressable
        key={key}
        accessibilityRole="radio"
        accessibilityState={{ checked: selected }}
        onPress={() => {
          hapticLight();
          setValue(key);
        }}
        style={({ pressed }) => [
          styles.chip,
          selected ? styles.chipActive : styles.chipIdle,
          pressed && styles.pressed,
        ]}
      >
        <Text style={[styles.chipText, selected && styles.chipTextActive]}>
          {name}
        </Text>
      </Pressable>
    );
  });

  return (
    <View
      style={styles.group}
      accessibilityRole="radiogroup"
      accessibilityLabel={label}
    >
      <Text style={styles.label}>{label}</Text>
      {scrollable ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.scrollRow}
        >
          {chips}
        </ScrollView>
      ) : (
        <View style={styles.wrapRow}>{chips}</View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  group: {
    gap: spacing.sm,
  },
  label: {
    ...typography.captionBold,
    color: palette.inkSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  scrollRow: {
    flexDirection: "row",
    gap: spacing.sm,
    paddingRight: spacing.lg,
  },
  wrapRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  chip: {
    minHeight: 40,
    paddingHorizontal: spacing.md + 2,
    paddingVertical: spacing.sm,
    borderRadius: radii.pill,
    borderWidth: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  chipIdle: {
    backgroundColor: palette.card,
    borderColor: palette.borderSubtle,
  },
  chipActive: {
    backgroundColor: palette.brandDeep,
    borderColor: palette.brandDeep,
  },
  chipText: {
    ...typography.captionBold,
    fontSize: 13,
    color: palette.inkPrimary,
  },
  chipTextActive: {
    color: palette.onDark,
  },
  pressed: {
    opacity: 0.82,
  },
});
