/** The route of the live Session in Train's stack. */
export const LIVE_SESSION_ROUTE = "sessions/[id]/index";

export const liveSessionHref = (id: string) => ({ pathname: "/sessions/[id]", params: { id } }) as const;
