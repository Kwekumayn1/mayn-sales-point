import type { Config } from "tailwindcss";

const config: Config = {
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}",
  ],
  theme: {
    extend: {
      colors: {
        // Theme colours come from CSS variables (see app/globals.css), so the
        // theme picker can switch the whole site. "gold" is the main accent.
        ink: "rgb(var(--c-ink) / <alpha-value>)",
        indigo: {
          DEFAULT: "rgb(var(--c-indigo) / <alpha-value>)",
          light: "rgb(var(--c-indigo-light) / <alpha-value>)",
        },
        gold: {
          DEFAULT: "rgb(var(--c-gold) / <alpha-value>)",
          dark: "rgb(var(--c-gold-dark) / <alpha-value>)",
        },
        leaf: "rgb(var(--c-leaf) / <alpha-value>)",
        line: "rgb(var(--c-line) / <alpha-value>)",
        paper: "rgb(var(--c-paper) / <alpha-value>)",
        // Small labels on dark chrome follow the theme
        red: { 200: "rgb(var(--c-label) / <alpha-value>)" },
      },
      fontFamily: {
        display: [
          "-apple-system", "BlinkMacSystemFont", "SF Pro Display", "SF Pro Text",
          "Helvetica Neue", "Segoe UI", "Roboto", "Arial", "sans-serif",
        ],
        body: [
          "-apple-system", "BlinkMacSystemFont", "SF Pro Text", "SF Pro Display",
          "Helvetica Neue", "Segoe UI", "Roboto", "Arial", "sans-serif",
        ],
      },
      borderRadius: { pill: "999px" },
    },
  },
  plugins: [],
};
export default config;
