import { Platform } from "react-native";

export const palette = {
  brandDeep: "#102E37",
  brandMid: "#1D525C",
  brandSoft: "#E3F3F1",
  brandMint: "#5FE0C2",
  brandMintDark: "#0F766E",
  brandMintSoft: "#EAFBF7",
  businessDeep: "#133642",
  businessMid: "#1E4E5D",

  canvas: "#F5F8F7",
  card: "#FFFFFF",
  subtle: "#EEF4F2",
  pressedSurface: "#E5EFECE6",

  inkPrimary: "#102830",
  inkSecondary: "#4E676C",
  inkTertiary: "#70878B",
  onDark: "#FFFFFF",
  onDarkMuted: "rgba(255, 255, 255, 0.76)",
  onDarkSubtle: "rgba(255, 255, 255, 0.14)",

  borderSubtle: "#E2ECE9",
  borderStrong: "#B8CCC8",
  borderFocus: "#1D525C",

  successFg: "#0E6F4E",
  successBg: "#E8F7F0",
  successBorder: "#B9E4D2",

  warningFg: "#9A5B00",
  warningBg: "#FEF4E5",
  warningBorder: "#F5D9A6",

  dangerFg: "#B42336",
  dangerBg: "#FDECEE",
  dangerBorder: "#F4C2C9",

  infoFg: "#1A5676",
  infoBg: "#EAF4FA",
  infoBorder: "#C2DFEE",

  neutralFg: "#455D62",
  neutralBg: "#EEF3F2",
  neutralBorder: "#D6E2DF",

  scannerBackdrop: "rgba(10, 26, 32, 0.72)",
  modalBackdrop: "rgba(16, 46, 55, 0.48)",
} as const;

export const fontFamilies = {
  regular: "PlusJakartaSans_400Regular",
  medium: "PlusJakartaSans_500Medium",
  semibold: "PlusJakartaSans_600SemiBold",
  bold: "PlusJakartaSans_700Bold",
  extrabold: "PlusJakartaSans_800ExtraBold",
} as const;

export const typography = {
  displayBalance: {
    fontFamily: fontFamilies.extrabold,
    fontSize: 34,
    lineHeight: 42,
    letterSpacing: -0.8,
    fontVariant: ["tabular-nums"] as "tabular-nums"[],
  },
  amountMedium: {
    fontFamily: fontFamilies.bold,
    fontSize: 28,
    lineHeight: 36,
    letterSpacing: -0.6,
    fontVariant: ["tabular-nums"] as "tabular-nums"[],
  },
  screenTitle: {
    fontFamily: fontFamilies.bold,
    fontSize: 24,
    lineHeight: 30,
    letterSpacing: -0.4,
  },
  sectionTitle: {
    fontFamily: fontFamilies.semibold,
    fontSize: 16,
    lineHeight: 22,
    letterSpacing: -0.1,
  },
  rowTitle: {
    fontFamily: fontFamilies.semibold,
    fontSize: 15,
    lineHeight: 21,
  },
  body: {
    fontFamily: fontFamilies.regular,
    fontSize: 15,
    lineHeight: 22,
  },
  bodyMedium: {
    fontFamily: fontFamilies.medium,
    fontSize: 15,
    lineHeight: 22,
  },
  label: {
    fontFamily: fontFamilies.semibold,
    fontSize: 14,
    lineHeight: 20,
  },
  caption: {
    fontFamily: fontFamilies.medium,
    fontSize: 12,
    lineHeight: 17,
  },
  captionBold: {
    fontFamily: fontFamilies.bold,
    fontSize: 12,
    lineHeight: 17,
  },
} as const;

export const spacing = {
  xs: 4,
  sm: 8,
  md: 12,
  lg: 16,
  xl: 20,
  xxl: 24,
  xxxl: 32,
} as const;

export const radii = {
  sm: 10,
  md: 14,
  lg: 18,
  xl: 24,
  pill: 999,
} as const;

export const elevation = {
  card: Platform.select({
    ios: {
      shadowColor: "#102E37",
      shadowOffset: { width: 0, height: 2 },
      shadowOpacity: 0.05,
      shadowRadius: 8,
    },
    android: {
      elevation: 1,
    },
    default: {},
  }),
  hero: Platform.select({
    ios: {
      shadowColor: "#102E37",
      shadowOffset: { width: 0, height: 8 },
      shadowOpacity: 0.16,
      shadowRadius: 16,
    },
    android: {
      elevation: 4,
    },
    default: {},
  }),
  floating: Platform.select({
    ios: {
      shadowColor: "#102E37",
      shadowOffset: { width: 0, height: 6 },
      shadowOpacity: 0.22,
      shadowRadius: 12,
    },
    android: {
      elevation: 6,
    },
    default: {},
  }),
} as const;
