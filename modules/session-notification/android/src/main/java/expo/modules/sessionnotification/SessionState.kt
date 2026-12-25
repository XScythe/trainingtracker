package expo.modules.sessionnotification

/** The state of index.ts, field for field. Times are epoch milliseconds. */
internal data class SessionState(
  val title: String,
  val startedAt: Long,
  val rest: Rest?,
  val restNote: String?,
  val next: NextSet?,
  val alert: AlertSettings,
)

internal data class Rest(val startedAt: Long, val endsAt: Long)

internal data class NextSet(
  val token: String,
  val exercise: String,
  val position: String,
  val load: String?,
  val reps: Int?,
  val previous: String?,
  val restSeconds: Int,
  val restNote: String?,
  val canLog: Boolean,
) {
  /** What to do, as "60 kg × 8", "8 reps" or "60 s"; null when there is nothing to say. */
  val amount: String?
    get() = when {
      load != null && reps != null -> "$load × $reps"
      reps != null -> if (reps == 1) "1 rep" else "$reps reps"
      else -> load
    }
}

internal data class AlertSettings(val vibrate: Boolean, val sound: Boolean, val warningSeconds: Int)

/** What index.ts calls a SessionNotificationAction. */
internal sealed interface Action {
  val at: Long

  data class RestMoved(val endsAt: Long?, override val at: Long) : Action
  data class Amount(val token: String, val reps: Int, override val at: Long) : Action
  data class Log(val token: String, val reps: Int?, override val at: Long) : Action
}

/** A tap on a button. It names the rest or the set the button was drawn for, so that a button left over does nothing. */
internal sealed interface Tap {
  data class MoveRest(val restStartedAt: Long, val seconds: Int) : Tap
  data class SkipRest(val restStartedAt: Long) : Tap
  data class StepReps(val token: String, val step: Int) : Tap
  data class LogSet(val token: String) : Tap
}

/** The app's state as native code keeps it, with what happened to it since the app gave it. */
internal data class Held(
  val state: SessionState,
  /** What the notification logged, when the set after it is not known yet: "60 kg × 8", or "" for a set without amount. */
  val logged: String? = null,
  /** The end of a rest that needs no alert any more: it was given, or the rest was already over when it was set. */
  val settledEnd: Long? = null,
  /** The end of a rest that was announced with a heads-up notification. */
  val announcedEnd: Long? = null,
)
