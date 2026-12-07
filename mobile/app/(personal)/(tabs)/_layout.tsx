import { useQuery } from "@tanstack/react-query";
import { Tabs, router } from "expo-router";
import { Bell, Clock, Home, QrCode, User } from "lucide-react-native";
import { useEffect, useState, type ComponentProps } from "react";
import {
  AccessibilityInfo,
  Animated,
  Easing,
  Pressable,
  StyleSheet,
  Text,
  View,
} from "react-native";
import { hapticLight } from "../../../src/haptics";
import { useClient } from "../../../src/runtime";
import {
  elevation,
  palette,
  radii,
  spacing,
  typography,
} from "../../../src/theme/tokens";

type TabBarProps = Parameters<
  NonNullable<ComponentProps<typeof Tabs>["tabBar"]>
>[0];

function tabIcon(name: string, color: string, focused: boolean) {
  const strokeWidth = focused ? 2.25 : 1.85;
  switch (name) {
    case "wallet":
      return <Home size={21} color={color} strokeWidth={strokeWidth} />;
    case "history":
      return <Clock size={21} color={color} strokeWidth={strokeWidth} />;
    case "notifications":
      return <Bell size={21} color={color} strokeWidth={strokeWidth} />;
    default:
      return <User size={21} color={color} strokeWidth={strokeWidth} />;
  }
}

function AnimatedTabItem({
  routeName,
  label,
  focused,
  badgeCount,
  reducedMotion,
  onPress,
}: {
  routeName: string;
  label: string;
  focused: boolean;
  badgeCount?: string;
  reducedMotion: boolean;
  onPress: () => void;
}) {
  const [progress] = useState(() => new Animated.Value(focused ? 1 : 0));

  useEffect(() => {
    const target = focused ? 1 : 0;
    if (reducedMotion) {
      progress.setValue(target);
      return;
    }
    Animated.timing(progress, {
      toValue: target,
      duration: 180,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  }, [focused, progress, reducedMotion]);

  const color = focused ? palette.brandDeep : palette.inkSecondary;
  const pillScale = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [0.82, 1],
  });
  const iconScale = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [1, 1.07],
  });

  return (
    <Pressable
      accessibilityRole="tab"
      accessibilityState={{ selected: focused }}
      accessibilityLabel={badgeCount ? `${label}, ${badgeCount} unread` : label}
      onPress={onPress}
      style={({ pressed }) => [styles.tabItem, pressed && styles.tabPressed]}
    >
      <View style={styles.iconWrap}>
        <Animated.View
          pointerEvents="none"
          style={[
            styles.activePill,
            {
              opacity: progress,
              transform: [{ scaleX: pillScale }, { scaleY: pillScale }],
            },
          ]}
        />
        <Animated.View style={{ transform: [{ scale: iconScale }] }}>
          {tabIcon(routeName, color, focused)}
        </Animated.View>
        {badgeCount && (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{badgeCount}</Text>
          </View>
        )}
      </View>
      <Text
        numberOfLines={1}
        style={[styles.tabLabel, focused && styles.tabLabelActive]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function NexPayTabBar({
  state,
  descriptors,
  emitter,
  navigateToTab,
  insets,
}: TabBarProps) {
  const routes = state.routes;
  const [reducedMotion, setReducedMotion] = useState(false);

  useEffect(() => {
    let active = true;
    void AccessibilityInfo.isReduceMotionEnabled()
      .then((enabled) => {
        if (active) setReducedMotion(enabled);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  function renderTab(route: (typeof routes)[number], index: number) {
    const options = descriptors[route.key]?.options ?? {};
    const label = options.title ?? route.name;
    const focused = state.index === index;
    const badge = options.tabBarBadge;
    const badgeCount =
      typeof badge === "number" && badge > 0
        ? badge > 99
          ? "99+"
          : String(badge)
        : typeof badge === "string" && badge
          ? badge
          : undefined;

    return (
      <AnimatedTabItem
        key={route.key}
        routeName={route.name}
        label={label}
        focused={focused}
        badgeCount={badgeCount}
        reducedMotion={reducedMotion}
        onPress={() => {
          hapticLight();
          const event = emitter.emit({
            type: "tabPress",
            target: route.key,
            canPreventDefault: true,
          });
          if (!focused && !event.defaultPrevented) {
            navigateToTab(route.key);
          }
        }}
      />
    );
  }

  return (
    <View
      style={[
        styles.bar,
        { paddingBottom: Math.max(insets.bottom, spacing.sm) },
      ]}
    >
      {routes[0] && renderTab(routes[0], 0)}
      {routes[1] && renderTab(routes[1], 1)}

      <View style={styles.scanSlot}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Scan payment QR"
          onPress={() => {
            hapticLight();
            router.push("/scan");
          }}
          style={({ pressed }) => [
            styles.scanButton,
            elevation.card,
            pressed && styles.scanPressed,
          ]}
        >
          <QrCode size={22} color={palette.brandMint} strokeWidth={2.2} />
        </Pressable>
        <Text style={styles.scanLabel}>Scan</Text>
      </View>

      {routes[2] && renderTab(routes[2], 2)}
      {routes[3] && renderTab(routes[3], 3)}
    </View>
  );
}

export default function PersonalTabs() {
  const client = useClient();
  const unread = useQuery({
    queryKey: ["unread-notifications"],
    queryFn: client.readUnread,
    refetchInterval: 5000,
  });

  return (
    <Tabs
      screenOptions={{ headerShown: false, animation: "fade" }}
      tabBar={(props) => <NexPayTabBar {...props} />}
    >
      <Tabs.Screen name="wallet" options={{ title: "Home" }} />
      <Tabs.Screen name="history" options={{ title: "History" }} />
      <Tabs.Screen
        name="notifications"
        options={{
          title: "Notices",
          tabBarBadge: unread.data?.count || undefined,
        }}
      />
      <Tabs.Screen name="profile" options={{ title: "Profile" }} />
    </Tabs>
  );
}

const styles = StyleSheet.create({
  bar: {
    flexDirection: "row",
    alignItems: "flex-end",
    backgroundColor: palette.card,
    borderTopWidth: 1,
    borderTopColor: palette.borderSubtle,
    paddingTop: spacing.sm,
    paddingHorizontal: spacing.xs,
  },
  tabItem: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    gap: 3,
    minHeight: 54,
    paddingVertical: 2,
  },
  tabPressed: {
    opacity: 0.78,
  },
  iconWrap: {
    paddingHorizontal: 14,
    paddingVertical: 5,
    borderRadius: radii.pill,
    position: "relative",
    alignItems: "center",
    justifyContent: "center",
  },
  activePill: {
    position: "absolute",
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: palette.brandSoft,
    borderRadius: radii.pill,
  },
  tabLabel: {
    ...typography.caption,
    fontSize: 11,
    color: palette.inkSecondary,
  },
  tabLabelActive: {
    ...typography.captionBold,
    fontSize: 11,
    color: palette.brandDeep,
  },
  badge: {
    position: "absolute",
    top: -2,
    right: 4,
    minWidth: 18,
    height: 18,
    borderRadius: radii.pill,
    backgroundColor: palette.dangerFg,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 4,
    borderWidth: 1.5,
    borderColor: palette.card,
  },
  badgeText: {
    ...typography.captionBold,
    fontSize: 10,
    color: palette.onDark,
  },
  scanSlot: {
    flex: 1,
    alignItems: "center",
    justifyContent: "flex-end",
    gap: 3,
    marginTop: -8,
  },
  scanButton: {
    width: 46,
    height: 46,
    borderRadius: 15,
    backgroundColor: palette.brandDeep,
    alignItems: "center",
    justifyContent: "center",
  },
  scanPressed: {
    opacity: 0.9,
    transform: [{ scale: 0.94 }],
  },
  scanLabel: {
    ...typography.captionBold,
    fontSize: 11,
    color: palette.brandDeep,
  },
});
