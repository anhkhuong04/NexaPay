import { AlertTriangle, Check, Clock, X } from "lucide-react-native";
import { StyleSheet, Text, View } from "react-native";
import type { BankOperation } from "../bank-contract";
import { formatVnd } from "../forms";
import { dateLabel } from "../formatters";
import { palette, radii, spacing, typography } from "../theme/tokens";

type StepState = "done" | "active" | "warning" | "error" | "upcoming";

function stepColors(state: StepState) {
  switch (state) {
    case "done":
      return {
        dotBg: palette.successFg,
        icon: <Check size={13} color={palette.onDark} strokeWidth={2.6} />,
        titleColor: palette.inkPrimary,
      };
    case "active":
      return {
        dotBg: palette.infoFg,
        icon: <Clock size={13} color={palette.onDark} strokeWidth={2.4} />,
        titleColor: palette.inkPrimary,
      };
    case "warning":
      return {
        dotBg: palette.warningFg,
        icon: (
          <AlertTriangle size={13} color={palette.onDark} strokeWidth={2.4} />
        ),
        titleColor: palette.warningFg,
      };
    case "error":
      return {
        dotBg: palette.dangerFg,
        icon: <X size={13} color={palette.onDark} strokeWidth={2.6} />,
        titleColor: palette.dangerFg,
      };
    case "upcoming":
      return {
        dotBg: palette.borderStrong,
        icon: null,
        titleColor: palette.inkTertiary,
      };
  }
}

export function StatusTimeline({ operation }: { operation: BankOperation }) {
  const isWithdraw = operation.operationType === "MOCK_WITHDRAWAL";
  const isSucceeded = operation.status === "SUCCEEDED";
  const isFailed = operation.status === "FAILED";
  const isReview = operation.status === "NEEDS_REVIEW";

  const steps: { title: string; subtitle: string; state: StepState }[] = [
    {
      title: "Request accepted",
      subtitle: dateLabel(operation.acceptedAt),
      state: "done",
    },
    {
      title: isReview
        ? "Needs manual review"
        : isWithdraw
          ? "Bank processing (funds held)"
          : "Bank processing",
      subtitle: isReview
        ? isWithdraw
          ? `Hold of ${formatVnd(operation.amount)} remains reserved until resolved.`
          : "Pending confirmation beyond timeout window."
        : isSucceeded || isFailed
          ? "Bank callback received"
          : "Waiting for bank confirmation",
      state: isReview ? "warning" : isSucceeded || isFailed ? "done" : "active",
    },
    {
      title: isSucceeded
        ? isWithdraw
          ? "Withdrawal settled"
          : "Deposit credited"
        : isFailed
          ? isWithdraw
            ? "Failed · Hold released"
            : "Deposit failed"
          : "Final settlement",
      subtitle: operation.decidedAt
        ? dateLabel(operation.decidedAt)
        : "Pending bank decision",
      state: isSucceeded ? "done" : isFailed ? "error" : "upcoming",
    },
  ];

  return (
    <View style={styles.container}>
      {steps.map((step, index) => {
        const theme = stepColors(step.state);
        const last = index === steps.length - 1;
        return (
          <View key={step.title} style={styles.row}>
            <View style={styles.rail}>
              <View style={[styles.dot, { backgroundColor: theme.dotBg }]}>
                {theme.icon}
              </View>
              {!last && <View style={styles.line} />}
            </View>
            <View style={[styles.content, !last && styles.contentSpaced]}>
              <Text style={[styles.title, { color: theme.titleColor }]}>
                {step.title}
              </Text>
              <Text style={styles.subtitle}>{step.subtitle}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingTop: spacing.xs,
  },
  row: {
    flexDirection: "row",
    alignItems: "stretch",
    gap: spacing.md,
  },
  rail: {
    width: 24,
    alignItems: "center",
  },
  dot: {
    width: 24,
    height: 24,
    borderRadius: radii.pill,
    alignItems: "center",
    justifyContent: "center",
  },
  line: {
    width: 2,
    flex: 1,
    minHeight: 20,
    backgroundColor: palette.borderSubtle,
    marginVertical: 4,
  },
  content: {
    flex: 1,
    gap: 2,
  },
  contentSpaced: {
    paddingBottom: spacing.md + 2,
  },
  title: {
    ...typography.label,
    fontSize: 14,
  },
  subtitle: {
    ...typography.caption,
    color: palette.inkSecondary,
    lineHeight: 18,
  },
});
