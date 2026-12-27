package expo.modules.sessionnotification

internal const val NOW = 1_800_000_000_000L

internal val bench = NextSet(
  token = "set-2",
  exercise = "Bench Press",
  position = "Set 2 of 3",
  load = "60 kg",
  reps = 8,
  previous = "Last time 60 × 8",
  restSeconds = 120,
  restNote = "Longer rest: below the rep range",
  canLog = true,
  last = false,
)

/** A Session whose rest, unless told otherwise, has 90 seconds left. */
internal fun session(
  rest: Rest? = Rest(NOW - 30_000, NOW + 90_000),
  next: NextSet? = bench,
  restNote: String? = null,
  loggedAt: Long? = NOW - 30_000,
  alert: AlertSettings = AlertSettings(vibrate = true, sound = true, warningSeconds = 10),
) = SessionState("Push A", NOW - 600_000, loggedAt, rest, restNote, next, alert)
