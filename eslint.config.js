const tseslint = require("typescript-eslint");

const forbiddenInDomain = [
  "react",
  "react/*",
  "react-native",
  "react-native/*",
  "react-native-*",
  "expo",
  "expo-*",
  "expo/*",
  "@expo/*",
  "drizzle-orm",
  "drizzle-orm/*",
  "drizzle-kit",
  "**/data",
  "**/data/*",
  "**/db",
  "**/db/*",
  "**/database",
  "**/database/*",
];

module.exports = tseslint.config(
  { ignores: ["node_modules/", ".expo/", "dist/", "android/", "ios/", "coverage/", "factory/", ".agents/"] },
  ...tseslint.configs.recommended,
  {
    files: ["src/domain/**/*.{ts,tsx}"],
    rules: {
      "no-restricted-imports": ["error", { patterns: forbiddenInDomain }],
    },
  },
  {
    files: ["**/*.js"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
);
