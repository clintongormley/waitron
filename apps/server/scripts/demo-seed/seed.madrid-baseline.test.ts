import { readAttendanceManagerQueue, readChain, verifyChain } from "@waitron/workforce";
import { madridWithPhotos, removeMadridSectionPhotos } from "./testing/madrid-photos.js";
import { madridWithMenuReleases } from "./testing/madrid-releases.js";
import { withTransaction, persons, deviceProfiles } from "@waitron/db";
import { listStaffAdmittedTo } from "@waitron/identity";
import {
  STARTER_JOB_ROLE_NAMES,
  DEMO_JOB_ROLE_NAMES,
  DEMO_PROFILE_NAMES,
} from "@waitron/provisioning";
import { madridWithRenamedTables } from "./testing/madrid-renamed-tables.js";
import { madridWithFoldedTables } from "./testing/madrid-folded-tables.js";
import {
  madridWithDocument,
  madridWithMenuSettings,
  madridWithProductUnits,
  madridWithOptionDefaults,
  madridWithSectionColumns,
} from "./testing/madrid-documents.js";
import { stable, recomputeMadridHashes } from "./testing/madrid-semantics.js";
import {
  madridWithDroppedColumns,
  type MadridColumnDrops,
} from "./testing/madrid-dropped-columns.js";
import { afterEach, expect, it, vi } from "vitest";
import { STARTER_COURSE_NAMES, STARTER_TABLE_NAMES } from "@waitron/venue-service";
import { createHash } from "node:crypto";
import {
  canonicalMadridSemantics,
  readMadridSemantics,
  type CanonicalMadridSemantics,
} from "./testing/madrid-semantics.js";
import { readFile } from "node:fs/promises";
import sharp from "sharp";
import { migrationOptionsFor, manifestSets } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { DEMO_BASELINE_FIXTURE_ROOTS } from "@waitron/country-packs/demo/testing";
import { getCountryPack, STARTER_CONTENT_LANGUAGES } from "@waitron/country-packs";
import { DEFAULT_MAX_UPLOAD_BYTES, prepareImage } from "@waitron/media";
import {
  STARTER_CUSTOMER_MENU_STYLE_NAMES,
  STARTER_UNIT_NAMES,
} from "@waitron/menu/src/starter-content.js";
import { createDemoVenueProvisioner } from "./testing/provision-venue.js";
import { seedDemoRestaurant } from "./seed.js";
import { demoMediaPath } from "./seed-media.js";
import { CASA_DELGADO_ES } from "./testing/data.js";
import { madridWithNameChanges, type MadridNameChange } from "./testing/madrid-name-changes.js";
import { madridWithSharedOffers, type MadridSharedOffers } from "./testing/madrid-shared-offers.js";
import {
  madridWithPeriodChanges,
  type MadridPeriodChange,
} from "./testing/madrid-period-changes.js";

const unitNames: Record<string, Record<string, string>> = STARTER_UNIT_NAMES;
/** The capture has a built-in unit's words in the venue's languages only; setup seeds them in all. */
function nameInEveryLanguage(unit: Record<string, unknown>, code: string) {
  const name = unit.name as Record<string, string>;
  unit.name = { ...unitNames[name.en!], ...name };
  unit.abbreviation = {
    ...Object.fromEntries(STARTER_CONTENT_LANGUAGES.map((language) => [language, code])),
    ...(unit.abbreviation as Record<string, string>),
  };
}
const madridProduct = (image: string) => `@products:${JSON.stringify([`${image}.webp`])}`;
const NEGRONI_PHOTO = "8e1f6221032d4b13be3b36a7498ac093fd0a367ef884cc8e55b1b3c359f1371e";
// Cheese sold as takeaway goods takes the super-reduced rate (LIVA art. 91.Dos.1.1.º d).
const CHEESE_PRODUCTS = [
  "9aac018dd11a92b4e5ebd758d6b20546e8950d4afe302ba785b8c1b1d55ad4c7", // Manchego
  "e3b26cf7fdac8abf2376845694333860c2d1ea55879192c260da50e5ee753b60", // Cabrales
  "480a3dcb16ce22d82ffbffbd33eb533533371bf424ebc3cdd3a447bae089e721", // Idiazábal
  "97ea61c280d89434fd67716ef312f28862c9b689c8d8fb397408cff31a39c1f0", // Torta del Casar
  "d51ec2b2e6c7f9ff0e66731d405ec20f103ea2caade5dd4aa9ea61a77ad22401", // Mahón
].map(madridProduct);

const DRINK_IMAGES = {
  cola: "280134add33e12b0502b965b87238409e8c250f7c3a42c6924bc427e9471a1f1.webp",
  colaZero: "1697b140ce241b4ec3c003b86fc62e4212780eff2c2659b3ee71117aa85564a6.webp",
  beer: "4b2c42eed14559d95309ef3b2e63ad31a625ee1d9db7212326c6b2258eb14a5c.webp",
};
const courseKey = (name: string) => `@kitchen_courses:${stable([name])}`;

const COFFEE_COURSE = STARTER_COURSE_NAMES.Coffee.es;
const DRINKS_COURSE = STARTER_COURSE_NAMES.Drinks.es;

const MADRID_COURSE_DISHES = [
  [
    STARTER_COURSE_NAMES["Sharing plates"].es,
    [
      "patatas-bravas",
      "croquetas",
      "gambas-al-ajillo",
      "tortilla",
      "pan-con-tomate",
      "pulpo-a-la-gallega",
      "pimientos-de-padron",
      "calamares",
      "tabla-de-quesos",
    ],
  ],
  [STARTER_COURSE_NAMES.Starters.es, ["gazpacho", "ensalada-mixta", "lentejas"]],
  [
    STARTER_COURSE_NAMES.Mains.es,
    ["paella", "solomillo", "bacalao", "merluza", "pollo-asado", "merluza-rebozada"],
  ],
  [
    STARTER_COURSE_NAMES.Desserts.es,
    ["crema-catalana", "tarta-de-santiago", "flan", "arroz-con-leche"],
  ],
  [COFFEE_COURSE, ["cafe-solo"]],
  [
    DRINKS_COURSE,
    ["negroni", "vino-tinto", "cana-cerveza", "refresco-cola", "agua-mineral", "zumo-naranja"],
  ],
] as const;

interface SharedDrinkNames {
  department: string;
  menus: { drinks: string; casa: string; lunch: string; deli: string };
  categories: { soft: string; wineAndBeer: string };
  deliSection: string;
  zone: string;
  station: string;
  colaZero: { name: string; kitchenName: string };
  beer: { name: string; kitchenName: string };
}
// The restaurant's cola, and its new Coca-Cola Zero and bottled beer, are listed in the deli and
// take away at 21%; the deli sells to take away and makes its drinks itself.
const sharedDrinks = (names: SharedDrinkNames): MadridSharedOffers => {
  const menu = (name: string) => `@catalogues:${stable([name])}`;
  const product = (image: string) => `@products:${stable([image])}`;
  const category = (name: string) => `@categories:${stable([name])}`;
  const section = (menuName: string, role: string, name: string) =>
    `@sections:${stable([menu(menuName), role, name])}`;
  const menus = names.menus;
  const restaurantMenus = [menus.drinks, menus.casa, menus.lunch];
  const added = [DRINK_IMAGES.colaZero, DRINK_IMAGES.beer];
  const deliSection = section(menus.deli, "section", names.deliSection);
  return {
    changed: [
      {
        table: "departments",
        row: `@departments:${stable([names.department])}`,
        column: "dining",
        from: "eat_in",
        to: "takeaway",
      },
    ],
    products: [
      {
        image: DRINK_IMAGES.colaZero,
        ...names.colaZero,
        customerName: { en: "Coca-Cola Zero can (33 cl)", es: "Coca-Cola Zero en lata (33 cl)" },
        category: names.categories.soft,
        courseId: courseKey(DRINKS_COURSE),
        unitPrice: 180,
        pricingUnit: "each",
      },
      {
        image: DRINK_IMAGES.beer,
        ...names.beer,
        customerName: { en: "Bottle of lager (33 cl)", es: "Botellín de cerveza (33 cl)" },
        category: names.categories.wineAndBeer,
        courseId: courseKey(DRINKS_COURSE),
        unitPrice: 160,
        pricingUnit: "each",
      },
    ],
    added: {
      products: added.map((image) => [product(image)]),
      media_images: added.map((image) => [image]),
      media_blobs: added.map((image) => [image.split(".")[0]]),
      menu_items: [
        ...restaurantMenus.flatMap((name) => added.map((image) => [menu(name), product(image)])),
        ...[DRINK_IMAGES.cola, ...added].map((image) => [menu(menus.deli), product(image)]),
      ],
      menu_version_images: [
        ...restaurantMenus.flatMap((name) =>
          added.map((image) => [`@menu_versions:${stable([menu(name), 1])}`, image]),
        ),
        ...[DRINK_IMAGES.cola, ...added].map((image) => [
          `@menu_versions:${stable([menu(menus.deli), 1])}`,
          image,
        ]),
      ],
      sections: [[deliSection]],
      section_members: [
        [
          section(menus.drinks, "section", names.categories.soft),
          product(DRINK_IMAGES.colaZero),
          null,
        ],
        [
          section(menus.drinks, "section", names.categories.wineAndBeer),
          product(DRINK_IMAGES.beer),
          null,
        ],
        [section(menus.deli, "menu_root", menus.deli), null, deliSection],
        ...[DRINK_IMAGES.cola, ...added].map((image) => [deliSection, product(image), null]),
      ],
      routing_cells: [names.categories.soft, names.categories.wineAndBeer].map((name) => [
        category(name),
        null,
        `@floor_zones:${stable([names.zone])}`,
        `@kitchen_stations:${stable([names.station])}`,
      ]),
    },
    changedOffers: [],
  };
};
const DELI_MENU = { en: "Deli takeaway", es: "Charcutería para llevar" };
const SHARED_DRINKS: Record<"en" | "es", MadridSharedOffers> = {
  en: sharedDrinks({
    department: "Deli",
    menus: { drinks: "Drinks", casa: "Casa Delgado", lunch: "Lunch menus", deli: DELI_MENU.en },
    categories: { soft: "Soft drinks", wineAndBeer: "Wine and beer" },
    deliSection: "Drinks",
    zone: "Deli counter",
    station: "Deli prep",
    colaZero: { name: "Coca-Cola Zero", kitchenName: "COCA-COLA ZERO · BAR" },
    beer: { name: "Bottled beer", kitchenName: "BOTTLED BEER · BAR" },
  }),
  es: sharedDrinks({
    department: "Charcutería",
    menus: {
      drinks: "Bebidas",
      casa: "Casa Delgado",
      lunch: "Menús de mediodía",
      deli: DELI_MENU.es,
    },
    categories: { soft: "Refrescos", wineAndBeer: "Vino y cerveza" },
    deliSection: "Bebidas",
    zone: "Mostrador de charcutería",
    station: "Preparación de charcutería",
    colaZero: { name: "Coca-Cola Zero", kitchenName: "COCA-COLA ZERO · BARRA" },
    beer: { name: "Botellín", kitchenName: "BOTELLÍN · BARRA" },
  }),
};
function lunchSetMenuChanges(locale: "en" | "es", photos: Record<string, string>) {
  const [holderName, drinksName, startersName, mainsName, dailyName, specialName] =
    locale === "en"
      ? (["Lunch menus", "Drinks", "Starters", "Mains", "Menu of the day", "Special menu"] as const)
      : ([
          "Menús de mediodía",
          "Bebidas",
          "Primeros",
          "Segundos",
          "Menú del día",
          "Menú especial",
        ] as const);
  const menu = (name: string) => `@catalogues:${stable([name])}`;
  const section = (name: string, role: string, label: string) =>
    `@sections:${stable([menu(name), role, label])}`;
  const root = (name: string) => section(name, "menu_root", name);
  const member = (sectionId: string, position: number) =>
    `@section_members:${stable([sectionId, position])}`;
  const menuItem = (menuId: string, productId: string) =>
    `@menu_items:${stable([menuId, productId])}`;
  const lineId = (menuId: string, index: number) => `@set_menu_lines:${stable([menuId, index])}`;
  const product = (image: string) => madridProduct(photos[image + ".png"]!);
  const holder = menu(holderName);
  const holderVersion = `@menu_versions:${stable([holder, 1])}`;
  const holderRoot = root(holderName);
  const starters = section(holderName, "section", startersName);
  const mains = section(holderName, "section", mainsName);
  const drinks = root(drinksName);
  const negroni = madridProduct(NEGRONI_PHOTO);
  const daily = menu(dailyName);
  const special = menu(specialName);
  const lunchDishes = ["ensalada-mixta", "gazpacho", "lentejas", "pollo-asado", "merluza-rebozada"];
  const dailyDishes = [
    ...lunchDishes,
    "flan",
    "arroz-con-leche",
    "vino-tinto",
    "agua-mineral",
    "cana-cerveza",
    "refresco-cola",
    "solomillo",
    "cafe-solo",
  ];
  const specialDishes = [
    ...dailyDishes,
    "bacalao",
    "merluza",
    "crema-catalana",
    "tarta-de-santiago",
    "patatas-bravas",
  ];
  const menus = [
    { id: daily, name: dailyName, dishes: dailyDishes, mainsAcceptsStarters: false },
    { id: special, name: specialName, dishes: specialDishes, mainsAcceptsStarters: true },
  ];
  const changed = (
    [
      [0, "child_section_id", starters, drinks],
      [1, "child_section_id", mains, null],
      [1, "product_id", null, negroni],
      [2, "child_section_id", drinks, root(dailyName)],
      [3, "child_section_id", null, root(specialName)],
      [3, "product_id", negroni, null],
    ] as const
  ).map(([position, column, from, to]) => ({
    table: "section_members",
    row: member(holderRoot, position),
    column,
    from,
    to,
  }));
  const courses = menus.flatMap(({ id, mainsAcceptsStarters }) =>
    [
      [STARTER_COURSE_NAMES.Starters.es],
      [
        STARTER_COURSE_NAMES.Mains.es,
        ...(mainsAcceptsStarters
          ? [STARTER_COURSE_NAMES.Starters.es, STARTER_COURSE_NAMES["Sharing plates"].es]
          : []),
      ],
      [STARTER_COURSE_NAMES.Desserts.es, COFFEE_COURSE],
      [DRINKS_COURSE],
    ].flatMap((names, index) => names.map((name) => [lineId(id, index), courseKey(name)])),
  );
  const coffee = product("cafe-solo");
  return {
    changed,
    removed: {
      sections: [starters, mains],
      section_members: [
        ...[0, 1, 2].map((position) => member(starters, position)),
        ...[0, 1].map((position) => member(mains, position)),
      ],
      menu_items: lunchDishes.map((image) => menuItem(holder, product(image))),
    },
    setMenus: { [holderVersion]: [daily, special] },
    added: {
      catalogues: menus.map(({ id }) => [id]),
      menu_details: menus.map(({ id }) => [id]),
      sections: menus.flatMap(({ name }) => [[root(name)], [section(name, "home_layout", "Home")]]),
      section_members: menus.flatMap(({ name, dishes }) =>
        dishes.map((image) => [root(name), product(image), null]),
      ),
      menu_items: menus.flatMap(({ id, dishes }) => dishes.map((image) => [id, product(image)])),
      menu_version_images: [
        "merluza",
        "solomillo",
        "flan",
        "arroz-con-leche",
        "tarta-de-santiago",
        "crema-catalana",
        "bacalao",
        "patatas-bravas",
      ].map((image) => [holderVersion, photos[image + ".png"] + ".webp"]),
      set_menu_lines: menus.flatMap(({ id }) => [0, 1, 2, 3].map((index) => [lineId(id, index)])),
      set_menu_line_courses: courses,
      set_menu_variant_exclusions: [
        [menuItem(daily, coffee), coffee, `@products:${stable([coffee, 1])}`],
      ],
    },
  };
}

const SECTION_PHOTOS = [
  // The shared Drinks menu uploads the photo reused by the deli's Drinks section.
  ["Drinks", "Bebidas", "Drinks", "Bebidas", "drinks", "menu_root"],
  ["Drinks", "Bebidas", "Cocktails", "Cócteles", "cocktails"],
  ["Drinks", "Bebidas", "Wine and beer", "Vino y cerveza", "wine-and-beer"],
  ["Drinks", "Bebidas", "Soft drinks", "Refrescos", "soft-drinks"],
  ["Drinks", "Bebidas", "Coffee", "Café", "coffee"],
  ["Casa Delgado", "Casa Delgado", "Tapas", "Tapas", "tapas"],
  ["Casa Delgado", "Casa Delgado", "Sharing plates", "Raciones", "sharing-plates"],
  ["Casa Delgado", "Casa Delgado", "Mains", "Platos principales", "mains"],
  ["Casa Delgado", "Casa Delgado", "Desserts", "Postres", "desserts"],
  ["Deli takeaway", "Charcutería para llevar", "Charcuterie", "Charcutería", "charcuterie"],
  ["Deli takeaway", "Charcutería para llevar", "Cheeses", "Quesos", "cheeses"],
  ["Deli takeaway", "Charcutería para llevar", "Conserves", "Conservas", "conserves"],
  ["Deli takeaway", "Charcutería para llevar", "Drinks", "Bebidas", "drinks"],
] as const;
const periodChange = (
  department: string,
  replaced: string,
  [bar, lunch, dinner]: [string, string, string],
  menus: { drinks: string; casa: string; lunch: string },
): MadridPeriodChange => ({
  department: `@departments:${JSON.stringify([department])}`,
  replaced,
  periods: [
    { name: bar, colour: "blue", menu: menus.drinks, staffMenus: [] },
    { name: lunch, colour: "green", menu: menus.casa, staffMenus: [menus.lunch] },
    { name: dinner, colour: "purple", menu: menus.casa, staffMenus: [] },
  ],
  week: [
    { period: bar, startsAt: "09:00:00", endsAt: "13:00:00" },
    { period: lunch, startsAt: "13:00:00", endsAt: "16:00:00" },
    { period: bar, startsAt: "16:00:00", endsAt: "20:00:00" },
    { period: dinner, startsAt: "20:00:00", endsAt: "23:00:00" },
    { period: bar, startsAt: "23:00:00", endsAt: "00:00:00" },
  ],
  occurrence: { period: bar, startsAt: "09:00" },
});
const menu = (name: string) => `@catalogues:${JSON.stringify([name])}`;
const PERIOD_CHANGES: Record<"en" | "es", MadridPeriodChange> = {
  en: periodChange("Restaurant and bar", "Open", ["Bar", "Lunch", "Dinner"], {
    drinks: menu("Drinks"),
    casa: menu("Casa Delgado"),
    lunch: menu("Lunch menus"),
  }),
  es: periodChange("Restaurante y bar", "Abierto", ["Bar", "Comida", "Cena"], {
    drinks: menu("Bebidas"),
    casa: menu("Casa Delgado"),
    lunch: menu("Menús de mediodía"),
  }),
};

const DROPPED_COLUMNS: MadridColumnDrops = {
  content_suggestion_jobs: ["opened_at"],
  account_actions: ["token_hash"],
  invoice_series: ["next_number"],
  webauthn_credentials: ["name"],
  card_readers: ["active"],
  taxpayer: ["privacy_notice_url", "privacy_email"],
  payment_refunds: ["provider", "payment_ref"],
  node_membership: ["term"],
  persons: ["role"],
  device_profile_admission_roles: ["role"],
  nodes: ["location_id"],
  adjustment_reasons: ["apply_roles", "approver_roles"],
  adjustments: ["comped_extras", "refund_handoff", "refund_value"],
  devices: ["location_id", "created_at"],
  working_orders: ["location_id"],
  refunds: ["location_id"],
  join_requests: ["location_id"],
  dining_tables: ["location_id"],
  floor_plan_sets: ["location_id"],
  floor_zones: ["location_id"],
  kitchen_stations: ["location_id"],
  kitchen_courses: ["location_id"],
  print_agents: ["location_id"],
  printers: ["location_id", "ticket_scope", "pickup_roles"],
  print_jobs: ["location_id", "receipt_handover"],
  department_sale_policies: ["receipt_print_mode"],
  zone_sale_policies: ["receipt_print_mode"],
  departments: ["location_id"],
  sales: ["operation_date"],
  zone_service_policies: ["location_id"],
  routing_cells: ["location_id"],
  seasons: ["location_id"],
  special_days: ["location_id"],
  special_day_dates: ["location_id"],
  bookings: ["location_id"],
  attendance_days: ["location_id", "deferred_shift_ids"],
  attendance_questions: ["location_id", "business_day", "start_at", "end_at"],
  attendance_answers: ["location_id"],
  roster_versions: ["location_id"],
  shift_templates: ["location_id"],
  shifts: ["location_id"],
  staff_roles: ["location_id"],
};

/** Tables added after the capture; the seed writes no row to them. */
const SET_MENU_TABLES = [
  "set_menu_lines",
  "set_menu_line_courses",
  "set_menu_variant_exclusions",
] as const;

const ADDED_TABLES = [
  "guest_table_orders",
  "bill_departures",
  "collection_schedule",
  "bill_ordered_periods",
  "verifactu_history",
  "sign_in_challenges",
  "staff_activity",
  "returned_invoice_records",
  "outgoing_mail",
  "adjustment_lines",
  "bill_discounts",
  "device_invoice_save_operations",
  "document_delivery_requests",
  "document_delivery_sequences",
  "document_page_reprints",
  "drawer_entries",
  "waiter_floats",
  "verifactu_series_conflicts",
  "handover_activations",
  "handover_payment_differences",
  "handover_return_batches",
  "invoice_correction_refunds",
  "invoice_corrections",
  "order_events",
  "master_keys",
  "sale_line_dishes",
  "deferred_closures",
  "declaraciones_responsables",
  "bill_set_menu_copies",
  "bill_advances",
  "sale_reissues",
  "takeaway_vat_corrections",
  "copied_bill_answers",
  "returned_sale_bills",
  "returned_refund_matches",
  "bill_reopenings",
  "reopening_take_offs",
  "booking_advances",
  "booking_tables",
  "password_reset_attempts",
  "advance_outcomes",
  "advance_places",
  "bill_kept_tips",
  "day_reports",
  "returned_rows",
];
const REMOVED_TABLES_WITH_ROWS = ["location_catalogues", "locations", "service_steps"];
const REMOVED_TABLES = [
  "availability",
  "adjustment_refunds",
  "service_step_completions",
  "fiscal_certificate_reminders",
  "fiscal_allocations",
  "fiscal_reservations",
  "acks",
  "filing_cases",
  "filing_case_events",
  "clock_checks",
  "clock_confirmations",
  "clock_stop_restarts",
  "sale_receipt_guests",
  "sale_receipt_headers",
  "order_group_events",
  "order_draft_events",
  "working_line_contexts",
  "printer_holders",
  "page_printers",
  "order_service_contexts",
  "bill_edit_states",
  "working_order_counters",
  "shift_assignments",
  "webauthn_challenges",
  "google_oidc_states",
  "totp_enrollments",
  "workforce_chains",
  "attendance_source_state",
  "attendance_operation_facts",
  "device_kitchen_screens",
  "device_kitchen_screen_stations",
  "device_kitchen_screen_zones",
  "device_kitchen_screen_removals",
  "device_profile_kitchen_screens",
  "device_profile_kitchen_screen_stations",
  "device_profile_kitchen_screen_zones",
  "device_zone_selections",
  "device_zone_selection_zones",
  "device_profile_admission_persons",
  "floor_plan_table_parts",
  "floor_plan_table_sizes",
  "floor_reset_table_parts",
  "order_draft_recalled_lines",
  "payment_policy",
  "tenant_receipts",
  "ingredients",
  "recipe_lines",
  "attendance_mail",
  "membership_clearances",
  "membership_removals",
  "adjustment_settings",
  "mirror_config",
  "node_roles",
  "pass_item_marks",
  "content_languages",
  "holiday_geographies",
  "bill_payment_lines",
  "sale_substitutions",
];
// The baseline rebuild moves these columns before the named anchor, retaining their metadata.
const REBUILT_COLUMN_ORDER: Record<string, readonly (readonly string[])[]> = {
  adjustments: [
    ["created_at", "charge_kept", "preparation_started", "refund_handoff", "refund_value"],
  ],
  bookings: [["tab_id", "table_label"]],
  bill_payments: [["state", "remaining_after"]],
  card_readers: [["created_at", "prints_own_slip_automatically"]],
  departments: [
    ["created_at", "needs_clearing", "late_send_needs_manager", "release_reminder_minutes"],
  ],
  devices: [
    ["label", "invoice_printer_id", "invoice_page_printer_id"],
    ["last_seen_at", "deleted_at"],
  ],
  dining_tables: [["zone_id", "short_name", "short_name_key"]],
  verifactu_submissions: [["csv", "technical_incidence"]],
  floor_plan_tables: [["seats", "short_name"]],
  floor_reset_tables: [["seats", "short_name"]],
  invoice_deliveries: [["person_id", "made_by_retry", "printer_chosen"]],
  kitchen_courses: [["created_at", "held_until_fired"]],
  kitchen_stations: [
    ["is_default", "ready_warning_after_minutes"],
    [
      "created_at",
      "shows_rest_of_order",
      "print_moved_slips",
      "colour",
      "ticket_grouping",
      "print_held_work",
      "bump_mode",
      "changes_after_sending",
      "waits_for_pass",
    ],
  ],
  order_draft_lines: [
    ["no_merge", "make_at_station_id", "slot", "join_group_id", "after_group_id"],
  ],
  order_drafts: [["owner_id", "bill_id"]],
  order_groups: [
    ["state", "display_number", "number_party_id"],
    ["created_at", "request_kind"],
  ],
  payment_refunds: [["created_at", "provider_refund_ref"]],
  payments: [
    ["state", "requested_amount"],
    ["card_scheme", "external_provider", "external_machine"],
  ],
  persons: [
    ["first_names", "display_name_folded"],
    ["pending_email", "email_folded"],
    ["email_verified_at", "pending_email_folded"],
  ],
  print_agents: [["node_id", "setup_url", "setup_port"]],
  print_jobs: [["status", "receipt_copy"]],
  printers: [["active", "portable"]],
  products: [
    ["customer_name", "name_key"],
    ["allergens", "color"],
  ],
  verifactu_records: [
    ["source", "corrects_registro_id"],
    ["tipo_rectificativa", "subsanacion", "rechazo_previo", "sin_registro_previo"],
  ],
  sale_lines: [["classification", "list_gross", "list_unit_price_gross"]],
  sales: [
    [
      "authorized_by",
      "counterparty_identifier_type",
      "counterparty_identifier_country_code",
      "counterparty_address",
      "taxpayer_domicile",
    ],
  ],
  taxpayer: [["created_at", "taxpayer_domicile", "privacy_notice_url", "privacy_email"]],
  ticket_items: [
    ["note", "requested_at", "pass_controlled", "station_chosen_at", "station_retained_at_release"],
  ],
  units: [["name", "staff_name", "staff_abbreviation"]],
  webauthn_credentials: [["created_at", "aaguid"]],
  working_orders: [
    ["collected_at", "delivery_table_label"],
    [
      "payment_attempt_at",
      "invoice_type",
      "recipient_tax_id",
      "recipient_legal_name",
      "recipient_address",
      "recipient_country_code",
      "recipient_identifier_type",
      "recipient_identifier_country_code",
      "invoice_delivery",
      "receipt_locale",
    ],
  ],
};
// Each entry lists the captured foreign-key groups in their rebuilt id order.
const REBUILT_FOREIGN_KEY_ORDER: Record<string, readonly number[]> = {
  devices: [5, 6, 0, 1, 2, 3, 4],
  floor_today_zones: [1, 0],
  order_draft_lines: [2, 3, 4, 0, 1],
  order_drafts: [1, 0],
  print_jobs: [3, 4, 0, 1, 2],
  tenders: [1, 0],
};
const byName = <T>(tables: Record<string, T>) =>
  Object.fromEntries(Object.entries(tables).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
afterEach(() => vi.useRealTimers());
const namedDemoColours = new Map<string, string>([
  ["#f2b6c6", "pink"],
  ["#f5da83", "yellow"],
  ["#b5d6a7", "green"],
  ["#ffa987", "orange"],
  ["#b9c5ef", "indigo"],
  ["#d9b6e6", "purple"],
  ["#f1bcb3", "red"],
  ["#9fd5cb", "teal"],
  ["#dfc395", "amber"],
  ["#add7ef", "sky"],
  ["#d2c0ad", "brown"],
  ["#c7df92", "lime"],
  ["#c6cbed", "blue"],
  ["#abcced", "cyan"],
]);
function namedDemoColour(value: unknown): unknown {
  return typeof value === "string" ? (namedDemoColours.get(value) ?? value) : value;
}
const historicalDemoColours = new Map([...namedDemoColours].map(([hex, name]) => [name, hex]));

for (const locale of ["en", "es"] as const) {
  it(`preserves every Madrid seed row (${locale})`, async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-10-08T10:00:00.000Z") });
    const before = await readMadridSemantics(suite.db);
    const venue = await createDemoVenueProvisioner(() => suite.db, {
      nifBase: 95_000_000,
      invoiceLocale: "es-ES",
      nifFormat: "calculated",
      adminPin: "5555",
    })();
    const provisioned = await readMadridSemantics(suite.db);
    await seedDemoRestaurant(suite.db, {
      venue,
      locale,
      salesDays: 0,
      departmentTradingNames: getCountryPack("ES")!.demo!.departmentTradingNames,
      dataSet: CASA_DELGADO_ES,
    });
    await withTransaction(suite.db, async (tx) => {
      const admitted = new Set<string>();
      for (const profile of await tx.select().from(deviceProfiles))
        for (const person of await listStaffAdmittedTo(tx, profile.id))
          admitted.add(person.personId);
      expect(admitted.size).toBe(4);
      // The demo cooks hold only the Kitchen job, and nobody signs in on a kitchen profile.
      expect(
        (await tx.select().from(persons))
          .filter((person) => !admitted.has(person.id))
          .map((person) => person.displayName)
          .sort(),
      ).toEqual(["Diego Molina", "Sofía Navarro"]);
    });
    const seeded = await readMadridSemantics(suite.db);
    expect(seeded.tables.dashboard_sessions!.rows).toEqual(
      provisioned.tables.dashboard_sessions!.rows,
    );
    expect(seeded.tables.products!.rows.length).toBeGreaterThan(45);
    // The recorded baseline predates Preview price origins.
    for (const snapshot of [before, provisioned, seeded])
      for (const row of snapshot.tables.menu_versions?.rows ?? []) {
        const document = JSON.parse(String(row.document)) as Record<string, unknown>;
        delete document.priceOrigins;
        row.document = JSON.stringify(document);
      }
    const canonical = {
      before: await canonicalMadridSemantics(before),
      provisioned: await canonicalMadridSemantics(provisioned),
      seeded: await canonicalMadridSemantics(seeded),
    };
    const workRows = {
      absences: 1,
      attendance_days: 67,
      before_waitron: 4,
      contract_revisions: 4,
      employment_terms: 4,
      employments: 4,
      person_limits: 2,
      roster_versions: 12,
      rule_profile_versions: 2,
      rule_profiles: 2,
      shifts: 272,
      staffing_blocks: 1,
      staffing_days: 1,
      time_entries: 900,
      tip_assignments: 236,
    };
    // Entry hashes include generated ids. Verify them before comparing the rows by name.
    expect(verifyChain(await readChain(suite.db, { nodeId: venue.nodeId }))).toEqual({ ok: true });
    const queue = await withTransaction(suite.db, (tx) => readAttendanceManagerQueue(tx));
    expect(queue.finishedDays).toHaveLength(0);
    const work = Object.fromEntries(
      Object.keys(workRows).map((name) => [name, canonical.seeded.tables[name]!.rows]),
    );
    const normalizedWork = structuredClone(work);
    for (const absence of Object.values(normalizedWork.absences!)) {
      expect(absence.changes).toEqual([]);
      delete absence.changes;
    }
    const javier = Object.values(normalizedWork.employment_terms!).find(
      (term) => term.pay_amount === 1100,
    )!;
    expect(javier.differences).toEqual({ allowanceEnabled: false });
    javier.differences = {};
    for (const row of Object.values(normalizedWork.rule_profile_versions!)) {
      const { allowanceEnabled, maxPaidYearMinutes, maxAdditionalYearBasisPoints, ...original } =
        row.figures as Record<string, unknown>;
      expect([allowanceEnabled, maxPaidYearMinutes, maxAdditionalYearBasisPoints]).toEqual([
        null,
        4800,
        3000,
      ]);
      const profile = normalizedWork.rule_profiles![String(row.profile_id)]!;
      if (profile.name === CASA_DELGADO_ES.work!.profiles[0]!.name[locale]) {
        expect(original.maxWeekMinutes).toBeNull();
        original.maxWeekMinutes = 2400;
      }
      row.figures = original;
    }
    for (const entry of Object.values(normalizedWork.time_entries!)) {
      if (entry.entry_kind === "day_approval") entry.approval_digest = "verified";
      delete entry.entry_hash;
      delete entry.prev_entry_hash;
    }
    expect(createHash("sha256").update(stable(normalizedWork)).digest("hex")).toBe(
      {
        en: "b7033991a1960bf915cf12c26c3a54feadd5cbbd65c84d969db64e19cd7380bf",
        es: "74e9301d9f00c79b623b714772042b551b63764bbaf066f8e77dbbb81dc02ba0",
      }[locale],
    );
    const photoSizes = new Map<string, { width: number; height: number }>();
    const storedPhotoFilename = async (basename: string) => {
      const source = demoMediaPath(CASA_DELGADO_ES.mediaDataSet, basename, undefined);
      const bytes = await readFile(source);
      const { filename } = await prepareImage(bytes, {
        maxUploadBytes: DEFAULT_MAX_UPLOAD_BYTES,
      });
      const { autoOrient } = await sharp(bytes).metadata();
      photoSizes.set(filename, autoOrient);
      return filename;
    };
    const sectionPhotos = new Map(
      await Promise.all(
        SECTION_PHOTOS.map(async ([enMenu, esMenu, enName, esName, photo, role = "section"]) => {
          const menu = `@menus:${stable([locale === "en" ? enMenu : esMenu])}`;
          const section = `@sections:${stable([menu, role, locale === "en" ? enName : esName])}`;
          return [section, await storedPhotoFilename(`section-${photo}.png`)] as const;
        }),
      ),
    );
    const root = DEMO_BASELINE_FIXTURE_ROOTS[CASA_DELGADO_ES.id];
    expect(root).toBeInstanceOf(URL);
    const previousPhotoHashes = JSON.parse(
      await readFile(new URL("madrid-before-photo-refresh.json", root), "utf8"),
    ) as Record<string, string>;
    const photoAliases = new Map(
      await Promise.all(
        Object.entries(previousPhotoHashes).map(async ([basename, previousHash]) => {
          const filename = await storedPhotoFilename(basename);
          return [filename.split(".")[0]!, previousHash] as const;
        }),
      ),
    );
    await storedPhotoFilename("negroni.png");
    for (const phase of ["before", "provisioned", "seeded"] as const) {
      for (const { filename, width, height } of Object.values(
        canonical[phase].tables.media_images!.rows,
      )) {
        expect({ width, height }, `${phase}/${String(filename)}`).toEqual(
          photoSizes.get(String(filename)),
        );
      }
      canonical[phase] = madridWithDroppedColumns(canonical[phase], {
        media_images: ["width", "height"],
      });
    }
    removeMadridSectionPhotos(canonical.seeded, sectionPhotos);
    expect(photoAliases.size).toBe(Object.keys(previousPhotoHashes).length);
    // The frozen capture's row identities use the old photos' hashes.
    recomputeMadridHashes(canonical.seeded, {
      alias: (value) =>
        value.replace(/\b[a-f0-9]{64}\b/g, (hash) => photoAliases.get(hash) ?? hash),
    });
    const menuCustomerDefaults = {
      online_enabled: 0,
      online_address: null,
      online_photos: "large",
      customer_menu_style_id: null,
      customer_print_preferences: {
        paper: "a4",
        orientation: "portrait",
        photos: "none",
        allergens: "icons",
        pageColor: "style",
        layout: "one-column",
        sections: [],
      },
    };
    const setMenuCustomerDefaults = {
      ...menuCustomerDefaults,
      customer_print_preferences: {
        ...menuCustomerDefaults.customer_print_preferences,
        layout: "card",
      },
    };
    const historicalSeeded = madridWithRenamedTables(canonical.seeded, { menus: "catalogues" });
    for (const name of Object.keys(workRows)) historicalSeeded.tables[name]!.rows = {};
    delete historicalSeeded.tables.customer_menu_styles;
    delete historicalSeeded.tables.media_fonts;
    delete historicalSeeded.tables.tip_assignments;
    delete historicalSeeded.tables.rule_profiles;
    delete historicalSeeded.tables.rule_profile_versions;
    delete historicalSeeded.tables.employment_terms;
    delete historicalSeeded.tables.contract_revisions;
    delete historicalSeeded.tables.before_waitron;
    delete historicalSeeded.tables.payroll_additions;
    delete historicalSeeded.tables.time_off_choices;
    delete historicalSeeded.tables.balance_corrections;
    delete historicalSeeded.tables.payroll_months;
    delete historicalSeeded.tables.person_limits;
    delete historicalSeeded.tables.tip_openings;
    delete historicalSeeded.tables.tip_members;
    delete historicalSeeded.tables.tip_rules;
    delete historicalSeeded.tables.table_types;
    for (const row of Object.values(historicalSeeded.tables.floor_plan_tables!.rows))
      delete row.type_id;
    const historicalMenus = historicalSeeded.tables.catalogues!;
    historicalMenus.foreignKeys = historicalMenus.foreignKeys.filter(
      (key) => key.from !== "customer_menu_style_id",
    );
    for (const row of Object.values(historicalMenus.rows)) {
      const defaults = row.kind === "set_menu" ? setMenuCustomerDefaults : menuCustomerDefaults;
      for (const [name, value] of Object.entries(defaults)) {
        expect(row[name], `${String(row.id)}/${name}`).toEqual(value);
        delete row[name];
      }
    }
    historicalMenus.columns = historicalMenus.columns.filter(
      (column) => !Object.hasOwn(menuCustomerDefaults, column.name),
    );
    for (const row of Object.values(historicalSeeded.tables.sections!.rows))
      if (row.role === "menu_root")
        row.internal_name =
          historicalSeeded.tables.catalogues!.rows[String(row.owner_menu_id)]!.name;
    for (const row of Object.values(historicalSeeded.tables.section_members!.rows)) {
      row.folder_overrides = {
        ...(row.folder_names === null ? {} : { names: row.folder_names }),
        ...(row.folder_image_fixed === 1 ? { image: row.folder_image } : {}),
        ...(row.folder_color_fixed === 1 ? { color: row.folder_color } : {}),
      };
      for (const column of [
        "folder_names",
        "folder_image",
        "folder_image_fixed",
        "folder_color",
        "folder_color_fixed",
      ])
        delete row[column];
    }
    const fixtureName = `madrid-before-move.${locale}.json`;
    const text = await readFile(new URL(fixtureName, root), "utf8");
    const expected = JSON.parse(text) as Record<
      "before" | "provisioned" | "seeded",
      CanonicalMadridSemantics
    >;
    for (const [email, displayNameFolded, firstNames, lastNames] of [
      ["diego@demo.waitron.local", "diego molina", "Diego", "Molina"],
      ["javier@demo.waitron.local", "javier torres", "Javier", "Torres"],
      ["lucia@demo.waitron.local", "luc\u00eda fern\u00e1ndez", "Luc\u00eda", "Fern\u00e1ndez"],
      ["manager@demo.waitron.local", "marta ruiz", "Marta", "Ruiz"],
      ["sofia@demo.waitron.local", "sof\u00eda navarro", "Sof\u00eda", "Navarro"],
    ] as const) {
      const row = expected.seeded.tables.persons!.rows[`@persons:${stable([email])}`]!;
      expect([row.display_name_folded, row.email_folded]).toEqual([null, null]);
      expect([row.first_names, row.last_names]).toEqual([null, null]);
      row.first_names = firstNames;
      row.last_names = lastNames;
      row.display_name_folded = displayNameFolded;
      row.email_folded = email;
    }
    expect(historicalSeeded.tables.payments!.rows).toEqual({});
    historicalSeeded.tables.payments = structuredClone(expected.seeded.tables.payments!);
    for (const name of ["payment_resolutions", "payment_holds", "payment_hold_outcomes"]) {
      expect(expected.seeded.tables[name]!.rows).toEqual({});
      historicalSeeded.tables[name] = structuredClone(expected.seeded.tables[name]!);
    }
    historicalSeeded.tables.product_takeaway_vat_rates!.rows = {};
    const publicationTemplate = expected.seeded.tables.menu_publications!;
    const rows = Object.values(historicalSeeded.tables.menu_releases!.rows).map((row) => ({
      menu_id: row.menu_id,
      version_id: row.version_id,
      published_at: row.activates_at,
    }));
    historicalSeeded.tables.menu_publications = {
      ...publicationTemplate,
      rows: Object.fromEntries(rows.map((row) => [stable(row), row])),
    };
    historicalSeeded.tables.menu_scheduled_publications = structuredClone(
      expected.seeded.tables.menu_scheduled_publications!,
    );
    delete historicalSeeded.tables.menu_releases;
    const historicalVersions = historicalSeeded.tables.menu_versions!;
    historicalVersions.columns = expected.seeded.tables.menu_versions!.columns;
    for (const row of Object.values(historicalVersions.rows)) {
      row.published_at = row.created_at;
      expect(row.created_by).toBe('@persons:["owner@example.test"]');
      row.published_by = "demo-seed";
      delete row.created_at;
      delete row.created_by;
    }
    for (const [side, parent, key, fields] of [
      ["category_details", "categories", "category_id", ["parent_id", "color"]],
      ["menu_details", "catalogues", "menu_id", ["home_order"]],
    ] as const) {
      const target = historicalSeeded.tables[parent]!;
      const rows: Record<string, Record<string, unknown>> = {};
      for (const row of Object.values(target.rows)) {
        const detail: Record<string, unknown> = { [key]: row.id };
        for (const field of fields) {
          const value = row[field];
          detail[field] =
            field === "color" && typeof value === "string"
              ? (historicalDemoColours.get(value) ?? value)
              : value;
          delete row[field];
        }
        if (side === "menu_details") {
          expect(detail.home_order).toBe("home_first");
          delete detail.home_order;
          Object.assign(detail, {
            handheld_columns: 3,
            handheld_order: "home_first",
            handheld_tiles: "colours",
            till_columns: 6,
            till_order: "home_first",
            till_tiles: "colours",
          });
          const owned = Object.values(historicalSeeded.tables.sections!.rows).filter(
            (section) => section.owner_menu_id === row.id,
          );
          detail.root_section_id = owned.find((section) => section.role === "menu_root")!.id;
          detail.default_home_layout_id = owned.find(
            (section) => section.role === "home_layout",
          )!.id;
          row.version = 1;
        }
        rows[stable(detail)] = detail;
      }
      historicalSeeded.tables[side] = {
        ...structuredClone(expected.seeded.tables[side]!),
        rows: Object.fromEntries(Object.entries(rows).sort(([a], [b]) => a.localeCompare(b))),
      };
      target.columns = target.columns.filter((column) => !fields.includes(column.name as never));
      if (parent === "catalogues")
        target.columns.splice(
          target.columns.findIndex((column) => column.name === "created_at"),
          0,
          { name: "version", type: "INTEGER", notnull: 1, dflt_value: "1", pk: 0 },
        );
      else target.foreignKeys = expected.seeded.tables.categories!.foreignKeys;
    }
    // The checked added-row adapter consumes the frozen schema before the unit fold below.
    historicalSeeded.tables.product_units = {
      ...structuredClone(expected.seeded.tables.product_units!),
      rows: {},
    };
    const historicalProducts = historicalSeeded.tables.products!;
    historicalProducts.columns = historicalProducts.columns.map((column) =>
      column.name === "unit_id" ? { ...column, name: "pricing_unit" } : column,
    );
    historicalProducts.foreignKeys = expected.seeded.tables.products!.foreignKeys;
    for (const row of Object.values(historicalProducts.rows)) {
      const unitId = row.unit_id;
      const unit =
        unitId === null ? undefined : historicalSeeded.tables.units!.rows[String(unitId)];
      row.pricing_unit =
        row.parent_id !== null ? null : unit?.hardware_unit == null ? "each" : "weight";
      if (unitId !== null) {
        const assignment = { product_id: row.id!, unit_id: unitId! };
        historicalSeeded.tables.product_units.rows[stable(assignment)] = assignment;
      }
      delete row.unit_id;
    }
    historicalSeeded.tables.product_units.rows = Object.fromEntries(
      Object.entries(historicalSeeded.tables.product_units.rows).sort(([a], [b]) =>
        a.localeCompare(b),
      ),
    );
    const historicalLabels = historicalSeeded.tables.option_labels!;
    const historicalLists = historicalSeeded.tables.option_lists!;
    historicalLists.columns = expected.seeded.tables.option_lists!.columns;
    historicalLabels.columns = expected.seeded.tables.option_labels!.columns;
    for (const row of Object.values(historicalLists.rows))
      row.default_label_id =
        Object.values(historicalLabels.rows).find(
          (label) => label.list_id === row.id && label.is_default === 1,
        )?.id ?? null;
    for (const row of Object.values(historicalLabels.rows)) delete row.is_default;
    const manifest = JSON.parse(
      await readFile(new URL("madrid-before-move.manifest.json", root), "utf8"),
    ) as {
      originalMain: string;
      fixtures: Record<string, string>;
      phases: Record<string, Record<string, Record<string, number>>>;
      seedChanges: Record<
        string,
        Record<string, { added: string[]; changed: string[]; deleted: string[] }>
      >;
    };
    expect(manifest.originalMain).toBe("d5c7ccb1a7ad8c0a936f6bc7a10b98c56b463360");
    expect(createHash("sha256").update(text).digest("hex")).toBe(manifest.fixtures[fixtureName]);
    const originalChanges: Record<
      string,
      { added: string[]; changed: string[]; deleted: string[] }
    > = {};
    for (const [name, table] of Object.entries(expected.seeded.tables)) {
      const before = expected.provisioned.tables[name]!.rows;
      const after = table.rows;
      const delta = {
        added: Object.keys(after).filter((key) => !Object.hasOwn(before, key)),
        changed: Object.keys(after).filter(
          (key) =>
            Object.hasOwn(before, key) &&
            JSON.stringify(after[key]) !== JSON.stringify(before[key]),
        ),
        deleted: Object.keys(before).filter((key) => !Object.hasOwn(after, key)),
      };
      if (Object.values(delta).some((keys) => keys.length > 0)) originalChanges[name] = delta;
    }
    expect(originalChanges).toEqual(manifest.seedChanges[locale]);
    const nameChanges = JSON.parse(
      await readFile(new URL(`plain-name-changes.${locale}.json`, root), "utf8"),
    ) as MadridNameChange[];
    expected.seeded = madridWithNameChanges(expected.seeded, nameChanges);
    const tableRenames = {
      attendance_day_work: "attendance_days",
      attendance_response_commands: "attendance_answers",
      tenants: "taxpayer",
      tenant_credentials: "venue_credentials",
      scheduled_runs: "reconciliation_runs",
      tender_refunds: "refunds",
      sessions: "till_sessions",
      management_sessions: "dashboard_sessions",
      management_account_actions: "account_actions",
      envio_flujo: "verifactu_sending_state",
      envios: "verifactu_submissions",
      fiscal_certificate_installs: "verifactu_certificates",
      registro_sif: "verifactu_identities",
      registros_facturacion: "verifactu_records",
    };
    for (const phase of ["before", "provisioned", "seeded"] as const) {
      expected[phase] = madridWithRenamedTables(expected[phase], tableRenames);
      const absenceColumns = expected[phase].tables.absences!.columns;
      absenceColumns.splice(
        absenceColumns.findIndex((column) => column.name === "note"),
        0,
        { name: "changes", type: "TEXT", notnull: 1, dflt_value: "'[]'", pk: 0 },
      );
      for (const table of ["absences", "shift_swaps"]) {
        const { columns } = expected[phase].tables[table]!;
        columns.splice(
          columns.findIndex((column) => column.name === "decided_at"),
          0,
          { name: "decline_reason", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        );
      }
      const refundRows = expected[phase].tables.refunds!;
      const billRefundRows = expected[phase].tables.bill_payment_refunds!;
      expect(refundRows.rows).toEqual({});
      expect(billRefundRows.rows).toEqual({});
      refundRows.columns.splice(1, 0, {
        ...billRefundRows.columns.find((column) => column.name === "bill_payment_id")!,
        notnull: 0,
      });
      for (const name of ["sale_id", "tender_id"])
        refundRows.columns.find((column) => column.name === name)!.notnull = 0;
      const departures = expected[phase].tables.unpaid_departures!;
      for (const name of ["party_id", "recorded_by", "authorized_by"])
        departures.columns.find((column) => column.name === name)!.notnull = 0;
      departures.columns.push({
        name: "reopenings",
        type: "INTEGER",
        notnull: 1,
        dflt_value: null,
        pk: 0,
      });
      const incidentRows = expected[phase].tables.incidents!;
      expect(incidentRows.rows).toEqual({});
      incidentRows.columns.splice(
        incidentRows.columns.findIndex((column) => column.name === "code"),
        0,
        { name: "working_order_id", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      const alertSale = incidentRows.foreignKeys.find((key) => key.from === "sale_id")!;
      incidentRows.foreignKeys = [
        ...incidentRows.foreignKeys.map((key) =>
          key.id >= alertSale.id ? { ...key, id: key.id + 1 } : key,
        ),
        { ...alertSale, from: "working_order_id", table: "working_orders" },
      ].sort((a, b) => a.id - b.id);
      const tipIndex = refundRows.columns.findIndex((column) => column.name === "tip_amount");
      refundRows.columns.splice(tipIndex + 1, 0, {
        name: "kept_tip_amount",
        type: "INTEGER",
        notnull: 1,
        dflt_value: "0",
        pk: 0,
      });
      const note = { name: "note", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 };
      refundRows.columns.splice(tipIndex + 2, 0, note);
      refundRows.columns.push({
        name: "drawer_opened_at",
        type: "TEXT",
        notnull: 0,
        dflt_value: null,
        pk: 0,
      });
      for (const name of ["receipt_by", "receipt_to"])
        refundRows.columns.push({ name, type: "TEXT", notnull: 0, dflt_value: null, pk: 0 });
      refundRows.columns.splice(
        refundRows.columns.findIndex((column) => column.name === "fingerprint"),
        0,
        { ...note, name: "late_refund_of" },
      );
      refundRows.columns.splice(
        refundRows.columns.findIndex((column) => column.name === "last_lookup_at"),
        0,
        { ...note, name: "last_lookup_answer" },
        { name: "counted", type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
      );
      refundRows.columns.splice(
        refundRows.columns.findIndex((column) => column.name === "attestation_note"),
        0,
        ...["reviewed_by", "reviewed_at", "review_note"].map((name) => ({ ...note, name })),
      );
      refundRows.foreignKeys = [
        { ...refundRows.foreignKeys[0]!, from: "late_refund_of", table: "refunds" },
        ...["attested_by", "requested_by", "authorized_by"].map((from) => ({
          ...refundRows.foreignKeys[0]!,
          from,
          table: "persons",
        })),
        ...refundRows.foreignKeys,
        billRefundRows.foreignKeys.find((key) => key.from === "bill_payment_id")!,
        { ...refundRows.foreignKeys[0]!, from: "reviewed_by", table: "persons" },
      ].map((key, id) => ({ ...key, id }));
      delete expected[phase].tables.bill_payment_refunds;
      for (const table of ["daily_closes", "daily_close_chain"]) {
        expect(expected[phase].tables[table]?.rows).toEqual({});
        delete expected[phase].tables[table];
      }
      // The fixture keeps the series purpose's old stored word; it is spelled without its quotes
      // so the rename list in the pull request never rewrites it.
      const series = expected[phase].tables.invoice_series!;
      const sales = Object.values(expected[phase].tables.sales!.rows);
      for (const row of Object.values(series.rows)) {
        const numbers = sales
          .filter((sale) => sale.series_id === row.id)
          .map((sale) => Number(sale.invoice_number));
        expect(row.next_number).toBe(Math.max(0, ...numbers) + 1);
      }
      series.rows = Object.fromEntries(
        Object.entries(series.rows).map(([key, row]) => {
          if (!/^rectificative$/.test(String(row.purpose))) return [key, row];
          const renamed = key.replace(/rectificative(?="\]$)/, "corrective");
          return [renamed, { ...row, id: renamed, purpose: "corrective" }];
        }),
      );
      // Every box provisions a fourth series, for correctives of full invoices.
      for (const row of Object.values(series.rows).filter((row) => row.purpose === "corrective")) {
        const id = `@invoice_series:${stable([row.node_id, "FR", "full_corrective"])}`;
        series.rows[id] = { ...row, id, code: "FR", purpose: "full_corrective", next_number: 1 };
      }
    }
    const phases = structuredClone(manifest.phases[locale]!);
    for (const phase of ["before", "provisioned", "seeded"] as const) {
      expect(phases[phase]!.invoice_series).toBe(phase === "before" ? 0 : 3);
      phases[phase]!.invoice_series = Object.keys(
        expected[phase].tables.invoice_series!.rows,
      ).length;
      const profilePrinters = expected[phase].tables.device_profile_printers!;
      const kitchenProfiles = new Set(
        Object.values(expected[phase].tables.device_profiles!.rows)
          .filter((profile) => profile.form_factor === "kds")
          .map((profile) => profile.id),
      );
      const kitchenPrinterRows = Object.entries(profilePrinters.rows).filter(([, row]) =>
        kitchenProfiles.has(row.device_profile_id),
      );
      expect(kitchenPrinterRows.map(([, row]) => row.role).sort()).toEqual(
        phase === "seeded" ? ["cash_drawer", "invoice", "payment_slip", "receipt"] : [],
      );
      for (const [id] of kitchenPrinterRows) delete profilePrinters.rows[id];
      phases[phase]!.device_profile_printers! -= kitchenPrinterRows.length;
      for (const [old, next] of Object.entries(tableRenames)) {
        phases[phase]![next] = phases[phase]![old]!;
        delete phases[phase]![old];
      }
      const at = "2026-10-08T10:00:00.000Z";
      const accessMemberships = Object.values(expected[phase].tables.persons!.rows).map(
        (person) => ({ person_id: person.id, role_id: `@roles:${stable([person.role])}` }),
      );
      const venueMetadata = {
        module: "venue",
        version: 1,
        revision: phase === "seeded" ? 3 : 2,
        updatedAt: at,
        updatedBy: null,
      };
      expected[phase] = madridWithDocument(
        expected[phase],
        "locations",
        {
          name: "name",
          fiscal_territory: "fiscalTerritory",
          invoice_locales: "invoiceLocales",
          address_line1: "addressLine1",
          address_line2: "addressLine2",
          postal_code: "postalCode",
          city: "city",
          province: "province",
        },
        {
          ...venueMetadata,
          defaults: {
            cloudVenueId: null,
            streamId: null,
            contentLanguages: null,
            defaultContentLanguage: null,
            holidayArea: null,
            privacyNoticeUrl:
              Object.values(expected[phase].tables.taxpayer!.rows)[0]?.privacy_notice_url ?? null,
            privacyEmail:
              Object.values(expected[phase].tables.taxpayer!.rows)[0]?.privacy_email ?? null,
            bankAccount: null,
            staffLanguage: "es",
          },
        },
      );
      for (const [table, fields, targetField] of [
        [
          "content_languages",
          { default_language: "defaultContentLanguage", languages: "contentLanguages" },
          undefined,
        ],
        [
          "holiday_geographies",
          {
            country: "country",
            province_code: "provinceCode",
            city_key: "cityKey",
            area_key: "areaKey",
          },
          "holidayArea",
        ],
      ] as const) {
        expect(Object.keys(expected[phase].tables[table]!.rows)).toHaveLength(
          phases[phase]![table]!,
        );
        expected[phase] = madridWithDocument(expected[phase], table, fields, {
          ...venueMetadata,
          mode: "row",
          targetField,
        });
        phases[phase]![table] = 0;
      }
      expected[phase] = madridWithDocument(
        expected[phase],
        "locations",
        { catalogue_id: "id" },
        {
          mode: "column-flag",
          targetTable: "catalogues",
          targetField: "is_default",
          beforeColumn: "version",
        },
      );
      expected[phase] = madridWithDocument(
        expected[phase],
        "locations",
        { time_zone: "timeZone" },
        { ...venueMetadata, module: "business_day", revision: 1, mode: "business-day" },
      );
      delete phases[phase]!.location_business_day_settings;
      delete phases[phase]!.daily_closes;
      delete phases[phase]!.daily_close_chain;
      const capturedHeads = Object.values(expected[phase].tables.cadenas!.rows);
      expect(capturedHeads).toHaveLength(phases[phase]!.cadenas);
      for (const head of capturedHeads) {
        const latest = Object.values(expected[phase].tables.verifactu_records!.rows)
          .filter((row) => row.node_id === head.node_id)
          .sort((a, b) => Number(b.secuencia) - Number(a.secuencia))[0];
        const identity = Object.values(expected[phase].tables.verifactu_identities!.rows).find(
          (row) => row.node_id === head.node_id && row.revocado_en === null,
        );
        const predecessor = latest && latest.sif_id === identity?.id ? latest : undefined;
        expect([head.secuencia, head.ultimo_registro_id, head.ultima_huella]).toEqual([
          latest?.secuencia ?? 0,
          predecessor?.id ?? null,
          predecessor?.huella ?? null,
        ]);
      }
      delete expected[phase].tables.cadenas;
      delete phases[phase]!.cadenas;
      delete phases[phase]!.location_day_cutover_changes;
      phases[phase]!.day_cutover_changes = Object.keys(
        expected[phase].tables.day_cutover_changes!.rows,
      ).length;
      expected[phase] = madridWithMenuSettings(expected[phase], at);
      delete phases[phase]!.catalogue_settings;
      delete phases[phase]!.unit_seed_states;
      const runTotalColumn = expected[phase].tables.content_suggestion_jobs!.columns.find(
        ({ name }) => name === "run_total",
      )!;
      runTotalColumn.notnull = 0;
      phases[phase]!.settings = phase === "before" ? 0 : 4;
      if (phase !== "before") {
        const payments = {
          module: "payments",
          version: 1,
          revision: 1,
          doc: {
            providers: {},
            tipsEnabled: true,
            showTipsImmediately: false,
            tipRates: ["5", "10", "15"],
            otherCardMachines: [],
          },
          updated_at: at,
          updated_by: null,
        };
        expected[phase].tables.settings!.rows[stable(payments)] = payments;
      }
      const revisions = phase === "before" ? [] : phase === "seeded" ? [1, 2, 3] : [1, 2];
      expected[phase].tables.activity_log = {
        ...structuredClone(canonical[phase].tables.activity_log!),
        rows: Object.fromEntries(
          [
            ...revisions.map((revision) => ({ revision, module: "venue" })),
            ...(phase === "before"
              ? []
              : [
                  { revision: 1, module: "business_day" },
                  { revision: 1, module: "menu" },
                  { revision: 1, module: "payments" },
                ]),
          ].map(({ revision, module }) => {
            const id = `@activity_log:${stable(["settings.saved", module, at, JSON.stringify({ revision })])}`;
            return [
              id,
              {
                id,
                at,
                kind: "settings.saved",
                subject_kind: "settings",
                subject_id: module,
                person_id: null,
                device_id: null,
                data: { revision },
              },
            ];
          }),
        ),
      };
      phases[phase]!.activity_log = revisions.length + (phase === "before" ? 0 : 3);
      if (phase !== "before") {
        const subject = '@persons:["owner@example.test"]';
        const data = { method: "setup" };
        const id = `@activity_log:${stable(["dashboard.signed_in", subject, at, JSON.stringify(data)])}`;
        expected[phase].tables.activity_log!.rows[id] = {
          id,
          at,
          kind: "dashboard.signed_in",
          subject_kind: "person",
          subject_id: subject,
          person_id: subject,
          device_id: null,
          data,
        };
        const endData = { reason: "operation_finished" };
        const endId = `@activity_log:${stable(["dashboard.signed_out", subject, at, JSON.stringify(endData)])}`;
        expected[phase].tables.activity_log!.rows[endId] = {
          id: endId,
          at,
          kind: "dashboard.signed_out",
          subject_kind: "person",
          subject_id: subject,
          person_id: subject,
          device_id: null,
          data: endData,
        };
        expected[phase].tables.dashboard_sessions!.rows = {};
        phases[phase]!.dashboard_sessions = 0;
        phases[phase]!.activity_log! += 2;
      }

      for (const [tableName, after, names] of [
        ["dashboard_sessions", "id", ["outside_address"]],
        ["webauthn_credentials", "id", ["outside_address"]],
        ["persons", "locale", ["outside_failures", "last_login_step", "outside_passkey_offers"]],
      ] as const) {
        const table = expected[phase].tables[tableName]!;
        table.columns.splice(
          table.columns.findIndex((column) => column.name === after) + 1,
          0,
          ...names.map((name) => ({
            name,
            type: name === "last_login_step" ? "INTEGER" : "TEXT",
            notnull: 0,
            dflt_value: null,
            pk: 0,
          })),
        );
        for (const row of Object.values(table.rows)) {
          for (const name of names) row[name] = null;
        }
      }
      for (const name of ADDED_TABLES) {
        const added = canonical[phase].tables[name];
        expect(added, `${phase}/${name}`).toBeDefined();
        expect(Object.keys(added!.rows), `${phase}/${name} rows`).toEqual([]);
        expect(expected[phase].tables[name], `${phase}/${name} in the capture`).toBeUndefined();
        expected[phase].tables[name] = structuredClone(added!);
        phases[phase]![name] = 0;
      }
      // The booking rows themselves are checked in seed-floor.test.ts.
      for (const [name, rows] of [
        ["booking_profiles", 2],
        ["booking_paint_days", 24],
        ["booking_paint_blocks", 44],
        // The demo rewords two starter reasons in Spanish and leaves their English.
        ["translation_sources", 2],
      ] as const) {
        const table = canonical[phase].tables[name]!;
        const seeded = phase === "seeded" ? rows : 0;
        expect(Object.keys(table.rows), `${phase}/${name} rows`).toHaveLength(seeded);
        expected[phase].tables[name] = structuredClone(table);
        phases[phase]![name] = seeded;
      }
      for (const name of SET_MENU_TABLES) {
        const table = canonical[phase].tables[name]!;
        if (phase !== "seeded")
          expect(Object.keys(table.rows), `${phase}/${name} rows`).toEqual([]);
        expect(expected[phase].tables[name], `${phase}/${name} in the capture`).toBeUndefined();
        expected[phase].tables[name] = { ...structuredClone(table), rows: {} };
        phases[phase]![name] = 0;
      }
      // Added after the capture; its rows are filled once the products' final keys are known.
      expected[phase].tables.product_takeaway_vat_rates = {
        ...structuredClone(canonical[phase].tables.product_takeaway_vat_rates!),
        rows: {},
      };
      const roleDefaults = {
        admin: [],
        staff: ["payment.take", "adjustment.apply"],
        supervisor: [
          "payment.take",
          "sale.void",
          "sale.refund",
          "sale.rectify",
          "order.custom_item",
          "venue.view",
          "report.view",
          "workforce.correct",
          "adjustment.apply",
          "adjustment.approve",
        ],
        manager: [
          "payment.take",
          "sale.void",
          "sale.refund",
          "sale.rectify",
          "order.custom_item",
          "person.manage",
          "menu.manage",
          "person.admin",
          "venue.configure",
          "venue.view",
          "system.manage",
          "schedule.manage",
          "purchase.manage",
          "report.export",
          "report.view",
          "hardware.manage",
          "fiscal.view",
          "invoice.inspect",
          "workforce.correct",
          "booking.manage",
          "adjustment.manage",
          "adjustment.apply",
          "adjustment.approve",
        ],
      };
      expected[phase].tables.roles = {
        ...structuredClone(canonical[phase].tables.roles!),
        rows: Object.fromEntries(
          phase === "before"
            ? []
            : Object.entries(roleDefaults)
                .map(([built_in_key, permissions]) => {
                  const id = `@roles:${stable([built_in_key])}`;
                  return [
                    id,
                    {
                      id,
                      built_in_key,
                      name: null,
                      name_folded: null,
                      permissions,
                      created_at: at,
                    },
                  ];
                })
                .sort(([a], [b]) => String(a).localeCompare(String(b))),
        ),
      };
      phases[phase]!.roles = phase === "before" ? 0 : 4;
      expected[phase].tables.person_roles = {
        ...structuredClone(canonical[phase].tables.person_roles!),
        rows: Object.fromEntries(
          accessMemberships
            .map((row) => [stable(row), row])
            .sort(([a], [b]) => String(a).localeCompare(String(b))),
        ),
      };
      phases[phase]!.person_roles = phase === "before" ? 0 : phase === "seeded" ? 6 : 1;
      for (const name of REMOVED_TABLES_WITH_ROWS) {
        expect(expected[phase].tables[name], `${phase}/${name} in the capture`).toBeDefined();
        delete expected[phase].tables[name];
        delete phases[phase]![name];
      }
      for (const name of REMOVED_TABLES) {
        const removed = expected[phase].tables[name];
        expect(removed, `${phase}/${name} in the capture`).toBeDefined();
        expect(Object.keys(removed!.rows), `${phase}/${name} captured rows`).toEqual([]);
        expect(phases[phase]![name], `${phase}/${name} captured count`).toBe(0);
        delete expected[phase].tables[name];
        delete phases[phase]![name];
      }
      expected[phase].tables = byName(expected[phase].tables);
      phases[phase] = byName(phases[phase]!);
      for (const [name, columns] of [
        ["sales", ["counterparty_identifier_type", "counterparty_identifier_country_code"]],
        ["working_orders", ["recipient_identifier_type", "recipient_identifier_country_code"]],
      ] as const) {
        expected[phase].tables[name]!.columns.push(
          ...columns.map((name) => ({ name, type: "TEXT", notnull: 0, dflt_value: null, pk: 0 })),
        );
      }
      const submissions = expected[phase].tables.verifactu_submissions!;
      for (const name of [
        "case_cause",
        "case_evidence",
        "case_opened_at",
        "case_open_seq",
        "case_resolved_at",
        "case_resolved_by",
        "case_resolution_action",
        "case_resolution_key",
        "case_remedy_registro_id",
      ]) {
        submissions.columns.push({
          name,
          type: name === "case_open_seq" ? "INTEGER" : "TEXT",
          notnull: 0,
          dflt_value: null,
          pk: 0,
        });
        for (const row of Object.values(submissions.rows)) row[name] = null;
      }
      const identities = expected[phase].tables.verifactu_identities!;
      for (const name of [
        "environment",
        "event_key",
        "allocation_key",
        "allocation",
        "approval",
        "bases",
        "result",
      ]) {
        identities.columns.push({ name, type: "TEXT", notnull: 0, dflt_value: null, pk: 0 });
        for (const row of Object.values(identities.rows)) row[name] = null;
      }
      const records = expected[phase].tables.verifactu_records!;
      for (const name of [
        "corrects_registro_id",
        "subsanacion",
        "rechazo_previo",
        "sin_registro_previo",
      ]) {
        records.columns.push({ name, type: "TEXT", notnull: 0, dflt_value: null, pk: 0 });
        for (const row of Object.values(records.rows)) row[name] = null;
      }
      const sendingState = expected[phase].tables.verifactu_sending_state!;
      for (const name of ["certificate_refused_fingerprint", "certificate_refused_at"]) {
        sendingState.columns.push({ name, type: "TEXT", notnull: 0, dflt_value: null, pk: 0 });
        for (const row of Object.values(sendingState.rows)) row[name] = null;
      }
      records.columns.splice(
        records.columns.findIndex((column) => column.name === "destinatarios"),
        0,
        { name: "fecha_operacion", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(records.rows)) row.fecha_operacion = null;
      const salesTable = expected[phase].tables.sales!;
      salesTable.columns.splice(
        salesTable.columns.findIndex((column) => column.name === "corrects_sale_id") + 1,
        0,
        { name: "replaces_original", type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
        { name: "supply_day", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(salesTable.rows)) {
        row.replaces_original = 0;
        row.supply_day = null;
      }
      const saleReceiptColumns = [
        ["receipt_guest_count", "INTEGER"],
        ["receipt_department_id", "TEXT"],
        ["receipt_trading_name", "TEXT"],
        ["receipt_prints_trading_name", "INTEGER"],
      ] as const;
      salesTable.columns.splice(
        salesTable.columns.findIndex((column) => column.name === "working_order_id"),
        0,
        ...saleReceiptColumns.map(([name, type]) => ({
          name,
          type,
          notnull: 0,
          dflt_value: null,
          pk: 0,
        })),
      );
      for (const row of Object.values(salesTable.rows))
        for (const [name] of saleReceiptColumns) row[name] = null;
      for (const [name, added] of [
        [
          "sales",
          [
            ["receipt_department_id", "departments", "NO ACTION"],
            ["operator_id", "persons", "RESTRICT"],
            ["authorized_by", "persons", "RESTRICT"],
          ],
        ],
        [
          "verifactu_submissions",
          [
            ["case_remedy_registro_id", "verifactu_records", "NO ACTION"],
            ["case_resolved_by", "persons", "RESTRICT"],
          ],
        ],
        ["sale_voids", [["voided_by", "persons", "RESTRICT"]]],
        [
          "unpaid_departures",
          [
            ["authorized_by", "persons", "RESTRICT"],
            ["recorded_by", "persons", "RESTRICT"],
          ],
        ],
      ] as const) {
        const table = expected[phase].tables[name]!;
        table.foreignKeys = [
          ...added.map(([from, table, on_delete], id) => ({
            id,
            seq: 0,
            table,
            from,
            to: "id",
            on_update: "NO ACTION",
            on_delete,
            match: "NONE",
          })),
          ...table.foreignKeys.map((key) => ({ ...key, id: key.id + added.length })),
        ];
      }
      salesTable.columns.splice(
        salesTable.columns.findIndex((column) => column.name === "replaces_original") + 1,
        0,
        { name: "credits_sale_id", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(salesTable.rows)) row.credits_sale_id = null;
      const correctsKey = salesTable.foreignKeys.find((key) => key.from === "corrects_sale_id")!;
      salesTable.foreignKeys = [
        ...salesTable.foreignKeys.map((key) =>
          key.id >= correctsKey.id ? { ...key, id: key.id + 1 } : key,
        ),
        { ...correctsKey, from: "credits_sale_id" },
      ].sort((a, b) => a.id - b.id);
      salesTable.columns.splice(
        salesTable.columns.findIndex((column) => column.name === "replaces_original") + 1,
        0,
        { name: "restates_sale_id", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "restated_total", type: "INTEGER", notnull: 0, dflt_value: null, pk: 0 },
        { name: "restated_vat_breakdown", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "repeats_sale_id", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(salesTable.rows)) {
        row.restates_sale_id = null;
        row.restated_total = null;
        row.restated_vat_breakdown = null;
        row.repeats_sale_id = null;
      }
      salesTable.columns.splice(
        salesTable.columns.findIndex((column) => column.name === "replaces_original") + 1,
        0,
        { name: "correction_reason", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(salesTable.rows)) row.correction_reason = null;
      const creditsKey = salesTable.foreignKeys.find((key) => key.from === "credits_sale_id")!;
      for (const from of ["restates_sale_id", "repeats_sale_id"]) {
        salesTable.foreignKeys = [
          ...salesTable.foreignKeys.map((key) =>
            key.id >= creditsKey.id ? { ...key, id: key.id + 1 } : key,
          ),
          { ...creditsKey, from },
        ].sort((a, b) => a.id - b.id);
      }
      records.foreignKeys.push({
        id: 4,
        seq: 0,
        table: "verifactu_records",
        from: "corrects_registro_id",
        to: "id",
        on_update: "NO ACTION",
        on_delete: "NO ACTION",
        match: "NONE",
      });
      for (const row of Object.values(expected[phase].tables.catalogues!.rows)) {
        row.kind = "menu";
        row.set_price = null;
      }
      const products = expected[phase].tables.products!;
      products.columns = products.columns.filter((column) => column.name !== "vat_class");
      products.columns.splice(
        products.columns.findIndex((column) => column.name === "created_at"),
        0,
        { name: "custom_item_key", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(products.rows)) {
        delete row.vat_class;
        row.custom_item_key = null;
      }
      const salePolicies = expected[phase].tables.department_sale_policies!;
      for (const name of ["dining", "dining_starts_as"]) {
        salePolicies.columns.push({
          name,
          type: "TEXT",
          notnull: 1,
          dflt_value: "'eat_in'",
          pk: 0,
        });
        for (const row of Object.values(salePolicies.rows)) row[name] = "eat_in";
      }
      const orders = expected[phase].tables.working_orders!;
      orders.columns.splice(
        orders.columns.findIndex((column) => column.name === "party_id") + 1,
        0,
        { name: "dining", type: "TEXT", notnull: 1, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(orders.rows)) row.dining = "eat_in";
      orders.columns.splice(
        orders.columns.findIndex((column) => column.name === "party_id") + 1,
        0,
        { name: "bill_number", type: "INTEGER", notnull: 0, dflt_value: null, pk: 0 },
        { name: "bill_name", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "editor_id", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "editor_version", type: "INTEGER", notnull: 1, dflt_value: "0", pk: 0 },
      );
      for (const name of ["zone_id", "department_id", "service_mode", "items_paid_from"])
        orders.columns.push({ name, type: "TEXT", notnull: 0, dflt_value: null, pk: 0 });
      orders.columns.push({
        name: "set_menus_exact",
        type: "INTEGER",
        notnull: 1,
        dflt_value: "true",
        pk: 0,
      });
      orders.columns.splice(
        orders.columns.findIndex((column) => column.name === "opened_at") + 1,
        0,
        { name: "trusted_opened_at", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "before_restore", type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
      );
      for (const row of Object.values(orders.rows)) row.trusted_opened_at = row.opened_at;
      for (const row of Object.values(orders.rows))
        Object.assign(row, {
          bill_number: null,
          bill_name: null,
          editor_id: null,
          editor_version: 0,
          zone_id: null,
          department_id: null,
          service_mode: null,
          items_paid_from: null,
          set_menus_exact: 1,
        });
      orders.foreignKeys = [
        ...orders.foreignKeys.map((key) => ({ ...key, id: key.id + (key.id >= 2 ? 4 : 3) })),
        {
          id: 2,
          seq: 0,
          table: "working_orders",
          from: "items_paid_from",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "RESTRICT",
          match: "NONE",
        },
        {
          id: 5,
          seq: 0,
          table: "persons",
          from: "editor_id",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "NO ACTION",
          match: "NONE",
        },
        ...(
          [
            ["departments", "department_id"],
            ["floor_zones", "zone_id"],
          ] as const
        ).map(([table, from], id) => ({
          id,
          seq: 0,
          table,
          from,
          to: "id",
          on_update: "NO ACTION",
          on_delete: "NO ACTION",
          match: "NONE",
        })),
      ].sort((a, b) => a.id - b.id);
      orders.columns.push({
        name: "reopened_from",
        type: "TEXT",
        notnull: 0,
        dflt_value: null,
        pk: 0,
      });
      orders.foreignKeys = [
        ...orders.foreignKeys.map((key) => ({ ...key, id: key.id + (key.id >= 2 ? 1 : 0) })),
        {
          id: 2,
          seq: 0,
          table: "working_orders",
          from: "reopened_from",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "RESTRICT",
          match: "NONE",
        },
      ].sort((a, b) => a.id - b.id);
      const orderLines = expected[phase].tables.working_order_lines!;
      orderLines.columns.splice(
        orderLines.columns.findIndex((column) => column.name === "served_at") + 1,
        0,
        { name: "last_served_at", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(orderLines.rows)) row.last_served_at = null;
      orderLines.columns.splice(
        orderLines.columns.findIndex((column) => column.name === "unit_precision") + 1,
        0,
        { name: "count_as_portions", type: "INTEGER", notnull: 1, dflt_value: "true", pk: 0 },
      );
      for (const row of Object.values(orderLines.rows)) row.count_as_portions = 1;
      orderLines.columns = orderLines.columns.filter((column) => column.name !== "vat_class");
      for (const row of Object.values(orderLines.rows)) delete row.vat_class;
      orderLines.columns.splice(
        orderLines.columns.findIndex((column) => column.name === "list_unit_price_gross") + 1,
        0,
        { name: "a_la_carte_unit_price", type: "INTEGER", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(orderLines.rows))
        row.a_la_carte_unit_price = row.unit_price_gross;
      orderLines.columns.splice(
        orderLines.columns.findIndex((column) => column.name === "a_la_carte_unit_price") + 1,
        0,
        { name: "counts_as_course_id", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(orderLines.rows)) row.counts_as_course_id = null;
      orderLines.columns.splice(
        orderLines.columns.findIndex((column) => column.name === "parent_line_id") + 1,
        0,
        { name: "split_from", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(orderLines.rows)) row.split_from = null;
      products.columns = products.columns.filter(
        (column) => !["recipe_derivation", "diet_derivation"].includes(column.name),
      );
      for (const row of Object.values(products.rows)) {
        delete row.recipe_derivation;
        delete row.diet_derivation;
      }
      for (const name of [
        "menu_item_id",
        "menu_id",
        "menu_name",
        "menu_version_id",
        "offer_department_id",
        "department_name",
        "unit_id",
        "sold_in_each",
        "hardware_unit",
        "late_period_name",
        "late_period_id",
        "late_station_id",
        "late_confirmed_by",
        "sent_nutrition",
        "offer_unit_name",
        "offer_unit_precision",
        "offer_category_name",
        "cohort_id",
        "cohort_ordinal",
        "whole_portion",
        "set_menu_role",
        "set_menu_id",
        "set_menu_version_id",
        "set_menu_line_id",
        "set_menu_place",
      ]) {
        const type = [
          "sold_in_each",
          "offer_unit_precision",
          "cohort_ordinal",
          "whole_portion",
          "set_menu_place",
        ].includes(name)
          ? "INTEGER"
          : "TEXT";
        orderLines.columns.push({ name, type, notnull: 0, dflt_value: null, pk: 0 });
        for (const row of Object.values(orderLines.rows)) row[name] = null;
      }
      orderLines.foreignKeys = [
        ...[
          ["set_menu_line_id", "working_order_lines", "SET NULL"],
          ["set_menu_version_id", "menu_versions"],
          ["set_menu_id", "menus"],
          ["credited_to", "persons"],
          ["late_confirmed_by", "persons"],
          ["late_station_id", "kitchen_stations"],
          ["menu_version_id", "menu_versions"],
          ["menu_item_id", "menu_items"],
        ].map(([from, table, onDelete], id) => ({
          id,
          seq: 0,
          table: table!,
          from: from!,
          to: "id",
          on_update: "NO ACTION",
          on_delete: onDelete ?? "NO ACTION",
          match: "NONE",
        })),
        ...orderLines.foreignKeys.map((key) => ({ ...key, id: key.id + 8 })),
      ];
      const saleLines = expected[phase].tables.sale_lines!;
      for (const name of ["advance_role", "deducts_sale_id", "set_menu_role"]) {
        saleLines.columns.push({ name, type: "TEXT", notnull: 0, dflt_value: null, pk: 0 });
        for (const row of Object.values(saleLines.rows)) row[name] = null;
      }
      saleLines.columns.push({
        name: "set_menu_part",
        type: "INTEGER",
        notnull: 0,
        dflt_value: null,
        pk: 0,
      });
      for (const row of Object.values(saleLines.rows)) row.set_menu_part = null;
      saleLines.columns.splice(
        saleLines.columns.findIndex((column) => column.name === "unit_precision") + 1,
        0,
        { name: "hardware_unit", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(saleLines.rows)) row.hardware_unit = null;
      for (const row of Object.values(expected[phase].tables.units!.rows))
        if (row.seed_key === "l" || row.seed_key === "ml") row.hardware_unit = row.seed_key;
      for (const row of Object.values(expected[phase].tables.units!.rows))
        if (row.hardware_unit !== null) nameInEveryLanguage(row, String(row.hardware_unit));
      saleLines.foreignKeys = [
        {
          id: 0,
          seq: 0,
          table: "sales",
          from: "deducts_sale_id",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "RESTRICT",
          match: "NONE",
        },
        ...saleLines.foreignKeys.map((key) => ({ ...key, id: key.id + 1 })),
      ];
      type HistoricalDiet = { dietDerivation?: unknown; diet?: unknown; dietOverride?: unknown };
      type Classed = {
        vatClass?: string;
        unit?: { hardwareUnit: string | null };
      };
      const menuNames = new Map(
        Object.values(expected[phase].tables.sections!.rows)
          .filter(({ role }) => role === "menu_root")
          .map(({ owner_menu_id, names }) => [owner_menu_id, names]),
      );
      for (const row of Object.values(expected[phase].tables.menu_versions!.rows)) {
        const document = row.document as {
          format: number;
          menuNames: unknown;
          home:
            | { shortcuts: unknown[]; handheld: { order: string }; till: { order: string } }
            | { shortcuts: unknown[]; order: string };
          offers: Record<
            string,
            Classed &
              HistoricalDiet & {
                color?: unknown;
                variants: (Classed & HistoricalDiet)[];
                offeredModifiers: ({ kind: "extras"; items: Classed[] } | { kind: "options" })[];
              }
          >;
        };
        document.format = 10;
        document.menuNames = menuNames.get(row.menu_id);
        if ("handheld" in document.home) {
          expect(document.home.handheld.order).toBe(document.home.till.order);
          document.home = { shortcuts: document.home.shortcuts, order: document.home.till.order };
        }
        for (const offer of Object.values(document.offers)) {
          if (offer.color !== undefined) offer.color = namedDemoColour(offer.color);
          for (const dish of [offer, ...offer.variants]) {
            delete dish.dietDerivation;
            delete dish.diet;
            delete dish.dietOverride;
          }
          for (const copy of [
            offer,
            ...offer.variants,
            ...offer.offeredModifiers.flatMap((list) => (list.kind === "extras" ? list.items : [])),
          ]) {
            delete copy.vatClass;
            if (copy.unit?.hardwareUnit) nameInEveryLanguage(copy.unit, copy.unit.hardwareUnit);
          }
        }
      }
      expected[phase] = madridWithNameChanges(expected[phase], []);

      const parties = expected[phase].tables.parties!;
      parties.columns = parties.columns.filter((column) => column.name !== "main_bill_id");
      parties.columns.splice(
        parties.columns.findIndex((column) => column.name === "revision") + 1,
        0,
        { name: "last_bill_number", type: "INTEGER", notnull: 1, dflt_value: "0", pk: 0 },
      );
      for (const row of Object.values(parties.rows)) row.last_bill_number = 0;
      parties.foreignKeys = parties.foreignKeys.filter((key) => key.from !== "main_bill_id");
      const answers = expected[phase].tables.party_allergy!;
      for (const [name, source] of [
        ["allergy_answer", "answer"],
        ["allergy_answered_by", "changed_by"],
        ["allergy_answered_at", "changed_at"],
      ] as const) {
        parties.columns.push({
          ...answers.columns.find((column) => column.name === source)!,
          name,
          notnull: 0,
        });
        for (const row of Object.values(parties.rows)) {
          const answer = Object.values(answers.rows).find((entry) => entry.party_id === row.id);
          row[name] = answer?.[source] ?? null;
        }
      }
      delete expected[phase].tables.party_allergy;
      delete phases[phase]!.party_allergy;
      const personKey = (from: string, id: number) => ({
        id,
        seq: 0,
        table: "persons",
        from,
        to: "id",
        on_update: "NO ACTION",
        on_delete: "RESTRICT",
        match: "NONE",
      });
      const drawer = expected[phase].tables.drawer_opens!;
      drawer.columns = drawer.columns.filter(
        ({ name }) => name !== "authorized_by" && name !== "via_override",
      );
      drawer.foreignKeys = [
        personKey("person_id", 0),
        ...drawer.foreignKeys.map((key) => ({ ...key, id: key.id + 1 })),
      ];
      for (const name of ["invoice_pdf_downloads", "receipt_reprints"]) {
        const table = expected[phase].tables[name]!;
        table.foreignKeys.push(personKey("person_id", table.foreignKeys.length));
      }
      const incidentTable = expected[phase].tables.incidents!;
      incidentTable.foreignKeys = [
        personKey("acknowledged_by", 0),
        ...incidentTable.foreignKeys.map((key) => ({ ...key, id: key.id + 1 })),
      ];
      incidentTable.columns.splice(
        incidentTable.columns.findIndex((column) => column.name === "detected_at") + 1,
        0,
        { name: "release_version", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(incidentTable.rows)) row.release_version = null;
      parties.foreignKeys = [
        personKey("allergy_answered_by", 0),
        personKey("closed_by", 1),
        personKey("opened_by", 2),
        ...parties.foreignKeys.map((key) => ({ ...key, id: key.id + 3 })),
      ];
      for (const [name, column] of [
        ["ticket_item_moves", "moved_by_person_id"],
        ["bookings", "created_by"],
      ]) {
        const table = expected[phase].tables[name!]!;
        table.foreignKeys.push(personKey(column!, table.foreignKeys.length));
      }
      const allergyTicks = expected[phase].tables.allergy_line_ticks!;
      allergyTicks.columns.push({
        name: "accepted_clashes",
        type: "TEXT",
        notnull: 0,
        dflt_value: null,
        pk: 0,
      });
      for (const row of Object.values(allergyTicks.rows)) row.accepted_clashes = null;
      const guests = expected[phase].tables.party_allergy_guests!;
      const guestParty = guests.columns.find((column) => column.name === "party_id")!;
      guestParty.notnull = 0;
      guests.columns.splice(2, 0, { ...guestParty, name: "working_order_id" });
      for (const row of Object.values(guests.rows)) row.working_order_id = null;
      for (const key of guests.foreignKeys) {
        if (key.from === "party_id") {
          key.table = "parties";
          key.to = "id";
        }
      }
      guests.foreignKeys[0]!.id = 1;
      guests.foreignKeys.unshift({
        ...guests.foreignKeys[0]!,
        id: 0,
        from: "working_order_id",
        table: "working_orders",
      });
      const allergyOrders = expected[phase].tables.working_orders!;
      const orderAnswers = ["allergy_answer", "allergy_answered_by", "allergy_answered_at"];
      allergyOrders.columns.splice(
        allergyOrders.columns.findIndex((column) => column.name === "party_id") + 1,
        0,
        ...orderAnswers.map((name) => parties.columns.find((column) => column.name === name)!),
      );
      for (const row of Object.values(allergyOrders.rows))
        for (const name of orderAnswers) row[name] = null;
      for (const key of allergyOrders.foreignKeys) if (key.id >= 2) key.id++;
      allergyOrders.foreignKeys.splice(2, 0, personKey("allergy_answered_by", 2));
      const ticketItems = expected[phase].tables.ticket_items!;
      ticketItems.columns = ticketItems.columns.filter((column) => column.name !== "away_at");
      for (const name of ["time_entries", "pay_period_closures"]) {
        const table = expected[phase].tables[name]!;
        table.columns = table.columns.filter((column) => column.name !== "location_id");
        const kept = table.foreignKeys.filter((key) => key.from !== "location_id");
        const ids = [...new Set(kept.map((key) => key.id))];
        table.foreignKeys = kept.map((key) => ({ ...key, id: ids.indexOf(key.id) }));
      }
      // Workforce 0013's rebuild writes self_approved before author_kind; the capture has it
      // last, where 0006's ALTER added it.
      const timeEntries = expected[phase].tables.time_entries!;
      const entryColumns = timeEntries.columns;
      const selfApproved = entryColumns.splice(
        entryColumns.findIndex((column) => column.name === "self_approved"),
        1,
      );
      entryColumns.splice(
        entryColumns.findIndex((column) => column.name === "author_kind"),
        0,
        ...selfApproved,
      );
      entryColumns.splice(
        entryColumns.findIndex((column) => column.name === "entry_hash"),
        0,
        { name: "approval_digest", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(timeEntries.rows)) row.approval_digest = null;
      const commandLocation = expected[phase].tables.attendance_answers!.columns.find(
        (column) => column.name === "location_id",
      )!;
      commandLocation.notnull = 0;
      const questions = expected[phase].tables.attendance_questions!;
      questions.foreignKeys = questions.foreignKeys.filter(
        (key) => !(key.table === "time_entries" && key.from === "location_id"),
      );
      for (const [name, column, value] of [
        [
          "bill_payments",
          { name: "remaining_after", type: "INTEGER", notnull: 0, dflt_value: null, pk: 0 },
          null,
        ],
        [
          "bill_payments",
          { name: "own_receipt", type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
          0,
        ],
        [
          "bill_payments",
          { name: "invoice_type", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
          null,
        ],
        [
          "bill_payments",
          { name: "recipient_tax_id", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
          null,
        ],
        [
          "bill_payments",
          { name: "recipient_legal_name", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
          null,
        ],
        [
          "bill_payments",
          { name: "recipient_address", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
          null,
        ],
        [
          "bill_payments",
          { name: "recipient_country_code", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
          null,
        ],
        [
          "bill_payments",
          { name: "recipient_identifier_type", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
          null,
        ],
        [
          "bill_payments",
          {
            name: "recipient_identifier_country_code",
            type: "TEXT",
            notnull: 0,
            dflt_value: null,
            pk: 0,
          },
          null,
        ],
        [
          "bill_payments",
          { name: "invoice_delivery", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
          null,
        ],
        [
          "bill_payments",
          { name: "received_after_row", type: "INTEGER", notnull: 0, dflt_value: null, pk: 0 },
          null,
        ],
        [
          "dashboard_sessions",
          { name: "reset_passkey_offer", type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
          0,
        ],
        [
          "dashboard_sessions",
          { name: "proved_at", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
          null,
        ],
        [
          "dashboard_sessions",
          { name: "proof_method", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
          null,
        ],
        [
          "kitchen_stations",
          { name: "waits_for_pass", type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
          0,
        ],
        [
          "ticket_items",
          { name: "requested_at", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
          null,
        ],
        [
          "ticket_items",
          { name: "pass_controlled", type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
          0,
        ],
        [
          "order_groups",
          { name: "request_kind", type: "TEXT", notnull: 1, dflt_value: "'new_order'", pk: 0 },
          "new_order",
        ],
        [
          "payments",
          { name: "requested_amount", type: "INTEGER", notnull: 0, dflt_value: null, pk: 0 },
          null,
        ],
        [
          "payments",
          { name: "external_provider", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
          null,
        ],
        [
          "payments",
          { name: "external_machine", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
          null,
        ],
        [
          "staff_roles",
          { name: "hidden_at", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
          null,
        ],
      ] as const) {
        const table = expected[phase].tables[name]!;
        table.columns.push(column);
        for (const row of Object.values(table.rows)) row[column.name] = value;
      }
      for (const [name, column] of [
        ["floor_plan_tables", "part_of_table_id"],
        ["floor_reset_tables", "part_of_reset_table_id"],
      ]) {
        const table = expected[phase].tables[name!]!;
        table.columns.push({ name: column!, type: "TEXT", notnull: 0, dflt_value: null, pk: 0 });
        for (const row of Object.values(table.rows)) row[column!] = null;
        const position = name === "floor_reset_tables" ? 2 : table.foreignKeys.length;
        table.foreignKeys.splice(position, 0, {
          id: position,
          seq: 0,
          table: name!,
          from: column!,
          to: "id",
          on_update: "NO ACTION",
          on_delete: "NO ACTION",
          match: "NONE",
        });
        table.foreignKeys = table.foreignKeys.map((key, id) => ({ ...key, id }));
      }
      for (const column of expected[phase].tables.floor_plan_placements!.columns)
        if (["x", "y", "shape", "rotation"].includes(column.name)) column.notnull = 0;
      for (const [name, moves] of Object.entries(REBUILT_COLUMN_ORDER)) {
        const columns = expected[phase].tables[name]!.columns;
        for (const [anchor, ...names] of moves) {
          const moved = names.map((name) => {
            const index = columns.findIndex((column) => column.name === name);
            expect(index, `${phase}/${name} captured column`).toBeGreaterThanOrEqual(0);
            return columns.splice(index, 1)[0]!;
          });
          const index = columns.findIndex((column) => column.name === anchor);
          expect(index, `${phase}/${name}/${anchor} anchor`).toBeGreaterThanOrEqual(0);
          columns.splice(index, 0, ...moved);
        }
      }
      for (const [name, order] of Object.entries(REBUILT_FOREIGN_KEY_ORDER)) {
        const table = expected[phase].tables[name]!;
        expect([...new Set(table.foreignKeys.map((key) => key.id))].sort()).toEqual(
          [...order].sort(),
        );
        table.foreignKeys = order.flatMap((capturedId, id) =>
          table.foreignKeys.filter((key) => key.id === capturedId).map((key) => ({ ...key, id })),
        );
      }
      const adjustmentRows = expected[phase].tables.adjustments!;
      adjustmentRows.columns.splice(
        adjustmentRows.columns.findIndex((column) => column.name === "created_at"),
        0,
        { name: "reapplies_adjustment_id", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "shared_from_bill_name", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "shared_from_percent_bp", type: "INTEGER", notnull: 0, dflt_value: null, pk: 0 },
        { name: "first_given", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(adjustmentRows.rows)) {
        row.reapplies_adjustment_id = null;
        row.shared_from_bill_name = null;
        row.shared_from_percent_bp = null;
        row.first_given = null;
      }
      for (const name of ["reason_id", "reason_name", "policy_snapshot"])
        adjustmentRows.columns.find((column) => column.name === name)!.notnull = 0;
      const draftLines = expected[phase].tables.order_draft_lines!;
      draftLines.columns.splice(
        draftLines.columns.findIndex((column) => column.name === "draft_id") + 1,
        0,
        { name: "added_at", type: "TEXT", notnull: 1, dflt_value: null, pk: 0 },
      );
      draftLines.columns.splice(
        draftLines.columns.findIndex((column) => column.name === "after_group_id") + 1,
        0,
        { name: "before_group_id", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "release_override", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(draftLines.rows)) {
        row.before_group_id = null;
        row.release_override = null;
      }
      draftLines.columns.push({
        name: "set_menu_id",
        type: "TEXT",
        notnull: 0,
        dflt_value: null,
        pk: 0,
      });
      for (const row of Object.values(draftLines.rows)) row.set_menu_id = null;
      const menuItem = draftLines.columns.findIndex(({ name }) => name === "menu_item_id");
      draftLines.columns[menuItem]!.notnull = 0;
      draftLines.columns.splice(
        menuItem + 1,
        0,
        { name: "custom_product_id", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "custom_name", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "custom_price", type: "INTEGER", notnull: 0, dflt_value: null, pk: 0 },
      );
      const draftLineKeys = draftLines.foreignKeys;
      draftLineKeys.splice(
        4,
        1,
        {
          id: 4,
          seq: 0,
          table: "menu_items",
          from: "menu_item_id",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "NO ACTION",
          match: "NONE",
        },
        { ...draftLineKeys[4]!, id: 5 },
      );
      draftLines.foreignKeys = [
        {
          id: 0,
          seq: 0,
          table: "menus",
          from: "set_menu_id",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "NO ACTION",
          match: "NONE",
        },
        {
          id: 1,
          seq: 0,
          table: "order_groups",
          from: "before_group_id",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "NO ACTION",
          match: "NONE",
        },
        ...draftLineKeys.map((key) => ({ ...key, id: key.id + 2 })),
        { ...draftLineKeys[4]!, id: 8, table: "products", from: "custom_product_id" },
      ];
      const invoiceChoiceTable = expected[phase].tables.devices!;
      invoiceChoiceTable.columns = invoiceChoiceTable.columns.filter(
        ({ name }) => name !== "invoice_page_printer_id",
      );
      invoiceChoiceTable.foreignKeys = invoiceChoiceTable.foreignKeys
        .filter((key) => key.from !== "invoice_page_printer_id")
        .map((key, id) => ({ ...key, id }));
      for (const row of Object.values(invoiceChoiceTable.rows)) {
        row.invoice_printer_id ??= row.invoice_page_printer_id;
        delete row.invoice_page_printer_id;
      }
      const deliveries = expected[phase].tables.invoice_deliveries!;
      deliveries.columns.find(({ name }) => name === "page_printer_id")!.name = "printer_id";
      const deliveryPrinter = deliveries.foreignKeys.find(
        ({ from }) => from === "page_printer_id",
      )!;
      deliveryPrinter.from = "printer_id";
      deliveryPrinter.table = "printers";
      const printerTable = expected[phase].tables.printers!;
      printerTable.columns.splice(1, 0, {
        name: "kind",
        type: "TEXT",
        notnull: 1,
        dflt_value: "'receipt'",
        pk: 0,
      });
      const afterPortable =
        printerTable.columns.findIndex((column) => column.name === "portable") + 1;
      printerTable.columns.splice(
        afterPortable,
        0,
        { name: "held_by_device_id", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "held_at", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "picks_up_receipts", type: "INTEGER", notnull: 1, dflt_value: "true", pk: 0 },
        { name: "picks_up_payment_slips", type: "INTEGER", notnull: 1, dflt_value: "true", pk: 0 },
      );
      for (const column of printerTable.columns) {
        if (column.name === "paper_width" || column.name === "resolution") column.notnull = 0;
      }
      const officeColumns = [
        ["resource_path", "TEXT"],
        ["document_format", "TEXT"],
        ["supported_formats", "TEXT"],
        ["media", "TEXT"],
        ["resolution_dpi", "INTEGER"],
        ["agent_id", "TEXT"],
      ] as const;
      printerTable.columns.splice(
        printerTable.columns.findIndex((column) => column.name === "active"),
        0,
        ...officeColumns.map(([name, type]) => ({
          name,
          type,
          notnull: 0,
          dflt_value: null,
          pk: 0,
        })),
      );
      printerTable.foreignKeys.push(
        {
          id: 0,
          seq: 0,
          table: "print_agents",
          from: "agent_id",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "NO ACTION",
          match: "NONE",
        },
        {
          id: 1,
          seq: 0,
          table: "devices",
          from: "held_by_device_id",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "NO ACTION",
          match: "NONE",
        },
      );
      for (const row of Object.values(printerTable.rows)) {
        expect(row.pickup_roles).toEqual(["receipt", "payment_slip"]);
        row.kind = "receipt";
        row.held_by_device_id = null;
        row.held_at = null;
        row.picks_up_receipts = 1;
        row.picks_up_payment_slips = 1;
        for (const [name] of officeColumns) row[name] = null;
      }
      expected[phase] = madridWithDroppedColumns(expected[phase], DROPPED_COLUMNS);
      for (const name of ["attendance_days", "attendance_questions", "attendance_answers"]) {
        expect(expected[phase].tables[name]!.rows, `${phase}/${name} captured rows`).toEqual({});
        if (phase === "seeded" && name === "attendance_days")
          expect(Object.keys(canonical.seeded.tables[name]!.rows)).toHaveLength(
            workRows.attendance_days,
          );
        else
          expect(canonical[phase].tables[name]!.rows, `${phase}/${name} seeded rows`).toEqual({});
      }
      const attendanceQuestions = expected[phase].tables.attendance_questions!;
      attendanceQuestions.columns.splice(2, 0, {
        name: "attendance_day_id",
        type: "TEXT",
        notnull: 1,
        dflt_value: null,
        pk: 0,
      });
      attendanceQuestions.foreignKeys = [
        ...attendanceQuestions.foreignKeys.map((key) => ({
          ...key,
          id: key.id + (key.from === "person_id" && key.table === "persons" ? 1 : 0),
        })),
        {
          id: 4,
          seq: 0,
          table: "attendance_days",
          from: "attendance_day_id",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "RESTRICT",
          match: "NONE",
        },
      ].sort((a, b) => a.id - b.id || a.seq - b.seq);
      const shiftTable = expected[phase].tables.shifts!;
      expect(shiftTable.rows, `${phase}/shifts captured rows`).toEqual({});
      shiftTable.columns.find((column) => column.name === "roster_version_id")!.notnull = 1;
      const shiftTimeColumns = (inherited: boolean) =>
        ["setup", "cleanup"].flatMap((part) => [
          {
            name: part + "_minutes",
            type: "INTEGER",
            notnull: inherited ? 0 : 1,
            dflt_value: inherited ? null : "0",
            pk: 0,
          },
          { name: part + "_note", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        ]);
      expected[phase].tables.staffing_blocks!.columns.push(...shiftTimeColumns(true));
      shiftTable.columns.splice(
        shiftTable.columns.findIndex((column) => column.name === "roster_version_id"),
        0,
        ...shiftTimeColumns(false),
      );
      shiftTable.columns.splice(
        shiftTable.columns.findIndex((column) => column.name === "created_at"),
        0,
        ...["staff_role_id", "department_id", "station_id", "announced_at"].map((name) => ({
          name,
          type: "TEXT",
          notnull: 0,
          dflt_value: null,
          pk: 0,
        })),
      );
      shiftTable.foreignKeys = [
        ...[
          ["station_id", "kitchen_stations"],
          ["department_id", "departments"],
          ["staff_role_id", "staff_roles"],
        ].map(([from, table], id) => ({
          id,
          seq: 0,
          table: table!,
          from: from!,
          to: "id",
          on_update: "NO ACTION",
          on_delete: "RESTRICT",
          match: "NONE",
        })),
        ...shiftTable.foreignKeys.map((key) => ({
          ...key,
          id: key.id + 3,
          on_delete: key.from === "roster_version_id" ? "CASCADE" : key.on_delete,
        })),
      ];
      const live = expected[phase].tables.dining_tables!;
      const todayIds = new Set(
        Object.values(expected[phase].tables.floor_today_tables!.rows).map((row) => row.table_id),
      );
      live.columns.push({
        name: "on_floor",
        type: "INTEGER",
        notnull: 1,
        dflt_value: "false",
        pk: 0,
      });
      for (const row of Object.values(live.rows)) row.on_floor = todayIds.has(row.id) ? 1 : 0;
      expected[phase] = madridWithFoldedTables(expected[phase], [
        {
          from: "department_sale_policies",
          into: "departments",
          match: { from: "department_id", into: "id" },
          columns: {
            order_start: "order_start",
            paid_when: "paid_when",
            collection_number: "collection_number",
            print_trading_name: "print_trading_name",
            dining: "dining",
            dining_starts_as: "dining_starts_as",
          },
        },
        {
          from: "department_transfer_desks",
          into: "departments",
          match: { from: "department_id", into: "id" },
          columns: { receiving_profile_id: "transfer_desk_profile_id" },
        },
        {
          from: "department_floor_plan_sets",
          into: "floor_plan_sets",
          match: { from: "set_id", into: "id" },
          columns: { department_id: "department_id", name: "name", is_default: "is_default" },
        },
        {
          from: "zone_service_policies",
          into: "floor_zones",
          match: { from: "zone_id", into: "id" },
          columns: { department_id: "department_id", is_counter_default: "is_counter_default" },
        },
        {
          from: "zone_sale_policies",
          into: "floor_zones",
          match: { from: "zone_id", into: "id" },
          columns: {
            order_start: "order_start",
            paid_when: "paid_when",
            collection_number: "collection_number",
          },
        },
        {
          from: "floor_today_tables",
          into: "dining_tables",
          match: { from: "table_id", into: "id" },
          columns: {
            seats: "today_seats",
            fixed: "today_fixed",
            x: "today_x",
            y: "today_y",
            width: "today_width",
            height: "today_height",
            shape: "today_shape",
            rotation: "today_rotation",
            taken_off: "taken_off",
            name: "today_name",
          },
        },
        {
          from: "floor_today_zones",
          into: "floor_zones",
          match: { from: "zone_id", into: "id" },
          columns: {
            business_day: "today_business_day",
            generation: "today_revision",
            set_id: "today_set_id",
            layout_revision: "today_layout_revision",
            occurrence: "today_occurrence",
          },
        },
        {
          from: "floor_today_join_tables",
          into: "dining_tables",
          match: { from: "table_id", into: "id" },
          columns: {
            join_id: "merge_id",
            before_x: "merge_before_x",
            before_y: "merge_before_y",
            before_rotation: "merge_before_rotation",
          },
        },
        {
          from: "station_printers",
          into: "kitchen_stations",
          match: { from: "station_id", into: "id" },
          columns: {},
          collect: { from: "printer_id", into: "printer_ids" },
        },
        {
          from: "station_day_states",
          into: "kitchen_stations",
          match: { from: "station_id", into: "id" },
          columns: {
            business_day: "closed_on_day",
            sends_to_station_id: "closed_sends_to_station_id",
          },
        },
      ]);
      const diningTable = expected[phase].tables.dining_tables!;
      diningTable.columns.splice(
        diningTable.columns.findIndex((column) => column.name === "taken_off") + 1,
        0,
        { name: "taken_off_at", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(diningTable.rows)) row.taken_off_at = null;
      const floorZones = expected[phase].tables.floor_zones!;
      floorZones.columns.find((column) => column.name === "order_start")!.notnull = 1;
      floorZones.columns.splice(
        floorZones.columns.findIndex((column) => column.name === "collection_number") + 1,
        0,
        { name: "phone_payment", type: "INTEGER", notnull: 0, dflt_value: null, pk: 0 },
        { name: "approve_every_order", type: "INTEGER", notnull: 0, dflt_value: null, pk: 0 },
        { name: "table_pay_first", type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
      );
      for (const row of Object.values(floorZones.rows)) {
        row.phone_payment = null;
        row.approve_every_order = null;
        row.table_pay_first = 0;
        if (phase === "provisioned") row.order_start = "counter";
      }
      const department = expected[phase].tables.departments!;
      department.columns.splice(
        department.columns.findIndex((column) => column.name === "late_send_needs_manager"),
        0,
        { name: "phone_orders", type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
        { name: "phone_payment", type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
        { name: "approve_every_order", type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
        { name: "approval_dishes", type: "INTEGER", notnull: 1, dflt_value: "40", pk: 0 },
        { name: "approval_cents", type: "INTEGER", notnull: 1, dflt_value: "40000", pk: 0 },
      );
      for (const row of Object.values(department.rows)) {
        row.phone_orders = 0;
        row.phone_payment = 0;
        row.approve_every_order = 0;
        row.approval_dishes = 40;
        row.approval_cents = 40000;
      }
      const policyColumns = department.columns.splice(-7);
      department.columns.splice(
        department.columns.findIndex((column) => column.name === "release_reminder_minutes"),
        0,
        ...policyColumns,
      );
      const deskColumn = department.columns.find(
        (column) => column.name === "transfer_desk_profile_id",
      )!;
      deskColumn.notnull = 0;
      department.foreignKeys.find((key) => key.from === "transfer_desk_profile_id")!.on_delete =
        "SET NULL";
      delete phases[phase]!.department_sale_policies;
      delete phases[phase]!.department_transfer_desks;
      expected[phase] = madridWithFoldedTables(expected[phase], [
        {
          from: "department_receipts",
          into: "departments",
          match: { from: "department_id", into: "id" },
          columns: {
            receipt: "receipt_text",
            logo_rasters: "receipt_logo_rasters",
            updated_at: "receipt_updated_at",
          },
        },
      ]);
      const receiptDepartment = expected[phase].tables.departments!;
      const receiptColumns = receiptDepartment.columns.splice(-3);
      for (const column of receiptColumns) column.notnull = 0;
      receiptDepartment.columns.splice(
        receiptDepartment.columns.findIndex((column) => column.name === "created_at"),
        0,
        { name: "operation_description", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        receiptColumns[0]!,
        { name: "receipt_logo_image_id", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        ...receiptColumns.slice(1),
      );
      receiptDepartment.columns.splice(
        receiptDepartment.columns.findIndex((column) => column.name === "created_at"),
        0,
        { name: "estimated_margin_bp", type: "INTEGER", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(receiptDepartment.rows)) row.estimated_margin_bp = null;
      for (const row of Object.values(receiptDepartment.rows)) {
        const receipt = row.receipt_text as Record<string, unknown> | null;
        row.operation_description = receipt?.operationDescription ?? null;
        if (receipt) delete receipt.operationDescription;
        row.receipt_logo_image_id = null;
        if (receipt?.logo !== undefined) {
          const image = Object.values(expected[phase].tables.media_images!.rows).find(
            (image) => image.filename === receipt.logo,
          );
          expect(image, `${phase} captured receipt logo`).toBeDefined();
          row.receipt_logo_image_id = image!.id;
          delete receipt.logo;
        }
      }
      receiptDepartment.foreignKeys = [
        {
          id: 0,
          seq: 0,
          table: "media_images",
          from: "receipt_logo_image_id",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "RESTRICT",
          match: "NONE",
        },
        ...receiptDepartment.foreignKeys.map((key) => ({ ...key, id: key.id + 1 })),
      ];
      delete phases[phase]!.department_receipts;
      const frozenTickets = new Set(
        Object.values(expected[phase].tables.ticket_item_allergies!.rows).map(
          (row) => row.ticket_item_id,
        ),
      );
      expected[phase] = madridWithFoldedTables(expected[phase], [
        {
          from: "ticket_item_allergies",
          into: "ticket_items",
          match: { from: "ticket_item_id", into: "id" },
          columns: { original_block: "allergy_original", current_block: "allergy_current" },
        },
      ]);
      const tickets = expected[phase].tables.ticket_items!;
      const allergyColumns = tickets.columns.splice(-2);
      tickets.columns.splice(
        tickets.columns.findIndex((column) => column.name === "note") + 1,
        0,
        { name: "allergy_frozen", type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
        ...allergyColumns,
      );
      for (const row of Object.values(tickets.rows))
        row.allergy_frozen = frozenTickets.has(row.id) ? 1 : 0;
      expected[phase] = madridWithDroppedColumns(expected[phase], {
        ticket_items: ["node_id", "working_order_id"],
        routing_cell_periods: ["department_id"],
      });
      const notices = expected[phase].tables.kitchen_notices!;
      notices.columns.splice(
        notices.columns.findIndex((column) => column.name === "order_label"),
        0,
        { name: "ticket_item_id", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(notices.rows)) row.ticket_item_id = null;
      notices.columns.splice(
        notices.columns.findIndex((column) => column.name === "unit_name") + 1,
        0,
        { name: "hardware_unit", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(notices.rows)) row.hardware_unit = null;
      notices.foreignKeys = [
        {
          id: 0,
          seq: 0,
          table: "ticket_items",
          from: "ticket_item_id",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "SET NULL",
          match: "NONE",
        },
        ...notices.foreignKeys.map((key) => ({ ...key, id: key.id + 1 })),
      ];
      delete phases[phase]!.ticket_item_allergies;
      const memberKeys = expected[phase].tables.dining_tables!.foreignKeys;
      const zoneKey = memberKeys.find((key) => key.from === "zone_id")!;
      const mergeKey = memberKeys.find((key) => key.from === "merge_id")!;
      const planKey = memberKeys.find((key) => key.from === "plan_table_id")!;
      expected[phase].tables.dining_tables!.foreignKeys = [zoneKey, mergeKey, planKey].map(
        (key, id) => ({ ...key, id }),
      );
      for (const column of expected[phase].tables.dining_tables!.columns)
        if (column.name.startsWith("merge_")) column.notnull = 0;
      expected[phase].tables.table_merges = expected[phase].tables.floor_today_joins!;
      delete expected[phase].tables.floor_today_joins;
      expect(expected[phase].tables.floor_today_split_parts!.rows).toEqual({});
      delete expected[phase].tables.floor_today_split_parts;
      for (const table of Object.values(expected[phase].tables))
        for (const key of table.foreignKeys)
          if (key.table === "floor_today_joins") key.table = "table_merges";
      phases[phase]!.table_merges = phases[phase]!.floor_today_joins!;
      delete phases[phase]!.floor_today_joins;
      delete phases[phase]!.floor_today_join_tables;
      delete phases[phase]!.floor_today_split_parts;
      expected[phase].tables = Object.fromEntries(
        Object.entries(expected[phase].tables).sort(([a], [b]) => a.localeCompare(b)),
      );
      phases[phase] = Object.fromEntries(
        Object.entries(phases[phase]!).sort(([a], [b]) => a.localeCompare(b)),
      );
      expected[phase].tables.floor_zones!.columns.find(
        (column) => column.name === "today_business_day",
      )!.notnull = 0;
      expected[phase].tables.floor_zones!.foreignKeys = expected[phase].tables
        .floor_zones!.foreignKeys.reverse()
        .map((key, id) => ({ ...key, id }));
      const stations = expected[phase].tables.kitchen_stations!;
      stations.columns.push({
        name: "when_closed_sends_to_station_id",
        type: "TEXT",
        notnull: 0,
        dflt_value: null,
        pk: 0,
      });
      for (const row of Object.values(stations.rows)) row.when_closed_sends_to_station_id = null;
      stations.foreignKeys = [
        {
          id: 0,
          seq: 0,
          table: "kitchen_stations",
          from: "when_closed_sends_to_station_id",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "NO ACTION",
          match: "NONE",
        },
        ...stations.foreignKeys,
      ].map((key, id) => ({ ...key, id }));
      delete phases[phase]!.station_printers;
      const printerColumn = stations.columns.splice(
        stations.columns.findIndex((column) => column.name === "printer_ids"),
        1,
      )[0]!;
      stations.columns.splice(
        stations.columns.findIndex((column) => column.name === "created_at"),
        0,
        printerColumn,
      );
      delete phases[phase]!.floor_today_tables;
      delete phases[phase]!.floor_today_zones;
      stations.columns.find((column) => column.name === "closed_on_day")!.notnull = 0;
      delete expected[phase].tables.zone_extensions;
      delete phases[phase]!.zone_extensions;
      delete phases[phase]!.station_day_states;
      delete phases[phase]!.department_floor_plan_sets;
      delete phases[phase]!.zone_service_policies;
      delete phases[phase]!.zone_sale_policies;
      delete expected[phase].tables.convenio_config;
      delete phases[phase]!.convenio_config;
      if (phase !== "before") {
        const reasons = expected[phase].tables.adjustment_reasons!.rows;
        for (const row of Object.values(reasons)) {
          const names = row.names as Record<string, string>;
          if (["Complaint", "On the house", "Discount"].includes(names.en!)) row.max_amount = 0;
        }
        const oldId = `@adjustment_reasons:${stable(["comp", "Descuento"])}`;
        const name = "Descuento general";
        const id = `@adjustment_reasons:${stable(["comp", name])}`;
        reasons[id] = { ...reasons[oldId]!, id, name, names: { en: "General discount", es: name } };
        delete reasons[oldId];
        const courses = expected[phase].tables.kitchen_courses!;
        expect(courses.rows).toEqual({});
        expect(phases[phase]!.kitchen_courses).toBe(0);
        const names = [
          [DRINKS_COURSE, 0],
          [STARTER_COURSE_NAMES["Sharing plates"].es, 0],
          [STARTER_COURSE_NAMES.Starters.es, 0],
          [STARTER_COURSE_NAMES.Mains.es, 1],
          [STARTER_COURSE_NAMES.Desserts.es, 1],
          [COFFEE_COURSE, 0],
        ] as const;
        courses.rows = Object.fromEntries(
          names.map(([name, held], displayOrder) => {
            const id = `@kitchen_courses:${JSON.stringify([name])}`;
            return [
              id,
              {
                id,
                name,
                display_order: displayOrder,
                active: 1,
                held_until_fired: held,
                created_at: "2026-10-08T10:00:00.000Z",
              },
            ];
          }),
        );
        phases[phase]!.kitchen_courses = names.length;
      }
      const coursesNow = expected[phase].tables.kitchen_courses!;
      coursesNow.columns.splice(
        coursesNow.columns.findIndex((column) => column.name === "name") + 1,
        0,
        { name: "customer_names", type: "TEXT", notnull: 1, dflt_value: "'{}'", pk: 0 },
        { name: "starter_key", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(coursesNow.rows)) {
        const [english, translation] = Object.entries(STARTER_COURSE_NAMES).find(
          ([, names]) => names.es === row.name,
        )!;
        row.customer_names = { en: english, es: translation.es };
        row.starter_key =
          row.name === STARTER_COURSE_NAMES.Mains.es
            ? "mains"
            : row.name === STARTER_COURSE_NAMES.Desserts.es
              ? "desserts"
              : null;
      }
      coursesNow.columns = coursesNow.columns.filter(
        (column) => column.name !== "held_until_fired",
      );
      coursesNow.columns.splice(
        coursesNow.columns.findIndex((column) => column.name === "display_order") + 1,
        0,
        { name: "held_until_fired", type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
        { name: "fire_any_time", type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
        { name: "warn_minutes", type: "INTEGER", notnull: 0, dflt_value: "10", pk: 0 },
      );
      for (const row of Object.values(coursesNow.rows)) {
        row.fire_any_time = row.name === DRINKS_COURSE ? 1 : 0;
        row.warn_minutes = 10;
      }
      expected[phase] = madridWithDroppedColumns(expected[phase], {
        departments: ["release_reminder_minutes"],
      });
      expected[phase] = madridWithDroppedColumns(expected[phase], { staff_roles: ["position"] });
      const roleTable = expected[phase].tables.staff_roles!;
      roleTable.columns.splice(
        roleTable.columns.findIndex(({ name }) => name === "hidden_at"),
        0,
        { name: "works_in_department_ids", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "works_in_station_ids", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(roleTable.rows)) {
        row.works_in_department_ids = null;
        row.works_in_station_ids = null;
      }
      const admissions = expected[phase].tables.device_profile_admission_roles!;
      admissions.columns = [
        { name: "device_profile_id", type: "TEXT", notnull: 1, dflt_value: null, pk: 1 },
        { name: "staff_role_id", type: "TEXT", notnull: 1, dflt_value: null, pk: 2 },
      ];
      admissions.foreignKeys = [
        {
          id: 0,
          seq: 0,
          table: "staff_roles",
          from: "staff_role_id",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "CASCADE",
          match: "NONE",
        },
        {
          id: 1,
          seq: 0,
          table: "device_profiles",
          from: "device_profile_id",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "CASCADE",
          match: "NONE",
        },
      ];
      if (phase !== "before") {
        const team = STARTER_JOB_ROLE_NAMES.Team.es;
        const names = [
          team,
          ...(phase === "seeded"
            ? locale === "en"
              ? ["Waiter", "Kitchen", "Manager on duty"]
              : Object.values(DEMO_JOB_ROLE_NAMES).map((row) => row.es)
            : []),
        ];
        const colours = ["blue", "green", "purple", "amber"];
        const roleId = (name: string) => `@staff_roles:${stable([name])}`;
        expected[phase].tables.staff_roles!.rows = Object.fromEntries(
          names
            .map((name, index) => {
              const id = roleId(name);
              return [
                id,
                {
                  id,
                  name,
                  colour: colours[index],
                  works_in_department_ids: null,
                  works_in_station_ids: null,
                  hidden_at: null,
                },
              ];
            })
            .sort(([a], [b]) => String(a).localeCompare(String(b))),
        );
        phases[phase]!.staff_roles = phase === "seeded" ? 4 : 1;
        const ticks = Object.values(expected[phase].tables.device_profiles!.rows).flatMap(
          (profile) => {
            const selected =
              profile.form_factor === "kds"
                ? []
                : [team, ...(phase === "seeded" ? [names[1]!, names[3]!] : [])];
            return selected.map((name) => ({
              device_profile_id: String(profile.id),
              staff_role_id: roleId(name),
            }));
          },
        );
        admissions.rows = Object.fromEntries(
          ticks
            .map((row) => [stable(row), row])
            .sort(([a], [b]) => String(a).localeCompare(String(b))),
        );
        phases[phase]!.device_profile_admission_roles = phase === "seeded" ? 6 : 2;

        const memberships = [
          ["owner@example.test", team],
          ...(phase === "seeded"
            ? [
                ["diego@demo.waitron.local", names[2]!],
                ["javier@demo.waitron.local", names[1]!],
                ["lucia@demo.waitron.local", names[1]!],
                ["manager@demo.waitron.local", names[1]!],
                ["manager@demo.waitron.local", names[3]!],
                ["sofia@demo.waitron.local", names[2]!],
              ]
            : []),
        ].map(([email, name]) => ({
          person_id: `@persons:${stable([email])}`,
          staff_role_id: roleId(name!),
        }));
        expected[phase].tables.person_staff_roles!.rows = Object.fromEntries(
          memberships
            .map((row) => [stable(row), row])
            .sort(([a], [b]) => String(a).localeCompare(String(b))),
        );
        phases[phase]!.person_staff_roles = phase === "seeded" ? 7 : 1;
        for (const { person_id, role_id } of accessMemberships) {
          const accessData = {
            roleId: role_id,
            builtInKey: expected[phase].tables.roles!.rows[role_id]!.built_in_key,
            name: null,
          };
          const accessId = `@activity_log:${stable(["access_role.member_added", person_id, at, JSON.stringify(accessData)])}`;
          expected[phase].tables.activity_log!.rows[accessId] = {
            id: accessId,
            at,
            kind: "access_role.member_added",
            subject_kind: "person",
            subject_id: person_id,
            person_id: null,
            device_id: null,
            data: accessData,
          };
        }
        phases[phase]!.activity_log! += accessMemberships.length;
        const data = { staffRoleId: roleId(team), name: team };
        const subject = '@persons:["owner@example.test"]';
        const id = `@activity_log:${stable(["job_role.member_added", subject, at, JSON.stringify(data)])}`;
        expected[phase].tables.activity_log!.rows[id] = {
          id,
          at,
          kind: "job_role.member_added",
          subject_kind: "person",
          subject_id: subject,
          person_id: null,
          device_id: null,
          data,
        };
        expected[phase].tables.activity_log!.rows = Object.fromEntries(
          Object.entries(expected[phase].tables.activity_log!.rows).sort(([a], [b]) =>
            a.localeCompare(b),
          ),
        );
        phases[phase]!.activity_log! += 1;
      }
      recomputeMadridHashes(expected[phase]);
      const tables = expected[phase].tables;
      const rows = [
        ...Object.values(tables.zone_day_ranges!.rows).map((range) => ({
          range,
          day: tables.zone_days!.rows[String(range.day_id)]!,
          department: false,
        })),
        ...Object.values(tables.department_day_ranges!.rows).map((range) => ({
          range,
          day: tables.department_days!.rows[String(range.day_id)]!,
          department: true,
        })),
      ].map(({ range, day, department }) => {
        const row = {
          department_id: department ? day.department_id : null,
          zone_id: department ? null : day.zone_id,
          season_id: day.season_id,
          weekday: day.weekday,
          special_day_date_id: day.special_day_date_id,
          period_id: department ? range.period_id : null,
          kind: department ? (range.period_id === null ? "closed" : "period") : range.kind,
          starts_at: range.starts_at,
          ends_at: range.ends_at,
        };
        const id = `@opening_hours:${stable([
          row.department_id,
          row.zone_id,
          row.season_id,
          row.special_day_date_id,
          row.weekday,
          row.starts_at,
        ])}`;
        return [id, { id, ...row }] as const;
      });
      const columns = [
        "id",
        "department_id",
        "zone_id",
        "season_id",
        "weekday",
        "special_day_date_id",
        "kind",
        "period_id",
        "starts_at",
        "ends_at",
      ];
      tables.opening_hours = {
        columns: columns.map((name) => ({
          name,
          type: name === "weekday" ? "INTEGER" : "TEXT",
          notnull: ["id", "kind", "starts_at", "ends_at"].includes(name) ? 1 : 0,
          dflt_value: null,
          pk: name === "id" ? 1 : 0,
        })),
        foreignKeys: [
          [0, 0, "menu_periods", "period_id", "id", "NO ACTION"],
          [0, 1, "menu_periods", "department_id", "department_id", "NO ACTION"],
          [1, 0, "special_day_dates", "special_day_date_id", "id", "CASCADE"],
          [2, 0, "seasons", "season_id", "id", "CASCADE"],
          [3, 0, "floor_zones", "zone_id", "id", "CASCADE"],
          [4, 0, "departments", "department_id", "id", "CASCADE"],
        ].map(([id, seq, table, from, to, on_delete]) => ({
          id: Number(id),
          seq: Number(seq),
          table: String(table),
          from: String(from),
          to: String(to),
          on_delete: String(on_delete),
          on_update: "NO ACTION",
          match: "NONE",
        })),
        rows: Object.fromEntries(rows.sort(([a], [b]) => a.localeCompare(b))),
      };
      delete tables.department_days;
      delete tables.department_day_ranges;
      delete tables.zone_days;
      delete tables.zone_day_ranges;
      expected[phase].tables = byName(tables);
      phases[phase]!.opening_hours =
        phases[phase]!.zone_day_ranges! + phases[phase]!.department_day_ranges!;
      delete phases[phase]!.department_days;
      delete phases[phase]!.department_day_ranges;
      delete phases[phase]!.zone_days;
      delete phases[phase]!.zone_day_ranges;
      phases[phase] = byName(phases[phase]!);

      expected[phase] = madridWithFoldedTables(expected[phase], [
        {
          from: "card_reader_holders",
          into: "card_readers",
          match: { from: "reader_id", into: "id" },
          columns: { device_id: "held_by_device_id" },
        },
      ]);
      const readerTable = expected[phase].tables.card_readers!;
      const holderColumn = readerTable.columns.pop()!;
      holderColumn.notnull = 0;
      readerTable.columns.splice(4, 0, holderColumn);
      readerTable.foreignKeys[0]!.on_delete = "SET NULL";
      delete phases[phase]!.card_reader_holders;

      const profileReaders = expected[phase].tables.device_profile_card_readers!;
      expected[phase] = madridWithFoldedTables(expected[phase], [
        {
          from: "device_made_here_stations",
          into: "devices",
          match: { from: "device_id", into: "id" },
          columns: {},
          collect: { from: "station_id", into: "made_here_station_ids" },
        },
        {
          from: "device_card_readers",
          into: "devices",
          match: { from: "device_id", into: "id" },
          columns: { reader_id: "card_reader_id" },
        },
      ]);
      const deviceTable = expected[phase].tables.devices!;
      const choiceColumn = deviceTable.columns.pop()!;
      choiceColumn.notnull = 0;
      deviceTable.columns.splice(
        deviceTable.columns.findIndex((column) => column.name === "invoice_printer_id") + 1,
        0,
        choiceColumn,
      );
      deviceTable.columns.push({
        name: "invoice_revision",
        type: "INTEGER",
        notnull: 1,
        dflt_value: "0",
        pk: 0,
      });
      for (const row of Object.values(deviceTable.rows)) row.invoice_revision = 0;
      deviceTable.foreignKeys = deviceTable.foreignKeys
        .filter((key) => key.from !== "card_reader_id")
        .map((key) => ({ ...key, id: key.id - 1 }));
      const approvals = expected[phase].tables.device_approved_profiles!;
      approvals.columns.push(
        ...["starting_zone_id", "zone_ids"].map((name) => ({
          name,
          type: "TEXT",
          notnull: 0,
          dflt_value: null,
          pk: 0,
        })),
      );
      approvals.foreignKeys = [
        {
          id: 0,
          seq: 0,
          table: "floor_zones",
          from: "starting_zone_id",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "NO ACTION",
          match: "NONE",
        },
        ...approvals.foreignKeys.map((key) => ({ ...key, id: key.id + 1 })),
      ];
      for (const row of Object.values(approvals.rows)) {
        row.starting_zone_id = null;
        row.zone_ids = null;
      }
      const profileTable = expected[phase].tables.device_profiles!;
      const scopes = expected[phase].tables.device_profile_service_access!;
      const profileZones = expected[phase].tables.device_profile_zones!;
      const scopeByProfile = new Map(
        Object.values(scopes.rows).map((row) => [row.device_profile_id, row]),
      );
      profileTable.columns.splice(
        profileTable.columns.findIndex((column) => column.name === "created_at"),
        0,
        ...["order_department_id", "order_starting_zone_id", "order_zone_ids"].map((name) => ({
          name,
          type: "TEXT",
          notnull: 0,
          dflt_value: null,
          pk: 0,
        })),
      );
      profileTable.foreignKeys = ["starting_zone_id", "department_id"].map((from, id) => ({
        ...scopes.foreignKeys.find((key) => key.from === from)!,
        from: "order_" + from,
        id,
      }));
      for (const row of Object.values(profileTable.rows)) {
        const scope = scopeByProfile.get(row.id);
        row.order_department_id = scope?.department_id ?? null;
        row.order_starting_zone_id = scope?.starting_zone_id ?? null;
        row.order_zone_ids =
          scope === undefined || scope.every_zone === 1
            ? null
            : Object.values(profileZones.rows)
                .filter((link) => link.device_profile_id === row.id)
                .map((link) => link.zone_id)
                .sort();
      }
      delete expected[phase].tables.device_profile_service_access;
      delete expected[phase].tables.device_profile_zones;
      delete phases[phase]!.device_profile_service_access;
      delete phases[phase]!.device_profile_zones;
      profileTable.columns.splice(
        profileTable.columns.findIndex((column) => column.name === "created_at"),
        0,
        { name: "card_readers", type: "TEXT", notnull: 1, dflt_value: "'{}'", pk: 0 },
      );
      for (const row of Object.values(profileTable.rows)) {
        const listed = Object.values(profileReaders.rows)
          .filter((link) => link.device_profile_id === row.id)
          .sort((a, b) => Number(a.position) - Number(b.position));
        row.card_readers =
          listed.length === 0
            ? {}
            : {
                ids: listed.map((link) => link.reader_id),
                defaultId: listed.find((link) => link.is_default === 1)?.reader_id ?? null,
              };
      }
      profileTable.columns.splice(
        profileTable.columns.findIndex(({ name }) => name === "card_readers"),
        0,
        { name: "printer_lists", type: "TEXT", notnull: 1, dflt_value: "'{}'", pk: 0 },
        { name: "kitchen_views", type: "TEXT", notnull: 1, dflt_value: "'{}'", pk: 0 },
      );
      const printerLinks = Object.values(expected[phase].tables.device_profile_printers!.rows);
      const defaultStation = Object.entries(expected[phase].tables.kitchen_stations!.rows).find(
        ([, row]) => row.is_default === 1,
      );
      for (const profile of Object.values(profileTable.rows)) {
        const lists: Record<string, { ids: unknown[]; defaultId: unknown }> = {};
        for (const row of printerLinks
          .filter((row) => row.device_profile_id === profile.id)
          .sort((a, b) => Number(a.position) - Number(b.position))) {
          const list = (lists[String(row.role)] ??= { ids: [], defaultId: null });
          const id = row.printer_id ?? row.page_printer_id;
          list.ids.push(id);
          if (row.is_default === 1) list.defaultId = id;
        }
        profile.printer_lists = lists;
        profile.kitchen_views =
          profile.form_factor === "kds"
            ? { station: { stationIds: [defaultStation![0]], zoneIds: null } }
            : {};
      }
      delete expected[phase].tables.device_profile_printers;
      delete phases[phase]!.device_profile_printers;
      delete expected[phase].tables.device_profile_card_readers;
      delete phases[phase]!.device_made_here_stations;
      delete phases[phase]!.device_card_readers;
      delete phases[phase]!.device_profile_card_readers;

      const warningDepartments = expected[phase].tables.departments!;
      warningDepartments.columns.splice(
        warningDepartments.columns.findIndex((column) => column.name === "needs_clearing"),
        0,
        { name: "no_order_warn_minutes", type: "INTEGER", notnull: 0, dflt_value: "5", pk: 0 },
        { name: "quiet_warn_minutes", type: "INTEGER", notnull: 0, dflt_value: "20", pk: 0 },
      );
      for (const department of Object.values(warningDepartments.rows)) {
        department.no_order_warn_minutes = 5;
        department.quiet_warn_minutes = 20;
      }
      const warningParties = expected[phase].tables.parties!;
      warningParties.columns.splice(
        warningParties.columns.findIndex((column) => column.name === "bill_requested_at") + 1,
        0,
        { name: "no_order_snoozed_until", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "quiet_activity_at", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "quiet_settled_at", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "quiet_snoozed_until", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const party of Object.values(warningParties.rows)) {
        party.no_order_snoozed_until = null;
        party.quiet_activity_at = null;
        party.quiet_settled_at = null;
        party.quiet_snoozed_until = null;
      }

      const posProfiles = expected[phase].tables.device_profiles!;
      posProfiles.columns.splice(
        posProfiles.columns.findIndex(({ name }) => name === "form_factor") + 1,
        0,
        { name: "starter", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      const renamedProfiles: MadridNameChange[] = [];
      for (const [id, row] of Object.entries(posProfiles.rows)) {
        const counter = row.form_factor === "till";
        const waiter = row.form_factor === "phone-portrait";
        row.starter = counter ? "counter" : waiter ? "waiter" : null;
        if (!counter && !waiter) continue;
        row.form_factor = "pos";
        if (phase === "seeded") {
          const department = counter
            ? locale === "en"
              ? "Deli"
              : "Charcutería"
            : locale === "en"
              ? "Restaurant and bar"
              : "Restaurante y bar";
          const startingZone = counter
            ? locale === "en"
              ? "Deli counter"
              : "Mostrador de charcutería"
            : locale === "en"
              ? "Dining room"
              : "Comedor";
          row.order_department_id = `@departments:${stable([department])}`;
          row.order_starting_zone_id = `@floor_zones:${stable([startingZone])}`;
        } else if (waiter) {
          row.order_department_id = null;
          row.order_starting_zone_id = null;
        }
        row.order_zone_ids = null;
        if (waiter || phase === "seeded")
          renamedProfiles.push({
            table: "device_profiles",
            row: id,
            column: "name",
            old: waiter ? "Móvil" : "Mostrador",
            new: waiter
              ? "Camarero"
              : locale === "es"
                ? DEMO_PROFILE_NAMES["Deli till"].es
                : "Deli till",
          });
      }
      if (renamedProfiles.length > 0)
        expected[phase] = madridWithNameChanges(expected[phase], renamedProfiles);
      // The Counter starter, and the demo's live Waiter profiles, may close a bill as paid later.
      for (const row of Object.values(expected[phase].tables.device_profiles!.rows)) {
        if (row.form_factor === "kds")
          row.capabilities = (row.capabilities as string[]).filter((flag) => flag !== "act-as-kds");
        const waiter = phase === "seeded" && row.starter === "waiter" && row.retired_at == null;
        if (row.starter === "counter" || waiter)
          row.capabilities = [...(row.capabilities as string[]), "close-deferred"];
      }

      const staffMenuFold = {
        from: "menu_period_staff_menus",
        into: "menu_periods",
        match: { from: "period_id", into: "id" },
        columns: {},
        collect: { from: "menu_id", into: "staff_menu_ids", orderBy: "display_order" },
      };
      function withPeriodSettings(semantics: CanonicalMadridSemantics) {
        const menuPeriods = semantics.tables.menu_periods!;
        menuPeriods.columns.splice(
          menuPeriods.columns.findIndex((column) => column.name === "staff_menu_ids"),
          0,
          { name: "online_menu", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
          { name: "zone_menus", type: "TEXT", notnull: 1, dflt_value: "'[]'", pk: 0 },
        );
        for (const period of Object.values(menuPeriods.rows)) {
          period.online_menu = null;
          period.zone_menus = [];
        }
        menuPeriods.columns.push({
          name: "last_orders",
          type: "TEXT",
          notnull: 1,
          dflt_value: "'[]'",
          pk: 0,
        });
        const [lunch, kitchen, downstairsBar, upstairsBar] =
          locale === "en"
            ? ["Lunch", "Kitchen", "Downstairs bar prep", "Upstairs bar prep"]
            : ["Comida", "Cocina", "Preparación del bar de abajo", "Preparación del bar de arriba"];
        const station = (name: string, minutes: number) => ({
          kind: "station",
          minutes,
          stationId: `@kitchen_stations:${stable([name])}`,
        });
        for (const period of Object.values(menuPeriods.rows))
          period.last_orders =
            period.name === lunch
              ? [station(kitchen, -30), station(downstairsBar, 60), station(upstairsBar, 60)]
              : [];
        return semantics;
      }
      for (const period of Object.values(expected[phase].tables.menu_periods!.rows))
        period.colour = "blue";
      for (const [table, before, names, value] of [
        ["dining_tables", "needs_clearing_since", ["join_count", "order_code_generation"], 0],
        [
          "dining_tables",
          "needs_clearing_since",
          ["order_code_hash", "calling_at", "on_my_way_at"],
          null,
        ],
        ["floor_zones", "today_business_day", ["table_ordering"], null],
        ["floor_zones", "table_ordering", ["order_device_ids"], null],
        ["departments", "phone_orders", ["order_device_ids"], null],
        ["parties", "bill_requested_at", ["sat_down_at", "allergy_job_at"], null],
        ["parties", "allergy_answer", ["table_joins"], null],
        ["party_tables", "joined_at", ["join_number"], 0],
        ["working_orders", "allergy_answer", ["merged_into_bill_id"], null],
        ["working_order_lines", "list_unit_price_gross", ["phone_id"], null],
      ] as const) {
        const { columns, rows } = expected[phase].tables[table]!;
        columns.splice(
          columns.findIndex((column) => column.name === before),
          0,
          ...names.map((name) => ({
            name,
            type: value === 0 ? "INTEGER" : "TEXT",
            notnull: value === null ? 0 : 1,
            dflt_value: value === 0 ? "0" : null,
            pk: 0,
          })),
        );
        for (const row of Object.values(rows)) for (const name of names) row[name] = value;
      }
      expected[phase].tables.parties!.columns.find(
        (column) => column.name === "opened_by",
      )!.notnull = 0;
      const amendments = expected[phase].tables.order_amendments!;
      amendments.columns.find((column) => column.name === "actor_id")!.notnull = 0;
      const groups = expected[phase].tables.order_groups!;
      groups.columns.find((column) => column.name === "submitted_by")!.notnull = 0;
      for (const [table, before, name] of [
        ["order_groups", "remind_at", "submitted_by_customer"],
        ["parties", "closed_at", "opened_by_customer"],
        ["parties", "merged_into_party_id", "closed_at_day_close"],
        ["parties", "allergy_answered_by", "allergy_answered_by_customer"],
        ["working_orders", "allergy_answered_by", "allergy_answered_by_customer"],
      ] as const) {
        const { columns, rows } = expected[phase].tables[table]!;
        columns.splice(
          columns.findIndex((column) => column.name === before),
          0,
          { name, type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
        );
        for (const row of Object.values(rows)) row[name] = 0;
      }
      expected[phase] = madridWithDroppedColumns(expected[phase], {
        floor_zones: ["display_order"],
      });
      if (phase === "seeded") {
        const periods = madridWithPeriodChanges(expected.seeded, PERIOD_CHANGES[locale]);
        expected.seeded = periods.semantics;
        for (const [name, count] of Object.entries(periods.added)) phases.seeded![name]! += count;
        const terrace = `@floor_zones:${stable([locale === "en" ? "Terrace" : "Terraza"])}`;
        const closureRows = expected.seeded.tables.opening_hours!.rows;
        for (const [oldId, row] of Object.entries(closureRows)) {
          if (row.zone_id !== terrace) continue;
          expect({ kind: row.kind, startsAt: row.starts_at, endsAt: row.ends_at }).toEqual({
            kind: "closed",
            startsAt: "23:00:00",
            endsAt: "00:00:00",
          });
          closureRows[oldId] = { ...row, ends_at: "05:00:00" };
        }
        expected.seeded.tables.opening_hours!.rows = Object.fromEntries(
          Object.entries(closureRows).sort(([a], [b]) => a.localeCompare(b)),
        );
        const shared = SHARED_DRINKS[locale];
        const setMenus = lunchSetMenuChanges(locale, previousPhotoHashes);
        const departmentKeys = [
          locale === "en" ? "Restaurant and bar" : "Restaurante y bar",
          locale === "en" ? "Deli" : "Charcutería",
        ].map((name) => `@departments:${stable([name])}`);
        const deliMenu = `@catalogues:${stable([DELI_MENU[locale]])}`;
        // The old names are these plus "(per kg)" and "(por kg)"; `oldEs` is there where the words differ too.
        const weighedDishNames = JSON.parse(
          await readFile(new URL("weighed-dish-names.json", root), "utf8"),
        ) as [photo: string, en: string, es: string, oldEs?: string][];
        const customerNames = weighedDishNames.map(([photo, en, es, oldEs = es]) => ({
          filename: `${previousPhotoHashes[photo + ".png"]}.webp`,
          from: { en: `${en} (per kg)`, es: `${oldEs} (por kg)` },
          to: { en, es },
        }));
        const declared: MadridSharedOffers = {
          ...shared,
          changed: [
            ...shared.changed,
            ...setMenus.changed,
            ...MADRID_COURSE_DISHES.flatMap(([course, dishes]) =>
              dishes.map((dish) => ({
                table: "products",
                row: madridProduct(
                  dish === "negroni" ? NEGRONI_PHOTO : previousPhotoHashes[dish + ".png"]!,
                ),
                column: "course_id",
                from: null,
                to: courseKey(course),
              })),
            ),
            ...customerNames.flatMap(({ filename, from, to }) => [
              {
                table: "products",
                row: `@products:${stable([filename])}`,
                column: "customer_name",
                from,
                to,
              },
              {
                table: "media_images",
                row: `@media_images:${stable([filename])}`,
                column: "names",
                from,
                to,
              },
            ]),
          ],
          changedOffers: [
            ...shared.changedOffers,
            ...customerNames.map(({ filename, from, to }) => ({
              menuItem: `@menu_items:${stable([deliMenu, `@products:${stable([filename])}`])}`,
              field: "customerName",
              from,
              to,
            })),
          ],
          removed: setMenus.removed,
          setMenus: setMenus.setMenus,
          added: {
            ...shared.added,
            ...setMenus.added,
            sections: [...shared.added.sections!, ...setMenus.added.sections],
            section_members: [...shared.added.section_members!, ...setMenus.added.section_members],
            menu_items: [...shared.added.menu_items!, ...setMenus.added.menu_items],
            menu_version_images: [
              ...shared.added.menu_version_images!,
              ...setMenus.added.menu_version_images,
            ],
          },
        };
        const beforeOffers = madridWithDroppedColumns(
          madridWithPhotos(
            withPeriodSettings(madridWithFoldedTables(expected.seeded, [staffMenuFold])),
          ),
          { products: ["catalogue_id", "name_key", "manual_allergens", "diet", "diet_override"] },
        );
        const counterName = locale === "en" ? "Downstairs bar" : "Bar de abajo";
        const seatingName = locale === "en" ? "Bar seating" : "Mesas del bar";
        const counterId = `@floor_zones:${stable([counterName])}`;
        const seatingId = `@floor_zones:${stable([seatingName])}`;
        const zones = beforeOffers.tables.floor_zones!.rows;
        const counter = zones[counterId]!;
        zones[seatingId] = {
          ...counter,
          id: seatingId,
          name: seatingName,
          department_id: departmentKeys[0]!,
          order_start: null,
          is_counter_default: 0,
        };
        Object.assign(counter, {
          today_business_day: null,
          today_revision: 0,
          today_set_id: null,
          today_layout_revision: 0,
          today_occurrence: null,
        });
        const departments = beforeOffers.tables.departments!.rows;
        for (const zone of Object.values(zones)) {
          zone.order_start ??= departments[String(zone.department_id)]!.order_start;
        }
        beforeOffers.tables.floor_zones!.rows = byName(zones);
        const moved = new Map<unknown, string>();
        const [diningWord, terraceWord, barWord] =
          locale === "en" ? ["Dining", "Terrace", "Bar"] : ["Comedor", "Terraza", "Barra"];
        const namedTable = (label: string) => {
          const [, zone, number] = /^([TB]?)(\d)$/.exec(label)!;
          const word = zone === "T" ? terraceWord : zone === "B" ? barWord : diningWord;
          return { label: `${word} ${number}`, short_name: `${word[0]}${number}` };
        };
        const movedSeats: Record<string, { x: number; y: number }> = {
          [`${barWord} 2`]: { x: 22, y: 59 },
          [`${barWord} 3`]: { x: 19, y: 65 },
        };
        for (const [name, columns] of [
          ["floor_plan_tables", ["zone_id", "label"]],
          ["dining_tables", ["zone_id", "label"]],
          ["floor_plans", ["zone_id", "set_id"]],
          ["floor_plan_placements", ["plan_id", "plan_table_id"]],
          ["floor_reset_tables", ["zone_id", "table_id"]],
        ] as const) {
          const table = beforeOffers.tables[name]!;
          const replaced = Object.entries(table.rows).map(([id, row]) => {
            const update = { ...row };
            if (row.zone_id === counterId) update.zone_id = seatingId;
            if (
              name === "floor_plan_tables" ||
              name === "dining_tables" ||
              name === "floor_reset_tables"
            ) {
              Object.assign(update, namedTable(String(row.label)));
            }
            if (name === "dining_tables")
              update.short_name_key = String(update.short_name).toLowerCase();
            for (const column of ["plan_table_id", "plan_id", "table_id"]) {
              const reference = moved.get(row[column]);
              if (reference !== undefined) update[column] = reference;
            }
            const newId = `@${name}:${stable(columns.map((column) => update[column]))}`;
            if (id === newId) return [id, row] as const;
            moved.set(id, newId);
            const label =
              name === "floor_plan_placements"
                ? beforeOffers.tables.floor_plan_tables!.rows[String(update.plan_table_id)]?.label
                : update.label;
            const seat = movedSeats[String(label)];
            if (seat !== undefined) {
              if (name === "dining_tables") {
                update.today_x = seat.x;
                update.today_y = seat.y;
              } else if (name === "floor_plan_placements" || name === "floor_reset_tables") {
                Object.assign(update, seat);
              }
            }
            return [newId, { ...update, id: newId }] as const;
          });
          table.rows = byName(Object.fromEntries(replaced));
        }
        phases.seeded!.floor_zones! += 1;
        const { semantics, added, removed } = madridWithSharedOffers(
          madridWithDroppedColumns(beforeOffers, { departments: ["order_start"] }),
          historicalSeeded,
          declared,
        );
        expected.seeded = semantics;
        for (const [name, count] of Object.entries(added)) phases.seeded![name]! += count;
        for (const [name, count] of Object.entries(removed)) phases.seeded![name]! -= count;
      } else {
        expected[phase] = madridWithDroppedColumns(expected[phase], {
          departments: ["order_start"],
        });
      }
      expected[phase] = madridWithRenamedTables(expected[phase], { catalogues: "menus" });
      expected[phase] = madridWithDroppedColumns(expected[phase], {
        products: ["catalogue_id", "name_key", "manual_allergens", "diet", "diet_override"],
      });
      phases[phase]!.menus = phases[phase]!.catalogues!;
      delete phases[phase]!.catalogues;
      phases[phase] = Object.fromEntries(
        Object.entries(phases[phase]!).sort(([a], [b]) => a.localeCompare(b)),
      );
      expected[phase] = madridWithProductUnits(expected[phase]);
      expected[phase] = madridWithOptionDefaults(expected[phase]);
      delete phases[phase]!.product_units;
      expected[phase] = madridWithFoldedTables(expected[phase], [
        {
          from: "menu_details",
          into: "menus",
          match: { from: "menu_id", into: "id" },
          columns: {
            till_order: "home_order",
          },
        },
        {
          from: "category_details",
          into: "categories",
          match: { from: "category_id", into: "id" },
          columns: { parent_id: "parent_id", color: "color" },
        },
      ]);
      for (const row of Object.values(expected[phase].tables.categories!.rows))
        row.color = namedDemoColour(row.color);
      expected[phase] = madridWithDroppedColumns(expected[phase], { menus: ["version"] });
      const menus = expected[phase].tables.menus!;
      menus.columns.find((column) => column.name === "home_order")!.dflt_value = "'home_first'";
      menus.columns.push(
        { name: "online_enabled", type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
        { name: "online_address", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        { name: "online_photos", type: "TEXT", notnull: 1, dflt_value: "'large'", pk: 0 },
        { name: "customer_menu_style_id", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
        {
          name: "customer_print_preferences",
          type: "TEXT",
          notnull: 1,
          dflt_value: `'${JSON.stringify(menuCustomerDefaults.customer_print_preferences)}'`,
          pk: 0,
        },
        { name: "kind", type: "TEXT", notnull: 1, dflt_value: "'menu'", pk: 0 },
        { name: "set_price", type: "INTEGER", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(menus.rows)) {
        Object.assign(
          row,
          row.kind === "set_menu" ? setMenuCustomerDefaults : menuCustomerDefaults,
        );
      }
      menus.foreignKeys.push({
        id: 0,
        seq: 0,
        table: "customer_menu_styles",
        from: "customer_menu_style_id",
        to: "id",
        on_update: "NO ACTION",
        on_delete: "RESTRICT",
        match: "NONE",
      });
      const styleName = STARTER_CUSTOMER_MENU_STYLE_NAMES.Default.es;
      const styleId = `@customer_menu_styles:${stable([styleName])}`;
      expected[phase].tables.customer_menu_styles = {
        ...structuredClone(canonical[phase].tables.customer_menu_styles!),
        rows:
          phase === "before"
            ? {}
            : {
                [styleId]: {
                  id: styleId,
                  name: styleName,
                  name_key: styleName.toLowerCase(),
                  is_default: 1,
                  appearance: {},
                  logo_image: null,
                  heading_font_hash: null,
                  text_font_hash: null,
                  updated_at: "2026-10-08T10:00:00.000Z",
                },
              },
      };
      phases[phase]!.customer_menu_styles = phase === "before" ? 0 : 1;
      expected[phase].tables.media_fonts = {
        columns: [
          { name: "hash", type: "TEXT", notnull: 1, dflt_value: null, pk: 1 },
          { name: "name", type: "TEXT", notnull: 1, dflt_value: null, pk: 0 },
          { name: "bytes", type: "BLOB", notnull: 1, dflt_value: null, pk: 0 },
        ],
        foreignKeys: [],
        rows: {},
      };
      phases[phase]!.media_fonts = 0;
      const tipColumn = (name: string, pk: number, notnull = 1) => ({
        name,
        type: "TEXT",
        notnull,
        dflt_value: null,
        pk,
      });
      const departmentKey = (id: number) => ({
        ...personKey("department_id", id),
        table: "departments",
      });
      const diary = expected[phase].tables.bookings!;
      diary.columns.splice(
        1,
        0,
        ...["department_id", "business_day", "arrives_at", "until_at"].map((name) =>
          tipColumn(name, 0),
        ),
        { ...tipColumn("until_set", 0), type: "INTEGER", dflt_value: "false" },
      );
      diary.foreignKeys.push({ ...departmentKey(3), on_delete: "NO ACTION" });
      diary.columns.splice(
        diary.columns.findIndex((column) => column.name === "table_id"),
        2,
        { ...tipColumn("chosen_by", 0), dflt_value: "'person'" },
        tipColumn("wanted_zone_id", 0, 0),
      );
      const wantedZone = diary.foreignKeys.find((key) => key.from === "table_id")!;
      wantedZone.from = "wanted_zone_id";
      wantedZone.table = "floor_zones";
      const creator = diary.columns.findIndex((column) => column.name === "created_by");
      diary.columns[creator]!.notnull = 0;
      diary.columns.splice(
        creator,
        0,
        { ...tipColumn("source", 0), dflt_value: "'staff'" },
        ...["email", "language", "allergens"].map((name) => tipColumn(name, 0, 0)),
        { ...tipColumn("open_ended", 0), type: "INTEGER", dflt_value: "false" },
        tipColumn("asks", 0, 0),
        { ...tipColumn("asks_limit", 0, 0), type: "INTEGER" },
        tipColumn("answered_by", 0, 0),
      );
      for (const key of diary.foreignKeys) if (key.id >= 2) key.id++;
      diary.foreignKeys.splice(2, 0, personKey("answered_by", 2));
      const types: CanonicalMadridSemantics["tables"][string] = {
        columns: [
          tipColumn("id", 1),
          tipColumn("department_id", 0),
          tipColumn("name", 0),
          { ...tipColumn("seats", 0), type: "INTEGER" },
          { ...tipColumn("lost_per_side", 0), type: "INTEGER" },
        ],
        foreignKeys: [{ ...departmentKey(0), on_delete: "NO ACTION" }],
        rows: {},
      };
      const masters = expected[phase].tables.floor_plan_tables!;
      masters.columns.splice(4, 0, tipColumn("type_id", 0, 0));
      masters.foreignKeys.push({
        ...personKey("type_id", 2),
        table: "table_types",
        on_delete: "NO ACTION",
      });
      const zones = expected[phase].tables.floor_zones!.rows;
      for (const [departmentId, dept] of Object.entries(expected[phase].tables.departments!.rows)) {
        const deli = dept.dining === "takeaway";
        const sizes = phase === "seeded" && !deli ? [2, 4, 6, 8] : [2, 4, 6];
        for (const seats of sizes) {
          const pattern =
            (deli || seats === 8) && locale === "en"
              ? "Table for N"
              : STARTER_TABLE_NAMES["Table for N"].es;
          const name = pattern.replace("N", String(seats));
          const id = `@table_types:${stable([departmentId, name])}`;
          types.rows[id] = {
            id,
            department_id: departmentId,
            name,
            seats,
            lost_per_side: seats === 2 ? 0 : 1,
          };
          for (const row of Object.values(masters.rows)) {
            if (zones[String(row.zone_id)]!.department_id === departmentId && row.seats === seats)
              row.type_id = id;
          }
        }
      }
      types.rows = byName(types.rows);
      expected[phase].tables.table_types = types;
      phases[phase]!.table_types = phase === "before" ? 0 : phase === "provisioned" ? 3 : 7;
      expected[phase].tables.tip_rules = {
        columns: [tipColumn("department_id", 1), tipColumn("starts_on", 2), tipColumn("method", 0)],
        foreignKeys: [departmentKey(0)],
        rows: {},
      };
      expected[phase].tables.tip_members = {
        columns: [
          tipColumn("department_id", 1),
          tipColumn("person_id", 2),
          tipColumn("starts_on", 3),
          tipColumn("ends_before", 0, 0),
        ],
        foreignKeys: [personKey("person_id", 0), departmentKey(1)],
        rows: {},
      };
      expected[phase].tables.tip_assignments = {
        columns: [tipColumn("entry_id", 1), tipColumn("changes", 0)],
        foreignKeys: [{ ...personKey("entry_id", 0), table: "time_entries" }],
        rows: {},
      };
      expected[phase].tables.tip_openings = {
        columns: [
          tipColumn("department_id", 2),
          tipColumn("business_day", 1),
          tipColumn("ranges", 0, 0),
        ],
        foreignKeys: [departmentKey(0)],
        rows: {},
      };
      const employments = expected[phase].tables.employments!;
      employments.columns = employments.columns.filter(
        ({ name }) => !["contracted_minutes_per_week", "contract_type", "pay_rate"].includes(name),
      );
      const createdBy = tipColumn("created_by_person_id", 0, 0);
      const countColumn = (name: string, dflt_value: string | null = null) => ({
        ...tipColumn(name, 0),
        type: "INTEGER",
        dflt_value,
      });
      const workTables: Record<string, CanonicalMadridSemantics["tables"][string]> = {
        rule_profiles: {
          columns: [
            tipColumn("id", 1),
            tipColumn("name", 0),
            tipColumn("name_folded", 0),
            countColumn("revision", "1"),
            tipColumn("created_at", 0),
          ],
          foreignKeys: [],
          rows: {},
        },
        rule_profile_versions: {
          columns: [
            tipColumn("id", 1),
            tipColumn("profile_id", 0),
            tipColumn("starts_on", 0),
            tipColumn("figures", 0),
            createdBy,
            tipColumn("created_at", 0),
          ],
          foreignKeys: [
            personKey("created_by_person_id", 0),
            { ...personKey("profile_id", 1), table: "rule_profiles" },
          ],
          rows: {},
        },
        employment_terms: {
          columns: [
            tipColumn("id", 1),
            tipColumn("employment_id", 0),
            tipColumn("starts_on", 0),
            countColumn("full_time"),
            countColumn("minutes_per_week"),
            tipColumn("profile_id", 0, 0),
            tipColumn("pay_unit", 0, 0),
            { ...countColumn("pay_amount"), notnull: 0 },
            { ...countColumn("payments_per_year"), notnull: 0 },
            { ...countColumn("extra_hour_pay"), notnull: 0 },
            { ...countColumn("social_security_rate"), notnull: 0 },
            countColumn("pay_to_check", "false"),
            { ...tipColumn("differences", 0), dflt_value: "'{}'" },
            createdBy,
            tipColumn("created_at", 0),
          ],
          foreignKeys: [
            personKey("created_by_person_id", 0),
            { ...personKey("profile_id", 1), table: "rule_profiles" },
            { ...personKey("employment_id", 2), table: "employments" },
          ],
          rows: {},
        },
        contract_revisions: {
          columns: [tipColumn("person_id", 1), countColumn("revision")],
          foreignKeys: [personKey("person_id", 0)],
          rows: {},
        },
        before_waitron: {
          columns: [
            tipColumn("id", 1),
            tipColumn("employment_id", 0),
            tipColumn("count_from", 0, 0),
            { ...countColumn("worked_minutes"), notnull: 0 },
            { ...countColumn("holiday_days"), notnull: 0 },
            { ...countColumn("owed_minutes"), notnull: 0 },
            tipColumn("owed_by", 0, 0),
            createdBy,
            tipColumn("created_at", 0),
          ],
          foreignKeys: [
            personKey("created_by_person_id", 0),
            { ...personKey("employment_id", 1), table: "employments" },
          ],
          rows: {},
        },
        payroll_additions: {
          columns: [
            tipColumn("id", 1),
            tipColumn("employment_id", 0),
            tipColumn("month", 0),
            tipColumn("kind", 0),
            { ...countColumn("minutes"), notnull: 0 },
            { ...countColumn("days"), notnull: 0 },
            { ...countColumn("holiday_year"), notnull: 0 },
            countColumn("answers_question", "false"),
            tipColumn("removed_at", 0, 0),
            tipColumn("removed_by_person_id", 0, 0),
            createdBy,
            tipColumn("created_at", 0),
          ],
          foreignKeys: [
            personKey("created_by_person_id", 0),
            personKey("removed_by_person_id", 1),
            { ...personKey("employment_id", 2), table: "employments" },
          ],
          rows: {},
        },
        time_off_choices: {
          columns: [
            tipColumn("id", 1),
            tipColumn("employment_id", 0),
            tipColumn("month", 0),
            createdBy,
            tipColumn("created_at", 0),
          ],
          foreignKeys: [
            personKey("created_by_person_id", 0),
            { ...personKey("employment_id", 1), table: "employments" },
          ],
          rows: {},
        },
        balance_corrections: {
          columns: [
            tipColumn("id", 1),
            tipColumn("employment_id", 0),
            tipColumn("side", 0),
            countColumn("from_amount"),
            countColumn("to_amount"),
            { ...countColumn("holiday_year"), notnull: 0 },
            tipColumn("take_by", 0, 0),
            tipColumn("reason", 0),
            createdBy,
            tipColumn("created_at", 0),
          ],
          foreignKeys: [
            personKey("created_by_person_id", 0),
            { ...personKey("employment_id", 1), table: "employments" },
          ],
          rows: {},
        },
        payroll_months: {
          columns: [
            tipColumn("employment_id", 1),
            tipColumn("month", 2),
            tipColumn("closure_id", 0),
            tipColumn("allowance_by_date", 0),
            countColumn("extra_part_time_minutes"),
            countColumn("extra_full_time_minutes"),
            countColumn("changes_part_time_minutes"),
            countColumn("changes_full_time_minutes"),
            tipColumn("created_at", 0),
          ],
          foreignKeys: [
            { ...personKey("closure_id", 0), table: "pay_period_closures" },
            { ...personKey("employment_id", 1), table: "employments" },
          ],
          rows: {},
        },
        person_limits: {
          columns: [
            tipColumn("id", 1),
            tipColumn("person_id", 0),
            tipColumn("kind", 0),
            tipColumn("weekdays", 0),
            tipColumn("starts_at", 0, 0),
            tipColumn("ends_at", 0, 0),
            tipColumn("from_date", 0, 0),
            tipColumn("until_date", 0, 0),
            createdBy,
            tipColumn("created_at", 0),
          ],
          foreignKeys: [personKey("created_by_person_id", 0), personKey("person_id", 1)],
          rows: {},
        },
      };
      Object.assign(expected[phase].tables, workTables);
      for (const name of Object.keys(workTables)) phases[phase]![name] = 0;
      phases[phase]!.tip_assignments = 0;
      phases[phase]!.tip_openings = 0;
      phases[phase]!.tip_rules = 0;
      phases[phase]!.tip_members = 0;

      delete phases[phase]!.menu_details;
      delete phases[phase]!.category_details;
      expected[phase] = madridWithSectionColumns(expected[phase]);
      expected[phase] = madridWithMenuReleases(expected[phase]);
      for (const [tableName, column] of [
        ["menu_versions", "created_by"],
        ["menu_releases", "cancelled_by"],
      ] as const) {
        const table = expected[phase].tables[tableName]!;
        table.foreignKeys = [
          personKey(column, 0),
          ...table.foreignKeys.map((key) => ({ ...key, id: key.id + 1 })),
        ];
      }
      for (const row of Object.values(expected[phase].tables.menu_versions!.rows)) {
        expect(row.created_by).toBe("demo-seed");
        row.created_by = '@persons:["owner@example.test"]';
      }
      phases[phase]!.menu_releases =
        phases[phase]!.menu_publications! + phases[phase]!.menu_scheduled_publications!;
      delete phases[phase]!.menu_publications;
      delete phases[phase]!.menu_scheduled_publications;
      phases[phase] = byName(phases[phase]!);

      if (phase !== "seeded")
        expected[phase] = withPeriodSettings(
          madridWithFoldedTables(expected[phase], [staffMenuFold]),
        );
      delete phases[phase]!.menu_period_staff_menus;

      for (const table of ["payment_resolutions", "payment_holds", "payment_hold_outcomes"]) {
        expect(expected[phase].tables[table]!.rows).toEqual({});
        delete phases[phase]![table];
      }
      expected[phase] = madridWithFoldedTables(expected[phase], [
        {
          from: "payment_hold_outcomes",
          into: "payment_holds",
          match: { from: "hold_id", into: "id" },
          columns: {
            outcome: "outcome",
            note: "note",
            person_id: "person_id",
            recorded_at: "recorded_at",
          },
        },
        {
          from: "payment_resolutions",
          into: "payments",
          match: { from: "payment_id", into: "id" },
          columns: {
            outcome: "resolution_outcome",
            cancelled_at_provider: "resolution_cancelled_at_provider",
            provider_status: "resolution_provider_status",
            person_id: "resolved_by",
            resolved_at: "resolved_at",
          },
        },
        {
          from: "payment_holds",
          into: "payments",
          match: { from: "payment_id", into: "id" },
          columns: {
            provider_amount: "hold_provider_amount",
            found_at: "held_at",
            outcome: "hold_outcome",
            note: "hold_note",
            person_id: "hold_decided_by",
            recorded_at: "hold_decided_at",
          },
        },
      ]);
      const paymentTable = expected[phase].tables.payments!;
      for (const column of paymentTable.columns.slice(-11)) column.notnull = 0;
      paymentTable.columns.push({
        name: "requested_by",
        type: "TEXT",
        notnull: 0,
        dflt_value: null,
        pk: 0,
      });
      for (const row of Object.values(paymentTable.rows)) row.requested_by = null;
      paymentTable.columns.splice(
        paymentTable.columns.findIndex((column) => column.name === "settled_at") + 1,
        0,
        { name: "provider_checkout_started_at", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(paymentTable.rows)) row.provider_checkout_started_at = null;
      expected[phase].tables.persons!.columns.find(
        (column) => column.name === "display_name_folded",
      )!.notnull = 1;
      const actions = expected[phase].tables.account_actions!;
      for (const column of actions.columns) {
        if (column.name === "code_hash" || column.name === "code_expires_at") column.notnull = 1;
      }
      actions.columns = actions.columns.filter((column) => column.name !== "target_email");
      for (const row of Object.values(actions.rows)) delete row.target_email;
      for (const name of ["till_sessions", "dashboard_sessions"]) {
        const table = expected[phase].tables[name]!;
        table.foreignKeys = [
          personKey("person_id", 0),
          ...table.foreignKeys.map((key) => ({ ...key, id: key.id + 1 })),
        ];
      }
      const tillSessions = expected[phase].tables.till_sessions!;
      tillSessions.columns.push({
        name: "account_expires_at",
        type: "TEXT",
        notnull: 0,
        dflt_value: null,
        pk: 0,
      });
      for (const row of Object.values(tillSessions.rows)) row.account_expires_at = null;
      const refundTable = expected[phase].tables.payment_refunds!;
      refundTable.foreignKeys = [
        personKey("authorized_by", 0),
        ...refundTable.foreignKeys.map((key) => ({ ...key, id: key.id + 1 })),
      ];
      expected[phase].tables = byName(expected[phase].tables);

      paymentTable.foreignKeys = [
        personKey("hold_decided_by", 0),
        personKey("resolved_by", 1),
        ...paymentTable.foreignKeys.map((key) => ({
          ...key,
          id: key.id + (key.from === "device_id" ? 3 : 2),
        })),
        personKey("requested_by", paymentTable.foreignKeys.length + 1),
      ];
      paymentTable.foreignKeys.sort((a, b) => a.id - b.id);

      const ticketTable = expected[phase].tables.ticket_items!;
      ticketTable.columns.splice(
        ticketTable.columns.findIndex((column) => column.name === "queued_at"),
        0,
        { name: "move_count", type: "INTEGER", notnull: 1, dflt_value: "0", pk: 0 },
      );
      for (const row of Object.values(ticketTable.rows)) row.move_count = 0;
      ticketTable.columns.push({
        name: "hold_paper_queued",
        type: "INTEGER",
        notnull: 1,
        dflt_value: "false",
        pk: 0,
      });
      for (const row of Object.values(ticketTable.rows)) row.hold_paper_queued = 0;

      const kitchenJobs = expected[phase].tables.kitchen_print_jobs!;
      kitchenJobs.columns.push({
        name: "correction_slip",
        type: "INTEGER",
        notnull: 1,
        dflt_value: "false",
        pk: 0,
      });
      for (const row of Object.values(kitchenJobs.rows)) row.correction_slip = 0;

      const deliveriesTable = expected[phase].tables.invoice_deliveries!;
      deliveriesTable.foreignKeys.splice(2, 0, {
        ...personKey("person_id", 2),
        on_delete: "NO ACTION",
      });
      deliveriesTable.foreignKeys = deliveriesTable.foreignKeys.map((key, id) => ({ ...key, id }));
      expected[phase] = madridWithDroppedColumns(expected[phase], {
        invoice_deliveries: [
          "attempts",
          "next_attempt_at",
          "claim_token_hash",
          "claimed_by",
          "claimed_agent_id",
          "claimed_at",
          "printer_hold",
        ],
      });
      const printJobsTable = expected[phase].tables.print_jobs!;
      const payload = printJobsTable.columns.find((column) => column.name === "payload");
      expect(payload?.notnull, `${phase}/print_jobs/payload was required`).toBe(1);
      payload!.notnull = 0;
      for (const [anchor, names] of [
        ["payload", ["reprint_document"]],
        [
          "receipt_copy",
          [
            "page_document",
            "page_language",
            "page_designation",
            "handed_over_by",
            "handed_over_at",
          ],
        ],
        ["last_error", ["next_attempt_at"]],
        ["claimed_at", ["printer_hold"]],
      ] as const) {
        const index = printJobsTable.columns.findIndex((column) => column.name === anchor);
        expect(index, `${phase}/print_jobs/${anchor} anchor`).toBeGreaterThanOrEqual(0);
        printJobsTable.columns.splice(
          index + 1,
          0,
          ...names.map((name) => ({
            name,
            type: "TEXT",
            notnull: 0,
            dflt_value: null,
            pk: 0,
          })),
        );
        for (const row of Object.values(printJobsTable.rows)) {
          for (const name of names) row[name] = null;
        }
      }
      printJobsTable.foreignKeys.splice(2, 0, personKey("handed_over_by", 2));
      printJobsTable.foreignKeys = printJobsTable.foreignKeys.map((key, id) => ({ ...key, id }));
      printJobsTable.columns.push({
        name: "tender_refund_id",
        type: "TEXT",
        notnull: 0,
        dflt_value: null,
        pk: 0,
      });
      for (const row of Object.values(printJobsTable.rows)) row.tender_refund_id = null;
      printJobsTable.columns.push({
        name: "printout_kind",
        type: "TEXT",
        notnull: 0,
        dflt_value: null,
        pk: 0,
      });
      for (const row of Object.values(printJobsTable.rows)) row.printout_kind = null;
      for (const name of ["last_delivery_failure", "last_delivery_failure_at"]) {
        printJobsTable.columns.push({ name, type: "TEXT", notnull: 0, dflt_value: null, pk: 0 });
        for (const row of Object.values(printJobsTable.rows)) row[name] = null;
      }
      printJobsTable.foreignKeys = [
        {
          id: 0,
          seq: 0,
          table: "refunds",
          from: "tender_refund_id",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "NO ACTION",
          match: "NONE",
        },
        ...printJobsTable.foreignKeys.map((key) => ({ ...key, id: key.id + 1 })),
      ];

      for (const [name, columns] of [
        ["adjustments", ["credited_to", "approved_by", "requested_by"]],
        ["bill_payments", ["attested_by", "requested_by"]],
        ["department_transfer_requests", ["resolved_by", "sender_id"]],
        ["line_service_cancellations", ["actor_id"]],
        ["order_amendments", ["actor_id"]],
        ["order_drafts", ["owner_id"]],
        ["order_groups", ["submitted_by", "fired_by"]],
      ] as const) {
        const table = expected[phase].tables[name]!;
        table.foreignKeys = [
          ...columns.map(personKey),
          ...table.foreignKeys.map((key) => ({ ...key, id: key.id + columns.length })),
        ];
      }
      const cancellations = expected[phase].tables.line_service_cancellations!;
      expect(cancellations.rows).toEqual({});
      cancellations.columns.find((column) => column.name === "actor_id")!.notnull = 0;
      cancellations.columns.push({
        name: "by_close",
        type: "INTEGER",
        notnull: 1,
        dflt_value: "false",
        pk: 0,
      });
      const billPayments = expected[phase].tables.bill_payments!;
      billPayments.columns.find((column) => column.name === "requested_by")!.notnull = 0;
      billPayments.columns.splice(
        billPayments.columns.findIndex((column) => column.name === "tip") + 1,
        0,
        { name: "held", type: "INTEGER", notnull: 1, dflt_value: "0", pk: 0 },
      );
      for (const row of Object.values(billPayments.rows)) row.held = 0;
      billPayments.columns.splice(
        billPayments.columns.findIndex((column) => column.name === "requested_by") + 1,
        0,
        { name: "waiter_float_id", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      billPayments.foreignKeys.push({
        id: billPayments.foreignKeys.length,
        seq: 0,
        table: "waiter_floats",
        from: "waiter_float_id",
        to: "id",
        on_update: "NO ACTION",
        on_delete: "RESTRICT",
        match: "NONE",
      });
      for (const row of Object.values(billPayments.rows)) row.waiter_float_id = null;
      for (const [table, after, names] of [
        [expected[phase].tables.payments!, "reconcile_remediated_at", ["reader_dispatched_at"]],
        [expected[phase].tables.payments!, "external_ref", ["checkout_id", "cancel_requested_at"]],
        [billPayments, "submission_id", ["phone_id"]],
        [billPayments, "attestation_note", ["receipt_email"]],
        [
          billPayments,
          "failed_at",
          ["reader_choice", "reader_chosen_by", "reader_chosen_at", "reader_checked_at"],
        ],
      ] as const) {
        table.columns.splice(
          table.columns.findIndex((column) => column.name === after) + 1,
          0,
          ...names.map((name) => ({ name, type: "TEXT", notnull: 0, dflt_value: null, pk: 0 })),
        );
        for (const row of Object.values(table.rows)) {
          for (const name of names) row[name] = null;
        }
      }
      billPayments.foreignKeys.splice(3, 0, personKey("reader_chosen_by", 3));
      billPayments.foreignKeys = billPayments.foreignKeys.map((key, id) => ({ ...key, id }));
      const adjustmentKeys = expected[phase].tables.adjustments!;
      adjustmentKeys.foreignKeys = [
        {
          id: 0,
          seq: 0,
          table: "adjustments",
          from: "reapplies_adjustment_id",
          to: "id",
          on_update: "NO ACTION",
          on_delete: "RESTRICT",
          match: "NONE",
        },
        ...adjustmentKeys.foreignKeys.map((key) => ({ ...key, id: key.id + 1 })),
      ];

      expect(phases[phase]!.refunds).toBe(0);
      const stamp = expected[phase].tables.deployment!;
      stamp.columns.splice(
        stamp.columns.findIndex((column) => column.name === "stamped_at"),
        0,
        { name: "practice", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(stamp.rows)) row.practice = "demo";
      const refundColumns = expected[phase].tables.refunds!.columns;
      for (const name of ["authorized_by", "requested_by"]) {
        refundColumns.find((column) => column.name === name)!.notnull = 0;
      }
      expect(phases[phase]!.bill_payment_refunds).toBe(0);
      delete phases[phase]!.bill_payment_refunds;

      if (phase !== "seeded") expected[phase] = madridWithPhotos(expected[phase]);
      const themes = expected[phase].tables.custom_themes!;
      for (const name of ["logo_dark_image", "logo_light_image"]) {
        themes.columns.splice(-1 - themes.foreignKeys.length, 0, {
          name,
          type: "TEXT",
          notnull: 0,
          dflt_value: null,
          pk: 0,
        });
        themes.foreignKeys.push({
          id: themes.foreignKeys.length,
          seq: 0,
          table: "media_images",
          from: name,
          to: "filename",
          on_update: "NO ACTION",
          on_delete: "RESTRICT",
          match: "NONE",
        });
      }
      phases[phase]!.media_blobs = Object.keys(expected[phase].tables.media_blobs!.rows).length;
      delete phases[phase]!.media_image_data;
      delete phases[phase]!.media_image_blobs;
      delete phases[phase]!.media_image_edits;
      const retainedOrders = expected[phase].tables.working_orders!;
      retainedOrders.columns = retainedOrders.columns.filter(
        (column) => column.name !== "payment_attempt_at",
      );
      for (const row of Object.values(retainedOrders.rows)) delete row.payment_attempt_at;
      retainedOrders.columns.push({
        name: "kitchen_ticketed",
        type: "INTEGER",
        notnull: 1,
        dflt_value: "false",
        pk: 0,
      });
      const ticketLines = new Set(
        Object.values(ticketTable.rows).map((row) => row.working_order_line_id),
      );
      const ticketBills = new Set(
        Object.values(expected[phase].tables.working_order_lines!.rows)
          .filter((row) => ticketLines.has(row.id))
          .map((row) => row.working_order_id),
      );
      for (const row of Object.values(retainedOrders.rows))
        row.kitchen_ticketed = ticketBills.has(row.id) ? 1 : 0;
      retainedOrders.columns.splice(
        retainedOrders.columns.findIndex((column) => column.name === "before_restore") + 1,
        0,
        { name: "copied_fingerprint", type: "TEXT", notnull: 0, dflt_value: null, pk: 0 },
      );
      for (const row of Object.values(retainedOrders.rows)) row.copied_fingerprint = null;
      const parking = ["parked_at", "parked_by"];
      retainedOrders.columns.splice(
        retainedOrders.columns.findIndex((column) => column.name === "opened_at"),
        0,
        { name: "unplaced", type: "INTEGER", notnull: 1, dflt_value: "false", pk: 0 },
        ...parking.map((name) => ({ name, type: "TEXT", notnull: 0, dflt_value: null, pk: 0 })),
      );
      for (const row of Object.values(retainedOrders.rows)) {
        row.unplaced = 0;
        for (const name of parking) row[name] = null;
      }
      for (const key of retainedOrders.foreignKeys) if (key.id >= 3) key.id++;
      retainedOrders.foreignKeys.splice(3, 0, personKey("parked_by", 3));
      for (const key of retainedOrders.foreignKeys) if (key.id >= 6) key.id++;
      retainedOrders.foreignKeys.splice(6, 0, {
        id: 6,
        seq: 0,
        table: "working_orders",
        from: "merged_into_bill_id",
        to: "id",
        on_update: "NO ACTION",
        on_delete: "NO ACTION",
        match: "NONE",
      });
      // Every top-level product has one takeaway rate from the beginning of time: the deli's cheeses
      // 4%, the drinks it lists 21%, and the rest the area's 10%.
      const takeawayRates = expected[phase].tables.product_takeaway_vat_rates!;
      const ownRates = new Map<unknown, number>([
        ...CHEESE_PRODUCTS.map((product) => [product, 400] as const),
        ...Object.values(DRINK_IMAGES).map(
          (image) => [`@products:${stable([image])}`, 2100] as const,
        ),
      ]);
      for (const product of Object.values(expected[phase].tables.products!.rows)) {
        if (product.parent_id !== null) continue;
        const id = `@product_takeaway_vat_rates:${stable([product.id, null])}`;
        const rate = ownRates.get(product.id) ?? 1000;
        takeawayRates.rows[id] = { id, product_id: product.id, starts_on: null, rate };
      }
      phases[phase]!.product_takeaway_vat_rates = Object.keys(takeawayRates.rows).length;
      // Setup opens the venue 10:00 to 24:00 every day; the demo then paints its own weeks.
      if (phase === "provisioned") {
        const hours = expected.provisioned.tables.opening_hours!;
        const starter = Object.values(hours.rows);
        expect(starter).toHaveLength(20);
        hours.rows = {};
        for (const row of starter) {
          expect([row.starts_at, row.ends_at]).toEqual(["09:00:00", "17:00:00"]);
          for (const weekday of [0, 1, 2, 3, 4, 5, 6]) {
            const id = `@opening_hours:${stable([
              row.department_id,
              row.zone_id,
              row.season_id,
              row.special_day_date_id,
              weekday,
              "10:00:00",
            ])}`;
            const ends = { starts_at: "10:00:00", ends_at: "00:00:00" };
            hours.rows[id] = { ...row, id, weekday, ...ends };
          }
        }
        phases.provisioned!.opening_hours = 28;
      }

      phases[phase] = byName(phases[phase]!);
      if (phase === "seeded")
        for (const [name, count] of Object.entries(workRows)) {
          expect(expected.seeded.tables[name]!.rows).toEqual({});
          expected.seeded.tables[name]!.rows = work[name]!;
          phases.seeded![name] = count;
        }
      expect(Object.keys(canonical[phase].tables)).toEqual(Object.keys(expected[phase].tables));
      expect(Object.keys(canonical[phase].tables)).toEqual(Object.keys(phases[phase]!));
      for (const [name, actual] of Object.entries(canonical[phase].tables)) {
        expect(Object.keys(actual.rows).length, `${phase}/${name} row count`).toBe(
          phases[phase]![name],
        );
        expect(actual, `${phase}/${name}`).toEqual(expected[phase].tables[name]);
      }
    }
    const changes: Record<string, { added: string[]; changed: string[]; deleted: string[] }> = {};
    for (const [name, table] of Object.entries(canonical.seeded.tables)) {
      const before = canonical.provisioned.tables[name]!.rows;
      const after = table.rows;
      const delta = {
        added: Object.keys(after).filter((key) => !Object.hasOwn(before, key)),
        changed: Object.keys(after).filter(
          (key) =>
            Object.hasOwn(before, key) &&
            JSON.stringify(after[key]) !== JSON.stringify(before[key]),
        ),
        deleted: Object.keys(before).filter((key) => !Object.hasOwn(after, key)),
      };
      if (Object.values(delta).some((keys) => keys.length > 0)) changes[name] = delta;
    }
    const expectedChanges: typeof changes = {};
    for (const [name, table] of Object.entries(expected.seeded.tables)) {
      const before = expected.provisioned.tables[name]!.rows;
      const after = table.rows;
      const delta = {
        added: Object.keys(after).filter((key) => !Object.hasOwn(before, key)),
        changed: Object.keys(after).filter(
          (key) =>
            Object.hasOwn(before, key) &&
            JSON.stringify(after[key]) !== JSON.stringify(before[key]),
        ),
        deleted: Object.keys(before).filter((key) => !Object.hasOwn(after, key)),
      };
      if (Object.values(delta).some((keys) => keys.length > 0)) expectedChanges[name] = delta;
    }
    expect(changes).toEqual(expectedChanges);
  });
}
