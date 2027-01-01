package expo.modules.sessionnotification

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.SystemClock
import android.util.Log
import android.util.TypedValue
import android.view.View
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat

private const val NOTIFICATION_ID = 4110
private const val QUIET_CHANNEL = "session"
private const val ALERT_CHANNEL = "session-rest-over"

// Not the launcher's or the reminder's, whose PendingIntents this one must not replace.
private const val EDIT_REQUEST = 23

// A name longer than this is set smaller, so that two lines hold the longest the app comes with, at a text size a step up.
private const val LONG_NAME = 40
private const val LONGEST_NAME = 54

// The app's `accent` for a set and `info` for a rest. The system makes them legible on its own light or dark shade.
private const val SET_COLOR = 0xFF8FB996.toInt()
private const val REST_COLOR = 0xFF8AB2D0.toInt()

/**
 * Draws the content and posts it. There is one notification only: at a rest's end it moves to a channel of high importance, which
 * makes it a heads-up, and it moves back when the user goes on. So nothing is left over next to it.
 */
internal class NotificationPoster(private val context: Context, private val sdk: Int = Build.VERSION.SDK_INT) {
  private data class Posted(val content: NotificationContent, val channel: String)

  private val manager = context.getSystemService(NotificationManager::class.java)
  private val photos = NotificationPhoto(context)
  private var posted: Posted? = null

  init {
    createChannels()
  }

  /**
   * `announced`: the content stands under the announcement of the rest's end. `announce`: it is that announcement, and the only
   * update the user is to notice.
   */
  fun post(content: NotificationContent, announced: Boolean, announce: Boolean) {
    try {
      // An announcement the user swiped away does not come back on top of the screen when the app draws the notification again.
      val alerts = announce || (announced && isShown())
      val channel = if (alerts && !isBlocked(ALERT_CHANNEL)) ALERT_CHANNEL else QUIET_CHANNEL
      val next = Posted(content, channel)
      if (!announce && next == posted && isShown()) return
      // Android drops it without an error when the user does not allow notifications.
      manager.notify(NOTIFICATION_ID, build(content, channel, announce))
      posted = next
    } catch (error: RuntimeException) {
      Log.w("SessionNotification", "The notification could not be posted", error)
    }
  }

  fun cancel() {
    manager.cancel(NOTIFICATION_ID)
    posted = null
  }

  private fun isShown() = manager.activeNotifications.any { it.id == NOTIFICATION_ID }

  private fun isBlocked(channel: String) = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
    manager.getNotificationChannel(channel)?.importance == NotificationManager.IMPORTANCE_NONE

  private fun createChannels() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
    // Default rather than low importance: phones may leave "silent" notifications off the lock screen.
    val quiet = NotificationChannel(QUIET_CHANNEL, "Session in progress", NotificationManager.IMPORTANCE_DEFAULT)
    quiet.description = "The rest, the next set and its buttons, during a Session"
    val alert = NotificationChannel(ALERT_CHANNEL, "Rest over", NotificationManager.IMPORTANCE_HIGH)
    alert.description = "Shows on top of the screen when a rest ends. The app's settings govern its vibration and sound."
    for (channel in listOf(quiet, alert)) {
      channel.setSound(null, null)
      channel.enableVibration(false)
      channel.setShowBadge(false)
      channel.lockscreenVisibility = Notification.VISIBILITY_PUBLIC
    }
    manager.createNotificationChannels(listOf(quiet, alert))
  }

  private fun build(content: NotificationContent, channel: String, announce: Boolean): Notification {
    val builder = NotificationCompat.Builder(context, channel)
      .setSmallIcon(R.drawable.session_notification_icon)
      .setColor(if (content.isRest) REST_COLOR else SET_COLOR)
      .setContentTitle(content.headline)
      .setContentText(content.next)
      .setSubText(content.session)
      .setContentIntent(openApp())
      .setOngoing(true)
      .setAutoCancel(false)
      .setOnlyAlertOnce(!announce)
      .setCategory(NotificationCompat.CATEGORY_WORKOUT)
      .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
      .setPriority(if (channel == ALERT_CHANNEL) NotificationCompat.PRIORITY_HIGH else NotificationCompat.PRIORITY_DEFAULT)
    if (announce && Build.VERSION.SDK_INT < Build.VERSION_CODES.O) {
      // Before channels, only a notification that vibrates becomes a heads-up. This one does so for no time.
      builder.setVibrate(longArrayOf(0))
    }
    if (sdk >= Build.VERSION_CODES.BAKLAVA) drawLiveUpdate(builder, content) else drawCustom(builder, content)
    return builder.build()
  }

  /**
   * A Live Update must use a standard template, and the system draws its buttons. It counts in the header and in the status bar's
   * chip; a paused time stands in the title and the chip as text. There is no progress bar: nothing would move it while the app
   * does not run. The photo is the template's large icon, the one place it has for a picture: our own views would cost the chip.
   */
  private fun drawLiveUpdate(builder: NotificationCompat.Builder, content: NotificationContent) {
    val lines = listOfNotNull(content.next, content.note, content.previous).joinToString("\n")
    builder
      .setStyle(NotificationCompat.BigTextStyle().bigText(lines))
      .setRequestPromotedOngoing(true)
      .setLargeIcon(photos.square(content.photo))
    for (button in content.buttons) builder.addAction(action(button, content.link))
    when (val timer = content.timer) {
      is Timer.Counting -> builder
        .setWhen(timer.at)
        .setShowWhen(true)
        .setUsesChronometer(true)
        .setChronometerCountDown(timer.down)
      is Timer.Still -> builder
        .setContentTitle("${content.status}, ${timer.text} left")
        .setShowWhen(false)
        .setShortCriticalText(timer.text)
      null -> builder.setShowWhen(false)
    }
  }

  private fun action(button: Button, link: String) =
    NotificationCompat.Action.Builder(iconOf(button.sign), button.label, pending(button, link)).build()

  /** A button without a tap opens the app; an activity, as Android lets no receiver start one. */
  private fun pending(button: Button, link: String): PendingIntent? {
    button.tap?.let { return SessionNotificationReceiver.pendingTap(context, it) }
    if (link.isEmpty()) return openApp()
    val address = if (button.sign == Sign.PLAN) "$link?view=plan" else link
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(address)).setPackage(context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(context, EDIT_REQUEST, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }

  /**
   * Our own views, on the Exercise's photo. The buttons are in them, since the system would draw them as words alone; a watch, which
   * has no views, gets them as actions.
   */
  private fun drawCustom(builder: NotificationCompat.Builder, content: NotificationContent) {
    builder
      .setShowWhen(false)
      .setStyle(NotificationCompat.DecoratedCustomViewStyle())
      .setCustomContentView(collapsed(content))
      .setCustomBigContentView(expanded(content))
      .extend(NotificationCompat.WearableExtender().addActions(content.buttons.map { action(it, content.link) }))
    // The heads-up at a rest's end would be the collapsed view, which has no word for what happened.
    if (content.restOver) builder.setCustomHeadsUpContentView(headsUp(content))
  }

  /**
   * The one row: the clock and the Exercise in one text, which takes as many lines and as small a size as a long name needs, and
   * one button.
   */
  private fun collapsed(content: NotificationContent) = views(R.layout.session_notification_collapsed, content).apply {
    // The Exercise, and in one without a set to do how it stands: there is no room for both.
    val name = content.exercise ?: content.status
    when (val timer = content.timer) {
      // The Chronometer writes the time where "%s" stands, and reads the rest as a format too.
      is Timer.Counting -> {
        val base = baseOf(timer)
        setChronometer(R.id.timer, base, "%s · ${name.replace("%", "%%")}", true)
        // Android writes the text as the base is set, which it did before it had the format: set again, the name is there at once.
        setLong(R.id.timer, "setBase", base)
      }
      is Timer.Still -> setTextViewText(R.id.still, "${timer.text} · $name")
      null -> setTextOrHide(R.id.still, name)
    }
    setButton(R.id.quick, R.id.quick_sign, R.id.quick_word, content.quick, content)
  }

  /** The collapsed view with "Rest over" where the clock is, which has counted nothing yet. */
  private fun headsUp(content: NotificationContent) = collapsed(content).apply {
    setViewVisibility(R.id.timer, View.GONE)
    setTextOrHide(R.id.still, listOfNotNull(content.status, content.exercise).joinToString(" · "))
  }

  private fun expanded(content: NotificationContent) = views(R.layout.session_notification_expanded, content).apply {
    setTextViewText(R.id.headline, content.headline)
    setTextViewText(R.id.title, content.title)
    setTextOrHide(R.id.amount, content.amount)
    setTextOrHide(R.id.note, content.note)
    setTextOrHide(R.id.previous, content.previous)
    // With both lines under the amount, all above them is set smaller: at full size they would not fit the height there is.
    val isFull = content.note != null && content.previous != null
    setSize(R.id.timer, if (isFull) 24f else 28f)
    setSize(R.id.still, if (isFull) 24f else 28f)
    setSize(R.id.headline, if (isFull) 12f else 13f)
    val length = content.title.length
    setSize(R.id.title, if (length > LONGEST_NAME) 10f else if (length > LONG_NAME) 11f else if (isFull) 12f else 14f)
    setSize(R.id.amount, if (isFull) 16f else 18f)
    setViewVisibility(R.id.buttons, if (content.buttons.isEmpty()) View.GONE else View.VISIBLE)
    setButton(R.id.first, R.id.first_sign, R.id.first_word, content.buttons.getOrNull(0), content)
    setButton(R.id.second, R.id.second_sign, R.id.second_word, content.buttons.getOrNull(1), content)
  }

  private fun RemoteViews.setSize(id: Int, sp: Float) = setTextViewTextSize(id, TypedValue.COMPLEX_UNIT_SP, sp)

  private fun views(layout: Int, content: NotificationContent) = RemoteViews(context.packageName, layout).apply {
    val ground = if (content.isRest) R.color.session_notification_rest_ground else R.color.session_notification_set_ground
    setInt(
      R.id.root,
      "setBackgroundResource",
      if (content.isRest) R.drawable.session_notification_ground_rest else R.drawable.session_notification_ground_set,
    )
    val photo = photos.on(ContextCompat.getColor(context, ground), content.photo)
    setViewVisibility(R.id.photo, if (photo == null) View.GONE else View.VISIBLE)
    photo?.let { setImageViewBitmap(R.id.photo, it) }
    val timer = content.timer
    setTextOrHide(R.id.still, (timer as? Timer.Still)?.text)
    setViewVisibility(R.id.timer, if (timer is Timer.Counting) View.VISIBLE else View.GONE)
    if (timer is Timer.Counting) {
      setChronometer(R.id.timer, baseOf(timer), null, true)
      setChronometerCountDown(R.id.timer, timer.down)
    }
  }

  /** A Chronometer counts on the clock that starts with the phone. */
  private fun baseOf(timer: Timer.Counting) = SystemClock.elapsedRealtime() + (timer.at - System.currentTimeMillis())

  private fun RemoteViews.setButton(id: Int, sign: Int, word: Int, button: Button?, content: NotificationContent) {
    setViewVisibility(id, if (button == null) View.GONE else View.VISIBLE)
    if (button == null) return
    // Done and Start set are what the user came for, and stand out.
    val isMain = button.sign == Sign.DONE || button.sign == Sign.START
    setImageViewResource(sign, iconOf(button.sign))
    setTextViewText(word, button.label)
    setTextColor(
      word,
      ContextCompat.getColor(
        context,
        if (isMain) R.color.session_notification_on_main_button else R.color.session_notification_on_button,
      ),
    )
    setContentDescription(id, button.description)
    setInt(
      id,
      "setBackgroundResource",
      when {
        !isMain -> R.drawable.session_notification_button
        content.isRest -> R.drawable.session_notification_button_rest_main
        else -> R.drawable.session_notification_button_set_main
      },
    )
    setOnClickPendingIntent(id, pending(button, content.link))
  }

  private fun iconOf(sign: Sign) = when (sign) {
    Sign.PAUSE -> R.drawable.session_notification_pause
    // Not ▶, which is the set's.
    Sign.CONTINUE -> R.drawable.session_notification_continue
    Sign.START -> R.drawable.session_notification_play
    Sign.DONE -> R.drawable.session_notification_check
    Sign.EDIT -> R.drawable.session_notification_edit
    Sign.PLAN -> R.drawable.session_notification_plan
  }

  private fun RemoteViews.setTextOrHide(id: Int, text: String?) {
    setViewVisibility(id, if (text == null) View.GONE else View.VISIBLE)
    setTextViewText(id, text.orEmpty())
  }

  /** Opens the app as its launcher icon does, which brings back the screen it was left on. */
  private fun openApp(): PendingIntent? {
    val intent = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return null
    intent.setPackage(null)
    intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP)
    return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }
}
