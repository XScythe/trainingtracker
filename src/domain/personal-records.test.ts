import { describe, expect, it } from "vitest";
import type { LoadType } from "./exercise-enrichment";
import {
  estimatedOneRepMaxSeries,
  personalRecords,
  personalRecordsSet,
  type ExercisePerformance,
  type PersonalRecords,
} from "./personal-records";
import type { ReportSetLog } from "./session-report";
import type { SetType } from "./set-log";
import type { Measure } from "./set-prescription";

const DAY = 86_400_000;

type Logged = [loadKg: number | null, amount: number, setType?: SetType];

const MEASURE: Record<LoadType, Measure> = { external: "reps", bodyweight: "reps", assisted: "reps", time: "seconds", distance: "km" };

const logs = (loadType: LoadType, sets: Logged[]): ReportSetLog[] =>
  sets.map(([loadKg, amount, setType = "working"]) => ({ setType, measure: MEASURE[loadType], amount, loadKg }));

/** Session `n` ("s1", "s2", …) on day `n`, with these sets of the Exercise. */
const session = (n: number, sets: Logged[], loadType: LoadType = "external", bodyWeightKg: number | null = null): ExercisePerformance => ({
  sessionId: `s${n}`,
  startedAt: n * DAY,
  bodyWeightKg,
  loadType,
  setLogs: logs(loadType, sets),
});

const NONE: PersonalRecords = {
  loadKg: null,
  repsAtLoad: [],
  estimatedOneRepMaxKg: null,
  sessionVolumeKg: null,
  holdSeconds: null,
  distanceKm: null,
};

const kinds = (history: ExercisePerformance[], sessionId: string, loadType: LoadType = "external") =>
  personalRecordsSet(history, sessionId, loadType).map((r) => r.kind);

describe("Personal Records of an external-weight Exercise", () => {
  const history = [
    session(1, [
      [60, 8],
      [70, 5],
    ]),
    session(2, [
      [60, 10],
      [65, 5],
    ]),
  ];

  it("are the heaviest load, the most reps at each load, the highest Estimated 1RM and the most volume in one Session", () => {
    expect(personalRecords(history, "external")).toEqual({
      ...NONE,
      loadKg: 70,
      repsAtLoad: [
        { loadKg: 70, reps: 5 },
        { loadKg: 65, reps: 5 },
        { loadKg: 60, reps: 10 },
      ],
      estimatedOneRepMaxKg: 70 * (1 + 5 / 30),
      sessionVolumeKg: 925,
    });
  });

  it("are all unknown without history", () => {
    expect(personalRecords([], "external")).toEqual(NONE);
  });

  it("never count a warm-up set", () => {
    const withWarmUp = [session(1, [[60, 8]]), session(2, [[100, 20, "warm-up"]])];
    expect(personalRecords(withWarmUp, "external")).toEqual(personalRecords(withWarmUp.slice(0, 1), "external"));
    expect(personalRecordsSet(withWarmUp, "s2", "external")).toEqual([]);
  });

  it("add up both of an Exercise's rows in one Session into that Session's volume", () => {
    const twice = [session(1, [[60, 8]]), session(1, [[60, 7]])];
    expect(personalRecords(twice, "external").sessionVolumeKg).toBe(900);
  });

  it("give no Estimated 1RM from sets above 12 reps", () => {
    expect(personalRecords([session(1, [[40, 15]])], "external").estimatedOneRepMaxKg).toBeNull();
  });
});

describe("the Personal Records a Session set", () => {
  it("are what it did better than every Session before it, each with what it beat", () => {
    const history = [session(1, [[60, 8]]), session(2, [[62.5, 8]])];
    expect(personalRecordsSet(history, "s2", "external")).toEqual([
      { kind: "load", loadKg: 62.5, previousKg: 60 },
      { kind: "estimated-1rm", kg: 62.5 * (1 + 8 / 30), previousKg: 76 },
      { kind: "volume", kg: 500, previousKg: 480 },
    ]);
  });

  it("include more reps at a load done before", () => {
    const history = [
      session(1, [
        [70, 5],
        [60, 8],
      ]),
      session(2, [[60, 9]]),
    ];
    expect(personalRecordsSet(history, "s2", "external")).toEqual([{ kind: "reps", loadKg: 60, reps: 9, previousReps: 8 }]);
  });

  it("call no reps at a load never done before a record", () => {
    expect(
      kinds(
        [
          session(1, [
            [60, 8],
            [60, 8],
          ]),
          session(2, [[50, 8]]),
        ],
        "s2",
      ),
    ).toEqual([]);
  });

  it("are not set by a tie", () => {
    const history = [session(1, [[60, 8]]), session(2, [[60, 8]])];
    expect(personalRecordsSet(history, "s2", "external")).toEqual([]);
  });

  it("take the same weight entered in lb and filled from a kg increment for a tie", () => {
    // 135 lb typed is 61.2349… kg; the 61.25 kg a Gym Profile loads also reads 135 lb.
    const history = [session(1, [[135 / 2.2046226218, 8]]), session(2, [[61.25, 8]])];
    expect(personalRecordsSet(history, "s2", "external")).toEqual([]);
    expect(personalRecords(history, "external").repsAtLoad).toHaveLength(1);
  });

  it("are none for the Exercise's first Session, which has nothing to beat", () => {
    expect(personalRecordsSet([session(1, [[60, 8]])], "s1", "external")).toEqual([]);
  });

  it("are judged against the Sessions before it only, so a later Session never takes them back", () => {
    const history = [session(1, [[60, 8]]), session(2, [[70, 8]]), session(3, [[80, 8]])];
    expect(kinds(history, "s2")).toEqual(["load", "estimated-1rm", "volume"]);
  });

  it("are none for a Session without the Exercise", () => {
    expect(personalRecordsSet([session(1, [[60, 8]])], "s9", "external")).toEqual([]);
  });
});

describe("editing or deleting a Set Log", () => {
  const first = session(1, [[60, 8]]);
  const typo = session(2, [
    [600, 8],
    [60, 8],
  ]);
  const third = session(3, [[65, 8]]);

  it("recomputes the records after an edit", () => {
    expect(personalRecords([first, typo, third], "external").loadKg).toBe(600);
    expect(kinds([first, typo, third], "s3")).toEqual([]);
    const edited = session(2, [
      [60, 8],
      [60, 8],
    ]);
    expect(personalRecords([first, edited, third], "external").loadKg).toBe(65);
    expect(kinds([first, edited, third], "s3")).toContain("load");
  });

  it("recomputes the records after a delete", () => {
    const deleted = session(2, [[60, 8]]);
    expect(personalRecords([first, deleted, third], "external")).toMatchObject({ loadKg: 65, sessionVolumeKg: 520 });
    expect(kinds([first, deleted, third], "s3")).toEqual(["load", "estimated-1rm", "volume"]);
  });
});

describe("Personal Records of a bodyweight Exercise", () => {
  const history = [session(1, [[null, 10]], "bodyweight", 80), session(2, [[10, 6]], "bodyweight", 80)];

  it("count the added load, and the body weight in the Estimated 1RM and volume", () => {
    expect(personalRecords(history, "bodyweight")).toEqual({
      ...NONE,
      loadKg: 10,
      repsAtLoad: [
        { loadKg: 10, reps: 6 },
        { loadKg: 0, reps: 10 },
      ],
      estimatedOneRepMaxKg: 90 * (1 + 6 / 30),
      sessionVolumeKg: 800,
    });
    expect(kinds(history, "s2", "bodyweight")).toEqual(["load", "estimated-1rm"]);
  });

  it("have no Estimated 1RM or volume while the body weight is unknown, only the added load and reps", () => {
    const unknown = [session(1, [[5, 8]], "bodyweight"), session(2, [[10, 8]], "bodyweight")];
    expect(personalRecords(unknown, "bodyweight")).toMatchObject({ loadKg: 10, estimatedOneRepMaxKg: null, sessionVolumeKg: null });
    expect(kinds(unknown, "s2", "bodyweight")).toEqual(["load"]);
  });

  it("set no Estimated 1RM or volume record the first time the body weight is known", () => {
    const history2 = [session(1, [[null, 8]], "bodyweight"), session(2, [[null, 8]], "bodyweight", 80)];
    expect(personalRecordsSet(history2, "s2", "bodyweight")).toEqual([]);
  });

  it("count each Session at the body weight it was performed at", () => {
    const heavier = [session(1, [[null, 8]], "bodyweight", 80), session(2, [[null, 8]], "bodyweight", 82)];
    expect(kinds(heavier, "s2", "bodyweight")).toEqual(["estimated-1rm", "volume"]);
  });
});

describe("Personal Records of an assisted Exercise", () => {
  const history = [session(1, [[30, 8]], "assisted", 80), session(2, [[20, 8]], "assisted", 80)];

  it("count less assistance as more", () => {
    expect(personalRecords(history, "assisted")).toEqual({
      ...NONE,
      loadKg: 20,
      repsAtLoad: [
        { loadKg: 20, reps: 8 },
        { loadKg: 30, reps: 8 },
      ],
      estimatedOneRepMaxKg: 60 * (1 + 8 / 30),
      sessionVolumeKg: 480,
    });
    expect(personalRecordsSet(history, "s2", "assisted")[0]).toEqual({ kind: "load", loadKg: 20, previousKg: 30 });
  });

  it("set none by taking more assistance", () => {
    expect(kinds([session(1, [[20, 8]], "assisted", 80), session(2, [[30, 8]], "assisted", 80)], "s2", "assisted")).toEqual([]);
  });
});

describe("Personal Records of a time-held Exercise", () => {
  const history = [
    session(1, [[null, 45]], "time"),
    session(
      2,
      [
        [20, 40],
        [null, 60],
        [null, 90, "warm-up"],
      ],
      "time",
    ),
  ];

  it("are the longest hold, with no load, Estimated 1RM or volume", () => {
    expect(personalRecords(history, "time")).toEqual({ ...NONE, holdSeconds: 60 });
    expect(personalRecordsSet(history, "s2", "time")).toEqual([{ kind: "hold", seconds: 60, previousSeconds: 45 }]);
    expect(estimatedOneRepMaxSeries(history, "time")).toEqual([]);
  });
});

describe("Personal Records of a distance Exercise", () => {
  const history = [
    session(1, [[null, 0.3]], "distance"),
    session(2, [[null, 0.1 + 0.2]], "distance"),
    session(3, [[null, 0.4]], "distance"),
  ];

  it("are the longest distance in one set, with no Estimated 1RM", () => {
    expect(personalRecords(history, "distance")).toEqual({ ...NONE, distanceKm: 0.4 });
    expect(personalRecordsSet(history, "s2", "distance")).toEqual([]);
    expect(personalRecordsSet(history, "s3", "distance")).toEqual([{ kind: "distance", km: 0.4, previousKm: expect.closeTo(0.3, 10) }]);
    expect(estimatedOneRepMaxSeries(history, "distance")).toEqual([]);
  });
});

describe("history logged before the Exercise's Load Type changed", () => {
  const history = [session(1, [[100, 5]], "external"), session(2, [[null, 45]], "time"), session(3, [[10, 8]], "bodyweight", 80)];

  it("is never mixed into the records or the series of the new kind", () => {
    expect(personalRecords(history, "bodyweight")).toMatchObject({ loadKg: 10, repsAtLoad: [{ loadKg: 10, reps: 8 }] });
    expect(estimatedOneRepMaxSeries(history, "bodyweight").map((p) => p.sessionId)).toEqual(["s3"]);
    expect(personalRecordsSet(history, "s3", "bodyweight")).toEqual([]);
  });

  it("still sets its own kind's records against its own kind", () => {
    const old = [...history, session(4, [[105, 5]], "external")];
    expect(kinds(old, "s4", "external")).toEqual(["load", "estimated-1rm", "volume"]);
  });
});

describe("the Estimated 1RM over time", () => {
  it("has one point for each Session with an estimate, the highest of its Hard Sets, oldest first", () => {
    const history = [
      session(1, [
        [60, 8],
        [65, 3],
        [100, 5, "warm-up"],
      ]),
      session(2, [[40, 20]]),
      session(3, [[70, 3]]),
    ];
    expect(estimatedOneRepMaxSeries(history, "external")).toEqual([
      { sessionId: "s1", startedAt: DAY, kg: 76 },
      { sessionId: "s3", startedAt: 3 * DAY, kg: 77 },
    ]);
  });
});
