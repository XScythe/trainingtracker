import { describe, expect, it } from "vitest";
import { presetSettings } from "../domain/gym-profile";
import type { SessionEffort } from "../domain/plan-advice";
import { kg } from "../domain/units";
import { createTestAppDataApi } from "./testing";

const BENCH = "Barbell_Bench_Press_-_Medium_Grip";

const setup = () => {
  const api = createTestAppDataApi();
  api.createGymProfile(presetSettings("commercial"));
  api.setTrainingExperience("beginner");
  const program = api.createProgram({ name: "Synthetic", goalProfile: "Hypertrophy" });
  const template = api.addWorkoutTemplate(program.id, "Push");
  const slot = api.addExerciseSlot(template.id, BENCH);
  const perform = (effort: SessionEffort | null, { reps = 8, rir = null as number | null } = {}) => {
    const { id, exercises } = api.startSession({ workoutTemplateId: template.id });
    for (let i = 0; i < 3; i++) {
      api.recordSetLog(exercises[0].id, { setType: "working", measure: "reps", amount: reps, loadKg: kg(60), rir });
    }
    api.finishSession(id);
    if (effort !== null) api.setSessionEffort(id, effort);
    return id;
  };
  const setsOf = () => api.listExerciseSlots(template.id).find((s) => s.id === slot.id)!.sets;
  return { api, template, perform, setsOf };
};

describe("Session Effort", () => {
  it("is saved with a finished Session, and can be taken back", () => {
    const { api, perform } = setup();
    const id = perform(5);
    expect(api.getSession(id)!.effort).toBe(5);
    api.setSessionEffort(id, null);
    expect(api.getSession(id)!.effort).toBeNull();
  });

  it("is refused for an unfinished Session and off the scale", () => {
    const { api, perform } = setup();
    const id = perform(null);
    expect(() => api.setSessionEffort(id, 4 as SessionEffort)).toThrow("invalid Session Effort: 4");
    expect(() => api.setSessionEffort(api.startSession().id, 5)).toThrow("no finished Session");
  });
});

describe("Plan Advice", () => {
  it("adds a set once accepted, and then waits for two Sessions with it", () => {
    const { api, perform, setsOf } = setup();
    const first = perform(3);
    expect(api.getPlanAdvice(first)).toEqual({ kind: "wait", sessions: 1 });
    const second = perform(5);
    const advice = api.getPlanAdvice(second)!;
    expect(advice).toMatchObject({ kind: "add-set", from: 3, to: 4, muscle: "chest", weeklySets: 3 });
    expect(setsOf()).toBe(3);
    if (advice.kind !== "add-set") throw new Error("no change");
    api.applyPlanAdvice(advice);
    expect(setsOf()).toBe(4);
    expect(api.getPlanAdvice(second)).toEqual({ kind: "wait", sessions: 2 });
    // Only the newest Session speaks for the plan.
    expect(api.getPlanAdvice(first)).toBeNull();
  });

  it("is none for a freestyle Session, or once the Workout Template is gone", () => {
    const { api, template, perform } = setup();
    const id = perform(5);
    api.deleteWorkoutTemplate(template.id);
    expect(api.getPlanAdvice(id)).toBeNull();
    const freestyle = api.startSession();
    api.finishSession(freestyle.id);
    expect(api.getPlanAdvice(freestyle.id)).toBeNull();
  });
});

describe("the RIR aimed at", () => {
  it("comes from the Goal Profile, so reps to spare at the top of the range raise the load", () => {
    const { api, template, perform } = setup();
    perform(null, { reps: 15, rir: 4 });
    const { exercises } = api.startSession({ workoutTemplateId: template.id });
    expect(api.getRirAim(exercises[0].id)).toEqual({ least: 2, most: 2 });
    expect(api.getProgressionSuggestion(exercises[0].id)!.loadKg).toBeGreaterThan(60);
  });
});
