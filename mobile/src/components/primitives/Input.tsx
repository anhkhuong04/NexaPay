import * as Clipboard from "expo-clipboard";
import { ClipboardPaste, Eye, EyeOff } from "lucide-react-native";
import { useState, type ComponentProps, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { hapticLight } from "../../haptics";
import { palette, radii, spacing, typography } from "../../theme/tokens";

export function Input({
  label,
  error,
  helper,
  icon,
  secureToggle = false,
  allowPaste = false,
  onPasteText,
  rightSlot,
  secureTextEntry,
  onFocus,
  onBlur,
  style,
  ...props
}: ComponentProps<typeof TextInput> & {
  label: string;
  error?: string;
  helper?: string;
  icon?: ReactNode;
  secureToggle?: boolean;
  allowPaste?: boolean;
  onPasteText?: (text: string) => void;
  rightSlot?: ReactNode;
}) {
  const [focused, setFocused] = useState(false);
  const [revealed, setRevealed] = useState(false);

  async function paste() {
    hapticLight();
    try {
      const value = await Clipboard.getStringAsync();
      if (value) {
        onPasteText?.(value);
        props.onChangeText?.(value);
      }
    } catch {
      // Clipboard read unavailable or denied.
    }
  }

  return (
    <View style={styles.field}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>{label}</Text>
      </View>
      <View
        style={[
          styles.control,
          focused && styles.controlFocused,
          !!error && styles.controlError,
          props.editable === false && styles.controlDisabled,
        ]}
      >
        {icon && <View style={styles.leftIcon}>{icon}</View>}
        <TextInput
          {...props}
          secureTextEntry={secureToggle ? !revealed : secureTextEntry}
          accessibilityLabel={label}
          accessibilityHint={error ?? helper}
          placeholderTextColor={palette.inkTertiary}
          onFocus={(event) => {
            setFocused(true);
            onFocus?.(event);
          }}
          onBlur={(event) => {
            setFocused(false);
            onBlur?.(event);
          }}
          style={[styles.input, style]}
        />
        {secureToggle && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={revealed ? "Hide password" : "Show password"}
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            onPress={() => {
              hapticLight();
              setRevealed((value) => !value);
            }}
            style={styles.iconBtn}
          >
            {revealed ? (
              <EyeOff size={18} color={palette.inkSecondary} />
            ) : (
              <Eye size={18} color={palette.inkSecondary} />
            )}
          </Pressable>
        )}
        {allowPaste && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Paste ${label}`}
            hitSlop={{ top: 8, bottom: 8, left: 6, right: 6 }}
            onPress={() => void paste()}
            style={({ pressed }) => [
              styles.pasteBtn,
              pressed && styles.pressed,
            ]}
          >
            <ClipboardPaste size={14} color={palette.brandMid} />
            <Text style={styles.pasteText}>Paste</Text>
          </Pressable>
        )}
        {rightSlot}
      </View>
      {!!error ? (
        <Text accessibilityLiveRegion="polite" style={styles.error}>
          {error}
        </Text>
      ) : (
        !!helper && <Text style={styles.helper}>{helper}</Text>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  field: {
    gap: 6,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  label: {
    ...typography.label,
    color: palette.inkPrimary,
  },
  control: {
    minHeight: 52,
    flexDirection: "row",
    alignItems: "center",
    backgroundColor: palette.card,
    borderWidth: 1,
    borderColor: palette.borderStrong,
    borderRadius: radii.md,
    paddingHorizontal: spacing.md,
    gap: spacing.sm,
  },
  controlFocused: {
    borderColor: palette.borderFocus,
    borderWidth: 1.75,
  },
  controlError: {
    borderColor: palette.dangerFg,
    borderWidth: 1.5,
  },
  controlDisabled: {
    backgroundColor: palette.subtle,
  },
  leftIcon: {
    alignItems: "center",
    justifyContent: "center",
  },
  input: {
    flex: 1,
    minHeight: 48,
    paddingVertical: spacing.sm + 2,
    color: palette.inkPrimary,
    fontFamily: typography.body.fontFamily,
    fontSize: 16,
  },
  iconBtn: {
    minWidth: 36,
    minHeight: 36,
    alignItems: "center",
    justifyContent: "center",
  },
  pasteBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.sm,
    backgroundColor: palette.brandSoft,
  },
  pasteText: {
    ...typography.captionBold,
    color: palette.brandMid,
  },
  pressed: {
    opacity: 0.75,
  },
  helper: {
    ...typography.caption,
    color: palette.inkSecondary,
    lineHeight: 18,
  },
  error: {
    ...typography.captionBold,
    color: palette.dangerFg,
    lineHeight: 18,
  },
});
