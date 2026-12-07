import type { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { palette, radii, spacing, typography } from "../../theme/tokens";
import { Button } from "./Button";

export function EmptyState({
  icon,
  title,
  description,
  actionLabel,
  onAction,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  return (
    <View style={styles.container}>
      <View style={styles.iconCircle}>{icon}</View>
      <Text style={styles.title}>{title}</Text>
      <Text style={styles.description}>{description}</Text>
      {actionLabel && onAction && (
        <Button
          size="sm"
          variant="secondary"
          label={actionLabel}
          onPress={onAction}
          style={styles.button}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: spacing.xxxl,
    paddingHorizontal: spacing.lg,
    alignItems: "center",
    gap: spacing.sm,
  },
  iconCircle: {
    width: 56,
    height: 56,
    borderRadius: radii.pill,
    backgroundColor: palette.brandSoft,
    alignItems: "center",
    justifyContent: "center",
    marginBottom: spacing.xs,
  },
  title: {
    ...typography.sectionTitle,
    color: palette.inkPrimary,
    textAlign: "center",
  },
  description: {
    ...typography.body,
    fontSize: 14,
    lineHeight: 20,
    color: palette.inkSecondary,
    textAlign: "center",
    maxWidth: 300,
  },
  button: {
    marginTop: spacing.sm,
    minWidth: 160,
  },
});
