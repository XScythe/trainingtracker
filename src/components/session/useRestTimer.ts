import { useEffect, useState } from "react";
import { AppState } from "react-native";
import type { SessionExercise } from "../../data/sessions";
import { adjustRest, restAfterSet, restEndsAt, restTimerAt, settleRest, skipRest, type RestTimer } from "../../domain/rest-timer";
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

/**
 * The Session's Rest Timer: its countdown, the stored moment the rest ends and the notification that announces it.
 * `now` is the clock the countdown is read against.
 */
export function useRestTimer(sessionId: string) {
  const api = useAppData();
  // The Rest Timer lives by timestamps: what is stored is when the rest ends, so reopening is exact.
  const [timer, setTimer] = useState(() => restTimerAt(api.getSession(sessionId)!.restEndsAt, currentTime()));
  const [now, setNow] = useState(() => currentTime());
  const changeTimer = (next: RestTimer) => {
    setTimer(next);
    setNow(currentTime());
    api.setRestEndsAt(sessionId, restEndsAt(next));
    if (next.status === "running") void scheduleRestEnd(next.endsAt);
    // Only subtracting hands over a done timer: the rest is completed now, so it is announced now.
    else if (next.status === "done") void alertRestOver();
    else void cancelRestEnd();
  };
  useEffect(() => {
    if (timer.status !== "running") return;
    const id = setInterval(() => {
      const current = currentTime();
      setNow(current);
      setTimer((t) => settleRest(t, current));
    }, 500);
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
      const endsAt = api.getSession(sessionId)?.restEndsAt ?? 0;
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
    now,
    alertMayBeLate,
    /** Starts the rest that follows a Set Log of `exercise`, one of the `active` ones, if one does. */
    afterSet: (exercise: SessionExercise, active: readonly SessionExercise[]) => {
      const next = restAfterSet(
        timer,
        active,
        exercise.id,
        exercise.prescription?.restSeconds ?? null,
        api.getDefaultRestSeconds(),
        currentTime(),
      );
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
