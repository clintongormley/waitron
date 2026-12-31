CREATE TABLE `activity_log` (
	`id` text PRIMARY KEY NOT NULL,
	`at` text NOT NULL,
	`kind` text NOT NULL,
	`subject_kind` text NOT NULL,
	`subject_id` text NOT NULL,
	`person_id` text,
	`device_id` text,
	`data` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `activity_log_subject_idx` ON `activity_log` (`subject_kind`,`subject_id`);--> statement-breakpoint
CREATE INDEX `activity_log_kind_at_idx` ON `activity_log` (`kind`,`at`);--> statement-breakpoint
CREATE INDEX `activity_log_at_idx` ON `activity_log` (`at`);--> statement-breakpoint
CREATE INDEX `activity_log_person_at_idx` ON `activity_log` (`person_id`,`at`);--> statement-breakpoint
CREATE TABLE `day_cutover_changes` (
	`effective_business_day` text PRIMARY KEY NOT NULL,
	`day_cutover` text NOT NULL,
	CONSTRAINT "day_cutover_changes_date_ck" CHECK(length("day_cutover_changes"."effective_business_day") = 10 and "day_cutover_changes"."effective_business_day" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "day_cutover_changes_time_ck" CHECK(length("day_cutover_changes"."day_cutover") = 8 and "day_cutover_changes"."day_cutover" glob '[0-2][0-9]:[0-5][0-9]:00' and substr("day_cutover_changes"."day_cutover", 1, 2) <= '23')
);
--> statement-breakpoint
CREATE TABLE `day_reports` (
	`end_at` text PRIMARY KEY NOT NULL,
	`written_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `returned_rows` (
	`row_id` text PRIMARY KEY NOT NULL,
	`returned_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `returned_rows_returned_at_idx` ON `returned_rows` (`returned_at`);--> statement-breakpoint
CREATE TABLE `settings` (
	`module` text PRIMARY KEY NOT NULL,
	`version` integer NOT NULL,
	`revision` integer NOT NULL,
	`doc` text NOT NULL,
	`updated_at` text NOT NULL,
	`updated_by` text,
	FOREIGN KEY (`updated_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "settings_module_ck" CHECK("settings"."module" glob '[a-z]*' and "settings"."module" not glob '*[^a-z0-9_]*'),
	CONSTRAINT "settings_version_ck" CHECK("settings"."version" >= 1),
	CONSTRAINT "settings_revision_ck" CHECK("settings"."revision" >= 1),
	CONSTRAINT "settings_doc_ck" CHECK(case when json_valid("settings"."doc") then json_type("settings"."doc") = 'object' else 0 end)
);
--> statement-breakpoint
CREATE TABLE `table_types` (
	`id` text PRIMARY KEY NOT NULL,
	`department_id` text NOT NULL,
	`name` text NOT NULL,
	`seats` integer NOT NULL,
	`lost_per_side` integer NOT NULL,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "table_types_name_ck" CHECK(trim("table_types"."name") <> ''),
	CONSTRAINT "table_types_seats_ck" CHECK("table_types"."seats" between 1 and 999),
	CONSTRAINT "table_types_lost_per_side_ck" CHECK("table_types"."lost_per_side" between 0 and 99)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `table_types_name_key` ON `table_types` (`department_id`,`name`);--> statement-breakpoint
CREATE TABLE `taxpayer` (
	`id` integer PRIMARY KEY NOT NULL,
	`country` text NOT NULL,
	`tax_id` text NOT NULL,
	`legal_name` text NOT NULL,
	`taxpayer_domicile` text,
	`created_at` text NOT NULL,
	CONSTRAINT "taxpayer_singleton_ck" CHECK("taxpayer"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `nodes` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`filing_module` text,
	`tax_module` text,
	`public_key` text,
	`endorsement` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `invoice_series` (
	`id` text PRIMARY KEY NOT NULL,
	`node_id` text NOT NULL,
	`code` text NOT NULL,
	`purpose` text DEFAULT 'standard' NOT NULL,
	`retired_at` text,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "invoice_series_purpose_ck" CHECK("invoice_series"."purpose" in ('standard', 'full', 'corrective', 'full_corrective')),
	CONSTRAINT "invoice_series_code_ck" CHECK("invoice_series"."code" <> '')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoice_series_node_code_key` ON `invoice_series` (`node_id`,`code`);--> statement-breakpoint
CREATE TABLE `bill_departures` (
	`kind` text DEFAULT 'move' NOT NULL,
	`number` integer PRIMARY KEY NOT NULL,
	`bill_id` text NOT NULL,
	`party_id` text NOT NULL,
	FOREIGN KEY (`bill_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "bill_departures_kind_ck" CHECK("bill_departures"."kind" in ('move', 'last_move', 'settlement'))
);
--> statement-breakpoint
CREATE INDEX `bill_departures_party_idx` ON `bill_departures` (`party_id`,`number`);--> statement-breakpoint
CREATE TABLE `bill_ordered_periods` (
	`bill_id` text NOT NULL,
	`occurrence_key` text NOT NULL,
	PRIMARY KEY(`bill_id`, `occurrence_key`),
	FOREIGN KEY (`bill_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `collection_schedule` (
	`order_id` text PRIMARY KEY NOT NULL,
	`wanted_at` text NOT NULL,
	`counted_at` text NOT NULL,
	`prepare_at` text NOT NULL,
	`released_at` text,
	`cancelled_at` text,
	`name` text NOT NULL,
	`email` text NOT NULL,
	`language` text NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `collection_schedule_prepare_idx` ON `collection_schedule` (`prepare_at`);--> statement-breakpoint
CREATE TABLE `working_order_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`working_order_id` text NOT NULL,
	`line_no` integer NOT NULL,
	`name` text NOT NULL,
	`product_id` text,
	`variant_name` text,
	`variant_descriptions` text,
	`variant_kitchen_name` text,
	`kitchen_name` text,
	`descriptions` text NOT NULL,
	`option_snapshots` text DEFAULT '[]' NOT NULL,
	`unit_name` text,
	`unit_precision` integer,
	`count_as_portions` integer DEFAULT true NOT NULL,
	`quantity` integer NOT NULL,
	`price_quantity` integer DEFAULT 1000 NOT NULL,
	`unit_price_gross` integer NOT NULL,
	`line_total` integer NOT NULL,
	`category` text,
	`served_at` text,
	`last_served_at` text,
	`served_quantity` integer DEFAULT 0 NOT NULL,
	`course_id` text,
	`make_at_station_id` text,
	`parent_line_id` text,
	`split_from` text,
	`note` text,
	`sent_at` text,
	`extra_list_id` text,
	`classification` text,
	`group_id` text,
	`credited_to` text,
	`phone_id` text,
	`list_unit_price_gross` integer,
	`a_la_carte_unit_price` integer,
	`counts_as_course_id` text,
	`menu_item_id` text,
	`menu_id` text,
	`menu_name` text,
	`menu_version_id` text,
	`offer_department_id` text,
	`department_name` text,
	`unit_id` text,
	`sold_in_each` integer,
	`hardware_unit` text,
	`late_period_name` text,
	`late_period_id` text,
	`late_station_id` text,
	`late_confirmed_by` text,
	`sent_nutrition` text,
	`offer_unit_name` text,
	`offer_unit_precision` integer,
	`offer_category_name` text,
	`cohort_id` text,
	`cohort_ordinal` integer,
	`whole_portion` integer,
	`set_menu_role` text,
	`set_menu_id` text,
	`set_menu_version_id` text,
	`set_menu_line_id` text,
	`set_menu_place` integer,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`group_id`) REFERENCES `order_groups`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`course_id`) REFERENCES `kitchen_courses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`make_at_station_id`) REFERENCES `kitchen_stations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`parent_line_id`) REFERENCES `working_order_lines`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`menu_item_id`) REFERENCES `menu_items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`menu_version_id`) REFERENCES `menu_versions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`late_station_id`) REFERENCES `kitchen_stations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`late_confirmed_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`credited_to`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`set_menu_id`) REFERENCES `menus`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`set_menu_version_id`) REFERENCES `menu_versions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`set_menu_line_id`) REFERENCES `working_order_lines`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "working_order_lines_unit_precision_ck" CHECK("working_order_lines"."unit_precision" is null or "working_order_lines"."unit_precision" between 0 and 3),
	CONSTRAINT "working_order_lines_quantity_ck" CHECK("working_order_lines"."quantity" <> 0),
	CONSTRAINT "working_order_lines_price_quantity_ck" CHECK("working_order_lines"."price_quantity" > 0),
	CONSTRAINT "working_order_lines_line_no_ck" CHECK("working_order_lines"."line_no" >= 1),
	CONSTRAINT "working_order_lines_a_la_carte_price_ck" CHECK("working_order_lines"."a_la_carte_unit_price" is null or "working_order_lines"."a_la_carte_unit_price" >= 0),
	CONSTRAINT "working_order_lines_set_menu_role_ck" CHECK("working_order_lines"."set_menu_role" in ('set_menu', 'dish')),
	CONSTRAINT "working_order_lines_set_menu_ck" CHECK(("working_order_lines"."set_menu_role" is null
          and ("working_order_lines"."set_menu_id" is null or ("working_order_lines"."parent_line_id" is null and "working_order_lines"."menu_item_id" is not null))
          and "working_order_lines"."set_menu_version_id" is null
          and "working_order_lines"."set_menu_line_id" is null and "working_order_lines"."set_menu_place" is null)
        or ("working_order_lines"."set_menu_role" is 'set_menu'
          and "working_order_lines"."set_menu_id" is not null and "working_order_lines"."set_menu_version_id" is not null
          and "working_order_lines"."product_id" is null and "working_order_lines"."menu_item_id" is null and "working_order_lines"."parent_line_id" is null
          and "working_order_lines"."course_id" is null and "working_order_lines"."group_id" is null and "working_order_lines"."cohort_id" is null
          and "working_order_lines"."set_menu_line_id" is null and "working_order_lines"."set_menu_place" is null)
        or ("working_order_lines"."set_menu_role" is 'dish'
          and "working_order_lines"."menu_item_id" is not null
          and "working_order_lines"."set_menu_place" is not null and "working_order_lines"."counts_as_course_id" is not null
          and "working_order_lines"."parent_line_id" is null and "working_order_lines"."set_menu_version_id" is null)),
	CONSTRAINT "working_order_lines_cohort_ck" CHECK(("working_order_lines"."cohort_id" is null and "working_order_lines"."cohort_ordinal" is null and "working_order_lines"."whole_portion" is null)
        or ("working_order_lines"."cohort_id" is not null and "working_order_lines"."cohort_ordinal" is not null
          and "working_order_lines"."cohort_ordinal" >= 1 and "working_order_lines"."whole_portion" is not null
          and "working_order_lines"."parent_line_id" is null)),
	CONSTRAINT "working_order_lines_hardware_unit_ck" CHECK("working_order_lines"."hardware_unit" in ('kg', 'g', 'mg', 'l', 'ml')),
	CONSTRAINT "working_order_lines_offer_unit_precision_ck" CHECK("working_order_lines"."offer_unit_precision" between 0 and 3),
	CONSTRAINT "working_order_lines_context_ck" CHECK(("working_order_lines"."menu_id" is null) = ("working_order_lines"."menu_item_id" is null)
        and ("working_order_lines"."menu_name" is null) = ("working_order_lines"."menu_item_id" is null)
        and ("working_order_lines"."offer_department_id" is null) = ("working_order_lines"."menu_item_id" is null)
        and ("working_order_lines"."department_name" is null) = ("working_order_lines"."menu_item_id" is null)
        and ("working_order_lines"."unit_id" is null) = ("working_order_lines"."menu_item_id" is null)
        and ("working_order_lines"."sold_in_each" is null) = ("working_order_lines"."menu_item_id" is null)
        and ("working_order_lines"."offer_unit_name" is null) = ("working_order_lines"."menu_item_id" is null)
        and ("working_order_lines"."offer_unit_precision" is null) = ("working_order_lines"."menu_item_id" is null)
        and ("working_order_lines"."offer_category_name" is null) = ("working_order_lines"."menu_item_id" is null))
);
--> statement-breakpoint
CREATE INDEX `working_order_lines_group_idx` ON `working_order_lines` (`group_id`);--> statement-breakpoint
CREATE INDEX `working_order_lines_parent_idx` ON `working_order_lines` (`parent_line_id`);--> statement-breakpoint
CREATE INDEX `working_order_lines_order_idx` ON `working_order_lines` (`working_order_id`);--> statement-breakpoint
CREATE INDEX `working_order_lines_course_idx` ON `working_order_lines` (`course_id`);--> statement-breakpoint
CREATE INDEX `working_order_lines_set_menu_line_idx` ON `working_order_lines` (`set_menu_line_id`) WHERE "working_order_lines"."set_menu_line_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `working_order_lines_cohort_ordinal_key` ON `working_order_lines` (`cohort_id`,`cohort_ordinal`);--> statement-breakpoint
CREATE UNIQUE INDEX `working_order_lines_line_no_key` ON `working_order_lines` (`working_order_id`,`line_no`);--> statement-breakpoint
CREATE TABLE `working_orders` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`device_id` text,
	`node_id` text,
	`order_number` integer NOT NULL,
	`label` text,
	`status` text DEFAULT 'open' NOT NULL,
	`unplaced` integer DEFAULT false NOT NULL,
	`parked_at` text,
	`parked_by` text,
	`opened_at` text NOT NULL,
	`trusted_opened_at` text,
	`before_restore` integer DEFAULT false NOT NULL,
	`copied_fingerprint` text,
	`settled_at` text,
	`delivery_table_id` text,
	`delivery_table_label` text,
	`collected_at` text,
	`revision` integer DEFAULT 0 NOT NULL,
	`invoice_type` text DEFAULT 'F2' NOT NULL,
	`recipient_tax_id` text,
	`recipient_legal_name` text,
	`recipient_address` text,
	`recipient_country_code` text,
	`recipient_identifier_type` text,
	`recipient_identifier_country_code` text,
	`invoice_delivery` text,
	`receipt_locale` text,
	`party_id` text,
	`merged_into_bill_id` text,
	`allergy_answer` text,
	`allergy_answered_by_customer` integer DEFAULT false NOT NULL,
	`allergy_answered_by` text,
	`allergy_answered_at` text,
	`bill_number` integer,
	`bill_name` text,
	`editor_id` text,
	`editor_version` integer DEFAULT 0 NOT NULL,
	`dining` text NOT NULL,
	`zone_id` text,
	`department_id` text,
	`service_mode` text,
	`items_paid_from` text,
	`set_menus_exact` integer DEFAULT true NOT NULL,
	`reopened_from` text,
	`kitchen_ticketed` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`delivery_table_id`) REFERENCES `dining_tables`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`editor_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`merged_into_bill_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`items_paid_from`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`reopened_from`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`parked_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`allergy_answered_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`zone_id`) REFERENCES `floor_zones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "working_orders_bill_number_ck" CHECK("working_orders"."bill_number" is null or ("working_orders"."party_id" is not null and typeof("working_orders"."bill_number") = 'integer' and "working_orders"."bill_number" >= 1)),
	CONSTRAINT "working_orders_bill_name_ck" CHECK("working_orders"."bill_name" is null or (length("working_orders"."bill_name") between 1 and 40 and "working_orders"."bill_name" = trim("working_orders"."bill_name"))),
	CONSTRAINT "working_orders_delivery_table_label_ck" CHECK("working_orders"."delivery_table_label" is null or trim("working_orders"."delivery_table_label") <> ''),
	CONSTRAINT "working_orders_editor_version_ck" CHECK("working_orders"."editor_version" >= 0),
	CONSTRAINT "working_orders_allergy_answer_ck" CHECK("working_orders"."allergy_answer" in ('none', 'allergies')),
	CONSTRAINT "working_orders_allergy_answered_ck" CHECK(("working_orders"."allergy_answer" is null and "working_orders"."allergy_answered_by" is null and "working_orders"."allergy_answered_at" is null and "working_orders"."allergy_answered_by_customer" = 0)
          or ("working_orders"."allergy_answer" is not null and "working_orders"."allergy_answered_at" is not null
              and "working_orders"."allergy_answered_by_customer" = ("working_orders"."allergy_answered_by" is null))),
	CONSTRAINT "working_orders_status_ck" CHECK("working_orders"."status" in ('open', 'placed', 'settled', 'abandoned')),
	CONSTRAINT "working_orders_dining_ck" CHECK("working_orders"."dining" in ('eat_in', 'takeaway')),
	CONSTRAINT "working_orders_service_mode_ck" CHECK("working_orders"."service_mode" is null or "working_orders"."service_mode" in ('table_tab','prepay','ticket_then_pay')),
	CONSTRAINT "working_orders_service_context_ck" CHECK(("working_orders"."zone_id" is null and "working_orders"."department_id" is null and "working_orders"."service_mode" is null)
        or ("working_orders"."zone_id" is not null and "working_orders"."department_id" is not null and "working_orders"."service_mode" is not null)),
	CONSTRAINT "working_orders_source_ck" CHECK("working_orders"."source" in ('device', 'dashboard', 'fiscal_filing', 'payment_check', 'kitchen_timer', 'demo_seed', 'readiness_test', 'operator_script', 'business_day_close', 'handover_return', 'customer')),
	CONSTRAINT "working_orders_source_device_ck" CHECK(("working_orders"."source" = 'device') = ("working_orders"."device_id" is not null)),
	CONSTRAINT "working_orders_settled_at_ck" CHECK(("working_orders"."status" = 'settled') = ("working_orders"."settled_at" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `working_orders_party_bill_number_key` ON `working_orders` (`party_id`,`bill_number`) WHERE "working_orders"."bill_number" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `working_orders_order_number_key` ON `working_orders` (`order_number`);--> statement-breakpoint
CREATE INDEX `working_orders_uncollected_idx` ON `working_orders` (`id`) WHERE "working_orders"."collected_at" is null and "working_orders"."status" <> 'abandoned' and "working_orders"."kitchen_ticketed" = 1;--> statement-breakpoint
CREATE INDEX `working_orders_status_idx` ON `working_orders` (`status`);--> statement-breakpoint
CREATE INDEX `working_orders_opened_at_idx` ON `working_orders` (`opened_at`);--> statement-breakpoint
CREATE INDEX `working_orders_trusted_opened_at_idx` ON `working_orders` (`trusted_opened_at`);--> statement-breakpoint
CREATE INDEX `working_orders_party_idx` ON `working_orders` (`party_id`);--> statement-breakpoint
CREATE INDEX `working_orders_merged_into_bill_idx` ON `working_orders` (`merged_into_bill_id`) WHERE "working_orders"."merged_into_bill_id" is not null;--> statement-breakpoint
CREATE INDEX `working_orders_items_paid_from_idx` ON `working_orders` (`items_paid_from`);--> statement-breakpoint
CREATE UNIQUE INDEX `working_orders_reopened_from_key` ON `working_orders` (`reopened_from`) WHERE "working_orders"."reopened_from" is not null;--> statement-breakpoint
CREATE TABLE `bill_set_menu_copies` (
	`working_order_id` text NOT NULL,
	`set_menu_id` text NOT NULL,
	`menu_version_id` text NOT NULL,
	PRIMARY KEY(`working_order_id`, `set_menu_id`, `menu_version_id`),
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`set_menu_id`) REFERENCES `menus`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`menu_version_id`) REFERENCES `menu_versions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `order_amendments` (
	`id` text PRIMARY KEY NOT NULL,
	`working_order_id` text NOT NULL,
	`sequence_no` integer NOT NULL,
	`kind` text NOT NULL,
	`actor_id` text,
	`reason` text,
	`captured_by_source` text NOT NULL,
	`captured_by_device_id` text,
	`captured_by_node_id` text NOT NULL,
	`event_at` text NOT NULL,
	`event_offset_minutes` integer NOT NULL,
	`entry_hash` text NOT NULL,
	`prev_entry_hash` text,
	`is_first_entry` integer NOT NULL,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`captured_by_device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`captured_by_node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`actor_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "order_amendments_actor_ck" CHECK("order_amendments"."actor_id" is not null or ("order_amendments"."kind" = 'order_placed'
          and "order_amendments"."captured_by_source" = 'business_day_close' and "order_amendments"."reason" is null)),
	CONSTRAINT "order_amendments_sequence_no_ck" CHECK("order_amendments"."sequence_no" > 0),
	CONSTRAINT "order_amendments_kind_ck" CHECK("order_amendments"."kind" in ('order_placed', 'order_cancelled')),
	CONSTRAINT "order_amendments_captured_by_source_ck" CHECK("order_amendments"."captured_by_source" in ('device', 'dashboard', 'fiscal_filing', 'payment_check', 'kitchen_timer', 'demo_seed', 'readiness_test', 'operator_script', 'business_day_close', 'handover_return')),
	CONSTRAINT "order_amendments_captured_by_source_device_ck" CHECK(("order_amendments"."captured_by_source" = 'device') = ("order_amendments"."captured_by_device_id" is not null)),
	CONSTRAINT "order_amendments_entry_hash_ck" CHECK(length("order_amendments"."entry_hash") = 64 and "order_amendments"."entry_hash" not glob '*[^0-9A-F]*'),
	CONSTRAINT "order_amendments_event_offset_ck" CHECK("order_amendments"."event_offset_minutes" between -840 and 840),
	CONSTRAINT "order_amendments_event_at_second_ck" CHECK("order_amendments"."event_at" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].000Z'),
	CONSTRAINT "order_amendments_chaining_ck" CHECK(("order_amendments"."is_first_entry" and "order_amendments"."prev_entry_hash" is null)
          or (not "order_amendments"."is_first_entry" and "order_amendments"."prev_entry_hash" is not null))
);
--> statement-breakpoint
CREATE INDEX `order_amendments_order_idx` ON `order_amendments` (`working_order_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `order_amendments_chain_position_key` ON `order_amendments` (`working_order_id`,`sequence_no`);--> statement-breakpoint
CREATE TABLE `order_events` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`at` text NOT NULL,
	`actor_id` text,
	`actor_device_id` text,
	`party_id` text,
	`group_id` text,
	`draft_id` text,
	`line_id` text,
	`from_order_id` text,
	`to_order_id` text,
	`from_person` text,
	`to_person` text,
	`detail` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`actor_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`actor_device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`group_id`) REFERENCES `order_groups`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`draft_id`) REFERENCES `order_drafts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`from_person`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`to_person`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "order_events_kind_ck" CHECK("order_events"."kind" in ('dish.moved', 'dish.cancelled', 'group.submitted', 'group.joined', 'group.fired', 'group.reordered', 'group.lines_moved', 'group.removed', 'draft.created', 'draft.taken_over', 'draft.submitted', 'draft.discarded', 'bill.closed')),
	CONSTRAINT "order_events_dish_ck" CHECK("order_events"."kind" not like 'dish.%' or (
        "order_events"."line_id" is not null and "order_events"."from_order_id" is not null and (
          ("order_events"."kind" = 'dish.moved' and "order_events"."to_order_id" is not null and "order_events"."to_order_id" <> "order_events"."from_order_id") or
          ("order_events"."kind" = 'dish.cancelled' and "order_events"."to_order_id" is null)
        )
      )),
	CONSTRAINT "order_events_group_ck" CHECK("order_events"."kind" not like 'group.%' or
        ("order_events"."party_id" is not null and case
          when json_extract("order_events"."detail", '$.source') is 'customer' then
            "order_events"."kind" in ('group.submitted', 'group.joined', 'group.removed')
            and "order_events"."actor_id" is null and "order_events"."actor_device_id" is null
          when json_extract("order_events"."detail", '$.source') is 'business_day_close' then
            "order_events"."kind" = 'group.removed'
            and "order_events"."actor_id" is null and "order_events"."actor_device_id" is null
          else ("order_events"."actor_id" is null) <> ("order_events"."actor_device_id" is null)
        end)),
	CONSTRAINT "order_events_bill_ck" CHECK("order_events"."kind" not like 'bill.%' or
        ("order_events"."from_order_id" is not null and "order_events"."actor_id" is null and "order_events"."actor_device_id" is null
          and "order_events"."from_person" is null and "order_events"."to_person" is null
          and json_extract("order_events"."detail", '$.source') is 'business_day_close')),
	CONSTRAINT "order_events_draft_ck" CHECK("order_events"."kind" not like 'draft.%' or
        ("order_events"."draft_id" is not null and "order_events"."to_person" is not null and (
          "order_events"."actor_id" is not null or
          ("order_events"."kind" = 'draft.discarded' and "order_events"."actor_device_id" is null and
           json_extract("order_events"."detail", '$.source') is 'business_day_close')
        )))
);
--> statement-breakpoint
CREATE INDEX `order_events_party_idx` ON `order_events` (`party_id`);--> statement-breakpoint
CREATE INDEX `order_events_group_idx` ON `order_events` (`group_id`);--> statement-breakpoint
CREATE INDEX `order_events_draft_idx` ON `order_events` (`draft_id`);--> statement-breakpoint
CREATE INDEX `order_events_line_idx` ON `order_events` (`line_id`);--> statement-breakpoint
CREATE INDEX `order_events_from_order_idx` ON `order_events` (`from_order_id`);--> statement-breakpoint
CREATE INDEX `order_events_bill_closed_idx` ON `order_events` (`at`,`from_order_id`) WHERE "order_events"."kind" = 'bill.closed';--> statement-breakpoint
CREATE TABLE `sale_line_dishes` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_line_id` text NOT NULL,
	`dish_line_id` text NOT NULL,
	FOREIGN KEY (`sale_line_id`) REFERENCES `sale_lines`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`dish_line_id`) REFERENCES `working_order_lines`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `sale_line_dishes_dish_line_idx` ON `sale_line_dishes` (`dish_line_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `sale_line_dishes_sale_line_dish_key` ON `sale_line_dishes` (`sale_line_id`,`dish_line_id`);--> statement-breakpoint
CREATE TABLE `dining_tables` (
	`id` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`short_name` text,
	`short_name_key` text,
	`zone_id` text NOT NULL,
	`created_at` text NOT NULL,
	`join_count` integer DEFAULT 0 NOT NULL,
	`order_code_generation` integer DEFAULT 0 NOT NULL,
	`order_code_hash` text,
	`calling_at` text,
	`on_my_way_at` text,
	`needs_clearing_since` text,
	`plan_table_id` text,
	`on_floor` integer DEFAULT false NOT NULL,
	`today_seats` integer,
	`today_fixed` integer DEFAULT false NOT NULL,
	`today_x` integer,
	`today_y` integer,
	`today_width` integer,
	`today_height` integer,
	`today_shape` text,
	`today_rotation` integer,
	`taken_off` integer DEFAULT false NOT NULL,
	`taken_off_at` text,
	`today_name` text,
	`merge_id` text,
	`merge_before_x` integer,
	`merge_before_y` integer,
	`merge_before_rotation` integer,
	FOREIGN KEY (`plan_table_id`) REFERENCES `floor_plan_tables`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`merge_id`) REFERENCES `table_merges`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`zone_id`) REFERENCES `floor_zones`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "dining_tables_merge_before_x_ck" CHECK("dining_tables"."merge_before_x" is null or "dining_tables"."merge_before_x" between 0 and 999),
	CONSTRAINT "dining_tables_merge_before_y_ck" CHECK("dining_tables"."merge_before_y" is null or "dining_tables"."merge_before_y" between 0 and 999),
	CONSTRAINT "dining_tables_merge_before_rotation_ck" CHECK("dining_tables"."merge_before_rotation" is null or ("dining_tables"."merge_before_rotation" between 0 and 345 and "dining_tables"."merge_before_rotation" % 15 = 0)),
	CONSTRAINT "dining_tables_merge_before_ck" CHECK(("dining_tables"."merge_id" is null) = ("dining_tables"."merge_before_x" is null) and ("dining_tables"."merge_id" is null) = ("dining_tables"."merge_before_y" is null) and ("dining_tables"."merge_id" is null) = ("dining_tables"."merge_before_rotation" is null)),
	CONSTRAINT "dining_tables_today_seats_ck" CHECK("dining_tables"."today_seats" is null or "dining_tables"."today_seats" between 0 and 999),
	CONSTRAINT "dining_tables_today_x_ck" CHECK("dining_tables"."today_x" is null or "dining_tables"."today_x" between 0 and 999),
	CONSTRAINT "dining_tables_today_y_ck" CHECK("dining_tables"."today_y" is null or "dining_tables"."today_y" between 0 and 999),
	CONSTRAINT "dining_tables_today_width_ck" CHECK("dining_tables"."today_width" is null or "dining_tables"."today_width" between 1 and 99),
	CONSTRAINT "dining_tables_today_height_ck" CHECK("dining_tables"."today_height" is null or "dining_tables"."today_height" between 1 and 99),
	CONSTRAINT "dining_tables_today_rotation_ck" CHECK("dining_tables"."today_rotation" is null or ("dining_tables"."today_rotation" between 0 and 345 and "dining_tables"."today_rotation" % 15 = 0)),
	CONSTRAINT "dining_tables_today_shape_ck" CHECK("dining_tables"."today_shape" in ('rect', 'round')),
	CONSTRAINT "dining_tables_today_placement_ck" CHECK(("dining_tables"."today_x" is null and "dining_tables"."today_y" is null and "dining_tables"."today_width" is null and "dining_tables"."today_height" is null and "dining_tables"."today_shape" is null and "dining_tables"."today_rotation" is null) or ("dining_tables"."today_x" is not null and "dining_tables"."today_y" is not null and "dining_tables"."today_width" is not null and "dining_tables"."today_height" is not null and "dining_tables"."today_shape" is not null and "dining_tables"."today_rotation" is not null)),
	CONSTRAINT "dining_tables_off_floor_ck" CHECK("dining_tables"."on_floor" = 1 or ("dining_tables"."today_seats" is null and "dining_tables"."today_fixed" = 0 and "dining_tables"."today_x" is null and "dining_tables"."today_y" is null and "dining_tables"."today_width" is null and "dining_tables"."today_height" is null and "dining_tables"."today_shape" is null and "dining_tables"."today_rotation" is null and "dining_tables"."taken_off" = 0 and "dining_tables"."today_name" is null and "dining_tables"."merge_id" is null)),
	CONSTRAINT "dining_tables_label_ck" CHECK(trim("dining_tables"."label") <> '')
);
--> statement-breakpoint
CREATE INDEX `dining_tables_merge_idx` ON `dining_tables` (`merge_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `dining_tables_order_code_hash_uq` ON `dining_tables` (`order_code_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `dining_tables_short_name_key_uq` ON `dining_tables` (`short_name_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `dining_tables_plan_table_key` ON `dining_tables` (`plan_table_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `dining_tables_label_key` ON `dining_tables` (`label`);--> statement-breakpoint
CREATE TABLE `floor_plan_placements` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`plan_table_id` text NOT NULL,
	`x` integer,
	`y` integer,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`shape` text,
	`rotation` integer,
	FOREIGN KEY (`plan_id`) REFERENCES `floor_plans`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`plan_table_id`) REFERENCES `floor_plan_tables`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "floor_plan_placements_x_ck" CHECK("floor_plan_placements"."x" is null or "floor_plan_placements"."x" between 0 and 999),
	CONSTRAINT "floor_plan_placements_y_ck" CHECK("floor_plan_placements"."y" is null or "floor_plan_placements"."y" between 0 and 999),
	CONSTRAINT "floor_plan_placements_width_ck" CHECK("floor_plan_placements"."width" is null or "floor_plan_placements"."width" between 1 and 99),
	CONSTRAINT "floor_plan_placements_height_ck" CHECK("floor_plan_placements"."height" is null or "floor_plan_placements"."height" between 1 and 99),
	CONSTRAINT "floor_plan_placements_rotation_ck" CHECK("floor_plan_placements"."rotation" is null or ("floor_plan_placements"."rotation" between 0 and 345 and "floor_plan_placements"."rotation" % 15 = 0)),
	CONSTRAINT "floor_plan_placements_shape_ck" CHECK("floor_plan_placements"."shape" in ('rect', 'round')),
	CONSTRAINT "floor_plan_placements_placement_ck" CHECK(("floor_plan_placements"."x" is null and "floor_plan_placements"."y" is null and "floor_plan_placements"."shape" is null and "floor_plan_placements"."rotation" is null) or ("floor_plan_placements"."x" is not null and "floor_plan_placements"."y" is not null and "floor_plan_placements"."shape" is not null and "floor_plan_placements"."rotation" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `floor_plan_placements_table_key` ON `floor_plan_placements` (`plan_id`,`plan_table_id`);--> statement-breakpoint
CREATE TABLE `floor_plan_sets` (
	`id` text PRIMARY KEY NOT NULL,
	`department_id` text NOT NULL,
	`name` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "floor_plan_sets_name_ck" CHECK(trim("floor_plan_sets"."name") <> '')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `floor_plan_sets_name_key` ON `floor_plan_sets` (`department_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `floor_plan_sets_one_default_key` ON `floor_plan_sets` (`department_id`) WHERE "floor_plan_sets"."is_default";--> statement-breakpoint
CREATE TABLE `floor_plan_tables` (
	`id` text PRIMARY KEY NOT NULL,
	`zone_id` text NOT NULL,
	`label` text NOT NULL,
	`short_name` text,
	`type_id` text,
	`seats` integer,
	`fixed` integer DEFAULT false NOT NULL,
	`part_of_table_id` text,
	FOREIGN KEY (`type_id`) REFERENCES `table_types`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`part_of_table_id`) REFERENCES `floor_plan_tables`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`zone_id`) REFERENCES `floor_zones`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "floor_plan_tables_label_ck" CHECK(trim("floor_plan_tables"."label") <> ''),
	CONSTRAINT "floor_plan_tables_seats_ck" CHECK("floor_plan_tables"."seats" is null or "floor_plan_tables"."seats" between 0 and 999),
	CONSTRAINT "floor_plan_tables_part_of_not_self_ck" CHECK("floor_plan_tables"."part_of_table_id" <> "floor_plan_tables"."id")
);
--> statement-breakpoint
CREATE INDEX `floor_plan_tables_part_of_idx` ON `floor_plan_tables` (`part_of_table_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `floor_plan_tables_zone_label_key` ON `floor_plan_tables` (`zone_id`,`label`);--> statement-breakpoint
CREATE TABLE `floor_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`zone_id` text NOT NULL,
	`set_id` text NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`saved_at` text NOT NULL,
	FOREIGN KEY (`zone_id`) REFERENCES `floor_zones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`set_id`) REFERENCES `floor_plan_sets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `floor_plans_set_zone_key` ON `floor_plans` (`set_id`,`zone_id`);--> statement-breakpoint
CREATE TABLE `floor_reset_tables` (
	`id` text PRIMARY KEY NOT NULL,
	`zone_id` text NOT NULL,
	`table_id` text,
	`label` text NOT NULL,
	`short_name` text,
	`seats` integer,
	`fixed` integer DEFAULT false NOT NULL,
	`x` integer,
	`y` integer,
	`width` integer,
	`height` integer,
	`shape` text,
	`rotation` integer,
	`remove` integer DEFAULT false NOT NULL,
	`pending` integer DEFAULT false NOT NULL,
	`plan_table_id` text,
	`placed` integer DEFAULT false NOT NULL,
	`ready_to_move` integer DEFAULT false NOT NULL,
	`taken_off` integer DEFAULT false NOT NULL,
	`part_of_reset_table_id` text,
	FOREIGN KEY (`plan_table_id`) REFERENCES `floor_plan_tables`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`part_of_reset_table_id`) REFERENCES `floor_reset_tables`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`zone_id`) REFERENCES `floor_zones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`table_id`) REFERENCES `dining_tables`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "floor_reset_tables_seats_ck" CHECK("floor_reset_tables"."seats" is null or "floor_reset_tables"."seats" between 0 and 999),
	CONSTRAINT "floor_reset_tables_part_of_not_self_ck" CHECK("floor_reset_tables"."part_of_reset_table_id" <> "floor_reset_tables"."id"),
	CONSTRAINT "floor_reset_tables_x_ck" CHECK("floor_reset_tables"."x" is null or "floor_reset_tables"."x" between 0 and 999),
	CONSTRAINT "floor_reset_tables_y_ck" CHECK("floor_reset_tables"."y" is null or "floor_reset_tables"."y" between 0 and 999),
	CONSTRAINT "floor_reset_tables_width_ck" CHECK("floor_reset_tables"."width" is null or "floor_reset_tables"."width" between 1 and 99),
	CONSTRAINT "floor_reset_tables_height_ck" CHECK("floor_reset_tables"."height" is null or "floor_reset_tables"."height" between 1 and 99),
	CONSTRAINT "floor_reset_tables_rotation_ck" CHECK("floor_reset_tables"."rotation" is null or ("floor_reset_tables"."rotation" between 0 and 345 and "floor_reset_tables"."rotation" % 15 = 0)),
	CONSTRAINT "floor_reset_tables_shape_ck" CHECK("floor_reset_tables"."shape" in ('rect', 'round')),
	CONSTRAINT "floor_reset_tables_placement_ck" CHECK(("floor_reset_tables"."x" is null and "floor_reset_tables"."y" is null and "floor_reset_tables"."width" is null and "floor_reset_tables"."height" is null and "floor_reset_tables"."shape" is null and "floor_reset_tables"."rotation" is null) or ("floor_reset_tables"."x" is not null and "floor_reset_tables"."y" is not null and "floor_reset_tables"."width" is not null and "floor_reset_tables"."height" is not null and "floor_reset_tables"."shape" is not null and "floor_reset_tables"."rotation" is not null))
);
--> statement-breakpoint
CREATE INDEX `floor_reset_tables_zone_pending_idx` ON `floor_reset_tables` (`zone_id`,`pending`);--> statement-breakpoint
CREATE INDEX `floor_reset_tables_part_of_idx` ON `floor_reset_tables` (`part_of_reset_table_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `floor_reset_tables_table_key` ON `floor_reset_tables` (`table_id`);--> statement-breakpoint
CREATE TABLE `table_merges` (
	`id` text PRIMARY KEY NOT NULL,
	`zone_id` text NOT NULL,
	`seats` integer NOT NULL,
	`name` text,
	FOREIGN KEY (`zone_id`) REFERENCES `floor_zones`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "table_merges_seats_ck" CHECK("table_merges"."seats" >= 1)
);
--> statement-breakpoint
CREATE INDEX `table_merges_zone_idx` ON `table_merges` (`zone_id`);--> statement-breakpoint
CREATE TABLE `guest_table_orders` (
	`submission_id` text PRIMARY KEY NOT NULL,
	`table_id` text NOT NULL,
	`dishes` integer NOT NULL,
	`cents` integer NOT NULL,
	`sent_at` text,
	`accepted_bill_id` text,
	`phone_id` text NOT NULL,
	`reason` text,
	`pending` text,
	FOREIGN KEY (`table_id`) REFERENCES `dining_tables`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `guest_table_orders_recent_idx` ON `guest_table_orders` (`table_id`,`sent_at`);--> statement-breakpoint
CREATE TABLE `parties` (
	`id` text PRIMARY KEY NOT NULL,
	`guest_count` integer,
	`state` text DEFAULT 'open' NOT NULL,
	`opened_at` text NOT NULL,
	`opened_by` text,
	`opened_by_customer` integer DEFAULT false NOT NULL,
	`closed_at` text,
	`closed_by` text,
	`closed_at_day_close` integer DEFAULT false NOT NULL,
	`merged_into_party_id` text,
	`sat_down_at` text,
	`allergy_job_at` text,
	`bill_requested_at` text,
	`no_order_snoozed_until` text,
	`quiet_activity_at` text,
	`quiet_settled_at` text,
	`quiet_snoozed_until` text,
	`name` text,
	`revision` integer DEFAULT 0 NOT NULL,
	`last_bill_number` integer DEFAULT 0 NOT NULL,
	`table_names` text,
	`table_joins` text,
	`allergy_answer` text,
	`allergy_answered_by_customer` integer DEFAULT false NOT NULL,
	`allergy_answered_by` text,
	`allergy_answered_at` text,
	FOREIGN KEY (`merged_into_party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`opened_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`closed_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`allergy_answered_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "parties_opener_ck" CHECK(("parties"."opened_by" is null) = "parties"."opened_by_customer"),
	CONSTRAINT "parties_allergy_answer_ck" CHECK("parties"."allergy_answer" in ('none', 'allergies')),
	CONSTRAINT "parties_allergy_answered_ck" CHECK(("parties"."allergy_answer" is null and "parties"."allergy_answered_by" is null and "parties"."allergy_answered_at" is null and "parties"."allergy_answered_by_customer" = 0)
          or ("parties"."allergy_answer" is not null and "parties"."allergy_answered_at" is not null
              and "parties"."allergy_answered_by_customer" = ("parties"."allergy_answered_by" is null))),
	CONSTRAINT "parties_state_ck" CHECK("parties"."state" in ('open', 'closed')),
	CONSTRAINT "parties_guest_count_ck" CHECK("parties"."guest_count" is null or "parties"."guest_count" >= 1),
	CONSTRAINT "parties_closed_at_ck" CHECK(("parties"."state" = 'open') = ("parties"."closed_at" is null)),
	CONSTRAINT "parties_merged_into_ck" CHECK("parties"."merged_into_party_id" is null or ("parties"."merged_into_party_id" <> "parties"."id" and "parties"."state" = 'closed'))
);
--> statement-breakpoint
CREATE INDEX `parties_merged_into_idx` ON `parties` (`merged_into_party_id`);--> statement-breakpoint
CREATE TABLE `party_tables` (
	`id` text PRIMARY KEY NOT NULL,
	`party_id` text NOT NULL,
	`table_id` text NOT NULL,
	`join_number` integer DEFAULT 0 NOT NULL,
	`joined_at` text NOT NULL,
	`left_at` text,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`table_id`) REFERENCES `dining_tables`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `party_tables_active_table_uq` ON `party_tables` (`table_id`) WHERE "party_tables"."left_at" is null;--> statement-breakpoint
CREATE INDEX `party_tables_party_idx` ON `party_tables` (`party_id`);--> statement-breakpoint
CREATE TABLE `service_commands` (
	`id` text PRIMARY KEY NOT NULL,
	`scope_kind` text NOT NULL,
	`scope_id` text NOT NULL,
	`submission_id` text NOT NULL,
	`kind` text NOT NULL,
	`fingerprint` text NOT NULL,
	`result` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "service_commands_scope_kind_ck" CHECK("service_commands"."scope_kind" in ('party', 'bill', 'guest'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `service_commands_scope_submission_key` ON `service_commands` (`scope_kind`,`scope_id`,`submission_id`);--> statement-breakpoint
CREATE TABLE `order_groups` (
	`id` text PRIMARY KEY NOT NULL,
	`party_id` text NOT NULL,
	`position` integer NOT NULL,
	`display_number` integer DEFAULT 0 NOT NULL,
	`number_party_id` text,
	`state` text NOT NULL,
	`fired_at` text,
	`fired_by` text,
	`fired_by_device_id` text,
	`submitted_by` text,
	`submitted_by_customer` integer DEFAULT false NOT NULL,
	`remind_at` text,
	`hold_printed_at` text,
	`request_kind` text DEFAULT 'new_order' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`number_party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`fired_by_device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`fired_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`submitted_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "order_groups_submitter_ck" CHECK("order_groups"."submitted_by_customer" = ("order_groups"."submitted_by" is null)),
	CONSTRAINT "order_groups_state_ck" CHECK("order_groups"."state" in ('held', 'fired', 'removed')),
	CONSTRAINT "order_groups_fired_at_ck" CHECK(("order_groups"."state" = 'fired') = ("order_groups"."fired_at" is not null)),
	CONSTRAINT "order_groups_firer_ck" CHECK("order_groups"."fired_by" is null or "order_groups"."fired_by_device_id" is null)
);
--> statement-breakpoint
CREATE INDEX `order_groups_party_idx` ON `order_groups` (`party_id`);--> statement-breakpoint
CREATE INDEX `order_groups_number_party_idx` ON `order_groups` (`number_party_id`);--> statement-breakpoint
CREATE TABLE `order_group_hold_stations` (
	`group_id` text NOT NULL,
	`station_id` text NOT NULL,
	PRIMARY KEY(`group_id`, `station_id`),
	FOREIGN KEY (`group_id`) REFERENCES `order_groups`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`station_id`) REFERENCES `kitchen_stations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `order_draft_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`draft_id` text NOT NULL,
	`added_at` text NOT NULL,
	`position` integer NOT NULL,
	`menu_item_id` text,
	`custom_product_id` text,
	`custom_name` text,
	`custom_price` integer,
	`variant_id` text,
	`menu_version_id` text,
	`options` text NOT NULL,
	`extras` text NOT NULL,
	`note` text,
	`quantity` integer NOT NULL,
	`course_id` text,
	`make_at_station_id` text,
	`slot` integer DEFAULT 0 NOT NULL,
	`join_group_id` text,
	`after_group_id` text,
	`before_group_id` text,
	`release_override` text,
	`no_merge` integer DEFAULT false NOT NULL,
	`set_menu_id` text,
	FOREIGN KEY (`custom_product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`draft_id`) REFERENCES `order_drafts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`menu_item_id`) REFERENCES `menu_items`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`course_id`) REFERENCES `kitchen_courses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`make_at_station_id`) REFERENCES `kitchen_stations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`join_group_id`) REFERENCES `order_groups`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`after_group_id`) REFERENCES `order_groups`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`before_group_id`) REFERENCES `order_groups`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`set_menu_id`) REFERENCES `menus`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "order_draft_lines_custom_ck" CHECK(
      ("order_draft_lines"."menu_item_id" is not null and "order_draft_lines"."custom_product_id" is null and "order_draft_lines"."custom_name" is null and "order_draft_lines"."custom_price" is null)
      or ("order_draft_lines"."menu_item_id" is null and "order_draft_lines"."custom_product_id" is not null and "order_draft_lines"."custom_name" is not null and "order_draft_lines"."custom_price" is not null and "order_draft_lines"."custom_price" > 0)),
	CONSTRAINT "order_draft_lines_quantity_ck" CHECK("order_draft_lines"."quantity" > 0),
	CONSTRAINT "order_draft_lines_slot_ck" CHECK("order_draft_lines"."slot" >= 0),
	CONSTRAINT "order_draft_lines_place_ck" CHECK("order_draft_lines"."join_group_id" is null or "order_draft_lines"."slot" = 0),
	CONSTRAINT "order_draft_lines_after_ck" CHECK("order_draft_lines"."after_group_id" is null or "order_draft_lines"."slot" >= 1),
	CONSTRAINT "order_draft_lines_before_ck" CHECK("order_draft_lines"."before_group_id" is null or ("order_draft_lines"."slot" >= 1 and "order_draft_lines"."after_group_id" is null)),
	CONSTRAINT "order_draft_lines_release_ck" CHECK("order_draft_lines"."release_override" in ('fire', 'hold')),
	CONSTRAINT "order_draft_lines_release_slot_ck" CHECK("order_draft_lines"."release_override" is null or "order_draft_lines"."slot" >= 1)
);
--> statement-breakpoint
CREATE INDEX `order_draft_lines_draft_idx` ON `order_draft_lines` (`draft_id`);--> statement-breakpoint
CREATE INDEX `order_draft_lines_course_idx` ON `order_draft_lines` (`course_id`);--> statement-breakpoint
CREATE TABLE `order_drafts` (
	`id` text PRIMARY KEY NOT NULL,
	`party_id` text NOT NULL,
	`bill_id` text,
	`owner_id` text NOT NULL,
	`revision` integer DEFAULT 0 NOT NULL,
	`state` text DEFAULT 'open' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`bill_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`owner_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "order_drafts_state_ck" CHECK("order_drafts"."state" in ('open', 'submitted', 'discarded'))
);
--> statement-breakpoint
CREATE INDEX `order_drafts_party_idx` ON `order_drafts` (`party_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `order_drafts_open_owner_uq` ON `order_drafts` (`bill_id`) WHERE "order_drafts"."state" = 'open';--> statement-breakpoint
CREATE TABLE `line_service_cancellations` (
	`line_id` text PRIMARY KEY NOT NULL,
	`quantity` integer NOT NULL,
	`cancelled_at` text NOT NULL,
	`was_started` integer NOT NULL,
	`actor_id` text,
	`by_close` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`line_id`) REFERENCES `working_order_lines`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "line_service_cancellations_actor_ck" CHECK(("line_service_cancellations"."actor_id" is null) = "line_service_cancellations"."by_close" and ("line_service_cancellations"."by_close" = 0 or "line_service_cancellations"."was_started" = 0)),
	CONSTRAINT "line_service_cancellations_quantity_ck" CHECK("line_service_cancellations"."quantity" > 0)
);
--> statement-breakpoint
CREATE TABLE `floor_zones` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	`department_id` text NOT NULL,
	`is_counter_default` integer DEFAULT false NOT NULL,
	`order_start` text NOT NULL,
	`paid_when` text,
	`collection_number` text,
	`phone_payment` integer,
	`approve_every_order` integer,
	`table_pay_first` integer DEFAULT false NOT NULL,
	`order_device_ids` text,
	`table_ordering` text,
	`today_business_day` text,
	`today_revision` integer DEFAULT 0 NOT NULL,
	`today_set_id` text,
	`today_layout_revision` integer DEFAULT 0 NOT NULL,
	`today_occurrence` text,
	FOREIGN KEY (`today_set_id`) REFERENCES `floor_plan_sets`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "floor_zones_order_start_ck" CHECK("floor_zones"."order_start" in ('table', 'counter')),
	CONSTRAINT "floor_zones_table_ordering_ck" CHECK("floor_zones"."table_ordering" in ('off', 'on')),
	CONSTRAINT "floor_zones_paid_when_ck" CHECK("floor_zones"."paid_when" in ('prepay', 'ticket_then_pay')),
	CONSTRAINT "floor_zones_collection_number_ck" CHECK("floor_zones"."collection_number" in ('none', 'numbered'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `floor_zones_one_counter_default_key` ON `floor_zones` (`is_counter_default`) WHERE "floor_zones"."is_counter_default" = 1 and "floor_zones"."active" = 1;--> statement-breakpoint
CREATE UNIQUE INDEX `floor_zones_name_key` ON `floor_zones` (`name`) WHERE "floor_zones"."active" = 1;--> statement-breakpoint
CREATE TABLE `kitchen_stations` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`warm_after_minutes` integer DEFAULT 5 NOT NULL,
	`overdue_after_minutes` integer DEFAULT 10 NOT NULL,
	`forgotten_after_minutes` integer DEFAULT 15 NOT NULL,
	`ready_warning_after_minutes` integer DEFAULT 3 NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`shows_rest_of_order` integer DEFAULT false NOT NULL,
	`print_moved_slips` integer,
	`colour` text DEFAULT 'red' NOT NULL,
	`ticket_grouping` text DEFAULT 'combined' NOT NULL,
	`print_held_work` integer DEFAULT false NOT NULL,
	`bump_mode` text DEFAULT 'line' NOT NULL,
	`changes_after_sending` text DEFAULT 'held-or-waiting' NOT NULL,
	`waits_for_pass` integer DEFAULT false NOT NULL,
	`printer_ids` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL,
	`closed_on_day` text,
	`closed_sends_to_station_id` text,
	`when_closed_sends_to_station_id` text,
	FOREIGN KEY (`closed_sends_to_station_id`) REFERENCES `kitchen_stations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`when_closed_sends_to_station_id`) REFERENCES `kitchen_stations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "kitchen_stations_printer_ids_ck" CHECK(json_valid("kitchen_stations"."printer_ids") and json_type("kitchen_stations"."printer_ids") = 'array'),
	CONSTRAINT "kitchen_stations_closed_sends_to_ck" CHECK("kitchen_stations"."closed_sends_to_station_id" is null or "kitchen_stations"."closed_on_day" is not null),
	CONSTRAINT "kitchen_stations_closed_sends_to_not_self_ck" CHECK("kitchen_stations"."closed_sends_to_station_id" <> "kitchen_stations"."id"),
	CONSTRAINT "kitchen_stations_when_closed_sends_to_not_self_ck" CHECK("kitchen_stations"."when_closed_sends_to_station_id" <> "kitchen_stations"."id"),
	CONSTRAINT "kitchen_stations_warm_after_ck" CHECK("kitchen_stations"."warm_after_minutes" >= 1),
	CONSTRAINT "kitchen_stations_ready_warning_after_ck" CHECK("kitchen_stations"."ready_warning_after_minutes" >= 1),
	CONSTRAINT "kitchen_stations_colour_ck" CHECK("kitchen_stations"."colour" in ('red', 'orange', 'amber', 'yellow', 'lime', 'green', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'purple', 'magenta', 'pink', 'brown', 'grey')),
	CONSTRAINT "kitchen_stations_ticket_grouping_ck" CHECK("kitchen_stations"."ticket_grouping" in ('combined', 'separate')),
	CONSTRAINT "kitchen_stations_bump_mode_ck" CHECK("kitchen_stations"."bump_mode" in ('line', 'ticket')),
	CONSTRAINT "kitchen_stations_changes_after_sending_ck" CHECK("kitchen_stations"."changes_after_sending" in ('never', 'held', 'held-or-waiting')),
	CONSTRAINT "kitchen_stations_thresholds_ordered" CHECK("kitchen_stations"."warm_after_minutes" < "kitchen_stations"."overdue_after_minutes" and "kitchen_stations"."overdue_after_minutes" < "kitchen_stations"."forgotten_after_minutes")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `kitchen_stations_name_key` ON `kitchen_stations` (`name`) WHERE "kitchen_stations"."active" = 1;--> statement-breakpoint
CREATE UNIQUE INDEX `kitchen_stations_default_key` ON `kitchen_stations` (`is_default`) WHERE "kitchen_stations"."is_default";--> statement-breakpoint
CREATE TABLE `kitchen_courses` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`customer_names` text DEFAULT '{}' NOT NULL,
	`starter_key` text,
	`display_order` integer DEFAULT 0 NOT NULL,
	`held_until_fired` integer DEFAULT false NOT NULL,
	`fire_any_time` integer DEFAULT false NOT NULL,
	`warn_minutes` integer DEFAULT 10,
	`active` integer DEFAULT true NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "kitchen_courses_timing_ck" CHECK("kitchen_courses"."fire_any_time" in (0, 1) and not ("kitchen_courses"."held_until_fired" = 1 and "kitchen_courses"."fire_any_time" = 1)),
	CONSTRAINT "kitchen_courses_warn_minutes_ck" CHECK("kitchen_courses"."warn_minutes" is null or (typeof("kitchen_courses"."warn_minutes") = 'integer' and "kitchen_courses"."warn_minutes" between 0 and 120))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `kitchen_courses_name_key` ON `kitchen_courses` (`name`) WHERE "kitchen_courses"."active" = 1;--> statement-breakpoint
CREATE UNIQUE INDEX `kitchen_courses_starter_key` ON `kitchen_courses` (`starter_key`) WHERE "kitchen_courses"."active" = 1;--> statement-breakpoint
CREATE TABLE `ticket_items` (
	`id` text PRIMARY KEY NOT NULL,
	`working_order_line_id` text NOT NULL,
	`station_id` text NOT NULL,
	`state` text DEFAULT 'queued' NOT NULL,
	`move_count` integer DEFAULT 0 NOT NULL,
	`queued_at` text NOT NULL,
	`preparing_at` text,
	`ready_at` text,
	`course_id` text,
	`fired_at` text,
	`requested_at` text,
	`pass_controlled` integer DEFAULT false NOT NULL,
	`station_chosen_at` text,
	`station_retained_at_release` integer DEFAULT false NOT NULL,
	`note` text,
	`allergy_frozen` integer DEFAULT false NOT NULL,
	`allergy_original` text,
	`allergy_current` text,
	`quantity` integer,
	`made_here` integer DEFAULT false NOT NULL,
	`sent_order_number` integer,
	`hold_paper_queued` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`working_order_line_id`) REFERENCES `working_order_lines`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`station_id`) REFERENCES `kitchen_stations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`course_id`) REFERENCES `kitchen_courses`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ticket_items_state_ck" CHECK("ticket_items"."state" in ('queued', 'preparing', 'ready')),
	CONSTRAINT "ticket_items_allergy_original_ck" CHECK(case when "ticket_items"."allergy_original" is null then 1
    when not json_valid("ticket_items"."allergy_original") then 0
    when json_type("ticket_items"."allergy_original", '$.forTable') in ('true','false') then
      json_type("ticket_items"."allergy_original", '$.guests') is 'array'
      and json_array_length("ticket_items"."allergy_original", '$.guests') > 0
      and json_type("ticket_items"."allergy_original", '$.guests[0].who') is 'text'
      and json_type("ticket_items"."allergy_original", '$.guests[0].clashes') is 'object'
      and json_type("ticket_items"."allergy_original", '$.guests[0].labels.en') is 'array'
      and json_type("ticket_items"."allergy_original", '$.guests[0].labels.es') is 'array'
    else json_type("ticket_items"."allergy_original") is 'object'
      and json_type("ticket_items"."allergy_original", '$.who') is 'text'
      and length(trim(json_extract("ticket_items"."allergy_original", '$.who'))) between 1 and 40
      and json_type("ticket_items"."allergy_original", '$.allergens') is 'object'
      and json_extract("ticket_items"."allergy_original", '$.allergens') <> '{}'
      and json_type("ticket_items"."allergy_original", '$.clashes') is 'object'
      and (json_type("ticket_items"."allergy_original", '$.note') is 'null'
        or (json_type("ticket_items"."allergy_original", '$.note') is 'text'
          and length(json_extract("ticket_items"."allergy_original", '$.note')) <= 2000))
      and json_type("ticket_items"."allergy_original", '$.labels.en.avoids') is 'array'
      and json_type("ticket_items"."allergy_original", '$.labels.en.clashes') is 'array'
      and json_type("ticket_items"."allergy_original", '$.labels.es.avoids') is 'array'
      and json_type("ticket_items"."allergy_original", '$.labels.es.clashes') is 'array'
    end),
	CONSTRAINT "ticket_items_allergy_current_ck" CHECK(case when "ticket_items"."allergy_current" is null then 1
    when not json_valid("ticket_items"."allergy_current") then 0
    when json_type("ticket_items"."allergy_current", '$.forTable') in ('true','false') then
      json_type("ticket_items"."allergy_current", '$.guests') is 'array'
      and json_array_length("ticket_items"."allergy_current", '$.guests') > 0
      and json_type("ticket_items"."allergy_current", '$.guests[0].who') is 'text'
      and json_type("ticket_items"."allergy_current", '$.guests[0].clashes') is 'object'
      and json_type("ticket_items"."allergy_current", '$.guests[0].labels.en') is 'array'
      and json_type("ticket_items"."allergy_current", '$.guests[0].labels.es') is 'array'
    else json_type("ticket_items"."allergy_current") is 'object'
      and json_type("ticket_items"."allergy_current", '$.who') is 'text'
      and length(trim(json_extract("ticket_items"."allergy_current", '$.who'))) between 1 and 40
      and json_type("ticket_items"."allergy_current", '$.allergens') is 'object'
      and json_extract("ticket_items"."allergy_current", '$.allergens') <> '{}'
      and json_type("ticket_items"."allergy_current", '$.clashes') is 'object'
      and (json_type("ticket_items"."allergy_current", '$.note') is 'null'
        or (json_type("ticket_items"."allergy_current", '$.note') is 'text'
          and length(json_extract("ticket_items"."allergy_current", '$.note')) <= 2000))
      and json_type("ticket_items"."allergy_current", '$.labels.en.avoids') is 'array'
      and json_type("ticket_items"."allergy_current", '$.labels.en.clashes') is 'array'
      and json_type("ticket_items"."allergy_current", '$.labels.es.avoids') is 'array'
      and json_type("ticket_items"."allergy_current", '$.labels.es.clashes') is 'array'
    end),
	CONSTRAINT "ticket_items_allergy_frozen_ck" CHECK("ticket_items"."allergy_frozen" = 1 or ("ticket_items"."allergy_original" is null and "ticket_items"."allergy_current" is null))
);
--> statement-breakpoint
CREATE INDEX `ticket_items_queue_idx` ON `ticket_items` (`station_id`,`state`);--> statement-breakpoint
CREATE INDEX `ticket_items_course_idx` ON `ticket_items` (`course_id`);--> statement-breakpoint
CREATE INDEX `ticket_items_waiting_idx` ON `ticket_items` (`station_id`,`state`,`fired_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `ticket_items_working_order_line_id_key` ON `ticket_items` (`working_order_line_id`);--> statement-breakpoint
CREATE TABLE `devices` (
	`id` text PRIMARY KEY NOT NULL,
	`device_profile_id` text NOT NULL,
	`receipt_printer_id` text,
	`payment_slip_printer_id` text,
	`cash_drawer_printer_id` text,
	`invoice_printer_id` text,
	`card_reader_id` text,
	`label` text NOT NULL,
	`token_hash` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`deleted_at` text,
	`last_seen_at` text,
	`battery_level` integer,
	`battery_charging` integer,
	`battery_reported_at` text,
	`enrolled_at` text NOT NULL,
	`made_here_station_ids` text DEFAULT '[]' NOT NULL,
	`invoice_revision` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`device_profile_id`) REFERENCES `device_profiles`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`receipt_printer_id`) REFERENCES `printers`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`payment_slip_printer_id`) REFERENCES `printers`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`cash_drawer_printer_id`) REFERENCES `printers`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`invoice_printer_id`) REFERENCES `printers`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "devices_battery_level_ck" CHECK("devices"."battery_level" is null or "devices"."battery_level" between 0 and 100),
	CONSTRAINT "devices_deleted_ck" CHECK("devices"."deleted_at" is null or "devices"."active" = 0),
	CONSTRAINT "devices_made_here_station_ids_ck" CHECK(json_valid("devices"."made_here_station_ids") and json_type("devices"."made_here_station_ids") = 'array' and json_array_length("devices"."made_here_station_ids") <= 1),
	CONSTRAINT "devices_invoice_revision_ck" CHECK("devices"."invoice_revision" between 0 and 9007199254740991 and "devices"."invoice_revision" = cast("devices"."invoice_revision" as integer))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `devices_label_active_key` ON `devices` (`label`) WHERE "devices"."active" = 1;--> statement-breakpoint
CREATE TABLE `device_approved_profiles` (
	`device_id` text NOT NULL,
	`device_profile_id` text NOT NULL,
	`starting_zone_id` text,
	`zone_ids` text,
	PRIMARY KEY(`device_id`, `device_profile_id`),
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`device_profile_id`) REFERENCES `device_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`starting_zone_id`) REFERENCES `floor_zones`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "device_approved_profiles_start_ck" CHECK("device_approved_profiles"."starting_zone_id" is null or "device_approved_profiles"."zone_ids" is not null),
	CONSTRAINT "device_approved_profiles_zone_ids_ck" CHECK(json_valid("device_approved_profiles"."zone_ids") and json_type("device_approved_profiles"."zone_ids") = 'array')
);
--> statement-breakpoint
CREATE TABLE `join_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`node_id` text NOT NULL,
	`kind` text NOT NULL,
	`label` text NOT NULL,
	`token_hash` text NOT NULL,
	`verification_number` text NOT NULL,
	`decoy_numbers` text NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "join_requests_kind_ck" CHECK("join_requests"."kind" in ('device', 'print_agent'))
);
--> statement-breakpoint
CREATE TABLE `print_agents` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`host` text,
	`setup_url` text,
	`setup_port` integer,
	`node_id` text,
	`token_hash` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`last_seen_at` text,
	`enrolled_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `print_agents_node_key` ON `print_agents` (`node_id`);--> statement-breakpoint
CREATE TABLE `printers` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text DEFAULT 'receipt' NOT NULL,
	`name` text NOT NULL,
	`transport` text NOT NULL,
	`local_key` text,
	`host` text,
	`port` integer DEFAULT 9100,
	`poll_id` text,
	`poll_token_hash` text,
	`paper_width` text DEFAULT '80mm',
	`resolution` text DEFAULT '180dpi',
	`has_cash_drawer` integer DEFAULT false NOT NULL,
	`portable` integer DEFAULT false NOT NULL,
	`held_by_device_id` text,
	`held_at` text,
	`picks_up_receipts` integer DEFAULT true NOT NULL,
	`picks_up_payment_slips` integer DEFAULT true NOT NULL,
	`resource_path` text,
	`document_format` text,
	`supported_formats` text,
	`media` text,
	`resolution_dpi` integer,
	`agent_id` text,
	`active` integer DEFAULT true NOT NULL,
	`deleted_at` text,
	FOREIGN KEY (`held_by_device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`agent_id`) REFERENCES `print_agents`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "printers_kind_ck" CHECK("printers"."kind" in ('receipt', 'a4')),
	CONSTRAINT "printers_transport_ck" CHECK("printers"."transport" in ('usb', 'network_tcp', 'bluetooth', 'cloud_poll', 'ipp')),
	CONSTRAINT "printers_paper_width_ck" CHECK("printers"."paper_width" in ('58mm', '80mm')),
	CONSTRAINT "printers_resolution_ck" CHECK("printers"."resolution" in ('180dpi', '203dpi')),
	CONSTRAINT "printers_held_pair_ck" CHECK(("printers"."held_by_device_id" is null) = ("printers"."held_at" is null)),
	CONSTRAINT "printers_held_portable_ck" CHECK("printers"."held_by_device_id" is null or "printers"."portable" = 1),
	CONSTRAINT "printers_portable_drawer_ck" CHECK("printers"."portable" = 0 or "printers"."has_cash_drawer" = 0),
	CONSTRAINT "printers_deleted_ck" CHECK("printers"."deleted_at" is null or "printers"."active" = 0),
	CONSTRAINT "printers_transport_fields_ck" CHECK(("printers"."transport" = 'usb' and "printers"."local_key" is not null)
          or ("printers"."transport" = 'bluetooth' and "printers"."local_key" is not null)
          or ("printers"."transport" = 'network_tcp' and "printers"."host" is not null)
          or ("printers"."transport" = 'cloud_poll' and "printers"."poll_id" is not null)
          or ("printers"."transport" = 'ipp' and "printers"."host" is not null)),
	CONSTRAINT "printers_kind_fields_ck" CHECK(("printers"."kind" = 'receipt' and "printers"."transport" <> 'ipp'
           and "printers"."paper_width" is not null and "printers"."resolution" is not null
           and "printers"."resource_path" is null and "printers"."document_format" is null
           and "printers"."supported_formats" is null and "printers"."media" is null
           and "printers"."resolution_dpi" is null and "printers"."agent_id" is null)
          or ("printers"."kind" = 'a4' and "printers"."transport" = 'ipp' and "printers"."host" is not null
              and "printers"."port" is not null and "printers"."resource_path" is not null
              and "printers"."document_format" is not null and "printers"."supported_formats" is not null
              and "printers"."media" is not null and "printers"."resolution_dpi" is not null
              and "printers"."paper_width" is null and "printers"."resolution" is null
              and "printers"."has_cash_drawer" = 0 and "printers"."portable" = 0
              and "printers"."picks_up_receipts" = 0 and "printers"."picks_up_payment_slips" = 0
              and "printers"."local_key" is null and "printers"."poll_id" is null and "printers"."poll_token_hash" is null
              and "printers"."held_by_device_id" is null and "printers"."deleted_at" is null)),
	CONSTRAINT "printers_document_format_ck" CHECK("printers"."document_format" in ('application/pdf', 'image/pwg-raster', 'image/urf')),
	CONSTRAINT "printers_media_ck" CHECK("printers"."media" in ('iso_a4_210x297mm', 'na_letter_8.5x11in')),
	CONSTRAINT "printers_port_ck" CHECK("printers"."kind" <> 'a4' or "printers"."port" between 1 and 65535),
	CONSTRAINT "printers_resolution_dpi_ck" CHECK("printers"."resolution_dpi" is null or "printers"."resolution_dpi" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `printers_local_key_key` ON `printers` (`local_key`) WHERE "printers"."local_key" is not null and "printers"."deleted_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `printers_endpoint_uq` ON `printers` (`host`,`port`,`resource_path`) WHERE "printers"."kind" = 'a4';--> statement-breakpoint
CREATE TABLE `print_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`printer_id` text NOT NULL,
	`claimed_by` text,
	`payload` blob,
	`reprint_document` text,
	`kind` text DEFAULT 'document' NOT NULL,
	`receipt_copy` integer,
	`page_document` text,
	`page_language` text,
	`page_designation` text,
	`handed_over_by` text,
	`handed_over_at` text,
	`status` text DEFAULT 'queued' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`next_attempt_at` text,
	`created_at` text NOT NULL,
	`claimed_at` text,
	`claim_token_hash` text,
	`printer_hold` text,
	`delivered_at` text,
	`resend_of` text,
	`sale_id` text,
	`tender_refund_id` text,
	`printout_kind` text,
	`last_delivery_failure` text,
	`last_delivery_failure_at` text,
	FOREIGN KEY (`printer_id`) REFERENCES `printers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`claimed_by`) REFERENCES `print_agents`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`handed_over_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`resend_of`) REFERENCES `print_jobs`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tender_refund_id`) REFERENCES `refunds`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "print_jobs_kind_ck" CHECK("print_jobs"."kind" in ('document', 'drawer', 'a4')),
	CONSTRAINT "print_jobs_status_ck" CHECK("print_jobs"."status" in ('queued', 'printing', 'done', 'failed', 'skipped')),
	CONSTRAINT "print_jobs_printout_kind_ck" CHECK("print_jobs"."printout_kind" in ('width_test', 'test_page', 'sample_receipt', 'equipment_label', 'drawer_close', 'report', 'collection_ticket', 'payment_slip', 'kitchen_notice')),
	CONSTRAINT "print_jobs_delivery_failure_ck" CHECK("print_jobs"."last_delivery_failure" in ('print_job.could_not_connect', 'print_job.connection_refused', 'print_job.stopped_answering', 'print_job.delivery_failed')),
	CONSTRAINT "print_jobs_delivery_failure_pair_ck" CHECK(("print_jobs"."last_delivery_failure" is null) = ("print_jobs"."last_delivery_failure_at" is null)),
	CONSTRAINT "print_jobs_payload_ck" CHECK(("print_jobs"."kind" = 'a4') = ("print_jobs"."payload" is null)),
	CONSTRAINT "print_jobs_reprint_document_ck" CHECK("print_jobs"."reprint_document" is null or (json_valid("print_jobs"."reprint_document") and json_type("print_jobs"."reprint_document") = 'object')),
	CONSTRAINT "print_jobs_a4_sale_ck" CHECK("print_jobs"."kind" <> 'a4' or "print_jobs"."sale_id" is not null),
	CONSTRAINT "print_jobs_page_document_ck" CHECK("print_jobs"."page_document" in ('invoice', 'receipt')),
	CONSTRAINT "print_jobs_page_designation_ck" CHECK("print_jobs"."page_designation" in ('original', 'duplicate')),
	CONSTRAINT "print_jobs_page_ck" CHECK(("print_jobs"."kind" = 'a4') = ("print_jobs"."page_document" is not null)
        and (("print_jobs"."page_document" is 'receipt') = ("print_jobs"."page_language" is not null)
          or ("print_jobs"."kind" = 'document' and "print_jobs"."sale_id" is not null))
        and ("print_jobs"."page_document" is 'receipt') = ("print_jobs"."page_designation" is not null)),
	CONSTRAINT "print_jobs_printer_hold_ck" CHECK("print_jobs"."printer_hold" in ('paper_jam', 'cover_open', 'paper_out', 'tray_missing', 'ink_or_toner_out', 'output_full', 'paused', 'stopped')),
	CONSTRAINT "print_jobs_a4_hold_ck" CHECK("print_jobs"."printer_hold" is null or "print_jobs"."kind" = 'a4'),
	CONSTRAINT "print_jobs_handover_pair_ck" CHECK(("print_jobs"."handed_over_by" is null) = ("print_jobs"."handed_over_at" is null))
);
--> statement-breakpoint
CREATE INDEX `print_jobs_pull_idx` ON `print_jobs` (`printer_id`,`status`);--> statement-breakpoint
CREATE INDEX `print_jobs_printer_kind_idx` ON `print_jobs` (`printer_id`,`kind`);--> statement-breakpoint
CREATE INDEX `print_jobs_resend_of_idx` ON `print_jobs` (`resend_of`);--> statement-breakpoint
CREATE INDEX `print_jobs_sale_id_idx` ON `print_jobs` (`sale_id`);--> statement-breakpoint
CREATE TABLE `receipt_reprints` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`print_job_id` text NOT NULL,
	`person_id` text NOT NULL,
	`requested_at` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`print_job_id`) REFERENCES `print_jobs`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `receipt_reprints_sale_idx` ON `receipt_reprints` (`sale_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `receipt_reprints_job_uq` ON `receipt_reprints` (`print_job_id`);--> statement-breakpoint
CREATE TABLE `invoice_pdf_downloads` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`person_id` text NOT NULL,
	`requested_at` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `invoice_pdf_downloads_sale_idx` ON `invoice_pdf_downloads` (`sale_id`);--> statement-breakpoint
CREATE TABLE `invoice_corrections` (
	`id` text PRIMARY KEY NOT NULL,
	`original_sale_id` text NOT NULL,
	`submission_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`gross` integer NOT NULL,
	`line_ids` text,
	`allocation` text,
	`reason` text NOT NULL,
	`requested_by` text,
	`authorized_by` text,
	`via_override` integer NOT NULL,
	`source` text NOT NULL,
	`device_id` text,
	`node_id` text NOT NULL,
	`state` text NOT NULL,
	`corrective_sale_id` text,
	`created_at` text NOT NULL,
	`ended_at` text,
	`ended_by` text,
	`delivery` text,
	`customer` text,
	FOREIGN KEY (`requested_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`authorized_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`ended_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`original_sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`corrective_sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "invoice_corrections_source_ck" CHECK("invoice_corrections"."source" in ('device', 'dashboard', 'demo_seed', 'readiness_test', 'operator_script', 'business_day_close', 'customer')),
	CONSTRAINT "invoice_corrections_source_device_ck" CHECK(("invoice_corrections"."source" = 'device') = ("invoice_corrections"."device_id" is not null)),
	CONSTRAINT "invoice_corrections_actor_ck" CHECK(case when "invoice_corrections"."source" = 'customer' then
        "invoice_corrections"."requested_by" is null and "invoice_corrections"."authorized_by" is null and "invoice_corrections"."via_override" = 0 and "invoice_corrections"."line_ids" is null
        and "invoice_corrections"."allocation" is null and "invoice_corrections"."customer" is null
        else "invoice_corrections"."requested_by" is not null and "invoice_corrections"."authorized_by" is not null end),
	CONSTRAINT "invoice_corrections_state_ck" CHECK("invoice_corrections"."state" in ('open', 'filed', 'discarded', 'closed')),
	CONSTRAINT "invoice_corrections_gross_ck" CHECK(typeof("invoice_corrections"."gross") = 'integer' and "invoice_corrections"."gross" > 0),
	CONSTRAINT "invoice_corrections_filed_ck" CHECK(("invoice_corrections"."state" = 'filed') = ("invoice_corrections"."corrective_sale_id" is not null)),
	CONSTRAINT "invoice_corrections_ended_ck" CHECK(("invoice_corrections"."state" = 'open') = ("invoice_corrections"."ended_at" is null)),
	CONSTRAINT "invoice_corrections_ended_by_ck" CHECK(("invoice_corrections"."state" <> 'open' or "invoice_corrections"."ended_by" is null) and ("invoice_corrections"."state" not in ('discarded', 'closed') or "invoice_corrections"."ended_by" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoice_corrections_open_key` ON `invoice_corrections` (`original_sale_id`) WHERE "invoice_corrections"."state" = 'open';--> statement-breakpoint
CREATE UNIQUE INDEX `invoice_corrections_submission_key` ON `invoice_corrections` (`original_sale_id`,`submission_id`);--> statement-breakpoint
CREATE TABLE `invoice_correction_refunds` (
	`id` text PRIMARY KEY NOT NULL,
	`invoice_correction_id` text NOT NULL,
	`tender_refund_id` text NOT NULL,
	`request_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`invoice_correction_id`) REFERENCES `invoice_corrections`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`tender_refund_id`) REFERENCES `refunds`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `invoice_correction_refunds_request_idx` ON `invoice_correction_refunds` (`invoice_correction_id`,`request_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `invoice_correction_refunds_tender_refund_key` ON `invoice_correction_refunds` (`tender_refund_id`);--> statement-breakpoint
CREATE TABLE `kitchen_print_job_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`print_job_id` text NOT NULL,
	`working_order_line_id` text NOT NULL,
	FOREIGN KEY (`print_job_id`) REFERENCES `print_jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`working_order_line_id`) REFERENCES `working_order_lines`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `kitchen_print_job_lines_line_idx` ON `kitchen_print_job_lines` (`working_order_line_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `kitchen_print_job_lines_job_line_key` ON `kitchen_print_job_lines` (`print_job_id`,`working_order_line_id`);--> statement-breakpoint
CREATE TABLE `kitchen_print_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`print_job_id` text NOT NULL,
	`working_order_id` text NOT NULL,
	`station_id` text NOT NULL,
	`reprint` integer NOT NULL,
	`created_at` text NOT NULL,
	`correction_slip` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`print_job_id`) REFERENCES `print_jobs`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`station_id`) REFERENCES `kitchen_stations`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `kitchen_print_jobs_order_station_idx` ON `kitchen_print_jobs` (`working_order_id`,`station_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `kitchen_print_jobs_job_order_station_key` ON `kitchen_print_jobs` (`print_job_id`,`working_order_id`,`station_id`);--> statement-breakpoint
CREATE TABLE `ticket_item_moves` (
	`id` text PRIMARY KEY NOT NULL,
	`working_order_line_id` text NOT NULL,
	`from_station_id` text NOT NULL,
	`to_station_id` text NOT NULL,
	`moved_at` text NOT NULL,
	`moved_by_device_id` text,
	`moved_by_person_id` text,
	FOREIGN KEY (`moved_by_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`working_order_line_id`) REFERENCES `working_order_lines`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`from_station_id`) REFERENCES `kitchen_stations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`to_station_id`) REFERENCES `kitchen_stations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`moved_by_device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "ticket_item_moves_actor_ck" CHECK("ticket_item_moves"."moved_by_device_id" is not null or "ticket_item_moves"."moved_by_person_id" is not null)
);
--> statement-breakpoint
CREATE INDEX `ticket_item_moves_line_idx` ON `ticket_item_moves` (`working_order_line_id`);--> statement-breakpoint
CREATE TABLE `drawer_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`printer_id` text NOT NULL,
	`node_id` text NOT NULL,
	`sequence` integer NOT NULL,
	`recorded_at` text NOT NULL,
	`person_id` text NOT NULL,
	`device_id` text,
	`kind` text NOT NULL,
	`amount` integer NOT NULL,
	`advance_sale_id` text,
	`bill_payment_id` text,
	`refund_id` text,
	`first_count_id` text,
	`waiter_float_id` text,
	`facts` text,
	FOREIGN KEY (`advance_sale_id`) REFERENCES `advance_places`(`advance_sale_id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`waiter_float_id`) REFERENCES `waiter_floats`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`printer_id`) REFERENCES `printers`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`bill_payment_id`) REFERENCES `bill_payments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`refund_id`) REFERENCES `refunds`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`first_count_id`) REFERENCES `drawer_entries`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "drawer_entries_kind_ck" CHECK("drawer_entries"."kind" in ('cash_payment', 'card_payment', 'cash_refund', 'cash_in', 'cash_out', 'count', 'recount', 'finish')),
	CONSTRAINT "drawer_entries_target_ck" CHECK(
      ("drawer_entries"."advance_sale_id" is null or "drawer_entries"."kind" = 'cash_payment')
      and (("drawer_entries"."bill_payment_id" is not null) + ("drawer_entries"."advance_sale_id" is not null)) = ("drawer_entries"."kind" in ('cash_payment', 'card_payment'))
      and ("drawer_entries"."refund_id" is not null) = ("drawer_entries"."kind" = 'cash_refund')
      and ("drawer_entries"."first_count_id" is not null) = ("drawer_entries"."kind" in ('recount', 'finish'))
      and ("drawer_entries"."waiter_float_id" is null or "drawer_entries"."kind" in ('cash_in', 'cash_out'))
    ),
	CONSTRAINT "drawer_entries_amount_ck" CHECK(
      typeof("drawer_entries"."amount") = 'integer'
      and ("drawer_entries"."kind" not in ('cash_payment', 'card_payment', 'cash_in') or "drawer_entries"."amount" > 0)
      and ("drawer_entries"."kind" not in ('cash_refund', 'cash_out') or "drawer_entries"."amount" < 0)
    )
);
--> statement-breakpoint
CREATE UNIQUE INDEX `drawer_entries_printer_sequence_key` ON `drawer_entries` (`printer_id`,`sequence`);--> statement-breakpoint
CREATE UNIQUE INDEX `drawer_entries_advance_sale_key` ON `drawer_entries` (`advance_sale_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `drawer_entries_bill_payment_key` ON `drawer_entries` (`bill_payment_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `drawer_entries_refund_key` ON `drawer_entries` (`refund_id`);--> statement-breakpoint
CREATE TABLE `waiter_floats` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`opened_at` text NOT NULL,
	`settlement_drawer_id` text,
	`first_count` integer,
	`recount` integer,
	`expected_at_settlement` integer,
	`settled_at` text,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`settlement_drawer_id`) REFERENCES `printers`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "waiter_floats_counts_ck" CHECK(("waiter_floats"."first_count" is null or (typeof("waiter_floats"."first_count") = 'integer' and "waiter_floats"."first_count" >= 0))
        and ("waiter_floats"."recount" is null or (typeof("waiter_floats"."recount") = 'integer' and "waiter_floats"."recount" >= 0 and "waiter_floats"."first_count" is not null))),
	CONSTRAINT "waiter_floats_settlement_ck" CHECK(("waiter_floats"."settled_at" is null and "waiter_floats"."expected_at_settlement" is null)
        or ("waiter_floats"."settled_at" is not null and "waiter_floats"."settlement_drawer_id" is not null and "waiter_floats"."first_count" is not null
          and typeof("waiter_floats"."expected_at_settlement") = 'integer' and "waiter_floats"."expected_at_settlement" >= 0))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `waiter_floats_open_person_key` ON `waiter_floats` (`person_id`) WHERE "waiter_floats"."settled_at" is null;--> statement-breakpoint
CREATE TABLE `drawer_opens` (
	`id` text PRIMARY KEY NOT NULL,
	`device_id` text,
	`printer_id` text,
	`person_id` text NOT NULL,
	`opened_at` text NOT NULL,
	`reason` text NOT NULL,
	`sale_id` text,
	`bill_payment_id` text,
	`tender_refund_id` text,
	`authorized_by` text,
	`via_override` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`printer_id`) REFERENCES `printers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`bill_payment_id`) REFERENCES `bill_payments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tender_refund_id`) REFERENCES `refunds`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`authorized_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "drawer_opens_reason_ck" CHECK("drawer_opens"."reason" in ('cash_sale', 'manual', 'calibration', 'bill_payment', 'bill_refund', 'card_slip', 'tender_refund')),
	CONSTRAINT "drawer_opens_target_ck" CHECK((
        "drawer_opens"."tender_refund_id" is null and (
          ("drawer_opens"."reason" = 'calibration' and "drawer_opens"."printer_id" is not null and "drawer_opens"."device_id" is null and "drawer_opens"."sale_id" is null and "drawer_opens"."bill_payment_id" is null)
          or ("drawer_opens"."reason" = 'bill_payment' and "drawer_opens"."device_id" is not null and "drawer_opens"."bill_payment_id" is not null and "drawer_opens"."sale_id" is null)
          or ("drawer_opens"."reason" = 'bill_refund' and ("drawer_opens"."device_id" is not null or "drawer_opens"."printer_id" is not null) and "drawer_opens"."bill_payment_id" is not null and "drawer_opens"."sale_id" is null)
          or ("drawer_opens"."reason" in ('cash_sale', 'manual') and "drawer_opens"."device_id" is not null and "drawer_opens"."bill_payment_id" is null)
          or ("drawer_opens"."reason" = 'cash_sale' and "drawer_opens"."printer_id" is not null and "drawer_opens"."sale_id" is not null and "drawer_opens"."bill_payment_id" is null)
          or ("drawer_opens"."reason" = 'card_slip' and "drawer_opens"."device_id" is not null and ("drawer_opens"."sale_id" is null) <> ("drawer_opens"."bill_payment_id" is null))
        )
      ) or (
        "drawer_opens"."reason" = 'tender_refund' and ("drawer_opens"."device_id" is not null or "drawer_opens"."printer_id" is not null) and "drawer_opens"."sale_id" is not null
        and "drawer_opens"."tender_refund_id" is not null and "drawer_opens"."bill_payment_id" is null
      ))
);
--> statement-breakpoint
CREATE TABLE `customer_menu_styles` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`appearance` text NOT NULL,
	`logo_image` text,
	`heading_font_hash` text,
	`text_font_hash` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`logo_image`) REFERENCES `media_images`(`filename`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`heading_font_hash`) REFERENCES `media_fonts`(`hash`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`text_font_hash`) REFERENCES `media_fonts`(`hash`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "customer_menu_styles_appearance_ck" CHECK(json_valid("customer_menu_styles"."appearance") and json_type("customer_menu_styles"."appearance") = 'object')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `customer_menu_styles_name_key_uq` ON `customer_menu_styles` (`name_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `customer_menu_styles_one_default_uq` ON `customer_menu_styles` (`is_default`) WHERE "customer_menu_styles"."is_default" = 1;--> statement-breakpoint
CREATE TABLE `categories` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`parent_id` text,
	`color` text,
	FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "categories_color_ck" CHECK("categories"."color" in ('red', 'orange', 'amber', 'yellow', 'lime', 'green', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'purple', 'magenta', 'pink', 'brown', 'grey'))
);
--> statement-breakpoint
CREATE INDEX `categories_parent_idx` ON `categories` (`parent_id`);--> statement-breakpoint
CREATE TABLE `menus` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`home_order` text DEFAULT 'home_first' NOT NULL,
	`online_enabled` integer DEFAULT false NOT NULL,
	`online_address` text,
	`online_photos` text DEFAULT 'large' NOT NULL,
	`customer_menu_style_id` text,
	`customer_print_preferences` text DEFAULT '{"paper":"a4","orientation":"portrait","photos":"none","allergens":"icons","pageColor":"style","layout":"one-column","sections":[]}' NOT NULL,
	`kind` text DEFAULT 'menu' NOT NULL,
	`set_price` integer,
	FOREIGN KEY (`customer_menu_style_id`) REFERENCES `customer_menu_styles`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "menus_home_order_ck" CHECK("menus"."home_order" in ('home_first', 'menu_first')),
	CONSTRAINT "menus_online_photos_ck" CHECK("menus"."online_photos" in ('none', 'small', 'large')),
	CONSTRAINT "menus_customer_print_preferences_ck" CHECK(json_valid("menus"."customer_print_preferences") and json_type("menus"."customer_print_preferences") = 'object'),
	CONSTRAINT "menus_set_offline_ck" CHECK("menus"."kind" = 'menu' or ("menus"."online_enabled" = 0 and "menus"."online_address" is null)),
	CONSTRAINT "menus_kind_ck" CHECK("menus"."kind" in ('menu', 'set_menu')),
	CONSTRAINT "menus_set_terms_ck" CHECK(("menus"."kind" = 'set_menu' and "menus"."set_price" is not null)
        or ("menus"."kind" = 'menu' and "menus"."set_price" is null)),
	CONSTRAINT "menus_set_price_ck" CHECK("menus"."set_price" is null or "menus"."set_price" >= 0),
	CONSTRAINT "menus_set_not_default_ck" CHECK("menus"."kind" = 'menu' or "menus"."is_default" = 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menus_online_address_uq` ON `menus` (`online_address`) WHERE "menus"."active" = 1 and "menus"."kind" = 'menu' and "menus"."online_address" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `menus_one_default_uq` ON `menus` (`is_default`) WHERE "menus"."is_default" = 1;--> statement-breakpoint
CREATE TABLE `products` (
	`id` text PRIMARY KEY NOT NULL,
	`parent_id` text,
	`variant_order` integer DEFAULT 0 NOT NULL,
	`category_id` text,
	`course_id` text,
	`name` text NOT NULL,
	`customer_name` text,
	`description` text,
	`kitchen_name` text,
	`dietary_declarations` text DEFAULT '[]',
	`unit_id` text,
	`unit_price` integer,
	`active` integer DEFAULT true NOT NULL,
	`available` integer DEFAULT true NOT NULL,
	`ordering` text DEFAULT 'public' NOT NULL,
	`image` text,
	`color` text,
	`allergens` text,
	`diet_override` text,
	`custom_item_key` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`course_id`) REFERENCES `kitchen_courses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`unit_id`) REFERENCES `units`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`parent_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "products_ordering_ck" CHECK("products"."ordering" in ('public', 'staff_only', 'not_sold_separately')),
	CONSTRAINT "products_color_ck" CHECK("products"."color" in ('red', 'orange', 'amber', 'yellow', 'lime', 'green', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'purple', 'magenta', 'pink', 'brown', 'grey')),
	CONSTRAINT "products_unit_price_ck" CHECK("products"."unit_price" is null or "products"."unit_price" >= 0),
	CONSTRAINT "products_name_ck" CHECK(trim("products"."name") <> ''),
	CONSTRAINT "products_top_level_owns_ck" CHECK("products"."parent_id" is not null or ("products"."unit_price" is not null and "products"."dietary_declarations" is not null))
);
--> statement-breakpoint
CREATE INDEX `products_image_idx` ON `products` (`image`) WHERE "products"."image" is not null;--> statement-breakpoint
CREATE INDEX `products_unit_idx` ON `products` (`unit_id`);--> statement-breakpoint
CREATE INDEX `products_course_idx` ON `products` (`course_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `products_custom_item_key` ON `products` (`custom_item_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `products_parent_id_key` ON `products` (`parent_id`,`id`);--> statement-breakpoint
CREATE TABLE `purchase_invoice_vat` (
	`id` text PRIMARY KEY NOT NULL,
	`purchase_invoice_id` text NOT NULL,
	`rate` integer NOT NULL,
	`base` integer NOT NULL,
	`tax` integer NOT NULL,
	`kind` text DEFAULT 'ordinary' NOT NULL,
	FOREIGN KEY (`purchase_invoice_id`) REFERENCES `purchase_invoices`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "purchase_invoice_vat_rate_ck" CHECK("purchase_invoice_vat"."rate" >= 0 and "purchase_invoice_vat"."rate" <= 10000),
	CONSTRAINT "purchase_invoice_vat_kind_ck" CHECK("purchase_invoice_vat"."kind" in ('ordinary', 'capital'))
);
--> statement-breakpoint
CREATE INDEX `purchase_invoice_vat_invoice_idx` ON `purchase_invoice_vat` (`purchase_invoice_id`);--> statement-breakpoint
CREATE TABLE `purchase_invoices` (
	`id` text PRIMARY KEY NOT NULL,
	`supplier_tax_id` text NOT NULL,
	`supplier_name` text NOT NULL,
	`supplier_invoice_number` text NOT NULL,
	`issued_on` text NOT NULL,
	`received_on` text NOT NULL,
	`total` integer NOT NULL,
	`regime` text DEFAULT 'general' NOT NULL,
	`deductible_proportion` integer DEFAULT 10000 NOT NULL,
	`note` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "purchase_invoices_regime_ck" CHECK("purchase_invoices"."regime" in ('general', 'equivalence_surcharge')),
	CONSTRAINT "purchase_invoices_deductible_proportion_ck" CHECK("purchase_invoices"."deductible_proportion" >= 0 and "purchase_invoices"."deductible_proportion" <= 10000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `purchase_invoices_supplier_number_key` ON `purchase_invoices` (`supplier_tax_id`,`supplier_invoice_number`,cast("issued_on" as integer));--> statement-breakpoint
CREATE INDEX `purchase_invoices_received_idx` ON `purchase_invoices` (`received_on`);--> statement-breakpoint
CREATE TABLE `device_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`form_factor` text NOT NULL,
	`starter` text,
	`capabilities` text DEFAULT '[]' NOT NULL,
	`inactivity_timeout_seconds` integer,
	`starting_screen` text,
	`order_department_id` text,
	`order_starting_zone_id` text,
	`order_zone_ids` text,
	`printer_lists` text DEFAULT '{}' NOT NULL,
	`kitchen_views` text DEFAULT '{}' NOT NULL,
	`card_readers` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`retired_at` text,
	FOREIGN KEY (`order_department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_starting_zone_id`) REFERENCES `floor_zones`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "device_profiles_starter_ck" CHECK("device_profiles"."starter" in ('counter', 'waiter')),
	CONSTRAINT "device_profiles_form_factor_ck" CHECK("device_profiles"."form_factor" in ('pos', 'kds')),
	CONSTRAINT "device_profiles_printer_lists_ck" CHECK(json_valid("device_profiles"."printer_lists") and json_type("device_profiles"."printer_lists") = 'object'),
	CONSTRAINT "device_profiles_kitchen_views_ck" CHECK(json_valid("device_profiles"."kitchen_views") and json_type("device_profiles"."kitchen_views") = 'object'),
	CONSTRAINT "device_profiles_card_readers_ck" CHECK(json_valid("device_profiles"."card_readers") and json_type("device_profiles"."card_readers") = 'object'),
	CONSTRAINT "device_profiles_order_scope_ck" CHECK(("device_profiles"."order_department_id" is null) = ("device_profiles"."order_starting_zone_id" is null)
          and ("device_profiles"."order_department_id" is not null or "device_profiles"."order_zone_ids" is null)),
	CONSTRAINT "device_profiles_order_zone_ids_ck" CHECK(json_valid("device_profiles"."order_zone_ids") and json_type("device_profiles"."order_zone_ids") = 'array')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `device_profiles_live_name_key` ON `device_profiles` (`name`) WHERE "device_profiles"."retired_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `device_profiles_live_starter_key` ON `device_profiles` (`starter`) WHERE "device_profiles"."retired_at" is null and "device_profiles"."starter" is not null;--> statement-breakpoint
CREATE TABLE `custom_themes` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`name_key` text NOT NULL,
	`in_use` integer,
	`theme` text NOT NULL,
	`logo_light_image` text,
	`logo_dark_image` text,
	`updated_at` text NOT NULL,
	FOREIGN KEY (`logo_light_image`) REFERENCES `media_images`(`filename`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`logo_dark_image`) REFERENCES `media_images`(`filename`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "custom_themes_in_use_ck" CHECK("custom_themes"."in_use" = 1),
	CONSTRAINT "custom_themes_logo_ck" CHECK("custom_themes"."logo_dark_image" is null or "custom_themes"."logo_light_image" is not null)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `custom_themes_name_key_uq` ON `custom_themes` (`name_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `custom_themes_in_use_uq` ON `custom_themes` (`in_use`);--> statement-breakpoint
CREATE TABLE `bill_kept_tips` (
	`id` text PRIMARY KEY NOT NULL,
	`bill_payment_id` text NOT NULL,
	`amount` integer NOT NULL,
	`kept_by` text NOT NULL,
	`kept_at` text NOT NULL,
	`invoice_correction_id` text,
	FOREIGN KEY (`bill_payment_id`) REFERENCES `bill_payments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`kept_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`invoice_correction_id`) REFERENCES `invoice_corrections`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "bill_kept_tips_amount_ck" CHECK("bill_kept_tips"."amount" > 0)
);
--> statement-breakpoint
CREATE INDEX `bill_kept_tips_payment_idx` ON `bill_kept_tips` (`bill_payment_id`);--> statement-breakpoint
CREATE INDEX `bill_kept_tips_at_idx` ON `bill_kept_tips` (`kept_at`);--> statement-breakpoint
CREATE INDEX `bill_kept_tips_correction_idx` ON `bill_kept_tips` (`invoice_correction_id`) WHERE "bill_kept_tips"."invoice_correction_id" is not null;--> statement-breakpoint
CREATE TABLE `bill_payments` (
	`id` text PRIMARY KEY NOT NULL,
	`working_order_id` text NOT NULL,
	`submission_id` text NOT NULL,
	`phone_id` text,
	`fingerprint` text NOT NULL,
	`kind` text NOT NULL,
	`share_of` integer,
	`method` text NOT NULL,
	`applied` integer NOT NULL,
	`tip` integer DEFAULT 0 NOT NULL,
	`held` integer DEFAULT 0 NOT NULL,
	`tendered` integer,
	`remaining_after` integer,
	`state` text NOT NULL,
	`requested_by` text,
	`waiter_float_id` text,
	`source` text NOT NULL,
	`device_id` text,
	`created_at` text NOT NULL,
	`received_at` text,
	`failed_at` text,
	`reader_choice` text,
	`reader_chosen_by` text,
	`reader_chosen_at` text,
	`reader_checked_at` text,
	`attested_by` text,
	`attestation_note` text,
	`receipt_email` text,
	`own_receipt` integer DEFAULT false NOT NULL,
	`invoice_type` text,
	`recipient_tax_id` text,
	`recipient_legal_name` text,
	`recipient_address` text,
	`recipient_country_code` text,
	`recipient_identifier_type` text,
	`recipient_identifier_country_code` text,
	`invoice_delivery` text,
	`received_after_row` integer,
	FOREIGN KEY (`waiter_float_id`) REFERENCES `waiter_floats`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`reader_chosen_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`requested_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`attested_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "bill_payments_kind_ck" CHECK("bill_payments"."kind" in ('contribution', 'share')),
	CONSTRAINT "bill_payments_source_ck" CHECK("bill_payments"."source" in ('device', 'dashboard', 'demo_seed', 'readiness_test', 'operator_script', 'business_day_close', 'customer')),
	CONSTRAINT "bill_payments_source_device_ck" CHECK(("bill_payments"."source" = 'device') = ("bill_payments"."device_id" is not null)),
	CONSTRAINT "bill_payments_requester_ck" CHECK(("bill_payments"."source" = 'customer') = ("bill_payments"."requested_by" is null)),
	CONSTRAINT "bill_payments_receipt_email_ck" CHECK("bill_payments"."receipt_email" is null or ("bill_payments"."source" = 'customer' and "bill_payments"."state" in ('pending', 'received'))),
	CONSTRAINT "bill_payments_method_ck" CHECK("bill_payments"."method" in ('cash', 'card', 'booking_advance')),
	CONSTRAINT "bill_payments_waiter_float_ck" CHECK("bill_payments"."waiter_float_id" is null or "bill_payments"."method" = 'cash'),
	CONSTRAINT "bill_payments_state_ck" CHECK("bill_payments"."state" in ('pending', 'received', 'failed', 'declined')),
	CONSTRAINT "bill_payments_share_of_ck" CHECK(("bill_payments"."kind" = 'share') = ("bill_payments"."share_of" is not null) and ("bill_payments"."share_of" is null or "bill_payments"."share_of" >= 1)),
	CONSTRAINT "bill_payments_amounts_ck" CHECK("bill_payments"."applied" >= 0 and "bill_payments"."tip" >= 0 and typeof("bill_payments"."held") = 'integer' and "bill_payments"."held" >= 0 and "bill_payments"."applied" + "bill_payments"."tip" + "bill_payments"."held" > 0),
	CONSTRAINT "bill_payments_tendered_ck" CHECK(("bill_payments"."method" = 'cash') = ("bill_payments"."tendered" is not null) and ("bill_payments"."tendered" is null or "bill_payments"."tendered" >= "bill_payments"."applied" + "bill_payments"."tip" + "bill_payments"."held")),
	CONSTRAINT "bill_payments_received_at_ck" CHECK(("bill_payments"."state" in ('received', 'declined')) = ("bill_payments"."received_at" is not null)),
	CONSTRAINT "bill_payments_failed_at_ck" CHECK(("bill_payments"."state" = 'failed') = ("bill_payments"."failed_at" is not null)),
	CONSTRAINT "bill_payments_attestation_ck" CHECK(("bill_payments"."attested_by" is null) = ("bill_payments"."attestation_note" is null) and ("bill_payments"."attested_by" is null or ("bill_payments"."state" <> 'pending' and coalesce(length(trim("bill_payments"."attestation_note")), 0) > 0)))
);
--> statement-breakpoint
CREATE INDEX `bill_payments_held_idx` ON `bill_payments` (`working_order_id`) WHERE "bill_payments"."held" > 0;--> statement-breakpoint
CREATE UNIQUE INDEX `bill_payments_submission_key` ON `bill_payments` (`working_order_id`,`submission_id`);--> statement-breakpoint
CREATE TABLE `bill_advances` (
	`id` text PRIMARY KEY NOT NULL,
	`working_order_id` text NOT NULL,
	`advance_sale_id` text NOT NULL,
	`bill_payment_id` text NOT NULL,
	`order_label` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`advance_sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`bill_payment_id`) REFERENCES `bill_payments`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `bill_advances_bill_payment_key` ON `bill_advances` (`bill_payment_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `bill_advances_advance_sale_key` ON `bill_advances` (`advance_sale_id`);--> statement-breakpoint
CREATE TABLE `advance_outcomes` (
	`id` text PRIMARY KEY NOT NULL,
	`advance_sale_id` text NOT NULL,
	`corrective_sale_id` text,
	`refund_id` text,
	`outcome` text NOT NULL,
	`amount` integer NOT NULL,
	`recorded_by` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`advance_sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`corrective_sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`recorded_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`refund_id`) REFERENCES `refunds`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "advance_outcomes_outcome_ck" CHECK("advance_outcomes"."outcome" in ('kept', 'given_back', 'vat_given_back')),
	CONSTRAINT "advance_outcomes_amount_ck" CHECK("advance_outcomes"."amount" > 0),
	CONSTRAINT "advance_outcomes_corrective_ck" CHECK(("advance_outcomes"."corrective_sale_id" is null) = ("advance_outcomes"."outcome" = 'vat_given_back'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `advance_outcomes_vat_given_back_key` ON `advance_outcomes` (`advance_sale_id`) WHERE "advance_outcomes"."outcome" = 'vat_given_back';--> statement-breakpoint
CREATE INDEX `advance_outcomes_advance_sale_idx` ON `advance_outcomes` (`advance_sale_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `advance_outcomes_refund_key` ON `advance_outcomes` (`refund_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `advance_outcomes_corrective_sale_key` ON `advance_outcomes` (`corrective_sale_id`);--> statement-breakpoint
CREATE TABLE `advance_places` (
	`advance_sale_id` text PRIMARY KEY NOT NULL,
	`note` text,
	`printer_id` text,
	FOREIGN KEY (`advance_sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`printer_id`) REFERENCES `printers`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE `bill_reopenings` (
	`id` text PRIMARY KEY NOT NULL,
	`working_order_id` text NOT NULL,
	`reopened_at` text NOT NULL,
	`reopened_by` text,
	`reopened_by_close` integer DEFAULT false NOT NULL,
	`authorized_by` text,
	`approved_on_device_id` text,
	`approved_in_session_id` text,
	`party_at_reopening` text,
	`status_before` text NOT NULL,
	`settled_at_before` text,
	`reopened_version_id` text NOT NULL,
	`closed_at` text,
	`closed_by` text,
	`closed_how` text,
	`corrective_sale_id` text,
	`printed_lines` text,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`reopened_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`authorized_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`closed_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`reopened_version_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`corrective_sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`approved_on_device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`party_at_reopening`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "bill_reopenings_status_before_ck" CHECK("bill_reopenings"."status_before" in ('placed', 'settled')),
	CONSTRAINT "bill_reopenings_closed_how_ck" CHECK("bill_reopenings"."closed_how" in ('unchanged', 'printed', 'emailed', 'day_close', 'split')),
	CONSTRAINT "bill_reopenings_closed_ck" CHECK(("bill_reopenings"."closed_at" is null and "bill_reopenings"."closed_by" is null and "bill_reopenings"."closed_how" is null
          and "bill_reopenings"."corrective_sale_id" is null)
        or ("bill_reopenings"."closed_at" is not null and "bill_reopenings"."closed_how" is not null)),
	CONSTRAINT "bill_reopenings_reopener_ck" CHECK(("bill_reopenings"."reopened_by" is null) = "bill_reopenings"."reopened_by_close"
        and ("bill_reopenings"."reopened_by" is not null or ("bill_reopenings"."authorized_by" is null and "bill_reopenings"."closed_by" is null
          and coalesce("bill_reopenings"."closed_how", 'day_close') = 'day_close'))),
	CONSTRAINT "bill_reopenings_approved_where_ck" CHECK(("bill_reopenings"."approved_on_device_id" is null) = ("bill_reopenings"."approved_in_session_id" is null)
        and ("bill_reopenings"."approved_on_device_id" is null or "bill_reopenings"."authorized_by" is not null)),
	CONSTRAINT "bill_reopenings_printed_lines_ck" CHECK("bill_reopenings"."printed_lines" is null
        or ("bill_reopenings"."corrective_sale_id" is not null and json_valid("bill_reopenings"."printed_lines") and json_type("bill_reopenings"."printed_lines") = 'object')),
	CONSTRAINT "bill_reopenings_unchanged_ck" CHECK("bill_reopenings"."closed_how" <> 'unchanged' or "bill_reopenings"."corrective_sale_id" is null)
);
--> statement-breakpoint
CREATE INDEX `bill_reopenings_working_order_idx` ON `bill_reopenings` (`working_order_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `bill_reopenings_open_bill_key` ON `bill_reopenings` (`working_order_id`) WHERE "bill_reopenings"."closed_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `bill_reopenings_corrective_sale_key` ON `bill_reopenings` (`corrective_sale_id`);--> statement-breakpoint
CREATE TABLE `reopening_take_offs` (
	`record_id` text PRIMARY KEY NOT NULL,
	`reopening_id` text NOT NULL,
	`before` text NOT NULL,
	`can_put_back` integer NOT NULL,
	`put_back_at` text,
	FOREIGN KEY (`record_id`) REFERENCES `adjustments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`reopening_id`) REFERENCES `bill_reopenings`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "reopening_take_offs_before_ck" CHECK(json_valid("reopening_take_offs"."before") and json_type("reopening_take_offs"."before") = 'object')
);
--> statement-breakpoint
CREATE INDEX `reopening_take_offs_reopening_idx` ON `reopening_take_offs` (`reopening_id`);--> statement-breakpoint
CREATE TABLE `copied_bill_answers` (
	`id` text PRIMARY KEY NOT NULL,
	`working_order_id` text NOT NULL,
	`bill_revision` integer NOT NULL,
	`answer` text NOT NULL,
	`old_invoice_number` text,
	`sale_id` text,
	`person_id` text,
	`answered_at` text NOT NULL,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "copied_bill_answers_answer_ck" CHECK("copied_bill_answers"."answer" in ('normal', 'paid_on_old_box', 'sold_on_old_box')),
	CONSTRAINT "copied_bill_answers_old_invoice_ck" CHECK(case "copied_bill_answers"."answer" when 'normal' then "copied_bill_answers"."old_invoice_number" is null and "copied_bill_answers"."sale_id" is null and "copied_bill_answers"."person_id" is not null when 'paid_on_old_box' then "copied_bill_answers"."person_id" is not null when 'sold_on_old_box' then "copied_bill_answers"."old_invoice_number" is null and "copied_bill_answers"."sale_id" is not null and "copied_bill_answers"."person_id" is null else 0 end)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `copied_bill_answers_bill_revision_key` ON `copied_bill_answers` (`working_order_id`,`bill_revision`);--> statement-breakpoint
CREATE TABLE `returned_refund_matches` (
	`returned_refund_id` text PRIMARY KEY NOT NULL,
	`node_id` text NOT NULL,
	`refund_id` text NOT NULL,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`refund_id`) REFERENCES `refunds`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `returned_refund_matches_refund_idx` ON `returned_refund_matches` (`refund_id`);--> statement-breakpoint
CREATE TABLE `returned_sale_bills` (
	`sale_id` text PRIMARY KEY NOT NULL,
	`working_order_id` text NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `returned_sale_bills_working_order_idx` ON `returned_sale_bills` (`working_order_id`);--> statement-breakpoint
CREATE TABLE `sale_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`line_no` integer NOT NULL,
	`name` text NOT NULL,
	`descriptions` text NOT NULL,
	`variant_name` text,
	`variant_descriptions` text,
	`variant_kitchen_name` text,
	`kitchen_name` text,
	`option_snapshots` text DEFAULT '[]' NOT NULL,
	`unit_name` text,
	`unit_precision` integer,
	`hardware_unit` text,
	`quantity` integer NOT NULL,
	`price_quantity` integer DEFAULT 1000 NOT NULL,
	`unit_price` integer NOT NULL,
	`vat_rate` integer NOT NULL,
	`line_total` integer NOT NULL,
	`category` text,
	`parent_line_id` text,
	`product_id` text,
	`parent_product_id` text,
	`menu_id` text,
	`menu_version_id` text,
	`line_gross` integer,
	`list_gross` integer,
	`list_unit_price_gross` integer,
	`classification` text,
	`corrects_line_id` text,
	`advance_role` text,
	`deducts_sale_id` text,
	`set_menu_role` text,
	`set_menu_part` integer,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`parent_line_id`) REFERENCES `sale_lines`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`corrects_line_id`) REFERENCES `sale_lines`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`deducts_sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "sale_lines_advance_role_ck" CHECK("sale_lines"."advance_role" in ('payment_on_account', 'deduction')),
	CONSTRAINT "sale_lines_set_menu_role_ck" CHECK("sale_lines"."set_menu_role" in ('set_menu', 'dish')),
	CONSTRAINT "sale_lines_hardware_unit_ck" CHECK("sale_lines"."hardware_unit" in ('kg', 'g', 'mg', 'l', 'ml')),
	CONSTRAINT "sale_lines_advance_ck" CHECK(("sale_lines"."advance_role" is 'deduction') = ("sale_lines"."deducts_sale_id" is not null)),
	CONSTRAINT "sale_lines_unit_precision_ck" CHECK("sale_lines"."unit_precision" is null or "sale_lines"."unit_precision" between 0 and 3),
	CONSTRAINT "sale_lines_quantity_ck" CHECK("sale_lines"."quantity" <> 0),
	CONSTRAINT "sale_lines_price_quantity_ck" CHECK("sale_lines"."price_quantity" > 0),
	CONSTRAINT "sale_lines_vat_rate_ck" CHECK("sale_lines"."vat_rate" >= 0 and "sale_lines"."vat_rate" <= 10000),
	CONSTRAINT "sale_lines_line_no_ck" CHECK("sale_lines"."line_no" >= 1)
);
--> statement-breakpoint
CREATE INDEX `sale_lines_sale_idx` ON `sale_lines` (`sale_id`);--> statement-breakpoint
CREATE INDEX `sale_lines_deducts_sale_idx` ON `sale_lines` (`deducts_sale_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `sale_lines_line_no_key` ON `sale_lines` (`sale_id`,`line_no`);--> statement-breakpoint
CREATE TABLE `sale_reissues` (
	`id` text PRIMARY KEY NOT NULL,
	`original_sale_id` text NOT NULL,
	`credit_sale_id` text NOT NULL,
	`invoice_sale_id` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`original_sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`credit_sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`invoice_sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `sale_reissues_original_key` ON `sale_reissues` (`original_sale_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `sale_reissues_credit_key` ON `sale_reissues` (`credit_sale_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `sale_reissues_invoice_key` ON `sale_reissues` (`invoice_sale_id`);--> statement-breakpoint
CREATE TABLE `sale_settlements` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`settled_at` text NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sale_settlements_sale_key` ON `sale_settlements` (`sale_id`);--> statement-breakpoint
CREATE TABLE `sales` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`device_id` text,
	`series_id` text NOT NULL,
	`node_id` text NOT NULL,
	`invoice_number` integer NOT NULL,
	`issued_at` text NOT NULL,
	`issued_offset_minutes` integer NOT NULL,
	`total` integer NOT NULL,
	`vat_breakdown` text NOT NULL,
	`locale` text NOT NULL,
	`invoice_locales` text NOT NULL,
	`fiscal_backend` text NOT NULL,
	`fiscal_state` text NOT NULL,
	`corrects_sale_id` text,
	`replaces_original` integer DEFAULT false NOT NULL,
	`correction_reason` text,
	`restates_sale_id` text,
	`restated_total` integer,
	`restated_vat_breakdown` text,
	`repeats_sale_id` text,
	`credits_sale_id` text,
	`supply_day` text,
	`counterparty_tax_id` text,
	`counterparty_legal_name` text,
	`counterparty_country_code` text,
	`counterparty_identifier_type` text,
	`counterparty_identifier_country_code` text,
	`counterparty_address` text,
	`taxpayer_domicile` text,
	`authorized_by` text,
	`operator_id` text,
	`receipt_guest_count` integer,
	`receipt_department_id` text,
	`receipt_trading_name` text,
	`receipt_prints_trading_name` integer,
	`working_order_id` text,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`series_id`) REFERENCES `invoice_series`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`corrects_sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`credits_sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`restates_sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`repeats_sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`authorized_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`operator_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`receipt_department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "sales_replaces_original_ck" CHECK("sales"."replaces_original" = 0 or "sales"."corrects_sale_id" is not null),
	CONSTRAINT "sales_replaces_original_flag_ck" CHECK("sales"."replaces_original" in (0, 1)),
	CONSTRAINT "sales_corrects_other_ck" CHECK("sales"."corrects_sale_id" <> "sales"."id"),
	CONSTRAINT "sales_correction_reason_ck" CHECK(("sales"."correction_reason" is null) = ("sales"."corrects_sale_id" is null)),
	CONSTRAINT "sales_correction_reason_value_ck" CHECK("sales"."correction_reason" in ('article_80', 'other')),
	CONSTRAINT "sales_credit_ck" CHECK("sales"."credits_sale_id" is null or ("sales"."corrects_sale_id" is null and "sales"."replaces_original" = 0
        and "sales"."counterparty_tax_id" is null and "sales"."total" < 0)),
	CONSTRAINT "sales_repeats_ck" CHECK("sales"."repeats_sale_id" is null or ("sales"."corrects_sale_id" is not null and "sales"."replaces_original" = 0
        and "sales"."total" = 0 and "sales"."repeats_sale_id" <> "sales"."id")),
	CONSTRAINT "sales_restates_other_ck" CHECK("sales"."restates_sale_id" <> "sales"."id"),
	CONSTRAINT "sales_restatement_ck" CHECK(("sales"."restates_sale_id" is null and "sales"."restated_total" is null
          and "sales"."restated_vat_breakdown" is null)
        or ("sales"."restates_sale_id" is not null and "sales"."corrects_sale_id" is not null
          and "sales"."replaces_original" = 0 and "sales"."restated_total" is not null
          and "sales"."restated_total" > 0
          and "sales"."restated_vat_breakdown" is not null)),
	CONSTRAINT "sales_total_ck" CHECK("sales"."total" >= 0 or "sales"."corrects_sale_id" is not null or "sales"."credits_sale_id" is not null),
	CONSTRAINT "sales_invoice_number_ck" CHECK("sales"."invoice_number" >= 1),
	CONSTRAINT "sales_invoice_locales_ck" CHECK(json_array_length("sales"."invoice_locales") between 1 and 2),
	CONSTRAINT "sales_locale_member_ck" CHECK(instr("sales"."invoice_locales", '"' || "sales"."locale" || '"') > 0),
	CONSTRAINT "sales_issued_offset_ck" CHECK("sales"."issued_offset_minutes" between -840 and 840),
	CONSTRAINT "sales_fiscal_state_ck" CHECK("sales"."fiscal_state" in ('recorded', 'not_applicable')),
	CONSTRAINT "sales_receipt_guest_count_ck" CHECK("sales"."receipt_guest_count" is null or (typeof("sales"."receipt_guest_count") = 'integer' and "sales"."receipt_guest_count" between 1 and 999)),
	CONSTRAINT "sales_receipt_header_ck" CHECK(("sales"."receipt_trading_name" is null) = ("sales"."receipt_prints_trading_name" is null)
        and ("sales"."receipt_department_id" is null or "sales"."receipt_trading_name" is not null)),
	CONSTRAINT "sales_receipt_guest_count_recorded_ck" CHECK("sales"."receipt_guest_count" is null or "sales"."receipt_trading_name" is not null),
	CONSTRAINT "sales_customer_original_ck" CHECK("sales"."source" <> 'customer' or ("sales"."credits_sale_id" is null and
        ("sales"."corrects_sale_id" is null or ("sales"."total" < 0 and "sales"."replaces_original" = 0
          and "sales"."restates_sale_id" is null and "sales"."counterparty_tax_id" is null)))),
	CONSTRAINT "sales_customer_operator_ck" CHECK("sales"."source" <> 'customer' or "sales"."operator_id" is null),
	CONSTRAINT "sales_source_ck" CHECK("sales"."source" in ('device', 'dashboard', 'demo_seed', 'readiness_test', 'operator_script', 'business_day_close', 'customer')),
	CONSTRAINT "sales_source_device_ck" CHECK(("sales"."source" = 'device') = ("sales"."device_id" is not null))
);
--> statement-breakpoint
CREATE INDEX `sales_issued_idx` ON `sales` (`issued_at`);--> statement-breakpoint
CREATE INDEX `sales_fiscal_state_idx` ON `sales` (`fiscal_state`);--> statement-breakpoint
CREATE INDEX `sales_supply_day_idx` ON `sales` (`supply_day`) WHERE "sales"."supply_day" is not null;--> statement-breakpoint
CREATE INDEX `sales_corrects_idx` ON `sales` (`corrects_sale_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `sales_one_replacement_uq` ON `sales` (`corrects_sale_id`,`node_id`) WHERE "sales"."replaces_original" = 1;--> statement-breakpoint
CREATE UNIQUE INDEX `sales_one_credit_uq` ON `sales` (`credits_sale_id`,`node_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `sales_one_restatement_uq` ON `sales` (`restates_sale_id`,`node_id`) WHERE "sales"."restates_sale_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `sales_one_repeat_uq` ON `sales` (`repeats_sale_id`,`node_id`) WHERE "sales"."repeats_sale_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `sales_series_invoice_number_key` ON `sales` (`series_id`,`invoice_number`);--> statement-breakpoint
CREATE UNIQUE INDEX `sales_working_order_id_key` ON `sales` (`working_order_id`);--> statement-breakpoint
CREATE TABLE `tenders` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`method` text NOT NULL,
	`amount` integer NOT NULL,
	`cash_tendered` integer,
	`tip_amount` integer DEFAULT 0 NOT NULL,
	`settled_at` text NOT NULL,
	`bill_payment_id` text,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`bill_payment_id`) REFERENCES `bill_payments`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "tenders_amount_ck" CHECK("tenders"."amount" > 0),
	CONSTRAINT "tenders_cash_tendered_ck" CHECK("tenders"."cash_tendered" is null or ("tenders"."method" = 'cash' and "tenders"."cash_tendered" >= "tenders"."amount")),
	CONSTRAINT "tenders_tip_amount_ck" CHECK("tenders"."tip_amount" >= 0 and "tenders"."tip_amount" <= "tenders"."amount"),
	CONSTRAINT "tenders_method_ck" CHECK("tenders"."method" in ('cash', 'card', 'voucher', 'deferred', 'other'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `tenders_bill_payment_key` ON `tenders` (`bill_payment_id`) WHERE "tenders"."bill_payment_id" is not null;--> statement-breakpoint
CREATE INDEX `tenders_sale_idx` ON `tenders` (`sale_id`);--> statement-breakpoint
CREATE TABLE `sale_voids` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`reason` text NOT NULL,
	`voided_at` text NOT NULL,
	`voided_by` text,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`voided_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `sale_voids_voided_at_idx` ON `sale_voids` (`voided_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `sale_voids_sale_id_key` ON `sale_voids` (`sale_id`);--> statement-breakpoint
CREATE TABLE `unpaid_departures` (
	`id` text PRIMARY KEY NOT NULL,
	`party_id` text,
	`working_order_id` text NOT NULL,
	`sale_id` text NOT NULL,
	`amount` integer NOT NULL,
	`reason` text NOT NULL,
	`recorded_by` text,
	`authorized_by` text,
	`source` text NOT NULL,
	`device_id` text,
	`recorded_at` text NOT NULL,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`recorded_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`authorized_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "unpaid_departures_amount_ck" CHECK("unpaid_departures"."amount" > 0),
	CONSTRAINT "unpaid_departures_person_ck" CHECK(("unpaid_departures"."recorded_by" is null) = ("unpaid_departures"."source" = 'business_day_close')
        and ("unpaid_departures"."authorized_by" is null) = ("unpaid_departures"."source" = 'business_day_close')),
	CONSTRAINT "unpaid_departures_source_ck" CHECK("unpaid_departures"."source" in ('device', 'dashboard', 'fiscal_filing', 'payment_check', 'kitchen_timer', 'demo_seed', 'readiness_test', 'operator_script', 'business_day_close', 'handover_return')),
	CONSTRAINT "unpaid_departures_source_device_ck" CHECK(("unpaid_departures"."source" = 'device') = ("unpaid_departures"."device_id" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `unpaid_departures_working_order_key` ON `unpaid_departures` (`working_order_id`);--> statement-breakpoint
CREATE TABLE `deferred_closures` (
	`id` text PRIMARY KEY NOT NULL,
	`working_order_id` text NOT NULL,
	`sale_id` text NOT NULL,
	`fingerprint` text NOT NULL,
	`actor_id` text NOT NULL,
	`source` text NOT NULL,
	`device_id` text,
	`node_id` text NOT NULL,
	`closed_at` text NOT NULL,
	`business_day` text NOT NULL,
	`result` text NOT NULL,
	FOREIGN KEY (`actor_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "deferred_closures_business_day_ck" CHECK(length("deferred_closures"."business_day") = 10 and "deferred_closures"."business_day" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "deferred_closures_source_ck" CHECK("deferred_closures"."source" in ('device', 'dashboard', 'fiscal_filing', 'payment_check', 'kitchen_timer', 'demo_seed', 'readiness_test', 'operator_script', 'business_day_close', 'handover_return')),
	CONSTRAINT "deferred_closures_source_device_ck" CHECK(("deferred_closures"."source" = 'device') = ("deferred_closures"."device_id" is not null))
);
--> statement-breakpoint
CREATE INDEX `deferred_closures_node_day_idx` ON `deferred_closures` (`node_id`,`business_day`,`closed_at`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `deferred_closures_working_order_key` ON `deferred_closures` (`working_order_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `deferred_closures_sale_key` ON `deferred_closures` (`sale_id`);--> statement-breakpoint
CREATE TABLE `incidents` (
	`id` text PRIMARY KEY NOT NULL,
	`source` text NOT NULL,
	`device_id` text,
	`sale_id` text,
	`working_order_id` text,
	`code` text NOT NULL,
	`params` text DEFAULT '{}' NOT NULL,
	`severity` text NOT NULL,
	`detected_at` text NOT NULL,
	`release_version` text,
	`acknowledged_at` text,
	`acknowledged_by` text,
	`acknowledged_note` text,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`acknowledged_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "incidents_severity_ck" CHECK("incidents"."severity" in ('warning', 'error')),
	CONSTRAINT "incidents_code_ck" CHECK("incidents"."code" <> ''),
	CONSTRAINT "incidents_source_ck" CHECK("incidents"."source" in ('device', 'dashboard', 'fiscal_filing', 'payment_check', 'kitchen_timer', 'demo_seed', 'readiness_test', 'operator_script', 'business_day_close', 'handover_return', 'customer', 'backup')),
	CONSTRAINT "incidents_source_device_ck" CHECK(("incidents"."source" = 'device') = ("incidents"."device_id" is not null))
);
--> statement-breakpoint
CREATE INDEX `incidents_origin_open_idx` ON `incidents` (`source`,`device_id`,`detected_at`);--> statement-breakpoint
CREATE INDEX `incidents_handled_idx` ON `incidents` (`acknowledged_at`);--> statement-breakpoint
CREATE INDEX `incidents_code_detected_idx` ON `incidents` (`code`,`detected_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `incidents_open_dedup` ON `incidents` (`source`,case when "device_id" is null then '' else "device_id" end,`code`,case when "sale_id" is null then '' else "sale_id" end,case when "working_order_id" is null then '' else "working_order_id" end,case when "params" ->> 'foundRefundId' is null then '' else "params" ->> 'foundRefundId' end) WHERE "incidents"."acknowledged_at" is null;--> statement-breakpoint
CREATE TABLE `change_log` (
	`id` text PRIMARY KEY NOT NULL,
	`payload` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `deployment` (
	`id` integer PRIMARY KEY NOT NULL,
	`environment` text NOT NULL,
	`practice` text,
	`stamped_at` text NOT NULL,
	CONSTRAINT "deployment_singleton_ck" CHECK("deployment"."id" = 1),
	CONSTRAINT "deployment_environment_ck" CHECK("deployment"."environment" in ('production', 'preproduction')),
	CONSTRAINT "deployment_practice_ck" CHECK("deployment"."practice" is null or ("deployment"."practice" in ('demo', 'prepare') and "deployment"."environment" = 'preproduction'))
);
--> statement-breakpoint
CREATE TABLE `node_membership` (
	`id` integer PRIMARY KEY DEFAULT 1 NOT NULL,
	`document` text NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "node_membership_singleton_ck" CHECK("node_membership"."id" = 1)
);
--> statement-breakpoint
CREATE TABLE `node_sealed_state` (
	`node_id` text PRIMARY KEY NOT NULL,
	`sealed` blob NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE TABLE `master_keys` (
	`number` integer PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`check_value` text NOT NULL,
	`public_key` blob NOT NULL,
	`made_at` text NOT NULL,
	`made_by` text,
	FOREIGN KEY (`made_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE `invoice_deliveries` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`print_job_id` text,
	`printer_id` text,
	`request_key` text NOT NULL,
	`medium` text NOT NULL,
	`designation` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`generation` integer NOT NULL,
	`recipient` text,
	`made_by_retry` integer DEFAULT false NOT NULL,
	`printer_chosen` integer DEFAULT false NOT NULL,
	`person_id` text,
	`created_at` text NOT NULL,
	`completed_at` text,
	`expired_at` text,
	`failure_code` text,
	`reported_outcome` text,
	`reported_at` text,
	`reported_failure_code` text,
	FOREIGN KEY (`print_job_id`) REFERENCES `print_jobs`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`printer_id`) REFERENCES `printers`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "invoice_deliveries_medium_ck" CHECK("invoice_deliveries"."medium" in ('email', 'a4', 'receipt')),
	CONSTRAINT "invoice_deliveries_designation_ck" CHECK("invoice_deliveries"."designation" in ('original', 'duplicate')),
	CONSTRAINT "invoice_deliveries_status_ck" CHECK("invoice_deliveries"."status" in ('queued', 'sending', 'sent', 'failed', 'unknown')),
	CONSTRAINT "invoice_deliveries_generation_ck" CHECK("invoice_deliveries"."generation" > 0),
	CONSTRAINT "invoice_deliveries_person_ck" CHECK("invoice_deliveries"."person_id" is not null or "invoice_deliveries"."medium" = 'receipt'
        or ("invoice_deliveries"."medium" = 'email' and "invoice_deliveries"."designation" = 'original'
          and "invoice_deliveries"."made_by_retry" = 0)),
	CONSTRAINT "invoice_deliveries_email_ck" CHECK(("invoice_deliveries"."medium" = 'email') = ("invoice_deliveries"."recipient" is not null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `invoice_deliveries_print_job_uq` ON `invoice_deliveries` (`print_job_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `invoice_deliveries_request_uq` ON `invoice_deliveries` (`sale_id`,`request_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `invoice_deliveries_generation_uq` ON `invoice_deliveries` (`sale_id`,`generation`);--> statement-breakpoint
CREATE UNIQUE INDEX `invoice_deliveries_active_uq` ON `invoice_deliveries` (`sale_id`) WHERE "invoice_deliveries"."status" in ('queued', 'sending');--> statement-breakpoint
CREATE TABLE `refunds` (
	`id` text PRIMARY KEY NOT NULL,
	`bill_payment_id` text,
	`sale_id` text,
	`tender_id` text,
	`submission_id` text NOT NULL,
	`late_refund_of` text,
	`fingerprint` text NOT NULL,
	`applied_amount` integer NOT NULL,
	`tip_amount` integer DEFAULT 0 NOT NULL,
	`kept_tip_amount` integer DEFAULT 0 NOT NULL,
	`note` text,
	`reason` text NOT NULL,
	`authorized_by` text,
	`requested_by` text,
	`attested_by` text,
	`reviewed_by` text,
	`reviewed_at` text,
	`review_note` text,
	`attestation_note` text,
	`source` text NOT NULL,
	`device_id` text,
	`node_id` text NOT NULL,
	`method` text NOT NULL,
	`manual` integer DEFAULT false NOT NULL,
	`provider` text,
	`provider_payment_ref` text,
	`state` text NOT NULL,
	`created_at` text NOT NULL,
	`completed_at` text,
	`failed_at` text,
	`sent_at` text,
	`send_count` integer DEFAULT 0 NOT NULL,
	`refs_before_send` text,
	`provider_refund_ref` text,
	`provider_status` text,
	`last_lookup_answer` text,
	`counted` integer DEFAULT false NOT NULL,
	`last_lookup_at` text,
	`next_retry_at` text,
	`drawer_opened_at` text,
	`receipt_by` text,
	`receipt_to` text,
	FOREIGN KEY (`reviewed_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`bill_payment_id`) REFERENCES `bill_payments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`tender_id`) REFERENCES `tenders`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`authorized_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`requested_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`attested_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`late_refund_of`) REFERENCES `refunds`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "refunds_source_ck" CHECK("refunds"."source" in ('device', 'dashboard', 'demo_seed', 'readiness_test', 'operator_script', 'business_day_close', 'customer', 'payment_check')),
	CONSTRAINT "refunds_source_device_ck" CHECK(("refunds"."source" = 'device') = ("refunds"."device_id" is not null)),
	CONSTRAINT "refunds_actor_ck" CHECK(case when "refunds"."source" = 'customer' then
        "refunds"."requested_by" is null and "refunds"."authorized_by" is null and "refunds"."sale_id" is not null and "refunds"."method" = 'card' and "refunds"."manual" = 0 and "refunds"."tip_amount" = 0
        when "refunds"."source" = 'payment_check' then
        "refunds"."requested_by" is null and "refunds"."authorized_by" is null and "refunds"."method" = 'card' and "refunds"."manual" = 0 and "refunds"."state" = 'completed' and coalesce(length(trim("refunds"."provider_refund_ref")), 0) > 0
        else "refunds"."requested_by" is not null and "refunds"."authorized_by" is not null end),
	CONSTRAINT "refunds_parent_ck" CHECK(("refunds"."bill_payment_id" is not null and "refunds"."sale_id" is null and "refunds"."tender_id" is null)
        or ("refunds"."bill_payment_id" is null and "refunds"."sale_id" is not null and "refunds"."tender_id" is not null)),
	CONSTRAINT "refunds_state_ck" CHECK("refunds"."state" in ('pending', 'completed', 'failed')),
	CONSTRAINT "refunds_method_ck" CHECK("refunds"."method" in ('cash', 'card', 'outside_waitron')),
	CONSTRAINT "refunds_amounts_ck" CHECK(typeof("refunds"."applied_amount") = 'integer' and typeof("refunds"."tip_amount") = 'integer' and "refunds"."applied_amount" >= 0 and typeof("refunds"."kept_tip_amount") = 'integer' and "refunds"."kept_tip_amount" between 0 and "refunds"."tip_amount" and "refunds"."applied_amount" + "refunds"."tip_amount" between 1 and 99999999999999),
	CONSTRAINT "refunds_reason_ck" CHECK(length(trim("refunds"."reason")) > 0),
	CONSTRAINT "refunds_completed_at_ck" CHECK(("refunds"."state" = 'completed') = ("refunds"."completed_at" is not null)),
	CONSTRAINT "refunds_failed_at_ck" CHECK(("refunds"."state" = 'failed' or
      ("refunds"."state" = 'completed' and "refunds"."attested_by" is not null and "refunds"."sent_at" is not null
       and (("refunds"."provider_status" is 'completed' and "refunds"."provider_refund_ref" is not null)
         or "refunds"."reviewed_by" is not null) and "refunds"."failed_at" is not null))
       = ("refunds"."failed_at" is not null)),
	CONSTRAINT "refunds_review_ck" CHECK(("refunds"."reviewed_by" is null and "refunds"."reviewed_at" is null and "refunds"."review_note" is null) or
        ("refunds"."counted" = 1 and "refunds"."bill_payment_id" is not null and "refunds"."reviewed_by" is not null
         and "refunds"."reviewed_at" is not null and coalesce(length(trim("refunds"."review_note")),0) > 0)),
	CONSTRAINT "refunds_counted_ck" CHECK("refunds"."counted" = 0 or ("refunds"."counted" = 1 and "refunds"."attested_by" is not null and "refunds"."failed_at" is not null and "refunds"."sent_at" is not null)),
	CONSTRAINT "refunds_lookup_answer_ck" CHECK("refunds"."last_lookup_answer" in ('none', 'pending', 'ambiguous', 'unreachable')),
	CONSTRAINT "refunds_sent_ck" CHECK(typeof("refunds"."send_count") = 'integer' and "refunds"."send_count" >= 0 and ("refunds"."send_count" = 0) = ("refunds"."sent_at" is null)),
	CONSTRAINT "refunds_provider_ck" CHECK(("refunds"."manual" in (0, 1)) and ("refunds"."method" = 'card' or "refunds"."manual" = 0) and (("refunds"."method" = 'card' and "refunds"."manual" = 0 and coalesce(length(trim("refunds"."provider")), 0) > 0 and coalesce(length(trim("refunds"."provider_payment_ref")), 0) > 0) or (("refunds"."method" <> 'card' or "refunds"."manual" = 1) and "refunds"."provider" is null and "refunds"."provider_payment_ref" is null))),
	CONSTRAINT "refunds_receipt_by_ck" CHECK("refunds"."receipt_by" in ('print', 'email')),
	CONSTRAINT "refunds_receipt_to_ck" CHECK(("refunds"."receipt_by" is 'email') = ("refunds"."receipt_to" is not null)
        and ("refunds"."receipt_to" is null or length(trim("refunds"."receipt_to")) > 0)),
	CONSTRAINT "refunds_provider_status_ck" CHECK("refunds"."provider_status" in ('pending', 'completed', 'failed')),
	CONSTRAINT "refunds_refs_ck" CHECK(case when "refunds"."refs_before_send" is null then 1 when json_valid("refunds"."refs_before_send") then json_type("refunds"."refs_before_send") = 'array' else 0 end),
	CONSTRAINT "refunds_attestation_ck" CHECK(("refunds"."counted" = 1 and "refunds"."attestation_note" is null) or
        (("refunds"."attested_by" is null) = ("refunds"."attestation_note" is null)
         and ("refunds"."attested_by" is null or ("refunds"."state" <> 'pending' and length(trim("refunds"."attestation_note")) > 0))))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `refunds_pending_tender_key` ON `refunds` (`tender_id`) WHERE "refunds"."state" = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX `refunds_pending_capture_key` ON `refunds` (`provider`,`provider_payment_ref`) WHERE "refunds"."state" = 'pending' and "refunds"."provider" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `refunds_provider_event_key` ON `refunds` (`provider`,`provider_payment_ref`,`provider_refund_ref`) WHERE "refunds"."provider_refund_ref" is not null;--> statement-breakpoint
CREATE INDEX `refunds_recovery_idx` ON `refunds` (`state`,`next_retry_at`,`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `refunds_created_at_idx` ON `refunds` (`created_at`);--> statement-breakpoint
CREATE INDEX `refunds_completed_at_idx` ON `refunds` (`completed_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `refunds_late_refund_key` ON `refunds` (`late_refund_of`);--> statement-breakpoint
CREATE UNIQUE INDEX `refunds_bill_submission_key` ON `refunds` (`bill_payment_id`,`submission_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `refunds_sale_submission_key` ON `refunds` (`sale_id`,`submission_id`);--> statement-breakpoint
CREATE TABLE `venue_credentials` (
	`purpose` text PRIMARY KEY NOT NULL,
	`ciphertext` blob NOT NULL,
	`iv` blob NOT NULL,
	`auth_tag` blob NOT NULL,
	`key_version` integer NOT NULL,
	`updated_at` text NOT NULL,
	CONSTRAINT "venue_credentials_key_version_ck" CHECK("venue_credentials"."key_version" >= 1),
	CONSTRAINT "venue_credentials_iv_len_ck" CHECK(octet_length("venue_credentials"."iv") = 12),
	CONSTRAINT "venue_credentials_auth_tag_len_ck" CHECK(octet_length("venue_credentials"."auth_tag") = 16),
	CONSTRAINT "venue_credentials_purpose_ck" CHECK(length("venue_credentials"."purpose") > 0)
);
--> statement-breakpoint
CREATE TABLE `media_blobs` (
	`hash` text PRIMARY KEY NOT NULL,
	`format` text NOT NULL,
	`bytes` blob NOT NULL,
	CONSTRAINT "media_blobs_format_ck" CHECK("media_blobs"."format" in ('jpg', 'png', 'webp')),
	CONSTRAINT "media_blobs_hash_ck" CHECK(length("media_blobs"."hash") = 64 and "media_blobs"."hash" not glob '*[^0-9a-f]*' and instr("media_blobs"."hash", char(0)) = 0)
);
--> statement-breakpoint
CREATE TABLE `media_fonts` (
	`hash` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`bytes` blob NOT NULL,
	CONSTRAINT "media_fonts_hash_ck" CHECK(length("media_fonts"."hash") = 64 and "media_fonts"."hash" not glob '*[^0-9a-f]*' and instr("media_fonts"."hash", char(0)) = 0)
);
--> statement-breakpoint
CREATE TABLE `media_images` (
	`id` text PRIMARY KEY NOT NULL,
	`filename` text NOT NULL,
	`names` text NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	`original_hash` text NOT NULL,
	`source_hash` text,
	`focus_x` integer DEFAULT 5000 NOT NULL,
	`focus_y` integer DEFAULT 5000 NOT NULL,
	`zoom` integer DEFAULT 100 NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`original_filename` text,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	FOREIGN KEY (`original_hash`) REFERENCES `media_blobs`(`hash`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`source_hash`) REFERENCES `media_blobs`(`hash`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "media_images_filename_ck" CHECK(length("media_images"."filename") = length(cast("media_images"."filename" as blob)) and substr("media_images"."filename", 1, 64) not glob '*[^0-9a-f]*' and (substr("media_images"."filename", 65) glob '.jpg' or substr("media_images"."filename", 65) glob '.png' or substr("media_images"."filename", 65) glob '.webp')),
	CONSTRAINT "media_images_names_ck" CHECK(json_type("media_images"."names") = 'object'),
	CONSTRAINT "media_images_original_hash_ck" CHECK("media_images"."original_hash" = substr("media_images"."filename", 1, 64)),
	CONSTRAINT "media_images_focus_x_ck" CHECK(typeof("media_images"."focus_x") = 'integer' and "media_images"."focus_x" between 0 and 10000),
	CONSTRAINT "media_images_focus_y_ck" CHECK(typeof("media_images"."focus_y") = 'integer' and "media_images"."focus_y" between 0 and 10000),
	CONSTRAINT "media_images_zoom_ck" CHECK(typeof("media_images"."zoom") = 'integer' and "media_images"."zoom" between 100 and 400),
	CONSTRAINT "media_images_revision_ck" CHECK(typeof("media_images"."revision") = 'integer' and "media_images"."revision" between 1 and 9007199254740991),
	CONSTRAINT "media_images_original_filename_ck" CHECK("media_images"."original_filename" is null or (length("media_images"."original_filename") <= 255 and instr("media_images"."original_filename", char(0)) = 0 and instr("media_images"."original_filename", char(10)) = 0 and instr("media_images"."original_filename", char(13)) = 0)),
	CONSTRAINT "media_images_width_ck" CHECK(typeof("media_images"."width") = 'integer' and "media_images"."width" between 1 and 9007199254740991),
	CONSTRAINT "media_images_height_ck" CHECK(typeof("media_images"."height") = 'integer' and "media_images"."height" between 1 and 9007199254740991)
);
--> statement-breakpoint
CREATE INDEX `media_images_date_idx` ON `media_images` (`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `media_images_original_hash_idx` ON `media_images` (`original_hash`);--> statement-breakpoint
CREATE INDEX `media_images_source_hash_idx` ON `media_images` (`source_hash`);--> statement-breakpoint
CREATE UNIQUE INDEX `media_images_filename_key` ON `media_images` (`filename`);--> statement-breakpoint
CREATE TABLE `handover_activations` (
	`operation_id` text PRIMARY KEY NOT NULL,
	`scenario` text NOT NULL,
	`source_node_id` text NOT NULL,
	`destination_node_id` text NOT NULL,
	`evidence` text NOT NULL,
	`person_id` text NOT NULL,
	`activated_at` text NOT NULL,
	FOREIGN KEY (`source_node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`destination_node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "handover_activations_scenario_ck" CHECK("handover_activations"."scenario" in ('controlled', 'emergency'))
);
--> statement-breakpoint
CREATE INDEX `handover_activations_destination_idx` ON `handover_activations` (`destination_node_id`);--> statement-breakpoint
CREATE TABLE `handover_payment_differences` (
	`operation_id` text NOT NULL,
	`sale_id` text NOT NULL,
	`difference_key` text NOT NULL,
	`old_box` text NOT NULL,
	`new_box` text NOT NULL,
	PRIMARY KEY(`operation_id`, `sale_id`, `difference_key`),
	FOREIGN KEY (`operation_id`) REFERENCES `handover_activations`(`operation_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "handover_payment_differences_old_box_ck" CHECK(json_valid("handover_payment_differences"."old_box") and json_type("handover_payment_differences"."old_box") = 'array'),
	CONSTRAINT "handover_payment_differences_new_box_ck" CHECK(json_valid("handover_payment_differences"."new_box") and json_type("handover_payment_differences"."new_box") = 'array')
);
--> statement-breakpoint
CREATE TABLE `handover_return_batches` (
	`operation_id` text NOT NULL,
	`inventory` text NOT NULL,
	`batch_index` integer NOT NULL,
	`batch_count` integer NOT NULL,
	`batch_digest` text NOT NULL,
	PRIMARY KEY(`operation_id`, `inventory`, `batch_index`),
	FOREIGN KEY (`operation_id`) REFERENCES `handover_activations`(`operation_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "handover_return_batches_bounds_ck" CHECK(typeof("handover_return_batches"."batch_index") = 'integer' and typeof("handover_return_batches"."batch_count") = 'integer' and "handover_return_batches"."batch_index" >= 0 and "handover_return_batches"."batch_index" < "handover_return_batches"."batch_count" and "handover_return_batches"."batch_count" <= 9007199254740991)
);
--> statement-breakpoint
CREATE TABLE `account_actions` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`purpose` text NOT NULL,
	`code_hash` text NOT NULL,
	`code_expires_at` text NOT NULL,
	`code_attempts` integer DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	`used_at` text,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "account_actions_purpose_ck" CHECK("account_actions"."purpose" in ('invitation', 'password_reset', 'email_change', 'pin_recovery', 'sign_in')),
	CONSTRAINT "account_actions_code_hash_ck" CHECK(length("account_actions"."code_hash") = 64),
	CONSTRAINT "account_actions_code_attempts_ck" CHECK("account_actions"."code_attempts" >= 0),
	CONSTRAINT "account_actions_expiry_ck" CHECK("account_actions"."expires_at" > "account_actions"."created_at")
);
--> statement-breakpoint
CREATE INDEX `account_actions_person_idx` ON `account_actions` (`person_id`,`purpose`);--> statement-breakpoint
CREATE TABLE `dashboard_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`outside_address` text,
	`token_hash` text NOT NULL,
	`person_id` text NOT NULL,
	`created_at` text NOT NULL,
	`last_seen_at` text NOT NULL,
	`ended_at` text,
	`reset_passkey_offer` integer DEFAULT false NOT NULL,
	`proved_at` text,
	`proof_method` text,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "dashboard_sessions_token_hash_ck" CHECK(length("dashboard_sessions"."token_hash") = 64),
	CONSTRAINT "dashboard_sessions_proof_method_ck" CHECK("dashboard_sessions"."proof_method" in ('password', 'passkey', 'recovery-code'))
);
--> statement-breakpoint
CREATE INDEX `dashboard_sessions_open_idx` ON `dashboard_sessions` (`person_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `dashboard_sessions_token_hash_uq` ON `dashboard_sessions` (`token_hash`);--> statement-breakpoint
CREATE TABLE `device_profile_admission_roles` (
	`device_profile_id` text NOT NULL,
	`staff_role_id` text NOT NULL,
	PRIMARY KEY(`device_profile_id`, `staff_role_id`),
	FOREIGN KEY (`device_profile_id`) REFERENCES `device_profiles`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`staff_role_id`) REFERENCES `staff_roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `password_reset_attempts` (
	`email_digest` text PRIMARY KEY NOT NULL,
	`count` integer NOT NULL,
	`expires_at` text NOT NULL,
	CONSTRAINT "password_reset_attempts_email_digest_ck" CHECK(length("password_reset_attempts"."email_digest") = 64),
	CONSTRAINT "password_reset_attempts_count_ck" CHECK("password_reset_attempts"."count" > 0)
);
--> statement-breakpoint
CREATE INDEX `password_reset_attempts_expiry_idx` ON `password_reset_attempts` (`expires_at`);--> statement-breakpoint
CREATE TABLE `person_roles` (
	`person_id` text NOT NULL,
	`role_id` text NOT NULL,
	PRIMARY KEY(`person_id`, `role_id`),
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE `person_staff_roles` (
	`person_id` text NOT NULL,
	`staff_role_id` text NOT NULL,
	PRIMARY KEY(`person_id`, `staff_role_id`),
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`staff_role_id`) REFERENCES `staff_roles`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `persons` (
	`id` text PRIMARY KEY NOT NULL,
	`display_name` text NOT NULL,
	`display_name_folded` text NOT NULL,
	`first_names` text,
	`last_names` text,
	`telephone` text,
	`pin_hash` text,
	`password_hash` text,
	`totp_secret` text,
	`locale` text,
	`outside_failures` text,
	`last_login_step` integer,
	`outside_passkey_offers` text,
	`passkey_offered_at` text,
	`email` text,
	`email_folded` text,
	`pending_email` text,
	`pending_email_folded` text,
	`email_verified_at` text,
	`google_subject` text,
	`status` text DEFAULT 'active' NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "persons_email_folded_ck" CHECK(("persons"."email" is null) = ("persons"."email_folded" is null)),
	CONSTRAINT "persons_pending_email_folded_ck" CHECK(("persons"."pending_email" is null) = ("persons"."pending_email_folded" is null)),
	CONSTRAINT "persons_display_name_ck" CHECK(length("persons"."display_name") > 0),
	CONSTRAINT "persons_first_names_ck" CHECK("persons"."first_names" is null or length("persons"."first_names") > 0),
	CONSTRAINT "persons_last_names_ck" CHECK("persons"."last_names" is null or length("persons"."last_names") > 0),
	CONSTRAINT "persons_telephone_ck" CHECK("persons"."telephone" is null or length("persons"."telephone") > 0),
	CONSTRAINT "persons_pin_hash_ck" CHECK("persons"."pin_hash" is null or length("persons"."pin_hash") > 0),
	CONSTRAINT "persons_password_hash_ck" CHECK("persons"."password_hash" is null or length("persons"."password_hash") > 0),
	CONSTRAINT "persons_totp_secret_ck" CHECK("persons"."totp_secret" is null or length("persons"."totp_secret") > 0),
	CONSTRAINT "persons_locale_ck" CHECK("persons"."locale" is null or length("persons"."locale") > 0),
	CONSTRAINT "persons_pending_email_ck" CHECK("persons"."pending_email" is null or length("persons"."pending_email") > 0),
	CONSTRAINT "persons_status_ck" CHECK("persons"."status" in ('pending', 'active', 'suspended'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `persons_email_uq` ON `persons` (`email_folded`) WHERE "persons"."email_folded" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `persons_live_display_name_uq` ON `persons` (`display_name_folded`) WHERE "persons"."status" <> 'suspended';--> statement-breakpoint
CREATE UNIQUE INDEX `persons_google_subject_uq` ON `persons` (`google_subject`) WHERE "persons"."google_subject" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `persons_pending_email_uq` ON `persons` (`pending_email_folded`) WHERE "persons"."pending_email_folded" is not null;--> statement-breakpoint
CREATE TABLE `recovery_codes` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`code_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`used_at` text,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "recovery_codes_hash_ck" CHECK(length("recovery_codes"."code_hash") = 64)
);
--> statement-breakpoint
CREATE INDEX `recovery_codes_person_idx` ON `recovery_codes` (`person_id`);--> statement-breakpoint
CREATE TABLE `roles` (
	`id` text PRIMARY KEY NOT NULL,
	`built_in_key` text,
	`name` text,
	`name_folded` text,
	`permissions` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "roles_name_ck" CHECK(("roles"."built_in_key" is null) = ("roles"."name" is not null)),
	CONSTRAINT "roles_admin_permissions_ck" CHECK("roles"."built_in_key" is not 'admin' or json_array_length("roles"."permissions") = 0),
	CONSTRAINT "roles_built_in_key_ck" CHECK("roles"."built_in_key" in ('staff', 'supervisor', 'manager', 'admin'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `roles_built_in_key_uq` ON `roles` (`built_in_key`) WHERE "roles"."built_in_key" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `roles_name_folded_uq` ON `roles` (`name_folded`) WHERE "roles"."name_folded" is not null;--> statement-breakpoint
CREATE TABLE `sign_in_challenges` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`outside_address` text,
	`person_id` text,
	`challenge` text,
	`state_hash` text,
	`nonce` text,
	`verifier` text,
	`encrypted_secret` text,
	`created_at` text NOT NULL,
	`expires_at` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "sign_in_challenges_kind_ck" CHECK("sign_in_challenges"."kind" in ('passkey_registration', 'passkey_login', 'passkey_check', 'google_login', 'google_link', 'totp_enrolment')),
	CONSTRAINT "sign_in_challenges_state_hash_ck" CHECK("sign_in_challenges"."state_hash" is null or length("sign_in_challenges"."state_hash") = 64),
	CONSTRAINT "sign_in_challenges_expiry_ck" CHECK("sign_in_challenges"."expires_at" > "sign_in_challenges"."created_at"),
	CONSTRAINT "sign_in_challenges_shape_ck" CHECK(
    ("sign_in_challenges"."kind" in ('passkey_registration', 'passkey_login', 'passkey_check')
      and "sign_in_challenges"."challenge" is not null and "sign_in_challenges"."state_hash" is null and "sign_in_challenges"."nonce" is null
      and "sign_in_challenges"."verifier" is null and "sign_in_challenges"."encrypted_secret" is null
      and (("sign_in_challenges"."kind" = 'passkey_login' and "sign_in_challenges"."person_id" is null)
        or ("sign_in_challenges"."kind" in ('passkey_registration', 'passkey_check') and "sign_in_challenges"."person_id" is not null)))
    or ("sign_in_challenges"."kind" in ('google_login', 'google_link')
      and "sign_in_challenges"."state_hash" is not null and "sign_in_challenges"."nonce" is not null and "sign_in_challenges"."verifier" is not null
      and "sign_in_challenges"."challenge" is null and "sign_in_challenges"."encrypted_secret" is null
      and (("sign_in_challenges"."kind" = 'google_login' and "sign_in_challenges"."person_id" is null)
        or ("sign_in_challenges"."kind" = 'google_link' and "sign_in_challenges"."person_id" is not null)))
    or ("sign_in_challenges"."kind" = 'totp_enrolment' and "sign_in_challenges"."encrypted_secret" is not null
      and length("sign_in_challenges"."encrypted_secret") > 0 and "sign_in_challenges"."person_id" is not null
      and "sign_in_challenges"."challenge" is null and "sign_in_challenges"."state_hash" is null and "sign_in_challenges"."nonce" is null and "sign_in_challenges"."verifier" is null)
  )
);
--> statement-breakpoint
CREATE INDEX `sign_in_challenges_person_idx` ON `sign_in_challenges` (`person_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `sign_in_challenges_state_hash_uq` ON `sign_in_challenges` (`state_hash`) WHERE "sign_in_challenges"."state_hash" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `sign_in_challenges_totp_person_uq` ON `sign_in_challenges` (`person_id`) WHERE "sign_in_challenges"."kind" = 'totp_enrolment';--> statement-breakpoint
CREATE TABLE `staff_roles` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`colour` text DEFAULT 'grey' NOT NULL,
	`works_in_department_ids` text,
	`works_in_station_ids` text,
	`hidden_at` text,
	CONSTRAINT "staff_roles_name_ck" CHECK(trim("staff_roles"."name") <> ''),
	CONSTRAINT "staff_roles_colour_ck" CHECK("staff_roles"."colour" in ('red', 'orange', 'amber', 'yellow', 'lime', 'green', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'purple', 'magenta', 'pink', 'brown', 'grey')),
	CONSTRAINT "staff_roles_works_in_ck" CHECK(case
        when "staff_roles"."works_in_department_ids" is null then "staff_roles"."works_in_station_ids" is null
        when "staff_roles"."works_in_station_ids" is null then 0
        else json_valid("staff_roles"."works_in_department_ids") and json_type("staff_roles"."works_in_department_ids") = 'array'
          and json_valid("staff_roles"."works_in_station_ids") and json_type("staff_roles"."works_in_station_ids") = 'array'
        end)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `staff_roles_name_key` ON `staff_roles` (`name`) WHERE "staff_roles"."hidden_at" is null;--> statement-breakpoint
CREATE TABLE `till_sessions` (
	`id` text PRIMARY KEY NOT NULL,
	`token_hash` text NOT NULL,
	`person_id` text NOT NULL,
	`device_id` text NOT NULL,
	`opened_at` text NOT NULL,
	`ended_at` text,
	`account_expires_at` text,
	FOREIGN KEY (`device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "till_sessions_token_hash_ck" CHECK(length("till_sessions"."token_hash") = 64)
);
--> statement-breakpoint
CREATE INDEX `till_sessions_opened_at_idx` ON `till_sessions` (`opened_at`);--> statement-breakpoint
CREATE INDEX `till_sessions_open_idx` ON `till_sessions` (`device_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `till_sessions_token_hash_uq` ON `till_sessions` (`token_hash`);--> statement-breakpoint
CREATE TABLE `webauthn_credentials` (
	`id` text PRIMARY KEY NOT NULL,
	`outside_address` text,
	`person_id` text NOT NULL,
	`credential_id` text NOT NULL,
	`public_key` text NOT NULL,
	`counter` integer DEFAULT 0 NOT NULL,
	`transports` text,
	`aaguid` text,
	`created_at` text NOT NULL,
	`last_used_at` text,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `webauthn_credentials_person_idx` ON `webauthn_credentials` (`person_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `webauthn_credentials_credential_id_uq` ON `webauthn_credentials` (`credential_id`);--> statement-breakpoint
CREATE TABLE `menu_items` (
	`id` text PRIMARY KEY NOT NULL,
	`menu_id` text NOT NULL,
	`product_id` text NOT NULL,
	`gross_price` integer,
	FOREIGN KEY (`menu_id`) REFERENCES `menus`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "menu_items_gross_price_ck" CHECK("menu_items"."gross_price" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menu_items_id_product_key` ON `menu_items` (`id`,`product_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `menu_items_menu_product_key` ON `menu_items` (`menu_id`,`product_id`);--> statement-breakpoint
CREATE TABLE `units` (
	`id` text PRIMARY KEY NOT NULL,
	`seed_key` text,
	`staff_name` text NOT NULL,
	`staff_abbreviation` text NOT NULL,
	`name` text NOT NULL,
	`abbreviation` text NOT NULL,
	`precision` integer NOT NULL,
	`hardware_unit` text,
	`measure` integer DEFAULT false NOT NULL,
	CONSTRAINT "units_precision_ck" CHECK("units"."precision" between 0 and 3),
	CONSTRAINT "units_hardware_unit_ck" CHECK("units"."hardware_unit" in ('kg', 'g', 'mg', 'l', 'ml'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `units_seed_key_key` ON `units` (`seed_key`);--> statement-breakpoint
CREATE TABLE `menu_item_variant_overrides` (
	`menu_item_id` text NOT NULL,
	`product_id` text NOT NULL,
	`variant_id` text NOT NULL,
	`price` integer,
	PRIMARY KEY(`menu_item_id`, `variant_id`),
	FOREIGN KEY (`menu_item_id`,`product_id`) REFERENCES `menu_items`(`id`,`product_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`,`variant_id`) REFERENCES `products`(`parent_id`,`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "menu_item_variant_overrides_price_ck" CHECK("menu_item_variant_overrides"."price" >= 0),
	CONSTRAINT "menu_item_variant_overrides_overrides_ck" CHECK("menu_item_variant_overrides"."price" is not null)
);
--> statement-breakpoint
CREATE TABLE `option_labels` (
	`id` text PRIMARY KEY NOT NULL,
	`list_id` text NOT NULL,
	`name` text NOT NULL,
	`customer_name` text,
	`kitchen_name` text,
	`available` integer DEFAULT true NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`list_id`) REFERENCES `option_lists`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "option_labels_name_ck" CHECK(trim("option_labels"."name") <> '')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `option_labels_one_default_uq` ON `option_labels` (`list_id`) WHERE "option_labels"."is_default" = 1;--> statement-breakpoint
CREATE INDEX `option_labels_list_sort_idx` ON `option_labels` (`list_id`,`sort`);--> statement-breakpoint
CREATE TABLE `option_lists` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`customer_name` text,
	`kitchen_name` text,
	`sort` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	CONSTRAINT "option_lists_name_ck" CHECK(trim("option_lists"."name") <> '')
);
--> statement-breakpoint
CREATE TABLE `extra_list_items` (
	`id` text PRIMARY KEY NOT NULL,
	`list_id` text NOT NULL,
	`product_id` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`max_quantity` integer DEFAULT 1,
	`preselected` integer DEFAULT false NOT NULL,
	`price` integer,
	`portion` integer DEFAULT 1000 NOT NULL,
	FOREIGN KEY (`list_id`) REFERENCES `extra_lists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "extra_list_items_qty_ck" CHECK("extra_list_items"."max_quantity" >= 1),
	CONSTRAINT "extra_list_items_price_ck" CHECK("extra_list_items"."price" >= 0),
	CONSTRAINT "extra_list_items_portion_ck" CHECK("extra_list_items"."portion" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `extra_list_items_list_product_uq` ON `extra_list_items` (`list_id`,`product_id`);--> statement-breakpoint
CREATE INDEX `extra_list_items_list_sort_idx` ON `extra_list_items` (`list_id`,`sort`);--> statement-breakpoint
CREATE TABLE `extra_lists` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`customer_name` text,
	`kitchen_name` text,
	`min_picks` integer DEFAULT 0 NOT NULL,
	`max_picks` integer,
	`sort` integer DEFAULT 0 NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	CONSTRAINT "extra_lists_name_ck" CHECK(trim("extra_lists"."name") <> ''),
	CONSTRAINT "extra_lists_picks_ck" CHECK("extra_lists"."min_picks" >= 0 and ("extra_lists"."max_picks" is null or ("extra_lists"."max_picks" >= 1 and "extra_lists"."max_picks" >= "extra_lists"."min_picks")))
);
--> statement-breakpoint
CREATE TABLE `product_modifiers` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`sort` integer DEFAULT 0 NOT NULL,
	`extra_list_id` text,
	`option_list_id` text,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`extra_list_id`) REFERENCES `extra_lists`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`option_list_id`) REFERENCES `option_lists`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "product_modifiers_one_reference_ck" CHECK(("product_modifiers"."extra_list_id" is null) <> ("product_modifiers"."option_list_id" is null))
);
--> statement-breakpoint
CREATE INDEX `product_modifiers_product_sort_idx` ON `product_modifiers` (`product_id`,`sort`);--> statement-breakpoint
CREATE UNIQUE INDEX `product_modifiers_product_extra_uq` ON `product_modifiers` (`product_id`,`extra_list_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `product_modifiers_product_option_uq` ON `product_modifiers` (`product_id`,`option_list_id`);--> statement-breakpoint
CREATE TABLE `section_members` (
	`id` text PRIMARY KEY NOT NULL,
	`section_id` text NOT NULL,
	`position` integer NOT NULL,
	`product_id` text,
	`child_section_id` text,
	`missing_name` text,
	`show_as_folder` integer DEFAULT true NOT NULL,
	`folder_names` text,
	`folder_image` text,
	`folder_image_fixed` integer DEFAULT false NOT NULL,
	`folder_color` text,
	`folder_color_fixed` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`section_id`) REFERENCES `sections`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`child_section_id`) REFERENCES `sections`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "section_members_one_ref_ck" CHECK(("section_members"."product_id" is null or "section_members"."child_section_id" is null) and (("section_members"."product_id" is null and "section_members"."child_section_id" is null) = ("section_members"."missing_name" is not null))),
	CONSTRAINT "section_members_folder_names_ck" CHECK(json_valid("section_members"."folder_names") and json_type("section_members"."folder_names") = 'object'),
	CONSTRAINT "section_members_folder_palette_ck" CHECK("section_members"."folder_color" in ('red', 'orange', 'amber', 'yellow', 'lime', 'green', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'purple', 'magenta', 'pink', 'brown', 'grey')),
	CONSTRAINT "section_members_folder_image_ck" CHECK("section_members"."folder_image" is null or "section_members"."folder_image_fixed" = 1),
	CONSTRAINT "section_members_folder_color_ck" CHECK("section_members"."folder_color" is null or "section_members"."folder_color_fixed" = 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `section_members_product_uq` ON `section_members` (`section_id`,`product_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `section_members_child_uq` ON `section_members` (`section_id`,`child_section_id`);--> statement-breakpoint
CREATE INDEX `section_members_order_idx` ON `section_members` (`section_id`,`position`);--> statement-breakpoint
CREATE INDEX `section_members_child_idx` ON `section_members` (`child_section_id`);--> statement-breakpoint
CREATE INDEX `section_members_product_idx` ON `section_members` (`product_id`);--> statement-breakpoint
CREATE INDEX `section_members_folder_image_idx` ON `section_members` (`folder_image`) WHERE "section_members"."folder_image" is not null;--> statement-breakpoint
CREATE TABLE `sections` (
	`id` text PRIMARY KEY NOT NULL,
	`internal_name` text,
	`names` text DEFAULT '{}' NOT NULL,
	`role` text DEFAULT 'section' NOT NULL,
	`owner_menu_id` text NOT NULL,
	`image` text,
	`color` text,
	FOREIGN KEY (`owner_menu_id`) REFERENCES `menus`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "sections_role_ck" CHECK("sections"."role" in ('section', 'menu_root', 'home_layout')),
	CONSTRAINT "sections_color_ck" CHECK("sections"."color" in ('red', 'orange', 'amber', 'yellow', 'lime', 'green', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'purple', 'magenta', 'pink', 'brown', 'grey')),
	CONSTRAINT "sections_root_name_ck" CHECK(("sections"."role" = 'menu_root') = ("sections"."internal_name" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `sections_one_root_per_menu_uq` ON `sections` (`owner_menu_id`,`role`) WHERE "sections"."role" in ('menu_root','home_layout');--> statement-breakpoint
CREATE INDEX `sections_owner_menu_idx` ON `sections` (`owner_menu_id`);--> statement-breakpoint
CREATE INDEX `sections_image_idx` ON `sections` (`image`) WHERE "sections"."image" is not null;--> statement-breakpoint
CREATE TABLE `menu_releases` (
	`version_id` text PRIMARY KEY NOT NULL,
	`menu_id` text NOT NULL,
	`state` text NOT NULL,
	`activates_at` text NOT NULL,
	`cancelled_at` text,
	`cancelled_by` text,
	FOREIGN KEY (`menu_id`) REFERENCES `menus`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`version_id`,`menu_id`) REFERENCES `menu_versions`(`id`,`menu_id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`cancelled_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "menu_releases_state_ck" CHECK("menu_releases"."state" in ('queued', 'live', 'superseded', 'cancelled')),
	CONSTRAINT "menu_releases_settled_ck" CHECK(("menu_releases"."state" = 'cancelled') = ("menu_releases"."cancelled_at" is not null) and ("menu_releases"."cancelled_at" is null) = ("menu_releases"."cancelled_by" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menu_releases_one_live_uq` ON `menu_releases` (`menu_id`) WHERE "menu_releases"."state" = 'live';--> statement-breakpoint
CREATE UNIQUE INDEX `menu_releases_queued_time_uq` ON `menu_releases` (`menu_id`,`activates_at`) WHERE "menu_releases"."state" = 'queued';--> statement-breakpoint
CREATE TABLE `menu_version_images` (
	`version_id` text NOT NULL,
	`filename` text NOT NULL,
	PRIMARY KEY(`version_id`, `filename`),
	FOREIGN KEY (`version_id`) REFERENCES `menu_versions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `menu_version_images_filename_idx` ON `menu_version_images` (`filename`);--> statement-breakpoint
CREATE TABLE `menu_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`menu_id` text NOT NULL,
	`number` integer NOT NULL,
	`document` text NOT NULL,
	`content_hash` text NOT NULL,
	`created_at` text NOT NULL,
	`created_by` text NOT NULL,
	FOREIGN KEY (`menu_id`) REFERENCES `menus`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "menu_versions_number_ck" CHECK("menu_versions"."number" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menu_versions_menu_number_uq` ON `menu_versions` (`menu_id`,`number`);--> statement-breakpoint
CREATE INDEX `menu_versions_created_by_idx` ON `menu_versions` (`created_by`,`created_at`,`menu_id`,`number`);--> statement-breakpoint
CREATE UNIQUE INDEX `menu_versions_id_menu_key` ON `menu_versions` (`id`,`menu_id`);--> statement-breakpoint
CREATE TABLE `content_suggestion_jobs` (
	`id` text PRIMARY KEY NOT NULL,
	`run_id` text NOT NULL,
	`position` integer NOT NULL,
	`state` text NOT NULL,
	`refusal` text,
	`fits` integer,
	`failure` text,
	`cloud_job_id` text,
	`body` text,
	`sent` text NOT NULL,
	`run_total` integer,
	`total` integer DEFAULT 0 NOT NULL,
	`done` integer DEFAULT 0 NOT NULL,
	`failed` integer DEFAULT 0 NOT NULL,
	`dropped` integer DEFAULT 0 NOT NULL,
	`failed_refs` text NOT NULL,
	`released` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`finished_at` text,
	`collect_cursor` integer,
	`collected_refs` text DEFAULT '[]' NOT NULL,
	CONSTRAINT "content_suggestion_jobs_run_total_ck" CHECK(("content_suggestion_jobs"."position" = 1) = ("content_suggestion_jobs"."run_total" is not null)),
	CONSTRAINT "content_suggestion_jobs_state_ck" CHECK("content_suggestion_jobs"."state" in ('submitting', 'running', 'done', 'partly_done', 'failed', 'expired', 'refused')),
	CONSTRAINT "content_suggestion_jobs_refusal_ck" CHECK("content_suggestion_jobs"."refusal" in ('consent', 'limit', 'job_running')),
	CONSTRAINT "content_suggestion_jobs_failure_ck" CHECK("content_suggestion_jobs"."failure" in ('provider', 'not_connected', 'rejected', 'consent', 'limit'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `content_suggestion_jobs_run_position_key` ON `content_suggestion_jobs` (`run_id`,`position`);--> statement-breakpoint
CREATE TABLE `content_suggestions` (
	`id` text PRIMARY KEY NOT NULL,
	`job_id` text,
	`kind` text NOT NULL,
	`item_id` text NOT NULL,
	`language` text,
	`text` text,
	`expected` text,
	`fix_field` text,
	`fix_wrong` text,
	`fix_right` text,
	`placeholder` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`job_id`) REFERENCES `content_suggestion_jobs`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "content_suggestions_kind_ck" CHECK("content_suggestions"."kind" in ('product', 'variant', 'option_list', 'option_label', 'extra_list', 'menu', 'set_menu', 'section', 'included_menu', 'unit', 'course', 'image', 'adjustment_reason')),
	CONSTRAINT "content_suggestions_name_ck" CHECK("content_suggestions"."text" is null or "content_suggestions"."expected" is not null),
	CONSTRAINT "content_suggestions_fix_ck" CHECK(("content_suggestions"."fix_field" is null) = ("content_suggestions"."fix_wrong" is null) and ("content_suggestions"."fix_field" is null) = ("content_suggestions"."fix_right" is null)),
	CONSTRAINT "content_suggestions_text_language_ck" CHECK("content_suggestions"."text" is null or "content_suggestions"."language" is not null)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `content_suggestions_item_row_key` ON `content_suggestions` (`kind`,`item_id`) WHERE "content_suggestions"."language" is null;--> statement-breakpoint
CREATE INDEX `content_suggestions_language_idx` ON `content_suggestions` (`language`);--> statement-breakpoint
CREATE INDEX `content_suggestions_job_idx` ON `content_suggestions` (`job_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `content_suggestions_item_language_key` ON `content_suggestions` (`kind`,`item_id`,`language`);--> statement-breakpoint
CREATE TABLE `translation_sources` (
	`kind` text NOT NULL,
	`item_id` text NOT NULL,
	`field` text NOT NULL,
	`language` text NOT NULL,
	`made_from` text NOT NULL,
	PRIMARY KEY(`kind`, `item_id`, `field`, `language`),
	CONSTRAINT "translation_sources_kind_ck" CHECK("translation_sources"."kind" in ('product', 'option_list', 'option_label', 'extra_list', 'section', 'included_menu', 'unit', 'course', 'image', 'adjustment_reason')),
	CONSTRAINT "translation_sources_field_ck" CHECK("translation_sources"."field" in ('name', 'abbreviation'))
);
--> statement-breakpoint
CREATE TABLE `set_menu_line_courses` (
	`line_id` text NOT NULL,
	`course_id` text NOT NULL,
	PRIMARY KEY(`line_id`, `course_id`),
	FOREIGN KEY (`line_id`) REFERENCES `set_menu_lines`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`course_id`) REFERENCES `kitchen_courses`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `set_menu_line_courses_course_idx` ON `set_menu_line_courses` (`course_id`);--> statement-breakpoint
CREATE TABLE `set_menu_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`menu_id` text NOT NULL,
	`position` integer NOT NULL,
	`count` integer NOT NULL,
	FOREIGN KEY (`menu_id`) REFERENCES `menus`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "set_menu_lines_count_ck" CHECK("set_menu_lines"."count" between 1 and 99)
);
--> statement-breakpoint
CREATE INDEX `set_menu_lines_position_idx` ON `set_menu_lines` (`menu_id`,`position`);--> statement-breakpoint
CREATE TABLE `set_menu_variant_exclusions` (
	`menu_item_id` text NOT NULL,
	`product_id` text NOT NULL,
	`variant_id` text NOT NULL,
	PRIMARY KEY(`menu_item_id`, `variant_id`),
	FOREIGN KEY (`menu_item_id`,`product_id`) REFERENCES `menu_items`(`id`,`product_id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`,`variant_id`) REFERENCES `products`(`parent_id`,`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE `product_takeaway_vat_rates` (
	`id` text PRIMARY KEY NOT NULL,
	`product_id` text NOT NULL,
	`starts_on` text,
	`rate` integer NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "product_takeaway_vat_rates_rate_ck" CHECK("product_takeaway_vat_rates"."rate" between 0 and 10000),
	CONSTRAINT "product_takeaway_vat_rates_starts_on_ck" CHECK(length("product_takeaway_vat_rates"."starts_on") = 10 and "product_takeaway_vat_rates"."starts_on" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `product_takeaway_vat_rates_product_day_key` ON `product_takeaway_vat_rates` (`product_id`,`starts_on`);--> statement-breakpoint
CREATE UNIQUE INDEX `product_takeaway_vat_rates_product_first_key` ON `product_takeaway_vat_rates` (`product_id`) WHERE "product_takeaway_vat_rates"."starts_on" is null;--> statement-breakpoint
CREATE TABLE `takeaway_vat_corrections` (
	`id` text PRIMARY KEY NOT NULL,
	`recording_id` text NOT NULL,
	`recording_seq` integer NOT NULL,
	`product_id` text NOT NULL,
	`starts_on` text NOT NULL,
	`rate` integer NOT NULL,
	`recorded_on` text NOT NULL,
	`recorded_at` text NOT NULL,
	`recorded_by` text NOT NULL,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`recorded_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "takeaway_vat_corrections_recording_seq_ck" CHECK("takeaway_vat_corrections"."recording_seq" > 0),
	CONSTRAINT "takeaway_vat_corrections_rate_ck" CHECK("takeaway_vat_corrections"."rate" between 0 and 10000),
	CONSTRAINT "takeaway_vat_corrections_starts_on_ck" CHECK("takeaway_vat_corrections"."starts_on" < "takeaway_vat_corrections"."recorded_on"),
	CONSTRAINT "takeaway_vat_corrections_starts_on_day_ck" CHECK(length("takeaway_vat_corrections"."starts_on") = 10 and "takeaway_vat_corrections"."starts_on" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "takeaway_vat_corrections_recorded_on_day_ck" CHECK(length("takeaway_vat_corrections"."recorded_on") = 10 and "takeaway_vat_corrections"."recorded_on" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
	CONSTRAINT "takeaway_vat_corrections_recorded_at_ck" CHECK(length("takeaway_vat_corrections"."recorded_at") = 24 and "takeaway_vat_corrections"."recorded_at" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].[0-9][0-9][0-9]Z')
);
--> statement-breakpoint
CREATE INDEX `takeaway_vat_corrections_recording_idx` ON `takeaway_vat_corrections` (`recording_id`);--> statement-breakpoint
CREATE INDEX `takeaway_vat_corrections_recorded_on_idx` ON `takeaway_vat_corrections` (`recorded_on`);--> statement-breakpoint
CREATE INDEX `takeaway_vat_corrections_recording_seq_idx` ON `takeaway_vat_corrections` (`recording_seq`);--> statement-breakpoint
CREATE UNIQUE INDEX `takeaway_vat_corrections_product_recording_seq_key` ON `takeaway_vat_corrections` (`product_id`,`recording_seq`);--> statement-breakpoint
CREATE TABLE `adjustment_reasons` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`names` text NOT NULL,
	`kind` text NOT NULL,
	`actions` text NOT NULL,
	`max_percent` integer,
	`max_amount` integer,
	`note_required` integer DEFAULT false NOT NULL,
	`position` integer NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "adjustment_reasons_name_ck" CHECK(length(trim("adjustment_reasons"."name")) > 0),
	CONSTRAINT "adjustment_reasons_actions_ck" CHECK(json_array_length("adjustment_reasons"."actions") > 0),
	CONSTRAINT "adjustment_reasons_max_percent_ck" CHECK("adjustment_reasons"."max_percent" is null or "adjustment_reasons"."max_percent" between 0 and 10000),
	CONSTRAINT "adjustment_reasons_max_amount_ck" CHECK("adjustment_reasons"."max_amount" is null or "adjustment_reasons"."max_amount" >= 0),
	CONSTRAINT "adjustment_reasons_kind_ck" CHECK("adjustment_reasons"."kind" in ('void', 'comp')),
	CONSTRAINT "adjustment_reasons_kind_fields_ck" CHECK(("adjustment_reasons"."kind" = 'void' and "adjustment_reasons"."max_percent" is null and "adjustment_reasons"."max_amount" is null) or "adjustment_reasons"."kind" = 'comp'),
	CONSTRAINT "adjustment_reasons_position_ck" CHECK("adjustment_reasons"."position" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `adjustment_reasons_name_key` ON `adjustment_reasons` (`name`);--> statement-breakpoint
CREATE TABLE `adjustments` (
	`id` text PRIMARY KEY NOT NULL,
	`working_order_id` text NOT NULL,
	`line_id` text,
	`splits` text NOT NULL,
	`line_name` text,
	`line_quantity` integer,
	`line_list_unit_price` integer,
	`credited_to` text,
	`reason_id` text,
	`reason_name` text,
	`policy_snapshot` text,
	`action` text NOT NULL,
	`quantity` integer,
	`percent_bp` integer,
	`before_amount` integer NOT NULL,
	`after_amount` integer NOT NULL,
	`reduction` integer NOT NULL,
	`nominal_value` integer NOT NULL,
	`requested_by` text NOT NULL,
	`approved_by` text,
	`note` text,
	`stage` text,
	`by_guest` integer DEFAULT false NOT NULL,
	`charge_kept` integer DEFAULT false NOT NULL,
	`preparation_started` integer,
	`reapplies_adjustment_id` text,
	`shared_from_bill_name` text,
	`shared_from_percent_bp` integer,
	`first_given` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`requested_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`approved_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`credited_to`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`reapplies_adjustment_id`) REFERENCES `adjustments`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "adjustments_action_ck" CHECK("adjustments"."action" in ('cancel', 'comp', 'discount_percent', 'discount_amount')),
	CONSTRAINT "adjustments_stage_ck" CHECK("adjustments"."stage" in ('unsent', 'held', 'fired', 'served')),
	CONSTRAINT "adjustments_reason_name_ck" CHECK(length(trim("adjustments"."reason_name")) > 0),
	CONSTRAINT "adjustments_reason_ck" CHECK(("adjustments"."reason_id" is null) = ("adjustments"."reason_name" is null)
          and ("adjustments"."reason_id" is null) = ("adjustments"."policy_snapshot" is null)
          and ("adjustments"."reason_id" is not null or ("adjustments"."action" = 'cancel' and
            ("adjustments"."charge_kept" = 1 or ("adjustments"."preparation_started" is 0
              and "adjustments"."stage" is not null and "adjustments"."stage" in ('unsent', 'held', 'fired')))))),
	CONSTRAINT "adjustments_amounts_ck" CHECK("adjustments"."after_amount" >= 0 and "adjustments"."after_amount" <= "adjustments"."before_amount"
          and "adjustments"."reduction" = "adjustments"."before_amount" - "adjustments"."after_amount" and "adjustments"."nominal_value" >= 0),
	CONSTRAINT "adjustments_percent_ck" CHECK(("adjustments"."action" = 'discount_percent') = ("adjustments"."percent_bp" is not null)
          and ("adjustments"."percent_bp" is null or "adjustments"."percent_bp" between 1 and 10000)),
	CONSTRAINT "adjustments_line_level_ck" CHECK("adjustments"."line_id" is null or ("adjustments"."line_name" is not null and "adjustments"."stage" is not null
          and "adjustments"."line_quantity" is not null and "adjustments"."line_quantity" > 0
          and "adjustments"."line_list_unit_price" is not null and "adjustments"."line_list_unit_price" >= 0
          and "adjustments"."quantity" is not null and "adjustments"."quantity" > 0
          and "adjustments"."quantity" <= "adjustments"."line_quantity")),
	CONSTRAINT "adjustments_shared_from_ck" CHECK(("adjustments"."shared_from_bill_name" is null and "adjustments"."shared_from_percent_bp" is null)
        or ("adjustments"."shared_from_bill_name" is not null and "adjustments"."line_id" is not null
          and "adjustments"."action" = 'discount_amount'
          and ("adjustments"."shared_from_percent_bp" is null
            or (typeof("adjustments"."shared_from_percent_bp") = 'integer'
              and "adjustments"."shared_from_percent_bp" between 1 and 10000)))),
	CONSTRAINT "adjustments_bill_level_ck" CHECK("adjustments"."line_id" is not null or ("adjustments"."line_name" is null and "adjustments"."line_quantity" is null
          and "adjustments"."line_list_unit_price" is null and "adjustments"."credited_to" is null and "adjustments"."quantity" is null
          and "adjustments"."stage" is null and "adjustments"."action" in ('discount_percent', 'discount_amount')))
);
--> statement-breakpoint
CREATE INDEX `adjustments_order_reason_idx` ON `adjustments` (`working_order_id`,`reason_id`);--> statement-breakpoint
CREATE INDEX `adjustments_requested_by_idx` ON `adjustments` (`requested_by`);--> statement-breakpoint
CREATE INDEX `adjustments_approved_by_idx` ON `adjustments` (`approved_by`);--> statement-breakpoint
CREATE INDEX `adjustments_reapplies_idx` ON `adjustments` (`reapplies_adjustment_id`);--> statement-breakpoint
CREATE TABLE `adjustment_lines` (
	`id` text PRIMARY KEY NOT NULL,
	`adjustment_id` text NOT NULL,
	`line_id` text NOT NULL,
	`reduction` integer NOT NULL,
	`quantity` integer NOT NULL,
	FOREIGN KEY (`adjustment_id`) REFERENCES `adjustments`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `adjustment_lines_adjustment_line_key` ON `adjustment_lines` (`adjustment_id`,`line_id`);--> statement-breakpoint
CREATE INDEX `adjustment_lines_line_idx` ON `adjustment_lines` (`line_id`);--> statement-breakpoint
CREATE TABLE `bill_discounts` (
	`id` text PRIMARY KEY NOT NULL,
	`working_order_id` text,
	`line_id` text,
	`carved_from` text,
	`set_menu_line_id` text,
	`set_menu_id` text,
	`set_menu_name` text,
	`action` text NOT NULL,
	`percent_bp` integer,
	`amount` integer,
	`origin` text NOT NULL,
	`shared_from` text,
	`first_given` text,
	`shared_from_bill_name` text,
	`shared_from_percent_bp` integer,
	`given_together` text NOT NULL,
	`position` integer NOT NULL,
	`given_stage` text,
	`reason_id` text NOT NULL,
	`reason_name` text NOT NULL,
	`policy_snapshot` text NOT NULL,
	`requested_by` text NOT NULL,
	`approved_by` text,
	`note` text,
	`given_at` text NOT NULL,
	`reapplies_adjustment_id` text,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`line_id`) REFERENCES `working_order_lines`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`carved_from`) REFERENCES `working_order_lines`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`set_menu_line_id`) REFERENCES `working_order_lines`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`set_menu_id`) REFERENCES `menus`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`shared_from`) REFERENCES `bill_discounts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`reapplies_adjustment_id`) REFERENCES `adjustments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`requested_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`approved_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "bill_discounts_action_ck" CHECK("bill_discounts"."action" in ('comp', 'discount_percent', 'discount_amount')),
	CONSTRAINT "bill_discounts_origin_ck" CHECK("bill_discounts"."origin" in ('given', 'bill_share')),
	CONSTRAINT "bill_discounts_given_stage_ck" CHECK("bill_discounts"."given_stage" in ('unsent', 'held', 'fired', 'served')),
	CONSTRAINT "bill_discounts_given_stage_target_ck" CHECK(("bill_discounts"."given_stage" is not null) = ("bill_discounts"."line_id" is not null and "bill_discounts"."origin" = 'given')),
	CONSTRAINT "bill_discounts_reason_name_ck" CHECK(length(trim("bill_discounts"."reason_name")) > 0),
	CONSTRAINT "bill_discounts_position_ck" CHECK(typeof("bill_discounts"."position") = 'integer' and "bill_discounts"."position" >= 0),
	CONSTRAINT "bill_discounts_target_ck" CHECK(("bill_discounts"."line_id" is not null and "bill_discounts"."working_order_id" is null
          and "bill_discounts"."set_menu_line_id" is null and "bill_discounts"."set_menu_id" is null and "bill_discounts"."set_menu_name" is null)
        or ("bill_discounts"."line_id" is null and "bill_discounts"."working_order_id" is not null
          and "bill_discounts"."set_menu_line_id" is null and "bill_discounts"."set_menu_id" is null and "bill_discounts"."set_menu_name" is null)
        or ("bill_discounts"."line_id" is null and "bill_discounts"."working_order_id" is not null
          and "bill_discounts"."set_menu_id" is not null and "bill_discounts"."set_menu_name" is not null)),
	CONSTRAINT "bill_discounts_carved_from_ck" CHECK("bill_discounts"."carved_from" is null or ("bill_discounts"."line_id" is not null and "bill_discounts"."carved_from" <> "bill_discounts"."line_id")),
	CONSTRAINT "bill_discounts_value_ck" CHECK(("bill_discounts"."action" = 'comp' and "bill_discounts"."percent_bp" is null and "bill_discounts"."amount" is null)
        or ("bill_discounts"."action" = 'discount_percent' and "bill_discounts"."amount" is null
          and typeof("bill_discounts"."percent_bp") = 'integer' and "bill_discounts"."percent_bp" between 1 and 10000)
        or ("bill_discounts"."action" = 'discount_amount' and "bill_discounts"."percent_bp" is null
          and typeof("bill_discounts"."amount") = 'integer' and "bill_discounts"."amount" > 0)),
	CONSTRAINT "bill_discounts_bill_level_ck" CHECK("bill_discounts"."line_id" is not null or "bill_discounts"."set_menu_id" is not null
        or "bill_discounts"."action" in ('discount_percent', 'discount_amount')),
	CONSTRAINT "bill_discounts_shared_from_ck" CHECK(("bill_discounts"."origin" = 'given'
          and "bill_discounts"."shared_from_bill_name" is null and "bill_discounts"."shared_from_percent_bp" is null)
        or ("bill_discounts"."origin" = 'bill_share' and "bill_discounts"."shared_from_bill_name" is not null
          and ("bill_discounts"."shared_from_percent_bp" is null
            or (typeof("bill_discounts"."shared_from_percent_bp") = 'integer'
              and "bill_discounts"."shared_from_percent_bp" between 1 and 10000)))),
	CONSTRAINT "bill_discounts_share_ck" CHECK("bill_discounts"."origin" = 'given' or ("bill_discounts"."line_id" is not null and "bill_discounts"."action" = 'discount_amount'))
);
--> statement-breakpoint
CREATE INDEX `bill_discounts_working_order_idx` ON `bill_discounts` (`working_order_id`);--> statement-breakpoint
CREATE INDEX `bill_discounts_line_idx` ON `bill_discounts` (`line_id`);--> statement-breakpoint
CREATE INDEX `bill_discounts_carved_from_idx` ON `bill_discounts` (`carved_from`);--> statement-breakpoint
CREATE INDEX `bill_discounts_set_menu_line_idx` ON `bill_discounts` (`set_menu_line_id`);--> statement-breakpoint
CREATE INDEX `bill_discounts_set_menu_idx` ON `bill_discounts` (`set_menu_id`);--> statement-breakpoint
CREATE INDEX `bill_discounts_shared_from_idx` ON `bill_discounts` (`shared_from`);--> statement-breakpoint
CREATE INDEX `bill_discounts_reapplies_idx` ON `bill_discounts` (`reapplies_adjustment_id`);--> statement-breakpoint
CREATE INDEX `bill_discounts_requested_by_idx` ON `bill_discounts` (`requested_by`);--> statement-breakpoint
CREATE INDEX `bill_discounts_approved_by_idx` ON `bill_discounts` (`approved_by`);--> statement-breakpoint
CREATE TABLE `departments` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`trading_name` text NOT NULL,
	`is_default` integer DEFAULT false NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`no_order_warn_minutes` integer DEFAULT 5,
	`quiet_warn_minutes` integer DEFAULT 20,
	`needs_clearing` integer DEFAULT false NOT NULL,
	`order_device_ids` text,
	`phone_orders` integer DEFAULT false NOT NULL,
	`phone_payment` integer DEFAULT false NOT NULL,
	`approve_every_order` integer DEFAULT false NOT NULL,
	`approval_dishes` integer DEFAULT 40 NOT NULL,
	`approval_cents` integer DEFAULT 40000 NOT NULL,
	`late_send_needs_manager` integer DEFAULT false NOT NULL,
	`paid_when` text DEFAULT 'prepay' NOT NULL,
	`collection_number` text DEFAULT 'none' NOT NULL,
	`print_trading_name` integer DEFAULT true NOT NULL,
	`dining` text DEFAULT 'eat_in' NOT NULL,
	`dining_starts_as` text DEFAULT 'eat_in' NOT NULL,
	`transfer_desk_profile_id` text,
	`operation_description` text,
	`receipt_text` text,
	`receipt_logo_image_id` text,
	`receipt_logo_rasters` text,
	`receipt_updated_at` text,
	`estimated_margin_bp` integer,
	`created_at` text NOT NULL,
	FOREIGN KEY (`transfer_desk_profile_id`) REFERENCES `device_profiles`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`receipt_logo_image_id`) REFERENCES `media_images`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "departments_no_order_warn_minutes_ck" CHECK("departments"."no_order_warn_minutes" in (2, 5, 10, 15)),
	CONSTRAINT "departments_quiet_warn_minutes_ck" CHECK("departments"."quiet_warn_minutes" in (10, 15, 20, 30, 45, 60)),
	CONSTRAINT "departments_paid_when_ck" CHECK("departments"."paid_when" in ('prepay', 'ticket_then_pay')),
	CONSTRAINT "departments_collection_number_ck" CHECK("departments"."collection_number" in ('none', 'numbered')),
	CONSTRAINT "departments_dining_ck" CHECK("departments"."dining" in ('eat_in', 'takeaway', 'till_choice')),
	CONSTRAINT "departments_dining_starts_as_ck" CHECK("departments"."dining_starts_as" in ('eat_in', 'takeaway')),
	CONSTRAINT "departments_estimated_margin_ck" CHECK("departments"."estimated_margin_bp" is null or (typeof("departments"."estimated_margin_bp") = 'integer' and "departments"."estimated_margin_bp" between 0 and 10000))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `departments_name_key` ON `departments` (`name`) WHERE "departments"."active" = 1;--> statement-breakpoint
CREATE UNIQUE INDEX `departments_one_default_key` ON `departments` (`is_default`) WHERE "departments"."is_default";--> statement-breakpoint
CREATE TABLE `kitchen_notices` (
	`id` text PRIMARY KEY NOT NULL,
	`station_id` text NOT NULL,
	`working_order_id` text NOT NULL,
	`ticket_item_id` text,
	`order_label` text NOT NULL,
	`kind` text NOT NULL,
	`line_name` text NOT NULL,
	`unit_name` text,
	`hardware_unit` text,
	`sold_in_each` integer DEFAULT false NOT NULL,
	`quantity` integer NOT NULL,
	`note` text,
	`was_started` integer DEFAULT false NOT NULL,
	`moved_to` text,
	`direction` text,
	`cancelled_extra` text,
	`order_note_change` text,
	`allergy_block` text,
	`rerouted_to` text,
	`created_at` text NOT NULL,
	`acknowledged_at` text,
	FOREIGN KEY (`station_id`) REFERENCES `kitchen_stations`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`ticket_item_id`) REFERENCES `ticket_items`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "kitchen_notices_ticket_item_kind_ck" CHECK("kitchen_notices"."kind" = 'moved' or "kitchen_notices"."ticket_item_id" is null),
	CONSTRAINT "kitchen_notices_kind_ck" CHECK("kitchen_notices"."kind" in ('recalled', 'void', 'changed', 'moved', 'rerouted', 'allergy_changed', 'allergy_removed')),
	CONSTRAINT "kitchen_notices_allergy_block_ck" CHECK(case when "kitchen_notices"."allergy_block" is null then 1
    when not json_valid("kitchen_notices"."allergy_block") then 0
    when json_type("kitchen_notices"."allergy_block", '$.forTable') in ('true','false') then
      json_type("kitchen_notices"."allergy_block", '$.guests') is 'array'
      and json_array_length("kitchen_notices"."allergy_block", '$.guests') > 0
      and json_type("kitchen_notices"."allergy_block", '$.guests[0].who') is 'text'
      and json_type("kitchen_notices"."allergy_block", '$.guests[0].clashes') is 'object'
      and json_type("kitchen_notices"."allergy_block", '$.guests[0].labels.en') is 'array'
      and json_type("kitchen_notices"."allergy_block", '$.guests[0].labels.es') is 'array'
    else json_type("kitchen_notices"."allergy_block") is 'object'
      and json_type("kitchen_notices"."allergy_block", '$.who') is 'text'
      and length(trim(json_extract("kitchen_notices"."allergy_block", '$.who'))) between 1 and 40
      and json_type("kitchen_notices"."allergy_block", '$.allergens') is 'object'
      and json_extract("kitchen_notices"."allergy_block", '$.allergens') <> '{}'
      and json_type("kitchen_notices"."allergy_block", '$.clashes') is 'object'
      and (json_type("kitchen_notices"."allergy_block", '$.note') is 'null'
        or (json_type("kitchen_notices"."allergy_block", '$.note') is 'text'
          and length(json_extract("kitchen_notices"."allergy_block", '$.note')) <= 2000))
      and json_type("kitchen_notices"."allergy_block", '$.labels.en.avoids') is 'array'
      and json_type("kitchen_notices"."allergy_block", '$.labels.en.clashes') is 'array'
      and json_type("kitchen_notices"."allergy_block", '$.labels.es.avoids') is 'array'
      and json_type("kitchen_notices"."allergy_block", '$.labels.es.clashes') is 'array'
    end),
	CONSTRAINT "kitchen_notices_allergy_kind_ck" CHECK(("kitchen_notices"."kind" = 'allergy_changed' and "kitchen_notices"."allergy_block" is not null)
        or ("kitchen_notices"."kind" <> 'allergy_changed' and "kitchen_notices"."allergy_block" is null)),
	CONSTRAINT "kitchen_notices_allergy_options_ck" CHECK("kitchen_notices"."kind" not in ('allergy_changed', 'allergy_removed') or "kitchen_notices"."order_note_change" is null),
	CONSTRAINT "kitchen_notices_hardware_unit_ck" CHECK("kitchen_notices"."hardware_unit" in ('kg', 'g', 'mg', 'l', 'ml')),
	CONSTRAINT "kitchen_notices_quantity_ck" CHECK("kitchen_notices"."quantity" > 0),
	CONSTRAINT "kitchen_notices_moved_to_ck" CHECK("kitchen_notices"."kind" = 'moved' or "kitchen_notices"."moved_to" is null),
	CONSTRAINT "kitchen_notices_rerouted_to_ck" CHECK(("kitchen_notices"."kind" = 'rerouted' and "kitchen_notices"."rerouted_to" is not null) or ("kitchen_notices"."kind" <> 'rerouted' and "kitchen_notices"."rerouted_to" is null)),
	CONSTRAINT "kitchen_notices_direction_ck" CHECK("kitchen_notices"."direction" in ('added', 'removed')),
	CONSTRAINT "kitchen_notices_direction_kind_ck" CHECK("kitchen_notices"."kind" = 'changed' or "kitchen_notices"."direction" is null),
	CONSTRAINT "kitchen_notices_cancelled_extra_kind_ck" CHECK("kitchen_notices"."kind" = 'changed' or "kitchen_notices"."cancelled_extra" is null)
);
--> statement-breakpoint
CREATE INDEX `kitchen_notices_order_idx` ON `kitchen_notices` (`working_order_id`);--> statement-breakpoint
CREATE INDEX `kitchen_notices_ticket_item_idx` ON `kitchen_notices` (`ticket_item_id`) WHERE "kitchen_notices"."ticket_item_id" is not null;--> statement-breakpoint
CREATE INDEX `kitchen_notices_open_idx` ON `kitchen_notices` (`station_id`,`created_at`) WHERE "kitchen_notices"."acknowledged_at" is null;--> statement-breakpoint
CREATE TABLE `routing_cell_periods` (
	`id` text PRIMARY KEY NOT NULL,
	`cell_id` text NOT NULL,
	`period_id` text NOT NULL,
	`station_id` text,
	`no_preparation` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`cell_id`) REFERENCES `routing_cells`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`period_id`) REFERENCES `menu_periods`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`station_id`) REFERENCES `kitchen_stations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "routing_cell_periods_target_ck" CHECK(("routing_cell_periods"."station_id" is not null and "routing_cell_periods"."no_preparation" = 0) or ("routing_cell_periods"."station_id" is null and "routing_cell_periods"."no_preparation" = 1))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `routing_cell_periods_cell_period_key` ON `routing_cell_periods` (`cell_id`,`period_id`);--> statement-breakpoint
CREATE TABLE `routing_cells` (
	`id` text PRIMARY KEY NOT NULL,
	`category_id` text,
	`product_id` text,
	`zone_id` text,
	`station_id` text,
	`no_preparation` integer DEFAULT false NOT NULL,
	`no_category` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`product_id`) REFERENCES `products`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`zone_id`) REFERENCES `floor_zones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`station_id`) REFERENCES `kitchen_stations`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "routing_cells_subject_ck" CHECK(not ("routing_cells"."category_id" is not null and "routing_cells"."product_id" is not null)),
	CONSTRAINT "routing_cells_coordinate_ck" CHECK(not ("routing_cells"."category_id" is null and "routing_cells"."product_id" is null and "routing_cells"."no_category" = 0 and "routing_cells"."zone_id" is null)),
	CONSTRAINT "routing_cells_target_ck" CHECK(("routing_cells"."station_id" is not null and "routing_cells"."no_preparation" = 0) or ("routing_cells"."station_id" is null and "routing_cells"."no_preparation" = 1)),
	CONSTRAINT "routing_cells_no_category_ck" CHECK("routing_cells"."no_category" = 0 or ("routing_cells"."no_category" = 1 and "routing_cells"."category_id" is null and "routing_cells"."product_id" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `routing_cells_category_every_zone_key` ON `routing_cells` (`category_id`) WHERE "routing_cells"."category_id" is not null and "routing_cells"."zone_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `routing_cells_category_zone_key` ON `routing_cells` (`category_id`,`zone_id`) WHERE "routing_cells"."category_id" is not null and "routing_cells"."zone_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `routing_cells_product_every_zone_key` ON `routing_cells` (`product_id`) WHERE "routing_cells"."product_id" is not null and "routing_cells"."zone_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `routing_cells_product_zone_key` ON `routing_cells` (`product_id`,`zone_id`) WHERE "routing_cells"."product_id" is not null and "routing_cells"."zone_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `routing_cells_all_zone_key` ON `routing_cells` (`zone_id`) WHERE "routing_cells"."category_id" is null and "routing_cells"."product_id" is null and "routing_cells"."no_category" = 0 and "routing_cells"."zone_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `routing_cells_no_category_every_zone_key` ON `routing_cells` (`no_category`) WHERE "routing_cells"."no_category" = 1 and "routing_cells"."zone_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX `routing_cells_no_category_zone_key` ON `routing_cells` (`no_category`,`zone_id`) WHERE "routing_cells"."no_category" = 1 and "routing_cells"."zone_id" is not null;--> statement-breakpoint
CREATE TABLE `menu_periods` (
	`id` text PRIMARY KEY NOT NULL,
	`department_id` text NOT NULL,
	`name` text NOT NULL,
	`colour` text DEFAULT 'grey' NOT NULL,
	`menu_id` text NOT NULL,
	`floor_plan_set_id` text,
	`online_menu` text,
	`zone_menus` text DEFAULT '[]' NOT NULL,
	`staff_menu_ids` text DEFAULT '[]' NOT NULL,
	`last_orders` text DEFAULT '[]' NOT NULL,
	FOREIGN KEY (`floor_plan_set_id`) REFERENCES `floor_plan_sets`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`menu_id`) REFERENCES `menus`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "menu_periods_name_ck" CHECK(trim("menu_periods"."name") <> ''),
	CONSTRAINT "menu_periods_colour_ck" CHECK("menu_periods"."colour" in ('red', 'orange', 'amber', 'yellow', 'lime', 'green', 'teal', 'cyan', 'sky', 'blue', 'indigo', 'purple', 'magenta', 'pink', 'brown', 'grey')),
	CONSTRAINT "menu_periods_online_menu_ck" CHECK("menu_periods"."online_menu" is null or json_valid("menu_periods"."online_menu") and json_type("menu_periods"."online_menu") = 'object'),
	CONSTRAINT "menu_periods_zone_menus_ck" CHECK(json_valid("menu_periods"."zone_menus") and json_type("menu_periods"."zone_menus") = 'array'),
	CONSTRAINT "menu_periods_staff_menu_ids_ck" CHECK(json_valid("menu_periods"."staff_menu_ids") and json_type("menu_periods"."staff_menu_ids") = 'array'),
	CONSTRAINT "menu_periods_last_orders_ck" CHECK(json_valid("menu_periods"."last_orders") and json_type("menu_periods"."last_orders") = 'array')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `menu_periods_department_name_key` ON `menu_periods` (`department_id`,`name`);--> statement-breakpoint
CREATE UNIQUE INDEX `menu_periods_department_key` ON `menu_periods` (`id`,`department_id`);--> statement-breakpoint
CREATE TABLE `department_transfer_destinations` (
	`source_department_id` text NOT NULL,
	`destination_department_id` text NOT NULL,
	PRIMARY KEY(`source_department_id`, `destination_department_id`),
	FOREIGN KEY (`source_department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`destination_department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "department_transfer_destinations_different_ck" CHECK("department_transfer_destinations"."source_department_id" <> "department_transfer_destinations"."destination_department_id")
);
--> statement-breakpoint
CREATE TABLE `department_transfer_requests` (
	`id` text PRIMARY KEY NOT NULL,
	`tab_id` text NOT NULL,
	`source_department_id` text NOT NULL,
	`destination_department_id` text NOT NULL,
	`sender_id` text NOT NULL,
	`resolved_by` text,
	`destination_zone_id` text,
	`status` text DEFAULT 'pending' NOT NULL,
	`reason` text,
	`created_at` text NOT NULL,
	`resolved_at` text,
	`revision` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`tab_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`source_department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`destination_department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`destination_zone_id`) REFERENCES `floor_zones`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`sender_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`resolved_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "department_transfer_requests_status_ck" CHECK("department_transfer_requests"."status" in ('pending', 'accepted', 'declined', 'withdrawn')),
	CONSTRAINT "department_transfer_requests_different_ck" CHECK("department_transfer_requests"."source_department_id" <> "department_transfer_requests"."destination_department_id"),
	CONSTRAINT "department_transfer_requests_resolved_ck" CHECK(("department_transfer_requests"."status" = 'pending') = ("department_transfer_requests"."resolved_at" is null)),
	CONSTRAINT "department_transfer_requests_decline_reason_ck" CHECK("department_transfer_requests"."reason" is null or length(trim("department_transfer_requests"."reason", char(9,10,11,12,13,32,160,5760,8192,8193,8194,8195,8196,8197,8198,8199,8200,8201,8202,8232,8233,8239,8287,12288,65279))) > 0)
);
--> statement-breakpoint
CREATE INDEX `department_transfer_requests_resolved_idx` ON `department_transfer_requests` (`resolved_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `department_transfer_requests_one_pending_key` ON `department_transfer_requests` (`tab_id`) WHERE "department_transfer_requests"."status" = 'pending';--> statement-breakpoint
CREATE TABLE `seasons` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`starts_on` text NOT NULL,
	`colour` text DEFAULT 'grey' NOT NULL,
	CONSTRAINT "seasons_name_ck" CHECK(trim("seasons"."name") <> ''),
	CONSTRAINT "seasons_starts_on_ck" CHECK("seasons"."starts_on" glob '[01][0-9]-[0-3][0-9]' and "seasons"."starts_on" <> '02-29')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `seasons_starts_key` ON `seasons` (`starts_on`);--> statement-breakpoint
CREATE UNIQUE INDEX `seasons_name_key` ON `seasons` (`name`);--> statement-breakpoint
CREATE TABLE `special_day_dates` (
	`id` text PRIMARY KEY NOT NULL,
	`special_day_id` text NOT NULL,
	`date` text NOT NULL,
	`closed_all_day` integer DEFAULT false NOT NULL,
	`holiday_name` text,
	FOREIGN KEY (`special_day_id`) REFERENCES `special_days`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "special_day_dates_date_ck" CHECK("special_day_dates"."date" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `special_day_dates_date_key` ON `special_day_dates` (`date`);--> statement-breakpoint
CREATE TABLE `special_days` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`repeats_yearly` integer DEFAULT false NOT NULL,
	CONSTRAINT "special_days_name_ck" CHECK(trim("special_days"."name") <> '')
);
--> statement-breakpoint
CREATE TABLE `order_kitchen_notes` (
	`id` text PRIMARY KEY NOT NULL,
	`working_order_id` text,
	`party_id` text,
	`note` text,
	`revision` integer DEFAULT 0 NOT NULL,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "order_kitchen_notes_owner_ck" CHECK(("order_kitchen_notes"."working_order_id" is null) <> ("order_kitchen_notes"."party_id" is null)),
	CONSTRAINT "order_kitchen_notes_revision_ck" CHECK(typeof("order_kitchen_notes"."revision") = 'integer' and "order_kitchen_notes"."revision" >= 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `order_kitchen_notes_order_key` ON `order_kitchen_notes` (`working_order_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `order_kitchen_notes_party_key` ON `order_kitchen_notes` (`party_id`);--> statement-breakpoint
CREATE TABLE `allergy_line_ticks` (
	`id` text PRIMARY KEY NOT NULL,
	`guest_id` text NOT NULL,
	`draft_line_id` text,
	`working_line_id` text,
	`accepted_clashes` text,
	FOREIGN KEY (`guest_id`) REFERENCES `party_allergy_guests`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`draft_line_id`) REFERENCES `order_draft_lines`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`working_line_id`) REFERENCES `working_order_lines`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "allergy_line_ticks_target_ck" CHECK(("allergy_line_ticks"."draft_line_id" is null) <> ("allergy_line_ticks"."working_line_id" is null))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `allergy_line_ticks_draft_key` ON `allergy_line_ticks` (`draft_line_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `allergy_line_ticks_working_key` ON `allergy_line_ticks` (`working_line_id`);--> statement-breakpoint
CREATE TABLE `party_allergy_guests` (
	`id` text PRIMARY KEY NOT NULL,
	`party_id` text,
	`working_order_id` text,
	`position` integer NOT NULL,
	`who` text NOT NULL,
	`allergens` text NOT NULL,
	`note` text,
	FOREIGN KEY (`party_id`) REFERENCES `parties`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`working_order_id`) REFERENCES `working_orders`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "party_allergy_guests_owner_ck" CHECK(("party_allergy_guests"."party_id" is null) <> ("party_allergy_guests"."working_order_id" is null)),
	CONSTRAINT "party_allergy_guests_position_ck" CHECK(typeof("party_allergy_guests"."position") = 'integer' and "party_allergy_guests"."position" >= 0),
	CONSTRAINT "party_allergy_guests_who_ck" CHECK(length(trim("party_allergy_guests"."who")) between 1 and 40),
	CONSTRAINT "party_allergy_guests_allergens_ck" CHECK(json_valid("party_allergy_guests"."allergens") and json_type("party_allergy_guests"."allergens") = 'object' and "party_allergy_guests"."allergens" <> '{}'),
	CONSTRAINT "party_allergy_guests_note_ck" CHECK("party_allergy_guests"."note" is null or length("party_allergy_guests"."note") <= 2000)
);
--> statement-breakpoint
CREATE TABLE `opening_hours` (
	`id` text PRIMARY KEY NOT NULL,
	`department_id` text,
	`zone_id` text,
	`season_id` text,
	`weekday` integer,
	`special_day_date_id` text,
	`kind` text NOT NULL,
	`period_id` text,
	`starts_at` text NOT NULL,
	`ends_at` text NOT NULL,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`zone_id`) REFERENCES `floor_zones`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`season_id`) REFERENCES `seasons`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`special_day_date_id`) REFERENCES `special_day_dates`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`period_id`,`department_id`) REFERENCES `menu_periods`(`id`,`department_id`) ON UPDATE no action ON DELETE no action,
	CONSTRAINT "opening_hours_one_owner_ck" CHECK(("opening_hours"."department_id" is null) <> ("opening_hours"."zone_id" is null)),
	CONSTRAINT "opening_hours_one_day_ck" CHECK(("opening_hours"."season_id" is null) <> ("opening_hours"."special_day_date_id" is null) and ("opening_hours"."season_id" is null) = ("opening_hours"."weekday" is null)),
	CONSTRAINT "opening_hours_weekday_ck" CHECK("opening_hours"."weekday" is null or "opening_hours"."weekday" between 0 and 6),
	CONSTRAINT "opening_hours_kind_ck" CHECK("opening_hours"."kind" in ('period', 'closed', 'open')),
	CONSTRAINT "opening_hours_kind_by_owner_ck" CHECK(("opening_hours"."department_id" is not null and (("opening_hours"."kind" = 'period' and "opening_hours"."period_id" is not null) or ("opening_hours"."kind" = 'closed' and "opening_hours"."period_id" is null and "opening_hours"."special_day_date_id" is not null))) or ("opening_hours"."zone_id" is not null and "opening_hours"."period_id" is null and ("opening_hours"."kind" = 'closed' or ("opening_hours"."kind" = 'open' and "opening_hours"."special_day_date_id" is not null))))
);
--> statement-breakpoint
CREATE INDEX `opening_hours_department_day_idx` ON `opening_hours` (`department_id`,`season_id`,`weekday`,`starts_at`) WHERE "opening_hours"."department_id" is not null;--> statement-breakpoint
CREATE INDEX `opening_hours_zone_day_idx` ON `opening_hours` (`zone_id`,`season_id`,`weekday`,`starts_at`) WHERE "opening_hours"."zone_id" is not null;--> statement-breakpoint
CREATE INDEX `opening_hours_special_day_date_idx` ON `opening_hours` (`special_day_date_id`);--> statement-breakpoint
CREATE INDEX `opening_hours_season_idx` ON `opening_hours` (`season_id`);--> statement-breakpoint
CREATE TABLE `document_delivery_requests` (
	`node_id` text NOT NULL,
	`recovery_epoch` text NOT NULL,
	`request_key` text NOT NULL,
	`sale_id` text NOT NULL,
	`person_id` text NOT NULL,
	`session_id` text NOT NULL,
	`document` text NOT NULL,
	`context` text NOT NULL,
	`canonical_intent` text NOT NULL,
	`fingerprint` text NOT NULL,
	`status` text NOT NULL,
	`accepted_result` text,
	`acceptance_order` integer,
	`refusal_code` text,
	`acknowledged` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`node_id`, `recovery_epoch`, `request_key`),
	CONSTRAINT "document_delivery_requests_status_ck" CHECK("document_delivery_requests"."status" in ('prepared', 'accepted', 'refused', 'fenced')),
	CONSTRAINT "document_delivery_requests_document_ck" CHECK("document_delivery_requests"."document" in ('receipt', 'invoice')),
	CONSTRAINT "document_delivery_requests_outcome_ck" CHECK(("document_delivery_requests"."status" = 'accepted' and "document_delivery_requests"."accepted_result" is not null and "document_delivery_requests"."acceptance_order" is not null) or ("document_delivery_requests"."status" <> 'accepted' and "document_delivery_requests"."accepted_result" is null and "document_delivery_requests"."acceptance_order" is null)),
	CONSTRAINT "document_delivery_requests_order_ck" CHECK("document_delivery_requests"."acceptance_order" is null or ("document_delivery_requests"."acceptance_order" between 1 and 9007199254740991 and "document_delivery_requests"."acceptance_order" = cast("document_delivery_requests"."acceptance_order" as integer)))
);
--> statement-breakpoint
CREATE INDEX `document_delivery_requests_recovery_idx` ON `document_delivery_requests` (`node_id`,`recovery_epoch`,`sale_id`,`acknowledged`);--> statement-breakpoint
CREATE UNIQUE INDEX `document_delivery_requests_acceptance_order_idx` ON `document_delivery_requests` (`node_id`,`recovery_epoch`,`acceptance_order`);--> statement-breakpoint
CREATE TABLE `document_delivery_sequences` (
	`node_id` text NOT NULL,
	`recovery_epoch` text NOT NULL,
	`next_acceptance_order` integer NOT NULL,
	PRIMARY KEY(`node_id`, `recovery_epoch`),
	CONSTRAINT "document_delivery_sequences_order_ck" CHECK("document_delivery_sequences"."next_acceptance_order" between 1 and 9007199254740991 and "document_delivery_sequences"."next_acceptance_order" = cast("document_delivery_sequences"."next_acceptance_order" as integer))
);
--> statement-breakpoint
CREATE TABLE `device_invoice_save_operations` (
	`node_id` text NOT NULL,
	`recovery_epoch` text NOT NULL,
	`save_id` text NOT NULL,
	`device_id` text NOT NULL,
	`person_id` text NOT NULL,
	`session_id` text NOT NULL,
	`context` text NOT NULL,
	`expected_revision` integer NOT NULL,
	`selection` text NOT NULL,
	`management_edit` text,
	`canonical_intent` text NOT NULL,
	`fingerprint` text NOT NULL,
	`status` text NOT NULL,
	`saved_result` text,
	`refusal_code` text,
	`acknowledged` integer DEFAULT false NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL,
	PRIMARY KEY(`node_id`, `recovery_epoch`, `save_id`),
	CONSTRAINT "device_invoice_save_operations_status_ck" CHECK("device_invoice_save_operations"."status" in ('prepared', 'saved', 'refused', 'fenced')),
	CONSTRAINT "device_invoice_save_operations_revision_ck" CHECK("device_invoice_save_operations"."expected_revision" between 0 and 9007199254740991 and "device_invoice_save_operations"."expected_revision" = cast("device_invoice_save_operations"."expected_revision" as integer))
);
--> statement-breakpoint
CREATE INDEX `device_invoice_save_operations_recovery_idx` ON `device_invoice_save_operations` (`node_id`,`recovery_epoch`,`device_id`,`acknowledged`);--> statement-breakpoint
CREATE TABLE `document_page_reprints` (
	`id` text PRIMARY KEY NOT NULL,
	`sale_id` text NOT NULL,
	`print_job_id` text NOT NULL,
	`person_id` text NOT NULL,
	`requested_at` text NOT NULL,
	FOREIGN KEY (`sale_id`) REFERENCES `sales`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`print_job_id`) REFERENCES `print_jobs`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `document_page_reprints_job_uq` ON `document_page_reprints` (`print_job_id`);--> statement-breakpoint
CREATE INDEX `document_page_reprints_sale_idx` ON `document_page_reprints` (`sale_id`);--> statement-breakpoint
CREATE TABLE `outgoing_mail` (
	`id` text PRIMARY KEY NOT NULL,
	`seq` integer NOT NULL,
	`kind` text NOT NULL,
	`dedupe_key` text NOT NULL,
	`subject_id` text,
	`person_id` text,
	`requested_by` text,
	`recipient` text,
	`params` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`next_attempt_at` text NOT NULL,
	`not_after` text NOT NULL,
	`queued_at` text NOT NULL,
	`claim_token` text,
	`claimed_at` text,
	`finished_at` text,
	`failure_code` text,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`requested_by`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "outgoing_mail_kind_ck" CHECK("outgoing_mail"."kind" in ('invoice', 'collection_ready', 'attendance_question', 'certificate_reminder', 'box_alert', 'account_action', 'role_membership_changed', 'email_changed', 'security_change', 'daily_report', 'monthly_hours_reminder')),
	CONSTRAINT "outgoing_mail_status_ck" CHECK("outgoing_mail"."status" in ('pending', 'sending', 'sent', 'rejected', 'unknown', 'expired', 'cancelled')),
	CONSTRAINT "outgoing_mail_failure_ck" CHECK("outgoing_mail"."failure_code" in ('email.test_host_not_found', 'email.test_connection_refused', 'email.test_starttls_refused', 'email.test_tls_refused', 'email.test_certificate_untrusted', 'email.test_login_refused', 'email.test_login_required', 'email.test_timeout', 'email.test_refused', 'mail.compose_failed', 'mail.claim_failed', 'mail.claim_abandoned', 'mail.relay_refused', 'mail.relay_unknown', 'mail.address_refused', 'mail.relay_allowance_exhausted')),
	CONSTRAINT "outgoing_mail_attempts_ck" CHECK("outgoing_mail"."attempts" >= 0),
	CONSTRAINT "outgoing_mail_not_after_ck" CHECK("outgoing_mail"."not_after" > "outgoing_mail"."queued_at"),
	CONSTRAINT "outgoing_mail_claim_ck" CHECK(("outgoing_mail"."claim_token" is null) = ("outgoing_mail"."claimed_at" is null)),
	CONSTRAINT "outgoing_mail_sending_ck" CHECK("outgoing_mail"."status" <> 'sending' or ("outgoing_mail"."claim_token" is not null and "outgoing_mail"."recipient" is not null)),
	CONSTRAINT "outgoing_mail_finished_ck" CHECK("outgoing_mail"."status" = 'rejected' or ("outgoing_mail"."status" in ('pending', 'sending') and "outgoing_mail"."finished_at" is null) or ("outgoing_mail"."status" in ('sent', 'unknown', 'expired', 'cancelled') and "outgoing_mail"."finished_at" is not null)),
	CONSTRAINT "outgoing_mail_person_ck" CHECK("outgoing_mail"."person_id" is not null or "outgoing_mail"."kind" in ('invoice', 'collection_ready'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `outgoing_mail_key_uq` ON `outgoing_mail` (`dedupe_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `outgoing_mail_seq_uq` ON `outgoing_mail` (`seq`);--> statement-breakpoint
CREATE INDEX `outgoing_mail_claim_token_idx` ON `outgoing_mail` (`claim_token`);--> statement-breakpoint
CREATE INDEX `outgoing_mail_due_idx` ON `outgoing_mail` (`status`,`next_attempt_at`,`queued_at`,`seq`);
--> statement-breakpoint
CREATE TRIGGER collection_schedule_cancelled_update
BEFORE UPDATE ON collection_schedule
WHEN (old.cancelled_at IS NOT NULL AND
      (old.cancelled_at IS NOT new.cancelled_at OR old.order_id IS NOT new.order_id))
  OR (new.cancelled_at IS NOT NULL AND old.released_at IS NOT new.released_at)
BEGIN
  SELECT raise(abort, 'collection cancellation time cannot change');
END;
--> statement-breakpoint
CREATE TRIGGER collection_schedule_cancelled_delete
BEFORE DELETE ON collection_schedule
WHEN old.cancelled_at IS NOT NULL
BEGIN
  SELECT raise(abort, 'collection cancellation time cannot change');
END;
--> statement-breakpoint
-- A seating can commit after a scan even when its timestamp is earlier.
CREATE TRIGGER party_tables_join_number
AFTER INSERT ON party_tables
BEGIN
  UPDATE dining_tables SET join_count = join_count + 1 WHERE id = new.table_id;
  UPDATE party_tables SET join_number = (SELECT join_count FROM dining_tables WHERE id = new.table_id)
    WHERE id = new.id;
END;
--> statement-breakpoint
CREATE TRIGGER invoice_deliveries_customer_insert
BEFORE INSERT ON invoice_deliveries
WHEN new.medium = 'email' AND new.person_id IS NULL
BEGIN
  SELECT raise(abort, 'CHECK constraint failed: invoice_deliveries_person_ck')
  WHERE NOT EXISTS (
    SELECT 1 FROM sales s LEFT JOIN sale_settlements st ON st.sale_id = s.id
    WHERE s.id = new.sale_id AND s.corrects_sale_id IS NULL
      AND ((s.source = 'customer' AND s.operator_id IS NULL AND st.sale_id IS NOT NULL)
        OR (s.source = 'business_day_close' AND s.counterparty_tax_id IS NULL))
      AND ((s.source = 'customer' AND EXISTS (
        SELECT 1 FROM tenders t JOIN bill_payments b ON b.id = t.bill_payment_id
        WHERE t.sale_id = s.id AND b.source = 'customer' AND b.receipt_email = new.recipient
          AND ((b.phone_id IS NOT NULL AND b.id = new.request_key AND
            (b.remaining_after = 0 OR EXISTS (
              SELECT 1 FROM bill_advances a
              WHERE a.bill_payment_id = b.id AND a.advance_sale_id = s.id)))
            OR (b.phone_id IS NULL AND NOT EXISTS (
              SELECT 1 FROM tenders other JOIN bill_payments p ON p.id = other.bill_payment_id
              WHERE other.sale_id = s.id AND p.source IS NOT 'customer')))))
      OR (new.request_key, new.recipient) = (
        SELECT b.id, d.recipient FROM sale_lines l
        JOIN bill_advances a ON a.advance_sale_id = l.deducts_sale_id
        JOIN bill_payments b ON b.id = a.bill_payment_id
        LEFT JOIN invoice_deliveries d ON d.sale_id = a.advance_sale_id
          AND d.request_key = b.id AND d.generation = 1 AND d.person_id IS NULL
        WHERE l.sale_id = s.id AND b.source = 'customer'
          AND b.phone_id IS NOT NULL AND b.state = 'received'
        ORDER BY b.received_at DESC, b.rowid DESC LIMIT 1))
      AND NOT EXISTS (
        SELECT 1 FROM tenders t LEFT JOIN bill_payments b ON b.id = t.bill_payment_id
        WHERE t.sale_id = s.id AND b.state IS NOT 'received')
    UNION ALL
    SELECT 1 FROM sales s JOIN invoice_deliveries d ON d.sale_id = s.corrects_sale_id
    WHERE s.id = new.sale_id AND s.source = 'customer' AND s.operator_id IS NULL
      AND d.medium = 'email' AND d.designation = 'original' AND d.recipient = new.recipient
  ) AND new.generation = 1;
  -- The payment address is cleared once the original is queued.
  SELECT raise(abort, 'CHECK constraint failed: invoice_deliveries_person_ck')
  WHERE new.generation > 1 AND NOT EXISTS (
    SELECT 1 FROM invoice_deliveries d WHERE d.sale_id = new.sale_id
      AND d.generation = new.generation - 1 AND d.medium = 'email'
      AND d.person_id IS NULL AND d.status = 'failed' AND d.recipient = new.recipient
  );
END;
--> statement-breakpoint
CREATE TRIGGER invoice_deliveries_customer_update
BEFORE UPDATE ON invoice_deliveries
WHEN ((new.medium = 'email' AND new.person_id IS NULL)
    OR (old.medium = 'email' AND old.person_id IS NULL))
  AND (old.medium IS NOT new.medium OR old.person_id IS NOT new.person_id
    OR old.sale_id IS NOT new.sale_id OR old.recipient IS NOT new.recipient
    OR old.generation IS NOT new.generation OR old.request_key IS NOT new.request_key
    OR (old.status <> 'queued' AND new.status IN ('queued', 'sending') AND old.status <> new.status)
    OR (old.status = 'sent' AND new.status <> 'sent'))
BEGIN
  SELECT raise(abort, 'CHECK constraint failed: invoice_deliveries_person_ck');
END;
--> statement-breakpoint
CREATE TRIGGER activity_log_refuse_update
BEFORE UPDATE ON activity_log
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'activity_log entries cannot be updated');
END;
--> statement-breakpoint
CREATE TRIGGER tenders_reject_post_settlement
BEFORE INSERT ON tenders
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'tender rejected: the sale is already settled')
  WHERE exists (SELECT 1 FROM sale_settlements WHERE sale_id = new.sale_id);
END;
--> statement-breakpoint
CREATE TRIGGER products_variant_one_level_insert
BEFORE INSERT ON products
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a variant''s parent must be a product with no parent, and a variant cannot have variants of its own')
  WHERE new.parent_id IS NOT NULL
    AND (new.parent_id = new.id
      OR (SELECT parent_id FROM products WHERE id = new.parent_id) IS NOT NULL
      OR exists (SELECT 1 FROM products WHERE parent_id = new.id));
  SELECT raise(abort, 'a variant''s parent is fixed when it is created')
  WHERE exists (SELECT 1 FROM products WHERE id = new.id AND parent_id IS NOT new.parent_id);
END;
--> statement-breakpoint
CREATE TRIGGER products_variant_parent_fixed_update
BEFORE UPDATE OF parent_id ON products
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a variant''s parent is fixed when it is created')
  WHERE new.parent_id IS NOT old.parent_id;
END;
--> statement-breakpoint
CREATE TRIGGER products_id_fixed_update
BEFORE UPDATE OF id ON products
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a product''s id never changes')
  WHERE new.id IS NOT old.id;
END;
--> statement-breakpoint
CREATE TRIGGER bill_payments_guard_update
BEFORE UPDATE ON bill_payments
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'bill payment cannot make that change')
  WHERE NOT (
    new.id IS old.id
    AND (new.working_order_id IS old.working_order_id
      -- Reopen bill carries a received payment to the bill reopened from its abandoned one.
      OR (old.state = 'received' AND new.state = 'received'
        AND (SELECT status FROM working_orders WHERE id = old.working_order_id) = 'abandoned'
        AND exists (SELECT 1 FROM working_orders
          WHERE id = new.working_order_id AND status = 'open'
            AND reopened_from = old.working_order_id)
        -- The one tender allowed is the advance's own: no trigger stops a bill_advances row
        -- naming a bill's own receipt, so the sale must be on no bill.
        AND NOT exists (SELECT 1 FROM tenders
          WHERE tenders.bill_payment_id = old.id
            AND NOT exists (SELECT 1 FROM bill_advances
              INNER JOIN sales ON sales.id = bill_advances.advance_sale_id
              WHERE bill_advances.bill_payment_id = old.id
                AND bill_advances.advance_sale_id = tenders.sale_id
                AND sales.working_order_id IS NULL))
        AND NOT exists (SELECT 1 FROM refunds
          WHERE bill_payment_id = old.id AND state = 'pending')))
    AND new.submission_id IS old.submission_id
    AND new.fingerprint IS old.fingerprint
    AND new.phone_id IS old.phone_id
    AND new.kind IS old.kind
    AND new.share_of IS old.share_of
    AND new.method IS old.method
    AND ((new.applied IS old.applied AND new.tip IS old.tip AND new.held IS old.held)
      OR (old.state = 'pending' AND new.state = 'received' AND old.method = 'card' AND new.held IS old.held)
      OR (old.state = 'received' AND new.state = 'received'
        AND new.applied = old.applied AND new.held < old.held
        AND new.tip + new.held = old.tip + old.held
        AND ((SELECT status FROM working_orders WHERE id = old.working_order_id) = 'settled'
          OR exists (SELECT 1 FROM bill_reopenings
            WHERE working_order_id = old.working_order_id AND closed_at IS NULL))
        AND new.applied + new.held >=
          (SELECT coalesce(sum(applied_amount), 0) FROM refunds
            WHERE bill_payment_id = old.id AND state IN ('pending', 'completed'))
          + (SELECT coalesce(sum(amount - tip_amount), 0) FROM tenders
            WHERE bill_payment_id = old.id))
      OR (old.state = 'received' AND new.state = 'received'
        AND new.applied + new.tip + new.held = old.applied + old.tip + old.held
        AND ((new.tip > old.tip AND new.held = old.held)
          OR (new.held > old.held AND (new.tip = old.tip
            -- A cancelled bill's tip goes back to the guest with the rest of its money.
            OR (new.tip < old.tip AND new.applied = old.applied
              AND exists (SELECT 1 FROM order_amendments
                WHERE working_order_id = old.working_order_id AND kind = 'order_cancelled')
              AND new.tip >= (SELECT coalesce(sum(tip_amount - kept_tip_amount), 0) FROM refunds
                  WHERE state IN ('pending', 'completed')
                    AND (bill_payment_id = old.id OR tender_id IN
                      (SELECT id FROM tenders WHERE bill_payment_id = old.id)))
                + (SELECT coalesce(sum(amount), 0) FROM bill_kept_tips
                  WHERE bill_payment_id = old.id)))))
        AND new.applied + CASE WHEN new.held = old.held THEN new.held ELSE 0 END >= (SELECT coalesce(sum(applied_amount), 0) FROM refunds
          WHERE state IN ('pending', 'completed')
            AND (bill_payment_id = old.id OR tender_id IN
              (SELECT id FROM tenders WHERE bill_payment_id = old.id)))
        AND (exists (SELECT 1 FROM bill_kept_tips k
            -- An advance's money becomes a tip only beside the correction that takes it off its receipt.
            JOIN invoice_corrections c ON c.id = k.invoice_correction_id AND c.state = 'open'
            JOIN bill_advances a ON a.advance_sale_id = c.original_sale_id
              AND a.bill_payment_id = k.bill_payment_id
            WHERE k.bill_payment_id = old.id AND k.amount = new.tip - old.tip
              -- Each kept tip moves its money once.
              AND new.tip = (SELECT coalesce(sum(tip_amount), 0) FROM tenders WHERE sale_id = a.advance_sale_id)
                + (SELECT sum(amount) FROM bill_kept_tips WHERE bill_payment_id = old.id))
          OR (NOT exists (SELECT 1 FROM tenders JOIN sales ON sales.id = tenders.sale_id
          WHERE tenders.bill_payment_id = old.id AND sales.working_order_id IS NOT old.working_order_id)
        AND exists (SELECT 1 FROM working_orders WHERE id = old.working_order_id
          AND (status IN ('open', 'placed')
            OR (status = 'settled' AND new.tip > old.tip AND old.method IN ('cash', 'card')
              AND exists (SELECT 1 FROM bill_reopenings
                WHERE working_order_id = old.working_order_id AND closed_at IS NOT NULL))))))))
    AND (new.remaining_after IS old.remaining_after
      OR (old.state = 'pending' AND new.state = 'received' AND old.method = 'card'))
    AND (new.received_after_row IS old.received_after_row
      OR (old.state = 'pending' AND new.state = 'received'))
    AND new.tendered IS old.tendered
    AND new.requested_by IS old.requested_by
    AND new.waiter_float_id IS old.waiter_float_id
    AND new.source IS old.source
    AND new.device_id IS old.device_id
    AND new.created_at IS old.created_at
    AND (new.receipt_email IS old.receipt_email
      OR (new.receipt_email IS NULL AND new.state IN ('received', 'failed')))
    AND new.own_receipt IS old.own_receipt
    AND new.recipient_tax_id IS old.recipient_tax_id
    AND new.recipient_legal_name IS old.recipient_legal_name
    AND new.recipient_address IS old.recipient_address
    AND new.recipient_country_code IS old.recipient_country_code
    AND new.recipient_identifier_type IS old.recipient_identifier_type
    AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
    AND new.invoice_delivery IS old.invoice_delivery
    AND new.invoice_type IS old.invoice_type
    AND (
      (new.state IS old.state
        AND new.received_at IS old.received_at
        AND new.failed_at IS old.failed_at
        AND new.attested_by IS old.attested_by
        AND new.attestation_note IS old.attestation_note)
      OR (old.state = 'pending' AND new.state IN ('received', 'failed'))
      OR (old.state = 'received' AND new.state = 'declined'
        AND new.received_at IS old.received_at
        AND new.attested_by IS old.attested_by
        AND new.attestation_note IS old.attestation_note
        AND NOT exists (SELECT 1 FROM tenders WHERE bill_payment_id = old.id))
    )
  );
END;
--> statement-breakpoint
CREATE TRIGGER bill_payments_invoice_choice_insert
BEFORE INSERT ON bill_payments
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a payer''s invoice customer is incomplete')
  WHERE NOT (
    (new.recipient_tax_id IS NULL AND new.recipient_legal_name IS NULL
      AND new.recipient_address IS NULL AND new.recipient_country_code IS NULL
      AND new.recipient_identifier_type IS NULL AND new.recipient_identifier_country_code IS NULL)
    OR (new.recipient_tax_id IS NOT NULL AND new.recipient_legal_name IS NOT NULL
      AND new.recipient_address IS NOT NULL AND new.recipient_country_code IS NOT NULL
      AND length(trim(new.recipient_tax_id, char(9, 10, 11, 12, 13, 32))) > 0
      AND ((new.recipient_identifier_type IS NULL AND new.recipient_identifier_country_code IS NULL)
        OR (new.recipient_identifier_type IS NOT NULL
          AND new.recipient_identifier_country_code IS NOT NULL
          AND new.recipient_identifier_type IN ('vat-number', 'passport', 'residence-country-id', 'residence-certificate', 'other-document')
          AND new.recipient_identifier_country_code GLOB '[A-Z][A-Z]')))
  );
  SELECT raise(abort, 'a payer''s invoice choice needs their own receipt')
  WHERE new.own_receipt = 0
    AND (new.recipient_tax_id IS NOT NULL OR new.invoice_delivery IS NOT NULL
      OR new.invoice_type IS NOT NULL);
  SELECT raise(abort, 'a payer''s delivery with no customer is only their plain receipt')
  WHERE new.recipient_tax_id IS NULL AND new.invoice_delivery IS NOT NULL
    AND (json_extract(new.invoice_delivery, '$.medium') IS NOT 'receipt'
      OR json_type(new.invoice_delivery, '$.printerId') IS NOT NULL);
  SELECT raise(abort, 'a payer''s own receipt needs the invoice type its customer gives')
  WHERE new.own_receipt = 1
    AND NOT ((new.invoice_type IS 'F1' AND new.recipient_tax_id IS NOT NULL)
      OR (new.invoice_type IS 'F2' AND new.recipient_tax_id IS NULL));
END;
--> statement-breakpoint
CREATE TRIGGER bill_payments_no_delete
BEFORE DELETE ON bill_payments
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a bill payment is never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER waiter_floats_guard_update
BEFORE UPDATE ON waiter_floats
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'waiter float cannot make that change')
  WHERE old.settled_at IS NOT NULL
    OR new.id IS NOT old.id
    OR new.person_id IS NOT old.person_id
    OR new.opened_at IS NOT old.opened_at
    OR (old.first_count IS NOT NULL AND new.first_count IS NOT old.first_count)
    OR (old.recount IS NOT NULL AND new.recount IS NOT old.recount);
END;
--> statement-breakpoint
CREATE TRIGGER waiter_floats_no_delete
BEFORE DELETE ON waiter_floats
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a waiter float is never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER sale_settlements_check_coverage
BEFORE INSERT ON sale_settlements
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'tenders do not cover the sale')
  WHERE exists (SELECT 1 FROM sales WHERE id = new.sale_id)
    AND (SELECT coalesce(sum(amount), 0) FROM tenders WHERE sale_id = new.sale_id)
        <> (SELECT total FROM sales WHERE id = new.sale_id)
           + (SELECT coalesce(sum(total), 0) FROM sales
              WHERE ((corrects_sale_id = new.sale_id AND replaces_original = 0)
                 OR corrects_sale_id IN (SELECT id FROM sales
                   WHERE corrects_sale_id = new.sale_id AND replaces_original = 1)
                 OR (corrects_sale_id IN (SELECT invoice_sale_id FROM sale_reissues
                       WHERE original_sale_id = new.sale_id)
                     AND replaces_original = 0)
                 OR corrects_sale_id IN (SELECT r.id FROM sale_reissues ri
                   JOIN sales r ON r.corrects_sale_id = ri.invoice_sale_id AND r.replaces_original = 1
                   WHERE ri.original_sale_id = new.sale_id))
                AND NOT exists (SELECT 1 FROM sale_reissues WHERE credit_sale_id = sales.id))
           + (SELECT coalesce(sum(tip_amount), 0) FROM tenders WHERE sale_id = new.sale_id);
END;
--> statement-breakpoint
CREATE TRIGGER sales_returned_issue
BEFORE INSERT ON sales
WHEN (new.credits_sale_id IS NOT NULL OR new.replaces_original = 1 OR new.repeats_sale_id IS NOT NULL)
  AND NOT EXISTS (
    SELECT 1 FROM handover_activations a WHERE a.source_node_id = new.node_id
      AND NOT EXISTS (SELECT 1 FROM handover_activations b
                      WHERE b.destination_node_id = new.node_id AND b.rowid > a.rowid))
BEGIN
  SELECT raise(abort, 'only a taken-over box can return another issue')
  WHERE EXISTS (SELECT 1 FROM sales WHERE credits_sale_id = new.credits_sale_id AND node_id <> new.node_id)
     OR EXISTS (SELECT 1 FROM sales WHERE repeats_sale_id = new.repeats_sale_id AND node_id <> new.node_id)
     OR (new.replaces_original = 1 AND EXISTS (
       SELECT 1 FROM sales WHERE corrects_sale_id = new.corrects_sale_id AND replaces_original = 1
         AND node_id <> new.node_id));
END;
--> statement-breakpoint
-- The original is the sale first invoiced again, never a corrective: every later move names it too, and so does
-- the move of a replacement. A full invoice's credit names the customer on the newest version of the
-- document it corrects, its own box's first; one issued by a box now taken over, on any version, since
-- another box's rename may be one it never saw.
CREATE TRIGGER sale_reissues_check_pair
BEFORE INSERT ON sale_reissues
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a reissue names an original, its credit and a full invoice')
  WHERE new.invoice_sale_id = new.original_sale_id
    OR exists (SELECT 1 FROM sale_reissues WHERE original_sale_id = new.invoice_sale_id)
    OR NOT exists (
      SELECT 1 FROM sales WHERE id = new.invoice_sale_id AND counterparty_tax_id IS NOT NULL
        AND corrects_sale_id IS NULL AND credits_sale_id IS NULL)
    OR NOT (
      (exists (
          SELECT 1 FROM sales WHERE id = new.credit_sale_id AND credits_sale_id = new.original_sale_id)
        AND exists (
          SELECT 1 FROM sales WHERE id = new.original_sale_id AND corrects_sale_id IS NULL
            AND counterparty_tax_id IS NULL AND credits_sale_id IS NULL))
      OR exists (
        SELECT 1 FROM sales c JOIN sales named ON named.id = c.corrects_sale_id
        JOIN sales o ON o.id = iif(named.replaces_original = 1, named.corrects_sale_id, named.id)
        JOIN sales latest ON latest.id = (
          SELECT version.id FROM sales version
          WHERE version.id = named.id
            OR (version.corrects_sale_id = named.id AND version.restates_sale_id IS NOT NULL)
          ORDER BY (version.counterparty_tax_id, version.counterparty_identifier_type,
              version.counterparty_identifier_country_code) IS (c.counterparty_tax_id,
              c.counterparty_identifier_type, c.counterparty_identifier_country_code)
            AND EXISTS (SELECT 1 FROM handover_activations a WHERE a.source_node_id = c.node_id
              AND NOT EXISTS (SELECT 1 FROM handover_activations b
                              WHERE b.destination_node_id = c.node_id AND b.rowid > a.rowid)) DESC,
            version.node_id <> c.node_id,
            (SELECT max(taken.rowid) FROM handover_activations taken
              WHERE taken.source_node_id = version.node_id) DESC NULLS FIRST,
            version.rowid DESC LIMIT 1)
        WHERE c.id = new.credit_sale_id AND o.corrects_sale_id IS NULL
          AND o.credits_sale_id IS NULL AND o.counterparty_tax_id IS NOT NULL
          AND coalesce((SELECT original_sale_id FROM sale_reissues WHERE invoice_sale_id = o.id), o.id)
            = new.original_sale_id
          AND c.correction_reason = 'other' AND c.replaces_original = 0
          AND c.restates_sale_id IS NULL AND c.total < 0
          AND (SELECT total FROM sales WHERE id = new.invoice_sale_id) = -c.total
          AND c.counterparty_tax_id = latest.counterparty_tax_id
          AND c.counterparty_identifier_type IS latest.counterparty_identifier_type
          AND c.counterparty_identifier_country_code IS latest.counterparty_identifier_country_code));
  SELECT raise(abort, 'only a taken-over box can return another reissue')
  WHERE EXISTS (
    SELECT 1 FROM sales c JOIN sales i ON i.id = new.invoice_sale_id
    LEFT JOIN sales cr ON cr.id = c.corrects_sale_id AND cr.replaces_original = 1
    JOIN sale_reissues link ON link.original_sale_id = new.original_sale_id
      AND link.credit_sale_id <> c.id
    JOIN sales prior ON prior.id = link.credit_sale_id
    LEFT JOIN sales pr ON pr.id = prior.corrects_sale_id AND pr.replaces_original = 1
    WHERE c.id = new.credit_sale_id
      AND coalesce(prior.credits_sale_id, pr.corrects_sale_id, prior.corrects_sale_id)
        = coalesce(c.credits_sale_id, cr.corrects_sale_id, c.corrects_sale_id)
      AND (prior.node_id = c.node_id OR i.node_id <> c.node_id OR NOT EXISTS (
        SELECT 1 FROM handover_activations a WHERE a.source_node_id = c.node_id
          AND NOT EXISTS (SELECT 1 FROM handover_activations b
                          WHERE b.destination_node_id = c.node_id AND b.rowid > a.rowid))));
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_require_open_parent_delete
BEFORE DELETE ON working_order_lines
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'lines may only be written while the order is open')
  WHERE NOT exists (
    SELECT 1 FROM working_orders WHERE id = old.working_order_id AND status = 'open'
  );
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_require_open_parent_insert
BEFORE INSERT ON working_order_lines
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'lines may only be written while the order is open')
  WHERE NOT exists (
    SELECT 1 FROM working_orders WHERE id = new.working_order_id AND status = 'open'
  );
END;
--> statement-breakpoint
CREATE TRIGGER working_orders_invoice_type_insert
BEFORE INSERT ON working_orders
FOR EACH ROW
WHEN new.invoice_type NOT IN ('F1', 'F2')
BEGIN
  SELECT raise(abort, 'invoice type must be F1 or F2');
END;
--> statement-breakpoint
CREATE TRIGGER working_orders_invoice_type_update
BEFORE UPDATE OF invoice_type ON working_orders
FOR EACH ROW
WHEN old.status = 'open' AND new.invoice_type NOT IN ('F1', 'F2')
BEGIN
  SELECT raise(abort, 'invoice type must be F1 or F2');
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_check_locales_insert
BEFORE INSERT ON working_order_lines
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'descriptions must carry exactly the venue locales')
  WHERE NOT exists (
      SELECT 1 FROM settings WHERE module = 'venue'
    )
    OR exists (
      SELECT 1 FROM json_each(new.descriptions) supplied
       WHERE supplied."key" NOT IN (
         SELECT configured.value FROM json_each((SELECT doc FROM settings WHERE module = 'venue'), '$.invoiceLocales') configured
       )
    )
    OR exists (
      SELECT 1 FROM json_each((SELECT doc FROM settings WHERE module = 'venue'), '$.invoiceLocales') configured WHERE configured.value NOT IN (SELECT supplied."key" FROM json_each(new.descriptions) supplied)
    );
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_check_locales_update
BEFORE UPDATE OF descriptions, working_order_id ON working_order_lines
FOR EACH ROW
WHEN new.descriptions IS NOT old.descriptions OR new.working_order_id IS NOT old.working_order_id
BEGIN
  SELECT raise(abort, 'descriptions must carry exactly the venue locales')
  WHERE NOT exists (
      SELECT 1 FROM settings WHERE module = 'venue'
    )
    OR exists (
      SELECT 1 FROM json_each(new.descriptions) supplied
       WHERE supplied."key" NOT IN (
         SELECT configured.value FROM json_each((SELECT doc FROM settings WHERE module = 'venue'), '$.invoiceLocales') configured
       )
    )
    OR exists (
      SELECT 1 FROM json_each((SELECT doc FROM settings WHERE module = 'venue'), '$.invoiceLocales') configured WHERE configured.value NOT IN (SELECT supplied."key" FROM json_each(new.descriptions) supplied)
    );
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_check_variant_locales_insert
BEFORE INSERT ON working_order_lines
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'variant_descriptions must carry exactly the venue locales')
  WHERE new.variant_descriptions IS NOT NULL
    AND (
      NOT exists (
        SELECT 1 FROM settings WHERE module = 'venue'
      )
      OR exists (
        SELECT 1 FROM json_each(new.variant_descriptions) supplied
         WHERE supplied."key" NOT IN (
           SELECT configured.value FROM json_each((SELECT doc FROM settings WHERE module = 'venue'), '$.invoiceLocales') configured
         )
      )
      OR exists (
        SELECT 1 FROM json_each((SELECT doc FROM settings WHERE module = 'venue'), '$.invoiceLocales') configured WHERE configured.value NOT IN (
             SELECT supplied."key" FROM json_each(new.variant_descriptions) supplied
           )
      )
    );
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_check_variant_locales_update
BEFORE UPDATE OF variant_descriptions, working_order_id ON working_order_lines
FOR EACH ROW
WHEN new.variant_descriptions IS NOT old.variant_descriptions OR new.working_order_id IS NOT old.working_order_id
BEGIN
  SELECT raise(abort, 'variant_descriptions must carry exactly the venue locales')
  WHERE new.variant_descriptions IS NOT NULL
    AND (
      NOT exists (
        SELECT 1 FROM settings WHERE module = 'venue'
      )
      OR exists (
        SELECT 1 FROM json_each(new.variant_descriptions) supplied
         WHERE supplied."key" NOT IN (
           SELECT configured.value FROM json_each((SELECT doc FROM settings WHERE module = 'venue'), '$.invoiceLocales') configured
         )
      )
      OR exists (
        SELECT 1 FROM json_each((SELECT doc FROM settings WHERE module = 'venue'), '$.invoiceLocales') configured WHERE configured.value NOT IN (
             SELECT supplied."key" FROM json_each(new.variant_descriptions) supplied
           )
      )
    );
END;
--> statement-breakpoint
CREATE TRIGGER device_profile_form_factor_locked
BEFORE UPDATE ON device_profiles
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'cannot change form factor of a profile in use by an active device')
  WHERE new.form_factor <> old.form_factor
    AND exists (
      SELECT 1 FROM devices d WHERE d.device_profile_id = new.id AND d.active <> 0
    );
END;
--> statement-breakpoint
CREATE TRIGGER devices_receipt_printer_kind_insert
BEFORE INSERT ON devices
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a receipt, slip or drawer printer must be a receipt printer')
  WHERE EXISTS (
    SELECT 1 FROM printers
    WHERE id IN (new.receipt_printer_id, new.payment_slip_printer_id, new.cash_drawer_printer_id)
      AND kind <> 'receipt'
  );
END;
--> statement-breakpoint
CREATE TRIGGER devices_receipt_printer_kind_update
BEFORE UPDATE OF receipt_printer_id, payment_slip_printer_id, cash_drawer_printer_id ON devices
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a receipt, slip or drawer printer must be a receipt printer')
  WHERE EXISTS (
    SELECT 1 FROM printers
    WHERE id IN (new.receipt_printer_id, new.payment_slip_printer_id, new.cash_drawer_printer_id)
      AND kind <> 'receipt'
  );
END;
--> statement-breakpoint
CREATE TRIGGER refunds_review_insert BEFORE INSERT ON refunds
WHEN new.reviewed_by IS NOT NULL
BEGIN
  SELECT raise(abort, 'only a counted refund can be reviewed');
END;
--> statement-breakpoint
CREATE TRIGGER refunds_guard_update
BEFORE UPDATE ON refunds
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'refund cannot make that change')
  WHERE NOT (
    new.id IS old.id
    AND new.bill_payment_id IS old.bill_payment_id
    AND new.sale_id IS old.sale_id
    AND new.tender_id IS old.tender_id
    AND new.submission_id IS old.submission_id
    AND new.fingerprint IS old.fingerprint
    AND new.late_refund_of IS old.late_refund_of
    AND ((new.applied_amount IS old.applied_amount AND new.tip_amount IS old.tip_amount
          AND new.kept_tip_amount IS old.kept_tip_amount)
      OR (old.state <> 'completed' AND new.state = 'completed'
          AND new.applied_amount + new.tip_amount = old.applied_amount + old.tip_amount
          AND new.tip_amount < old.tip_amount
          AND new.kept_tip_amount <= old.kept_tip_amount
          AND new.tip_amount - new.kept_tip_amount <= old.tip_amount - old.kept_tip_amount))
    AND new.receipt_by IS old.receipt_by
    AND new.receipt_to IS old.receipt_to
    AND new.reason IS old.reason
    AND new.note IS old.note
    AND new.authorized_by IS old.authorized_by
    AND new.requested_by IS old.requested_by
    AND new.source IS old.source
    AND new.device_id IS old.device_id
    AND new.node_id IS old.node_id
    AND new.method IS old.method
    AND new.manual IS old.manual
    AND new.provider IS old.provider
    AND new.provider_payment_ref IS old.provider_payment_ref
    AND new.created_at IS old.created_at
    AND ((new.reviewed_by IS old.reviewed_by AND new.reviewed_at IS old.reviewed_at
          AND new.review_note IS old.review_note)
      OR (old.reviewed_by IS NULL AND new.reviewed_by IS NOT NULL AND old.counted = 1
          AND old.state = 'failed' AND coalesce(old.provider_status,'pending') = 'pending'
          AND new.provider_status IS old.provider_status AND new.provider_refund_ref IS old.provider_refund_ref
          AND new.last_lookup_at IS old.last_lookup_at AND new.last_lookup_answer IS old.last_lookup_answer
          AND (new.state = 'failed' OR new.completed_at IS new.reviewed_at)))
    AND (new.drawer_opened_at IS old.drawer_opened_at
      OR (old.drawer_opened_at IS NULL AND new.drawer_opened_at IS NOT NULL
        AND old.state = 'completed' AND old.method = 'cash'))
    AND (
      (new.state IS old.state
        AND new.sent_at IS old.sent_at
        AND new.send_count IS old.send_count
        AND new.refs_before_send IS old.refs_before_send
        AND ((new.provider_refund_ref IS old.provider_refund_ref AND new.provider_status IS old.provider_status)
          OR (old.reviewed_by IS NOT NULL AND old.state = 'completed'
            AND coalesce(old.provider_status,'pending') = 'pending' AND new.provider_status IS 'completed'
            AND (old.provider_refund_ref IS NULL OR new.provider_refund_ref IS old.provider_refund_ref)
            AND coalesce(length(trim(new.provider_refund_ref)),0) > 0))
        AND new.counted IS old.counted
        AND new.last_lookup_answer IS old.last_lookup_answer
        AND new.last_lookup_at IS old.last_lookup_at
        AND (new.next_retry_at IS old.next_retry_at OR (old.reviewed_by IS NOT NULL
          AND old.state = 'completed' AND coalesce(old.provider_status,'pending') = 'pending'))
        AND new.attested_by IS old.attested_by
        AND new.attestation_note IS old.attestation_note
        AND new.completed_at IS old.completed_at
        AND new.failed_at IS old.failed_at)
      OR (old.state = 'failed' AND old.attested_by IS NOT NULL AND old.sent_at IS NOT NULL
        AND old.method = 'card' AND old.manual = 0
        AND (old.provider_status IS NULL OR old.provider_status = 'pending')
        AND new.attested_by IS old.attested_by AND new.attestation_note IS old.attestation_note
        AND new.counted IS old.counted AND new.failed_at IS old.failed_at
        AND new.sent_at IS old.sent_at AND new.send_count IS old.send_count
        AND new.refs_before_send IS old.refs_before_send
        AND (old.provider_refund_ref IS NULL OR new.provider_refund_ref IS old.provider_refund_ref)
        AND ((old.reviewed_by IS NULL AND new.reviewed_by IS NOT NULL AND new.state = 'completed')
          OR (new.state = 'failed' AND new.provider_status IS old.provider_status
             AND new.provider_refund_ref IS old.provider_refund_ref)
          OR (((new.provider_status IS new.state AND new.state IN ('failed', 'completed'))
               OR (new.state = 'failed' AND new.provider_status IS 'pending'))
             AND coalesce(length(trim(new.provider_refund_ref)), 0) > 0)))
      OR (old.state = 'pending'
        AND (old.sent_at IS NULL OR new.sent_at IS old.sent_at)
        AND (old.sent_at IS NULL OR new.refs_before_send IS old.refs_before_send)
        AND new.send_count IN (old.send_count, old.send_count + 1)
        AND (old.provider_refund_ref IS NULL OR new.provider_refund_ref IS old.provider_refund_ref))
    )
  );
END;
--> statement-breakpoint
CREATE TRIGGER refunds_no_delete
BEFORE DELETE ON refunds
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a refund is never deleted');
END;
--> statement-breakpoint
-- A box that handed over returns invoices without their correction requests.
CREATE TRIGGER sales_customer_correction_insert
BEFORE INSERT ON sales
WHEN new.source = 'customer' AND new.corrects_sale_id IS NOT NULL
  AND NOT EXISTS (
    SELECT 1 FROM handover_activations a WHERE a.source_node_id = new.node_id
      AND NOT EXISTS (SELECT 1 FROM handover_activations b
                      WHERE b.destination_node_id = new.node_id AND b.rowid > a.rowid))
BEGIN
  SELECT raise(abort, 'customer correction requires a matching cancelled collection and refund')
  WHERE NOT EXISTS (
    SELECT 1 FROM sales s
    JOIN collection_schedule c ON c.order_id = s.working_order_id
    JOIN invoice_corrections i ON i.original_sale_id = s.id
    JOIN invoice_correction_refunds l ON l.invoice_correction_id = i.id
    JOIN refunds r ON r.id = l.tender_refund_id
    JOIN tenders t ON t.id = r.tender_id AND t.sale_id = s.id
    JOIN bill_payments b ON b.id = t.bill_payment_id AND b.working_order_id = c.order_id
    WHERE new.authorized_by IS NULL AND s.id = new.corrects_sale_id AND s.source = 'customer'
      AND s.corrects_sale_id IS NULL AND s.counterparty_tax_id IS NULL
      AND new.correction_reason = 'article_80'
      AND new.fiscal_state = 'recorded'
      AND EXISTS (SELECT 1 FROM invoice_series WHERE id = new.series_id AND node_id = new.node_id AND purpose = 'corrective')
      AND NOT EXISTS (SELECT 1 FROM sale_voids WHERE sale_id = s.id)
      -- With every earlier correction, the receipt ends at zero in total and at each rate.
      AND new.total + (SELECT sum(total) FROM sales WHERE id = s.id OR corrects_sale_id = s.id) = 0
      AND NOT EXISTS (
        SELECT 1 FROM (
          SELECT vat_breakdown AS vat FROM sales WHERE id = s.id OR corrects_sale_id = s.id
          UNION ALL SELECT new.vat_breakdown) v, json_each(v.vat) x
        GROUP BY x.value ->> 'rate'
        HAVING sum(round((x.value ->> 'base') * 100)) <> 0 OR sum(round((x.value ->> 'tax') * 100)) <> 0)
      AND (SELECT count(*) = count(DISTINCT x.value ->> 'rate')
             AND count(*) = count(x.value ->> 'base') AND count(*) = count(x.value ->> 'tax')
           FROM json_each(new.vat_breakdown) x)
      AND c.cancelled_at IS NOT NULL AND c.released_at IS NULL
      AND i.source = 'customer' AND i.state = 'open' AND i.gross = -new.total
      AND r.sale_id = s.id AND r.source = 'customer' AND r.state = 'completed'
      AND r.created_at = c.cancelled_at AND r.applied_amount = -new.total
      AND t.method = 'card' AND t.amount = s.total AND t.tip_amount = 0
      AND b.source = 'customer' AND b.method = 'card' AND b.state = 'received'
      AND NOT EXISTS (SELECT 1 FROM invoice_correction_refunds
                      WHERE invoice_correction_id = i.id AND tender_refund_id <> r.id)
      AND NOT EXISTS (SELECT 1 FROM tenders WHERE sale_id = s.id AND id <> t.id)
      AND NOT EXISTS (SELECT 1 FROM refunds WHERE sale_id = s.id AND state = 'pending')
      AND (SELECT sum(applied_amount) FROM refunds WHERE sale_id = s.id AND state = 'completed') = s.total
      AND NOT EXISTS (SELECT 1 FROM sales WHERE credits_sale_id = s.id
                      OR (corrects_sale_id = s.id AND replaces_original = 1))
  );
END;
--> statement-breakpoint
CREATE TRIGGER invoice_correction_refunds_require_sale_refund
BEFORE INSERT ON invoice_correction_refunds
FOR EACH ROW
WHEN EXISTS (SELECT 1 FROM refunds WHERE id = NEW.tender_refund_id AND bill_payment_id IS NOT NULL)
BEGIN
  SELECT raise(abort, 'an invoice correction refund must name a sale refund')
  WHERE NOT EXISTS (
    SELECT 1 FROM refunds r
    JOIN bill_payments p ON p.id = r.bill_payment_id
    JOIN invoice_corrections c ON c.id = NEW.invoice_correction_id
    JOIN sales s ON s.id = c.original_sale_id AND s.working_order_id = p.working_order_id
    JOIN working_orders w ON w.id = p.working_order_id AND w.status = 'settled'
    WHERE r.id = NEW.tender_refund_id AND r.state = 'pending' AND r.tip_amount = 0 AND r.source = 'device'
      AND c.state = 'open' AND c.source = 'device'
      AND p.state = 'received' AND p.held = 0 AND p.method IN ('cash', 'card')
      AND NOT EXISTS (SELECT 1 FROM bill_reopenings b WHERE b.working_order_id = w.id AND b.closed_at IS NULL)
      AND NOT EXISTS (SELECT 1 FROM tenders t WHERE t.bill_payment_id = p.id)
      AND NOT EXISTS (SELECT 1 FROM bill_advances a WHERE a.bill_payment_id = p.id));
END;
--> statement-breakpoint
CREATE TRIGGER invoice_corrections_guard_update
BEFORE UPDATE ON invoice_corrections
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'invoice correction cannot make that change')
  WHERE NOT (
    new.id IS old.id
    AND new.original_sale_id IS old.original_sale_id
    AND new.submission_id IS old.submission_id
    AND new.fingerprint IS old.fingerprint
    AND new.gross IS old.gross
    AND new.line_ids IS old.line_ids
    AND new.allocation IS old.allocation
    AND new.reason IS old.reason
    AND new.requested_by IS old.requested_by
    AND new.authorized_by IS old.authorized_by
    AND new.via_override IS old.via_override
    AND new.source IS old.source
    AND new.device_id IS old.device_id
    AND new.node_id IS old.node_id
    AND new.created_at IS old.created_at
    AND new.delivery IS old.delivery
    AND new.customer IS old.customer
    AND old.state = 'open'
    AND new.state IN ('filed', 'discarded', 'closed')
  );
END;
--> statement-breakpoint
CREATE TRIGGER invoice_corrections_no_delete
BEFORE DELETE ON invoice_corrections
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'an invoice correction is never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_require_open_parent_update
BEFORE UPDATE ON working_order_lines
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'lines may only be written while the order is open')
  WHERE NOT (
    (
      exists (SELECT 1 FROM working_orders WHERE id = new.working_order_id AND status = 'open')
      AND exists (SELECT 1 FROM working_orders WHERE id = old.working_order_id AND status = 'open')
    )
    OR (
      exists (SELECT 1 FROM working_orders WHERE id = old.working_order_id)
      AND NOT (new.served_quantity IS old.served_quantity AND new.served_at IS old.served_at)
      AND new.id IS old.id
      AND new.working_order_id IS old.working_order_id
      AND new.line_no IS old.line_no
      AND new.name IS old.name
      AND new.product_id IS old.product_id
      AND new.set_menu_role IS old.set_menu_role
      AND new.set_menu_id IS old.set_menu_id
      AND new.set_menu_version_id IS old.set_menu_version_id
      AND new.set_menu_line_id IS old.set_menu_line_id
      AND new.set_menu_place IS old.set_menu_place
      AND new.variant_name IS old.variant_name
      AND new.variant_descriptions IS old.variant_descriptions
      AND new.variant_kitchen_name IS old.variant_kitchen_name
      AND new.kitchen_name IS old.kitchen_name
      AND new.descriptions IS old.descriptions
      AND new.option_snapshots IS old.option_snapshots
      AND new.unit_name IS old.unit_name
      AND new.unit_precision IS old.unit_precision
      AND new.count_as_portions IS old.count_as_portions
      AND new.quantity IS old.quantity
      AND new.price_quantity IS old.price_quantity
      AND new.unit_price_gross IS old.unit_price_gross
      AND new.line_total IS old.line_total
      AND new.category IS old.category
      AND new.course_id IS old.course_id
      AND new.make_at_station_id IS old.make_at_station_id
      AND new.parent_line_id IS old.parent_line_id
      AND new.split_from IS old.split_from
      AND new.note IS old.note
      AND new.sent_at IS old.sent_at
      AND new.extra_list_id IS old.extra_list_id
      AND new.classification IS old.classification
      AND new.group_id IS old.group_id
      AND new.credited_to IS old.credited_to
      AND new.phone_id IS old.phone_id
      AND new.cohort_id IS old.cohort_id
      AND new.cohort_ordinal IS old.cohort_ordinal
      AND new.whole_portion IS old.whole_portion
      AND new.list_unit_price_gross IS old.list_unit_price_gross
      AND new.a_la_carte_unit_price IS old.a_la_carte_unit_price
      AND new.counts_as_course_id IS old.counts_as_course_id
      AND new.menu_item_id IS old.menu_item_id
      AND new.menu_id IS old.menu_id
      AND new.menu_name IS old.menu_name
      AND new.menu_version_id IS old.menu_version_id
      AND new.offer_department_id IS old.offer_department_id
      AND new.department_name IS old.department_name
      AND new.unit_id IS old.unit_id
      AND new.sold_in_each IS old.sold_in_each
      AND new.hardware_unit IS old.hardware_unit
      AND new.late_period_name IS old.late_period_name
      AND new.late_period_id IS old.late_period_id
      AND new.late_station_id IS old.late_station_id
      AND new.late_confirmed_by IS old.late_confirmed_by
      AND new.sent_nutrition IS old.sent_nutrition
      AND new.offer_unit_name IS old.offer_unit_name
      AND new.offer_unit_precision IS old.offer_unit_precision
      AND new.offer_category_name IS old.offer_category_name
    )
    OR (
      exists (
        SELECT 1 FROM working_orders
        WHERE id = old.working_order_id
          AND (
            status = 'placed'
            OR (status = 'settled' AND (
              new.group_id IS NOT old.group_id
              OR new.sent_nutrition IS NOT old.sent_nutrition
              OR new.late_period_name IS NOT old.late_period_name
            ))
          )
      )
      AND new.id IS old.id
      AND new.working_order_id IS old.working_order_id
      AND new.line_no IS old.line_no
      AND new.name IS old.name
      AND new.product_id IS old.product_id
      AND new.set_menu_role IS old.set_menu_role
      AND new.set_menu_id IS old.set_menu_id
      AND new.set_menu_version_id IS old.set_menu_version_id
      AND new.set_menu_line_id IS old.set_menu_line_id
      AND new.set_menu_place IS old.set_menu_place
      AND new.variant_name IS old.variant_name
      AND new.variant_descriptions IS old.variant_descriptions
      AND new.variant_kitchen_name IS old.variant_kitchen_name
      AND new.kitchen_name IS old.kitchen_name
      AND new.descriptions IS old.descriptions
      AND new.option_snapshots IS old.option_snapshots
      AND new.unit_name IS old.unit_name
      AND new.unit_precision IS old.unit_precision
      AND new.count_as_portions IS old.count_as_portions
      AND new.quantity IS old.quantity
      AND new.price_quantity IS old.price_quantity
      AND new.unit_price_gross IS old.unit_price_gross
      AND new.line_total IS old.line_total
      AND new.category IS old.category
      AND new.served_at IS old.served_at
      AND new.last_served_at IS old.last_served_at
      AND new.course_id IS old.course_id
      AND new.make_at_station_id IS old.make_at_station_id
      AND new.parent_line_id IS old.parent_line_id
      AND new.split_from IS old.split_from
      AND new.note IS old.note
      AND new.sent_at IS old.sent_at
      AND new.extra_list_id IS old.extra_list_id
      AND new.classification IS old.classification
      AND new.credited_to IS old.credited_to
      AND new.phone_id IS old.phone_id
      AND new.cohort_id IS old.cohort_id
      AND new.cohort_ordinal IS old.cohort_ordinal
      AND new.whole_portion IS old.whole_portion
      AND new.served_quantity IS old.served_quantity
      AND new.list_unit_price_gross IS old.list_unit_price_gross
      AND new.a_la_carte_unit_price IS old.a_la_carte_unit_price
      AND new.counts_as_course_id IS old.counts_as_course_id
      AND new.menu_item_id IS old.menu_item_id
      AND new.menu_id IS old.menu_id
      AND new.menu_name IS old.menu_name
      AND new.menu_version_id IS old.menu_version_id
      AND new.offer_department_id IS old.offer_department_id
      AND new.department_name IS old.department_name
      AND new.unit_id IS old.unit_id
      AND new.sold_in_each IS old.sold_in_each
      AND new.hardware_unit IS old.hardware_unit
      -- A late release records its decision before taking the sent stamp.
      AND (
        (
          new.late_period_name IS old.late_period_name
          AND new.late_period_id IS old.late_period_id
          AND new.late_station_id IS old.late_station_id
          AND new.late_confirmed_by IS old.late_confirmed_by
        )
        OR (
          new.group_id IS old.group_id
          AND old.menu_item_id IS NOT NULL
          AND old.sent_at IS NULL
          AND old.late_period_name IS NULL
          AND old.late_period_id IS NULL
          AND old.late_station_id IS NULL
          AND old.late_confirmed_by IS NULL
          AND new.late_period_name IS NOT NULL
        )
      )
      -- A stamped line can acquire one declaration, which the send records after the stamp.
      AND (
        new.sent_nutrition IS old.sent_nutrition
        OR (
          new.group_id IS old.group_id
          AND old.menu_item_id IS NOT NULL
          AND old.sent_at IS NOT NULL
          AND old.sent_nutrition IS NULL
          AND new.sent_nutrition IS NOT NULL
        )
      )
      AND new.offer_unit_name IS old.offer_unit_name
      AND new.offer_unit_precision IS old.offer_unit_precision
      AND new.offer_category_name IS old.offer_category_name
    )
    OR (
      exists (
        SELECT 1 FROM working_orders
        WHERE id = old.working_order_id AND status IN ('placed', 'settled')
      )
      AND old.sent_at IS NULL
      AND new.sent_at IS NOT NULL
      AND new.id IS old.id
      AND new.working_order_id IS old.working_order_id
      AND new.line_no IS old.line_no
      AND new.name IS old.name
      AND new.product_id IS old.product_id
      AND new.set_menu_role IS old.set_menu_role
      AND new.set_menu_id IS old.set_menu_id
      AND new.set_menu_version_id IS old.set_menu_version_id
      AND new.set_menu_line_id IS old.set_menu_line_id
      AND new.set_menu_place IS old.set_menu_place
      AND new.variant_name IS old.variant_name
      AND new.variant_descriptions IS old.variant_descriptions
      AND new.variant_kitchen_name IS old.variant_kitchen_name
      AND new.kitchen_name IS old.kitchen_name
      AND new.descriptions IS old.descriptions
      AND new.option_snapshots IS old.option_snapshots
      AND new.unit_name IS old.unit_name
      AND new.unit_precision IS old.unit_precision
      AND new.count_as_portions IS old.count_as_portions
      AND new.quantity IS old.quantity
      AND new.price_quantity IS old.price_quantity
      AND new.unit_price_gross IS old.unit_price_gross
      AND new.line_total IS old.line_total
      AND new.category IS old.category
      AND new.served_at IS old.served_at
      AND new.last_served_at IS old.last_served_at
      AND new.served_quantity IS old.served_quantity
      AND new.course_id IS old.course_id
      AND new.make_at_station_id IS old.make_at_station_id
      AND new.parent_line_id IS old.parent_line_id
      AND new.split_from IS old.split_from
      AND new.note IS old.note
      AND new.extra_list_id IS old.extra_list_id
      AND new.classification IS old.classification
      AND new.group_id IS old.group_id
      AND new.credited_to IS old.credited_to
      AND new.phone_id IS old.phone_id
      AND new.cohort_id IS old.cohort_id
      AND new.cohort_ordinal IS old.cohort_ordinal
      AND new.whole_portion IS old.whole_portion
      AND new.list_unit_price_gross IS old.list_unit_price_gross
      AND new.a_la_carte_unit_price IS old.a_la_carte_unit_price
      AND new.counts_as_course_id IS old.counts_as_course_id
      AND new.menu_item_id IS old.menu_item_id
      AND new.menu_id IS old.menu_id
      AND new.menu_name IS old.menu_name
      AND new.menu_version_id IS old.menu_version_id
      AND new.offer_department_id IS old.offer_department_id
      AND new.department_name IS old.department_name
      AND new.unit_id IS old.unit_id
      AND new.sold_in_each IS old.sold_in_each
      AND new.hardware_unit IS old.hardware_unit
      AND new.late_period_name IS old.late_period_name
      AND new.late_period_id IS old.late_period_id
      AND new.late_station_id IS old.late_station_id
      AND new.late_confirmed_by IS old.late_confirmed_by
      AND new.sent_nutrition IS old.sent_nutrition
      AND new.offer_unit_name IS old.offer_unit_name
      AND new.offer_unit_precision IS old.offer_unit_precision
      AND new.offer_category_name IS old.offer_category_name
    )
  );
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_cohort_fixed
BEFORE UPDATE OF cohort_id, cohort_ordinal, whole_portion ON working_order_lines
FOR EACH ROW
WHEN old.cohort_id IS NOT NULL AND (
  new.cohort_id IS NOT old.cohort_id
  OR new.cohort_ordinal IS NOT old.cohort_ordinal
  OR new.whole_portion IS NOT old.whole_portion
)
BEGIN
  SELECT raise(ABORT, 'a dish''s cohort is fixed once set');
END;
--> statement-breakpoint
CREATE TRIGGER working_orders_recipient_identity_insert
BEFORE INSERT ON working_orders
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'recipient identity is incomplete')
  WHERE NOT (
    (new.recipient_identifier_type IS NULL AND new.recipient_identifier_country_code IS NULL)
    OR (new.recipient_identifier_type IS NOT NULL AND new.recipient_identifier_country_code IS NOT NULL
      AND new.recipient_identifier_type IN ('vat-number', 'passport', 'residence-country-id', 'residence-certificate', 'other-document')
      AND new.recipient_identifier_country_code GLOB '[A-Z][A-Z]'
      AND new.recipient_tax_id IS NOT NULL
      AND length(trim(new.recipient_tax_id, char(9, 10, 11, 12, 13, 32))) > 0
      AND new.invoice_type = 'F1')
  );
END;
--> statement-breakpoint
CREATE TRIGGER working_orders_recipient_identity_update
BEFORE UPDATE ON working_orders
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'recipient identity is incomplete')
  WHERE NOT (
    (new.recipient_identifier_type IS NULL AND new.recipient_identifier_country_code IS NULL)
    OR (new.recipient_identifier_type IS NOT NULL AND new.recipient_identifier_country_code IS NOT NULL
      AND new.recipient_identifier_type IN ('vat-number', 'passport', 'residence-country-id', 'residence-certificate', 'other-document')
      AND new.recipient_identifier_country_code GLOB '[A-Z][A-Z]'
      AND new.recipient_tax_id IS NOT NULL
      AND length(trim(new.recipient_tax_id, char(9, 10, 11, 12, 13, 32))) > 0
      AND new.invoice_type = 'F1')
  );
END;
--> statement-breakpoint
CREATE TRIGGER sales_recipient_identity_insert
BEFORE INSERT ON sales
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'recipient identity is incomplete')
  WHERE NOT (
    (new.counterparty_identifier_type IS NULL AND new.counterparty_identifier_country_code IS NULL)
    OR (new.counterparty_identifier_type IS NOT NULL AND new.counterparty_identifier_country_code IS NOT NULL
      AND new.counterparty_identifier_type IN ('vat-number', 'passport', 'residence-country-id', 'residence-certificate', 'other-document')
      AND new.counterparty_identifier_country_code GLOB '[A-Z][A-Z]'
      AND new.counterparty_tax_id IS NOT NULL
      AND length(trim(new.counterparty_tax_id, char(9, 10, 11, 12, 13, 32))) > 0)
  );
END;
--> statement-breakpoint
-- The restated sale must already be stored: foreign keys are checked only at the end of the
-- statement, so a row later in the same INSERT would escape the checks here and in
-- sales_corrects_an_invoice. The corrected sale is then stored too: it is the restated sale itself,
-- or the invoice that restatement corrects. A restatement correcting no sale is left to sales_restatement_ck, and one
-- naming itself to sales_restates_other_ck. A box another box took over from may have corrected the
-- same invoice after its last copy; both corrections are filed, so its own is stored as it filed it.
CREATE TRIGGER sales_restatement_names_latest
BEFORE INSERT ON sales
FOR EACH ROW
WHEN new.restates_sale_id IS NOT NULL AND new.corrects_sale_id IS NOT NULL
  AND new.restates_sale_id <> new.id
BEGIN
  SELECT raise(abort, 'a restatement names its invoice or a restatement of it')
  WHERE NOT exists (
    SELECT 1 FROM sales
    WHERE id = new.restates_sale_id
      AND (id = new.corrects_sale_id
        OR (corrects_sale_id = new.corrects_sale_id AND restates_sale_id IS NOT NULL))
  );
  SELECT raise(abort, 'an invoice corrected by differences is not restated')
  WHERE exists (
    SELECT 1 FROM sales
    WHERE corrects_sale_id = new.corrects_sale_id
      AND replaces_original = 0
      AND restates_sale_id IS NULL
      AND (node_id = new.node_id
        OR NOT exists (SELECT 1 FROM handover_activations WHERE source_node_id = new.node_id))
  );
  SELECT raise(abort, 'a version of an invoice is restated once')
  WHERE exists (
    SELECT 1 FROM sales WHERE restates_sale_id = new.restates_sale_id AND node_id <> new.node_id
  )
  AND NOT exists (SELECT 1 FROM handover_activations WHERE source_node_id = new.node_id);
END;
--> statement-breakpoint
CREATE TRIGGER sales_repeats_a_correction
BEFORE INSERT ON sales
FOR EACH ROW
WHEN new.repeats_sale_id IS NOT NULL
BEGIN
  SELECT raise(abort, 'only a correction is issued again')
  WHERE NOT exists (SELECT 1 FROM sales
    WHERE id = new.repeats_sale_id AND corrects_sale_id IS NOT NULL AND replaces_original = 0);
END;
--> statement-breakpoint
-- A corrective's missing corrected sale is left to sales_corrects_fk, a restatement's to
-- sales_restatement_names_latest. The foreign key, checked at the end of the statement, accepts a
-- corrected sale stored later in the same INSERT without looking at its kind, and a BEFORE trigger
-- cannot see that later row, so each refusal also refuses a new row that an earlier row already corrects.
-- A corrective naming itself is left to sales_corrects_other_ck.
CREATE TRIGGER sales_corrects_an_invoice
BEFORE INSERT ON sales
FOR EACH ROW
WHEN new.corrects_sale_id IS NOT NULL
BEGIN
  SELECT raise(abort, 'a corrective corrects an invoice, not a restatement')
  WHERE exists (
    SELECT 1 FROM sales
    WHERE id = new.corrects_sale_id
      AND restates_sale_id IS NOT NULL
  )
  OR (new.restates_sale_id IS NOT NULL
    AND exists (SELECT 1 FROM sales WHERE corrects_sale_id = new.id));
  SELECT raise(abort, 'a corrective corrects an invoice or its replacement, not a correction')
  WHERE exists (
    SELECT 1 FROM sales
    WHERE id = new.corrects_sale_id
      AND corrects_sale_id IS NOT NULL
      AND replaces_original = 0
  )
  OR (new.replaces_original = 0
    AND exists (SELECT 1 FROM sales WHERE corrects_sale_id = new.id));
END;
--> statement-breakpoint
-- Created before working_orders_enforce_transition, so that trigger (SQLite fires the newest-created
-- first) answers for an order that is not open. Pinned by the per-column cases in
-- scripts/behavioural-triggers.test.ts.
CREATE TRIGGER working_orders_dining_fixed
BEFORE UPDATE OF dining ON working_orders
FOR EACH ROW
WHEN new.dining IS NOT old.dining
BEGIN
  SELECT raise(abort, 'an order''s way of selling is fixed once the kitchen has it or money is taken')
  WHERE old.status <> 'open'
    OR exists (SELECT 1 FROM working_order_lines WHERE working_order_id = old.id AND sent_at IS NOT NULL)
    OR exists (
      SELECT 1 FROM ticket_items
      INNER JOIN working_order_lines ON working_order_lines.id = ticket_items.working_order_line_id
      WHERE working_order_lines.working_order_id = old.id
    )
    OR exists (
      SELECT 1 FROM bill_payments WHERE working_order_id = old.id AND state IN ('pending', 'received')
    )
    OR exists (SELECT 1 FROM sales WHERE working_order_id = old.id);
END;
--> statement-breakpoint
CREATE TRIGGER working_orders_reopened_from_insert
BEFORE INSERT ON working_orders
FOR EACH ROW
WHEN new.reopened_from IS NOT NULL
BEGIN
  SELECT raise(abort, 'a bill is linked once, while open, to the placed bill it reopens');
END;
--> statement-breakpoint
-- Created before working_orders_enforce_transition, so that trigger answers for a bill that is not
-- open. It lets an open bill change any column, so this one holds the link: set once, from none, on
-- a bill open before and after, to a bill placed at that moment.
CREATE TRIGGER working_orders_reopened_from_update
BEFORE UPDATE OF reopened_from ON working_orders
FOR EACH ROW
WHEN new.reopened_from IS NOT old.reopened_from
BEGIN
  SELECT raise(abort, 'a bill is linked once, while open, to the placed bill it reopens')
  WHERE old.reopened_from IS NOT NULL
    OR old.status <> 'open'
    OR new.status <> 'open'
    OR NOT exists (SELECT 1 FROM working_orders WHERE id = new.reopened_from AND status = 'placed');
END;
--> statement-breakpoint
-- Its first case of going back to open names the modes `paysAfterSending`
-- (apps/server/src/working-order-context.ts) lists; the two lists change together, and nothing guards that. A bill's copied fingerprint, in
-- every status, is set only from none and then never changed or cleared.
CREATE TRIGGER working_orders_enforce_transition
BEFORE UPDATE ON working_orders
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'working order cannot make that transition')
  WHERE (old.copied_fingerprint IS NOT NULL
         AND new.copied_fingerprint IS NOT old.copied_fingerprint)
    OR (old.status <> 'open'
        AND (new.unplaced IS NOT old.unplaced
          OR new.parked_at IS NOT old.parked_at
          OR new.parked_by IS NOT old.parked_by))
    OR (old.status <> 'open'
        AND NOT (old.status = 'placed' AND new.status = 'placed'
          AND old.party_id IS NULL AND new.party_id IS NULL
          AND new.collected_at IS old.collected_at
          AND new.trusted_opened_at IS old.trusted_opened_at
          AND new.before_restore IS old.before_restore
          AND new.kitchen_ticketed IS old.kitchen_ticketed
          AND new.delivery_table_label IS old.delivery_table_label)
        AND NOT (old.status = 'settled' AND new.status = 'settled' AND new.party_id IS NOT old.party_id)
        AND (new.allergy_answer IS NOT old.allergy_answer
          OR new.allergy_answered_at IS NOT old.allergy_answered_at
          OR new.allergy_answered_by_customer IS NOT old.allergy_answered_by_customer
          OR new.allergy_answered_by IS NOT old.allergy_answered_by))
    OR NOT (
    (old.status = 'open' AND new.kitchen_ticketed IS old.kitchen_ticketed)
    OR (old.status = 'placed' AND new.status IN ('settled', 'abandoned')
        AND new.kitchen_ticketed IS old.kitchen_ticketed
        AND new.trusted_opened_at IS old.trusted_opened_at
        AND new.before_restore IS old.before_restore
        AND new.copied_fingerprint IS old.copied_fingerprint
        AND new.invoice_type IS old.invoice_type
        AND new.recipient_tax_id IS old.recipient_tax_id
        AND new.recipient_legal_name IS old.recipient_legal_name
        AND new.recipient_address IS old.recipient_address
        AND new.recipient_country_code IS old.recipient_country_code
        AND new.recipient_identifier_type IS old.recipient_identifier_type
        AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
        AND new.invoice_delivery IS old.invoice_delivery
        AND new.receipt_locale IS old.receipt_locale
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from
        AND new.dining IS old.dining)
    OR (old.status = 'placed' AND new.status = 'placed'
        AND new.kitchen_ticketed IS old.kitchen_ticketed
        AND new.id IS old.id
        AND new.source IS old.source
        AND new.device_id IS old.device_id
        AND new.node_id IS old.node_id
        AND new.order_number IS old.order_number
        AND new.label IS old.label
        AND new.opened_at IS old.opened_at
        AND new.trusted_opened_at IS old.trusted_opened_at
        AND new.before_restore IS old.before_restore
        AND new.copied_fingerprint IS old.copied_fingerprint
        AND new.settled_at IS old.settled_at
        AND new.collected_at IS old.collected_at
        AND new.dining IS old.dining
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from
        AND ((new.invoice_type IS old.invoice_type
          AND new.recipient_tax_id IS old.recipient_tax_id
          AND new.recipient_legal_name IS old.recipient_legal_name
          AND new.recipient_address IS old.recipient_address
          AND new.recipient_country_code IS old.recipient_country_code
          AND new.recipient_identifier_type IS old.recipient_identifier_type
          AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
          AND new.invoice_delivery IS old.invoice_delivery
          AND new.receipt_locale IS old.receipt_locale)
          OR (new.revision = old.revision + 1
               AND new.invoice_type IN ('F1', 'F2')
               AND NOT EXISTS (SELECT 1 FROM sales WHERE working_order_id = old.id)))
        AND new.delivery_table_label IS old.delivery_table_label)
    OR (new.status = 'open' AND new.settled_at IS NULL
        AND ((old.status = 'placed' AND old.party_id IS NULL
              AND old.service_mode IS 'ticket_then_pay'
              AND NOT EXISTS (SELECT 1 FROM sales WHERE working_order_id = old.id))
          OR (old.status = 'placed'
              AND NOT EXISTS (SELECT 1 FROM sales WHERE working_order_id = old.id)
              AND (EXISTS (SELECT 1 FROM bill_discounts WHERE working_order_id = old.id)
                OR EXISTS (SELECT 1 FROM bill_discounts
                           JOIN working_order_lines ON working_order_lines.id = bill_discounts.line_id
                           WHERE working_order_lines.working_order_id = old.id)))
          OR (old.status IN ('placed', 'settled')
              AND EXISTS (SELECT 1 FROM bill_reopenings
                          WHERE working_order_id = old.id AND closed_at IS NULL
                            AND status_before = old.status)))
        AND new.kitchen_ticketed IS old.kitchen_ticketed
        AND new.id IS old.id
        AND new.source IS old.source
        AND new.device_id IS old.device_id
        AND new.node_id IS old.node_id
        AND new.order_number IS old.order_number
        AND new.label IS old.label
        AND new.opened_at IS old.opened_at
        AND new.trusted_opened_at IS old.trusted_opened_at
        AND new.before_restore IS old.before_restore
        AND new.copied_fingerprint IS old.copied_fingerprint
        AND new.delivery_table_id IS old.delivery_table_id
        AND new.delivery_table_label IS old.delivery_table_label
        AND new.collected_at IS old.collected_at
        AND new.revision IS old.revision
        AND new.invoice_type IS old.invoice_type
        AND new.recipient_tax_id IS old.recipient_tax_id
        AND new.recipient_legal_name IS old.recipient_legal_name
        AND new.recipient_address IS old.recipient_address
        AND new.recipient_country_code IS old.recipient_country_code
        AND new.recipient_identifier_type IS old.recipient_identifier_type
        AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
        AND new.invoice_delivery IS old.invoice_delivery
        AND new.receipt_locale IS old.receipt_locale
        AND new.party_id IS old.party_id
        AND new.bill_number IS old.bill_number
        AND new.bill_name IS old.bill_name
        AND new.editor_id IS old.editor_id
        AND new.editor_version IS old.editor_version
        AND new.dining IS old.dining
        AND new.zone_id IS old.zone_id
        AND new.department_id IS old.department_id
        AND new.service_mode IS old.service_mode
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from)
    OR (new.status IS old.status
        AND ((old.status IN ('placed', 'settled')
             AND old.collected_at IS NULL AND new.collected_at IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM collection_schedule
                             WHERE order_id = old.id AND cancelled_at IS NOT NULL)
             AND new.kitchen_ticketed IS old.kitchen_ticketed)
          OR (new.collected_at IS old.collected_at
             AND new.kitchen_ticketed IS NOT old.kitchen_ticketed
             AND new.kitchen_ticketed = EXISTS (
               SELECT 1 FROM working_order_lines AS line
               JOIN ticket_items AS ticket ON ticket.working_order_line_id = line.id
               WHERE line.working_order_id = old.id
             )))
        AND new.id IS old.id
        AND new.source IS old.source
        AND new.device_id IS old.device_id
        AND new.node_id IS old.node_id
        AND new.order_number IS old.order_number
        AND new.label IS old.label
        AND new.opened_at IS old.opened_at
        AND new.trusted_opened_at IS old.trusted_opened_at
        AND new.before_restore IS old.before_restore
        AND new.copied_fingerprint IS old.copied_fingerprint
        AND new.settled_at IS old.settled_at
        AND new.delivery_table_id IS old.delivery_table_id
        AND new.revision IS old.revision
        AND new.invoice_type IS old.invoice_type
        AND new.recipient_tax_id IS old.recipient_tax_id
        AND new.recipient_legal_name IS old.recipient_legal_name
        AND new.recipient_address IS old.recipient_address
        AND new.recipient_country_code IS old.recipient_country_code
        AND new.recipient_identifier_type IS old.recipient_identifier_type
        AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
        AND new.invoice_delivery IS old.invoice_delivery
        AND new.receipt_locale IS old.receipt_locale
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from
        AND new.dining IS old.dining
        AND new.zone_id IS old.zone_id
        AND new.department_id IS old.department_id
        AND new.service_mode IS old.service_mode
        AND new."party_id" IS old."party_id"
        AND new.bill_number IS old.bill_number
        AND new.bill_name IS old.bill_name
        AND new.editor_id IS old.editor_id
        AND new.editor_version IS old.editor_version
        AND new.delivery_table_label IS old.delivery_table_label)
    -- settled: party, bill number, bill name and editor may change (owner, 2026-11-04)
    -- A settled delivery without a party may change its destination alone until collected.
    OR (old.status = 'settled' AND new.status = 'settled'
        AND new.kitchen_ticketed IS old.kitchen_ticketed
        AND new.unplaced IS old.unplaced
        AND new.parked_at IS old.parked_at
        AND new.parked_by IS old.parked_by
        AND (new.party_id IS NOT old.party_id
          OR new.bill_number IS NOT old.bill_number
          OR new.bill_name IS NOT old.bill_name
          OR new.editor_id IS NOT old.editor_id
          OR new.editor_version IS NOT old.editor_version
          OR new.delivery_table_id IS NOT old.delivery_table_id)
        AND new.id IS old.id
        AND new.source IS old.source
        AND new.device_id IS old.device_id
        AND new.node_id IS old.node_id
        AND new.order_number IS old.order_number
        AND new.label IS old.label
        AND new.zone_id IS old.zone_id
        AND new.department_id IS old.department_id
        AND new.service_mode IS old.service_mode
        AND new.status IS old.status
        AND new.opened_at IS old.opened_at
        AND new.trusted_opened_at IS old.trusted_opened_at
        AND new.before_restore IS old.before_restore
        AND new.copied_fingerprint IS old.copied_fingerprint
        AND new.settled_at IS old.settled_at
        AND new.collected_at IS old.collected_at
        AND (new.delivery_table_id IS old.delivery_table_id
          OR (old.delivery_table_id IS NOT NULL AND new.delivery_table_id IS NOT NULL
            AND old.collected_at IS NULL
            AND old.party_id IS NULL AND new.party_id IS NULL
            AND new.bill_number IS old.bill_number
            AND new.bill_name IS old.bill_name
            AND new.editor_id IS old.editor_id
            AND new.editor_version IS old.editor_version))
        AND new.delivery_table_label IS old.delivery_table_label
        AND new.revision IS old.revision
        AND new.invoice_type IS old.invoice_type
        AND new.recipient_tax_id IS old.recipient_tax_id
        AND new.recipient_legal_name IS old.recipient_legal_name
        AND new.recipient_address IS old.recipient_address
        AND new.recipient_country_code IS old.recipient_country_code
        AND new.recipient_identifier_type IS old.recipient_identifier_type
        AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
        AND new.invoice_delivery IS old.invoice_delivery
        AND new.receipt_locale IS old.receipt_locale
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from
        AND new.dining IS old.dining)
    OR (old.delivery_table_id IS NOT NULL AND new.delivery_table_id IS NULL
        AND new.kitchen_ticketed IS old.kitchen_ticketed
        AND old.delivery_table_label IS NULL AND new.delivery_table_label IS NOT NULL
        AND new.id IS old.id
        AND new.source IS old.source
        AND new.device_id IS old.device_id
        AND new.node_id IS old.node_id
        AND new.order_number IS old.order_number
        AND new.label IS old.label
        AND new.status IS old.status
        AND new.opened_at IS old.opened_at
        AND new.trusted_opened_at IS old.trusted_opened_at
        AND new.before_restore IS old.before_restore
        AND new.copied_fingerprint IS old.copied_fingerprint
        AND new.settled_at IS old.settled_at
        AND new.collected_at IS old.collected_at
        AND new.revision IS old.revision
        AND new.invoice_type IS old.invoice_type
        AND new.recipient_tax_id IS old.recipient_tax_id
        AND new.recipient_legal_name IS old.recipient_legal_name
        AND new.recipient_address IS old.recipient_address
        AND new.recipient_country_code IS old.recipient_country_code
        AND new.recipient_identifier_type IS old.recipient_identifier_type
        AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
        AND new.invoice_delivery IS old.invoice_delivery
        AND new.receipt_locale IS old.receipt_locale
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from
        AND new.dining IS old.dining
        AND new.zone_id IS old.zone_id
        AND new.department_id IS old.department_id
        AND new.service_mode IS old.service_mode
        AND new.party_id IS old.party_id
        AND new.bill_number IS old.bill_number
        AND new.bill_name IS old.bill_name
        AND new.editor_id IS old.editor_id
        AND new.editor_version IS old.editor_version)
    OR (old.status = 'placed' AND new.status = 'placed'
        AND new.kitchen_ticketed IS old.kitchen_ticketed
        AND old.trusted_opened_at IS NULL AND new.trusted_opened_at IS NOT NULL
        AND new.before_restore IS old.before_restore
        AND new.copied_fingerprint IS old.copied_fingerprint
        AND new.id IS old.id
        AND new.source IS old.source
        AND new.device_id IS old.device_id
        AND new.node_id IS old.node_id
        AND new.order_number IS old.order_number
        AND new.label IS old.label
        AND new.opened_at IS old.opened_at
        AND new.settled_at IS old.settled_at
        AND new.delivery_table_id IS old.delivery_table_id
        AND new.delivery_table_label IS old.delivery_table_label
        AND new.collected_at IS old.collected_at
        AND new.revision IS old.revision
        AND new.invoice_type IS old.invoice_type
        AND new.recipient_tax_id IS old.recipient_tax_id
        AND new.recipient_legal_name IS old.recipient_legal_name
        AND new.recipient_address IS old.recipient_address
        AND new.recipient_country_code IS old.recipient_country_code
        AND new.recipient_identifier_type IS old.recipient_identifier_type
        AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
        AND new.invoice_delivery IS old.invoice_delivery
        AND new.receipt_locale IS old.receipt_locale
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from
        AND new.party_id IS old.party_id
        AND new.bill_number IS old.bill_number
        AND new.bill_name IS old.bill_name
        AND new.editor_id IS old.editor_id
        AND new.editor_version IS old.editor_version
        AND new.dining IS old.dining
        AND new.zone_id IS old.zone_id
        AND new.department_id IS old.department_id
        AND new.service_mode IS old.service_mode)
    OR (old.status = 'placed' AND new.status = 'placed'
        AND new.kitchen_ticketed IS old.kitchen_ticketed
        AND old.before_restore = 0 AND new.before_restore = 1
        AND new.trusted_opened_at IS old.trusted_opened_at
        AND new.id IS old.id
        AND new.source IS old.source
        AND new.device_id IS old.device_id
        AND new.node_id IS old.node_id
        AND new.order_number IS old.order_number
        AND new.label IS old.label
        AND new.opened_at IS old.opened_at
        AND new.settled_at IS old.settled_at
        AND new.delivery_table_id IS old.delivery_table_id
        AND new.delivery_table_label IS old.delivery_table_label
        AND new.collected_at IS old.collected_at
        AND new.revision IS old.revision
        AND new.invoice_type IS old.invoice_type
        AND new.recipient_tax_id IS old.recipient_tax_id
        AND new.recipient_legal_name IS old.recipient_legal_name
        AND new.recipient_address IS old.recipient_address
        AND new.recipient_country_code IS old.recipient_country_code
        AND new.recipient_identifier_type IS old.recipient_identifier_type
        AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
        AND new.invoice_delivery IS old.invoice_delivery
        AND new.receipt_locale IS old.receipt_locale
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from
        AND new.party_id IS old.party_id
        AND new.bill_number IS old.bill_number
        AND new.bill_name IS old.bill_name
        AND new.editor_id IS old.editor_id
        AND new.editor_version IS old.editor_version
        AND new.dining IS old.dining
        AND new.zone_id IS old.zone_id
        AND new.department_id IS old.department_id
        AND new.service_mode IS old.service_mode)
    OR (old.status = 'placed' AND new.status = 'placed'
        AND new.kitchen_ticketed IS old.kitchen_ticketed
        AND old.before_restore = 1 AND new.before_restore = 0
        AND new.copied_fingerprint IS old.copied_fingerprint
        AND EXISTS (SELECT 1 FROM copied_bill_answers
                    WHERE working_order_id = old.id AND bill_revision = old.revision
                      AND answer = 'normal')
        AND new.trusted_opened_at IS old.trusted_opened_at
        AND new.id IS old.id
        AND new.source IS old.source
        AND new.device_id IS old.device_id
        AND new.node_id IS old.node_id
        AND new.order_number IS old.order_number
        AND new.label IS old.label
        AND new.opened_at IS old.opened_at
        AND new.settled_at IS old.settled_at
        AND new.delivery_table_id IS old.delivery_table_id
        AND new.delivery_table_label IS old.delivery_table_label
        AND new.collected_at IS old.collected_at
        AND new.revision IS old.revision
        AND new.invoice_type IS old.invoice_type
        AND new.recipient_tax_id IS old.recipient_tax_id
        AND new.recipient_legal_name IS old.recipient_legal_name
        AND new.recipient_address IS old.recipient_address
        AND new.recipient_country_code IS old.recipient_country_code
        AND new.recipient_identifier_type IS old.recipient_identifier_type
        AND new.recipient_identifier_country_code IS old.recipient_identifier_country_code
        AND new.invoice_delivery IS old.invoice_delivery
        AND new.receipt_locale IS old.receipt_locale
        AND new.merged_into_bill_id IS old.merged_into_bill_id
        AND new.items_paid_from IS old.items_paid_from
        AND new.set_menus_exact IS old.set_menus_exact
        AND new.reopened_from IS old.reopened_from
        AND new.party_id IS old.party_id
        AND new.bill_number IS old.bill_number
        AND new.bill_name IS old.bill_name
        AND new.editor_id IS old.editor_id
        AND new.editor_version IS old.editor_version
        AND new.dining IS old.dining
        AND new.zone_id IS old.zone_id
        AND new.department_id IS old.department_id
        AND new.service_mode IS old.service_mode)
  );
END;
--> statement-breakpoint
CREATE TRIGGER ticket_items_index_bill_insert
AFTER INSERT ON ticket_items
FOR EACH ROW
BEGIN
  UPDATE working_orders SET kitchen_ticketed = 1
  WHERE kitchen_ticketed = 0
    AND id = (SELECT working_order_id FROM working_order_lines WHERE id = new.working_order_line_id);
END;
--> statement-breakpoint
CREATE TRIGGER ticket_items_index_bill_delete
AFTER DELETE ON ticket_items
FOR EACH ROW
BEGIN
  UPDATE working_orders SET kitchen_ticketed = 0
  WHERE kitchen_ticketed = 1
    AND id = (SELECT working_order_id FROM working_order_lines WHERE id = old.working_order_line_id)
    AND NOT EXISTS (
      SELECT 1 FROM working_order_lines AS line
      JOIN ticket_items AS ticket ON ticket.working_order_line_id = line.id
      WHERE line.working_order_id = working_orders.id
    );
END;
--> statement-breakpoint
-- A cascading ticket delete cannot find the line's bill after the line is gone.
CREATE TRIGGER working_order_lines_index_bill_delete
AFTER DELETE ON working_order_lines
FOR EACH ROW
BEGIN
  UPDATE working_orders SET kitchen_ticketed = 0
  WHERE kitchen_ticketed = 1 AND id = old.working_order_id
    AND NOT EXISTS (
      SELECT 1 FROM working_order_lines AS line
      JOIN ticket_items AS ticket ON ticket.working_order_line_id = line.id
      WHERE line.working_order_id = old.working_order_id
    );
END;
--> statement-breakpoint
CREATE TRIGGER working_order_lines_index_bill_move
AFTER UPDATE OF working_order_id ON working_order_lines
FOR EACH ROW
WHEN new.working_order_id IS NOT old.working_order_id
  AND EXISTS (SELECT 1 FROM ticket_items WHERE working_order_line_id = new.id)
BEGIN
  UPDATE working_orders SET kitchen_ticketed = 1
  WHERE kitchen_ticketed = 0 AND id = new.working_order_id;
  UPDATE working_orders SET kitchen_ticketed = 0
  WHERE kitchen_ticketed = 1 AND id = old.working_order_id
    AND NOT EXISTS (
      SELECT 1 FROM working_order_lines AS line
      JOIN ticket_items AS ticket ON ticket.working_order_line_id = line.id
      WHERE line.working_order_id = old.working_order_id
    );
END;
--> statement-breakpoint
CREATE TRIGGER sections_media_image_fk_insert
BEFORE INSERT ON sections
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'sections_media_image_fk')
  WHERE new.image IS NOT NULL
    AND NOT exists (SELECT 1 FROM media_images WHERE filename = new.image);
END;
--> statement-breakpoint
CREATE TRIGGER sections_media_image_fk_update
BEFORE UPDATE OF image ON sections
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'sections_media_image_fk')
  WHERE new.image IS NOT NULL
    AND NOT exists (SELECT 1 FROM media_images WHERE filename = new.image);
END;
--> statement-breakpoint
CREATE TRIGGER sections_media_image_fk_parent_delete
BEFORE DELETE ON media_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'sections_media_image_fk')
  WHERE exists (SELECT 1 FROM sections WHERE image = old.filename);
END;
--> statement-breakpoint
CREATE TRIGGER sections_media_image_fk_parent_rename
BEFORE UPDATE OF filename ON media_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'sections_media_image_fk')
  WHERE new.filename IS NOT old.filename
    AND exists (SELECT 1 FROM sections WHERE image = old.filename);
END;
--> statement-breakpoint
CREATE TRIGGER menu_version_images_media_image_fk_insert
BEFORE INSERT ON menu_version_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'menu_version_images_media_image_fk')
  WHERE NOT exists (SELECT 1 FROM media_images WHERE filename = new.filename);
END;
--> statement-breakpoint
CREATE TRIGGER products_media_image_fk_insert
BEFORE INSERT ON products
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'products_media_image_fk')
  WHERE new.image IS NOT NULL
    AND NOT exists (SELECT 1 FROM media_images WHERE filename = new.image);
END;
--> statement-breakpoint
CREATE TRIGGER products_media_image_fk_update
BEFORE UPDATE OF image ON products
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'products_media_image_fk')
  WHERE new.image IS NOT NULL
    AND NOT exists (SELECT 1 FROM media_images WHERE filename = new.image);
END;
--> statement-breakpoint
CREATE TRIGGER products_media_image_fk_parent_delete
BEFORE DELETE ON media_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'products_media_image_fk')
  WHERE exists (SELECT 1 FROM products WHERE image = old.filename);
END;
--> statement-breakpoint
CREATE TRIGGER products_media_image_fk_parent_rename
BEFORE UPDATE OF filename ON media_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'products_media_image_fk')
  WHERE new.filename IS NOT old.filename
    AND exists (SELECT 1 FROM products WHERE image = old.filename);
END;
--> statement-breakpoint
CREATE TRIGGER menu_version_images_media_image_fk_parent_delete
BEFORE DELETE ON media_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'menu_version_images_media_image_fk')
  WHERE exists (
    SELECT 1 FROM menu_version_images
    JOIN menu_releases ON menu_releases.version_id = menu_version_images.version_id
    WHERE menu_version_images.filename = old.filename AND menu_releases.state in ('live', 'queued')
  );
END;
--> statement-breakpoint
CREATE TRIGGER menu_version_images_media_image_fk_parent_rename
BEFORE UPDATE OF filename ON media_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'menu_version_images_media_image_fk')
  WHERE new.filename IS NOT old.filename AND exists (
    SELECT 1 FROM menu_version_images
    JOIN menu_releases ON menu_releases.version_id = menu_version_images.version_id
    WHERE menu_version_images.filename = old.filename AND menu_releases.state in ('live', 'queued')
  );
END;
--> statement-breakpoint
CREATE TRIGGER section_members_media_image_fk_insert
BEFORE INSERT ON section_members
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'section_members_media_image_fk')
  WHERE new.folder_image IS NOT NULL
    AND NOT exists (
      SELECT 1 FROM media_images WHERE filename = new.folder_image
    );
END;
--> statement-breakpoint
CREATE TRIGGER section_members_media_image_fk_update
BEFORE UPDATE OF folder_image ON section_members
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'section_members_media_image_fk')
  WHERE new.folder_image IS NOT NULL
    AND NOT exists (
      SELECT 1 FROM media_images WHERE filename = new.folder_image
    );
END;
--> statement-breakpoint
CREATE TRIGGER section_members_media_image_fk_parent_delete
BEFORE DELETE ON media_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'section_members_media_image_fk')
  WHERE exists (
    SELECT 1 FROM section_members WHERE folder_image = old.filename
  );
END;
--> statement-breakpoint
CREATE TRIGGER section_members_media_image_fk_parent_rename
BEFORE UPDATE OF filename ON media_images
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'section_members_media_image_fk')
  WHERE new.filename IS NOT old.filename
    AND exists (
      SELECT 1 FROM section_members WHERE folder_image = old.filename
    );
END;

--> statement-breakpoint
CREATE TRIGGER settings_venue_invoice_locales_insert
BEFORE INSERT ON settings
FOR EACH ROW
WHEN new.module = 'venue'
  AND (json_type(new.doc, '$.invoiceLocales') IS NOT 'array'
       OR json_array_length(new.doc, '$.invoiceLocales') NOT BETWEEN 1 AND 2)
BEGIN
  SELECT raise(abort, 'settings.invalid');
END;
--> statement-breakpoint
CREATE TRIGGER settings_venue_invoice_locales_update
BEFORE UPDATE OF doc ON settings
FOR EACH ROW
WHEN new.module = 'venue'
  AND (json_type(new.doc, '$.invoiceLocales') IS NOT 'array'
       OR json_array_length(new.doc, '$.invoiceLocales') NOT BETWEEN 1 AND 2)
BEGIN
  SELECT raise(abort, 'settings.invalid');
END;

--> statement-breakpoint
CREATE TRIGGER day_cutover_changes_no_update
BEFORE UPDATE ON day_cutover_changes
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'day start history cannot change');
END;

--> statement-breakpoint
CREATE TRIGGER party_allergy_guests_need_answer_insert
BEFORE INSERT ON party_allergy_guests
WHEN (NEW.party_id IS NOT NULL AND (SELECT allergy_answer FROM parties WHERE id = NEW.party_id) IS NULL)
  OR (NEW.working_order_id IS NOT NULL AND (SELECT allergy_answer FROM working_orders WHERE id = NEW.working_order_id) IS NULL)
BEGIN SELECT RAISE(ABORT, 'an allergic guest needs the party''s answer first'); END;
--> statement-breakpoint
CREATE TRIGGER party_allergy_guests_need_answer_update
BEFORE UPDATE OF party_id, working_order_id ON party_allergy_guests
WHEN (NEW.party_id IS NOT NULL AND (SELECT allergy_answer FROM parties WHERE id = NEW.party_id) IS NULL)
  OR (NEW.working_order_id IS NOT NULL AND (SELECT allergy_answer FROM working_orders WHERE id = NEW.working_order_id) IS NULL)
BEGIN SELECT RAISE(ABORT, 'an allergic guest needs the party''s answer first'); END;

--> statement-breakpoint
CREATE TRIGGER media_blobs_no_update BEFORE UPDATE ON media_blobs
BEGIN
  SELECT RAISE(ABORT, 'media_blobs rows are never changed');
END;

--> statement-breakpoint
CREATE TRIGGER parties_last_bill_number_no_decrease
BEFORE UPDATE OF last_bill_number ON parties
FOR EACH ROW WHEN new.last_bill_number < old.last_bill_number
BEGIN
  SELECT raise(abort, 'a party''s last bill number never goes down');
END;

--> statement-breakpoint
CREATE TRIGGER invoice_series_guard_update BEFORE UPDATE ON invoice_series
WHEN new.id IS NOT old.id OR new.node_id IS NOT old.node_id OR new.code IS NOT old.code
  OR new.purpose IS NOT old.purpose
  OR (old.retired_at IS NOT NULL AND new.retired_at IS NOT old.retired_at)
BEGIN SELECT RAISE(ABORT, 'invoice_series: only retired_at may be set, once'); END;
--> statement-breakpoint
CREATE TRIGGER working_orders_abandoned_clears_bill_discounts
AFTER UPDATE OF status ON working_orders
FOR EACH ROW
WHEN new.status = 'abandoned' AND old.status IS NOT 'abandoned'
BEGIN
  DELETE FROM bill_discounts
  WHERE working_order_id = new.id
     OR line_id IN (SELECT id FROM working_order_lines WHERE working_order_id = new.id);
END;
--> statement-breakpoint
-- Closing a reopening writes its row first, then the bill's status. The latest reopening is the last
-- one written, not the latest dated: the box's clock can step back between two.
CREATE TRIGGER working_orders_reopened_bill_held
BEFORE UPDATE ON working_orders
FOR EACH ROW
WHEN old.status = 'open'
  AND exists (SELECT 1 FROM bill_reopenings WHERE working_order_id = old.id)
BEGIN
  SELECT raise(abort, 'a reopened bill closes only once its reopening is closed')
  WHERE new.status IS NOT old.status
    AND exists (SELECT 1 FROM bill_reopenings WHERE working_order_id = old.id AND closed_at IS NULL);
  SELECT raise(abort, 'a reopened bill goes back to the status and settled time it had')
  WHERE new.status IS NOT old.status
    AND NOT exists (
      SELECT 1 FROM (
        SELECT status_before, settled_at_before FROM bill_reopenings
        WHERE working_order_id = old.id ORDER BY rowid DESC LIMIT 1
      )
      WHERE status_before = new.status AND settled_at_before IS new.settled_at
    );
  SELECT raise(abort, 'a reopened bill keeps its invoice type, customer, party and bill number')
  WHERE new.invoice_type IS NOT old.invoice_type
    OR new.recipient_tax_id IS NOT old.recipient_tax_id
    OR new.recipient_legal_name IS NOT old.recipient_legal_name
    OR new.recipient_address IS NOT old.recipient_address
    OR new.recipient_country_code IS NOT old.recipient_country_code
    OR new.recipient_identifier_type IS NOT old.recipient_identifier_type
    OR new.recipient_identifier_country_code IS NOT old.recipient_identifier_country_code
    -- A bill reopened from a table that has finished may go to another table.
    OR ((new.party_id IS NOT old.party_id OR new.bill_number IS NOT old.bill_number)
      AND NOT (exists (
          SELECT 1 FROM bill_reopenings WHERE working_order_id = old.id
            AND closed_at IS NULL AND party_at_reopening IS NOT NULL)
        AND (old.party_id IS NULL
          OR exists (SELECT 1 FROM parties WHERE id = old.party_id AND state = 'closed'))));
END;
--> statement-breakpoint
CREATE TRIGGER tenders_reject_reopened_bill
BEFORE INSERT ON tenders
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a reopened bill''s sale takes no tender or settlement')
  WHERE exists (
    SELECT 1 FROM sales
    JOIN bill_reopenings ON bill_reopenings.working_order_id = sales.working_order_id
    WHERE sales.id = new.sale_id AND bill_reopenings.closed_at IS NULL
  );
END;
--> statement-breakpoint
CREATE TRIGGER sale_settlements_reject_reopened_bill
BEFORE INSERT ON sale_settlements
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a reopened bill''s sale takes no tender or settlement')
  WHERE exists (
    SELECT 1 FROM sales
    JOIN bill_reopenings ON bill_reopenings.working_order_id = sales.working_order_id
    WHERE sales.id = new.sale_id AND bill_reopenings.closed_at IS NULL
  );
END;
--> statement-breakpoint
-- A reopening row is never corrected, so it is checked when written, before the bill goes to open,
-- and is never written already closed. It names a version, restated by nothing, of the invoice a
-- correction of the bill's receipt is filed against
-- (`correctionTargetFor`, in packages/core/src/correction-target.ts).
CREATE TRIGGER bill_reopenings_check_insert
BEFORE INSERT ON bill_reopenings
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a bill reopening records the closed bill and the invoice that stands for it')
  WHERE new.closed_at IS NOT NULL OR NOT exists (
    SELECT 1 FROM working_orders
    JOIN sales AS receipt ON receipt.working_order_id = working_orders.id
    -- Match standingDocumentId for both choices, including an old box that returned last.
    LEFT JOIN sale_reissues AS link ON link.invoice_sale_id = (
      SELECT v.id FROM sale_reissues l JOIN sales v ON v.id = l.invoice_sale_id
      WHERE l.original_sale_id = receipt.id
      ORDER BY (SELECT max(h.rowid) FROM handover_activations h WHERE h.source_node_id = v.node_id)
        DESC NULLS FIRST, v.rowid DESC LIMIT 1)
    LEFT JOIN sales AS replacement ON replacement.id = (
      SELECT v.id FROM sales v
      WHERE v.corrects_sale_id = coalesce(link.invoice_sale_id, receipt.id) AND v.replaces_original = 1
      ORDER BY (SELECT max(h.rowid) FROM handover_activations h WHERE h.source_node_id = v.node_id)
        DESC NULLS FIRST, v.rowid DESC LIMIT 1)
    JOIN sales AS version ON version.id = new.reopened_version_id
      AND coalesce(replacement.id, link.invoice_sale_id, receipt.id)
        = CASE WHEN version.restates_sale_id IS NULL THEN version.id ELSE version.corrects_sale_id END
    WHERE working_orders.id = new.working_order_id
      AND working_orders.status = new.status_before
      AND working_orders.settled_at IS new.settled_at_before
      AND NOT exists (SELECT 1 FROM sales WHERE restates_sale_id = version.id)
  );
END;
--> statement-breakpoint
-- A close names no sale but a correction of the reopened version's invoice, by differences or
-- restating that version.
CREATE TRIGGER bill_reopenings_guard_update
BEFORE UPDATE ON bill_reopenings
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a bill reopening cannot make that change')
  WHERE old.closed_at IS NOT NULL
    OR new.id IS NOT old.id
    OR new.working_order_id IS NOT old.working_order_id
    OR new.reopened_at IS NOT old.reopened_at
    OR new.reopened_by IS NOT old.reopened_by
    OR new.reopened_by_close IS NOT old.reopened_by_close
    OR new.authorized_by IS NOT old.authorized_by
    OR new.approved_on_device_id IS NOT old.approved_on_device_id
    OR new.approved_in_session_id IS NOT old.approved_in_session_id
    OR new.party_at_reopening IS NOT old.party_at_reopening
    OR new.status_before IS NOT old.status_before
    OR new.settled_at_before IS NOT old.settled_at_before
    OR new.reopened_version_id IS NOT old.reopened_version_id
    OR (new.corrective_sale_id IS NOT NULL AND NOT exists (
      SELECT 1 FROM sales AS corrective
      JOIN sales AS version ON version.id = old.reopened_version_id
      WHERE corrective.id = new.corrective_sale_id
        AND corrective.corrects_sale_id
          = CASE WHEN version.restates_sale_id IS NULL THEN version.id ELSE version.corrects_sale_id END
        AND corrective.replaces_original = 0
        AND (corrective.restates_sale_id IS NULL OR corrective.restates_sale_id = version.id)
    ));
END;
--> statement-breakpoint
CREATE TRIGGER bill_reopenings_no_delete
BEFORE DELETE ON bill_reopenings
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a bill reopening is never deleted');
END;
--> statement-breakpoint
CREATE TRIGGER reopening_take_offs_guard_update
BEFORE UPDATE ON reopening_take_offs
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a take-off is only marked put back, once')
  WHERE old.put_back_at IS NOT NULL
    OR new.put_back_at IS NULL
    OR new.record_id IS NOT old.record_id
    OR new.reopening_id IS NOT old.reopening_id
    OR new."before" IS NOT old."before"
    OR new.can_put_back IS NOT old.can_put_back;
END;
--> statement-breakpoint
CREATE TRIGGER reopening_take_offs_no_delete
BEFORE DELETE ON reopening_take_offs
FOR EACH ROW
BEGIN
  SELECT raise(abort, 'a take-off is never deleted');
END;
--> statement-breakpoint
-- A translation whose own text stays while another language's text changes keeps the old names it was
-- last right beside. A row that is there already keeps its older names and only gains the languages it
-- lacks. A map that is not valid JSON is skipped, so no name's save is refused here.
CREATE TRIGGER products_translation_sources_update
AFTER UPDATE OF customer_name ON products
FOR EACH ROW
WHEN new.customer_name IS NOT old.customer_name
  AND json_valid(coalesce(old.customer_name, '{}')) AND json_valid(coalesce(new.customer_name, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'product' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.customer_name) AS now
      JOIN json_each(old.customer_name) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'product', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.customer_name)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.customer_name) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.customer_name)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER option_lists_translation_sources_update
AFTER UPDATE OF customer_name ON option_lists
FOR EACH ROW
WHEN new.customer_name IS NOT old.customer_name
  AND json_valid(coalesce(old.customer_name, '{}')) AND json_valid(coalesce(new.customer_name, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'option_list' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.customer_name) AS now
      JOIN json_each(old.customer_name) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'option_list', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.customer_name)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.customer_name) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.customer_name)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER option_lists_translation_sources_delete
AFTER DELETE ON option_lists
FOR EACH ROW
BEGIN
  DELETE FROM translation_sources WHERE kind = 'option_list' AND item_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER option_labels_translation_sources_update
AFTER UPDATE OF customer_name ON option_labels
FOR EACH ROW
WHEN new.customer_name IS NOT old.customer_name
  AND json_valid(coalesce(old.customer_name, '{}')) AND json_valid(coalesce(new.customer_name, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'option_label' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.customer_name) AS now
      JOIN json_each(old.customer_name) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'option_label', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.customer_name)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.customer_name) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.customer_name)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER option_labels_translation_sources_delete
AFTER DELETE ON option_labels
FOR EACH ROW
BEGIN
  DELETE FROM translation_sources WHERE kind = 'option_label' AND item_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER extra_lists_translation_sources_update
AFTER UPDATE OF customer_name ON extra_lists
FOR EACH ROW
WHEN new.customer_name IS NOT old.customer_name
  AND json_valid(coalesce(old.customer_name, '{}')) AND json_valid(coalesce(new.customer_name, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'extra_list' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.customer_name) AS now
      JOIN json_each(old.customer_name) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'extra_list', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.customer_name)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.customer_name) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.customer_name)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER extra_lists_translation_sources_delete
AFTER DELETE ON extra_lists
FOR EACH ROW
BEGIN
  DELETE FROM translation_sources WHERE kind = 'extra_list' AND item_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER sections_translation_sources_update
AFTER UPDATE OF names ON sections
FOR EACH ROW
WHEN new.names IS NOT old.names
  AND json_valid(coalesce(old.names, '{}')) AND json_valid(coalesce(new.names, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'section' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.names) AS now
      JOIN json_each(old.names) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'section', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.names)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.names) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.names)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER sections_translation_sources_delete
AFTER DELETE ON sections
FOR EACH ROW
BEGIN
  DELETE FROM translation_sources WHERE kind = 'section' AND item_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER section_members_translation_sources_update
AFTER UPDATE OF folder_names ON section_members
FOR EACH ROW
WHEN new.folder_names IS NOT old.folder_names
  AND json_valid(coalesce(old.folder_names, '{}')) AND json_valid(coalesce(new.folder_names, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'included_menu' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.folder_names) AS now
      JOIN json_each(old.folder_names) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'included_menu', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.folder_names)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.folder_names) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.folder_names)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
-- Saving a menu deletes its members and adds them again under the same ids, so the delete keeps the
-- old names for the languages the add may leave as they were.
CREATE TRIGGER section_members_translation_sources_delete
AFTER DELETE ON section_members
FOR EACH ROW
WHEN old.folder_names IS NOT NULL AND json_valid(old.folder_names)
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'included_menu' AND item_id = old.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(old.folder_names) AS was
      JOIN json_each(made_from) AS made ON made.key = was.key AND made.value = was.value
      WHERE was.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'included_menu', old.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.folder_names)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  WHERE true
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER units_translation_sources_update
AFTER UPDATE OF name ON units
FOR EACH ROW
WHEN new.name IS NOT old.name
  AND json_valid(coalesce(old.name, '{}')) AND json_valid(coalesce(new.name, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'unit' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.name) AS now
      JOIN json_each(old.name) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'unit', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.name)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.name) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.name)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER units_abbreviation_translation_sources_update
AFTER UPDATE OF abbreviation ON units
FOR EACH ROW
WHEN new.abbreviation IS NOT old.abbreviation
  AND json_valid(coalesce(old.abbreviation, '{}')) AND json_valid(coalesce(new.abbreviation, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'unit' AND item_id = new.id AND field = 'abbreviation'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.abbreviation) AS now
      JOIN json_each(old.abbreviation) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'unit', new.id, 'abbreviation', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.abbreviation)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.abbreviation) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.abbreviation)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER units_translation_sources_delete
AFTER DELETE ON units
FOR EACH ROW
BEGIN
  DELETE FROM translation_sources WHERE kind = 'unit' AND item_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER kitchen_courses_translation_sources_update
AFTER UPDATE OF customer_names ON kitchen_courses
FOR EACH ROW
WHEN new.customer_names IS NOT old.customer_names
  AND json_valid(coalesce(old.customer_names, '{}')) AND json_valid(coalesce(new.customer_names, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'course' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.customer_names) AS now
      JOIN json_each(old.customer_names) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'course', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.customer_names)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.customer_names) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.customer_names)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER kitchen_courses_translation_sources_delete
AFTER DELETE ON kitchen_courses
FOR EACH ROW
BEGIN
  DELETE FROM translation_sources WHERE kind = 'course' AND item_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER media_images_translation_sources_update
AFTER UPDATE OF names ON media_images
FOR EACH ROW
WHEN new.names IS NOT old.names
  AND json_valid(coalesce(old.names, '{}')) AND json_valid(coalesce(new.names, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'image' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.names) AS now
      JOIN json_each(old.names) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'image', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.names)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.names) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.names)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER media_images_translation_sources_delete
AFTER DELETE ON media_images
FOR EACH ROW
BEGIN
  DELETE FROM translation_sources WHERE kind = 'image' AND item_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER adjustment_reasons_translation_sources_update
AFTER UPDATE OF names ON adjustment_reasons
FOR EACH ROW
WHEN new.names IS NOT old.names
  AND json_valid(coalesce(old.names, '{}')) AND json_valid(coalesce(new.names, '{}'))
BEGIN
  DELETE FROM translation_sources
  WHERE kind = 'adjustment_reason' AND item_id = new.id AND field = 'name'
    AND CASE WHEN json_valid(made_from) THEN NOT EXISTS (
      SELECT 1 FROM json_each(new.names) AS now
      JOIN json_each(old.names) AS was ON was.key = now.key AND was.value = now.value
      JOIN json_each(made_from) AS made ON made.key = now.key AND made.value = now.value
      WHERE now.key = language
    ) ELSE 1 END;
  INSERT INTO translation_sources (kind, item_id, field, language, made_from)
  SELECT 'adjustment_reason', new.id, 'name', kept.key, before.names
  FROM (
    SELECT json_group_object(key, value) AS names FROM json_each(old.names)
    WHERE typeof(key) = 'text' AND type = 'text' AND trim(value) <> ''
  ) AS before
  JOIN json_each(before.names) AS kept
  JOIN json_each(new.names) AS now ON now.key = kept.key AND now.value = kept.value
  WHERE EXISTS (
    SELECT key, value FROM json_each(before.names)
    EXCEPT SELECT key, value FROM json_each(new.names)
  )
  ON CONFLICT (kind, item_id, field, language) DO UPDATE
    SET made_from = json_patch(excluded.made_from, translation_sources.made_from)
    WHERE EXISTS (
      SELECT key FROM json_each(excluded.made_from)
      EXCEPT SELECT key FROM json_each(translation_sources.made_from)
    );
END;
--> statement-breakpoint
CREATE TRIGGER adjustment_reasons_translation_sources_delete
AFTER DELETE ON adjustment_reasons
FOR EACH ROW
BEGIN
  DELETE FROM translation_sources WHERE kind = 'adjustment_reason' AND item_id = old.id;
END;