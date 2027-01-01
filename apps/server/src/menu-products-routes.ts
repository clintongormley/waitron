import { readVenueClock, type Transaction } from "@waitron/db";
import {
  listProducts,
  setProductAvailability,
  correctTakeawayVatRate,
  scheduleTakeawayVatRates,
  removeTakeawayVatChange,
  saveProductEditor,
  readProductEditor,
  readTakeawayVatRatesOf,
  extraOfferUsageForUnitChange,
  listProductVariants,
  readProductDeclarationValues,
  waitingDeclarationMenus,
  type DeclarationMenu,
} from "@waitron/menu";
import { type Logger, requireManagementSession, readJsonBody } from "@waitron/server-kit";
import {
  AppError,
  classifySavedTimeZone,
  type ProductRouting,
  type ProductEditorValue,
  FALLBACK_LOCALE,
  normaliseUuid,
} from "@waitron/shared";
import type { Hono } from "hono";
import type { GatedWork } from "./content-translations-api.js";
import type { MenuApiDeps } from "./menu-api-deps.js";
import { run, runBodyProduct, runBodyCategory } from "./menu-api-errors.js";
import { localTimeOf } from "./menu-publication-time.js";
import { optionalBool } from "./print-request-fields.js";
import { takeawayVatDay } from "./takeaway-vat-day.js";
import {
  idList,
  object,
  requireUuidParam,
  stringField,
  wellFormedRate,
} from "./menu-request-fields.js";

/** The product ids a bulk write names, lower-cased: at least one, each once. */
function productIdList(body: Record<string, unknown>): string[] {
  const ids = idList(body.productIds, "productIds", "ProductId");
  if (ids.length === 0 || new Set(ids).size !== ids.length)
    throw new AppError("management.request_invalid", { field: "productIds" });
  return ids;
}

/** The rate the editor listed on that day, or null for none; only a one-product request names it. */
function seenField(
  body: Record<string, unknown>,
  ids: readonly string[],
): string | null | undefined {
  const { seen } = body;
  if (seen === undefined) return undefined;
  if ((seen !== null && typeof seen !== "string") || ids.length !== 1)
    throw new AppError("management.request_invalid", { field: "seen" });
  return seen === null ? null : wellFormedRate(seen, "seen");
}

export function mountMenuProductAvailabilityRoutes(
  app: Hono,
  deps: Pick<MenuApiDeps, "clock" | "clockUnconfirmed">,
  gated: GatedWork,
  log: Logger,
): void {
  app.get("/management-api/products", (c) =>
    run(c, log, async () => {
      const session = requireManagementSession(c);
      return c.json(await gated(c, session, (tx) => listProducts(tx, deps.clock.now().instant)));
    }),
  );
  app.put("/management-api/products/availability", (c) =>
    runBodyProduct(c, log, async () => {
      const session = requireManagementSession(c);
      const body = object(await readJsonBody<unknown>(c), "productIds");
      const ids = productIdList(body);
      const { available } = body;
      if (typeof available !== "boolean")
        throw new AppError("management.request_invalid", { field: "available" });
      await gated(c, session, (tx) => setProductAvailability(tx, ids, available));
      return c.body(null, 204);
    }),
  );
  app.put("/management-api/products/takeaway-vat", (c) =>
    runBodyProduct(c, log, async () => {
      const session = requireManagementSession(c);
      const body = object(await readJsonBody<unknown>(c), "productIds");
      const ids = productIdList(body);
      const rate = stringField(body.rate, "rate");
      const from = stringField(body.from, "from");
      const seen = seenField(body, ids);
      const correction = optionalBool(body.correction, "correction") ?? false;
      const answer = await gated(c, session, async (tx, personId) => {
        const at = deps.clock.now().instant;
        const today = await takeawayVatDay(tx, deps, at);
        if (!correction) {
          await scheduleTakeawayVatRates(tx, ids, from, rate, {
            today,
            ...(seen === undefined ? {} : { seen }),
          });
          return ids.length === 1 ? readTakeawayVatRatesOf(tx, ids[0]!, today) : null;
        }
        const recordingId = await correctTakeawayVatRate(tx, ids, from, rate, {
          today,
          personId,
          at,
        });
        return ids.length === 1
          ? { ...(await readTakeawayVatRatesOf(tx, ids[0]!, today)), recordingId }
          : { recordingId };
      });
      return answer === null ? c.body(null, 204) : c.json(answer);
    }),
  );
  app.delete("/management-api/products/:id/takeaway-vat-changes/:from", (c) =>
    run(c, log, async () => {
      const session = requireManagementSession(c);
      const productId = normaliseUuid(c.req.param("id"), "ProductId");
      const query = c.req.query("rate");
      if (query === undefined) throw new AppError("management.request_invalid", { field: "rate" });
      const rate = wellFormedRate(query, "rate");
      const answer = await gated(c, session, async (tx) => {
        const today = await takeawayVatDay(tx, deps, deps.clock.now().instant);
        await removeTakeawayVatChange(tx, productId, c.req.param("from"), rate, today);
        return readTakeawayVatRatesOf(tx, productId, today);
      });
      return c.json(answer);
    }),
  );
}

async function editorDeclarationMenus(
  tx: Transaction,
  family: string[],
  before?: Awaited<ReturnType<typeof readProductDeclarationValues>>,
): Promise<DeclarationMenu[]> {
  const waiting = await waitingDeclarationMenus(tx, family, before);
  const zone = waiting.some(({ queued }) => queued.length > 0)
    ? classifySavedTimeZone((await readVenueClock(tx)).timeZone)
    : null;
  return waiting.map(({ queued, ...menu }) => ({
    ...menu,
    queued: queued.map((edition) => ({
      ...edition,
      local: {
        ...localTimeOf(
          new Date(edition.activatesAt),
          zone?.kind === "valid" ? zone.timeZone : "UTC",
        ),
        ...(zone?.kind === "valid" ? {} : { utcFallback: true as const }),
      },
    })),
  }));
}

export function mountMenuProductEditorRoutes(
  app: Hono,
  deps: MenuApiDeps,
  gated: GatedWork,
  log: Logger,
  screenRouting: (body: Record<string, unknown>) => ProductRouting,
  applyRouting: (
    tx: Transaction,
    saved: ProductEditorValue,
    routing: ProductRouting,
    at: Date,
  ) => Promise<ProductEditorValue>,
): void {
  app.post("/management-api/products/editor", (c) =>
    runBodyCategory(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<Record<string, unknown>>(c);
      const routing = screenRouting(body);
      const saved = await gated(c, sessionId, async (tx, personId) => {
        const at = deps.clock.now().instant;
        const product = await saveProductEditor(
          tx,
          null,
          body,
          deps.venueLocale ?? FALLBACK_LOCALE,
          personId,
          () => takeawayVatDay(tx, deps, at),
          at,
        );
        return applyRouting(tx, product, routing, at);
      });
      return c.json(saved, 201);
    }),
  );

  app.get("/management-api/products/:id/editor", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const productId = requireUuidParam(c.req.param("id"), "ProductId");
      return c.json(
        await gated(c, sessionId, async (tx) => {
          const product = await readProductEditor(tx, productId, deps.clock.now().instant);
          const family = [productId, ...product.variants.map((variant) => variant.id)];
          return { ...product, declarationMenus: await editorDeclarationMenus(tx, family) };
        }),
      );
    }),
  );

  app.get("/management-api/products/:id/extra-usage", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const productId = requireUuidParam(c.req.param("id"), "ProductId");
      return c.json(
        await gated(c, sessionId, async (tx) => {
          await readProductEditor(tx, productId, deps.clock.now().instant);
          return extraOfferUsageForUnitChange(tx, productId);
        }),
      );
    }),
  );

  app.put("/management-api/products/:id/editor", (c) =>
    runBodyCategory(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const productId = requireUuidParam(c.req.param("id"), "ProductId");
      const body = await readJsonBody<Record<string, unknown>>(c);
      const routing = screenRouting(body);
      return c.json(
        await gated(c, sessionId, async (tx, personId) => {
          const family = [
            productId,
            ...(await listProductVariants(tx, productId)).map((v) => v.id),
          ];
          const before = await readProductDeclarationValues(tx, family);
          const at = deps.clock.now().instant;
          const product = await saveProductEditor(
            tx,
            productId,
            body,
            deps.venueLocale ?? FALLBACK_LOCALE,
            personId,
            () => takeawayVatDay(tx, deps, at),
            at,
          );
          const routed = product.active ? await applyRouting(tx, product, routing, at) : product;
          const declarationMenus = await editorDeclarationMenus(tx, family, before);
          return { ...routed, declarationMenus };
        }),
      );
    }),
  );
}
