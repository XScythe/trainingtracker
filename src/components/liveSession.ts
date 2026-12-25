/** The live Session, in Train's stack. */
export const liveSessionHref = (id: string) => ({ pathname: "/sessions/[id]", params: { id } }) as const;
