import { useWindowDimensions } from "react-native";

/** The width a clock keeps while it runs, in dp at the usual text size: for one of less than a minute, of less than ten, and from there on. */
const WIDTHS = { seconds: 28, minutes: 56, more: 66 };

/** The least width of a clock in body text that reads `longest` seconds at most, so that what stands beside it holds still while it ticks. */
export function useClockWidth(longest: number, largestScale = Infinity): number {
  const scale = Math.min(useWindowDimensions().fontScale, largestScale);
  return (longest < 60 ? WIDTHS.seconds : longest < 600 ? WIDTHS.minutes : WIDTHS.more) * scale;
}
