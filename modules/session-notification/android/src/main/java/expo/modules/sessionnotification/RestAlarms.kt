package expo.modules.sessionnotification

import android.app.AlarmManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.os.Build

/** The two alarms of a rest: its end, and the warning before it. */
internal class RestAlarms(private val context: Context) {
  enum class Kind(val action: String) {
    END("expo.modules.sessionnotification.REST_END"),
    WARNING("expo.modules.sessionnotification.REST_WARNING"),
  }

  private data class Setting(val at: Long, val endsAt: Long, val exact: Boolean)

  private val manager = context.getSystemService(AlarmManager::class.java)

  /** What this process last set, so that frequent updates of the notification leave the alarms alone. */
  private val settings = mutableMapOf<Kind, Setting?>()

  fun canBeExact(): Boolean = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || manager.canScheduleExactAlarms()

  fun apply(plan: AlarmPlan, endsAt: Long?) {
    apply(Kind.END, plan.end, endsAt)
    apply(Kind.WARNING, plan.warning, endsAt)
  }

  fun cancel() = apply(AlarmPlan(AlarmChange.Cancel, AlarmChange.Cancel), null)

  /** To be told when an alarm went off, so that it can be set again. */
  fun wentOff(kind: Kind) {
    settings.remove(kind)
  }

  private fun apply(kind: Kind, change: AlarmChange, endsAt: Long?) {
    when (change) {
      AlarmChange.Leave -> return
      AlarmChange.Cancel -> {
        if (kind in settings && settings[kind] == null) return
        PendingIntent.getBroadcast(context, kind.ordinal, intent(kind), PendingIntent.FLAG_NO_CREATE or PendingIntent.FLAG_IMMUTABLE)
          ?.let(manager::cancel)
        settings[kind] = null
      }
      is AlarmChange.Set -> {
        val setting = Setting(change.at, endsAt ?: return, canBeExact())
        if (settings[kind] == setting) return
        set(kind, setting)
        settings[kind] = setting
      }
    }
  }

  private fun set(kind: Kind, setting: Setting) {
    val alarm = PendingIntent.getBroadcast(
      context,
      kind.ordinal,
      intent(kind).putExtra(ENDS_AT, setting.endsAt),
      PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
    )
    if (setting.exact) {
      try {
        manager.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, setting.at, alarm)
        return
      } catch (_: SecurityException) {
        // The permission was taken away just now.
      }
    }
    manager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, setting.at, alarm)
  }

  private fun intent(kind: Kind) = Intent(context, SessionNotificationReceiver::class.java)
    .setAction(kind.action)
    .addFlags(Intent.FLAG_RECEIVER_FOREGROUND)

  companion object {
    const val ENDS_AT = "endsAt"
  }
}
