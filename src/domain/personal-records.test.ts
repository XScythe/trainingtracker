import { describe, expect, it } from "vitest";
import type { LoadType } from "./exercise-enrichment";
import {
  estimatedOneRepMaxSeries,
  noEstimateReason,
  personalRecords,
  personalRecordsSet,
  recordedKinds,
  type ExercisePerformance,
  type PersonalRecords,
} from "./personal-records";
import type { ReportSetLog } from "./session-report";
import type { SetType } from "./set-log";
import { type Measure, measured } from "./set-prescription";
import { kg, km } from "./units";

const DAY = 86_400_000;

type Logged = [loadKg: number | null, amount: number, setType?: SetType];

const MEASURE: Record<LoadType, Measure> = { external: "reps", bodyweight: "reps", assisted: "reps", time: "seconds", distance: "km" };

const logs = (loadType: LoadType, sets: Logged[]): ReportSetLog[] =>
  sets.map(([loadKg, amount, setType = "working"]) => ({
    setType,
    ...measured(MEASURE[loadType], { amount }),
    loadKg: loadKg === null ? null : kg(loadKg),
  }));

/** Session `n` ("s1", "s2", …) on day `n`, with these sets of the Exercise. */
const session = (n: number, sets: Logged[], loadType: LoadType = "external", bodyWeightKg: number | null = null): ExercisePerformance => ({
  sessionId: `s${n}`,
  startedAt: n * DAY,
  bodyWeightKg: bodyWeightKg === null ? null : kg(bodyWeightKg),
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

const LB = 1 / 2.2046226218;
const REP_LOAD_TYPES = ["external", "bodyweight", "assisted"] as const;
/** The records Session 2 set over Session 1, both at the same known body weight. */
const over = (loadType: LoadType, before: Logged[], now: Logged[], bodyWeightKg: number | null = 80) =>
  kinds([session(1, before, loadType, bodyWeightKg), session(2, now, loadType, bodyWeightKg)], "s2", loadType);
/** `harder` loads are more weight, or for an assisted Exercise less assistance. */
const harder = (loadType: LoadType, loadKg: number, byKg: number) => (loadType === "assisted" ? loadKg - byKg : loadKg + byKg);
const times = (n: number, set: Logged): Logged[] => Array.from({ length: n }, () => set);

describe("ties and gains: heaviest load, Estimated 1RM and Session volume", () => {
  describe.each(REP_LOAD_TYPES)("%s", (loadType) => {
    it.each([2.5, 10, 20, 31.75, 60])("set nothing for the same sets again at %s kg", (kilos) => {
      expect(over(loadType, [[kilos, 8]], [[kilos, 8]])).toEqual([]);
    });

    it.each([2.5, 10, 10.15, 20, 31.75, 60])("take exactly 50 g more than %s kg for a tie, at every rep count", (kilos) => {
      for (let reps = 1; reps <= 13; reps++) {
        expect(over(loadType, [[kilos, reps]], [[harder(loadType, kilos, 0.05), reps]])).toEqual([]);
      }
    });

    it.each([
      ["70 lb then 31.8 kg", 70 * LB, 31.8],
      ["31.8 kg then 70 lb", 31.8, 70 * LB],
      ["135 lb then 61.25 kg", 135 * LB, 61.25],
      ["45 lb then 20.4 kg", 45 * LB, 20.4],
    ])("take %s for a tie, at every rep count", (_name, before, now) => {
      for (let reps = 1; reps <= 13; reps++) {
        expect(over(loadType, [[before, reps]], [[now, reps]])).toEqual([]);
        expect(over(loadType, times(5, [before, reps]), times(5, [now, reps]))).toEqual([]);
      }
    });

    it.each([2.5, 10, 20, 60])("count 51 g more than %s kg as a gain in all three", (kilos) => {
      expect(over(loadType, [[kilos, 8]], [[harder(loadType, kilos, 0.051), 8]])).toEqual(["load", "estimated-1rm", "volume"]);
    });

    it("count one more rep at the same load as more reps, Estimated 1RM and volume, however light the load", () => {
      for (const kilos of [0.5, 1, 2.5, 20]) {
        expect(over(loadType, [[kilos, 8]], [[kilos, 9]], 0.5 + kilos)).toEqual(["reps", "estimated-1rm", "volume"]);
      }
    });

    it("count one more rep at the same load entered in the other unit", () => {
      expect(over(loadType, times(6, [5 * LB, 10]), [...times(5, [2.27, 10]), [2.27, 11]], 20)).toEqual([
        "reps",
        "estimated-1rm",
        "volume",
      ]);
    });
  });

  it.each(["external", "assisted"] as const)("count one rep added to six sets as more volume (%s)", (loadType) => {
    const kilos = loadType === "assisted" ? 77.5 : 2.5;
    expect(over(loadType, times(6, [kilos, 10]), [...times(5, [kilos, 10]), [kilos, 11]])).toContain("volume");
  });

  it("take the same volume moved at another load and in another unit for a tie", () => {
    expect(over("external", [[70 * LB, 12]], [[63.6, 6]])).not.toContain("volume");
    expect(over("external", [[63.6, 6]], [[70 * LB, 12]])).not.toContain("volume");
    expect(over("external", times(3, [70 * LB, 12]), times(3, [63.6, 6]))).not.toContain("volume");
    expect(over("external", [[40, 15]], [[60, 10]])).not.toContain("volume");
  });

  it("count more volume moved at another load", () => {
    expect(over("external", [[70 * LB, 12]], [[64, 6]])).toContain("volume");
    expect(over("external", [[100, 5]], [[50, 11]])).toEqual(["volume"]);
  });

  it("decides the same whatever order the earlier loads were logged in", () => {
    for (const before of [
      [
        [60, 10],
        [60.04, 5],
      ],
      [
        [60.04, 5],
        [60, 10],
      ],
    ] as Logged[][]) {
      expect(over("external", before, [[60.08, 1]])).toEqual([]);
      expect(over("external", before, [[60.02, 8]])).not.toContain("reps");
      expect(over("external", before, [[60.1, 1]])).toEqual(["load"]);
    }
  });
});

describe("ties and gains: most reps at a load", () => {
  it.each(REP_LOAD_TYPES)("counts a load 50 g or another unit away as the same load (%s)", (loadType) => {
    for (const [before, now] of [
      [10, harder(loadType, 10, 0.05)],
      [70 * LB, 31.8],
      [135 * LB, 61.25],
    ]) {
      expect(over(loadType, [[before, 8]], [[now, 8]])).not.toContain("reps");
      expect(over(loadType, [[before, 8]], [[now, 9]])).toContain("reps");
    }
  });
});

describe("ties and gains: longest hold", () => {
  it("counts one second more, and not the same seconds", () => {
    expect(over("time", [[null, 45]], [[null, 45]])).toEqual([]);
    expect(over("time", [[null, 45]], [[null, 46]])).toEqual(["hold"]);
    expect(over("time", [[null, 45]], [[null, 44]])).toEqual([]);
  });
});

describe("ties and gains: longest distance", () => {
  const MILE = 1.609344;

  it("counts every 10 m step as a gain, from 10 m to 50 km", () => {
    const missed: number[] = [];
    for (let step = 1; step < 5000; step++) {
      if (over("distance", [[null, step / 100]], [[null, (step + 1) / 100]]).length !== 1) missed.push(step / 100);
    }
    expect(missed).toEqual([]);
  });

  it("counts every hundredth of a mile as a gain", () => {
    for (let step = 1; step < 3000; step++) {
      expect(over("distance", [[null, (step / 100) * MILE]], [[null, ((step + 1) / 100) * MILE]])).toEqual(["distance"]);
    }
  });

  it.each([
    ["the same distance", 2, 2],
    ["a sum that is not quite it", 0.3, 0.1 + 0.2],
    ["9 m more", 2, 2.009],
    ["the same mile in km", MILE, 1.61],
    ["half a mile in km", 0.8, 0.5 * MILE],
    ["less", 2.01, 2],
  ])("is a tie for %s", (_name, before, now) => {
    expect(over("distance", [[null, before]], [[null, now]])).toEqual([]);
  });
});

describe("zero effective load", () => {
  const zero = [
    ["external weight at 0 kg", "external", 0, 2.5, null],
    ["assistance equal to the body weight", "assisted", 80, 77.5, 80],
    ["assistance above the body weight", "assisted", 90, 77.5, 80],
  ] as const;

  it.each(zero)("is a known volume of 0, which a later load beats: %s", (_name, loadType, none, some, bodyWeightKg) => {
    const history = [session(1, [[none, 8]], loadType, bodyWeightKg), session(2, [[some, 8]], loadType, bodyWeightKg)];
    expect(personalRecords(history.slice(0, 1), loadType)).toMatchObject({ sessionVolumeKg: 0, estimatedOneRepMaxKg: null });
    expect(kinds(history, "s2", loadType)).toEqual(["load", "volume"]);
    expect(personalRecordsSet(history, "s2", loadType)).toContainEqual({ kind: "volume", kg: 20, previousKg: 0 });
  });

  it.each(zero)("sets no volume record by repeating it: %s", (_name, loadType, none, _some, bodyWeightKg) => {
    expect(over(loadType, [[none, 8]], [[none, 8]], bodyWeightKg)).toEqual([]);
  });

  it("is no volume of a bodyweight Exercise that moves none of the body", () => {
    expect(personalRecords([session(1, [[null, 20]], "bodyweight", 0)], "bodyweight").sessionVolumeKg).toBeNull();
  });

  it("is not a volume without a Hard Set, or without the body weight it needs", () => {
    expect(personalRecords([session(1, [[0, 8, "warm-up"]])], "external").sessionVolumeKg).toBeNull();
    expect(personalRecords([session(1, [[0, 8]], "assisted")], "assisted").sessionVolumeKg).toBeNull();
    expect(personalRecords([session(1, [[null, 8]], "bodyweight")], "bodyweight").sessionVolumeKg).toBeNull();
    expect(over("external", [[0, 8, "warm-up"]], [[2.5, 8]])).toEqual([]);
  });

  it.each([
    ["no Hard Set", [session(1, [[60, 8, "warm-up"]])], "external", null],
    ["only sets above 12 reps", [session(1, [[40, 15]])], "external", "reps"],
    ["external weight at 0 kg", [session(1, [[0, 8]])], "external", "load"],
    ["full assistance", [session(1, [[80, 8]], "assisted", 80)], "assisted", "load"],
    ["0 kg for 12 reps beside 40 kg for 15", [session(1, [[0, 12]]), session(2, [[40, 15]])], "external", "load"],
    ["an unknown body weight", [session(1, [[null, 8]], "bodyweight")], "bodyweight", "body-weight"],
    ["a positive load", [session(1, [[60, 8]])], "external", null],
    ["a time-held Exercise", [session(1, [[null, 30]], "time")], "time", null],
  ] as const)("says why there is no Estimated 1RM: %s", (_name, history, loadType, reason) => {
    expect(noEstimateReason(history, loadType)).toBe(reason);
  });
});

describe("distances of Cardio Logs", () => {
  const cardio = (n: number, kilometres: number[]): ExercisePerformance => ({
    ...session(n, [], "distance"),
    cardioDistancesKm: kilometres.map(km),
  });

  it("count toward the longest distance, beside distance Set Logs", () => {
    const history = [session(1, [[null, 2]], "distance"), cardio(2, [3, 1]), session(3, [[null, 2.5]], "distance"), cardio(3, [3.5])];
    expect(personalRecords(history, "distance").distanceKm).toBe(3.5);
    expect(personalRecordsSet(history, "s2", "distance")).toEqual([{ kind: "distance", km: 3, previousKm: 2 }]);
    expect(personalRecordsSet(history, "s3", "distance")).toEqual([{ kind: "distance", km: 3.5, previousKm: 3 }]);
  });

  it("are in no other Load Type's records", () => {
    expect(personalRecords([cardio(1, [3])], "time")).toEqual(NONE);
  });
});

describe("ties and gains over every load from 0.25 to 300 kg", () => {
  const LOADS = Array.from({ length: 1200 }, (_, i) => (i + 1) / 4);
  /** The same weight typed in lb, to the one decimal the app shows. */
  const inLb = (kilos: number) => (Math.round((kilos / LB) * 10) / 10) * LB;

  it.each([
    ["kg then lb", (kilos: number) => kilos, inLb],
    ["lb then kg", inLb, (kilos: number) => kilos],
  ])("are not set by the same Session entered %s, with several loads and sides", (_name, first, second) => {
    const set: number[] = [];
    for (const kilos of LOADS) {
      const sets = (enter: (kilos: number) => number): Logged[] => [
        [enter(kilos), 12],
        [enter(kilos), 12],
        [enter(kilos + 2.5), 5],
        [enter(kilos + 5), 1],
      ];
      if (over("external", sets(first), sets(second)).length > 0) set.push(kilos);
    }
    expect(set).toEqual([]);
  });

  it("are set by one more rep on any one set", () => {
    const missed: number[] = [];
    for (const kilos of LOADS) {
      const now = over("external", times(6, [inLb(kilos), 10]), [...times(5, [kilos, 10]), [kilos, 11]]);
      if (now.join() !== "reps,estimated-1rm,volume") missed.push(kilos);
    }
    expect(missed).toEqual([]);
  });

  it("are set by 1.25 kg more on the bar", () => {
    const missed = LOADS.filter(
      (kilos) => over("external", [[kilos, 8]], [[inLb(kilos + 1.25), 8]]).join() !== "load,estimated-1rm,volume",
    );
    expect(missed).toEqual([]);
  });
});

describe("ties and gains across body weights", () => {
  const history = (loadType: LoadType, before: number, now: number) => [
    session(1, [[10, 8]], loadType, before),
    session(2, [[10, 8]], loadType, now),
  ];

  it.each(["bodyweight", "assisted"] as const)("take a body weight entered in the other unit for a tie (%s)", (loadType) => {
    expect(kinds(history(loadType, 176 * LB, 79.8), "s2", loadType)).toEqual([]);
    expect(kinds(history(loadType, 80, 80.05), "s2", loadType)).toEqual([]);
  });

  it.each(["bodyweight", "assisted"] as const)("count a heavier body weight in the Estimated 1RM and volume (%s)", (loadType) => {
    expect(kinds(history(loadType, 80, 80.1), "s2", loadType)).toEqual(["estimated-1rm", "volume"]);
  });
});

describe("the Exercises and Load Types with Personal Records", () => {
  const performed = (exerciseId: string, loadType: LoadType, ...setTypes: SetType[]) => ({
    exerciseId,
    exerciseName: exerciseId,
    loadType,
    setLogs: setTypes.map((setType) => ({ setType })),
  });
  const cardio = (exerciseId: string, distanceKm: number | null) => ({
    exerciseId,
    exerciseName: exerciseId,
    distanceKm: distanceKm === null ? null : km(distanceKm),
  });
  const now = (loadTypes: Record<string, LoadType>) => (id: string) => loadTypes[id] ?? null;
  const listed = (...args: Parameters<typeof recordedKinds>) => recordedKinds(...args).map((k) => `${k.exerciseId}:${k.loadType}`);

  it("has one for each Load Type a Hard Set was logged under, once however often", () => {
    const sessions = [
      { exercises: [performed("dip", "bodyweight", "working"), performed("dip", "assisted", "failure")], cardioLogs: [] },
      { exercises: [performed("dip", "bodyweight", "drop")], cardioLogs: [] },
    ];
    expect(listed(sessions, now({ dip: "external" }))).toEqual(["dip:bodyweight", "dip:assisted"]);
  });

  it("has none for warm-ups only, or for no Set Logs", () => {
    const sessions = [{ exercises: [performed("curl", "external", "warm-up"), performed("fly", "external")], cardioLogs: [] }];
    expect(listed(sessions, now({ curl: "external", fly: "external" }))).toEqual([]);
  });

  it("counts a Cardio Log distance while the Exercise is a distance one, as its history does", () => {
    const sessions = [{ exercises: [], cardioLogs: [cardio("row", 2), cardio("bike", 3), cardio("walk", null), cardio("gone", 1)] }];
    expect(listed(sessions, now({ row: "distance", bike: "time", walk: "distance" }))).toEqual(["row:distance"]);
  });
});
