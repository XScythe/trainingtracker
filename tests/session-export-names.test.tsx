import * as ExerciseSets from "../src/components/session/ExerciseSets";
import * as RestBar from "../src/components/session/RestBar";
import * as setRows from "../src/components/session/setRows";
import * as SetTable from "../src/components/session/SetTable";
import * as sessionSteps from "../src/components/session/sessionSteps";

// GLOSSARY.md: a Progression Suggestion is never called a Target. These modules share names for what presents it.
it.each(Object.entries({ ExerciseSets, RestBar, SetTable, setRows, sessionSteps }))("%s exports no name with Target in it", (_, module) => {
  expect(Object.keys(module).filter((name) => /target/i.test(name))).toEqual([]);
});
