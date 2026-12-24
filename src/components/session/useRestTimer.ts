import { useEffect, useState } from "react";
import { AppState } from "react-native";
import type { PreviousSet, SessionExercise, SetLog } from "../../data/sessions";
import { adaptRest } from "../../domain/adaptive-rest";
import { isHardSet } from "../../domain/progression";
import { adjustRest, restAfterSet, restTimerAt, settleRest, skipRest, storedRest, type RestTimer } from "../../domain/rest-timer";
import {
  alertRestOver,
  canAlertOnTime,
  cancelRestEnd,
  requestExactAlarmAccess,
  scheduleRestEnd,
} from "../../notifications/rest-notification";
import { useAppData } from "../AppDataProvider";

/** The clock, read when the user acts or a tick fires, never while rendering. */
const currentTime = () => Date.now();

/** The rest due after `logged`, a set of `exercise`, which holds the sets logged before it. */
function restDue(
  api: ReturnType<typeof useAppData>,
  { prescription, setLogs, loadType }: SessionExercise,
  logged: SetLog,
  lastTime: PreviousSet | null,
) {
  const baseSeconds = prescription?.restSeconds ?? api.getDefaultRestSeconds();
  if (!api.getRestSettings().adaptRest) return { seconds: baseSeconds, reason: null };
  const before = setLogs
    .filter((log) => isHardSet(log) && log.side === logged.side)
    .toSorted((a, b) => a.recordedAt - b.recordedAt)
    .at(-1);
  const setBefore = before ? { ...before, loadType } : null;
  return adaptRest({ baseSeconds, set: { ...logged, loadType }, prescription, lastTime, setBefore });
}

/**
 * The Session's Rest Timer: whether a rest runs or is over, what is stored of it and the notification that announces its end.
 * What shows a countdown reads the clock itself, so that the screen around it is not drawn again with every second.
 */
export function useRestTimer(sessionId: string) {
  const api = useAppData();
  // The Rest Timer lives by timestamps: what is stored is when the rest ends, so reopening is exact.
  const [timer, setTimer] = useState(() => restTimerAt(api.getSession(sessionId)!.rest, currentTime()));
  const changeTimer = (next: RestTimer) => {
    setTimer(next);
    api.setRest(sessionId, storedRest(next));
    if (next.status === "running") void scheduleRestEnd(next.endsAt);
    // Only subtracting hands over a done timer: the rest is completed now, so it is announced now.
    else if (next.status === "done") void alertRestOver();
    else void cancelRestEnd();
  };
  useEffect(() => {
    if (timer.status !== "running") return;
    // An unchanged timer is the same object, which draws nothing again.
    const id = setInterval(() => setTimer((t) => settleRest(t, currentTime())), 500);
    return () => clearInterval(id);
  }, [timer.status]);
  // A rest still running when the screen opens keeps its notification, even if the system dropped it.
  const [resumedEndsAt] = useState(() => (timer.status === "running" ? timer.endsAt : null));
  useEffect(() => {
    if (resumedEndsAt !== null) void scheduleRestEnd(resumedEndsAt);
  }, [resumedEndsAt]);
  // Whether the running rest's alert can be late. Read again on return to the app, where the access may have
  // changed in the system settings; once allowed, the pending alert is set again so that it is exact.
  const [alertMayBeLate, setAlertMayBeLate] = useState(false);
  useEffect(() => {
    if (timer.status !== "running") return;
    let wasLate = false;
    const check = async () => {
      const onTime = await canAlertOnTime();
      setAlertMayBeLate(!onTime);
      const endsAt = api.getSession(sessionId)?.rest?.endsAt ?? 0;
      if (onTime && wasLate && endsAt > currentTime()) void scheduleRestEnd(endsAt);
      wasLate = !onTime;
    };
    void check();
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "active") void check();
    });
    return () => subscription.remove();
  }, [timer.status, api, sessionId]);

  return {
    timer,
    alertMayBeLate,
    /**
     * Starts the rest that follows `logged`, a set of `exercise`, one of the `active` ones, if one does. `exercise` holds the sets
     * logged before it, and `lastTime` is the one at its position last Session.
     */
    afterSet: (exercise: SessionExercise, active: readonly SessionExercise[], logged: SetLog, lastTime: PreviousSet | null) => {
      const next = restAfterSet(timer, active, exercise.id, restDue(api, exercise, logged, lastTime), currentTime());
      if (next !== timer) changeTimer(next);
    },
    adjust: (seconds: number) => {
      const at = currentTime();
      const current = settleRest(timer, at);
      // A rest that ended since the last tick has had its notification: nothing is left to adjust or announce.
      if (current.status === "running") changeTimer(adjustRest(current, seconds, at));
      else setTimer(current);
    },
    skip: () => {
      changeTimer(skipRest(timer));
    },
    /** For a Session being finished, which clears the stored rest itself: the countdown stays as it shows. */
    cancelAlert: () => {
      void cancelRestEnd();
    },
    /** Opens the system setting that lets the alert be on time. */
    allowExactAlarms: () => {
      void requestExactAlarmAccess();
    },
  };
}
