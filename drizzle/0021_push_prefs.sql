-- Which push alerts someone wants, their quiet hours and time zone.
CREATE TABLE IF NOT EXISTS `push_prefs` (
	`owner_id` text PRIMARY KEY NOT NULL,
	`prefs` text NOT NULL,
	`updated_at` text NOT NULL
);
