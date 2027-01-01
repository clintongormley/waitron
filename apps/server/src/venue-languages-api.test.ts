import { Hono } from "hono";
import { beforeEach, expect, it } from "vitest";
import {
  readVenueSettings,
  saveVenueFields,
  translationSources,
  units,
  withTransaction,
} from "@waitron/db";
import { getCountryPack } from "@waitron/country-packs";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { venueFiscalSelection } from "@waitron/provisioning";
import { ALL_MODULES } from "./modules.js";
import { readKitchenLanguage } from "./kitchen-language.js";
import { setupVenue, type Venue } from "./testing/venue-fixtures.js";
import { mountVenueSettingsApi } from "./venue-settings-api.js";
import { readVenueContentLanguagePolicy } from "./venue-locale.js";

const suite = useVenueDb({ migrations: migrationOptionsFor(manifestSets(), null) });
const path = "/management-api/venue-languages";
const spanish = { defaultLanguage: "es", languages: ["es", "en"] };
const english = { defaultLanguage: "en", languages: ["en", "es", "gl"] };
let venue: Venue;
let app: Hono;

beforeEach(async () => {
  venue = await setupVenue(suite.db);
  await withTransaction(suite.db, (tx) =>
    saveVenueFields(tx, { defaultContentLanguage: "es", contentLanguages: ["es", "en"] }, null),
  );
  await mount();
});

async function mount() {
  const policy = await readVenueContentLanguagePolicy(suite.db);
  app = new Hono();
  mountVenueSettingsApi(
    app,
    {
      db: suite.db,
      fiscal: venueFiscalSelection(ALL_MODULES, "ES-common").contribution!,
      venueLocale: "es-ES",
      ...policy,
    },
    () => {},
  );
}

function read(cookie = venue.managerCookie) {
  return app.request(path, { headers: { cookie } });
}

function write(body: unknown, cookie = venue.managerCookie) {
  return app.request(path, {
    method: "PUT",
    headers: { cookie, "content-type": "application/json" },
    body: JSON.stringify(body),
  });
}

const change = { content: { expected: spanish, value: english } };
const stored = () => withTransaction(suite.db, readVenueSettings);

it("reads area wording and saves content and receipt languages in one revision", async () => {
  const before = await stored();
  const initial = await read();
  expect(initial.status).toBe(200);
  expect(await initial.json()).toMatchObject({
    content: spanish,
    contentRules: { required: ["es"], official: ["es", "ca", "ca-ES-valencia", "gl", "eu"] },
    requiredNote: { area: { en: "Spain" } },
    kitchenLanguages: ["en", "es", "ca", "ca-ES-valencia", "gl", "eu"],
  });

  const saved = await write({ ...change, receiptLanguage: { expected: "es-ES", value: "gl-ES" } });
  expect(saved.status).toBe(200);
  expect(await saved.json()).toMatchObject({
    content: english,
    receiptLanguage: { language: "gl-ES", copies: ["es-ES"] },
  });
  const after = await stored();
  expect(after.revision).toBe(before.revision + 1);
  expect(after.doc.defaultContentLanguage).toBe("en");
  expect(after.doc.contentLanguages).toEqual(["en", "es", "gl"]);
  expect(after.doc.invoiceLocales).toEqual(["gl-ES"]);
});

it("takes the old main language's translation notes with a switch, and no other's", async () => {
  await suite.db.insert(units).values({
    staffName: "Tray",
    staffAbbreviation: "tr",
    name: { es: "ES one", en: "EN one", gl: "GL one" },
    abbreviation: {},
    precision: 0,
  });
  await suite.db.update(units).set({ name: { es: "ES one", en: "EN two", gl: "GL one" } });
  const noted = async () =>
    (await suite.db.select().from(translationSources)).map(({ language }) => language).sort();
  expect(await noted()).toEqual(["es", "gl"]);
  const same = { defaultLanguage: "es", languages: ["es", "en", "gl"] };
  expect((await write({ content: { expected: spanish, value: same } })).status).toBe(200);
  expect(await noted()).toEqual(["es", "gl"]);
  expect((await write({ content: { expected: same, value: english } })).status).toBe(200);
  expect(await noted()).toEqual(["gl"]);
});

it("refuses a stale draft without overwriting the language choices saved elsewhere", async () => {
  expect((await write(change)).status).toBe(200);
  const before = await stored();
  const stale = await write({ content: { expected: spanish, value: spanish } });
  expect(stale.status).toBe(409);
  expect((await stale.json()).error.code).toBe("venue.detail_changed");
  expect(await stored()).toEqual(before);
});

it("refuses a stale receipt language without saving the content draft", async () => {
  await withTransaction(suite.db, (tx) => saveVenueFields(tx, { invoiceLocales: ["gl-ES"] }, null));
  const before = await stored();
  const stale = await write({ ...change, receiptLanguage: { expected: "es-ES", value: "eu-ES" } });
  expect(stale.status).toBe(409);
  expect(await stale.json()).toEqual({
    error: { code: "venue.detail_changed", params: { field: "receiptLanguage" } },
  });
  expect(await stored()).toEqual(before);
});

it("reports the kitchen wording before and after the first saved content languages", async () => {
  await withTransaction(suite.db, (tx) =>
    saveVenueFields(tx, { defaultContentLanguage: null, contentLanguages: null }, null),
  );
  const opened = await read();
  expect(opened.status).toBe(200);
  expect(await opened.json()).toMatchObject({
    content: { defaultLanguage: "es", languages: ["es"] },
    kitchenLanguage: "en",
  });
  expect(await withTransaction(suite.db, readKitchenLanguage)).toBe("en-GB");
  const saved = await write({
    content: { expected: { defaultLanguage: "es", languages: ["es"] }, value: spanish },
  });
  expect(saved.status).toBe(200);
  expect((await saved.json()).kitchenLanguage).toBe("es");
  expect(await withTransaction(suite.db, readKitchenLanguage)).toBe("es-ES");
});

it.each([
  ["ca", "ca-ES"],
  ["ca-ES-valencia", "ca-ES-valencia"],
  ["gl", "gl-ES"],
  ["eu", "eu-ES"],
])("reports %s after saving it as the main content language", async (language, locale) => {
  const saved = await write({
    content: {
      expected: spanish,
      value: { defaultLanguage: language, languages: [language, "es"] },
    },
  });
  expect(saved.status).toBe(200);
  expect((await saved.json()).kitchenLanguage).toBe(language);
  expect(await withTransaction(suite.db, readKitchenLanguage)).toBe(locale);
});

it("answers the explanation and enforces the required languages from the same area", async () => {
  const catalan = { defaultLanguage: "es", languages: ["es", "ca", "en"] };
  await withTransaction(suite.db, (tx) =>
    saveVenueFields(tx, { province: "Barcelona", contentLanguages: catalan.languages }, null),
  );
  const originalArea = await read();
  expect(originalArea.status).toBe(200);
  expect(await originalArea.json()).toMatchObject({
    contentRules: { required: ["es"] },
    requiredNote: { area: { en: "Spain" } },
  });

  await mount();
  const currentArea = await read();
  expect(currentArea.status).toBe(200);
  expect(await currentArea.json()).toMatchObject({
    contentRules: { required: ["ca", "es"] },
    requiredNote: { area: { en: "Catalonia" } },
  });
  const before = await stored();
  const refused = await write({ content: { expected: catalan, value: spanish } });
  expect(refused.status).toBe(400);
  expect(await refused.json()).toEqual({
    error: { code: "content.language_required", params: { language: "ca" } },
  });
  expect(await stored()).toEqual(before);
});

it("preserves the invalid-list refusal and saves no settings", async () => {
  const before = await stored();
  const value = { defaultLanguage: "es", languages: ["es", "en-GB"] };
  const refused = await write({ content: { expected: spanish, value } });
  expect(refused.status).toBe(400);
  expect((await refused.json()).error.code).toBe("content.languages_invalid");
  expect(await stored()).toEqual(before);
});

it("requires venue.view to read and venue.configure to write", async () => {
  const before = await stored();
  const reading = await read(venue.staffCookie);
  expect(reading.status).toBe(403);
  expect((await reading.json()).error).toMatchObject({
    code: "authorization.not_permitted",
    params: { permission: "venue.view" },
  });
  const writing = await write(change, venue.staffCookie);
  expect(writing.status).toBe(403);
  expect((await writing.json()).error).toMatchObject({
    code: "authorization.not_permitted",
    params: { permission: "venue.configure" },
  });
  expect(await stored()).toEqual(before);
});

const spainChoices = ["es-ES", "ca-ES", "ca-ES-valencia", "gl-ES", "eu-ES"];
const catalonia = getCountryPack("ES")!.administrativeAreas.find(({ code }) => code === "08")!;
const writeReceipt = (value: unknown, expected = "es-ES") =>
  write({ receiptLanguage: { expected, value } });

it("answers the stored language and fixed requirement in Barcelona and saves only the fixed choice", async () => {
  await withTransaction(suite.db, (tx) => saveVenueFields(tx, { province: "Barcelona" }, null));
  const initial = await read();
  expect(initial.status).toBe(200);
  expect((await initial.json()).receiptLanguage).toEqual({
    language: "es-ES",
    choices: spainChoices,
    fixed: { locale: "ca-ES", reason: catalonia.fixedReceiptLocale!.reason },
    copies: [],
  });
  const before = await stored();
  const refused = await writeReceipt("ca-ES-valencia");
  expect(refused.status).toBe(400);
  expect(await refused.json()).toEqual({
    error: {
      code: "receipt.language_fixed",
      params: { field: "receiptLanguage", language: "ca-ES" },
    },
  });
  expect(await stored()).toEqual(before);

  const saved = await writeReceipt("ca-ES");
  expect(saved.status).toBe(200);
  expect((await saved.json()).receiptLanguage.language).toBe("ca-ES");
  expect((await stored()).doc).toMatchObject({
    invoiceLocales: ["ca-ES"],
    defaultContentLanguage: "es",
    contentLanguages: ["es", "en"],
  });
});

it("uses the stored receipt language when there are no saved content languages", async () => {
  await withTransaction(suite.db, (tx) =>
    saveVenueFields(
      tx,
      {
        invoiceLocales: ["gl-ES"],
        defaultContentLanguage: null,
        contentLanguages: null,
      },
      null,
    ),
  );
  const response = await read();
  expect(response.status).toBe(200);
  const model = await response.json();
  expect(model.contentSaved).toBe(false);
  expect(model.receiptLanguage).toEqual({
    language: "gl-ES",
    choices: spainChoices,
    fixed: null,
    copies: [],
  });
});

it("saves Valencian in a venue that can set its receipt language", async () => {
  const saved = await writeReceipt("ca-ES-valencia");
  expect(saved.status).toBe(200);
  expect((await saved.json()).receiptLanguage.language).toBe("ca-ES-valencia");
  expect((await stored()).doc.invoiceLocales).toEqual(["ca-ES-valencia"]);
});

it("answers a stored language outside the pack choices as it is", async () => {
  await withTransaction(suite.db, (tx) => saveVenueFields(tx, { invoiceLocales: ["en-GB"] }, null));
  expect((await (await read()).json()).receiptLanguage.language).toBe("en-GB");
});

it("writes one language over a two-language setting", async () => {
  await withTransaction(suite.db, (tx) =>
    saveVenueFields(tx, { invoiceLocales: ["es-ES", "ca-ES"] }, null),
  );
  expect((await writeReceipt("es-ES")).status).toBe(200);
  expect((await stored()).doc.invoiceLocales).toEqual(["es-ES"]);
});

it.each(["en-GB", "", 12, ["gl-ES"], null])(
  "refuses receipt language %j without writing",
  async (value) => {
    const before = await stored();
    const response = await writeReceipt(value);
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: { code: "management.request_invalid", params: { field: "receiptLanguage" } },
    });
    expect(await stored()).toEqual(before);
  },
);
