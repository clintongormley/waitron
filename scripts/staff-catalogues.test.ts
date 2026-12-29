import { CALIBRATION_PAGE_WORDS } from "../apps/server/src/i18n/test-page.js";
import { SUPPORTED_LOCALE_CODES } from "../packages/shared/src/locales.js";
import { galicianServers } from "../apps/dashboard/src/i18n/strings/servers-gl.js";
import { searchWords } from "../packages/ui/src/i18n/search.js";
import { tableWords } from "../packages/ui/src/i18n/table-strings.js";
import { pickStaffText, staffCatalogueText } from "../packages/shared/src/staff-catalogue.js";
import { fileInputCopy } from "../packages/fiscal-verifactu/src/file-input-copy.js";
import {
  custodyStateLabel,
  custodyValueLabel,
  custodyStrings,
} from "../packages/fiscal-verifactu/src/custodian/strings.js";
import {
  AEAT_CERTIFICATE_STRINGS,
  AEAT_CERTIFICATE_CODE_MESSAGES,
} from "../packages/fiscal-verifactu/src/dashboard/strings.js";
import { CONFLICT_RECOVERY_STRINGS } from "../packages/fiscal-verifactu/src/dashboard/conflict-recovery-strings.js";
import { DOMAIN_TABLES } from "../apps/dashboard/src/i18n/domain.js";
import { ALERT_MESSAGES, ALERT_WORDS } from "../apps/dashboard/src/i18n/alert-messages.js";
import { describe, expect, it } from "vitest";
import {
  CODE_MESSAGES as dashboardCodes,
  codeMessage as dashboardCodeMessage,
  SET_MENU_FIELDS,
  TAKEAWAY_VAT_WORDS,
  UNIT_NAME_TAKEN,
} from "../apps/dashboard/src/i18n/codes.js";
import {
  catalanBackupRecovery,
  valencianBackupRecovery,
} from "../apps/dashboard/src/i18n/strings/backup-recovery.js";
import { catalanBackups, valencianBackups } from "../apps/dashboard/src/i18n/strings/backups.js";
import { catalanDevices, valencianDevices } from "../apps/dashboard/src/i18n/strings/devices.js";
import { catalanServers, valencianServers } from "../apps/dashboard/src/i18n/strings/servers.js";
import {
  RESTRICTED_PAGE_WORDS,
  RESTRICTED_RESET_WORDS,
  RESTRICTED_RETURN_WORDS,
  RESTRICTED_DOWNLOAD_WORDS,
  RESTRICTED_MAIN_BOX_WORDS,
  STANDING_DOWN_PAGE_WORDS,
} from "../apps/server/src/i18n/restricted-page.js";
import { START_CLOCK_WAITING_WORDS } from "../apps/server/src/i18n/start-clock-waiting.js";
import { REMOVED_SPARE_WORDS } from "../apps/server/src/i18n/removed-spare.js";
import { SPARE_WORDS } from "../apps/server/src/i18n/spare.js";
import { DAILY_REPORT_EMAIL_WORDS } from "../apps/server/src/i18n/daily-report-email.js";
import { ACCOUNTANT_EXPORT_WORDS } from "../apps/server/src/i18n/accountant-export.js";
import { DEFERRED_PAYMENT_EXPORT_WORDS } from "../apps/server/src/i18n/deferred-payment-export.js";
import { TAX_OFFICE_EXPORT_WORDS } from "../apps/server/src/i18n/tax-office-export.js";
import { CORRECTIONS_REPORT_WORDS } from "../apps/server/src/i18n/corrections-report.js";
import { COPIED_BILLS_REPORT_WORDS } from "../apps/server/src/i18n/copied-bills-report.js";
import { CATEGORY_SALES_WORDS } from "../apps/server/src/i18n/category-sales-page.js";
import { ATTENDANCE_PDF_WORDS } from "../apps/server/src/i18n/attendance-export-pdf.js";
import { RECORD_EXPORT_WORDS } from "../packages/workforce-es/src/record-export-words.js";
import {
  INVOICE_CUSTOMER_README_WORDS,
  PERSONAL_DATA_README_WORDS,
} from "../apps/server/src/i18n/personal-data-readme.js";
import { DRAWER_CLOSE_TICKET_WORDS } from "../apps/server/src/i18n/drawer-close-ticket.js";
import {
  BUCKET_WAIT_WORDS,
  REPLACED_PAGE_WORDS,
  SHUTDOWN_WAIT_WORDS,
  WAITING_PAGE_WORDS,
} from "../apps/server/src/i18n/waiting-page.js";
import { RESET_BOX, RECOVERY_RESET } from "../packages/shared/src/i18n/reset-box.js";
import { AGENCY_TEST_STRINGS } from "../packages/fiscal-verifactu/src/dashboard/agency-test.js";
import { GO_LIVE_CAUSE_STRINGS } from "../packages/fiscal-verifactu/src/dashboard/go-live-cause.js";
import { EXPORT_GUIDE_STRINGS } from "../packages/fiscal-verifactu/src/dashboard/export-guides.js";
import {
  SETTINGS_OUT_OF_DATE,
  TABLE_CUSTOMISATION_STRINGS,
} from "../packages/dashboard-kit/src/strings.js";
import {
  actionChoice,
  ADJUSTMENTS_CODE_MESSAGES,
  ADJUSTMENTS_STRINGS,
  kindName,
  kindTotalName,
  stageName,
  t as adjustmentsText,
} from "../packages/adjustments/src/dashboard/strings.js";
import {
  catalanUsersAndAccessRoles,
  valencianUsersAndAccessRoles,
} from "../apps/dashboard/src/i18n/strings/users-and-access-roles.js";
import {
  catalogues as dashboardCatalogues,
  en as dashboardEnglish,
  es as dashboardSpanish,
  regionalDashboardCatalogues,
} from "../apps/dashboard/src/i18n/strings.js";
import { galicianSales } from "../apps/dashboard/src/i18n/strings/sales-gl.js";
import { t as dashboardText } from "../apps/dashboard/src/i18n/t.js";
import {
  catalanSignInAndShell,
  valencianSignInAndShell,
} from "../apps/dashboard/src/i18n/strings/sign-in-shell.js";
import {
  catalogues as setupCatalogues,
  en as setupEnglish,
  es as setupSpanish,
} from "../apps/setup/src/i18n/strings.js";
import {
  initialOwnerStrings,
  initialOwnerValencia,
  initialOwnerWords,
} from "../apps/setup/src/i18n/initial-owner-strings.js";
import {
  initialSetupCa,
  initialSetupStrings,
  initialSetupWords,
  initialSetupValencia,
} from "../apps/setup/src/i18n/initial-setup-strings.js";
import {
  codeMessage as tillCodeMessage,
  CODE_TABLES as tillCodeTables,
} from "../apps/till/src/i18n/codes.js";
import { t as tillText } from "../apps/till/src/i18n/t.js";
import {
  helpEn as tillHelpEnglish,
  helpText as tillHelpText,
} from "../apps/till/src/i18n/help-strings.js";
import {
  catalogues as tillCatalogues,
  en as tillEnglish,
  es as tillSpanish,
} from "../apps/till/src/i18n/strings.js";
import {
  firstHourStrings,
  firstHourValencia,
} from "../packages/fiscal-verifactu/src/setup/first-hour.js";
import {
  seriesPurposes,
  fiscalSetupLocale,
  seriesPurposeCa,
  seriesPurposeLabel,
  fiscalSetupStrings,
} from "../packages/fiscal-verifactu/src/setup/strings.js";
import {
  controlledWaitValencia,
  emergencyClockValencia,
  emergencyClockWords,
  emergencyWaitValencia,
  promotionWords,
  recoveryHourStrings,
  recoveryHourValencia,
  restoreWaitValencia,
  restoreWaitWords,
} from "../packages/fiscal-verifactu/src/setup/recovery-hour-words.js";
import {
  deviceInvoicesValencia,
  deviceInvoicesWords,
} from "../packages/fiscal-verifactu/src/setup/device-invoices-words.js";
import { MEDIA_CODE_MESSAGES, MEDIA_STRINGS } from "../packages/media/src/dashboard/strings.js";
import {
  BOOKINGS_STRINGS,
  BOOKINGS_CODE_MESSAGES,
} from "../packages/bookings/src/dashboard/strings.js";
import { MODULE_LABELS } from "../packages/dashboard-modules/src/i18n/module-labels.js";
import { STRIPE_STRINGS } from "../packages/payments-stripe/src/dashboard/strings.js";
import { SUMUP_STRINGS } from "../packages/payments-sumup/src/dashboard/strings.js";
import { PACK_WORDS } from "../packages/recovery-pack/src/i18n/pack-words.js";
import { kitchenTicketWords } from "../apps/server/src/i18n/kitchen-ticket.js";
import { VENUE_SERVICE_STRINGS } from "../packages/venue-service/src/dashboard/strings.js";

import {
  STAFFING_CODE_MESSAGES,
  STAFFING_STRINGS,
} from "../packages/staffing/src/dashboard/strings.js";
import { WORKFORCE_STRINGS } from "../packages/workforce/src/dashboard/strings.js";
import {
  hoursText,
  hoursViewEnglish,
  hoursViewGalician,
  hoursViewSpanish,
} from "../packages/workforce/src/hours-ui/strings.js";

type Strings = Readonly<Record<string, string>>;

const dashboardGalician: Strings = dashboardCatalogues["gl-ES"] ?? {};
const dashboardOrdersCodes = Object.fromEntries(
  Object.entries(dashboardCodes).filter(([code]) =>
    /^(bill|tab|working_order|order|sale_classification)\./.test(code),
  ),
);
const dashboardInvoiceCodes = Object.fromEntries(
  Object.entries(dashboardCodes).filter(([code]) =>
    /^(invoice_customer|invoice_delivery)\./.test(code),
  ),
);
const dashboardAccountCodes = {
  "profile.invalid": dashboardCodes["profile.invalid"]!,
  "person.telephone_invalid": dashboardCodes["person.telephone_invalid"]!,
  "person.email_taken": dashboardCodes["person.email_taken"]!,
};

it.each([
  ["before firing", stageName, "beforeFiring", "Abans d’enviar"],
  ["after firing", stageName, "afterFiring", "Després d’enviar"],
] as const)("resolves the Catalan and Valencian label for %s", (_label, read, key, expected) => {
  for (const locale of ["ca-ES", "ca-ES-valencia"]) expect(read(key, locale)).toBe(expected);
});

it.each([
  [actionChoice, "comp", "Doan (% 100)"],
  [actionChoice, "discount_percent", "Ehunekoa"],
  [actionChoice, "discount_amount", "Zenbatekoa"],
  [kindName, "void", "Bertan behera uztea"],
  [kindName, "comp", "Deskontua"],
] as const)("names the Basque adjustment editor choice %s %s", (read, key, expected) => {
  expect(read(key, "eu-ES")).toBe(expected);
});

it("uses the till’s business day label in both Basque reports", () => {
  const day = tillText("find_page.business-day", "eu-ES");
  expect(adjustmentsText("adjustment_report.this_business_day", "eu-ES")).toBe(day);
  expect(dashboardText("reports.this_business_day", "eu-ES")).toBe(day);
});

it("names the permission required to cancel a prepared dish in Basque", () => {
  expect(adjustmentsText("adjustments.void_rule", "eu-ES")).toContain(
    `«${dashboardText("permission.adjustment.approve", "eu-ES")}»`,
  );
});

it.each([
  ["the free option", actionChoice, "comp", "De balde (100\u00a0%)"],
  ["the percentage option", actionChoice, "discount_percent", "Unha porcentaxe"],
  ["the amount option", actionChoice, "discount_amount", "Un importe"],
  ["the cancellation type", kindName, "void", "Cancelación"],
  ["the discount type", kindName, "comp", "Desconto"],
  ["the cancellations total", kindTotalName, "void", "Cancelacións"],
  ["the discounts total", kindTotalName, "comp", "Descontos"],
  ["the stage before firing", stageName, "beforeFiring", "Antes de enviar á cociña"],
  ["the stage after firing", stageName, "afterFiring", "Despois de enviar á cociña"],
  ["the stage after serving", stageName, "afterServing", "Despois de servir"],
  ["the whole-bill discount stage", stageName, "billDiscount", "Conta enteira"],
] as const)("resolves the Galician Adjustments label for %s", (_label, read, key, expected) => {
  expect(read(key, "gl-ES")).toBe(expected);
});

it("distinguishes the Galician demo printer from a printer test", () => {
  expect(dashboardText("demo_printer.title", "gl-ES")).toBe("Impresora de demostración");
});

it.each([
  ["adjustments.method.comp", "de balde"],
  ["adjustments.error.free_over_limit", "De balde supón un desconto do 100\u00a0%."],
  ["adjustments.delete_removes", "Configuración que se elimina"],
] as const)("uses the Galician Adjustments wording for %s", (key, expected) => {
  expect(adjustmentsText(key, "gl-ES")).toBe(expected);
});

it("names the access role permission in the Galician cancellation guidance", () => {
  expect(adjustmentsText("adjustments.void_rule", "gl-ES")).toContain("«Aproba descontos»");
});

it("uses the Galician Dashboard timeout message", () => {
  expect(dashboardCodeMessage("connection.timed_out", "gl-ES")).toBe(
    "Waitron está a tardar demasiado en responder.",
  );
});

it("names the same drawer in Galician device profiles and printer settings", () => {
  expect(dashboardText("device_profiles.printer_job.cash_drawer", "gl-ES")).toBe(
    dashboardText("printers.use_cash_drawer", "gl-ES"),
  );
});

it.each(["gl-ES", "eu-ES"] as const)(
  "names the %s calibration job in its print button",
  (locale) => {
    const job = dashboardText("printers.job_sample_receipt", locale);
    expect(dashboardText("printers.sample_receipt", locale)).toContain(job.toLowerCase());
  },
);

it("names the Basque Fire button in the pass display setting", () => {
  expect(dashboardText("device_profiles.till.kitchen_hint.pass_monitor", "eu-ES")).toContain(
    tillCatalogues["eu-ES"]["pass.fire"],
  );
});

it.each([
  [
    "pair",
    1,
    "Parekatzen ari da oraindik. Eskaera segundo bat barru iraungiko da, gutxi gorabehera.",
  ],
  [
    "forget",
    17,
    "Parekatzea desegiten ari da oraindik. Eskaera 17 segundo barru iraungiko da, gutxi gorabehera.",
  ],
] as const)("explains the pending Basque Bluetooth %s command", (kind, seconds, message) => {
  expect(dashboardCodeMessage("printer.bluetooth_command_busy", "eu-ES", { kind, seconds })).toBe(
    message,
  );
});

it("names the disabled equipment and the pending requests in Basque", () => {
  expect
    .soft(dashboardCodeMessage("device.binding_invalid", "eu-ES"))
    .toContain("inprimagailua edo irakurgailua desaktibatuta");
  expect.soft(dashboardCodeMessage("device.pairing_hold_lapsed", "eu-ES")).toContain("zain zeuden");
});

it.each([
  "equipment.print_queued",
  "printers.add_agent_retained_hint",
  "printers.delete_agent_hint",
] as const)("uses the Galician queued status in %s", (key) => {
  expect(dashboardText(key, "gl-ES")).toContain(
    dashboardText("printers.queued_label", "gl-ES").toLowerCase(),
  );
});

it.each(["gl-ES", "eu-ES"] as const)(
  "names the Dashboard controls in the till’s pairing instructions in %s",
  (locale) => {
    const till = tillCatalogues[locale];
    expect(till["device.join_approval_link"]).toBe(
      `${dashboardText("nav.group.hardware", locale)} → ${dashboardText("nav.devices", locale)}`,
    );
    expect(till["device.join_dashboard_add"]).toBe(dashboardText("devices.add", locale));
    expect(till["device.join_waiting_pair"]).toBe(dashboardText("devices.pair", locale));
    expect(dashboardText("devices.add_hint", locale)).toContain(`«${till["device.join_submit"]}»`);
  },
);

it.each([
  ["pair", "O emparellamento segue en curso."],
  ["forget", "O desemparellamento segue en curso."],
] as const)("explains the pending Galician Bluetooth %s command", (kind, operation) => {
  expect(
    dashboardCodeMessage("printer.bluetooth_command_busy", "gl-ES", { kind, seconds: 17 }),
  ).toBe(`${operation} A solicitude caduca nuns 17 segundos.`);
});

it("uses the Galician singular for one second left on a Bluetooth request", () => {
  expect(
    dashboardCodeMessage("printer.bluetooth_command_busy", "gl-ES", { kind: "pair", seconds: 1 }),
  ).toBe("O emparellamento segue en curso. A solicitude caduca nun segundo.");
});

it("names the Galician setting for showing all stations", () => {
  const label = dashboardText("device_profiles.every_station", "gl-ES");
  expect(dashboardText("devices.empty_station_selection", "gl-ES")).toContain(`«${label}»`);
});

it("names Card readers the same way in Galician Device profiles and navigation", () => {
  const label = dashboardText("nav.payments", "gl-ES");
  expect(label).toBe("Lectores de tarxetas");
  expect(dashboardText("device_profiles.card_readers", "gl-ES")).toBe(label);
  expect(dashboardText("device_profiles.readers_empty_link", "gl-ES")).toContain(`«${label}»`);
});

it("describes a replacement in Galician without assuming which printer received it", () => {
  expect(dashboardCodeMessage("print_job.moved", "gl-ES")).toBe(
    "Substituíuse por unha copia máis recente. Este traballo non se repetirá.",
  );
});

const sharedEquipmentRefusals = Object.fromEntries(
  ["management.request_invalid", "reader.not_found", "station.not_found", "shared.invalid_id"].map(
    (code) => [code, dashboardCodes[code]!],
  ),
);

const tillSignInAndShellKeys = [
  /^(login|pin|override|shell|theme|press_buzz|pad|unsaved|about|boot|mode)\./,
  /^device\.(join_|chooser\.|type\.|switch$)/,
  /^action\.(login|logout|back|cancel)$/,
  /^form\.name_required$/,
  /^(equipment|profile|schedule|find_bill|department_transfer)\.open$/,
  /^(problem_report\.title|tab\.(floor|counter))$/,
  /^floor\.(menu_(bills_cash|device(_subtitle)?|time|you)|(cash|drawer|schedule|transfer)_subtitle|(all_)?zones)$/,
];
const tillSignInCodes = Object.entries(
  tillCodeTables.CODE_MESSAGES as Record<string, Strings>,
).filter(([code]) =>
  /^(?:device\.join_|device\.(?:pairing_closed|unauthorized|name_taken)$|device_profile\.not_(?:admitted|approved)$|till\.origin_refused$|authorization\.not_permitted$|session\.required$|storage\.disk_full$|server\.internal$)/.test(
    code,
  ),
);

function tillSignInAndShell(
  strings: Partial<Record<string, string>> = {},
  extra?: RegExp,
): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(
      ([key]) => tillSignInAndShellKeys.some((rule) => rule.test(key)) || extra?.test(key),
    ),
  );
}

function tillRecovery(strings: Partial<Record<string, string>> = {}): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) =>
      /^(pin_recovery|problem_report|recovery|offline|trust|staff_notice|server|cloud_emergency|update|disk_stop|payments_paused|box_time)\.|^invoice\.(office_(paper_out|hold)$|delivery_held_no_reason$|delivery_hold_)|^sale\.unconfirmed$|^venue\.time_zone_|^bill_pay\.(charged_not_recorded|recheck_or_manager|manager_finalises)$|^action\.open_drawer$/.test(
        key,
      ),
    ),
  );
}

const tillSharedTableKeys = new Set([
  "server.none_answering",
  "action.back_to_floor",
  "action.pay",
  "counter.floor_ready",
  "counter.floor_preparing",
  "counter.floor_parked_heading",
  "counter.floor_not_paid",
  "counter.floor_not_sent",
  "counter.floor_new",
  "find_page.order_number",
  "order.was_numbers",
  "station.counter",
  "table.bill_to_pay",
  "bill_pay.overpaid",
  "floor.destination_bill_search",
  "menu.clear_search",
  "department_transfer.accept_from",
  "department_transfer.incoming",
  "department_transfer.incoming_notice",
  "department_transfer.short",
  "department_transfer.tab",
  "expo.undo",
  "find_page.retry",
  "find_page.unpaid",
  "first_read.failed",
  "inherit.suffix",
  "menu.zone_closed",
  "table.action_guests",
  "table.action_join",
  "table.action_move_to_table",
  "table.action_name",
  "table.draft_read_failed",
  "table.finish",
  "table.flash_close",
  "table.flash_forgotten",
  "table.flash_ready",
  "table.flash_ready_one",
  "table.group_fire",
  "table.guests_save",
  "table.guests_title",
  "table.held_by",
  "table.menu_guest",
  "table.menu_guests",
  "table.name_label",
  "table.name_panel_title",
  "table.name_save",
  "table.name_title",
  "table.name_too_long",
  "table.no_other_tables",
  "table.party_scope",
  "table.this_party",
  "table.to_counter",
]);

function tillTables(strings: Partial<Record<string, string>> = {}): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(
      ([key]) =>
        tillSharedTableKeys.has(key) ||
        /^(floor|seat|signal|allerg(?:y|ens)|diet|device_zones)\./.test(key),
    ),
  );
}

const tillTableCodes = Object.fromEntries(
  Object.entries(tillCodeTables.CODE_MESSAGES).filter(([code]) =>
    /^(allergy|booking|table|floor_today|merge|service_zone|device_zones)\.|^tab\.already_open$|^party\.|^draft\.(out_of_date|taken_over)$|^management\.request_invalid$|^device\.forbidden_action$|^device_profile\.no_service_zone$/.test(
      code,
    ),
  ),
);

function tillTableChangeText(strings: Partial<Record<string, string>> = {}): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) =>
      /^copied_bill\.|^party\.changed(?:_|$)|^departure\.left_unpaid$|^service_zone\.(basket_active|load_error|order_in_progress)$/.test(
        key,
      ),
    ),
  );
}

const tillTableChangeCodes = Object.fromEntries(
  Object.entries(tillCodeTables.CODE_MESSAGES).filter(([code]) =>
    /^(copied_bill|group|line_recall)\.|^bill\.(payments_received|not_empty|last_bill|merge_invoice_choice_required|original_discounts_choice_required|other_party|all_items_chosen|pay_or_remove_before_move)$/.test(
      code,
    ),
  ),
);

const floorHelpKeys = Object.keys(tillHelpEnglish).filter(
  (key): key is keyof typeof tillHelpEnglish => key.startsWith("help.floor."),
);

function tillOrderEntry(strings: Partial<Record<string, string>> = {}): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) =>
      /^(held|order|order_counts|menu|basket|basket_refresh|modifier|set_menu|table|line|move_station|dead_end)\.|^action\.(add|remove|send|pay_and_send|increase|decrease|remove_named)$|^find_page\.order_number$|^(service\.(open(_until)?|printer_(unknown|none|unavailable))|counter\.floor_(back|not_paid)|form\.(required|combobox_(search|no_results)))$|^(dining|kitchen_note|last_orders|late_send|custom_item)\.|^(action\.(choose|hold)|counter\.floor_(new|parked_heading|preparing)|equipment\.none|inherit\.value)$/.test(
        key,
      ),
    ),
  );
}

function tillLateSend(strings: Partial<Record<string, string>> = {}): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => key.startsWith("late_send.")),
  );
}

const tillOrderCodes = Object.fromEntries(
  Object.entries(tillCodeTables.CODE_MESSAGES).filter(([code]) =>
    /^(draft|ticket|product|set_menu|kitchen_note|menu_period)\.|^(sale\.empty_basket|bill\.(unsent_dishes|payments_received|pay_before_send)|tab\.cancel_context_changed)$|^working_order\.(out_of_date|not_open|already_collected)$|^tab\.(line_not_found|not_open|portions_too_many|serve_quantity_invalid)$|^(menu\.version_changed|options\.not_found)$|^order\.(payment_in_flight|dining_fixed|dining_locked|dining_differs|custom_item_rate_required)$/.test(
      code,
    ),
  ),
);

const tillPayKeys = [
  /^(bill_pay|card|card_reader|other_card|paid|payment_slip|pay_equipment|presented_pay|receipt_language|split_equally|tender)\./,
  /^invoice\.(choose_receipt|full(?:_instead)?|pay_[a-z0-9_]+)$/,
  /^equipment\.(card_terminal|receipt|scan_qr|nfc_allow|switched_off|take(?:_title|_question(?:_person)?)?|taken(?:_person)?)$/,
  /^sale\.(?!refund$)[a-z_]+$/,
  /^meal_end\.|^bill\.(print|issued|take_rest)$/,
  /^action\.(confirm_payment|pay_and_send|place|use_different_reader)$/,
  /^(bill\.pay_with_bill_payments|deferred_close\.title|give_back\.portion_count|guest_bill\.skip|take_payment\.not_permitted)$/,
  /^(label\.(change|tendered|total)|reader_picker\.(empty|heading))$/,
];

function tillPay(strings: Partial<Record<string, string>> = {}): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => tillPayKeys.some((rule) => rule.test(key))),
  );
}

function tillHardware(strings: Partial<Record<string, string>> = {}): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => /^(equipment\.|device_sheet\.)/.test(key)),
  );
}

const tillHardwareCodes = Object.fromEntries(
  Object.entries(tillCodeTables.CODE_MESSAGES).filter(([code]) =>
    /^(device\.(binding_invalid|equipment_held)|printer\.not_found|reader\.(not_found|payment_in_progress))$/.test(
      code,
    ),
  ),
);

function tillDiscounts(strings: Partial<Record<string, string>> = {}): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) =>
      /^(adjust|discount|discount_check|bill_discount|comp|cancel_below_paid|cancel)\./.test(key),
    ),
  );
}

const tillDiscountCodes = Object.fromEntries(
  Object.entries(tillCodeTables.CODE_MESSAGES).filter(([code]) =>
    /^adjustment\.|^adjustment_reason\.not_found$/.test(code),
  ),
);

const tillBillPrintCodes = Object.fromEntries(
  Object.entries(tillCodeTables.CODE_MESSAGES).filter(([code]) => code.startsWith("meal_end.")),
);

function tillFindBill(strings: Partial<Record<string, string>> = {}): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) =>
      /^(find_bill|find_page|receipt_screen|refund_ack|split|document)\.|^(full_invoice\.(make|make_hint|show)|customer_change\.title|give_back\.title|tender_refund\.(choose|completed|pending|failed)|cancel_credit\.(refused_payment_in_flight|keep|done_action))$|^(action\.(print_receipt|reprint)|equipment\.(invoice|none_printer)|invoice\.(print_on|print_on_copy|printer|receipt_paper))$/.test(
        key,
      ),
    ),
  );
}

function tillCorrections(strings: Partial<Record<string, string>> = {}): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(
      ([key]) =>
        /^(deferred_close|bill_refund|give_back|refund_payout|tender_refund|cancel_credit|close_without_paying|full_invoice|customer_change|invoice|settlement|cancel_item|finish_table)\.|^(action\.new_sale|receipt\.error|refund\.provider_balance_unavailable|reprint\.error)$/.test(
          key,
        ) ||
        /^adjust\.(reason(_required)?|note(_required)?|no_reasons|reasons_error|unconfirmed(_unread)?)$/.test(
          key,
        ),
    ),
  );
}

function tillHoursAndDrawer(
  strings: Partial<typeof tillEnglish> = {},
  hourSlot = "{hourArticle}",
): Strings {
  return Object.fromEntries(
    Object.entries(strings)
      .filter(([key]) =>
        /^(hours|attendance|clock|drawer_entry|drawer_close|drawer|waiter_float)\.|^floor\.(close_drawer|hours_to_approve)$/.test(
          key,
        ),
      )
      .map(([key, text]) => [
        key,
        tillSpanish[key as keyof typeof tillSpanish]?.includes("{plural}")
          ? text.replace(hourSlot, "")
          : text,
      ]),
  );
}

it("keeps the Galician hour inflection wherever the till adds a time article", () => {
  const galician = tillHoursAndDrawer(tillCatalogues["gl-ES"]);
  const timed = Object.entries(tillHoursAndDrawer(tillSpanish)).filter(([, text]) =>
    text.includes("{plural}"),
  );
  expect(timed.length).toBeGreaterThan(0);
  for (const [key] of timed) {
    expect(galician[key], key).toContain("{plural}");
  }
});

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"])(
  "keeps the time-order refusal to one sentence in %s",
  (locale) => {
    expect(hoursText(locale, "attendance.time_order").split(". ")).toHaveLength(1);
  },
);

const tillHoursAndDrawerCodes = Object.fromEntries(
  Object.entries(tillCodeTables.CODE_MESSAGES).filter(([code]) =>
    /^(attendance|correction|waiter_float)\./.test(code),
  ),
);

function tillScheduleAndTransfers(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => /^(schedule|department_transfer)\./.test(key)),
  );
}

const tillScheduleAndTransferCodes = Object.fromEntries(
  Object.entries(tillCodeTables.CODE_MESSAGES).filter(([code]) =>
    /^(swap\.(not_permitted|return_shift_not_owned|shift_unavailable|not_acceptable|not_found)|shift\.not_found|absence\.overlaps|department_transfer\.desk_unavailable)$/.test(
      code,
    ),
  ),
);

it.each([
  ["ca-ES", "Canvis de torn que m’ofereixen", "Motiu del rebuig", "traspàs"],
  ["ca-ES-valencia", "Canvis de torn que m’oferixen", "Motiu del rebuig", "traspàs"],
  ["gl-ES", "Cambios de quenda que me ofrecen", "Motivo do rexeitamento", "traspaso"],
])(
  "uses regional shift offer and transfer reason wording in %s",
  (locale, offers, reason, transfer) => {
    expect(tillText("schedule.swaps_title", locale)).toBe(offers);
    expect(tillText("department_transfer.reason", locale)).toBe(reason);
    const help = tillHelpText("help.more.transfers", locale);
    expect(help).toContain(transfer);
    checkWords(tillHelpEnglish, { "help.more.transfers": help });
  },
);

const tillCorrectionCodes = Object.fromEntries(
  Object.entries(tillCodeTables.CODE_MESSAGES).filter(([code]) =>
    /^(deferred_close|invoice_correction|invoice_delivery|customer_change|give_back|tender_refund)\.|^(bill|payment|tender)\.refund_|^bill\.(not_closed|reopened|closed_at_zero)$|^sale\.(correction_|reissue_not_admitted$)|^fiscal\.credit_not_admitted$/.test(
      code,
    ),
  ),
);

const tillCorrectionCodeTables = [
  "DEFERRED_INELIGIBLE",
  "CORRECTION_SCOPE_INVALID",
  "GIVE_BACK_CHAIN_UNSOUND",
  "GIVE_BACK_NEVER_RECORDED",
  "FULL_INVOICE_NEVER_RECORDED",
  "GIVE_BACK_NOT_RECORDED_BY_CODE",
  "GIVE_BACK_RECORDS_NEED_CHECKING",
  "GIVE_BACK_NOT_RECORDED_NOW",
  "FREE_ITEM_WITH_DISH",
  "FREE_ITEM_AT_FINISH",
  "CORRECTION_NOT_ADMITTED",
  "CREDIT_NOT_ADMITTED",
  "REISSUE_NOT_ADMITTED",
];

const tillPayCodeKeys = [
  /^reader\./,
  /^advance\.(correction_open|exceeds_bill|keep_changed|not_waiting|party_bill_open)$/,
  /^bill\.(allocation_changed|nothing_outstanding|not_overpaid|overpaid(?:_changed)?|presented|refund_in_progress|tip_not_allowed)$/,
  /^device\.(cash_not_allowed|equipment_held|payment_in_progress|profile_changed)$/,
  /^(invoice\.choice_(changed|locked)|sale\.full_invoice_unavailable)$/,
];

const tillPayCodes = Object.fromEntries(
  Object.entries(tillCodeTables.CODE_MESSAGES).filter(([code]) =>
    tillPayCodeKeys.some((rule) => rule.test(code)),
  ),
);

function tillCounterChanges(strings: Partial<Record<string, string>> = {}): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) =>
      /^refresh\.|^place\.(error|refused|unconfirmed)$|^bill\.(received_exceeds_total_(?:(?:line|send|merge)_)?excess|refund_excess(?:_bill_gone)?)$/.test(
        key,
      ),
    ),
  );
}

const tillCounterChangeCodes = Object.fromEntries(
  Object.entries(tillCodeTables.CODE_MESSAGES).filter(([code]) =>
    /^(working_order\.not_settled|bill\.received_exceeds_total)$/.test(code),
  ),
);

function tillKitchen(strings: Partial<Record<string, string>> = {}): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) =>
      /^(station|station_today|kitchen_screen|kitchen_allergy|pass|expo|counter|counter_check|make_now|waiting)\.|^(zone\.unavailable|bill_pay\.amount_pay)$/.test(
        key,
      ),
    ),
  );
}

const tillKitchenCodes = Object.fromEntries(
  Object.entries(tillCodeTables.CODE_MESSAGES).filter(([code]) =>
    /^(station|kitchen_screen)\.|^(device\.forbidden_station|route\.station_inactive)$/.test(code),
  ),
);

const tillRecoveryCodes = Object.fromEntries(
  Object.entries(tillCodeTables.CODE_MESSAGES).filter(([code]) =>
    /^(clock\.|box\.shutdown_in_progress$|handover\.stepping_down$|server\.waiting_sales$|sale\.charged_not_recorded$)/.test(
      code,
    ),
  ),
);

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "names the till action in Courses help in %s",
  (locale) => {
    const dashboard = {
      ...regionalDashboardCatalogues["ca-ES"],
      ...regionalDashboardCatalogues[locale],
    };
    const till = { ...tillCatalogues["ca-ES"], ...tillCatalogues[locale] };
    expect(dashboard["courses.timing_help"]).toContain(`«${till["table.group_fire"]}»`);
    expect(tillHelpText("help.order.send", locale)).toContain(`«${till["table.group_fire"]}»`);
    expect(dashboard["courses.hold_group"]).toContain(till["table.group_held"]);
  },
);

it.each([
  ["ca-ES", "Vas confirmar la sortida a {hourArticle}"],
  ["ca-ES-valencia", "Vas confirmar l’eixida a {hourArticle}"],
])("names the confirmed clock-out and separates float additions in %s", (locale, confirmed) => {
  expect(hoursText(locale, "attendance.you_answered")).toBe(confirmed);
  expect(hoursText(locale, "attendance.author_manager")).toBe("ho ha indicat un responsable");
  expect(tillText("waiter_float.addition", locale)).toBe("{amount} ({time})");
});

it("names the Valencian keep action in the sold-out dish explanation", () => {
  const catalogue = { ...tillCatalogues["ca-ES"], ...tillCatalogues["ca-ES-valencia"] };
  expect(catalogue["table.flag_choices"]).toContain(catalogue["table.flag_keep"]!);
});

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "names the till's kitchen actions in Dashboard alerts in %s",
  (locale) => {
    const till = { ...tillCatalogues["ca-ES"], ...tillCatalogues[locale] };
    const waiting = ALERT_MESSAGES["route.waiting_at_closed_station"]!;
    expect(waiting[locale] ?? waiting["ca-ES"]).toContain(`«${till["pass.fire"]}»`);
    for (const code of ["kitchen_screen.pass_dark", "kitchen_screen.pass_monitor_dark"]) {
      const pass = ALERT_MESSAGES[code]!;
      expect(pass[locale] ?? pass["ca-ES"], code).toContain(
        `vista del ${till["expo.title"]!.toLowerCase()}`,
      );
    }
  },
);

it.each([
  ["ca-ES", "aquest"],
  ["ca-ES-valencia", "este"],
] as const)("names immediate sending without a kitchen destination in %s", (locale, group) => {
  const till = { ...tillCatalogues["ca-ES"], ...tillCatalogues[locale] };
  expect(till).toMatchObject({
    "floor.fire_named": "Envia ara: {course}",
    "table.group_fire": "Envia ara",
    "table.fire_group_title": `Vols enviar ${group} grup ara?`,
    "table.fire_group_body": "S’envia ara a l’estació: {summary}",
    "table.reminder_due": `És hora d’enviar ${group} grup`,
    "table.group_fired": "Enviat",
  });
});

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "uses the elided article in off-menu approval refusals in %s",
  (locale) => {
    const till = { ...tillCatalogues["ca-ES"], ...tillCatalogues[locale] };
    expect(till["custom_item.approval_off_screen"]).toContain("de l’article fora de carta");
    expect(till["custom_item.approval_refused"]).toContain("de l’article fora de carta");
  },
);

it("uses the established Valencian actions for saving, joining and dividing", () => {
  const till = { ...tillCatalogues["ca-ES"], ...tillCatalogues["ca-ES-valencia"] };
  expect(till).toMatchObject({
    "modifier.save": "Guarda",
    "modifier.save_amount": "Guarda · {amount}",
    "move_station.save": "Guarda",
    "table.name_save": "Guarda",
    "table.bill_name_not_open": expect.stringContaining("el nom no s’ha guardat"),
    "table.bill_name_taken_over": expect.stringContaining("el nom no s’ha guardat"),
    "table.bill_name_taken_over_unnamed": expect.stringContaining("el nom no s’ha guardat"),
    "table.change_not_saved": expect.stringContaining("No s’ha guardat"),
    "table.change_not_saved_no_table": expect.stringContaining("No s’ha guardat"),
    "table.change_unconfirmed": expect.stringContaining("Pot ser que s’haja guardat"),
    "table.change_unconfirmed_no_table": expect.stringContaining("Pot ser que s’haja guardat"),
    "table.change_unsaved": expect.stringContaining("No s’ha pogut guardar"),
    "table.draft_save_failed": expect.stringContaining("No s’ha guardat"),
    "table.draft_taken_over_unsaved": expect.stringContaining("no s’ha guardat"),
    "table.draft_taken_over_unsaved_unnamed": expect.stringContaining("no s’ha guardat"),
    "table.saved_dishes": "Plats guardats",
    "table.action_merge_bills": "Unix comptes",
    "table.merge_into": "Unix un compte amb {bill}",
    "table.merge_invoice_action": "Unix i factura a nom de {name}",
    "table.join_heading": "Unix una taula a {party}:",
    "table.split_group_line": "Dividix la quantitat",
  });
});

it("uses Valencian prepositions for order destinations and purposes", () => {
  const till = { ...tillCatalogues["ca-ES"], ...tillCatalogues["ca-ES-valencia"] };
  expect(till).toMatchObject({
    "held.no_tables": expect.stringContaining("per a moure-hi"),
    "move_station.refused.ticket.made_here": expect.stringContaining("per a moure"),
    "table.reminder_at": "Avís per a enviar el grup a les {time}",
    "table.being_paid_on": "S’està pagant en {bill}",
    "table.split_guests_at": "Comensals en {table}",
    "table.bill_credited": expect.stringContaining("Els plats estan en {shown}."),
    "table.bill_credited_full": expect.stringContaining("Els plats estan en {shown}."),
    "party.changed_tables": expect.stringContaining("estan en {tables}"),
    "party.changed_gone": expect.stringContaining("estan en esta taula"),
    "service_zone.basket_active": expect.stringContaining("en la cistella"),
    "service_zone.load_error": expect.stringContaining("d’esta zona"),
    "copied_bill.body": expect.stringContaining("en el servidor anterior"),
    "copied_bill.paid": expect.stringContaining("en el servidor anterior"),
    "copied_bill.close": expect.stringContaining("en el servidor anterior"),
    "copied_bill.refused_payments": expect.stringContaining("en el servidor anterior"),
    "copied_bill.refused_unsent": expect.stringContaining("en el servidor anterior"),
    "table.bill_paid_on_old_box": expect.stringContaining("en el servidor anterior"),
    "table.bill_paid_on_old_box_unnumbered": expect.stringContaining("en el servidor anterior"),
  });
  expect(localizedCodeText(tillTableChangeCodes, "ca-ES-valencia")["group.not_found"]).toContain(
    "estan en esta taula",
  );
});

it("explains the blocked zone change in English, Spanish, Catalan and Valencian", () => {
  const basketRefusal = "service_zone.basket_active";
  expect(tillEnglish[basketRefusal]).toBe("Could not change zones because the basket has items.");
  expect(tillSpanish[basketRefusal]).toBe(
    "No se pudo cambiar de zona porque hay platos en la cesta.",
  );
  expect(tillCatalogues["ca-ES"][basketRefusal]).toBe(
    "No s’ha pogut canviar de zona perquè hi ha plats a la cistella.",
  );
  expect(tillCatalogues["ca-ES-valencia"][basketRefusal]).toBe(
    "No s’ha pogut canviar de zona perquè hi ha plats en la cistella.",
  );
});

it.each(["gl-ES", "eu-ES"])("translates %s till shell help", (locale) => {
  const keys = [
    "help.label",
    "help.badge_label",
    "help.guide_link",
    "help.guide_title",
    "help.guide_close",
  ] as const;
  const translated = Object.fromEntries(keys.map((key) => [key, tillHelpText(key, locale)]));
  for (const key of keys) {
    expect(translated[key], key).not.toBe(tillHelpEnglish[key]);
  }
  checkWords(tillHelpEnglish, translated);
});

it.each(["ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"])(
  "translates order-entry and kitchen help in %s",
  (locale) => {
    for (const key of Object.keys(tillHelpEnglish) as (keyof typeof tillHelpEnglish)[]) {
      if (!/^help\.(counter|menu|order|kitchen|pass)\./.test(key)) continue;
      expect(tillHelpText(key, locale), key).not.toBe(tillHelpEnglish[key]);
    }
  },
);

it("translates the amount due and dish details shown while taking a Basque order", () => {
  for (const key of [
    "bill_pay.quiet_amount",
    "action.remove_question",
    "product_info.add",
    "product_info.dietary",
    "product_info.not_reviewed",
  ] as const) {
    expect(tillCatalogues["eu-ES"][key], key).toBeTruthy();
    expect(tillCatalogues["eu-ES"][key], key).not.toBe(tillEnglish[key]);
  }
});

it("distinguishes sending a dish from starting to cook it in Basque", () => {
  const words = tillCatalogues["eu-ES"];
  expect.soft(words["table.group_fired"]).not.toBe(words["table.sent_started"]);
  expect.soft(words["table.group_fired_ago"]).not.toContain(words["table.sent_started"]!);
  expect(words["pass.fire"]).not.toBe(words["station.start"]);
  expect(words["pass.station_closed_extra"]).toContain(`«${words["pass.fire"]}»`);
  expect(words["pass.undo_fire_printer"]).toContain(`«${words["pass.fire"]}»`);
});

it("names the Basque order and kitchen controls in their help", () => {
  const words = tillCatalogues["eu-ES"];
  expect(tillHelpText("help.kitchen.card", "eu-ES")).toContain(words["station.back_to_preparing"]!);
  for (const [topic, actions] of [
    ["help.order.send", ["action.send", "table.group_fire"]],
    ["help.kitchen.card", ["station.start", "station.state.ready", "expo.undo"]],
    ["help.kitchen.notices", ["station.notice.acknowledge"]],
    ["help.kitchen.columns", ["station.columns"]],
    ["help.kitchen.merge", ["station.view_tabs", "station.view_merged"]],
    ["help.pass.card", ["pass.fire", "pass.waiting_for_pass"]],
  ] as const) {
    for (const action of actions) {
      expect(tillHelpText(topic, "eu-ES"), action).toContain(`«${words[action]}»`);
    }
  }
});

it("uses the Galician order-entry labels in help", () => {
  const keys = ["help.menu.dishes", "help.order.send"] as const;
  const galician = Object.fromEntries(keys.map((key) => [key, tillHelpText(key, "gl-ES")]));
  for (const key of keys) {
    expect(galician[key], key).not.toBe(tillHelpEnglish[key]);
  }
  checkWords(tillHelpEnglish, galician);
  expect(galician["help.order.send"]).toContain("«" + tillCatalogues["gl-ES"]["action.send"] + "»");
  expect(galician["help.order.send"]).toContain("Unha quenda de pratos en espera");
  expect(galician["help.order.send"]).toContain(
    "«" + tillCatalogues["gl-ES"]["table.group_fire"] + "»",
  );
});

it.each([
  ["ca-ES", "Divideix a parts iguals"],
  ["ca-ES-valencia", "Dividix a parts iguals"],
  ["gl-ES", "Divide en partes iguais"],
])("uses the named ways to pay in %s help", (locale, share) => {
  const till =
    locale === "gl-ES"
      ? tillCatalogues[locale]
      : { ...tillCatalogues["ca-ES"], ...tillCatalogues[locale] };
  expect(till["bill_pay.way_share"]).toBe(share);
  expect(tillHelpText("help.payment", locale)).toContain(`«${share}»`);
});

it("names the Basque Sales page and accountant download in deferred payment help", () => {
  const help = tillHelpText("help.deferred_close", "eu-ES");
  expect(help).toContain(`«${dashboardText("nav.sales", "eu-ES")}»`);
  expect(help).toContain(`«${dashboardText("sales.export_accountant", "eu-ES")}»`);
});

it.each(["ca-ES", "ca-ES-valencia", "gl-ES"])(
  "uses the action names in %s correction help",
  (locale) => {
    const deferred = tillHelpText("help.deferred_close", locale);
    expect(deferred).toContain(`«${dashboardText("nav.sales", locale)}»`);
    expect(deferred).toContain(`«${dashboardText("sales.export_accountant", locale)}»`);
    if (locale === "gl-ES") expect(deferred).toContain("a conta queda pechada definitivamente");
    const refund = tillHelpText("help.give_money_back", locale);
    checkWords(tillHelpEnglish, {
      "help.deferred_close": deferred,
      "help.give_money_back": refund,
    });
    expect(refund).toContain(`«${tillText("floor.bills", locale)}»`);
    expect(refund).toContain(`«${tillText("find_page.refund", locale)}»`);
  },
);

it.each([
  ["ca-ES", "aquest"],
  ["ca-ES-valencia", "este"],
])("uses consistent ways-to-pay wording in %s", (locale, thisBill) => {
  const till = { ...tillCatalogues["ca-ES"], ...tillCatalogues[locale] };
  expect(till).not.toHaveProperty(["bill_pay.way_share_hint"]);
  expect(till).toMatchObject({
    "bill_pay.amount_question": `Quant paga ${thisBill} comensal?`,
    "bill_pay.items_question": `Toca els plats que paga ${thisBill} comensal`,
    "bill_pay.scope_items_none": `Tria els plats que paga ${thisBill} comensal`,
    "bill_pay.items_none": `No hi ha plats per triar en ${thisBill} compte.`,
  });
});

it.each(["ca-ES", "ca-ES-valencia", "gl-ES"])(
  "translates each Tables help topic in %s",
  (locale) => {
    const localized = Object.fromEntries(
      floorHelpKeys.map((key) => [key, tillHelpText(key, locale)]),
    );
    for (const key of floorHelpKeys) {
      expect(localized[key], key).not.toBe(tillHelpEnglish[key]);
    }
    checkWords(tillHelpEnglish, localized);
  },
);

it.each(["ca-ES", "ca-ES-valencia"])("translates Hardware help in %s", (locale) => {
  const key = "help.more.equipment";
  const text = tillHelpText(key, locale);
  expect(text).not.toBe(tillHelpEnglish[key]);
  checkWords(tillHelpEnglish, { [key]: text });
});

it.each([
  ["en", "its sticker"],
  ["es-ES", "su pegatina"],
] as const)(
  "calls the scannable sticker by the same name in Hardware help in %s",
  (locale, term) => {
    expect(tillHelpText("help.more.equipment", locale)).toContain(term);
  },
);

it.each([
  ["ca-ES", "torni"],
  ["ca-ES-valencia", "torne"],
] as const)("describes switched-off Hardware as deactivated in %s", (locale, reactivate) => {
  expect(tillText("equipment.printer_switched_off", locale)).toContain("està desactivada");
  expect(tillText("equipment.switched_off", locale)).toContain("està desactivat");
  expect(tillText("pay_equipment.printer_switched_off", locale)).toContain(
    `està desactivada. El tiquet s’imprimirà quan la impressora es ${reactivate} a activar.`,
  );
});

it("keeps the Valencian wording in the Hardware window and Pay sheet", () => {
  const locale = "ca-ES-valencia";
  expect(tillText("equipment.scan_not_available", locale)).toBe(
    "L’equipament no està disponible en este dispositiu.",
  );
  expect(tillText("equipment.free_to_choose", locale)).toBe("Disponible per a triar");
  expect(tillText("device_sheet.caption", locale)).toContain("repetix si cal");
  expect(tillHelpText("help.more.equipment", locale)).toContain("imprimix este dispositiu");
});

it("names the same Galician actions in Setup and Dashboard", () => {
  const setup = setupCatalogues["gl-ES"]!;
  expect([setup["shell.problem_report.title"], setup["reset.heading"]]).toEqual([
    dashboardText("problem_report.title", "gl-ES"),
    dashboardText("servers.self_reset", "gl-ES"),
  ]);
});

it.each([
  ["en", { ...setupEnglish }, { ...dashboardEnglish }],
  ["es", { ...setupSpanish }, { ...dashboardSpanish }],
  ["ca-ES", setupCatalogues["ca-ES"]!, regionalDashboardCatalogues["ca-ES"]!],
  [
    "ca-ES-valencia",
    { ...setupCatalogues["ca-ES"], ...setupCatalogues["ca-ES-valencia"] },
    { ...regionalDashboardCatalogues["ca-ES"], ...regionalDashboardCatalogues["ca-ES-valencia"] },
  ],
  ["gl-ES", setupCatalogues["gl-ES"]!, dashboardGalician],
] as const)(
  "names on the %s recovery pack the buttons and fields of the screens it sends a person to",
  (locale, setup: Strings, dashboard: Strings) => {
    const { steps, continuous, scheduled, cloud, none, fields } = PACK_WORDS[locale].recovery;
    const named: [string, string[]][] = [
      [steps[1]!, [setup["connection.join"]!]],
      [steps[4]!, [setup["restore.preview_action"]!, setup["restore.submit"]!]],
      [continuous.say, [setup["role.bucket.heading"]!]],
      [scheduled.say, [setup["role.bucket.heading"]!]],
      [cloud.say, [setup["role.restore.heading"]!, setup["restore.cloud_restore"]!]],
      [none, [dashboard["nav.backup"]!]],
    ];
    for (const [sentence, names] of named)
      for (const name of names) {
        const [before, after] = sentence.split(name);
        expect(before, name).toMatch(/ $/);
        expect(after, name).toMatch(/^[ ,.]/);
      }
    expect(fields).toMatchObject({
      address: setup["restore_bucket.field.endpoint"],
      bucket: setup["restore_bucket.field.bucket"],
      region: setup["restore_bucket.field.region"],
      folder: setup["restore_bucket.field.prefix"],
    });
  },
);

it("uses Galician series labels on the first setup screen", () => {
  expect(seriesPurposeLabel("standard", "gl-ES")).toBe("Facturas simplificadas (tíckets)");
});

it.each([
  ["ca-ES", "Treu del local", "Treu de la llista"],
  ["ca-ES-valencia", "Trau del local", "Trau de la llista"],
  ["gl-ES", "Retira do local", "Quita da lista"],
] as const)(
  "uses the same row actions in setup recovery instructions in %s",
  (locale, remove, clear) => {
    const base = locale === "ca-ES-valencia" ? "ca-ES" : locale;
    const setup = { ...setupCatalogues[base], ...setupCatalogues[locale] };
    expect(setup["reset.remove_after"]).toContain(remove);
    expect(setup["reset.remove_after"]).toContain(clear);
    const dashboard: Strings = {
      ...regionalDashboardCatalogues[base],
      ...regionalDashboardCatalogues[locale],
    };
    expect(dashboard["servers.remove"]).toBe(remove);
    expect(dashboard["servers.clear"]).toBe(clear);
    expect(dashboard["nav.servers"]).toBe(dashboard["servers.title"]);
    expect(setup["reset.remove_plain"]).toContain(
      `${dashboard["nav.group.configuration"]} → ${dashboard["nav.servers"]}`,
    );
    expect(setup["reset.remove_plain"]).toContain(`«${dashboard["servers.standing.removed"]}»`);
    expect(setup["handover.emergency.done_action"]).toBe(dashboard["servers.reset_spare"]);
    expect(setup["reset.submit"]).toBe(dashboard["servers.self_reset"]);
    expect(setup["connect.waiting.confirmed"]).toContain(dashboard["servers.join_add"]);
    expect(dashboard["servers.join_waiting"]).toContain(setup["connect.join"]);
  },
);

const topics: {
  name: string;
  english: Strings;
  base: Strings;
  overrides?: Strings;
  slots?: RegExp;
  sameAsEnglish?: readonly string[];
}[] = [
  {
    name: "Galician Dashboard",
    english: dashboardEnglish,
    base: { ...TABLE_CUSTOMISATION_STRINGS["gl-ES"], ...dashboardGalician },
  },
  {
    name: "Galician Dashboard refusals",
    english: localizedCodeText(dashboardCodes, "en"),
    base: localizedCodeText(dashboardCodes, "gl-ES"),
  },
  {
    name: "Galician till",
    english: tillEnglish,
    base: {
      ...tillCatalogues["gl-ES"],
      ...tillHoursAndDrawer(tillCatalogues["gl-ES"], "{plural}"),
    },
  },
  { name: "Spanish setup", english: setupEnglish, base: setupSpanish },
  {
    name: "Basque reset",
    sameAsEnglish: [],
    english: { ...RESET_BOX.en, ...RECOVERY_RESET.en },
    base: { ...RESET_BOX.eu, ...RECOVERY_RESET.eu },
  },
  {
    name: "Basque setup",
    english: setupEnglish,
    base: setupCatalogues["eu-ES"] ?? {},
    sameAsEnglish: [
      "cert_help.firefox.title",
      "cert_help.mac.title",
      "cert_help.windows.title",
      "config_preview.same.copy",
      "connect.primary_url.hint",
      "email.server.hint",
    ],
  },
  {
    name: "Basque first owner",
    english: initialOwnerStrings.en,
    base: initialOwnerWords("eu-ES"),
    sameAsEnglish: [],
  },
  {
    name: "Basque fiscal prompts",
    english: initialSetupStrings.en,
    base: initialSetupWords("eu-ES"),
    sameAsEnglish: [],
  },
  {
    name: "Galician first owner",
    sameAsEnglish: [],
    english: initialOwnerStrings.en,
    base: initialOwnerWords("gl-ES"),
  },
  {
    name: "Galician fiscal prompts",
    sameAsEnglish: [],
    english: initialSetupStrings.en,
    base: initialSetupWords("gl-ES"),
  },
  {
    sameAsEnglish: [],
    name: "Basque fiscal series",
    english: Object.fromEntries(seriesPurposes.map((key) => [key, fiscalSetupStrings.en[key]])),
    base: Object.fromEntries(
      seriesPurposes.map((key) => [key, seriesPurposeLabel(key, fiscalSetupLocale("eu-ES"))]),
    ),
  },
  {
    sameAsEnglish: [],
    name: "Basque first clock",
    english: firstHourStrings.en,
    base: firstHourStrings[fiscalSetupLocale("eu-ES")],
  },
  {
    sameAsEnglish: [],
    name: "Basque recovery",
    english: clockText(recoveryHourStrings.en),
    base: clockText(recoveryHourStrings[fiscalSetupLocale("eu-ES")]),
  },
  {
    sameAsEnglish: [],
    name: "Basque emergency clock",
    english: clockText(emergencyClockWords.en),
    base: clockText(emergencyClockWords[fiscalSetupLocale("eu-ES")]),
  },
  {
    sameAsEnglish: [],
    name: "Basque restore wait",
    english: restoreWaitText(restoreWaitWords.en),
    base: restoreWaitText(restoreWaitWords[fiscalSetupLocale("eu-ES")]),
  },
  {
    sameAsEnglish: [],
    name: "Basque agency test refusals",
    english: localizedCodeText(AGENCY_TEST_STRINGS, "en"),
    base: localizedCodeText(AGENCY_TEST_STRINGS, "eu-ES"),
  },
  {
    sameAsEnglish: [],
    name: "Basque tax module Go live causes",
    english: localizedCodeText(GO_LIVE_CAUSE_STRINGS, "en"),
    base: localizedCodeText(GO_LIVE_CAUSE_STRINGS, "eu-ES"),
  },
  {
    sameAsEnglish: [],
    name: "Basque device invoices",
    english: deviceInvoicesWords.en,
    base: deviceInvoicesWords[fiscalSetupLocale("eu-ES")],
  },
  {
    sameAsEnglish: [],
    name: "Basque handover wait",
    english: promotionWords.controlled.en,
    base: promotionWords.controlled[fiscalSetupLocale("eu-ES")],
  },
  {
    sameAsEnglish: [],
    name: "Basque emergency wait",
    english: promotionWords.emergency.en,
    base: promotionWords.emergency[fiscalSetupLocale("eu-ES")],
  },
  {
    sameAsEnglish: [],
    name: "Galician fiscal series",
    english: Object.fromEntries(seriesPurposes.map((key) => [key, fiscalSetupStrings.en[key]])),
    base: Object.fromEntries(seriesPurposes.map((key) => [key, seriesPurposeLabel(key, "gl-ES")])),
  },
  {
    sameAsEnglish: [],
    name: "Galician first clock",
    english: firstHourStrings.en,
    base: firstHourStrings["gl-ES"],
  },
  {
    sameAsEnglish: [],
    name: "Galician recovery",
    english: clockText(recoveryHourStrings.en),
    base: clockText(recoveryHourStrings["gl-ES"]),
  },
  {
    sameAsEnglish: [],
    name: "Galician emergency clock",
    english: clockText(emergencyClockWords.en),
    base: clockText(emergencyClockWords["gl-ES"]),
  },
  {
    sameAsEnglish: [],
    name: "Galician restore wait",
    english: restoreWaitText(restoreWaitWords.en),
    base: restoreWaitText(restoreWaitWords["gl-ES"]),
  },
  {
    sameAsEnglish: [],
    name: "Galician agency test refusals",
    english: localizedCodeText(AGENCY_TEST_STRINGS, "en"),
    base: localizedCodeText(AGENCY_TEST_STRINGS, "gl-ES"),
  },
  {
    sameAsEnglish: [],
    name: "Galician tax module Go live causes",
    english: localizedCodeText(GO_LIVE_CAUSE_STRINGS, "en"),
    base: localizedCodeText(GO_LIVE_CAUSE_STRINGS, "gl-ES"),
  },
  {
    sameAsEnglish: [],
    name: "Galician device invoices",
    english: deviceInvoicesWords.en,
    base: deviceInvoicesWords["gl-ES"],
  },
  {
    sameAsEnglish: [],
    name: "Galician handover wait",
    english: promotionWords.controlled.en,
    base: promotionWords.controlled["gl-ES"],
  },
  {
    sameAsEnglish: [],
    name: "Galician emergency wait",
    english: promotionWords.emergency.en,
    base: promotionWords.emergency["gl-ES"],
  },
  {
    name: "Galician setup",
    sameAsEnglish: [
      "admin.pin.label",
      "cert_help.firefox.title",
      "cert_help.mac.title",
      "cert_help.windows.title",
      "config_preview.same.copy",
      "connect.primary_url.hint",
      "email.server.hint",
    ],
    english: setupEnglish,
    base: setupCatalogues["gl-ES"] ?? {},
  },
  {
    name: "Catalan and Valencian setup",
    english: setupEnglish,
    base: setupCatalogues["ca-ES"],
    overrides: setupCatalogues["ca-ES-valencia"],
  },
  {
    name: "Catalan and Valencian first-owner setup",
    english: initialOwnerStrings.en,
    base: initialOwnerWords("ca-ES"),
    overrides: initialOwnerValencia,
  },
  {
    name: "Catalan and Valencian fiscal filing and certificates",
    english: AEAT_CERTIFICATE_STRINGS.en,
    base: AEAT_CERTIFICATE_STRINGS["ca-ES"],
    overrides: AEAT_CERTIFICATE_STRINGS["ca-ES-valencia"],
  },
  {
    name: "Catalan and Valencian certificate refusals",
    english: localizedCodeText(AEAT_CERTIFICATE_CODE_MESSAGES, "en"),
    base: localizedCodeText(AEAT_CERTIFICATE_CODE_MESSAGES, "ca-ES"),
    overrides: localizedCodeText(AEAT_CERTIFICATE_CODE_MESSAGES, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian outside custody",
    english: custodyStrings("en"),
    base: custodyStrings("ca-ES"),
    overrides: custodyStrings("ca-ES-valencia"),
    sameAsEnglish: [],
  },
  {
    name: "Catalan and Valencian fiscal setup prompts",
    english: initialSetupStrings.en,
    base: initialSetupCa,
    overrides: initialSetupValencia,
  },
  {
    name: "Catalan and Valencian fiscal clock and recovery-pack steps",
    english: firstHourStrings.en,
    base: firstHourStrings["ca-ES"],
    overrides: firstHourValencia,
  },
  {
    name: "Catalan and Valencian fiscal series labels",
    english: Object.fromEntries(seriesPurposes.map((key) => [key, fiscalSetupStrings.en[key]])),
    base: seriesPurposeCa,
  },
  {
    name: "Catalan and Valencian fiscal restore and handover",
    english: clockText(recoveryHourStrings.en),
    base: clockText(recoveryHourStrings["ca-ES"]),
    overrides: clockText(recoveryHourValencia),
  },
  {
    name: "Catalan and Valencian emergency switch clock",
    english: clockText(emergencyClockWords.en),
    base: clockText(emergencyClockWords["ca-ES"]),
    overrides: clockText(emergencyClockValencia),
  },
  {
    name: "Catalan and Valencian automatic restore wait",
    english: restoreWaitText(restoreWaitWords.en),
    base: restoreWaitText(restoreWaitWords["ca-ES"]),
    overrides: restoreWaitValencia,
  },
  {
    name: "Catalan and Valencian agency test refusals",
    english: localizedCodeText(AGENCY_TEST_STRINGS, "en"),
    base: localizedCodeText(AGENCY_TEST_STRINGS, "ca-ES"),
    overrides: {},
  },
  {
    name: "Catalan and Valencian tax module Go live causes",
    english: localizedCodeText(GO_LIVE_CAUSE_STRINGS, "en"),
    base: localizedCodeText(GO_LIVE_CAUSE_STRINGS, "ca-ES"),
    overrides: localizedCodeText(GO_LIVE_CAUSE_STRINGS, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian invoices seen on this device",
    english: deviceInvoicesWords.en,
    base: deviceInvoicesWords["ca-ES"],
    overrides: deviceInvoicesValencia,
  },
  {
    name: "Catalan and Valencian planned handover wait",
    english: promotionWords.controlled.en,
    base: promotionWords.controlled["ca-ES"],
    overrides: controlledWaitValencia,
  },
  {
    name: "Catalan and Valencian emergency switch wait",
    english: promotionWords.emergency.en,
    base: promotionWords.emergency["ca-ES"],
    overrides: emergencyWaitValencia,
  },
  {
    name: "Galician staff downloads",
    english: galicianDownloadSource("en"),
    base: galicianDownloadSource("gl-ES"),
    sameAsEnglish: [
      "accountant.invoiceColumns.total",
      "accountant.purchaseColumns.12",
      "copiedBills.columns.4",
      "deferred.total",
      "oldBox.hoursColumns.7",
      "oldBox.paymentColumns.14",
    ],
  },
  {
    name: "Catalan recovery pack",
    english: packText("en"),
    base: packText("ca-ES"),
  },
  {
    name: "Valencian recovery pack",
    english: packText("en"),
    base: packText("ca-ES-valencia"),
  },
  {
    name: "Catalan startup waiting pages",
    english: startupText("en-GB"),
    base: startupText("ca-ES"),
  },
  {
    name: "Valencian startup waiting pages",
    english: startupText("en-GB"),
    base: startupText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian accountant workbook",
    english: accountantWorkbookText("en"),
    base: accountantWorkbookText("ca-ES"),
    overrides: differingFrom(
      accountantWorkbookText("ca-ES"),
      accountantWorkbookText("ca-ES-valencia"),
    ),
  },
  {
    name: "Catalan and Valencian tax-office month and corrections workbooks",
    english: officeExportText("en"),
    base: officeExportText("ca-ES"),
    overrides: differingFrom(officeExportText("ca-ES"), officeExportText("ca-ES-valencia")),
  },
  {
    name: "Catalan and Valencian printed category sales and drawer close",
    english: printedReportText("en-GB"),
    base: printedReportText("ca-ES"),
    overrides: differingFrom(printedReportText("ca-ES"), printedReportText("ca-ES-valencia")),
  },
  {
    name: "Catalan and Valencian working-time record",
    english: workingTimeRecordText("en"),
    base: workingTimeRecordText("ca-ES"),
    overrides: differingFrom(
      workingTimeRecordText("ca-ES"),
      workingTimeRecordText("ca-ES-valencia"),
    ),
  },
  {
    name: "Catalan and Valencian copied bills workbook",
    english: copiedBillsText("en"),
    base: copiedBillsText("ca-ES"),
    overrides: differingFrom(copiedBillsText("ca-ES"), copiedBillsText("ca-ES-valencia")),
  },
  {
    name: "Catalan and Valencian personal-data README",
    english: personalDataReadmeText("en"),
    base: personalDataReadmeText("ca-ES"),
    overrides: differingFrom(
      personalDataReadmeText("ca-ES"),
      personalDataReadmeText("ca-ES-valencia"),
    ),
  },
  {
    name: "Spanish till order counts",
    english: orderCounts(tillEnglish),
    base: orderCounts(tillSpanish),
  },
  {
    name: "Catalan and Valencian till Tables",
    english: tillTables(tillEnglish),
    base: tillTables(tillCatalogues["ca-ES"]),
    overrides: tillTables(tillCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian till table refusals",
    english: localizedCodeText(tillTableCodes, "en"),
    base: localizedCodeText(tillTableCodes, "ca-ES"),
    overrides: localizedCodeText(tillTableCodes, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian till table changes, copied bills and zone switching",
    english: tillTableChangeText(tillEnglish),
    base: tillTableChangeText(tillCatalogues["ca-ES"]),
    overrides: tillTableChangeText(tillCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian till copied-bill, bill and dish refusals",
    english: localizedCodeText(tillTableChangeCodes, "en"),
    base: localizedCodeText(tillTableChangeCodes, "ca-ES"),
    overrides: localizedCodeText(tillTableChangeCodes, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian till order entry",
    english: tillOrderEntry(tillEnglish),
    base: tillOrderEntry(tillCatalogues["ca-ES"]),
    overrides: tillOrderEntry(tillCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian till order-entry refusals",
    english: localizedCodeText(tillOrderCodes, "en"),
    base: localizedCodeText(tillOrderCodes, "ca-ES"),
    overrides: localizedCodeText(tillOrderCodes, "ca-ES-valencia"),
  },
  ...["DINING_FIXED", "NAMED_STATION_MESSAGES"].map((table) => ({
    name: `Catalan and Valencian till order-entry refusals (${table})`,
    english: localizedCodeText(tillCodeTables[table], "en"),
    base: localizedCodeText(tillCodeTables[table], "ca-ES"),
    overrides: localizedCodeText(tillCodeTables[table], "ca-ES-valencia"),
  })),
  {
    name: "Catalan and Valencian till Pay",
    english: tillPay(tillEnglish),
    base: tillPay(tillCatalogues["ca-ES"]),
    overrides: tillPay(tillCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian till Find a bill",
    english: tillFindBill(tillEnglish),
    base: tillFindBill(tillCatalogues["ca-ES"]),
    overrides: tillFindBill(tillCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian till payment deferrals, corrections and invoice delivery",
    english: tillCorrections(tillEnglish),
    base: tillCorrections(tillCatalogues["ca-ES"]),
    overrides: tillCorrections(tillCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian till hours, attendance and drawer",
    english: tillHoursAndDrawer(tillEnglish),
    base: tillHoursAndDrawer(tillCatalogues["ca-ES"]),
    overrides: tillHoursAndDrawer(tillCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian till hours, attendance and drawer refusals",
    english: localizedCodeText(tillHoursAndDrawerCodes, "en"),
    base: localizedCodeText(tillHoursAndDrawerCodes, "ca-ES"),
    overrides: localizedCodeText(tillHoursAndDrawerCodes, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian till schedule and department transfers",
    english: tillScheduleAndTransfers(tillEnglish),
    base: tillScheduleAndTransfers(tillCatalogues["ca-ES"]),
    overrides: tillScheduleAndTransfers(tillCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian till schedule and department transfer refusals",
    english: localizedCodeText(tillScheduleAndTransferCodes, "en"),
    base: localizedCodeText(tillScheduleAndTransferCodes, "ca-ES"),
    overrides: localizedCodeText(tillScheduleAndTransferCodes, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian till payment correction and delivery refusals",
    english: localizedCodeText(tillCorrectionCodes, "en"),
    base: localizedCodeText(tillCorrectionCodes, "ca-ES"),
    overrides: localizedCodeText(tillCorrectionCodes, "ca-ES-valencia"),
  },
  ...tillCorrectionCodeTables.map((table) => ({
    name: `Catalan and Valencian till correction refusals (${table})`,
    english: localizedCodeText(tillCodeTables[table], "en"),
    base: localizedCodeText(tillCodeTables[table], "ca-ES"),
    overrides: localizedCodeText(tillCodeTables[table], "ca-ES-valencia"),
  })),
  {
    name: "Catalan and Valencian till discounts",
    english: tillDiscounts(tillEnglish),
    base: tillDiscounts(tillCatalogues["ca-ES"]),
    overrides: tillDiscounts(tillCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian till discount refusals",
    english: localizedCodeText(tillDiscountCodes, "en"),
    base: localizedCodeText(tillDiscountCodes, "ca-ES"),
    overrides: localizedCodeText(tillDiscountCodes, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian till bill print refusals",
    english: localizedCodeText(tillBillPrintCodes, "en"),
    base: localizedCodeText(tillBillPrintCodes, "ca-ES"),
    overrides: localizedCodeText(tillBillPrintCodes, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian till Pay refusals",
    english: localizedCodeText(tillPayCodes, "en"),
    base: localizedCodeText(tillPayCodes, "ca-ES"),
    overrides: localizedCodeText(tillPayCodes, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian till Charge-only refusals",
    english: localizedCodeText(tillCodeTables.CASH_TAKES, "en"),
    base: localizedCodeText(tillCodeTables.CASH_TAKES, "ca-ES"),
    overrides: localizedCodeText(tillCodeTables.CASH_TAKES, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian till Counter refresh, Send and excess",
    english: tillCounterChanges(tillEnglish),
    base: tillCounterChanges(tillCatalogues["ca-ES"]),
    overrides: tillCounterChanges(tillCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian till Counter refusals",
    english: localizedCodeText(tillCounterChangeCodes, "en"),
    base: localizedCodeText(tillCounterChangeCodes, "ca-ES"),
    overrides: localizedCodeText(tillCounterChangeCodes, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian till Hardware",
    english: tillHardware(tillEnglish),
    base: tillHardware(tillCatalogues["ca-ES"]),
    overrides: tillHardware(tillCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian till Hardware refusals",
    english: localizedCodeText(tillHardwareCodes, "en"),
    base: localizedCodeText(tillHardwareCodes, "ca-ES"),
    overrides: localizedCodeText(tillHardwareCodes, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian till Counter and kitchen",
    english: tillKitchen(tillEnglish),
    base: tillKitchen(tillCatalogues["ca-ES"]),
    overrides: tillKitchen(tillCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian till kitchen refusals",
    english: localizedCodeText(tillKitchenCodes, "en"),
    base: localizedCodeText(tillKitchenCodes, "ca-ES"),
    overrides: localizedCodeText(tillKitchenCodes, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian till recovery and staff notices",
    english: tillRecovery(tillEnglish),
    base: tillRecovery(tillCatalogues["ca-ES"]),
    overrides: tillRecovery(tillCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian till recovery refusals",
    english: localizedCodeText(tillRecoveryCodes, "en"),
    base: localizedCodeText(tillRecoveryCodes, "ca-ES"),
    overrides: localizedCodeText(tillRecoveryCodes, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian till sign-in, pairing and shell",
    english: tillSignInAndShell(tillEnglish),
    base: tillSignInAndShell(tillCatalogues["ca-ES"]),
    overrides: tillSignInAndShell(tillCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian till sign-in and pairing refusals",
    english: Object.fromEntries(tillSignInCodes.map(([code, words]) => [code, words.en!])),
    base: Object.fromEntries(
      tillSignInCodes.flatMap(([code, words]) =>
        words["ca-ES"] === undefined ? [] : [[code, words["ca-ES"]]],
      ),
    ),
    overrides: Object.fromEntries(
      tillSignInCodes.flatMap(([code, words]) =>
        words["ca-ES-valencia"] === undefined ? [] : [[code, words["ca-ES-valencia"]]],
      ),
    ),
  },
  {
    name: "Basque fiscal filing and certificates",
    english: AEAT_CERTIFICATE_STRINGS.en,
    base: AEAT_CERTIFICATE_STRINGS["eu-ES"],
  },
  {
    name: "Basque certificate export guides",
    english: localizedCodeText(EXPORT_GUIDE_STRINGS, "en"),
    base: localizedCodeText(EXPORT_GUIDE_STRINGS, "eu-ES"),
  },
  {
    name: "Basque certificate refusals",
    english: localizedCodeText(AEAT_CERTIFICATE_CODE_MESSAGES, "en"),
    base: localizedCodeText(AEAT_CERTIFICATE_CODE_MESSAGES, "eu-ES"),
  },
  {
    name: "Basque outside custody",
    english: custodyStrings("en"),
    base: custodyStrings("eu-ES"),
  },
  {
    name: "Basque invoice identity recovery",
    english: CONFLICT_RECOVERY_STRINGS.en,
    base: CONFLICT_RECOVERY_STRINGS["eu-ES"],
  },
  {
    name: "Basque till discounts",
    english: tillDiscounts(tillEnglish),
    base: tillDiscounts(tillCatalogues["eu-ES"]),
  },
  {
    name: "Galician till discounts",
    english: tillDiscounts(tillEnglish),
    base: tillDiscounts(tillCatalogues["gl-ES"]),
  },
  {
    name: "Basque till discount refusals",
    english: localizedCodeText(tillDiscountCodes, "en"),
    base: localizedCodeText(tillDiscountCodes, "eu-ES"),
  },
  {
    name: "Galician till discount refusals",
    english: localizedCodeText(tillDiscountCodes, "en"),
    base: localizedCodeText(tillDiscountCodes, "gl-ES"),
  },
  {
    name: "Galician till schedule and department transfers",
    english: tillScheduleAndTransfers(tillEnglish),
    base: tillScheduleAndTransfers(tillCatalogues["gl-ES"]),
  },
  {
    name: "Galician till schedule and department transfer refusals",
    english: localizedCodeText(tillScheduleAndTransferCodes, "en"),
    base: localizedCodeText(tillScheduleAndTransferCodes, "gl-ES"),
  },
  {
    name: "Galician till Hours and drawer",
    english: tillHoursAndDrawer(tillEnglish),
    base: tillHoursAndDrawer(tillCatalogues["gl-ES"], "{plural}"),
  },
  {
    name: "Galician till Hours and drawer refusals",
    english: localizedCodeText(tillHoursAndDrawerCodes, "en"),
    base: localizedCodeText(tillHoursAndDrawerCodes, "gl-ES"),
  },
  {
    name: "Galician till payment deferrals, corrections and invoice delivery",
    english: tillCorrections(tillEnglish),
    base: tillCorrections(tillCatalogues["gl-ES"]),
  },
  {
    name: "Galician till payment correction and delivery refusals",
    english: localizedCodeText(tillCorrectionCodes, "en"),
    base: localizedCodeText(tillCorrectionCodes, "gl-ES"),
  },
  ...tillCorrectionCodeTables.map((table) => ({
    name: `Galician till correction refusals (${table})`,
    english: localizedCodeText(tillCodeTables[table], "en"),
    base: localizedCodeText(tillCodeTables[table], "gl-ES"),
  })),
  {
    name: "Galician till Find a bill",
    english: tillFindBill(tillEnglish),
    base: tillFindBill(tillCatalogues["gl-ES"]),
  },
  {
    name: "Basque till Pay",
    english: tillPay(tillEnglish),
    base: tillPay(tillCatalogues["eu-ES"]),
  },
  {
    name: "Galician till Pay",
    english: tillPay(tillEnglish),
    base: tillPay(tillCatalogues["gl-ES"]),
  },
  {
    name: "Galician till Pay refusals",
    english: localizedCodeText(tillPayCodes, "en"),
    base: localizedCodeText(tillPayCodes, "gl-ES"),
  },
  {
    name: "Galician till Charge-only refusals",
    english: localizedCodeText(tillCodeTables.CASH_TAKES, "en"),
    base: localizedCodeText(tillCodeTables.CASH_TAKES, "gl-ES"),
  },
  {
    name: "Galician till bill print refusals",
    english: localizedCodeText(tillBillPrintCodes, "en"),
    base: localizedCodeText(tillBillPrintCodes, "gl-ES"),
  },
  {
    name: "Galician till Counter and kitchen",
    english: tillKitchen(tillEnglish),
    base: tillKitchen(tillCatalogues["gl-ES"]),
  },
  {
    name: "Galician till kitchen refusals",
    english: localizedCodeText(tillKitchenCodes, "en"),
    base: localizedCodeText(tillKitchenCodes, "gl-ES"),
  },
  {
    name: "Galician till Counter refresh, Send and excess",
    english: tillCounterChanges(tillEnglish),
    base: tillCounterChanges(tillCatalogues["gl-ES"]),
  },
  {
    name: "Galician till Counter refusals",
    english: localizedCodeText(tillCounterChangeCodes, "en"),
    base: localizedCodeText(tillCounterChangeCodes, "gl-ES"),
  },
  {
    name: "Basque till Counter and kitchen",
    english: tillKitchen(tillEnglish),
    base: tillKitchen(tillCatalogues["eu-ES"]),
  },
  {
    name: "Basque till kitchen refusals",
    english: localizedCodeText(tillKitchenCodes, "en"),
    base: localizedCodeText(tillKitchenCodes, "eu-ES"),
  },
  {
    name: "Basque till Counter refresh, Send and excess",
    english: tillCounterChanges(tillEnglish),
    base: tillCounterChanges(tillCatalogues["eu-ES"]),
  },
  {
    name: "Basque till Counter refusals",
    english: localizedCodeText(tillCounterChangeCodes, "en"),
    base: localizedCodeText(tillCounterChangeCodes, "eu-ES"),
  },
  {
    name: "Basque till order entry",
    english: tillOrderEntry(tillEnglish),
    base: tillOrderEntry(tillCatalogues["eu-ES"]),
  },
  {
    name: "Basque till order-entry refusals",
    english: localizedCodeText(tillOrderCodes, "en"),
    base: localizedCodeText(tillOrderCodes, "eu-ES"),
  },
  ...["DINING_FIXED", "NAMED_STATION_MESSAGES"].map((table) => ({
    name: "Basque till order-entry refusals (" + table + ")",
    english: localizedCodeText(tillCodeTables[table], "en"),
    base: localizedCodeText(tillCodeTables[table], "eu-ES"),
  })),
  {
    name: "Basque till Tables",
    english: tillTables(tillEnglish),
    base: tillTables(tillCatalogues["eu-ES"]),
  },
  {
    name: "Basque till Tables refusals",
    english: localizedCodeText(tillTableCodes, "en"),
    base: localizedCodeText(tillTableCodes, "eu-ES"),
  },
  {
    name: "Basque till sign-in, pairing and shell",
    english: tillSignInAndShell(tillEnglish, /^device\.paired_/),
    base: tillSignInAndShell(tillCatalogues["eu-ES"], /^device\.paired_/),
  },
  {
    name: "Basque till sign-in and pairing refusals",
    english: localizedCodeText(Object.fromEntries(tillSignInCodes), "en"),
    base: localizedCodeText(Object.fromEntries(tillSignInCodes), "eu-ES"),
  },
  {
    name: "Galician till Tables",
    english: tillTables(tillEnglish),
    base: tillTables(tillCatalogues["gl-ES"]),
  },
  {
    name: "Galician till Tables refusals",
    english: localizedCodeText(tillTableCodes, "en"),
    base: localizedCodeText(tillTableCodes, "gl-ES"),
  },
  {
    name: "Galician till order entry",
    english: tillOrderEntry(tillEnglish),
    base: tillOrderEntry(tillCatalogues["gl-ES"]),
  },
  {
    name: "Galician till late send",
    english: tillLateSend(tillEnglish),
    base: tillLateSend(tillCatalogues["gl-ES"]),
  },
  {
    name: "Galician till order-entry refusals",
    english: localizedCodeText(tillOrderCodes, "en"),
    base: localizedCodeText(tillOrderCodes, "gl-ES"),
  },
  ...["DINING_FIXED", "NAMED_STATION_MESSAGES"].map((table) => ({
    name: "Galician till order-entry refusals (" + table + ")",
    english: localizedCodeText(tillCodeTables[table], "en"),
    base: localizedCodeText(tillCodeTables[table], "gl-ES"),
  })),
  {
    name: "Basque till recovery and staff notices",
    english: tillRecovery(tillEnglish),
    base: tillRecovery(tillCatalogues["eu-ES"]),
  },
  {
    name: "Basque till recovery refusals",
    english: localizedCodeText(tillRecoveryCodes, "en"),
    base: localizedCodeText(tillRecoveryCodes, "eu-ES"),
  },
  {
    name: "Galician till recovery and staff notices",
    english: tillRecovery(tillEnglish),
    base: tillRecovery(tillCatalogues["gl-ES"]),
  },
  {
    name: "Galician till recovery refusals",
    english: localizedCodeText(tillRecoveryCodes, "en"),
    base: localizedCodeText(tillRecoveryCodes, "gl-ES"),
  },
  {
    name: "Galician till sign-in, pairing and shell",
    english: tillSignInAndShell(tillEnglish, /^device\.paired_/),
    base: tillSignInAndShell(tillCatalogues["gl-ES"], /^device\.paired_/),
  },
  {
    name: "Galician till sign-in and pairing refusals",
    english: localizedCodeText(Object.fromEntries(tillSignInCodes), "en"),
    base: localizedCodeText(Object.fromEntries(tillSignInCodes), "gl-ES"),
  },
  {
    name: "Catalan and Valencian dashboard sign-in and navigation",
    english: dashboardSignInAndShell(dashboardEnglish),
    base: catalanSignInAndShell,
    overrides: valencianSignInAndShell,
  },
  {
    name: "Basque dashboard sign-in and navigation",
    english: dashboardSignInAndShell(dashboardEnglish),
    base: dashboardSignInAndShell(dashboardCatalogues["eu-ES"] ?? {}),
  },
  {
    name: "Galician dashboard sign-in and navigation",
    english: dashboardSignInAndShell(dashboardEnglish),
    base: dashboardSignInAndShell(dashboardGalician),
  },
  {
    name: "Catalan and Valencian dashboard Account settings",
    english: dashboardAccountSettings(dashboardEnglish),
    base: dashboardAccountSettings(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardAccountSettings(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian dashboard Account settings refusals",
    english: localizedCodeText(dashboardAccountCodes, "en"),
    base: localizedCodeText(dashboardAccountCodes, "ca-ES"),
    overrides: localizedCodeText(dashboardAccountCodes, "ca-ES-valencia"),
  },
  {
    name: "Basque dashboard Account settings",
    english: dashboardAccountSettings(dashboardEnglish),
    base: dashboardAccountSettings(dashboardCatalogues["eu-ES"] ?? {}),
  },
  {
    name: "Basque dashboard Account settings refusals",
    english: localizedCodeText(dashboardAccountCodes, "en"),
    base: localizedCodeText(dashboardAccountCodes, "eu-ES"),
  },
  {
    name: "Basque dashboard shell and sign-in messages",
    english: dashboardSignInCodeText("en"),
    base: dashboardSignInCodeText("eu-ES"),
  },
  {
    name: "Galician dashboard Account settings",
    english: dashboardAccountSettings(dashboardEnglish),
    base: dashboardAccountSettings(dashboardGalician),
  },
  {
    name: "Galician dashboard Account settings refusals",
    english: localizedCodeText(dashboardAccountCodes, "en"),
    base: localizedCodeText(dashboardAccountCodes, "gl-ES"),
  },
  {
    name: "Galician dashboard shell and sign-in messages",
    english: dashboardSignInCodeText("en"),
    base: dashboardSignInCodeText("gl-ES"),
  },
  {
    name: "Basque shared table and search controls",
    english: { ...tableWords.en, ...searchWords.en, ...TABLE_CUSTOMISATION_STRINGS.en },
    base: { ...tableWords.eu, ...searchWords.eu, ...TABLE_CUSTOMISATION_STRINGS["eu-ES"] },
  },
  {
    name: "Basque dashboard Adjustments",
    english: ADJUSTMENTS_STRINGS.en,
    base: ADJUSTMENTS_STRINGS["eu-ES"] ?? {},
  },
  {
    name: "Basque dashboard Adjustments refusals",
    english: localizedCodeText(ADJUSTMENTS_CODE_MESSAGES, "en"),
    base: localizedCodeText(ADJUSTMENTS_CODE_MESSAGES, "eu-ES"),
  },
  {
    name: "Basque dashboard Orders",
    english: dashboardOrdersAndTable(dashboardEnglish),
    base: dashboardOrdersAndTable(dashboardCatalogues["eu-ES"] ?? {}),
  },
  {
    name: "Basque dashboard invoice delivery and customer refusals",
    english: localizedCodeText(dashboardInvoiceCodes, "en"),
    base: localizedCodeText(dashboardInvoiceCodes, "eu-ES"),
  },
  {
    name: "Basque dashboard Orders refusals",
    english: localizedCodeText(dashboardOrdersCodes, "en"),
    base: localizedCodeText(dashboardOrdersCodes, "eu-ES"),
  },
  {
    name: "Galician dashboard Orders",
    english: dashboardOrdersAndTable(dashboardEnglish),
    base: dashboardOrdersAndTable(dashboardGalician),
  },
  {
    name: "Galician dashboard Orders refusals",
    english: localizedCodeText(dashboardOrdersCodes, "en"),
    base: localizedCodeText(dashboardOrdersCodes, "gl-ES"),
  },
  {
    name: "Basque dashboard Overview",
    english: dashboardOverview(dashboardEnglish),
    base: dashboardOverview(dashboardCatalogues["eu-ES"] ?? {}),
  },
  {
    name: "Galician dashboard Overview",
    english: dashboardOverview(dashboardEnglish),
    base: dashboardOverview(dashboardGalician),
  },
  {
    name: "Basque dashboard Sales & takings",
    english: dashboardSales(dashboardEnglish),
    base: dashboardSales(dashboardCatalogues["eu-ES"] ?? {}),
  },
  {
    name: "Basque dashboard Sales refusals",
    english: dashboardSalesCodeText("en"),
    base: dashboardSalesCodeText("eu-ES"),
  },
  {
    name: "Galician dashboard Sales & takings",
    english: dashboardSales(dashboardEnglish),
    base: dashboardSales(dashboardGalician),
  },
  {
    name: "Galician dashboard Sales refusals",
    english: dashboardSalesCodeText("en"),
    base: dashboardSalesCodeText("gl-ES"),
  },
  {
    name: "Basque dashboard Users and Access roles",
    english: dashboardUsersAndAccessRoles(dashboardEnglish),
    base: dashboardUsersAndAccessRoles(dashboardCatalogues["eu-ES"] ?? {}),
  },
  {
    name: "Basque dashboard Users and Access roles refusals",
    english: dashboardUserCodeText("en"),
    base: dashboardUserCodeText("eu-ES"),
  },
  {
    name: "Galician dashboard Users and Access roles",
    english: dashboardUsersAndAccessRoles(dashboardEnglish),
    base: dashboardUsersAndAccessRoles(dashboardGalician),
  },
  {
    name: "Basque dashboard Hours and My schedule",
    english: dashboardHours(dashboardEnglish),
    base: dashboardHours(dashboardCatalogues["eu-ES"] ?? {}),
  },
  {
    name: "Galician dashboard Hours and My schedule",
    english: dashboardHours(dashboardEnglish),
    base: dashboardHours(dashboardGalician),
  },
  {
    name: "Basque dashboard People refusals",
    english: dashboardPeopleCodeText("en"),
    base: dashboardPeopleCodeText("eu-ES"),
  },
  {
    name: "Galician dashboard People refusals",
    english: dashboardPeopleCodeText("en"),
    base: dashboardPeopleCodeText("gl-ES"),
  },
  {
    name: "Galician dashboard Devices, profiles and printers",
    english: galicianEquipment(dashboardEnglish),
    base: galicianEquipment(dashboardGalician),
  },
  {
    name: "Galician dashboard Devices and pairing refusals",
    english: dashboardDeviceCodeText("en"),
    base: dashboardDeviceCodeText("gl-ES"),
  },
  {
    name: "Galician dashboard Printers refusals and outcomes",
    english: dashboardPrinterCodeText("en"),
    base: dashboardPrinterCodeText("gl-ES"),
  },
  {
    name: "Galician dashboard shared equipment refusals",
    english: localizedCodeText(sharedEquipmentRefusals, "en"),
    base: localizedCodeText(sharedEquipmentRefusals, "gl-ES"),
  },
  {
    name: "Basque dashboard Servers, Handover intervals, Backups, Cloud services and Email",
    english: dashboardBoxAndCloudWords(dashboardEnglish),
    base: dashboardBoxAndCloudWords(dashboardCatalogues["eu-ES"]),
  },
  {
    name: "Basque dashboard Servers, Backups, Cloud services and Email refusals",
    english: dashboardBoxAndCloudCodeText("en"),
    base: dashboardBoxAndCloudCodeText("eu-ES"),
  },
  {
    name: "Basque Dashboard Box status and refusals",
    english: { ...boxStatusWords(dashboardEnglish), ...dashboardBoxStatusCodeText("en") },
    base: {
      ...boxStatusWords(dashboardCatalogues["eu-ES"]),
      ...dashboardBoxStatusCodeText("eu-ES"),
    },
  },
  {
    name: "Basque Dashboard Alerts and Diagnostics",
    english: { ...dashboardAlerts(dashboardEnglish), ...dashboardDiagnostics(dashboardEnglish) },
    base: {
      ...dashboardAlerts(dashboardCatalogues["eu-ES"]),
      ...dashboardDiagnostics(dashboardCatalogues["eu-ES"]),
    },
  },
  {
    name: "Basque Dashboard alert sentences and substitutions",
    ...dashboardAlertTopic(/./, "eu-ES"),
  },
  {
    name: "Basque Dashboard Invoices, VAT and Purchases",
    english: { ...dashboardTaxWords(dashboardEnglish), ...dashboardTaxCodeText("en") },
    base: { ...dashboardTaxWords(dashboardCatalogues["eu-ES"]), ...dashboardTaxCodeText("eu-ES") },
  },
  {
    name: "Galician dashboard Servers, Handover intervals, Backups, Cloud services and Email",
    english: dashboardBoxAndCloudWords(dashboardEnglish),
    base: dashboardBoxAndCloudWords(dashboardGalician),
  },
  {
    name: "Galician dashboard Servers, Backups, Cloud services and Email refusals",
    english: dashboardBoxAndCloudCodeText("en"),
    base: dashboardBoxAndCloudCodeText("gl-ES"),
  },
  {
    name: "Galician Dashboard Box status and refusals",
    english: { ...boxStatusWords(dashboardEnglish), ...dashboardBoxStatusCodeText("en") },
    base: { ...boxStatusWords(dashboardGalician), ...dashboardBoxStatusCodeText("gl-ES") },
  },
  {
    name: "Galician Dashboard Alerts and Diagnostics",
    english: { ...dashboardAlerts(dashboardEnglish), ...dashboardDiagnostics(dashboardEnglish) },
    base: { ...dashboardAlerts(dashboardGalician), ...dashboardDiagnostics(dashboardGalician) },
  },
  {
    name: "Galician Dashboard alert sentences and substitutions",
    ...dashboardAlertTopic(/./, "gl-ES"),
  },
  {
    name: "Galician Dashboard Invoices, VAT and Purchases",
    english: { ...dashboardTaxWords(dashboardEnglish), ...dashboardTaxCodeText("en") },
    base: { ...dashboardTaxWords(dashboardGalician), ...dashboardTaxCodeText("gl-ES") },
  },
  {
    name: "Basque Dashboard Venue settings",
    sameAsEnglish: [
      "business_day.conflict_in_season",
      "business_day.conflict_on_special_day",
      "venue_details.iban",
    ],
    english: {
      ...dashboardVenueSettings(dashboardEnglish),
      ...dashboardVenueBatchWords(dashboardEnglish),
      ...dashboardVenueCodeText("en"),
    },
    base: {
      ...dashboardVenueSettings(dashboardCatalogues["eu-ES"] ?? {}),
      ...dashboardVenueBatchWords(dashboardCatalogues["eu-ES"] ?? {}),
      ...dashboardVenueCodeText("eu-ES"),
    },
  },
  {
    name: "Basque Dashboard Languages, Receipts and Translations",
    sameAsEnglish: [],
    english: {
      ...dashboardLanguageSettings(dashboardEnglish),
      ...dashboardReceiptEditorWords(dashboardEnglish),
      ...dashboardLanguageCodeText("en"),
    },
    base: {
      ...dashboardLanguageSettings(dashboardCatalogues["eu-ES"] ?? {}),
      ...dashboardReceiptEditorWords(dashboardCatalogues["eu-ES"] ?? {}),
      ...dashboardLanguageCodeText("eu-ES"),
    },
  },
  {
    name: "Basque Dashboard Appearance",
    sameAsEnglish: [
      "appearance.calculated_colour_value",
      "appearance.hand_action",
      "appearance.hand_item",
      "appearance.hand_value",
      "appearance.px",
    ],
    english: { ...dashboardAppearance(dashboardEnglish), ...dashboardThemeCodeText("en") },
    base: {
      ...dashboardAppearance(dashboardCatalogues["eu-ES"] ?? {}),
      ...dashboardThemeCodeText("eu-ES"),
    },
  },
  {
    name: "Galician Dashboard Venue settings",
    sameAsEnglish: [
      "business_day.conflict_in_season",
      "business_day.conflict_on_special_day",
      "venue_details.iban",
    ],
    english: {
      ...dashboardVenueSettings(dashboardEnglish),
      ...dashboardVenueBatchWords(dashboardEnglish),
      ...dashboardVenueCodeText("en"),
    },
    base: {
      ...dashboardVenueSettings(dashboardGalician),
      ...dashboardVenueBatchWords(dashboardGalician),
      ...dashboardVenueCodeText("gl-ES"),
    },
  },
  {
    name: "Galician Dashboard Languages, Receipts and Translations",
    sameAsEnglish: [],
    english: {
      ...dashboardLanguageSettings(dashboardEnglish),
      ...dashboardReceiptEditorWords(dashboardEnglish),
      ...dashboardLanguageCodeText("en"),
    },
    base: {
      ...dashboardLanguageSettings(dashboardGalician),
      ...dashboardReceiptEditorWords(dashboardGalician),
      ...dashboardLanguageCodeText("gl-ES"),
    },
  },
  {
    name: "Galician Dashboard Appearance",
    sameAsEnglish: [
      "appearance.calculated_colour_value",
      "appearance.hand_action",
      "appearance.hand_item",
      "appearance.hand_value",
      "appearance.px",
    ],
    english: { ...dashboardAppearance(dashboardEnglish), ...dashboardThemeCodeText("en") },
    base: { ...dashboardAppearance(dashboardGalician), ...dashboardThemeCodeText("gl-ES") },
  },
  {
    name: "Basque dashboard products and options",
    sameAsEnglish: [
      "diet.halal",
      "diet.kosher",
      "editor.diet.halal",
      "editor.diet.kosher",
      "product.price_per",
    ],
    english: {
      ...dashboardProducts(dashboardEnglish),
      ...dashboardProductDialogs(dashboardEnglish),
      ...dashboardCataloguePages(dashboardEnglish),
    },
    base: {
      ...dashboardProducts(dashboardCatalogues["eu-ES"]),
      ...dashboardProductDialogs(dashboardCatalogues["eu-ES"]),
      ...dashboardCataloguePages(dashboardCatalogues["eu-ES"]),
    },
  },
  {
    name: "Basque dashboard menus and publishing",
    sameAsEnglish: [
      "menu_patch.change_line",
      "menu_preview.changed_fields",
      "menu_preview.price_changed",
      "menu_preview.product_moved",
      "menu_prices.range",
      "menu_prices.variant_clash",
      "menu_publications.in_the_way_item",
      "menu_publications.repeated_time",
      "menu_publications.time",
    ],
    english: {
      ...dashboardMenuStructure(dashboardEnglish),
      ...dashboardMenuEditor(dashboardEnglish),
      ...dashboardMenuPublishing(dashboardEnglish),
      ...dashboardSetMenus(dashboardEnglish),
    },
    base: {
      ...dashboardMenuStructure(dashboardCatalogues["eu-ES"]),
      ...dashboardMenuEditor(dashboardCatalogues["eu-ES"]),
      ...dashboardMenuPublishing(dashboardCatalogues["eu-ES"]),
      ...dashboardSetMenus(dashboardCatalogues["eu-ES"]),
    },
  },
  {
    name: "Basque dashboard catalogue refusals",
    sameAsEnglish: [],
    english: {
      ...customerMenuCodeText("en"),
      ...menuCodeText("en"),
      ...setMenuCodeText("en"),
      ...productCodeText("en"),
      ...productDialogCodeText("en"),
      ...cataloguePageCodeText("en"),
    },
    base: {
      ...customerMenuCodeText("eu-ES"),
      ...menuCodeText("eu-ES"),
      ...setMenuCodeText("eu-ES"),
      ...productCodeText("eu-ES"),
      ...productDialogCodeText("eu-ES"),
      ...cataloguePageCodeText("eu-ES"),
    },
  },
  {
    name: "Basque dashboard catalogue field messages",
    sameAsEnglish: [],
    english: {
      ...localizedCodeText(SET_MENU_FIELDS, "en"),
      ...localizedCodeText(UNIT_NAME_TAKEN, "en"),
      ...localizedCodeText(TAKEAWAY_VAT_WORDS, "en"),
      ...localizedCodeText(MEDIA_CODE_MESSAGES, "en"),
    },
    base: {
      ...localizedCodeText(SET_MENU_FIELDS, "eu-ES"),
      ...localizedCodeText(UNIT_NAME_TAKEN, "eu-ES"),
      ...localizedCodeText(TAKEAWAY_VAT_WORDS, "eu-ES"),
      ...localizedCodeText(MEDIA_CODE_MESSAGES, "eu-ES"),
    },
  },
  {
    name: "Basque dashboard image library",
    sameAsEnglish: ["image.name_ascending", "image.name_descending"],
    english: MEDIA_STRINGS.en,
    base: MEDIA_STRINGS["eu-ES"],
  },
  {
    name: "Galician Dashboard menu structure and prices",
    english: dashboardMenuStructure(dashboardEnglish),
    base: dashboardMenuStructure(dashboardGalician),
  },
  {
    name: "Galician Dashboard customer menu refusals",
    english: customerMenuCodeText("en"),
    base: customerMenuCodeText("gl-ES"),
  },
  {
    name: "Galician Dashboard menu and section refusals",
    english: menuCodeText("en"),
    base: menuCodeText("gl-ES"),
  },
  {
    name: "Galician Dashboard Set menus refusals",
    english: setMenuCodeText("en"),
    base: setMenuCodeText("gl-ES"),
  },
  {
    name: "Galician Dashboard Set menus field messages",
    english: localizedCodeText(SET_MENU_FIELDS, "en"),
    base: localizedCodeText(SET_MENU_FIELDS, "gl-ES"),
  },
  {
    name: "Galician Dashboard Card readers",
    english: { ...dashboardCardReaders(dashboardEnglish), ...dashboardCardReaderCodeText("en") },
    base: { ...dashboardCardReaders(dashboardGalician), ...dashboardCardReaderCodeText("gl-ES") },
  },
  {
    name: "Galician Dashboard payment checks",
    english: { ...dashboardSalesAndTax(dashboardEnglish), ...dashboardPaymentCheckCodeText("en") },
    base: { ...dashboardSalesAndTax(dashboardGalician), ...dashboardPaymentCheckCodeText("gl-ES") },
  },
  {
    name: "Basque Dashboard floor plan editor and zone refusals",
    english: dashboardFloor(dashboardEnglish, "en"),
    base: dashboardFloor(dashboardCatalogues["eu-ES"] ?? {}, "eu-ES"),
  },
  {
    name: "Galician Dashboard floor plan editor and zone refusals",
    english: dashboardFloor(dashboardEnglish, "en"),
    base: dashboardFloor(dashboardGalician, "gl-ES"),
  },
  {
    name: "Galician Dashboard Calendar, floor plans and zones",
    english: dashboardCalendarAndFloor(VENUE_SERVICE_STRINGS.en),
    base: dashboardCalendarAndFloor(VENUE_SERVICE_STRINGS["gl-ES"]),
  },
  {
    name: "Basque Dashboard Venue Service",
    english: VENUE_SERVICE_STRINGS.en,
    base: VENUE_SERVICE_STRINGS["eu-ES"],
  },
  {
    name: "Galician Dashboard Venue Service",
    english: VENUE_SERVICE_STRINGS.en,
    base: VENUE_SERVICE_STRINGS["gl-ES"],
  },
  {
    name: "Basque Dashboard Modules",
    english: MODULE_LABELS.en,
    base: MODULE_LABELS["eu-ES"] ?? {},
  },
  {
    name: "Basque Dashboard Bookings",
    english: { ...BOOKINGS_STRINGS.en, ...localizedCodeText(BOOKINGS_CODE_MESSAGES, "en") },
    base: { ...BOOKINGS_STRINGS["eu-ES"], ...localizedCodeText(BOOKINGS_CODE_MESSAGES, "eu-ES") },
  },
  {
    name: "Galician Dashboard Bookings",
    english: { ...BOOKINGS_STRINGS.en, ...localizedCodeText(BOOKINGS_CODE_MESSAGES, "en") },
    base: { ...BOOKINGS_STRINGS["gl-ES"], ...localizedCodeText(BOOKINGS_CODE_MESSAGES, "gl-ES") },
  },
  {
    name: "Basque Dashboard Stripe",
    english: STRIPE_STRINGS.en,
    base: STRIPE_STRINGS["eu-ES"],
  },
  {
    name: "Basque Dashboard SumUp",
    english: SUMUP_STRINGS.en,
    base: SUMUP_STRINGS["eu-ES"],
  },
  {
    name: "Galician Dashboard Stripe",
    english: STRIPE_STRINGS.en,
    base: STRIPE_STRINGS["gl-ES"],
  },
  {
    name: "Galician Dashboard SumUp",
    english: SUMUP_STRINGS.en,
    base: SUMUP_STRINGS["gl-ES"],
  },
  {
    name: "Galician Dashboard Set menus",
    english: dashboardSetMenus(dashboardEnglish),
    base: dashboardSetMenus(dashboardGalician),
  },
  {
    name: "Galician Dashboard menu publication and corrections",
    english: dashboardMenuPublishing(dashboardEnglish),
    base: dashboardMenuPublishing(dashboardGalician),
  },
  {
    name: "Galician Dashboard menu editor",
    english: dashboardMenuEditor(dashboardEnglish),
    base: dashboardMenuEditor(dashboardGalician),
  },
  {
    name: "Galician Dashboard Products",
    sameAsEnglish: [
      "diet.halal",
      "diet.kosher",
      "editor.diet.halal",
      "editor.diet.kosher",
      "folders.confirm_move",
      "product.price_per",
    ],
    english: dashboardProducts(dashboardEnglish),
    base: dashboardProducts(dashboardGalician),
  },
  {
    name: "Galician Dashboard product dialogs and catalogue pages",
    sameAsEnglish: ["extras.title", "units.move"],
    english: {
      ...dashboardProductDialogs(dashboardEnglish),
      ...dashboardCataloguePages(dashboardEnglish),
    },
    base: {
      ...dashboardProductDialogs(dashboardGalician),
      ...dashboardCataloguePages(dashboardGalician),
    },
  },
  {
    name: "Galician product and catalogue refusals",
    sameAsEnglish: [],
    english: {
      ...productCodeText("en"),
      ...productDialogCodeText("en"),
      ...cataloguePageCodeText("en"),
    },
    base: {
      ...productCodeText("gl-ES"),
      ...productDialogCodeText("gl-ES"),
      ...cataloguePageCodeText("gl-ES"),
    },
  },
  {
    name: "Galician duplicate unit with a name",
    sameAsEnglish: [],
    english: localizedCodeText(UNIT_NAME_TAKEN, "en"),
    base: localizedCodeText(UNIT_NAME_TAKEN, "gl-ES"),
  },
  {
    name: "Galician image library",
    sameAsEnglish: ["image.name_ascending", "image.name_descending", "image.zoom"],
    english: MEDIA_STRINGS.en,
    base: MEDIA_STRINGS["gl-ES"],
  },
  {
    name: "Galician image library refusals",
    sameAsEnglish: [],
    english: localizedCodeText(MEDIA_CODE_MESSAGES, "en"),
    base: localizedCodeText(MEDIA_CODE_MESSAGES, "gl-ES"),
  },
  {
    name: "Basque Dashboard devices, profiles, printers and card readers",
    english: hardwareWords(dashboardEnglish),
    base: hardwareWords(dashboardCatalogues["eu-ES"] ?? {}),
  },
  {
    name: "Basque Dashboard payment check refusals",
    english: dashboardPaymentCheckCodeText("en"),
    base: dashboardPaymentCheckCodeText("eu-ES"),
  },
  {
    name: "Basque Dashboard card reader refusals",
    english: dashboardCardReaderCodeText("en"),
    base: dashboardCardReaderCodeText("eu-ES"),
  },
  {
    name: "Basque Dashboard Device refusals",
    english: dashboardDeviceCodeText("en"),
    base: dashboardDeviceCodeText("eu-ES"),
  },
  {
    name: "Basque Dashboard Printer refusals",
    english: dashboardPrinterCodeText("en"),
    base: dashboardPrinterCodeText("eu-ES"),
  },
  {
    name: "Basque Staffing",
    english: STAFFING_STRINGS.en,
    base: STAFFING_STRINGS["eu-ES"] ?? {},
  },
  {
    name: "Galician Staffing",
    english: STAFFING_STRINGS.en,
    base: STAFFING_STRINGS["gl-ES"],
  },
  {
    name: "Basque Staffing refusals",
    english: localizedCodeText(STAFFING_CODE_MESSAGES, "en"),
    base: localizedCodeText(STAFFING_CODE_MESSAGES, "eu-ES"),
  },
  {
    name: "Galician Staffing refusals",
    english: localizedCodeText(STAFFING_CODE_MESSAGES, "en"),
    base: localizedCodeText(STAFFING_CODE_MESSAGES, "gl-ES"),
  },
  {
    name: "Basque Workforce navigation",
    english: WORKFORCE_STRINGS.en,
    base: WORKFORCE_STRINGS["eu-ES"] ?? {},
  },
  {
    name: "Galician Workforce navigation",
    english: WORKFORCE_STRINGS.en,
    base: WORKFORCE_STRINGS["gl-ES"],
  },
  {
    name: "Galician fiscal filing and certificates",
    english: AEAT_CERTIFICATE_STRINGS.en,
    base: AEAT_CERTIFICATE_STRINGS["gl-ES"],
  },
  {
    name: "Galician certificate refusals",
    english: localizedCodeText(AEAT_CERTIFICATE_CODE_MESSAGES, "en"),
    base: localizedCodeText(AEAT_CERTIFICATE_CODE_MESSAGES, "gl-ES"),
  },
  {
    name: "Catalan invoice identity recovery",
    english: CONFLICT_RECOVERY_STRINGS.en,
    base: CONFLICT_RECOVERY_STRINGS["ca-ES"],
    sameAsEnglish: [],
  },
  {
    // Only a base gets the unchanged English check, and the Valencian table is complete.
    name: "Valencian invoice identity recovery",
    english: CONFLICT_RECOVERY_STRINGS.en,
    base: CONFLICT_RECOVERY_STRINGS["ca-ES-valencia"],
    sameAsEnglish: [],
  },
  {
    name: "Galician invoice identity recovery",
    english: CONFLICT_RECOVERY_STRINGS.en,
    base: CONFLICT_RECOVERY_STRINGS["gl-ES"],
  },
  {
    name: "Galician Adjustments",
    english: ADJUSTMENTS_STRINGS.en,
    base: ADJUSTMENTS_STRINGS["gl-ES"],
  },
  {
    name: "Galician Adjustments refusals",
    english: localizedCodeText(ADJUSTMENTS_CODE_MESSAGES, "en"),
    base: localizedCodeText(ADJUSTMENTS_CODE_MESSAGES, "gl-ES"),
  },
  {
    name: "Catalan and Valencian dashboard shell and sign-in messages",
    english: dashboardSignInCodeText("en"),
    base: dashboardSignInCodeText("ca-ES"),
    overrides: dashboardSignInCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian dashboard Users and Access roles",
    english: dashboardUsersAndAccessRoles(dashboardEnglish),
    base: catalanUsersAndAccessRoles,
    overrides: valencianUsersAndAccessRoles,
  },
  {
    name: "Catalan and Valencian dashboard Users and Access roles messages",
    english: dashboardUserCodeText("en"),
    base: dashboardUserCodeText("ca-ES"),
    overrides: dashboardUserCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan dashboard table customisation",
    english: TABLE_CUSTOMISATION_STRINGS.en,
    base: TABLE_CUSTOMISATION_STRINGS["ca-ES"],
  },
  {
    name: "Catalan and Valencian dashboard Servers",
    english: Object.fromEntries(
      Object.entries(dashboardEnglish).filter(
        ([key]) =>
          key.startsWith("servers.") ||
          ["action.delete_warning", "equipment.print", "profile.password_recovery"].includes(key),
      ),
    ),
    base: catalanServers,
    overrides: valencianServers,
  },
  {
    name: "Catalan and Valencian dashboard Backups",
    english: Object.fromEntries(
      Object.entries(dashboardEnglish).filter(([key]) =>
        /^(backup|recovery_pack|stream)\./.test(key),
      ),
    ),
    base: catalanBackups,
    overrides: valencianBackups,
  },
  {
    name: "Catalan and Valencian dashboard backup recovery dialogs",
    english: Object.fromEntries(
      Object.entries(dashboardEnglish).filter(
        ([key]) =>
          /^(backup_check|backup_evidence|backup_key_dialog|master_key_dialog|master_key_refusal|master_key_shown|recovery_pack_dialog)\./.test(
            key,
          ) || ["action.decrease", "action.increase", "problem_report.title"].includes(key),
      ),
    ),
    base: catalanBackupRecovery,
    overrides: valencianBackupRecovery,
  },
  {
    name: "Catalan and Valencian dashboard Cloud services and Email",
    english: dashboardCloudAndEmail(dashboardEnglish),
    base: dashboardCloudAndEmail(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardCloudAndEmail(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian dashboard Adjustments",
    english: ADJUSTMENTS_STRINGS.en,
    base: ADJUSTMENTS_STRINGS["ca-ES"] ?? {},
    overrides: ADJUSTMENTS_STRINGS["ca-ES-valencia"] ?? {},
  },
  {
    name: "Catalan and Valencian dashboard Adjustments refusals",
    english: localizedCodeText(ADJUSTMENTS_CODE_MESSAGES, "en"),
    base: localizedCodeText(ADJUSTMENTS_CODE_MESSAGES, "ca-ES"),
    overrides: localizedCodeText(ADJUSTMENTS_CODE_MESSAGES, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian dashboard Bookings",
    english: BOOKINGS_STRINGS.en,
    base: BOOKINGS_STRINGS["ca-ES"] ?? {},
    overrides: BOOKINGS_STRINGS["ca-ES-valencia"] ?? {},
  },
  {
    name: "Catalan and Valencian dashboard Bookings refusals",
    english: localizedCodeText(BOOKINGS_CODE_MESSAGES, "en"),
    base: localizedCodeText(BOOKINGS_CODE_MESSAGES, "ca-ES"),
    overrides: localizedCodeText(BOOKINGS_CODE_MESSAGES, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian dashboard Staffing",
    english: STAFFING_STRINGS.en,
    base: STAFFING_STRINGS["ca-ES"] ?? {},
    overrides: STAFFING_STRINGS["ca-ES-valencia"] ?? {},
  },
  {
    name: "Catalan and Valencian dashboard Staffing refusals",
    english: localizedCodeText(STAFFING_CODE_MESSAGES, "en"),
    base: localizedCodeText(STAFFING_CODE_MESSAGES, "ca-ES"),
    overrides: localizedCodeText(STAFFING_CODE_MESSAGES, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian dashboard Workforce",
    english: WORKFORCE_STRINGS.en,
    base: WORKFORCE_STRINGS["ca-ES"] ?? {},
  },
  {
    name: "Catalan and Valencian dashboard Hours",
    english: dashboardHours(dashboardEnglish),
    base: dashboardHours(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardHours(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian dashboard refusals",
    english: localizedCodeText(dashboardCodes, "en"),
    base: localizedCodeText(dashboardCodes, "ca-ES"),
    overrides: localizedCodeText(dashboardCodes, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian dashboard Devices and Device profiles",
    english: dashboardDevices(dashboardEnglish),
    base: catalanDevices,
    overrides: valencianDevices,
  },
  {
    name: "Catalan and Valencian dashboard device and pairing refusals",
    english: dashboardDeviceCodeText("en"),
    base: dashboardDeviceCodeText("ca-ES"),
    overrides: dashboardDeviceCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian dashboard Printers",
    english: dashboardPrinters(dashboardEnglish),
    base: dashboardPrinters(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardPrinters(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian dashboard printer refusals and outcomes",
    english: dashboardPrinterCodeText("en"),
    base: dashboardPrinterCodeText("ca-ES"),
    overrides: dashboardPrinterCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian Venue Service",
    english: VENUE_SERVICE_STRINGS.en,
    base: VENUE_SERVICE_STRINGS["ca-ES"],
    overrides: VENUE_SERVICE_STRINGS["ca-ES-valencia"],
  },
  {
    name: "Catalan and Valencian Dashboard floor plan editor and zone refusals",
    english: dashboardFloor(dashboardEnglish, "en"),
    base: dashboardFloor(regionalDashboardCatalogues["ca-ES"], "ca-ES"),
    overrides: dashboardFloor(regionalDashboardCatalogues["ca-ES-valencia"], "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian dashboard Venue settings",
    english: dashboardVenueSettings(dashboardEnglish),
    base: dashboardVenueSettings(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardVenueSettings(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian dashboard Products",
    english: dashboardProducts(dashboardEnglish),
    base: dashboardProducts(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardProducts(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian dashboard Menus list and structure",
    english: dashboardMenuStructure(dashboardEnglish),
    base: dashboardMenuStructure(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardMenuStructure(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian dashboard menu editor tabs",
    english: dashboardMenuEditor(dashboardEnglish),
    base: dashboardMenuEditor(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardMenuEditor(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian dashboard customer menu refusals",
    english: customerMenuCodeText("en"),
    base: customerMenuCodeText("ca-ES"),
    overrides: customerMenuCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian dashboard menu publication and live corrections",
    english: dashboardMenuPublishing(dashboardEnglish),
    base: dashboardMenuPublishing(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardMenuPublishing(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian dashboard menu and section refusals",
    english: menuCodeText("en"),
    base: menuCodeText("ca-ES"),
    overrides: menuCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian dashboard Set menus",
    english: dashboardSetMenus(dashboardEnglish),
    base: dashboardSetMenus(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardSetMenus(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian dashboard Set menus refusals",
    english: setMenuCodeText("en"),
    base: setMenuCodeText("ca-ES"),
    overrides: setMenuCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian dashboard Set menus field messages",
    english: localizedCodeText(SET_MENU_FIELDS, "en"),
    base: localizedCodeText(SET_MENU_FIELDS, "ca-ES"),
    overrides: localizedCodeText(SET_MENU_FIELDS, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian Dashboard Products dialogs",
    english: dashboardProductDialogs(dashboardEnglish),
    base: dashboardProductDialogs(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardProductDialogs(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian Dashboard Orders and Find a customer",
    english: dashboardOrders(dashboardEnglish),
    base: dashboardOrders(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardOrders(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian Dashboard Overview",
    english: dashboardOverview(dashboardEnglish),
    base: dashboardOverview(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardOverview(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian Dashboard Sales and takings",
    english: dashboardSales(dashboardEnglish),
    base: dashboardSales(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardSales(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian Dashboard VAT return and payment checks",
    english: dashboardSalesAndTax(dashboardEnglish),
    base: dashboardSalesAndTax(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardSalesAndTax(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian Dashboard Card readers",
    english: dashboardCardReaders(dashboardEnglish),
    base: dashboardCardReaders(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardCardReaders(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian Dashboard Diagnostics and problem reports",
    english: dashboardDiagnostics(dashboardEnglish),
    base: dashboardDiagnostics(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardDiagnostics(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian Dashboard Alerts",
    english: dashboardAlerts(dashboardEnglish),
    base: dashboardAlerts(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardAlerts(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian Dashboard alert sentences and substitutions",
    ...dashboardAlertTopic(/./),
  },
  {
    name: "Catalan and Valencian Dashboard payment alerts",
    ...dashboardAlertTopic(/^payment\./),
  },
  {
    name: "Catalan and Valencian Dashboard backup and box alerts",
    ...dashboardAlertTopic(/^(backup|start|storage|restore)\./),
  },
  {
    name: "Catalan and Valencian Dashboard clock alerts",
    ...dashboardAlertTopic(/^(clock\.|fiscal\.clock_drift$)/),
  },
  {
    name: "Catalan and Valencian Dashboard filing and handover alerts",
    ...dashboardAlertTopic(
      /^(fiscal\.(?!clock_drift$)|invoice_correction\.|chain\.set_aside_on_reset$)/,
    ),
  },
  {
    name: "Catalan and Valencian Dashboard record protection alerts",
    ...dashboardAlertTopic(
      /^(append_only\.triggers_restored|chain\.(verification_failed|restored_records_faulty)|sif\.identity_change_blocked)$/,
    ),
  },
  {
    name: "Catalan and Valencian Dashboard card-reader and battery alerts",
    ...dashboardAlertTopic(/^(reader\.|device\.battery_low$)/),
  },
  {
    name: "Catalan and Valencian Dashboard Box status",
    ...providerReaderTopic(
      { en: dashboardEnglish, ...regionalDashboardCatalogues },
      /^(box_status\.|clock\.on_break$)/,
    ),
  },
  {
    name: "Catalan and Valencian Dashboard Box status action refusals",
    english: dashboardBoxStatusCodeText("en"),
    base: dashboardBoxStatusCodeText("ca-ES"),
    overrides: dashboardBoxStatusCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian Dashboard kitchen alerts",
    ...dashboardAlertTopic(/^(station|kitchen_screen|route)\./),
  },
  {
    name: "Catalan and Valencian Dashboard Prep stations and Routes",
    english: dashboardPrepStations(VENUE_SERVICE_STRINGS.en),
    base: dashboardPrepStations(VENUE_SERVICE_STRINGS["ca-ES"]),
    overrides: dashboardPrepStations(VENUE_SERVICE_STRINGS["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian Dashboard Card reader refusals",
    english: dashboardCardReaderCodeText("en"),
    base: dashboardCardReaderCodeText("ca-ES"),
    overrides: dashboardCardReaderCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian Dashboard Modules",
    english: MODULE_LABELS.en,
    base: MODULE_LABELS["ca-ES"],
    overrides: MODULE_LABELS["ca-ES-valencia"],
  },
  {
    name: "Catalan and Valencian SumUp",
    english: SUMUP_STRINGS.en,
    base: SUMUP_STRINGS["ca-ES"],
    overrides: SUMUP_STRINGS["ca-ES-valencia"],
  },
  {
    name: "Catalan and Valencian Stripe",
    english: STRIPE_STRINGS.en,
    base: STRIPE_STRINGS["ca-ES"],
    overrides: STRIPE_STRINGS["ca-ES-valencia"],
  },
  {
    name: "Catalan and Valencian Dashboard Invoices",
    english: dashboardInvoices(dashboardEnglish),
    base: dashboardInvoices(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardInvoices(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian Dashboard receipts, purchases and handover reports",
    english: dashboardInvoiceAndReceiptWords(dashboardEnglish),
    base: dashboardInvoiceAndReceiptWords(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardInvoiceAndReceiptWords(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian Dashboard invoice month refusals",
    english: dashboardInvoiceCodeText("en"),
    base: dashboardInvoiceCodeText("ca-ES"),
    overrides: dashboardInvoiceCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian Dashboard payment check refusals",
    english: dashboardPaymentCheckCodeText("en"),
    base: dashboardPaymentCheckCodeText("ca-ES"),
    overrides: dashboardPaymentCheckCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian Dashboard Sales refusals",
    english: dashboardSalesCodeText("en"),
    base: dashboardSalesCodeText("ca-ES"),
    overrides: dashboardSalesCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian Dashboard Orders and Find a customer refusals",
    english: dashboardOrderCodeText("en"),
    base: dashboardOrderCodeText("ca-ES"),
    overrides: dashboardOrderCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian standalone Dashboard catalogue pages",
    english: dashboardCataloguePages(dashboardEnglish),
    base: dashboardCataloguePages(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardCataloguePages(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian standalone Dashboard unit refusals",
    english: cataloguePageCodeText("en"),
    base: cataloguePageCodeText("ca-ES"),
    overrides: cataloguePageCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian Dashboard Products dialog refusals",
    english: productDialogCodeText("en"),
    base: productDialogCodeText("ca-ES"),
    overrides: productDialogCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian dashboard duplicate unit with a name",
    english: localizedCodeText(UNIT_NAME_TAKEN, "en"),
    base: localizedCodeText(UNIT_NAME_TAKEN, "ca-ES"),
    overrides: localizedCodeText(UNIT_NAME_TAKEN, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian dashboard Products refusals",
    english: productCodeText("en"),
    base: productCodeText("ca-ES"),
    overrides: productCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian dashboard takeaway VAT reasons",
    english: localizedCodeText(TAKEAWAY_VAT_WORDS, "en"),
    base: localizedCodeText(TAKEAWAY_VAT_WORDS, "ca-ES"),
    overrides: localizedCodeText(TAKEAWAY_VAT_WORDS, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian image library",
    english: MEDIA_STRINGS.en,
    base: MEDIA_STRINGS["ca-ES"],
    overrides: MEDIA_STRINGS["ca-ES-valencia"],
  },
  {
    name: "Catalan and Valencian image library refusals",
    english: localizedCodeText(MEDIA_CODE_MESSAGES, "en"),
    base: localizedCodeText(MEDIA_CODE_MESSAGES, "ca-ES"),
    overrides: localizedCodeText(MEDIA_CODE_MESSAGES, "ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian dashboard Appearance",
    english: dashboardAppearance(dashboardEnglish),
    base: dashboardAppearance(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardAppearance(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian dashboard theme refusals",
    english: dashboardThemeCodeText("en"),
    base: dashboardThemeCodeText("ca-ES"),
    overrides: dashboardThemeCodeText("ca-ES-valencia"),
  },
  {
    name: "Catalan and Valencian dashboard Languages and Translations",
    english: dashboardLanguageSettings(dashboardEnglish),
    base: dashboardLanguageSettings(regionalDashboardCatalogues["ca-ES"]),
    overrides: dashboardLanguageSettings(regionalDashboardCatalogues["ca-ES-valencia"]),
  },
  {
    name: "Catalan and Valencian dashboard language and translation refusals",
    english: dashboardLanguageCodeText("en"),
    base: dashboardLanguageCodeText("ca-ES"),
    overrides: dashboardLanguageCodeText("ca-ES-valencia"),
  },
];

function dashboardCalendarAndFloor(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) =>
      /^(calendar|year|month|week|day|season|special|holidays|venue|floor_plans)\.|^(nav\.(calendar|departments_zones|floor_plans|prep_stations)|period\.title|opening\.show|hours\.(today|closed))$/.test(
        key,
      ),
    ),
  );
}

function dashboardFloor(
  strings: Strings,
  locale: "ca-ES" | "ca-ES-valencia" | "en" | "eu-ES" | "gl-ES",
): Strings {
  const refusals = Object.entries(dashboardCodes).filter(([key]) =>
    /^(zone|department|service_zone|table|merge|floor_plan)\.|^tab\.already_open$/.test(key),
  );
  return {
    ...Object.fromEntries(
      Object.entries(strings).filter(([key]) => key.startsWith("floor_plan_editor.")),
    ),
    ...localizedCodeText(Object.fromEntries(refusals), locale),
  };
}

function dashboardMenuStructure(strings: Strings): Strings {
  const sections =
    /^(add_products|members|menu_prices|menu_status|sections)\.|^menus\.(?!set_menu_)/;
  const sharedKeys = new Set([
    "action.delete_changes",
    "action.moved_into",
    "action.moved_out",
    "customer_menu.link_new_tab",
    "customer_menu.online",
    "menus.set_menu_kind",
    "menus.set_menu_loading",
    "nav.menus",
    "nav.set_menus",
    "set_menus.price",
  ]);
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => sections.test(key) || sharedKeys.has(key)),
  );
}

function dashboardMenuEditor(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(
      ([key]) =>
        /^(home|menu_preview|customer_menu)\./.test(key) ||
        key === "menu_publications.schedule" ||
        key === "action.download",
    ),
  );
}

function customerMenuCodeText(
  locale: "eu-ES" | "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES",
): Strings {
  const messages = Object.fromEntries(
    Object.entries(dashboardCodes).filter(([code]) => code.startsWith("customer_menu.")),
  );
  return localizedCodeText(messages, locale);
}

function dashboardMenuPublishing(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(
      ([key]) =>
        /^(menu_publications|menu_patch|live_declarations)\./.test(key) ||
        /^menu_preview\.(allergens_unreviewed|see_blockers|publish|publishing)$/.test(key),
    ),
  );
}

function menuCodeText(locale: "eu-ES" | "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES"): Strings {
  const messages = Object.fromEntries(
    Object.entries(dashboardCodes).filter(([code]) =>
      /^(menu|menu_item|menu_section|menu_publication|menu_patch)\.|^menu_period\.delete_replacement$/.test(
        code,
      ),
    ),
  );
  return localizedCodeText(messages, locale);
}

function dashboardSetMenus(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => /^(set_menus\.|menus\.set_menu_)/.test(key)),
  );
}

function setMenuCodeText(locale: "eu-ES" | "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES"): Strings {
  const messages = Object.fromEntries(
    Object.entries(dashboardCodes).filter(([code]) => code.startsWith("set_menu.")),
  );
  return localizedCodeText(messages, locale);
}

function dashboardProductDialogs(strings: Strings): Strings {
  const keys = new Set([
    "action.add",
    "action.cancel",
    "action.decrease",
    "action.delete",
    "action.delete_dialog",
    "action.done",
    "action.edit",
    "action.increase",
    "action.reordered",
    "action.save",
    "categories.combobox_no_results",
    "categories.combobox_search",
    "content_languages.retry",
    "courses.help",
    "courses.help_guide",
    "courses.help_label",
    "courses.name_hint",
    "editor.unit_each",
    "extras.active",
    "extras.all_products_listed",
    "extras.choose_product",
    "extras.create",
    "extras.customer_name",
    "extras.customer_names",
    "extras.duplicate_product",
    "extras.edit",
    "extras.has_variants",
    "extras.has_variants_remove",
    "extras.items",
    "extras.items_required",
    "extras.kitchen_name",
    "extras.max_picks",
    "extras.max_picks_too_low",
    "extras.max_picks_zero",
    "extras.max_quantity",
    "extras.min_picks",
    "extras.name",
    "extras.name_required",
    "extras.new_product",
    "extras.no_products_found",
    "extras.picks_heading",
    "extras.picks_invalid",
    "extras.picks_no_limit",
    "extras.picks_none",
    "extras.portion",
    "extras.portion_invalid",
    "extras.portion_required",
    "extras.portion_saved_warning",
    "extras.preselected",
    "extras.price",
    "extras.price_heading",
    "extras.price_invalid",
    "extras.product",
    "extras.product_added",
    "extras.quantity_invalid",
    "extras.remove_item",
    "extras.reorder",
    "extras.search_product",
    "extras.unknown_product",
    "kitchen.add_course",
    "kitchen.course_actions",
    "kitchen.course_name",
    "kitchen.courses_title",
    "kitchen.delete_course",
    "kitchen.delete_course_ends",
    "kitchen.delete_course_products",
    "kitchen.delete_course_products_one",
    "kitchen.delete_course_refusals",
    "kitchen.delete_course_removes",
    "kitchen.delete_course_set_menu_lines",
    "kitchen.delete_course_set_menu_lines_one",
    "kitchen.new_course",
    "kitchen.no_courses",
    "kitchen.rename_course",
    "kitchen.reorder_course",
    "options.active",
    "options.available",
    "options.create",
    "options.customer_name",
    "options.customer_names",
    "options.default",
    "options.edit",
    "options.edit_option",
    "options.edit_unavailable",
    "options.kitchen_name",
    "options.label_name_required",
    "options.labels_required",
    "options.list_options",
    "options.name",
    "options.name_required",
    "options.new_option",
    "options.new_option_hint",
    "options.option_actions",
    "options.reorder",
    "options.unavailable",
    "printers.delete_irreversible",
    "printers.delete_loading",
    "printers.delete_retry",
    "sections.customer_names",
    "units.abbreviation",
    "units.create",
    "units.edit",
    "units.for_guests",
    "units.for_guests_hint",
    "units.for_staff",
    "units.measure",
    "units.measure_hint",
    "units.measure_usage_unavailable",
    "units.measure_usage_warning",
    "units.measure_usage_warning_one",
    "units.name",
    "units.precision",
    "units.precision_invalid",
    "units.precision_usage_unavailable",
    "units.precision_usage_warning",
    "units.selling",
    "units.staff_abbreviation_required",
    "units.staff_name_required",
  ]);
  return Object.fromEntries(Object.entries(strings).filter(([key]) => keys.has(key)));
}

function dashboardCataloguePages(strings: Strings): Strings {
  const sections = /^(units|extras|options|modifiers|courses)\./;
  const sharedKeys = new Set([
    "action.cancel",
    "action.close",
    "action.delete",
    "action.delete_dialog",
    "action.edit",
    "action.edit_dialog",
    "action.reordered",
    "categories.combobox_no_results",
    "categories.combobox_search",
    "content_languages.retry",
    "editor.unit_chooser_each",
    "editor.unit_each",
    "help.guide_link",
    "kitchen.add_course",
    "kitchen.course_actions",
    "kitchen.course_name",
    "kitchen.courses_title",
    "kitchen.delete_course",
    "kitchen.delete_course_ends",
    "kitchen.delete_course_products",
    "kitchen.delete_course_products_one",
    "kitchen.delete_course_refusals",
    "kitchen.delete_course_removes",
    "kitchen.delete_course_set_menu_lines",
    "kitchen.delete_course_set_menu_lines_one",
    "kitchen.new_course",
    "kitchen.no_courses",
    "kitchen.rename_course",
    "kitchen.reorder_course",
    "nav.courses",
    "nav.units",
  ]);
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => sections.test(key) || sharedKeys.has(key)),
  );
}

function dashboardOrders(strings: Strings): Strings {
  const sections = /^(orders|invoice_customer|find)\./;
  const sharedKeys = new Set([
    "hours.back",
    "receipts.invalid_email",
    "reports.custom_dates",
    "reports.range_backwards",
    "reports.this_business_day",
  ]);
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => sections.test(key) || sharedKeys.has(key)),
  );
}

function dashboardOverview(strings: Strings): Strings {
  const sharedKeys = new Set([
    "reports.by_department",
    "reports.department",
    "reports.cash",
    "reports.card",
    "reports.unallocated",
    "reports.inactive",
    "reports.departments_empty",
    "reports.department_note",
    "sales.deferred_payments",
    "sales.bills_closed",
  ]);
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => key.startsWith("overview.") || sharedKeys.has(key)),
  );
}

function dashboardOrdersAndTable(strings: Strings): Strings {
  const tableKeys = new Set([
    "search.clear",
    "table.next_page",
    "table.page_range",
    "table.previous_page",
    "customer_menu.online",
    "payments.check_again",
    "payments.bill.refund_reason",
    "receipts.phone",
    "menu_publications.date_label",
    "menu_publications.time_label",
    "tax_office.open_label",
    "editor.allergens_unreviewed",
    "editor.nutrition.contains_none",
    "product.allergens",
    "product.dietary_info",
    "tax_office.refused.date",
  ]);
  return {
    ...dashboardOrders(strings),
    ...Object.fromEntries(
      Object.entries(strings).filter(
        ([key]) => key.startsWith("find.") || key.startsWith("editor.diet."),
      ),
    ),
    ...Object.fromEntries(Object.entries(strings).filter(([key]) => tableKeys.has(key))),
  };
}

function dashboardSales(strings: Strings): Strings {
  const keys =
    /^(sales\.|handover_warning\.)|^(reports\.business_days|source\.(demo_seed|readiness_test|operator_script|business_day_close))$/;
  return Object.fromEntries(Object.entries(strings).filter(([key]) => keys.test(key)));
}

function dashboardHours(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) =>
      /^(attendance_export|hours|attendance|approvals|planned|myschedule|clock)\./.test(key),
    ),
  );
}

function dashboardPeopleCodeText(locale: "en" | "gl-ES" | "eu-ES"): Strings {
  return localizedCodeText(
    Object.fromEntries(
      Object.entries(dashboardCodes).filter(([code]) =>
        /^(person|role|roster|shift|swap|absence|attendance|correction|convenio)\./.test(code),
      ),
    ),
    locale,
  );
}

function dashboardSalesAndTax(strings: Strings): Strings {
  const keys =
    /^vat_return\.|^payments\.(abandoned|backup|paired|refunds|bill|held|tender|partial|stuck)\.|^payments\.(checks_title|reader_col_status)$/;
  return Object.fromEntries(Object.entries(strings).filter(([key]) => keys.test(key)));
}

function dashboardCardReaders(strings: Strings): Strings {
  const section =
    /^other_card_machines\.|^payments\.(readers?_|providers_load_failed$|disconnect(_confirm)?$|delete[._]|deleted$|discovery_|connect_provider|settings_|filter_(status|provider)_all|add_reader|choose_provider|check_again|already_added|change_in_device_profiles|remove_refused|details|edit_named|name_required|connection|software|last_seen|model|serial|pair_hint|pair_new|prints_own_slip|simulator_banner)/;
  const sharedKeys =
    /^(nav\.payments|help\.(badge_label|guide_link)|action\.(add|cancel|close|delete|delete_dialog|edit|edit_dialog|remove|save)|categories\.combobox_(search|no_results))$/;
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => section.test(key) || sharedKeys.test(key)),
  );
}

function boxStatusWords(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => key.startsWith("box_status.")),
  );
}

function dashboardTaxWords(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) =>
      /^(tax_office|returned_invoices|vat_return|purchase)\./.test(key),
    ),
  );
}

function dashboardTaxCodeText(locale: "en" | "gl-ES" | "eu-ES"): Strings {
  return localizedCodeText(
    Object.fromEntries(
      Object.entries(dashboardCodes).filter(([key]) =>
        /^(tax_office|invoice_customer|customer_copy|invoice_delivery|purchase|alert)\./.test(key),
      ),
    ),
    locale,
  );
}

function dashboardAlerts(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => /^(alerts|source)\./.test(key)),
  );
}

function dashboardDiagnostics(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => /^(diagnostics|problem_report)\./.test(key)),
  );
}

function dashboardAlertTopic(codes: RegExp, baseLocale: "ca-ES" | "gl-ES" | "eu-ES" = "ca-ES") {
  const slots = /\{\w+(?::(\w+))?\}/g;
  const entries = Object.entries(ALERT_MESSAGES).flatMap(([code, entry]) => {
    if (!codes.test(code)) return [];
    return [
      [code, entry],
      [`${code}.one`, entry.one],
      [`${code}.items`, entry.items],
      ...Object.entries(entry.variants ?? {}).map(
        ([name, words]) => [`${code}.${name}`, words] as const,
      ),
    ] as const;
  });
  const lists = new Set<string>();
  for (const [, words] of entries) {
    for (const [, kind] of words?.en.matchAll(slots) ?? []) {
      if (kind && Object.hasOwn(ALERT_WORDS, kind)) lists.add(kind);
    }
  }
  for (const list of lists) {
    const { words, otherwise } = ALERT_WORDS[list]!;
    if (list !== "card_provider") {
      entries.push(
        ...Object.entries(words).map(([key, text]) => [`${list}.${key}`, text] as const),
      );
    }
    if (list !== "bucket_copy_stop" && list !== "online_reference")
      entries.push([`${list}.otherwise`, otherwise]);
  }
  const localized = (locale: "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES" | "eu-ES"): Strings =>
    Object.fromEntries(
      entries.flatMap(([key, words]) => {
        const text = words?.[locale];
        return text === undefined ? [] : [[key, text]];
      }),
    );
  return {
    english: localized("en"),
    base: localized(baseLocale),
    overrides: baseLocale === "ca-ES" ? localized("ca-ES-valencia") : undefined,
    slots,
  };
}

function dashboardCardReaderCodeText(
  locale: "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES" | "eu-ES",
): Strings {
  return localizedCodeText(
    Object.fromEntries(
      Object.entries(dashboardCodes).filter(([code]) =>
        /^reader\.|^payment\.(pairing_(expired|refused)|provider_(disabled|unknown|duplicate|in_use)|credential_environment_mismatch)$|^module\.disabled$/.test(
          code,
        ),
      ),
    ),
    locale,
  );
}

function providerReaderTopic(
  catalogues: { en: Strings; "ca-ES"?: Strings; "ca-ES-valencia"?: Strings },
  keys: RegExp,
) {
  const select = (strings: Strings = {}) =>
    Object.fromEntries(Object.entries(strings).filter(([key]) => keys.test(key)));
  return {
    english: select(catalogues.en),
    base: select(catalogues["ca-ES"]),
    overrides: select(catalogues["ca-ES-valencia"]),
  };
}

function dashboardPrepStations(strings: Strings): Strings {
  const sharedKeys = new Set([
    "nav.prep_stations",
    "venue.close_notice",
    "venue.combobox_no_results",
    "venue.delete_ends",
    "venue.delete_mark_deleted",
    "venue.edit",
    "venue.no",
    "venue.yes",
  ]);
  return Object.fromEntries(
    Object.entries(strings).filter(
      ([key]) =>
        sharedKeys.has(key) ||
        key.startsWith("routing.") ||
        (key.startsWith("prep.") && !key.startsWith("prep.bump_mode")),
    ),
  );
}

function dashboardInvoices(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => key.startsWith("tax_office.")),
  );
}

function dashboardInvoiceAndReceiptWords(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) =>
      /^(returned_invoices|handover_intervals|copied_bills|receipts?|purchase)\./.test(key),
    ),
  );
}

it.each([
  ["ca-ES", "Cerca factures retornades"],
  ["ca-ES-valencia", "Busca factures retornades"],
] as const)("uses the %s search wording for Returned invoices", (locale, search) => {
  const words = dashboardInvoiceAndReceiptWords({
    ...regionalDashboardCatalogues["ca-ES"],
    ...regionalDashboardCatalogues[locale],
  });
  expect(words["returned_invoices.search"]).toBe(search);
});

it("uses Valencian wording in the Returned invoices tracking note and chain position", () => {
  const words = dashboardInvoiceAndReceiptWords(regionalDashboardCatalogues["ca-ES-valencia"]);
  expect(words["returned_invoices.tracking"]).toContain("ja estan en una còpia");
  expect(words["returned_invoices.position"]).toBe("Posició en la cadena: {sequence}");
});

it.each([
  ["ca-ES", "El servidor espera que es connectin caixes o dispositius de mà"],
  ["ca-ES-valencia", "El servidor espera que es connecten caixes o dispositius de mà"],
] as const)("names the box and handhelds in the clock wait in %s", (locale, sentence) => {
  const reason = ALERT_WORDS.clock_unconfirmed!;
  expect(reason.otherwise[locale]).toContain(sentence);
  expect(reason.words.clock_jumped![locale]).toContain(sentence);
});

it("uses the Till's Valencian time service wording in the clock alert", () => {
  const words = ALERT_WORDS.clock_sync_off!.words.off!;
  expect(words["ca-ES-valencia"] ?? words["ca-ES"]).toContain("servici d’hora");
});

it.each([
  ["ca-ES", "ha canviat de cop", "cada cop que s’engega"],
  ["ca-ES-valencia", "ha canviat de colp", "cada vegada que arranca"],
] as const)(
  "keeps clock jumps and repeated startup waits distinct in %s",
  (locale, jump, repeats) => {
    const reasons = ALERT_WORDS.clock_unconfirmed!;
    const supplements = ALERT_WORDS.clock_unconfirmed_host_silent!;
    expect(reasons.words.clock_jumped![locale]).toContain(jump);
    expect(reasons.otherwise[locale]).not.toContain(jump);
    expect(supplements.otherwise[locale]).toContain(repeats);
    for (const supplement of Object.values(supplements.words)) {
      expect(supplement[locale]).not.toContain(repeats);
    }
  },
);

function dashboardInvoiceCodeText(locale: "en" | "ca-ES" | "ca-ES-valencia"): Strings {
  return localizedCodeText(
    {
      "tax_office.export_running": dashboardCodes["tax_office.export_running"],
      "tax_office.space_low": dashboardCodes["tax_office.space_low"],
      "tax_office.space_ran_out": dashboardCodes["tax_office.space_ran_out"],
    },
    locale,
  );
}

function dashboardPaymentCheckCodeText(
  locale: "eu-ES" | "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES",
): Strings {
  const codes =
    /^(payment\.(not_stuck|resolve_unsupported|outcome_unknown|hold_not_found|hold_already_recorded|not_refundable|refund_exceeds_capture)|bill\.(payment_(not_found|not_stuck|outcome_unconfirmed)|refund_(not_found|not_stuck|outcome_unconfirmed)|attestation_contradicted)|tender\.(refund_(not_found|not_stuck|outcome_unconfirmed)|attestation_contradicted)|pin\.(invalid|throttled))$/;
  return localizedCodeText(
    Object.fromEntries(Object.entries(dashboardCodes).filter(([code]) => codes.test(code))),
    locale,
  );
}

function dashboardSalesCodeText(
  locale: "eu-ES" | "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES",
): Strings {
  return localizedCodeText(
    {
      "sale_classification.invalid": dashboardCodes["sale_classification.invalid"],
      "drawer.close_not_found": dashboardCodes["drawer.close_not_found"],
    },
    locale,
  );
}

function dashboardOrderCodeText(locale: "en" | "ca-ES" | "ca-ES-valencia"): Strings {
  return localizedCodeText(
    {
      "working_order.not_found": dashboardCodes["working_order.not_found"],
      "invoice_delivery.active": dashboardCodes["invoice_delivery.active"],
      "invoice_delivery.printer_invalid": dashboardCodes["invoice_delivery.printer_invalid"],
      "invoice_delivery.email_unavailable": dashboardCodes["invoice_delivery.email_unavailable"],
      "invoice_delivery.full_invoice_required":
        dashboardCodes["invoice_delivery.full_invoice_required"],
      "invoice_delivery.not_found": dashboardCodes["invoice_delivery.not_found"],
      "submission.id_reused": dashboardCodes["submission.id_reused"],
      "invoice_customer.not_found": dashboardCodes["invoice_customer.not_found"],
      "customer_copy.nobody_named": dashboardCodes["customer_copy.nobody_named"],
    },
    locale,
  );
}

function cataloguePageCodeText(
  locale: "eu-ES" | "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES",
): Strings {
  return localizedCodeText(
    {
      "unit.built_in": dashboardCodes["unit.built_in"],
      "unit.in_use": dashboardCodes["unit.in_use"],
      "unit.target_not_found": dashboardCodes["unit.target_not_found"],
    },
    locale,
  );
}

function productDialogCodeText(
  locale: "eu-ES" | "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES",
): Strings {
  const messages = Object.fromEntries(
    Object.entries(dashboardCodes).filter(([code]) =>
      /^(options|extras)\.|^(unit\.(invalid|precision_invalid|name_taken|translation_required)|course\.name_taken)$/.test(
        code,
      ),
    ),
  );
  return localizedCodeText(messages, locale);
}

function dashboardProducts(strings: Strings): Strings {
  const sections =
    /^(add_to_menus|allergen|categories|category|diet|editor|folders|image|inherit|product|products|takeaway_vat_change)\.|^help\.products\./;
  const sharedKeys = new Set([
    "action.more_actions",
    "add_products.empty",
    "kitchen.courses_title",
    "members.missing",
    "menus.retry",
    "modifiers.allergens",
    "modifiers.none_specified",
    "modifiers.dietary_preferences",
  ]);
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => sections.test(key) || sharedKeys.has(key)),
  );
}

function localizedCodeText(
  messages: Record<
    string,
    Partial<Record<"en" | "ca-ES" | "ca-ES-valencia" | "gl-ES" | "eu-ES", string>>
  >,
  locale: "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES" | "eu-ES",
): Strings {
  return Object.fromEntries(
    Object.entries(messages).flatMap(([code, words]) =>
      words[locale] === undefined ? [] : [[code, words[locale]]],
    ),
  );
}

function productCodeText(locale: "eu-ES" | "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES"): Strings {
  const messages = Object.fromEntries(
    Object.entries(dashboardCodes).filter(([code]) =>
      /^(category|allergen|diet|product|media)\.|^(clock\.unconfirmed|course\.not_found|unit\.not_found)$/.test(
        code,
      ),
    ),
  );
  return localizedCodeText(messages, locale);
}

function dashboardAppearance(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(
      ([key]) =>
        key.startsWith("appearance.") ||
        /^(form\.invalid_colour_code|image\.(add_logo|replace_logo|remove_logo|choose))$/.test(key),
    ),
  );
}

function dashboardThemeCodeText(
  locale: "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES" | "eu-ES",
): Strings {
  return Object.fromEntries(
    Object.entries(dashboardCodes).flatMap(([code, words]) =>
      code.startsWith("theme.") && words[locale] !== undefined ? [[code, words[locale]]] : [],
    ),
  );
}

function dashboardLanguageSettings(strings: Strings): Strings {
  const sections = /^(venue_languages|content_languages|content_gaps|translations|suggestions)\./;
  const receiptLanguage = /^receipts\.language_(invalid|orders_open|orders_open_one|stored)$/;
  return Object.fromEntries(
    Object.entries(strings).filter(
      ([key]) =>
        sections.test(key) ||
        receiptLanguage.test(key) ||
        [
          "nav.translations",
          "receipt_language.warning",
          "units.name",
          "units.abbreviation",
        ].includes(key),
    ),
  );
}

function dashboardLanguageCodeText(
  locale: "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES" | "eu-ES",
): Strings {
  const contentOrReceipt = /^(content\.|receipt\.language_)/;
  const translationService = new Set([
    "cloud.state_invalid",
    "cloud.not_primary",
    "cloud.not_configured",
  ]);
  return Object.fromEntries(
    Object.entries(dashboardCodes).flatMap(([code, words]) =>
      (contentOrReceipt.test(code) || translationService.has(code)) && words[locale] !== undefined
        ? [[code, words[locale]]]
        : [],
    ),
  );
}

function dashboardReceiptEditorWords(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => /^(receipts|receipt)\./.test(key)),
  );
}

function dashboardVenueCodeText(locale: "en" | "gl-ES" | "eu-ES"): Strings {
  const messages = Object.fromEntries(
    Object.entries(dashboardCodes).filter(([code]) =>
      /^(venue|business_day)\.|^receipt\.invalid$/.test(code),
    ),
  );
  return localizedCodeText(messages, locale);
}

function dashboardVenueBatchWords(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => /^(venue|inherit)\./.test(key)),
  );
}

function dashboardVenueSettings(strings: Strings): Strings {
  const sections = /^(business_day|venue_details|venue_privacy|venue_settings)\./;
  const defaults = /^menu_settings\.(default_takeaway_vat|takeaway_invalid)$/;
  return Object.fromEntries(
    Object.entries(strings).filter(
      ([key]) => sections.test(key) || defaults.test(key) || key === "editor.rate_percent",
    ),
  );
}

function dashboardPrinters(strings: Strings): Strings {
  const sections =
    /^(printers|demo_printer|equipment_profiles)\.|^equipment\.(qr_|nfc_|label_|holder_|print|try_again$|show_code$|hide_code$|copy_|code_copied$)/;
  return Object.fromEntries(Object.entries(strings).filter(([key]) => sections.test(key)));
}

function galicianEquipment(strings: Strings): Strings {
  const sections =
    /^(devices|pairing|equipment_profiles|device_profiles|equipment|printers|demo_printer)\./;
  return {
    ...dashboardDevices(strings),
    ...Object.fromEntries(Object.entries(strings).filter(([key]) => sections.test(key))),
  };
}

function dashboardPrinterCodeText(
  locale: "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES" | "eu-ES",
): Strings {
  const sections = /^(printer|page_printer|print_job|agent)\.|^receipt\.out_of_date$/;
  return Object.fromEntries(
    Object.entries(dashboardCodes)
      .filter(([code, words]) => sections.test(code) && words[locale] !== undefined)
      .map(([code, words]) => [code, words[locale]!]),
  );
}

function hardwareWords(strings: Strings): Strings {
  return {
    ...dashboardDevices(strings),
    ...dashboardPrinters(strings),
    ...dashboardCardReaders(strings),
    ...Object.fromEntries(
      Object.entries(dashboardSalesAndTax(strings)).filter(([key]) => key.startsWith("payments.")),
    ),
  };
}

function dashboardDevices(strings: Strings): Strings {
  const sections = /^(devices|device_profiles)\./;
  const sharedKeys = new Set([
    "action.add",
    "action.delete_blocked",
    "action.reordered",
    "equipment.busy",
    "equipment.carried_by",
    "equipment.none",
    "equipment.none_printer",
    "form.name_required",
    "inherit.suffix",
    "inherit.value",
    "members.reorder",
    "pairing.hold_lapsed",
    "pairing.hold_restart",
    "payments.linked_reader_missing",
    "payments.reader_unavailable",
    "payments.reader_unpaired",
    "printers.list_title",
    "printers.refresh_failed",
    "search.clear",
  ]);
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => sections.test(key) || sharedKeys.has(key)),
  );
}

function dashboardDeviceCodeText(
  locale: "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES" | "eu-ES",
): Strings {
  const sections =
    /^(device|device_profile|join_request|kitchen_screen)\.|^station\.not_allowed$|^reader\.(payment_in_progress|not_held)$/;
  return Object.fromEntries(
    Object.entries(dashboardCodes)
      .filter(([code, words]) => sections.test(code) && words[locale] !== undefined)
      .map(([code, words]) => [code, words[locale]!]),
  );
}

function dashboardBoxAndCloudWords(strings: Strings): Strings {
  const sections =
    /^(servers|handover_intervals|returned_invoices|copied_bills|backup|recovery_pack|stream|backup_check|backup_evidence|backup_key_dialog|master_key_dialog|master_key_refusal|master_key_shown|recovery_pack_dialog|cloud|members|email)\./;
  const sharedKeys =
    /^(action\.(decrease|increase)|problem_report\.title|box_status\.bucket\.ok)$|^box_status\.spare\./;
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => sections.test(key) || sharedKeys.test(key)),
  );
}

function dashboardBoxAndCloudCodeText(locale: "en" | "gl-ES" | "eu-ES"): Strings {
  const sections =
    /^(handover|membership|mirror|backup|cloud|email)\.|^recovery\.pack_|^(management\.(origin_refused|request_invalid)|node\.operation_page_required)$/;
  return localizedCodeText(
    Object.fromEntries(Object.entries(dashboardCodes).filter(([key]) => sections.test(key))),
    locale,
  );
}

function dashboardCloudAndEmail(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => /^(cloud|email)\./.test(key)),
  );
}

function dashboardBoxStatusCodeText(
  locale: "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES" | "eu-ES",
): Strings {
  const messages = Object.fromEntries(
    Object.entries(dashboardCodes).filter(([code]) =>
      /^(box_network\.|box_host\.(busy|unavailable)$|box\.shutdown_|clock\.(check_expired|set_refused|set_failed)$|fiscal\.(not_filing|awaiting_certificate)$|storage\.disk_full$)/.test(
        code,
      ),
    ),
  );
  return localizedCodeText(messages, locale);
}

function dashboardUsersAndAccessRoles(strings: Strings): Strings {
  const sections = /^(staff|person|access_roles|permission)\./;
  const alreadyStaged = new Set(["staff.add_passkey", "staff.sign_in_as_admin", "person.email"]);
  const sharedKeys = new Set([
    "action.delete",
    "action.delete_dialog",
    "action.edit_dialog",
    "action.remove",
    "action.save",
    "categories.combobox_search",
    "categories.combobox_no_results",
    "table.previous_page",
    "table.next_page",
    "table.page_range",
  ]);
  return Object.fromEntries(
    Object.entries(strings).filter(
      ([key]) => (sections.test(key) && !alreadyStaged.has(key)) || sharedKeys.has(key),
    ),
  );
}

function dashboardUserCodeText(locale: "en" | "eu-ES" | "ca-ES" | "ca-ES-valencia"): Strings {
  return Object.fromEntries(
    Object.entries(dashboardCodes)
      .filter(([code, words]) => /^(person|role)\./.test(code) && words[locale] !== undefined)
      .map(([code, words]) => [code, words[locale]!]),
  );
}

function dashboardSignInCodeText(
  locale: "eu-ES" | "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES",
): Strings {
  const sections = /^(account_action|connection|google|management_session|passkey|password|totp)\./;
  const sharedCodes = new Set([
    "authorization.inspection_only",
    "authorization.not_permitted",
    "handover.stepping_down",
    "locale.unsupported",
    "node.reset",
    "person.email_invalid",
    "person.suspended",
    "pin.too_short",
    "server.internal",
    "tax_office.download_missing",
  ]);
  return Object.fromEntries(
    Object.entries(dashboardCodes)
      .filter(
        ([code, words]) =>
          (sections.test(code) || sharedCodes.has(code)) && words[locale] !== undefined,
      )
      .map(([code, words]) => [code, words[locale]]),
  );
}

function dashboardSignInAndShell(strings: Strings): Strings {
  const sections =
    /^(account|collection|login|nav|about|theme|unsaved|update|demo_bar|mode|permission_sign_in|fresh_sign_in|zone_repair)\./;
  const sharedKeys = new Set([
    "action.account_settings",
    "action.account_settings_dialog",
    "action.back",
    "action.cancel",
    "action.change",
    "action.close",
    "action.continue",
    "action.done",
    "action.edit",
    "action.login",
    "action.logout",
    "action.set_password",
    "alerts.bell",
    "alerts.bell_count",
    "alerts.bell_count_one",
    "alerts.go_to",
    "alerts.toast_many",
    "content_languages.load_error",
    "content_languages.retry",
    "demo_printer.title",
    "disk_stop.description",
    "disk_stop.heading",
    "disk_stop.open_box_status",
    "disk_stop.sign_in_as_manager",
    "extras.title",
    "form.code_required",
    "form.confirm_password_required",
    "form.email_required",
    "form.factor_required",
    "form.password_required",
    "form.pin_required",
    "help.account.settings",
    "help.badge_label",
    "help.guide_link",
    "help.label",
    "hours.mine",
    "menus.schedule_not_saved",
    "menus.tab_preview",
    "options.title",
    "person.email",
    "profile.data_copy_download",
    "profile.language",
    "profile.title",
    "staff.add_passkey",
    "staff.sign_in_as_admin",
    "tax_office.download_month",
    "tax_office.download_no_month",
    "tax_office.notice_failed",
    "tax_office.notice_not_downloaded",
    "tax_office.notice_ready",
    "tax_office.notice_restarted",
    "delete.deleted",
  ]);
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => sections.test(key) || sharedKeys.has(key)),
  );
}

function dashboardAccountSettings(strings: Strings): Strings {
  const sharedKeys = new Set([
    "action.add",
    "action.confirm",
    "action.delete_warning",
    "action.download",
    "action.remove",
    "action.replace",
    "action.save",
    "action.setup",
    "categories.combobox_no_results",
    "categories.combobox_search",
    "email.unconfigured",
    "person.display_name",
    "person.first_names",
    "person.last_names",
    "person.pin",
    "person.telephone",
  ]);
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => key.startsWith("profile.") || sharedKeys.has(key)),
  );
}

/** The two sentences a restore's countdown words are built from; the rest repeat or blank them. */
function restoreWaitText({ whyWait, continuesIn }: Strings): Strings {
  return { whyWait, continuesIn };
}

function clockText(words: Readonly<Record<string, string | ((value: string) => string)>>): Strings {
  return Object.fromEntries(
    Object.entries(words).map(([key, text]) => [
      key,
      typeof text === "string" ? text : text(key === "secondClockOpen" ? "{address}" : "{zone}"),
    ]),
  );
}

function galicianDownloadSource(locale: "en" | "gl-ES"): Strings {
  return {
    ...packText(locale),
    ...workingTimeRecordText(locale),
    ...accountantWorkbookText(locale),
    ...officeExportText(locale),
    ...copiedBillsText(locale),
    ...personalDataReadmeText(locale),
    ...Object.fromEntries(textLeaves("oldBox", OLD_BOX_DATA_WORDS[locale])),
    ...Object.fromEntries(textLeaves("daily", DAILY_REPORT_EMAIL_WORDS[locale])),
  };
}

function packText(locale: keyof typeof PACK_WORDS): Strings {
  const { title, heading, masterKeyLabel, masterKeyQr, cloudQr, recovery } = PACK_WORDS[locale];
  return {
    title,
    heading: heading("{venue}"),
    masterKeyLabel: masterKeyLabel("{keyName}"),
    masterKeyQr,
    cloudQr: cloudQr("{host}"),
    ...Object.fromEntries(textLeaves("recovery", recovery)),
    "recovery.places": recovery.places("{day}"),
  };
}

function startupText(locale: string): Strings {
  const wording = (catalogue: Readonly<Record<string, unknown>>) => catalogue[locale];
  return Object.fromEntries([
    ...calledLeaves("peer", wording(WAITING_PAGE_WORDS)),
    ...textLeaves("backup", wording(BUCKET_WAIT_WORDS)),
    ...textLeaves("stopped", wording(SHUTDOWN_WAIT_WORDS)),
    ...textLeaves("replaced", wording(REPLACED_PAGE_WORDS)),
    ...textLeaves("restricted", wording(RESTRICTED_PAGE_WORDS)),
    ...textLeaves("reset", wording(RESTRICTED_RESET_WORDS)),
    ...textLeaves("return", wording(RESTRICTED_RETURN_WORDS)),
    ...calledLeaves("download", wording(RESTRICTED_DOWNLOAD_WORDS)),
    ...textLeaves("successor", wording(RESTRICTED_MAIN_BOX_WORDS)),
    ...textLeaves("standingDown", wording(STANDING_DOWN_PAGE_WORDS)),
    ...textLeaves("spare", wording(SPARE_WORDS)),
    ...textLeaves("removedSpare", wording(REMOVED_SPARE_WORDS)),
    ...textLeaves("restoreClock", wording(START_CLOCK_WAITING_WORDS)),
  ]);
}

function accountantWorkbookText(locale: "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES"): Strings {
  return Object.fromEntries([
    ...textLeaves("accountant", ACCOUNTANT_EXPORT_WORDS[locale]),
    ...textLeaves("deferred", DEFERRED_PAYMENT_EXPORT_WORDS[locale]),
  ]);
}

function officeExportText(locale: "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES"): Strings {
  return Object.fromEntries([
    ...calledLeaves("taxOffice", TAX_OFFICE_EXPORT_WORDS[locale]),
    ...calledLeaves("corrections", CORRECTIONS_REPORT_WORDS[locale]),
  ]);
}

it.each([...new Set([...SUPPORTED_LOCALE_CODES, "ca-ES", "ca-ES-valencia", "gl-ES"] as const)])(
  "covers printed reports and calibration in %s",
  (locale) => {
    const english = printedReportText("en-GB");
    const words = printedReportText(locale);
    const captions = CALIBRATION_PAGE_WORDS[locale];
    expect(Object.keys(captions).sort()).toEqual(
      Object.keys(CALIBRATION_PAGE_WORDS["en-GB"]).sort(),
    );
    checkWords({ ...CALIBRATION_PAGE_WORDS["en-GB"] }, { ...captions });
    // The printed reports topic checks the Catalan base and only the Valencian overrides.
    if (locale !== "ca-ES") {
      expect(Object.keys(words).sort()).toEqual(Object.keys(english).sort());
      checkWords(english, words);
    }
    if (locale === "gl-ES")
      expect(unchangedWording(english, words)).toEqual(["categorySales.total"]);
  },
);

function printedReportText(locale: keyof typeof CALIBRATION_PAGE_WORDS): Strings {
  return Object.fromEntries([
    ...calledLeaves("categorySales", CATEGORY_SALES_WORDS[locale]),
    ...calledLeaves("drawerClose", DRAWER_CLOSE_TICKET_WORDS[locale]),
  ]);
}

function workingTimeRecordText(locale: "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES"): Strings {
  return Object.fromEntries([
    ...calledLeaves("pdf", ATTENDANCE_PDF_WORDS[locale]),
    ...textLeaves("record", RECORD_EXPORT_WORDS[locale]),
  ]);
}

function copiedBillsText(locale: "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES"): Strings {
  return Object.fromEntries(calledLeaves("copiedBills", COPIED_BILLS_REPORT_WORDS[locale]));
}

function personalDataReadmeText(locale: "en" | "ca-ES" | "ca-ES-valencia" | "gl-ES"): Strings {
  return Object.fromEntries([
    ...textLeaves("readme", PERSONAL_DATA_README_WORDS[locale]),
    ...textLeaves("invoice", INVOICE_CUSTOMER_README_WORDS[locale]),
  ]);
}

/** Each word function's sample calls, by its own name: placeholders stand in for what it fills. */
function sampleCalls(name: string): readonly (readonly unknown[])[] | undefined {
  const story = {
    charged: "{charged}",
    right: "{right}",
    startsOn: "{startsOn}",
    recordedOn: "{recordedOn}",
    recordedBy: "{recordedBy}",
    rateFrom: "{rateFrom}",
  };
  const readme = { venue: "{venue}", month: "{month}", timeZone: "{timeZone}", date: "{date}" };
  const calls: Readonly<Record<string, readonly (readonly unknown[])[]>> = {
    readme: [[readme], [{ ...readme, venue: null }]],
    failed: [[["{number}"]]],
    wrongTitle: [["{product}"]],
    wrongPercent: [["{rate}"]],
    wrongRates: [[["{first}"]], [["{first}", "{second}"]], [["{first}", "{second}", "{third}"]]],
    wrongStory: [[story], [{ ...story, charged: null }]],
    throttled: [[1], [2]],
    wrongLines: [[1], [2]],
    wrongShare: [["{menu}"]],
    wrongCheckByHand: [["{menu}"]],
    wrongMenuPrice: [["{price}"]],
    range: [["{from}", "{to}"]],
    day: [["{day}"]],
    directlyIn: [["{name}"]],
    incomplete: [[1], [2]],
    period: [["{start}", "{end}"]],
    continued: [["{heading}"]],
    page: [[2, 3]],
    orderNumber: [["{number}"]],
  };
  return calls[name];
}

function calledLeaves(key: string, value: unknown): [string, string][] {
  if (typeof value === "function") {
    const calls = sampleCalls(key.split(".").at(-1)!);
    if (calls === undefined) throw new Error(`${key} has no sample call`);
    return calls.flatMap((args, index) =>
      textLeaves(`${key}(${index})`, (value as (...args: unknown[]) => unknown)(...args)),
    );
  }
  if (typeof value === "object" && value !== null)
    return Object.entries(value).flatMap(([part, text]) => calledLeaves(`${key}.${part}`, text));
  return textLeaves(key, value);
}

/** A key `localized` lacks comes back blank, so the topic's blank check reports it. */
function differingFrom(base: Strings, localized: Strings): Strings {
  return Object.fromEntries([
    ...Object.keys(base)
      .filter((key) => !Object.hasOwn(localized, key))
      .map((key) => [key, ""]),
    ...Object.entries(localized).filter(([key, text]) => base[key] !== text),
  ]);
}

function textLeaves(key: string, value: unknown): [string, string][] {
  if (typeof value === "string") return value === "" ? [] : [[key, value]];
  if (typeof value !== "object" || value === null) return [];
  return Object.entries(value).flatMap(([part, text]) => textLeaves(`${key}.${part}`, text));
}

it.each([
  ["ca-ES", catalanServers],
  ["ca-ES-valencia", valencianServers],
] as const)(
  "names the %s carry-on action as quoted in the Servers warning",
  (locale, dashboard) => {
    const text = startupText(locale);
    const action = text["peer.carryOn.action"];
    expect(action).toBe("Continua com a servidor principal");
    expect(text["peer.carryOn.heading"]).toBe(action);
    expect(dashboard["servers.reset_warning"]).toContain(`«${action}»`);
  },
);

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "uses the Dashboard's %s passkey sign-in label",
  (locale) => {
    const dashboard = {
      ...regionalDashboardCatalogues["ca-ES"],
      ...regionalDashboardCatalogues[locale],
    };
    expect(startupText(locale)["download.passkeyAction"]).toBe(dashboard["login.with_passkey"]);
  },
);

it.each([
  ["ca-ES", catalanServers],
  ["ca-ES-valencia", valencianServers],
] as const)(
  "uses the same %s removed-spare labels in the public page and Setup",
  (locale, dashboard) => {
    const setup = { ...setupCatalogues["ca-ES"], ...setupCatalogues[locale] };
    const text = startupText(locale);
    const startAgain = setup["connect.start_again"];
    expect(text["removedSpare.title"]).toBe(setup["done.joining.ended_heading"]);
    expect(text["removedSpare.notice"]).toBe(setup["done.joining.ended_status"]);
    expect(text["removedSpare.notice"]).toContain(`«${dashboard["servers.remove"]}»`);
    expect(text["removedSpare.servers"]).toBe(setup["done.joining.ended_help"]);
    expect(text["removedSpare.startAgain"]).toBe(startAgain);
    expect(text["removedSpare.confirmHeading"]).toBe("Vols tornar a començar?");
    expect(text["removedSpare.stop"]).toBe(dashboard["servers.handover_stop"]);
    expect(text["removedSpare.stopHelp"]).toMatch(new RegExp(`^«${text["removedSpare.stop"]}» `));
  },
);

it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "uses Setup's %s same-box and generic restore-clock refusals",
  (locale) => {
    const setup = { ...setupCatalogues["ca-ES"], ...setupCatalogues[locale] };
    const text = startupText(locale);
    expect(text["restoreClock.onBox"]).toBe(setup["done.clock.on_box"]);
    expect(text["restoreClock.setRefused"]).toBe(setup["connect.refusal.generic"]);
  },
);

it("states why Start again is unavailable without instructions", () => {
  expect(startupText("en-GB")["removedSpare.unavailable"]).toBe(
    "Nothing changed. Start again here is only for a removed box before its first copy arrives.",
  );
  expect(startupText("es-ES")["removedSpare.unavailable"]).toBe(
    "No ha cambiado nada. Aquí solo puedes empezar de nuevo si el servidor fue retirado antes de recibir su primera copia.",
  );
});

it.each(["es-ES", "ca-ES", "ca-ES-valencia"] as const)(
  "translates each public handover message for %s",
  (locale) => {
    const localized = startupText(locale);
    for (const [key, english] of Object.entries(startupText("en-GB"))) {
      if (/^(standingDown|spare|removedSpare)\./.test(key))
        expect(localized[key]?.trim(), key).not.toBe(english.trim());
    }
  },
);

function orderCounts(strings: Strings): Strings {
  return Object.fromEntries(
    Object.entries(strings).filter(([key]) => key.startsWith("order_counts.")),
  );
}

function placeholders(text: string, slots = /\{\w+\}/g): string[] {
  return (text.match(slots) ?? []).toSorted();
}

function links(text: string): string[] {
  // Bare schemes and angle-bracket stand-ins describe what to type, without naming a target.
  return (text.match(/https?:\/\/[\w-][^\s<>"')]*/g) ?? [])
    .map((url) => url.replace(/[.,!?]+$/, ""))
    .toSorted();
}

function inlineTags(text: string): string[] {
  return text.match(/<\/?[a-z][\w-]*(?:\s+[\w:-]+=(?:"[^"]*"|'[^']*'))*\s*\/?>/gi) ?? [];
}

function checkWords(english: Strings, localized: Strings, slots?: RegExp): void {
  for (const [key, text] of Object.entries(localized)) {
    expect(Object.hasOwn(english, key), `${key} is missing from English`).toBe(true);
    const source = english[key];
    expect(text.trim(), `${key} is blank`).not.toBe("");
    if (key === "painter.keyboard_keys") {
      // The painter renders the braces as keycaps, including repeated arrows.
      const keycaps = /\{[^}]+\}/g;
      expect(source.match(keycaps)?.join("")).toBe("{Tab}{Enter}{←}{→}{↑}{↓}{Shift}{↑}{↓}{Delete}");
      expect(text.match(keycaps)?.join("")).toBe(
        localized === VENUE_SERVICE_STRINGS["eu-ES"]
          ? "{Tab}{Intro}{←}{→}{↑}{↓}{Maius}{↑}{↓}{Supr}"
          : localized === VENUE_SERVICE_STRINGS["gl-ES"]
            ? "{Tab}{Intro}{←}{→}{↑}{↓}{Maiús}{↑}{↓}{Supr}"
            : "{Tab}{Intro}{←}{→}{↑}{↓}{Maj}{↑}{↓}{Supr}",
      );
    } else {
      expect(placeholders(text, slots), `${key} placeholders`).toEqual(placeholders(source, slots));
    }
    expect(inlineTags(text), `${key} markup`).toEqual(inlineTags(source));
    expect(links(text), `${key} links`).toEqual(links(source));
  }
}

it.each(topics)(
  "covers the $name topic with complete, usable text",
  ({ english, base, overrides, slots, sameAsEnglish }) => {
    // Complete topics include both keys in each singular/plural pair.
    expect(Object.keys(base).toSorted(), "catalogue keys").toEqual(Object.keys(english).toSorted());
    checkWords(english, base, slots);
    if (overrides) checkWords(english, overrides, slots);
    if (sameAsEnglish) expect(unchangedWording(english, base)).toEqual(sameAsEnglish);
  },
);

function unchangedWording(english: Strings, localized: Strings): string[] {
  return Object.keys(english)
    .filter((key) => english[key] === localized[key])
    .toSorted();
}

it("uses Galician wording across the Dashboard box, Cloud services and Email catalogues", () => {
  expect(
    unchangedWording(
      dashboardBoxAndCloudWords(dashboardEnglish),
      dashboardBoxAndCloudWords(dashboardGalician),
    ),
  ).toEqual(["backup.destination.choice_cloud", "cloud.billing_plan"]);
  expect(
    unchangedWording(dashboardBoxAndCloudCodeText("en"), dashboardBoxAndCloudCodeText("gl-ES")),
  ).toEqual([]);
});

it("uses consistent Galician terms in box and Cloud screens and refusals", () => {
  const words = {
    ...dashboardBoxAndCloudWords(dashboardGalician),
    ...dashboardBoxAndCloudCodeText("gl-ES"),
  };
  const inconsistent =
    /cambio de emerxencia|termina(?:l|is) de venda|pestana|abre Configuración|día de pago|anterior servidor principal|Impresión no servidor anterior|en Servizos na nube/i;
  expect(Object.keys(words).filter((key) => inconsistent.test(words[key]!))).toEqual([]);
});

it("labels each Galician course name field like the Options editor", () => {
  expect(dashboardGalician["sections.customer_name"]).toBe(
    dashboardGalician["options.customer_name"],
  );
});

it("names Courses consistently in the Galician menu, page, help and refusal", () => {
  const title = dashboardGalician["kitchen.courses_title"];
  expect(dashboardGalician["nav.courses"]).toBe(title);
  expect(dashboardGalician["courses.help_guide"]).toContain(title.toLowerCase());
  expect(dashboardGalician["courses.help_label"]).toContain(title.toLowerCase());
  expect(dashboardGalician["courses.address_forbidden"]).toContain(title.toLowerCase());
});

it("keeps the Galician wording used across Venue settings, Receipts and Appearance", () => {
  expect(dashboardGalician["venue_settings.title"]).toBe("Axustes do local");
  expect(dashboardGalician["content_languages.settings_link"]).toBe("Axustes do local → Idiomas");
  expect(dashboardGalician["content_languages.title"]).toBe("Traducións");
  expect(dashboardGalician["venue_languages.receipt"]).toBe("Os tíckets imprímense en");
  expect(dashboardGalician["venue_languages.receipt_copies"]).toBe(
    "O persoal pode imprimir unha copia en {languages} no punto de venda.",
  );
  expect(dashboardGalician["appearance.title"]).toBe(dashboardGalician["nav.appearance"]);
  const steps = dashboardGalician["appearance.customer_menu_steps"]!;
  expect(steps).toContain(`«${dashboardGalician["menus.tab_customer_menu"]}»`);
  expect(steps).toContain(`«${dashboardGalician["customer_menu.style.open"]}»`);
  expect(dashboardGalician["appearance.look"]).toBe("Deseño");
  expect(dashboardGalician["appearance.brand"]).toBe("Cor da marca");
  expect(dashboardGalician["appearance.preview_product"]).toBe(
    "Limonada de flor de sabugueiro con gas",
  );
});

it("uses the same Galician terms in Venue settings and the till", () => {
  expect(dashboardGalician["content_gaps.kind_course"]).toBe(
    tillText("table.course_label", "gl-ES"),
  );
  expect(dashboardGalician["venue.time_zone_confirm"]).toBe(
    tillText("venue.time_zone_confirm", "gl-ES"),
  );
  expect(dashboardGalician["venue_languages.kitchen"]).toBe(
    dashboardGalician["printers.purpose_kitchen"],
  );
  expect(dashboardGalician["action.remove"]).toBe("Retira");
  expect(dashboardGalician["venue_details.legal_name"]).toBe("Nome ou razón social");
  expect(dashboardGalician["translations.language_title"]).toBe("Traducións ao {language}");
  expect(dashboardGalician["appearance.use_waitron"]).toContain("deseño");
});

it("keeps the Galician source labels shared by Alerts and Sales", () => {
  for (const key of ["source.operator_script", "source.business_day_close"] as const) {
    expect(dashboardText(key, "gl-ES"), key).toBe(galicianSales[key]);
  }
});

it("uses the same Galician Hours wording in Dashboard and Workforce for shared labels", () => {
  const keys = Object.keys(hoursViewEnglish) as (keyof typeof hoursViewEnglish)[];
  const english: Strings = dashboardEnglish;
  const spanish: Strings = dashboardSpanish;
  for (const key of keys) {
    if (english[key] === hoursViewEnglish[key] && spanish[key] === hoursViewSpanish[key]) {
      expect(dashboardGalician[key], key).toBe(hoursViewGalician[key]);
    }
  }
});

it.each([
  "shifts_empty",
  "shift_time_unavailable",
  "cover_title",
  "cover_colleague",
  "cover_submit",
  "absences_empty",
  "absence_to_before_from",
] as const)("shares the Galician and Basque My schedule wording for %s", (key) => {
  expect(dashboardText(`myschedule.${key}`, "eu-ES")).toBe(tillText(`schedule.${key}`, "eu-ES"));
  expect(dashboardText(`myschedule.${key}`, "gl-ES")).toBe(tillText(`schedule.${key}`, "gl-ES"));
});

it.each(["drawer_entry.permission", "drawer_close.permission"] as const)(
  "names the Dashboard drawer permission in the Galician %s refusal",
  (key) => {
    const permission = dashboardText("permission.cash.drawer", "gl-ES");
    expect(tillText(key, "gl-ES")).toContain(`«${permission}»`);
  },
);

it.each([
  ["staff.field_display_name", "person.display_name"],
  ["planned.title", "nav.planned_actual"],
  ["customer_menu.keep_live_link", "permission_sign_in.stop"],
] as const)("shares the Galician label between %s and %s", (key, source) => {
  expect(dashboardText(key, "gl-ES")).toBe(dashboardText(source, "gl-ES"));
});

it.each([
  ["handover_warning.unavailable", "traspaso"],
  ["permission.order.custom_item", "fóra da carta"],
  ["permission.sale.refund.help", "noutro datáfono"],
  ["permission.node.manage.help", `«${dashboardText("nav.email", "gl-ES")}»`],
] as const)("uses the settled Galician term for %s", (key, term) => {
  expect(dashboardText(key, "gl-ES")).toContain(term);
});

it.each(["gl-ES", "eu-ES"] as const)(
  "covers every till help entry in %s without fallback",
  (locale) => {
    const keys = Object.keys(tillHelpEnglish) as (keyof typeof tillHelpEnglish)[];
    const translated = Object.fromEntries(keys.map((key) => [key, tillHelpText(key, locale)]));
    expect(keys.filter((key) => translated[key] === tillHelpEnglish[key])).toEqual([]);
    checkWords(tillHelpEnglish, translated);
  },
);

function refusalRows(name: string, table: unknown): Record<string, Strings> {
  const entries = table as Record<string, Strings>;
  return typeof entries.en === "string" ? { [name]: table as Strings } : entries;
}

describe.each(["gl-ES", "eu-ES"] as const)("till refusals in %s", (locale) => {
  it.each(Object.entries(tillCodeTables))("covers the %s refusal table", (name, table) => {
    const rows = refusalRows(name, table);
    const english = localizedCodeText(rows, "en");
    const translated = localizedCodeText(rows, locale);
    expect(Object.keys(translated).toSorted()).toEqual(Object.keys(english).toSorted());
    checkWords(english, translated);
  });
});

it("names the Galician filing page consistently in navigation and the rejection alert", () => {
  const filing = AEAT_CERTIFICATE_STRINGS["gl-ES"];
  const title = filing["fiscal_filing.title"];
  expect(filing["nav.fiscal_filing"]).toBe(title);
  expect(ALERT_MESSAGES["fiscal.registro_rechazado"]!["gl-ES"]).toContain(`«${title}»`);
});

it("explains station and module refusals in Galician", () => {
  for (const [key, words] of Object.entries(dashboardCodes)) {
    if (/^(station|module)\./.test(key)) expect(words["gl-ES"], key).toBeTruthy();
  }
});

it("quotes the Galician kitchen ticket marks in the station printing hint", () => {
  const hint = VENUE_SERVICE_STRINGS["gl-ES"]["prep.print_held_work_hint"];
  const marks = kitchenTicketWords("gl-ES");
  expect(hint).toContain(marks.hold);
  expect(hint).toContain(marks.fire);
  expect(VENUE_SERVICE_STRINGS["gl-ES"]["prep.changes_after_sending.held_or_waiting"]).toContain(
    "sen comezar",
  );
});

it("names the Galician card payments module when it is off", () => {
  expect(dashboardCodeMessage("module.disabled", "gl-ES")).toContain("Pagamentos con tarxeta");
});

import { setupPageWords } from "../apps/print-agent/src/i18n/setup-page.js";
import {
  CONNECTION_TEXT,
  CONNECTION_DEVICES,
} from "../apps/server/src/i18n/connection-bootstrap-page.js";
import {
  TRUST_PAGE_WORDS,
  CERTIFICATE_WORDS,
  NOT_SET_UP_WORDS,
} from "../apps/server/src/i18n/trust-page.js";
import { DECLARATION_PAGE_WORDS } from "../apps/server/src/i18n/declaration-page.js";
import { cloudSignInCallbackCopy } from "../apps/server/src/i18n/cloud-sign-in-callback.js";

import * as recoveryActions from "../apps/server/src/i18n/recovery-actions.js";
import * as recoveryPage from "../apps/server/src/i18n/recovery-page.js";
import { START_AGAIN_PAGE_WORDS } from "../apps/server/src/i18n/start-again-page.js";
import { OLD_BOX_DATA_WORDS } from "../apps/server/src/i18n/old-box-data.js";

function connectionWords(lang: keyof typeof TRUST_PAGE_WORDS) {
  const trust = TRUST_PAGE_WORDS[lang];
  expect(trust, "trust page " + lang).toBeDefined();
  return {
    connection: CONNECTION_TEXT[lang],
    devices: CONNECTION_DEVICES[lang],
    warning: NOT_SET_UP_WORDS[lang],
    certificate: CERTIFICATE_WORDS[lang],
    declaration: DECLARATION_PAGE_WORDS[lang],
    cloud: cloudSignInCallbackCopy[lang],
    trust: {
      ...trust,
      spareLead: trust.spareLead("{link}"),
      intro: trust.intro(true),
      direct: trust.intro(false),
      downloadHelp: trust.downloadHelp("{file}"),
    },
  };
}

it("covers Galician connection, device steps and declaration messages", () => {
  const page = CONNECTION_TEXT["gl-ES"];
  expect(page).toMatchObject({
    title: "Configura a conexión segura",
    download: "Descarga o certificado público",
    continue: "Continúa a Waitron",
    repair: "Configura a conexión segura",
    check: "Comproba de novo",
    stop: "Detén",
    reconnect: "Volve conectar",
  });
  expect(page.choiceHelp).toContain(`«${page.check}»`);
  expect(page.choiceHelp).toContain(`«${page.stop}»`);
  expect(page.spaceRetry).toContain(`«${page.check}»`);
  const english = Object.fromEntries(textLeaves("public", connectionWords("en")));
  const words = Object.fromEntries(textLeaves("public", connectionWords("gl-ES")));
  expect(unchangedWording(english, words)).toEqual(["public.devices.chromeos.summary"]);
  expect(CONNECTION_DEVICES["gl-ES"].macos.install[1]).toContain("«Confiar»");
  expect(Object.keys(words).sort()).toEqual(Object.keys(english).sort());
  checkWords(english, words);
});

function publicWords(lang: keyof typeof TRUST_PAGE_WORDS, workbook = true) {
  const print = setupPageWords[lang];
  expect(print, "print setup " + lang).toBeDefined();
  const result: Record<string, string> = {};
  function collect(key: string, value: unknown) {
    expect(value, lang + " " + key).toBeDefined();
    if (typeof value === "string") result[key] = value;
    else
      for (const [name, child] of Object.entries(value as object)) collect(key + "." + name, child);
  }
  collect("public", {
    ...connectionWords(lang),
    print: {
      ...print,
      cannotReach: print.cannotReach("{box}"),
      resetting: print.resetting("{time}"),
    },
  });
  if (workbook && lang !== "eu-ES") collect("recovery.workbook", OLD_BOX_DATA_WORDS[lang]);
  collect("recovery", recoveryWords(lang === "en" ? "en-GB" : lang === "es" ? "es-ES" : lang));
  return result;
}

function recoveryWords(locale: keyof typeof recoveryPage.RECOVERY_PAGE_WORDS) {
  const page = recoveryPage.RECOVERY_PAGE_WORDS[locale];
  const start = START_AGAIN_PAGE_WORDS[locale];
  return {
    page: {
      ...page,
      lastFailure: page.lastFailure("{at}"),
      status: page.status("recovery", 2),
      stoppedStatus: page.stoppedStatus("normal"),
      uncountedStatus: page.uncountedStatus("normal"),
      refusedAtStartStatus: page.refusedAtStartStatus("normal"),
      freeSpace: page.freeSpace("{amount}"),
      missingTriggers: page.missingTriggers("{names}"),
      changedTriggers: page.changedTriggers("{names}"),
      lastError: page.lastError("{code}", "{at}"),
    },
    start: {
      ...start,
      more: start.more(3),
      throttled: start.throttled(1),
      many: start.throttled(2),
      moved: start.moved("{folder}"),
    },
    generic: recoveryPage.GENERIC_WORDS[locale],
    failures: Object.fromEntries(
      Object.entries(recoveryPage.OPERATOR_WORDS).map(([code, words]) => [code, words[locale]]),
    ),
    holders: (["server", "restore", "rejoin", "provisioning", "script"] as const).map(
      (kind) => recoveryPage.holderStalledText(kind)[locale],
    ),
    environment: recoveryActions.ENVIRONMENT_RECOVERY_WORDS[locale],
    restore: recoveryActions.RESTORE_DISCARD_WORDS[locale],
    bookings: recoveryActions.BOOKINGS_RECOVERY_WORDS[locale],
    goBack: recoveryActions.GO_BACK_WORDS[locale],
  };
}
it.each(["ca-ES", "ca-ES-valencia"] as const)(
  "covers public connection, print setup and failed starts in %s",
  (lang) => {
    const source = publicWords("en");
    const words = publicWords(lang);
    expect(Object.keys(words).sort()).toEqual(Object.keys(source).sort());
    expect(unchangedWording(source, words).filter((key) => key.startsWith("recovery."))).toEqual([
      "recovery.page.changedTriggers.1",
      "recovery.page.freeSpace.1",
      "recovery.page.missingTriggers.1",
      "recovery.workbook.no",
    ]);
    checkWords(source, words);
  },
);

it("checks the Basque connection, print and recovery preview without translating downloads", () => {
  const english = publicWords("en", false);
  const words = publicWords("eu-ES", false);
  expect(Object.keys(words).sort()).toEqual(Object.keys(english).sort());
  checkWords(english, words);
  for (const language of ["gl-ES", "ca-ES"] as const) {
    const other = publicWords(language, false);
    expect(
      unchangedWording(other, words).filter((key) => key.startsWith("recovery.failures.")),
    ).toEqual([]);
  }
  expect(REMOVED_SPARE_WORDS["eu-ES"].servers).toContain(dashboardText("nav.servers", "eu-ES"));
});

it.each([
  ...new Set([...SUPPORTED_LOCALE_CODES, "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"] as const),
])("covers startup and recovery messages in %s", (locale) => {
  const staged = (tag: typeof locale) => ({
    ...startupText(tag),
    ...Object.fromEntries(textLeaves("recovery", recoveryWords(tag))),
    ...cloudSignInCallbackCopy[tag === "en-GB" ? "en" : tag === "es-ES" ? "es" : tag],
  });
  const english = staged("en-GB");
  const words = staged(locale);
  if (locale === "gl-ES")
    expect(unchangedWording(english, words)).toEqual([
      "recovery.page.changedTriggers.1",
      "recovery.page.freeSpace.1",
      "recovery.page.missingTriggers.1",
    ]);
  expect(Object.keys(words).sort()).toEqual(Object.keys(english).sort());
  checkWords(english, words);
});
it.each(SUPPORTED_LOCALE_CODES)("covers every public page offered in %s", (locale) => {
  const english = publicWords("en");
  const words = publicWords(locale === "en-GB" ? "en" : locale === "es-ES" ? "es" : locale);
  expect(Object.keys(words).sort()).toEqual(Object.keys(english).sort());
  checkWords(english, words);
});
it("quotes the Galician carry-on action on Servers", () => {
  expect(galicianServers["servers.reset_warning"]).toContain(
    "«" + WAITING_PAGE_WORDS["gl-ES"].carryOn.action + "»",
  );
});

it("uses the certificate page wording when replacement is refused in Valencian", () => {
  const page = {
    ...AEAT_CERTIFICATE_STRINGS["ca-ES"],
    ...AEAT_CERTIFICATE_STRINGS["ca-ES-valencia"],
  };
  expect(
    pickStaffText(AEAT_CERTIFICATE_CODE_MESSAGES["fiscal.certificate_not_used"], "ca-ES-valencia"),
  ).toBe(page["aeat_certificate.not_filing"]);
  expect(
    pickStaffText(AEAT_CERTIFICATE_CODE_MESSAGES["fiscal.certificate_too_large"], "ca-ES-valencia"),
  ).toBe(page["aeat_certificate.refused.too_large"]);
});

it.each([...new Set([...SUPPORTED_LOCALE_CODES, "ca-ES", "ca-ES-valencia", "gl-ES"])])(
  "covers staff screens before English fallback in %s",
  (locale) => {
    const gaps: string[] = [];
    function check(name: string, source: string, text?: string) {
      // Time articles and table labels in running text have locale-specific slots.
      const expected = new Set(placeholders(source));
      if (
        locale === "es-ES" &&
        (/^till\.table\.(merge|move)_invoice/.test(name) ||
          name === "till.table.original_discounts_text")
      ) {
        for (const slot of ["from", "into"]) {
          if (expected.delete("{" + slot + "}")) expected.add("{" + slot + "InText}");
        }
      }
      if (
        name.startsWith("till.") &&
        tillSpanish[name.slice(5) as keyof typeof tillSpanish]?.includes("{plural}")
      ) {
        if (locale === "es-ES" || (locale === "gl-ES" && name !== "till.floor.menu_seated_at"))
          expected.add("{plural}");
        if (locale.startsWith("ca-") && name !== "till.floor.menu_seated_at")
          expected.add("{hourArticle}");
      }
      const actual = new Set(placeholders(text ?? ""));
      if (
        !text?.trim() ||
        actual.size !== expected.size ||
        [...expected].some((slot) => !actual.has(slot))
      ) {
        gaps.push(name);
      }
    }
    const catalogues: Record<string, Record<string, Partial<Strings>>> = {
      dashboard: dashboardCatalogues,
      till: tillCatalogues,
      setup: setupCatalogues,
    };
    for (const [app, catalogue] of Object.entries(catalogues)) {
      for (const [key, source] of Object.entries(catalogue["en-GB"]!)) {
        check(
          app + "." + key,
          source!,
          staffCatalogueText(
            locale,
            (tag) =>
              catalogue[tag]?.[key] ??
              (app === "dashboard"
                ? (TABLE_CUSTOMISATION_STRINGS as Record<string, Strings>)[tag]?.[key]
                : undefined),
          ),
        );
      }
    }
    const primary = locale.split("-")[0]!;
    for (const [app, errors] of Object.entries({
      dashboard: dashboardCodes,
      SET_MENU_FIELDS,
      UNIT_NAME_TAKEN,
      TAKEAWAY_VAT_WORDS,
      ...DOMAIN_TABLES,

      ...tillCodeTables,
    })) {
      for (const [key, entry] of Object.entries(refusalRows(app, errors))) {
        const words = entry;
        check(
          app === key ? key : app + "." + key,
          words.en!,
          staffCatalogueText(locale, (tag) => words[tag]) ?? words[primary],
        );
      }
    }
    for (const [name, words] of Object.entries({ table: tableWords, search: searchWords })) {
      const row: Strings | undefined = words[locale.toLowerCase()] ?? words[primary];
      for (const [key, source] of Object.entries(words.en!)) {
        check(name + "." + key, source, row?.[key]);
      }
    }
    if (locale === "ca-ES" || locale === "ca-ES-valencia" || locale === "gl-ES") {
      const language = locale === "gl-ES" ? "gl" : locale === "ca-ES" ? "ca" : "va";
      for (const catalogue of [RESET_BOX, RECOVERY_RESET]) {
        const row: Strings | undefined = catalogue[language];
        for (const [key, source] of Object.entries(catalogue.en)) {
          check("recovery." + key, source, row?.[key]);
        }
      }
      const messages: Record<string, Strings> = {
        ...EXPORT_GUIDE_STRINGS,
        "settings.out_of_date": SETTINGS_OUT_OF_DATE,
      };
      for (const [key, words] of Object.entries(messages)) {
        check(
          key,
          words.en!,
          staffCatalogueText(locale, (tag) => words[tag]),
        );
      }
    }
    expect(gaps).toEqual([]);
  },
);

it("covers the complete Basque till preview before English fallback", () => {
  const words = tillCatalogues["eu-ES"];
  expect(Object.keys(words).sort()).toEqual(Object.keys(tillEnglish).sort());
  checkWords(tillEnglish, words);
});

it("joins advance invoices in the language of the Basque refusal", () => {
  const invoiceNumbers = ["T-4", "T-8"];
  expect(tillCodeMessage("give_back.paid_by_advance", "eu-ES", { invoiceNumbers })).toContain(
    "T-4 eta T-8",
  );
});
it("uses the Basque Bills and Refund labels in settlement help", () => {
  const words = tillCatalogues["eu-ES"];
  const help = tillHelpText("help.give_money_back", "eu-ES");
  expect(help).toContain("«" + words["floor.bills"] + "»");
  expect(help).toContain("«" + words["give_back.title"] + "»");
});

it("distinguishes correcting a printed bill from cancelling it in Basque", () => {
  const words = tillCatalogues["eu-ES"];
  expect.soft(words["split.scope"]).toContain("baliogabetu");
  expect.soft(words["split.scope_full"]).toContain("baliogabetu");
  for (const key of [
    "split.done_full",
    "split.done_full_unnumbered",
    "split.done_paid_full",
  ] as const)
    expect.soft(words[key], key).toContain("baliogabetu");
  for (const key of [
    "bill_pay.items_own_bill_printed",
    "bill_pay.items_own_bill_printed_full",
  ] as const) {
    expect(words[key]).toContain("zuzendu");
  }
});

it.each(["give_back.corrective", "give_back.cancellation", "customer_change.invoice"] as const)(
  "describes %s delivery before confirmation in Basque",
  (prefix) => {
    const words = tillCatalogues["eu-ES"];
    for (const suffix of ["printed_a4", "printed_receipt", "printed_receipt_on"] as const)
      expect(words[`${prefix}_${suffix}`]).toContain("inprimatuko da");
    expect(words[`${prefix}_emailed`]).toContain("bidaliko da");
    expect(words[`${prefix}_emailed_customer`]).toContain("bidaliko zaio");
    expect(words[`${prefix}_not_sent`]).toContain("ez da bidaliko");
  },
);
it("keeps the Basque deferred payment name from Tables through Find", () => {
  const words = tillCatalogues["eu-ES"];
  expect(words["find_page.deferred"]).toBe(words["floor.deferred"]);
  expect(words["find_page.deferred"]).toBe(words["table.bill_deferred"]);
});
it("keeps a proposed total and a requested time distinct from current values", () => {
  expect.soft(tillText("adjust.bill_goes", "eu-ES")).toContain("geratuko da");
  expect(hoursText("eu-ES", "hours.asked_to_change_time")).toContain("ordu berri");
});

it("names the same set menus, handover intervals and kitchen stations across Basque screens", () => {
  const words = dashboardCatalogues["eu-ES"];
  expect.soft(words["sales.set_menus"]).toBe(words["nav.set_menus"]);
  expect
    .soft(words["handover_warning.check"].toLowerCase())
    .toContain(words["nav.handover_intervals"].toLowerCase());
  expect(STAFFING_STRINGS["eu-ES"]["staffing.role.place_station"]).toContain(
    words["overview.overdue_col_station"].toLowerCase(),
  );
});

it("links Basque discount permissions to the page that sets cancellation reasons", () => {
  expect(dashboardText("permission.adjustment.manage.help", "eu-ES")).toContain(
    adjustmentsText("adjustments.title", "eu-ES"),
  );
});
it("names the staff roles that failed to load in the Basque user editor", () => {
  expect(dashboardText("device_profiles.roles_load_failed", "eu-ES")).toContain("lan-rolak");
});

it.each([
  "zone_repair.sign_in_explanation",
  "invoice_customer.not_permitted",
  "staff.email_missing_needs_admin",
] as const)("warns that changing accounts ends the session in Basque for %s", (key) => {
  expect(dashboardText(key, "eu-ES").toLowerCase()).toContain("uneko saioa amaituko da");
});

it("explains who can download customer data in the Basque refusal", () => {
  expect(dashboardText("invoice_customer.not_permitted", "eu-ES")).toContain(
    "Administratzaileek bakarrik",
  );
});

it("distinguishes the missing record and warns before refunding in the Basque SumUp comparison", () => {
  const words = dashboardCatalogues["eu-ES"]!;
  expect.soft(words["payments.backup.recorded_unmatched"]).toContain("SumUpen");
  expect.soft(words["payments.backup.unmatched"]).toContain("Waitronen");
  expect.soft(words["payments.abandoned.unconfirmed"]).toContain("itzuli aurretik");
});

it("names each Basque bill outcome as a completed fact in both the choice and its confirmation", () => {
  const words = dashboardCatalogues["eu-ES"]!;
  for (const [choice, result] of [
    ["received_option", "received"],
    ["completed_option", "completed"],
    ["failed_payment_option", "not_charged"],
    ["failed_refund_option", "failed"],
  ]) {
    expect(words[`payments.bill.${choice}`]).toBe(words[`payments.bill.${result}`]?.split(".")[0]);
  }
});

it.each([
  "action.delete_blocked",
  "appearance.default_colour",
  "appearance.clear_colour",
  "appearance.pick_colour",
  "appearance.logo",
  "appearance.typeface.serif",
  "appearance.typeface.system",
  "content_languages.language",
  "equipment.print",
  "form.invalid_colour_code",
] as const)("translates the shared customer menu control %s in Basque", (key) => {
  const words = dashboardCatalogues["eu-ES"][key];
  expect(words).toBeDefined();
  checkWords({ [key]: dashboardEnglish[key] }, { [key]: words });
  expect(words).not.toBe(dashboardEnglish[key]);
});

it.each(["time_zone.unreadable", "management.request_invalid"])(
  "names the catalogue refusal %s in Basque",
  (code) => {
    const words = dashboardCodes[code]["eu-ES"];
    expect(words?.trim()).toBeTruthy();
    expect(words).not.toBe(dashboardCodes[code].en);
  },
);

it("shows the Basque custody file choice, handover pause and invoice purpose", () => {
  expect(fileInputCopy["eu-ES"].choose).toBe("Aukeratu fitxategia");
  expect(custodyStateLabel("handover", "eu-ES")).toBe("Esleipenak etenda, zaintza eskualdatzeko");
  expect(custodyValueLabel("full_corrective", "eu-ES")).toBe("Faktura zuzentzaileak");
});

it("distinguishes the Waitron box from a waiter on first mention in Basque filing and recovery", () => {
  for (const words of [AEAT_CERTIFICATE_STRINGS["eu-ES"], CONFLICT_RECOVERY_STRINGS["eu-ES"]]) {
    for (const [key, line] of Object.entries(words)) {
      const first = line.match(/(Waitron )?zerbitzari/i);
      if (first) expect.soft(first[0], key).toBe("Waitron zerbitzari");
    }
  }
});

it("quotes the Basque till controls in Dashboard alerts", () => {
  const words = tillCatalogues["eu-ES"];
  expect(ALERT_MESSAGES["drawer.close_overdue"]!["eu-ES"]).toContain(
    "«" + words["floor.close_drawer"] + "»",
  );
  expect(ALERT_MESSAGES["invoice_correction.unfinished"]!["eu-ES"]).toContain(
    "«" + words["floor.bills"] + "»",
  );
});

it("names the same Basque backup destination in settings and failure details", () => {
  const words = dashboardCatalogues["eu-ES"];
  const destination = words["backup_evidence.part.destination"]!;
  expect(words["backup.front.change_destination"]).toContain(destination);
  expect(words["backup.destination.prune_failed"]!.toLowerCase()).toContain(destination);
});

it("distinguishes the Waitron box, emergency switch and technical logs in Basque", () => {
  const words = dashboardCatalogues["eu-ES"];
  expect(words["servers.join_match_prompt"]).toContain("Waitron zerbitzari");
  expect(words["copied_bills.marked_by.emergency_switch"]).toBe("Larrialdiko aldaketa");
  expect(words["box_status.disk.logs"]).toContain("teknikoak");
});

it.each([1, 3])(
  "says the receipt language cannot change with %i open orders in Basque",
  (count) => {
    expect(dashboardCodeMessage("receipt.language_orders_open", "eu-ES", { count })).toContain(
      "Oraingoz ezin da hizkuntza aldatu.",
    );
  },
);

it("names the issuer's tax address in Basque on the order", () => {
  expect(dashboardText("orders.detail.issuer_address", "eu-ES")).toBe(
    "Jaulkitzailearen zerga-helbidea",
  );
});

it.each([1, 3])(
  "says the receipt language cannot change with %i open orders in Galician",
  (count) => {
    expect(dashboardCodeMessage("receipt.language_orders_open", "gl-ES", { count })).toContain(
      "Aínda non se pode cambiar o idioma.",
    );
  },
);

it("names the Courses page and the till's clearing state in Basque department settings", () => {
  const words = VENUE_SERVICE_STRINGS["eu-ES"];
  expect.soft(words["venue.courses_link"]).toBe(dashboardText("nav.courses", "eu-ES"));
  expect.soft(words["venue.needs_clearing"]).toBe(tillText("floor.needs_clearing", "eu-ES"));
  expect(words["venue.needs_clearing_hint"]).toContain(
    `«${tillText("floor.needs_clearing", "eu-ES")}»`,
  );
});
