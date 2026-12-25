package expo.modules.sessionnotification

import kotlin.math.max

/** A rest set to end sooner than this is over: the user took off what was left of it. */
private const val NOW_MS = 1000L

internal val Held.restIsSettled: Boolean
  get() = state.rest != null && state.rest.endsAt == settledEnd

internal fun Held.restIsOver(now: Long): Boolean = state.rest != null && (restIsSettled || now >= state.rest.endsAt)

/** Holds a new state of the app. A rest that is over by the time it is first heard of gets no alert. */
internal fun held(before: Held?, state: SessionState, now: Long): Held {
  val endsAt = state.rest?.endsAt ?: return Held(state)
  if (before?.state?.rest?.endsAt == endsAt) {
    return Held(state, settledEnd = before.settledEnd, announcedEnd = before.announcedEnd)
  }
  return Held(state, settledEnd = endsAt.takeIf { it - now < NOW_MS })
}

/** Whether a running alert has nothing left to say: the user moved on. */
internal fun movedOn(before: Held?, after: Held): Boolean =
  before?.state?.rest?.endsAt != after.state.rest?.endsAt || before?.state?.next?.token != after.state.next?.token

/** What a tap makes of the state, and what the app has to hear of it; null when the button was out of date. */
internal fun Held.tapped(tap: Tap, untaken: List<Action>, now: Long): Pair<Held, Action>? = when (tap) {
  is Tap.MoveRest -> moveRest(tap, now)
  is Tap.SkipRest ->
    if (state.rest?.startedAt != tap.restStartedAt) null
    else withRest(null, now) to Action.RestMoved(null, now)
  is Tap.StepReps -> stepReps(tap, now)
  is Tap.LogSet -> logSet(tap, untaken, now)
}

private fun Held.withRest(rest: Rest?, now: Long): Held = held(this, state.copy(rest = rest), now).copy(logged = logged)

private fun Held.moveRest(tap: Tap.MoveRest, now: Long): Pair<Held, Action>? {
  val rest = state.rest?.takeIf { it.startedAt == tap.restStartedAt } ?: return null
  val moved = rest.endsAt + tap.seconds * 1000L
  // The rest ended before the tap arrived: only more time than has passed since then brings it back.
  if (restIsOver(now) && moved <= now) return null
  val endsAt = if (moved - now < NOW_MS) now else moved
  return withRest(rest.copy(endsAt = endsAt), now) to Action.RestMoved(endsAt, now)
}

private fun Held.stepReps(tap: Tap.StepReps, now: Long): Pair<Held, Action>? {
  val next = state.next?.takeIf { it.token == tap.token } ?: return null
  val before = next.reps ?: return null
  val reps = max(1, before + tap.step)
  if (reps == before) return null
  return copy(state = state.copy(next = next.copy(reps = reps))) to Action.Amount(next.token, reps, now)
}

/** Logs the set once: the state forgets it, and one the app has yet to hear of is not logged again if the app shows it still. */
private fun Held.logSet(tap: Tap.LogSet, untaken: List<Action>, now: Long): Pair<Held, Action>? {
  val next = state.next?.takeIf { it.token == tap.token && it.canLog } ?: return null
  if (untaken.any { it is Action.Log && it.token == next.token }) return null
  val rest = if (next.restSeconds > 0) Rest(now, now + next.restSeconds * 1000L) else null
  val after = held(this, state.copy(rest = rest, restNote = next.restNote, next = null), now).copy(logged = next.amount.orEmpty())
  return after to Action.Log(next.token, next.reps, now)
}

/** The state once the alarm of a rest's end went off; null when that alarm is late for a rest that is gone, or went off before. */
internal fun Held.restEnded(endsAt: Long, announced: Boolean, now: Long): Held? =
  if (state.rest?.endsAt != endsAt || restIsSettled || now < endsAt) null
  else copy(settledEnd = endsAt, announcedEnd = endsAt.takeIf { announced })

/** Whether the alarm that warns of a rest's end still has something to warn of. */
internal fun Held.restIsEnding(endsAt: Long, now: Long): Boolean =
  state.rest?.endsAt == endsAt && !restIsOver(now) && state.alert.vibrate && state.alert.warningSeconds > 0

internal sealed interface AlarmChange {
  data class Set(val at: Long) : AlarmChange

  /** Its moment has just passed and it may be about to go off. Setting or cancelling it now would repeat or lose it. */
  data object Leave : AlarmChange
  data object Cancel : AlarmChange
}

internal data class AlarmPlan(val end: AlarmChange, val warning: AlarmChange)

internal fun alarmPlan(before: Held?, after: Held, now: Long): AlarmPlan {
  val rest = after.state.rest
  if (rest == null || after.restIsSettled) return AlarmPlan(AlarmChange.Cancel, AlarmChange.Cancel)
  val alert = after.state.alert
  val sameRest = before?.state?.rest?.endsAt == rest.endsAt
  val change = { at: Long ->
    when {
      at > now -> AlarmChange.Set(at)
      sameRest -> AlarmChange.Leave
      else -> AlarmChange.Cancel
    }
  }
  val warns = alert.vibrate && alert.warningSeconds > 0
  return AlarmPlan(
    end = change(rest.endsAt),
    warning = if (warns) change(rest.endsAt - alert.warningSeconds * 1000L) else AlarmChange.Cancel,
  )
}
