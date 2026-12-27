import { createContext } from "react";

/** In onboarding: goes back to the step before the one shown, whose answer is kept until another is given; null at the first. */
export const StepBefore = createContext<(() => void) | null>(null);
