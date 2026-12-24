/** What a configuration file holds, field by field. `transferred-fields.test.ts` reads it. */

const columns = (names: string): readonly string[] => names.trim().split(/\s+/);

/** The columns that move, of each table the file carries. The others are in the table's `omit`. */
export const MOVING_COLUMNS: Readonly<Record<string, readonly string[]>> = {
  adjustment_reasons: columns(`
    id name names kind actions max_percent max_amount note_required position created_at`),
  availability: columns(`
    id person_id weekday available_from_minute available_to_minute effective_from effective_to
    created_at`),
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
    needs_clearing late_send_needs_manager order_start paid_when collection_number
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
    id person_id contracted_minutes_per_week contract_type start_date end_date pay_rate
    created_at`),
  extra_list_items: columns(`id list_id product_id sort max_quantity preselected price portion`),
  extra_lists: columns(`id name customer_name kitchen_name min_picks max_picks sort active`),
  floor_plan_placements: columns(`id plan_id plan_table_id x y width height shape rotation`),
  floor_plan_sets: columns(`id department_id name is_default`),
  floor_plan_tables: columns(`id zone_id label short_name seats fixed part_of_table_id`),
  floor_plans: columns(`id zone_id set_id revision saved_at`),
  floor_zones: columns(`
    id name display_order active created_at department_id is_counter_default order_start
    paid_when collection_number table_pay_first table_ordering`),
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

/** The tables of a new database that the file does not carry. */
export const TABLES_THAT_STAY: readonly {
  readonly reason: string;
  readonly tables: readonly string[];
}[] = [
  {
    reason:
      "a sale, a payment, an invoice or another record of what happened, which a new venue starts without",
    tables: columns(`
      activity_log adjustment_lines adjustment_refunds adjustments advance_outcomes
      bill_advances bill_kept_tips bill_payments bill_reopenings booking_advances
      copied_bill_answers deferred_closures document_page_reprints drawer_entries drawer_opens
      handover_activations handover_payment_differences incidents invoice_correction_refunds
      invoice_corrections invoice_deliveries invoice_pdf_downloads payment_refunds payments
      purchase_invoice_vat purchase_invoices receipt_reprints reconciliation_runs refunds
      returned_sale_bills sale_line_dishes sale_lines sale_reissues sale_settlements
      sale_voids sales takeaway_vat_corrections tenders ticket_items unpaid_departures
      waiter_floats`),
  },
  {
    reason:
      "the fiscal chain, its certificate and its invoice names, which belong to one installation",
    tables: columns(`
      declaraciones_responsables invoice_series returned_invoice_records
      verifactu_certificates verifactu_history verifactu_identities verifactu_records
      verifactu_sending_state verifactu_series_conflicts verifactu_submissions`),
  },
  {
    reason: "a booking, a visit, or an open bill or order",
    tables: columns(`
      allergy_line_ticks bill_departures bill_discounts bill_ordered_periods
      bill_set_menu_copies bookings collection_schedule department_transfer_requests
      floor_reset_tables handover_return_batches kitchen_notices line_service_cancellations
      order_amendments order_draft_lines order_drafts order_events order_group_hold_stations
      order_groups order_kitchen_notes parties party_allergy_guests party_tables
      service_commands table_merges ticket_item_moves working_order_lines working_orders`),
  },
  {
    reason:
      "a published menu's saved copy, which holds the exporting venue's ids; the menu is published again",
    tables: columns(`
      menu_releases menu_version_images menu_versions`),
  },
  {
    reason: "working time, leave and rotas",
    tables: columns(`
      absences attendance_answers attendance_days attendance_questions pay_period_closures
      roster_versions shift_swaps shifts staff_activity time_entries`),
  },
  {
    reason: "a device, card reader or print agent, connected again to the new box",
    tables: columns(`
      card_readers device_approved_profiles devices join_requests print_agents till_sessions`),
  },
  {
    reason: "a sign-in, or what proves one",
    tables: columns(`
      account_actions dashboard_sessions password_reset_attempts recovery_codes
      sign_in_challenges webauthn_credentials`),
  },
  {
    reason: "a secret or a key",
    tables: columns(`
      master_keys node_sealed_state venue_credentials`),
  },
  {
    reason: "the box, its environment and its place among the venue's boxes",
    tables: columns(`
      box deployment node_handover_events node_handover_operations node_handover_restriction
      node_membership node_pair_link node_take_failures nodes`),
  },
  {
    reason: "work waiting to be done, or a record of it",
    tables: columns(`
      change_log content_suggestion_jobs content_suggestions device_invoice_save_operations
      document_delivery_requests document_delivery_sequences kitchen_print_job_lines
      kitchen_print_jobs outgoing_mail print_jobs`),
  },
  {
    reason: "written by setup from the file's own venue fields",
    tables: columns(`
      day_cutover_changes taxpayer`),
  },
  {
    reason: "its documents are listed one by one in SETTINGS",
    tables: columns(`
      settings`),
  },
];

/** `emptied` moves too, but a choice naming a row that stays behind arrives empty. */
export type FieldFate = readonly ["moves" | "stays" | "emptied", reason: string];

const SETUP = "setup writes it from the file's own venue fields";
const APART = "the file holds it in a field of its own";
const CLOUD = "the connection to Cloud belongs to one box";

/** Every field of every settings document. An optional field is seen only when it is listed. */
export const SETTINGS: Readonly<Record<string, Readonly<Record<string, FieldFate>>>> = {
  venue: {
    preparation: ["stays", "the import writes the practice box's menu addresses from the file"],
    skippedMenus: ["stays", "the menus one box's connection to Cloud left unpublished"],
    privacyNoticeUrl: ["moves", APART],
    privacyEmail: ["moves", APART],
    cloudVenueId: ["stays", CLOUD],
    streamId: ["stays", "the continuous copy's name belongs to one box"],
    name: ["moves", SETUP],
    fiscalTerritory: ["moves", SETUP],
    invoiceLocales: ["moves", SETUP],
    contentLanguages: ["moves", APART],
    defaultContentLanguage: ["moves", APART],
    holidayArea: ["moves", APART],
    addressLine1: ["moves", SETUP],
    addressLine2: ["moves", SETUP],
    postalCode: ["moves", SETUP],
    city: ["moves", SETUP],
    province: ["moves", SETUP],
    bankAccount: ["moves", `${APART}; it is saved only for the same tax ID`],
    staffLanguage: ["stays", "the language the new venue's starter names were written in"],
  },
  business_day: { timeZone: ["moves", SETUP] },
  venue_printers: {
    receiptPrinterId: ["emptied", "printers keep their ids"],
    invoicePrinterId: ["emptied", "printers keep their ids"],
  },
  department_printers: {
    receiptPrinterIds: ["emptied", "printers and departments keep their ids"],
  },
  collection: {
    enabled: ["emptied", "switched off when its zone stays behind"],
    zoneId: ["emptied", "zones keep their ids"],
    preparationMinutes: ["moves", "a choice"],
    intervalMinutes: ["moves", "a choice"],
    limit: ["moves", "a choice"],
  },
  collection_pause: {
    paused: ["stays", "a pause is working state"],
    until: ["stays", "a pause is working state"],
  },
  menu: {
    defaultTakeawayVatRate: ["moves", "a choice"],
    defaultColor: ["moves", "a choice"],
    starterUnitsCreated: ["moves", "the units move"],
  },
  adjustments: { maxBillComp: ["moves", "a choice"] },
  workforce: { closeGraceDays: ["moves", "a choice"] },
  payments: {
    providers: ["stays", "card providers are connected again on the new box"],
    tipsEnabled: ["moves", "a choice"],
    tipRates: ["moves", "a choice"],
    otherCardMachines: ["moves", "standalone machines need no connection"],
  },
  mail: { from: ["stays", "the mail server is set up again on the new box"] },
  backup: {
    archive: ["stays", "a box's backups, and where they go"],
    stream: ["stays", "a box's continuous copy, and where it goes"],
  },
  backup_watch: {
    box: ["stays", "the box it watches"],
    places: ["stays", "when that box's copies last worked"],
  },
  daily_report_mail: {
    enabled: ["stays", "the new box has no mail server until one is set up"],
    recipientIds: ["stays", "the new box has no mail server until one is set up"],
  },
  recovery_pack: {
    number: ["stays", "a pack describes the venue that printed it"],
    madeAt: ["stays", "a pack describes the venue that printed it"],
    madeBy: ["stays", "a pack describes the venue that printed it"],
    cloudQr: ["stays", "a pack describes the venue that printed it"],
    masterKeyPack: ["stays", "a pack describes the venue that printed it"],
    copiesDigest: ["stays", "a pack describes the venue that printed it"],
    pending: ["stays", "a pack describes the venue that printed it"],
  },
  modules: { modules: ["stays", "setup switches modules on for the new venue"] },
};

/** Documents that do not transfer, whose moving fields the file holds elsewhere. */
export const CARRIED_APART: readonly string[] = ["venue", "business_day"];

/** Fields that tie Cloud or a backup to one box. Marking one as moving is refused. */
export const NEVER_MOVE: readonly string[] = ["venue.cloudVenueId", "venue.streamId"];
