import { describe, expect, it } from "vitest";
import { alternativesFor, type AlternativeCandidate } from "./alternatives";

const ex = (id: string, over: Partial<AlternativeCandidate>): AlternativeCandidate => ({
  id,
  name: id,
  equipment: null,
  movementPattern: "horizontal push",
  primaryMuscles: ["chest"],
  secondaryMuscles: [],
  ...over,
});

const bench = ex("barbell bench", { equipment: "barbell", secondaryMuscles: ["triceps", "shoulders"] });
const dbBench = ex("dumbbell bench", { equipment: "dumbbell", secondaryMuscles: ["triceps", "shoulders"] });
const machinePress = ex("machine press", { equipment: "machine", secondaryMuscles: ["triceps"] });
const pushUp = ex("push-up", { equipment: "body only", secondaryMuscles: ["triceps"], primaryMuscles: ["chest", "shoulders"] });
const inclineBarbell = ex("incline barbell", { equipment: "barbell" });
const fly = ex("fly", { equipment: "dumbbell", movementPattern: "isolation" });
const dips = ex("dips", { equipment: "body only", movementPattern: "vertical push", primaryMuscles: ["chest", "triceps"] });
const squat = ex("squat", { equipment: "barbell", movementPattern: "squat", primaryMuscles: ["quadriceps"] });
const library = [bench, dbBench, machinePress, pushUp, inclineBarbell, fly, dips, squat];
const everything = { equipment: ["barbell", "dumbbell", "machine", "body only"] };

describe("alternativesFor", () => {
  it("offers different-equipment same-pattern exercises, best match first", () => {
    const { samePattern } = alternativesFor(bench, library, everything);
    expect(samePattern.map((e) => e.id)).toEqual(["dumbbell bench", "machine press", "push-up"]);
  });
  it("offers other-pattern exercises with overlapping primary muscles as Same Muscles", () => {
    const { sameMuscles } = alternativesFor(bench, library, everything);
    expect(sameMuscles.map((e) => e.id)).toEqual(["fly", "incline barbell", "dips"]);
  });
  it("includes same-equipment same-pattern exercises under Same Muscles, not Same Pattern", () => {
    const { samePattern, sameMuscles } = alternativesFor(bench, library, everything);
    expect(samePattern.map((e) => e.id)).not.toContain("incline barbell");
    expect(sameMuscles.map((e) => e.id)).toContain("incline barbell");
  });
  it("never lists the Exercise itself or a muscle-unrelated one", () => {
    const { samePattern, sameMuscles } = alternativesFor(bench, library, everything);
    const ids = [...samePattern, ...sameMuscles].map((e) => e.id);
    expect(ids).not.toContain("barbell bench");
    expect(ids).not.toContain("squat");
  });
  it("lists an Exercise in only one list", () => {
    const { samePattern, sameMuscles } = alternativesFor(bench, library, everything);
    const ids = [...samePattern, ...sameMuscles].map((e) => e.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
  it("only includes Exercises the Gym Profile supports", () => {
    const { samePattern, sameMuscles } = alternativesFor(bench, library, { equipment: ["barbell", "dumbbell"] });
    expect(samePattern.map((e) => e.id)).toEqual(["dumbbell bench"]);
    expect(sameMuscles.map((e) => e.id)).toEqual(["fly", "incline barbell"]);
  });
  it("returns empty lists when nothing matches", () => {
    expect(alternativesFor(squat, [squat], everything)).toEqual({ samePattern: [], sameMuscles: [] });
  });
});
