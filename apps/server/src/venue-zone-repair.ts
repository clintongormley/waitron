import { createHash } from "node:crypto";
import { incidents, BUSINESS_DAY_SETTINGS, saveSettings, type Transaction } from "@waitron/db";
import { findAdministrativeArea } from "@waitron/country";
import { getCountryPack, requireCountryTimeZone } from "@waitron/country-packs";
import type { IssueScope } from "@waitron/fiscal";
import { authorizeManager } from "@waitron/identity";
import type { AlertEventClaim } from "@waitron/module";
import {
  AppError,
  businessDayAt,
  cutoverForBusinessDay,
  hasCode,
  isAppError,
  timeZoneOffsetMinutes,
} from "@waitron/shared";
import {
  readZoneContext,
  validateRetainedZoneClock,
  type ZoneContext,
} from "./venue-zone-context.js";
import type { TradingAdmissionView } from "./trading-admission.js";
import "./errors.js";

export const ZONE_REPAIR_ALERT_CLAIM: AlertEventClaim = {
  prefix: "venue.time_zone_repaired",
  area: "venue",
  permission: "venue.configure",
};

export function zoneRepairRequest(input: unknown): {
  timeZone: string;
  expectedClockRevision: number;
  confirmed: true;
} {
  const invalid = () => new AppError("management.request_invalid", { field: "body" });
  if (input === null || typeof input !== "object" || Array.isArray(input)) throw invalid();
  const body = input as Record<string, unknown>;
  if (
    Object.keys(body).some(
      (key) => !["timeZone", "expectedClockRevision", "confirmed"].includes(key),
    ) ||
    typeof body.timeZone !== "string" ||
    body.confirmed !== true ||
    typeof body.expectedClockRevision !== "number" ||
    !Number.isSafeInteger(body.expectedClockRevision) ||
    body.expectedClockRevision < 0
  )
    throw invalid();
  return {
    timeZone: body.timeZone,
    expectedClockRevision: body.expectedClockRevision,
    confirmed: true,
  };
}

function zoneToConfirm({ country, province }: ZoneContext): string | null {
  const pack = getCountryPack(country);
  const area = pack === undefined ? undefined : findAdministrativeArea(pack, province ?? "");
  return area?.timeZone ?? pack?.defaultTimeZone ?? null;
}

/** Undefined when the saved day starts or this Node's zone data cannot give a local time. */
async function readLocalTimePreview(
  tx: Transaction,
  scope: IssueScope,
  timeZone: string,
  at: Date,
) {
  try {
    const clock = await validateRetainedZoneClock(tx, scope, timeZone, at);
    const offsetMinutes = timeZoneOffsetMinutes(timeZone, at);
    const civil = new Date(at.getTime() + offsetMinutes * 60_000).toISOString();
    const businessDay = businessDayAt(clock, at);
    return {
      at: at.toISOString(),
      timeZone,
      civilDate: civil.slice(0, 10),
      timeOfDay: civil.slice(11, 19),
      offsetMinutes,
      businessDay,
      dayCutover: cutoverForBusinessDay(clock, businessDay),
    };
  } catch (error) {
    if (
      isAppError(error) &&
      (hasCode(error, "business_day.clock_invalid") ||
        hasCode(error, "venue.time_zone_conversion_failed") ||
        hasCode(error, "venue.time_zone_invalid"))
    )
      return undefined;
    throw error;
  }
}

export async function confirmVenueZone(
  tx: Transaction,
  scope: IssueScope,
  session: string,
  input: unknown,
  at: Date,
): Promise<{ repaired: true; clockRevision: number; admission: "restart_required" }> {
  const { authorizedBy } = await authorizeManager(tx, {
    managementSessionId: session,
    permission: "venue.configure",
  });
  const request = zoneRepairRequest(input);
  const context = await readZoneContext(tx, scope);
  if (context.savedZone.kind === "valid")
    throw new AppError("venue.time_zone_repair_not_needed", {});
  if (request.expectedClockRevision !== context.clockRevision)
    throw new AppError("venue.business_day_changed", {});
  const timeZone = requireCountryTimeZone(context.country, request.timeZone);
  if (timeZone !== requireCountryTimeZone(context.country, zoneToConfirm(context)))
    throw new AppError("venue.time_zone_invalid", { reason: "country" });
  await validateRetainedZoneClock(tx, scope, timeZone, at);
  const { revision: clockRevision } = await saveSettings(tx, BUSINESS_DAY_SETTINGS, {
    doc: { timeZone },
    expectedRevision: context.clockRevision,
    personId: authorizedBy,
  });
  await tx.insert(incidents).values({
    source: "dashboard",
    code: "venue.time_zone_repaired",
    severity: "warning",
    detectedAt: at.toISOString(),
    acknowledgedAt: at.toISOString(),
    acknowledgedBy: authorizedBy,
    params: {
      nodeId: context.nodeId,
      timeZone,
      previousRevision: context.clockRevision,
      clockRevision,
      oldCategory: context.savedZone.kind,
      oldFingerprint: createHash("sha256").update(context.clock.timeZone).digest("hex"),
    },
  });
  return { repaired: true, clockRevision, admission: "restart_required" };
}

export async function readVenueZoneRepair(
  tx: Transaction,
  scope: IssueScope,
  session: string,
  admission: TradingAdmissionView,
  at: Date,
) {
  await authorizeManager(tx, { managementSessionId: session, permission: "venue.configure" });
  const context = await readZoneContext(tx, scope);
  const { nodeId, legalName, country, province, savedZone, clockRevision } = context;
  const suggestion = zoneToConfirm(context);
  const eligible = savedZone.kind !== "valid";
  const preview =
    eligible && suggestion !== null
      ? await readLocalTimePreview(tx, scope, suggestion, at)
      : undefined;
  return {
    nodeId,
    legalName,
    country,
    province,
    category: savedZone.kind,
    eligible,
    clockRevision,
    ...(savedZone.kind === "valid" ? { timeZone: savedZone.timeZone } : {}),
    suggestion,
    admission,
    clock: { dayCutover: context.clock.dayCutover, cutoverChanges: context.clock.cutoverChanges },
    ...(preview === undefined ? {} : { preview }),
  };
}
export type ZoneRepairView = Awaited<ReturnType<typeof readVenueZoneRepair>>;
