package expo.modules.sessionnotification

/** All the notification says, whichever template draws it. */
internal data class NotificationContent(
  /** "Rest", "Rest over", or the Session's title. */
  val headline: String,
  /** The Session's title where the headline is another; null otherwise. */
  val session: String?,
  /** The moment the timer counts down to, or up from. */
  val timerAt: Long,
  val countsDown: Boolean,
  val note: String?,
  /** The next set in one short line, its amount first, since the end may be cut off. */
  val brief: String,
  /** The next set in full, the name of its Exercise last: a long one is cut off, and what to do must not be. */
  val next: String,
  val previous: String?,
  val buttons: List<Button>,
)

internal data class Button(val label: String, val tap: Tap)

internal fun Held.content(now: Long): NotificationContent {
  val rest = state.rest
  val resting = rest != null && !restIsOver(now)
  val next = state.next
  val line = nextLine()
  return NotificationContent(
    headline = when {
      resting -> "Rest"
      rest != null -> "Rest over"
      else -> state.title
    },
    session = state.title.takeIf { rest != null },
    timerAt = rest?.endsAt ?: state.startedAt,
    countsDown = resting,
    note = state.restNote.takeIf { resting },
    brief = if (next == null) line else listOfNotNull(next.amount, next.exercise).joinToString(" · "),
    next = line,
    previous = next?.previous,
    buttons = if (rest != null && resting) restButtons(rest) else next?.let(::setButtons).orEmpty(),
  )
}

private fun Held.nextLine(): String {
  val next = state.next
  return when {
    next != null -> "Next: " + listOfNotNull(next.amount, midSentence(next.position), next.exercise).joinToString(" · ")
    logged == null -> "All sets logged"
    logged.isEmpty() -> "Set logged. Open the app for the next set."
    else -> "Logged $logged. Open the app for the next set."
  }
}

/** "Set 2 of 3" as "set 2 of 3"; an abbreviation such as "AMRAP" stays as it is. */
private fun midSentence(text: String): String =
  if (text.length > 1 && text[1].isLowerCase()) text.replaceFirstChar { it.lowercaseChar() } else text

private fun restButtons(rest: Rest) = listOf(
  Button("−15 s", Tap.MoveRest(rest.startedAt, -15)),
  Button("+15 s", Tap.MoveRest(rest.startedAt, 15)),
  Button("Skip", Tap.SkipRest(rest.startedAt)),
)

private fun setButtons(next: NextSet) = buildList {
  if (next.canLog) add(Button("Log ${next.amount ?: "set"}", Tap.LogSet(next.token)))
  if (next.reps != null) {
    add(Button("−1 rep", Tap.StepReps(next.token, -1)))
    add(Button("+1 rep", Tap.StepReps(next.token, 1)))
  }
}
