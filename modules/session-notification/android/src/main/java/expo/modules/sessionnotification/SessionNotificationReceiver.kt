package expo.modules.sessionnotification

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.net.Uri

private const val TAP = "expo.modules.sessionnotification.TAP"
private const val TAP_REQUEST = 10

/** Hears the notification's buttons and the rest's alarms, also when it has to start the process for it. */
class SessionNotificationReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    if (intent.action == TAP) {
      val tap = intent.data?.let(::tapOf) ?: return
      SessionNotifications.tapped(context, tap, goAsync())
      return
    }
    val kind = RestAlarms.Kind.entries.find { it.action == intent.action } ?: return
    SessionNotifications.alarmWentOff(context, kind, intent.getLongExtra(RestAlarms.ENDS_AT, 0), goAsync())
  }

  internal companion object {
    /**
     * The tap is in the Intent's data, not its extras: each button's PendingIntent is then one of its own, and a new notification
     * cannot change what a button still on the screen does.
     */
    fun pendingTap(context: Context, tap: Tap): PendingIntent {
      val intent = Intent(context, SessionNotificationReceiver::class.java)
        .setAction(TAP)
        .setData(uriOf(tap))
        .addFlags(Intent.FLAG_RECEIVER_FOREGROUND)
      return PendingIntent.getBroadcast(
        context,
        TAP_REQUEST,
        intent,
        PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
      )
    }

    private fun uriOf(tap: Tap): Uri {
      val (kind, id, by) = when (tap) {
        is Tap.PauseRest -> Triple("pause", tap.restStartedAt.toString(), 0)
        is Tap.ContinueRest -> Triple("continue", tap.restStartedAt.toString(), 0)
        is Tap.EndRest -> Triple("end", tap.restStartedAt.toString(), 0)
        is Tap.StepReps -> Triple("step", tap.token, tap.step)
        is Tap.LogSet -> Triple("log", tap.token, 0)
      }
      return Uri.Builder().scheme("session-notification").authority(kind)
        .appendQueryParameter("id", id)
        .appendQueryParameter("by", by.toString())
        .build()
    }

    private fun tapOf(uri: Uri): Tap? {
      val id = uri.getQueryParameter("id") ?: return null
      val by = uri.getQueryParameter("by")?.toIntOrNull() ?: return null
      return when (uri.authority) {
        "pause" -> id.toLongOrNull()?.let { Tap.PauseRest(it) }
        "continue" -> id.toLongOrNull()?.let { Tap.ContinueRest(it) }
        "end" -> id.toLongOrNull()?.let { Tap.EndRest(it) }
        "step" -> Tap.StepReps(id, by)
        "log" -> Tap.LogSet(id)
        else -> null
      }
    }
  }
}
