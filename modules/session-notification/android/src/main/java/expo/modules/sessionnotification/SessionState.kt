package expo.modules.sessionnotification

/** The state of index.ts, field for field. Times are epoch milliseconds. */
internal data class SessionState(
  val title: String,
  val startedAt: Long,
  /** When the last set was logged; null before the first. */
  val loggedAt: Long?,
  val rest: Rest?,
  val restNote: String?,
  val next: NextSet?,
  val alert: AlertSettings,
  /** What to say once there is no next. */
  val done: String = ALL_LOGGED,
)

internal const val ALL_LOGGED = "All sets logged"

/** A rest held since `pausedAt` keeps the end it had then, and moves it once it runs on. */
internal data class Rest(val startedAt: Long, val endsAt: Long, val pausedAt: Long? = null)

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
  /** Whether nothing is left to do after it, so that no rest follows. */
  val last: Boolean,
  /** How long it is under way before it is probably done; 0 where the app did not say. */
  val doneAfterSeconds: Int = 0,
  /** That time counts no earlier than this; without a rest it is when the set was begun, and null where nothing says that. */
  val countsFrom: Long? = null,
  /** What each rep adds to [doneAfterSeconds], for a set whose reps decide it; 0 for any other. */
  val donePerRepSeconds: Int = 0,
  val doneAtLeastSeconds: Int = 0,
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

  /** The rest as it now is; null when it was ended. */
  data class RestChanged(val rest: Rest?, override val at: Long) : Action
  data class Amount(val token: String, val reps: Int, override val at: Long) : Action
  data class Log(val token: String, val reps: Int?, override val at: Long) : Action
}

/** A tap on a button. It names the rest or the set the button was drawn for, so that a button left over does nothing. */
internal sealed interface Tap {
  data class PauseRest(val restStartedAt: Long) : Tap
  data class ContinueRest(val restStartedAt: Long) : Tap
  data class EndRest(val restStartedAt: Long) : Tap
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
  /** When the last rest was over, once it is gone from the state: the app keeps no time of a rest ended early. */
  val restEndedAt: Long? = null,
)
