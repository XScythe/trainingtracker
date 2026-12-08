import * as fc from "fast-check";
import { describe, expect, it } from "vitest";
import { nextUp } from "./program";

const templates = fc.integer({ min: 1, max: 8 }).map((n) => Array.from({ length: n }, (_, i) => ({ id: `template-${i}` })));

/** Past Sessions' Workout Templates, most recent first, some of them no longer in the Program. */
const history = fc.array(
  fc.oneof(
    fc.nat(7).map((i) => `template-${i}`),
    fc.constant("deleted"),
  ),
  { maxLength: 10 },
);

describe("Next Up, for every Program and past Sessions", () => {
  it("rotates through every Workout Template in order and back to where it was, as each is performed", () => {
    fc.assert(
      fc.property(templates, history, (program, performed) => {
        const past = [...performed];
        const offered: number[] = [];
        for (let i = 0; i <= program.length; i++) {
          const next = nextUp(program, past)!;
          offered.push(program.indexOf(next));
          past.unshift(next.id);
        }
        expect(offered).toEqual(offered.map((_, i) => (offered[0] + i) % program.length));
      }),
    );
  });

  it("is unmoved by Sessions of Workout Templates the Program no longer has", () => {
    fc.assert(
      fc.property(templates, history, (program, performed) => {
        const kept = performed.filter((id) => program.some((t) => t.id === id));
        expect(nextUp(program, performed)).toBe(nextUp(program, kept));
      }),
    );
  });
});
