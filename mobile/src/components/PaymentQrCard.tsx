import { Share2 } from "lucide-react-native";
import { create } from "qrcode";
import { useMemo } from "react";
import {
  PixelRatio,
  StyleSheet,
  Text,
  View,
  useWindowDimensions,
} from "react-native";
import { formatVnd } from "../forms";
import { shortenId } from "../formatters";
import {
  elevation,
  palette,
  radii,
  spacing,
  typography,
} from "../theme/tokens";
import { BrandLogo } from "./BrandHeader";
import { Button, CopyButton, Divider } from "./primitives";

export function PaymentQr({ link }: { link: string }) {
  const { width } = useWindowDimensions();
  const matrix = useMemo(
    () => create(link, { errorCorrectionLevel: "M" }).modules,
    [link],
  );
  const quiet = 4;
  const density = PixelRatio.get();
  const pixel = Math.max(
    1,
    Math.floor(
      (Math.min(220, width - 88) * density) / (matrix.size + quiet * 2),
    ),
  );
  const cell = pixel / density;
  const side = matrix.size * cell;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel="Payment QR code"
      style={{
        alignSelf: "center",
        backgroundColor: "#FFFFFF",
        padding: quiet * cell,
        borderRadius: radii.md,
        borderWidth: 1,
        borderColor: palette.borderSubtle,
      }}
    >
      <View
        style={{ width: side, height: side }}
        importantForAccessibility="no-hide-descendants"
      >
        {Array.from({ length: matrix.size }, (_, row) => {
          const runs: { start: number; length: number }[] = [];
          for (let column = 0; column < matrix.size; column++) {
            if (!matrix.get(row, column)) continue;
            const start = column;
            while (column + 1 < matrix.size && matrix.get(row, column + 1))
              column++;
            runs.push({ start, length: column - start + 1 });
          }
          return runs.map(({ start, length }) => (
            <View
              key={`${row}-${start}`}
              style={{
                position: "absolute",
                left: start * cell,
                top: row * cell,
                width: length * cell,
                height: cell,
                backgroundColor: "#000000",
              }}
            />
          ));
        })}
      </View>
    </View>
  );
}

export function PaymentQrCard({
  link,
  merchantName,
  amount,
  description,
  onShare,
}: {
  link: string;
  merchantName: string;
  amount: string;
  description: string;
  onShare: () => void;
}) {
  return (
    <View style={[styles.card, elevation.card]}>
      <View style={styles.header}>
        <BrandLogo size="sm" />
        <Text numberOfLines={1} style={styles.merchant}>
          {merchantName}
        </Text>
      </View>

      <PaymentQr link={link} />

      <View style={styles.meta}>
        <Text style={styles.amount}>{formatVnd(amount)}</Text>
        <Text style={styles.description}>{description}</Text>
      </View>

      <Divider />

      <View style={styles.linkBar}>
        <Text selectable numberOfLines={1} style={styles.linkPreview}>
          {shortenId(link, 24, 10)}
        </Text>
        <CopyButton
          value={link}
          label="Copy link"
          toastMessage="Checkout link copied"
          accessibilityLabel="Copy payment link"
        />
      </View>

      <Button
        label="Share payment link"
        icon={<Share2 size={18} color={palette.onDark} />}
        onPress={onShare}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    backgroundColor: palette.card,
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: palette.borderSubtle,
    padding: spacing.xl,
    gap: spacing.lg,
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.md,
  },
  merchant: {
    ...typography.label,
    color: palette.inkPrimary,
    flex: 1,
    textAlign: "right",
  },
  meta: {
    alignItems: "center",
    gap: 4,
  },
  amount: {
    ...typography.amountMedium,
    color: palette.brandDeep,
  },
  description: {
    ...typography.body,
    fontSize: 14,
    color: palette.inkSecondary,
    textAlign: "center",
  },
  linkBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    backgroundColor: palette.subtle,
    paddingLeft: spacing.md,
    paddingRight: spacing.xs + 2,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.md,
  },
  linkPreview: {
    ...typography.caption,
    color: palette.inkSecondary,
    flex: 1,
  },
});
