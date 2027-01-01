import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { withTransaction, type Database, type Transaction } from "@waitron/db";
import { authorizeManager } from "@waitron/identity";
import { AppError } from "@waitron/shared";
import {
  createErrorBoundary,
  readRawJsonBody,
  requireManagementSession,
} from "@waitron/server-kit";
import {
  buildDraftSuggestionJob,
  countOfferedSuggestions,
  readTranslationEditorSettings,
  discardContentSuggestion,
  listContentSuggestions,
  startSuggestionRun,
  type ContentSuggestionRead,
  type ContentSuggestionQuery,
  type TranslationContext,
} from "@waitron/menu";
import type { CloudConnection } from "./cloud-client.js";
import {
  createContentSuggestionRunner,
  type ContentSuggestionRunner,
} from "./content-suggestion-runner.js";
import { translationKindsFor } from "./menu-api-deps.js";
import type { Logger } from "./logger.js";
import "@waitron/menu/src/errors.js";
import "./errors.js";

export interface ContentSuggestionsApiDeps {
  db: Database;
  connection?: Pick<CloudConnection, "translationService"> &
    Partial<Pick<CloudConnection, "translation">>;
  cloudOrigin?: string;
  context: TranslationContext;
  isPrimary: () => boolean;
  wake: () => void;
}

const PATH = "/management-api/content-suggestions";

const run = createErrorBoundary(
  {
    "management_session.required": 401,
    "management_session.expired": 401,
    "person.suspended": 403,
    "authorization.not_permitted": 403,
    "cloud.not_configured": 409,
    "cloud.state_invalid": 409,
    "cloud.not_primary": 409,
    "content.suggestion_job_running": 409,
    "content.suggestion_languages_limit": 409,
    "content.suggestion_not_found": 404,
    "content.translation_stale": 409,
  },
  "menu.failed",
);

function invalid(): never {
  throw new AppError("content.translation_invalid", {});
}

function pageQuery(c: Context): ContentSuggestionQuery {
  const params = new URL(c.req.url).searchParams;
  if (
    [...params.keys()].some(
      (key) => !["after", "configuration"].includes(key) || params.getAll(key).length !== 1,
    )
  )
    invalid();
  const after = params.get("after");
  const configuration = params.get("configuration");
  return {
    ...(after === null ? {} : { after }),
    ...(configuration === null ? {} : { configuration }),
  };
}

const authorize = (tx: Transaction, managementSessionId: string) =>
  authorizeManager(tx, { managementSessionId, permission: "menu.manage" });

export function mountContentSuggestionsApi(
  app: Hono,
  deps: ContentSuggestionsApiDeps,
  log: Logger,
): ContentSuggestionRunner | undefined {
  // Reads the saved connection file, never the network, so it may run before a transaction opens.
  const service = async () =>
    deps.connection ? deps.connection.translationService() : ("not_connected" as const);

  const connection = deps.connection;
  const runner = connection?.translation
    ? createContentSuggestionRunner({
        ...deps,
        connection: {
          translation: connection.translation,
          translationService: connection.translationService,
        },
      })
    : undefined;

  app.post(`${PATH}/item`, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const body = await readRawJsonBody<unknown>(c);
      const available = await service();
      const job = await withTransaction(deps.db, async (tx) => {
        await authorize(tx, sessionId);
        if (!deps.isPrimary()) throw new AppError("cloud.not_primary", {});
        if (available !== "on" || !runner) throw new AppError("cloud.not_configured", {});
        return buildDraftSuggestionJob(tx, deps.context, body);
      });
      const reply = runner!.draft(JSON.stringify(job), c.req.raw.signal);
      deps.wake();
      try {
        return c.json(await reply);
      } catch (error) {
        if (c.req.raw.signal.aborted) return c.body(null, 204);
        throw error;
      }
    }),
  );

  app.post(
    `${PATH}/jobs`,
    bodyLimit({
      maxSize: 1024,
      onError: (c) => c.json({ error: { code: "content.translation_invalid", params: {} } }, 400),
    }),
    (c) =>
      run(c, log, async () => {
        const sessionId = requireManagementSession(c);
        const body = await readRawJsonBody<unknown>(c);
        if (!body || typeof body !== "object" || Array.isArray(body) || Object.keys(body).length)
          invalid();
        const available = await service();
        const started = await withTransaction(deps.db, async (tx) => {
          const { authority } = await authorize(tx, sessionId);
          if (available !== "on") throw new AppError("cloud.not_configured", {});
          if (!deps.isPrimary()) throw new AppError("cloud.not_primary", {});
          if (runner?.hasDrafts()) throw new AppError("content.suggestion_job_running", {});
          const kinds = translationKindsFor(authority, deps.context);
          const run = await startSuggestionRun(tx, deps.context, undefined, kinds);
          if (!run) return null;
          const settings = await readTranslationEditorSettings(tx, deps.context);
          return { ...run, ...(await countOfferedSuggestions(tx, settings, kinds)) };
        });
        if (started) deps.wake();
        return c.json({ run: started });
      }),
  );

  app.get(PATH, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const query = pageQuery(c);
      const available = await service();
      const page = await withTransaction(deps.db, async (tx) => {
        const { authority } = await authorize(tx, sessionId);
        return listContentSuggestions(
          tx,
          query,
          deps.context,
          translationKindsFor(authority, deps.context),
        );
      });
      const reply: ContentSuggestionRead = {
        ...page,
        service: available,
        cloudOrigin: deps.cloudOrigin ?? null,
      };
      return c.json(reply);
    }),
  );

  app.delete(`${PATH}/:id`, (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const id = c.req.param("id");
      await withTransaction(deps.db, async (tx) => {
        const { authority } = await authorize(tx, sessionId);
        await discardContentSuggestion(tx, id, translationKindsFor(authority, deps.context));
      });
      return c.json({ deleted: id });
    }),
  );

  return runner;
}
