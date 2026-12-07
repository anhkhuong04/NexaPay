import { useState } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { formatVnd } from "../forms";
import { isValidVndDigits } from "../formatters";
import { hapticLight } from "../haptics";
import { palette, radii, spacing, typography } from "../theme/tokens";

const DEFAULT_PRESETS = ["20000", "50000", "100000", "200000"] as const;

export function AmountInput({
  label,
  value,
  onChangeText,
  error,
  helper,
  maxLength = 12,
  minAmount,
  maxAmount,
  presets = DEFAULT_PRESETS,
  extraAction,
}: {
  label: string;
  value: string;
  onChangeText: (value: string) => void;
  error?: string;
  helper?: string;
  maxLength?: number;
  minAmount?: string;
  maxAmount?: string;
  presets?: readonly string[];
  extraAction?: { label: string; onPress: () => void };
}) {
  const [focused, setFocused] = useState(false);
  const validPreview = isValidVndDigits(value.trim());

  const availablePresets = presets.filter((preset) => {
    try {
      const n = BigInt(preset);
      if (minAmount && n < BigInt(minAmount)) return false;
      if (maxAmount && n > BigInt(maxAmount)) return false;
      return true;
    } catch {
      return false;
    }
  });

  return (
    <View style={styles.wrapper}>
      <View style={styles.headerRow}>
        <Text style={styles.label}>{label}</Text>
        {extraAction && (
          <Pressable
            accessibilityRole="button"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            onPress={() => {
              hapticLight();
              extraAction.onPress();
            }}
            style={({ pressed }) => [
              styles.extraBtn,
              pressed && styles.pressed,
            ]}
          >
            <Text style={styles.extraText}>{extraAction.label}</Text>
          </Pressable>
        )}
      </View>

      <View
        style={[
          styles.inputBox,
          focused && styles.inputFocused,
          !!error && styles.inputError,
        ]}
      >
        <TextInput
          value={value}
          onChangeText={onChangeText}
          keyboardType="number-pad"
          maxLength={maxLength}
          placeholder="0"
          placeholderTextColor={palette.inkTertiary}
          accessibilityLabel={label}
          accessibilityHint={error ?? helper}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          style={styles.input}
        />
        <View style={styles.currencyTag}>
          <Text style={styles.currencyText}>VND</Text>
        </View>
      </View>

      <View style={styles.metaRow}>
        {validPreview ? (
          <Text style={styles.preview}>= {formatVnd(value.trim())}</Text>
        ) : (
          <Text style={styles.helper}>{helper ?? "Whole VND digits only"}</Text>
        )}
      </View>

      {!!error && (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      )}

      {availablePresets.length > 0 && (
        <View style={styles.presets}>
          {availablePresets.map((preset) => {
            const active = value.trim() === preset;
            return (
              <Pressable
                key={preset}
                accessibilityRole="button"
                accessibilityLabel={`Set amount ${formatVnd(preset)}`}
                onPress={() => {
                  hapticLight();
                  onChangeText(preset);
                }}
                style={({ pressed }) => [
                  styles.presetChip,
                  active && styles.presetChipActive,
                  pressed && styles.pressed,
                ]}
              >
                <Text
                  style={[styles.presetText, active && styles.presetTextActive]}
                >
                  {formatVnd(preset)}
                </Text>
              </Pressable>
            );
          })}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    gap: spacing.sm,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
  },
  label: {
    ...typography.label,
    color: palette.inkPrimary,
  },
  extraBtn: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: radii.pill,
    backgroundColor: palette.brandSoft,
  },
  extraText: {
    ...typography.captionBold,
    color: palette.brandMid,
  },
  inputBox: {
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: palette.card,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    borderRadius: radii.lg,
    paddingHorizontal: spacing.lg,
    minHeight: 68,
    gap: spacing.sm,
  },
  inputFocused: {
    borderColor: palette.borderFocus,
    borderWidth: 1.75,
  },
  inputError: {
    borderColor: palette.dangerFg,
    borderWidth: 1.5,
  },
  input: {
    flex: 1,
    fontFamily: typography.amountMedium.fontFamily,
    fontSize: 28,
    color: palette.brandDeep,
    fontVariant: ["tabular-nums"],
    paddingVertical: spacing.sm,
  },
  currencyTag: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: radii.sm,
    backgroundColor: palette.subtle,
  },
  currencyText: {
    ...typography.captionBold,
    color: palette.inkSecondary,
  },
  metaRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  preview: {
    ...typography.label,
    fontSize: 13,
    color: palette.brandMintDark,
    fontVariant: ["tabular-nums"],
  },
  helper: {
    ...typography.caption,
    color: palette.inkSecondary,
  },
  error: {
    ...typography.captionBold,
    color: palette.dangerFg,
  },
  presets: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
    marginTop: 2,
  },
  presetChip: {
    minHeight: 38,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: radii.pill,
    backgroundColor: palette.card,
    borderWidth: 1,
    borderColor: palette.borderSubtle,
    justifyContent: "center",
  },
  presetChipActive: {
    backgroundColor: palette.brandSoft,
    borderColor: palette.brandMid,
  },
  presetText: {
    ...typography.captionBold,
    color: palette.inkPrimary,
    fontVariant: ["tabular-nums"],
  },
  presetTextActive: {
    color: palette.brandDeep,
  },
  pressed: {
    opacity: 0.78,
  },
});
