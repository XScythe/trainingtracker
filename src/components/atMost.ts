/** Settles with `promise`, or with null once `ms` have gone by: for what is worth waiting for, but not for long. */
export async function atMost<T>(ms: number, promise: Promise<T>): Promise<T | null> {
  let late: ReturnType<typeof setTimeout> | undefined;
  const tooLate = new Promise<null>((done) => {
    late = setTimeout(() => done(null), ms);
  });
  try {
    return await Promise.race([promise, tooLate]);
  } finally {
    clearTimeout(late);
  }
}
