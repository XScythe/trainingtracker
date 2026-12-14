import * as ExerciseSets from "../src/components/session/ExerciseSets";
import * as RestBar from "../src/components/session/RestBar";
import * as SetRow from "../src/components/session/SetRow";
import * as useRestTimer from "../src/components/session/useRestTimer";

// GLOSSARY.md: a Progression Suggestion is never called a Target. These modules share names for what presents it.
it.each(Object.entries({ ExerciseSets, RestBar, SetRow, useRestTimer }))("%s exports no name with Target in it", (_, module) => {
  expect(Object.keys(module).filter((name) => /target/i.test(name))).toEqual([]);
});
