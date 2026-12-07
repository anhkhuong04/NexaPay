import { router, useIsFocused } from "expo-router";
import {
  ChevronRight,
  Fingerprint,
  LogOut,
  ShieldCheck,
  Store,
  User,
} from "lucide-react-native";
import { useState } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleSheet,
  Switch,
  Text,
  View,
} from "react-native";
import { noMerchant, useMerchant } from "../../../src/business";
import {
  Banner,
  Button,
  Card,
  ConfirmModal,
  CopyButton,
  Divider,
  Screen,
} from "../../../src/components";
import { shortenId } from "../../../src/formatters";
import { hapticLight } from "../../../src/haptics";
import { usePersonal } from "../../../src/personal";
import { useClient, useSession } from "../../../src/runtime";
import {
  elevation,
  palette,
  radii,
  spacing,
  typography,
} from "../../../src/theme/tokens";

export default function Profile() {
  const { lock } = usePersonal();
  const client = useClient();
  const state = useSession();
  const focused = useIsFocused();
  const merchant = useMerchant(focused);
  const [confirmSignOut, setConfirmSignOut] = useState(false);

  if (state.kind !== "signed-in") return null;

  return (
    <Screen tab>
      <Text accessibilityRole="header" style={styles.title}>
        Profile
      </Text>

      <Card>
        <View style={styles.identityRow}>
          <View style={styles.avatar}>
            <User size={24} color={palette.brandMint} />
          </View>
          <View style={styles.identityText}>
            <Text style={styles.workspaceTitle}>Personal workspace</Text>
            <Text selectable style={styles.userId}>
              User {shortenId(state.session.userId, 8, 6)}
            </Text>
          </View>
          <CopyButton
            value={state.session.userId}
            label="Copy"
            toastMessage="User ID copied"
            accessibilityLabel="Copy full user ID"
          />
        </View>
      </Card>

      {!!merchant.data && !merchant.isError && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Switch to Business workspace ${merchant.data.displayName}`}
          onPress={() => {
            hapticLight();
            router.replace("/business");
          }}
          style={({ pressed }) => [
            styles.businessCard,
            elevation.card,
            pressed && styles.pressed,
          ]}
        >
          <View style={styles.businessIcon}>
            <Store size={20} color={palette.brandMint} />
          </View>
          <View style={styles.businessText}>
            <Text style={styles.businessLabel}>Business workspace</Text>
            <Text numberOfLines={1} style={styles.businessName}>
              {merchant.data.displayName}
            </Text>
            <Text style={styles.businessHint}>
              Manage QR requests, payments & refunds
            </Text>
          </View>
          <ChevronRight size={20} color={palette.brandMint} />
        </Pressable>
      )}

      {merchant.isError && !noMerchant(merchant.error) && (
        <Banner
          tone="error"
          action={
            <Button
              size="sm"
              variant="secondary"
              label="Retry business access"
              onPress={() => void merchant.refetch()}
            />
          }
        >
          Could not check business workspace access.
        </Banner>
      )}

      {!!lock.message && <Banner tone="warning">{lock.message}</Banner>}

      <Card tone="flush">
        {(lock.supported || lock.enabled) && (
          <>
            <View style={styles.settingRow}>
              <View style={styles.settingIcon}>
                <Fingerprint size={18} color={palette.brandDeep} />
              </View>
              <View style={styles.settingInfo}>
                <Text style={styles.settingTitle}>App lock</Text>
                <Text style={styles.settingSub}>
                  Require device biometrics when reopening NexPay
                </Text>
              </View>
              {lock.busy ? (
                <ActivityIndicator size="small" color={palette.brandDeep} />
              ) : (
                <Switch
                  accessibilityLabel="App lock"
                  value={lock.enabled}
                  disabled={lock.busy}
                  onValueChange={() => {
                    hapticLight();
                    void lock.change(lock.enabled ? "disable" : "enable");
                  }}
                  trackColor={{
                    false: palette.borderStrong,
                    true: palette.brandMid,
                  }}
                  thumbColor={palette.card}
                />
              )}
            </View>
            <Divider />
          </>
        )}

        <View style={styles.settingRow}>
          <View style={styles.settingIcon}>
            <ShieldCheck size={18} color={palette.brandMid} />
          </View>
          <View style={styles.settingInfo}>
            <Text style={styles.settingTitle}>Wallet currency</Text>
            <Text style={styles.settingSub}>Vietnamese Dong (VND)</Text>
          </View>
        </View>
      </Card>

      <Button
        variant="dangerOutline"
        label="Sign out"
        icon={<LogOut size={18} color={palette.dangerFg} />}
        onPress={() => setConfirmSignOut(true)}
      />

      <ConfirmModal
        visible={confirmSignOut}
        title="Sign out of NexPay?"
        message="Signing out clears tokens and locally saved command references from this device. Server history remains safe."
        confirmLabel="Sign out"
        destructive
        onCancel={() => setConfirmSignOut(false)}
        onConfirm={() => {
          setConfirmSignOut(false);
          void client.signOut();
        }}
      />
    </Screen>
  );
}

const styles = StyleSheet.create({
  title: {
    ...typography.screenTitle,
    color: palette.inkPrimary,
  },
  identityRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  avatar: {
    width: 48,
    height: 48,
    borderRadius: radii.pill,
    backgroundColor: palette.brandDeep,
    alignItems: "center",
    justifyContent: "center",
  },
  identityText: {
    flex: 1,
    gap: 2,
  },
  workspaceTitle: {
    ...typography.sectionTitle,
    color: palette.inkPrimary,
  },
  userId: {
    ...typography.caption,
    color: palette.inkSecondary,
    fontVariant: ["tabular-nums"],
  },
  businessCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    backgroundColor: palette.businessDeep,
    borderRadius: radii.lg,
    padding: spacing.lg,
  },
  businessIcon: {
    width: 42,
    height: 42,
    borderRadius: radii.md,
    backgroundColor: "rgba(95, 224, 194, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  businessText: {
    flex: 1,
    gap: 2,
  },
  businessLabel: {
    ...typography.captionBold,
    color: palette.brandMint,
  },
  businessName: {
    ...typography.sectionTitle,
    color: palette.onDark,
  },
  businessHint: {
    ...typography.caption,
    color: palette.onDarkMuted,
  },
  settingRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md + 2,
    minHeight: 64,
  },
  settingIcon: {
    width: 36,
    height: 36,
    borderRadius: radii.pill,
    backgroundColor: palette.brandSoft,
    alignItems: "center",
    justifyContent: "center",
  },
  settingInfo: {
    flex: 1,
    gap: 2,
  },
  settingTitle: {
    ...typography.rowTitle,
    color: palette.inkPrimary,
  },
  settingSub: {
    ...typography.caption,
    color: palette.inkSecondary,
    lineHeight: 17,
  },
  pressed: {
    opacity: 0.85,
  },
});
