import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { suggestProgression, type PerformedSet } from "./progression";
import { firstHeavier, gymProfile, loadAround, loadKind, typedAs, weightUnit, type GeneratedGymProfile } from "./property-arbitraries";
import type { SetPrescription } from "./set-prescription";
import { formatWeight } from "./units";

const prescription: fc.Arbitrary<SetPrescription> = fc
  .record({ min: fc.integer({ min: 1, max: 12 }), span: fc.integer({ min: 0, max: 8 }), rir: fc.option(fc.integer({ min: 0, max: 5 })) })
  .map(({ min, span, rir }) => ({ sets: 3, measure: "reps", min, max: min + span, rir, restSeconds: 90, loadKg: null }));

const setType = fc.constantFrom("working", "drop", "failure");
const rir = fc.option(fc.integer({ min: 0, max: 5 }));

/** An external-weight Exercise on one kind of Equipment, its Set Prescription and the heaviest load of its last Session. */
const exerciseAndLoad = fc.tuple(gymProfile, loadKind, prescription).chain(([gym, kind, p]) =>
  fc.record({
    gym: fc.constant(gym),
    kind: fc.constant(kind),
    prescription: fc.constant(p),
    heaviestKg: loadAround(gym.loads[kind]),
  }),
);

type Case = { gym: GeneratedGymProfile; kind: "barbell" | "dumbbell" | "machine"; prescription: SetPrescription };

const suggest = ({ gym, kind, prescription: p }: Case, previous: PerformedSet[]) =>
  suggestProgression({ loadType: "external", requiredEquipment: [kind], prescription: p, previous, profile: gym.profile })!;

/** Hard Sets that all reached the top of the range: one at the heaviest load, others at that load or lighter. */
const atTop = (heaviestKg: number, max: number) => {
  const hardSet = (load: fc.Arbitrary<number>) => fc.record({ setType, amount: fc.integer({ min: max, max: max + 5 }), loadKg: load, rir });
  return fc
    .tuple(hardSet(fc.constant(heaviestKg)), fc.array(hardSet(fc.double({ min: 0, max: heaviestKg, noNaN: true })), { maxLength: 4 }))
    .map(([top, rest]) => [...rest, top]);
};

const sessionAtTop = exerciseAndLoad.chain((c) => fc.record({ input: fc.constant(c), previous: atTop(c.heaviestKg, c.prescription.max) }));

/** Hard Sets with any amounts, at the heaviest load or lighter. */
const anySession = exerciseAndLoad.chain((c) => {
  const set = fc.record({
    setType,
    amount: fc.integer({ min: 1, max: c.prescription.max + 5 }),
    loadKg: fc.oneof(fc.constant(c.heaviestKg), fc.double({ min: 0, max: c.heaviestKg, noNaN: true })),
    rir,
  });
  return fc.record({ input: fc.constant(c), previous: fc.array(set, { minLength: 1, maxLength: 5 }) });
});

const heaviestOf = (previous: readonly PerformedSet[]) => Math.max(...previous.map((s) => s.loadKg!));

describe("Double Progression, for every Gym Profile and last Session", () => {
  it("never suggests less load than the heaviest Hard Set's", () => {
    fc.assert(
      fc.property(anySession, ({ input, previous }) => {
        expect(suggest(input, previous).loadKg!).toBeGreaterThanOrEqual(heaviestOf(previous));
      }),
    );
  });

  it("raises the load, once every Hard Set reached the top, only by the smallest increment the Gym Profile allows", () => {
    fc.assert(
      fc.property(sessionAtTop, ({ input, previous }) => {
        const { heaviestKg, gym, kind, prescription: p } = input;
        const next = suggest(input, previous);
        const heavier = firstHeavier(gym.loads[kind], heaviestKg);
        // With no heavier load, it stays and the reps go on past the top.
        const fewestThere = Math.min(...previous.filter((s) => s.loadKg === heaviestKg).map((s) => s.amount));
        expect(next.loadKg).toBeCloseTo(heavier ?? heaviestKg, 4);
        expect(next.amount).toBe(heavier === undefined ? fewestThere + 1 : p.min);
      }),
    );
  });

  it("suggests a load that reads heavier, when it raises one the user typed", () => {
    fc.assert(
      fc.property(sessionAtTop, weightUnit, ({ input, previous }, unit) => {
        const typed = typedAs(input.heaviestKg, unit);
        const performed = previous.map((s) => ({ ...s, loadKg: s.loadKg === input.heaviestKg ? typed : Math.min(s.loadKg, typed) }));
        const { loadKg } = suggest(input, performed);
        // A reset to the bottom of the range is only worth it at a load that is another to the user.
        expect(loadKg === typed || Number(formatWeight(loadKg!, unit)) > Number(formatWeight(typed, unit))).toBe(true);
      }),
    );
  });

  it("keeps the load while a Hard Set is short of the top and no RIR was recorded", () => {
    fc.assert(
      fc.property(anySession, ({ input, previous }) => {
        fc.pre(previous.some((s) => s.amount < input.prescription.max));
        const unrated = previous.map((s) => ({ ...s, rir: null }));
        expect(suggest(input, unrated).loadKg).toBe(heaviestOf(unrated));
      }),
    );
  });

  it("does not read warm-up sets, which are not Hard Sets", () => {
    const warmUp = fc.record({
      setType: fc.constant("warm-up" as const),
      amount: fc.integer({ min: 1, max: 30 }),
      loadKg: fc.double({ min: 0, max: 500, noNaN: true }),
      rir,
    });
    fc.assert(
      fc.property(anySession, fc.array(warmUp, { maxLength: 3 }), ({ input, previous }, warmUps) => {
        expect(suggest(input, [...warmUps, ...previous])).toEqual(suggest(input, previous));
      }),
    );
  });
});
