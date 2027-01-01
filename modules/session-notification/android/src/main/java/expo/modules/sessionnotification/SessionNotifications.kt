package expo.modules.sessionnotification

import android.annotation.SuppressLint
import android.app.ActivityManager
import android.app.ActivityManager.RunningAppProcessInfo
import android.content.BroadcastReceiver.PendingResult
import android.content.Context
import android.os.Handler
import android.os.Looper
import kotlin.math.min

/** How long the warning's broadcast is kept, so that the process is not frozen before the rest is over; Android allows 10 seconds. */
private const val WARNING_MS = 8000L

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
    val clock = RestClock { endsAt -> restRanOut(context, endsAt) }
    val hintClock = RestClock { redraw(context) }

    fun schedule(before: Held?, after: Held, now: Long) {
      val plan = alarmPlan(before, after, now)
      val endsAt = after.state.rest?.endsAt
      alarms.apply(plan, endsAt)
      if (plan.end != AlarmChange.Leave) clock.set(endsAt.takeIf { plan.end is AlarmChange.Set }, now)
      if (plan.hint != AlarmChange.Leave) hintClock.set((plan.hint as? AlarmChange.Set)?.at, now)
    }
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
    parts.schedule(before, after, now)
    parts.post(after, now)
    finishBroadcasts()
  }

  @Synchronized
  fun clear(context: Context) {
    val parts = parts(context)
    parts.alert.stop()
    parts.alarms.cancel()
    parts.clock.set(null, 0)
    parts.hintClock.set(null, 0)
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
    parts.schedule(before, after, now)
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

  /** `broadcast` is finished once the alarm has done what it is for. */
  fun alarmWentOff(context: Context, kind: RestAlarms.Kind, endsAt: Long, broadcast: PendingResult) {
    val waits: Long = when (kind) {
      RestAlarms.Kind.WARNING -> warned(context, endsAt)
      RestAlarms.Kind.END -> {
        ended(context, endsAt)
        0L
      }
      RestAlarms.Kind.HINT -> {
        hintDue(context)
        0L
      }
    }
    if (waits == 0L) broadcast.finish() else Handler(Looper.getMainLooper()).postDelayed(broadcast::finish, waits)
  }

  /** Warns of the rest's end, and stays awake for it. Returns how long the process has to be kept. */
  @Synchronized
  private fun warned(context: Context, endsAt: Long): Long {
    val parts = parts(context)
    val now = System.currentTimeMillis()
    parts.alarms.wentOff(RestAlarms.Kind.WARNING)
    val held = parts.store.held?.takeIf { it.restIsEnding(endsAt, now) } ?: return 0
    parts.alert.warning(endsAt - now)
    // The process may be a new one, which has yet to time the end.
    parts.clock.set(held.state.rest?.endsAt, now)
    return min(endsAt - now, WARNING_MS)
  }

  @Synchronized
  private fun ended(context: Context, endsAt: Long) {
    parts(context).alarms.wentOff(RestAlarms.Kind.END)
    restRanOut(context, endsAt)
  }

  @Synchronized
  private fun hintDue(context: Context) {
    parts(context).alarms.wentOff(RestAlarms.Kind.HINT)
    redraw(context)
  }

  /**
   * Draws the notification that is shown again as it now reads, quietly: from the alarm that asks whether the set is done, or from
   * its clock.
   */
  @Synchronized
  private fun redraw(context: Context) {
    val parts = parts(context)
    val held = parts.store.held ?: return
    val content = held.redrawn(parts.poster.isShown(), System.currentTimeMillis()) ?: return
    parts.post(held, content)
  }

  /** The end of a rest, from its alarm or from the clock, whichever is first: the other finds it settled. */
  @Synchronized
  private fun restRanOut(context: Context, endsAt: Long) {
    val parts = parts(context)
    val now = System.currentTimeMillis()
    val before = parts.store.held ?: return
    val onTime = isOnTime(endsAt, now)
    val announce = onTime && !isInForeground()
    val after = before.restEnded(endsAt, announce, now)
    if (after == null) {
      // A rest since paused, changed or settled, or the clock was turned back: the present rest keeps its alarms.
      parts.schedule(before, before, now)
      return
    }
    parts.store.save(after)
    parts.schedule(before, after, now)
    if (onTime) parts.alert.restOver(after.state.alert)
    parts.post(after, now, announce)
  }

  private fun Parts.post(held: Held, now: Long, announce: Boolean = false) = post(held, held.content(now), announce)

  private fun Parts.post(held: Held, content: NotificationContent, announce: Boolean = false) {
    val rest = held.state.rest
    poster.post(content, announced = rest != null && rest.endsAt == held.announcedEnd, announce)
  }

  private fun isInForeground(): Boolean {
    val process = RunningAppProcessInfo()
    ActivityManager.getMyMemoryState(process)
    return process.importance == RunningAppProcessInfo.IMPORTANCE_FOREGROUND
  }
}
