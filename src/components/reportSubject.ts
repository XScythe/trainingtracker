import type { AppStateFacts } from "../domain/bug-report";
import { atMost } from "./atMost";

/** What the user was looking at when they chose to report a bug. */
export interface ReportSubject {
  route: AppStateFacts["route"];
  /** A file holding the captured screen; null when it could not be captured. */
  screenshot: string | null;
}

/** Handed from the header menu to the report screen; a link that opens the screen directly has none. */
let subject: ReportSubject = { route: { segments: [], paramNames: [] }, screenshot: null };

export const setReportSubject = (next: ReportSubject): void => {
  subject = next;
};
export const getReportSubject = (): ReportSubject => subject;

/** The longest a report waits for its picture: it is worth sending without one. */
const PICTURE_MS = 2000;

/** What a capture under way makes: null when it fails or does not end. */
export async function pictureFrom(capture: Promise<string>): Promise<string | null> {
  try {
    return await atMost(PICTURE_MS, capture);
  } catch {
    return null;
  }
}
