import type { AppStateFacts } from "../domain/bug-report";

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
