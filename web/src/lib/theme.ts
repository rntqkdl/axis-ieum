import { createDarkTheme, createLightTheme, type BrandVariants } from "@fluentui/react-components";

// Toss Blue (https://brand.toss.im/) is the base for Fluent's interaction shades.
const brand: BrandVariants = {
  10: "#000A1A",
  20: "#001638",
  30: "#002257",
  40: "#002F78",
  50: "#003C99",
  60: "#0048B8",
  70: "#0057DE",
  80: "#0064FF",
  90: "#2980FF",
  100: "#4892FF",
  110: "#60A0FF",
  120: "#78ADFF",
  130: "#96BFFF",
  140: "#B5D2FF",
  150: "#D1E3FF",
  160: "#EAF2FF",
};

const typography = {
  fontFamilyBase: '"Pretendard Variable", "Apple SD Gothic Neo", "Noto Sans KR", "Malgun Gothic", system-ui, sans-serif',
  fontSizeBase200: "0.8125rem",
  lineHeightBase200: "1.25rem",
  fontSizeBase300: "0.9375rem",
  lineHeightBase300: "1.4375rem",
  fontSizeBase400: "1rem",
  lineHeightBase400: "1.5625rem",
};

export const lightTheme = { ...createLightTheme(brand), ...typography };
export const darkTheme = { ...createDarkTheme(brand), ...typography };
