ALTER TABLE `session_exercises` ADD `status` text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE `session_exercises` ADD `exercise_slot_id` text;--> statement-breakpoint
-- A Session from before slots were recorded: link a copy to its template's Exercise Slot when it is the only one it can
-- be. A copy has a Set Prescription (an Exercise added freestyle has none), the template still has exactly one slot for
-- its Exercise, and the Session has no other copy of that Exercise. Anything else stays unlinked, so a swap never
-- rewrites a slot it may not have come from.
UPDATE `session_exercises` SET `exercise_slot_id` = (
  SELECT `es`.`id` FROM `exercise_slots` `es` JOIN `sessions` `s` ON `s`.`workout_template_id` = `es`.`workout_template_id`
  WHERE `s`.`id` = `session_exercises`.`session_id` AND `es`.`exercise_id` = `session_exercises`.`exercise_id`
)
WHERE `prescription` IS NOT NULL
  AND (
    SELECT count(*) FROM `exercise_slots` `es` JOIN `sessions` `s` ON `s`.`workout_template_id` = `es`.`workout_template_id`
    WHERE `s`.`id` = `session_exercises`.`session_id` AND `es`.`exercise_id` = `session_exercises`.`exercise_id`
  ) = 1
  AND (
    SELECT count(*) FROM `session_exercises` `o`
    WHERE `o`.`session_id` = `session_exercises`.`session_id` AND `o`.`exercise_id` = `session_exercises`.`exercise_id` AND `o`.`prescription` IS NOT NULL
  ) = 1;
