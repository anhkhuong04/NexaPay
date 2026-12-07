import { useQuery } from "@tanstack/react-query";
import { Search, UserCheck } from "lucide-react-native";
import { useRef, useState } from "react";
import { Keyboard, Pressable, StyleSheet, Text, View } from "react-native";
import { z } from "zod";
import {
  AmountInput,
  Banner,
  Button,
  Card,
  CardSkeleton,
  Input,
  Review,
  Screen,
  StatusBadge,
} from "../../src/components";
import { formatVnd } from "../../src/forms";
import { initialsOf, shortenId } from "../../src/formatters";
import { hapticLight, hapticSuccess } from "../../src/haptics";
import { money, type Intent, type Recipient } from "../../src/money-contract";
import { describe, useWallet } from "../../src/personal";
import { useClient } from "../../src/runtime";
import { palette, radii, spacing, typography } from "../../src/theme/tokens";

function bigMin(a: string, b: string): string {
  try {
    return BigInt(a) <= BigInt(b) ? a : b;
  } catch {
    return a;
  }
}

export default function Send() {
  const client = useClient();
  const caps = useQuery({
    queryKey: ["transfer"],
    queryFn: client.readTransferCaps,
  });
  const balance = useWallet();
  const [walletId, setWalletId] = useState("");
  const [recipient, setRecipient] = useState<Recipient>();
  const [looking, setLooking] = useState(false);
  const lookupGeneration = useRef(0);
  const [recipientError, setRecipientError] = useState<string>();
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [formError, setFormError] = useState<{
    amount?: string;
    note?: string;
  }>({});
  const [review, setReview] = useState<{
    intent: Intent;
    name: string;
    epoch: string;
    fee: string;
    source: string;
  }>();

  async function findRecipient() {
    const generation = ++lookupGeneration.current;
    setRecipient(undefined);
    setRecipientError(undefined);
    const id = z.uuid().safeParse(walletId.trim().toLowerCase());
    if (!id.success || id.data === balance.data?.id) {
      setRecipientError(
        id.success
          ? "Enter another person's Wallet ID."
          : "Enter a valid Wallet ID.",
      );
      return;
    }
    Keyboard.dismiss();
    setLooking(true);
    try {
      const found = await client.readRecipient(id.data);
      if (generation === lookupGeneration.current) {
        hapticSuccess();
        setRecipient(found);
      }
    } catch (error) {
      if (generation === lookupGeneration.current)
        setRecipientError(describe(error));
    } finally {
      if (generation === lookupGeneration.current) setLooking(false);
    }
  }

  function openReview() {
    const limits = caps.data;
    const wallet = balance.data;
    if (!recipient || !limits || !wallet || wallet.status !== "ACTIVE") return;
    const parsed = money.safeParse(amount.trim());
    const cleaned = note.trim().normalize("NFC");
    const errors: typeof formError = {};
    if (
      !parsed.success ||
      BigInt(parsed.data) < BigInt(limits.minAmount) ||
      BigInt(parsed.data) > BigInt(limits.maxAmount)
    ) {
      errors.amount = `Enter a whole VND amount from ${formatVnd(limits.minAmount)} to ${formatVnd(limits.maxAmount)}.`;
    }
    if (
      Array.from(cleaned).length > limits.noteMaxLength ||
      /[\u0000-\u001f\u007f-\u009f]/.test(note)
    ) {
      errors.note = `Use up to ${limits.noteMaxLength} characters in a single line.`;
    }
    setFormError(errors);
    if (!parsed.success || errors.amount || errors.note) return;
    Keyboard.dismiss();
    setReview({
      intent: {
        operationType: "TRANSFER",
        body: {
          amount: parsed.data,
          currency: "VND",
          destinationWalletId: recipient.walletId,
          note: cleaned || undefined,
        },
      },
      name: recipient.displayName,
      epoch: limits.environmentEpoch,
      fee: limits.fee,
      source: wallet.id,
    });
  }

  if (review) {
    return (
      <Review
        intent={review.intent}
        recipientName={review.name}
        epoch={review.epoch}
        fee={review.fee}
        walletId={review.source}
        edit={() => setReview(undefined)}
      />
    );
  }

  const noteCount = Array.from(note.trim().normalize("NFC")).length;

  return (
    <Screen stack>
      {balance.data && (
        <View style={styles.topMeta}>
          <Text style={styles.balanceTag}>
            Available {formatVnd(balance.data.availableBalance)}
          </Text>
        </View>
      )}

      {(balance.isPending || caps.isPending) && <CardSkeleton rows={3} />}

      {(balance.isError || caps.isError) && (
        <Banner
          tone="error"
          action={
            <Button
              size="sm"
              variant="secondary"
              label="Try again"
              onPress={() => {
                void balance.refetch();
                void caps.refetch();
              }}
            />
          }
        >
          {describe(balance.error ?? caps.error)}
        </Banner>
      )}

      {balance.data?.status === "LOCKED" && (
        <Banner tone="warning" title="Wallet locked">
          This wallet is locked. Transfers are unavailable right now.
        </Banner>
      )}

      {!balance.isError &&
        !caps.isError &&
        balance.data?.status === "ACTIVE" &&
        caps.data && (
          <>
            {!recipient ? (
              <Card>
                <Text style={styles.stepLabel}>1. Find recipient</Text>
                <Input
                  label="Recipient Wallet ID"
                  placeholder="Paste public wallet UUID"
                  allowPaste
                  icon={<Search size={18} color={palette.inkSecondary} />}
                  value={walletId}
                  onChangeText={(value) => {
                    lookupGeneration.current++;
                    setLooking(false);
                    setWalletId(value);
                    setRecipient(undefined);
                    setRecipientError(undefined);
                  }}
                  autoCapitalize="none"
                  autoCorrect={false}
                  maxLength={75}
                  error={recipientError}
                />
                <Button
                  label="Find recipient"
                  pending={looking}
                  disabled={!walletId.trim()}
                  onPress={() => void findRecipient()}
                />
              </Card>
            ) : (
              <>
                <Card tone="tinted" style={styles.recipientCard}>
                  <View style={styles.recipientRow}>
                    <View style={styles.avatar}>
                      <Text style={styles.avatarText}>
                        {initialsOf(recipient.displayName)}
                      </Text>
                    </View>
                    <View style={styles.recipientMeta}>
                      <View style={styles.recipientNameLine}>
                        <Text numberOfLines={1} style={styles.recipientName}>
                          {recipient.displayName}
                        </Text>
                        <StatusBadge
                          label="Verified"
                          tone="success"
                          icon="check"
                        />
                      </View>
                      <Text style={styles.recipientId}>
                        {shortenId(recipient.walletId, 8, 6)}
                      </Text>
                    </View>
                    <Pressable
                      accessibilityRole="button"
                      accessibilityLabel="Change recipient"
                      hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                      onPress={() => {
                        hapticLight();
                        setRecipient(undefined);
                        setFormError({});
                      }}
                      style={({ pressed }) => [
                        styles.changeBtn,
                        pressed && styles.pressed,
                      ]}
                    >
                      <UserCheck size={14} color={palette.brandMid} />
                      <Text style={styles.changeText}>Change</Text>
                    </Pressable>
                  </View>
                </Card>

                <Card>
                  <Text style={styles.stepLabel}>2. Enter amount & note</Text>
                  <AmountInput
                    label="Amount (VND)"
                    value={amount}
                    onChangeText={(value) => {
                      setAmount(value);
                      if (formError.amount) {
                        setFormError((prev) => ({
                          ...prev,
                          amount: undefined,
                        }));
                      }
                    }}
                    error={formError.amount}
                    minAmount={caps.data.minAmount}
                    maxAmount={bigMin(
                      caps.data.maxAmount,
                      balance.data.availableBalance,
                    )}
                    helper={`Limits: ${formatVnd(caps.data.minAmount)} – ${formatVnd(caps.data.maxAmount)} · Fee ${formatVnd(caps.data.fee)}`}
                  />

                  <Input
                    label="Note (optional)"
                    placeholder="What is this transfer for?"
                    helper={`${noteCount} / ${caps.data.noteMaxLength} characters`}
                    value={note}
                    onChangeText={(value) => {
                      setNote(value);
                      if (formError.note) {
                        setFormError((prev) => ({ ...prev, note: undefined }));
                      }
                    }}
                    maxLength={caps.data.noteMaxLength * 2}
                    error={formError.note}
                  />

                  <Button label="Review transfer" onPress={openReview} />
                </Card>
              </>
            )}
          </>
        )}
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
  stepLabel: {
    ...typography.captionBold,
    color: palette.inkSecondary,
    textTransform: "uppercase",
    letterSpacing: 0.4,
  },
  recipientCard: {
    paddingVertical: spacing.md + 2,
  },
  recipientRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    backgroundColor: palette.brandDeep,
    alignItems: "center",
    justifyContent: "center",
  },
  avatarText: {
    ...typography.label,
    color: palette.brandMint,
  },
  recipientMeta: {
    flex: 1,
    gap: 3,
  },
  recipientNameLine: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    flexWrap: "wrap",
  },
  recipientName: {
    ...typography.rowTitle,
    color: palette.inkPrimary,
    flexShrink: 1,
  },
  recipientId: {
    ...typography.caption,
    color: palette.inkSecondary,
    fontVariant: ["tabular-nums"],
  },
  changeBtn: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    backgroundColor: palette.card,
    borderWidth: 1,
    borderColor: palette.borderSubtle,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: radii.pill,
  },
  changeText: {
    ...typography.captionBold,
    color: palette.brandMid,
  },
  pressed: {
    opacity: 0.78,
  },
});
