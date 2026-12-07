import { useQuery } from "@tanstack/react-query";
import { router } from "expo-router";
import { Clock, FileText } from "lucide-react-native";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { BusinessHeading, useBusiness } from "../../../../src/business";
import { businessText } from "../../../../src/business-contract";
import {
  AmountInput,
  Banner,
  Button,
  Card,
  CardSkeleton,
  Divider,
  Input,
  KeyValueRow,
  Screen,
} from "../../../../src/components";
import { formatVnd } from "../../../../src/forms";
import {
  hapticLight,
  hapticSuccess,
  hapticWarning,
} from "../../../../src/haptics";
import type { BusinessIntent } from "../../../../src/money-contract";
import {
  describe,
  usePersonal,
  useRefreshMoney,
} from "../../../../src/personal";
import { useClient } from "../../../../src/runtime";
import {
  palette,
  radii,
  spacing,
  typography,
} from "../../../../src/theme/tokens";

type Draft = Extract<
  BusinessIntent,
  { operationType: "PAYMENT_REQUEST" }
>["body"];

const EXPIRY_PRESETS = [
  { label: "15m", minutes: 15 },
  { label: "30m", minutes: 30 },
  { label: "1h", minutes: 60 },
  { label: "2h", minutes: 120 },
  { label: "24h", minutes: 1440 },
] as const;

export default function CreatePaymentRequest() {
  const client = useClient();
  const { money } = usePersonal();
  const merchant = useBusiness();
  const refresh = useRefreshMoney();
  const capabilities = useQuery({
    queryKey: ["business", "capabilities"],
    queryFn: client.readBusinessCaps,
  });
  const caps = capabilities.data;
  const [amount, setAmount] = useState("");
  const [description, setDescription] = useState("");
  const [expiry, setExpiry] = useState<string>();
  const [draft, setDraft] = useState<Draft>();
  const [pending, setPending] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const [error, setError] = useState<string>();
  const expiryValue = expiry ?? caps?.defaultExpiryMinutes.toString() ?? "";

  function review() {
    if (!caps) return;
    const clean = businessText(description, caps.descriptionMaxLength);
    const minutes = Number(expiryValue);
    if (
      !/^[1-9]\d{0,8}$/.test(amount) ||
      BigInt(amount) < BigInt(caps.minAmount) ||
      BigInt(amount) > BigInt(caps.maxAmount)
    ) {
      setError(
        `Enter an amount from ${formatVnd(caps.minAmount)} to ${formatVnd(caps.maxAmount)}.`,
      );
      return;
    }
    if (!clean) {
      setError(
        `Enter a description of up to ${caps.descriptionMaxLength} characters.`,
      );
      return;
    }
    if (
      !/^\d+$/.test(expiryValue) ||
      minutes < caps.minExpiryMinutes ||
      minutes > caps.maxExpiryMinutes
    ) {
      setError(
        `Enter an expiry from ${caps.minExpiryMinutes} to ${caps.maxExpiryMinutes} minutes.`,
      );
      return;
    }
    setError(undefined);
    setDraft({
      amount,
      currency: "VND",
      description: clean,
      expiryMinutes: minutes,
    });
  }

  async function confirm() {
    if (!draft || !caps || pending) return;
    setPending(true);
    setError(undefined);
    try {
      const result = await money.confirm(caps.environmentEpoch, {
        operationType: "PAYMENT_REQUEST",
        merchantId: merchant.id,
        body: draft,
      });
      refresh();
      if (result.kind === "request") {
        hapticSuccess();
        router.replace({
          pathname: "/business/requests/[id]",
          params: { id: result.request.id },
        });
      } else if (result.kind === "unknown") {
        hapticWarning();
        setUnknown(true);
      }
    } catch (problem) {
      hapticWarning();
      setError(describe(problem));
    } finally {
      setPending(false);
    }
  }

  if (unknown) {
    return (
      <Screen
        stack
        footer={
          <Button
            label="Open Saved Commands"
            onPress={() => router.replace("/business/saved")}
          />
        }
      >
        <BusinessHeading title="Result not confirmed" />
        <View style={styles.outcomeHead}>
          <View style={styles.outcomeIcon}>
            <Clock size={30} color={palette.warningFg} />
          </View>
        </View>
        <Banner tone="warning">
          Check the original payment request in Saved Commands before creating a
          new one.
        </Banner>
      </Screen>
    );
  }

  if (draft) {
    return (
      <Screen
        stack
        footer={
          <>
            {!!error && <Banner tone="error">{error}</Banner>}
            <Button
              label="Create request and QR"
              pending={pending}
              onPress={() => void confirm()}
            />
            <Button
              variant="secondary"
              label="Edit details"
              disabled={pending}
              onPress={() => {
                setError(undefined);
                setDraft(undefined);
              }}
            />
          </>
        }
      >
        <BusinessHeading title="Review payment request" />
        <Card>
          <Text style={styles.reviewAmount}>{formatVnd(draft.amount)}</Text>
          <Divider />
          <View style={styles.kvGroup}>
            <KeyValueRow label="Merchant" value={merchant.displayName} />
            <KeyValueRow label="Description" value={draft.description} />
            <KeyValueRow
              label="Expires in"
              value={`${draft.expiryMinutes} minutes`}
            />
          </View>
        </Card>
      </Screen>
    );
  }

  const expiryOptions = caps
    ? EXPIRY_PRESETS.filter(
        (item) =>
          item.minutes >= caps.minExpiryMinutes &&
          item.minutes <= caps.maxExpiryMinutes,
      )
    : [];

  return (
    <Screen stack>
      <BusinessHeading title="New payment request" />

      {capabilities.isPending && <CardSkeleton rows={3} />}
      {capabilities.isError && (
        <Banner
          tone="error"
          action={
            <Button
              size="sm"
              variant="secondary"
              label="Try again"
              onPress={() => void capabilities.refetch()}
            />
          }
        >
          {describe(capabilities.error)}
        </Banner>
      )}

      {caps && (
        <Card>
          <AmountInput
            label="Amount (VND)"
            value={amount}
            onChangeText={setAmount}
            maxLength={9}
            minAmount={caps.minAmount}
            maxAmount={caps.maxAmount}
            helper={`Allowed: ${formatVnd(caps.minAmount)} – ${formatVnd(caps.maxAmount)}`}
          />

          <Input
            label="Description"
            placeholder="e.g. Iced milk coffee"
            helper={`${Array.from(description.trim().normalize("NFC")).length} / ${caps.descriptionMaxLength} characters`}
            icon={<FileText size={18} color={palette.inkSecondary} />}
            value={description}
            onChangeText={setDescription}
            maxLength={caps.descriptionMaxLength * 2}
          />

          <Input
            label="Expires in (minutes)"
            helper={`Range: ${caps.minExpiryMinutes}–${caps.maxExpiryMinutes} minutes`}
            icon={<Clock size={18} color={palette.inkSecondary} />}
            value={expiryValue}
            onChangeText={setExpiry}
            keyboardType="number-pad"
            maxLength={4}
          />

          {expiryOptions.length > 0 && (
            <View style={styles.expiryRow}>
              {expiryOptions.map((option) => {
                const active = expiryValue === option.minutes.toString();
                return (
                  <Pressable
                    key={option.label}
                    accessibilityRole="button"
                    onPress={() => {
                      hapticLight();
                      setExpiry(option.minutes.toString());
                    }}
                    style={({ pressed }) => [
                      styles.expiryChip,
                      active && styles.expiryChipActive,
                      pressed && styles.pressed,
                    ]}
                  >
                    <Text
                      style={[
                        styles.expiryText,
                        active && styles.expiryTextActive,
                      ]}
                    >
                      {option.label}
                    </Text>
                  </Pressable>
                );
              })}
            </View>
          )}

          {!!error && <Banner tone="error">{error}</Banner>}

          <Button label="Review request" onPress={review} />
        </Card>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  outcomeHead: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  outcomeIcon: {
    width: 52,
    height: 52,
    borderRadius: radii.pill,
    backgroundColor: palette.warningBg,
    alignItems: "center",
    justifyContent: "center",
  },
  reviewAmount: {
    ...typography.displayBalance,
    color: palette.brandDeep,
  },
  kvGroup: {
    gap: spacing.md,
  },
  expiryRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: spacing.sm,
  },
  expiryChip: {
    minHeight: 36,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: radii.pill,
    backgroundColor: palette.subtle,
    borderWidth: 1,
    borderColor: palette.borderSubtle,
    justifyContent: "center",
  },
  expiryChipActive: {
    backgroundColor: palette.brandDeep,
    borderColor: palette.brandDeep,
  },
  expiryText: {
    ...typography.captionBold,
    color: palette.inkPrimary,
  },
  expiryTextActive: {
    color: palette.onDark,
  },
  pressed: {
    opacity: 0.78,
  },
});
