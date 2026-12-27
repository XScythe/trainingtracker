import { useRouter } from "expo-router";
import { useSyncExternalStore } from "react";
import { Text } from "react-native";
import { durationText, spokenDuration } from "../../domain/duration";
import { restRemainingSeconds, restTimerAt, type Rest } from "../../domain/rest-timer";
import { useAppData } from "../AppDataProvider";
import { Icon } from "../ui/Icon";
import { PressArea } from "../ui/PressArea";
import { sessionStoreOf } from "./sessionStore";
import { useClockWidth } from "./clockWidth";
import { useNow } from "./useNow";
import { useRestRunning } from "./useRestRunning";

/** The rest that runs on, on a screen that shows something else: a press goes back to it. */
export function RestChip({ rest, onOpen }: { rest: Rest; onOpen: () => void }) {
  const paused = rest.pausedAt !== undefined;
  const now = useNow(paused ? null : rest.endsAt);
  const seconds = restRemainingSeconds(restTimerAt(rest, now), now);
  const minWidth = useClockWidth((rest.endsAt - rest.startedAt) / 1000);
  return (
    <PressArea
      testID="rest-chip"
      accessibilityLabel={`Rest ${spokenDuration(seconds)}${paused ? ", paused" : ""}`}
      onPress={onOpen}
      className="flex-row items-center justify-center gap-1.5 rounded-full bg-rest px-4"
    >
      <Icon name={paused ? "pause" : "timer-outline"} size={18} />
      <Text style={{ fontVariant: ["tabular-nums"], minWidth }} numberOfLines={1} className="text-center font-strong text-body text-text">
        {durationText(seconds)}
      </Text>
    </PressArea>
  );
}

/** The same in the header of a screen opened over the live Session, while its rest runs. */
export function HeaderRest() {
  const api = useAppData();
  const id = useSyncExternalStore(sessionStoreOf(api).observe, () => api.getUnfinishedSession()?.id);
  return id !== undefined && <RestOf id={id} />;
}

function RestOf({ id }: { id: string }) {
  const router = useRouter();
  const store = sessionStoreOf(useAppData());
  const { rest } = useSyncExternalStore(store.subscribe, () => store.session(id));
  const running = useRestRunning(rest);
  return running && rest && <RestChip rest={rest} onOpen={() => router.back()} />;
}
