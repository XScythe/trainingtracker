import { captureError, type CapturedError } from "../domain/bug-report";

type Handler = (error: unknown, isFatal?: boolean) => void;
/** React Native's global error handler, set up before any of the app's code runs. */
type ErrorUtils = { getGlobalHandler(): Handler; setGlobalHandler(handler: Handler): void };

/** In memory only: it ends with the app. */
let errors: CapturedError[] = [];
let installed = false;

export const recentErrors = (): readonly CapturedError[] => errors;

/** Records every error that reaches the global handler, then passes it on to the handler that was there. */
export function installErrorCapture(): void {
  const { ErrorUtils } = globalThis as { ErrorUtils?: ErrorUtils };
  if (installed || !ErrorUtils) return;
  installed = true;
  const previous = ErrorUtils.getGlobalHandler();
  ErrorUtils.setGlobalHandler((error, isFatal) => {
    errors = captureError(errors, error);
    previous(error, isFatal);
  });
}
