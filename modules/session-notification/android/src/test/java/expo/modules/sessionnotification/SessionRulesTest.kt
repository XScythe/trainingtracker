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

  @Test
  fun `moves the rest by 15 seconds and tells the app its new end`() {
    val (longer, more) = resting.tap(Tap.MoveRest(rest.startedAt, 15))!!
    assertEquals(NOW + 105_000, longer.state.rest?.endsAt)
    assertEquals(Action.RestMoved(NOW + 105_000, NOW), more)

    val (shorter, less) = longer.tap(Tap.MoveRest(rest.startedAt, -15))!!
    assertEquals(NOW + 90_000, shorter.state.rest?.endsAt)
    assertEquals(Action.RestMoved(NOW + 90_000, NOW), less)
  }

  @Test
  fun `taking off more than is left ends the rest without an alert`() {
    val late = NOW + 80_000
    val (after, action) = resting.tap(Tap.MoveRest(rest.startedAt, -15), now = late)!!
    assertTrue(after.restIsOver(late))
    assertEquals(Action.RestMoved(late, late), action)
    assertEquals(AlarmPlan(AlarmChange.Cancel, AlarmChange.Cancel), alarmPlan(resting, after, late))
    assertNull(after.restEnded(late, announced = true, now = late))
  }

  @Test
  fun `a rest button tapped as the rest ends adds time only when that brings the rest back`() {
    val (after) = resting.tap(Tap.MoveRest(rest.startedAt, 15), now = rest.endsAt + 2_000)!!
    assertEquals(rest.endsAt + 15_000, after.state.rest?.endsAt)
    assertFalse(after.restIsOver(rest.endsAt + 2_000))
    assertNull(resting.tap(Tap.MoveRest(rest.startedAt, 15), now = rest.endsAt + 20_000))
    assertNull(resting.tap(Tap.MoveRest(rest.startedAt, -15), now = rest.endsAt + 2_000))
  }

  @Test
  fun `skipping takes the rest away`() {
    val (after, action) = resting.tap(Tap.SkipRest(rest.startedAt))!!
    assertNull(after.state.rest)
    assertEquals(Action.RestMoved(null, NOW), action)
  }

  @Test
  fun `the buttons of another rest or set do nothing`() {
    assertNull(resting.tap(Tap.SkipRest(rest.startedAt - 1)))
    assertNull(resting.tap(Tap.MoveRest(rest.startedAt - 1, 15)))
    assertNull(lifting.tap(Tap.SkipRest(rest.startedAt)))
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
    assertNotNull(shownAgain.tap(Tap.LogSet("set-2")))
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
}
