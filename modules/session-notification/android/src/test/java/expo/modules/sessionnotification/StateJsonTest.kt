package expo.modules.sessionnotification

import org.junit.Assert.assertEquals
import org.junit.Test

class StateJsonTest {
  @Test
  fun `reads back the state it wrote`() {
    val full = Held(session(restNote = "+30 s"), logged = "60 kg × 8", settledEnd = NOW, announcedEnd = NOW, restEndedAt = NOW)
    val bare = Held(session(rest = null, next = bench.copy(load = null, reps = null, previous = null)))
    val timed = Held(session(next = bench.copy(doneAfterSeconds = 90, countsFrom = NOW, donePerRepSeconds = 8, doneAtLeastSeconds = 90)))
    val paused = Held(session(rest = Rest(NOW, NOW + 90_000, pausedAt = NOW + 1), loggedAt = null))
    for (held in listOf(full, bare, timed, paused, Held(session(next = null), logged = ""))) {
      assertEquals(held, StateJson.read(StateJson.write(held)))
    }
  }

  @Test
  fun `reads back the actions it wrote, in order`() {
    val actions = listOf(
      Action.RestChanged(Rest(NOW, NOW + 2, NOW + 1), NOW),
      Action.RestChanged(Rest(NOW, NOW + 2), NOW),
      Action.RestChanged(null, NOW),
      Action.Amount("a", 9, NOW),
      Action.Log("a", 9, NOW),
      Action.Log("b", null, NOW),
    )
    assertEquals(actions, StateJson.readActions(StateJson.writeActions(actions)))
  }
}
