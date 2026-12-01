/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      fontFamily: { sans: ["Pretendard Variable", "Pretendard", "Apple SD Gothic Neo", "system-ui", "sans-serif"] },
      fontSize: { "2xs": ["11px", "16px"], xs: ["12px", "18px"], sm: ["14px", "21px"], base: ["15px", "23px"] },
      colors: {
        canvas: "#F6F6F3",
        ink: { DEFAULT: "#1B1D1C", 2: "#454A47", 3: "#545D56", 4: "#646D66" },
        line: { DEFAULT: "#E7E6E1", strong: "#D9D8D2" },
        brand: { DEFAULT: "#1D5F3A", 600: "#174D2F", 50: "#EEF4F0", 100: "#DCE9E0" },
        night: { DEFAULT: "#191D1B", 2: "#222825", 3: "#2D3430" },
        good: { DEFAULT: "#2F7A4F", bg: "#ECF5EF" },
        warn: { DEFAULT: "#9A5B0B", bg: "#FBF3E4" },
        bad: { DEFAULT: "#B42318", bg: "#FCEEEC" },
        info: { DEFAULT: "#2457A6", bg: "#EDF2FB" },
        before: "#C0843A",
        after: "#0F7A4A",
      },
      boxShadow: {
        card: "0 1px 2px rgba(16,24,20,0.04), 0 0 0 1px rgba(16,24,20,0.02)",
        pop: "0 8px 24px -6px rgba(16,24,20,0.16), 0 2px 6px rgba(16,24,20,0.06)",
      },
      borderRadius: { xl: "10px" },
    },
  },
  plugins: [],
};
