/** What a configuration file holds, field by field, and what going live copies inside one box beyond
 * it. `transferred-fields.test.ts` reads it. */

const columns = (names: string): readonly string[] => names.trim().split(/\s+/);

/** The columns that move, of each table the file carries. The others are in the table's `omit`. */
export const MOVING_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  adjustment_reasons: columns(`
    id name names kind actions max_percent max_amount note_required position created_at`),
  booking_paint_blocks: columns(`id day_id profile_id starts_at ends_at`),
  booking_paint_days: columns(`id department_id season_id weekday special_day_date_id`),
  booking_profiles: columns(`
    id department_id name colour arrivals largest_party zones accept`),
  categories: columns(`id name created_at updated_at parent_id color`),
  convenio_config: columns(`
    id working_days_per_week overtime_model reference_period_days compensation_window_days
    daily_target_minutes max_weekly_minutes min_inter_shift_rest_minutes
    max_ordinary_daily_minutes break_threshold_minutes min_break_minutes weekly_rest_minutes
    annual_overtime_cap_hours night_window_start_minute night_window_end_minute
    night_premium_pct split_shift_premium breaks_count_as_worked split_min_segment_minutes
    split_max_segment_minutes split_min_gap_minutes continuous_paid_break_minutes created_at`),
  custom_themes: columns(`
    id name name_key in_use theme logo_light_image logo_dark_image updated_at`),
  customer_menu_styles: columns(`
    id name name_key is_default appearance logo_image heading_font_hash text_font_hash
    updated_at`),
  department_transfer_destinations: columns(`source_department_id destination_department_id`),
  departments: columns(`
    id name trading_name is_default active no_order_warn_minutes quiet_warn_minutes
    needs_clearing phone_orders phone_payment approve_every_order approval_dishes approval_cents
    late_send_needs_manager paid_when collection_number
    print_trading_name dining dining_starts_as transfer_desk_profile_id operation_description
    receipt_text receipt_logo_image_id receipt_logo_rasters receipt_updated_at
    estimated_margin_bp created_at`),
  device_profile_admission_roles: columns(`device_profile_id staff_role_id`),
  device_profiles: columns(`
    id name form_factor starter capabilities inactivity_timeout_seconds starting_screen
    order_department_id order_starting_zone_id order_zone_ids printer_lists kitchen_views
    created_at updated_at retired_at`),
  dining_tables: columns(`id label short_name zone_id created_at plan_table_id`),
  employments: columns(`
    id person_id start_date end_date
    created_at`),
  rule_profiles: columns(`id name name_folded revision created_at`),
  rule_profile_versions: columns(`id profile_id starts_on figures created_at`),
  employment_terms: columns(`
    id employment_id starts_on full_time minutes_per_week profile_id differences created_at
    pay_unit pay_amount payments_per_year extra_hour_pay social_security_rate pay_to_check`),
  before_waitron: columns(`
    id employment_id count_from worked_minutes holiday_days owed_minutes owed_by created_at`),
  person_limits: columns(`
    id person_id kind weekdays starts_at ends_at from_date until_date created_at`),
  extra_list_items: columns(`id list_id product_id sort max_quantity preselected price portion`),
  extra_lists: columns(`id name customer_name kitchen_name min_picks max_picks sort active`),
  floor_plan_placements: columns(`id plan_id plan_table_id x y width height shape rotation`),
  floor_plan_sets: columns(`id department_id name is_default`),
  table_types: columns(`id department_id name seats lost_per_side`),
  floor_plan_tables: columns(`id zone_id label short_name type_id seats fixed part_of_table_id`),
  floor_plans: columns(`id zone_id set_id revision saved_at`),
  floor_zones: columns(`
    id name active created_at department_id is_counter_default order_start
    paid_when collection_number phone_payment approve_every_order table_pay_first table_ordering`),
  kitchen_courses: columns(`
    id name customer_names starter_key display_order held_until_fired fire_any_time
    warn_minutes active created_at`),
  kitchen_stations: columns(`
    id name warm_after_minutes overdue_after_minutes forgotten_after_minutes
    ready_warning_after_minutes is_default active shows_rest_of_order print_moved_slips colour
    ticket_grouping print_held_work bump_mode changes_after_sending waits_for_pass printer_ids
    created_at when_closed_sends_to_station_id`),
  media_blobs: columns(`hash format bytes`),
  media_fonts: columns(`hash name bytes`),
  media_images: columns(`
    id filename names created_at updated_at original_hash source_hash focus_x focus_y zoom
    revision original_filename width height`),
  menu_item_variant_overrides: columns(`menu_item_id product_id variant_id price`),
  menu_items: columns(`id menu_id product_id gross_price`),
  menu_periods: columns(`
    id department_id name colour menu_id floor_plan_set_id online_menu zone_menus
    staff_menu_ids last_orders`),
  menu_releases: columns(`version_id menu_id state activates_at cancelled_at cancelled_by`),
  menu_version_images: columns(`version_id filename`),
  menu_versions: columns(`id menu_id number document content_hash created_at created_by`),
  menus: columns(`
    id name active is_default created_at updated_at home_order online_photos
    customer_menu_style_id customer_print_preferences kind set_price`),
  opening_hours: columns(`
    id department_id zone_id season_id weekday special_day_date_id kind period_id starts_at
    ends_at`),
  option_labels: columns(`id list_id name customer_name kitchen_name available sort is_default`),
  option_lists: columns(`id name customer_name kitchen_name sort active`),
  pay_period_settings: columns(`id frequency anchor_date`),
  person_roles: columns(`person_id role_id`),
  person_staff_roles: columns(`person_id staff_role_id`),
  persons: columns(`
    id display_name display_name_folded first_names last_names telephone locale email
    email_folded status created_at`),
  printers: columns(`
    id kind name transport local_key host port poll_id paper_width resolution has_cash_drawer
    portable picks_up_receipts picks_up_payment_slips resource_path document_format
    supported_formats media resolution_dpi active deleted_at`),
  product_modifiers: columns(`id product_id sort extra_list_id option_list_id`),
  product_takeaway_vat_rates: columns(`id product_id starts_on rate`),
  products: columns(`
    id parent_id variant_order category_id course_id name customer_name description
    kitchen_name dietary_declarations unit_id unit_price active available ordering image color
    allergens diet_override created_at updated_at`),
  roles: columns(`id built_in_key name name_folded permissions created_at`),
  routing_cell_periods: columns(`id cell_id period_id station_id no_preparation`),
  routing_cells: columns(`
    id category_id product_id zone_id station_id no_preparation no_category`),
  seasons: columns(`id name starts_on colour`),
  section_members: columns(`
    id section_id position product_id child_section_id missing_name show_as_folder
    folder_names folder_image folder_image_fixed folder_color folder_color_fixed`),
  sections: columns(`id internal_name names role owner_menu_id image color`),
  set_menu_line_courses: columns(`line_id course_id`),
  set_menu_lines: columns(`id menu_id position count`),
  set_menu_variant_exclusions: columns(`menu_item_id product_id variant_id`),
  tip_rules: columns(`department_id starts_on method`),
  tip_members: columns(`department_id person_id starts_on ends_before`),
  shift_templates: columns(`id label weekday starts_minute ends_minute created_at`),
  special_day_dates: columns(`id special_day_id date closed_all_day holiday_name`),
  special_days: columns(`id name repeats_yearly`),
  staff_roles: columns(`id name colour works_in_department_ids works_in_station_ids hidden_at`),
  staffing_blocks: columns(`id day_id staff_role_id headcount starts_at ends_at`),
  staffing_days: columns(`id department_id station_id season_id weekday special_day_date_id`),
  units: columns(`
    id seed_key staff_name staff_abbreviation name abbreviation precision hardware_unit
    measure`),
};

/** The tables a file leaves behind, by reason. One a module classifies `ledger` or `local` stays too,
 * and is not listed. */
export const TABLES_THAT_STAY: Readonly<Record<string, readonly string[]>> = {
  "a record of what happened, which a new venue starts without": columns(`
    day_reports incidents invoice_deliveries reconciliation_runs returned_rows`),
  "the fiscal declaration and invoice names, which belong to one installation": columns(`
    declaraciones_responsables invoice_series`),
  "a booking, a visit, or an open bill or order": columns(`
    allergy_line_ticks bill_departures bill_discounts bill_ordered_periods bill_set_menu_copies
    booking_tables bookings collection_schedule department_transfer_requests floor_reset_tables guest_table_orders
    handover_return_batches kitchen_notices line_service_cancellations order_amendments
    order_draft_lines order_drafts order_events order_group_hold_stations order_groups
    order_kitchen_notes parties party_allergy_guests party_tables service_commands table_merges
    ticket_item_moves working_order_lines working_orders`),
  "working time, leave and rotas": columns(`
    absences attendance_days attendance_questions roster_versions shift_swaps shifts
    staff_activity tip_assignments tip_openings`),
  "a count of saves, so that two people's saves clash": columns(`contract_revisions`),
  "what was decided about hours that stay behind": columns(`
    balance_corrections payroll_additions payroll_months time_off_choices`),
  "a device, card reader or print agent, connected again to the new box": columns(`
    card_readers device_approved_profiles devices print_agents till_sessions`),
  "a sign-in, or what proves one": columns(`
    account_actions dashboard_sessions password_reset_attempts recovery_codes sign_in_challenges
    webauthn_credentials`),
  "a secret or a key": columns(`master_keys`),
  "the venue's environment and its boxes": columns(`deployment node_membership nodes`),
  "work waiting to be done, or a record of it": columns(`
    content_suggestion_jobs content_suggestions kitchen_print_job_lines kitchen_print_jobs
    outgoing_mail print_jobs`),
  "written by setup from the file's own venue fields": columns(`day_cutover_changes taxpayer`),
  "its documents are listed one by one in SETTINGS": columns(`settings`),
};

/** The only tables a same-box copy may bring beyond the file's, with the columns that come. The
 * others are in the table's `omit`. A table added here can reach a live restaurant: never a sale, a
 * fiscal record, the box's identity or `settings` whole. */
export const BOX_TABLES: Readonly<Record<string, readonly string[]>> = {
  absences: columns(`
    id person_id absence_kind starts_on ends_on status note decline_reason decided_by_person_id decided_at
    created_at`),
  account_actions: columns(`
    id person_id purpose code_hash code_expires_at code_attempts created_at expires_at used_at`),
  card_readers: columns(`
    id provider provider_ref name held_by_device_id prints_own_slip_automatically created_at
    disabled_at unpaired_at deleted_at`),
  contract_revisions: columns(`person_id revision`),
  dashboard_sessions: columns(`
    id token_hash person_id created_at last_seen_at ended_at reset_passkey_offer
    proved_at proof_method outside_address`),
  device_approved_profiles: columns(`device_id device_profile_id starting_zone_id zone_ids`),
  devices: columns(`
    id device_profile_id receipt_printer_id payment_slip_printer_id cash_drawer_printer_id
    invoice_printer_id card_reader_id label token_hash active deleted_at enrolled_at
    made_here_station_ids invoice_revision`),
  print_agents: columns(`id name host setup_url setup_port node_id token_hash active enrolled_at`),
  recovery_codes: columns(`id person_id code_hash created_at used_at`),
  roster_versions: columns(`
    id period_start period_end published_at published_by_person_id status created_at`),
  shift_swaps: columns(`
    id requested_by_person_id from_shift_id to_person_id to_shift_id status decline_reason decided_by_person_id
    decided_at created_at`),
  shifts: columns(`
    id person_id starts_at starts_offset_minutes ends_at ends_offset_minutes roster_version_id
    staff_role_id department_id station_id announced_at created_at`),
  venue_credentials: columns(`purpose ciphertext iv auth_tag key_version updated_at`),
  webauthn_credentials: columns(`
    id person_id credential_id public_key counter transports aaguid created_at last_used_at outside_address`),
};

/** The columns a same-box copy brings of those the file leaves out of a table it carries. */
export const BOX_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  before_waitron: columns(`created_by_person_id`),
  device_profiles: columns(`card_readers`),
  dining_tables: columns(`order_code_generation order_code_hash`),
  departments: columns(`order_device_ids`),
  employment_terms: columns(`created_by_person_id`),
  floor_zones: columns(`order_device_ids`),
  person_limits: columns(`created_by_person_id`),
  persons: columns(`
    pin_hash password_hash totp_secret email_verified_at google_subject passkey_offered_at
    outside_passkey_offers outside_failures last_login_step`),
  printers: columns(`poll_token_hash agent_id held_by_device_id held_at`),
  rule_profile_versions: columns(`created_by_person_id`),
};

/** `emptied` moves too, but a choice naming a row that stays behind arrives empty. `box` stays out of
 * the file, and only a same-box copy brings it. */
export type FieldFate = readonly ["moves" | "stays" | "emptied" | "box", reason: string];

const all = (fate: FieldFate[0], reason: string, names: string): Record<string, FieldFate> =>
  Object.fromEntries(columns(names).map((name) => [name, [fate, reason]]));

const SETUP = "setup writes it from the file's own venue fields";
const APART = "the file holds it in a field of its own";

/** Every field of every settings document. An optional field is seen only when it is listed. */
export const SETTINGS: Readonly<Record<string, Readonly<Record<string, FieldFate>>>> = {
  venue: {
    ...all(
      "moves",
      SETUP,
      `name fiscalTerritory invoiceLocales addressLine1 addressLine2 postalCode city province`,
    ),
    ...all(
      "moves",
      APART,
      `privacyNoticeUrl privacyEmail contentLanguages defaultContentLanguage holidayArea`,
    ),
    bankAccount: ["moves", `${APART}; it is saved only for the same tax ID`],
    preparation: ["stays", "the import writes the practice box's menu addresses from the file"],
    skippedMenus: ["stays", "the menus one box's connection to Cloud left unpublished"],
    cloudVenueId: ["stays", "the connection to Cloud belongs to one box"],
    streamId: ["stays", "the continuous copy's name belongs to one box"],
    staffLanguage: ["box", "the language the venue's starter names were written in"],
  },
  business_day: { timeZone: ["moves", SETUP] },
  equipment_not_needed: all("moves", "a venue choice", "printers readers"),
  venue_printers: all("emptied", "printers keep their ids", "receiptPrinterId invoicePrinterId"),
  department_printers: {
    receiptPrinterIds: ["emptied", "printers and departments keep their ids"],
  },
  collection: {
    enabled: ["emptied", "switched off when its zone stays behind"],
    zoneId: ["emptied", "zones keep their ids"],
    ...all("moves", "a choice", "preparationMinutes intervalMinutes limit"),
  },
  online_booking: all(
    "emptied",
    "a department left behind takes its entry with it",
    "enabled address opens lastBookingMinutes lastChangeMinutes lateMinutes message",
  ),
  collection_pause: all("stays", "a pause is working state", "paused until"),
  menu: {
    ...all("moves", "a choice", "defaultTakeawayVatRate defaultColor"),
    starterUnitsCreated: ["moves", "the units move"],
  },
  adjustments: { maxBillComp: ["moves", "a choice"] },
  workforce: {
    socialSecurityBasisPoints: ["moves", "restricted to pay holders"],
    break: ["moves", "a choice"],
    closeGraceDays: ["moves", "a choice"],
  },
  payments: {
    providers: ["box", "card providers are connected again on a new box"],
    ...all("moves", "a choice", "tipsEnabled tipRates"),
    otherCardMachines: ["moves", "standalone machines need no connection"],
  },
  mail: { from: ["box", "the mail server is set up again on a new box"] },
  backup: all("box", "a box's own copies, and where they go", "archive stream"),
  backup_watch: all("stays", "the box it watches, and when its copies last worked", "box places"),
  still_to_do: all("stays", "Each live restaurant has its own setup tasks", "dismissed hadStripe"),
  cloud_error_reports: all("stays", "Live setup asks for its own choice", "enabled"),
  guest_mail: all("moves", "the venue’s collection messages", "ready receipt"),
  daily_report_mail: all(
    "box",
    "a new box has no mail server until one is set up",
    "enabled recipientIds",
  ),
  recovery_pack: all(
    "stays",
    "a pack describes the venue that printed it",
    "number madeAt madeBy cloudQr masterKeyPack copiesDigest pending carriedKey",
  ),
  modules: { modules: ["box", "setup switches modules on for the new venue"] },
};

/** Documents that do not transfer, whose moving fields the file holds elsewhere. */
export const CARRIED_APART: readonly string[] = ["venue", "business_day"];

/** Fields that tie Cloud or a backup to one box. Marking one as moving is refused. */
export const NEVER_MOVE: readonly string[] = ["venue.cloudVenueId", "venue.streamId"];
