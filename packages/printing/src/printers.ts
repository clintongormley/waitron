// Keeps errors.ts's codes reachable from the throwing file (scripts/errors-reachable.test.ts).
import "./errors.js";
import { and, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { AppError } from "@waitron/shared";
import {
  UNIQUE_VIOLATION,
  checkFailed,
  isRefusal,
  isReceiptPrinter,
  printers,
  receiptRollColumns,
} from "@waitron/db";
import type { Transaction } from "@waitron/db";
import type { PrintTransport } from "@waitron/print-agent";
import type { PaperWidth, Resolution } from "./layout.js";

/**
 * Maps a refused printer write to a domain code, or rethrows. The CHECK branch names its constraint
 * because `printers` has other CHECKs (e.g. `printers_paper_width_ck`) that are not a missing
 * transport field. The unique branch needs no name: receipt writes here supply no `id` and
 * cannot reach the A4 endpoint index.
 */
function translatePrinterWriteError(error: unknown, localKey: string | undefined): never {
  if (localKey !== undefined && isRefusal(error, UNIQUE_VIOLATION)) {
    throw new AppError("printer.already_registered", { localKey });
  }
  if (checkFailed(error, "printers_transport_fields_ck")) {
    throw new AppError("printer.invalid_config", { reason: "transport_fields" });
  }
  if (checkFailed(error, "printers_portable_drawer_ck")) {
    throw new AppError("printer.portable_with_drawer", {});
  }
  throw error;
}

/** How a printer is reached — the `print_transport` column; the union lives in `@waitron/print-agent`. */
export type { PrintTransport } from "@waitron/print-agent";

export interface CreatePrinterInput {
  name: string;
  transport: PrintTransport;
  host?: string;
  port?: number;
  localKey?: string;
  pollId?: string;
  paperWidth?: PaperWidth;
  resolution?: Resolution;
  hasCashDrawer?: boolean;
  portable?: boolean;
  pickupRoles?: ("receipt" | "payment_slip")[];
}

/**
 * Mirrors the `printers_transport_fields_ck` CHECK, which stays the backstop; checking first lets the
 * refusal name the missing field.
 */
const REQUIRED_FIELDS: Record<PrintTransport, readonly (keyof CreatePrinterInput)[]> = {
  usb: ["localKey"],
  bluetooth: ["localKey"],
  network_tcp: ["host"],
  cloud_poll: ["pollId"],
};

export async function createPrinter(
  tx: Transaction,
  input: CreatePrinterInput,
): Promise<{ id: string; outcome: "created" | "restored" | "enabled" }> {
  if (input.portable && input.hasCashDrawer) {
    throw new AppError("printer.portable_with_drawer", {});
  }
  const missing = REQUIRED_FIELDS[input.transport].find((field) => input[field] === undefined);
  if (missing !== undefined) {
    throw new AppError("printer.invalid_config", {
      reason: `${input.transport}_missing_${missing}`,
    });
  }

  const endpoint =
    input.transport === "network_tcp"
      ? and(
          eq(printers.host, input.host!),
          sql`coalesce(${printers.port}, 9100) = ${input.port ?? 9100}`,
        )
      : input.transport === "cloud_poll"
        ? eq(printers.pollId, input.pollId!)
        : eq(printers.localKey, input.localKey!);
  const [retained] = await tx
    .select()
    .from(printers)
    .where(and(isReceiptPrinter(), eq(printers.transport, input.transport), endpoint))
    .orderBy(
      desc(sql`${printers.deletedAt} is null`),
      desc(printers.deletedAt),
      desc(printers.active),
    )
    .limit(1);
  if (retained !== undefined && (!retained.active || retained.deletedAt !== null)) {
    await tx
      .update(printers)
      .set({ active: true, deletedAt: null })
      .where(and(isReceiptPrinter(), eq(printers.id, retained.id)));
    return { id: retained.id, outcome: retained.deletedAt === null ? "enabled" : "restored" };
  }

  try {
    const [row] = await tx
      .insert(printers)
      .values({
        kind: "receipt",
        name: input.name,
        transport: input.transport,
        // drizzle omits an undefined field, so it takes its column default.
        host: input.host,
        port: input.port,
        localKey: input.localKey,
        pollId: input.pollId,
        paperWidth: input.paperWidth,
        resolution: input.resolution,
        hasCashDrawer: input.hasCashDrawer,
        portable: input.portable,
        ...pickupFlags(input.pickupRoles),
      })
      .returning({ id: printers.id });
    return { id: row!.id, outcome: "created" };
  } catch (error) {
    return translatePrinterWriteError(error, input.localKey);
  }
}

/** An absent field is left unchanged; an explicit `null` clears a connection field. */
export interface UpdatePrinterInput {
  name?: string;
  transport?: PrintTransport;
  host?: string | null;
  port?: number | null;
  localKey?: string | null;
  pollId?: string | null;
  paperWidth?: PaperWidth;
  resolution?: Resolution;
  hasCashDrawer?: boolean;
  active?: boolean;
  pickupRoles?: ("receipt" | "payment_slip")[];
}

export interface PrinterRow {
  id: string;
  name: string;
  transport: PrintTransport;
  host: string | null;
  port: number | null;
  localKey: string | null;
  pollId: string | null;
  paperWidth: PaperWidth;
  resolution: Resolution;
  hasCashDrawer: boolean;
  portable: boolean;
  pickupRoles: ("receipt" | "payment_slip")[];
  active: boolean;
}

function pickupFlags(roles: CreatePrinterInput["pickupRoles"]) {
  return {
    picksUpReceipts: roles?.includes("receipt"),
    picksUpPaymentSlips: roles?.includes("payment_slip"),
  };
}

export function printerPickupRoles(receipts: boolean, slips: boolean): PrinterRow["pickupRoles"] {
  const roles: PrinterRow["pickupRoles"] = [];
  if (receipts) roles.push("receipt");
  if (slips) roles.push("payment_slip");
  return roles;
}

export async function updatePrinter(
  tx: Transaction,
  id: string,
  patch: UpdatePrinterInput,
): Promise<void> {
  const liveId = and(isReceiptPrinter(), eq(printers.id, id), isNull(printers.deletedAt));
  const { pickupRoles, ...fields } = patch;
  // Undefined keys are dropped here so a `{ name: undefined }` patch still takes the empty-patch path.
  const set: Record<string, unknown> = Object.fromEntries(
    Object.entries({ ...fields, ...pickupFlags(pickupRoles) }).filter(([, v]) => v !== undefined),
  );

  // drizzle's `.set({})` throws ("No values to set"), so an empty patch is an existence check.
  if (Object.keys(set).length === 0) {
    const [exists] = await tx.select({ id: printers.id }).from(printers).where(liveId);
    if (exists === undefined) throw new AppError("printer.not_found", { id });
    return;
  }

  let updated: { id: string }[];
  try {
    updated = await tx.update(printers).set(set).where(liveId).returning({ id: printers.id });
  } catch (error) {
    return translatePrinterWriteError(error, patch.localKey ?? undefined);
  }
  if (updated.length === 0) throw new AppError("printer.not_found", { id });
}

/** System-switched-off printers stay visible; deleted registrations do not. */
export async function listPrinters(tx: Transaction): Promise<PrinterRow[]> {
  const rows = await tx
    .select({
      id: printers.id,
      name: printers.name,
      transport: printers.transport,
      host: printers.host,
      port: printers.port,
      localKey: printers.localKey,
      pollId: printers.pollId,
      ...receiptRollColumns,
      hasCashDrawer: printers.hasCashDrawer,
      portable: printers.portable,
      picksUpReceipts: printers.picksUpReceipts,
      picksUpPaymentSlips: printers.picksUpPaymentSlips,
      active: printers.active,
    })
    .from(printers)
    .where(and(isReceiptPrinter(), isNull(printers.deletedAt)))
    .orderBy(printers.name);
  return rows.map(({ picksUpReceipts, picksUpPaymentSlips, ...row }) => ({
    ...row,
    // The kind filter and printers_kind_fields_ck guarantee these receipt fields.
    transport: row.transport as PrintTransport,
    pickupRoles: printerPickupRoles(picksUpReceipts, picksUpPaymentSlips),
  }));
}

/**
 * Refuses `printer.not_found` for the first of `ids` naming a deleted printer, whether or not the
 * caller already stores it. An unknown or switched-off printer passes this check.
 */
export async function refuseDeletedPrinters(
  tx: Transaction,
  ids: readonly (string | null | undefined)[],
): Promise<void> {
  const named = [...new Set(ids.filter((id): id is string => typeof id === "string"))];
  if (named.length === 0) return;
  const deleted = await tx
    .select({ id: printers.id })
    .from(printers)
    .where(and(isReceiptPrinter(), inArray(printers.id, named), isNotNull(printers.deletedAt)));
  const first = named.find((id) => deleted.some((row) => row.id === id));
  if (first !== undefined) throw new AppError("printer.not_found", { id: first });
}
