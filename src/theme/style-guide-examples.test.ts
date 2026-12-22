// test-inputs: docs/design
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

const guide = fs.readFileSync(path.resolve(__dirname, "../../docs/design/style-guide.md"), "utf8");

/** The part of each `tsx` sample that shows what to do: everything before its "Don't". */
const doSamples = (markdown: string) =>
  [...markdown.matchAll(/```tsx\n([\s\S]*?)```/g)].map(([, code = ""]) => code.split("// Don't")[0] ?? "");

/** The text of each `footer={…}` in a sample, braces matched. */
const footers = (sample: string) =>
  [...sample.matchAll(/footer=\{/g)].map(({ index }) => {
    let depth = 0;
    let end = index + "footer=".length;
    do {
      if (sample[end] === "{") depth += 1;
      if (sample[end] === "}") depth -= 1;
      end += 1;
    } while (depth > 0 && end < sample.length);
    return sample.slice(index, end);
  });

const PRIMARY = 'variant="primary"';

/**
 * The samples that present a primary action, in a `Screen`'s footer or in a comment saying "primary", yet show only
 * Buttons that would render as something else.
 */
const withoutPrimary = (markdown: string) =>
  doSamples(markdown).flatMap((sample) => [
    ...footers(sample).filter((footer) => !footer.includes(PRIMARY)),
    ...(/\/\/.*\bprimary\b/.test(sample) && !sample.includes(PRIMARY) ? [sample] : []),
  ]);

const sample = (code: string) => `\`\`\`tsx\n${code}\n\`\`\`\n`;

describe("the style guide's primary actions", () => {
  it("has a sample with a footer to check", () => {
    expect(doSamples(guide).flatMap(footers).length).toBeGreaterThan(0);
  });

  it("show Button variant primary, which gives the accent and the haptic", () => {
    expect(withoutPrimary(guide)).toEqual([]);
  });

  it.each([
    ["a default Button in a footer", '<Screen footer={<Button label="Save" onPress={save} />}>…</Screen>'],
    ["a footer over several lines", '<Screen\n  footer={\n    <Button label="Save" onPress={() => save({ id })} />\n  }\n/>'],
    ["a footer of two quiet Buttons", '<Screen footer={<><Button label="A" /><Button variant="secondary" label="B" /></>} />'],
    ["a danger Button as the footer", '<Screen footer={<Button variant="danger" label="Discard" />} />'],
    ["a comment naming the primary action", '// Do: the primary action.\n<Button label="Record set" onPress={record} />'],
    ["a primary Button outside the footer", '<Screen footer={<Button label="Save" />}><Button variant="primary" /></Screen>'],
  ])("would catch %s", (_, code) => {
    expect(withoutPrimary(sample(code))).not.toEqual([]);
  });

  it.each([
    ["a primary Button beside a secondary one", '<Screen footer={<><Button label="A" /><Button variant="primary" label="B" /></>} />'],
    ["what a Don't shows", '// Don\'t: the primary action nowhere.\n<Screen footer={<Button label="A" />} />'],
  ])("passes %s", (_, code) => {
    expect(withoutPrimary(sample(code))).toEqual([]);
  });
});
