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
      fontSize: Object.fromEntries(
        Object.entries(tokens.fontSize).map(([name, [size, lineHeight]]) => [
          name,
          [size, { lineHeight, letterSpacing: tokens.letterSpacing[name] ?? "0px" }],
        ]),
      ),
      fontFamily: Object.fromEntries(Object.entries(tokens.fontFamily).map(([name, family]) => [name, [family]])),
      borderRadius: tokens.radius,
    },
  },
  plugins: [],
};
