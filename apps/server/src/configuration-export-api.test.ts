import { unzipSync } from "fflate";
import { mountPersonalDataExportApi, personalDataServerParts } from "./personal-data-export-api.js";
import { withInvoiceSeriesGuardDropped } from "@waitron/db/testing/seed.js";
import {
  openFreshManagementSession,
  openManagementSession,
} from "@waitron/identity/test/fixtures.js";
import { setFreshManagementSignIn } from "./testing/fresh-management-sign-in.js";
import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { loadKeyRing } from "@waitron/credentials";
import { randomUUID } from "node:crypto";
import {
  setProductVariants,
  updateMenuItem,
  createProduct,
  updateProduct,
  addProductToMenu,
  createMenu,
  previewMenu,
  publishMenu,
} from "@waitron/menu";
import { persons } from "@waitron/identity";
import { employmentTerms, employments, WORKFORCE_SETTINGS } from "@waitron/workforce";
import { menus, withTransaction, saveSettings, readSettings } from "@waitron/db";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { startManagementSession } from "@waitron/identity";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { applyHistoricalTestVenue as applyVenue } from "@waitron/provisioning/testing/allocated-venue";
import { planVenue, type VenueRequest, type VenueResult } from "@waitron/provisioning";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { writeArchiveSettings } from "./archive-settings.js";
import { schemaVersionsByModule } from "./backup-manifest.js";
import { mountConfigurationExportApi } from "./configuration-export-api.js";
import { decodeConfigurationBundle, encodeConfigurationBundle } from "./configuration-transfer.js";
import type { Logger } from "./logger.js";
import { ALL_MODULES } from "./modules.js";
import { MAX_CONFIGURATION_UPLOAD_BYTES } from "./setup-archive-upload.js";
import { writeStreamSettings } from "./stream-host.js";

const encoding = vi.hoisted(() => ({
  observe: false,
  order: [] as string[],
  before: undefined as undefined | (() => Promise<void>),
  after: undefined as undefined | (() => void),
  built: undefined as undefined | (() => void),
  length: undefined as undefined | number,
}));
vi.mock("./configuration-transfer.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./configuration-transfer.js")>();
  return {
    ...actual,
    buildConfigurationBundle: async (
      ...args: Parameters<typeof actual.buildConfigurationBundle>
    ) => {
      const bundle = await actual.buildConfigurationBundle(...args);
      encoding.built?.();
      return bundle;
    },
    encodeConfigurationBundleAsync: async (
      ...args: Parameters<typeof actual.encodeConfigurationBundleAsync>
    ) => {
      await encoding.before?.();
      const turn = encoding.observe ? setImmediate(() => encoding.order.push("turned")) : undefined;
      try {
        const bytes = await actual.encodeConfigurationBundleAsync(...args);
        if (encoding.observe) encoding.order.push("encoded");
        return encoding.length === undefined ? bytes : Buffer.alloc(encoding.length);
      } finally {
        if (turn !== undefined) clearImmediate(turn);
        encoding.after?.();
      }
    },
  };
});

const noopLog: Logger = () => {};
let venue: VenueResult;
let cookie: string;
let moduleVersions: Record<string, number>;

const request: VenueRequest = {
  country: "ES",
  taxId: "B44444444",
  legalName: "Prepared Export SL",
  name: "Prepared",
  invoiceLocales: ["es-ES"],
  fiscalTerritory: "ES-common",
  addressLine1: "Calle 1",
  addressLine2: null,
  postalCode: "28001",
  city: "Madrid",
  province: "Madrid",
  timeZone: "Europe/Madrid",
  dayCutover: "06:00",
  seriesCode: "F",
  fullSeriesCode: "FF",
  correctiveSeriesCode: "R",
  admin: {
    displayName: "Admin",
    email: "export@example.test",
    pinHash: "pin",
    passwordHash: "password",
  },
};

const suite = useVenueDb({
  resetPerTest: false,
  migrations: migrationOptionsFor(manifestSets(), null),
  setup: async (db) => {
    venue = await applyVenue(planVenue(request, ALL_MODULES), { db, modules: ALL_MODULES });
    moduleVersions = await schemaVersionsByModule({ venue: db, node: suite.node }, ALL_MODULES);
    cookie = await withTransaction(db, async (tx) => {
      const admin = await tx.execute<{ id: string }>(sql`
        select id from persons where id in (select person_roles.person_id from person_roles join roles on roles.id = person_roles.role_id where roles.built_in_key = 'admin')
      `);
      const session = await startManagementSession(tx, {
        method: "password",
        personId: admin.rows[0]!.id,
      });
      await setFreshManagementSignIn(tx, session.token);
      return `${MANAGEMENT_COOKIE}=${session.token}`;
    });
  },
});

function app(
  options: { clock?: boolean } & Partial<
    Pick<
      import("./configuration-export-api.js").ConfigurationExportDeps,
      "prepare" | "cloudOrigin" | "readCloudStatus"
    >
  > = {},
): Hono {
  const app = new Hono();
  mountConfigurationExportApi(
    app,
    {
      ...options,
      db: suite.db,
      cfg: venue,
      modules: ALL_MODULES,
      moduleVersions,
      ...(options.clock === false ? {} : { now: () => new Date("2026-09-09T00:00:00.000Z") }),
    },
    noopLog,
  );
  return app;
}

describe("configuration export API", () => {
  it("requires proof before preparing an export", async () => {
    await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie, false));
    try {
      const response = await app().request("/management-api/configuration-export", {
        method: "POST",
        headers: { cookie, "content-type": "application/json" },
        body: JSON.stringify({ passphrase: "a strong passphrase" }),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management_session.proof_required" },
      });
      expect(response.headers.get("content-disposition")).toBeNull();
    } finally {
      await withTransaction(suite.db, (tx) => setFreshManagementSignIn(tx, cookie));
    }
  });

  it("refuses an unproved staff session by permission before asking for proof", async () => {
    const { token } = await openManagementSession(suite.db, "staff");
    const response = await app().request("/management-api/configuration-export", {
      method: "POST",
      headers: { cookie: `${MANAGEMENT_COOKIE}=${token}`, "content-type": "application/json" },
      body: JSON.stringify({ passphrase: "a strong passphrase" }),
    });
    expect(response.status).toBe(403);
    expect(await response.json()).toMatchObject({ error: { code: "authorization.not_permitted" } });
  });

  it("requires an authenticated manager", async () => {
    const response = await app().request("/management-api/configuration-export", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ passphrase: "a strong passphrase" }),
    });
    expect(response.status).toBe(401);
  });

  it("answers a damaged stored settings document as a server failure", async () => {
    suite.db.execute(
      sql`insert into settings (module, version, revision, doc, updated_at) values ('adjustments', 1, 1, '{"maxBillComp":-1}', '2026-11-09T12:00:00.000Z')`,
    );
    try {
      const response = await app().request("/management-api/configuration-export", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ passphrase: "a strong passphrase" }),
      });
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        error: {
          code: "settings.invalid",
          params: { module: "adjustments", field: "maxBillComp" },
        },
      });
    } finally {
      suite.db.execute(sql`delete from settings where module = 'adjustments'`);
    }
  });

  it("answers the box's own missing invoice series as a server failure", async () => {
    await suite.db.execute(
      sql`update invoice_series set retired_at = '2026-09-01T00:00:00.000Z' where purpose = 'full' and retired_at is null`,
    );
    try {
      const response = await app().request("/management-api/configuration-export", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ passphrase: "a strong passphrase" }),
      });
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({
        error: { code: "configuration_export.source_invalid", params: { field: "venue" } },
      });
    } finally {
      await withInvoiceSeriesGuardDropped(suite.db, () =>
        suite.db.execute(
          sql`update invoice_series set retired_at = null where purpose = 'full' and retired_at = '2026-09-01T00:00:00.000Z'`,
        ),
      );
    }
  });

  it("keeps a pending day-start change as a refusal of the request", async () => {
    await suite.db.execute(
      sql`insert into day_cutover_changes (effective_business_day, day_cutover) values ('2026-09-20', '07:00:00')`,
    );
    try {
      const response = await app().request("/management-api/configuration-export", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ passphrase: "a strong passphrase" }),
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: { code: "setup.request_invalid", params: { field: "businessDayStart" } },
      });
    } finally {
      await suite.db.execute(
        sql`delete from day_cutover_changes where effective_business_day = '2026-09-20'`,
      );
    }
  });

  it("awaits asynchronous encryption while the event loop keeps turning", async () => {
    encoding.observe = true;
    encoding.order = [];
    try {
      const response = await app().request("/management-api/configuration-export", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ passphrase: "a strong passphrase" }),
      });
      expect(response.status).toBe(200);
      expect(encoding.order).toEqual(["turned", "encoded"]);
      expect(
        decodeConfigurationBundle(
          new Uint8Array(await response.arrayBuffer()),
          "a strong passphrase",
        ).venue.legalName,
      ).toBe("Prepared Export SL");
    } finally {
      encoding.observe = false;
    }
  });

  it.each([
    { failFirst: false, label: "successful" },
    { failFirst: true, label: "failed" },
  ])("serializes derivations after a $label export", async ({ failFirst }) => {
    let release!: () => void;
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let started!: () => void;
    const firstStarted = new Promise<void>((resolve) => {
      started = resolve;
    });
    let prepared!: () => void;
    const secondPrepared = new Promise<void>((resolve) => {
      prepared = resolve;
    });
    let preparations = 0;
    encoding.built = () => {
      if (++preparations === 2) prepared();
    };
    const order: string[] = [];
    encoding.before = async () => {
      const first = order.length === 0;
      order.push("start");
      if (first) {
        started();
        await held;
        if (failFirst) {
          order.push("end");
          throw new Error("derivation failed");
        }
      }
    };
    encoding.after = () => {
      order.push("end");
    };
    const server = app();
    const send = () =>
      server.request("/management-api/configuration-export", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ passphrase: "a strong passphrase" }),
      });
    try {
      const first = send();
      await firstStarted;
      const second = send();
      await secondPrepared;
      await new Promise<void>((resolve) => setImmediate(resolve));
      release();
      expect((await first).status).toBe(failFirst ? 500 : 200);
      expect((await second).status).toBe(200);
      expect(order).toEqual(["start", "end", "start", "end"]);
    } finally {
      release();
      encoding.before = undefined;
      encoding.after = undefined;
      encoding.built = undefined;
    }
  });

  it.each([
    { size: "exactly at", over: 0, status: 200 },
    { size: "one byte over", over: 1, status: 413 },
  ])("answers $status to a file $size setup's upload limit", async ({ over, status }) => {
    encoding.length = MAX_CONFIGURATION_UPLOAD_BYTES + over;
    try {
      const response = await app().request("/management-api/configuration-export", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ passphrase: "a strong passphrase" }),
      });
      expect(response.status).toBe(status);
      if (over === 0)
        expect((await response.arrayBuffer()).byteLength).toBe(MAX_CONFIGURATION_UPLOAD_BYTES);
      else {
        expect(response.headers.get("content-disposition")).toBeNull();
        expect(await response.json()).toEqual({
          error: { code: "configuration_export.too_large", params: {} },
        });
      }
    } finally {
      encoding.length = undefined;
    }
  });

  it("returns an encrypted configuration-only artifact", async () => {
    const response = await app().request("/management-api/configuration-export", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ passphrase: "a strong passphrase" }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("no-store");
    const decoded = decodeConfigurationBundle(
      new Uint8Array(await response.arrayBuffer()),
      "a strong passphrase",
    );
    expect(decoded.venue.legalName).toBe("Prepared Export SL");
    expect(decoded.venue.taxpayerDomicile).toBeNull();
    expect(decoded.privacyContact).toEqual({ privacyNoticeUrl: null, privacyEmail: null });
    expect(decoded.tables).not.toHaveProperty("sales");
  });

  it.each([
    ["missing", {}],
    ["not a string", { passphrase: 123456789012 }],
    ["shorter than twelve characters", { passphrase: "elevenchars" }],
  ])("refuses a passphrase that is %s", async (_label, body) => {
    const response = await app().request("/management-api/configuration-export", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify(body),
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "passphrase" } },
    });
  });

  it("accepts a passphrase of exactly twelve characters", async () => {
    const response = await app().request("/management-api/configuration-export", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ passphrase: "twelve chars" }),
    });
    expect(response.status).toBe(200);
  });

  it("stamps the artifact with the current time when no clock is supplied", async () => {
    const before = Date.now();
    const response = await app({ clock: false }).request("/management-api/configuration-export", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ passphrase: "a strong passphrase" }),
    });
    const after = Date.now();
    expect(response.status).toBe(200);
    const decoded = decodeConfigurationBundle(
      new Uint8Array(await response.arrayBuffer()),
      "a strong passphrase",
    );
    const stamped = Date.parse(decoded.createdAt);
    expect(stamped).toBeGreaterThanOrEqual(before);
    expect(stamped).toBeLessThanOrEqual(after);
  });

  it("carries neither the archive settings' nor the stream's bucket secret", async () => {
    const ring = loadKeyRing({
      WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64"),
      WAITRON_CREDENTIALS_KEY_VERSION: "1",
    });
    const originalStreamSecret = "stream-secret-for-export-0123456789";
    const archiveSecret = "archive-secret-for-export-0123456789";
    const bucket = { region: "eu-west-1", bucket: "venue-copy", prefix: "", accessKeyId: "AKIAX" };
    await withTransaction(suite.db, async (tx) => {
      await writeStreamSettings(
        tx,
        ring,
        { ...bucket, secretAccessKey: originalStreamSecret },
        null,
      );
      await writeArchiveSettings(
        tx,
        ring,
        {
          enabled: true,
          destinations: [
            {
              kind: "s3",
              id: "bucket",
              bucket: { ...bucket, bucket: "archives", secretAccessKey: archiveSecret },
            },
          ],
          schedule: { kind: "interval", ms: 3_600_000 },
          retention: { count: 7, days: 30 },
          destinationTimeoutMs: 900_000,
        },
        null,
      );
    });
    const sealed = await suite.db.execute<{ blob: Uint8Array }>(sql`
      select ciphertext as blob from venue_credentials
      where purpose in ('backup.stream', 'backup.archive')
    `);
    expect(sealed.rows).toHaveLength(2);

    const response = await app().request("/management-api/configuration-export", {
      method: "POST",
      headers: { "content-type": "application/json", cookie },
      body: JSON.stringify({ passphrase: "a strong passphrase" }),
    });
    expect(response.status).toBe(200);
    const decoded = decodeConfigurationBundle(
      new Uint8Array(await response.arrayBuffer()),
      "a strong passphrase",
    );
    // The secrets are sealed in the vault, so the vault table travelling would hide them too.
    expect(decoded.tables).not.toHaveProperty("venue_credentials");
    const exportedText = JSON.stringify(decoded);
    expect(exportedText).not.toContain(originalStreamSecret);
    expect(exportedText).not.toContain(archiveSecret);
    for (const row of sealed.rows) {
      expect(exportedText).not.toContain(Buffer.from(row.blob).toString("hex"));
      expect(exportedText).not.toContain(Buffer.from(row.blob).toString("base64"));
    }
  });
  it("only carries active Prepare services and printed paths, without pairing secrets", async () => {
    const venueId = randomUUID(),
      installationId = randomUUID();
    const cloudOrigin = "https://cloud.example.test";
    const { menuId, soupId, itemId, teaId, large } = await withTransaction(suite.db, async (tx) => {
      const { id } = await createMenu(tx, { name: "Lunch" });
      const soup = await createProduct(tx, {
        name: "Soup",
        categoryId: null,
        unitId: null,
        unitPrice: "5.00",
      });
      const item = await addProductToMenu(tx, { menuId: id, productId: soup.id });
      const tea = await createProduct(tx, {
        name: "Tea",
        categoryId: null,
        unitId: null,
        unitPrice: "2.00",
      });
      const [large] = await setProductVariants(
        tx,
        tea.id,
        [
          {
            name: "Large",
            customerName: null,
            kitchenName: null,
            image: null,
            unitPrice: "3.00",
            available: true,
          },
        ],
        "en",
      );
      await addProductToMenu(tx, { menuId: id, productId: tea.id });
      const [person] = await tx.select().from(persons);
      await publishMenu(tx, id, (await previewMenu(tx, id)).hash, person!.id);
      await tx
        .update(menus)
        .set({ onlineEnabled: true, onlineAddress: "lunch" })
        .where(sql`${menus.id} = ${id}`);
      return { menuId: id, soupId: soup.id, itemId: item.id, teaId: tea.id, large: large! };
    });
    async function request(
      prepare: boolean,
      state: "active" | "revoked",
      origin = cloudOrigin,
      mode?: "demo" | "production" | "offline",
    ) {
      return app({
        prepare,
        cloudOrigin: origin,
        readCloudStatus: async () => ({
          state: "complete",
          environment: mode === "production" ? "production" : "test",
          demo: mode === "demo" ? true : undefined,
          code: "private-code",
          remoteAccessEnabled: mode !== "offline",
          registration: {
            venueId,
            installationId,
            organisationId: randomUUID(),
            legalBusinessId: randomUUID(),
          },
          installation: {
            state,
            revision: 1,
            lastContactAt: null,
            leaseExpiresAt: null,
            services: [],
          },
        }),
      }).request("/management-api/configuration-export", {
        method: "POST",
        headers: { "content-type": "application/json", cookie },
        body: JSON.stringify({ passphrase: "a strong passphrase" }),
      });
    }
    async function download(...args: Parameters<typeof request>) {
      const response = await request(...args);
      expect(response.status).toBe(200);
      return decodeConfigurationBundle(
        new Uint8Array(await response.arrayBuffer()),
        "a strong passphrase",
      );
    }
    const offline = await download(true, "active", cloudOrigin, "offline");
    expect(offline.preparation).toMatchObject({ cloudBackups: false, remoteAccess: false });
    const ring = loadKeyRing({
      WAITRON_CREDENTIALS_KEY: Buffer.alloc(32, 9).toString("base64"),
      WAITRON_CREDENTIALS_KEY_VERSION: "1",
    });
    await withTransaction(suite.db, (tx) =>
      writeArchiveSettings(
        tx,
        ring,
        {
          enabled: true,
          cloud: true,
          destinations: [],
          schedule: { kind: "interval", ms: 86400000 },
          retention: { count: 7, days: 30 },
          destinationTimeoutMs: 900000,
        },
        null,
      ),
    );
    const bundle = await download(true, "active");
    expect(bundle.preparation).toEqual({
      origin: cloudOrigin,
      venueId,
      installationId,
      remoteAccess: true,
      cloudBackups: true,
      menus: [{ id: menuId, address: "lunch", online: true, published: true }],
    });
    expect(JSON.stringify(bundle)).not.toContain("private-code");
    expect((await download(false, "active")).preparation).toBeUndefined();
    expect((await download(true, "revoked")).preparation).toBeUndefined();
    expect((await download(true, "active", "http://localhost:4000")).preparation).toBeUndefined();
    expect((await download(true, "active", cloudOrigin, "demo")).preparation).toBeUndefined();
    expect((await download(true, "active", cloudOrigin, "production")).preparation).toBeUndefined();
    await withTransaction(suite.db, (tx) => updateProduct(tx, soupId, { unitPrice: "7.25" }));
    const refused = await request(true, "active");
    expect(refused.status).toBe(409);
    expect(await refused.json()).toMatchObject({
      error: {
        code: "configuration_export.menu_changed",
        params: { menuId, menu: "Lunch", dish: "Soup", draft: "7.25", live: "5.00" },
      },
    });
    expect((await request(false, "active")).status).toBe(200);
    await withTransaction(suite.db, (tx) => updateProduct(tx, soupId, { unitPrice: "5.00" }));
    expect((await request(true, "active")).status).toBe(200);
    await withTransaction(suite.db, (tx) =>
      updateMenuItem(tx, menuId, itemId, { grossPrice: "5.00" }),
    );
    const unchangedPrice = await request(true, "active");
    expect(unchangedPrice.status).toBe(409);
    expect((await unchangedPrice.json()).error).toEqual({
      code: "configuration_export.menu_changed",
      params: { menuId, menu: "Lunch" },
    });
    await withTransaction(suite.db, (tx) =>
      setProductVariants(tx, teaId, [{ ...large, unitPrice: "3.50" }], "en"),
    );
    expect(await (await request(true, "active")).json()).toMatchObject({
      error: { params: { dish: "Tea · Large", draft: "3.50", live: "3.00" } },
    });
    bundle.preparation!.menus[0]!.address = "../invalid";
    const invalid = encodeConfigurationBundle(bundle, "a strong passphrase");
    expect(() => decodeConfigurationBundle(invalid, "a strong passphrase")).toThrowError(
      expect.objectContaining({ code: "setup.configuration_unreadable" }),
    );
  });
});

it("includes pay and the venue rate only for an exporter who holds pay access", async () => {
  const { personId, token } = await openFreshManagementSession(suite.db, "manager");
  await withTransaction(suite.db, async (tx) => {
    const startDate = "2026-01-01";
    const [job] = await tx
      .insert(employments)
      .values({
        personId,
        startDate,
      })
      .returning();
    await tx.insert(employmentTerms).values({
      employmentId: job!.id,
      startsOn: startDate,
      fullTime: true,
      minutesPerWeek: 2400,
      payUnit: "month",
      payAmount: 150000,
      paymentsPerYear: 14,
    });
    const { doc, revision } = await readSettings(tx, WORKFORCE_SETTINGS);
    await saveSettings(tx, WORKFORCE_SETTINGS, {
      doc: { ...doc, socialSecurityBasisPoints: 3150 },
      expectedRevision: revision,
      personId,
    });
  });
  const download = async (session: string) => {
    const passphrase = "a strong passphrase";
    const response = await app().request("/management-api/configuration-export", {
      method: "POST",
      headers: { "content-type": "application/json", cookie: session },
      body: JSON.stringify({ passphrase }),
    });
    expect(response.status).toBe(200);
    return decodeConfigurationBundle(new Uint8Array(await response.arrayBuffer()), passphrase);
  };
  const full = await download(cookie);
  expect(full.tables.employment_terms).toMatchObject([
    { pay_amount: 150000, payments_per_year: 14 },
  ]);
  expect(full.settings.workforce!.doc).toMatchObject({ socialSecurityBasisPoints: 3150 });
  const limited = await download(`${MANAGEMENT_COOKIE}=${token}`);
  expect(limited.tables.employment_terms).toMatchObject([
    { pay_amount: null, minutes_per_week: 2400 },
  ]);
  expect(limited.settings.workforce!.doc).toMatchObject({ socialSecurityBasisPoints: null });
  const personal = new Hono();
  mountPersonalDataExportApi(
    personal,
    {
      db: suite.db,
      modules: ALL_MODULES,
      serverParts: personalDataServerParts(ALL_MODULES, suite.db),
      venueLocale: "en-GB",
    },
    noopLog,
  );
  const response = await personal.request("/management-api/me/personal-data/export", {
    headers: { cookie: `${MANAGEMENT_COOKIE}=${token}` },
  });
  expect(response.status).toBe(200);
  const files = unzipSync(new Uint8Array(await response.arrayBuffer()));
  const employment = new TextDecoder().decode(files["employment.json"]!);
  expect(employment).toContain("1500.00");
  for (const data of [JSON.stringify(full), JSON.stringify(limited), employment])
    expect(data).not.toMatch(/"pay_?rate"/i);
});
