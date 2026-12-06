CREATE TABLE `session_exercises` (
	`id` text PRIMARY KEY NOT NULL,
	`session_id` text NOT NULL,
	`position` integer NOT NULL,
	`exercise_id` text NOT NULL,
	`load_type` text NOT NULL,
	`superset_id` text,
	`prescription` text,
	FOREIGN KEY (`session_id`) REFERENCES `sessions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `session_exercises_session` ON `session_exercises` (`session_id`,`position`);--> statement-breakpoint
CREATE TABLE `set_logs` (
	`id` text PRIMARY KEY NOT NULL,
	`session_exercise_id` text NOT NULL,
	`position` integer NOT NULL,
	`set_type` text NOT NULL,
	`measure` text NOT NULL,
	`amount` real NOT NULL,
	`load_kg` real,
	`rir` integer,
	`recorded_at` integer NOT NULL,
	FOREIGN KEY (`session_exercise_id`) REFERENCES `session_exercises`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `set_logs_session_exercise` ON `set_logs` (`session_exercise_id`,`position`);--> statement-breakpoint
ALTER TABLE `sessions` ADD `title` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `sessions` ADD `ended_at` integer;--> statement-breakpoint
-- Sessions recorded before this migration are past Sessions: they end when they started.
UPDATE `sessions` SET `ended_at` = `started_at`;--> statement-breakpoint
CREATE UNIQUE INDEX `sessions_one_unfinished` ON `sessions` (("ended_at" IS NULL)) WHERE "sessions"."ended_at" IS NULL;