import { unusedBookingAdvances } from "@waitron/module/src/testing/booking-advances.js";
import { seedPersons, setBuiltInRoleForTest } from "@waitron/identity/test/person-rows.js";
import { seedVenueSettings, seedDepartmentReceipt } from "@waitron/db/testing/seed.js";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { Hono } from "hono";
import { eq, sql } from "drizzle-orm";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CORE_MIGRATIONS, printers, readSettings, taxpayer, withTransaction } from "@waitron/db";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { seedVenue } from "@waitron/db/testing/seed.js";

import { startManagementSession } from "@waitron/identity";
import {
  MEDIA_MODULE,
  mediaImages,
  mediaBlobs,
  uploadImage,
  prepareImage,
  saveImage,
  readCurrentImage,
} from "@waitron/media";
import { samplePreparedImage } from "@waitron/media/testing/sample-image.js";
import { departments } from "@waitron/venue-service";
import { nodeId, type DepartmentReceiptWrite, type DepartmentReceiptConfig } from "@waitron/shared";
import { MANAGEMENT_COOKIE } from "@waitron/server-kit";
import { ALL_MODULES } from "./modules.js";
import { mountDepartmentReceiptSettingsApi } from "./department-receipt-api.js";
import * as logoModule from "./receipt-logo.js";
import { VENUE_SERVICE } from "./modules.js";
import { moduleCoreServices } from "./parties.js";
import { DEPARTMENT_PRINTERS } from "./department-printers.js";
import { chooseVenuePrinters, receiptPrinter } from "./testing/venue-printing.js";

import type { TradingContext } from "./trading-context.js";

const suite = useVenueDb({
  migrations: [CORE_MIGRATIONS],
});
const fiscal = ALL_MODULES.find((module) => module.fiscal?.venueFields !== undefined)!.fiscal!
  .venueFields!;
const policy = { printTradingName: true } as const;
const savedReceipt = {
  operationDescription: "Meals",
  footerMessage: { "eu-ES": "Eskerrik asko", "es-ES": "Antes" },
};
afterEach(() => {
  vi.restoreAllMocks();
});
async function fixture(role: "manager" | "staff" = "manager", withFiscal = true) {
  await suite.db
    .insert(taxpayer)
    .values({ id: 1, country: "ES", taxId: "B12345678", legalName: "Venue SL" });
  await seedVenue(suite.db, {
    name: randomUUID(),
    invoiceLocales: ["gl-ES"],
    addressLine1: "Calle Uno 1",
    postalCode: "28013",
    city: "Madrid",
    province: "Madrid",
  });
  const cfg: TradingContext = {
    nodeId: nodeId(randomUUID()),
    locale: "es-ES",
    simplifiedInvoiceLimit: null,
  };
  await seedVenueSettings(suite.db, {
    defaultContentLanguage: "es",
    contentLanguages: ["es", "ca", "en"],
  });
  const [department] = await suite.db
    .insert(departments)
    .values({ name: randomUUID(), tradingName: "Deli" })
    .returning();
  await suite.db.update(departments).set(policy).where(eq(departments.id, department!.id));
  await seedDepartmentReceipt(suite.db, department!.id, savedReceipt);
  const [person] = await seedPersons(suite.db, { displayName: randomUUID(), role });
  const session = await withTransaction(suite.db, (tx) =>
    startManagementSession(tx, { method: "password", personId: person!.id }),
  );
  const app = new Hono();
  mountDepartmentReceiptSettingsApi(
    app,
    {
      db: suite.db,
      venueCfg: () => cfg,
      ...(withFiscal ? { validateOperationDescription: fiscal.validateOperationDescription } : {}),
    },
    () => {},
  );
  const path = `/management-api/venue-service/departments/${department!.id}/receipt`;
  const headers = {
    cookie: `${MANAGEMENT_COOKIE}=${session.token}`,
    "content-type": "application/json",
  };
  return {
    app,
    path,
    headers,
    cfg,
    departmentId: department!.id,
    personId: person!.id,
    put: (body: unknown) =>
      app.request(path, { method: "PUT", headers, body: JSON.stringify(body) }),
  };
}
const body = (extra: Partial<DepartmentReceiptWrite> = {}): DepartmentReceiptWrite => ({
  receipt: { operationDescription: "Deli meals" },
  policy,
  ...extra,
});
async function rows() {
  const receipts = await suite.db
    .select({
      departmentId: departments.id,
      operationDescription: departments.operationDescription,
      receipt: departments.receiptText,
      logoRasters: departments.receiptLogoRasters,
      logoImageId: departments.receiptLogoImageId,
    })
    .from(departments);
  return {
    receipts: receipts.map(({ operationDescription, ...row }) => ({
      ...row,
      receipt: (operationDescription === null
        ? row.receipt
        : { ...row.receipt, operationDescription }) as DepartmentReceiptConfig | null,
    })),
    policies: await suite.db.select().from(departments),
  };
}
async function refusal(
  response: Response,
  status: number,
  code: string,
  params: Record<string, unknown>,
) {
  expect(response.status).toBe(status);
  expect(await response.json()).toEqual({ error: { code, params } });
}
async function libraryImage() {
  const image = await samplePreparedImage({ width: 48, height: 12, format: "png" });
  return (
    await withTransaction(suite.db, (tx) => uploadImage(tx, { image, names: { es: "Logo" } }))
  ).image.filename;
}

describe("the fiscal seat's default description", () => {
  async function withoutStoredDescription(operationDescriptionDefault?: string) {
    const f = await fixture();
    if (operationDescriptionDefault !== undefined)
      f.cfg.operationDescriptionDefault = operationDescriptionDefault;
    await suite.db
      .update(departments)
      .set({
        operationDescription: null,
        receiptText: null,
        receiptLogoImageId: null,
        receiptLogoRasters: null,
        receiptUpdatedAt: null,
      })
      .where(eq(departments.id, f.departmentId));
    return f;
  }
  const read = async (f: Awaited<ReturnType<typeof fixture>>) => {
    const response = await f.app.request(f.path, { headers: f.headers });
    expect(response.status).toBe(200);
    return ((await response.json()) as { receipt: { operationDescription?: string } }).receipt;
  };
  it("answers the default for a department with no stored description", async () => {
    const f = await withoutStoredDescription("Seat default");
    expect((await read(f)).operationDescription).toBe("Seat default");
  });
  it("answers a stored description over the default", async () => {
    const f = await fixture();
    f.cfg.operationDescriptionDefault = "Seat default";
    expect((await read(f)).operationDescription).toBe("Meals");
  });
  it("answers no description when there is neither a stored one nor a default", async () => {
    const f = await withoutStoredDescription();
    expect(await read(f)).not.toHaveProperty("operationDescription");
  });
  it("saving the untouched default stores it", async () => {
    const f = await withoutStoredDescription("Seat default");
    const shown = await read(f);
    expect((await f.put({ receipt: shown, policy })).status).toBe(204);
    expect((await rows()).receipts[0]!.receipt).toEqual({ operationDescription: "Seat default" });
    f.cfg.operationDescriptionDefault = "Another default";
    expect((await read(f)).operationDescription).toBe("Seat default");
  });
});

describe("replacement department receipt HTTP contract", () => {
  it.each([true, false])("reports the installed description field (%s)", async (withFiscal) => {
    const f = await fixture("manager", withFiscal);
    const response = await f.app.request(f.path, { headers: f.headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ operationDescriptionRequired: withFiscal });
  });

  it("returns policy and offered languages without dropping hidden stored text or adding venue defaults", async () => {
    const f = await fixture();
    const response = await f.app.request(f.path, { headers: f.headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      receipt: savedReceipt,
      policy,
      receiptLanguage: "gl-ES",
      operationDescriptionRequired: true,
      languages: ["gl-ES", "es-ES", "ca-ES"],
      warningLanguages: ["gl-ES", "ca-ES"],
      venueAddress: ["Calle Uno 1", "28013 Madrid"],
      receiptPrinter: { id: null, choices: [], venue: null },
    });
  });
  it("leaves out of the venue's address a province the taxpayer's country names the city by", async () => {
    const f = await fixture();
    await seedVenueSettings(suite.db, {
      postalCode: "03001",
      city: "Alicante",
      province: "Alicante/Alacant",
    });
    const response = await f.app.request(f.path, { headers: f.headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      venueAddress: ["Calle Uno 1", "03001 Alicante"],
    });
  });

  it("saves receipt and policy together and retains unchanged hidden text", async () => {
    const f = await fixture();
    const input = body({
      receipt: {
        operationDescription: "Deli meals",
        printAddress: true,
        footerMessage: { "eu-ES": "Eskerrik asko", "es-ES": "Gracias" },
      },
      policy: { printTradingName: false },
    });
    expect((await f.put(input)).status).toBe(204);
    const saved = await rows();
    expect(saved.receipts[0]!.receipt).toEqual(input.receipt);
    expect(saved.policies[0]).toMatchObject(input.policy);
  });
  it("uses the same venue permission for decoration and policy changes, refusing a later loss atomically", async () => {
    const f = await fixture();
    expect((await f.put(body())).status).toBe(204);
    const changedPolicy = { ...policy };
    expect((await f.put(body({ policy: changedPolicy }))).status).toBe(204);
    expect((await rows()).policies[0]).toMatchObject(changedPolicy);
    await setBuiltInRoleForTest(suite.db, f.personId, "staff");
    const before = await rows();
    await refusal(
      await f.put(body({ policy: { ...policy, printTradingName: false } })),
      403,
      "authorization.not_permitted",
      { permission: "venue.configure" },
    );
    expect(await rows()).toEqual(before);
  });
  it.each(["", " ", "x".repeat(501), "bad\u0000text"])(
    "refuses a submitted fiscal description %j before writes",
    async (description) => {
      const f = await fixture();
      const before = await rows();
      await refusal(
        await f.put(body({ receipt: { operationDescription: description } })),
        400,
        "management.request_invalid",
        { field: "operationDescription" },
      );
      expect(await rows()).toEqual(before);
    },
  );
  it("allows an empty authored receipt when no fiscal description contribution is installed", async () => {
    const f = await fixture("manager", false);
    expect((await f.put(body({ receipt: {} }))).status).toBe(204);
    expect((await rows()).receipts[0]!.receipt).toEqual({});
  });
  it("a description without a fiscal field round trips its readable 500-character bound", async () => {
    const f = await fixture("manager", false);
    const operationDescription = "x".repeat(500);
    expect((await f.put(body({ receipt: { operationDescription } }))).status).toBe(204);
    const read = await f.app.request(f.path, { headers: f.headers });
    expect(read.status).toBe(200);
    expect((await read.json()).receipt).toEqual({ operationDescription });
  });
  it.each(["x".repeat(501), "bad\u0000text"])(
    "a description without a fiscal field still refuses unreadable authored text %j",
    async (operationDescription) => {
      const f = await fixture("manager", false);
      const before = await rows();
      const response = await f.put(body({ receipt: { operationDescription } }));
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({
        error: {
          code: "receipt.invalid",
          params: { field: "operationDescription", reason: "invalid_description" },
        },
      });
      expect(await rows()).toEqual(before);
    },
  );
  it.each([{ receipt: {} }, { ...body(), extra: true }, { ...body(), policy: null }])(
    "refuses a malformed envelope %j",
    async (input) => {
      const f = await fixture();
      const before = await rows();
      const response = await f.put(input);
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({
        error: { code: "management.request_invalid" },
      });
      expect(await rows()).toEqual(before);
    },
  );
  it("refuses changed hidden translations without overwriting the stored receipt", async () => {
    const f = await fixture();
    const before = await rows();
    await refusal(
      await f.put(
        body({
          receipt: { operationDescription: "Deli meals", footerMessage: { "eu-ES": "Changed" } },
        }),
      ),
      400,
      "receipt.invalid",
      { reason: "invalid_language", field: "footerMessage", language: "eu-ES" },
    );
    expect(await rows()).toEqual(before);
  });
  it("retains saved printable rasters without decoding a kept logo", async () => {
    const f = await fixture();
    const logo = await libraryImage();
    expect(
      (await f.put(body({ receipt: { operationDescription: "Deli meals", logo } }))).status,
    ).toBe(204);
    const before = (await rows()).receipts[0]!.logoRasters;
    const decode = vi
      .spyOn(logoModule, "drawLogoRasters")
      .mockRejectedValue(new Error("must reuse saved pictures"));
    expect(
      (await f.put(body({ receipt: { operationDescription: "More meals", logo } }))).status,
    ).toBe(204);
    expect((await rows()).receipts[0]!.logoRasters).toEqual(before);
    expect(decode).not.toHaveBeenCalled();
  });

  async function splitPicture(reversed = false) {
    const pixels = Buffer.alloc(800 * 200 * 3);
    for (let y = 0; y < 200; y++)
      for (let x = 0; x < 800; x++) {
        const value = x < 400 !== reversed ? 255 : 0;
        pixels.fill(value, (y * 800 + x) * 3, (y * 800 + x + 1) * 3);
      }
    const bytes = await sharp(pixels, { raw: { width: 800, height: 200, channels: 3 } })
      .png()
      .toBuffer();
    return prepareImage(new Uint8Array(bytes), { maxUploadBytes: 20 * 1024 * 1024 });
  }
  it.each([false, true])(
    "settings prepares the current framed source (replacement=%s)",
    async (replacement) => {
      const f = await fixture();
      const original = await splitPicture();
      const { image } = await withTransaction(suite.db, (tx) =>
        uploadImage(tx, { image: original, names: { es: "Logo" } }),
      );
      const next = replacement ? await splitPicture(true) : null;
      await withTransaction(suite.db, (tx) =>
        saveImage(
          tx,
          image.id,
          {
            names: image.names,
            expectedRevision: image.revision,
            framing: { x: 7500, y: 5000, zoom: 200 },
          },
          next,
          undefined,
          "es",
        ),
      );
      expect(
        (
          await f.put(
            body({ receipt: { operationDescription: "Deli meals", logo: image.filename } }),
          )
        ).status,
      ).toBe(204);
      const rasters = (await rows()).receipts[0]!.logoRasters!;
      for (const width of ["58mm", "80mm"] as const) {
        expect(new Set(Buffer.from(rasters[width].data, "base64"))).toEqual(
          new Set([replacement ? 0 : 255]),
        );
      }
      expect((await rows()).receipts[0]!.logoImageId).toBe(image.id);
    },
  );

  it("refuses a photo revision changed during raster preparation without overwriting settings", async () => {
    const f = await fixture();
    const original = await splitPicture();
    const next = await splitPicture(true);
    const { image } = await withTransaction(suite.db, (tx) =>
      uploadImage(tx, { image: original, names: { es: "Logo" } }),
    );
    const before = await rows();
    const draw = logoModule.drawLogoRasters;
    vi.spyOn(logoModule, "drawLogoRasters").mockImplementation(async (bytes) => {
      await withTransaction(suite.db, (tx) =>
        saveImage(
          tx,
          image.id,
          {
            names: image.names,
            expectedRevision: image.revision,
            framing: { x: 5000, y: 5000, zoom: 100 },
          },
          next,
          undefined,
          "es",
        ),
      );
      return draw(bytes);
    });
    await refusal(
      await f.put(body({ receipt: { operationDescription: "New meals", logo: image.filename } })),
      409,
      "image.changed",
      { imageId: image.id },
    );
    expect(await rows()).toEqual(before);
  });

  it("refuses a logo replaced by another image under the same filename and revision", async () => {
    const f = await fixture();
    const logo = await libraryImage();
    const before = await rows();
    const draw = logoModule.drawLogoRasters;
    const replacementId = randomUUID();
    vi.spyOn(logoModule, "drawLogoRasters").mockImplementation(async (bytes) => {
      await withTransaction(suite.db, async (tx) => {
        const [image] = await tx.select().from(mediaImages).where(eq(mediaImages.filename, logo));
        await tx.delete(mediaImages).where(eq(mediaImages.filename, logo));
        await tx.insert(mediaImages).values({ ...image!, id: replacementId });
      });
      return draw(bytes);
    });
    await refusal(
      await f.put(body({ receipt: { logo, operationDescription: "Meals" } })),
      409,
      "image.changed",
      { imageId: replacementId },
    );
    expect(await rows()).toEqual(before);
  });
  it("a kept-raster shortcut refuses a replacement queued between its snapshot and final write", async () => {
    const f = await fixture();
    const source = await splitPicture();
    const replacement = await splitPicture(true);
    const { image } = await withTransaction(suite.db, (tx) =>
      uploadImage(tx, { image: source, names: { es: "Logo" } }),
    );
    expect(
      (await f.put(body({ receipt: { operationDescription: "Deli meals", logo: image.filename } })))
        .status,
    ).toBe(204);
    const rasters = await logoModule.drawLogoRasters(replacement.bytes);
    let entered!: () => void;
    let release!: () => void;
    const ready = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const read = VENUE_SERVICE.readDepartmentLogoRasters;
    vi.spyOn(VENUE_SERVICE, "readDepartmentLogoRasters").mockImplementation(async (...args) => {
      const result = await read(...args);
      entered();
      await gate;
      return result;
    });
    const saving = f.put(
      body({ receipt: { operationDescription: "Stale meals", logo: image.filename } }),
    );
    await ready;
    const updating = withTransaction(suite.db, (tx) =>
      saveImage(
        tx,
        image.id,
        { names: image.names, framing: image.framing, expectedRevision: image.revision },
        replacement,
        rasters,
        "es",
      ),
    );
    release();
    await updating;
    const afterPhoto = await rows();
    await refusal(await saving, 409, "image.changed", { imageId: image.id });
    expect(await rows()).toEqual(afterPhoto);
    expect((await rows()).receipts[0]!.receipt!.operationDescription).toBe("Deli meals");
    expect((await rows()).receipts[0]!.logoRasters).toEqual(rasters);
  });

  function mediaRoute(
    f: Awaited<ReturnType<typeof fixture>>,
    render: (bytes: Uint8Array) => ReturnType<typeof logoModule.drawLogoRasters>,
  ) {
    const app = new Hono();
    MEDIA_MODULE.routes!.mount(
      app,
      {
        db: suite.db,
        cfg: { contentDefaultLanguage: "es" },
        core: {
          ...moduleCoreServices(f.cfg, [], () => new Date()),
          bookingAdvances: unusedBookingAdvances(),
        },
        renderReceiptLogo: render,
      },
      () => {},
    );
    return app;
  }
  function replacementForm(
    image: { names: Record<string, string>; revision: number },
    bytes: Uint8Array,
  ) {
    const form = new FormData();
    form.set("file", new File([new Uint8Array(bytes)], "replacement.webp", { type: "image/webp" }));
    form.set("names", JSON.stringify(image.names));
    form.set("framing", JSON.stringify({ x: 5000, y: 5000, zoom: 100 }));
    form.set("expectedRevision", String(image.revision));
    return form;
  }

  it.each(["preparation", "write"] as const)(
    "a %s failure rolls the photo and every receipt raster back through HTTP",
    async (failure) => {
      const f = await fixture();
      const source = await splitPicture();
      const next = await splitPicture(true);
      const { image } = await withTransaction(suite.db, (tx) =>
        uploadImage(tx, { image: source, names: { es: "Logo" } }),
      );
      expect(
        (
          await f.put(
            body({ receipt: { operationDescription: "Deli meals", logo: image.filename } }),
          )
        ).status,
      ).toBe(204);
      const before = await rows();
      const beforePhoto = await readCurrentImage(suite.db, image.filename);
      const beforeBlobs = await suite.db.select().from(mediaBlobs);
      const mediaApp = mediaRoute(
        f,
        failure === "preparation"
          ? async () => {
              throw new Error("test render refused");
            }
          : logoModule.drawLogoRasters,
      );
      if (failure === "write")
        await suite.db.execute(
          sql`create trigger refuse_photo_edit before update on media_images begin select raise(abort, 'test edit refused'); end`,
        );
      try {
        const response = await mediaApp.request(`/management-api/images/${image.id}`, {
          method: "PATCH",
          headers: { cookie: f.headers.cookie },
          body: replacementForm(image, next.bytes),
        });
        expect(response.status).toBe(500);
        expect(await response.json()).toEqual({ error: { code: "server.internal" } });
        expect(await rows()).toEqual(before);
        expect(await readCurrentImage(suite.db, image.filename)).toEqual(beforePhoto);
        expect(await suite.db.select().from(mediaBlobs)).toEqual(beforeBlobs);
      } finally {
        if (failure === "write")
          await suite.db.execute(sql`drop trigger if exists refuse_photo_edit`);
      }
    },
  );

  it("photo HTTP save refreshes only the final matching logo choices after attach, clear and switch during preparation", async () => {
    const f = await fixture();
    const source = await splitPicture();
    const replacement = await splitPicture(true);
    const other = await samplePreparedImage({ width: 51, height: 12 });
    const { image } = await withTransaction(suite.db, (tx) =>
      uploadImage(tx, { image: source, names: { es: "Logo" } }),
    );
    const { image: otherImage } = await withTransaction(suite.db, (tx) =>
      uploadImage(tx, { image: other, names: { es: "Other" } }),
    );
    expect(
      (await f.put(body({ receipt: { operationDescription: "Deli meals", logo: image.filename } })))
        .status,
    ).toBe(204);
    const rasters = (await rows()).receipts[0]!.logoRasters!;
    const otherRasters = await logoModule.drawLogoRasters(other.bytes);
    const [retained] = await suite.db
      .insert(departments)
      .values({
        name: "Retained",
        tradingName: "Retained",
        active: false,
      })
      .returning();
    const [attached] = await suite.db
      .insert(departments)
      .values({ name: "Attached", tradingName: "Attached" })
      .returning();
    await seedDepartmentReceipt(suite.db, retained!.id, { logo: image.filename }, rasters);
    await seedDepartmentReceipt(suite.db, attached!.id, {});
    let prepared: Awaited<ReturnType<typeof logoModule.drawLogoRasters>> | undefined;
    const mediaApp = mediaRoute(f, async (bytes) => {
      prepared = await logoModule.drawLogoRasters(bytes);
      await withTransaction(suite.db, async (tx) => {
        await tx
          .update(departments)
          .set({
            operationDescription: "Deli meals",
            receiptText: {},
            receiptLogoImageId: null,
            receiptLogoRasters: null,
          })
          .where(eq(departments.id, f.departmentId));
        await tx
          .update(departments)
          .set({
            operationDescription: null,
            receiptText: {},
            receiptLogoImageId: otherImage.id,
            receiptLogoRasters: otherRasters,
          })
          .where(eq(departments.id, retained!.id));
        await tx
          .update(departments)
          .set({
            operationDescription: null,
            receiptText: {},
            receiptLogoImageId: image.id,
            receiptLogoRasters: rasters,
          })
          .where(eq(departments.id, attached!.id));
      });
      return prepared;
    });
    const response = await mediaApp.request(`/management-api/images/${image.id}`, {
      method: "PATCH",
      headers: { cookie: f.headers.cookie },
      body: replacementForm(image, replacement.bytes),
    });
    expect(response.status).toBe(200);
    expect((await response.json()).image).toMatchObject({
      id: image.id,
      filename: image.filename,
      sourceFilename: replacement.filename,
      revision: image.revision + 1,
    });
    const receipts = (await rows()).receipts;
    expect(receipts.find((row) => row.departmentId === f.departmentId)!.logoRasters).toBeNull();
    expect(receipts.find((row) => row.departmentId === retained!.id)!).toMatchObject({
      logoImageId: otherImage.id,
      receipt: {},
      logoRasters: otherRasters,
    });
    expect(receipts.find((row) => row.departmentId === attached!.id)!).toMatchObject({
      logoImageId: image.id,
      receipt: {},
      logoRasters: prepared,
    });
  });
  it.each(["permission", "department", "languages", "policy", "hidden-text", "image"])(
    "rechecks %s after logo decoding and preserves the concurrent change",
    async (kind) => {
      const f = await fixture();
      const logo = await libraryImage();
      const input = body({
        receipt: {
          operationDescription: "Deli meals",
          logo,
          footerMessage: { "eu-ES": "Eskerrik asko", "ca-ES": "Benvinguts" },
        },
      });
      const original = logoModule.drawLogoRasters;
      let concurrent: Awaited<ReturnType<typeof rows>> | undefined;
      vi.spyOn(logoModule, "drawLogoRasters").mockImplementation(async (bytes) => {
        await withTransaction(suite.db, async (tx) => {
          if (kind === "permission") await setBuiltInRoleForTest(tx, f.personId, "staff");
          if (kind === "department")
            await tx
              .update(departments)
              .set({ active: false })
              .where(eq(departments.id, f.departmentId));
          if (kind === "languages") await seedVenueSettings(tx, { contentLanguages: ["es", "en"] });
          if (kind === "policy") {
            await setBuiltInRoleForTest(tx, f.personId, "staff");
            await tx
              .update(departments)
              .set({ printTradingName: false })
              .where(eq(departments.id, f.departmentId));
          }
          if (kind === "hidden-text")
            await tx
              .update(departments)
              .set({
                operationDescription: savedReceipt.operationDescription,
                receiptText: { footerMessage: { "eu-ES": "New hidden text" } },
              })
              .where(eq(departments.id, f.departmentId));
          if (kind === "image") await tx.delete(mediaImages).where(eq(mediaImages.filename, logo));
        });
        concurrent = await rows();
        return original(bytes);
      });
      const response = await f.put(input);
      if (kind === "permission" || kind === "policy")
        await refusal(response, 403, "authorization.not_permitted", {
          permission: "venue.configure",
        });
      if (kind === "department")
        await refusal(response, 404, "department.not_found", { departmentId: f.departmentId });
      if (kind === "languages" || kind === "hidden-text")
        await refusal(response, 400, "receipt.invalid", {
          reason: "invalid_language",
          field: "footerMessage",
          language: kind === "languages" ? "ca-ES" : "eu-ES",
        });
      if (kind === "image")
        await refusal(response, 400, "receipt.invalid", {
          reason: "image_not_found",
          field: "logo",
        });
      expect(concurrent).toBeDefined();
      expect(await rows()).toEqual(concurrent);
    },
  );
  it("refuses deleted departments for both methods without writing", async () => {
    const f = await fixture();
    await suite.db
      .update(departments)
      .set({ active: false })
      .where(eq(departments.id, f.departmentId));
    const before = await rows();
    await refusal(
      await f.app.request(f.path, { headers: f.headers }),
      404,
      "department.not_found",
      { departmentId: f.departmentId },
    );
    await refusal(await f.put(body()), 404, "department.not_found", {
      departmentId: f.departmentId,
    });
    expect(await rows()).toEqual(before);
  });
  it("refuses an unknown logo and never begins decoding", async () => {
    const f = await fixture();
    const before = await rows();
    const decode = vi.spyOn(logoModule, "drawLogoRasters");
    await refusal(
      await f.put(
        body({ receipt: { operationDescription: "Deli meals", logo: `${"a".repeat(64)}.png` } }),
      ),
      400,
      "receipt.invalid",
      { reason: "image_not_found", field: "logo" },
    );
    expect(decode).not.toHaveBeenCalled();
    expect(await rows()).toEqual(before);
  });
  it("does not decode a logo for a policy change without permission", async () => {
    const f = await fixture("staff");
    const logo = await libraryImage();
    const before = await rows();
    const decode = vi.spyOn(logoModule, "drawLogoRasters");
    await refusal(
      await f.put(
        body({
          receipt: { operationDescription: "Deli meals", logo },
          policy: { ...policy, printTradingName: false },
        }),
      ),
      403,
      "authorization.not_permitted",
      { permission: "venue.configure" },
    );
    expect(decode).not.toHaveBeenCalled();
    expect(await rows()).toEqual(before);
  });
  it("saves a 500-character fiscal description without substituting or trimming it", async () => {
    const f = await fixture();
    const description = " " + "x".repeat(498) + " ";
    expect((await f.put(body({ receipt: { operationDescription: description } }))).status).toBe(
      204,
    );
    expect((await rows()).receipts[0]!.receipt).toEqual({ operationDescription: description });
  });
  it("requires a real authorised session for reads and writes", async () => {
    const f = await fixture("staff");
    await refusal(await f.app.request(f.path), 401, "management_session.required", {});
    await refusal(
      await f.app.request(f.path, { headers: f.headers }),
      403,
      "authorization.not_permitted",
      { permission: "venue.configure" },
    );
    await refusal(await f.put(body()), 403, "authorization.not_permitted", {
      permission: "venue.configure",
    });
  });

  describe("the department's receipt printer", () => {
    const chosen = async () =>
      (await withTransaction(suite.db, (tx) => readSettings(tx, DEPARTMENT_PRINTERS))).doc
        .receiptPrinterIds;
    const switchOff = (id: string) =>
      suite.db.update(printers).set({ active: false }).where(eq(printers.id, id));

    it("saves its own choice, keeps it when the field is absent and clears it on null", async () => {
      const f = await fixture();
      const { id } = await receiptPrinter(suite);
      const [other] = await suite.db
        .insert(departments)
        .values({ name: randomUUID(), tradingName: "Terrace" })
        .returning();
      const otherPath = f.path.replace(f.departmentId, other!.id);
      const put = (path: string, receiptPrinterId: string) =>
        f.app.request(path, {
          method: "PUT",
          headers: f.headers,
          body: JSON.stringify({ ...body(), receiptPrinterId }),
        });
      expect((await put(otherPath, id)).status).toBe(204);
      expect((await put(f.path, id)).status).toBe(204);
      expect((await f.put(body())).status).toBe(204);
      expect(await chosen()).toEqual({ [f.departmentId]: id, [other!.id]: id });
      expect((await f.put({ ...body(), receiptPrinterId: null })).status).toBe(204);
      expect(await chosen()).toEqual({ [other!.id]: id });
    });

    it("answers the choice, the printers to choose from and the venue's own", async () => {
      const f = await fixture();
      const bar = await receiptPrinter(suite);
      const terrace = await receiptPrinter(suite);
      const deleted = await receiptPrinter(suite);
      await withTransaction(suite.db, (tx) => insertA4Printer(tx));
      await chooseVenuePrinters(suite, { receiptPrinterId: bar.id, invoicePrinterId: null });
      await f.put({ ...body(), receiptPrinterId: terrace.id });
      await switchOff(bar.id);
      await suite.db
        .update(printers)
        .set({ active: false, deletedAt: "2026-12-23T10:00:00.000Z" })
        .where(eq(printers.id, deleted.id));
      const answer = await (await f.app.request(f.path, { headers: f.headers })).json();
      expect(answer.receiptPrinter).toEqual({
        id: terrace.id,
        choices: [
          { ...bar, active: false, paperWidth: "80mm" },
          { ...terrace, active: true, paperWidth: "80mm" },
        ].sort((a, b) => a.name.localeCompare(b.name)),
        venue: { ...bar, active: false, paperWidth: "80mm" },
      });
    });

    it("refuses a new choice that is switched off, not a receipt printer, unknown or malformed, saving nothing", async () => {
      const f = await fixture();
      const off = await receiptPrinter(suite);
      await switchOff(off.id);
      const office = await withTransaction(suite.db, (tx) => insertA4Printer(tx));
      const unknown = randomUUID();
      const before = await rows();
      const invalid = ["management.request_invalid", { field: "receiptPrinterId" }] as const;
      for (const id of [off.id, office, "", 7])
        await refusal(await f.put({ ...body(), receiptPrinterId: id }), 400, ...invalid);
      await refusal(
        await f.put({ ...body(), receiptPrinterId: unknown }),
        404,
        "printer.not_found",
        { id: unknown },
      );
      expect(await rows()).toEqual(before);
      expect(await chosen()).toEqual({});
    });

    it("keeps an unchanged choice since switched off", async () => {
      const f = await fixture();
      const { id } = await receiptPrinter(suite);
      await f.put({ ...body(), receiptPrinterId: id });
      await switchOff(id);
      expect((await f.put({ ...body(), receiptPrinterId: id })).status).toBe(204);
      expect(await chosen()).toEqual({ [f.departmentId]: id });
    });

    it("refuses a person without venue.configure, saving nothing", async () => {
      const f = await fixture("staff");
      const { id } = await receiptPrinter(suite);
      await refusal(
        await f.put({ ...body(), receiptPrinterId: id }),
        403,
        "authorization.not_permitted",
        { permission: "venue.configure" },
      );
      expect(await chosen()).toEqual({});
    });
  });
});
