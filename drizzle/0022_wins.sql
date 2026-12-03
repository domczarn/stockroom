-- Community wins (the Worker also creates these on first use, so this is optional to run).
CREATE TABLE IF NOT EXISTS `win_posts` (`id` text PRIMARY KEY NOT NULL, `user_id` text NOT NULL, `kind` text NOT NULL, `body` text NOT NULL DEFAULT '',
  `headline` text NOT NULL DEFAULT '', `amount` integer, `cur` text NOT NULL DEFAULT '£', `platform` text NOT NULL DEFAULT '', `verified` integer NOT NULL DEFAULT 0,
  `trade_id` text NOT NULL DEFAULT '', `pips` integer NOT NULL DEFAULT 0, `comments` integer NOT NULL DEFAULT 0, `hidden` integer NOT NULL DEFAULT 0, `created_at` text NOT NULL);
CREATE INDEX IF NOT EXISTS `win_posts_created` ON `win_posts` (`created_at`);
CREATE INDEX IF NOT EXISTS `win_posts_user` ON `win_posts` (`user_id`, `created_at`);
CREATE TABLE IF NOT EXISTS `win_pips` (`post_id` text NOT NULL, `user_id` text NOT NULL, `created_at` text NOT NULL, PRIMARY KEY (`post_id`, `user_id`));
CREATE TABLE IF NOT EXISTS `win_comments` (`id` text PRIMARY KEY NOT NULL, `post_id` text NOT NULL, `user_id` text NOT NULL, `body` text NOT NULL, `hidden` integer NOT NULL DEFAULT 0, `created_at` text NOT NULL);
CREATE INDEX IF NOT EXISTS `win_comments_post` ON `win_comments` (`post_id`, `created_at`);
CREATE TABLE IF NOT EXISTS `win_reports` (`post_id` text NOT NULL, `comment_id` text NOT NULL DEFAULT '', `user_id` text NOT NULL, `created_at` text NOT NULL, PRIMARY KEY (`post_id`, `comment_id`, `user_id`));
