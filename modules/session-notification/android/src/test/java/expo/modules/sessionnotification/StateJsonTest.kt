package expo.modules.sessionnotification

import org.junit.Assert.assertEquals
import org.junit.Test

class StateJsonTest {
  @Test
  fun `reads back the state it wrote`() {
    val full = Held(session(restNote = "+30 s"), logged = "60 kg × 8", settledEnd = NOW, announcedEnd = NOW, restEndedAt = NOW)
    val bare = Held(session(rest = null, next = bench.copy(load = null, reps = null, previous = null)))
    val timed = Held(session(next = bench.copy(doneAfterSeconds = 90, countsFrom = NOW)))
    val paused = Held(session(rest = Rest(NOW, NOW + 90_000, pausedAt = NOW + 1), loggedAt = null))
    for (held in listOf(full, bare, timed, paused, Held(session(next = null), logged = ""))) {
      assertEquals(held, StateJson.read(StateJson.write(held)))
    }
  }

  @Test
  fun `reads back the photo of the set and the address of the Session`() {
    val held = Held(session(next = bench.copy(photo = "file:///photos/belt.jpg")).copy(link = "trainingtracker://sessions/1"))
    assertEquals(held, StateJson.read(StateJson.write(held)))
  }

  @Test
  fun `keeps the logged sets an earlier version wrote down beside the reps it stepped`() {
    val written = """[{"kind":"amount","token":"a","reps":9,"at":$NOW},{"kind":"log","token":"a","reps":9,"at":$NOW}]"""
    assertEquals(listOf(Action.Log("a", 9, NOW)), StateJson.readActions(written))
  }

  @Test
  fun `reads back the actions it wrote, in order`() {
    val actions = listOf(
      Action.RestChanged(Rest(NOW, NOW + 2, NOW + 1), NOW),
      Action.RestChanged(Rest(NOW, NOW + 2), NOW),
      Action.RestChanged(null, NOW),
      Action.Log("a", 9, NOW),
      Action.Log("b", null, NOW),
    )
    assertEquals(actions, StateJson.readActions(StateJson.writeActions(actions)))
  }
}
