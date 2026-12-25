import { describe, expect, it } from "vitest";
import library from "../../assets/free-exercise-db/exercises.json";
import { alsoCalled, STAPLE_COUNT, stapleRank } from "./staple-exercises";
import { MAJOR_MUSCLES } from "./starter-program-data";

describe("the common Exercises", () => {
  const common = library.filter((e) => stapleRank(e.id) !== null).sort((a, b) => stapleRank(a.id)! - stapleRank(b.id)!);

  it("are all in the library, each once", () => {
    expect(common).toHaveLength(STAPLE_COUNT);
    expect(new Set(common.map((e) => stapleRank(e.id))).size).toBe(STAPLE_COUNT);
  });

  it("begin with one of each muscle, not with one muscle", () => {
    const first = common.slice(0, 12).map((e) => e.primaryMuscles[0]);
    expect(new Set(first).size).toBe(first.length);
  });

  it("hold the first choice a Starter Program has for each muscle", () => {
    expect(MAJOR_MUSCLES.map((m) => m.choices[0]).filter((id) => stapleRank(id) === null)).toEqual([]);
  });

  it("are searched by their other names, any other Exercise by its own alone", () => {
    expect(alsoCalled("Butterfly")).toContain("pec deck");
    expect(alsoCalled("3_4_Sit-Up")).toEqual([]);
    expect(stapleRank("3_4_Sit-Up")).toBeNull();
  });
});
