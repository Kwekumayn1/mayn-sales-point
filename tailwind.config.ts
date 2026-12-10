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
        // Black & red "chrome" theme (matches the login page)
        ink: "#121216",
        indigo: { DEFAULT: "#16161B", light: "#2B2B33" },
        gold: { DEFAULT: "#E5172F", dark: "#B5001A" },
        leaf: "#0E9F6E",
        line: "#ECE3E5",
        paper: "#FFF4F5",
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
