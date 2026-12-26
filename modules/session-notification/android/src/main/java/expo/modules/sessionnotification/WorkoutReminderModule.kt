package expo.modules.sessionnotification

import android.content.Context
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record

private const val PUSHED_BACK = "pushedBack"

/** The reminder of the workout planned next, as workout-reminder.ts describes it. */
class WorkoutReminderModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val listener: () -> Unit = { sendEvent(PUSHED_BACK) }

  override fun definition() = ModuleDefinition {
    Name("WorkoutReminder")
    Events(PUSHED_BACK)

    OnStartObserving(PUSHED_BACK) { WorkoutReminders.listen(listener) }
    OnStopObserving(PUSHED_BACK) { WorkoutReminders.stopListening(listener) }
    OnDestroy { WorkoutReminders.stopListening(listener) }

    Function("remind") { reminder: ReminderRecord -> WorkoutReminders.remind(context, reminder.toReminder()) }
    Function("clear") { WorkoutReminders.remind(context, null) }
    Function("takePushBack") {
      WorkoutReminders.takePushBack(context)?.let { mapOf("workoutTemplateId" to it.workoutTemplateId, "day" to it.day) }
    }
  }
}

internal class ReminderRecord : Record {
  @Field val workoutTemplateId: String = ""
  @Field val title: String = ""
  @Field val text: String = ""
  @Field val link: String = ""
  @Field val time: Double = 0.0
  @Field val minutesBefore: Double = 0.0
  @Field val days: List<String> = emptyList()

  fun toReminder() = Reminder(workoutTemplateId, title, text, link, time.toInt(), minutesBefore.toInt(), days)
}
