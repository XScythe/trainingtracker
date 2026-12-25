package expo.modules.sessionnotification

import org.junit.Assert.assertEquals
import org.junit.Test

class StateJsonTest {
  @Test
  fun `reads back the state it wrote`() {
    val full = Held(session(restNote = "+30 s"), logged = "60 kg × 8", settledEnd = NOW, announcedEnd = NOW)
    val bare = Held(session(rest = null, next = bench.copy(load = null, reps = null, previous = null)))
    for (held in listOf(full, bare, Held(session(next = null), logged = ""))) assertEquals(held, StateJson.read(StateJson.write(held)))
  }

  @Test
  fun `reads back the actions it wrote, in order`() {
    val actions = listOf(
      Action.RestMoved(NOW + 1, NOW),
      Action.RestMoved(null, NOW),
      Action.Amount("a", 9, NOW),
      Action.Log("a", 9, NOW),
      Action.Log("b", null, NOW),
    )
    assertEquals(actions, StateJson.readActions(StateJson.writeActions(actions)))
  }
}
