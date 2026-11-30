import type { Database } from "@waitron/db";
import { authorizeManager } from "@waitron/identity";
import {
  checkedCustomerMenuAppearance,
  manageCustomerMenuStyle,
  prepareCustomerMenuFont,
  readCustomerMenuFont,
  readCustomerMenuStyles,
  writeCustomerMenuStyle,
} from "@waitron/menu";
import { readRawJsonBody, requireManagementSession, type Logger } from "@waitron/server-kit";
import {
  CUSTOMER_MENU_FONT_HASH,
  MEDIA_FILENAME,
  type CustomerMenuStyleCommand,
} from "@waitron/shared";
import type { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import type { GatedWork } from "./content-translations-api.js";
import { run } from "./menu-api-errors.js";
import { bodyId, invalid, object, requireUuidParam } from "./menu-request-fields.js";

export function mountMenuCustomerStyleRoutes(
  app: Hono,
  db: Database,
  gated: GatedWork,
  log: Logger,
): void {
  const authorize = (session: string) =>
    authorizeManager(db, {
      managementSessionId: session,
      permission: "menu.manage",
      touch: false,
    });
  app.get("/management-api/media/fonts/:file", (c) =>
    run(c, log, async () => {
      c.header("cache-control", "no-store");
      await authorize(requireManagementSession(c));
      const file = c.req.param("file");
      const hash = file.slice(0, -6);
      if (!file.endsWith(".woff2") || !CUSTOMER_MENU_FONT_HASH.test(hash)) return c.notFound();
      const bytes = await readCustomerMenuFont(db, hash);
      if (!bytes) return c.notFound();
      return c.body(new Uint8Array(bytes), 200, {
        "content-type": "font/woff2",
        "cache-control": "private, max-age=31536000, immutable",
      });
    }),
  );
  const path = "/management-api/menus/:id/customer-style";
  app.get(path, (c) =>
    run(c, log, async () => {
      c.header("cache-control", "no-store");
      const sessionId = requireManagementSession(c);
      const menuId = requireUuidParam(c.req.param("id"), "MenuId");
      return c.json(await gated(c, sessionId, (tx) => readCustomerMenuStyles(tx, menuId)));
    }),
  );
  app.patch(path, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const menuId = requireUuidParam(c.req.param("id"), "MenuId");
      const input = object(await readRawJsonBody<unknown>(c), "body");
      const styleId = bodyId(input.styleId, "styleId");
      const { action } = input;
      if (action !== "rename" && action !== "make-default" && action !== "delete")
        invalid("action");
      const command: CustomerMenuStyleCommand =
        action === "rename"
          ? { action, name: typeof input.name === "string" ? input.name : invalid("name") }
          : { action };
      return c.json(
        await gated(c, sessionId, (tx) => manageCustomerMenuStyle(tx, menuId, styleId, command)),
      );
    }),
  );
  app.on(
    ["PUT", "POST"],
    path,
    bodyLimit({
      maxSize: 768 * 1024,
      onError: (c) =>
        c.json({ error: { code: "management.request_invalid", params: { field: "body" } } }, 413),
    }),
    (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        await authorize(sessionId);
        const menuId = requireUuidParam(c.req.param("id"), "MenuId");
        const input = object(await readRawJsonBody<unknown>(c), "body");
        const styleId = bodyId(input.styleId, "styleId");
        const { logoImage, headingFontFile, textFontFile, ...changes } = object(
          input.appearance,
          "appearance",
        );
        const logo =
          logoImage == null
            ? logoImage
            : typeof logoImage === "string" && MEDIA_FILENAME.test(logoImage)
              ? logoImage
              : invalid("logoImage");
        const appearance = checkedCustomerMenuAppearance(changes, invalid);
        const heading = prepareCustomerMenuFont(headingFontFile, () => invalid("headingFontFile"));
        const text = prepareCustomerMenuFont(textFontFile, () => invalid("textFontFile"));
        const copy = c.req.method === "POST";
        const name = copy
          ? typeof input.name === "string"
            ? input.name
            : invalid("name")
          : undefined;
        const style = await gated(c, sessionId, (tx) =>
          writeCustomerMenuStyle(
            tx,
            menuId,
            styleId,
            { ...appearance, logoImage: logo, headingFontFile: heading, textFontFile: text },
            name,
          ),
        );
        return c.json(style, copy ? 201 : 200);
      }),
  );
}
