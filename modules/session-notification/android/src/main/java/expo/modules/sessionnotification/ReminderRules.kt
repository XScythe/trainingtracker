package expo.modules.sessionnotification

import java.util.Calendar
import java.util.GregorianCalendar
import java.util.Locale
import java.util.TimeZone

/** A notification that comes later than this after the workout's own time, as after a restart, is not worth showing. */
internal const val LATE_MS = 30 * 60_000L

/** The state of workout-reminder.ts, field for field. */
internal data class Reminder(
  val workoutTemplateId: String,
  val title: String,
  val text: String,
  val link: String,
  val time: Int,
  val minutesBefore: Int,
  val days: List<String>,
)

/** What the phone reminds of. `shownFor` is the day it last did so for, which it does once. */
internal data class HeldReminder(val reminder: Reminder, val shownFor: String? = null)

internal data class PushBack(val workoutTemplateId: String, val day: String)

/** `time` minutes after midnight on `day`, by the clock of `zone`. An hour the clocks leave out is the one after it. */
internal fun momentOf(day: String, time: Int, zone: TimeZone): Long {
  val (year, month, date) = day.split("-").map(String::toInt)
  return GregorianCalendar(zone, Locale.ROOT).apply {
    clear()
    set(year, month - 1, date, time / 60, time % 60)
  }.timeInMillis
}

internal fun dayOf(moment: Long, zone: TimeZone): String {
  val calendar = GregorianCalendar(zone, Locale.ROOT).apply { timeInMillis = moment }
  return textOf(calendar)
}

internal fun dayAfter(day: String): String {
  val (year, month, date) = day.split("-").map(String::toInt)
  // Reckoned in UTC, where every day has 24 hours.
  val calendar = GregorianCalendar(TimeZone.getTimeZone("UTC"), Locale.ROOT).apply {
    clear()
    set(year, month - 1, date + 1)
  }
  return textOf(calendar)
}

private fun textOf(calendar: Calendar) = String.format(
  Locale.ROOT,
  "%04d-%02d-%02d",
  calendar.get(Calendar.YEAR),
  calendar.get(Calendar.MONTH) + 1,
  calendar.get(Calendar.DATE),
)

private fun Reminder.workoutAt(day: String, zone: TimeZone) = momentOf(day, time, zone)

private fun Reminder.remindsAt(day: String, zone: TimeZone) = workoutAt(day, zone) - minutesBefore * 60_000L

/** Days it has not reminded of yet. */
private val HeldReminder.daysLeft: List<String>
  get() = reminder.days.filter { shownFor == null || it > shownFor }

/** What to hold for a reminder the app gives: a day already reminded of stays so, unless it is now another workout or time. */
internal fun held(before: HeldReminder?, reminder: Reminder): HeldReminder =
  HeldReminder(reminder, before?.shownFor.takeIf { before?.reminder?.sameMoments(reminder) == true })

private fun Reminder.sameMoments(other: Reminder) =
  workoutTemplateId == other.workoutTemplateId && title == other.title && time == other.time && minutesBefore == other.minutesBefore

/** Whether the notification on the screen, if any, still says what is planned. */
internal fun HeldReminder.stillStands(): Boolean = shownFor != null && reminder.days.firstOrNull() == shownFor

/** The day to remind of now; null while it is too early or already too late for any. */
internal fun HeldReminder.dueDay(now: Long, zone: TimeZone): String? =
  daysLeft.lastOrNull { reminder.remindsAt(it, zone) <= now && now < reminder.workoutAt(it, zone) + LATE_MS }

/** When the next reminder comes; null for none. */
internal fun HeldReminder.nextAt(now: Long, zone: TimeZone): Long? = daysLeft.map { reminder.remindsAt(it, zone) }.filter { it > now }.minOrNull()

/**
 * The alarm for what the app gives. One whose moment has just passed may be about to go off, as Android lets it be some minutes late:
 * setting the next in its place would lose it.
 */
internal fun reminderAlarm(before: HeldReminder?, after: HeldReminder, now: Long, zone: TimeZone): AlarmChange {
  val due = after.dueDay(now, zone)
  if (due != null && before?.reminder?.sameMoments(after.reminder) == true && due in before.daysLeft) return AlarmChange.Leave
  return after.nextAt(now, zone)?.let { AlarmChange.Set(it) } ?: AlarmChange.Cancel
}

/** The workout of `day` a day later, or tomorrow when the notification stood until past its day; the days after that one stay. */
internal fun HeldReminder.pushedBack(day: String, today: String): Pair<HeldReminder, PushBack> {
  val to = dayAfter(maxOf(day, today))
  return copy(reminder = reminder.copy(days = listOf(to) + reminder.days.filter { it > to })) to PushBack(reminder.workoutTemplateId, to)
}
