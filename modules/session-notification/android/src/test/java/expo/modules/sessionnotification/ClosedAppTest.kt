package expo.modules.sessionnotification

import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.os.Looper
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.TextView
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode

/** A tap is taken this long after its button appeared, by the clock of the phone: `SETTLES_MS`, and a little. */
private const val AS_A_HAND_WOULD_MS = 800L

/**
 * The buttons with the app closed: the process is a new one, which has only what the last one wrote down and the notification it
 * left. No JavaScript listens.
 */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34])
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class ClosedAppTest {
  private val context: Context = RuntimeEnvironment.getApplication()
  private val manager = context.getSystemService(NotificationManager::class.java)
  private val link = "trainingtracker://sessions/1"

  private fun notification(): Notification = shadowOf(manager).allNotifications.single()

  @Suppress("DEPRECATION")
  private fun view(): ViewGroup = notification().bigContentView.apply(context, FrameLayout(context)) as ViewGroup

  private fun word(id: Int) = view().findViewById<TextView>(id).text.toString()

  private fun press(id: Int) {
    Thread.sleep(AS_A_HAND_WOULD_MS)
    view().findViewById<View>(id).performClick()
    shadowOf(Looper.getMainLooper()).idle()
  }

  @Test
  fun `a set still to be entered has Edit and Whole plan, which open the app with it closed`() {
    val now = System.currentTimeMillis()
    val next = bench.copy(load = null, reps = null, previous = null, canLog = false)
    val left = held(null, session(rest = null, next = next).copy(link = link), now)
    StateStore(context).save(left)
    NotificationPoster(context).post(left.content(now), announced = false, announce = false)

    assertEquals("Edit" to "Whole plan", word(R.id.first_word) to word(R.id.second_word))
    for ((id, address) in listOf(R.id.first to link, R.id.second to "$link?view=plan")) {
      press(id)
      val opened = shadowOf(context as Application).nextStartedActivity
      assertEquals(Intent.ACTION_VIEW to address, opened.action to opened.dataString)
    }
    assertEquals(emptyList<Action>(), StateStore(context).actions)
  }

  @Test
  fun `Pause, Continue, Start set, Done and Edit do their work with the app closed`() {
    val now = System.currentTimeMillis()
    val next = bench.copy(photo = "session_notification_test_photo")
    val state = session(rest = Rest(now - 30_000, now + 3_600_000), next = next, loggedAt = now - 30_000)
      .copy(startedAt = now - 600_000, link = link)
    val left = held(null, state, now)
    StateStore(context).save(left)
    NotificationPoster(context).post(left.content(now), announced = false, announce = false)

    // A button of the first notification, pressed again further down.
    val leftOver = view().findViewById<View>(R.id.first)
    press(R.id.first)
    assertEquals("Continue", word(R.id.first_word))
    assertTrue(word(R.id.headline).startsWith("Paused"))

    press(R.id.first)
    assertEquals("Pause", word(R.id.first_word))

    press(R.id.second)
    assertEquals("Done", word(R.id.first_word))
    assertEquals("Set 2 of 3", word(R.id.headline))
    assertEquals(View.VISIBLE, view().findViewById<View>(R.id.photo).visibility)

    // The rest it would pause is gone.
    leftOver.performClick()
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals("Done", word(R.id.first_word))
    assertEquals("Set 2 of 3", word(R.id.headline))

    press(R.id.second)
    val opened = shadowOf(context as Application).nextStartedActivity
    assertEquals(Intent.ACTION_VIEW to link, opened.action to opened.dataString)
    assertEquals(context.packageName, opened.`package`)

    press(R.id.first)
    // The next set is not known until the app runs: the plain ground, and no set to show.
    assertEquals(View.GONE, view().findViewById<View>(R.id.photo).visibility)
    assertEquals("Logged 60 kg × 8. Open the app for the next set.", word(R.id.title))
    assertNull(StateStore(context).held?.state?.next)
    // Written down for the app, which records the Set Log from it once it runs.
    val written = StateStore(context).actions.filterIsInstance<Action.Log>().single()
    assertEquals(next.token to next.reps, written.token to written.reps)
    assertEquals(StateStore(context).actions, SessionNotifications.takeActions(context))
  }
}
