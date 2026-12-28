import { describe, expect, it } from "vitest";
import { exerciseRecords, type RecordedSession } from "./exercise-records";
import type { LoadType } from "./exercise-enrichment";
import { measured, measureFor } from "./set-prescription";
import { kg, km } from "./units";

type Sets = [loadKg: number | null, amount: number, setType?: "warm-up"][];
const session = (day: number, exerciseId: string, sets: Sets, loadType: LoadType = "external"): RecordedSession => ({
  id: `s${day}`,
  startedAt: day,
  exercises: [
    {
      exerciseId,
      exerciseName: exerciseId,
      loadType,
      setLogs: sets.map(([loadKg, amount, setType]) => ({
        setType: setType ?? "working",
        loadKg: loadKg === null ? null : kg(loadKg),
        ...measured(measureFor(loadType), { amount }),
      })),
    },
  ],
  cardioLogs: [],
});
const of = (...sessions: RecordedSession[]) => exerciseRecords(sessions, () => "distance");

describe("exerciseRecords", () => {
  it("hold the heaviest load and the most reps, each with its set and its day", () => {
    const [bench] = of(
      session(1, "bench", [
        [60, 8],
        [40, 15],
      ]),
      session(2, "bench", [[65, 5]]),
    );
    expect(bench).toMatchObject({
      weight: { loadKg: 65, amount: 5, startedAt: 2, surpassed: true },
      most: { loadKg: 40, amount: 15, startedAt: 1, surpassed: false },
      newestAt: 2,
    });
  });

  it("are not taken over by a tie, a warm-up or a later Session that did less", () => {
    const [bench] = of(
      session(1, "bench", [[60, 8]]),
      session(2, "bench", [
        [60, 8],
        [100, 20, "warm-up"],
        [50, 7],
      ]),
    );
    expect(bench).toMatchObject({ weight: { startedAt: 1 }, most: { startedAt: 1 } });
  });

  it("surpass only an earlier Session, not a set before in the same one", () => {
    expect(
      of(
        session(1, "bench", [
          [60, 8],
          [65, 8],
        ]),
      )[0],
    ).toMatchObject({ weight: { loadKg: 65, surpassed: false } });
  });

  it("have no weight without a load, and take less assistance for more", () => {
    expect(of(session(1, "pull-up", [[null, 9]], "bodyweight"))[0]).toMatchObject({ weight: null, most: { amount: 9 } });
    const [assisted] = of(session(1, "dip", [[20, 8]], "assisted"), session(2, "dip", [[10, 6]], "assisted"));
    expect(assisted).toMatchObject({ weight: { loadKg: 10 }, most: { amount: 8 } });
  });

  it("list the newest first, each Load Type on its own, and the distance of a Cardio Log", () => {
    const run = { ...session(3, "", []), exercises: [], cardioLogs: [{ exerciseId: "run", exerciseName: "run", distanceKm: km(5) }] };
    const all = of(session(1, "bench", [[60, 8]]), session(2, "bench", [[null, 12]], "bodyweight"), run);
    expect(all.map((a) => [a.exerciseId, a.loadType, a.most.amount])).toEqual([
      ["run", "distance", 5],
      ["bench", "bodyweight", 12],
      ["bench", "external", 8],
    ]);
    expect(exerciseRecords([run], () => "external")).toEqual([]);
  });
});
