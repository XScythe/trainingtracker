// Apart from lib.ts, so that only a test reaching this file has the workflow file it names as an input (scripts/factory-inputs.ts).
import { homedir } from "node:os";
import { join } from "node:path";

/** The workflow file's link in T3's watched folder. */
export const WORKFLOW_LINK = join(homedir(), ".t3", "workflows", "trainingtracker-factory.ts");
