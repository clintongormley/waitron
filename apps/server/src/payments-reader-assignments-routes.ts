import "./errors.js";
import "@waitron/layouts";
import "@waitron/venue-service";
import { type Transaction, deviceProfiles } from "@waitron/db";
import {
  payments,
  IN_PROGRESS_PAYMENT_STATES,
  readProfileReaderList,
} from "@waitron/payments";
import {
  type Logger,
  requireManagementSession,
  requireUuidParam,
  readJsonBody,
  requireBodyUuid,
} from "@waitron/server-kit";
import { AppError } from "@waitron/shared";
import { and, eq, isNotNull, inArray } from "drizzle-orm";
import type { Hono } from "hono";
import { readReaderHolders } from "./device-equipment.js";
import { run, runBodyReaders } from "./payments-api-errors.js";

async function requireDeviceProfile(tx: Transaction, profileId: string): Promise<void> {
  const [profile] = await tx
    .select({ id: deviceProfiles.id })
    .from(deviceProfiles)
    .where(eq(deviceProfiles.id, profileId));
  if (profile === undefined) throw new AppError("device_profile.not_found", {});
}

export function mountPaymentsReaderAssignmentRoutes(
  app: Hono,
  log: Logger,
  gated: <T>(
    sessionId: string,
    fn: (tx: Transaction, personId: string) => Promise<T>,
  ) => Promise<T>,
): void {
  // Who holds each reader and which devices have a payment in progress on it: the readers that are
  // held or busy, and no others.
  app.get("/management-api/payments/reader-holders", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const { holders, busy } = await gated(sessionId, async (tx) => ({
        holders: await readReaderHolders(tx),
        busy: await tx
          .selectDistinct({ readerId: payments.readerId, deviceId: payments.deviceId })
          .from(payments)
          .where(
            and(
              isNotNull(payments.readerId),
              isNotNull(payments.deviceId),
              inArray(payments.state, IN_PROGRESS_PAYMENT_STATES),
            ),
          ),
      }));
      const readerIds = new Set([...holders.keys(), ...busy.map((row) => row.readerId!)]);
      return c.json(
        [...readerIds].map((readerId) => ({
          readerId,
          holder: holders.get(readerId) ?? null,
          paymentInProgressDeviceIds: busy
            .filter((row) => row.readerId === readerId)
            .map((row) => row.deviceId!),
        })),
      );
    }),
  );

  app.get("/management-api/payments/device-profiles/:id/readers", (c) =>
    run(c, log, async () => {
      const sessionId = requireManagementSession(c);
      const profileId = requireUuidParam(c.req.param("id"), "DeviceProfileId");
      const list = await gated(sessionId, async (tx) => {
        await requireDeviceProfile(tx, profileId);
        return readProfileReaderList(tx, profileId);
      });
      return c.json(list);
    }),
  );
}
