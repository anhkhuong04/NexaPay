import { useEffect, useState } from "react";
import {
  AccessibilityInfo,
  Animated,
  StyleSheet,
  View,
  type DimensionValue,
  type StyleProp,
  type ViewStyle,
} from "react-native";
import { palette, radii, spacing } from "../../theme/tokens";

export function SkeletonBlock({
  width = "100%",
  height = 16,
  radius = radii.sm,
  style,
}: {
  width?: DimensionValue;
  height?: number;
  radius?: number;
  style?: StyleProp<ViewStyle>;
}) {
  const [opacity] = useState(() => new Animated.Value(0.65));

  useEffect(() => {
    let mounted = true;
    let loop: Animated.CompositeAnimation | undefined;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((reduced) => {
        if (!mounted || reduced) return;
        loop = Animated.loop(
          Animated.sequence([
            Animated.timing(opacity, {
              toValue: 1,
              duration: 750,
              useNativeDriver: true,
            }),
            Animated.timing(opacity, {
              toValue: 0.45,
              duration: 750,
              useNativeDriver: true,
            }),
          ]),
        );
        loop.start();
      })
      .catch(() => undefined);
    return () => {
      mounted = false;
      loop?.stop();
    };
  }, [opacity]);

  return (
    <Animated.View
      style={[
        styles.block,
        { width, height, borderRadius: radius, opacity },
        style,
      ]}
    />
  );
}

export function CardSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <View style={styles.card}>
      {Array.from({ length: rows }, (_, index) => (
        <View key={index} style={styles.row}>
          <SkeletonBlock width={40} height={40} radius={radii.pill} />
          <View style={styles.lines}>
            <SkeletonBlock width="62%" height={14} />
            <SkeletonBlock width="38%" height={12} />
          </View>
          <SkeletonBlock width={72} height={15} />
        </View>
      ))}
    </View>
  );
}

export function HeroSkeleton() {
  return (
    <View style={styles.hero}>
      <SkeletonBlock width="42%" height={14} radius={radii.pill} />
      <SkeletonBlock width="66%" height={34} radius={radii.sm} />
      <SkeletonBlock width="54%" height={14} radius={radii.pill} />
    </View>
  );
}

const styles = StyleSheet.create({
  block: {
    backgroundColor: palette.subtle,
  },
  hero: {
    backgroundColor: palette.card,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: palette.borderSubtle,
    padding: spacing.xl,
    gap: spacing.md,
  },
  card: {
    backgroundColor: palette.card,
    borderRadius: radii.lg,
    borderWidth: 1,
    borderColor: palette.borderSubtle,
    padding: spacing.lg,
    gap: spacing.lg,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  lines: {
    flex: 1,
    gap: spacing.xs + 2,
  },
});
