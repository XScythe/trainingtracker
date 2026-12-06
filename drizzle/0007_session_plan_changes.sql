ALTER TABLE `session_exercises` ADD `status` text DEFAULT 'active' NOT NULL;--> statement-breakpoint
ALTER TABLE `session_exercises` ADD `exercise_slot_id` text;