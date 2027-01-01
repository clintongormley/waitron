CREATE TABLE `booking_tables` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`table_id` text,
	`table_label` text,
	`position` integer NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`table_id`) REFERENCES `dining_tables`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `booking_tables_table_idx` ON `booking_tables` (`table_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `booking_tables_booking_table_key` ON `booking_tables` (`booking_id`,`table_id`);--> statement-breakpoint
CREATE TABLE `bookings` (
	`id` text PRIMARY KEY NOT NULL,
	`department_id` text NOT NULL,
	`business_day` text NOT NULL,
	`arrives_at` text NOT NULL,
	`until_at` text NOT NULL,
	`until_set` integer DEFAULT false NOT NULL,
	`booking_date` text NOT NULL,
	`booking_time` text NOT NULL,
	`party_size` integer NOT NULL,
	`contact_name` text NOT NULL,
	`contact_phone` text,
	`notes` text,
	`chosen_by` text DEFAULT 'person' NOT NULL,
	`wanted_zone_id` text,
	`tab_id` text,
	`status` text DEFAULT 'booked' NOT NULL,
	`source` text DEFAULT 'staff' NOT NULL,
	`email` text,
	`language` text,
	`allergens` text,
	`open_ended` integer DEFAULT false NOT NULL,
	`asks` text,
	`asks_limit` integer,
	`answered_by` text,
	`created_by` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`answered_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`wanted_zone_id`) REFERENCES `floor_zones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tab_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "bookings_chosen_by_ck" CHECK("bookings"."chosen_by" in ('person', 'waitron')),
	CONSTRAINT "bookings_party_size_ck" CHECK("bookings"."party_size" > 0),
	CONSTRAINT "bookings_status_ck" CHECK("bookings"."status" in ('booked', 'seated', 'completed', 'no_show', 'cancelled', 'requested', 'declined', 'withdrawn', 'missed')),
	CONSTRAINT "bookings_source_ck" CHECK("bookings"."source" in ('staff', 'online')),
	CONSTRAINT "bookings_allergens_ck" CHECK(json_valid("bookings"."allergens") and json_type("bookings"."allergens") = 'array'),
	CONSTRAINT "bookings_asks_ck" CHECK("bookings"."asks" in ('partySize', 'notice', 'always')),
	CONSTRAINT "bookings_asks_limit_ck" CHECK(("bookings"."asks_limit" is not null) = ("bookings"."asks" is not null and "bookings"."asks" in ('partySize', 'notice'))),
	CONSTRAINT "bookings_created_by_ck" CHECK("bookings"."source" = 'online' or "bookings"."created_by" is not null)
);
--> statement-breakpoint
CREATE INDEX `bookings_date_idx` ON `bookings` (`business_day`,`arrives_at`,`id`);--> statement-breakpoint
CREATE INDEX `bookings_status_date_time_idx` ON `bookings` (`status`,`booking_date`,`booking_time`);--> statement-breakpoint
CREATE TABLE `booking_advances` (
	`id` text PRIMARY KEY NOT NULL,
	`booking_id` text NOT NULL,
	`advance_sale_id` text NOT NULL,
	`recorded_by` text NOT NULL,
	`submission_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`advance_sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`recorded_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `booking_advances_booking_idx` ON `booking_advances` (`booking_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `booking_advances_advance_sale_key` ON `booking_advances` (`advance_sale_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `booking_advances_submission_key` ON `booking_advances` (`submission_id`);--> statement-breakpoint
CREATE TABLE `booking_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`department_id` text NOT NULL,
	`name` text NOT NULL,
	`colour` text NOT NULL,
	`arrivals` text NOT NULL,
	`largest_party` integer,
	`zones` text,
	`accept` text NOT NULL,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "booking_profiles_name_ck" CHECK(trim("booking_profiles"."name") <> ''),
	CONSTRAINT "booking_profiles_colour_ck" CHECK("booking_profiles"."colour" in ('red', 'orange', 'amber', 'yellow', 'lime', 'green', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'purple', 'magenta', 'pink', 'brown', 'grey')),
	CONSTRAINT "booking_profiles_arrivals_ck" CHECK(json_valid("booking_profiles"."arrivals") and json_type("booking_profiles"."arrivals") = 'object'),
	CONSTRAINT "booking_profiles_largest_party_ck" CHECK("booking_profiles"."largest_party" between 1 and 20),
	CONSTRAINT "booking_profiles_zones_ck" CHECK(json_valid("booking_profiles"."zones") and json_type("booking_profiles"."zones") = 'array'),
	CONSTRAINT "booking_profiles_accept_ck" CHECK(json_valid("booking_profiles"."accept") and json_type("booking_profiles"."accept") = 'object')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `booking_profiles_department_name_key` ON `booking_profiles` (`department_id`,`name`);--> statement-breakpoint
CREATE TABLE `booking_paint_blocks` (
	`id` text PRIMARY KEY NOT NULL,
	`day_id` text NOT NULL,
	`profile_id` text NOT NULL,
	`starts_at` text NOT NULL,
	`ends_at` text NOT NULL,
	FOREIGN KEY (`day_id`) REFERENCES `booking_paint_days`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`profile_id`) REFERENCES `booking_profiles`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "booking_paint_blocks_step_ck" CHECK(substr("booking_paint_blocks"."starts_at", 4, 2) in ('00', '15', '30', '45') and substr("booking_paint_blocks"."ends_at", 4, 2) in ('00', '15', '30', '45'))
);
--> statement-breakpoint
CREATE INDEX `booking_paint_blocks_day_idx` ON `booking_paint_blocks` (`day_id`,`starts_at`);--> statement-breakpoint
CREATE TABLE `booking_paint_days` (
	`id` text PRIMARY KEY NOT NULL,
	`department_id` text NOT NULL,
	`season_id` text,
	`weekday` integer,
	`special_day_date_id` text,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`season_id`) REFERENCES `seasons`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`special_day_date_id`) REFERENCES `special_day_dates`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "booking_paint_days_one_day_ck" CHECK(("booking_paint_days"."season_id" is null) <> ("booking_paint_days"."special_day_date_id" is null) and ("booking_paint_days"."season_id" is null) = ("booking_paint_days"."weekday" is null)),
	CONSTRAINT "booking_paint_days_weekday_ck" CHECK("booking_paint_days"."weekday" is null or "booking_paint_days"."weekday" between 0 and 6)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `booking_paint_days_season_key` ON `booking_paint_days` (`department_id`,`season_id`,`weekday`) WHERE "booking_paint_days"."season_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `booking_paint_days_date_key` ON `booking_paint_days` (`department_id`,`special_day_date_id`) WHERE "booking_paint_days"."special_day_date_id" is not null;