CREATE TABLE `weigh_ins` (
	`id` text PRIMARY KEY NOT NULL,
	`weight_kg` real NOT NULL,
	`recorded_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `weigh_ins_recorded_at` ON `weigh_ins` (`recorded_at`);