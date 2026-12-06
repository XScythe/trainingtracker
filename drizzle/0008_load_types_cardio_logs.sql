CREATE TABLE `cardio_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`position` integer NOT NULL,
	`exercise_id` text NOT NULL,
	`duration_seconds` integer NOT NULL,
	`distance_km` real,
	`intensity` text NOT NULL,
	`recorded_at` integer NOT NULL,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `cardio_logs_session` ON `cardio_logs` (`session_id`,`position`);--> statement-breakpoint
ALTER TABLE `session_exercises` ADD `unilateral` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `set_logs` ADD `side` text;