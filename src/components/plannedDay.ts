import {
  clockText,
  daysBetween,
  startOf,
  WEEKDAYS,
  weekdaysFrom,
  type Day,
  type FirstWeekday,
  type Reminder,
  type TrainingDays,
} from "../domain/training-days";

const written = (day: Day, options: Intl.DateTimeFormatOptions) => new Date(startOf(day)).toLocaleDateString("en-GB", options);
const shortDate = (day: Day) => written(day, { weekday: "short", day: "numeric", month: "short" }).replace(",", "");

/** A day of the coming week by its weekday, e.g. "Wed"; one further off, which that would mistake for this week's, with its date. */
export const weekdayText = (day: Day, today: Day): string =>
  daysBetween(today, day) < 7 ? written(day, { weekday: "short" }) : shortDate(day);

/** "Today", "Tomorrow", or the weekday. */
export function dayText(day: Day, today: Day): string {
  const ahead = daysBetween(today, day);
  return ahead === 0 ? "Today" : ahead === 1 ? "Tomorrow" : weekdayText(day, today);
}

/** In full, e.g. "Wednesday 30 December". */
export const fullDayText = (day: Day): string => written(day, { weekday: "long", day: "numeric", month: "long" }).replace(",", "");

/** Training Days in a line, e.g. "Mon, Wed, Fri · 18:00". */
export const trainingDaysText = ({ weekdays, time }: TrainingDays, first: FirstWeekday): string =>
  `${
    weekdays.length === 7
      ? "Every day"
      : weekdaysFrom(first)
          .filter((day) => weekdays.includes(day))
          .map((day) => WEEKDAYS[day]!.slice(0, 3))
          .join(", ")
  } · ${clockText(time)}`;

export const REMINDER_TEXT: Record<Reminder, string> = {
  off: "Off",
  "at-time": "At the time",
  "30m": "30 min before",
  "1h": "1 h before",
  "2h": "2 h before",
  "3h": "3 h before",
};
