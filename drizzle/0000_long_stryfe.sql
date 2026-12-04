CREATE TABLE `settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`weight_unit` text,
	CONSTRAINT "settings_singleton" CHECK("settings"."id" = 1)
);
