import { describe, expect, it } from "vitest";
import bundled from "../../assets/free-exercise-db/exercises.json";
import { suggestExercises, type SuggestibleExercise } from "./exercise-suggestions";

const exercise = (name: string, equipment: string | null = null, more: Partial<SuggestibleExercise> = {}): SuggestibleExercise => ({
  id: name,
  name,
  equipment,
  custom: false,
  excluded: false,
  ...more,
});

const library = bundled.map(({ id, name, equipment }) => exercise(name, equipment, { id }));

const suggestionsFor = (name: string, exercises: readonly SuggestibleExercise[]) => suggestExercises([name], exercises).get(name)!;

const ranked = (name: string, exercises: readonly SuggestibleExercise[]) => suggestionsFor(name, exercises).map((s) => s.exercise.name);

const confidenceOf = (name: string, candidate: SuggestibleExercise) => suggestionsFor(name, [candidate])[0]?.confidence ?? 0;

describe("suggesting Exercises for an Import Source's name", () => {
  it("is certain only of the same name, whatever its case", () => {
    expect(confidenceOf("hammer curls", exercise("Hammer Curls", "dumbbell"))).toBe(1);
    expect(confidenceOf("Curls Hammer", exercise("Hammer Curls", "dumbbell"))).toBe(0.99);
  });

  it("ranks the same words in another order first", () => {
    const exercises = [exercise("Incline Bench Press"), exercise("Bench Press"), exercise("Incline Press")];
    expect(ranked("Press Incline Bench", exercises)[0]).toBe("Incline Bench Press");
  });

  it("reads a plural as its singular", () => {
    expect(confidenceOf("Fly", exercise("Flyes"))).toBeGreaterThan(0.9);
    expect(confidenceOf("Leg Extension", exercise("Leg Extensions"))).toBeGreaterThan(0.9);
    expect(confidenceOf("Bench Presses", exercise("Bench Press"))).toBeGreaterThan(0.9);
  });

  it("prefers the Equipment the name says, and doubts another one", () => {
    const exercises = [exercise("Barbell Squat", "barbell"), exercise("Dumbbell Squat", "dumbbell"), exercise("Smith Machine Squat")];
    expect(ranked("Squat (Dumbbell)", exercises)[0]).toBe("Dumbbell Squat");
    expect(confidenceOf("Squat (Dumbbell)", exercise("Barbell Squat", "barbell"))).toBeLessThan(0.7);
    // The Equipment an Exercise lists counts, though its name does not say it.
    expect(confidenceOf("Dumbbell Hammer Curls", exercise("Hammer Curls", "dumbbell"))).toBeGreaterThan(0.9);
  });

  it("reads abbreviations", () => {
    const exercises = [exercise("Romanian Deadlift", "barbell"), exercise("Dumbbell Bench Press", "dumbbell")];
    expect(ranked("RDL", exercises)[0]).toBe("Romanian Deadlift");
    expect(ranked("DB Bench", exercises)[0]).toBe("Dumbbell Bench Press");
  });

  it("forgives one wrong letter in a long word, and not two", () => {
    expect(confidenceOf("Romainian Deadlift", exercise("Romanian Deadlift"))).toBeGreaterThan(0.9);
    expect(confidenceOf("Decline Press", exercise("Incline Press"))).toBeLessThan(0.6);
  });

  it("never suggests an Excluded Exercise", () => {
    const exercises = [exercise("Hammer Curls", "dumbbell", { excluded: true }), exercise("Cable Hammer Curls", "cable")];
    expect(ranked("Hammer Curl", exercises)).toEqual(["Cable Hammer Curls"]);
  });

  it("puts a Custom Exercise before a bundled one it ties with", () => {
    const exercises = [exercise("Sled Push", null, { id: "a" }), exercise("Sled Push", null, { id: "b", custom: true })];
    expect(suggestionsFor("Sled Pushes", exercises).map((s) => s.exercise.id)).toEqual(["b", "a"]);
  });

  it("offers at most three, best first, and none that shares too little", () => {
    const suggestions = suggestionsFor("Curl", library);
    expect(suggestions).toHaveLength(3);
    expect(suggestions.map((s) => s.confidence)).toEqual(suggestions.map((s) => s.confidence).sort((a, b) => b - a));
    expect(suggestionsFor("Imaginary Sled Contraption", library)).toEqual([]);
    expect(suggestionsFor("  ", library)).toEqual([]);
  });
});

/** Names as an Import Source may write them, and the bundled Exercise each must rank first, hand-checked in the library. */
const NAMES: [rule: string, name: string, first: string][] = [
  ["word order", "Curl Hammer", "Hammer Curls"],
  ["word order", "Bench Press Barbell Incline", "Barbell Incline Bench Press - Medium Grip"],
  ["word order", "Deadlift Romanian", "Romanian Deadlift"],
  ["word order", "Press Leg", "Leg Press"],
  ["word order", "Lateral Raise Side", "Side Lateral Raise"],
  ["plural", "Leg Extension", "Leg Extensions"],
  ["plural", "Hammer Curl", "Hammer Curls"],
  ["plural", "Dumbbell Fly", "Dumbbell Flyes"],
  ["plural", "Standing Calf Raise", "Standing Calf Raises"],
  ["plural", "Lying Leg Curl", "Lying Leg Curls"],
  ["plural", "Crunch", "Crunches"],
  ["plural", "Face Pulls", "Face Pull"],
  ["equipment word", "Bench Press (Barbell)", "Barbell Bench Press - Medium Grip"],
  ["equipment word", "Bench Press (Dumbbell)", "Dumbbell Bench Press"],
  ["equipment word", "Shrug (Dumbbell)", "Dumbbell Shrug"],
  ["equipment word", "Squat (Barbell)", "Barbell Squat"],
  ["equipment word", "Squat (Smith Machine)", "Smith Machine Squat"],
  ["equipment word", "Bicep Curl (Machine)", "Machine Bicep Curl"],
  ["equipment word", "Shoulder Press (Cable)", "Cable Shoulder Press"],
  ["equipment word", "Hammer Curl (Cable)", "Cable Hammer Curls - Rope Attachment"],
  ["equipment word", "Deadlift (Barbell)", "Barbell Deadlift"],
  ["equipment word", "Lever Seated Leg Curl", "Seated Leg Curl"],
  ["abbreviation", "DB Bench Press", "Dumbbell Bench Press"],
  ["abbreviation", "BB Curl", "Barbell Curl"],
  ["abbreviation", "KB Goblet Squat", "Goblet Squat"],
  ["abbreviation", "RDL", "Romanian Deadlift"],
  ["abbreviation", "OHP", "Standing Military Press"],
  ["abbreviation", "DB Incline Curl", "Incline Dumbbell Curl"],
  ["abbreviation", "Inc DB Press", "Incline Dumbbell Press"],
  ["abbreviation", "Leg Ext", "Leg Extensions"],
  ["abbreviation", "CG Bench Press", "Close-Grip Barbell Bench Press"],
  ["compound spelling", "Pull Up", "Pullups"],
  ["compound spelling", "Pull-Ups", "Pullups"],
  ["compound spelling", "Push Up", "Pushups"],
  ["compound spelling", "Chin Ups", "Chin-Up"],
  ["compound spelling", "Triceps Push Down", "Triceps Pushdown"],
  ["compound spelling", "Situp", "Sit-Up"],
  ["compound spelling", "Skull Crusher (EZ Bar)", "EZ-Bar Skullcrusher"],
  ["standard grip", "Barbell Bench Press", "Barbell Bench Press - Medium Grip"],
  ["standard grip", "Incline Barbell Bench Press", "Barbell Incline Bench Press - Medium Grip"],
  ["misspelling", "Romainian Deadlift", "Romanian Deadlift"],
  ["misspelling", "Dumbell Bench Press", "Dumbbell Bench Press"],
];

describe("the bundled library's suggestions", () => {
  it.each(NAMES)("%s: %s is first %s", (_rule, name, first) => {
    expect(ranked(name, library)[0]).toBe(first);
  });
});
