import * as Clipboard from "expo-clipboard";
import { Check, Copy } from "lucide-react-native";
import { useEffect, useRef, useState } from "react";
import { Pressable, StyleSheet, Text } from "react-native";
import { hapticLight } from "../../haptics";
import { palette, radii, spacing, typography } from "../../theme/tokens";
import { useToast } from "./Toast";

export function CopyButton({
  value,
  label = "Copy",
  toastMessage = "Copied to clipboard",
  accessibilityLabel,
  onDark = false,
  compact = false,
}: {
  value: string;
  label?: string;
  toastMessage?: string;
  accessibilityLabel?: string;
  onDark?: boolean;
  compact?: boolean;
}) {
  const toast = useToast();
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  async function handleCopy() {
    hapticLight();
    try {
      await Clipboard.setStringAsync(value);
      setCopied(true);
      toast.show(toastMessage, "success");
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.show("Could not copy to clipboard", "error");
    }
  }

  const fg = onDark ? palette.brandMint : palette.brandMid;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? `${label} ${value}`}
      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
      onPress={() => void handleCopy()}
      style={({ pressed }) => [
        styles.button,
        onDark ? styles.onDark : styles.onLight,
        compact && styles.compact,
        pressed && styles.pressed,
      ]}
    >
      {copied ? (
        <Check size={14} color={fg} strokeWidth={2.4} />
      ) : (
        <Copy size={14} color={fg} strokeWidth={2.2} />
      )}
      {!compact && (
        <Text style={[styles.text, { color: fg }]}>
          {copied ? "Copied" : label}
        </Text>
      )}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  button: {
    flexDirection: "row",
    alignItems: "center",
    gap: 5,
    paddingHorizontal: spacing.sm + 2,
    paddingVertical: 5,
    borderRadius: radii.pill,
  },
  compact: {
    paddingHorizontal: 7,
    paddingVertical: 6,
  },
  onLight: {
    backgroundColor: palette.brandSoft,
  },
  onDark: {
    backgroundColor: palette.onDarkSubtle,
  },
  text: {
    ...typography.captionBold,
    fontSize: 12,
  },
  pressed: {
    opacity: 0.75,
  },
});
