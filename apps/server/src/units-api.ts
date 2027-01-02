import type { Context, Hono } from "hono";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { AppError, type DeleteImpact } from "@waitron/shared";
import { withTransaction, type Database, type Transaction } from "@waitron/db";
import {
  countProductsWithAttachedExtras,
  createUnit,
  deleteUnit,
  extraOfferUsageForUnitPrecisionChange,
  getUnit,
  listUnits,
  listUnitsWithProductCounts,
  productsUsingUnit,
  reassignProductsToUnit,
  requireVenueUnit,
  updateUnit,
  type UpdateUnitInput,
} from "@waitron/menu";
import { authorizeManager } from "@waitron/identity";
import { createErrorBoundary, readJsonBody, requireManagementSession } from "@waitron/server-kit";
import type { Logger } from "./logger.js";
import { isUuid } from "./till-session.js";

export interface UnitsApiDeps {
  db: Database;
  venueLocale: string;
}

const STATUS: Record<string, ContentfulStatusCode> = {
  "management_session.required": 401,
  "management_session.expired": 401,
  "person.suspended": 403,
  "authorization.not_permitted": 403,
  "management.request_invalid": 400,
  "shared.invalid_id": 400,
  "content.translation_invalid": 400,
  "unit.translation_required": 400,
  "unit.precision_invalid": 400,
  "unit.invalid": 400,
  "unit.not_found": 404,
  "unit.target_not_found": 400,
  "unit.built_in": 409,
  "unit.in_use": 409,
  "unit.name_taken": 409,
  "product.not_found": 404,
  "product.deleted": 409,
};
const run = createErrorBoundary(STATUS, "units.failed");

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function unitId(c: Context): string {
  const id = c.req.param("id");
  if (id === undefined || !isUuid(id)) {
    throw new AppError("shared.invalid_id", { kind: "UnitId", value: id ?? "" });
  }
  return id;
}

function screenTranslatable(
  value: unknown,
  field: string,
): asserts value is Record<string, string> {
  if (!isPlainObject(value)) throw new AppError("management.request_invalid", { field });
}

function screenMeasure(value: unknown): boolean | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== "boolean") {
    throw new AppError("management.request_invalid", { field: "measure" });
  }
  return value;
}

export function mountUnitsApi(app: Hono, deps: UnitsApiDeps, log: Logger): void {
  const gated = <T>(sessionId: string, action: (tx: Transaction) => Promise<T>) =>
    withTransaction(deps.db, async (tx) => {
      await authorizeManager(tx, {
        managementSessionId: sessionId,
        permission: "menu.manage",
      });
      return action(tx);
    });

  app.get("/management-api/units", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const read =
        c.req.query("include") === "productCounts" ? listUnitsWithProductCounts : listUnits;
      return c.json(await gated(sessionId, read));
    }),
  );

  app.get("/management-api/units/:id", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      return c.json(await gated(sessionId, (tx) => getUnit(tx, unitId(c))));
    }),
  );

  app.get("/management-api/units/:id/delete-impact", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = unitId(c);
      return c.json(
        await gated(sessionId, async (tx): Promise<DeleteImpact> => {
          const unit = await requireVenueUnit(tx, id);
          const count = (await productsUsingUnit(tx, id)).length;
          return {
            target: { id, name: unit.staffName },
            refusals: count === 0 ? [] : [{ code: "unit.in_use", params: { count }, targets: [] }],
            ends: [],
            removes: [],
          };
        }),
      );
    }),
  );

  app.get("/management-api/units/:id/products", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = unitId(c);
      return c.json(
        await gated(sessionId, async (tx) => {
          await getUnit(tx, id); // 404 for an unknown unit
          return productsUsingUnit(tx, id);
        }),
      );
    }),
  );

  app.get("/management-api/units/:id/attached-extras-count", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = unitId(c);
      return c.json(
        await gated(sessionId, async (tx) => {
          await getUnit(tx, id);
          return { dishCount: await countProductsWithAttachedExtras(tx, id) };
        }),
      );
    }),
  );

  app.get("/management-api/units/:id/extra-usage", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = unitId(c);
      return c.json(
        await gated(sessionId, async (tx) => {
          await getUnit(tx, id);
          return extraOfferUsageForUnitPrecisionChange(tx, id);
        }),
      );
    }),
  );

  app.post("/management-api/units/:id/products/reassign", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = unitId(c);
      const body = await readJsonBody<{ productIds?: unknown; unitId?: unknown }>(c);
      if (
        !Array.isArray(body.productIds) ||
        body.productIds.length === 0 ||
        body.productIds.some((value) => typeof value !== "string" || !isUuid(value))
      ) {
        throw new AppError("management.request_invalid", { field: "productIds" });
      }
      if (body.unitId !== null && (typeof body.unitId !== "string" || !isUuid(body.unitId))) {
        throw new AppError("management.request_invalid", { field: "unitId" });
      }
      const productIds = body.productIds as string[];
      const targetUnitId = body.unitId as string | null;
      return c.json(
        await gated(sessionId, async (tx) => {
          await getUnit(tx, id); // 404 for an unknown source unit
          await reassignProductsToUnit(tx, id, productIds, targetUnitId);
          return productsUsingUnit(tx, id);
        }),
      );
    }),
  );

  app.post("/management-api/units", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readJsonBody<{
        staffName?: unknown;
        staffAbbreviation?: unknown;
        name?: unknown;
        precision?: unknown;
        abbreviation?: unknown;
        measure?: unknown;
      }>(c);
      screenTranslatable(body.name, "name");
      screenTranslatable(body.abbreviation, "abbreviation");
      if (typeof body.precision !== "number") {
        throw new AppError("management.request_invalid", { field: "precision" });
      }
      const measure = screenMeasure(body.measure);
      const created = await gated(sessionId, (tx) =>
        createUnit(
          tx,
          {
            staffName: body.staffName as string,
            staffAbbreviation: body.staffAbbreviation as string,
            name: body.name as Record<string, string>,
            precision: body.precision as number,
            abbreviation: body.abbreviation as Record<string, string>,
            ...(measure === undefined ? {} : { measure }),
          },
          deps.venueLocale,
        ),
      );
      return c.json(created, 201);
    }),
  );

  app.patch("/management-api/units/:id", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = unitId(c);
      const body = await readJsonBody<{
        staffName?: unknown;
        staffAbbreviation?: unknown;
        name?: unknown;
        precision?: unknown;
        abbreviation?: unknown;
        measure?: unknown;
        reviewedNames?: unknown;
      }>(c);
      const patch: UpdateUnitInput = {};
      if (body.reviewedNames !== undefined) patch.reviewedNames = body.reviewedNames;
      if (body.staffName !== undefined) patch.staffName = body.staffName as string;
      if (body.staffAbbreviation !== undefined)
        patch.staffAbbreviation = body.staffAbbreviation as string;
      if (body.name !== undefined) {
        screenTranslatable(body.name, "name");
        patch.name = body.name as Record<string, string>;
      }
      if (body.abbreviation !== undefined) {
        screenTranslatable(body.abbreviation, "abbreviation");
        patch.abbreviation = body.abbreviation as Record<string, string>;
      }
      if (body.precision !== undefined) {
        if (typeof body.precision !== "number") {
          throw new AppError("management.request_invalid", { field: "precision" });
        }
        patch.precision = body.precision;
      }
      const measure = screenMeasure(body.measure);
      if (measure !== undefined) patch.measure = measure;
      return c.json(await gated(sessionId, (tx) => updateUnit(tx, id, patch, deps.venueLocale)));
    }),
  );

  app.delete("/management-api/units/:id", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      await gated(sessionId, (tx) => deleteUnit(tx, unitId(c)));
      return c.body(null, 204);
    }),
  );
}
