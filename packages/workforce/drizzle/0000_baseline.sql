CREATE TABLE `absences` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`absence_kind` text NOT NULL,
	`starts_on` text NOT NULL,
	`ends_on` text NOT NULL,
	`status` text DEFAULT 'requested' NOT NULL,
	`changes` text DEFAULT '[]' NOT NULL,
	`note` text,
	`decided_by_person_id` text,
	`decline_reason` text,
	`decided_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`decided_by_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "absences_range_ck" CHECK("absences"."ends_on" >= "absences"."starts_on"),
	CONSTRAINT "absences_absence_kind_ck" CHECK("absences"."absence_kind" in ('holiday', 'sick_leave', 'leave', 'unpaid')),
	CONSTRAINT "absences_status_ck" CHECK("absences"."status" in ('requested', 'approved', 'rejected', 'cancelled'))
);
--> statement-breakpoint
CREATE INDEX `absences_person_idx` ON `absences` (`person_id`,`starts_on`);--> statement-breakpoint
CREATE TABLE `attendance_answers` (
	`id` text PRIMARY KEY NOT NULL,
	`requested_by_person_id` text NOT NULL,
	`authorized_by_person_id` text NOT NULL,
	`person_id` text NOT NULL,
	`question_id` text,
	`action` text NOT NULL,
	`input` text NOT NULL,
	`entry_ids` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`requested_by_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`authorized_by_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`question_id`,`person_id`) REFERENCES `attendance_questions`(`id`,`person_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "attendance_answers_action_ck" CHECK("attendance_answers"."action" in ('confirm', 'request', 'propose', 'approve', 'decline', 'accept', 'disagree', 'not-working')),
	CONSTRAINT "attendance_answers_entries_ck" CHECK(json_valid("attendance_answers"."entry_ids") and json_type("attendance_answers"."entry_ids") = 'array' and (json_array_length("attendance_answers"."entry_ids") = 0) = ("attendance_answers"."action" = 'not-working'))
);
--> statement-breakpoint
CREATE INDEX `attendance_answers_question_idx` ON `attendance_answers` (`person_id`,`question_id`);--> statement-breakpoint
CREATE TABLE `attendance_days` (
	`id` text PRIMARY KEY NOT NULL,
	`business_day` text NOT NULL,
	`start_at` text NOT NULL,
	`end_at` text NOT NULL,
	`dirty_revision` integer DEFAULT 1 NOT NULL,
	`evaluated_revision` integer DEFAULT 0 NOT NULL,
	`next_due_at` text NOT NULL,
	CONSTRAINT "attendance_days_bounds_ck" CHECK("attendance_days"."end_at" > "attendance_days"."start_at"),
	CONSTRAINT "attendance_days_revision_ck" CHECK("attendance_days"."dirty_revision" > 0 and "attendance_days"."evaluated_revision" >= 0 and "attendance_days"."evaluated_revision" <= "attendance_days"."dirty_revision")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `attendance_days_scope_uq` ON `attendance_days` (`business_day`);--> statement-breakpoint
CREATE INDEX `attendance_days_due_idx` ON `attendance_days` (`next_due_at`);--> statement-breakpoint
CREATE TABLE `attendance_questions` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`attendance_day_id` text NOT NULL,
	`shift_key` text NOT NULL,
	`kind` text NOT NULL,
	`missing_kinds` text NOT NULL,
	`open_entry_id` text,
	`automatic_entry_id` text,
	`resolved_by_entry_id` text,
	`evidence_keys` text NOT NULL,
	`created_at` text NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`canonical_question_id` text,
	`inactive_reason` text,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`attendance_day_id`) REFERENCES `attendance_days`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`open_entry_id`,`person_id`) REFERENCES `time_entries`(`id`,`person_id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`automatic_entry_id`,`person_id`) REFERENCES `time_entries`(`id`,`person_id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`resolved_by_entry_id`,`person_id`) REFERENCES `time_entries`(`id`,`person_id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`canonical_question_id`,`person_id`) REFERENCES `attendance_questions`(`id`,`person_id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "attendance_questions_kind_ck" CHECK("attendance_questions"."kind" in ('automatic-out', 'missing-times')),
	CONSTRAINT "attendance_questions_activity_ck" CHECK(("attendance_questions"."active" = 1 and "attendance_questions"."inactive_reason" is null and "attendance_questions"."canonical_question_id" is null) or ("attendance_questions"."active" = 0 and "attendance_questions"."inactive_reason" is not null)),
	CONSTRAINT "attendance_questions_canonical_ck" CHECK("attendance_questions"."canonical_question_id" is null or "attendance_questions"."canonical_question_id" <> "attendance_questions"."id"),
	CONSTRAINT "attendance_questions_automatic_ck" CHECK(("attendance_questions"."kind" = 'automatic-out' and "attendance_questions"."open_entry_id" is not null and "attendance_questions"."automatic_entry_id" is not null and json_array_length("attendance_questions"."missing_kinds") = 0) or ("attendance_questions"."kind" = 'missing-times' and "attendance_questions"."automatic_entry_id" is null and json_array_length("attendance_questions"."missing_kinds") > 0))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `attendance_questions_shift_uq` ON `attendance_questions` (`person_id`,`shift_key`);--> statement-breakpoint
CREATE UNIQUE INDEX `attendance_questions_subject_uq` ON `attendance_questions` (`id`,`person_id`);--> statement-breakpoint
CREATE INDEX `attendance_questions_own_day_idx` ON `attendance_questions` (`person_id`,`active`,`resolved_by_entry_id`,`attendance_day_id`,`id`);--> statement-breakpoint
CREATE TABLE `balance_corrections` (
	`id` text PRIMARY KEY NOT NULL,
	`employment_id` text NOT NULL,
	`side` text NOT NULL,
	`from_amount` integer NOT NULL,
	`to_amount` integer NOT NULL,
	`holiday_year` integer,
	`take_by` text,
	`reason` text NOT NULL,
	`created_by_person_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`employment_id`) REFERENCES `employments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "balance_corrections_side_ck" CHECK("balance_corrections"."side" in ('time_off', 'make_up', 'holidays')),
	CONSTRAINT "balance_corrections_amounts_ck" CHECK(typeof("balance_corrections"."from_amount") = 'integer' and typeof("balance_corrections"."to_amount") = 'integer'
  and ("balance_corrections"."side" = 'holidays' or ("balance_corrections"."from_amount" >= 0 and "balance_corrections"."to_amount" >= 0))),
	CONSTRAINT "balance_corrections_year_ck" CHECK(("balance_corrections"."side" = 'holidays' and typeof("balance_corrections"."holiday_year") = 'integer')
  or ("balance_corrections"."side" <> 'holidays' and "balance_corrections"."holiday_year" is null)),
	CONSTRAINT "balance_corrections_take_by_ck" CHECK("balance_corrections"."take_by" is null or ("balance_corrections"."side" = 'time_off' and "balance_corrections"."to_amount" > "balance_corrections"."from_amount")),
	CONSTRAINT "balance_corrections_reason_ck" CHECK(trim("balance_corrections"."reason") <> '')
);
--> statement-breakpoint
CREATE INDEX `balance_corrections_employment_idx` ON `balance_corrections` (`employment_id`);--> statement-breakpoint
CREATE TABLE `before_waitron` (
	`id` text PRIMARY KEY NOT NULL,
	`employment_id` text NOT NULL,
	`count_from` text,
	`worked_minutes` integer,
	`holiday_days` integer,
	`owed_minutes` integer,
	`owed_by` text,
	`created_by_person_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`employment_id`) REFERENCES `employments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "before_waitron_worked_ck" CHECK("before_waitron"."worked_minutes" is null or (typeof("before_waitron"."worked_minutes") = 'integer' and "before_waitron"."worked_minutes" >= 0)),
	CONSTRAINT "before_waitron_holidays_ck" CHECK("before_waitron"."holiday_days" is null or (typeof("before_waitron"."holiday_days") = 'integer' and "before_waitron"."holiday_days" >= 0)),
	CONSTRAINT "before_waitron_owed_ck" CHECK("before_waitron"."owed_minutes" is null or (typeof("before_waitron"."owed_minutes") = 'integer' and "before_waitron"."owed_minutes" >= 0)),
	CONSTRAINT "before_waitron_owed_by_ck" CHECK((coalesce("before_waitron"."owed_minutes", 0) > 0) = ("before_waitron"."owed_by" is not null))
);
--> statement-breakpoint
CREATE INDEX `before_waitron_employment_idx` ON `before_waitron` (`employment_id`);--> statement-breakpoint
CREATE TABLE `contract_revisions` (
	`person_id` text PRIMARY KEY NOT NULL,
	`revision` integer NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "contract_revisions_revision_ck" CHECK(typeof("contract_revisions"."revision") = 'integer' and "contract_revisions"."revision" >= 1)
);
--> statement-breakpoint
CREATE TABLE `employment_terms` (
	`id` text PRIMARY KEY NOT NULL,
	`employment_id` text NOT NULL,
	`starts_on` text NOT NULL,
	`full_time` integer NOT NULL,
	`minutes_per_week` integer NOT NULL,
	`profile_id` text,
	`pay_unit` text,
	`pay_amount` integer,
	`payments_per_year` integer,
	`extra_hour_pay` integer,
	`social_security_rate` integer,
	`pay_to_check` integer DEFAULT false NOT NULL,
	`differences` text DEFAULT '{}' NOT NULL,
	`created_by_person_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`employment_id`) REFERENCES `employments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`profile_id`) REFERENCES `rule_profiles`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "employment_terms_minutes_ck" CHECK(typeof("employment_terms"."minutes_per_week") = 'integer' and "employment_terms"."minutes_per_week" between 0 and 10080),
	CONSTRAINT "employment_terms_unit_ck" CHECK("employment_terms"."pay_unit" in ('hour', 'month', 'year')),
	CONSTRAINT "employment_terms_pay_ck" CHECK(("employment_terms"."pay_unit" is null and "employment_terms"."pay_amount" is null) or
      ("employment_terms"."pay_unit" is not null and typeof("employment_terms"."pay_amount") = 'integer' and "employment_terms"."pay_amount" > 0)),
	CONSTRAINT "employment_terms_payments_ck" CHECK(case when "employment_terms"."pay_unit" = 'month'
      then typeof("employment_terms"."payments_per_year") = 'integer' and "employment_terms"."payments_per_year" between 12 and 16
      else "employment_terms"."payments_per_year" is null end),
	CONSTRAINT "employment_terms_extras_ck" CHECK("employment_terms"."pay_amount" is not null or
      ("employment_terms"."extra_hour_pay" is null and "employment_terms"."social_security_rate" is null)),
	CONSTRAINT "employment_terms_rate_ck" CHECK("employment_terms"."social_security_rate" is null or
      (typeof("employment_terms"."social_security_rate") = 'integer' and "employment_terms"."social_security_rate" between 0 and 10000)),
	CONSTRAINT "employment_terms_extra_hour_ck" CHECK("employment_terms"."extra_hour_pay" is null or
      (typeof("employment_terms"."extra_hour_pay") = 'integer' and "employment_terms"."extra_hour_pay" >= 0))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `employment_terms_day_uq` ON `employment_terms` (`employment_id`,`starts_on`);--> statement-breakpoint
CREATE INDEX `employment_terms_profile_idx` ON `employment_terms` (`profile_id`);--> statement-breakpoint
CREATE TABLE `employments` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`start_date` text NOT NULL,
	`end_date` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "employments_dates_ck" CHECK("employments"."end_date" is null or "employments"."end_date" >= "employments"."start_date")
);
--> statement-breakpoint
CREATE INDEX `employments_person_idx` ON `employments` (`person_id`);--> statement-breakpoint
CREATE TABLE `pay_period_closures` (
	`id` text PRIMARY KEY NOT NULL,
	`node_id` text NOT NULL,
	`period_start` text NOT NULL,
	`period_end` text NOT NULL,
	`clock` text NOT NULL,
	`scheduled_close_at` text NOT NULL,
	`closed_at` text NOT NULL,
	`snapshot` text NOT NULL,
	`sequence_no` integer NOT NULL,
	`prev_closure_hash` text,
	`closure_hash` text NOT NULL,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "pay_period_closures_period_ck" CHECK("pay_period_closures"."period_end" > "pay_period_closures"."period_start"),
	CONSTRAINT "pay_period_closures_sequence_ck" CHECK("pay_period_closures"."sequence_no" > 0),
	CONSTRAINT "pay_period_closures_predecessor_ck" CHECK(("pay_period_closures"."sequence_no" = 1 and "pay_period_closures"."prev_closure_hash" is null)
  or ("pay_period_closures"."sequence_no" > 1 and "pay_period_closures"."prev_closure_hash" is not null)),
	CONSTRAINT "pay_period_closures_hash_ck" CHECK(length("pay_period_closures"."closure_hash") = 64 and "pay_period_closures"."closure_hash" not glob '*[^0-9A-F]*')
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pay_period_closures_chain_position_uq` ON `pay_period_closures` (`node_id`,`sequence_no`);--> statement-breakpoint
CREATE UNIQUE INDEX `pay_period_closures_period_uq` ON `pay_period_closures` (`period_start`,`period_end`);--> statement-breakpoint
CREATE TABLE `pay_period_settings` (
	`id` integer PRIMARY KEY DEFAULT 1 NOT NULL,
	`frequency` text DEFAULT 'monthly' NOT NULL,
	`anchor_date` text,
	CONSTRAINT "pay_period_settings_singleton_ck" CHECK("pay_period_settings"."id" = 1),
	CONSTRAINT "pay_period_settings_frequency_ck" CHECK("pay_period_settings"."frequency" in ('monthly', 'weekly', 'fortnightly')),
	CONSTRAINT "pay_period_settings_anchor_ck" CHECK(("pay_period_settings"."frequency" <> 'fortnightly' and "pay_period_settings"."anchor_date" is null)
    or ("pay_period_settings"."frequency" = 'fortnightly' and "pay_period_settings"."anchor_date" is not null
      and date("pay_period_settings"."anchor_date", '+0 days') is not null
      and date("pay_period_settings"."anchor_date", '+0 days') = "pay_period_settings"."anchor_date" and strftime('%w', "pay_period_settings"."anchor_date") = '1'))
);
--> statement-breakpoint
CREATE TABLE `payroll_additions` (
	`id` text PRIMARY KEY NOT NULL,
	`employment_id` text NOT NULL,
	`month` text NOT NULL,
	`kind` text NOT NULL,
	`minutes` integer,
	`days` integer,
	`holiday_year` integer,
	`answers_question` integer DEFAULT false NOT NULL,
	`removed_at` text,
	`removed_by_person_id` text,
	`created_by_person_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`employment_id`) REFERENCES `employments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`removed_by_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "payroll_additions_month_ck" CHECK("payroll_additions"."month" is strftime('%Y-%m-01', "payroll_additions"."month")),
	CONSTRAINT "payroll_additions_kind_ck" CHECK("payroll_additions"."kind" in ('hours', 'holidays')),
	CONSTRAINT "payroll_additions_amount_ck" CHECK(("payroll_additions"."kind" = 'hours' and typeof("payroll_additions"."minutes") = 'integer' and "payroll_additions"."minutes" > 0
    and "payroll_additions"."days" is null and "payroll_additions"."holiday_year" is null)
  or ("payroll_additions"."kind" = 'holidays' and typeof("payroll_additions"."days") = 'integer' and "payroll_additions"."days" > 0
    and typeof("payroll_additions"."holiday_year") = 'integer' and "payroll_additions"."minutes" is null)),
	CONSTRAINT "payroll_additions_answer_ck" CHECK("payroll_additions"."kind" = 'hours' or "payroll_additions"."answers_question" = 0),
	CONSTRAINT "payroll_additions_removed_ck" CHECK(("payroll_additions"."removed_at" is null) = ("payroll_additions"."removed_by_person_id" is null))
);
--> statement-breakpoint
CREATE INDEX `payroll_additions_employment_idx` ON `payroll_additions` (`employment_id`);--> statement-breakpoint
CREATE TABLE `payroll_months` (
	`employment_id` text NOT NULL,
	`month` text NOT NULL,
	`closure_id` text NOT NULL,
	`allowance_by_date` text NOT NULL,
	`extra_part_time_minutes` integer NOT NULL,
	`extra_full_time_minutes` integer NOT NULL,
	`changes_part_time_minutes` integer NOT NULL,
	`changes_full_time_minutes` integer NOT NULL,
	`created_at` text NOT NULL,
	PRIMARY KEY(`employment_id`, `month`),
	FOREIGN KEY (`employment_id`) REFERENCES `employments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`closure_id`) REFERENCES `pay_period_closures`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "payroll_months_month_ck" CHECK("payroll_months"."month" is strftime('%Y-%m-01', "payroll_months"."month")),
	CONSTRAINT "payroll_months_minutes_ck" CHECK(typeof("payroll_months"."extra_part_time_minutes") = 'integer' and typeof("payroll_months"."extra_full_time_minutes") = 'integer'
  and typeof("payroll_months"."changes_part_time_minutes") = 'integer' and typeof("payroll_months"."changes_full_time_minutes") = 'integer')
);
--> statement-breakpoint
CREATE INDEX `payroll_months_closure_idx` ON `payroll_months` (`closure_id`);--> statement-breakpoint
CREATE TABLE `person_limits` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`kind` text NOT NULL,
	`weekdays` text NOT NULL,
	`starts_at` text,
	`ends_at` text,
	`from_date` text,
	`until_date` text,
	`created_by_person_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "person_limits_kind_ck" CHECK("person_limits"."kind" in ('cannot', 'works_only', 'prefers_not', 'prefers')),
	CONSTRAINT "person_limits_times_ck" CHECK(case when "person_limits"."starts_at" is null then "person_limits"."ends_at" is null else "person_limits"."ends_at" is not null and "person_limits"."ends_at" <> "person_limits"."starts_at" end),
	CONSTRAINT "person_limits_dates_ck" CHECK("person_limits"."until_date" >= "person_limits"."from_date")
);
--> statement-breakpoint
CREATE INDEX `person_limits_person_idx` ON `person_limits` (`person_id`);--> statement-breakpoint
CREATE TABLE `roster_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`period_start` text NOT NULL,
	`period_end` text NOT NULL,
	`published_at` text,
	`published_by_person_id` text,
	`status` text DEFAULT 'draft' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`published_by_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "roster_versions_period_ck" CHECK("roster_versions"."period_end" >= "roster_versions"."period_start"),
	CONSTRAINT "roster_versions_publish_shape_ck" CHECK(("roster_versions"."status" = 'draft') = ("roster_versions"."published_at" is null)),
	CONSTRAINT "roster_versions_status_ck" CHECK("roster_versions"."status" in ('draft', 'published', 'superseded'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `roster_versions_published_period_uq` ON `roster_versions` (`period_start`,`period_end`) WHERE "roster_versions"."status" = 'published';--> statement-breakpoint
CREATE TABLE `rule_profile_versions` (
	`id` text PRIMARY KEY NOT NULL,
	`profile_id` text NOT NULL,
	`starts_on` text NOT NULL,
	`figures` text NOT NULL,
	`created_by_person_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`profile_id`) REFERENCES `rule_profiles`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rule_profile_versions_day_uq` ON `rule_profile_versions` (`profile_id`,`starts_on`);--> statement-breakpoint
CREATE TABLE `rule_profiles` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`name_folded` text NOT NULL,
	`revision` integer DEFAULT 1 NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "rule_profiles_revision_ck" CHECK(typeof("rule_profiles"."revision") = 'integer' and "rule_profiles"."revision" >= 1)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `rule_profiles_name_folded_uq` ON `rule_profiles` (`name_folded`);--> statement-breakpoint
CREATE TABLE `shift_swaps` (
	`id` text PRIMARY KEY NOT NULL,
	`requested_by_person_id` text NOT NULL,
	`from_shift_id` text NOT NULL,
	`to_person_id` text,
	`request_id` text,
	`to_shift_id` text,
	`status` text DEFAULT 'requested' NOT NULL,
	`decided_by_person_id` text,
	`decline_reason` text,
	`decided_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`requested_by_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`to_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`from_shift_id`) REFERENCES `shifts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`to_shift_id`) REFERENCES `shifts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`decided_by_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "shift_swaps_status_ck" CHECK("shift_swaps"."status" in ('requested', 'accepted', 'approved', 'rejected'))
);
--> statement-breakpoint
CREATE INDEX `shift_swaps_from_shift_idx` ON `shift_swaps` (`from_shift_id`);--> statement-breakpoint
CREATE INDEX `shift_swaps_requested_by_person_idx` ON `shift_swaps` (`requested_by_person_id`);--> statement-breakpoint
CREATE INDEX `shift_swaps_to_person_idx` ON `shift_swaps` (`to_person_id`);--> statement-breakpoint
CREATE TABLE `shift_templates` (
	`id` text PRIMARY KEY NOT NULL,
	`label` text NOT NULL,
	`weekday` integer NOT NULL,
	`starts_minute` integer NOT NULL,
	`ends_minute` integer NOT NULL,
	`created_at` text NOT NULL,
	CONSTRAINT "shift_templates_label_ck" CHECK(length("shift_templates"."label") > 0),
	CONSTRAINT "shift_templates_weekday_ck" CHECK("shift_templates"."weekday" between 0 and 6),
	CONSTRAINT "shift_templates_starts_minute_ck" CHECK("shift_templates"."starts_minute" between 0 and 1440),
	CONSTRAINT "shift_templates_ends_minute_ck" CHECK("shift_templates"."ends_minute" between 0 and 1440)
);
--> statement-breakpoint
CREATE TABLE `shifts` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`starts_at` text NOT NULL,
	`starts_offset_minutes` integer NOT NULL,
	`ends_at` text NOT NULL,
	`ends_offset_minutes` integer NOT NULL,
	`setup_minutes` integer DEFAULT 0 NOT NULL,
	`setup_note` text,
	`cleanup_minutes` integer DEFAULT 0 NOT NULL,
	`cleanup_note` text,
	`roster_version_id` text NOT NULL,
	`staff_role_id` text,
	`department_id` text,
	`station_id` text,
	`announced_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`roster_version_id`) REFERENCES `roster_versions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`staff_role_id`) REFERENCES `staff_roles`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`station_id`) REFERENCES `kitchen_stations`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "shifts_one_area_ck" CHECK(("shifts"."staff_role_id" is null and "shifts"."department_id" is null and "shifts"."station_id" is null) or
        ("shifts"."staff_role_id" is not null and ("shifts"."department_id" is null) <> ("shifts"."station_id" is null))),
	CONSTRAINT "shifts_starts_offset_ck" CHECK("shifts"."starts_offset_minutes" between -840 and 840),
	CONSTRAINT "shifts_ends_offset_ck" CHECK("shifts"."ends_offset_minutes" between -840 and 840),
	CONSTRAINT "shifts_interval_ck" CHECK("shifts"."ends_at" > "shifts"."starts_at")
);
--> statement-breakpoint
CREATE INDEX `shifts_person_starts_idx` ON `shifts` (`person_id`,`starts_at`);--> statement-breakpoint
CREATE INDEX `shifts_roster_version_idx` ON `shifts` (`roster_version_id`);--> statement-breakpoint
CREATE TABLE `staff_activity` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`business_day` text NOT NULL,
	`shift_key` text NOT NULL,
	`shift_start_at` text,
	`shift_end_at` text,
	`first_at` text NOT NULL,
	`last_at` text NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "staff_activity_bounds_ck" CHECK("staff_activity"."first_at" <= "staff_activity"."last_at")
);
--> statement-breakpoint
CREATE UNIQUE INDEX `staff_activity_person_shift_uq` ON `staff_activity` (`person_id`,`shift_key`);--> statement-breakpoint
CREATE INDEX `staff_activity_day_idx` ON `staff_activity` (`business_day`,`person_id`);--> statement-breakpoint
CREATE TABLE `time_entries` (
	`id` text PRIMARY KEY NOT NULL,
	`person_id` text NOT NULL,
	`node_id` text NOT NULL,
	`entry_kind` text NOT NULL,
	`event_at` text NOT NULL,
	`event_offset_minutes` integer NOT NULL,
	`captured_by_source` text NOT NULL,
	`captured_by_device_id` text,
	`recorded_by_person_id` text,
	`recorded_at` text NOT NULL,
	`corrects_entry_id` text,
	`correction_reason` text,
	`correction_status` text,
	`correction_actor_id` text,
	`self_approved` integer DEFAULT false NOT NULL,
	`author_kind` text,
	`correction_direction` text,
	`missing_entry_kind` text,
	`responds_to_entry_id` text,
	`pay_period_closure_id` text,
	`approval_digest` text,
	`entry_hash` text NOT NULL,
	`prev_entry_hash` text,
	`sequence_no` integer NOT NULL,
	`is_first_entry` integer NOT NULL,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`captured_by_device_id`) REFERENCES `devices`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`recorded_by_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`node_id`) REFERENCES `nodes`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`corrects_entry_id`) REFERENCES `time_entries`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`correction_actor_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`responds_to_entry_id`) REFERENCES `time_entries`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`responds_to_entry_id`,`person_id`) REFERENCES `time_entries`(`id`,`person_id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`pay_period_closure_id`) REFERENCES `pay_period_closures`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "time_entries_author_kind_ck" CHECK("time_entries"."author_kind" is null or "time_entries"."author_kind" in ('worker','manager','automatic')),
	CONSTRAINT "time_entries_correction_direction_ck" CHECK("time_entries"."correction_direction" is null or "time_entries"."correction_direction" in ('worker_request','manager_proposal')),
	CONSTRAINT "time_entries_missing_entry_kind_ck" CHECK("time_entries"."missing_entry_kind" is null or "time_entries"."missing_entry_kind" in ('in','out','break_start','break_end')),
	CONSTRAINT "time_entries_author_ck" CHECK(coalesce(("time_entries"."author_kind" = 'automatic' and "time_entries"."recorded_by_person_id" is null)
      or ("time_entries"."author_kind" is null and "time_entries"."recorded_by_person_id" is not null)
      or ("time_entries"."author_kind" in ('worker','manager') and "time_entries"."recorded_by_person_id" is not null), 0)),
	CONSTRAINT "time_entries_event_offset_ck" CHECK("time_entries"."event_offset_minutes" between -840 and 840),
	CONSTRAINT "time_entries_correction_shape_ck" CHECK(("time_entries"."author_kind" is null and "time_entries"."correction_direction" is null
          and "time_entries"."missing_entry_kind" is null and "time_entries"."responds_to_entry_id" is null
          and "time_entries"."pay_period_closure_id" is null
          and "time_entries"."entry_kind" not in ('confirmation','day_approval')
          and (("time_entries"."corrects_entry_id" is null and "time_entries"."correction_reason" is null
            and "time_entries"."correction_status" is null and "time_entries"."correction_actor_id" is null)
            or ("time_entries"."corrects_entry_id" is not null and "time_entries"."correction_reason" is not null
            and "time_entries"."correction_status" is not null and "time_entries"."correction_actor_id" is not null)))
        or ("time_entries"."entry_kind" in ('in','out','break_start','break_end')
          and "time_entries"."corrects_entry_id" is null and "time_entries"."correction_reason" is null
          and "time_entries"."correction_status" is null and "time_entries"."correction_actor_id" is null
          and "time_entries"."correction_direction" is null and "time_entries"."missing_entry_kind" is null
          and "time_entries"."responds_to_entry_id" is null and "time_entries"."pay_period_closure_id" is null)
        or ("time_entries"."entry_kind" = 'confirmation' and "time_entries"."responds_to_entry_id" is not null
          and "time_entries"."author_kind" is not null
          and (("time_entries"."author_kind" = 'worker' and "time_entries"."pay_period_closure_id" is null)
            or ("time_entries"."author_kind" = 'automatic' and "time_entries"."pay_period_closure_id" is not null))
          and "time_entries"."corrects_entry_id" is null and "time_entries"."correction_reason" is null
          and "time_entries"."correction_status" is null and "time_entries"."correction_actor_id" is null
          and "time_entries"."correction_direction" is null and "time_entries"."missing_entry_kind" is null)
        or ("time_entries"."entry_kind" = 'correction' and "time_entries"."correction_reason" is not null
          and "time_entries"."correction_status" is not null and "time_entries"."correction_actor_id" is not null
          and "time_entries"."pay_period_closure_id" is null
          and (("time_entries"."corrects_entry_id" is not null and "time_entries"."missing_entry_kind" is null)
            or ("time_entries"."corrects_entry_id" is null and "time_entries"."missing_entry_kind" is not null
              and "time_entries"."correction_direction" is not null and "time_entries"."author_kind" is not null)))
        or ("time_entries"."entry_kind" = 'day_approval' and "time_entries"."author_kind" is 'manager'
          and "time_entries"."corrects_entry_id" is null and "time_entries"."correction_reason" is null
          and "time_entries"."correction_status" is null and "time_entries"."correction_actor_id" is null
          and "time_entries"."correction_direction" is null and "time_entries"."missing_entry_kind" is null
          and "time_entries"."responds_to_entry_id" is null and "time_entries"."pay_period_closure_id" is null
          and "time_entries"."self_approved" = ("time_entries"."recorded_by_person_id" = "time_entries"."person_id"))),
	CONSTRAINT "time_entries_approval_digest_ck" CHECK(("time_entries"."entry_kind" = 'day_approval') = ("time_entries"."approval_digest" is not null)
        and ("time_entries"."approval_digest" is null or
          (length("time_entries"."approval_digest") = 64 and "time_entries"."approval_digest" not glob '*[^0-9A-F]*'))),
	CONSTRAINT "time_entries_entry_hash_ck" CHECK(length("time_entries"."entry_hash") = 64 and "time_entries"."entry_hash" not glob '*[^0-9A-F]*'),
	CONSTRAINT "time_entries_sequence_no_ck" CHECK("time_entries"."sequence_no" > 0),
	CONSTRAINT "time_entries_chaining_ck" CHECK(("time_entries"."is_first_entry" and "time_entries"."prev_entry_hash" is null)
          or (not "time_entries"."is_first_entry" and "time_entries"."prev_entry_hash" is not null)),
	CONSTRAINT "time_entries_event_at_second_ck" CHECK("time_entries"."event_at" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].000Z'),
	CONSTRAINT "time_entries_recorded_at_second_ck" CHECK("time_entries"."recorded_at" glob '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]T[0-9][0-9]:[0-9][0-9]:[0-9][0-9].000Z'),
	CONSTRAINT "time_entries_entry_kind_ck" CHECK("time_entries"."entry_kind" in ('in', 'out', 'break_start', 'break_end', 'correction', 'confirmation', 'day_approval')),
	CONSTRAINT "time_entries_captured_by_source_ck" CHECK("time_entries"."captured_by_source" in ('device', 'dashboard', 'fiscal_filing', 'payment_check', 'kitchen_timer', 'demo_seed', 'readiness_test', 'operator_script', 'business_day_close', 'handover_return')),
	CONSTRAINT "time_entries_captured_by_source_device_ck" CHECK(("time_entries"."captured_by_source" = 'device') = ("time_entries"."captured_by_device_id" is not null)),
	CONSTRAINT "time_entries_correction_status_ck" CHECK("time_entries"."correction_status" in ('requested', 'approved', 'declined', 'disputed'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `time_entries_person_entry_uq` ON `time_entries` (`id`,`person_id`);--> statement-breakpoint
CREATE INDEX `time_entries_person_event_idx` ON `time_entries` (`person_id`,`event_at`);--> statement-breakpoint
CREATE INDEX `time_entries_person_chain_idx` ON `time_entries` (`person_id`,`node_id`,`sequence_no`);--> statement-breakpoint
CREATE INDEX `time_entries_corrects_entry_idx` ON `time_entries` (`corrects_entry_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `time_entries_chain_position_uq` ON `time_entries` (`node_id`,`sequence_no`);--> statement-breakpoint
CREATE TABLE `time_off_choices` (
	`id` text PRIMARY KEY NOT NULL,
	`employment_id` text NOT NULL,
	`month` text NOT NULL,
	`created_by_person_id` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`employment_id`) REFERENCES `employments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`created_by_person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "time_off_choices_month_ck" CHECK("time_off_choices"."month" is strftime('%Y-%m-01', "time_off_choices"."month"))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `time_off_choices_month_uq` ON `time_off_choices` (`employment_id`,`month`);--> statement-breakpoint
CREATE TABLE `tip_assignments` (
	`entry_id` text PRIMARY KEY NOT NULL,
	`changes` text NOT NULL,
	FOREIGN KEY (`entry_id`) REFERENCES `time_entries`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE `tip_members` (
	`department_id` text NOT NULL,
	`person_id` text NOT NULL,
	`starts_on` text NOT NULL,
	`ends_before` text,
	PRIMARY KEY(`department_id`, `person_id`, `starts_on`),
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`person_id`) REFERENCES `persons`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "tip_members_range_ck" CHECK("tip_members"."ends_before" is null or "tip_members"."ends_before" > "tip_members"."starts_on")
);
--> statement-breakpoint
CREATE TABLE `tip_openings` (
	`department_id` text NOT NULL,
	`business_day` text NOT NULL,
	`ranges` text,
	PRIMARY KEY(`business_day`, `department_id`),
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE `tip_rules` (
	`department_id` text NOT NULL,
	`starts_on` text NOT NULL,
	`method` text NOT NULL,
	PRIMARY KEY(`department_id`, `starts_on`),
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "tip_rules_method_ck" CHECK("tip_rules"."method" in ('hours', 'equal', 'own'))
);
--> statement-breakpoint
CREATE TABLE `staffing_blocks` (
	`id` text PRIMARY KEY NOT NULL,
	`day_id` text NOT NULL,
	`staff_role_id` text NOT NULL,
	`headcount` integer NOT NULL,
	`starts_at` text NOT NULL,
	`ends_at` text NOT NULL,
	`setup_minutes` integer,
	`setup_note` text,
	`cleanup_minutes` integer,
	`cleanup_note` text,
	FOREIGN KEY (`day_id`) REFERENCES `staffing_days`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`staff_role_id`) REFERENCES `staff_roles`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "staffing_blocks_headcount_ck" CHECK("staffing_blocks"."headcount" between 1 and 50),
	CONSTRAINT "staffing_blocks_step_ck" CHECK(substr("staffing_blocks"."starts_at", 4, 2) in ('00', '15', '30', '45') and substr("staffing_blocks"."ends_at", 4, 2) in ('00', '15', '30', '45'))
);
--> statement-breakpoint
CREATE INDEX `staffing_blocks_day_idx` ON `staffing_blocks` (`day_id`,`starts_at`);--> statement-breakpoint
CREATE TABLE `staffing_days` (
	`id` text PRIMARY KEY NOT NULL,
	`department_id` text,
	`station_id` text,
	`season_id` text,
	`weekday` integer,
	`special_day_date_id` text,
	FOREIGN KEY (`department_id`) REFERENCES `departments`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`station_id`) REFERENCES `kitchen_stations`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`season_id`) REFERENCES `seasons`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`special_day_date_id`) REFERENCES `special_day_dates`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "staffing_days_one_area_ck" CHECK(("staffing_days"."department_id" is null) <> ("staffing_days"."station_id" is null)),
	CONSTRAINT "staffing_days_one_day_ck" CHECK(("staffing_days"."season_id" is null) <> ("staffing_days"."special_day_date_id" is null) and ("staffing_days"."season_id" is null) = ("staffing_days"."weekday" is null)),
	CONSTRAINT "staffing_days_weekday_ck" CHECK("staffing_days"."weekday" is null or "staffing_days"."weekday" between 0 and 6)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `staffing_days_department_season_key` ON `staffing_days` (`department_id`,`season_id`,`weekday`) WHERE "staffing_days"."department_id" is not null and "staffing_days"."season_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `staffing_days_department_date_key` ON `staffing_days` (`department_id`,`special_day_date_id`) WHERE "staffing_days"."department_id" is not null and "staffing_days"."special_day_date_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `staffing_days_station_season_key` ON `staffing_days` (`station_id`,`season_id`,`weekday`) WHERE "staffing_days"."station_id" is not null and "staffing_days"."season_id" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX `staffing_days_station_date_key` ON `staffing_days` (`station_id`,`special_day_date_id`) WHERE "staffing_days"."station_id" is not null and "staffing_days"."special_day_date_id" is not null;