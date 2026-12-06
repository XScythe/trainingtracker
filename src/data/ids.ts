/** A random version 4 UUID; IDs only need to be unique on this device. */
export function randomUuid(): string {
  const hex = Array.from({ length: 16 }, (_, i) => {
    const byte = Math.floor(Math.random() * 256);
    return i === 6 ? (byte & 0x0f) | 0x40 : i === 8 ? (byte & 0x3f) | 0x80 : byte;
  }).map((b) => b.toString(16).padStart(2, "0"));
  return [hex.slice(0, 4), hex.slice(4, 6), hex.slice(6, 8), hex.slice(8, 10), hex.slice(10)].map((g) => g.join("")).join("-");
}
