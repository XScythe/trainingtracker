import { AppState } from "react-native";
import type { NotifiedRest, NotifiedSet, SessionNotificationAction, SessionNotificationState } from "../../../modules/session-notification";
import type { AppDataApi } from "../../data/api";
import type { SetLogEntry } from "../../data/sessions";
import type { RestReason } from "../../domain/adaptive-rest";
import { isHardSet } from "../../domain/progression";
import { REST_WARNING_SECONDS, type Rest } from "../../domain/rest-timer";
import { LEAST_BEFORE_PROBABLY_DONE_SECONDS, PROBABLY_DONE_SECONDS_PER_REP } from "../../domain/session-length";
import { formatWeight } from "../../domain/units";
import { askToNotify, onSessionActions, showSession, takeSessionActions } from "../../notifications/session-notification";
import { exerciseNameOf } from "../sessionFormat";
import { loadAndAmountText } from "../SetLogForm";
import { LOAD_SIGN } from "../SetPrescriptionForm";
import { REST_REASON_TEXT } from "./restReason";
import { endText, liveSessionOf, placeOf, previousCell, type LiveSession } from "./liveSessionModule";
import { sessionStoreOf } from "./sessionStore";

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

function notifiedSet(live: LiveSession, view: ReturnType<LiveSession["read"]>): NotifiedSet | null {
  const { next, unit } = view;
  if (!next) return null;
  const { exercise, row } = next;
  const { entry } = row;
  const { loadType } = exercise;
  const canLog = row.problems.length === 0;
  const inReps = entry.measure === "reps";
  const load = entry.loadKg === null ? null : `${LOAD_SIGN[loadType] ?? ""}${formatWeight(entry.loadKg, unit)} ${unit}`;
  // Adapted to the set as it is offered, for when Android starts the rest without the app.
  const rest = live.restAfter(next);
  const token: Token = {
    exerciseId: exercise.id,
    logged: exercise.setLogs.length,
    entry: inReps ? { ...entry, amount: 0 } : entry,
    restSeconds: rest.seconds,
  };
  return {
    token: JSON.stringify(token),
    exercise: exerciseNameOf(exercise),
    position: [placeOf(next), row.side].filter(Boolean).join(" · "),
    load: !canLog ? null : inReps ? load : loadAndAmountText(entry, loadType, unit),
    reps: canLog && inReps ? entry.amount : null,
    previous: row.previous ? `Last time ${previousCell(row.previous, exercise, unit)}` : null,
    restSeconds: rest.seconds,
    restNote: rest.reason && REST_REASON_TEXT[rest.reason],
    ...countedOf(view),
    // Without a Set Prescription the reps decide, and they are stepped there.
    donePerRepSeconds: exercise.prescription === null && inReps ? PROBABLY_DONE_SECONDS_PER_REP : 0,
    doneAtLeastSeconds: LEAST_BEFORE_PROBABLY_DONE_SECONDS,
    canLog,
    // An Exercise nobody planned the sets of has another after it for as long as the user likes.
    last: view.left === 1 && isHardSet(entry) && view.exercises.every((e) => e.exercise.prescription !== null),
  };
}

/** From when on the set to do counts as under way, and for how long until it is probably done. */
function countedOf({ doneHint, begunAt, session }: ReturnType<LiveSession["read"]>): Pick<NotifiedSet, "doneAfterSeconds" | "countsFrom"> {
  const { afterSeconds, countsFrom } = doneHint!;
  // The notification follows a rest by itself, also one paused or ended there.
  if (session.rest) return { doneAfterSeconds: afterSeconds, countsFrom };
  return { doneAfterSeconds: afterSeconds, countsFrom: begunAt === null ? null : Math.max(begunAt, countsFrom) };
}

function unfinishedOf(api: AppDataApi): LiveSession | null {
  const id = api.getUnfinishedSession()?.id;
  return id === undefined ? null : liveSessionOf(api, id);
}

/** What the notification shows of the live Session; null without one. */
function notificationState(api: AppDataApi): SessionNotificationState | null {
  const live = unfinishedOf(api);
  if (!live) return null;
  const { restVibration, restSound } = api.getRestSettings();
  const view = live.read();
  const { session } = view;
  const next = notifiedSet(live, view);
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
function apply(api: AppDataApi, action: SessionNotificationAction): void {
  const live = unfinishedOf(api);
  if (!live) return;
  const { session, exercises } = live.read();
  if (action.kind === "rest") {
    if (action.rest === null) return live.endRest(action.at);
    // As it was left there, not toggled here: an action given twice changes nothing the second time.
    live.setRest(restOf(action.rest, session.rest?.reason ?? null));
    return;
  }
  const token = JSON.parse(action.token) as Token;
  const sets = exercises.find(({ exercise }) => exercise.id === token.exerciseId);
  // Already logged, on the screen or by a second tap, or its Exercise swapped or skipped since.
  if (sets?.exercise.setLogs.length !== token.logged) return;
  const row = sets.rows.find((r) => r.kind === "open");
  if (action.kind === "amount") {
    if (!row) return;
    live.type(sets, row, { amount: String(action.reps) });
    // Judged as of the tap, which may be heard of long after: whether the set was probably done by then.
    live.read({ at: action.at });
    return;
  }
  const { entry } = token;
  const { reps, at } = action;
  const done = reps !== null && entry.measure === "reps" ? { ...entry, amount: reps } : entry;
  if (row) live.log(sets, row, at, done);
  // A set added by hand, whose row went with the app.
  else live.logBeside(token.exerciseId, done, at);
  // Its rest is over and announced, though the app would have made it longer: it does not begin again.
  const ranUntil = at + token.restSeconds * 1000;
  const { rest } = live.read().session;
  if (rest?.startedAt === at && rest.endsAt > Date.now() && ranUntil <= Date.now()) {
    live.setRest({ startedAt: at, endsAt: ranUntil, reason: null });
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
    const state = notificationState(api);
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
    store.renew();
    publish();
  };
  const takeActions = () => {
    const actions = takeSessionActions();
    store.renew();
    applying = true;
    for (const action of actions) {
      try {
        apply(api, action);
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
    // Another Session may have come in its place, under its id where a Backup was restored.
    if (change === "closed") store.renew();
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
