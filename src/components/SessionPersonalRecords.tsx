import { useState } from "react";
import { Text, View } from "react-native";
import type { CardioLog, SessionExercise } from "../data/sessions";
import { personalRecordsSet } from "../domain/personal-records";
import { colors } from "../theme";
import { useAppData } from "./AppDataProvider";
import { LOAD_TYPE_LABELS } from "./ExerciseEditor";
import { recordParts, recordText } from "./recordFormat";
import { Button } from "./ui/Button";
import { Icon } from "./ui/Icon";
import { SectionHeader } from "./ui/SectionHeader";

/** How many are listed before the rest is asked for. */
const SHOWN = 4;

/** The Session Report's new Personal Records, Exercise by Exercise; nothing when the Session set none. */
export function SessionPersonalRecords({
  sessionId,
  exercises,
  cardioLogs,
}: {
  sessionId: string;
  exercises: readonly SessionExercise[];
  cardioLogs: readonly CardioLog[];
}) {
  const api = useAppData();
  const [all, setAll] = useState(false);
  const unit = api.getWeightUnit() ?? "kg";
  // An Exercise performed twice, or also in a Cardio Log, is one entry; under two Load Types, one for each. Which Load Types the
  // Session performed it under is what its history says.
  const performed = [...new Map([...exercises, ...cardioLogs].map((e) => [e.exerciseId, e.exerciseName])).entries()].flatMap(
    ([exerciseId, exerciseName]) => {
      const history = api.getExerciseHistory(exerciseId);
      const loadTypes = [...new Set(history.filter((p) => p.sessionId === sessionId).map((p) => p.loadType))];
      return loadTypes.map((loadType) => ({
        exerciseId,
        name: exerciseName ?? exerciseId,
        loadType,
        underTwo: loadTypes.length > 1,
        records: personalRecordsSet(history, sessionId, loadType),
      }));
    },
  );
  const set = performed.flatMap(({ records, exerciseId, name, loadType, underTwo }) =>
    records.map((record) => ({
      key: `${exerciseId}:${loadType}:${record.kind}:${"loadKg" in record ? record.loadKg : ""}`,
      name: underTwo ? `${name} · ${LOAD_TYPE_LABELS[loadType]}` : name,
      text: recordText(record, loadType, unit),
      ...recordParts(record, loadType, unit),
    })),
  );
  if (set.length === 0) return null;
  // A single one over the limit is shown rather than asked for.
  const shown = all || set.length <= SHOWN + 1 ? set : set.slice(0, SHOWN);

  return (
    <View testID="report-personal-records" className="gap-3 rounded-card bg-tonal p-4">
      <View className="flex-row items-center gap-3">
        <View className="h-9 w-9 items-center justify-center rounded-full bg-accent">
          <Icon name="trophy" size={20} color={colors["on-accent"]} />
        </View>
        <View className="flex-1">
          <SectionHeader title={set.length === 1 ? "Personal Record" : `${set.length} Personal Records`} />
        </View>
      </View>
      {shown.map(({ key, name, text, label, now, was }, i) => (
        <View key={key}>
          {name !== shown[i - 1]?.name && <Text className="font-strong text-body text-text">{name}</Text>}
          <View testID="personal-record" accessible accessibilityLabel={text} className="flex-row items-baseline gap-2">
            <Text className="flex-1 font-body text-caption text-text-muted">{label}</Text>
            <Text style={{ fontVariant: ["tabular-nums"] }} className="font-display text-heading text-on-tonal">
              {now}
            </Text>
            <Text style={{ fontVariant: ["tabular-nums"] }} className="font-body text-caption text-text-muted">{`was ${was}`}</Text>
          </View>
        </View>
      ))}
      {shown.length < set.length && <Button label={`Show all ${set.length}`} name="Personal Records" onPress={() => setAll(true)} />}
    </View>
  );
}
