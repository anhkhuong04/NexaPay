import { useQuery } from "@tanstack/react-query";
import { router, useLocalSearchParams } from "expo-router";
import { Clock, Landmark } from "lucide-react-native";
import { useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import { bankName } from "../../src/bank-contract";
import {
  AmountInput,
  Banner,
  Button,
  Card,
  CardSkeleton,
  Divider,
  FilterChips,
  Input,
  KeyValueRow,
  Screen,
} from "../../src/components";
import { formatVnd } from "../../src/forms";
import { bankDisplayName } from "../../src/formatters";
import { hapticSuccess, hapticWarning } from "../../src/haptics";
import {
  bankType,
  money,
  type BankType,
  type Intent,
} from "../../src/money-contract";
import {
  describe,
  usePersonal,
  useRefreshMoney,
  useWallet,
} from "../../src/personal";
import { useClient } from "../../src/runtime";
import { palette, radii, spacing, typography } from "../../src/theme/tokens";

type Draft = Extract<Intent, { operationType: BankType }>;

function bigMin(a: string, b: string): string {
  try {
    return BigInt(a) <= BigInt(b) ? a : b;
  } catch {
    return a;
  }
}

function BankForm({ type }: { type: BankType }) {
  const client = useClient();
  const wallet = useWallet();
  const { money: commands } = usePersonal();
  const refresh = useRefreshMoney();
  const banks = useQuery({
    queryKey: ["bank-capabilities"],
    queryFn: client.readBankCaps,
  });
  const context = useQuery({
    queryKey: ["transfer"],
    queryFn: client.readTransferCaps,
  });
  const [bankCode, setBankCode] = useState("");
  const [accountLabel, setAccountLabel] = useState("");
  const [amount, setAmount] = useState("");
  const [review, setReview] = useState<{
    draft: Draft;
    epoch: string;
    bankName: string;
  }>();
  const [error, setError] = useState<string>();
  const [pending, setPending] = useState(false);
  const [unknown, setUnknown] = useState(false);
  const withdraw = type === "MOCK_WITHDRAWAL";
  const caps = banks.data;
  const bank =
    caps?.banks.find((item) => item.code === bankCode) ?? caps?.banks[0];
  const active = wallet.data?.status === "ACTIVE";
  const failure = banks.error ?? context.error ?? wallet.error;

  function openReview() {
    const parsed = money.safeParse(amount.trim());
    const label = accountLabel.trim();
    const epoch = context.data?.environmentEpoch;
    if (!bank || !caps || !epoch || !wallet.data || !active) return;
    if (
      !label ||
      Array.from(label).length > 60 ||
      /[\u0000-\u001f\u007f-\u009f]/.test(accountLabel)
    ) {
      setError("Enter an account label with 1 to 60 characters.");
      return;
    }
    if (
      !parsed.success ||
      BigInt(parsed.data) < BigInt(caps.minAmount) ||
      BigInt(parsed.data) > BigInt(caps.maxAmount)
    ) {
      setError(
        `Enter an amount from ${formatVnd(caps.minAmount)} to ${formatVnd(caps.maxAmount)}.`,
      );
      return;
    }
    if (
      withdraw &&
      BigInt(parsed.data) > BigInt(wallet.data.availableBalance)
    ) {
      setError("The amount exceeds your available balance.");
      return;
    }
    setError(undefined);
    setReview({
      epoch,
      bankName: bankDisplayName(bank.name),
      draft: {
        operationType: type,
        body: {
          bankCode: bank.code,
          accountLabel: label,
          amount: parsed.data,
          currency: "VND",
        },
      },
    });
  }

  async function confirm() {
    if (!review) return;
    setPending(true);
    setError(undefined);
    try {
      const result = await commands.confirm(review.epoch, review.draft);
      refresh();
      if (result.kind === "bank") {
        hapticSuccess();
        router.replace({
          pathname: "/bank-operation",
          params: { id: result.operation.operationId },
        });
      } else {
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
          <>
            <Button
              label="Open Saved Commands"
              onPress={() => router.replace("/saved")}
            />
            <Button
              variant="secondary"
              label="Back to wallet"
              onPress={() => router.dismissTo("/(personal)/(tabs)/wallet")}
            />
          </>
        }
      >
        <View style={styles.outcomeHead}>
          <View style={styles.outcomeIcon}>
            <Clock size={30} color={palette.warningFg} />
          </View>
          <Text accessibilityRole="header" style={styles.outcomeTitle}>
            Result not confirmed
          </Text>
        </View>
        <Banner tone="warning">
          Check the original bank command in Saved Commands before submitting a
          new request.
        </Banner>
      </Screen>
    );
  }

  if (review) {
    return (
      <Screen
        stack
        footer={
          <>
            {!!error && <Banner tone="error">{error}</Banner>}
            <Button
              label={`Confirm ${formatVnd(review.draft.body.amount)}`}
              pending={pending}
              onPress={() => void confirm()}
            />
            <Button
              variant="secondary"
              label="Edit details"
              disabled={pending}
              onPress={() => {
                setError(undefined);
                setReview(undefined);
              }}
            />
          </>
        }
      >
        <View style={styles.headerBlock}>
          <Text accessibilityRole="header" style={styles.screenTitle}>
            Review {withdraw ? "withdrawal" : "deposit"}
          </Text>
        </View>

        <Card>
          <Text style={styles.reviewAmount}>
            {formatVnd(review.draft.body.amount)}
          </Text>
          <Divider />
          <View style={styles.kvGroup}>
            <KeyValueRow
              label="Operation"
              value={bankName[type]}
              valueTone="strong"
            />
            <KeyValueRow label="Bank" value={review.bankName} />
            <KeyValueRow
              label="Account label"
              value={review.draft.body.accountLabel}
            />
          </View>
        </Card>

        <Banner tone="info">
          {withdraw
            ? "Funds will be temporarily moved to Held balance while the bank processes your withdrawal."
            : "Your deposit becomes available once confirmed by the bank."}
        </Banner>
      </Screen>
    );
  }

  return (
    <Screen stack>
      {wallet.data && (
        <View style={styles.topMeta}>
          <Text style={styles.balanceTag}>
            Available {formatVnd(wallet.data.availableBalance)}
          </Text>
        </View>
      )}

      <Text accessibilityRole="header" style={styles.screenTitle}>
        {bankName[type]}
      </Text>

      {(banks.isPending || wallet.isPending || context.isPending) && (
        <CardSkeleton rows={3} />
      )}

      {!!failure && (
        <Banner
          tone="error"
          action={
            <Button
              size="sm"
              variant="secondary"
              label="Try again"
              onPress={() => {
                void banks.refetch();
                void context.refetch();
                void wallet.refetch();
              }}
            />
          }
        >
          {describe(failure)}
        </Banner>
      )}

      {wallet.data?.status === "LOCKED" && (
        <Banner tone="warning">Your wallet is locked.</Banner>
      )}

      {caps && bank && active && wallet.data && (
        <>
          <Card>
            <FilterChips<string>
              label="Bank"
              value={bank.code}
              options={caps.banks.map(
                (item) => [item.code, bankDisplayName(item.name)] as const,
              )}
              setValue={setBankCode}
            />

            <Input
              label="Account label"
              placeholder="e.g. Checking 01"
              icon={<Landmark size={18} color={palette.inkSecondary} />}
              value={accountLabel}
              onChangeText={setAccountLabel}
              maxLength={120}
            />

            <AmountInput
              label="Amount (VND)"
              value={amount}
              onChangeText={setAmount}
              maxLength={9}
              minAmount={caps.minAmount}
              maxAmount={
                withdraw
                  ? bigMin(caps.maxAmount, wallet.data.availableBalance)
                  : caps.maxAmount
              }
              helper={`Allowed: ${formatVnd(caps.minAmount)} – ${formatVnd(caps.maxAmount)}`}
            />
          </Card>

          {!!error && <Banner tone="error">{error}</Banner>}

          <Button
            label={withdraw ? "Review withdrawal" : "Review deposit"}
            disabled={!!failure || context.isPending}
            onPress={openReview}
          />
        </>
      )}
    </Screen>
  );
}

export default function BankSubmit() {
  const { type } = useLocalSearchParams<{ type: string }>();
  const parsed = bankType.safeParse(type);
  return parsed.success ? (
    <BankForm key={parsed.data} type={parsed.data} />
  ) : (
    <Screen stack>
      <Banner tone="error">Invalid bank operation.</Banner>
    </Screen>
  );
}

const styles = StyleSheet.create({
  topMeta: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  balanceTag: {
    ...typography.captionBold,
    color: palette.brandDeep,
    fontVariant: ["tabular-nums"],
  },
  headerBlock: {
    gap: spacing.sm,
  },
  screenTitle: {
    ...typography.screenTitle,
    color: palette.inkPrimary,
  },
  reviewAmount: {
    ...typography.displayBalance,
    color: palette.brandDeep,
  },
  kvGroup: {
    gap: spacing.md,
  },
  outcomeHead: {
    alignItems: "center",
    gap: spacing.sm,
    paddingTop: spacing.md,
  },
  outcomeIcon: {
    width: 60,
    height: 60,
    borderRadius: radii.pill,
    backgroundColor: palette.warningBg,
    alignItems: "center",
    justifyContent: "center",
  },
  outcomeTitle: {
    ...typography.screenTitle,
    color: palette.inkPrimary,
    textAlign: "center",
  },
});
