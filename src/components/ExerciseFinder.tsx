import { useFocusEffect } from "expo-router";
import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { FlatList, View } from "react-native";
import type { AppDataApi, Exercise } from "../data/api";
import { bestSet } from "../domain/best-set";
import { musclesByUse, shelves, type ShelfKind } from "../domain/exercise-library";
import { indexExercises, searchExercises, type FoundExercise } from "../domain/exercise-search";
import { supportsExercise } from "../domain/exercise-metadata";
import { EQUIPMENT_PHOTOS, MUSCLE_PHOTOS, type FilterPhoto } from "../domain/filter-photos";
import { useAppData } from "./AppDataProvider";
import { ExercisePhoto, ExerciseThumb } from "./ExercisePhoto";
import { sentence } from "./sessionFormat";
import { loadAndAmountText } from "./SetLogForm";
import { BottomSheet } from "./ui/BottomSheet";
import { Button } from "./ui/Button";
import { EmptyState } from "./ui/EmptyState";
import { Icon } from "./ui/Icon";
import { PhotoTile } from "./ui/PhotoTile";
import { PressArea } from "./ui/PressArea";
import { RoundButton } from "./ui/RoundButton";
import { Screen, ScreenList } from "./ui/Screen";
import { SearchField } from "./ui/SearchField";
import { SectionHeader } from "./ui/SectionHeader";
import { SwitchRow } from "./ui/SwitchRow";

/** What an Exercise is, on one line: the muscles it trains, its Equipment, and whether it is the user's own or excluded. */
export const exerciseDetails = (e: Exercise) =>
  sentence(
    [e.primaryMuscles.join(", "), e.equipment, e.custom ? "custom" : null, e.excluded ? "excluded" : null].filter(Boolean).join(" · "),
  );

const SHELF_TITLES: Record<ShelfKind, string> = {
  favorite: "Favorites",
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

/** A muscle or a kind of Equipment as a photo; one the library has none for, such as the user's own, shows a barbell. */
function FilterTile({
  kind,
  option,
  photo,
  selected,
  onPress,
}: {
  kind: "Muscle" | "Equipment";
  option: string;
  photo: FilterPhoto | undefined;
  selected: boolean;
  onPress: () => void;
}) {
  return (
    <PhotoTile
      label={sentence(option)}
      accessibilityLabel={`${kind} ${option}`}
      photo={<ExercisePhoto exerciseId={photo?.exerciseId ?? ""} position={photo?.position ?? 0} />}
      selected={selected}
      onPress={onPress}
    />
  );
}

/** What the user has marked, or done lately, listed alone. */
type Own = "favorites" | "recent";
const OWN_TILES = [
  { own: "favorites", label: "Favorites", icon: "star" },
  { own: "recent", label: "Recent", icon: "history" },
] as const;

/** What was last filtered by, for the next time an Exercise is looked for while the app runs. */
interface LastFilters {
  /** The muscles chosen, the last one first. */
  muscles: readonly string[];
  equipment?: string | undefined;
  showAll: boolean;
}
const lastFilters = new WeakMap<AppDataApi, LastFilters>();
const filtersBefore = (api: AppDataApi): LastFilters => lastFilters.get(api) ?? { muscles: [], showAll: false };
const keepFilters = (api: AppDataApi, changes: Partial<LastFilters>) => {
  lastFilters.set(api, { ...filtersBefore(api), ...changes });
};

/** The muscles in one row that scrolls sideways, drawn as they come into sight; typing leaves it alone. Before them stands what is the user's own. */
const MuscleRow = memo(function MuscleRow({
  muscles,
  chosen,
  onPress,
  own,
  onOwn,
}: {
  muscles: readonly string[];
  chosen: string | undefined;
  onPress: (muscle: string) => void;
  own: Own | null;
  /** Null where the user's own is not told apart. */
  onOwn: ((own: Own) => void) | null;
}) {
  return (
    <FlatList
      horizontal
      data={muscles}
      extraData={chosen}
      keyExtractor={(muscle) => muscle}
      initialNumToRender={6}
      windowSize={3}
      showsHorizontalScrollIndicator={false}
      keyboardShouldPersistTaps="handled"
      className="-mx-4"
      contentContainerClassName="gap-2 px-4"
      ListHeaderComponent={
        onOwn ? (
          <View className="flex-row gap-2">
            {OWN_TILES.map(({ own: kind, label, icon }) => (
              <View key={kind} className="w-20">
                <PhotoTile
                  label={label}
                  accessibilityLabel={label}
                  photo={
                    <View className="flex-1 items-center justify-center">
                      <Icon name={icon} size={30} />
                    </View>
                  }
                  selected={kind === own}
                  onPress={() => onOwn(kind)}
                />
              </View>
            ))}
          </View>
        ) : undefined
      }
      renderItem={({ item }) => (
        <View className="w-20">
          <FilterTile kind="Muscle" option={item} photo={MUSCLE_PHOTOS[item]} selected={item === chosen} onPress={() => onPress(item)} />
        </View>
      )}
    />
  );
});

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
function useFilter(options: readonly string[], before?: string) {
  const [chosen, setChosen] = useState(before);
  const live = chosen !== undefined && options.includes(chosen) ? chosen : undefined;
  if (live !== chosen) setChosen(undefined);
  const toggle = useCallback((option: string) => setChosen((now) => (option === now ? undefined : option)), []);
  return [live, toggle, () => setChosen(undefined)] as const;
}

const exercisesText = (count: number) => `${count} ${count === 1 ? "Exercise" : "Exercises"}`;

/**
 * Finds an Exercise, wherever one is looked for: a search field that stays at the top, the muscles as a row of photos, and the rest of the
 * filters behind one button, which are on again the next time. Before anything is typed it lists what is likely wanted, by `shelves`; a search lists the best match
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
  const [search, setSearch] = useState("");
  // What is typed is drawn first; the results follow once there is time for them.
  const query = useDeferredValue(search).trim();
  const [before] = useState(() => filtersBefore(api));
  // Those chosen last stand first; the row keeps its order while it is on show.
  const muscles = useMemo(
    () => [...before.muscles.filter((m) => library.muscles.includes(m)), ...library.muscles.filter((m) => !before.muscles.includes(m))],
    [before, library.muscles],
  );
  const [own, setOwn] = useState<Own | null>(null);
  const [muscle, toggleMuscle, clearMuscle] = useFilter(library.muscles);
  // The row a muscle was let go of in stays under the thumb until something else is typed.
  const [muscleTapped, setMuscleTapped] = useState(false);
  const tapMuscle = useCallback(
    (option: string) => {
      toggleMuscle(option);
      setMuscleTapped(true);
      keepFilters(api, { muscles: [option, ...filtersBefore(api).muscles.filter((m) => m !== option)] });
    },
    [api, toggleMuscle],
  );
  const tapOwn = useCallback((kind: Own) => {
    setOwn((now) => (now === kind ? null : kind));
    setMuscleTapped(true);
  }, []);
  // History already performed is searched whole: no filter of another place holds there.
  const [equipment, toggleEquipment, clearEquipment] = useFilter(library.equipment, everything ? undefined : before.equipment);
  const [showAll, setShowAll] = useState(!everything && before.showAll);
  useEffect(() => {
    if (!everything) keepFilters(api, { equipment, showAll });
  }, [api, everything, equipment, showAll]);
  const [excluded, setExcluded] = useState(false);
  const [filtering, setFiltering] = useState(false);

  const { lines, count, unsupported } = useMemo(() => {
    // An Excluded Exercise is listed whatever the active Gym Profile supports, so that each can be restored.
    const fits = (e: Exercise) =>
      (everything || e.excluded === excluded) &&
      (!muscle || e.primaryMuscles.includes(muscle) || e.secondaryMuscles.includes(muscle)) &&
      (!equipment || e.equipment === equipment) &&
      (own === null || (own === "favorites" ? e.favorite : done.has(e.id)));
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
      const asDone = (exercise: Exercise) => {
        const best = bestSet(sets.get(exercise.id) ?? []);
        return line({ exercise, parts: [] }, best ? loadAndAmountText(best, best.loadType, unit) : undefined);
      };
      if (own === "recent") {
        const byId = new Map(shown.map(({ exercise }) => [exercise.id, exercise]));
        return last.flatMap(({ exerciseId }) => byId.get(exerciseId) ?? []).map(asDone);
      }
      const favorites = everything ? [] : shown.flatMap(({ exercise }) => (exercise.favorite ? [exercise.id] : []));
      const all = shelves(
        shown.map(({ exercise }) => exercise),
        { done: last, ...(here && { here }), favorites, muscle },
      );
      return all.flatMap(({ kind, exercises: ofShelf }): Line[] => [
        // What stands alone needs no name.
        ...(all.length > 1 ? [{ key: `shelf ${kind}`, title: SHELF_TITLES[kind] }] : []),
        ...ofShelf.map((exercise) => (kind === "common" || kind === "others" ? line({ exercise, parts: [] }) : asDone(exercise))),
      ]);
    };
    return { lines: list(), count: shown.length, unsupported: found.length - shown.length };
  }, [library, exercises, last, done, gymProfile, unit, query, muscle, equipment, own, showAll, excluded, everything, here]);

  const list = useRef<FlatList<Line>>(null);
  // Other results begin at their first, wherever the ones before were scrolled to.
  const asked = [query, muscle, own, equipment, showAll, excluded].join("|");
  const answered = useRef(asked);
  useEffect(() => {
    if (answered.current !== asked) list.current?.scrollToOffset({ offset: 0, animated: false });
    answered.current = asked;
  }, [asked]);

  const filtersOn = [equipment !== undefined, showAll, excluded].filter(Boolean).length;
  const clearFilters = () => {
    clearMuscle();
    clearEquipment();
    setOwn(null);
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
    ) : own === "favorites" && !query && !muscle && !equipment ? (
      <EmptyState icon="star-outline" title="No favorites yet" message="Press the star on an Exercise's page." />
    ) : own === "recent" && !query && !muscle && !equipment ? (
      <EmptyState icon="history" title="Nothing done yet" />
    ) : (
      <EmptyState
        icon="magnify"
        title="No Exercises match"
        action={(muscle ?? equipment ?? own ?? excluded) ? <Button label="Clear filters" onPress={clearFilters} /> : undefined}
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
                onChangeText={(text) => {
                  setSearch(text);
                  setMuscleTapped(false);
                }}
                autoFocus={autoFocus}
                onFocus={() => void library.index()}
              />
            </View>
            {!everything && (
              <RoundButton
                look="plain"
                icon="filter-variant"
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
          // While something is searched for the room is for the results, with the keyboard and without.
          query && !muscle && !own && !muscleTapped ? undefined : (
            <View className="-mt-2 pb-2">
              <MuscleRow muscles={muscles} chosen={muscle} onPress={tapMuscle} own={own} onOwn={everything ? null : tapOwn} />
            </View>
          )
        }
        ListEmptyComponent={nothing}
        renderItem={({ item }) =>
          "title" in item ? (
            <View className="pt-4">
              <SectionHeader title={item.title} />
            </View>
          ) : (
            // Room between the rows, so that the photos stand apart whether a name takes one line or two.
            <View className="min-h-[72px] justify-center py-0.5">{renderRow(item, refresh)}</View>
          )
        }
      />
      {filtering && (
        <BottomSheet
          title="Filters"
          onClose={() => setFiltering(false)}
          footer={<Button variant="primary" size="large" label={`Show ${exercisesText(count)}`} onPress={() => setFiltering(false)} />}
        >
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
          <View className="-m-1 flex-row flex-wrap">
            {library.equipment.map((option) => (
              <View key={option} className="w-1/3 p-1">
                <FilterTile
                  kind="Equipment"
                  option={option}
                  photo={EQUIPMENT_PHOTOS[option]}
                  selected={option === equipment}
                  onPress={() => toggleEquipment(option)}
                />
              </View>
            ))}
          </View>
        </BottomSheet>
      )}
    </Screen>
  );
}
