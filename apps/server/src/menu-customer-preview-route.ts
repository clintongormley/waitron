import { statementChunks } from "@waitron/db";
import { mediaImages, readPresentations } from "@waitron/media";
import {
  EACH_UNIT_ID,
  assertMenuWritable,
  customerMenuAppearanceFor,
  readContentLanguages,
  readLiveDocuments,
  readLiveSetMenu,
} from "@waitron/menu";
import { type Logger, requireManagementSession } from "@waitron/server-kit";
import {
  AppError,
  type CustomerMenuPreview,
  MEDIA_FILENAME,
  publicGuestMenu,
} from "@waitron/shared";
import type { Hono } from "hono";
import type { GatedWork } from "./content-translations-api.js";
import { collectPhotoReferences } from "./customer-menu-public-view.js";
import { run } from "./menu-api-errors.js";
import { requireUuidParam } from "./menu-request-fields.js";

export function mountMenuCustomerPreviewRoute(
  app: Hono,
  gated: GatedWork,
  log: Logger,
  venueLocale: string,
): void {
  app.get("/management-api/menus/:id/customer-preview", (c) =>
    run(c, log, async () => {
      c.header("cache-control", "no-store");
      const sessionId = requireManagementSession(c);
      const menuId = requireUuidParam(c.req.param("id"), "MenuId");
      const mode = c.req.query("mode") === "print" ? "print" : "online";
      const requested = c.req.query("language");
      const draftLogo = c.req.query("logo");
      const answer = await gated(c, sessionId, async (tx): Promise<CustomerMenuPreview> => {
        const kind = await assertMenuWritable(tx, menuId);
        if (kind === "set_menu" && mode !== "print")
          throw new AppError("set_menu.wrong_place", { menuId });
        const document =
          kind === "set_menu"
            ? await readLiveSetMenu(tx, menuId).then((set) => set && { setId: menuId, set })
            : (await readLiveDocuments(tx, [menuId])).get(menuId)?.document;
        if (!document) return { state: "unpublished" };
        const languages = await readContentLanguages(tx, venueLocale);
        const appearance = await customerMenuAppearanceFor(tx, menuId);
        const menu = publicGuestMenu(document, languages, requested ?? [], EACH_UNIT_ID, mode);
        const printPhotos: Record<string, { square: string; display: string }> = {};
        if (mode === "print") {
          const references = new Set<string>();
          collectPhotoReferences(menu.members, references);
          if (appearance?.logoImage) references.add(appearance.logoImage);
          if (draftLogo && MEDIA_FILENAME.test(draftLogo)) references.add(draftLogo);
          for (const chunk of statementChunks(mediaImages, [...references])) {
            for (const [ref, { square, display }] of Object.entries(
              await readPresentations(tx, chunk),
            ))
              printPhotos[ref] = { square, display };
          }
        }
        return {
          state: "published",
          ...(appearance && { appearance }),
          menu,
          ...(Object.keys(printPhotos).length && { printPhotos }),
        };
      });
      return c.json(answer);
    }),
  );
}
