package expo.modules.sessionnotification

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class SessionRulesTest {
  private val resting = held(null, session(), NOW)
  private val rest = resting.state.rest!!
  private val lifting = held(null, session(rest = null), NOW)

  private fun Held.tap(tap: Tap, untaken: List<Action> = emptyList(), now: Long = NOW) = tapped(tap, untaken, now)

  private val none = AlarmPlan(AlarmChange.Cancel, AlarmChange.Cancel)

  @Test
  fun `a paused rest holds, without alarms, however long`() {
    val (paused, action) = resting.tap(Tap.PauseRest(rest.startedAt))!!
    assertEquals(rest.copy(pausedAt = NOW), paused.state.rest)
    assertEquals(Action.RestChanged(rest.copy(pausedAt = NOW), NOW), action)
    assertEquals(none, alarmPlan(resting, paused, NOW))
    val late = rest.endsAt + 60_000
    assertFalse(paused.restIsOver(late))
    // Alarms that were already on their way.
    assertNull(paused.restEnded(rest.endsAt, announced = true, now = late))
    assertFalse(paused.restIsEnding(rest.endsAt, rest.endsAt - 10_000))
    // Shown first by an app started long after.
    val shown = held(null, paused.state, late)
    assertFalse(shown.restIsOver(late))
    assertEquals(none, alarmPlan(null, shown, late))
  }

  @Test
  fun `a rest that runs on has what was left of it, with its alarms anew`() {
    val (paused) = resting.tap(Tap.PauseRest(rest.startedAt))!!
    val later = NOW + 300_000
    val (after, action) = paused.tap(Tap.ContinueRest(rest.startedAt), now = later)!!
    assertEquals(rest.copy(endsAt = later + 90_000), after.state.rest)
    assertEquals(Action.RestChanged(after.state.rest, later), action)
    assertEquals(AlarmPlan(AlarmChange.Set(later + 90_000), AlarmChange.Set(later + 80_000)), alarmPlan(paused, after, later))
    assertNotNull(after.restEnded(later + 90_000, announced = true, now = later + 90_000))
  }

  @Test
  fun `a rest is paused and runs on once for a tap, and not once it is over`() {
    val (paused) = resting.tap(Tap.PauseRest(rest.startedAt))!!
    assertNull(paused.tap(Tap.PauseRest(rest.startedAt), now = NOW + 100))
    assertNull(resting.tap(Tap.ContinueRest(rest.startedAt)))
    assertNull(resting.tap(Tap.PauseRest(rest.startedAt), now = rest.endsAt))
  }

  @Test
  fun `starting the set takes the rest away, also a paused one`() {
    for (held in listOf(resting, resting.tap(Tap.PauseRest(rest.startedAt))!!.first)) {
      val (after, action) = held.tap(Tap.EndRest(rest.startedAt))!!
      assertNull(after.state.rest)
      assertEquals(Action.RestChanged(null, NOW), action)
      assertEquals(none, alarmPlan(held, after, NOW))
    }
  }

  @Test
  fun `the set's time counts from the end of the rest, or from the set before it`() {
    assertEquals(rest.endsAt, held(null, session(), rest.endsAt + 5_000).setSince)
    val (started) = resting.tap(Tap.EndRest(rest.startedAt), now = NOW + 20_000)!!
    assertEquals(NOW + 20_000, started.setSince)
    // The app answers, and draws it again as the set is changed.
    assertEquals(NOW + 20_000, held(started, session(rest = null), NOW + 21_000).setSince)
    // The app takes away a rest that was over already.
    assertEquals(rest.endsAt, held(resting, session(rest = null), rest.endsAt + 5_000).setSince)

    val (logged) = held(null, session(rest = null, next = bench.copy(restSeconds = 0)), NOW).tap(Tap.LogSet("set-2"))!!
    assertEquals(NOW, logged.setSince)
    assertEquals(NOW - 600_000, held(null, session(rest = null, loggedAt = null), NOW).setSince)
  }

  @Test
  fun `the buttons of another rest or set do nothing`() {
    assertNull(resting.tap(Tap.EndRest(rest.startedAt - 1)))
    assertNull(resting.tap(Tap.PauseRest(rest.startedAt - 1)))
    assertNull(lifting.tap(Tap.EndRest(rest.startedAt)))
    assertNull(lifting.tap(Tap.LogSet("set-1")))
    assertNull(lifting.tap(Tap.StepReps("set-1", 1)))
  }

  @Test
  fun `steps the reps, never below one`() {
    val (after, action) = lifting.tap(Tap.StepReps("set-2", 1))!!
    assertEquals(9, after.state.next?.reps)
    assertEquals(Action.Amount("set-2", 9, NOW), action)

    val single = held(null, session(rest = null, next = bench.copy(reps = 1)), NOW)
    assertNull(single.tap(Tap.StepReps("set-2", -1)))
    assertNull(held(null, session(rest = null, next = bench.copy(reps = null)), NOW).tap(Tap.StepReps("set-2", 1)))
  }

  @Test
  fun `logs the set with its stepped reps and starts its rest`() {
    val (stepped) = lifting.tap(Tap.StepReps("set-2", -1))!!
    val (after, action) = stepped.tap(Tap.LogSet("set-2"))!!
    assertEquals(Action.Log("set-2", 7, NOW), action)
    assertEquals(Rest(NOW, NOW + 120_000), after.state.rest)
    assertEquals("Longer rest: below the rep range", after.state.restNote)
    assertNull(after.state.next)
    assertEquals(AlarmPlan(AlarmChange.Set(NOW + 120_000), AlarmChange.Set(NOW + 110_000)), alarmPlan(stepped, after, NOW))
  }

  @Test
  fun `a set without a rest starts none`() {
    val (after) = held(null, session(rest = null, next = bench.copy(restSeconds = 0)), NOW).tap(Tap.LogSet("set-2"))!!
    assertNull(after.state.rest)
  }

  @Test
  fun `a second tap logs nothing, not even when the app still shows the set`() {
    val (after, action) = lifting.tap(Tap.LogSet("set-2"))!!
    assertNull(after.tap(Tap.LogSet("set-2"), listOf(action)))
    val shownAgain = held(after, lifting.state, NOW)
    assertNull(shownAgain.tap(Tap.LogSet("set-2"), listOf(action)))
    // The app took the action and the user undid the set there.
    assertNotNull(shownAgain.tap(Tap.LogSet("set-2"), now = NOW + 1_000))
  }

  @Test
  fun `a second tap in the same place does not reach the button that took the place of the first`() {
    val again = NOW + 300
    val later = NOW + 1_000
    val (logged) = lifting.tap(Tap.LogSet("set-2"))!!
    assertNull(logged.tap(Tap.PauseRest(NOW), now = again))
    assertNull(logged.tap(Tap.EndRest(NOW), now = again))
    assertNotNull(logged.tap(Tap.PauseRest(NOW), now = later))
    assertNotNull(logged.tap(Tap.EndRest(NOW), now = later))

    val (paused) = resting.tap(Tap.PauseRest(rest.startedAt))!!
    assertNull(paused.tap(Tap.ContinueRest(rest.startedAt), now = again))
    assertNotNull(paused.tap(Tap.ContinueRest(rest.startedAt), now = later))

    val (started) = resting.tap(Tap.EndRest(rest.startedAt))!!
    assertNull(started.tap(Tap.LogSet("set-2"), now = again))
    assertNotNull(started.tap(Tap.LogSet("set-2"), now = later))

    // The next Exercise of a Superset, whose set follows without a rest.
    val other = held(null, session(rest = null, next = bench.copy(token = "row-1"), loggedAt = NOW), NOW)
    assertNull(other.tap(Tap.LogSet("row-1"), now = again))
    assertNotNull(other.tap(Tap.LogSet("row-1"), now = later))
  }

  @Test
  fun `a set that cannot be logged is not`() {
    assertNull(held(null, session(rest = null, next = bench.copy(canLog = false)), NOW).tap(Tap.LogSet("set-2")))
  }

  @Test
  fun `a new rest gets both alarms, and the warning only when it is asked for and still ahead`() {
    val both = AlarmPlan(AlarmChange.Set(NOW + 90_000), AlarmChange.Set(NOW + 80_000))
    val endOnly = both.copy(warning = AlarmChange.Cancel)
    fun plan(state: SessionState) = alarmPlan(null, held(null, state, NOW), NOW)

    assertEquals(both, plan(session()))
    assertEquals(endOnly, plan(session(alert = AlertSettings(vibrate = true, sound = true, warningSeconds = 0))))
    assertEquals(endOnly, plan(session(alert = AlertSettings(vibrate = false, sound = true, warningSeconds = 10))))
    assertEquals(endOnly, plan(session(alert = AlertSettings(vibrate = true, sound = true, warningSeconds = 90))))
    assertEquals(AlarmPlan(AlarmChange.Cancel, AlarmChange.Cancel), plan(session(rest = null)))
  }

  @Test
  fun `showing the same rest again as its alarm is due does not lose the alarm`() {
    val due = rest.endsAt + 50
    val again = held(resting, session(), due)
    assertTrue(again.restIsOver(due))
    assertEquals(AlarmPlan(AlarmChange.Leave, AlarmChange.Leave), alarmPlan(resting, again, due))
    assertNotNull(again.restEnded(rest.endsAt, announced = true, now = due))
  }

  @Test
  fun `a rest already over when first shown, or ended in the app, gives no alert`() {
    val late = rest.endsAt + 60_000
    val first = held(null, session(), late)
    assertEquals(AlarmPlan(AlarmChange.Cancel, AlarmChange.Cancel), alarmPlan(null, first, late))

    val ended = held(resting, session(rest = rest.copy(endsAt = NOW + 200)), NOW)
    assertTrue(ended.restIsOver(NOW))
    assertEquals(AlarmPlan(AlarmChange.Cancel, AlarmChange.Cancel), alarmPlan(resting, ended, NOW))
  }

  @Test
  fun `the end of a rest is announced once, and not for a rest since moved`() {
    val ended = resting.restEnded(rest.endsAt, announced = true, now = rest.endsAt)!!
    assertEquals(rest.endsAt, ended.announcedEnd)
    assertNull(ended.restEnded(rest.endsAt, announced = true, now = rest.endsAt))
    assertEquals(ended, held(ended, session(), rest.endsAt + 100))

    val moved = held(resting, session(rest = rest.copy(endsAt = rest.endsAt + 15_000)), NOW)
    assertNull(moved.restEnded(rest.endsAt, announced = true, now = rest.endsAt))
    assertFalse(moved.restIsEnding(rest.endsAt, rest.endsAt - 10_000))
    // An alarm sent for the old end carries the new one when the two cross.
    assertNull(moved.restEnded(rest.endsAt + 15_000, announced = true, now = rest.endsAt))
  }

  @Test
  fun `the end of a rest is news for a moment, and no longer`() {
    assertTrue(isOnTime(rest.endsAt, rest.endsAt))
    assertTrue(isOnTime(rest.endsAt, rest.endsAt + 4_000))
    // An alarm Android held back for a minute, in the middle of the set: the rest is settled without a sound.
    val late = rest.endsAt + 50_000
    assertFalse(isOnTime(rest.endsAt, late))
    val ended = resting.restEnded(rest.endsAt, announced = false, now = late)!!
    assertTrue(ended.restIsSettled)
    assertNull(ended.announcedEnd)
  }

  @Test
  fun `once the rest is settled its alarms are taken away`() {
    val ended = resting.restEnded(rest.endsAt, announced = true, now = rest.endsAt)!!
    assertEquals(none, alarmPlan(resting, ended, rest.endsAt))
  }

  @Test
  fun `warns while the rest runs`() {
    assertTrue(resting.restIsEnding(rest.endsAt, rest.endsAt - 10_000))
    assertFalse(resting.restIsEnding(rest.endsAt, rest.endsAt))
  }

  @Test
  fun `an alert goes on until the user moves on`() {
    assertFalse(movedOn(resting, held(resting, session(next = bench.copy(reps = 9)), NOW)))
    assertFalse(movedOn(resting, held(resting, session(rest = rest.copy(startedAt = NOW)), NOW)))
    assertTrue(movedOn(resting, held(resting, session(rest = null), NOW)))
    assertTrue(movedOn(resting, held(resting, session(next = bench.copy(token = "set-3")), NOW)))
  }

  @Test
  fun `sets the alarm that asks whether the set is done, also where nothing is to be heard of the rest`() {
    val timed = bench.copy(doneAfterSeconds = 90, countsFrom = 0)
    val resting = held(null, session(next = timed), NOW)
    assertEquals(AlarmChange.Set(NOW + 180_000), alarmPlan(null, resting, NOW).hint)
    // Drawn again after it was due, it is left as it is.
    assertEquals(AlarmChange.Leave, alarmPlan(resting, resting, NOW + 180_000).hint)
    val begun = held(resting, session(rest = null, next = timed.copy(countsFrom = NOW)), NOW)
    assertEquals(AlarmChange.Set(NOW + 90_000), alarmPlan(resting, begun, NOW).hint)
    val done = held(begun, session(rest = null, next = null), NOW)
    assertEquals(AlarmChange.Cancel, alarmPlan(begun, done, NOW).hint)
  }

  /** A set without a Set Prescription, begun at [NOW], which is judged by the reps it reads. */
  private fun byReps(reps: Int) = bench.copy(
    reps = reps,
    doneAfterSeconds = maxOf(90, reps * 8),
    donePerRepSeconds = 8,
    doneAtLeastSeconds = 90,
    countsFrom = NOW,
  )

  private fun Held.stepped(step: Int, at: Long) = tap(Tap.StepReps(state.next!!.token, step), now = at)!!.first

  @Test
  fun `asks later or sooner as the reps are stepped, without the app`() {
    for ((reps, step, seconds) in listOf(Triple(11, 1, 96), Triple(12, -1, 90), Triple(30, -1, 232), Triple(11, -1, 90))) {
      val begun = held(null, session(rest = null, next = byReps(reps)), NOW)
      val after = begun.stepped(step, NOW + 50_000)
      assertEquals(NOW + seconds * 1000L, after.probablyDoneAt)
      assertEquals(AlarmChange.Set(NOW + seconds * 1000L), alarmPlan(begun, after, NOW + 50_000).hint)
    }
  }

  @Test
  fun `goes on asking as the reps are stepped once it asked`() {
    val begun = held(null, session(rest = null, next = byReps(11)), NOW)
    for (step in listOf(1, -1)) {
      val after = begun.stepped(step, NOW + 90_000)
      assertEquals(NOW + 90_000, after.probablyDoneAt)
      assertEquals("Done with this set?", after.content(NOW + 90_000).quiet)
    }
  }

  @Test
  fun `counts steps before and during the rest before the set`() {
    val resting = held(null, session(next = byReps(11).copy(countsFrom = 0)), NOW)
    assertEquals(NOW + 90_000 + 96_000, resting.stepped(1, NOW + 1_000).probablyDoneAt)
    val paused = resting.tap(Tap.PauseRest(resting.state.rest!!.startedAt))!!.first.stepped(1, NOW + 2_000)
    assertEquals(96, paused.state.next!!.doneAfterSeconds)
  }

  @Test
  fun `leaves the time of a set with a Set Prescription as its reps are stepped`() {
    val begun = held(null, session(rest = null, next = bench.copy(doneAfterSeconds = 90, countsFrom = NOW)), NOW)
    assertEquals(NOW + 90_000, begun.stepped(1, NOW + 50_000).probablyDoneAt)
  }
}
