package expo.modules.sessionnotification

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/** How the reminder and a push-back not yet taken are written down, so that they outlive the process and a restart. */
internal object ReminderJson {
  fun write(held: HeldReminder): String = JSONObject()
    .put("workoutTemplateId", held.reminder.workoutTemplateId)
    .put("title", held.reminder.title)
    .put("text", held.reminder.text)
    .put("link", held.reminder.link)
    .put("time", held.reminder.time)
    .put("minutesBefore", held.reminder.minutesBefore)
    .put("days", JSONArray(held.reminder.days))
    // JSONObject.put leaves a null value out.
    .put("shownFor", held.shownFor)
    .toString()

  fun read(text: String): HeldReminder {
    val json = JSONObject(text)
    val days = json.getJSONArray("days")
    return HeldReminder(
      reminder = Reminder(
        workoutTemplateId = json.getString("workoutTemplateId"),
        title = json.getString("title"),
        text = json.getString("text"),
        link = json.getString("link"),
        time = json.getInt("time"),
        minutesBefore = json.getInt("minutesBefore"),
        days = List(days.length()) { days.getString(it) },
      ),
      shownFor = if (json.has("shownFor")) json.getString("shownFor") else null,
    )
  }

  fun writePushBack(pushBack: PushBack): String =
    JSONObject().put("workoutTemplateId", pushBack.workoutTemplateId).put("day", pushBack.day).toString()

  fun readPushBack(text: String): PushBack {
    val json = JSONObject(text)
    return PushBack(json.getString("workoutTemplateId"), json.getString("day"))
  }
}

/** The reminder and the push-back the app has not taken yet, on disk. Used only under the lock of WorkoutReminders. */
internal class ReminderStore(context: Context) {
  private val preferences = context.getSharedPreferences("workout-reminder", Context.MODE_PRIVATE)

  var held: HeldReminder? = read(HELD, ReminderJson::read)
    private set

  private var pushBack: PushBack? = read(PUSH_BACK, ReminderJson::readPushBack)

  /** Given to the app, which has not said yet that it is saved: still on disk, in case the process ends first. */
  private var taken = false

  private fun <T> read(key: String, parse: (String) -> T): T? =
    // What cannot be read was written by another version of the app: the app gives it anew.
    preferences.getString(key, null)?.let { runCatching { parse(it) }.getOrNull() }

  fun save(held: HeldReminder?) {
    if (held == this.held) return
    this.held = held
    preferences.edit().putString(HELD, held?.let(ReminderJson::write)).apply()
  }

  /** Written before it returns: what the user pressed must not be lost with the process. */
  fun save(held: HeldReminder, pushBack: PushBack) {
    this.held = held
    this.pushBack = pushBack
    taken = false
    preferences.edit()
      .putString(HELD, ReminderJson.write(held))
      .putString(PUSH_BACK, ReminderJson.writePushBack(pushBack))
      .commit()
  }

  fun takePushBack(): PushBack? = pushBack.takeUnless { taken }.also { taken = true }

  /** The app has saved what it took. */
  fun settleTaken() {
    if (!taken || pushBack == null) return
    pushBack = null
    preferences.edit().remove(PUSH_BACK).apply()
  }

  private companion object {
    const val HELD = "reminder"
    const val PUSH_BACK = "pushBack"
  }
}
