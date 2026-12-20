import type { GoalProfile } from "./program";

/**
 * The Goal Profile targets, as data. Copied from the approved tables in
 * `docs/research/goal-profile-targets.md` (approved 2026-12-05, issue #10); the test reads that document and holds every
 * range, source and note here to it.
 */

export const TRAINING_EXPERIENCES = ["beginner", "intermediate", "advanced"] as const;

export type TrainingExperience = (typeof TRAINING_EXPERIENCES)[number];

export function isTrainingExperience(value: unknown): value is TrainingExperience {
  return (TRAINING_EXPERIENCES as readonly unknown[]).includes(value);
}

/** The document's Sources list, for the sources its tables cite. */
const SOURCES = {
  "ACSM 2009":
    "American College of Sports Medicine. Position Stand: Progression models in resistance training for healthy adults. Med Sci Sports Exerc 41(3):687-708.",
  "Baz-Valle 2022":
    "Baz-Valle E et al. A systematic review of the effects of different resistance training volumes on muscle hypertrophy. J Hum Kinet 81:199-210.",
  "Bell 2023":
    "Bell L et al. Integrating deloading into strength and physique sports training programmes: an international Delphi consensus approach. Sports Med Open 9:87.",
  "Currier 2023":
    "Currier BS et al. Resistance training prescription for muscle strength and hypertrophy in healthy adults: a systematic review and Bayesian network meta-analysis. Br J Sports Med 57:1211-1220.",
  "Donnelly 2009":
    "Donnelly JE et al. ACSM Position Stand: Appropriate physical activity intervention strategies for weight loss and prevention of weight regain for adults. Med Sci Sports Exerc 41(2):459-471.",
  "Garber 2011":
    "Garber CE et al. ACSM Position Stand: Quantity and quality of exercise for developing and maintaining cardiorespiratory, musculoskeletal, and neuromotor fitness. Med Sci Sports Exerc 43(7):1334-1359.",
  "Garthe 2011":
    "Garthe I et al. Effect of two different weight-loss rates on body composition and strength and power-related performance in elite athletes. Int J Sport Nutr Exerc Metab 21(2):97-104.",
  "Halperin 2022":
    "Halperin I et al. Accuracy in predicting repetitions to task failure in resistance exercise: a scoping review and exploratory meta-analysis. Sports Med 52:377-390.",
  "Helms 2014":
    "Helms ER et al. Evidence-based recommendations for natural bodybuilding contest preparation: nutrition and supplementation. J Int Soc Sports Nutr 11:20.",
  "Helms 2023":
    "Helms ER et al. Effect of small and large energy surpluses on strength, muscle, and skinfold thickness in resistance-trained individuals: a parallel groups design. Sports Med Open 9:102.",
  "Iraki 2019":
    "Iraki J, Fitschen P, Espinar S, Helms E. Nutrition recommendations for bodybuilders in the off-season: a narrative review. Sports 7(7):154. (Practitioner-model; low confidence.)",
  "Iversen 2021":
    "Iversen VM et al. No time to lift? Designing time-efficient training programs for strength and hypertrophy: a narrative review. Sports Med 51:2079-2095.",
  "Jakicic 2024":
    "Jakicic JM et al. Physical activity and body weight: an American College of Sports Medicine consensus statement. Med Sci Sports Exerc (2024). doi:10.1249/MSS.0000000000003520",
  "Jensen 2014":
    "Jensen MD et al. 2013 AHA/ACC/TOS guideline for the management of overweight and obesity in adults. Circulation 129(25 Suppl 2):S102-S138.",
  "Lopez 2021":
    "Lopez P et al. Resistance training load effects on muscle hypertrophy and strength gain: systematic review and network meta-analysis. Med Sci Sports Exerc 53(6):1206-1216.",
  "Murphy 2022":
    "Murphy C, Koehler K. Energy deficiency impairs resistance training gains in lean mass but not strength: a meta-analysis and meta-regression. Scand J Med Sci Sports 32(1):125-137.",
  "Pelland 2025":
    "Pelland JC et al. The resistance training dose response: meta-regressions exploring the effects of weekly volume and frequency on muscle hypertrophy and strength gain. Sports Med (2025). doi:10.1007/s40279-025-02344-w",
  "Ralston 2017": "Ralston GW et al. The effect of weekly set volume on strength gain: a meta-analysis. Sports Med 47:2585-2601.",
  "Refalo 2023":
    "Refalo MC et al. Influence of resistance training proximity-to-failure on skeletal muscle hypertrophy: a systematic review with meta-analysis. Sports Med 53:649-665.",
  "Robinson 2024":
    "Robinson ZP et al. Exploring the dose-response relationship between estimated resistance training proximity to failure, strength gain, and muscle hypertrophy. Sports Med 54:2209-2231.",
  "Roth 2022":
    "Roth C, Schoenfeld BJ, Behringer M. Lean mass sparing in resistance-trained athletes during caloric restriction: the role of resistance training volume. Eur J Appl Physiol (2022). doi:10.1007/s00421-022-04896-5",
  "Schoenfeld 2016":
    "Schoenfeld BJ et al. Longer interset rest periods enhance muscle strength and hypertrophy in resistance-trained men. J Strength Cond Res 30(7):1805-1812.",
  "Schoenfeld 2017a":
    "Schoenfeld BJ, Grgic J, Ogborn D, Krieger JW. Strength and hypertrophy adaptations between low- vs. high-load resistance training. J Strength Cond Res 31(12):3508-3523.",
  "Schoenfeld 2017b":
    "Schoenfeld BJ, Ogborn D, Krieger JW. Dose-response relationship between weekly resistance training volume and increases in muscle mass. J Sports Sci 35(11):1073-1082.",
  "Schumann 2022":
    "Schumann M et al. Compatibility of concurrent aerobic and strength training for skeletal muscle size and function. Sports Med 52:601-612.",
  "WHO 2020":
    "Bull FC et al. World Health Organization 2020 guidelines on physical activity and sedentary behaviour. Br J Sports Med 54:1451-1462.",
  "Wilson 2012":
    "Wilson JM et al. Concurrent training: a meta-analysis examining interference of aerobic and resistance exercises. J Strength Cond Res 26(8):2293-2307.",
  "Zourdos 2016":
    "Zourdos MC et al. Novel resistance training-specific RPE scale measuring repetitions in reserve. J Strength Cond Res 30(1):267-275.",
};

type Source = keyof typeof SOURCES;

type Range = readonly [min: number, max: number];

interface Target {
  /** One range per Training Experience. */
  range: Record<TrainingExperience, Range>;
  sources: readonly Source[];
  /** The document's bracketed caveat on the sources, e.g. "editorial": a judgement call the literature gives no number for. */
  note?: string;
}

interface GoalProfileTargets {
  /** Target rep range for working sets. */
  reps: Target;
  /** Per muscle trained as a prime mover. */
  hardSetsPerMusclePerWeek: Target;
  /** Rest between sets of the same Exercise, minutes. */
  restMinutes: Target;
  /** Reps in reserve on a typical Hard Set. */
  rir: Target;
  /** Minutes of moderate-intensity cardio; vigorous counts double. */
  cardioMinutesPerWeek: Target;
  /** Weekly change in Trend Weight as % of body weight; negative is loss. `exclusive`: the ends are already outside. */
  trendWeightChangePercentPerWeek: Target & { exclusive?: boolean };
}

const perExperience = (beginner: Range, intermediate: Range, advanced: Range) => ({ beginner, intermediate, advanced });

const shared = (range: Range) => perExperience(range, range, range);

export const GOAL_PROFILE_TARGETS: Record<GoalProfile, GoalProfileTargets> = {
  Strength: {
    reps: { range: perExperience([6, 10], [3, 8], [1, 6]), sources: ["ACSM 2009", "Schoenfeld 2017a"] },
    hardSetsPerMusclePerWeek: {
      range: perExperience([6, 10], [8, 14], [10, 16]),
      sources: ["Ralston 2017", "Currier 2023"],
      note: "partly editorial",
    },
    restMinutes: { range: perExperience([2, 3], [3, 5], [3, 5]), sources: ["Schoenfeld 2016", "ACSM 2009"] },
    rir: { range: perExperience([2, 4], [1, 3], [0, 3]), sources: ["Zourdos 2016", "Halperin 2022"], note: "editorial" },
    cardioMinutesPerWeek: { range: shared([60, 150]), sources: ["Wilson 2012", "Schumann 2022"], note: "editorial" },
    trendWeightChangePercentPerWeek: {
      range: perExperience([0, 0.5], [0, 0.25], [0, 0.25]),
      sources: ["Iraki 2019"],
      note: "editorial",
    },
  },
  Hypertrophy: {
    reps: { range: perExperience([6, 15], [6, 15], [5, 20]), sources: ["Schoenfeld 2017a", "Lopez 2021", "ACSM 2009"] },
    hardSetsPerMusclePerWeek: {
      range: perExperience([6, 12], [10, 20], [10, 20]),
      sources: ["Schoenfeld 2017b", "Baz-Valle 2022", "Pelland 2025"],
    },
    restMinutes: { range: perExperience([1.5, 3], [2, 3], [2, 3]), sources: ["Schoenfeld 2016", "ACSM 2009"] },
    rir: { range: perExperience([2, 4], [0, 3], [0, 2]), sources: ["Refalo 2023", "Robinson 2024", "Halperin 2022"], note: "editorial" },
    cardioMinutesPerWeek: { range: shared([60, 150]), sources: ["Schumann 2022", "Wilson 2012"], note: "editorial" },
    trendWeightChangePercentPerWeek: {
      range: perExperience([0.25, 0.5], [0.25, 0.5], [0, 0.25]),
      sources: ["Iraki 2019", "Helms 2023"],
      note: "A editorial",
    },
  },
  "Muscular Endurance": {
    reps: { range: perExperience([12, 20], [15, 25], [15, 30]), sources: ["ACSM 2009", "Schoenfeld 2017a"] },
    hardSetsPerMusclePerWeek: {
      range: perExperience([4, 8], [6, 12], [8, 14]),
      sources: ["ACSM 2009", "Schoenfeld 2017b"],
      note: "partly editorial",
    },
    restMinutes: { range: shared([0.5, 2]), sources: ["ACSM 2009"], note: "union editorial" },
    rir: { range: perExperience([2, 4], [1, 3], [0, 3]), sources: ["Halperin 2022"], note: "editorial" },
    cardioMinutesPerWeek: { range: shared([150, 300]), sources: ["WHO 2020", "Garber 2011"] },
    trendWeightChangePercentPerWeek: {
      range: shared([-0.25, 0.25]),
      sources: ["Iraki 2019", "Jensen 2014"],
      note: "editorial",
      exclusive: true,
    },
  },
  "Fat Loss": {
    reps: { range: shared([6, 15]), sources: ["ACSM 2009", "Murphy 2022"] },
    hardSetsPerMusclePerWeek: {
      range: perExperience([6, 12], [10, 20], [10, 20]),
      sources: ["Roth 2022", "Schoenfeld 2017b"],
      note: "low confidence",
    },
    restMinutes: { range: perExperience([1.5, 3], [2, 3], [2, 3]), sources: ["Schoenfeld 2016"] },
    rir: { range: perExperience([2, 4], [1, 3], [1, 3]), sources: ["Helms 2014"], note: "editorial" },
    cardioMinutesPerWeek: { range: shared([150, 300]), sources: ["Donnelly 2009", "Jakicic 2024"] },
    trendWeightChangePercentPerWeek: { range: shared([-0.75, -0.5]), sources: ["Garthe 2011", "Helms 2014", "Jensen 2014"] },
  },
  "General Fitness": {
    reps: { range: perExperience([8, 15], [8, 15], [6, 15]), sources: ["Garber 2011", "ACSM 2009"] },
    hardSetsPerMusclePerWeek: { range: perExperience([4, 8], [6, 10], [8, 12]), sources: ["Schoenfeld 2017b", "Iversen 2021"] },
    restMinutes: { range: perExperience([1, 2], [1.5, 3], [1.5, 3]), sources: ["ACSM 2009"] },
    rir: { range: perExperience([2, 4], [1, 3], [1, 3]), sources: ["Halperin 2022"], note: "editorial" },
    cardioMinutesPerWeek: { range: shared([150, 300]), sources: ["WHO 2020", "Garber 2011"] },
    trendWeightChangePercentPerWeek: {
      range: shared([-0.25, 0.25]),
      sources: ["Iraki 2019", "Jensen 2014"],
      note: "editorial",
      exclusive: true,
    },
  },
};

/** The health guideline, shown beside any cardio target below it (the document's cross-goal finding 5). */
const CARDIO_HEALTH_MINIMUM = { minutes: 150, sources: ["WHO 2020", "Garber 2011"] as const };

export interface Citation {
  /** The short form, e.g. "Schoenfeld 2017a". */
  source: string;
  /** The full reference. */
  reference: string;
}

interface ActiveTarget {
  min: number;
  max: number;
  citations: Citation[];
  /** A caveat on the evidence, e.g. "editorial"; null when the document gives none. */
  note: string | null;
}

export interface ActiveTargets {
  goalProfile: GoalProfile;
  trainingExperience: TrainingExperience;
  reps: ActiveTarget;
  hardSetsPerMusclePerWeek: ActiveTarget;
  restMinutes: ActiveTarget;
  rir: ActiveTarget;
  cardioMinutesPerWeek: ActiveTarget & {
    /** Null when the target already reaches the guideline's minimum. */
    healthMinimum: { minutes: number; citations: Citation[] } | null;
  };
  /** % of body weight per week; negative is loss. `exclusive`: a change of exactly `min` or `max` is outside. */
  trendWeightChangePercentPerWeek: ActiveTarget & { exclusive: boolean };
}

export const citationsOf = (sources: readonly Source[]): Citation[] => sources.map((source) => ({ source, reference: SOURCES[source] }));

/** The targets of a Goal Profile scaled by Training Experience, each with its citations. */
export function activeTargets(goalProfile: GoalProfile, trainingExperience: TrainingExperience): ActiveTargets {
  const targets = GOAL_PROFILE_TARGETS[goalProfile];
  const scaled = ({ range, sources, note }: Target): ActiveTarget => {
    const [min, max] = range[trainingExperience];
    // The document's "A editorial": only the advanced band is.
    const caveat = note === "A editorial" ? (trainingExperience === "advanced" ? "editorial" : undefined) : note;
    return { min, max, citations: citationsOf(sources), note: caveat ?? null };
  };
  const cardio = scaled(targets.cardioMinutesPerWeek);
  const { minutes, sources } = CARDIO_HEALTH_MINIMUM;
  return {
    goalProfile,
    trainingExperience,
    reps: scaled(targets.reps),
    hardSetsPerMusclePerWeek: scaled(targets.hardSetsPerMusclePerWeek),
    restMinutes: scaled(targets.restMinutes),
    rir: scaled(targets.rir),
    cardioMinutesPerWeek: {
      ...cardio,
      healthMinimum: cardio.min < minutes ? { minutes, citations: citationsOf(sources) } : null,
    },
    trendWeightChangePercentPerWeek: {
      ...scaled(targets.trendWeightChangePercentPerWeek),
      exclusive: targets.trendWeightChangePercentPerWeek.exclusive ?? false,
    },
  };
}

/** The decimals of a rate that mean something; past them is the noise of floating-point arithmetic on the kg. */
const RATE_DECIMALS = 6;

const toDecimals = (value: number, decimals: number) =>
  // `|| 0` so that a fall too small to show does not read "-0".
  Math.round(value * 10 ** decimals) / 10 ** decimals || 0;

/**
 * A weekly change of Trend Weight as % of body weight (the latest Trend Weight), and where it stands in the range.
 *
 * `percent` is the figure to show: two decimal places, or as many more as it takes for it to read below, on or above
 * each end of the range as the rate itself is, so that a rate beside an end is never shown as the end.
 */
export function trendWeightRate(
  weeklyChangeKg: number,
  trendKg: number,
  { min, max, exclusive }: ActiveTargets["trendWeightChangePercentPerWeek"],
): { percent: number; standing: "below" | "within" | "above" } {
  const rate = toDecimals((weeklyChangeKg / trendKg) * 100, RATE_DECIMALS);
  const below = exclusive ? rate <= min : rate < min;
  const above = exclusive ? rate >= max : rate > max;
  const sidesOfEnds = (value: number) => `${Math.sign(value - min)} ${Math.sign(value - max)}`;
  let decimals = 2;
  while (sidesOfEnds(toDecimals(rate, decimals)) !== sidesOfEnds(rate)) decimals += 1;
  return { percent: toDecimals(rate, decimals), standing: below ? "below" : above ? "above" : "within" };
}
