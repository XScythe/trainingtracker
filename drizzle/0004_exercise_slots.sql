CREATE TABLE `exercise_slots` (
	`id` text PRIMARY KEY NOT NULL,
	`workout_template_id` text NOT NULL,
	`position` integer NOT NULL,
	`exercise_id` text NOT NULL,
	`sets` integer NOT NULL,
	`prescribed_for` text NOT NULL,
	`target_min` real NOT NULL,
	`target_max` real NOT NULL,
	`rir` integer,
	`rest_seconds` integer NOT NULL,
	`load_kg` real,
	FOREIGN KEY (`workout_template_id`) REFERENCES `workout_templates`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `exercise_slots_template` ON `exercise_slots` (`workout_template_id`,`position`);