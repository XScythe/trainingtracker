import { AppState } from "react-native";
import type { WorkoutReminder } from "../../modules/session-notification/workout-reminder";
import type { AppDataApi } from "../data/api";
import { addDays, clockText, plannedDays, reminderMinutes } from "../domain/training-days";
import { onPushedBack, remindOf, takePushBack } from "../notifications/workout-reminder";
import { sessionStoreOf } from "./session/sessionStore";

/**
 * How far ahead the phone reminds by itself while the app stays closed. Each day that goes by without the workout moves it to the next, and
 * after four weeks of that nobody wants to hear of it.
 */
const DAYS_AHEAD = 28;

/** What the phone is to remind of; null for nothing. */
function reminderOf(api: AppDataApi): WorkoutReminder | null {
  const minutesBefore = reminderMinutes(api.getReminder());
  const plan = minutesBefore === null ? null : api.getPlannedNextUp();
  if (!plan || minutesBefore === null) return null;
  const { workoutTemplate, trainingDays, today, day } = plan;
  const count = api.listExerciseSlots(workoutTemplate.id).length;
  return {
    workoutTemplateId: workoutTemplate.id,
    title: `${workoutTemplate.name} at ${clockText(trainingDays.time)}`,
    text: count === 0 ? "" : `${count} ${count === 1 ? "Exercise" : "Exercises"}`,
    link: `trainingtracker://sessions/start?workoutTemplateId=${encodeURIComponent(workoutTemplate.id)}`,
    time: trainingDays.time,
    minutesBefore,
    days: plannedDays(trainingDays.weekdays, day, addDays(today, DAYS_AHEAD)),
  };
}

/** Hear that the notification pushed the Next Up back, by the data it was done to. */
const listeners = new WeakMap<AppDataApi, Set<() => void>>();

export function onReminderPushBack(api: AppDataApi, listener: () => void): () => void {
  const heard = listeners.get(api) ?? new Set();
  listeners.set(api, heard.add(listener));
  return () => {
    heard.delete(listener);
  };
}

/**
 * Brings the phone's reminder up to date with what is planned. Call it whenever that changes: a Program, its Training Days, a push-back, the
 * setting. What was pressed in the notification is done first, as what is given next takes its place.
 */
export function updateReminder(api: AppDataApi): void {
  const pressed = takePushBack();
  // Of the Next Up only: once another workout is, the notification it was pressed in was out of date.
  const stands = pressed && api.getNextUp()?.workoutTemplate?.id === pressed.workoutTemplateId;
  if (stands) api.pushBack(pressed.workoutTemplateId, pressed.day);
  remindOf(reminderOf(api));
  if (stands) for (const listener of listeners.get(api) ?? []) listener();
}

/** Keeps the reminder up to date while the app runs. Started once the database is ready; returns what stops it. */
export function startReminder(api: AppDataApi): () => void {
  const update = () => updateReminder(api);
  // A Session started, finished or discarded.
  const stopObserving = sessionStoreOf(api).observe((change) => {
    if (change !== "typed") update();
  });
  const stopPushBacks = onPushedBack(update);
  // On the way out with what changed anywhere in the app, and on the way in with the day it is now.
  const foreground = AppState.addEventListener("change", (state) => {
    if (state !== "inactive") update();
  });
  update();
  return () => {
    stopObserving();
    stopPushBacks();
    foreground.remove();
  };
}
