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
import { useKeyboardHeight } from "../useKeyboardHeight";
import { sessionStoreOf } from "./sessionStore";
import { sessionView } from "./sessionSteps";
import { useNow } from "./useNow";

/** Train's first screen offers the Session itself, larger, and a Session's own screens are it. */
const isSessions = (pathname: string) => pathname === "/" || pathname.startsWith("/sessions/");

function RestLeft({ rest }: { rest: Rest }) {
  const now = useNow(rest.endsAt);
  const timer = restTimerAt(rest, now);
  if (timer.status !== "running") return <Icon name="chevron-up" color={colors["text-muted"]} />;
  return (
    <>
      <Text testID="mini-rest" style={{ fontVariant: ["tabular-nums"] }} className="font-display text-title text-text">
        {durationText(restRemainingSeconds(timer, now))}
      </Text>
      <View className="absolute inset-x-4 bottom-0">
        <ProgressBar tone="info" value={restProgress(timer, now)} />
      </View>
    </>
  );
}

/** The live Session under the rest of the app, above the tabs: what comes next and the rest running. A press goes back to it. */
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
  return (
    <Glass target={blurTarget} className="rounded-card">
      <PressArea
        testID="mini-player"
        accessibilityLabel={`Continue ${session.title}. Next: ${title}, ${detail}`}
        onPress={() => {
          const { pathname, params } = liveSessionHref(id);
          router.push({ pathname, params: tab === undefined || tab === "(train)" ? params : { ...params, from: tab } });
        }}
        className="flex-row items-center gap-3 p-2.5 pr-4"
      >
        {next && <ExerciseThumb exerciseId={next.exercise.exerciseId} size="small" />}
        <View className="flex-1">
          <Text numberOfLines={1} className="font-strong text-body text-text">
            {title}
          </Text>
          <Text numberOfLines={1} className="font-body text-caption text-text-muted">
            {detail}
          </Text>
        </View>
        {session.rest ? <RestLeft rest={session.rest} /> : <Icon name="chevron-up" color={colors["text-muted"]} />}
      </PressArea>
    </Glass>
  );
}
