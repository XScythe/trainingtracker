import { writeFileSync } from "node:fs";
import { join } from "node:path";

/** The ding of a rest's end, made here and not taken from anywhere: `bun scripts/generate-rest-sound.ts` writes it. */
const FILE = join(import.meta.dir, "../modules/session-notification/android/src/main/res/raw/session_notification_ding.wav");

const RATE = 22_050;
const SECONDS = 0.7;
/** Of the full scale: heard over the gym's music and not over a conversation. */
const LOUDNESS = 0.55;
/** A small bell: its note and two higher ones, which fade sooner. */
const PARTIALS = [
  { hertz: 1318.5, level: 1, fadesIn: 0.16 },
  { hertz: 2637, level: 0.35, fadesIn: 0.09 },
  { hertz: 3951, level: 0.12, fadesIn: 0.04 },
];
/** The strike, without a click, and the last of it, down to nothing. */
const ATTACK = 0.004;
const RELEASE = 0.05;

const samples = Int16Array.from({ length: Math.round(RATE * SECONDS) }, (_, i) => {
  const at = i / RATE;
  const edges = Math.min(1, at / ATTACK, (SECONDS - at) / RELEASE);
  const tone = PARTIALS.reduce(
    (sum, { hertz, level, fadesIn }) => sum + level * Math.exp(-at / fadesIn) * Math.sin(2 * Math.PI * hertz * at),
    0,
  );
  const whole = PARTIALS.reduce((sum, { level }) => sum + level, 0);
  return Math.round((tone / whole) * edges * LOUDNESS * 32_767);
});

const header = Buffer.alloc(44);
header.write("RIFF", 0);
header.writeUInt32LE(36 + samples.byteLength, 4);
header.write("WAVEfmt ", 8);
header.writeUInt32LE(16, 16);
header.writeUInt16LE(1, 20);
header.writeUInt16LE(1, 22);
header.writeUInt32LE(RATE, 24);
header.writeUInt32LE(RATE * 2, 28);
header.writeUInt16LE(2, 32);
header.writeUInt16LE(16, 34);
header.write("data", 36);
header.writeUInt32LE(samples.byteLength, 40);
writeFileSync(FILE, Buffer.concat([header, Buffer.from(samples.buffer)]));
