import { ESLint } from "eslint";
import { describe, expect, it } from "vitest";

async function lintDomain(code: string) {
  const eslint = new ESLint({ cwd: process.cwd() });
  const [result] = await eslint.lintText(code, { filePath: "src/domain/example.ts" });
  return result.messages.filter((m) => m.ruleId === "no-restricted-imports");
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

  it("allows pure imports", async () => {
    expect(await lintDomain(`import { a } from "./other";\nexport const y = a;\n`)).toHaveLength(0);
  });
});
