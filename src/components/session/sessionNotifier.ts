import { AppState } from "react-native";
import type { NotifiedRest, NotifiedSet, SessionNotificationAction, SessionNotificationState } from "../../../modules/session-notification";
import type { AppDataApi } from "../../data/api";
import type { SetLogEntry } from "../../data/sessions";
import type { RestReason } from "../../domain/adaptive-rest";
import { isHardSet } from "../../domain/progression";
import { REST_WARNING_SECONDS, type Rest } from "../../domain/rest-timer";
import { restAppliesAfter } from "../../domain/superset";
import { formatWeight } from "../../domain/units";
import { askToNotify, onSessionActions, showSession, takeSessionActions } from "../../notifications/session-notification";
import { exerciseNameOf } from "../sessionFormat";
import { loadAndAmountText } from "../SetLogForm";
import { LOAD_SIGN } from "../SetPrescriptionForm";
import { REST_REASON_TEXT } from "./restReason";
import { sessionStoreOf, type SessionStore } from "./sessionStore";
import { activeOf, endRest, endText, logRow, logSet, placeOf, restDue, sessionView } from "./sessionSteps";
import { previousCell, typeInto } from "./setRows";

/** The notification is drawn again this long after the last thing typed: Android drops updates that come faster than a few a second. */
const TYPING_MS = 500;

/**
 * Which set the notification stands for, and all of it: a set logged there while the app was gone is recorded as it read, though
 * what was typed into the screen went with the app. `logged` counts the Exercise's sets before it, so that it is logged once.
 * The reps are not in it but beside it: they are stepped there, and a button is only good for the token it was drawn with.
 */
interface Token {
  exerciseId: string;
  logged: number;
  entry: SetLogEntry;
  /** The rest Android runs after it by itself, 0 for none. */
  restSeconds: number;
}

function notifiedSet(api: AppDataApi, view: ReturnType<typeof sessionView>): NotifiedSet | null {
  if (!view.next) return null;
  const { exercise, rows, row } = view.next;
  const unit = api.getWeightUnit() ?? "kg";
  const { entry } = row;
  const { loadType } = exercise;
  const canLog = row.problems.length === 0;
  const inReps = entry.measure === "reps";
  const load = entry.loadKg === null ? null : `${LOAD_SIGN[loadType] ?? ""}${formatWeight(entry.loadKg, unit)} ${unit}`;
  // Adapted to the set as it is offered, for when Android starts the rest without the app.
  const rest = restAppliesAfter(
    view.exercises.map((e) => e.exercise),
    exercise.id,
  )
    ? restDue(api, exercise, { ...entry, side: row.side }, row.previous ?? null)
    : { seconds: 0, reason: null };
  const token: Token = {
    exerciseId: exercise.id,
    logged: exercise.setLogs.length,
    entry: inReps ? { ...entry, amount: 0 } : entry,
    restSeconds: rest.seconds,
  };
  return {
    token: JSON.stringify(token),
    exercise: exerciseNameOf(exercise),
    position: [placeOf({ exercise, rows, row }), row.side].filter(Boolean).join(" · "),
    load: !canLog ? null : inReps ? load : loadAndAmountText(entry, loadType, unit),
    reps: canLog && inReps ? entry.amount : null,
    previous: row.previous ? `Last time ${previousCell(row.previous, exercise, unit)}` : null,
    restSeconds: rest.seconds,
    restNote: rest.reason && REST_REASON_TEXT[rest.reason],
    canLog,
    // An Exercise nobody planned the sets of has another after it for as long as the user likes.
    last: view.left === 1 && isHardSet(entry) && view.exercises.every((e) => e.exercise.prescription !== null),
  };
}

/** What the notification shows of the live Session; null without one. */
function notificationState(api: AppDataApi, store: SessionStore): SessionNotificationState | null {
  const session = api.getUnfinishedSession();
  if (!session) return null;
  const { restVibration, restSound } = api.getRestSettings();
  const view = sessionView(store, session, store.drafts(session.id), api.getWeightUnit() ?? "kg");
  const next = notifiedSet(api, view);
  const sets = session.exercises.flatMap((e) => e.setLogs);
  // Kept in the Session, so that it runs on should an Exercise be added; with no set to come there is nothing to rest for.
  const rest = next && session.rest;
  return {
    title: session.title,
    startedAt: session.startedAt,
    // Cardio counts where there is nothing else: the time of the set under way does not begin again with it.
    loggedAt: (sets.length > 0 ? sets : session.cardioLogs).reduce<number | null>((last, log) => Math.max(last ?? 0, log.recordedAt), null),
    rest: rest && { startedAt: rest.startedAt, endsAt: rest.endsAt, pausedAt: rest.pausedAt ?? null },
    restNote: rest?.reason ? REST_REASON_TEXT[rest.reason] : null,
    next,
    done: endText(session, view.done),
    alert: { vibrate: restVibration, sound: restSound, warningSeconds: restVibration ? REST_WARNING_SECONDS : 0 },
  };
}

const restOf = ({ startedAt, endsAt, pausedAt }: NotifiedRest, reason: RestReason | null): Rest =>
  pausedAt === null ? { startedAt, endsAt, reason } : { startedAt, endsAt, reason, pausedAt };

/** Does to the Session what the user did in its notification. */
function apply(api: AppDataApi, store: SessionStore, action: SessionNotificationAction): void {
  const session = api.getUnfinishedSession();
  if (!session) return;
  if (action.kind === "rest") {
    if (action.rest === null) return endRest(api, session.id, action.at);
    // As it was left there, not toggled here: an action given twice changes nothing the second time.
    api.setRest(session.id, restOf(action.rest, session.rest?.reason ?? null));
    store.saved();
    return;
  }
  const token = JSON.parse(action.token) as Token;
  const exercise = activeOf(session).find((e) => e.id === token.exerciseId);
  // Already logged, on the screen or by a second tap, or its Exercise swapped or skipped since.
  if (exercise?.setLogs.length !== token.logged) return;
  const unit = api.getWeightUnit() ?? "kg";
  const { table, rows } = sessionView(store, session, store.drafts(session.id), unit).exercises.find((e) => e.exercise.id === exercise.id)!;
  const row = rows.find((r) => r.kind === "open");
  if (action.kind === "amount") {
    if (row) store.setDraft(session.id, exercise.id, typeInto(table, row.key, { amount: String(action.reps) }));
    return;
  }
  const { entry } = token;
  const { reps, at } = action;
  const done = reps !== null && entry.measure === "reps" ? { ...entry, amount: reps } : entry;
  if (row) logRow(api, session.id, { exerciseId: exercise.id, table, row, entry: done }, at);
  // A set added by hand, whose row went with the app.
  else logSet(api, session.id, exercise.id, done, at);
  // Its rest is over and announced, though the app would have made it longer: it does not begin again.
  const ranUntil = at + token.restSeconds * 1000;
  const { rest } = api.getSession(session.id)!;
  if (rest?.startedAt === at && rest.endsAt > Date.now() && ranUntil <= Date.now()) {
    api.setRest(session.id, { startedAt: at, endsAt: ranUntil, reason: null });
    store.saved();
  }
}

/**
 * Keeps the notification saying what the live Session is, and does to the Session what is done in the notification, on whichever
 * screen the app is, or on none. Started once the database is ready; returns what stops it.
 */
export function startSessionNotifier(api: AppDataApi): () => void {
  const store = sessionStoreOf(api);
  let shown: string | null = null;
  let typing: ReturnType<typeof setTimeout> | undefined;
  let asked = false;
  let applying = false;
  const publish = () => {
    clearTimeout(typing);
    const state = notificationState(api, store);
    const text = JSON.stringify(state);
    if (text === shown) return;
    shown = text;
    showSession(state);
    // Asked when the first rest starts, which is when it is worth something.
    if (state?.rest && !asked) {
      asked = true;
      void askToNotify().then(republish);
    }
  };
  /** Shows it whatever was shown last: the system may have dropped it, or its alarms, since. */
  const republish = () => {
    shown = null;
    publish();
  };
  const takeActions = () => {
    const actions = takeSessionActions();
    applying = true;
    for (const action of actions) {
      try {
        apply(api, store, action);
      } catch (error) {
        console.warn("Session notification action failed", error);
      }
    }
    applying = false;
    // The notification has moved ahead of the app with each tap and waits for the answer, also to a tap that changed nothing here.
    if (actions.length > 0) republish();
    else publish();
  };
  const stopObserving = store.observe((change) => {
    if (applying) return;
    clearTimeout(typing);
    if (change === "typed") typing = setTimeout(publish, TYPING_MS);
    else publish();
  });
  const stopActions = onSessionActions(takeActions);
  const foreground = AppState.addEventListener("change", (state) => {
    if (state !== "active") {
      // The notification is what the user sees from here on: with the last digit typed, and what changed anywhere in the app.
      if (state === "background") store.changedElsewhere();
      return;
    }
    takeActions();
    republish();
  });
  takeActions();
  return () => {
    clearTimeout(typing);
    stopObserving();
    stopActions();
    foreground.remove();
  };
}
