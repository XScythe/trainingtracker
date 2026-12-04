CREATE TABLE `gym_profiles` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`equipment` text NOT NULL,
	`barbell_kg` real NOT NULL,
	`plates` text NOT NULL,
	`dumbbell_increment_kg` real NOT NULL,
	`dumbbell_max_kg` real NOT NULL,
	`machine_stack_step_kg` real NOT NULL,
	`machine_stack_max_kg` real NOT NULL,
	`active` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `gym_profiles_one_active` ON `gym_profiles` (`active`) WHERE "gym_profiles"."active" = 1;