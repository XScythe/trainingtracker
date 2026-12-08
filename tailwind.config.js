const tokens = require("./src/theme/tokens.json");

/** The tokens and the rules for using them are in docs/design/style-guide.md. */
/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{ts,tsx}", "./src/**/*.{ts,tsx}"],
  presets: [require("nativewind/preset")],
  theme: {
    // Replaces Tailwind's palette: only the semantic tokens exist.
    colors: tokens.colors,
    extend: {
      fontSize: tokens.fontSize,
      fontFamily: Object.fromEntries(Object.entries(tokens.fontFamily).map(([name, family]) => [name, [family]])),
      borderRadius: { card: tokens.cardRadius },
    },
  },
  plugins: [],
};
