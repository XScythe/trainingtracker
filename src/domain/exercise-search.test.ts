import { describe, expect, it } from "vitest";
import library from "../../assets/free-exercise-db/exercises.json";
import type { LibraryExercise } from "./exercise-library";
import { indexExercises, searchExercises } from "./exercise-search";

const index = indexExercises<LibraryExercise>(library);
const found = (search: string, done: string[] = []) => searchExercises(index, search, new Set(done));
const names = (search: string, done?: string[]) => found(search, done).map(({ exercise }) => exercise.name);
/** The name of the first result, what was searched for in brackets. */
const marked = (search: string) => {
  const [first] = found(search);
  let at = 0;
  let shown = "";
  for (const [from, to] of first.parts) {
    shown += `${first.exercise.name.slice(at, from)}[${first.exercise.name.slice(from, to)}]`;
    at = to;
  }
  return shown + first.exercise.name.slice(at);
};

const exercise = (name: string, more: Partial<LibraryExercise> = {}): LibraryExercise => ({
  id: name,
  name,
  equipment: null,
  primaryMuscles: [],
  secondaryMuscles: [],
  instructions: [],
  ...more,
});
const among = (exercises: LibraryExercise[], search: string, done: string[] = []) =>
  searchExercises(indexExercises(exercises), search, new Set(done)).map(({ exercise: { name } }) => name);

describe("searchExercises over the library", () => {
  it.each([
    ["squat", "Barbell Squat"],
    ["bench press", "Barbell Bench Press - Medium Grip"],
    ["press bench", "Barbell Bench Press - Medium Grip"],
    ["row", "Seated Cable Rows"],
    ["deadlift", "Barbell Deadlift"],
    ["lateral raise", "Side Lateral Raise"],
    ["lat pulldown", "Wide-Grip Lat Pulldown"],
    ["treadmill", "Running, Treadmill"],
  ])("puts the common one of %s first", (search, name) => {
    expect(names(search)[0]).toBe(name);
  });

  it.each([
    ["db bench", "Dumbbell Bench Press"],
    ["ohp", "Standing Military Press"],
    ["rdl", "Romanian Deadlift"],
    ["bb row", "Bent Over Barbell Row"],
    ["kb swing", "One-Arm Kettlebell Swings"],
    ["pec deck", "Butterfly"],
    ["ab wheel", "Ab Roller"],
    ["rowing machine", "Rowing, Stationary"],
    ["1 arm db row", "One-Arm Dumbbell Row"],
    ["sldl", "Stiff-Legged Dumbbell Deadlift"],
  ])("knows what %s is short for or also called", (search, name) => {
    expect(names(search)[0]).toBe(name);
  });

  it.each(["pullup", "pullups", "pull up", "pull-up", "pull ups", "PULL UP", " pull  up "])("reads %j as one word", (search) => {
    expect(names(search)[0]).toBe("Pullups");
    expect(names(search)).toContain("Weighted Pull Ups");
  });

  it.each([
    ["push down", "Triceps Pushdown"],
    ["dead lift", "Barbell Deadlift"],
    ["skull crusher", "EZ-Bar Skullcrusher"],
    ["farmers walk", "Farmer's Walk"],
    ["dumbbell lunge", "Dumbbell Lunges"],
    ["face pulls", "Face Pull"],
  ])("reads %s past a space, an apostrophe or a plural", (search, name) => {
    expect(names(search)[0]).toBe(name);
  });

  it.each([
    ["sqaut", "Barbell Squat"],
    ["benhc press", "Barbell Bench Press - Medium Grip"],
    ["deadlft", "Barbell Deadlift"],
    ["dumbel curl", "Dumbbell Bicep Curl"],
    ["shoudler pres", "Standing Military Press"],
  ])("forgives the slip in %s", (search, name) => {
    expect(names(search)[0]).toBe(name);
  });

  it("finds what a bike does under either word, and cardio by what it is", () => {
    const bikes = ["Bicycling", "Bicycling, Stationary", "Recumbent Bike"];
    expect(names("bike")).toEqual(expect.arrayContaining(bikes));
    expect(names("cycling")).toEqual(expect.arrayContaining(bikes.slice(0, 2)));
    expect(names("cardio")).toEqual(expect.arrayContaining([...bikes, "Running, Treadmill", "Rowing, Stationary"]));
  });

  it("finds a word that is only begun, at each letter of it", () => {
    for (const search of ["b", "be", "ben", "benc", "bench", "bench ", "bench p", "bench pr", "bench pre", "bench pres"]) {
      expect(names(search).slice(0, 12)).toContain("Barbell Bench Press - Medium Grip");
    }
  });

  it("finds a muscle by what it is called, its common Exercises first", () => {
    expect(names("abs").slice(0, 3)).toEqual(["Plank", "Crunches", "Cable Crunch"]);
    expect(names("chest").slice(0, 5)).toContain("Barbell Bench Press - Medium Grip");
    expect(names("legs").slice(0, 5)).toContain("Leg Press");
    expect(names("back")[0]).toBe("Pullups");
  });

  it("puts a name typed in full before what is more common", () => {
    expect(names("Barbell Full Squat")[0]).toBe("Barbell Full Squat");
    expect(names("Front Barbell Squat To A Bench")).toEqual(["Front Barbell Squat To A Bench"]);
  });

  it("finds nothing for what no Exercise is called", () => {
    expect(names("zzz")).toEqual([]);
    expect(names("bench zzz")).toEqual([]);
  });

  it("marks what was searched for in the name", () => {
    expect(marked("bench press")).toBe("Barbell [Bench] [Press] - Medium Grip");
    expect(marked("pull up")).toBe("[Pullups]");
    expect(marked("pullu")).toBe("[Pullu]ps");
    expect(marked("sqaut")).toBe("Barbell [Squat]");
    expect(marked("pec deck")).toBe("Butterfly");
    expect(marked("squ")).toBe("Barbell [Squ]at");
  });
});

describe("searchExercises", () => {
  it("finds everything, in its order, without a word to search for", () => {
    const all = [exercise("Curl"), exercise("Bench")];
    expect(among(all, "")).toEqual(["Curl", "Bench"]);
    expect(among(all, " - ")).toEqual(["Curl", "Bench"]);
  });

  it("puts what was done before ahead of what fits as well", () => {
    const all = [exercise("Cable Kickback"), exercise("Cable Twist"), exercise("Cable Woodchop")];
    expect(among(all, "cable")).toEqual(["Cable Kickback", "Cable Twist", "Cable Woodchop"]);
    expect(among(all, "cable", ["Cable Woodchop"])[0]).toBe("Cable Woodchop");
  });

  it("puts the plainer name first of two that fit alike", () => {
    expect(among([exercise("Slow Heavy Shrug"), exercise("Cable Shrug")], "shrug")).toEqual(["Cable Shrug", "Slow Heavy Shrug"]);
  });

  it("forgives a slip only when nothing fits as typed", () => {
    const all = [exercise("Bent Row"), exercise("Bend Test")];
    expect(among(all, "bent")).toEqual(["Bent Row"]);
    expect(among(all, "bemt")).toEqual(["Bent Row"]);
  });

  it("forgives no slip in a short word, which too many are close to", () => {
    expect(among([exercise("Row")], "raw")).toEqual([]);
  });

  it("finds by Equipment, and reads past filler words unless they are all there is", () => {
    const pushup = exercise("Clap Push-Up", { equipment: "body only" });
    expect(among([pushup], "bodyweight push up")).toEqual(["Clap Push-Up"]);
    expect(among([pushup], "push up with the clap")).toEqual(["Clap Push-Up"]);
    expect(among([exercise("To Fro")], "to")).toEqual(["To Fro"]);
  });

  it("reads accents as plain letters", () => {
    expect(among([exercise("Développé")], "developpe")).toEqual(["Développé"]);
  });
});
