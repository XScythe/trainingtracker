import { describe, expect, it } from "vitest";
import { GOAL_PROFILES, isGoalProfile, nextUp } from "./program";

const upperA = { id: "upper-a", name: "Upper A" };
const lowerA = { id: "lower-a", name: "Lower A" };
const upperB = { id: "upper-b", name: "Upper B" };
const rotation = [upperA, lowerA, upperB];

describe("Next Up", () => {
  it("is the first Workout Template when nothing has been performed", () => {
    expect(nextUp(rotation, [])).toBe(upperA);
  });

  it("is the Workout Template after the last one performed", () => {
    expect(nextUp(rotation, ["upper-a"])).toBe(lowerA);
    expect(nextUp(rotation, ["lower-a", "upper-a"])).toBe(upperB);
  });

  it("wraps to the first after the last Workout Template", () => {
    expect(nextUp(rotation, ["upper-b", "lower-a"])).toBe(upperA);
  });

  it("follows the most recent Session whose Workout Template still exists when the last performed one was deleted", () => {
    expect(nextUp(rotation, ["deleted", "upper-a"])).toBe(lowerA);
    expect(nextUp(rotation, ["deleted"])).toBe(upperA);
  });

  it("follows the current order when the Workout Templates were reordered since", () => {
    expect(nextUp([lowerA, upperB, upperA], ["upper-a"])).toBe(lowerA);
    expect(nextUp([upperB, upperA, lowerA], ["upper-a"])).toBe(lowerA);
  });

  it("is nothing for a Program without Workout Templates", () => {
    expect(nextUp([], ["upper-a"])).toBeNull();
  });

  it("is the only Workout Template again after it was performed", () => {
    expect(nextUp([upperA], ["upper-a"])).toBe(upperA);
  });
});

describe("Goal Profiles", () => {
  it("are the five cited goals", () => {
    expect(GOAL_PROFILES).toEqual(["Strength", "Hypertrophy", "Muscular Endurance", "Fat Loss", "General Fitness"]);
  });

  it("recognises only those names", () => {
    expect(isGoalProfile("Fat Loss")).toBe(true);
    expect(isGoalProfile("fat loss")).toBe(false);
    expect(isGoalProfile(null)).toBe(false);
  });
});
