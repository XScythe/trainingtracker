CREATE TABLE `exercise_mappings` (
	`source` text NOT NULL,
	`name` text NOT NULL,
	`exercise_id` text NOT NULL,
	PRIMARY KEY(`source`, `name`)
);
