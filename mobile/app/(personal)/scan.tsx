import { CameraView, useCameraPermissions } from "expo-camera";
import { router, useIsFocused } from "expo-router";
import {
  ArrowLeft,
  Camera,
  ClipboardPaste,
  QrCode,
  RotateCw,
} from "lucide-react-native";
import { useRef, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import {
  SafeAreaView,
  useSafeAreaInsets,
} from "react-native-safe-area-context";
import { checkoutConfig } from "../../src/checkout-config";
import { parseCheckoutLink } from "../../src/checkout-link";
import { Banner, Button, Card, Input, Screen } from "../../src/components";
import { hapticLight, hapticSuccess, hapticWarning } from "../../src/haptics";
import { palette, radii, spacing, typography } from "../../src/theme/tokens";

export default function Scan() {
  const focused = useIsFocused();
  const insets = useSafeAreaInsets();
  const [permission, requestPermission] = useCameraPermissions();
  const [mode, setMode] = useState<"scan" | "paste">("scan");
  const [text, setText] = useState("");
  const [message, setMessage] = useState<string>();
  const [pauseCamera, setPauseCamera] = useState(false);
  const captured = useRef(false);
  const { origin, scheme } = checkoutConfig();

  function openLink(raw: string, fromCamera = false) {
    if (fromCamera) {
      if (captured.current || !focused) return;
      captured.current = true;
    }
    const ref = parseCheckoutLink(raw, origin, scheme);
    if (!ref) {
      hapticWarning();
      setMessage(
        "Use a payment link or QR code from the configured NexPay Business site.",
      );
      if (fromCamera) setPauseCamera(true);
      return;
    }
    captured.current = true;
    hapticSuccess();
    router.replace({ pathname: "/checkout/[ref]", params: { ref } });
  }

  function switchMode(next: "scan" | "paste") {
    hapticLight();
    captured.current = false;
    setPauseCamera(false);
    setMessage(undefined);
    setMode(next);
  }

  if (mode === "paste") {
    return (
      <Screen>
        <View style={styles.pasteHeader}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            onPress={() => {
              hapticLight();
              router.back();
            }}
            style={({ pressed }) => [
              styles.backLight,
              pressed && styles.pressed,
            ]}
          >
            <ArrowLeft size={20} color={palette.brandDeep} />
          </Pressable>
          <Text accessibilityRole="header" style={styles.pasteTitle}>
            Paste checkout link
          </Text>
        </View>

        {!origin && (
          <Banner tone="error">
            Set the NexPay Business origin to open its Web payment links.
          </Banner>
        )}

        <Card>
          <Input
            label="Checkout link"
            placeholder="https://.../pay/..."
            allowPaste
            value={text}
            onChangeText={(value) => {
              setMessage(undefined);
              setText(value);
            }}
            autoCapitalize="none"
            autoCorrect={false}
            keyboardType="url"
            maxLength={2048}
            error={message}
          />
          <Button
            label="Open checkout"
            disabled={!text.trim()}
            onPress={() => openLink(text)}
          />
        </Card>

        <Button
          variant="secondary"
          label="Use camera scanner"
          icon={<Camera size={18} color={palette.brandDeep} />}
          onPress={() => switchMode("scan")}
        />
      </Screen>
    );
  }

  const cameraActive = !!permission?.granted && !pauseCamera && focused;

  return (
    <View style={styles.scannerRoot}>
      {cameraActive && (
        <CameraView
          style={StyleSheet.absoluteFill}
          facing="back"
          barcodeScannerSettings={{ barcodeTypes: ["qr"] }}
          onBarcodeScanned={({ data }) => openLink(data, true)}
          onMountError={() => {
            setPauseCamera(true);
            setMessage(
              "Could not open the camera. Try again or paste the checkout link.",
            );
          }}
        />
      )}

      <SafeAreaView style={styles.overlay} edges={["left", "right"]}>
        <View
          style={[
            styles.topBar,
            { paddingTop: Math.max(insets.top, spacing.md) + spacing.xs },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Go back"
            hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
            onPress={() => {
              hapticLight();
              router.back();
            }}
            style={({ pressed }) => [
              styles.backDark,
              pressed && styles.pressed,
            ]}
          >
            <ArrowLeft size={20} color={palette.onDark} />
          </Pressable>
          <Text accessibilityRole="header" style={styles.scannerTitle}>
            Scan QR to pay
          </Text>
          <View style={styles.topSpacer} />
        </View>

        <View style={styles.middle}>
          {!origin && (
            <View style={styles.alertWrap}>
              <Banner tone="error">
                Set the NexPay Business origin to open its Web payment links.
              </Banner>
            </View>
          )}

          {!permission ? (
            <View style={styles.permissionCard}>
              <ActivityIndicator color={palette.brandMint} />
              <Text style={styles.permissionTitle}>
                Checking camera access…
              </Text>
            </View>
          ) : !permission.granted ? (
            <View style={styles.permissionCard}>
              <View style={styles.permissionIcon}>
                <QrCode size={28} color={palette.brandMint} />
              </View>
              <Text style={styles.permissionTitle}>Camera access needed</Text>
              <Text style={styles.permissionSub}>
                Allow camera access to scan a NexPay Business QR code, or paste
                the checkout link directly.
              </Text>
              <Button
                variant="mint"
                label={
                  permission.canAskAgain
                    ? "Allow camera"
                    : "Open camera settings"
                }
                onPress={() => {
                  const action = permission.canAskAgain
                    ? requestPermission()
                    : Linking.openSettings();
                  void action.catch(() =>
                    setMessage(
                      "Could not open camera access. Paste the checkout link to continue.",
                    ),
                  );
                }}
              />
            </View>
          ) : (
            <View style={styles.reticleArea}>
              <View style={styles.reticle}>
                <View style={[styles.corner, styles.cornerTL]} />
                <View style={[styles.corner, styles.cornerTR]} />
                <View style={[styles.corner, styles.cornerBL]} />
                <View style={[styles.corner, styles.cornerBR]} />
              </View>
              <Text style={styles.guideText}>
                {pauseCamera
                  ? "Camera paused"
                  : "Align the NexPay Business QR code inside the frame"}
              </Text>
              {!!message && (
                <View style={styles.alertWrap}>
                  <Banner tone="error">{message}</Banner>
                </View>
              )}
              {pauseCamera && (
                <Button
                  variant="mint"
                  size="sm"
                  label="Scan again"
                  icon={<RotateCw size={16} color={palette.brandDeep} />}
                  onPress={() => switchMode("scan")}
                />
              )}
            </View>
          )}
        </View>

        <View
          style={[
            styles.bottomDock,
            { paddingBottom: Math.max(insets.bottom, spacing.lg) },
          ]}
        >
          <Pressable
            accessibilityRole="button"
            onPress={() => switchMode("paste")}
            style={({ pressed }) => [
              styles.pasteDockBtn,
              pressed && styles.pressed,
            ]}
          >
            <ClipboardPaste size={18} color={palette.brandMint} />
            <Text style={styles.pasteDockText}>Paste checkout link</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </View>
  );
}

const CORNER_SIZE = 28;
const CORNER_WIDTH = 4;

const styles = StyleSheet.create({
  pasteHeader: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.md,
  },
  backLight: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    backgroundColor: palette.card,
    borderWidth: 1,
    borderColor: palette.borderSubtle,
    alignItems: "center",
    justifyContent: "center",
  },
  pasteTitle: {
    ...typography.screenTitle,
    fontSize: 22,
    color: palette.inkPrimary,
  },
  scannerRoot: {
    flex: 1,
    backgroundColor: "#09171C",
  },
  overlay: {
    flex: 1,
    justifyContent: "space-between",
    backgroundColor: "rgba(9, 23, 28, 0.42)",
  },
  topBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    paddingHorizontal: spacing.lg,
    paddingBottom: spacing.md,
  },
  backDark: {
    width: 44,
    height: 44,
    borderRadius: radii.pill,
    backgroundColor: "rgba(16, 46, 55, 0.72)",
    borderWidth: 1,
    borderColor: "rgba(255, 255, 255, 0.2)",
    alignItems: "center",
    justifyContent: "center",
  },
  scannerTitle: {
    ...typography.sectionTitle,
    fontSize: 17,
    color: palette.onDark,
  },
  topSpacer: {
    width: 44,
  },
  middle: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: spacing.xl,
    gap: spacing.lg,
  },
  reticleArea: {
    alignItems: "center",
    gap: spacing.lg,
    width: "100%",
  },
  reticle: {
    width: 248,
    height: 248,
    position: "relative",
    backgroundColor: "rgba(255, 255, 255, 0.03)",
    borderRadius: radii.lg,
  },
  corner: {
    position: "absolute",
    width: CORNER_SIZE,
    height: CORNER_SIZE,
    borderColor: palette.brandMint,
  },
  cornerTL: {
    top: 0,
    left: 0,
    borderTopWidth: CORNER_WIDTH,
    borderLeftWidth: CORNER_WIDTH,
    borderTopLeftRadius: radii.lg,
  },
  cornerTR: {
    top: 0,
    right: 0,
    borderTopWidth: CORNER_WIDTH,
    borderRightWidth: CORNER_WIDTH,
    borderTopRightRadius: radii.lg,
  },
  cornerBL: {
    bottom: 0,
    left: 0,
    borderBottomWidth: CORNER_WIDTH,
    borderLeftWidth: CORNER_WIDTH,
    borderBottomLeftRadius: radii.lg,
  },
  cornerBR: {
    bottom: 0,
    right: 0,
    borderBottomWidth: CORNER_WIDTH,
    borderRightWidth: CORNER_WIDTH,
    borderBottomRightRadius: radii.lg,
  },
  guideText: {
    ...typography.bodyMedium,
    fontSize: 14,
    color: palette.onDark,
    textAlign: "center",
    maxWidth: 280,
    backgroundColor: "rgba(9, 23, 28, 0.65)",
    paddingHorizontal: spacing.md,
    paddingVertical: spacing.xs + 2,
    borderRadius: radii.pill,
  },
  alertWrap: {
    width: "100%",
    maxWidth: 360,
  },
  permissionCard: {
    width: "100%",
    maxWidth: 340,
    backgroundColor: "rgba(16, 46, 55, 0.92)",
    borderRadius: radii.xl,
    borderWidth: 1,
    borderColor: "rgba(95, 224, 194, 0.25)",
    padding: spacing.xl,
    alignItems: "center",
    gap: spacing.md,
  },
  permissionIcon: {
    width: 56,
    height: 56,
    borderRadius: radii.pill,
    backgroundColor: "rgba(95, 224, 194, 0.14)",
    alignItems: "center",
    justifyContent: "center",
  },
  permissionTitle: {
    ...typography.sectionTitle,
    color: palette.onDark,
    textAlign: "center",
  },
  permissionSub: {
    ...typography.body,
    fontSize: 14,
    color: palette.onDarkMuted,
    textAlign: "center",
  },
  bottomDock: {
    paddingHorizontal: spacing.xl,
    paddingTop: spacing.md,
    alignItems: "center",
  },
  pasteDockBtn: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    gap: spacing.sm,
    minHeight: 50,
    paddingHorizontal: spacing.xl,
    borderRadius: radii.pill,
    backgroundColor: "rgba(16, 46, 55, 0.88)",
    borderWidth: 1,
    borderColor: "rgba(95, 224, 194, 0.35)",
  },
  pasteDockText: {
    ...typography.label,
    color: palette.onDark,
  },
  pressed: {
    opacity: 0.78,
  },
});
