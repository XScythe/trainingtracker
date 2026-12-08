export interface LibraryExercise {
  id: string;
  name: string;
  equipment: string | null;
  primaryMuscles: string[];
  secondaryMuscles: string[];
  instructions: string[];
}

export interface LibraryFilter {
  search?: string | undefined;
  muscle?: string | undefined;
  equipment?: string | undefined;
}

export function filterExercises<T extends LibraryExercise>(exercises: readonly T[], filter: LibraryFilter): T[] {
  const needle = filter.search?.trim().toLowerCase();
  return exercises.filter(
    (e) =>
      (!needle || e.name.toLowerCase().includes(needle)) &&
      (!filter.muscle || e.primaryMuscles.includes(filter.muscle) || e.secondaryMuscles.includes(filter.muscle)) &&
      (!filter.equipment || e.equipment === filter.equipment),
  );
}

export function libraryFilterOptions(exercises: readonly LibraryExercise[]) {
  const muscles = new Set<string>();
  const equipment = new Set<string>();
  for (const e of exercises) {
    for (const m of [...e.primaryMuscles, ...e.secondaryMuscles]) muscles.add(m);
    if (e.equipment) equipment.add(e.equipment);
  }
  return { muscles: [...muscles].sort(), equipment: [...equipment].sort() };
}
