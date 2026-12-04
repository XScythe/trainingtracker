import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

async function lintDomain(code: string, filePath = "src/domain/example.ts", ruleId = "no-restricted-imports") {
  const eslint = new ESLint({ cwd: process.cwd() });
  const [result] = await eslint.lintText(code, { filePath });
  return result.messages.filter((m) => m.ruleId === ruleId);
}

describe("domain layer import boundary", () => {
  it.each([
    "react",
    "react-native",
    "expo-router",
    "expo-sqlite",
    "drizzle-orm",
    "drizzle-orm/expo-sqlite",
    "../data/client",
    "../db",
  ])("fails when importing %s", async (mod) => {
    const messages = await lintDomain(`import x from "${mod}";\nexport const y = x;\n`);
    expect(messages).toHaveLength(1);
  });

  it.each(["react", "expo-sqlite", "../data/client", "../db", "node:sqlite"])(
    "fails on dynamic import of %s",
    async (mod) => {
      const code = `export const y = () => import("${mod}");\n`;
      expect(await lintDomain(code, "src/domain/example.ts", "no-restricted-syntax")).toHaveLength(1);
    },
  );

  it("fails on static node:sqlite import", async () => {
    expect(await lintDomain(`import x from "node:sqlite";\nexport const y = x;\n`)).toHaveLength(1);
  });

  it("fails on static react import in .mts files", async () => {
    expect(
      await lintDomain(`import x from "react";\nexport const y = x;\n`, "src/domain/example.mts"),
    ).toHaveLength(1);
  });

  it("allows pure imports", async () => {
    expect(await lintDomain(`import { a } from "./other";\nexport const y = a;\n`)).toHaveLength(0);
  });
});
