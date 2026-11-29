import { readCustomerMenuSettings, saveCustomerMenuSettings } from "@waitron/menu";
import {
  readRawJsonBody,
  requireEnum,
  requireManagementSession,
  type Logger,
} from "@waitron/server-kit";
import {
  AppError,
  CUSTOMER_MENU_PHOTO_SIZES,
  checkedCustomerMenuPrint,
  type CustomerMenuSettings,
} from "@waitron/shared";
import type { Hono } from "hono";
import type { GatedWork } from "./content-translations-api.js";
import { run } from "./menu-api-errors.js";
import { bodyId, object, requireUuidParam } from "./menu-request-fields.js";

function settingsOf(value: unknown): CustomerMenuSettings {
  const body = object(value, "body");
  const { enabled, address, photos } = object(body.online, "online");
  const { styleId } = body;
  if (typeof enabled !== "boolean")
    throw new AppError("management.request_invalid", { field: "enabled" });
  if (address !== null && typeof address !== "string")
    throw new AppError("management.request_invalid", { field: "address" });
  const print = checkedCustomerMenuPrint(body.print);
  if (print === null) throw new AppError("management.request_invalid", { field: "print" });
  return {
    online: { enabled, address, photos: requireEnum(photos, "photos", CUSTOMER_MENU_PHOTO_SIZES) },
    print,
    styleId: styleId === null ? null : bodyId(styleId, "styleId"),
  };
}

export function mountMenuCustomerSettingsRoutes(app: Hono, gated: GatedWork, log: Logger): void {
  const path = "/management-api/menus/:id/customer-settings";
  app.get(path, (c) =>
    run(c, log, async () => {
      c.header("cache-control", "no-store");
      const sessionId = requireManagementSession(c);
      const menuId = requireUuidParam(c.req.param("id"), "MenuId");
      return c.json(await gated(c, sessionId, (tx) => readCustomerMenuSettings(tx, menuId)));
    }),
  );
  app.put(path, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const menuId = requireUuidParam(c.req.param("id"), "MenuId");
      const settings = settingsOf(await readRawJsonBody<unknown>(c));
      return c.json(
        await gated(c, sessionId, (tx) => saveCustomerMenuSettings(tx, menuId, settings)),
      );
    }),
  );
}
