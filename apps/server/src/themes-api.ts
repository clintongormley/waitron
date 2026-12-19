import { bodyLimit } from "hono/body-limit";
import {
  customerMenuFontNames,
  readCustomerMenuFont,
  prepareCustomerMenuFont,
  saveCustomerMenuFont,
  removeUnusedCustomerMenuFonts,
} from "@waitron/menu";
import type { Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import {
  FOREIGN_KEY_VIOLATION,
  isRefusal,
  withTransaction,
  type Database,
  type Transaction,
} from "@waitron/db";
import { authorizeManager } from "@waitron/identity";
import {
  createCustomTheme,
  deleteCustomTheme,
  encodeLogoRaster,
  listCustomThemes,
  prepareThemeSave,
  renameCustomTheme,
  saveCustomTheme,
  savedThemeTypeface,
  setThemeInUse,
  type ReceiptLogoRasters,
  type StoredLogoRaster,
  type StoredTheme,
} from "@waitron/layouts";
import {
  createErrorBoundary,
  readJsonBody,
  requireManagementSession,
  requireNullableString,
  requireString,
} from "@waitron/server-kit";
import { readCurrentImageMetadata } from "@waitron/media";
import { safeWidthDots, type MonoRaster } from "@waitron/printing";
import { AppError, diskFullIn, MEDIA_FILENAME } from "@waitron/shared";
import {
  deriveThemeFrom,
  isUploadedTypeface,
  type ThemeChoices,
  type ThemeWarning,
} from "@waitron/ui-core/theme";
import type { Logger } from "./logger.js";
import {
  countBlackDots,
  createLogoCache,
  drawLibraryLogo,
  previewLogoAddress,
} from "./receipt-logo.js";
import { SERVER_THEME_DEFAULTS } from "./theme-defaults.js";
import { printedLogoFor, recheckThemeLogo, snapshotThemeLogo } from "./theme-logo.js";
import { readVenueThemeSource, venueThemeAnswer } from "./venue-theme.js";

const STATUS: Record<string, ContentfulStatusCode> = {
  "management_session.required": 401,
  "management_session.expired": 401,
  "person.suspended": 403,
  "authorization.not_permitted": 403,
  "management.request_invalid": 400,
  "theme.invalid": 400,
  "theme.name_taken": 409,
  "theme.not_found": 404,
  "image.changed": 409,
};

const run = createErrorBoundary(STATUS, "themes.failed");

type NamedTheme = StoredTheme & { readonly fontName?: string };

async function withFontNames(
  tx: Transaction,
  themes: readonly StoredTheme[],
): Promise<NamedTheme[]> {
  const families = themes.map((theme) => theme.choices?.text.family);
  const names = await customerMenuFontNames(
    tx,
    families.filter(isUploadedTypeface).map((family) => family.slice(5)),
  );
  return themes.map((theme, index) => {
    const fontName = names.get(families[index]?.slice(5) ?? "");
    return fontName ? { ...theme, fontName } : theme;
  });
}

async function namedTheme(tx: Transaction, stored: StoredTheme) {
  return (await withFontNames(tx, [stored]))[0]!;
}

async function namedThemes(tx: Transaction) {
  const list = await listCustomThemes(tx);
  return { ...list, themes: await withFontNames(tx, list.themes) };
}

export interface ThemeAnswer {
  readonly fontName?: string;
  readonly id: string;
  readonly name: string;
  readonly updatedAt: string;
  readonly choices: ThemeChoices | null;
  readonly light: Readonly<Record<string, string>> | null;
  readonly dark: Readonly<Record<string, string>> | null;
  readonly warnings: readonly ThemeWarning[];
}

/** Takes no transaction: colours are worked out after the request's transaction, which holds the write lock. */
export function themeAnswerOf(stored: NamedTheme): ThemeAnswer {
  const { id, name, updatedAt, choices } = stored;
  if (choices === null) {
    return { id, name, updatedAt, choices, light: null, dark: null, warnings: [] };
  }
  const { light, dark, warnings } = deriveThemeFrom(SERVER_THEME_DEFAULTS, choices);
  return { ...stored, light, dark, warnings };
}

export interface ThemeLogoPrint {
  readonly address: string | null;
  readonly papers: Readonly<
    Record<
      "80mm" | "58mm",
      {
        readonly paperDots: number;
        readonly picture: StoredLogoRaster | null;
        readonly blackDots: number;
      }
    >
  >;
}

function requireImageQuery(queries: Record<string, string[] | undefined>): string {
  const keys = Object.keys(queries);
  const values = queries.image;
  if (keys.length !== 1 || values?.length !== 1 || !MEDIA_FILENAME.test(values[0]!)) {
    throw new AppError("management.request_invalid", { field: "image" });
  }
  return values[0]!;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function readBody(c: Parameters<typeof readJsonBody>[0]): Promise<Record<string, unknown>> {
  const body = await readJsonBody<unknown>(c);
  if (!isPlainObject(body)) throw new AppError("management.request_invalid", { field: "body" });
  return body;
}

function requireTheme(body: Record<string, unknown>): Record<string, unknown> {
  if (!isPlainObject(body.theme)) {
    throw new AppError("management.request_invalid", { field: "theme" });
  }
  return body.theme;
}

function namesLogo(theme: Record<string, unknown>): boolean {
  return theme.logo !== null && theme.logo !== undefined;
}

const themeBodyLimit = bodyLimit({
  maxSize: 768 * 1024,
  onError: (c) =>
    c.json({ error: { code: "management.request_invalid", params: { field: "body" } } }, 413),
});

async function withThemeFont<T>(
  tx: Transaction,
  managementSessionId: string,
  id: string | null,
  body: Record<string, unknown>,
  write: () => Promise<T>,
): Promise<T> {
  const text = isPlainObject(body.theme) ? body.theme.text : undefined;
  const family = isPlainObject(text) ? text.family : undefined;
  const hash = isUploadedTypeface(family) ? family.slice(5) : null;
  if (!id && !hash && body.fontFile === undefined) return write();
  await authorizeManager(tx, { managementSessionId, permission: "venue.configure", touch: false });
  const refuse = (): never => {
    throw new AppError("management.request_invalid", { field: "fontFile" });
  };
  const existing =
    id || (hash && body.fontFile === undefined) ? (await listCustomThemes(tx)).themes : [];
  const previous = existing.find((theme) => theme.id === id)?.choices?.text.family;
  if (body.fontFile !== undefined) {
    const font = prepareCustomerMenuFont(body.fontFile, refuse);
    if (!font || font.hash !== hash) return refuse();
    await saveCustomerMenuFont(tx, font);
  } else if (hash && !existing.some((theme) => theme.choices?.text.family === family)) {
    return refuse();
  }
  const result = await write();
  if (isUploadedTypeface(previous) && previous !== family)
    await removeUnusedCustomerMenuFonts(tx, [previous.slice(5)]);
  return result;
}

async function saveWithLogo<T>(
  db: Database,
  prepare: (
    tx: Transaction,
  ) => Promise<{ choices: ThemeChoices; keptPrintedLogo: ReceiptLogoRasters | null }>,
  write: (tx: Transaction, printedLogo: ReceiptLogoRasters) => Promise<T>,
): Promise<T> {
  const { logo, snapshot } = await withTransaction(db, async (tx) => {
    const { choices, keptPrintedLogo } = await prepare(tx);
    const { logo } = choices;
    if (logo === null) throw new Error("A theme document naming a logo was read with none");
    return { logo, snapshot: await snapshotThemeLogo(tx, logo, keptPrintedLogo) };
  });
  // Two transactions on purpose: sharp must not run holding the write lock, so the write checks the
  // image's id and revision again.
  const printedLogo = await printedLogoFor(snapshot);
  return withTransaction(db, async (tx) => {
    const stored = await write(tx, printedLogo).catch(async (error: unknown) => {
      if (isRefusal(error, FOREIGN_KEY_VIOLATION)) await recheckThemeLogo(tx, logo, snapshot);
      throw error;
    });
    await recheckThemeLogo(tx, logo, snapshot);
    return stored;
  });
}

export function mountThemesApi(app: Hono, deps: { db: Database }, log: Logger): void {
  const logoCache = createLogoCache();
  // Keyed on the cache's own raster objects, so a cached picture is encoded and counted once.
  const printed = new WeakMap<
    MonoRaster,
    Pick<ThemeLogoPrint["papers"]["80mm"], "picture" | "blackDots">
  >();
  const printedOf = (raster: MonoRaster) => {
    let known = printed.get(raster);
    if (known === undefined) {
      known = { picture: encodeLogoRaster(raster), blackDots: countBlackDots(raster) };
      printed.set(raster, known);
    }
    return known;
  };

  // The active font is public with the stylesheet so it can be used before sign-in.
  app.get("/api/theme", (c) =>
    run(c, log, async () => {
      const source = await deps.db.withWriteLock(() => readVenueThemeSource(deps.db));
      return c.json(venueThemeAnswer(source), 200, { "Cache-Control": "no-store" });
    }),
  );

  app.get("/management-api/themes", (c) =>
    run(c, log, async () => {
      const managementSessionId = requireManagementSession(c);
      let list: Awaited<ReturnType<typeof namedThemes>>;
      try {
        list = await withTransaction(deps.db, async (tx) => {
          await authorizeManager(tx, { managementSessionId, permission: "venue.view" });
          return namedThemes(tx);
        });
      } catch (error) {
        if (!diskFullIn(error)) throw error;
        list = await deps.db.withWriteLock(async () => {
          await authorizeManager(deps.db, {
            managementSessionId,
            permission: "venue.view",
            touch: false,
          });
          return namedThemes(deps.db);
        });
      }
      return c.json({ themes: list.themes.map(themeAnswerOf), inUse: list.inUse }, 200);
    }),
  );

  app.get("/management-api/themes/:id/fonts/:file", (c) =>
    run(c, log, async () => {
      c.header("cache-control", "no-store");
      const managementSessionId = requireManagementSession(c);
      const bytes = await deps.db.withWriteLock(async () => {
        await authorizeManager(deps.db, {
          managementSessionId,
          permission: "venue.configure",
          touch: false,
        });
        const family = await savedThemeTypeface(deps.db, c.req.param("id"));
        if (!isUploadedTypeface(family) || c.req.param("file") !== family.slice(5) + ".woff2")
          return;
        return readCustomerMenuFont(deps.db, family.slice(5));
      });
      if (!bytes) return c.notFound();
      return c.body(new Uint8Array(bytes), 200, { "content-type": "font/woff2" });
    }),
  );

  app.get("/management-api/theme-logo-print", (c) =>
    run(c, log, async () => {
      const managementSessionId = requireManagementSession(c);
      const image = requireImageQuery(c.req.queries());
      let current: Awaited<ReturnType<typeof readCurrentImageMetadata>>;
      try {
        current = await withTransaction(deps.db, async (tx) => {
          await authorizeManager(tx, { managementSessionId, permission: "venue.view" });
          return readCurrentImageMetadata(tx, image);
        });
      } catch (error) {
        if (!diskFullIn(error)) throw error;
        current = await deps.db.withWriteLock(async () => {
          await authorizeManager(deps.db, {
            managementSessionId,
            permission: "venue.view",
            touch: false,
          });
          return readCurrentImageMetadata(deps.db, image);
        });
      }
      // Drawn outside the transaction: sharp must not run holding the write lock.
      const paper = async (width: "80mm" | "58mm") => {
        const raster =
          current === null
            ? null
            : await drawLibraryLogo(deps.db, logoCache, image, current, width);
        return {
          paperDots: safeWidthDots(width),
          ...(raster === null ? { picture: null, blackDots: 0 } : printedOf(raster)),
        };
      };
      const answer: ThemeLogoPrint = {
        address: current === null ? null : previewLogoAddress(current),
        papers: { "80mm": await paper("80mm"), "58mm": await paper("58mm") },
      };
      return c.json(answer, 200);
    }),
  );

  app.post("/management-api/themes", themeBodyLimit, (c) =>
    run(c, log, async () => {
      const managementSessionId = requireManagementSession(c);
      const body = await readBody(c);
      const name = requireString(body.name, "name");
      const theme = requireTheme(body);
      if (body.inUse !== undefined && typeof body.inUse !== "boolean") {
        throw new AppError("management.request_invalid", { field: "inUse" });
      }
      const inUse = body.inUse === true;
      const write = (tx: Transaction, printedLogo?: ReceiptLogoRasters) =>
        withThemeFont(tx, managementSessionId, null, body, () =>
          createCustomTheme(tx, {
            managementSessionId,
            name,
            theme,
            inUse,
            ...(printedLogo && { printedLogo }),
          }).then((theme) => namedTheme(tx, theme)),
        );
      const stored = namesLogo(theme)
        ? await saveWithLogo(
            deps.db,
            (tx) => prepareThemeSave(tx, { managementSessionId, id: null, name, theme }),
            write,
          )
        : await withTransaction(deps.db, write);
      return c.json(themeAnswerOf(stored), 201);
    }),
  );

  app.put("/management-api/themes/:id", themeBodyLimit, (c) =>
    run(c, log, async () => {
      const managementSessionId = requireManagementSession(c);
      const body = await readBody(c);
      const theme = requireTheme(body);
      const id = c.req.param("id");
      const write = (tx: Transaction, printedLogo?: ReceiptLogoRasters) =>
        withThemeFont(tx, managementSessionId, id, body, () =>
          saveCustomTheme(tx, {
            managementSessionId,
            id,
            theme,
            ...(printedLogo && { printedLogo }),
          }).then((theme) => namedTheme(tx, theme)),
        );
      const stored = namesLogo(theme)
        ? await saveWithLogo(
            deps.db,
            (tx) => prepareThemeSave(tx, { managementSessionId, id, theme }),
            write,
          )
        : await withTransaction(deps.db, write);
      return c.json(themeAnswerOf(stored), 200);
    }),
  );

  app.patch("/management-api/themes/:id", (c) =>
    run(c, log, async () => {
      const managementSessionId = requireManagementSession(c);
      const name = requireString((await readBody(c)).name, "name");
      const id = c.req.param("id");
      const stored = await withTransaction(deps.db, (tx) =>
        renameCustomTheme(tx, { managementSessionId, id, name }).then((theme) =>
          namedTheme(tx, theme),
        ),
      );
      return c.json(themeAnswerOf(stored), 200);
    }),
  );

  app.delete("/management-api/themes/:id", (c) =>
    run(c, log, async () => {
      const managementSessionId = requireManagementSession(c);
      const id = c.req.param("id");
      const answer = await withTransaction(deps.db, (tx) =>
        withThemeFont(tx, managementSessionId, id, {}, () =>
          deleteCustomTheme(tx, { managementSessionId, id }),
        ),
      );
      return c.json(answer, 200);
    }),
  );

  app.put("/management-api/theme-in-use", (c) =>
    run(c, log, async () => {
      const managementSessionId = requireManagementSession(c);
      const body = await readBody(c);
      const customThemeId = requireNullableString(body.customThemeId, "customThemeId");
      const inUse = await withTransaction(deps.db, (tx) =>
        setThemeInUse(tx, { managementSessionId, customThemeId }),
      );
      return c.json({ inUse }, 200);
    }),
  );
}
