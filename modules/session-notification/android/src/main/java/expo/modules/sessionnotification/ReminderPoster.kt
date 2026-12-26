package expo.modules.sessionnotification

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.util.Log
import androidx.core.app.NotificationCompat

private const val NOTIFICATION_ID = 4111
private const val CHANNEL = "workout-reminder"
private const val OPEN_REQUEST = 22

// The app's `accent`.
private const val COLOR = 0xFF8FB996.toInt()

/** Draws the reminder and posts it, on a channel of its own that the user can switch off or silence apart. */
internal class ReminderPoster(private val context: Context) {
  private val manager = context.getSystemService(NotificationManager::class.java)

  init {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val channel = NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_DEFAULT)
      channel.description = "Comes before the time of a workout on your training days"
      manager.createNotificationChannel(channel)
    }
  }

  /** `until`: how long it may stand, in milliseconds. A workout of yesterday is nothing to be reminded of. */
  fun post(reminder: Reminder, day: String, until: Long) {
    val notification = NotificationCompat.Builder(context, CHANNEL)
      .setSmallIcon(R.drawable.session_notification_icon)
      .setColor(COLOR)
      .setContentTitle(reminder.title)
      .setContentText(reminder.text.ifEmpty { null })
      .setContentIntent(open(reminder.link))
      .setAutoCancel(true)
      .setTimeoutAfter(until)
      .setCategory(NotificationCompat.CATEGORY_REMINDER)
      .addAction(0, "Tomorrow", ReminderReceiver.pendingPushBack(context, reminder.workoutTemplateId, day))
      .build()
    try {
      // Android drops it without an error when the user does not allow notifications.
      manager.notify(NOTIFICATION_ID, notification)
    } catch (error: RuntimeException) {
      Log.w("WorkoutReminder", "The reminder could not be posted", error)
    }
  }

  fun cancel() = manager.cancel(NOTIFICATION_ID)

  /** Opens the app at `link`, in the app itself whatever else may answer such an address. */
  private fun open(link: String): PendingIntent {
    val intent = Intent(Intent.ACTION_VIEW, Uri.parse(link)).setPackage(context.packageName).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    return PendingIntent.getActivity(context, OPEN_REQUEST, intent, PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
  }
}
