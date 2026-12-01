import { webDarkTheme as dark, webLightTheme as theme } from "@fluentui/react-components";

/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: theme.fontFamilyBase },
      fontSize: {
        "2xs": [theme.fontSizeBase200, theme.lineHeightBase200],
        xs: [theme.fontSizeBase200, theme.lineHeightBase200],
        sm: [theme.fontSizeBase300, theme.lineHeightBase300],
        base: [theme.fontSizeBase400, theme.lineHeightBase400],
        lg: [theme.fontSizeBase500, theme.lineHeightBase500],
        xl: [theme.fontSizeBase600, theme.lineHeightBase600],
        "2xl": [theme.fontSizeHero700, theme.lineHeightHero700],
        "3xl": [theme.fontSizeHero800, theme.lineHeightHero800],
        "4xl": [theme.fontSizeHero900, theme.lineHeightHero900],
      },
      colors: {
        white: theme.colorNeutralBackground1,
        canvas: theme.colorNeutralBackground2,
        subtle: theme.colorNeutralBackground3,
        ink: {
          DEFAULT: theme.colorNeutralForeground1,
          2: theme.colorNeutralForeground2,
          3: theme.colorNeutralForeground3,
          4: theme.colorNeutralForeground4,
        },
        line: { DEFAULT: theme.colorNeutralStroke2, strong: theme.colorNeutralStroke1 },
        brand: {
          DEFAULT: theme.colorBrandBackground, 600: theme.colorBrandBackgroundHover,
          50: theme.colorBrandBackground2, 100: theme.colorBrandStroke2,
        },
        night: { DEFAULT: dark.colorNeutralBackground2, 2: dark.colorNeutralBackground1, 3: dark.colorNeutralBackground4 },
        good: { DEFAULT: theme.colorPaletteGreenForeground2, bg: theme.colorPaletteGreenBackground1 },
        warn: { DEFAULT: theme.colorPaletteMarigoldForeground2, bg: theme.colorPaletteMarigoldBackground1 },
        bad: { DEFAULT: theme.colorPaletteRedForeground2, bg: theme.colorPaletteRedBackground1 },
        info: { DEFAULT: theme.colorBrandForeground2, bg: theme.colorBrandBackground2 },
        before: theme.colorPaletteMarigoldForeground3,
        after: theme.colorBrandBackground,
      },
      boxShadow: { card: theme.shadow4, pop: theme.shadow16 },
      borderRadius: {
        sm: theme.borderRadiusSmall, DEFAULT: theme.borderRadiusMedium, md: theme.borderRadiusMedium,
        lg: theme.borderRadiusLarge, xl: theme.borderRadiusXLarge, "2xl": theme.borderRadius2XLarge,
      },
    },
  },
  plugins: [],
};
