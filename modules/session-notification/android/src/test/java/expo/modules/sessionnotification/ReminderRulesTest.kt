package expo.modules.sessionnotification

import java.util.TimeZone
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

private const val MINUTE = 60_000L
private const val HOUR = 60 * MINUTE

private const val MON = "2026-12-28"
private const val TUE = "2026-12-29"
private const val WED = "2026-12-30"
private const val FRI = "2027-01-01"

class ReminderRulesTest {
  private val berlin = TimeZone.getTimeZone("Europe/Berlin")
  private val upper = Reminder("upper", "Upper A at 18:00", "5 Exercises", "app://start", 18 * 60, 60, listOf(MON, WED, FRI))
  private val held = HeldReminder(upper)

  private fun at(day: String, hour: Int, minute: Int = 0, zone: TimeZone = berlin) = momentOf(day, hour * 60 + minute, zone)

  @Test
  fun `a time of day is by the clock of the place`() {
    // Berlin is an hour ahead of UTC in winter, New York five hours behind.
    assertEquals(1_798_477_200_000, momentOf(MON, 18 * 60, berlin))
    assertEquals(6 * HOUR, momentOf(MON, 18 * 60, TimeZone.getTimeZone("America/New_York")) - momentOf(MON, 18 * 60, berlin))
  }

  @Test
  fun `a clock change keeps the time of day, and moves an hour it leaves out to the next`() {
    // Summer time starts at 02:00 on 29 March 2026.
    assertEquals(23 * HOUR, at("2026-03-29", 18) - at("2026-03-28", 18))
    assertEquals(at("2026-03-29", 3, 30), at("2026-03-29", 2, 30))
  }

  @Test
  fun `days follow each other over a month, a year and a clock change`() {
    assertEquals(FRI, dayAfter("2026-12-31"))
    assertEquals("2028-02-29", dayAfter("2028-02-28"))
    assertEquals("2026-03-30", dayAfter("2026-03-29"))
    assertEquals(MON, dayOf(at(MON, 23, 59), berlin))
    assertEquals(TUE, dayOf(at(TUE, 0), berlin))
  }

  @Test
  fun `the next alarm is the time before the first day still ahead`() {
    assertEquals(at(MON, 17), held.nextAt(at(MON, 12), berlin))
    assertEquals(at(WED, 17), held.nextAt(at(MON, 17), berlin))
    assertNull(held.nextAt(at(FRI, 17), berlin))
  }

  @Test
  fun `one before a workout early in the morning comes the evening before`() {
    val early = HeldReminder(upper.copy(time = 60, minutesBefore = 180))
    assertEquals(at("2026-12-27", 22), early.nextAt(at("2026-12-27", 12), berlin))
  }

  @Test
  fun `it is due from its moment until a little after the workout's time`() {
    assertNull(held.dueDay(at(MON, 16, 59), berlin))
    assertEquals(MON, held.dueDay(at(MON, 17), berlin))
    assertEquals(MON, held.dueDay(at(MON, 18, 29), berlin))
    assertNull(held.dueDay(at(MON, 18, 30), berlin))
  }

  @Test
  fun `it comes once a day`() {
    val shown = held.copy(shownFor = MON)
    assertNull(shown.dueDay(at(MON, 17, 5), berlin))
    assertEquals(at(WED, 17), shown.nextAt(at(MON, 17, 5), berlin))
    assertEquals(WED, shown.dueDay(at(WED, 17), berlin))
  }

  @Test
  fun `the app saying the same again does not bring it back, another time of day does`() {
    val shown = held.copy(shownFor = MON)
    assertEquals(MON, held(shown, upper.copy(text = "6 Exercises")).shownFor)
    assertNull(held(shown, upper.copy(time = 20 * 60, title = "Upper A at 20:00")).shownFor)
    assertNull(held(shown, upper.copy(workoutTemplateId = "lower")).shownFor)
    assertNull(held(null, upper).shownFor)
  }

  @Test
  fun `the notification stands for as long as its day is the planned one`() {
    val shown = held.copy(shownFor = MON)
    assertTrue(shown.stillStands())
    assertFalse(held(shown, upper.copy(days = listOf(TUE, WED))).stillStands())
    assertFalse(held.stillStands())
  }

  @Test
  fun `an alarm that is only a little late is left alone`() {
    val late = at(MON, 17, 3)
    assertEquals(AlarmChange.Leave, reminderAlarm(held, held, late, berlin))
    assertEquals(AlarmChange.Leave, reminderAlarm(held, HeldReminder(upper.copy(days = upper.days + "2027-01-04")), late, berlin))
    assertEquals(AlarmChange.Set(at(WED, 17)), reminderAlarm(HeldReminder(upper.copy(days = listOf(WED))), held, late, berlin))
    // One the app gives only now had no alarm: it is not set in the past.
    assertEquals(AlarmChange.Set(at(WED, 17)), reminderAlarm(null, held, late, berlin))
    assertEquals(AlarmChange.Set(at(MON, 17)), reminderAlarm(held, held, at(MON, 12), berlin))
    assertEquals(AlarmChange.Cancel, reminderAlarm(held, held, at("2027-02-01", 12), berlin))
  }

  @Test
  fun `a push-back moves the one day and reminds of it again`() {
    val (after, pushBack) = held.copy(shownFor = MON).pushedBack(MON, today = MON)
    assertEquals(PushBack("upper", TUE), pushBack)
    assertEquals(listOf(TUE, WED, FRI), after.reminder.days)
    assertEquals(at(TUE, 17), after.nextAt(at(MON, 17, 10), berlin))
  }

  @Test
  fun `a push-back onto the next day planned takes its place`() {
    val daily = HeldReminder(upper.copy(days = listOf(MON, TUE, WED)), shownFor = MON)
    assertEquals(listOf(TUE, WED), daily.pushedBack(MON, today = MON).first.reminder.days)
  }

  @Test
  fun `a push-back pressed the day after goes to the next, not to today`() {
    assertEquals(WED, held.copy(shownFor = MON).pushedBack(MON, today = TUE).second.day)
  }

  @Test
  fun `it is read back as it was written`() {
    for (written in listOf(held, held.copy(shownFor = MON))) assertEquals(written, ReminderJson.read(ReminderJson.write(written)))
    val pushBack = PushBack("upper", TUE)
    assertEquals(pushBack, ReminderJson.readPushBack(ReminderJson.writePushBack(pushBack)))
  }
}
