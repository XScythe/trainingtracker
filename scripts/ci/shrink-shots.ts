// Rewrites the PNGs under a folder with 256 colours, which makes the journey's screenshots about 70% smaller. The app's
// screens look the same; photos show slight bands. They stay PNGs, so what reads them needs no change.
// Usage: bun scripts/ci/shrink-shots.ts <dir>
import { existsSync, readdirSync } from "node:fs";
import path from "node:path";

/** The bytes of all the PNGs, before and after. A picture that cannot be read, or would not get smaller, stays as it is. */
export async function shrinkShots(dir: string): Promise<{ before: number; after: number }> {
  const files = readdirSync(dir, { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".png"));
  const sizes = await Promise.all(
    files.map(async (name) => {
      const file = path.join(dir, name);
      const original = await Bun.file(file).bytes();
      try {
        const small = await new Bun.Image(original).png({ palette: true, compressionLevel: 9 }).bytes();
        if (small.length < original.length) {
          await Bun.write(file, small);
          return { before: original.length, after: small.length };
        }
      } catch (error) {
        console.error(`${name} stays as it is: ${error}`);
      }
      return { before: original.length, after: original.length };
    }),
  );
  return sizes.reduce((sum, { before, after }) => ({ before: sum.before + before, after: sum.after + after }), { before: 0, after: 0 });
}

if (import.meta.main) {
  const dir = process.argv[2];
  if (!dir) throw new Error("usage: bun scripts/ci/shrink-shots.ts <dir>");
  // A shard whose build or emulator failed took none.
  if (existsSync(dir)) {
    const { before, after } = await shrinkShots(dir);
    console.log(`Screenshots: ${(before / 1e6).toFixed(1)} MB, now ${(after / 1e6).toFixed(1)} MB`);
  }
}
