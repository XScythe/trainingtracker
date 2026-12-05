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
  "node:sqlite",
  "sqlite",
  "sqlite3",
  "bun:*",
  "better-sqlite3",
  "libsql",
  "@libsql/*",
  "pg",
  "mysql2",
];

const dynamicForbidden =
  "^(react(\\/.*)?|react-native(-.*)?(\\/.*)?|expo(-.*)?(\\/.*)?|@expo\\/.*|drizzle-(orm|kit)(\\/.*)?|node:sqlite|sqlite3?|bun:.*|better-sqlite3|libsql|@libsql\\/.*|pg|mysql2|.*\\/(data|db|database)(\\/.*)?)$";

module.exports = tseslint.config(
  {
    ignores: [
      "node_modules/",
      ".expo/",
      "dist/",
      "android/",
      "ios/",
      "coverage/",
      "factory/",
      ".agents/",
      ".drizzle-check-*/",
      ".drizzle-declared-*/",
    ],
  },
  ...tseslint.configs.recommended,
  {
    files: ["src/domain/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector: `ImportExpression[source.value=/${dynamicForbidden}/]`,
          message: "The domain layer must not import React, Expo, or the app data API.",
        },
      ],
      "no-restricted-imports": ["error", { patterns: forbiddenInDomain }],
    },
  },
  {
    files: ["**/*.js"],
    rules: { "@typescript-eslint/no-require-imports": "off" },
  },
);
