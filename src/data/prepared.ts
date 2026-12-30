/**
 * A query built at its first use and then run again with new values. Drizzle builds a query's SQL anew each time it is written out,
 * and SQLite compiles it anew: for the small reads behind every set logged that is most of what they cost. Built at first use, as
 * the tables may not exist before the migrations have run.
 */
export const builtOnce = <Query>(build: () => Query): (() => Query) => {
  let query: Query | undefined;
  return () => (query ??= build());
};
