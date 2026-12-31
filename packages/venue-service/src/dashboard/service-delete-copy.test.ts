import { afterEach, expect, it, vi, onTestFinished } from "vitest";
import { setLocale } from "@waitron/dashboard-kit";
import type { DeleteDialogCopy } from "@waitron/ui";
import { VENUE_SERVICE_STRINGS } from "./strings.js";
afterEach(() => setLocale("en"));
import { bookingRefusals, serviceDeleteCopy, serviceDeleteError } from "./service-delete-copy.js";
async function copy(kind: "zone" | "department", name = "Patio") {
  return serviceDeleteCopy(kind, name) as DeleteDialogCopy;
}
it.each([
  [
    "zone_menus",
    "Removes the zone’s menu choice for {names}.",
    VENUE_SERVICE_STRINGS.es["venue.delete_item_zone_menus"],
  ],
  ["tables", "Deletes {count} tables. {names}", "Elimina {count} mesas. {names}"],
  [
    "saved_tables",
    "Removes {count} tables from the floor plans. {names}",
    "Quita {count} mesas de los planos. {names}",
  ],
  ["zones", "Deletes {count} zones. {names}", "Elimina {count} zonas. {names}"],
  [
    "today_joins",
    "Removes {count} joins from today’s plan. {names}",
    "Quita {count} uniones del plano de hoy. {names}",
  ],
  [
    "reset_targets",
    "Removes {count} saved reset targets. {names}",
    "Quita {count} destinos de restablecimiento guardados. {names}",
  ],
  ["routing_rules", "Removes {count} routing rules.", "Quita {count} reglas de enrutamiento."],
  [
    "routing_periods",
    "Removes {count} period routing rules.",
    "Quita {count} reglas de enrutamiento por periodo.",
  ],
  [
    "profile_zones",
    "Removes {count} profile zone choices: {names}.",
    "Quita {count} selecciones de zonas de perfiles: {names}.",
  ],
  [
    "profile_starting_zones",
    "Chooses a surviving starting zone for this profile: {names}.",
    "Elige una zona inicial restante para este perfil: {names}.",
  ],
  [
    "screen_zones",
    "Removes {count} screen zone choices: {names}.",
    "Quita {count} selecciones de zonas de pantallas: {names}.",
  ],
  [
    "transfer_desks",
    "Removes the transfer desk for this profile: {names}.",
    "Quita el puesto de traslado de este perfil: {names}.",
  ],
  [
    "transfer_routes",
    "Removes {count} transfer routes to or from: {names}.",
    "Quita {count} rutas de traslado hacia o desde: {names}.",
  ],
  [
    "default_department",
    "Sets the default department to: {names}.",
    "Establece el departamento predeterminado: {names}.",
  ],
  [
    "counter_default",
    "Sets the Counter default to: {names}.",
    "Establece la zona predeterminada de Mostrador: {names}.",
  ],
])("discloses %s in EN and ES", async (key, en, es) => {
  for (const [locale, line] of [
    ["en", en],
    ["es", es],
  ] as const) {
    setLocale(locale);
    const c = await copy("department");
    expect(c.item({ key, count: 3, targets: [{ id: "private", name: "Patio" }] })).toBe(
      line.replace("{count}", "3").replace("{names}", "Patio"),
    );
  }
});
it.each([
  [
    "department.booked",
    "Bookings in this department: {names}.",
    "Reservas en este departamento: {names}.",
  ],
  [
    "department.last_active",
    "This is the last active department.",
    "Este es el último departamento activo.",
  ],
  ["zone.table_in_use", "{tableName} is in use: {names}.", "{tableName} está en uso: {names}."],
  [
    "table.delivery_in_progress",
    "Delivery is in progress for this order: {names}.",
    "La entrega de este pedido está en curso: {names}.",
  ],
  [
    "table.booked",
    "This booking uses a table being deleted: {names}.",
    "Esta reserva usa una mesa que se elimina: {names}.",
  ],
  [
    "zone.order_in_progress",
    "An order is still open or placed in this zone.",
    "Hay un pedido abierto o enviado en esta zona.",
  ],
  [
    "department.order_in_progress",
    "An order is still open or placed in this department.",
    "Hay un pedido abierto o enviado en este departamento.",
  ],
  [
    "zone.transfer_pending",
    "There is a pending transfer to this zone.",
    "Hay un traslado pendiente a esta zona.",
  ],
  [
    "department.transfer_pending",
    "This department has a pending transfer.",
    "Hay un traslado pendiente en este departamento.",
  ],
  [
    "zone.profile_in_use",
    "This profile would have no allowed zones: {names}.",
    "Este perfil se quedaría sin zonas permitidas: {names}.",
  ],
  [
    "department.profile_in_use",
    "This profile still uses the department: {names}.",
    "Este perfil sigue usando el departamento: {names}.",
  ],
])("explains %s in EN and ES", async (code, en, es) => {
  for (const [locale, line] of [
    ["en", en],
    ["es", es],
  ] as const) {
    setLocale(locale);
    const c = await copy("zone");
    expect(
      c.refusal({
        code,
        params: { tableName: "4", workingOrderId: "private" },
        targets: [{ id: "private", name: "Patio" }],
      }),
    ).toBe(line.replace("{tableName}", "4").replace("{names}", "Patio"));
  }
});
it.each(["en", "es"] as const)(
  "names the department, not a zone, for an order open in one of its zones in %s",
  async (locale) => {
    setLocale(locale);
    const c = await copy("department");
    const [inZone, inDepartment] = ["zone.order_in_progress", "department.order_in_progress"].map(
      (code) => c.refusal({ code, params: {}, targets: [] }),
    );
    expect(inZone).toBe(
      locale === "en"
        ? "An order is still open or placed in this department."
        : VENUE_SERVICE_STRINGS.es["venue.delete_refusal_department_order_in_progress"],
    );
    expect(inDepartment).toBe(inZone);
  },
);
it.each([
  [
    "en",
    "Delete Patio?",
    "Delete Kitchen?",
    "The Counter default is cleared; no surviving zone replaces it.",
  ],
  [
    "es",
    VENUE_SERVICE_STRINGS.es["venue.delete_zone_heading"].replace("{name}", "Patio"),
    VENUE_SERVICE_STRINGS.es["venue.delete_department_heading"].replace("{name}", "Kitchen"),
    "Se borra la zona predeterminada de Mostrador; ninguna zona restante la sustituye.",
  ],
] as const)(
  "names both headings and a Counter with no survivor in %s",
  async (locale, zone, department, counter) => {
    setLocale(locale);
    expect((await copy("zone")).heading).toBe(zone);
    const c = await copy("department", "Kitchen");
    expect(c.heading).toBe(department);
    expect(c.nameInHeading).toBe(true);
    expect((await copy("zone")).nameInHeading).toBe(true);
    expect(c.item({ key: "counter_default", count: 1, targets: [] })).toBe(counter);
  },
);
it("counts physical tables independently of today placement and discloses retained names", async () => {
  const c = await copy("zone");
  expect(
    c.item({
      key: "tables",
      count: 3,
      targets: [{ id: "never-today", name: "Never placed today" }],
    }),
  ).toBe("Deletes 3 tables. Never placed today");
  expect(c.item({ key: "saved_tables", count: 1, targets: [] })).toBe(
    "Removes 1 table from the floor plans.",
  );
});
it.each(["zone", "department"] as const)(
  "%s uses the approved irreversible sentence in both languages",
  (kind) => {
    setLocale("en");
    expect(serviceDeleteCopy(kind, "Patio").irreversible).toBe("This can't be undone.");
    setLocale("es");
    expect(serviceDeleteCopy(kind, "Patio").irreversible).toBe("Esta acción no se puede deshacer.");
  },
);

it.each([
  [
    "en",
    "The default department is cleared.",
    "Request unsuccessful, please try again.",
    "This is the last active department.",
  ],
  [
    "es",
    VENUE_SERVICE_STRINGS.es["venue.delete_default_empty"],
    VENUE_SERVICE_STRINGS.es["venue.delete_action_error"],
    VENUE_SERVICE_STRINGS.es["venue.delete_refusal_department_last_active"],
  ],
] as const)(
  "explains absent replacements and safe error fallbacks in %s",
  (locale, empty, fallback, last) => {
    setLocale(locale);
    const c = serviceDeleteCopy("department", "Kitchen");
    expect(c.item({ key: "default_department", count: 1, targets: [] })).toBe(empty);
    expect(
      c.item({
        key: "unrecognised-impact",
        count: 1,
        targets: [{ id: "private-id", name: "Private target" }],
      }),
    ).toBe(fallback);
    expect(
      c.refusal({ code: "unrecognised-refusal", params: { privateId: "private-id" }, targets: [] }),
    ).toBe(fallback);
    expect(serviceDeleteError("department", { code: "department.last_active" })).toBe(last);
    expect(serviceDeleteError("zone", { code: "zone.order_in_progress", params: {} })).toBe(
      locale === "en"
        ? "An order is still open or placed in this zone."
        : VENUE_SERVICE_STRINGS.es["venue.delete_refusal_zone_order_in_progress"],
    );
    expect(serviceDeleteError("zone", new Error("private diagnostic"))).toBe(fallback);
  },
);
it.each([
  ["en", "Removes 2 floor plan sets."],
  ["es", "Quita 2 conjuntos de planos de sala."],
] as const)("counts a department's floor plan sets in %s", async (locale, line) => {
  setLocale(locale);
  const c = await copy("department");
  expect(c.item({ key: "floor_plan_sets", count: 2, targets: [] })).toBe(line);
});
it.each([
  [
    "tables",
    ["Deletes {count} table. {names}", "Deletes {count} tables. {names}"],
    ["Elimina {count} mesa. {names}", "Elimina {count} mesas. {names}"],
  ],
  [
    "saved_tables",
    [
      "Removes {count} table from the floor plans. {names}",
      "Removes {count} tables from the floor plans. {names}",
    ],
    ["Quita {count} mesa de los planos. {names}", "Quita {count} mesas de los planos. {names}"],
  ],
  [
    "zones",
    ["Deletes {count} zone. {names}", "Deletes {count} zones. {names}"],
    ["Elimina {count} zona. {names}", "Elimina {count} zonas. {names}"],
  ],
  [
    "today_joins",
    [
      "Removes {count} join from today’s plan. {names}",
      "Removes {count} joins from today’s plan. {names}",
    ],
    [
      "Quita {count} unión del plano de hoy. {names}",
      "Quita {count} uniones del plano de hoy. {names}",
    ],
  ],
  [
    "reset_targets",
    ["Removes {count} saved reset target. {names}", "Removes {count} saved reset targets. {names}"],
    [
      "Quita {count} destino de restablecimiento guardado. {names}",
      "Quita {count} destinos de restablecimiento guardados. {names}",
    ],
  ],
  [
    "routing_rules",
    ["Removes {count} routing rule.", "Removes {count} routing rules."],
    ["Quita {count} regla de enrutamiento.", "Quita {count} reglas de enrutamiento."],
  ],
  [
    "routing_periods",
    ["Removes {count} period routing rule.", "Removes {count} period routing rules."],
    [
      "Quita {count} regla de enrutamiento por periodo.",
      "Quita {count} reglas de enrutamiento por periodo.",
    ],
  ],
  [
    "profile_zones",
    [
      "Removes {count} profile zone choice: {names}.",
      "Removes {count} profile zone choices: {names}.",
    ],
    [
      "Quita {count} selección de zona de perfil: {names}.",
      "Quita {count} selecciones de zonas de perfiles: {names}.",
    ],
  ],
  [
    "screen_zones",
    [
      "Removes {count} screen zone choice: {names}.",
      "Removes {count} screen zone choices: {names}.",
    ],
    [
      "Quita {count} selección de zona de pantalla: {names}.",
      "Quita {count} selecciones de zonas de pantallas: {names}.",
    ],
  ],
  [
    "floor_plan_sets",
    ["Removes {count} floor plan set.", "Removes {count} floor plan sets."],
    ["Quita {count} conjunto de planos de sala.", "Quita {count} conjuntos de planos de sala."],
  ],
  [
    "transfer_routes",
    [
      "Removes {count} transfer route to or from: {names}.",
      "Removes {count} transfer routes to or from: {names}.",
    ],
    [
      "Quita {count} ruta de traslado hacia o desde: {names}.",
      "Quita {count} rutas de traslado hacia o desde: {names}.",
    ],
  ],
] as const)("words %s in the singular for one and the plural otherwise", (key, en, es) => {
  for (const [locale, [one, many]] of [
    ["en", en],
    ["es", es],
  ] as const) {
    setLocale(locale);
    const c = serviceDeleteCopy("department", "Kitchen");
    const line = (count: number) =>
      c.item({ key, count, targets: [{ id: "private", name: "Patio" }] });
    const fill = (text: string, count: number) =>
      text.replace("{count}", String(count)).replace("{names}", "Patio");
    expect(line(1)).toBe(fill(one, 1));
    expect(line(2)).toBe(fill(many, 2));
    expect(line(0)).toBe(fill(many, 0));
  }
});
it.each([
  [
    "profile_starting_zones",
    [
      "Chooses a surviving starting zone for this profile: Patio.",
      "Chooses a surviving starting zone for these profiles: Patio, Bar.",
    ],
    [
      "Elige una zona inicial restante para este perfil: Patio.",
      "Elige una zona inicial restante para estos perfiles: Patio, Bar.",
    ],
  ],
  [
    "transfer_desks",
    [
      "Removes the transfer desk for this profile: Patio.",
      "Removes transfer desks for these profiles: Patio, Bar.",
    ],
    [
      "Quita el puesto de traslado de este perfil: Patio.",
      "Quita los puestos de traslado de estos perfiles: Patio, Bar.",
    ],
  ],
] as const)("words %s by the names shown, not by the rows counted", (key, en, es) => {
  for (const [locale, [one, many]] of [
    ["en", en],
    ["es", es],
  ] as const) {
    setLocale(locale);
    const c = serviceDeleteCopy("department", "Kitchen");
    const patio = { id: "private", name: "Patio" };
    expect(c.item({ key, count: 2, targets: [patio] })).toBe(one);
    expect(c.item({ key, count: 1, targets: [patio, { id: "other", name: "Bar" }] })).toBe(many);
  }
});
it.each([
  [
    "table.booked",
    [
      "This booking uses a table being deleted: Anna.",
      "These bookings use tables being deleted: Anna, Lewis.",
      "The tables being deleted have bookings.",
    ],
    [
      "Esta reserva usa una mesa que se elimina: Anna.",
      "Estas reservas usan mesas que se eliminan: Anna, Lewis.",
      "Hay reservas en las mesas que se eliminan.",
    ],
  ],
  [
    "table.delivery_in_progress",
    [
      "Delivery is in progress for this order: Anna.",
      "Delivery is in progress for these orders: Anna, Lewis.",
      "There are deliveries in progress to the tables being deleted.",
    ],
    [
      "La entrega de este pedido está en curso: Anna.",
      "La entrega de estos pedidos está en curso: Anna, Lewis.",
      "Hay entregas en curso a las mesas que se eliminan.",
    ],
  ],
  [
    "zone.profile_in_use",
    [
      "This profile would have no allowed zones: Anna.",
      "These profiles would have no allowed zones: Anna, Lewis.",
      "A profile would have no allowed zones.",
    ],
    [
      "Este perfil se quedaría sin zonas permitidas: Anna.",
      "Estos perfiles se quedarían sin zonas permitidas: Anna, Lewis.",
      "Un perfil se quedaría sin zonas permitidas.",
    ],
  ],
  [
    "department.profile_in_use",
    [
      "This profile still uses the department: Anna.",
      "These profiles still use the department: Anna, Lewis.",
      "Profiles still use this department.",
    ],
    [
      "Este perfil sigue usando el departamento: Anna.",
      "Estos perfiles siguen usando el departamento: Anna, Lewis.",
      "Hay perfiles que siguen usando este departamento.",
    ],
  ],
  [
    "zone.table_in_use",
    ["4 is in use: Anna.", "4 is in use: Anna, Lewis.", "4 is in use."],
    ["4 está en uso: Anna.", "4 está en uso: Anna, Lewis.", "4 está en uso."],
  ],
] as const)(
  "words %s by the names it carries, and without names when the delete itself is refused",
  (code, en, es) => {
    for (const [locale, [one, many, unnamed]] of [
      ["en", en],
      ["es", es],
    ] as const) {
      setLocale(locale);
      const c = serviceDeleteCopy("zone", "Patio");
      const params = { tableName: "4" };
      const anna = { id: "private", name: "Anna" };
      expect(c.refusal({ code, params, targets: [anna] })).toBe(one);
      expect(c.refusal({ code, params, targets: [anna, { id: "other", name: "Lewis" }] })).toBe(
        many,
      );
      expect(serviceDeleteError("zone", { code, params })).toBe(unnamed);
    }
  },
);

it.each([
  ["en", "deleted"],
  ["es", "eliminado"],
])("marks the deleted settings owner in %s", (locale, mark) => {
  setLocale(locale);
  const line = serviceDeleteCopy("zone", "Patio").item({
    key: "screen_zones",
    count: 1,
    targets: [{ id: "gone", name: "Terrace", deleted: true }],
  });
  expect(line).toContain(`Terrace (${mark})`);
});

it("keeps the zone's saved table name in Galician with and without a party", () => {
  setLocale("gl-ES");
  const refusal = { code: "zone.table_in_use", params: { tableName: "Patio" } };
  expect(serviceDeleteError("zone", refusal)).toBe("Patio está en uso.");
  expect(
    serviceDeleteCopy("zone", "Garden").refusal({
      ...refusal,
      targets: [{ id: "1", name: "Anna" }],
    }),
  ).toBe("Patio está en uso: Anna.");
});

it("names the waiting collections in a preview and the zone alone on a late refusal", () => {
  setLocale("en");
  const error = { code: "zone.collection_waiting", params: { zoneName: "Counter" } };
  const copy = serviceDeleteCopy("department", "Dining");
  expect(copy.refusal({ ...error, targets: [{ id: "1", name: "#47 · Sam" }] })).toBe(
    "Counter has an online order that has not been collected: #47 · Sam.",
  );
  expect(serviceDeleteError("zone", error)).toBe(
    "Counter has online orders that have not been collected.",
  );
});

it("lists a joined booking once and shows the earliest four guests in the department", () => {
  vi.setSystemTime(new Date("2026-09-04T12:00Z"));
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const guest = (name: string, time: string) => ({
    id: name,
    name,
    booking: { date: "2026-09-07", time },
  });
  const joined = guest("Zoe", "14:30");
  const rows = ["a", "b"].map((tableId) => ({
    code: "table.booked",
    params: { tableId },
    targets: [joined],
  }));
  const zone = serviceDeleteCopy("zone", "Garden");
  expect(bookingRefusals(rows, false).map(zone.refusal)).toEqual([
    "This booking uses a table being deleted: Zoe · Mon\u00a07\u00a0Sep\u00a014:30.",
  ]);
  const dept = serviceDeleteCopy("department", "Garden");
  const more = {
    code: "department.booked",
    params: { departmentId: "d" },
    targets: [
      guest("Ada", "19:00"),
      guest("Ben", "18:00"),
      guest("Cam", "17:00"),
      guest("Dan", "16:00"),
      guest("Eve", "15:00"),
    ],
  };
  expect(bookingRefusals([...rows, more], true).map(dept.refusal)).toEqual([
    "Bookings in this department: Zoe · Mon 7 Sep 14:30, Eve · Mon 7 Sep 15:00, Dan · Mon 7 Sep 16:00, Cam · Mon 7 Sep 17:00 and 2 more.".replaceAll(
      /Mon 7 Sep (\d\d:\d\d)/g,
      "Mon\u00a07\u00a0Sep\u00a0$1",
    ),
  ]);
});
