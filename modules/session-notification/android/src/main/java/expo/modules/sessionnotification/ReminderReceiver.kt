package expo.modules.sessionnotification

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri

private const val REMIND = "expo.modules.sessionnotification.REMIND"
private const val PUSH_BACK = "expo.modules.sessionnotification.PUSH_BACK"
private const val ALARM_REQUEST = 20
private const val PUSH_BACK_REQUEST = 21

/** What takes the alarm away or makes it come at the wrong time of day. */
private val CLOCK_ACTIONS = setOf(
  Intent.ACTION_BOOT_COMPLETED,
  Intent.ACTION_MY_PACKAGE_REPLACED,
  Intent.ACTION_TIME_CHANGED,
  Intent.ACTION_TIMEZONE_CHANGED,
)

/** Hears the reminder's alarm, its notification's button, and the phone starting or changing its clock. */
class ReminderReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    when (intent.action) {
      REMIND, in CLOCK_ACTIONS -> WorkoutReminders.wake(context)
      PUSH_BACK -> {
        val day = intent.data?.getQueryParameter("day") ?: return
        val workoutTemplateId = intent.data?.getQueryParameter("id") ?: return
        WorkoutReminders.pushBack(context, workoutTemplateId, day)
      }
    }
  }

  internal companion object {
    fun pendingAlarm(context: Context): PendingIntent =
      PendingIntent.getBroadcast(context, ALARM_REQUEST, intent(context, REMIND), PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)

    /** What it pushes back is in the Intent's data, so that a new notification cannot change what a button still on the screen does. */
    fun pendingPushBack(context: Context, workoutTemplateId: String, day: String): PendingIntent {
      val data = Uri.Builder().scheme("workout-reminder").authority("push-back")
        .appendQueryParameter("id", workoutTemplateId)
        .appendQueryParameter("day", day)
        .build()
      return PendingIntent.getBroadcast(
        context,
        PUSH_BACK_REQUEST,
        intent(context, PUSH_BACK).setData(data),
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    }

    private fun intent(context: Context, action: String) = Intent(context, ReminderReceiver::class.java)
      .setAction(action)
      .addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
  }
}
