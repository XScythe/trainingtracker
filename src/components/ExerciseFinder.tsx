import { useFocusEffect } from "expo-router";
import { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { type FlatList, View } from "react-native";
import type { AppDataApi, Exercise } from "../data/api";
import { bestSet } from "../domain/best-set";
import { musclesByUse, shelves, type ShelfKind } from "../domain/exercise-library";
import { indexExercises, searchExercises, type FoundExercise } from "../domain/exercise-search";
import { supportsExercise } from "../domain/exercise-metadata";
import { useAppData } from "./AppDataProvider";
import { ExerciseThumb } from "./ExercisePhoto";
import { sentence } from "./sessionFormat";
import { loadAndAmountText } from "./SetLogForm";
import { BottomSheet } from "./ui/BottomSheet";
import { Button } from "./ui/Button";
import { Chip } from "./ui/Chip";
import { ChipRow } from "./ui/ChipRow";
import { EmptyState } from "./ui/EmptyState";
import { Icon } from "./ui/Icon";
import { PressArea } from "./ui/PressArea";
import { RoundButton } from "./ui/RoundButton";
import { Screen, ScreenList } from "./ui/Screen";
import { SearchField } from "./ui/SearchField";
import { SectionHeader } from "./ui/SectionHeader";
import { SwitchRow } from "./ui/SwitchRow";
import { useKeyboardHeight } from "./useKeyboardHeight";

/** What an Exercise is, on one line: the muscles it trains, its Equipment, and whether it is the user's own or excluded. */
export const exerciseDetails = (e: Exercise) =>
  sentence(
    [e.primaryMuscles.join(", "), e.equipment, e.custom ? "custom" : null, e.excluded ? "excluded" : null].filter(Boolean).join(" · "),
  );

const SHELF_TITLES: Record<ShelfKind, string> = {
  together: "Done with these last time",
  recent: "Recent",
  common: "Common",
  others: "All others",
};

/** An Exercise as the finder lists it: what of its name was searched for, and the line under it. */
export interface Found {
  exercise: Exercise;
  marked: FoundExercise<Exercise>["parts"];
  subtitle: string;
}

type Line = { key: string; title: string } | ({ key: string } & Found);

/** The photo of an Exercise with a ▶ on it, which opens its demonstration: for a row that does something else when pressed. */
export function ExercisePreview({ exercise: { id, name }, onOpen }: { exercise: Pick<Exercise, "id" | "name">; onOpen: () => void }) {
  return (
    <PressArea accessibilityLabel={`Show ${name}`} className="justify-center" onPress={onOpen}>
      <ExerciseThumb exerciseId={id} />
      <View className="absolute bottom-1 right-1 h-5 w-5 items-center justify-center rounded-full bg-bg/70">
        <Icon name="play" size={14} />
      </View>
    </PressArea>
  );
}

/** Everything there is to find, and what of it was done before. */
function readLibrary(api: AppDataApi, remembers: boolean) {
  const exercises = [...api.listExercises(), ...api.listExercises({ excluded: true })];
  const last = remembers ? api.listLastPerformances() : [];
  let index: ReturnType<typeof indexExercises<Exercise>> | undefined;
  return {
    exercises,
    last,
    done: new Set(last.map(({ exerciseId }) => exerciseId)),
    muscles: musclesByUse(exercises),
    equipment: api.getExerciseFilterOptions().equipment,
    gymProfile: api.getActiveGymProfile(),
    unit: api.getWeightUnit() ?? "kg",
    /** Made once, when a search begins: reading 900 names takes longer than a letter may. */
    index: () => (index ??= indexExercises(exercises)),
  };
}

/** The library, read again when the screen comes back into focus or `refresh` is called. */
function useLibrary(api: AppDataApi, remembers: boolean) {
  const [library, setLibrary] = useState(() => readLibrary(api, remembers));
  const refresh = useCallback(() => setLibrary(readLibrary(api, remembers)), [api, remembers]);
  const opened = useRef(false);
  useFocusEffect(
    useCallback(() => {
      // The first focus is the one the screen was just read for.
      if (opened.current) refresh();
      opened.current = true;
    }, [refresh]),
  );
  return { library, refresh };
}

/** A filter that is dropped once no Exercise has its value, so that one which can no longer be seen never keeps filtering. */
function useFilter(options: readonly string[]) {
  const [chosen, setChosen] = useState<string>();
  const live = chosen !== undefined && options.includes(chosen) ? chosen : undefined;
  if (live !== chosen) setChosen(undefined);
  return [live, (option: string) => setChosen(option === live ? undefined : option), () => setChosen(undefined)] as const;
}

const exercisesText = (count: number) => `${count} ${count === 1 ? "Exercise" : "Exercises"}`;

/**
 * Finds an Exercise, wherever one is looked for: a search field that stays at the top, the muscles as Chips, and the rest of the
 * filters behind one button. Before anything is typed it lists what is likely wanted, by `shelves`; a search lists the best match
 * first. What a row does is the caller's.
 *
 * It keeps to what the active Gym Profile supports, and says when a search found only what needs other Equipment. With `everything` it
 * lists the Excluded and the unsupported too and has no such filters: for history already performed, not a suggestion of what to do.
 */
export function ExerciseFinder({
  here,
  everything = false,
  canShowExcluded = false,
  autoFocus = false,
  searchTestID,
  top,
  footer,
  renderRow,
}: {
  /** The Exercises already in the Session or Workout Template that one is added to. */
  here?: readonly string[];
  everything?: boolean;
  /** The Excluded Exercises, listed alone, are among the filters. */
  canShowExcluded?: boolean;
  /** Opens the keyboard on arrival, where typing is what one comes for. */
  autoFocus?: boolean;
  searchTestID?: string;
  /** Stands above the search field. */
  top?: ReactNode;
  footer?: ReactNode;
  renderRow: (found: Found, refresh: () => void) => ReactNode;
}) {
  const api = useAppData();
  const { library, refresh } = useLibrary(api, !everything);
  const { exercises, last, done, gymProfile, unit } = library;
  const typing = useKeyboardHeight() > 0;
  const [search, setSearch] = useState("");
  // What is typed is drawn first; the results follow once there is time for them.
  const query = useDeferredValue(search).trim();
  const [muscle, toggleMuscle, clearMuscle] = useFilter(library.muscles);
  const [equipment, toggleEquipment, clearEquipment] = useFilter(library.equipment);
  const [showAll, setShowAll] = useState(false);
  const [excluded, setExcluded] = useState(false);
  const [filtering, setFiltering] = useState(false);

  const { lines, count, unsupported } = useMemo(() => {
    // An Excluded Exercise is listed whatever the active Gym Profile supports, so that each can be restored.
    const fits = (e: Exercise) =>
      (everything || e.excluded === excluded) &&
      (!muscle || e.primaryMuscles.includes(muscle) || e.secondaryMuscles.includes(muscle)) &&
      (!equipment || e.equipment === equipment);
    const supported = (e: Exercise) => everything || showAll || excluded || !gymProfile || supportsExercise(gymProfile, e);
    const found: FoundExercise<Exercise>[] = query
      ? searchExercises(library.index(), query, done).filter(({ exercise }) => fits(exercise))
      : exercises.filter(fits).map((exercise) => ({ exercise, parts: [] }));
    const shown = found.filter(({ exercise }) => supported(exercise));
    const added = (e: Exercise) => (here?.includes(e.id) ? `Already added · ${exerciseDetails(e)}` : exerciseDetails(e));
    const line = ({ exercise, parts }: FoundExercise<Exercise>, subtitle = added(exercise)): Line => ({
      key: exercise.id,
      exercise,
      marked: parts,
      subtitle,
    });
    const list = (): Line[] => {
      if (query) return shown.map((each) => line(each));
      const sets = new Map(last.map((performance) => [performance.exerciseId, performance.sets]));
      const all = shelves(
        shown.map(({ exercise }) => exercise),
        { done: last, ...(here && { here }), muscle },
      );
      return all.flatMap(({ kind, exercises: own }): Line[] => [
        // What stands alone needs no name.
        ...(all.length > 1 ? [{ key: `shelf ${kind}`, title: SHELF_TITLES[kind] }] : []),
        ...own.map((exercise) => {
          const best = kind === "together" || kind === "recent" ? bestSet(sets.get(exercise.id) ?? []) : null;
          return line({ exercise, parts: [] }, best ? loadAndAmountText(best, best.loadType, unit) : undefined);
        }),
      ]);
    };
    return { lines: list(), count: shown.length, unsupported: found.length - shown.length };
  }, [library, exercises, last, done, gymProfile, unit, query, muscle, equipment, showAll, excluded, everything, here]);

  const list = useRef<FlatList<Line>>(null);
  // Other results begin at their first, wherever the ones before were scrolled to.
  const asked = [query, muscle, equipment, showAll, excluded].join("|");
  const answered = useRef(asked);
  useEffect(() => {
    if (answered.current !== asked) list.current?.scrollToOffset({ offset: 0, animated: false });
    answered.current = asked;
  }, [asked]);

  const filtersOn = [equipment !== undefined, showAll, excluded].filter(Boolean).length;
  const clearFilters = () => {
    clearMuscle();
    clearEquipment();
    setExcluded(false);
  };
  const nothing =
    unsupported > 0 ? (
      <EmptyState
        icon="magnify"
        title={`Nothing for ${gymProfile?.name ?? "this gym"}`}
        message={`${exercisesText(unsupported)} ${unsupported === 1 ? "needs" : "need"} other Equipment.`}
        action={<Button label={unsupported === 1 ? "Show it" : "Show them"} onPress={() => setShowAll(true)} />}
      />
    ) : excluded && !query && !muscle && !equipment ? (
      <EmptyState icon="magnify" title="No Excluded Exercises" />
    ) : (
      <EmptyState
        icon="magnify"
        title="No Exercises match"
        action={(muscle ?? equipment ?? excluded) ? <Button label="Clear filters" onPress={clearFilters} /> : undefined}
      />
    );

  return (
    <Screen
      scroll={false}
      headerStays
      footer={footer}
      header={
        <View className="gap-2 px-4 pb-2 pt-2">
          {top}
          <View className="flex-row items-center gap-2">
            <View className="flex-1">
              <SearchField
                testID={searchTestID}
                label="Search exercises"
                value={search}
                onChangeText={setSearch}
                autoFocus={autoFocus}
                onFocus={() => void library.index()}
              />
            </View>
            {!everything && (
              <RoundButton
                look="plain"
                icon="tune-variant"
                accessibilityLabel={filtersOn > 0 ? `Filters, ${filtersOn} on` : "Filters"}
                count={filtersOn}
                onPress={() => setFiltering(true)}
              />
            )}
          </View>
        </View>
      }
    >
      <ScreenList
        ref={list}
        data={lines}
        keyExtractor={({ key }) => key}
        initialNumToRender={12}
        windowSize={7}
        ListHeaderComponent={
          // Over a keyboard the room is for the results.
          typing && query && !muscle ? undefined : (
            <View className="-mt-2 pb-2">
              <ChipRow label="Muscle" choice="any">
                {library.muscles.map((option) => (
                  <Chip
                    key={option}
                    role="checkbox"
                    label={sentence(option)}
                    accessibilityLabel={`Muscle ${option}`}
                    selected={option === muscle}
                    onPress={() => toggleMuscle(option)}
                  />
                ))}
              </ChipRow>
            </View>
          )
        }
        ListEmptyComponent={nothing}
        renderItem={({ item }) =>
          "title" in item ? (
            <View className="pb-1 pt-3">
              <SectionHeader title={item.title} />
            </View>
          ) : (
            <>{renderRow(item, refresh)}</>
          )
        }
      />
      {filtering && (
        <BottomSheet title="Filters" onClose={() => setFiltering(false)}>
          {gymProfile && (
            <SwitchRow
              label={`Show all, not just ${gymProfile.name}`}
              accessibilityLabel="Show all exercises"
              value={showAll}
              onValueChange={setShowAll}
            />
          )}
          {canShowExcluded && <SwitchRow label="Show Excluded Exercises" value={excluded} onValueChange={setExcluded} />}
          {library.equipment.length > 0 && <SectionHeader title="Equipment" />}
          <View className="flex-row flex-wrap gap-2">
            {library.equipment.map((option) => (
              <Chip
                key={option}
                role="checkbox"
                label={sentence(option)}
                accessibilityLabel={`Equipment ${option}`}
                selected={option === equipment}
                onPress={() => toggleEquipment(option)}
              />
            ))}
          </View>
          <Button variant="primary" size="large" label={`Show ${exercisesText(count)}`} onPress={() => setFiltering(false)} />
        </BottomSheet>
      )}
    </Screen>
  );
}
