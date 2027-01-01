package expo.modules.sessionnotification

import android.app.Application
import android.app.Notification
import android.app.NotificationManager
import android.content.Context
import android.graphics.Bitmap
import android.graphics.Color
import android.graphics.drawable.BitmapDrawable
import android.graphics.drawable.GradientDrawable
import android.graphics.drawable.RippleDrawable
import android.view.View
import android.view.ViewGroup
import android.widget.FrameLayout
import android.widget.ImageView
import android.widget.RemoteViews
import android.widget.TextView
import androidx.core.content.ContextCompat
import java.io.File
import org.json.JSONArray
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
  private val manager = context.getSystemService(NotificationManager::class.java)
  private val poster = NotificationPoster(context)

  /** Android 16's renderer, chosen by the version: Robolectric runs that version only on a newer Java than the build has. */
  private val livePoster = NotificationPoster(context, sdk = 36)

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

  /** What Android is given for the content. */
  private fun posted(content: NotificationContent, by: NotificationPoster = poster, announce: Boolean = false): Notification {
    by.post(content, announced = announce, announce = announce)
    return shadowOf(manager).allNotifications.single()
  }

  @Suppress("DEPRECATION")
  private fun expanded(content: NotificationContent) = draw(posted(content).bigContentView)

  @Suppress("DEPRECATION")
  private fun collapsed(content: NotificationContent) = draw(posted(content).contentView, collapsedWidth)

  /** What a heads-up shows: its own view, or else the collapsed one. */
  @Suppress("DEPRECATION")
  private fun headsUp(content: NotificationContent) =
    posted(content, announce = true).let { draw(it.headsUpContentView ?: it.contentView, collapsedWidth) }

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

  private fun repo(path: String) = File("../../../$path").readText()

  /** The names of the Exercises the app comes with, longest first. A Custom Exercise's may be longer than all of them. */
  private val names: List<String> by lazy {
    val all = JSONArray(repo("assets/free-exercise-db/exercises.json"))
    (0 until all.length()).map { all.getJSONObject(it).getString("name") }.sortedByDescending { it.length }
  }

  /** Why a rest is longer or shorter, as the app words it for the notification. */
  private val reasons: List<String> by lazy {
    val map = repo("src/components/session/restReason.ts").substringAfter("NOTIFICATION_REST_REASON_TEXT").substringBefore("};")
    Regex(""": "([^"]+)"""").findAll(map).map { it.groupValues[1] }.toList().also { assertEquals(5, it.size) }
  }

  private val widest by lazy {
    bench.copy(
      exercise = "Barbell Bench Press - Medium Grip",
      position = "Warm-up 2 of 4",
      load = "+102.5 kg",
      reps = 12,
      previous = "Last time +102.5 × 12",
      restNote = reasons[2],
    )
  }

  /** Every timer state, with and without each of the two lines under the amount, and with and without an amount. */
  private fun states(exercise: String = widest.exercise, photo: String? = null): List<Pair<String, NotificationContent>> {
    val sets = listOf(
      "" to widest,
      " first time" to widest.copy(previous = null),
      " to enter" to widest.copy(load = null, reps = null, canLog = false),
      " to enter, first time" to widest.copy(load = null, reps = null, previous = null, canLog = false),
    ).map { (name, set) -> name to set.copy(exercise = exercise, photo = photo) }
    return sets.flatMap { (set, next) ->
      (listOf(null) + reasons).flatMap { note ->
        listOf(
          "rest$set, $note" to content(session(restNote = note, next = next)),
          "paused$set, $note" to content(session(rest = Rest(NOW - 30_000, NOW + 600_000, pausedAt = NOW), restNote = note, next = next)),
        )
      } + listOf(
        "set$set" to content(session(rest = null, next = next)),
        "rest over$set" to content(session(next = next), now = NOW + 90_000),
        // A set left open past an hour, so that the clock is at its widest.
        "hour$set" to content(session(rest = null, next = next), now = NOW + 3_700_000),
      )
    } + listOf(
      "done" to content(session(rest = null, next = null)),
      "empty" to content(session(rest = null, next = null, loggedAt = null)),
      "logged" to logged(NOW),
      "logged, rest over" to logged(NOW + 200_000),
    )
  }

  private fun logged(now: Long): NotificationContent {
    val next = widest.copy(canLog = true)
    return timedFromNow(held(null, session(rest = null, next = next), NOW).tapped(Tap.LogSet(next.token), emptyList(), NOW)!!.first.content(now), now)
  }

  @Test
  fun `the expanded notification fits in 252 dp with nothing cut off`() {
    for ((name, content) in states(photo = photo(Color.WHITE))) {
      val view = expanded(content)
      png("expanded-$name", view)
      assertTrue("$name is ${view.height} dp high", view.height <= mostExpanded)
      assertEquals(name, emptyList<String>(), cut(view))
    }
  }

  @Test
  fun `holds the name of every Exercise the app comes with, whole`() {
    val dense = states("?").filter { (name, _) -> name in listOf("rest, ${reasons[0]}", "paused, ${reasons[0]}", "set", "rest over", "rest, null") }
    assertEquals(5, dense.size)
    val cutOff = names.flatMap { exercise ->
      dense.mapNotNull { (state, content) ->
        val view = expanded(content.copy(title = exercise, exercise = exercise))
        "$state: $exercise".takeIf { view.height > mostExpanded || exercise in cut(view) }
      }
    }
    File("build/cutoff.txt").writeText(cutOff.joinToString("\n") { "${it.substringAfter(": ").length} $it" })
    assertEquals(emptyList<String>(), cutOff)
  }

  @Test
  fun `the collapsed notification and the heads-up fit in one row`() {
    for ((name, content) in states(photo = photo(Color.WHITE))) {
      for ((kind, view) in listOf("collapsed" to collapsed(content), "heads-up" to headsUp(content))) {
        png("$kind-$name", view)
        assertTrue("$kind $name is ${view.height} dp high", view.height <= mostCollapsed)
        assertEquals("$kind $name", emptyList<String>(), cut(view))
      }
    }
  }

  @Test
  fun `the collapsed notification and the heads-up hold the name of every Exercise the app comes with, whole`() {
    val dense = states("?").filter { (name, _) ->
      name in listOf("rest, null", "paused, null", "set", "set to enter, first time", "hour", "rest over", "rest over to enter")
    }
    assertEquals(7, dense.size)
    val cutOff = names.flatMap { exercise ->
      dense.flatMap { (state, content) ->
        val named = content.copy(title = exercise, exercise = exercise)
        listOf("collapsed" to collapsed(named), "heads-up" to headsUp(named))
          .filter { (_, view) -> view.height > mostCollapsed || cut(view).isNotEmpty() }
          .map { (kind, _) -> "$kind $state: $exercise" }
      }
    }
    File("build/cutoff-collapsed.txt").writeText(cutOff.joinToString("\n"))
    assertEquals(emptyList<String>(), cutOff)
  }

  private fun says(view: View, part: String) = words(view).any { part in it }

  @Test
  fun `a name that reads as a format is shown as it is`() {
    val name = "100% %s Press"
    for ((state, content) in states(name).filter { it.second.exercise != null }) assertTrue(state, says(collapsed(content), name))
  }

  @Test
  fun `the collapsed notification names the Exercise in every state, with and without an amount`() {
    for ((name, content) in states("Mine Cart Haul").filter { it.second.exercise != null }) {
      assertTrue(name, says(collapsed(content), "Mine Cart Haul"))
    }
    assertTrue(says(collapsed(content(session(rest = null, next = null))), "All sets logged"))
  }

  @Test
  fun `the heads-up at a rest's end says that the rest is over`() {
    for ((name, content) in states("Mine Cart Haul").filter { it.first.startsWith("rest over") || it.first == "logged, rest over" }) {
      val view = headsUp(content)
      assertTrue("$name: ${words(view)}", says(view, "Rest over"))
      content.exercise?.let { assertTrue("$name: ${words(view)}", says(view, it)) }
    }
  }

  @Test
  fun `says the Exercise, load × reps, which set, last time and two words to press`() {
    val view = expanded(content(session(rest = null)))
    assertTrue(words(view).containsAll(listOf("Set 2 of 3", "Bench Press", "60 kg × 8", "Last time 60 × 8", "Done", "Edit")))
    assertEquals("Log 60 kg × 8", view.findViewById<View>(R.id.first).contentDescription)
    assertTrue(words(expanded(content(session()))).containsAll(listOf("Pause", "Start set")))
    val row = collapsed(content(session(rest = null)))
    assertTrue(says(row, "Bench Press") && says(row, "Done"))
  }

  @Test
  fun `says last time's set beside each reason for a rest`() {
    val paused = Rest(NOW - 30_000, NOW + 600_000, pausedAt = NOW)
    for (reason in reasons) {
      for (state in listOf(session(restNote = reason), session(rest = paused, restNote = reason))) {
        val content = content(state)
        assertTrue(reason, words(expanded(content)).containsAll(listOf(reason, "Last time 60 × 8")))
        val text = posted(content, livePoster).extras.getCharSequence(Notification.EXTRA_BIG_TEXT).toString()
        assertEquals("60 kg × 8 · Bench Press\n$reason\nLast time 60 × 8", text)
      }
    }
  }

  /** The buttons a notification shows, whichever view of it. */
  private fun buttons(view: ViewGroup) =
    listOf(R.id.first, R.id.second, R.id.quick).mapNotNull { view.findViewById<View>(it) }.filter { it.visibility == View.VISIBLE }

  @Test
  fun `every button is 48 dp both ways, with the corners of a control`() {
    val seen = mutableSetOf<String>()
    for ((name, content) in states()) {
      for (view in listOf(expanded(content), collapsed(content), headsUp(content))) {
        for (button in buttons(view)) {
          seen += words(button)
          assertTrue("$name: ${words(button)} is ${button.width} × ${button.height}", button.width >= 48 && button.height >= 48)
          val shape = (button.background as RippleDrawable).getDrawable(0) as GradientDrawable
          assertEquals(16f, shape.cornerRadius)
        }
      }
    }
    assertEquals(setOf("Pause", "Continue", "Start set", "Done", "Edit", "Whole plan"), seen)
  }

  @Test
  fun `without a clock the first line starts where the lines under it do`() {
    val view = expanded(content(session(rest = null, next = null)))
    val left = { id: Int -> android.graphics.Rect().also { view.offsetDescendantRectToMyCoords(view.findViewById(id), it) }.left }
    assertEquals(left(R.id.title), left(R.id.headline))
  }

  private fun photoOf(view: View) = view.findViewById<ImageView>(R.id.photo).takeIf { it.visibility == View.VISIBLE }

  private fun bitmapOf(photo: String): Bitmap {
    val view = expanded(content(session(next = bench.copy(photo = photo))))
    return (photoOf(view)!!.drawable as BitmapDrawable).bitmap
  }

  @Test
  fun `stands on the Exercise's photo, scaled down, and on the plain ground without one`() {
    val own = expanded(content(session(next = bench.copy(photo = photo(Color.WHITE)))))
    val bitmap = (photoOf(own)!!.drawable as BitmapDrawable).bitmap
    assertEquals(480 to 320, bitmap.width to bitmap.height)
    // As tall and wide as the text on it, not as the photo.
    assertEquals(own.width to own.findViewById<View>(R.id.content).height, photoOf(own)!!.width to photoOf(own)!!.height)
    assertTrue(own.height in 100..mostExpanded)
    assertNull(photoOf(expanded(content(session()))))
    assertNull(photoOf(expanded(content(session(next = bench.copy(photo = "file:///gone.jpg"))))))
    assertNull(photoOf(expanded(content(session(next = bench.copy(photo = "no_such_drawable"))))))
    assertNull(photoOf(collapsed(content(session(next = bench.copy(photo = "http://localhost/dev.jpg"))))))
  }

  @Test
  fun `reads a bundled image by the name React Native gives it`() {
    assertNotNull(bitmapOf("session_notification_test_photo"))
  }

  @Test
  fun `never makes a photo bigger`() {
    for ((size, expected) in listOf((3000 to 4000) to (240 to 320), (100 to 50) to (100 to 50), (10_000 to 10) to (480 to 1))) {
      val bitmap = bitmapOf(photo(Color.WHITE, "sized-${size.first}", size.first, size.second))
      assertEquals(expected, bitmap.width to bitmap.height)
    }
  }

  private fun luminance(color: Int): Double {
    val channel = { value: Int -> (value / 255.0).let { if (it <= 0.04045) it / 12.92 else ((it + 0.055) / 1.055).pow(2.4) } }
    return 0.2126 * channel(Color.red(color)) + 0.7152 * channel(Color.green(color)) + 0.0722 * channel(Color.blue(color))
  }

  private fun contrast(a: Int, b: Int) = (max(luminance(a), luminance(b)) + 0.05) / (min(luminance(a), luminance(b)) + 0.05)

  @Test
  fun `text stays legible over a white and a black photo`() {
    val text = ContextCompat.getColor(context, R.color.session_notification_text)
    for (rest in listOf(null, Rest(NOW - 30_000, NOW + 90_000))) {
      for (color in listOf(Color.WHITE, Color.BLACK)) {
        val view = expanded(content(session(rest = rest, next = bench.copy(photo = photo(color, "legible-$color")))))
        val drawn = (photoOf(view)!!.drawable as BitmapDrawable).bitmap
        val ratio = contrast(text, drawn.getPixel(drawn.width / 2, drawn.height / 2))
        assertTrue("$ratio", ratio >= 4.5)
      }
    }
  }

  @Test
  fun `the rest's end still comes as a heads-up, and stays quiet otherwise`() {
    fun importance(announce: Boolean) =
      manager.getNotificationChannel(posted(content(session(), now = NOW + 90_000), announce = announce).channelId).importance
    assertEquals(NotificationManager.IMPORTANCE_DEFAULT, importance(false))
    assertEquals(NotificationManager.IMPORTANCE_HIGH, importance(true))
  }

  @Test
  @Config(qualifiers = "w320dp-h640dp-xxxhdpi")
  fun `the Live Update of Android 16 has the photo as its large icon, cut square and small, and the two buttons`() {
    fun live(next: NextSet) = posted(content(session(rest = null, next = next)), livePoster)
    val with = live(bench.copy(photo = photo(Color.WHITE)))
    val icon = (with.getLargeIcon().loadDrawable(context) as BitmapDrawable).bitmap
    assertEquals(192 to 192, icon.width to icon.height)
    assertEquals(listOf("Done", "Edit"), with.actions.map { it.title.toString() })
    assertNull(live(bench).getLargeIcon())
  }
}
