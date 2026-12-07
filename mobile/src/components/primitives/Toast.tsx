import { CheckCircle2, Info, AlertCircle } from "lucide-react-native";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type PropsWithChildren,
} from "react";
import { StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import {
  elevation,
  palette,
  radii,
  spacing,
  typography,
} from "../../theme/tokens";

type ToastTone = "success" | "info" | "error";

type ToastState = {
  id: number;
  message: string;
  tone: ToastTone;
};

type ToastContextValue = {
  show: (message: string, tone?: ToastTone) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

export function ToastProvider({ children }: PropsWithChildren) {
  const [toast, setToast] = useState<ToastState | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const counter = useRef(0);
  const insets = useSafeAreaInsets();

  const show = useCallback((message: string, tone: ToastTone = "success") => {
    if (timer.current) clearTimeout(timer.current);
    const id = ++counter.current;
    setToast({ id, message, tone });
    timer.current = setTimeout(() => {
      setToast((current) => (current?.id === id ? null : current));
    }, 2400);
  }, []);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const Icon =
    toast?.tone === "error"
      ? AlertCircle
      : toast?.tone === "info"
        ? Info
        : CheckCircle2;

  return (
    <ToastContext.Provider value={{ show }}>
      <View style={styles.root}>
        {children}
        {toast && (
          <View
            pointerEvents="none"
            style={[
              styles.container,
              { bottom: Math.max(insets.bottom, spacing.lg) + 72 },
            ]}
          >
            <View
              accessibilityLiveRegion="polite"
              style={[
                styles.pill,
                toast.tone === "error" && styles.pillError,
                elevation.floating,
              ]}
            >
              <Icon
                size={18}
                color={
                  toast.tone === "error" ? palette.onDark : palette.brandMint
                }
              />
              <Text style={styles.text}>{toast.message}</Text>
            </View>
          </View>
        )}
      </View>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) {
    return { show: () => undefined };
  }
  return ctx;
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  container: {
    position: "absolute",
    left: spacing.lg,
    right: spacing.lg,
    alignItems: "center",
    zIndex: 100,
  },
  pill: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
    backgroundColor: palette.brandDeep,
    paddingHorizontal: spacing.lg,
    paddingVertical: spacing.md,
    borderRadius: radii.pill,
    maxWidth: 420,
  },
  pillError: {
    backgroundColor: palette.dangerFg,
  },
  text: {
    ...typography.label,
    color: palette.onDark,
    flexShrink: 1,
  },
});
