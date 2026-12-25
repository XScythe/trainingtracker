package expo.modules.sessionnotification

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build
import android.os.SystemClock
import android.util.Log
import android.view.View
import android.widget.RemoteViews
import androidx.core.app.NotificationCompat

private const val NOTIFICATION_ID = 4110
private const val QUIET_CHANNEL = "session"
private const val ALERT_CHANNEL = "session-rest-over"

// The app's `accent` for a set and `info` for a rest. The system makes them legible on its own light or dark shade.
private const val SET_COLOR = 0xFF8FB996.toInt()
private const val REST_COLOR = 0xFF8AB2D0.toInt()

/**
 * Draws the content and posts it. There is one notification only: at a rest's end it moves to a channel of high importance, which
 * makes it a heads-up, and it moves back when the user goes on. So nothing is left over next to it.
 */
internal class NotificationPoster(private val context: Context) {
  private data class Posted(val content: NotificationContent, val channel: String)

  private val manager = context.getSystemService(NotificationManager::class.java)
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
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.BAKLAVA) drawLiveUpdate(builder, content) else drawCustom(builder, content)
    return builder.build()
  }

  /**
   * A Live Update must use a standard template, and the system draws its buttons. It counts in the header and in the status bar's
   * chip; a paused time stands in the title and the chip as text. There is no progress bar: nothing would move it while the app
   * does not run.
   */
  private fun drawLiveUpdate(builder: NotificationCompat.Builder, content: NotificationContent) {
    val lines = listOfNotNull(content.next, content.quiet).joinToString("\n")
    builder
      .setStyle(NotificationCompat.BigTextStyle().bigText(lines))
      .setRequestPromotedOngoing(true)
    for (button in content.buttons) builder.addAction(action(button))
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

  private fun action(button: Button) = NotificationCompat.Action.Builder(
    iconOf(button.sign),
    button.label,
    SessionNotificationReceiver.pendingTap(context, button.tap),
  ).build()

  /** The buttons are in the views, since the system would draw them as words alone. A watch, which has no views, gets them as actions. */
  private fun drawCustom(builder: NotificationCompat.Builder, content: NotificationContent) {
    val collapsed = views(R.layout.session_notification_collapsed, content, content.status)
    collapsed.setIconButton(R.id.quick, content.quick, content.isRest)

    val expanded = views(R.layout.session_notification_expanded, content, content.headline)
    expanded.setTextOrHide(R.id.quiet, content.quiet)
    val (main, others) = content.buttons.partition { it.sign == Sign.START || it.sign == Sign.DONE }
    expanded.setMainButton(main.firstOrNull(), content.isRest)
    expanded.setIconButton(R.id.first, others.getOrNull(0), content.isRest)
    expanded.setIconButton(R.id.second, others.getOrNull(1), content.isRest)
    expanded.setViewVisibility(R.id.buttons, if (content.buttons.isEmpty()) View.GONE else View.VISIBLE)
    builder
      .setShowWhen(false)
      .setStyle(NotificationCompat.DecoratedCustomViewStyle())
      .setCustomContentView(collapsed)
      .setCustomBigContentView(expanded)
      .extend(NotificationCompat.WearableExtender().addActions(content.buttons.map(::action)))
  }

  private fun views(layout: Int, content: NotificationContent, headline: String) = RemoteViews(context.packageName, layout).apply {
    // One view for each colour: only a colour named in the layout follows the light or dark shade.
    setTextOrHide(R.id.rest_headline, headline.takeIf { content.isRest })
    setTextOrHide(R.id.set_headline, headline.takeIf { !content.isRest })
    setTextViewText(R.id.next, content.next)
    val timer = content.timer
    setTextOrHide(R.id.still, (timer as? Timer.Still)?.text)
    setViewVisibility(R.id.timer, if (timer is Timer.Counting) View.VISIBLE else View.GONE)
    if (timer is Timer.Counting) {
      // A Chronometer counts on the clock that starts with the phone.
      val base = SystemClock.elapsedRealtime() + (timer.at - System.currentTimeMillis())
      setChronometer(R.id.timer, base, null, true)
      setChronometerCountDown(R.id.timer, timer.down)
    }
  }

  private fun RemoteViews.setMainButton(button: Button?, isRest: Boolean) {
    setTextOrHide(R.id.main, button?.label)
    if (button == null) return
    setTextViewCompoundDrawablesRelative(R.id.main, if (button.sign == Sign.DONE) iconOf(button.sign) else 0, 0, 0, 0)
    setBackground(R.id.main, isMain = true, isRest)
    setOnClickPendingIntent(R.id.main, SessionNotificationReceiver.pendingTap(context, button.tap))
  }

  private fun RemoteViews.setIconButton(id: Int, button: Button?, isRest: Boolean) {
    setViewVisibility(id, if (button == null) View.GONE else View.VISIBLE)
    if (button == null) return
    setImageViewResource(id, iconOf(button.sign))
    setContentDescription(id, button.description)
    setBackground(id, isMain = button.sign == Sign.DONE, isRest)
    setOnClickPendingIntent(id, SessionNotificationReceiver.pendingTap(context, button.tap))
  }

  private fun RemoteViews.setBackground(id: Int, isMain: Boolean, isRest: Boolean) = setInt(
    id,
    "setBackgroundResource",
    when {
      isMain && isRest -> R.drawable.session_notification_button_rest_main
      isMain -> R.drawable.session_notification_button_set_main
      isRest -> R.drawable.session_notification_button_rest
      else -> R.drawable.session_notification_button_set
    },
  )

  private fun iconOf(sign: Sign) = when (sign) {
    Sign.PAUSE -> R.drawable.session_notification_pause
    // Not ▶, which is the set's.
    Sign.CONTINUE -> R.drawable.session_notification_continue
    Sign.START -> R.drawable.session_notification_play
    Sign.DONE -> R.drawable.session_notification_check
    Sign.LESS -> R.drawable.session_notification_minus
    Sign.MORE -> R.drawable.session_notification_plus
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
