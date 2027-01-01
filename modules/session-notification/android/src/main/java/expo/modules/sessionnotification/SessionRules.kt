package expo.modules.sessionnotification

import kotlin.math.max
import kotlin.math.min

/** A rest set to end sooner than this is over: the app ended it. */
private const val NOW_MS = 1000L

/** A tap this soon after its button took the place of another was meant for that one: Done becomes Pause or Start set as it is pressed, and Pause Continue. */
private const val SETTLES_MS = 700L

/** An alert that comes later than this after the rest's end would sound in the middle of the set. */
private const val ALERT_LATE_MS = 5000L

/** Whether the end of a rest is still news. */
internal fun isOnTime(endsAt: Long, now: Long): Boolean = now - endsAt < ALERT_LATE_MS

private fun justNow(at: Long, now: Long): Boolean = now - at in 0 until SETTLES_MS

internal val Held.restIsSettled: Boolean
  get() = state.rest != null && state.rest.endsAt == settledEnd

internal fun Held.restIsOver(now: Long): Boolean =
  state.rest != null && state.rest.pausedAt == null && (restIsSettled || now >= state.rest.endsAt)

/** When the set to do began: once the rest before it was over, or the set before it was logged without one. */
internal val Held.setSince: Long
  get() = listOfNotNull(state.startedAt, state.loggedAt, restEndedAt, state.rest?.endsAt).max()

/**
 * When the set to do is probably done and was not logged. Null where that is not asked: without a set to do, before the first one,
 * which has no clock, and while a rest is paused.
 */
internal val Held.probablyDoneAt: Long?
  get() {
    val next = state.next?.takeIf { it.doneAfterSeconds > 0 } ?: return null
    val rest = state.rest
    val since = when {
      rest == null -> next.countsFrom
      rest.pausedAt == null -> max(rest.endsAt, next.countsFrom ?: 0)
      else -> null
    } ?: return null
    return since + next.doneAfterSeconds * 1000L
  }

internal fun Held.isProbablyDone(now: Long): Boolean = probablyDoneAt.let { it != null && now >= it }

/** Holds a new state of the app. A rest that is over by the time it is first heard of gets no alert. */
internal fun held(before: Held?, state: SessionState, now: Long): Held {
  val rest = state.rest ?: return Held(state, restEndedAt = before?.state?.rest?.endedBy(now) ?: before?.restEndedAt)
  val endsAt = rest.endsAt
  if (before?.state?.rest?.endsAt == endsAt) {
    return Held(state, settledEnd = before.settledEnd, announcedEnd = before.announcedEnd)
  }
  return Held(state, settledEnd = endsAt.takeIf { rest.pausedAt == null && it - now < NOW_MS })
}

/** When a rest that is gone at `now` was over: then, or before by itself. */
private fun Rest.endedBy(now: Long): Long = if (pausedAt == null) min(endsAt, now) else now

/** Whether a running alert has nothing left to say: the user moved on. */
internal fun movedOn(before: Held?, after: Held): Boolean =
  before?.state?.rest?.endsAt != after.state.rest?.endsAt || before?.state?.next?.token != after.state.next?.token

/** What a tap makes of the state, and what the app has to hear of it; null when the button was out of date. */
internal fun Held.tapped(tap: Tap, untaken: List<Action>, now: Long): Pair<Held, Action>? = when (tap) {
  is Tap.PauseRest -> restOf(tap.restStartedAt)?.takeIf { it.pausedAt == null && !restIsOver(now) && !justNow(it.startedAt, now) }
    ?.let { withRest(it.copy(pausedAt = now), now) }
  is Tap.ContinueRest -> restOf(tap.restStartedAt)?.let { rest ->
    rest.pausedAt?.takeIf { !justNow(it, now) }?.let { withRest(rest.copy(endsAt = rest.endsAt + (now - it), pausedAt = null), now) }
  }
  is Tap.EndRest -> restOf(tap.restStartedAt)?.takeIf { !justNow(it.startedAt, now) }?.let { endRest(it, now) }
  is Tap.StepReps -> stepReps(tap, now)
  is Tap.LogSet -> logSet(tap, untaken, now)
}

private fun Held.restOf(startedAt: Long): Rest? = state.rest?.takeIf { it.startedAt == startedAt }

private fun Held.withRest(rest: Rest?, now: Long): Pair<Held, Action> =
  held(this, state.copy(rest = rest), now).copy(logged = logged) to Action.RestChanged(rest, now)

/** The set after the rest is begun with its end. */
private fun Held.endRest(rest: Rest, now: Long): Pair<Held, Action> {
  val next = state.next?.let { it.copy(countsFrom = max(it.countsFrom ?: 0, rest.endedBy(now))) }
  return copy(state = state.copy(next = next)).withRest(null, now)
}

private fun Held.stepReps(tap: Tap.StepReps, now: Long): Pair<Held, Action>? {
  val next = state.next?.takeIf { it.token == tap.token } ?: return null
  val before = next.reps ?: return null
  val reps = max(1, before + tap.step)
  if (reps == before) return null
  // Once asked, it goes on being asked, however the reps are then stepped.
  val doneAfter = if (next.donePerRepSeconds == 0 || isProbablyDone(now)) next.doneAfterSeconds
    else max(next.doneAtLeastSeconds, reps * next.donePerRepSeconds)
  val stepped = next.copy(reps = reps, doneAfterSeconds = doneAfter)
  return copy(state = state.copy(next = stepped)) to Action.Amount(next.token, reps, now)
}

/** Logs the set once: the state forgets it, and one the app has yet to hear of is not logged again if the app shows it still. */
private fun Held.logSet(tap: Tap.LogSet, untaken: List<Action>, now: Long): Pair<Held, Action>? {
  val next = state.next?.takeIf { it.token == tap.token && it.canLog && !justNow(setSince, now) } ?: return null
  if (untaken.any { it is Action.Log && it.token == next.token }) return null
  val rest = if (next.restSeconds > 0 && !next.last) Rest(now, now + next.restSeconds * 1000L) else null
  val after = held(this, state.copy(loggedAt = now, rest = rest, restNote = next.restNote, next = null), now)
    .copy(logged = next.amount.orEmpty().takeIf { !next.last })
  return after to Action.Log(next.token, next.reps, now)
}

/** The state once the alarm of a rest's end went off; null when that alarm is late for a rest that is gone, or went off before. */
internal fun Held.restEnded(endsAt: Long, announced: Boolean, now: Long): Held? =
  if (state.rest?.endsAt != endsAt || restIsSettled || !restIsOver(now)) null
  else copy(settledEnd = endsAt, announcedEnd = endsAt.takeIf { announced })

/** Whether the alarm that warns of a rest's end still has something to warn of. */
internal fun Held.restIsEnding(endsAt: Long, now: Long): Boolean =
  state.rest?.endsAt == endsAt && state.rest.pausedAt == null && !restIsOver(now) && state.alert.vibrate && state.alert.warningSeconds > 0

internal sealed interface AlarmChange {
  data class Set(val at: Long) : AlarmChange

  /** Its moment has just passed and it may be about to go off. Setting or cancelling it now would repeat or lose it. */
  data object Leave : AlarmChange
  data object Cancel : AlarmChange
}

/** What becomes of the alarms of a rest's end, of its warning, and of asking whether the set is done. */
internal data class AlarmPlan(val end: AlarmChange, val warning: AlarmChange, val hint: AlarmChange = AlarmChange.Cancel)

internal fun alarmPlan(before: Held?, after: Held, now: Long): AlarmPlan {
  val change = { at: Long, same: Boolean ->
    when {
      at > now -> AlarmChange.Set(at)
      same -> AlarmChange.Leave
      else -> AlarmChange.Cancel
    }
  }
  val due = after.probablyDoneAt
  val hint = if (due == null) AlarmChange.Cancel else change(due, before?.probablyDoneAt == due)
  val rest = after.state.rest
  if (rest == null || rest.pausedAt != null || after.restIsSettled) return AlarmPlan(AlarmChange.Cancel, AlarmChange.Cancel, hint)
  val alert = after.state.alert
  val sameRest = before?.state?.rest?.endsAt == rest.endsAt
  val warns = alert.vibrate && alert.warningSeconds > 0
  return AlarmPlan(
    end = change(rest.endsAt, sameRest),
    warning = if (warns) change(rest.endsAt - alert.warningSeconds * 1000L, sameRest) else AlarmChange.Cancel,
    hint = hint,
  )
}
