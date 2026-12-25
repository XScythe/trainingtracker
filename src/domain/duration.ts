const PARTS = [
  { seconds: 3600, short: "h", word: "hour" },
  { seconds: 60, short: "m", word: "minute" },
  { seconds: 1, short: "s", word: "second" },
] as const;

/** How many of each unit whole `seconds` are, those of none left out; no time at all is 0 seconds. */
function partsOf(seconds: number) {
  let left = seconds;
  const parts = PARTS.map(({ seconds: size, ...unit }) => {
    const count = Math.floor(left / size);
    left %= size;
    return { ...unit, count };
  });
  return seconds === 0 ? parts.slice(-1) : parts.filter(({ count }) => count > 0);
}

/** A length of time as its numbers with their units, e.g. 1 "m" and 25 "s": never "1:25", which reads as hours or as minutes. */
export const durationParts = (seconds: number) => partsOf(seconds).map(({ count, short }) => ({ count, unit: short }));

/** A length of time as the user reads it: "25s", "2m", "1m 25s" or "1h 5m". */
export const durationText = (seconds: number) =>
  durationParts(seconds)
    .map(({ count, unit }) => `${count}${unit}`)
    .join(" ");

/** The same for a screen reader, which would say "m" as metres: "1 minute 25 seconds". */
export const spokenDuration = (seconds: number) =>
  partsOf(seconds)
    .map(({ count, word }) => `${count} ${word}${count === 1 ? "" : "s"}`)
    .join(" ");

/** The time a Session has run, or ran for: whole minutes once there is one, as its seconds tell nothing. */
export const wholeMinutes = (seconds: number) => (seconds < 60 ? seconds : Math.floor(seconds / 60) * 60);
