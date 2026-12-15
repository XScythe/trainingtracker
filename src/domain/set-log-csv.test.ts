import { describe, expect, it } from "vitest";
import { measured, type Measure } from "./set-prescription";
import { setLogsCsv, type CsvSession } from "./set-log-csv";
import { SET_TYPES } from "./set-log";
import type { LoadType } from "./exercise-enrichment";
import { kg } from "./units";

/** A local time, so the dates read the same in every time zone. */
const at = (day: number, hour: number, minute: number) => new Date(2026, 2, day, hour, minute).getTime();

type Logged = CsvSession["exercises"][number]["setLogs"][number];

/** What a test says differently of a fixture, its amount a plain number of the measure it names. */
type Overrides<T> = Partial<Omit<T, "measure" | "amount">> & { measure?: Measure; amount?: number };

const set = ({ measure = "reps", amount = 8, ...changes }: Overrides<Logged>): Logged => ({
  setType: "working",
  loadKg: null,
  rir: null,
  side: null,
  recordedAt: at(2, 18, 10),
  ...measured(measure, { amount }),
  ...changes,
});

/** The Session with every Set Log recorded a few minutes after it started, so on the same day. */
const performed = (session: CsvSession): CsvSession => ({
  ...session,
  exercises: session.exercises.map((exercise) => ({
    ...exercise,
    setLogs: exercise.setLogs.map((log) => ({ ...log, recordedAt: session.startedAt + 5 * 60_000 })),
  })),
});

const upper: CsvSession = {
  title: "Upper A",
  workoutTemplateId: "template-1",
  startedAt: at(2, 18, 5),
  exercises: [
    {
      exerciseId: "split-squat",
      exerciseName: "Split Squat",
      loadType: "external",
      setLogs: [set({ side: "left", loadKg: kg(22.5), rir: 2 }), set({ side: "right", loadKg: kg(21.25), amount: 7, rir: 0 })],
    },
    {
      exerciseId: "dip",
      exerciseName: "Dip",
      loadType: "bodyweight",
      setLogs: [set({ setType: "warm-up", amount: 5 }), set({ loadKg: kg(10), amount: 6 })],
    },
    {
      exerciseId: "plank",
      exerciseName: "Plank",
      loadType: "time",
      setLogs: [set({ measure: "seconds", amount: 45 }), set({ setType: "failure", measure: "seconds", amount: 30, loadKg: kg(10) })],
    },
  ],
};

const HEADER =
  "Date,Session start,Session,Workout Template,Exercise,Set,Set Type,Load Type,Side,Load (kg),Added load (kg),Assistance (kg),Reps,Seconds,Distance (km),RIR,Note";

const lines = (csv: string) => csv.split("\r\n");

describe("setLogsCsv", () => {
  it("writes unilateral, bodyweight and time-held Set Logs, one row each", () => {
    expect(lines(setLogsCsv([upper], "kg"))).toEqual([
      HEADER,
      "2026-03-02,2026-03-02 18:05,Upper A,Upper A,Split Squat,1,working,external,left,22.5,,,8,,,2,",
      "2026-03-02,2026-03-02 18:05,Upper A,Upper A,Split Squat,2,working,external,right,21.25,,,7,,,0,",
      "2026-03-02,2026-03-02 18:05,Upper A,Upper A,Dip,1,warm-up,bodyweight,,,,,5,,,,",
      "2026-03-02,2026-03-02 18:05,Upper A,Upper A,Dip,2,working,bodyweight,,,10,,6,,,,",
      "2026-03-02,2026-03-02 18:05,Upper A,Upper A,Plank,1,working,time,,,,,,45,,,",
      "2026-03-02,2026-03-02 18:05,Upper A,Upper A,Plank,2,failure,time,,10,,,,30,,,",
      "",
    ]);
  });

  it("writes loads and distances in pounds and miles for a user of lb, with assistance apart from load", () => {
    const freestyle: CsvSession = {
      title: "Freestyle",
      workoutTemplateId: null,
      startedAt: at(3, 7, 0),
      exercises: [
        // 45.359237 kg is 100 lb.
        { exerciseId: "bench", exerciseName: "Bench", loadType: "external", setLogs: [set({ loadKg: kg(45.359237) })] },
        // 11.33980925 kg is 25 lb.
        { exerciseId: "pull-up", exerciseName: "Pull-up", loadType: "assisted", setLogs: [set({ loadKg: kg(11.33980925) })] },
        // 1.609344 km is a mile.
        { exerciseId: "sled", exerciseName: "Sled", loadType: "distance", setLogs: [set({ measure: "km", amount: 1.609344 })] },
      ],
    };
    expect(lines(setLogsCsv([performed(freestyle)], "lb"))).toEqual([
      "Date,Session start,Session,Workout Template,Exercise,Set,Set Type,Load Type,Side,Load (lb),Added load (lb),Assistance (lb),Reps,Seconds,Distance (mi),RIR,Note",
      "2026-03-03,2026-03-03 07:00,Freestyle,,Bench,1,working,external,,100,,,8,,,,",
      "2026-03-03,2026-03-03 07:00,Freestyle,,Pull-up,1,working,assisted,,,,25,8,,,,",
      "2026-03-03,2026-03-03 07:00,Freestyle,,Sled,1,working,distance,,,,,,,1,,",
      "",
    ]);
  });

  it("writes Sessions oldest first, whatever order they come in", () => {
    const earlier = performed({ ...upper, startedAt: at(1, 9, 30) });
    const dates = lines(setLogsCsv([upper, earlier], "kg"))
      .slice(1, -1)
      .map((line) => line.slice(0, 10));
    expect(dates).toEqual([...Array(6).fill("2026-03-01"), ...Array(6).fill("2026-03-02")]);
  });

  it("writes an entry as it was logged, even when the Exercise now has another Load Type", () => {
    const history: CsvSession[] = [
      {
        title: "Freestyle",
        workoutTemplateId: null,
        startedAt: at(1, 9, 0),
        exercises: [{ exerciseId: "hang", exerciseName: "Hang", loadType: "bodyweight", setLogs: [set({ loadKg: kg(5), amount: 9 })] }],
      },
      {
        title: "Freestyle",
        workoutTemplateId: null,
        startedAt: at(8, 9, 0),
        exercises: [{ exerciseId: "hang", exerciseName: "Hang", loadType: "time", setLogs: [set({ measure: "seconds", amount: 40 })] }],
      },
    ];
    expect(lines(setLogsCsv(history.map(performed), "kg")).slice(1, -1)).toEqual([
      "2026-03-01,2026-03-01 09:00,Freestyle,,Hang,1,working,bodyweight,,,5,,9,,,,",
      "2026-03-08,2026-03-08 09:00,Freestyle,,Hang,1,working,time,,,,,,40,,,",
    ]);
  });

  it("quotes names holding commas, quotes or line breaks, and names an Exercise that is gone by its id", () => {
    const odd: CsvSession = {
      title: 'Push, "heavy"',
      workoutTemplateId: "template-2",
      startedAt: at(4, 12, 0),
      exercises: [
        { exerciseId: "gone-1", exerciseName: null, loadType: "external", setLogs: [set({ loadKg: kg(0) })] },
        { exerciseId: "x", exerciseName: "Two\nlines", loadType: "external", setLogs: [set({ loadKg: kg(0) })] },
      ],
    };
    expect(setLogsCsv([performed(odd)], "kg")).toBe(
      [
        HEADER,
        '2026-03-04,2026-03-04 12:00,"Push, ""heavy""","Push, ""heavy""",gone-1,1,working,external,,0,,,8,,,,',
        '2026-03-04,2026-03-04 12:00,"Push, ""heavy""","Push, ""heavy""","Two\nlines",1,working,external,,0,,,8,,,,',
        "",
      ].join("\r\n"),
    );
  });

  it("writes a Set Log's note in the last column, quoted where it needs it", () => {
    const noted: CsvSession = {
      title: "Freestyle",
      workoutTemplateId: null,
      startedAt: at(4, 12, 0),
      exercises: [
        { exerciseId: "bench", exerciseName: "Bench", loadType: "external", setLogs: [set({ loadKg: kg(60), note: 'slow, "ok"' })] },
      ],
    };
    expect(lines(setLogsCsv([performed(noted)], "kg"))[1]).toBe(
      '2026-03-04,2026-03-04 12:00,Freestyle,,Bench,1,working,external,,60,,,8,,,,"slow, ""ok"""',
    );
  });

  /** The first two columns of each row: the Set Log's date and its Session's start. */
  const dates = (startedAt: number, recorded: number[], loadType: LoadType, unit: "kg" | "lb", setType: Logged["setType"] = "working") =>
    lines(
      setLogsCsv(
        [
          {
            title: "Freestyle",
            workoutTemplateId: null,
            startedAt,
            exercises: [
              { exerciseId: "x", exerciseName: "X", loadType, setLogs: recorded.map((recordedAt) => set({ recordedAt, setType })) },
            ],
          },
        ],
        unit,
      ),
    )
      .slice(1, -1)
      .map((line) => line.split(",").slice(0, 2));

  const loadTypes: LoadType[] = ["external", "bodyweight", "assisted", "time", "distance"];
  it.each(loadTypes.flatMap((loadType) => (["kg", "lb"] as const).map((unit) => [loadType, unit] as const)))(
    "dates each %s Set Log in %s by when it was recorded, with the Session's start beside it",
    (loadType, unit) => {
      expect(dates(at(2, 23, 30), [at(2, 23, 55), at(3, 0, 5)], loadType, unit)).toEqual([
        ["2026-03-02", "2026-03-02 23:30"],
        ["2026-03-03", "2026-03-02 23:30"],
      ]);
    },
  );

  it.each(SET_TYPES)("dates a %s set by when it was recorded", (setType) => {
    expect(dates(at(2, 23, 30), [at(3, 0, 5)], "external", "kg", setType)).toEqual([["2026-03-03", "2026-03-02 23:30"]]);
  });

  it.each([
    ["on the stroke of midnight", at(2, 23, 59), at(3, 0, 0), "2026-03-03", "2026-03-02 23:59"],
    ["in the next month", at(31, 23, 50), new Date(2026, 3, 1, 0, 10).getTime(), "2026-04-01", "2026-03-31 23:50"],
    ["in the next year", new Date(2025, 11, 31, 23, 50).getTime(), new Date(2026, 0, 1, 0, 10).getTime(), "2026-01-01", "2025-12-31 23:50"],
    ["days later, in a Session left unfinished", at(2, 18, 0), at(9, 7, 30), "2026-03-09", "2026-03-02 18:00"],
    ["after the phone's clock went back", at(2, 0, 5), at(1, 23, 55), "2026-03-01", "2026-03-02 00:05"],
  ])("dates a set recorded %s by when it was recorded", (_when, startedAt, recordedAt, date, start) => {
    expect(dates(startedAt, [recordedAt], "external", "kg")).toEqual([[date, start]]);
  });

  it("is only the header without any Set Log", () => {
    expect(setLogsCsv([{ ...upper, exercises: [] }], "kg")).toBe(`${HEADER}\r\n`);
  });
});
