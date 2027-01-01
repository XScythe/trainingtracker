import type { ComponentProps } from "react";
import type { Stack } from "expo-router";

/** The live Session, in Train's stack. */
export const liveSessionHref = (id: string) => ({ pathname: "/sessions/[id]", params: { id } }) as const;

const ROUTE = "sessions/[id]/index";

/**
 * Train's stack holds the live Session once: opening it while it is further down, from the mini player, a link or a page that continues
 * it, goes back to that screen and so closes what was opened over it. A screen with unsaved changes asks first. Two screens of one Session
 * would each change it without the other knowing.
 */
export const oneLiveSession: NonNullable<ComponentProps<typeof Stack>["UNSTABLE_router"]> = (original) => ({
  getStateForAction(state, action, options) {
    const { type, payload } = action as { type: string; payload?: { name?: string; params?: { id?: string } } };
    const opens = (type === "PUSH" || type === "NAVIGATE" || type === "REPLACE") && payload?.name === ROUTE;
    // The routes past the index are only made ready, not open.
    const open = state.routes.slice(0, (state.index ?? 0) + 1);
    const already = opens && open.some((route) => route.name === ROUTE && (route.params as { id?: string })?.id === payload.params?.id);
    return original.getStateForAction(state, already ? { ...action, type: "POP_TO" } : action, options);
  },
});
