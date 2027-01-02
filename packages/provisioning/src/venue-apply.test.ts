import { canUseDeviceProfile } from "@waitron/identity";
import { builtInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { seedBusinessDay } from "@waitron/db/testing/seed.js";
import { SERIES_BASES } from "@waitron/db/testing/series-bases.js";
import { applyVenue as realApplyVenue } from "./venue-apply.js";
import { FISCAL_SLOT } from "@waitron/fiscal-verifactu";
import { allocationFixture } from "@waitron/fiscal-verifactu/test/allocation-fixture.js";
import { stampDeployment } from "@waitron/db";
import { nodeId } from "@waitron/shared";
import { and, sql, eq } from "drizzle-orm";
import { describe, expect, it } from "vitest";
import { ALL_MODULES } from "@waitron/composition";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { fakeModule } from "@waitron/module/src/testing/fake-module.js";
import type { WaitronModule } from "@waitron/module";
import {
  BUSINESS_DAY_SETTINGS,
  activityLog,
  dashboardSessions,
  persons,
  readActivityForPerson,
  dayCutoverChanges,
  readSettings,
  readVenueStaffLanguage,
  deviceProfiles,
  kitchenCourses,
  kitchenStations,
  settings as businessDaySettingsTable,
} from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { STARTER_COURSE_NAMES, STARTER_ZONE_NAMES } from "@waitron/venue-service";
import {
  STARTER_PROFILE_NAMES,
  STARTER_STATION_NAMES,
  STARTER_JOB_ROLE_NAMES,
} from "./starter-content.js";
import { planVenue, type VenueAction, type VenueRequest } from "./venue-plan.js";
import { applyAllocatedTestVenue as applyVenue } from "../test/allocated-venue.js";

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
});

function request(taxId = "B12345678"): VenueRequest {
  return {
    country: "ES",
    taxId,
    legalName: "Deli SL",
    name: "Mostrador",
    fiscalTerritory: "ES-common",
    invoiceLocales: ["es-ES"],
    addressLine1: "Calle Mayor 1",
    addressLine2: null,
    postalCode: "28013",
    city: "Madrid",
    province: "Madrid",
    timeZone: "Europe/Madrid",
    dayCutover: "06:00:00",
    seriesCode: "A",
    correctiveSeriesCode: "R",
    admin: {
      displayName: "Owner",
      pinHash: "scrypt$00$00",
      passwordHash: "scrypt$00$00",
      email: "owner@example.test",
    },
  };
}

it("A725 fresh provisioning starts with one red default kitchen", async () => {
  await applyVenue(planVenue(request("B10000007"), ALL_MODULES), {
    db: suite.db,
    modules: ALL_MODULES,
  });
  expect(
    (
      await suite.db.execute(sql`
    select name, colour, is_default from kitchen_stations
  `)
    ).rows,
  ).toEqual([{ name: STARTER_STATION_NAMES.Kitchen.es, colour: "red", is_default: 1 }]);
});

it("an English venue's default kitchen station is named in English", async () => {
  const english = request("B10000015");
  english.invoiceLocales = ["en-GB"];
  await applyVenue(planVenue(english, ALL_MODULES), {
    db: suite.db,
    modules: ALL_MODULES,
  });
  expect(
    (
      await suite.db.execute(sql`
    select name, is_default from kitchen_stations
  `)
    ).rows,
  ).toEqual([{ name: "Kitchen", is_default: 1 }]);
});

it("uses the explicit English working language for module starters while keeping Spanish receipts", async () => {
  await applyVenue(planVenue({ ...request("B10000015"), staffLanguage: "en" }, ALL_MODULES), {
    db: suite.db,
    modules: ALL_MODULES,
  });
  expect.soft(suite.db.all(sql`select name from menus`)).toEqual([{ name: "Menu" }]);
  expect
    .soft(
      suite.db.all(sql`select staff_name from units where seed_key is not null order by seed_key`),
    )
    .toEqual(
      ["Gram", "Kilogram", "Litre", "Milligram", "Millilitre"].map((staff_name) => ({
        staff_name,
      })),
    );
  expect.soft(suite.db.all(sql`select name from kitchen_courses order by display_order`)).toEqual(
    ["Drinks", "Sharing plates", "Starters", "Mains", "Desserts", "Coffee"].map((name) => ({
      name,
    })),
  );
  expect.soft(suite.db.all(sql`select name from floor_zones`)).toEqual([{ name: "Counter" }]);
  expect
    .soft(suite.db.all(sql`select name from seasons order by name`))
    .toEqual(["Autumn", "Spring", "Summer", "Winter"].map((name) => ({ name })));
  expect
    .soft(suite.db.all(sql`select name from adjustment_reasons order by name`))
    .toEqual(
      [
        "Complaint",
        "Customer changed mind",
        "Entry error",
        "General discount",
        "Item not available",
        "Not served",
        "On the house",
        "Other",
        "Staff meal",
      ].map((name) => ({ name })),
    );
  expect(
    suite.db.all(
      sql`select json_extract(doc, '$.invoiceLocales') as invoice_locales from settings where module = 'venue'`,
    ),
  ).toEqual([{ invoice_locales: '["es-ES"]' }]);
});

it("a new venue's first station starts at the default late flags and keeps a station's edit when the plan is retried", async () => {
  const plan = planVenue(request("B10000007"), ALL_MODULES);
  await applyVenue(plan, { db: suite.db, modules: ALL_MODULES });
  const stations = () =>
    suite.db.execute<{
      name: string;
      warm_after_minutes: number;
      overdue_after_minutes: number;
      forgotten_after_minutes: number;
    }>(sql`select name, warm_after_minutes, overdue_after_minutes, forgotten_after_minutes
      from kitchen_stations`);
  expect((await stations()).rows).toEqual([
    {
      name: STARTER_STATION_NAMES.Kitchen.es,
      warm_after_minutes: 5,
      overdue_after_minutes: 10,
      forgotten_after_minutes: 15,
    },
  ]);
  await suite.db.execute(sql`update kitchen_stations set warm_after_minutes = 3`);
  await applyVenue(plan, { db: suite.db, modules: ALL_MODULES });
  expect((await stations()).rows).toEqual([
    {
      name: STARTER_STATION_NAMES.Kitchen.es,
      warm_after_minutes: 3,
      overdue_after_minutes: 10,
      forgotten_after_minutes: 15,
    },
  ]);
});

it.each([
  ["Madrid", undefined],
  ["Barcelona", "ca"],
  ["Valencia", "ca-ES-valencia"],
  ["A Coruña", "gl"],
] as const)("seeds course names for the content languages in %s", async (province, regional) => {
  await applyVenue(planVenue({ ...request(), province, staffLanguage: "en" }, ALL_MODULES), {
    db: suite.db,
    modules: ALL_MODULES,
  });
  const courses = await suite.db
    .select({ name: kitchenCourses.name, customerNames: kitchenCourses.customerNames })
    .from(kitchenCourses)
    .orderBy(kitchenCourses.displayOrder);
  expect(courses).toEqual(
    (["Drinks", "Sharing plates", "Starters", "Mains", "Desserts", "Coffee"] as const).map(
      (name) => {
        const translations = STARTER_COURSE_NAMES[name];
        return {
          name,
          customerNames: {
            en: name,
            es: translations.es,
            ...(regional === undefined ? {} : { [regional]: translations[regional] }),
          },
        };
      },
    ),
  );
});

it.each([
  ["Barcelona", "ca", "Cafè", "Carta", "Cuina", "Àpat del personal", "Cambrer"],
  ["Valencia", "ca-ES-valencia", "Café", "Carta", "Cuina", "Menjar del personal", "Cambrer"],
  ["A Coruña", "gl", "Café", "Carta", "Cociña", "Comida do persoal", "Camareiro"],
  ["Madrid", "eu", "Kafea", "Menua", "Sukaldea", "Langileen otordua", "Zerbitzaria"],
] as const)(
  "writes starters in %s with working language %s",
  async (province, staffLanguage, course, menu, station, reason, waiter) => {
    const venue = { ...request(), province, staffLanguage };
    await applyVenue(planVenue(venue, ALL_MODULES), { db: suite.db, modules: ALL_MODULES });
    const [lastCourse] = await suite.db
      .select({ name: kitchenCourses.name, customerNames: kitchenCourses.customerNames })
      .from(kitchenCourses)
      .orderBy(sql`${kitchenCourses.displayOrder} desc`)
      .limit(1);
    expect.soft(lastCourse).toEqual({
      name: course,
      customerNames: {
        en: "Coffee",
        es: STARTER_COURSE_NAMES.Coffee.es,
        ...(staffLanguage === "eu" ? {} : { [staffLanguage]: course }),
      },
    });
    expect.soft(suite.db.all(sql`select name from menus`)).toEqual([{ name: menu }]);
    expect
      .soft(suite.db.all(sql`select name from kitchen_stations where is_default = 1`))
      .toEqual([{ name: station }]);
    expect(suite.db.all(sql`select name from adjustment_reasons`)).toContainEqual({ name: reason });
    expect(suite.db.all(sql`select name from device_profiles where starter = 'waiter'`)).toEqual([
      { name: waiter },
    ]);
  },
);

it("keeps authored starters and profiles when a retry changes the working language", async () => {
  const initial = { ...request("B10000015"), staffLanguage: "en" as const };
  await applyVenue(planVenue(initial, ALL_MODULES), { db: suite.db, modules: ALL_MODULES });
  await suite.db.execute(
    sql`update device_profiles set name = 'House counter' where name = 'Counter'`,
  );
  await suite.db.execute(sql`update menus set name = 'House menu'`);
  await suite.db.execute(
    sql`update kitchen_courses set name = 'House mains' where starter_key = 'mains'`,
  );
  const profiles = await suite.db.select().from(deviceProfiles).orderBy(deviceProfiles.id);
  const result = await applyVenue(planVenue({ ...initial, staffLanguage: "es" }, ALL_MODULES), {
    db: suite.db,
    modules: ALL_MODULES,
  });
  expect(await suite.db.select().from(deviceProfiles).orderBy(deviceProfiles.id)).toEqual(profiles);
  expect(suite.db.all(sql`select name from menus`)).toEqual([{ name: "House menu" }]);
  expect(suite.db.all(sql`select name from kitchen_courses order by display_order`)).toEqual(
    ["Drinks", "Sharing plates", "Starters", "House mains", "Desserts", "Coffee"].map((name) => ({
      name,
    })),
  );
  expect(result.seeded).toEqual([]);
});

it("saves the working language chosen at setup, and a reusing retry's new choice", async () => {
  const initial = {
    ...request("B10000015"),
    province: "Madrid",
    staffLanguage: "ca-ES-valencia" as const,
  };
  await applyVenue(planVenue(initial, ALL_MODULES), { db: suite.db, modules: ALL_MODULES });
  expect(await readVenueStaffLanguage(suite.db)).toBe("ca-ES-valencia");
  await applyVenue(planVenue({ ...initial, staffLanguage: "gl" }, ALL_MODULES), {
    db: suite.db,
    modules: ALL_MODULES,
  });
  expect(await readVenueStaffLanguage(suite.db)).toBe("gl");
});

it.each([undefined, "en", "es"] as const)(
  "passes the original fiscal seed input without starter options for choice %s",
  async (staffLanguage) => {
    const initialNodeId = "f58d395b-c9c5-474a-bf11-d19293934055";
    const initialAdministratorId = "80b2ab2b-ed9b-49eb-8fa2-6c55d6640d7f";
    const setup = allocationFixture({
      node: { nodeId: nodeId(initialNodeId) },
      operatorId: initialAdministratorId,
      identity: "S000001",
      taxpayerNif: "B10000015",
      bases: SERIES_BASES,
    }).request("setup");
    const calls: unknown[][] = [];
    const rawInputs: unknown[] = [];
    const preparedInputs: unknown[] = [];
    const modules = ALL_MODULES.map((module): WaitronModule => {
      if (module.name !== "fiscal-verifactu") return module;
      const seed = module.provisioning!.seed!;
      return {
        ...module,
        operations: {
          prepare(operation, run) {
            rawInputs.push(structuredClone(operation.input));
            return setup.preparation.prepare(operation, (prepared) => {
              preparedInputs.push(prepared.input);
              return run(prepared);
            });
          },
        },
        provisioning: {
          ...module.provisioning!,
          seed: {
            ...seed,
            run: (...args: Parameters<typeof seed.run>) => {
              calls.push(args);
              return seed.run(...args);
            },
          },
        },
      };
    });
    await stampDeployment(suite.db, "preproduction");
    await realApplyVenue(
      planVenue(
        {
          ...request("B10000015"),
          fullSeriesCode: "FF",
          fullCorrectiveSeriesCode: "RF",
          ...(staffLanguage === undefined ? {} : { staffLanguage }),
        },
        modules,
      ),
      {
        db: suite.db,
        modules,
        initialNodeId,
        initialAdministratorId,
        moduleInputs: new Map([
          [
            "fiscal-verifactu",
            {
              eventId: setup.binding.eventId,
              sourceId: setup.binding.sourceId,
              input: setup.input,
            },
          ],
        ]),
      },
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]).toHaveLength(3);
    expect(rawInputs).toEqual([setup.input]);
    expect(preparedInputs).toHaveLength(1);
    expect((calls[0]![2] as { input: unknown }).input).toBe(preparedInputs[0]);
    expect(calls[0]![2]).toMatchObject({ binding: setup.binding });
    expect(Object.keys(calls[0]![2] as object).sort()).toEqual(["authority", "binding", "input"]);
  },
);

it("keeps starter options out of an operation without a preparation seat", async () => {
  const calls: unknown[][] = [];
  const input = { chosen: "existing operation input" };
  const recorder = fakeModule("probe", {
    provisioning: {
      seed: {
        summary: "record operation",
        run: async (...args) => {
          calls.push(args);
          return "recorded";
        },
      },
    },
  });
  const modules = [...ALL_MODULES, recorder];
  await applyVenue(planVenue({ ...request("B10000015"), staffLanguage: "en" }, modules), {
    db: suite.db,
    modules,
    moduleInputs: new Map([["probe", { eventId: "probe-event", sourceId: "probe-source", input }]]),
  });
  expect(calls).toHaveLength(1);
  expect(calls[0]).toHaveLength(3);
  expect((calls[0]![2] as { input: unknown }).input).toBe(input);
});

it("first setup writes the venue document and an identical reapply keeps its revision", async () => {
  const plan = planVenue(request("B10000002"), ALL_MODULES);
  const first = await applyVenue(plan, { db: suite.db, modules: ALL_MODULES });
  const read = () =>
    suite.db.all(
      sql`select version, revision, doc, updated_by from settings where module = 'venue'`,
    );
  const expected = [
    {
      version: 1,
      revision: 2,
      doc: JSON.stringify({
        privacyNoticeUrl: null,
        privacyEmail: null,
        cloudVenueId: null,
        streamId: null,
        name: "Mostrador",
        fiscalTerritory: "ES-common",
        invoiceLocales: ["es-ES"],
        contentLanguages: ["es", "en"],
        defaultContentLanguage: "es",
        holidayArea: null,
        addressLine1: "Calle Mayor 1",
        addressLine2: null,
        postalCode: "28013",
        city: "Madrid",
        province: "Madrid",
        bankAccount: null,
        staffLanguage: "es",
      }),
      updated_by: null,
    },
  ];
  expect(read()).toEqual(expected);
  const second = await applyVenue(plan, { db: suite.db, modules: ALL_MODULES });
  expect(second.nodeId).toBe(first.nodeId);
  expect(read()).toEqual(expected);
});

describe("applyVenue: the one taxpayer row", () => {
  it("stores the taxpayer domicile without copying the venue address", async () => {
    await applyVenue(
      planVenue(
        { ...request("B10000007"), taxpayerDomicile: "Calle Fiscal 8, 28013 Madrid" },
        ALL_MODULES,
      ),
      { db: suite.db, modules: ALL_MODULES },
    );

    const taxpayer = await suite.db.execute<{ taxpayer_domicile: string }>(
      sql`select taxpayer_domicile from taxpayer where id = 1`,
    );
    const venueDoc = await suite.db.execute<{ address_line1: string }>(
      sql`select json_extract(doc, '$.addressLine1') as address_line1 from settings where module = 'venue'`,
    );
    expect(taxpayer.rows).toEqual([{ taxpayer_domicile: "Calle Fiscal 8, 28013 Madrid" }]);
    expect(venueDoc.rows).toEqual([{ address_line1: "Calle Mayor 1" }]);
  });

  it("creates it with id 1 on a fresh database", async () => {
    await applyVenue(planVenue(request("B10000001"), ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });

    const rows = await suite.db.execute<{ id: number; country: string; tax_id: string }>(
      sql`select id, country, tax_id from taxpayer`,
    );
    expect(rows.rows).toEqual([{ id: 1, country: "ES", tax_id: "B10000001" }]);
  });

  it("is an idempotent no-op when the same country and tax id are applied again", async () => {
    const plan = planVenue(request("B10000002"), ALL_MODULES);
    await applyVenue(plan, { db: suite.db, modules: ALL_MODULES });
    await applyVenue(plan, { db: suite.db, modules: ALL_MODULES });

    const rows = await suite.db.execute<{ id: number; country: string; tax_id: string }>(
      sql`select id, country, tax_id from taxpayer`,
    );
    expect(rows.rows).toEqual([{ id: 1, country: "ES", tax_id: "B10000002" }]);
  });

  it("reuses a venue when a retry gives the same day cutover without seconds", async () => {
    const first = await applyVenue(planVenue(request("B10000005"), ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });
    const shortCutover = request("B10000005");
    shortCutover.dayCutover = "06:00";
    const retry = applyVenue(planVenue(shortCutover, ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });

    await expect(retry).resolves.toMatchObject({
      nodeId: first.nodeId,
      seriesIds: first.seriesIds,
    });
    const rows = await suite.db.execute<{ day_cutover: string }>(
      sql`select day_cutover from day_cutover_changes where effective_business_day = '2000-01-01'`,
    );
    expect(rows.rows).toEqual([{ day_cutover: "06:00:00" }]);
  });

  it("reuses a venue whose stored day cutover has no seconds", async () => {
    const first = await applyVenue(planVenue(request("B10000006"), ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });

    await suite.db.run(sql`PRAGMA ignore_check_constraints = on`);
    try {
      await suite.db.run(
        sql`delete from day_cutover_changes where effective_business_day = '2000-01-01'`,
      );
      await suite.db.run(sql`insert into day_cutover_changes values ('2000-01-01', '06:00')`);
    } finally {
      await suite.db.run(sql`PRAGMA ignore_check_constraints = off`);
    }

    await expect(
      applyVenue(planVenue(request("B10000006"), ALL_MODULES), {
        db: suite.db,
        modules: ALL_MODULES,
      }),
    ).resolves.toMatchObject({ nodeId: first.nodeId });
  });

  it("refuses a re-run whose tax id differs, by name", async () => {
    await applyVenue(planVenue(request("B10000003"), ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });

    await expect(
      applyVenue(planVenue(request("B10000004"), ALL_MODULES), {
        db: suite.db,
        modules: ALL_MODULES,
      }),
    ).rejects.toMatchObject({ code: "provisioning.taxpayer_identity_mismatch" });

    const rows = await suite.db.execute<{ tax_id: string }>(sql`select tax_id from taxpayer`);
    expect(rows.rows).toEqual([{ tax_id: "B10000003" }]);
  });
});

describe("applyVenue", () => {
  it("provisions a sellable venue: taxpayer, venue, node, live SIF, four series, and no till", async () => {
    const result = await applyVenue(planVenue(request(), ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });

    const counts = await suite.db.execute<{
      taxpayer: number;
      nodes: number;
      series: number;
      sif: number;
      default_stations: number;
      default_departments: number;
      counter_zones: number;
      devices: number;
    }>(sql`
      select
        (select count(*) from devices) as devices,
        (select count(*) from taxpayer where id = 1) as taxpayer,
        (select count(*) from nodes where id = ${result.nodeId}) as nodes,
        (select count(*) from invoice_series where node_id = ${result.nodeId}) as series,
        (select count(*) from verifactu_identities where node_id = ${result.nodeId} and revocado_en is null) as sif,
        (select count(*) from kitchen_stations
           where is_default and active) as default_stations,
        (select count(*) from departments
           where is_default and active) as default_departments,
        (select count(*) from floor_zones
           where is_counter_default) as counter_zones`);
    expect(counts.rows[0]).toEqual({
      taxpayer: 1,
      nodes: 1,
      series: 4,
      sif: 1,
      default_stations: 1,
      default_departments: 1,
      counter_zones: 1,
      devices: 0,
    });
    expect(result).not.toHaveProperty("tillId");

    const series = await suite.db.execute<{ purpose: string }>(sql`
      select purpose from invoice_series where node_id = ${result.nodeId} order by purpose`);
    expect(series.rows.map((r) => r.purpose)).toEqual([
      "corrective",
      "full",
      "full_corrective",
      "standard",
    ]);

    const node = await suite.db.execute<{ filing_module: string; tax_module: string }>(sql`
      select filing_module, tax_module from nodes where id = ${result.nodeId}`);
    expect(node.rows[0]).toEqual({ filing_module: "verifactu", tax_module: "vat" });

    // verifactu_identities.nif came from the taxpayer's tax_id, never an argument.
    const sif = await suite.db.execute<{ nif: string; numero_instalacion: string }>(sql`
      select nif, numero_instalacion from verifactu_identities where node_id = ${result.nodeId} and revocado_en is null`);
    expect(sif.rows[0]?.nif).toBe("B12345678");
    expect(sif.rows[0]?.numero_instalacion).toBe("S000001");
    expect(result.seeded).toEqual([
      {
        module: "menu",
        report: "initial menu ready",
      },
      {
        module: "venue-service",
        report: "default department and counter zone ready",
      },
      {
        module: "payments",
        report: "tips enabled",
      },
      {
        module: "fiscal-verifactu",
        report: expect.stringMatching(
          /^SIF [0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12} \(installation S000001\)$/,
        ),
      },
      {
        module: "adjustments",
        report: "starter void and comp reasons ready",
      },
    ]);
  });

  it("seeds exactly one admin person carrying the display name, role, and pin hash", async () => {
    const seedRequest = request("B55555555");
    seedRequest.admin = {
      displayName: "Alicia",
      pinHash: "scrypt$abc$def",
      passwordHash: "scrypt$pwd$hash",
      email: "owner@example.test",
    };
    await applyVenue(planVenue(seedRequest, ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });

    const seededPeople = await suite.db.execute<{
      id: string;
      display_name: string;
      role: string | null;
      first_names: string | null;
      last_names: string | null;
      locale: string | null;
      pin_hash: string;
      password_hash: string;
    }>(sql`
      select id, display_name, first_names, last_names, locale, pin_hash, password_hash
      from persons `);
    const people = { rows: [] as Omit<(typeof seededPeople.rows)[number], "id">[] };
    for (const { id, ...person } of seededPeople.rows)
      people.rows.push({ ...person, role: await builtInRoleForTest(suite.db, id) });
    expect(
      await suite.db
        .select({
          kind: activityLog.kind,
          personId: activityLog.personId,
          subjectId: activityLog.subjectId,
          data: activityLog.data,
        })
        .from(activityLog)
        .where(eq(activityLog.kind, "access_role.member_added")),
    ).toEqual([
      {
        kind: "access_role.member_added",
        personId: null,
        subjectId: seededPeople.rows[0]!.id,
        data: { roleId: expect.any(String), builtInKey: "admin", name: null },
      },
    ]);
    expect(people.rows).toHaveLength(1);
    expect(people.rows[0]).toEqual({
      display_name: "Alicia",
      role: "admin",
      first_names: null,
      last_names: null,
      locale: null,
      pin_hash: "scrypt$abc$def",
      password_hash: "scrypt$pwd$hash",
    });
  });

  it("writes the admin's real names and UI language onto the seeded person when the request carries them", async () => {
    const seedRequest = request("B31313131");
    seedRequest.admin = {
      displayName: "Clint",
      firstNames: "Clinton",
      lastNames: "Gormley",
      locale: "en-GB",
      pinHash: "scrypt$abc$def",
      passwordHash: "scrypt$pwd$hash",
      email: "clinton@example.test",
    };
    await applyVenue(planVenue(seedRequest, ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });

    const people = await suite.db.execute<{
      display_name: string;
      first_names: string | null;
      last_names: string | null;
      locale: string | null;
    }>(sql`
      select display_name, first_names, last_names, locale
      from persons `);
    expect(people.rows).toEqual([
      { display_name: "Clint", first_names: "Clinton", last_names: "Gormley", locale: "en-GB" },
    ]);
  });

  it("starts Counter and Waiter at the counter with every zone in their department, leaving Kitchen unscoped", async () => {
    const venue = request("B10101010");
    await applyVenue(planVenue({ ...venue, name: "Harbour Bar" }, ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });

    const scopes = await suite.db.execute<{
      name: string;
      starter: string | null;
      department: string | null;
      starting_zone: string | null;
      every_zone: number | null;
    }>(sql`
      select p.name, p.starter, d.name as department, z.name as starting_zone,
             case when p.order_department_id is not null then p.order_zone_ids is null end as every_zone
      from device_profiles p
      left join departments d on d.id = p.order_department_id
      left join floor_zones z on z.id = p.order_starting_zone_id
      order by p.starter`);
    expect(scopes.rows).toEqual([
      {
        name: STARTER_PROFILE_NAMES.Kitchen.es,
        starter: null,
        department: null,
        starting_zone: null,
        every_zone: null,
      },
      {
        name: STARTER_PROFILE_NAMES.Counter.es,
        starter: "counter",
        department: "Harbour Bar",
        starting_zone: STARTER_ZONE_NAMES.Counter.es,
        every_zone: 1,
      },
      {
        name: "Camarero",
        starter: "waiter",
        department: "Harbour Bar",
        starting_zone: STARTER_ZONE_NAMES.Counter.es,
        every_zone: 1,
      },
    ]);
  });

  it("seeds exactly the three starter device profiles (names in the staff language, no canvas, form-factor caps)", async () => {
    await applyVenue(planVenue(request("B10101010"), ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });

    const [admin] = await suite.db.select({ id: persons.id }).from(persons);
    expect(await suite.db.select().from(dashboardSessions)).toEqual([]);
    expect(
      (
        await readActivityForPerson(suite.db, admin!.id, {
          kinds: ["dashboard.signed_in", "dashboard.signed_out"],
        })
      ).map(({ kind, personId, subjectId, data }) => ({ kind, personId, subjectId, data })),
    ).toEqual([
      {
        kind: "dashboard.signed_in",
        personId: admin!.id,
        subjectId: admin!.id,
        data: { method: "setup" },
      },
      {
        kind: "dashboard.signed_out",
        personId: admin!.id,
        subjectId: admin!.id,
        data: { reason: "operation_finished" },
      },
    ]);

    const [defaultStation] = await suite.db
      .select({ id: kitchenStations.id })
      .from(kitchenStations)
      .where(and(eq(kitchenStations.isDefault, true), eq(kitchenStations.active, true)));
    const profiles = await suite.db
      .select({
        name: deviceProfiles.name,
        starter: deviceProfiles.starter,
        formFactor: deviceProfiles.formFactor,
        capabilities: deviceProfiles.capabilities,
        kitchenViews: deviceProfiles.kitchenViews,
        inactivity_timeout_seconds: deviceProfiles.inactivityTimeoutSeconds,
      })
      .from(deviceProfiles)
      .orderBy(deviceProfiles.starter);
    expect(profiles).toEqual([
      {
        name: STARTER_PROFILE_NAMES.Kitchen.es,
        starter: null,
        formFactor: "kds",
        capabilities: ["prepare-orders", "take-orders", "hand-over-orders"],
        kitchenViews: { station: { stationIds: [defaultStation!.id], zoneIds: null } },
        inactivity_timeout_seconds: null,
      },
      {
        name: STARTER_PROFILE_NAMES.Counter.es,
        starter: "counter",
        formFactor: "pos",
        capabilities: [
          "integrated-card-payment",
          "open-cash-drawer",
          "print-receipt",
          "show-station",
          "show-expo",
          "show-schedule",
          "take-cash",
          "take-orders",
          "hand-keyed-card-payment",
          "prepare-orders",
          "hand-over-orders",
          "run-the-pass",
          "clock-in",
          "close-deferred",
        ],
        kitchenViews: {},
        inactivity_timeout_seconds: 300,
      },
      {
        name: "Camarero",
        starter: "waiter",
        formFactor: "pos",
        capabilities: [
          "take-orders",
          "take-cash",
          "integrated-card-payment",
          "hand-keyed-card-payment",
          "print-receipt",
          "prepare-orders",
          "hand-over-orders",
          "clock-in",
        ],
        kitchenViews: {},
        inactivity_timeout_seconds: 300,
      },
    ]);
  });

  it("seeds the starter profiles only once across re-runs (idempotent find-or-create by name)", async () => {
    await applyVenue(planVenue(request("B20202020"), ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });
    await applyVenue(planVenue(request("B20202020"), ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });
    const count = await suite.db.execute<{ n: number }>(sql`
      select count(*) as n from device_profiles `);
    expect(count.rows[0]?.n).toBe(3);
  });

  it("writes the admin's required dashboard email", async () => {
    const withEmail = request("B66666666");
    withEmail.admin = {
      displayName: "Owner",
      pinHash: "scrypt$abc$def",
      passwordHash: "scrypt$pwd$hash",
      email: "owner@x.com",
    };
    await applyVenue(planVenue(withEmail, ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });

    const seeded = { rows: [] as { email: string | null }[] };
    for (const person of (
      await suite.db.execute<{ id: string; email: string | null }>(
        sql`select id, email from persons`,
      )
    ).rows) {
      if ((await builtInRoleForTest(suite.db, person.id)) === "admin")
        seeded.rows.push({ email: person.email });
    }
    expect(seeded.rows[0]?.email).toBe("owner@x.com");
  });

  it("reuses the taxpayer row on a re-run rather than duplicating it (spec D8)", async () => {
    const first = await applyVenue(planVenue(request("B99999999"), ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });
    const second = await applyVenue(planVenue(request("B99999999"), ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });

    const taxpayer = await suite.db.execute<{ n: number }>(sql`
      select count(*) as n from taxpayer where country = 'ES' and tax_id = 'B99999999'`);
    expect(taxpayer.rows[0]?.n).toBe(1);
    expect(second.nodeId).toBe(first.nodeId);
    const venueRows = await suite.db.execute<{
      venues: number;
      devices: number;
      nodes: number;
    }>(sql`
      select
        (select count(*) from settings where module = 'venue') as venues,
        (select count(*) from devices ) as devices,
        (select count(*) from nodes ) as nodes`);
    expect(venueRows.rows[0]).toEqual({ venues: 1, devices: 0, nodes: 1 });
  });

  it("refuses a different operational venue for the same taxpayer", async () => {
    const firstRequest = request("B12121212");
    await applyVenue(planVenue(firstRequest, ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });
    const secondRequest = request("B12121212");
    secondRequest.name = "Another venue";

    await expect(
      applyVenue(planVenue(secondRequest, ALL_MODULES), {
        db: suite.db,
        modules: ALL_MODULES,
      }),
    ).rejects.toMatchObject({ code: "provisioning.second_venue" });

    const venues = await suite.db.execute<{ n: number }>(sql`
      select count(*) as n from settings where module = 'venue'
      `);
    expect(venues.rows[0]?.n).toBe(1);
  });

  describe("refuses a same-taxpayer re-run whose venue differs from the stored one", () => {
    async function provisionThenReapply(plan: VenueAction[]): Promise<void> {
      await applyVenue(planVenue(request("B13131313"), ALL_MODULES), {
        db: suite.db,
        modules: ALL_MODULES,
      });
      await expect(applyVenue(plan, { db: suite.db, modules: ALL_MODULES })).rejects.toMatchObject({
        code: "provisioning.second_venue",
      });
    }

    function withNode(change: Partial<Extract<VenueAction, { kind: "create-node" }>>) {
      return planVenue(request("B13131313"), ALL_MODULES).map((a) =>
        a.kind === "create-node" ? { ...a, ...change } : a,
      );
    }

    it.each([
      ["name", { name: "Otro nodo" }],
      ["filing module", { filingModule: "none" }],
      ["tax module", { taxModule: "igic" }],
    ] as const)("when the node's %s differs, and adds no node", async (_field, change) => {
      await provisionThenReapply(withNode(change));

      const nodes = await suite.db.execute<{ n: number }>(sql`select count(*) as n from nodes`);
      expect(nodes.rows[0]?.n).toBe(1);
    });

    it("when its receipt languages differ", async () => {
      await provisionThenReapply(
        planVenue({ ...request("B13131313"), invoiceLocales: ["en-GB"] }, ALL_MODULES),
      );
    });

    it("when the plan names a series the node does not have, and adds no series", async () => {
      const otherSeries = { ...request("B13131313"), seriesCode: "B" };
      await provisionThenReapply(planVenue(otherSeries, ALL_MODULES));

      const series = await suite.db.execute<{ code: string }>(
        sql`select code from invoice_series order by code`,
      );
      expect(series.rows).toEqual([
        { code: "A-S000001" },
        { code: "F-S000001" },
        { code: "FR-S000001" },
        { code: "R-S000001" },
      ]);
    });
  });

  it("collapses country/taxId case + surrounding-whitespace variants to ONE taxpayer on re-run (no duplicate, no PK error)", async () => {
    // The count cannot exceed 1 (`taxpayer.id` is pinned to 1): what this catches is ensure-taxpayer's
    // identity comparison refusing the re-run.
    await applyVenue(planVenue(request("B88888888"), ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });
    await applyVenue(planVenue({ ...request("b88888888"), country: "es" }, ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });

    const taxpayer = await suite.db.execute<{ n: number }>(sql`
      select count(*) as n from taxpayer
      where upper(country) = 'ES' and upper(tax_id) = 'B88888888'`);
    expect(taxpayer.rows[0]?.n).toBe(1);
  });

  it("seeds the admin only once across same-venue re-runs", async () => {
    await applyVenue(planVenue(request("B77777777"), ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });
    await applyVenue(planVenue(request("B77777777"), ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });

    const admins = { rows: [{ n: 0 }] };
    for (const person of (await suite.db.execute<{ id: string }>(sql`select id from persons`))
      .rows) {
      if ((await builtInRoleForTest(suite.db, person.id)) === "admin") admins.rows[0]!.n++;
    }
    expect(admins.rows[0]?.n).toBe(1);
  });

  it("does not mint another node or installation on a same-venue re-run", async () => {
    const a = await applyVenue(planVenue(request("B11111111"), ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });
    const b = await applyVenue(planVenue(request("B11111111"), ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });
    expect(a.nodeId).toBe(b.nodeId);
    const installs = await suite.db.execute<{ numero_instalacion: number }>(sql`
      select numero_instalacion from verifactu_identities
      where node_id in (${a.nodeId}, ${b.nodeId}) and revocado_en is null`);
    expect(installs.rows).toHaveLength(1);
  });

  it("refuses a plan with no ensure-taxpayer — the scope it adopts must be present", async () => {
    const withoutTaxpayer = planVenue(request(), ALL_MODULES).filter(
      (a) => a.kind !== "ensure-taxpayer",
    );
    await expect(
      applyVenue(withoutTaxpayer, { db: suite.db, modules: ALL_MODULES }),
    ).rejects.toThrow("applyVenue: plan is missing ensure-taxpayer");
  });

  it("refuses a plan with no create-node — a venue that files nothing is not complete", async () => {
    // Dropping create-node with everything that depends on it clears every ordering guard.
    const withoutNode = planVenue(request("B48484848"), ALL_MODULES).filter(
      (a) => a.kind !== "create-node" && a.kind !== "seed-module" && a.kind !== "create-series",
    );
    await expect(applyVenue(withoutNode, { db: suite.db, modules: ALL_MODULES })).rejects.toThrow(
      "applyVenue: plan is missing create-node",
    );
  });

  it("never returns a phantom series id when ON CONFLICT drops a colliding series", async () => {
    // Hand-built, because planVenue rejects equal codes.
    const taxId = "B22222222";
    const collidingPlan: VenueAction[] = [
      { kind: "ensure-taxpayer", country: "ES", taxId, legalName: "Deli SL" },
      {
        kind: "create-venue",
        name: "Mostrador",
        fiscalTerritory: "ES-common",
        invoiceLocales: ["es-ES"],
        addressLine1: "Calle Mayor 1",
        addressLine2: null,
        postalCode: "28013",
        city: "Madrid",
        province: "Madrid",
        timeZone: "Europe/Madrid",
        dayCutover: "06:00:00",
        stationName: STARTER_STATION_NAMES.Kitchen.es,
        staffLanguage: "es",
      },
      { kind: "create-node", name: "Mostrador", filingModule: "verifactu", taxModule: "vat" },
      { kind: "seed-module", module: "fiscal-verifactu", summary: "s" },
      { kind: "create-series", code: "A", purpose: "standard" },
      { kind: "create-series", code: "A", purpose: "corrective" },
    ];

    const result = await realApplyVenue(collidingPlan, {
      db: suite.db,
      modules: [
        fakeModule("fiscal-verifactu", {
          fiscal: FISCAL_SLOT,
          provisioning: {
            seed: {
              summary: "generic-series fixture",
              async run() {
                return "fixture ready";
              },
            },
          },
        }),
      ],
    });
    expect(result.seriesIds).toHaveLength(1);

    const series = await suite.db.execute<{ n: number }>(sql`
      select count(*) as n from invoice_series where node_id = ${result.nodeId}`);
    expect(series.rows[0]?.n).toBe(1);
  });

  describe("guards a malformed plan whose actions arrive out of order", () => {
    // Unreachable from planVenue, so each plan is hand-built.
    const taxId = "B33333333";
    const ensure: VenueAction = {
      kind: "ensure-taxpayer",
      country: "ES",
      taxId,
      legalName: "Deli SL",
    };
    const createVenue: VenueAction = {
      kind: "create-venue",
      name: "Mostrador",
      fiscalTerritory: "ES-common",
      invoiceLocales: ["es-ES"],
      addressLine1: "Calle Mayor 1",
      addressLine2: null,
      postalCode: "28013",
      city: "Madrid",
      province: "Madrid",
      timeZone: "Europe/Madrid",
      dayCutover: "06:00:00",
      stationName: STARTER_STATION_NAMES.Kitchen.es,
      staffLanguage: "es",
    };

    it.each([
      {
        name: "seed-device-profiles before seed-admin",
        plan: [
          ensure,
          {
            kind: "seed-device-profiles",
            profiles: [
              {
                name: "Counter",
                formFactor: "pos",
                starter: null,
                capabilities: [],
                inactivityTimeoutSeconds: null,
              },
            ],
          } as VenueAction,
        ],
        message: "applyVenue: seed-device-profiles before seed-admin",
      },
      {
        name: "create-node before create-venue",
        plan: [
          ensure,
          {
            kind: "create-node",
            name: "Mostrador",
            filingModule: "verifactu",
            taxModule: "vat",
          } as VenueAction,
        ],
        message: "applyVenue: create-node before create-venue",
      },
      {
        name: "seed-module before create-node",
        plan: [
          ensure,
          createVenue,
          { kind: "seed-module", module: "fiscal-verifactu", summary: "s" } as VenueAction,
        ],
        message: "applyVenue: seed-module before create-node",
      },
      {
        name: "create-series before create-node",
        plan: [
          ensure,
          createVenue,
          { kind: "create-series", code: "A", purpose: "standard" } as VenueAction,
        ],
        message: "applyVenue: create-series before create-node",
      },
    ])("throws a clear error for $name, not a raw SQL error", async ({ plan, message }) => {
      await expect(applyVenue(plan, { db: suite.db, modules: ALL_MODULES })).rejects.toThrow(
        message,
      );
    });
  });

  describe("seed-module runs the named module's seed inside the venue transaction", () => {
    const seeded: string[] = [];
    const recorder = fakeModule("probe", {
      provisioning: {
        seed: {
          summary: "record the node",
          run: async (_tx, node) => {
            seeded.push(node.nodeId);
            return `recorded ${node.nodeId}`;
          },
        },
      },
    });
    const exploding = fakeModule("boom", {
      provisioning: {
        seed: {
          summary: "explode",
          run: async () => {
            throw new Error("seed failed");
          },
        },
      },
    });

    it("runs the seed with the node it just created and reports its line", async () => {
      const modules = [...ALL_MODULES, recorder];
      const result = await applyVenue(planVenue(request("B47474747"), modules), {
        db: suite.db,
        modules,
      });
      expect(seeded).toContain(result.nodeId);
      expect(result.seeded.map((s) => s.module)).toEqual([
        "menu",
        "venue-service",
        "payments",
        "fiscal-verifactu",
        "adjustments",
        "probe",
      ]);
      expect(result.seeded[5]).toEqual({ module: "probe", report: `recorded ${result.nodeId}` });
    });

    it("a throwing seed rolls the whole venue back — no taxpayer row survives", async () => {
      // The reason the seed runs INSIDE the venue transaction: a module that cannot establish its
      // state must leave no half-built venue behind, least of all a fiscal chain.
      const modules = [...ALL_MODULES, exploding];
      const taxId = "B51515151";
      await expect(
        applyVenue(planVenue(request(taxId), modules), { db: suite.db, modules }),
      ).rejects.toThrow("seed failed");
      const taxpayer = await suite.db.execute(
        sql`select 1 from taxpayer where country = 'ES' and tax_id = ${taxId}`,
      );
      expect(taxpayer.rows).toEqual([]);
    });

    it("refuses a plan naming a module the deps do not hold, or one without a seed", async () => {
      const plan = planVenue(request("B66666666"), [...ALL_MODULES, recorder]);
      const refusal =
        "applyVenue: seed-module names probe, which is not in deps.modules or declares no seed";
      await expect(applyVenue(plan, { db: suite.db, modules: ALL_MODULES })).rejects.toThrow(
        refusal,
      );
      // Held, but with no seed: only `deps.modules` decides what runs, never the plan.
      const seedless = fakeModule(recorder.name);
      await expect(
        applyVenue(plan, { db: suite.db, modules: [...ALL_MODULES, seedless] }),
      ).rejects.toThrow(refusal);
    });
  });
});

it.each([
  ["name", "Another venue"],
  ["addressLine1", "Calle nueva 2"],
  ["addressLine2", "Upper floor"],
  ["postalCode", "28014"],
  ["city", "Alcalá de Henares"],
  ["province", "Barcelona"],
  ["timeZone", "Atlantic/Canary"],
  ["dayCutover", "04:30"],
] as const)(
  "creation refuses to overwrite an existing venue's %s and retains its identity and series",
  async (field, value) => {
    const initialRequest = request("B55664422");
    const initial = await applyVenue(planVenue(initialRequest, ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });
    const before = Object.fromEntries(
      ["taxpayer", "settings", "nodes", "invoice_series", "verifactu_identities"].map((table) => [
        table,
        suite.db.all(sql`select * from ${sql.identifier(table)} order by rowid`),
      ]),
    );
    const changed = request("B55664422");
    Object.assign(changed, { [field]: value });
    await expect(
      applyVenue(planVenue(changed, ALL_MODULES), { db: suite.db, modules: ALL_MODULES }),
    ).rejects.toMatchObject({ code: "provisioning.second_venue" });
    for (const [table, rows] of Object.entries(before))
      expect(suite.db.all(sql`select * from ${sql.identifier(table)} order by rowid`)).toEqual(
        rows,
      );
    const replay = await applyVenue(planVenue(initialRequest, ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    });
    expect(replay).toEqual({ ...initial, seeded: [] });
    for (const [table, rows] of Object.entries(before))
      expect(suite.db.all(sql`select * from ${sql.identifier(table)} order by rowid`)).toEqual(
        rows,
      );
  },
);

it("reuses the current dated start without clearing the venue timeline", async () => {
  const original = request("B10000008");
  const first = await applyVenue(planVenue(original, ALL_MODULES), {
    db: suite.db,
    modules: ALL_MODULES,
  });

  await seedBusinessDay(suite.db, { dayCutover: "07:00:00" });
  await suite.db
    .insert(dayCutoverChanges)
    .values([{ effectiveBusinessDay: "2099-01-01", dayCutover: "03:00:00" }]);
  await suite.db
    .update(businessDaySettingsTable)
    .set({ revision: 4 })
    .where(eq(businessDaySettingsTable.module, "business_day"));
  const current = request("B10000008");
  current.dayCutover = "07:00";
  await expect(
    applyVenue(planVenue(current, ALL_MODULES), {
      db: suite.db,
      modules: ALL_MODULES,
    }),
  ).resolves.toMatchObject({ nodeId: first.nodeId });
  expect(await suite.db.select().from(dayCutoverChanges)).toHaveLength(2);
  expect(
    await suite.db
      .select({ revision: businessDaySettingsTable.revision })
      .from(businessDaySettingsTable)
      .where(eq(businessDaySettingsTable.module, "business_day")),
  ).toEqual([{ revision: 4 }]);
  await expect(
    applyVenue(planVenue(original, ALL_MODULES), { db: suite.db, modules: ALL_MODULES }),
  ).rejects.toMatchObject({ code: "provisioning.second_venue" });
});

it("first setup writes the zone document and the first day-start row", async () => {
  await applyVenue(planVenue(request("B10000019"), ALL_MODULES), {
    db: suite.db,
    modules: ALL_MODULES,
  });
  expect(await readSettings(suite.db, BUSINESS_DAY_SETTINGS)).toEqual({
    doc: { timeZone: "Europe/Madrid" },
    revision: 1,
  });
  expect(await suite.db.select().from(dayCutoverChanges)).toEqual([
    { effectiveBusinessDay: "2000-01-01", dayCutover: "06:00:00" },
  ]);
});

for (const [staffLanguage, name] of [
  ["en", "Team"],
  ["es", () => STARTER_JOB_ROLE_NAMES.Team.es],
] as const) {
  it(`setup's admin holds the starter job role in ${staffLanguage}`, async () => {
    const plan = planVenue({ ...request(), staffLanguage }, ALL_MODULES);
    await applyVenue(plan, { db: suite.db, modules: ALL_MODULES });
    await applyVenue(plan, { db: suite.db, modules: ALL_MODULES });
    const [admin] = suite.db.all<{ id: string }>(sql`select id from persons`);
    // Nobody signs in on a kitchen profile.
    for (const profile of await suite.db.select().from(deviceProfiles))
      expect(await canUseDeviceProfile(suite.db, profile.id, admin!.id), profile.name).toBe(
        profile.formFactor !== "kds",
      );
    const expectedName = typeof name === "string" ? name : name();
    expect(
      suite.db.all(sql`select r.name, p.display_name from person_staff_roles h
      join staff_roles r on r.id = h.staff_role_id join persons p on p.id = h.person_id`),
    ).toEqual([{ name: expectedName, display_name: "Owner" }]);
    expect(
      suite.db.all(sql`select a.person_id, a.subject_id, a.data from activity_log a
      where a.kind = 'job_role.member_added'`),
    ).toEqual([
      {
        person_id: null,
        subject_id: expect.any(String),
        data: JSON.stringify({
          staffRoleId: suite.db.all<{ id: string }>(sql`select id from staff_roles`)[0]!.id,
          name: expectedName,
        }),
      },
    ]);
  });
}
