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

export const lightTheme = createLightTheme(brand);
export const darkTheme = createDarkTheme(brand);
