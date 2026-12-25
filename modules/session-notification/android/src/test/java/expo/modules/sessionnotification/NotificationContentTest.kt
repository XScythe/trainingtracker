package expo.modules.sessionnotification

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

class NotificationContentTest {
  private fun content(state: SessionState, now: Long = NOW) = held(null, state, NOW).content(now)
  private val NotificationContent.labels get() = buttons.map { it.label }

  @Test
  fun `counts a rest down, with its note and the next set`() {
    val content = content(session(restNote = "+30 s: 2 reps fewer than last time"))
    assertEquals("Rest", content.headline)
    assertEquals("Push A", content.session)
    assertEquals(NOW + 90_000, content.timerAt)
    assertTrue(content.countsDown)
    assertEquals("+30 s: 2 reps fewer than last time", content.note)
    assertEquals("Next: 60 kg × 8 · set 2 of 3 · Bench Press", content.next)
    assertEquals("60 kg × 8 · Bench Press", content.brief)
    assertEquals("Last time 60 × 8", content.previous)
    assertEquals(listOf("−15 s", "+15 s", "Skip"), content.labels)
  }

  @Test
  fun `counts up once the rest is over and offers the set`() {
    val content = content(session(restNote = "+30 s"), now = NOW + 90_000)
    assertEquals("Rest over", content.headline)
    assertEquals(NOW + 90_000, content.timerAt)
    assertEquals(false, content.countsDown)
    assertNull(content.note)
    assertEquals(listOf("Log 60 kg × 8", "−1 rep", "+1 rep"), content.labels)
  }

  @Test
  fun `shows the Session's time when there is no rest`() {
    val content = content(session(rest = null))
    assertEquals("Push A", content.headline)
    assertNull(content.session)
    assertEquals(NOW - 600_000, content.timerAt)
    assertEquals(false, content.countsDown)
  }

  @Test
  fun `offers only what can be done with the set`() {
    fun labels(next: NextSet?) = content(session(rest = null, next = next)).labels
    assertEquals(listOf("−1 rep", "+1 rep"), labels(bench.copy(canLog = false)))
    assertEquals(listOf("Log 60 s"), labels(bench.copy(load = "60 s", reps = null)))
    assertEquals(listOf("Log 1 rep", "−1 rep", "+1 rep"), labels(bench.copy(load = null, reps = 1)))
    assertEquals(listOf("Log set"), labels(bench.copy(load = null, reps = null)))
    assertEquals(emptyList<String>(), labels(null))
  }

  @Test
  fun `says that all sets are logged`() {
    assertEquals("All sets logged", content(session(rest = null, next = null)).next)
  }

  @Test
  fun `says what was logged until the app gives the next set`() {
    fun after(next: NextSet) = held(null, session(rest = null, next = next), NOW).tapped(Tap.LogSet(next.token), emptyList(), NOW)!!.first
    val logged = after(bench)
    assertEquals("Logged 60 kg × 8. Open the app for the next set.", logged.content(NOW).next)
    assertEquals(listOf("−15 s", "+15 s", "Skip"), logged.content(NOW).labels)
    assertEquals(emptyList<String>(), logged.content(NOW + 120_000).labels)
    val moved = logged.tapped(Tap.MoveRest(NOW, 15), emptyList(), NOW)!!.first
    assertEquals("Logged 60 kg × 8. Open the app for the next set.", moved.content(NOW).next)
    assertEquals("Set logged. Open the app for the next set.", after(bench.copy(load = null, reps = null)).content(NOW).next)
  }
}
