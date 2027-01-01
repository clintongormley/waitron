import type { Context, Hono } from "hono";
import type { Transaction } from "@waitron/db";
import type { PersonAuthority } from "@waitron/identity";
import { AppError } from "@waitron/shared";
import { createErrorBoundary, requireManagementSession } from "@waitron/server-kit";
import {
  listTranslationItems,
  listTranslationReferences,
  resolveTranslationCells,
  saveContentTranslations,
  type TranslationContext,
} from "@waitron/menu";
import type {
  TranslationCellEdit,
  TranslationCellRef,
  TranslationQuery,
  TranslationReferenceQuery,
  TranslationRef,
} from "@waitron/menu/src/content-translation-types.js";
import {
  permissionFor,
  requireTranslationPermission,
  translationKindsFor,
} from "./menu-api-deps.js";
import type { Logger } from "./logger.js";
import "@waitron/menu/src/errors.js";

export type GatedWork = <T>(
  c: Context,
  sessionId: string,
  fn: (tx: Transaction, personId: string, authority: PersonAuthority) => Promise<T>,
  permission?: string,
) => Promise<T>;

const run = createErrorBoundary(
  {
    "management_session.required": 401,
    "management_session.expired": 401,
    "person.suspended": 403,
    "authorization.not_permitted": 403,
    "content.translation_stale": 409,
    "content.translation_unavailable": 409,
  },
  "menu.failed",
);

function invalidQuery(): never {
  throw new AppError("content.translation_invalid", {});
}
function query(c: Context): TranslationQuery {
  const params = new URL(c.req.url).searchParams;
  const repeated = ["language", "target"];
  if (
    [...params.keys()].some(
      (key) =>
        ![...repeated, "missing", "missingLanguage", "kind", "search", "after"].includes(key) ||
        (!repeated.includes(key) && params.getAll(key).length > 1),
    )
  )
    invalidQuery();
  const languages = params.getAll("language");
  const targets = params.getAll("target");
  if (targets.length) {
    if ([...params.keys()].some((key) => !repeated.includes(key))) invalidQuery();
    return {
      languages,
      targets: targets.map((value) => {
        const colon = value.indexOf(":");
        if (colon === -1) invalidQuery();
        return {
          kind: value.slice(0, colon) as TranslationRef["kind"],
          id: value.slice(colon + 1),
        };
      }),
    };
  }
  const mode = params.get("missing") ?? "any";
  const missingLanguage = params.get("missingLanguage");
  if (
    (mode !== "any" && mode !== "all" && mode !== "language") ||
    (mode === "language" ? missingLanguage === null : missingLanguage !== null)
  )
    invalidQuery();
  return {
    languages,
    missing: mode === "language" ? { mode, language: missingLanguage! } : { mode },
    ...(params.has("kind") ? { kind: params.get("kind") as TranslationRef["kind"] } : {}),
    ...(params.has("search") ? { search: params.get("search")! } : {}),
    ...(params.has("after") ? { after: params.get("after")! } : {}),
  };
}
function cells(c: Context): TranslationCellRef[] {
  const params = new URL(c.req.url).searchParams;
  if ([...params.keys()].some((key) => key !== "cell")) invalidQuery();
  return params.getAll("cell").map((value) => {
    let tuple: unknown;
    try {
      tuple = JSON.parse(value);
    } catch {
      invalidQuery();
    }
    if (!Array.isArray(tuple) || tuple.length !== 4) invalidQuery();
    return {
      kind: tuple[0],
      id: tuple[1],
      language: tuple[2],
      field: tuple[3],
    } as TranslationCellRef;
  });
}
async function body(c: Context): Promise<{ edits: TranslationCellEdit[] }> {
  const reader = c.req.raw.body?.getReader();
  if (!reader) throw new AppError("content.translation_batch_invalid", {});
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      // Content-Length is caller-controlled; enforce the bound on every received chunk.
      if (bytes > 262144) {
        await reader.cancel();
        throw new AppError("content.translation_batch_invalid", {});
      }
      chunks.push(value);
    }
    return JSON.parse(Buffer.concat(chunks, bytes).toString("utf8")) as {
      edits: TranslationCellEdit[];
    };
  } catch {
    throw new AppError("content.translation_batch_invalid", {});
  } finally {
    reader.releaseLock();
  }
}

export function mountContentTranslationsApi(
  app: Hono,
  gated: GatedWork,
  log: Logger,
  context: TranslationContext,
): void {
  const path = "/management-api/content-translations";
  app.get(`${path}/references`, (c) =>
    run(c, log, async () => {
      const session = requireManagementSession(c);
      const params = new URL(c.req.url).searchParams;
      for (const key of params.keys()) {
        if (
          key !== "language" &&
          (!["show", "kind", "search"].includes(key) || params.getAll(key).length > 1)
        )
          invalidQuery();
      }
      const input: TranslationReferenceQuery = {
        languages: params.getAll("language"),
        show: params.get("show") as TranslationReferenceQuery["show"],
        ...(params.has("kind") ? { kind: params.get("kind") as TranslationRef["kind"] } : {}),
        ...(params.has("search") ? { search: params.get("search")! } : {}),
      };
      return c.json(
        await gated(c, session, (tx, _personId, authority) => {
          requireTranslationPermission(authority, context, [input.kind]);
          return listTranslationReferences(
            tx,
            input,
            context,
            translationKindsFor(authority, context),
          );
        }),
      );
    }),
  );
  function readTargets<T>(
    c: Context,
    session: string,
    targets: readonly { kind: unknown }[],
    read: (tx: Transaction, authority: PersonAuthority) => Promise<T>,
  ) {
    const [first, ...rest] = targets;
    return gated(
      c,
      session,
      (tx, _personId, authority) => {
        requireTranslationPermission(
          authority,
          context,
          rest.map(({ kind }) => kind),
        );
        return read(tx, authority);
      },
      permissionFor(context, first?.kind),
    );
  }
  app.get(`${path}/cells`, (c) =>
    run(c, log, async () => {
      const session = requireManagementSession(c);
      const input = cells(c);
      return c.json(
        await readTargets(c, session, input, (tx) => resolveTranslationCells(tx, input, context)),
      );
    }),
  );
  app.get(path, (c) =>
    run(c, log, async () => {
      const session = requireManagementSession(c);
      const input = query(c);
      const targets = "targets" in input ? input.targets : [];
      return c.json(
        await readTargets(c, session, targets, async (tx, authority) => {
          if (!("targets" in input)) requireTranslationPermission(authority, context, [input.kind]);
          const kinds = translationKindsFor(authority, context);
          return { ...(await listTranslationItems(tx, input, context, kinds)), kinds };
        }),
      );
    }),
  );
  app.put(path, (c) =>
    run(c, log, async () => {
      const session = requireManagementSession(c);
      const input = await body(c);
      return c.json(
        await gated(c, session, (tx, _personId, authority) => {
          if (Array.isArray(input?.edits))
            requireTranslationPermission(
              authority,
              context,
              input.edits.map((edit) => edit?.kind),
            );
          return saveContentTranslations(tx, input, context);
        }),
      );
    }),
  );
}
