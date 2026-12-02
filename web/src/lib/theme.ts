import { createDarkTheme, createLightTheme, type BrandVariants } from "@fluentui/react-components";

// Deep terracotta for primary actions, selection, and keyboard focus.
const brand: BrandVariants = {
  10: "#1B0F0A",
  20: "#2B160E",
  30: "#3B2015",
  40: "#4E2A1B",
  50: "#603323",
  60: "#703D2A",
  70: "#80432F",
  80: "#914B35",
  90: "#A65D44",
  100: "#C48468",
  110: "#D1987E",
  120: "#DEAD95",
  130: "#E7BEA9",
  140: "#EACFBE",
  150: "#F4DECF",
  160: "#FBEEE5",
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

const controlCorners = {
  borderRadiusSmall: "2px",
  borderRadiusMedium: "2px",
  borderRadiusLarge: "3px",
  borderRadiusXLarge: "4px",
  borderRadius2XLarge: "4px",
};

// Sand surfaces and warm graphite text for the workspace.
const lightSurfaces = {
  colorNeutralBackground2: "#F7F2EA",
  colorNeutralBackground3: "#EFE7DC",
  colorNeutralForeground1: "#29211D",
  colorNeutralForeground2: "#413630",
  colorNeutralForeground3: "#57483F",
  colorNeutralForeground4: "#6F5D51",
  colorNeutralStroke1: "#D8CBBE",
  colorNeutralStroke2: "#E8DED3",
  colorNeutralStrokeAccessible: "#6F5D51",
};

export const lightTheme = { ...createLightTheme(brand), ...lightSurfaces, ...typography, ...controlCorners };
export const darkTheme = { ...createDarkTheme(brand), ...typography, ...controlCorners };
