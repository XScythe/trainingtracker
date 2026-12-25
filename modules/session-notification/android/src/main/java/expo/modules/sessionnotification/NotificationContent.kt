package expo.modules.sessionnotification

/** All the notification says, whichever template draws it. */
internal data class NotificationContent(
  /** Whether the user rests, running or paused, which gives the notification its colour. */
  val isRest: Boolean,
  /** What goes on, in a word or two for where there is no room: "Rest", "Paused" or "Set 2 of 4". */
  val status: String,
  /** The same, with the set that follows a rest: "Rest · next: set 2 of 4". */
  val headline: String,
  /** The Session's title. */
  val session: String,
  val timer: Timer,
  /** What to do: the amount first, since the name of an Exercise may be long and its end cut off. */
  val next: String,
  /** Why the rest is not the prescribed one, or else what was done last time. */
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

internal fun Held.content(now: Long): NotificationContent {
  val rest = state.rest?.takeIf { !restIsOver(now) }
  val next = state.next
  val status = when {
    rest != null -> if (rest.pausedAt == null) "Rest" else "Paused"
    next != null -> next.position
    logged != null -> "Set logged"
    state.loggedAt == null -> "No set yet"
    else -> "All sets logged"
  }
  val buttons = if (rest != null) restButtons(rest) else next?.let(::setButtons).orEmpty()
  return NotificationContent(
    isRest = rest != null,
    status = status,
    headline = if (rest != null && next != null) "$status · next: ${midSentence(next.position)}" else status,
    session = state.title,
    timer = when {
      rest?.pausedAt != null -> Timer.Still(clock(rest.endsAt - rest.pausedAt))
      rest != null -> Timer.Counting(rest.endsAt, down = true)
      // With nothing left to do, the time of the whole Session.
      next == null && logged == null -> Timer.Counting(state.startedAt, down = false)
      else -> Timer.Counting(setSince, down = false)
    },
    next = nextLine(isRest = rest != null),
    quiet = state.restNote.takeIf { rest != null }
      ?: next?.previous
      ?: "Open the app to enter the set".takeIf { next?.canLog == false },
    buttons = buttons,
    quick = buttons.find { it.sign == Sign.PAUSE || it.sign == Sign.CONTINUE || it.sign == Sign.DONE },
  )
}

private fun Held.nextLine(isRest: Boolean): String {
  val next = state.next
  return when {
    next != null -> listOfNotNull(next.amount, next.exercise).joinToString(" · ")
    logged == null -> when {
      isRest -> "All sets logged"
      state.loggedAt == null -> "Open the app to add an Exercise"
      else -> "Open the app to finish"
    }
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

private fun Held.restButtons(rest: Rest) = listOf(
  if (rest.pausedAt == null) Button(Sign.PAUSE, "Pause", "Pause rest", Tap.PauseRest(rest.startedAt))
  else Button(Sign.CONTINUE, "Continue", "Continue rest", Tap.ContinueRest(rest.startedAt)),
  // After the last set there is none to start.
  (if (state.next == null && logged == null) "End rest" else "Start set").let {
    Button(Sign.START, it, it, Tap.EndRest(rest.startedAt))
  },
)

private fun setButtons(next: NextSet) = buildList {
  if (next.canLog) add(Button(Sign.DONE, "Done", "Log ${next.amount ?: "set"}", Tap.LogSet(next.token)))
  if (next.reps != null) {
    add(Button(Sign.LESS, "−1 rep", "−1 rep", Tap.StepReps(next.token, -1)))
    add(Button(Sign.MORE, "+1 rep", "+1 rep", Tap.StepReps(next.token, 1)))
  }
}
