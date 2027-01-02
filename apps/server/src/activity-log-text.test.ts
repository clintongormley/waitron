import { expect, it } from "vitest";
import { activityText } from "./activity-log-text.js";

const entry = {
  id: "event",
  at: new Date(),
  subjectKind: "node",
  subjectId: "node",
  personId: "staff",
  personName: "Sam",
  subjectPersonName: null,
  deviceId: null,
};

it("distinguishes signing yourself out from ending another session", () => {
  expect(
    activityText(
      {
        ...entry,
        kind: "dashboard.signed_out",
        subjectId: "staff",
        subjectKind: "person",
        subjectPersonName: "Sam",
        data: { reason: "signed_out" },
      },
      "en-GB",
      "Europe/Madrid",
    ),
  ).toEqual({ group: "logins", sentence: "Logged out of the Dashboard" });
});

it("shows only the local archive date, version or action for box events", () => {
  const operationId = "operation";
  const sourceNodeId = "old";
  const orderId = "reset";
  const version = "1.4.0";
  for (const [event, sentence] of [
    [
      {
        kind: "backup.master_key_checked",
        data: { archiveAt: "2026-12-29T23:30:00Z", keyName: "private" },
      },
      "Checked that the master key opens the backup of 30 Dec 2026",
    ],
    [{ kind: "upgrade.allow_requested", data: { version } }, "Allowed version 1.4.0 to install"],
    [{ kind: "upgrade.withdrawn", data: { version } }, "Withdrew version 1.4.0"],
    [{ kind: "venue.live_started", data: {} }, "Went live"],
    [
      { kind: "membership.node_removed", data: { term: 1, contactUrl: "https://private" } },
      "Removed a box",
    ],
    [{ kind: "membership.node_cleared", data: { term: 1 } }, "Freed the place of a removed box"],
    [
      { kind: "handover.return_abandoned", data: { operationId, sourceNodeId } },
      "Gave up waiting for the old box",
    ],
    [
      { kind: "handover.reset_ordered", data: { operationId, orderId, acceptLoss: true } },
      "Told the old box to reset",
    ],
    [
      { kind: "handover.reset_acknowledged", data: { orderId, setAside: true, lacking: {} } },
      "Reset confirmed by the old box",
    ],
  ] as const) {
    expect(activityText({ ...entry, ...event }, "en-GB", "Europe/Madrid"), event.kind).toEqual({
      group: "box",
      sentence,
    });
  }
});

it("shows only the named settings group and omits automatic and internal saves", () => {
  const saved = { ...entry, kind: "settings.saved", data: { revision: 92 } } as const;
  for (const [subjectId, name] of Object.entries({
    venue: "Venue",
    business_day: "Business day",
    payments: "Payments",
    menu: "New products",
    modules: "Modules",
    adjustments: "Cancellations and discounts",
    online_booking: "Online booking",
    collection: "Online collection",
    venue_printers: "Venue printers",
    department_printers: "Department receipt printers",
    mail: "Mail server",
    guest_mail: "Guest emails",
    daily_report_mail: "Daily Sales & takings email",
    recovery_pack: "Recovery pack",
    cloud_error_reports: "Automatic error reports",
    workforce: "Staff hours",
  })) {
    expect(activityText({ ...saved, subjectId }, "en-GB", "UTC"), subjectId).toEqual({
      group: "settings",
      sentence: "Saved settings: " + name,
    });
  }
  expect(activityText({ ...saved, subjectId: "collection_pause" }, "en-GB", "UTC")?.sentence).toBe(
    "Paused or resumed collection orders",
  );
  expect(activityText({ ...saved, subjectId: "online_booking_pause" }, "en-GB", "UTC")).toEqual({
    group: "settings",
    sentence: "Paused or resumed online bookings",
  });
  for (const subjectId of ["equipment_not_needed", "still_to_do", "backup_watch", "unknown"]) {
    expect(activityText({ ...saved, subjectId }, "en-GB", "UTC")).toBeUndefined();
  }
  expect(
    activityText({ ...saved, subjectId: "mail", personId: null }, "en-GB", "UTC"),
  ).toBeUndefined();
});

it("reports the changed business field or connection without its private values", () => {
  const data = { keyVersion: 42 };
  for (const [event, sentence] of [
    [{ kind: "venue.bank_account_changed", data: {} }, "Changed the bank account"],
    [{ kind: "taxpayer.domicile_changed", data: {} }, "Changed the business address"],
    [{ kind: "taxpayer.tax_id_changed", data: {} }, "Changed the tax number"],
    [
      { kind: "taxpayer.legal_name_changed", data: { from: "Oak", to: "Pine" } },
      "Changed the business name from Oak to Pine",
    ],
    [
      { kind: "credentials.saved", subjectId: "email.smtp", data },
      "Saved the connection to the mail server",
    ],
    [
      { kind: "credentials.saved", subjectId: "payments.sumup", data },
      "Saved the connection to SumUp",
    ],
    [
      { kind: "credentials.removed", subjectId: "payments.stripe", data },
      "Removed the connection to Stripe",
    ],
    [
      { kind: "credentials.saved", subjectId: "fiscal.aeat", data },
      "Installed the AEAT certificate",
    ],
    [
      { kind: "credentials.removed", subjectId: "fiscal.aeat", data },
      "Removed the AEAT certificate",
    ],
  ] as const) {
    expect(activityText({ ...entry, ...event }, "en-GB", "UTC"), event.kind).toEqual({
      group: "settings",
      sentence,
    });
  }
});

it("shows the requested calendar period and only the accountant file's totals", () => {
  const range = { from: "2026-12-01", to: "2026-12-31" };
  const month = "2026-12";
  for (const [event, sentence, detail] of [
    [
      { kind: "payroll_export.downloaded", data: { month } },
      "Downloaded the payroll file: December 2026",
      undefined,
    ],
    [
      { kind: "tax_office.month_requested", data: { month, invoices: 8 } },
      "Asked for the tax office's invoices: December 2026",
      undefined,
    ],
    [
      { kind: "deferred_payment_export.downloaded", data: { ...range, rows: 42 } },
      "Downloaded the deferred payments: 1 – 31 Dec 2026",
      undefined,
    ],
    [
      { kind: "accountant_export.downloaded", data: { ...range, invoices: 1, purchases: 38 } },
      "Downloaded the accountant's file: 1 – 31 Dec 2026",
      "1 invoice, 38 purchases",
    ],
  ] as const) {
    const row = activityText({ ...entry, ...event }, "en-GB", "America/New_York");
    expect({ ...row, sentence: row?.sentence.replaceAll("\u00a0", " ") }).toEqual({
      group: "downloads",
      sentence,
      detail,
    });
  }
});

it("does not credit a station actor twice even when they approved another change", () => {
  const reopened = {
    ...entry,
    kind: "station.reopened",
    subjectKind: "station",
    data: { businessDay: "2027-01-01", sendsTo: null, authorizedBy: entry.personId },
  } as const;
  const names = {
    editions: new Map<string, string>(),
    products: new Map<string, { name: string; active: boolean }>(),
    accessRoles: [],
    tables: new Map<string, string>(),
    orders: new Map<string, number>(),
    stations: new Map<string, string>(),
    zones: new Map<string, string>(),
    approvers: new Map([[entry.personId, "Sam"]]),
  };
  expect(activityText(reopened, "en-GB", "Europe/Madrid", names)).toEqual({
    group: "service",
    sentence: "Reopened the station",
  });
});

it("names the affected staff member, the recorded role and the destination week", () => {
  const role = { subjectKind: "job_role", data: { name: "Sommelier" } } as const;
  const person = { subjectKind: "person", subjectPersonName: "Luis Gil" } as const;
  const data = { staffRoleId: "wine", name: "Sommelier" };
  const week = { subjectKind: "roster_version", kind: "roster.week_copied" } as const;
  for (const [event, sentence] of [
    [{ ...person, kind: "person.email_changed", data: {} }, "Changed Luis Gil's email"],
    [{ ...role, kind: "job_role.created" }, "Created the staff role Sommelier"],
    [{ ...role, kind: "job_role.hidden" }, "Hid the staff role Sommelier"],
    [{ ...role, kind: "job_role.deleted" }, "Deleted the staff role Sommelier"],
    [
      { ...role, kind: "job_role.renamed", data: { from: "Bar", to: "Wine" } },
      "Renamed the staff role Bar to Wine",
    ],
    [
      { ...person, kind: "job_role.member_added", data },
      "Added Luis Gil to the staff role Sommelier",
    ],
    [
      { ...person, kind: "job_role.member_removed", data },
      "Removed Luis Gil from the staff role Sommelier",
    ],
    [
      { ...week, data: { week: "2027-01-04", shifts: 1 } },
      "Copied 1 shift to the week of 4 Jan 2027",
    ],
    [
      { ...week, data: { week: "2027-01-04", shifts: 24 } },
      "Copied 24 shifts to the week of 4 Jan 2027",
    ],
  ] as const) {
    expect(activityText({ ...entry, ...event }, "en-GB", "America/New_York")).toEqual({
      group: "staff",
      sentence,
    });
  }
});

it("keeps the recorded access role names and leaves out the permission list", () => {
  const role = { subjectKind: "access_role" } as const;
  const person = { subjectKind: "person", subjectPersonName: "Luis Gil" } as const;
  const data = { name: "Bar lead", permissions: ["sale.refund"], copiedFromRoleId: null };
  for (const [event, sentence] of [
    [{ ...role, kind: "access_role.created", data }, "Created the role Bar lead"],
    [{ ...role, kind: "access_role.deleted", data }, "Deleted the role Bar lead"],
    [
      { ...role, kind: "access_role.renamed", data: { from: "Bar", to: data.name } },
      "Renamed the role Bar to Bar lead",
    ],
    [
      {
        ...person,
        kind: "access_role.member_removed",
        data: { roleId: "gone", name: data.name, builtInKey: null },
      },
      "Took the role Bar lead from Luis Gil",
    ],
    [
      {
        ...person,
        kind: "access_role.member_added",
        data: { roleId: "manager", name: null, builtInKey: "manager" },
      },
      "Gave Luis Gil the role Manager",
    ],
  ] as const) {
    expect(activityText({ ...entry, ...event }, "en-GB", "Europe/Madrid")).toEqual({
      group: "staff",
      sentence,
    });
  }
});

it.each(["en-GB", "es-ES", "ca-ES", "ca-ES-valencia", "gl-ES"] as const)(
  "distinguishes included dishes and live extras in %s",
  (locale) => {
    const change = {
      ...entry,
      kind: "product.price_changed" as const,
      subjectKind: "product",
      data: { from: null, to: "2.00", menuName: "Lunch", supplement: true },
    };
    const dish = activityText(change, locale, "UTC");
    expect(dish?.detail).toContain("Lunch");
    expect(dish?.detail).not.toContain("0.00");
    const extra = activityText(
      {
        ...change,
        data: { from: "1.00", to: "2.00", extraId: "list", live: true, menuName: "Lunch" },
      },
      locale,
      "UTC",
    );
    if (locale === "en-GB") {
      const total = activityText(
        {
          ...entry,
          kind: "menu.price_changed",
          subjectKind: "menu",
          data: { from: "10.00", to: "12.00", menuName: "Lunch" },
        },
        locale,
        "UTC",
      );
      expect(total?.sentence).toBe("Changed the price of Lunch");
      expect.soft(dish?.sentence).toContain("Changed the surcharge for ");
      expect.soft(extra?.sentence).toContain("Changed the price of the extra ");
    }
    expect(extra?.sentence).not.toBe(dish?.sentence);
    expect(extra?.detail).toContain("Lunch");
    if (locale === "en-GB") expect(extra?.detail).toBe("Live menu · Lunch · €1.00 → €2.00");
  },
);
