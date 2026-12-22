// test-inputs: app src assets
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import type { EquipmentCategory, LoadType } from "./exercise-enrichment";
import { requiredEquipmentOf } from "./exercise-metadata";
import { presetSettings, type GymProfileSettings } from "./gym-profile";
import { describePlateLoad, plateCalculator, platesApply } from "./plates";
import { displayToKg, kgToDisplay, kg } from "./units";

/** Bar 20 kg; plates (per side) 25×2, 20×2, 15×1, 10×2, 5×2, 2.5×2, 1.25×2: loads 20 to 305 kg in 2.5 kg steps. */
const commercial = presetSettings("commercial");

describe("plateCalculator", () => {
  it("shows the plates per side for an exact load, fewest plates first, heavier on ties", () => {
    // 40 kg a side is 25 + 15 or 20 + 20: two plates either way, so the heavier plate goes on first.
    expect(plateCalculator(commercial, kg(100))).toEqual({
      kind: "exact",
      load: {
        totalKg: 100,
        perSide: [
          { weightKg: 25, count: 1 },
          { weightKg: 15, count: 1 },
        ],
      },
    });
    expect(plateCalculator(commercial, kg(62.5))).toEqual({
      kind: "exact",
      load: {
        totalKg: 62.5,
        perSide: [
          { weightKg: 20, count: 1 },
          { weightKg: 1.25, count: 1 },
        ],
      },
    });
  });

  it("stacks repeated plates, never beyond the pairs owned", () => {
    expect(plateCalculator(commercial, kg(120))).toMatchObject({ kind: "exact", load: { perSide: [{ weightKg: 25, count: 2 }] } });
    // 140 kg is 60 kg a side; 300 kg takes nearly every plate owned (142.5 kg a side is all of them: 305 kg).
    expect(plateCalculator(commercial, kg(140))).toMatchObject({ kind: "exact", load: { totalKg: 140 } });
    expect(plateCalculator(commercial, kg(300))).toMatchObject({ kind: "exact", load: { totalKg: 300 } });
  });

  it("is exact with no plates when the target is the bar", () => {
    expect(plateCalculator(commercial, kg(20))).toEqual({ kind: "exact", load: { totalKg: 20, perSide: [] } });
  });

  it("names the nearest loadable loads below and above when the exact load can't be built", () => {
    expect(plateCalculator(commercial, kg(61))).toEqual({
      kind: "unloadable",
      below: { totalKg: 60, perSide: [{ weightKg: 20, count: 1 }] },
      above: {
        totalKg: 62.5,
        perSide: [
          { weightKg: 20, count: 1 },
          { weightKg: 1.25, count: 1 },
        ],
      },
    });
  });

  it("has nothing above a load beyond every plate owned", () => {
    const result = plateCalculator(commercial, kg(400));
    expect(result).toMatchObject({ kind: "unloadable", above: null, below: { totalKg: 305 } });
  });

  it("offers the bar alone above a target lighter than the bar, with nothing below", () => {
    expect(plateCalculator(commercial, kg(15))).toEqual({ kind: "unloadable", below: null, above: { totalKg: 20, perSide: [] } });
  });

  it("can't build anything but the bar without plates", () => {
    const noPlates: GymProfileSettings = presetSettings("blank");
    expect(plateCalculator(noPlates, kg(60))).toEqual({ kind: "unloadable", below: { totalKg: 20, perSide: [] }, above: null });
    expect(plateCalculator(noPlates, kg(20))).toMatchObject({ kind: "exact" });
  });

  it("builds a load typed in lb from plates stored in kg, and says when it can't", () => {
    // 225 lb is 102.06 kg: kg plates reach 100 kg and 102.5 kg, not it.
    expect(plateCalculator(commercial, displayToKg(225, "lb"))).toMatchObject({
      kind: "unloadable",
      below: { totalKg: 100 },
      above: { totalKg: 102.5 },
    });
    // Plates and bar entered in lb (45 lb bar, 45, 25, 10, 5 and 2.5 lb plates) reach the usual lb loads.
    const lbGym: GymProfileSettings = {
      ...presetSettings("blank"),
      barbellKg: displayToKg(45, "lb"),
      plates: [45, 25, 10, 5, 2.5].map((lb) => ({ weightKg: displayToKg(lb, "lb"), pairs: 2 })),
    };
    const result = plateCalculator(lbGym, displayToKg(225, "lb"));
    if (result.kind !== "exact") throw new Error("225 lb should be exact with lb plates");
    expect(describePlateLoad(result.load, "lb")).toBe("2 × 45 lb per side");
  });
});

describe("describePlateLoad", () => {
  it("reads in the user's unit, from plates stored in kg", () => {
    const load = {
      totalKg: kg(100),
      perSide: [
        { weightKg: kg(25), count: 1 },
        { weightKg: kg(15), count: 1 },
      ],
    };
    expect(describePlateLoad(load, "kg")).toBe("25 + 15 kg per side");
    expect(describePlateLoad(load, "lb")).toBe("55.12 + 33.07 lb per side");
  });

  it("keeps a 1.25 kg plate's second decimal", () => {
    expect(
      describePlateLoad(
        {
          totalKg: kg(62.5),
          perSide: [
            { weightKg: kg(20), count: 1 },
            { weightKg: kg(1.25), count: 1 },
          ],
        },
        "kg",
      ),
    ).toBe("20 + 1.25 kg per side");
  });

  it("says Bar only when no plates are needed", () => {
    expect(describePlateLoad({ totalKg: kg(20), perSide: [] }, "kg")).toBe("Bar only");
  });
});

/** Every physical total: bar + 2 * sum(count * plate) for each count tuple, 0..pairs of each plate, worked out independently. */
function oracleTotals(barbellKg: number, plates: { weightKg: number; pairs: number }[]): number[] {
  let sums = [0];
  for (const { weightKg, pairs } of plates) sums = sums.flatMap((s) => Array.from({ length: pairs + 1 }, (_, n) => s + n * weightKg));
  const totals = sums.map((s) => barbellKg + 2 * s).sort((a, b) => a - b);
  return totals.filter((t, i) => i === 0 || t - totals[i - 1] > 1e-9);
}

const lbGym: GymProfileSettings = {
  ...presetSettings("blank"),
  barbellKg: displayToKg(45, "lb"),
  plates: [45, 25, 10].map((lb) => ({ weightKg: displayToKg(lb, "lb"), pairs: 1 })),
};
const fineGym: GymProfileSettings = {
  ...presetSettings("blank"),
  plates: [
    { weightKg: kg(0.25), pairs: 2 },
    { weightKg: kg(0.26), pairs: 2 },
  ],
};
const inventories: [string, GymProfileSettings][] = [
  ["commercial", commercial],
  ["45 lb bar, one pair each of 45/25/10 lb", lbGym],
  ["20 kg bar, two pairs each of 0.25/0.26 kg", fineGym],
];

/** What `plateCalculator` says of a physical load in words, to compare with the oracle's answer. */
const said = (result: ReturnType<typeof plateCalculator>) =>
  result.kind === "exact"
    ? `exact ${result.load.totalKg.toFixed(6)}`
    : `gap ${result.below?.totalKg.toFixed(6) ?? "none"} ${result.above?.totalKg.toFixed(6) ?? "none"}`;

describe("plateCalculator, physical loads", () => {
  it.each(inventories)("answers every physical total, gap midpoint and gap point like the oracle on %s", (_name, profile) => {
    const totals = oracleTotals(profile.barbellKg, profile.plates);
    const wrong: string[] = [];
    for (const [i, total] of totals.entries()) {
      const next = totals[i + 1];
      const probes = [{ target: total, want: `exact ${total.toFixed(6)}` }];
      // A point a quarter, a half and three quarters of the way to the next total is in the gap: its neighbours are the totals around it.
      if (next !== undefined)
        for (const f of [0.25, 0.5, 0.75])
          probes.push({ target: total + (next - total) * f, want: `gap ${total.toFixed(6)} ${next.toFixed(6)}` });
      for (const { target, want } of probes) {
        const got = said(plateCalculator(profile, kg(target)));
        if (got !== want) wrong.push(`${target}: ${got}, wanted ${want}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(totals.length).toBeGreaterThan(5);
  });

  it("keeps loads a hundredth of a kg apart as different loads (0.25 and 0.26 kg plates)", () => {
    expect(plateCalculator(fineGym, kg(20.5))).toMatchObject({ kind: "exact", load: { totalKg: 20.5 } });
    expect(plateCalculator(fineGym, kg(20.52))).toMatchObject({ kind: "exact", load: { totalKg: 20.52 } });
    expect(plateCalculator(fineGym, kg(20.51))).toMatchObject({ kind: "unloadable", below: { totalKg: 20.5 }, above: { totalKg: 20.52 } });
    expect(plateCalculator(fineGym, kg(20.25))).toMatchObject({ kind: "unloadable", below: { totalKg: 20 }, above: { totalKg: 20.5 } });
    expect(plateCalculator(fineGym, kg(21))).toMatchObject({ kind: "exact", load: { totalKg: 21 } });
  });

  it("has nothing loadable below the bar for a zero or negative target, and the bar is the nearest above", () => {
    for (const target of [0, -5]) {
      expect(plateCalculator(commercial, kg(target))).toEqual({ kind: "unloadable", below: null, above: { totalKg: 20, perSide: [] } });
      expect(plateCalculator(commercial, kg(target), "kg")).toEqual({
        kind: "unloadable",
        below: null,
        above: { totalKg: 20, perSide: [] },
      });
    }
  });

  it("does not take 19.99 kg or 45.01 lb for the bare bar", () => {
    expect(plateCalculator(commercial, kg(19.99), "kg")).toEqual({ kind: "unloadable", below: null, above: { totalKg: 20, perSide: [] } });
    expect(plateCalculator(lbGym, displayToKg(45.01, "lb"), "lb")).toMatchObject({ kind: "unloadable", below: { perSide: [] } });
    expect(plateCalculator(commercial, kg(19.99))).toMatchObject({ kind: "unloadable", below: null });
  });
});

describe("plateCalculator, the typed load at the precision it displays", () => {
  const label = (kilos: number, unit: "kg" | "lb") => Math.round(kgToDisplay(kg(kilos), unit) * 10);

  it.each(inventories.flatMap(([name, profile]) => (["kg", "lb"] as const).map((unit) => [`${name}, in ${unit}`, profile, unit] as const)))(
    "answers every displayed total and its adjacent ticks by the labels shown on %s",
    (_name, profile, unit) => {
      const totals = oracleTotals(profile.barbellKg, profile.plates);
      const ticks = [...new Set(totals.map((t) => label(t, unit)))];
      const probes = [...new Set(ticks.flatMap((tick) => [tick - 1, tick, tick + 1]))];
      const wrong: string[] = [];
      for (const probe of probes) {
        const result = plateCalculator(profile, displayToKg(probe / 10, unit), unit);
        const below = Math.max(...ticks.filter((t) => t < probe), -Infinity);
        const above = Math.min(...ticks.filter((t) => t > probe), Infinity);
        const want = ticks.includes(probe) ? `exact ${probe}` : `gap ${below} ${above}`;
        const got =
          result.kind === "exact"
            ? `exact ${label(result.load.totalKg, unit)}`
            : `gap ${result.below === null ? -Infinity : label(result.below.totalKg, unit)} ${result.above === null ? Infinity : label(result.above.totalKg, unit)}`;
        if (got !== want) wrong.push(`${probe / 10} ${unit}: ${got}, wanted ${want}`);
      }
      expect(wrong).toEqual([]);
      expect(probes.length).toBeGreaterThan(10);
    },
  );

  it("reports the lb loads the reviewer listed as unloadable, not as the neighbouring tenth", () => {
    const read = (k: number) => Math.round(kgToDisplay(kg(k), "lb") * 10) / 10;
    const listed = [71.6, 121.2, 165.4, 214.9, 264.5, 308.7, 358.2, 452, 501.5, 595.3, 644.8];
    // Each is exact only where the load it names reads as typed.
    const misread = listed.filter((lb) => {
      const result = plateCalculator(commercial, displayToKg(lb, "lb"), "lb");
      return result.kind === "exact" && read(result.load.totalKg) !== lb;
    });
    expect(misread).toEqual([]);
    expect(plateCalculator(commercial, displayToKg(71.6, "lb"), "lb").kind).toBe("unloadable");
  });

  it("is exact for a load that displays as typed though it is a hair off (52.2 and 61.2 kg of the lb gym)", () => {
    const answers = [52.2, 61.2].map((kilos) => {
      const result = plateCalculator(lbGym, kg(kilos), "kg");
      return result.kind === "exact" ? label(result.load.totalKg, "kg") : result.kind;
    });
    expect(answers).toEqual([522, 612]);
  });
});

describe("plateCalculator, the shipped Android runtime", () => {
  it("runs with the ES2023 copying array methods Hermes lacks removed, in the exact and the unloadable flow", () => {
    const proto = Array.prototype as unknown as Record<string, unknown>;
    const names = ["toSorted", "toReversed", "toSpliced", "with"];
    const saved = names.map((n) => [n, Object.getOwnPropertyDescriptor(proto, n)] as const);
    for (const n of names) delete proto[n];
    try {
      // A profile no earlier test used, so the load list is worked out under the removed methods.
      const profile: GymProfileSettings = { ...commercial, barbellKg: kg(21) };
      expect(plateCalculator(profile, kg(101)).kind).toBe("exact");
      expect(plateCalculator(profile, kg(102), "kg").kind).toBe("unloadable");
    } finally {
      for (const [n, d] of saved) if (d) Object.defineProperty(proto, n, d);
    }
  });

  it("uses none of them anywhere in app/ or src/", () => {
    const files = execFileSync("git", ["ls-files", "app", "src"], { encoding: "utf8" })
      .split("\n")
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f));
    const offenders = files.filter((f) => /\.(toSorted|toReversed|toSpliced)\(/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });
});

describe("plateCalculator, bigger inventories", () => {
  /** CPU time, so a busy machine does not read as a slow calculation. */
  const cpuMs = (f: () => void) => {
    const before = process.cpuUsage();
    f();
    const used = process.cpuUsage(before);
    return (used.user + used.system) / 1000;
  };
  /**
   * The longest wait a person does not notice. CPU time still grows on a loaded host and roughly doubles under coverage
   * instrumentation, which the pre-push check always runs: one of these took 80 to 190 ms bare and 216 to 445 ms with
   * coverage. A real slowdown (an inventory search gone exponential) is many times this. Stryker's instrumented code runs
   * several times slower, so no budget there.
   */
  const budgetMs = process.env.STRYKER_MUTATOR_WORKER ? Infinity : 600;
  it.each([2, 5, 6])("answers a Commercial Gym with %s pairs of every size without a perceptible wait", (pairs) => {
    // A bar weight no other test uses, so the first call works the inventory out.
    const profile: GymProfileSettings = {
      ...commercial,
      barbellKg: kg(20 + pairs / 100),
      plates: commercial.plates.map((p) => ({ ...p, pairs })),
    };
    for (const target of [100, 101, 102]) expect(cpuMs(() => plateCalculator(profile, kg(target)))).toBeLessThan(budgetMs);
    const everyPlate = profile.barbellKg + 2 * pairs * (25 + 20 + 15 + 10 + 5 + 2.5 + 1.25);
    expect(plateCalculator(profile, kg(everyPlate)).kind).toBe("exact");
    expect(plateCalculator(profile, kg(everyPlate + 1.25)).kind).toBe("unloadable");
  });

  it("answers seven awkward plate sizes, six pairs each, where no two stacks share a total", () => {
    const profile: GymProfileSettings = {
      ...commercial,
      barbellKg: kg(20.0123),
      plates: Array.from({ length: 7 }, (_, i) => ({ weightKg: kg(1 + i * 0.37 + i * i * 0.013), pairs: 6 })),
    };
    expect(cpuMs(() => plateCalculator(profile, kg(100)))).toBeLessThan(budgetMs);
    expect(cpuMs(() => plateCalculator(profile, kg(101), "kg"))).toBeLessThan(budgetMs);
  });

  it("still gives the fewest plates, heavier first on a tie, at the larger inventory", () => {
    const profile: GymProfileSettings = { ...commercial, plates: commercial.plates.map((p) => ({ ...p, pairs: 6 })) };
    expect(plateCalculator(profile, kg(100))).toMatchObject({
      load: {
        perSide: [
          { weightKg: 25, count: 1 },
          { weightKg: 15, count: 1 },
        ],
      },
    });
  });

  it("treats a plate size listed twice as the pairs added", () => {
    const profile: GymProfileSettings = {
      ...presetSettings("blank"),
      plates: [
        { weightKg: kg(10), pairs: 1 },
        { weightKg: kg(10), pairs: 1 },
      ],
    };
    expect(plateCalculator(profile, kg(60))).toMatchObject({ kind: "exact", load: { perSide: [{ weightKg: 10, count: 2 }] } });
  });
});

describe("platesApply", () => {
  const bar = { loadType: "external", equipment: "barbell", equipmentCategories: ["barbell"] } as const;
  it("needs a bar the Gym Profile has", () => {
    expect(platesApply(presetSettings("commercial"), bar)).toBe(true);
    expect(platesApply(presetSettings("home-dumbbells"), bar)).toBe(false);
    expect(platesApply(presetSettings("bodyweight"), bar)).toBe(false);
    const ezOnly = { equipment: ["e-z curl bar"] };
    expect(platesApply(ezOnly, bar)).toBe(false);
    expect(platesApply(ezOnly, { ...bar, equipment: "e-z curl bar", barTags: ["e-z curl bar"] })).toBe(true);
    expect(platesApply({ equipment: ["barbell"] }, { ...bar, equipment: "e-z curl bar", barTags: ["e-z curl bar"] })).toBe(false);
  });

  it("covers loaded time-held barbell Exercises, but not a bodyweight one that holds a plate or a dumbbell one", () => {
    const commercialProfile = presetSettings("commercial");
    expect(platesApply(commercialProfile, { ...bar, loadType: "time" })).toBe(true);
    expect(platesApply(commercialProfile, { ...bar, loadType: "bodyweight" })).toBe(false);
    expect(platesApply(commercialProfile, { loadType: "external", equipment: "dumbbell", equipmentCategories: ["dumbbell"] })).toBe(false);
  });

  it("follows the effective requirement of a Custom Exercise or an override as the catalog does", () => {
    expect(platesApply(presetSettings("commercial"), { loadType: "external", equipment: null, requiredEquipment: ["barbell"] })).toBe(true);
    expect(platesApply(presetSettings("commercial"), { loadType: "external", equipment: "barbell", requiredEquipment: ["dumbbell"] })).toBe(
      false,
    );
  });

  it("agrees with the catalog: the bar rows get plates exactly where the profile has a bar they accept", () => {
    const exercises = JSON.parse(readFileSync("assets/free-exercise-db/exercises.json", "utf8")) as {
      id: string;
      equipment: string | null;
    }[];
    const enrichment = JSON.parse(readFileSync("assets/exercise-enrichment.json", "utf8")) as Record<
      string,
      { loadType: LoadType; equipmentCategories: EquipmentCategory[]; barTags?: string[] }
    >;
    const profiles = {
      commercial: presetSettings("commercial").equipment,
      home: presetSettings("home-dumbbells").equipment,
      bodyweight: presetSettings("bodyweight").equipment,
      ez: ["e-z curl bar", "other"],
      straight: ["barbell"],
    };
    const rows = exercises.flatMap((e) => (enrichment[e.id] ? [{ ...enrichment[e.id], equipment: e.equipment, id: e.id }] : []));
    const loaded = rows.filter((r) => r.equipmentCategories.includes("barbell") && ["external", "time"].includes(r.loadType));
    expect(loaded).toHaveLength(178);
    const wrong: string[] = [];
    for (const [name, equipment] of Object.entries(profiles)) {
      for (const r of rows) {
        const bars = requiredEquipmentOf(r).filter((t) => ["barbell", "e-z curl bar"].includes(t));
        const expected = ["external", "time"].includes(r.loadType) && bars.some((t) => equipment.includes(t));
        if (platesApply({ equipment }, r) !== expected) wrong.push(`${name} ${r.id}: wanted ${expected}`);
      }
    }
    expect(wrong).toEqual([]);
    expect(
      ["Hang_Clean", "Hang_Snatch"].every((id) =>
        platesApply(
          presetSettings("commercial"),
          rows.find((r) => r.id === id)!,
        ),
      ),
    ).toBe(true);
    expect(
      platesApply(
        presetSettings("commercial"),
        rows.find((r) => r.id === "Weighted_Sissy_Squat")!,
      ),
    ).toBe(false);
    expect(loaded.filter((r) => platesApply({ equipment: profiles.home }, r))).toEqual([]);
    expect(loaded.filter((r) => platesApply({ equipment: profiles.straight }, r)).length).toBeGreaterThan(150);
  });
});

describe("plateCalculator, which stack it shows", () => {
  /** The plates per side for `targetKg` on a 20 kg bar with one listed set of plates, e.g. "10 10". */
  const perSide = (plates: [weightKg: number, pairs: number][], targetKg: number) => {
    const profile = { barbellKg: kg(20), plates: plates.map(([weightKg, pairs]) => ({ weightKg: kg(weightKg), pairs })) };
    const result = plateCalculator(profile, kg(targetKg));
    return result.kind === "exact" ? result.load.perSide.flatMap((p) => Array<number>(p.count).fill(p.weightKg)).join(" ") : result.kind;
  };

  it("puts fewer plates before heavier ones", () => {
    // 20 kg a side is 15 + 2.5 + 2.5 or 10 + 10.
    expect(
      perSide(
        [
          [15, 1],
          [10, 2],
          [2.5, 2],
        ],
        60,
      ),
    ).toBe("10 10");
  });

  it("with as many plates, prefers the heavier at the first size where the stacks differ", () => {
    // 40 kg a side is 20 + 15 + 5 or 20 + 10 + 10: both start with the 20.
    expect(
      perSide(
        [
          [20, 1],
          [15, 1],
          [10, 2],
          [5, 1],
        ],
        100,
      ),
    ).toBe("20 15 5");
  });

  it("prefers 20 + 10 to 15 + 15, though both are two plates", () => {
    expect(
      perSide(
        [
          [25, 2],
          [20, 2],
          [15, 2],
          [10, 2],
        ],
        80,
      ),
    ).toBe("20 10");
  });

  it("ignores a plate entry with a negative weight or a negative number of pairs", () => {
    const junk: [number, number][] = [
      [10, 1],
      [5, -1],
      [-5, 1],
    ];
    expect(perSide(junk, 40)).toBe("10");
    expect(
      plateCalculator({ barbellKg: kg(20), plates: junk.map(([weightKg, pairs]) => ({ weightKg: kg(weightKg), pairs })) }, kg(10)),
    ).toMatchObject({
      below: null,
      above: { totalKg: 20 },
    });
  });

  it("shows the heaviest plate first whatever order the plates are listed in", () => {
    expect(
      perSide(
        [
          [2.5, 1],
          [5, 1],
          [20, 1],
        ],
        75,
      ),
    ).toBe("20 5 2.5");
  });

  it("takes stacks that differ only by floating-point noise for one load, with the fewer plates", () => {
    // 2.3 + 0.0010000005 adds up a hair under 2.3010000005, the single plate of that weight.
    expect(
      perSide(
        [
          [2.3010000005, 1],
          [2.3, 1],
          [0.0010000005, 1],
        ],
        20 + 2 * 2.3010000005,
      ),
    ).toBe("2.3010000005");
  });

  it("keeps the fewer plates when the pair adding up to the same load comes out a hair heavier", () => {
    // 0.1 + 0.1003000005 adds up a hair over 0.2003000005, the single plate of that weight.
    expect(
      perSide(
        [
          [0.2003000005, 1],
          [0.1, 1],
          [0.1003000005, 1],
        ],
        20 + 2 * 0.2003000005,
      ),
    ).toBe("0.2003000005");
  });

  it("follows a change of plates on the same bar", () => {
    expect(perSide([[10, 1]], 40)).toBe("10");
    expect(perSide([[5, 2]], 40)).toBe("5 5");
  });
});

describe("plateCalculator, loads that read alike or nearly so", () => {
  const plates = (barbellKg: number, ...perSideKg: number[]) => ({
    barbellKg: kg(barbellKg),
    plates: perSideKg.map((weightKg) => ({ weightKg: kg(weightKg), pairs: 1 })),
  });

  it("picks the load nearest the typed value among those that read the same", () => {
    // 19.96, 20.02, 20.04 and 20.1 kg: the first three all read 20 kg.
    expect(plateCalculator(plates(19.96, 0.03, 0.04), kg(20), "kg")).toMatchObject({ kind: "exact", load: { totalKg: 20.02 } });
  });

  it("picks the lighter of two that read as typed and are equally near", () => {
    // A 64th of a kg either side of 20, both exact binary fractions.
    expect(plateCalculator(plates(19.984375, 0.015625), kg(20), "kg")).toMatchObject({ kind: "exact", load: { totalKg: 19.984375 } });
  });

  it("offers as neighbours of a load typed finer than it is shown only loads that read on their side of it", () => {
    // 20.06 kg is below 20.08 but reads 20.1, above it.
    expect(plateCalculator(plates(20, 0.03, 5), kg(20.08), "kg")).toMatchObject({ below: { totalKg: 20 }, above: { totalKg: 30 } });
    // 20.04 kg is above 20.02 but reads 20, below it.
    expect(plateCalculator(plates(20, 0.02, 5), kg(20.02), "kg")).toMatchObject({ below: { totalKg: 20 }, above: { totalKg: 30 } });
  });
});
