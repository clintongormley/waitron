import { codeOf } from "@waitron/server-kit";
import type { CloudConnection } from "./cloud-client.js";
import type { JobDefinition } from "./job-runner.js";

export function cloudConnectionJob(options: {
  connection: CloudConnection;
  isPrimary: () => boolean;
  live?: boolean;
  liveVenue?: () => Promise<{ taxId: string; letters: string }>;
  plannedHandover?: ((signal: AbortSignal) => Promise<void>) | undefined;
  onError?: (error: unknown) => void;
  onEmergencyError?: (error: unknown, level: "info" | "warn") => void;
  managementOrigin?: string;
  onStaffCertificate?: (signal: AbortSignal) => unknown;
}): JobDefinition {
  let reported: string | undefined;
  return {
    name: "cloud.connection",
    applies: () => true,
    minSleepMs: 60_000,
    maxSleepMs: 60_000,
    backoff: { firstMs: 60_000, maxMs: 60_000 },
    async pass({ signal }) {
      try {
        if (options.isPrimary()) {
          await options.plannedHandover?.(signal);
          if (signal.aborted || !options.isPrimary()) return { nextDueAt: null };
          const status = await options.connection
            .refresh(signal, (error) => options.onError?.(error), undefined, options.isPrimary)
            .catch((error: unknown) => {
              const code = codeOf(error);
              if (
                signal.aborted ||
                (code !== "cloud.tunnel_plan_required" && code !== "cloud.tunnel_refused")
              )
                throw error;
              options.onError?.(error);
              return options.connection.status();
            });
          if (
            options.managementOrigin &&
            status.installation?.state === "active" &&
            !signal.aborted &&
            options.isPrimary()
          ) {
            try {
              await options.connection.emergency(options.managementOrigin, signal);
            } catch (error) {
              if (!signal.aborted)
                options.onEmergencyError?.(
                  error,
                  codeOf(error) === "cloud.unavailable" ? "info" : "warn",
                );
            }
          }
          const id = status.registration?.installationId;
          if (!id) reported = undefined;
          if (
            options.live &&
            options.liveVenue &&
            id &&
            reported !== id &&
            status.installation?.state === "active" &&
            !signal.aborted &&
            options.isPrimary()
          ) {
            // The venue read can refuse while a new start of the business day is pending.
            const venue = await options.liveVenue().catch((error: unknown) => {
              if (!signal.aborted && codeOf(error) !== "go_live.refused") options.onError?.(error);
              return undefined;
            });
            if (
              venue &&
              !signal.aborted &&
              options.isPrimary() &&
              (await options.connection.sameTaxId(venue.taxId, venue.letters, signal))
            )
              reported = id;
          }
          if (
            options.onStaffCertificate &&
            status.installation?.state === "active" &&
            !signal.aborted &&
            options.isPrimary()
          ) {
            const ready = await options.connection.staffCertificate(signal);
            if (ready && !signal.aborted && options.isPrimary())
              await options.onStaffCertificate?.(signal);
          }
        } else await options.connection.syncTunnel();
      } catch (error) {
        if (!signal.aborted) {
          options.onError?.(error);
          throw error;
        }
      }
      return { nextDueAt: null };
    },
  };
}
