/** Short forms, spellings and synonyms, each written the way the library writes it. */
export const SAID_AS: Record<string, string> = {
  1: "one",
  2: "two",
  alt: "alternate",
  alternating: "alternate",
  barbel: "barbell",
  bb: "barbell",
  bike: "bicycling",
  bw: "bodyweight",
  cg: "close grip",
  cycling: "bicycling",
  db: "dumbbell",
  dec: "decline",
  delt: "deltoid",
  dumbell: "dumbbell",
  ext: "extension",
  flye: "fly",
  inc: "incline",
  kb: "kettlebell",
  lever: "machine",
  military: "overhead",
  ohp: "overhead press",
  rdl: "romanian deadlift",
  sldl: "stiff legged deadlift",
  wg: "wide grip",
};

/** Lower case, without accents. */
export const foldText = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

/** The singular of an English word, or near enough to compare two by. */
export const singular = (word: string) => {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}y`;
  if (/(ss|ch|sh)es$/.test(word)) return word.slice(0, -2);
  return word.length > 3 && word.endsWith("s") && !word.endsWith("ss") ? word.slice(0, -1) : word;
};

/** Whether two words are the same but for one letter added, left out or changed. */
export function oneLetterApart(a: string, b: string): boolean {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a];
  if (long.length - short.length > 1) return false;
  let at = 0;
  while (at < short.length && short[at] === long[at]) at++;
  return short.slice(short.length === long.length ? at + 1 : at) === long.slice(at + 1);
}
