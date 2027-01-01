package expo.modules.sessionnotification

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotificationContentTest {
  private fun content(state: SessionState, now: Long = NOW) = held(null, state, NOW).content(now)
  private val NotificationContent.labels get() = buttons.map { it.label }

  @Test
  fun `counts a rest down, with why it is longer and the next set`() {
    val content = content(session(restNote = "Longer rest: fewer reps than last time"))
    assertTrue(content.isRest)
    assertEquals("Rest", content.status)
    assertEquals("Rest · next: set 2 of 3", content.headline)
    assertEquals("Push A", content.session)
    assertEquals(Timer.Counting(NOW + 90_000, down = true), content.timer)
    assertEquals("60 kg × 8 · Bench Press", content.next)
    assertEquals("Longer rest: fewer reps than last time", content.note)
    assertEquals("Last time 60 × 8", content.previous)
    assertEquals(listOf("Pause", "Start set"), content.labels)
    assertEquals("Pause rest", content.quick?.description)
    assertNull(content(session()).note)
    assertEquals("Last time 60 × 8", content(session()).previous)
  }

  @Test
  fun `stands still while the rest is paused`() {
    fun paused(left: Long) = content(session(rest = Rest(NOW - 30_000, NOW + left, pausedAt = NOW)), now = NOW + 7_200_000)
    val content = paused(85_900)
    assertTrue(content.isRest)
    assertEquals("Paused", content.status)
    assertEquals("Paused · next: set 2 of 3", content.headline)
    assertEquals(Timer.Still("01:25"), content.timer)
    assertEquals(listOf("Continue", "Start set"), content.labels)
    assertEquals("Continue rest", content.quick?.description)
    assertEquals(Timer.Still("00:05"), paused(5_000).timer)
    assertEquals(Timer.Still("1:01:05"), paused(3_665_000).timer)
  }

  @Test
  fun `is the set once the rest is over, which it says, counting up since`() {
    val content = content(session(restNote = "Longer rest"), now = NOW + 90_000)
    assertFalse(content.isRest)
    assertEquals("Rest over", content.status)
    assertEquals("Rest over · set 2 of 3", content.headline)
    assertEquals("Set 2 of 3", content(session(rest = null)).headline)
    assertEquals(Timer.Counting(NOW + 90_000, down = false), content.timer)
    assertEquals("60 kg × 8 · Bench Press", content.next)
    assertNull(content.note)
    assertEquals("Last time 60 × 8", content.previous)
    assertEquals(listOf("Done", "Edit"), content.labels)
    assertEquals("Log 60 kg × 8", content.quick?.description)
  }

  @Test
  fun `offers only what can be done with the set`() {
    fun of(next: NextSet) = content(session(rest = null, next = next))
    assertEquals(listOf("Done", "Edit"), of(bench.copy(load = "60 s", reps = null)).labels)
    assertEquals("Log 1 rep", of(bench.copy(load = null, reps = 1)).quick?.description)
    assertEquals("Log set", of(bench.copy(load = null, reps = null)).quick?.description)

    val unknown = of(bench.copy(load = null, reps = null, previous = null, canLog = false))
    assertEquals(listOf("Edit", "Whole plan"), unknown.labels)
    assertEquals("Edit set", unknown.quick?.description)
    assertEquals(listOf(null, null), unknown.buttons.map { it.tap })
    assertEquals("Bench Press", unknown.next)
    assertEquals("Open the app to enter the set", unknown.note)
  }

  @Test
  fun `has the Exercise, load × reps, which set and its photo apart for its own layout`() {
    val next = bench.copy(photo = "bench_0", position = "Set 2 of 3 · Left")
    val set = content(session(rest = null, next = next).copy(link = "trainingtracker://sessions/1"))
    assertEquals("Bench Press", set.title)
    assertEquals("60 kg × 8", set.amount)
    assertEquals("Set 2 of 3 · Left", set.headline)
    assertEquals("bench_0", set.photo)
    assertEquals("trainingtracker://sessions/1", set.link)
  }

  @Test
  fun `has no photo once the set is logged there, until the app gives the next`() {
    val held = held(null, session(rest = null, next = bench.copy(photo = "bench_0")), NOW)
    val logged = held.tapped(Tap.LogSet(bench.token), emptyList(), NOW)!!.first.content(NOW)
    assertNull(logged.photo)
    assertNull(logged.amount)
    assertEquals("Logged 60 kg × 8. Open the app for the next set.", logged.title)
  }

  @Test
  fun `says that all sets are logged, without a rest or a clock`() {
    for (done in listOf(session(next = null), session(rest = null, next = null)).map { content(it) }) {
      assertFalse(done.isRest)
      assertEquals("All sets logged", done.headline)
      assertEquals("Tap to finish", done.next)
      assertNull(done.timer)
      assertEquals(emptyList<String>(), done.labels)
    }
  }

  @Test
  fun `says what the app calls the end of a Session without a set`() {
    val done = content(session(rest = null, next = null).copy(done = "Cardio logged"))
    assertEquals("Cardio logged", done.headline)
    assertEquals("Tap to finish", done.next)
  }

  @Test
  fun `says the same once the last set is logged there`() {
    val last = held(null, session(rest = null, next = bench.copy(last = true)), NOW)
    val done = last.tapped(Tap.LogSet(bench.token), emptyList(), NOW)!!.first
    assertNull(done.state.rest)
    assertEquals("All sets logged", done.content(NOW).headline)
    assertEquals("Tap to finish", done.content(NOW).next)
  }

  @Test
  fun `asks for an Exercise in a Session that has none`() {
    val empty = content(session(rest = null, next = null, loggedAt = null))
    assertEquals("No set yet", empty.headline)
    assertEquals("Tap to add an Exercise", empty.next)
  }

  @Test
  fun `says what was logged until the app gives the next set`() {
    fun after(next: NextSet) = held(null, session(rest = null, next = next), NOW).tapped(Tap.LogSet(next.token), emptyList(), NOW)!!.first
    val logged = after(bench)
    assertEquals("Logged 60 kg × 8. Open the app for the next set.", logged.content(NOW).next)
    assertEquals(listOf("Pause", "Start set"), logged.content(NOW).labels)
    assertEquals(emptyList<String>(), logged.content(NOW + 120_000).labels)
    assertEquals("Rest over", logged.content(NOW + 120_000).headline)
    assertTrue(logged.content(NOW + 120_000).restOver)
    val paused = logged.tapped(Tap.PauseRest(NOW), emptyList(), NOW + 1_000)!!.first
    assertEquals("Logged 60 kg × 8. Open the app for the next set.", paused.content(NOW).next)
    assertEquals("Open the app for the next set", after(bench.copy(load = null, reps = null)).content(NOW).next)
  }
}
