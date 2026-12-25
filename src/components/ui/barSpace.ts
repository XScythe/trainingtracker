import { createContext, use } from "react";

/** What floats over the bottom of a screen: how much of it that covers, and how far it slides as it leaves, both in dp. */
export const BarSpace = createContext<{ covered: number; slides: number; onCovered: (height: number) => void } | null>(null);
/** Null where no tab bar is. */
export const useBarSpace = () => use(BarSpace);
