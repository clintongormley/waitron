import type { BuiltRelease } from "@waitron/shared";
import type { CloudConnection } from "./cloud-client.js";
import { createCloudErrorReports } from "./cloud-error-reports.js";
import { createCloudProblemReports } from "./cloud-problem-reports.js";
import { createProblemReportStore } from "./problem-report-store.js";
import { replyReporter } from "./unreadable-reply-reports.js";

type ProblemReportOptions = Parameters<typeof createCloudProblemReports>[0];

export function createBoxReports({
  release,
  isPrimary,
  diskFull,
  connection,
  ...options
}: Omit<ProblemReportOptions, "version" | "connection"> & {
  release: BuiltRelease;
  diskFull: { since: () => unknown };
  connection: CloudConnection | undefined;
}) {
  const { db, stateDir, venueDir, environment, now, log } = options;
  const errorReports = createCloudErrorReports({
    db,
    stateDir,
    venueDir,
    environment,
    connection,
  });
  const problemReportsWritable = () => isPrimary() && diskFull.since() === null;
  const problemReports = connection
    ? createCloudProblemReports({
        ...options,
        version: release.bundled ? release.version : null,
        isPrimary: problemReportsWritable,
        connection,
      })
    : undefined;
  const saved = createProblemReportStore(stateDir, problemReportsWritable, now);
  const reportUnreadableReply = replyReporter(stateDir, release, saved, errorReports, log);
  return { errorReports, problemReportsWritable, problemReports, saved, reportUnreadableReply };
}
