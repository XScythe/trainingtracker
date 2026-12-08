/** An external app whose exported history can be turned into Sessions. */
export type ImportSource = "lyfta";

/**
 * Where an imported Set Log or Cardio Log stood among its Session's rows in the Import Source's export, kept as written
 * because the app's own grouping into Exercises and Cardio Logs does not hold it.
 */
export interface SourceRow {
  /** Its place among the Session's rows, from 0, in the order they were performed. */
  ordinal: number;
  /** The export's Superset id, whatever the app makes of it; null for none. */
  supersetId: string | null;
}
