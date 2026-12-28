import { describe, expect, it } from "vitest";
import { programMarkdown, type ProgramToWrite, type WrittenSession } from "./program-markdown";
import { measured } from "./set-prescription";
import type { SetLogInput } from "./set-log";
import { kg, km } from "./units";

/** A local time, so the dates read the same in every time zone. */
const at = (day: number, hour = 18, minute = 0) => new Date(2026, 2, day, hour, minute).getTime();
const NOW = at(20);

const slot = {
  rir: 2,
  restSeconds: 120,
  loadKg: null,
  supersetId: null,
  unilateral: false,
  sets: 3,
  ...measured("reps", { min: 8, max: 12 }),
};
const program: ProgramToWrite = {
  name: "Upper Lower",
  goalProfile: "Hypertrophy",
  trainingExperience: "beginner",
  trainingDays: { weekdays: [0, 3], time: 18 * 60 },
  equipment: ["barbell", "dumbbell"],
  unit: "kg",
  workoutTemplates: [
    {
      name: "Upper A",
      seconds: 46 * 60,
      slots: [
        { ...slot, id: "1", exerciseId: "bench", exerciseName: "Bench Press", primaryMuscles: ["chest"] },
        {
          ...slot,
          id: "2",
          exerciseId: "row",
          exerciseName: "Row",
          primaryMuscles: ["lats", "middle back"],
          supersetId: "s",
          rir: null,
          unilateral: true,
        },
        {
          ...slot,
          ...measured("seconds", { min: 30, max: 30 }),
          id: "3",
          exerciseId: "plank",
          exerciseName: null,
          primaryMuscles: [],
          supersetId: "s",
          loadKg: kg(5),
        },
      ],
    },
    { name: "Lower | A", seconds: 0, slots: [] },
  ],
  hardSets: { range: { min: 10, max: 20 }, muscles: [{ muscle: "chest", sets: 3 }] },
  sessions: null,
  weighIns: null,
};

const log = (changes: Partial<SetLogInput> & { note?: string } = {}) =>
  ({ setType: "working", loadKg: kg(60), rir: null, side: null, measure: "reps", amount: 8, ...changes }) as SetLogInput & {
    note?: string;
  };
const session: WrittenSession = {
  title: "Upper A",
  startedAt: at(2),
  endedAt: at(2, 18, 52),
  effort: 5,
  exercises: [
    {
      exerciseId: "bench",
      exerciseName: "Bench Press",
      loadType: "external",
      status: "active",
      setLogs: [log({ setType: "warm-up", loadKg: kg(40) }), log({ rir: 2 }), log({ amount: 7, note: "left\nshoulder" })],
    },
    {
      exerciseId: "dip",
      exerciseName: "Dip",
      loadType: "bodyweight",
      status: "active",
      setLogs: [log({ loadKg: null }), log({ loadKg: kg(0) }), log({ loadKg: kg(10) })],
    },
    { exerciseId: "pull", exerciseName: "Pull-up", loadType: "assisted", status: "active", setLogs: [log({ loadKg: kg(20) })] },
    {
      exerciseId: "plank",
      exerciseName: "Plank",
      loadType: "time",
      status: "active",
      setLogs: [log({ loadKg: null, measure: "seconds", amount: 45, side: "left" })],
    },
    { exerciseId: "row", exerciseName: "Row", loadType: "external", status: "skipped", setLogs: [] },
    { exerciseId: "curl", exerciseName: "Curl", loadType: "external", status: "active", setLogs: [] },
  ],
  cardioLogs: [{ exerciseId: "rowing", exerciseName: "Rowing", durationSeconds: 1500, distanceKm: km(4.2), intensity: "moderate" }],
};
const written = (changes: Partial<ProgramToWrite> = {}) => programMarkdown({ ...program, ...changes }, NOW);

describe("programMarkdown", () => {
  it("writes what the Program is for and each Workout Template as a table", () => {
    const text = written();
    expect(text).toContain("# Program: Upper Lower\n\nThis is the strength training Program I follow, written out on 2026-03-20.");
    expect(text).toContain(
      [
        "- Goal: Hypertrophy",
        "- Training experience: beginner",
        "- Training days: Monday, Thursday at 18:00",
        "- Equipment I can use: barbell, dumbbell",
      ].join("\n"),
    );
    expect(text).toContain(
      [
        "### 1. Upper A (about 45m)",
        "",
        "| # | Exercise | Primary muscles | Sets | Per set | Target RIR | Target load | Rest |",
        "| --- | --- | --- | --- | --- | --- | --- | --- |",
        "| 1 | Bench Press | chest | 3 | 8–12 reps | 2 | - | 2m |",
        "| 2a | Row | lats, middle back | 3 | 8–12 reps a side | - | - | 2m |",
        "| 2b | plank | - | 3 | 30 s | 2 | 5 kg | 2m |",
        "",
        "### 2. Lower \\| A",
        "",
        "No Exercises yet.",
      ].join("\n"),
    );
    expect(text).toContain("The app aims for 10–20 sets a muscle for my goal.\n\n| Muscle | Sets |\n| --- | --- |\n| chest | 3 |\n");
    expect(text.endsWith("|\n")).toBe(true);
  });

  it("leaves the Sessions and the Weigh-ins out unless they are given", () => {
    expect(written()).not.toMatch(/What I did|body weight/);
    expect(written({ sessions: [], weighIns: [] })).toContain(
      "## What I did\n\nNothing yet.\n\n## My body weight\n\nNothing recorded yet.\n",
    );
  });

  it("writes every set of its Sessions, the oldest first", () => {
    const text = written({ sessions: [{ ...session, startedAt: at(9), endedAt: null, effort: null }, session] });
    expect(text.indexOf("### 2026-03-02")).toBeLessThan(text.indexOf("### 2026-03-09: Upper A\n"));
    expect(text).toContain(
      [
        "### 2026-03-02: Upper A (52m, felt hard)",
        "",
        '- Bench Press: 40 × 8 (warm-up); 60 × 8 (RIR 2); 60 × 7 ("left shoulder")',
        "- Dip: body weight × 8; body weight × 8; body weight + 10 × 8",
        "- Pull-up: body weight - 20 × 8",
        "- Plank: 45 s (left)",
        "- Row: skipped",
        "- Rowing: 25 min, 4.2 km, moderate",
      ].join("\n"),
    );
    expect(text).not.toContain("Curl");
  });

  it("writes loads, distances and Weigh-ins in the user's unit", () => {
    const text = written({
      unit: "lb",
      sessions: [session],
      weighIns: [
        { recordedAt: at(9), weightKg: kg(80) },
        { recordedAt: at(2), weightKg: kg(81) },
      ],
    });
    expect(text).toContain("in lb.");
    expect(text).toContain("132.3 × 8 (RIR 2)");
    expect(text).toContain("2.61 mi");
    expect(text).toContain("| 2026-03-02 | 178.6 lb |\n| 2026-03-09 | 176.4 lb |\n");
  });

  it("says what is missing of a Program that has only just begun", () => {
    const text = written({ workoutTemplates: [], trainingDays: null, trainingExperience: null, equipment: [], hardSets: null });
    expect(text).toContain("## Workout Templates\n\nNone yet.\n");
    expect(text).toContain("- Training days: not fixed; the Workout Templates are done in turn\n- Equipment I can use: none\n");
    expect(text).not.toMatch(/Training experience|Sets per muscle|null|undefined/);
  });
});
