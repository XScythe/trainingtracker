import { describe, expect, test } from "bun:test";
import { checkWorkflowSource } from "./check-workflows";

const file = (body: string) => `const { workflow, step, agent, ask, Tick } = T3;\n${body}`;

describe("checkWorkflowSource", () => {
  test("flags an ask and a step sharing a name in one workflow's helper", () => {
    const problems = checkWorkflowSource(
      file(`
const review = () =>
  Effect.gen(function* () {
    yield* ask("merge", { title: "Merge?", choices: ["merge"] });
    yield* step("merge", { returns: Schema.Void }, merge);
  });

workflow("tt-review", { version: 1, payload: Tick }, Effect.fn(function* () {
  return yield* review();
}));
`),
    );
    expect(problems).toHaveLength(1);
    expect(problems[0]).toContain('ask("merge")');
  });

  test("allows the same name in two different workflows", () => {
    const problems = checkWorkflowSource(
      file(`
workflow("a", { version: 1, payload: Tick }, Effect.fn(function* () {
  yield* step("config", { returns: Schema.String }, read);
}));

workflow("b", { version: 1, payload: Tick }, Effect.fn(function* () {
  yield* step("config", { returns: Schema.String }, read);
}));
`),
    );
    expect(problems).toEqual([]);
  });

  test("flags a fixed name that a templated name in the same run can produce", () => {
    const problems = checkWorkflowSource(
      file(`
workflow("a", { version: 1, payload: Tick }, Effect.fn(function* () {
  for (let round = 1; round < 3; round++) yield* agent(\`review-\${round}\`, { brief: "x" });
  yield* step("review-1", { returns: Schema.Void }, done);
}));
`),
    );
    expect(problems).toHaveLength(1);
  });

  test("flags a T3 primitive used without being taken from T3", () => {
    const problems = checkWorkflowSource(
      file(`
workflow("a", { version: 1, payload: Tick, triggers: [daily("03:30")] }, Effect.fn(function* () {
  yield* step("one", { returns: Schema.Void }, done);
}));
`),
    );
    expect(problems).toEqual(["`daily` is used but not taken from T3; add it to `const { … } = T3`"]);
  });

  test("does not follow a workflow handle into the run it starts", () => {
    const problems = checkWorkflowSource(
      file(`
const dispatch = workflow("dispatch", { version: 1, payload: Tick }, Effect.fn(function* () {
  yield* step("config", { returns: Schema.String }, read);
}));

const review = () =>
  Effect.gen(function* () {
    yield* step("config", { returns: Schema.String }, read);
    yield* step("dispatch-next", { returns: Schema.String }, start(dispatch, tick, { key: "k" }));
  });

workflow("review", { version: 1, payload: Tick }, Effect.fn(function* () {
  return yield* review();
}));
`).replace("Tick } = T3", "start, Tick } = T3"),
    );
    expect(problems).toEqual([]);
  });

  test("ignores names in comments", () => {
    const problems = checkWorkflowSource(
      file(`
// step("one") and step("one") in a comment
workflow("a", { version: 1, payload: Tick }, Effect.fn(function* () {
  yield* step("one", { returns: Schema.Void }, done);
}));
`),
    );
    expect(problems).toEqual([]);
  });
});
