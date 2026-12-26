import "./errors.js";
import type { Context, Hono } from "hono";
import { recordActivity, withTransaction, type Database } from "@waitron/db";
import { authorizeManager, requireFreshManagementSignIn } from "@waitron/identity";
import { createErrorBoundary, requireManagementSession } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { liveOutgoing, streamFile } from "./admin-shutdown-download.js";
import type { BackupDownload, BackupDownloadView } from "./backup-download.js";
import { queueBackupDownloadedMail } from "./backup-download-mail.js";
import type { Logger } from "./logger.js";
import { requireNodeOperationHttps } from "./node-operation-https.js";

const BACKUP_DOWNLOAD_PATH = "/api/backup/download";

type Shown<V> = V extends { askedBy: string }
  ? Omit<V, "askedBy"> & { askedByYou: boolean } & (V extends { status: "ready" }
        ? { fileRequestedByYou: boolean }
        : unknown)
  : V;
/** What the Dashboard is told: whether the reader pressed, never who did. `fileRequestedByYou` says
 * the reader's request for the file reached the box, not that the file arrived. */
export type BackupDownloadAnswer = Shown<BackupDownloadView>;

export interface BackupDownloadApiDeps {
  db: Database;
  nodeId: string;
  download: Pick<BackupDownload, "view" | "start" | "cancel" | "remove" | "open">;
  isPrimary: () => boolean;
  now: () => Date;
  /** Called when what a reader is told about their own request changes. */
  changed: () => void;
}

const run = createErrorBoundary(
  {
    "management_session.required": 401,
    "management_session.expired": 401,
    "person.suspended": 403,
    "authorization.not_permitted": 403,
    "node.operation_page_required": 403,
    "backup.not_primary": 409,
    "backup.download_missing": 404,
  },
  "backup.failed",
);

const missing = () => new AppError("backup.download_missing", {});

export function mountBackupDownloadApi(app: Hono, deps: BackupDownloadApiDeps, log: Logger): void {
  const { db, download } = deps;

  async function authorize(
    c: Context,
    { fresh = false, touch = true }: { fresh?: boolean; touch?: boolean } = {},
  ): Promise<string> {
    c.header("Cache-Control", "no-store");
    requireNodeOperationHttps(c);
    const managementSessionId = requireManagementSession(c);
    const personId = await withTransaction(db, async (tx) => {
      const { authorizedBy } = await authorizeManager(tx, {
        managementSessionId,
        permission: "node.manage",
        touch,
      });
      if (fresh) await requireFreshManagementSignIn(tx, managementSessionId);
      return authorizedBy;
    });
    if (!deps.isPrimary()) throw new AppError("backup.not_primary", {});
    return personId;
  }

  // In memory, by file and person: a prepared file never outlives the process either. Holding the
  // write itself makes a second save started beside the first wait for the same record.
  const recorded = new Map<string, Promise<void>>();
  const keyOf = (fileId: string, personId: string) => `${fileId}:${personId}`;
  function shownTo(personId: string, view: BackupDownloadView): BackupDownloadAnswer {
    if (view.status === "idle") return view;
    const { askedBy, ...rest } = view;
    const askedByYou = askedBy === personId;
    if (rest.status !== "ready") return { ...rest, askedByYou };
    return { ...rest, askedByYou, fileRequestedByYou: recorded.has(keyOf(rest.id, personId)) };
  }
  function recordFirstSave(fileId: string, personId: string, bytes: number): Promise<void> {
    const key = keyOf(fileId, personId);
    const held = recorded.get(key);
    if (held !== undefined) return held;
    const write = withTransaction(db, async (tx) => {
      const { id: activityId } = await recordActivity(tx, {
        kind: "backup.downloaded",
        subjectId: deps.nodeId,
        personId,
        data: { bytes },
      });
      await queueBackupDownloadedMail(tx, { editorId: personId, activityId, now: deps.now() });
    }).catch((error: unknown) => {
      recorded.delete(key);
      deps.changed();
      throw error;
    });
    recorded.set(key, write);
    deps.changed();
    return write;
  }

  app.get(BACKUP_DOWNLOAD_PATH, (c) =>
    run(c, log, async () => {
      const personId = await authorize(c, { touch: false });
      return c.json(shownTo(personId, download.view()));
    }),
  );

  app.post(BACKUP_DOWNLOAD_PATH, (c) =>
    run(c, log, async () => {
      const personId = await authorize(c, { fresh: true });
      return c.json(shownTo(personId, download.start(personId)), 202);
    }),
  );

  app.post(`${BACKUP_DOWNLOAD_PATH}/:id/cancel`, (c) =>
    run(c, log, async () => {
      const personId = await authorize(c);
      if (!download.cancel(c.req.param("id"))) throw missing();
      return c.json(shownTo(personId, download.view()));
    }),
  );

  app.delete(`${BACKUP_DOWNLOAD_PATH}/:id`, (c) =>
    run(c, log, async () => {
      const personId = await authorize(c);
      if (!(await download.remove(c.req.param("id")))) throw missing();
      return c.json(shownTo(personId, download.view()));
    }),
  );

  app.get(`${BACKUP_DOWNLOAD_PATH}/:id/file`, (c) =>
    run(c, log, async () => {
      const personId = await authorize(c);
      if (c.req.raw.method === "HEAD") return c.body(null, 405, { Allow: "GET" });
      const id = c.req.param("id");
      const file = await download.open(id);
      if (file === null) throw missing();
      const { name, bytes, handle } = file;
      let response: Response | undefined;
      try {
        if (liveOutgoing(c) !== undefined) {
          const tag = `"${id}"`;
          const match = /^bytes=(\d+)-(\d*)$/i.exec(c.req.header("range") ?? "");
          const partial = match && (c.req.header("if-range") ?? tag) === tag;
          const start = partial ? Number(match[1]) : 0;
          const end = partial && match[2] ? Math.min(Number(match[2]), bytes - 1) : bytes - 1;
          if (partial && start > end)
            return c.body(null, 416, { "Content-Range": `bytes */${bytes}` });
          await recordFirstSave(id, personId, bytes);
          // The reader closes the handle however the save ends.
          response = streamFile(c, {
            name,
            bytes: end - start + 1,
            read: () => handle.createReadStream(partial ? { start, end } : undefined),
          });
          if (response) {
            response.headers.set("ETag", tag);
            response.headers.set("Accept-Ranges", "bytes");
            if (partial) {
              response.headers.set("Content-Range", `bytes ${start}-${end}/${bytes}`);
              response = new Response(response.body, { status: 206, headers: response.headers });
            }
          }
        }
      } finally {
        if (response === undefined) await handle.close();
      }
      return response ?? new Response(null, { status: 499 });
    }),
  );
}
