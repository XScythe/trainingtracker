import { useRouter } from "expo-router";
import { Text } from "react-native";
import { durationText, spokenDuration } from "../../domain/duration";
import { restRemainingSeconds, restTimerAt, type Rest } from "../../domain/rest-timer";
import { Icon } from "../ui/Icon";
import { PressArea } from "../ui/PressArea";
import { useLiveSession, useLiveSessionId } from "./liveSessionModule";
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
  const id = useLiveSessionId();
  return id !== undefined && <RestOf id={id} />;
}

function RestOf({ id }: { id: string }) {
  const router = useRouter();
  const { rest } = useLiveSession(id).read().session;
  const running = useRestRunning(rest);
  return running && rest && <RestChip rest={rest} onOpen={() => router.back()} />;
}
