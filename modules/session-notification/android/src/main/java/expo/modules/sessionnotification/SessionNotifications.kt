package expo.modules.sessionnotification

import android.annotation.SuppressLint
import android.app.ActivityManager
import android.app.ActivityManager.RunningAppProcessInfo
import android.content.BroadcastReceiver.PendingResult
import android.content.Context
import android.os.Handler
import android.os.Looper

/** How long a tap's broadcast may keep the process running for the app's JavaScript; Android allows 10 seconds. */
private const val JAVASCRIPT_MS = 3000L

/**
 * The live Session's notification, its alarms and its alert. The app calls it on the JavaScript thread, the receiver on the main
 * thread, and either may be the first in the process: everything goes through one lock.
 */
@SuppressLint("StaticFieldLeak") // Only the application's context is kept.
internal object SessionNotifications {
  private class Parts(context: Context) {
    val store = StateStore(context)
    val poster = NotificationPoster(context)
    val alarms = RestAlarms(context)
    val alert = RestAlert(context)
  }

  private var made: Parts? = null
  private val broadcasts = mutableListOf<PendingResult>()

  /** Tells the app's JavaScript of new actions; null while none listens. */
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

  @Synchronized
  fun show(context: Context, state: SessionState) {
    val parts = parts(context)
    val now = System.currentTimeMillis()
    val before = parts.store.held
    val after = held(before, state, now)
    if (movedOn(before, after)) parts.alert.stop()
    parts.store.save(after)
    parts.store.settleTaken()
    parts.alarms.apply(alarmPlan(before, after, now), after.state.rest?.endsAt)
    parts.post(after, now)
    finishBroadcasts()
  }

  @Synchronized
  fun clear(context: Context) {
    val parts = parts(context)
    parts.alert.stop()
    parts.alarms.cancel()
    parts.store.clear()
    parts.poster.cancel()
    finishBroadcasts()
  }

  @Synchronized
  fun takeActions(context: Context): List<Action> = parts(context).store.takeActions()

  @Synchronized
  fun canBeExact(context: Context): Boolean = parts(context).alarms.canBeExact()

  /** Finishes `broadcast` at once, or when the app has answered the tap. */
  fun tapped(context: Context, tap: Tap, broadcast: PendingResult) {
    val tell = apply(context, tap, broadcast)
    if (tell == null) broadcast.finish() else tell()
  }

  /** The listener to tell of the tap, with the broadcast kept for it; null when there is nothing or nobody to tell. */
  @Synchronized
  private fun apply(context: Context, tap: Tap, broadcast: PendingResult): (() -> Unit)? {
    val parts = parts(context)
    val now = System.currentTimeMillis()
    parts.alert.stop()
    val before = parts.store.held
    if (before == null) {
      parts.poster.cancel()
      return null
    }
    val (after, action) = before.tapped(tap, parts.store.actions, now) ?: run {
      parts.post(before, now)
      return null
    }
    parts.store.save(after, action)
    parts.alarms.apply(alarmPlan(before, after, now), after.state.rest?.endsAt)
    parts.post(after, now)
    // The next tap is delivered only once this broadcast is finished, so it is held no longer than somebody uses it.
    return listener?.also { keepUntilAnswered(broadcast) }
  }

  private fun keepUntilAnswered(broadcast: PendingResult) {
    broadcasts += broadcast
    Handler(Looper.getMainLooper()).postDelayed({ finish(broadcast) }, JAVASCRIPT_MS)
  }

  @Synchronized
  private fun finish(broadcast: PendingResult) {
    if (broadcasts.remove(broadcast)) broadcast.finish()
  }

  private fun finishBroadcasts() {
    broadcasts.forEach { it.finish() }
    broadcasts.clear()
  }

  @Synchronized
  fun alarmWentOff(context: Context, kind: RestAlarms.Kind, endsAt: Long) {
    val parts = parts(context)
    val now = System.currentTimeMillis()
    parts.alarms.wentOff(kind)
    val before = parts.store.held ?: return
    if (kind == RestAlarms.Kind.WARNING) {
      if (before.restIsEnding(endsAt, now)) parts.alert.warning()
      return
    }
    val announce = !isInForeground()
    val after = before.restEnded(endsAt, announce, now)
    if (after == null) {
      // The alarm of a rest since paused or changed, or the clock was turned back: the present rest keeps its alarms.
      parts.alarms.apply(alarmPlan(before, before, now), before.state.rest?.endsAt)
      return
    }
    parts.store.save(after)
    parts.alert.restOver(after.state.alert)
    parts.post(after, now, announce)
  }

  private fun Parts.post(held: Held, now: Long, announce: Boolean = false) {
    val rest = held.state.rest
    poster.post(held.content(now), announced = rest != null && rest.endsAt == held.announcedEnd, announce)
  }

  private fun isInForeground(): Boolean {
    val process = RunningAppProcessInfo()
    ActivityManager.getMyMemoryState(process)
    return process.importance == RunningAppProcessInfo.IMPORTANCE_FOREGROUND
  }
}
