/** The five Goal Profiles; their cited targets are in `docs/research/goal-profile-targets.md`. */
export const GOAL_PROFILES = ["Strength", "Hypertrophy", "Muscular Endurance", "Fat Loss", "General Fitness"] as const;

export type GoalProfile = (typeof GOAL_PROFILES)[number];

export function isGoalProfile(value: unknown): value is GoalProfile {
  return (GOAL_PROFILES as readonly unknown[]).includes(value);
}

/**
 * Next Up: the Workout Template after the last one performed, in the Program's current order.
 *
 * `performedTemplateIds` are the Workout Templates that past Sessions followed, most recent first.
 * Sessions of Workout Templates no longer in the Program are skipped, so a deleted template never
 * stops the rotation. The first template is Next Up when none of them has been performed; the
 * rotation wraps after the last. A Program without Workout Templates has no Next Up.
 */
export function nextUp<T extends { id: string }>(templates: readonly T[], performedTemplateIds: readonly string[]): T | null {
  if (templates.length === 0) return null;
  const positions = new Map(templates.map((t, i) => [t.id, i]));
  const last = performedTemplateIds.find((id) => positions.has(id));
  const lastPosition = last === undefined ? undefined : positions.get(last);
  return templates[lastPosition === undefined ? 0 : (lastPosition + 1) % templates.length] ?? null;
}
