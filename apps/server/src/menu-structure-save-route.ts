import type { Hono } from "hono";
import { withMenuPrices, saveMenuStructure } from "@waitron/menu";
import {
  normaliseUuid,
  type CalendarColour,
  type IncludeFolder,
  type MenuStructureMemberInput,
  type MenuStructureSaveInput,
} from "@waitron/shared";
import {
  readJsonBody,
  requireManagementSession,
  requireNullableString,
  requireString,
  type createErrorBoundary,
} from "@waitron/server-kit";
import type { GatedWork } from "./content-translations-api.js";
import type { Logger } from "./logger.js";
import { invalid, object, rows, bodyId } from "./menu-request-fields.js";
import "./errors.js";

function folderOf(value: unknown, path: string): IncludeFolder {
  const { showAsFolder, overrides } = object(value, path);
  if (typeof showAsFolder !== "boolean") invalid(path + ".showAsFolder");
  return { showAsFolder, overrides: object(overrides, path + ".overrides") };
}

function memberOf(value: unknown, path: string): MenuStructureMemberInput {
  const row = object(value, path);
  const id = bodyId(row.id, path + ".id");
  const { kind, internalName, names, image, color } = row;
  switch (kind) {
    case "product":
      return { id, kind, productId: bodyId(row.productId, path + ".productId") };
    case "set_menu":
      return { id, kind, menuId: bodyId(row.menuId, path + ".menuId") };
    case "include":
      return {
        id,
        kind,
        menuId: bodyId(row.menuId, path + ".menuId"),
        folder: folderOf(row.folder, path + ".folder"),
      };
    case "section":
      return {
        id,
        kind,
        sectionId: bodyId(row.sectionId, path + ".sectionId"),
        internalName: requireString(internalName, path + ".internalName"),
        names: Object.fromEntries(
          Object.entries(object(names, path + ".names")).map(([language, text]) => [
            language,
            requireString(text, path + ".names"),
          ]),
        ),
        image: requireNullableString(image, path + ".image"),
        color: requireNullableString(color, path + ".color") as CalendarColour | null,
        rows: rows(row.rows, path + ".rows", memberOf),
      };
    default:
      return invalid(path + ".kind");
  }
}

function bodyOf(value: unknown): MenuStructureSaveInput & { reviewedNames?: unknown } {
  const body = object(value, "body");
  return {
    reviewedNames: body.reviewedNames,
    rows: rows(body.rows, "rows", memberOf),
    prices: rows(body.prices, "prices", (value, path) => {
      const { productId, variantId, price } = object(value, path);
      return {
        productId: bodyId(productId, path + ".productId"),
        ...(variantId === undefined ? {} : { variantId: bodyId(variantId, path + ".variantId") }),
        price: requireString(price, path + ".price"),
      };
    }),
  };
}

export function mountMenuStructureSaveRoute(
  app: Hono,
  gated: GatedWork,
  log: Logger,
  run: ReturnType<typeof createErrorBoundary>,
): void {
  app.put("/management-api/menus/:id/structure", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const menuId = normaliseUuid(c.req.param("id"), "MenuId");
      const body = bodyOf(await readJsonBody<unknown>(c));
      return c.json(
        await gated(c, sessionId, (tx, personId) =>
          withMenuPrices(tx, personId, menuId, () => saveMenuStructure(tx, menuId, body)),
        ),
      );
    }),
  );
}
