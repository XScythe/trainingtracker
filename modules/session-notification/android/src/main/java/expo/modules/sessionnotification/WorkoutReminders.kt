package expo.modules.sessionnotification

import android.annotation.SuppressLint
import android.app.AlarmManager
import android.content.Context
import java.util.TimeZone

/**
 * The reminder of the workout planned next: what the app last said of it, its one alarm and its notification. Apart from the live
 * Session's notification in all of it. The app calls it on the JavaScript thread, the receiver on the main thread, and either may be the
 * first in the process: everything goes through one lock.
 */
@SuppressLint("StaticFieldLeak") // Only the application's context is kept.
internal object WorkoutReminders {
  private class Parts(val context: Context) {
    val store = ReminderStore(context)
    val poster = ReminderPoster(context)
    val alarms: AlarmManager = context.getSystemService(AlarmManager::class.java)
  }

  private var made: Parts? = null

  /** Tells the app's JavaScript of a push-back; null while none listens. */
  private var listener: (() -> Unit)? = null

  private fun parts(context: Context): Parts = made ?: Parts(context.applicationContext).also { made = it }

  @Synchronized
  fun listen(listener: () -> Unit) {
    this.listener = listener
  }

  /** Does nothing when another listener has taken this one's place. */
  @Synchronized
  fun stopListening(listener: () -> Unit) {
    if (this.listener === listener) this.listener = null
  }

  /** Reminds of nothing for null. */
  @Synchronized
  fun remind(context: Context, reminder: Reminder?) {
    val parts = parts(context)
    val before = parts.store.held
    val after = reminder?.let { held(before, it) }
    parts.store.save(after)
    parts.store.settleTaken()
    if (after?.stillStands() != true) parts.poster.cancel()
    parts.set(after?.let { reminderAlarm(before, it, System.currentTimeMillis(), TimeZone.getDefault()) } ?: AlarmChange.Cancel)
  }

  @Synchronized
  fun takePushBack(context: Context): PushBack? = parts(context).store.takePushBack()

  /**
   * The alarm went off, or the phone started or changed its clock, which drops or misplaces the alarm: shows what is due, and sets the
   * next alarm.
   */
  @Synchronized
  fun wake(context: Context) {
    val parts = parts(context)
    val now = System.currentTimeMillis()
    val zone = TimeZone.getDefault()
    var held = parts.store.held ?: return
    held.dueDay(now, zone)?.let { day ->
      held = held.copy(shownFor = day)
      parts.store.save(held)
      parts.poster.post(held.reminder, day, until = maxOf(momentOf(dayAfter(day), 0, zone) - now, LATE_MS))
    }
    parts.set(held.nextAt(now, zone)?.let { AlarmChange.Set(it) } ?: AlarmChange.Cancel)
  }

  /** The notification's "Tomorrow", for the workout and the day it was drawn with. */
  fun pushBack(context: Context, workoutTemplateId: String, day: String) = tell(pushedBack(context, workoutTemplateId, day))

  private fun tell(listener: (() -> Unit)?) {
    listener?.invoke()
  }

  @Synchronized
  private fun pushedBack(context: Context, workoutTemplateId: String, day: String): (() -> Unit)? {
    val parts = parts(context)
    parts.poster.cancel()
    val now = System.currentTimeMillis()
    val zone = TimeZone.getDefault()
    // Of another workout, or moved in the app since: the notification was out of date.
    val before = parts.store.held?.takeIf { it.reminder.workoutTemplateId == workoutTemplateId && it.shownFor == day } ?: return null
    val (after, pushBack) = before.pushedBack(day, dayOf(now, zone))
    parts.store.save(after, pushBack)
    parts.set(after.nextAt(now, zone)?.let { AlarmChange.Set(it) } ?: AlarmChange.Cancel)
    return listener
  }

  private fun Parts.set(change: AlarmChange) {
    val alarm = ReminderReceiver.pendingAlarm(context)
    when (change) {
      AlarmChange.Leave -> return
      AlarmChange.Cancel -> alarms.cancel(alarm)
      // A few minutes late is good enough, and costs the battery less than an exact one.
      is AlarmChange.Set -> alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, change.at, alarm)
    }
  }
}
