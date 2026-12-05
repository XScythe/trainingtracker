CREATE TABLE `custom_exercises` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`movement_pattern` text NOT NULL,
	`primary_muscles` text NOT NULL,
	`secondary_muscles` text NOT NULL,
	`equipment` text,
	`required_equipment` text NOT NULL,
	`load_type` text NOT NULL,
	`unilateral` integer NOT NULL,
	`notes` text DEFAULT '' NOT NULL,
	`photo_uri` text
);
--> statement-breakpoint
CREATE TABLE `excluded_exercises` (
	`exercise_id` text PRIMARY KEY NOT NULL
);
--> statement-breakpoint
CREATE TABLE `exercise_overrides` (
	`exercise_id` text PRIMARY KEY NOT NULL,
	`metadata` text NOT NULL
);
