package expo.modules.sessionnotification

/** All the notification says, whichever template draws it. */
internal data class NotificationContent(
  /** Whether the user rests, running or paused, which gives the notification its colour. */
  val isRest: Boolean,
  /** What goes on, in a word or two for where there is no room: "Rest", "Paused", "Rest over" or "Set 2 of 4". */
  val status: String,
  /** The same, with the set a rest is for: "Rest · next: set 2 of 4", "Rest over · set 2 of 4". */
  val headline: String,
  /** The Session's title. */
  val session: String,
  /** Null where there is nothing to time: every set is logged, or there is none yet. */
  val timer: Timer?,
  /** What to do: the amount first, since the name of an Exercise may be long and its end cut off. */
  val next: String,
  /** Why the rest is not the prescribed one, whether a set under way for long is done, or else what was done last time. */
  val quiet: String?,
  val buttons: List<Button>,
  /** The one of the buttons to have when there is room for one. */
  val quick: Button?,
)

internal sealed interface Timer {
  /** Counts down to `at`, or up from it, by itself. */
  data class Counting(val at: Long, val down: Boolean) : Timer

  /** What is left of a paused rest, as a counting timer would write it. */
  data class Still(val text: String) : Timer
}

internal enum class Sign { PAUSE, CONTINUE, START, DONE, LESS, MORE }

/** `description` is what a screen reader says where the button shows only its sign. */
internal data class Button(val sign: Sign, val label: String, val description: String, val tap: Tap)

/**
 * What to draw again once the set is probably done: nothing where the notification is not [shown]. Android 14 lets one be swiped
 * away, and that quiet question is no reason to bring it back.
 */
internal fun Held.redrawn(shown: Boolean, now: Long): NotificationContent? = if (shown) content(now) else null

internal fun Held.content(now: Long): NotificationContent {
  val next = state.next
  // A rest is for the set after it: with none to come there is nothing to rest for.
  val rest = state.rest?.takeIf { (next != null || logged != null) && !restIsOver(now) }
  val status = when {
    rest != null -> if (rest.pausedAt == null) "Rest" else "Paused"
    next != null -> if (state.rest == null) next.position else "Rest over"
    logged != null -> "Set logged"
    state.loggedAt == null -> "No set yet"
    else -> state.done
  }
  val buttons = if (rest != null) restButtons(rest) else next?.let(::setButtons).orEmpty()
  return NotificationContent(
    isRest = rest != null,
    status = status,
    headline = when {
      next == null || state.rest == null -> status
      rest != null -> "$status · next: ${midSentence(next.position)}"
      else -> "$status · ${midSentence(next.position)}"
    },
    session = state.title,
    timer = when {
      rest?.pausedAt != null -> Timer.Still(clock(rest.endsAt - rest.pausedAt))
      rest != null -> Timer.Counting(rest.endsAt, down = true)
      next == null && logged == null -> null
      else -> Timer.Counting(setSince, down = false)
    },
    next = nextLine(),
    quiet = state.restNote.takeIf { rest != null }
      ?: "Done with this set?".takeIf { rest == null && isProbablyDone(now) }
      ?: next?.previous
      ?: "Open the app to enter the set".takeIf { next?.canLog == false },
    buttons = buttons,
    quick = buttons.find { it.sign == Sign.PAUSE || it.sign == Sign.CONTINUE || it.sign == Sign.DONE },
  )
}

private fun Held.nextLine(): String {
  val next = state.next
  return when {
    next != null -> listOfNotNull(next.amount, next.exercise).joinToString(" · ")
    logged == null -> if (state.loggedAt == null) "Tap to add an Exercise" else "Tap to finish"
    logged.isEmpty() -> "Open the app for the next set"
    else -> "Logged $logged. Open the app for the next set."
  }
}

/** "Set 2 of 3" as "set 2 of 3"; an abbreviation such as "AMRAP" stays as it is. */
private fun midSentence(text: String): String =
  if (text.length > 1 && text[1].isLowerCase()) text.replaceFirstChar { it.lowercaseChar() } else text

/** "01:25", or "1:01:25" from an hour, as Android's Chronometer writes and rounds it: the time does not jump as it is paused. */
private fun clock(millis: Long): String {
  val seconds = millis / 1000
  val twoDigits = { n: Long -> n.toString().padStart(2, '0') }
  val short = "${twoDigits(seconds / 60 % 60)}:${twoDigits(seconds % 60)}"
  return if (seconds < 3600) short else "${seconds / 3600}:$short"
}

private fun restButtons(rest: Rest) = listOf(
  if (rest.pausedAt == null) Button(Sign.PAUSE, "Pause", "Pause rest", Tap.PauseRest(rest.startedAt))
  else Button(Sign.CONTINUE, "Continue", "Continue rest", Tap.ContinueRest(rest.startedAt)),
  Button(Sign.START, "Start set", "Start set", Tap.EndRest(rest.startedAt)),
)

private fun setButtons(next: NextSet) = buildList {
  if (next.canLog) add(Button(Sign.DONE, "Done", "Log ${next.amount ?: "set"}", Tap.LogSet(next.token)))
  if (next.reps != null) {
    add(Button(Sign.LESS, "−1 rep", "−1 rep", Tap.StepReps(next.token, -1)))
    add(Button(Sign.MORE, "+1 rep", "+1 rep", Tap.StepReps(next.token, 1)))
  }
}
