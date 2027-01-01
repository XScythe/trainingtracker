package expo.modules.sessionnotification

import android.app.Application
import android.app.NotificationManager
import android.content.Context
import android.content.Intent
import android.os.Looper
import android.graphics.Bitmap
import android.graphics.Color
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.RemoteViews
import android.widget.TextView
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import java.io.File
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.RuntimeEnvironment
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import kotlin.math.max
import kotlin.math.min
import kotlin.math.pow

/** The layouts as Android inflates them, on the narrowest phone the app is tested on and with its text a size up. */
@RunWith(RobolectricTestRunner::class)
@Config(sdk = [34], qualifiers = "w320dp-h640dp-mdpi", fontScale = 1.3f)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
class NotificationLayoutTest {
  private val context: Context = RuntimeEnvironment.getApplication()
  private val poster = NotificationPoster(context)

  // At mdpi a dp is a pixel. As measured on a 320 dp Android 14 emulator: the card indents our views to 220 dp, and its header and
  // margins take 70 dp of the 252. Collapsed, the button that opens it takes room from the width too.
  private val width = 220
  private val collapsedWidth = 170
  private val mostExpanded = 252 - 70
  private val mostCollapsed = 48

  private fun content(state: SessionState, now: Long = NOW) = timedFromNow(held(null, state, NOW).content(now), now)

  /** The clock counts on from the test's own time, so that it reads as long as on a phone: "01:30", not hundreds of hours. */
  private fun timedFromNow(content: NotificationContent, now: Long = NOW): NotificationContent {
    val timer = content.timer as? Timer.Counting ?: return content
    return content.copy(timer = timer.copy(at = System.currentTimeMillis() + (timer.at - now)))
  }

  private fun draw(views: RemoteViews, width: Int = this.width): ViewGroup {
    val parent = FrameLayout(context)
    val view = views.apply(context, parent) as ViewGroup
    parent.addView(view)
    parent.measure(
      View.MeasureSpec.makeMeasureSpec(width, View.MeasureSpec.EXACTLY),
      // The system bounds the height, and does not leave it open.
      View.MeasureSpec.makeMeasureSpec(640, View.MeasureSpec.AT_MOST),
    )
    parent.layout(0, 0, parent.measuredWidth, parent.measuredHeight)
    return view
  }

  private fun shown(view: View): List<View> = when {
    view.visibility != View.VISIBLE -> emptyList()
    view is ViewGroup -> listOf<View>(view) + (0 until view.childCount).flatMap { shown(view.getChildAt(it)) }
    else -> listOf(view)
  }

  private fun words(view: View) = shown(view).filterIsInstance<TextView>().map { it.text.toString() }

  /** What does not fit: a text cut off at its end or its foot, or reaching out of the notification. */
  private fun cut(view: ViewGroup) = shown(view).filterIsInstance<TextView>().filter { text ->
    val layout = text.layout ?: return@filter true
    val lines = min(layout.lineCount, text.maxLines)
    (0 until lines).any { layout.getEllipsisCount(it) > 0 } ||
      layout.lineCount > text.maxLines ||
      layout.getLineBottom(lines - 1) > text.height ||
      text.width == 0
  }.map { it.text.toString() }

  private fun png(name: String, view: View) {
    val bitmap = Bitmap.createBitmap(view.width, view.height, Bitmap.Config.ARGB_8888)
    view.draw(android.graphics.Canvas(bitmap))
    File("build/notification").apply { mkdirs() }.resolve("$name.png").outputStream().use {
      bitmap.compress(Bitmap.CompressFormat.PNG, 100, it)
    }
  }

  private fun photo(color: Int, name: String = "photo", width: Int = 850, height: Int = 567): String {
    val bitmap = Bitmap.createBitmap(width, height, Bitmap.Config.ARGB_8888).apply { eraseColor(color) }
    val file = File(context.filesDir, "$name.png")
    file.outputStream().use { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }
    return file.toURI().toString()
  }

  private val rests = listOf(null, "Longer rest: reps dropped since the last set", "Longer rest: fewer reps than last time")

  private fun states(photo: String?): List<Pair<String, NotificationContent>> {
    val next = bench.copy(photo = photo, previous = "Last time 60 × 8")
    val longest = next.copy(exercise = "Barbell Bench Press - Medium Grip", position = "Warm-up 2 of 4", load = "+102.5 kg", reps = 12)
    return rests.mapIndexed { i, note -> "rest-$i" to content(session(restNote = note, next = longest)) } + listOf(
      "paused" to content(session(rest = Rest(NOW - 30_000, NOW + 600_000, pausedAt = NOW), next = next)),
      "long-set" to content(session(rest = null, next = longest)),
      "long-rest-over" to content(session(next = longest), now = NOW + 90_000),
      // A set left open past an hour, so that the clock is at its widest.
      "hour" to content(session(rest = null, next = longest), now = NOW + 3_700_000),
      "set" to content(session(rest = null, next = next)),
      "rest-over" to content(session(next = next), now = NOW + 90_000),
      "unknown" to content(session(rest = null, next = next.copy(load = null, reps = null, previous = null, canLog = false))),
      "done" to content(session(rest = null, next = null)),
      "logged" to timedFromNow(held(null, session(rest = null, next = next), NOW).tapped(Tap.LogSet(next.token), emptyList(), NOW)!!.first.content(NOW)),
    )
  }

  @Test
  fun `the expanded notification fits in 252 dp with nothing cut off`() {
    for ((name, content) in states(photo(Color.WHITE))) {
      val view = draw(poster.expanded(content))
      png("expanded-$name", view)
      assertTrue("$name is ${view.height} dp high", view.height <= mostExpanded)
      assertEquals(name, emptyList<String>(), cut(view).filter { it != content.title || content.quiet.isNullOrEmpty() })
    }
  }

  @Test
  fun `the collapsed notification fits in one row`() {
    for ((name, content) in states(photo(Color.WHITE))) {
      val view = draw(poster.collapsed(content), collapsedWidth)
      png("collapsed-$name", view)
      assertTrue("$name is ${view.height} dp high", view.height <= mostCollapsed)
      // A long name or how it stands may end in "…"; the clock and the button's word may not be cut.
      assertEquals(name, emptyList<String>(), cut(view).filter { it != content.title && it != content.status })
    }
  }

  @Test
  fun `says the Exercise, load × reps, which set and two words to press`() {
    val view = draw(poster.expanded(content(session(rest = null))))
    assertTrue(words(view).containsAll(listOf("Set 2 of 3", "Bench Press", "60 kg × 8", "Last time 60 × 8", "Done", "Edit")))
    for (id in listOf(R.id.first, R.id.second)) assertTrue(view.findViewById<View>(id).height >= 48)
    assertEquals("Log 60 kg × 8", view.findViewById<View>(R.id.first).contentDescription)
    assertTrue(words(draw(poster.expanded(content(session())))).containsAll(listOf("Pause", "Start set")))
    assertTrue(words(draw(poster.collapsed(content(session(rest = null))))).containsAll(listOf("Bench Press", "Done")))
  }

  @Test
  fun `without a clock the first line starts where the lines under it do`() {
    val view = draw(poster.expanded(content(session(rest = null, next = null))))
    val left = { id: Int -> android.graphics.Rect().also { view.offsetDescendantRectToMyCoords(view.findViewById(id), it) }.left }
    assertEquals(left(R.id.title), left(R.id.headline))
  }

  private fun photoOf(view: View) = view.findViewById<ImageView>(R.id.photo).takeIf { it.visibility == View.VISIBLE }

  @Test
  fun `stands on the Exercise's photo, scaled down, and on the plain ground without one`() {
    val own = draw(poster.expanded(content(session(next = bench.copy(photo = photo(Color.WHITE))))))
    val bitmap = (photoOf(own)!!.drawable as android.graphics.drawable.BitmapDrawable).bitmap
    assertEquals(480 to 320, bitmap.width to bitmap.height)
    // As tall and wide as the text on it, not as the photo.
    assertEquals(own.width to own.findViewById<View>(R.id.content).height, photoOf(own)!!.width to photoOf(own)!!.height)
    assertTrue(own.height in 100..mostExpanded)
    assertNull(photoOf(draw(poster.expanded(content(session())))))
    assertNull(photoOf(draw(poster.expanded(content(session(next = bench.copy(photo = "file:///gone.jpg")))))))
    assertNull(photoOf(draw(poster.expanded(content(session(next = bench.copy(photo = "no_such_drawable")))))))
    assertNull(photoOf(draw(poster.collapsed(content(session(next = bench.copy(photo = "http://localhost/dev.jpg")))))))
  }

  @Test
  fun `reads a bundled image by the name React Native gives it`() {
    assertNotNull(NotificationPhoto(context).on(Color.BLACK, "session_notification_test_photo"))
  }

  private fun luminance(color: Int): Double {
    val channel = { value: Int -> (value / 255.0).let { if (it <= 0.04045) it / 12.92 else ((it + 0.055) / 1.055).pow(2.4) } }
    return 0.2126 * channel(Color.red(color)) + 0.7152 * channel(Color.green(color)) + 0.0722 * channel(Color.blue(color))
  }

  private fun contrast(a: Int, b: Int) = (max(luminance(a), luminance(b)) + 0.05) / (min(luminance(a), luminance(b)) + 0.05)

  @Test
  fun `text stays legible over a white and a black photo`() {
    val text = ContextCompat.getColor(context, R.color.session_notification_text)
    for (ground in listOf(R.color.session_notification_set_ground, R.color.session_notification_rest_ground)) {
      for (color in listOf(Color.WHITE, Color.BLACK)) {
        val drawn = NotificationPhoto(context).on(ContextCompat.getColor(context, ground), photo(color, "legible-$color"))!!
        val ratio = contrast(text, drawn.getPixel(drawn.width / 2, drawn.height / 2))
        assertTrue("$ratio", ratio >= 4.5)
      }
    }
  }

  @Test
  fun `cuts the photo square and small for the system's own layout`() {
    val square = NotificationPhoto(context).square(photo(Color.WHITE))!!
    assertEquals(192 to 192, square.width to square.height)
    assertNull(NotificationPhoto(context).square(null))
  }

  @Test
  fun `Edit opens the app at the Session, and Done reaches the receiver with the app closed`() {
    val link = "trainingtracker://sessions/1"
    val view = draw(poster.expanded(content(session(rest = null).copy(link = link))))
    val system = shadowOf(context as Application)

    view.findViewById<View>(R.id.second).performClick()
    shadowOf(Looper.getMainLooper()).idle()
    val opened = system.nextStartedActivity
    assertEquals(Intent.ACTION_VIEW to link, opened.action to opened.dataString)
    assertEquals(context.packageName, opened.`package`)

    view.findViewById<View>(R.id.first).performClick()
    shadowOf(Looper.getMainLooper()).idle()
    assertEquals(SessionNotificationReceiver::class.java.name, system.broadcastIntents.single().component?.className)
  }

  @Test
  fun `the rest's end still comes as a heads-up, and stays quiet otherwise`() {
    val manager = context.getSystemService(NotificationManager::class.java)
    fun posted(announce: Boolean): android.app.Notification {
      poster.post(content(session(), now = NOW + 90_000), announced = announce, announce = announce)
      return shadowOf(manager).allNotifications.single()
    }
    assertEquals(NotificationManager.IMPORTANCE_DEFAULT, manager.getNotificationChannel(posted(false).channelId).importance)
    assertEquals(NotificationManager.IMPORTANCE_HIGH, manager.getNotificationChannel(posted(true).channelId).importance)
  }

  @Test
  fun `the Live Update of Android 16 has the photo as its large icon, and the two buttons`() {
    fun live(next: NextSet) = NotificationCompat.Builder(context, "session").also {
      it.setSmallIcon(R.drawable.session_notification_icon)
      poster.drawLiveUpdate(it, content(session(rest = null, next = next)))
    }.build()
    val with = live(bench.copy(photo = photo(Color.WHITE)))
    assertNotNull(with.getLargeIcon())
    assertEquals(listOf("Done", "Edit"), with.actions.map { it.title.toString() })
    assertNull(live(bench).getLargeIcon())
  }

  @Test
  fun `never makes a photo bigger`() {
    assertEquals(480 to 320, fitted(850, 567, PHOTO_WIDTH, PHOTO_HEIGHT))
    assertEquals(240 to 320, fitted(3000, 4000, PHOTO_WIDTH, PHOTO_HEIGHT))
    assertEquals(100 to 50, fitted(100, 50, PHOTO_WIDTH, PHOTO_HEIGHT))
    assertEquals(480 to 1, fitted(10_000, 1, PHOTO_WIDTH, PHOTO_HEIGHT))
  }
}
