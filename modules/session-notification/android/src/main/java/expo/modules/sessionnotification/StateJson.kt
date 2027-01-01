package expo.modules.sessionnotification

import org.json.JSONArray
import org.json.JSONObject

/** How the state and the actions not yet taken are written down, so that they outlive the process. */
internal object StateJson {
  fun write(held: Held): String = JSONObject()
    .put("title", held.state.title)
    .put("startedAt", held.state.startedAt)
    .put("loggedAt", held.state.loggedAt)
    .put("rest", held.state.rest?.let(::restToJson))
    .put("restNote", held.state.restNote)
    .put("next", held.state.next?.let(::nextToJson))
    .put("done", held.state.done)
    .put("vibrate", held.state.alert.vibrate)
    .put("sound", held.state.alert.sound)
    .put("warningSeconds", held.state.alert.warningSeconds)
    .put("logged", held.logged)
    .put("settledEnd", held.settledEnd)
    .put("announcedEnd", held.announcedEnd)
    .put("restEndedAt", held.restEndedAt)
    .toString()

  fun read(text: String): Held {
    val json = JSONObject(text)
    return Held(
      state = SessionState(
        title = json.getString("title"),
        startedAt = json.getLong("startedAt"),
        loggedAt = json.longOrNull("loggedAt"),
        rest = json.optJSONObject("rest")?.let(::restFromJson),
        restNote = json.stringOrNull("restNote"),
        next = json.optJSONObject("next")?.let(::nextFromJson),
        alert = AlertSettings(json.getBoolean("vibrate"), json.getBoolean("sound"), json.getInt("warningSeconds")),
        // Written down by a version of the app that did not say it.
        done = json.optString("done", ALL_LOGGED),
      ),
      logged = json.stringOrNull("logged"),
      settledEnd = json.longOrNull("settledEnd"),
      announcedEnd = json.longOrNull("announcedEnd"),
      restEndedAt = json.longOrNull("restEndedAt"),
    )
  }

  private fun restToJson(rest: Rest) = JSONObject()
    .put("startedAt", rest.startedAt)
    .put("endsAt", rest.endsAt)
    .put("pausedAt", rest.pausedAt)

  private fun restFromJson(json: JSONObject) = Rest(json.getLong("startedAt"), json.getLong("endsAt"), json.longOrNull("pausedAt"))

  private fun nextToJson(next: NextSet) = JSONObject()
    .put("token", next.token)
    .put("exercise", next.exercise)
    .put("position", next.position)
    .put("load", next.load)
    .put("reps", next.reps)
    .put("previous", next.previous)
    .put("restSeconds", next.restSeconds)
    .put("restNote", next.restNote)
    .put("canLog", next.canLog)
    .put("last", next.last)
    .put("doneAfterSeconds", next.doneAfterSeconds)
    .put("countsFrom", next.countsFrom)
    .put("donePerRepSeconds", next.donePerRepSeconds)
    .put("doneAtLeastSeconds", next.doneAtLeastSeconds)

  private fun nextFromJson(json: JSONObject) = NextSet(
    token = json.getString("token"),
    exercise = json.getString("exercise"),
    position = json.getString("position"),
    load = json.stringOrNull("load"),
    reps = json.intOrNull("reps"),
    previous = json.stringOrNull("previous"),
    restSeconds = json.getInt("restSeconds"),
    restNote = json.stringOrNull("restNote"),
    canLog = json.getBoolean("canLog"),
    // Written down by a version of the app that did not say it.
    last = json.optBoolean("last"),
    doneAfterSeconds = json.optInt("doneAfterSeconds"),
    countsFrom = json.longOrNull("countsFrom"),
    donePerRepSeconds = json.optInt("donePerRepSeconds"),
    doneAtLeastSeconds = json.optInt("doneAtLeastSeconds"),
  )

  fun writeActions(actions: List<Action>): String = JSONArray(
    actions.map { action ->
      when (action) {
        is Action.RestChanged -> JSONObject().put("kind", "rest").put("rest", action.rest?.let(::restToJson))
        is Action.Amount -> JSONObject().put("kind", "amount").put("token", action.token).put("reps", action.reps)
        is Action.Log -> JSONObject().put("kind", "log").put("token", action.token).put("reps", action.reps)
      }.put("at", action.at)
    },
  ).toString()

  fun readActions(text: String): List<Action> {
    val array = JSONArray(text)
    return List(array.length()) { index ->
      val json = array.getJSONObject(index)
      val at = json.getLong("at")
      when (val kind = json.getString("kind")) {
        "rest" -> Action.RestChanged(json.optJSONObject("rest")?.let(::restFromJson), at)
        "amount" -> Action.Amount(json.getString("token"), json.getInt("reps"), at)
        "log" -> Action.Log(json.getString("token"), json.intOrNull("reps"), at)
        else -> error("Unknown action $kind")
      }
    }
  }

  // JSONObject.put leaves a null value out.
  private fun JSONObject.stringOrNull(key: String) = if (has(key)) getString(key) else null
  private fun JSONObject.longOrNull(key: String) = if (has(key)) getLong(key) else null
  private fun JSONObject.intOrNull(key: String) = if (has(key)) getInt(key) else null
}
