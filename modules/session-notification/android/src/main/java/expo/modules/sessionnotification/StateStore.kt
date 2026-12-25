package expo.modules.sessionnotification

import android.content.Context

/** The state and the actions the app has not taken yet, on disk. Used only under the lock of SessionNotifications. */
internal class StateStore(context: Context) {
  private val preferences = context.getSharedPreferences("session-notification", Context.MODE_PRIVATE)

  var held: Held? = read(STATE, StateJson::read)
    private set
  var actions: List<Action> = read(ACTIONS, StateJson::readActions).orEmpty()
    private set

  /** Given to the app, which has not said yet that it is done with them: still on disk, in case the process ends first. */
  private var taken: List<Action> = emptyList()

  private fun <T> read(key: String, parse: (String) -> T): T? =
    // What cannot be read was written by another version of the app: the app gives the state anew.
    preferences.getString(key, null)?.let { runCatching { parse(it) }.getOrNull() }

  fun save(held: Held) {
    if (held == this.held) return
    this.held = held
    preferences.edit().putString(STATE, StateJson.write(held)).apply()
  }

  /** Written before it returns: a logged set must not be lost with the process. */
  fun save(held: Held, action: Action) {
    this.held = held
    actions = actions + action
    preferences.edit()
      .putString(STATE, StateJson.write(held))
      .putString(ACTIONS, StateJson.writeActions(taken + actions))
      .commit()
  }

  fun takeActions(): List<Action> {
    val given = actions
    taken = taken + given
    actions = emptyList()
    return given
  }

  /** The app has done what it took. */
  fun settleTaken() {
    if (taken.isEmpty()) return
    taken = emptyList()
    preferences.edit().putString(ACTIONS, StateJson.writeActions(actions)).apply()
  }

  fun clear() {
    held = null
    actions = emptyList()
    taken = emptyList()
    preferences.edit().clear().apply()
  }

  private companion object {
    const val STATE = "state"
    const val ACTIONS = "actions"
  }
}
