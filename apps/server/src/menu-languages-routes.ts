import { readNodeMembership } from "@waitron/db";
import { routableServers } from "@waitron/membership";
import { isRemoteStaffRequest } from "./request-from-box.js";
import {
  readTranslationEditorSettings,
  readContentLanguages,
  listTranslationGapCounts,
} from "@waitron/menu";
import { type Logger, requireManagementSession } from "@waitron/server-kit";
import { type ContentLanguageRules, FALLBACK_LOCALE } from "@waitron/shared";
import type { Hono } from "hono";
import type { GatedWork } from "./content-translations-api.js";
import { translationContextFor, translationKindsFor, type MenuApiDeps } from "./menu-api-deps.js";
import { run } from "./menu-api-errors.js";

const NO_CONTENT_LANGUAGE_RULES: ContentLanguageRules = { required: [], official: [] };

export function mountMenuLanguageRoutes(
  app: Hono,
  deps: MenuApiDeps,
  gated: GatedWork,
  log: Logger,
): void {
  const context = translationContextFor(deps);
  app.get("/management-api/content-languages", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      return c.json(
        await gated(c, sessionId, (tx) =>
          readContentLanguages(tx, deps.venueLocale ?? FALLBACK_LOCALE),
        ),
      );
    }),
  );

  app.get("/management-api/content-language-rules", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      return c.json(
        await gated(c, sessionId, async () => ({
          ...(deps.contentLanguageRules ?? NO_CONTENT_LANGUAGE_RULES),
          requiredNote: deps.contentLanguageNote ?? null,
        })),
      );
    }),
  );

  app.get("/management-api/content-translation-gaps", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      return c.json(
        await gated(c, sessionId, async (tx, _personId, authority) => {
          const settings = await readTranslationEditorSettings(tx, context);
          return listTranslationGapCounts(
            tx,
            settings.config,
            translationKindsFor(authority, context),
            settings.contributions,
            settings.required,
          );
        }),
      );
    }),
  );

  // Language choices are public content metadata; this read neither requires nor touches a session.
  app.get("/api/content-languages", (c) =>
    run(c, log, async () => {
      const config = await readContentLanguages(deps.db, deps.venueLocale ?? FALLBACK_LOCALE);
      if (c.req.query("servers") === "1" && !isRemoteStaffRequest(c)) {
        const servers = routableServers(await readNodeMembership(deps.db));
        return c.json({ ...config, servers });
      }
      return c.json(config);
    }),
  );
}
