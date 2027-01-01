package expo.modules.sessionnotification

import android.content.ActivityNotFoundException
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.provider.Settings
import android.util.Log
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

private const val ACTIONS = "actions"

/** The live Session's notification, as index.ts describes it. */
class SessionNotificationModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val listener: () -> Unit = { sendEvent(ACTIONS) }

  override fun definition() = ModuleDefinition {
    Name("SessionNotification")
    Events(ACTIONS)

    OnStartObserving(ACTIONS) { SessionNotifications.listen(listener) }
    OnStopObserving(ACTIONS) { SessionNotifications.stopListening(listener) }
    OnDestroy { SessionNotifications.stopListening(listener) }

    Function("show") { state: StateRecord -> SessionNotifications.show(context, state.toState()) }
    Function("clear") { SessionNotifications.clear(context) }
    Function("takeActions") { SessionNotifications.takeActions(context).map(::toJavaScript) }
    Function("canScheduleExactAlarms") { SessionNotifications.canBeExact(context) }
    Function("openExactAlarmSettings") { openExactAlarmSettings() }
  }

  private fun openExactAlarmSettings() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return
    val intent = Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${context.packageName}"))
      .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
    try {
      context.startActivity(intent)
    } catch (error: ActivityNotFoundException) {
      Log.w("SessionNotification", "This phone has no setting for exact alarms", error)
    }
  }
}

// A JavaScript number is a double, which holds epoch milliseconds exactly.
private fun toJavaScript(action: Action): Map<String, Any?> = when (action) {
  is Action.RestChanged -> mapOf("kind" to "rest", "rest" to action.rest?.let(::toJavaScript), "at" to action.at.toDouble())
  is Action.Amount -> mapOf("kind" to "amount", "token" to action.token, "reps" to action.reps, "at" to action.at.toDouble())
  is Action.Log -> mapOf("kind" to "log", "token" to action.token, "reps" to action.reps, "at" to action.at.toDouble())
}

private fun toJavaScript(rest: Rest): Map<String, Any?> = mapOf(
  "startedAt" to rest.startedAt.toDouble(),
  "endsAt" to rest.endsAt.toDouble(),
  "pausedAt" to rest.pausedAt?.toDouble(),
)

internal class StateRecord : Record {
  @Field val title: String = ""
  @Field val startedAt: Double = 0.0
  @Field val loggedAt: Double? = null
  @Field val rest: RestRecord? = null
  @Field val restNote: String? = null
  @Field val next: SetRecord? = null
  @Field val alert: AlertRecord = AlertRecord()
  @Field val done: String = ALL_LOGGED

  fun toState() = SessionState(
    title = title,
    startedAt = startedAt.toLong(),
    loggedAt = loggedAt?.toLong(),
    rest = rest?.let { Rest(it.startedAt.toLong(), it.endsAt.toLong(), it.pausedAt?.toLong()) },
    restNote = restNote,
    next = next?.toNextSet(),
    alert = AlertSettings(alert.vibrate, alert.sound, alert.warningSeconds.toInt()),
    done = done,
  )
}

internal class RestRecord : Record {
  @Field val startedAt: Double = 0.0
  @Field val endsAt: Double = 0.0
  @Field val pausedAt: Double? = null
}

internal class SetRecord : Record {
  @Field val token: String = ""
  @Field val exercise: String = ""
  @Field val position: String = ""
  @Field val load: String? = null
  @Field val reps: Double? = null
  @Field val previous: String? = null
  @Field val restSeconds: Double = 0.0
  @Field val restNote: String? = null
  @Field val canLog: Boolean = false
  @Field val last: Boolean = false
  @Field val doneAfterSeconds: Double = 0.0
  @Field val countsFrom: Double? = null
  @Field val donePerRepSeconds: Double = 0.0
  @Field val doneAtLeastSeconds: Double = 0.0

  fun toNextSet() = NextSet(
    token, exercise, position, load, reps?.toInt(), previous, restSeconds.toInt(), restNote, canLog, last,
    doneAfterSeconds.toInt(), countsFrom?.toLong(), donePerRepSeconds.toInt(), doneAtLeastSeconds.toInt(),
  )
}

internal class AlertRecord : Record {
  @Field val vibrate: Boolean = false
  @Field val sound: Boolean = false
  @Field val warningSeconds: Double = 0.0
}
