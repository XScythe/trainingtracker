ALTER TABLE `sessions` ADD `rest_started_at` integer;--> statement-breakpoint
ALTER TABLE `sessions` ADD `rest_reason` text;--> statement-breakpoint
ALTER TABLE `settings` ADD `adapt_rest` integer;--> statement-breakpoint
ALTER TABLE `settings` ADD `rest_vibration` integer;--> statement-breakpoint
ALTER TABLE `settings` ADD `rest_sound` integer;