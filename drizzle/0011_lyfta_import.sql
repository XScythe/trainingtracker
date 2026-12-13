CREATE TABLE `exercise_mappings` (
	`source` text NOT NULL,
	`name` text NOT NULL,
	`exercise_id` text NOT NULL,
	PRIMARY KEY(`source`, `name`)
);
--> statement-breakpoint
ALTER TABLE `cardio_logs` ADD `source_ordinal` integer;--> statement-breakpoint
ALTER TABLE `cardio_logs` ADD `source_superset_id` text;--> statement-breakpoint
ALTER TABLE `sessions` ADD `source_started_at` text;--> statement-breakpoint
ALTER TABLE `set_logs` ADD `source_ordinal` integer;--> statement-breakpoint
ALTER TABLE `set_logs` ADD `source_superset_id` text;