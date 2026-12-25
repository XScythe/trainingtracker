import { usePathname, useRouter, useSegments } from "expo-router";
import { useSyncExternalStore } from "react";
import { Text, View } from "react-native";
import { durationText } from "../../domain/duration";
import { restProgress, restRemainingSeconds, restTimerAt, type Rest } from "../../domain/rest-timer";
import { colors } from "../../theme";
import { useAppData } from "../AppDataProvider";
import { ExerciseThumb } from "../ExercisePhoto";
import { liveSessionHref } from "../liveSession";
import { loadAndAmountText } from "../SetLogForm";
import { exerciseNameOf } from "../sessionFormat";
import { useBlurTarget } from "../ui/bars";
import { Glass } from "../ui/Glass";
import { Icon } from "../ui/Icon";
import { PressArea } from "../ui/PressArea";
import { ProgressBar } from "../ui/ProgressBar";
import { RoundButton } from "../ui/RoundButton";
import { useKeyboardHeight } from "../useKeyboardHeight";
import { sessionStoreOf } from "./sessionStore";
import { endText, placeOf, sessionView, setBegunAt, toggleRestPause } from "./sessionSteps";
import { LiveDot, SetClock } from "./SetClock";
import { useClockWidth } from "./clockWidth";
import { useNow } from "./useNow";
import { useRestRunning } from "./useRestRunning";

/** The clock, read when the user acts, never while rendering. */
const currentTime = () => Date.now();

/** Train's first screen and the start of another Session offer the live one themselves, larger, and its own screens are it. */
const offersSession = (pathname: string, id: string) =>
  pathname === "/" || pathname === "/sessions/start" || pathname.startsWith(`/sessions/${id}`);

/** How much is left of the rest that runs or is held, where the clock of a set stands, so that the Exercise keeps the width. */
function RestLeft({ rest }: { rest: Rest }) {
  const paused = rest.pausedAt !== undefined;
  const now = useNow(paused ? null : rest.endsAt);
  const seconds = restRemainingSeconds(restTimerAt(rest, now), now);
  const minWidth = useClockWidth((rest.endsAt - rest.startedAt) / 1000);
  return (
    <Text
      testID="mini-rest"
      style={{ fontVariant: ["tabular-nums"], minWidth }}
      numberOfLines={1}
      className={`font-display text-body ${paused ? "text-text-muted" : "text-info"}`}
    >
      {durationText(seconds)}
    </Text>
  );
}

/** How far the rest is, along the bottom edge. */
function RestBarBelow({ rest }: { rest: Rest }) {
  const now = useNow(rest.pausedAt === undefined ? rest.endsAt : null);
  return (
    <View className={`absolute inset-x-4 bottom-0 ${rest.pausedAt === undefined ? "" : "opacity-50"}`}>
      <ProgressBar tone="info" value={restProgress(restTimerAt(rest, now), now)} />
    </View>
  );
}

/**
 * The live Session under the rest of the app, above the tabs: what comes next, and the set
 * under way with its clock or the rest with its countdown, which can be held from here. A press goes back to it.
 */
export function MiniPlayer() {
  const api = useAppData();
  const pathname = usePathname();
  const typing = useKeyboardHeight() > 0;
  const store = sessionStoreOf(api);
  const id = useSyncExternalStore(store.observe, () => api.getUnfinishedSession()?.id);
  if (id === undefined || typing || offersSession(pathname, id)) return null;
  return <RunningSession id={id} />;
}

function RunningSession({ id }: { id: string }) {
  const api = useAppData();
  const router = useRouter();
  // Leaving the Session comes back to the tab it is opened from.
  const [, tab] = useSegments() as string[];
  const store = sessionStoreOf(api);
  const session = useSyncExternalStore(store.subscribe, () => store.session(id));
  const drafts = useSyncExternalStore(store.subscribe, () => store.drafts(id));
  useSyncExternalStore(store.subscribe, store.picked);
  const unit = api.getWeightUnit() ?? "kg";
  const blurTarget = useBlurTarget();
  const { next, done } = sessionView(store, session, drafts, unit);
  const title = next ? exerciseNameOf(next.exercise) : session.title;
  const detail = !next
    ? endText(session, done)
    : next.row.problems.length === 0
      ? loadAndAmountText(next.row.entry, next.exercise.loadType, unit)
      : placeOf(next);
  const running = useRestRunning(session.rest);
  const rest = running && next ? session.rest : null;
  const paused = rest?.pausedAt !== undefined;
  const since = next && !running ? setBegunAt(store, session) : null;
  return (
    <Glass target={blurTarget} className="flex-row items-center gap-2 rounded-card pr-2.5">
      <PressArea
        testID="mini-player"
        accessibilityLabel={`Continue ${session.title}. ${next && !rest ? "Now" : "Next"}: ${title}, ${detail}${paused ? ", rest paused" : ""}`}
        onPress={() => {
          const { pathname, params } = liveSessionHref(id);
          router.push({ pathname, params: tab === undefined || tab === "(train)" ? params : { ...params, from: tab } });
        }}
        className="flex-1 flex-row items-center gap-3 py-2.5 pl-2.5"
      >
        {next && <ExerciseThumb exerciseId={next.exercise.exerciseId} size="small" />}
        <View className="flex-1">
          <Text numberOfLines={1} className="font-strong text-body text-text">
            {title}
          </Text>
          <View className="flex-row items-center gap-1.5">
            {rest ? <RestLeft rest={rest} /> : next && <LiveDot />}
            {since !== null && <SetClock since={since} />}
            <Text numberOfLines={1} className="shrink font-body text-caption text-text-muted">
              {paused ? `Paused · ${detail}` : detail}
            </Text>
          </View>
        </View>
        {!rest && <Icon name="chevron-up" color={colors["text-muted"]} />}
      </PressArea>
      {rest && (
        <RoundButton
          look="plain"
          icon={paused ? "timer-play-outline" : "pause"}
          accessibilityLabel={paused ? "Continue rest" : "Pause rest"}
          onPress={() => toggleRestPause(api, id, currentTime())}
        />
      )}
      {rest && <RestBarBelow rest={rest} />}
    </Glass>
  );
}
