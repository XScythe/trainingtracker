import { drizzle } from "drizzle-orm/expo-sqlite";
import { openDatabaseSync } from "expo-sqlite";
import * as schema from "./schema";

export function openAppDatabase() {
  return drizzle(openDatabaseSync("trainingtracker.db"), { schema });
}
