import { createErrorBoundary, type Logger } from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import type { Hono } from "hono";
import { cloudNoticeLabel } from "./cloud-email.js";
import type { SetupDeps } from "./setup-api-deps.js";
import { FIRST_SETUP_STATUS } from "./setup-api-errors.js";
import { assertOwnerTransport } from "./setup-recovery-preparation-api.js";
import { invalidRequest } from "./setup-request-fields.js";
import "./errors.js";

export const SETUP_UPLOAD_PATH = "/setup-api/recovery/upload";
const NAME_MAX = 255;

const runUpload = createErrorBoundary(
  {
    ...FIRST_SETUP_STATUS,
    "setup.connection_insecure": 403,
    "setup.not_ready": 503,
    "setup.request_invalid": 400,
    "restore.upload_in_progress": 409,
    "restore.upload_too_large": 413,
    "restore.upload_not_backup": 422,
    "restore.upload_no_space": 507,
  },
  "setup.upload_failed",
);

/** `POST` takes one backup file as its raw body, named by `?name=`. With `?size=` it takes nothing:
 * it answers 204, or the refusal a file of that size would meet now. `GET` answers the file the box
 * holds, or null. None marks setup busy, so a long upload holds no other step back. */
export function mountSetupUploadRoutes(app: Hono, deps: SetupDeps, log: Logger): void {
  const store = () => {
    if (deps.uploadedBackup === undefined) throw new AppError("setup.not_ready", {});
    return deps.uploadedBackup;
  };
  app.get(SETUP_UPLOAD_PATH, (c) =>
    runUpload(c, log, async () => {
      c.header("Cache-Control", "no-store");
      assertOwnerTransport(c);
      return c.json(store().current(), 200);
    }),
  );
  app.post(SETUP_UPLOAD_PATH, (c) =>
    runUpload(c, log, async () => {
      c.header("Cache-Control", "no-store");
      assertOwnerTransport(c);
      const uploads = store();
      const size = c.req.query("size");
      if (size !== undefined) {
        if (!/^[1-9]\d*$/.test(size)) invalidRequest("size");
        await uploads.assertTakes(Number(size));
        return c.body(null, 204);
      }
      if (c.req.header("Content-Type") !== "application/octet-stream") invalidRequest("body");
      const { signal } = c.req.raw;
      try {
        const name = cloudNoticeLabel(c.req.query("name") ?? "", "?", NAME_MAX);
        const admit = async () => deps.firstSetup?.assertOtherAllowed();
        return c.json(await uploads.receive(c.req.raw, name, admit), 200);
      } catch (error) {
        // The person cancelled or the connection dropped: nobody is left to read an answer.
        if (signal.aborted) invalidRequest("artifact");
        throw error;
      }
    }),
  );
}
