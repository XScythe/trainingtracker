import { afterAll, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { shrinkShots } from "../../scripts/ci/shrink-shots";

const dir = mkdtempSync(path.join(tmpdir(), "shrink-shots-"));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

/** A 64 x 64 picture of few colours, as the app's screens are. BMP, because its bytes are simple to write. */
function screen(): Buffer {
  const pixels = Buffer.from(Array.from({ length: 64 * 64 }, (_, i) => [(i % 5) * 50, 120, (i % 3) * 80]).flat());
  const header = Buffer.alloc(54);
  header.write("BM");
  header.writeUInt32LE(54 + pixels.length, 2);
  header.writeUInt32LE(54, 10);
  header.writeUInt32LE(40, 14);
  header.writeInt32LE(64, 18);
  header.writeInt32LE(64, 22);
  header.writeUInt16LE(1, 26);
  header.writeUInt16LE(24, 28);
  return Buffer.concat([header, pixels]);
}

/** The same bytes for the same pixels, however the picture was stored. */
const pixelsOf = (picture: Uint8Array) => new Bun.Image(picture).png().bytes();

test("makes a screen's picture smaller with every pixel kept, and leaves what is no picture", async () => {
  const shot = path.join(dir, "home/takeScreenshot/train.png");
  mkdirSync(path.dirname(shot), { recursive: true });
  const original = await new Bun.Image(screen()).png({ compressionLevel: 0 }).bytes();
  writeFileSync(shot, original);
  writeFileSync(path.join(dir, "broken.png"), "not a picture");

  const { before, after } = await shrinkShots(dir);

  expect(after).toBeLessThan(before / 2);
  const small = readFileSync(shot);
  expect(small.length).toBeLessThan(original.length / 2);
  expect(await pixelsOf(small)).toEqual(await pixelsOf(original));
  expect(readFileSync(path.join(dir, "broken.png"), "utf8")).toBe("not a picture");
});
