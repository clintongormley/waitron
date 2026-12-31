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
	`created_by` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`wanted_zone_id`) REFERENCES `floor_zones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tab_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "bookings_chosen_by_ck" CHECK("bookings"."chosen_by" in ('person', 'waitron')),
	CONSTRAINT "bookings_party_size_ck" CHECK("bookings"."party_size" > 0),
	CONSTRAINT "bookings_status_ck" CHECK("bookings"."status" in ('booked', 'seated', 'completed', 'no_show', 'cancelled'))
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
CREATE UNIQUE INDEX `booking_profiles_department_name_key` ON `booking_profiles` (`department_id`,`name`);