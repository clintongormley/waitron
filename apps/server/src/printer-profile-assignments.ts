import "./errors.js";
import { listPrinters } from "@waitron/printing";
import { DEMO_PRINTER_KEY } from "./demo-printer.js";
import type { Transaction } from "@waitron/db";
import { authorizeManager } from "@waitron/identity";
import {
  isSharedDisplay,
  listDeviceProfiles,
  readProfilePrinterLists,
  setProfilePrinterLists,
} from "@waitron/layouts";
import { AppError } from "@waitron/shared";
import { optionalIds } from "./print-request-fields.js";

export async function requestedPrinterProfiles(
  tx: Transaction,
  sessionId: string,
  value: unknown,
): Promise<string[]> {
  const ids = optionalIds(value, "profileIds");
  if (ids.length > 0) {
    await authorizeManager(tx, { managementSessionId: sessionId, permission: "venue.configure" });
  }
  return ids;
}

export async function assignAddedPrinter(
  tx: Transaction,
  printerId: string,
  kind: "receipt" | "a4",
  profileIds: readonly string[],
): Promise<void> {
  if (profileIds.length === 0) return;
  const eligible = new Set(
    (await listDeviceProfiles(tx))
      .filter(({ formFactor }) => !isSharedDisplay(formFactor))
      .map(({ id }) => id),
  );
  if (profileIds.some((id) => !eligible.has(id))) {
    throw new AppError("management.request_invalid", { field: "profileIds" });
  }
  const printers = kind === "receipt" ? await listPrinters(tx) : [];
  const demo = printers.find((p) => p.localKey === DEMO_PRINTER_KEY);
  const real = printers.filter((p) => p.active && p.id !== demo?.id);
  const first = real.length === 1 && real[0]!.id === printerId ? real[0] : undefined;
  const keys =
    kind === "a4"
      ? (["invoicePrinterIds"] as const)
      : (["receiptPrinterIds", "paymentSlipPrinterIds"] as const);
  for (const id of profileIds) {
    const lists = await readProfilePrinterLists(tx, id);
    const missing = keys.filter((key) => !lists[key].includes(printerId));
    if (missing.length === 0 && !first) continue;
    for (const key of missing) lists[key].push(printerId);
    if (first) {
      const useFirst = (current: string | null) => current === null || current === demo?.id;
      if (useFirst(lists.receiptPrinterDefaultId)) lists.receiptPrinterDefaultId = printerId;
      if (useFirst(lists.paymentSlipPrinterDefaultId))
        lists.paymentSlipPrinterDefaultId = printerId;
      if (useFirst(lists.invoicePrinterDefaultId)) {
        if (!lists.invoicePrinterIds.includes(printerId)) lists.invoicePrinterIds.push(printerId);
        lists.invoicePrinterDefaultId = printerId;
      }
      if (first.hasCashDrawer && useFirst(lists.cashDrawerPrinterDefaultId)) {
        if (!lists.cashDrawerPrinterIds.includes(printerId))
          lists.cashDrawerPrinterIds.push(printerId);
        lists.cashDrawerPrinterDefaultId = printerId;
      }
    }
    await setProfilePrinterLists(tx, id, lists);
  }
}
