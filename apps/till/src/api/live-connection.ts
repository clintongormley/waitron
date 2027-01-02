interface Options {
  read(
    types: readonly string[],
    onEvent: (event: string, data: string) => void,
    signal: AbortSignal,
  ): Promise<void>;
}

const DEVICE_TYPES = ["devices", "device_profiles", "device_profile_admission_roles"];
const ORDER_AMOUNT_TYPES = ["bill_set_menu_copies", "working_orders", "working_order_lines"];
const ORDER_TYPES = [
  ...ORDER_AMOUNT_TYPES,
  "order_groups",
  "ticket_items",
  "line_service_cancellations",
  "order_drafts",
  "order_draft_lines",
];
const MENU_TYPES = [
  "products",
  "units",
  "menus",
  "menu_items",
  "menu_item_variant_overrides",
  "menu_releases",
  "menu_versions",
  "option_labels",
  "option_lists",
  "extra_lists",
  "extra_list_items",
  "product_modifiers",
  "categories",
  "sections",
  "section_members",
];

const KITCHEN_TYPES = [
  "ticket_item_moves",
  "categories",
  ...DEVICE_TYPES,
  ...ORDER_TYPES,
  "persons",
  "products",
  "units",
  "kitchen_courses",
  "kitchen_stations",
  "routing_cells",
  "routing_cell_periods",
  "parties",
  "party_tables",
  "dining_tables",
  "dining_tables.today",
  "departments",
  "floor_zones",
  "table_merges",
  "printers",
  "print_jobs",
  "kitchen_notices",
  "menu_periods",
  "menu_releases",
  "menu_versions",
  "settings.venue",
  "party_allergy_guests",
  "allergy_line_ticks",
];

export const TILL_LIVE_TYPES: Readonly<Record<string, readonly string[]>> = {
  counter: [
    "collection_schedule",
    "products",
    "working_orders",
    "working_order_lines",
    "ticket_items",
    "line_service_cancellations",
    "order_groups",
    "order_drafts",
    "order_draft_lines",
    "bill_payments",
    "refunds",
    "invoice_corrections",
  ],
  signIn: [...DEVICE_TYPES, "staff_roles", "person_staff_roles", "persons"],
  station: KITCHEN_TYPES,
  pass: KITCHEN_TYPES,
  makeNow: ["ticket_items", "line_service_cancellations"],
  deliveries: [
    ...DEVICE_TYPES,
    "persons",
    "working_orders",
    "sales",
    "invoice_deliveries",
    "print_jobs",
    "outgoing_mail",
    "printers",
    "settings.venue",
  ],
  tableOrder: [
    "parties",
    "party_tables",
    ...ORDER_AMOUNT_TYPES,
    "bill_payments",
    "refunds",
    "tenders",
    "sales",
  ],
  tablePrint: ["print_jobs"],
  billDraft: [
    ...DEVICE_TYPES,
    ...ORDER_TYPES,
    ...MENU_TYPES,
    "persons",
    "parties",
    "party_tables",
    "bookings",
    "dining_tables",
    "floor_zones",
    "departments",
    "menu_periods",
    "kitchen_courses",
    "kitchen_stations",
    "bill_payments",
    "refunds",
    "tenders",
    "sales",
    "invoice_series",
    "sale_reissues",
    "settings.venue",
  ],
  schedule: ["roster_versions", "shifts", "shift_swaps", "absences"],
  // Not attendance_days or staff_activity: staff orders and payments can write both.
  clocking: [
    ...DEVICE_TYPES,
    "persons",
    "time_entries",
    "settings.venue",
    "tip_assignments",
    "roster_versions",
  ],
  menu: [
    ...DEVICE_TYPES,
    ...MENU_TYPES,
    "settings.venue",
    "departments",
    "floor_zones",
    "menu_periods",
    "device_approved_profiles",
    "kitchen_courses",
    "custom_themes",
    "media_images",
  ],
  equipment: [...DEVICE_TYPES, "printers", "persons", "guest_table_orders"],
  floor: [
    "bookings",
    ...DEVICE_TYPES,
    ...ORDER_TYPES,
    "floor_zones",
    "floor_zones.today",
    "dining_tables",
    "dining_tables.today",
    "table_merges",
    "floor_plan_tables",
    "floor_plans",
    "floor_reset_tables",
    "parties",
    "party_tables",
    "kitchen_stations",
    "bill_payments",
  ],
  transfers: [
    ...DEVICE_TYPES,
    ...ORDER_TYPES,
    "department_transfer_requests",
    "department_transfer_destinations",
    "departments",
    "parties",
    "party_tables",
    "dining_tables",
    "persons",
    "products",
    "units",
  ],
  allergy: [
    ...DEVICE_TYPES,
    "persons",
    ...ORDER_TYPES,
    ...MENU_TYPES,
    "party_allergy_guests",
    "allergy_line_ticks",
    "parties",
    "party_tables",
    "dining_tables",
    "menu_periods",
    "floor_zones",
  ],
};

export class TillLiveConnection extends EventTarget {
  readonly #interests = new Map<string, readonly string[]>();
  #active = false;
  #up = false;
  #key = "";
  #read?: AbortController;
  #silence?: ReturnType<typeof setTimeout>;
  #retry?: ReturnType<typeof setTimeout>;
  #retryMs = 1000;

  constructor(private readonly options: Options) {
    super();
  }
  get up(): boolean {
    return this.#up;
  }
  addInterests(owner: string, types: readonly string[]): void {
    this.#interests.set(owner, types);
    this.#sync();
  }
  removeInterests(owner: string): void {
    this.#interests.delete(owner);
    this.#sync();
  }
  start(): void {
    if (this.#active) return;
    this.#active = true;
    this.#retryMs = 1000;
    this.#sync();
  }
  stop(): void {
    this.#active = false;
    this.#close(false);
    this.#up = false;
    this.#key = "";
  }
  #setUp(up: boolean): void {
    if (up === this.#up) return;
    this.#up = up;
    this.dispatchEvent(new Event(up ? "up" : "down"));
  }
  #close(down = true): void {
    const read = this.#read;
    this.#read = undefined;
    clearTimeout(this.#silence);
    clearTimeout(this.#retry);
    read?.abort();
    if (down) this.#setUp(false);
  }
  #sync(): void {
    if (!this.#active) return;
    const types = [...new Set([...this.#interests.values()].flat())].sort();
    const key = JSON.stringify(types);
    if (key === this.#key) return;
    this.#close(types.length === 0);
    this.#key = key;
    if (types.length > 0) this.#connect(types);
  }
  #connect(types: readonly string[]): void {
    if (!this.#active) return;
    const read = new AbortController();
    this.#read = read;
    const current = () => this.#active && this.#read === read;
    const reconnect = () => {
      if (!current()) return;
      this.#close();
      this.#retry = setTimeout(() => this.#connect(types), this.#retryMs);
      this.#retryMs = Math.min(this.#retryMs * 2, 30_000);
    };
    const heard = () => {
      clearTimeout(this.#silence);
      this.#silence = setTimeout(reconnect, 30_000);
    };
    heard();
    void this.options
      .read(
        types,
        (event, data) => {
          if (!current()) return;
          heard();
          if (event === "ready") {
            this.#retryMs = 1000;
            this.#setUp(true);
            this.dispatchEvent(new Event("ready"));
          } else if (event === "change") {
            const resources = JSON.parse(data) as { type: string }[];
            this.dispatchEvent(
              new CustomEvent("change", { detail: { types: resources.map(({ type }) => type) } }),
            );
          } else if (
            event === "session-invalid" &&
            (JSON.parse(data) as { code?: string }).code === "device.unauthorized"
          ) {
            this.stop();
            this.dispatchEvent(new Event("unauthorized"));
          }
        },
        read.signal,
      )
      .catch((error: unknown) => {
        if (current() && (error as { code?: string } | null)?.code === "device.unauthorized") {
          this.stop();
          this.dispatchEvent(new Event("unauthorized"));
        }
      })
      .finally(reconnect);
  }
}
