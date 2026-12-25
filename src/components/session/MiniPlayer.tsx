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
import { sessionView, setBegunAt, toggleRestPause } from "./sessionSteps";
import { LiveDot, SetClock } from "./SetClock";
import { useNow } from "./useNow";
import { useRestRunning } from "./useRestRunning";

/** The clock, read when the user acts, never while rendering. */
const currentTime = () => Date.now();

/** Train's first screen offers the Session itself, larger, and a Session's own screens are it. */
const isSessions = (pathname: string) => pathname === "/" || pathname.startsWith("/sessions/");

/** The rest that runs or is held, on its blue, with how much of it is left. */
function RestLeft({ rest }: { rest: Rest }) {
  const paused = rest.pausedAt !== undefined;
  const now = useNow(paused ? null : rest.endsAt);
  const seconds = restRemainingSeconds(restTimerAt(rest, now), now);
  return (
    <View className={`rounded-full bg-rest px-3 py-1 ${paused ? "opacity-60" : ""}`}>
      <Text testID="mini-rest" style={{ fontVariant: ["tabular-nums"] }} numberOfLines={1} className="font-display text-row text-text">
        {durationText(seconds)}
      </Text>
    </View>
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
  if (id === undefined || typing || isSessions(pathname)) return null;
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
  const { next } = sessionView(store, session, drafts, unit);
  const title = next ? exerciseNameOf(next.exercise) : session.title;
  const detail = !next
    ? session.exercises.length === 0
      ? "No Exercises yet"
      : "All sets logged"
    : next.row.problems.length === 0
      ? loadAndAmountText(next.row.entry, next.exercise.loadType, unit)
      : `Set ${next.row.number}`;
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
            {next && !rest && <LiveDot />}
            {since !== null && <SetClock since={since} />}
            <Text numberOfLines={1} className="shrink font-body text-caption text-text-muted">
              {paused ? `Paused · ${detail}` : detail}
            </Text>
          </View>
        </View>
        {rest ? <RestLeft rest={rest} /> : <Icon name="chevron-up" color={colors["text-muted"]} />}
      </PressArea>
      {rest && (
        <RoundButton
          look="plain"
          icon={paused ? "play" : "pause"}
          accessibilityLabel={paused ? "Continue rest" : "Pause rest"}
          onPress={() => toggleRestPause(api, id, currentTime())}
        />
      )}
      {rest && <RestBarBelow rest={rest} />}
    </Glass>
  );
}
