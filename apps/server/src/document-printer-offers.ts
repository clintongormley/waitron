import "./errors.js";
import { and, eq, isNull } from "drizzle-orm";
import { devices, invoiceSeries, printers, sales } from "@waitron/db";
import { persons, tillSessions, resolveManagementSession, holds } from "@waitron/identity";
import { readPrinterEquipment } from "@waitron/layouts";
import { formatInvoiceNumber } from "@waitron/core";
import { currentBusinessDay, resolveVenueClock } from "@waitron/reporting";
import { AppError } from "@waitron/shared";
import { assertDeviceStillProven, assertProfileAction } from "./device-session.js";
import { assertSubjectZones } from "./zone-access.js";
import { resolveTransactionScope } from "./find-bill-transactions.js";
import { readVisibleOrder } from "./orders-detail.js";
import { readInvoiceDeliveries } from "./invoice-delivery-status.js";
import { expireInvoiceDeliveryClaims } from "./invoice-delivery.js";
import { canEmailInvoice } from "./invoice-email-contact.js";
import { readOfferedReceiptLanguages } from "./venue-locale.js";
import { resolveInvoicePrinter } from "./receipt-print.js";
import type { Transaction } from "@waitron/db";
import type { FiscalBackend } from "@waitron/fiscal";
import type {
  DeliveryContext,
  DocumentChoice,
  DocumentOffers,
  Origin,
  RoutingOrigin,
} from "@waitron/shared";
import type { TradingContext } from "./trading-context.js";
import type { DeviceProof } from "./device-session.js";
import { deliversAsFullInvoice } from "./invoice-selection.js";
export type RoutingOriginSource = { current(): RoutingOrigin };
export type RoutingDeps = {
  backend: FiscalBackend;
  cfg: TradingContext;
  emailAvailable: boolean;
  originSource: RoutingOriginSource;
};
export type DeliveryAuthority =
  | { surface: "till"; sessionId: string; deviceProof: DeviceProof }
  | { surface: "dashboard"; managementSessionId: string; deviceProof: DeviceProof | null };
export type AuthorizedSale = {
  saleId: string;
  workingOrderId: string | null;
  personId: string;
  context: DeliveryContext;
};

export async function authorizeDocumentDelivery(
  tx: Transaction,
  deps: RoutingDeps,
  authority: DeliveryAuthority,
  saleId: string,
): Promise<AuthorizedSale> {
  let personId: string;
  let seesHistory = true;
  if (authority.surface === "till") {
    const [session] = await tx
      .select({ personId: persons.id, deviceId: tillSessions.deviceId })
      .from(tillSessions)
      .innerJoin(persons, eq(persons.id, tillSessions.personId))
      .where(
        and(
          eq(tillSessions.id, authority.sessionId),
          isNull(tillSessions.endedAt),
          eq(persons.status, "active"),
        ),
      );
    if (session === undefined || session.deviceId !== authority.deviceProof.device.deviceId)
      throw new AppError("session.not_open", { sessionId: authority.sessionId });
    personId = session.personId;
  } else {
    const session = await resolveManagementSession(tx, authority.managementSessionId, {
      touch: false,
    });
    personId = session.personId;
    seesHistory = holds(session.authority, "report.view");
  }
  const [sale] = await tx
    .select({ id: sales.id, workingOrderId: sales.workingOrderId })
    .from(sales)
    .where(eq(sales.id, saleId));
  if (sale === undefined) throw new AppError("sale.not_found", { saleId });
  if (!seesHistory) {
    const clock = await resolveVenueClock(tx, deps.cfg.nodeId);
    const today = currentBusinessDay(clock);
    await readVisibleOrder(tx, sale.workingOrderId ?? sale.id, {
      today: { from: today, to: today, ...clock },
    });
  }
  let context: DeliveryContext;
  if (authority.deviceProof === null) {
    context = { surface: "dashboard", deviceId: null, profileId: null };
  } else {
    const device = await assertDeviceStillProven(tx, authority.deviceProof);
    assertProfileAction(device, "print-receipt");
    const scope = await resolveTransactionScope(tx, saleId);
    await assertSubjectZones(
      tx,
      device.deviceProfileId,
      scope.workingOrderIds.map((orderId) => ({ orderId })),
    );
    context = {
      surface: authority.surface,
      deviceId: device.deviceId,
      profileId: device.deviceProfileId,
    };
  }
  return { saleId: sale.id, workingOrderId: sale.workingOrderId, personId, context };
}

export async function readDocumentOffers(
  tx: Transaction,
  deps: RoutingDeps,
  authority: DeliveryAuthority,
  saleId: string,
  document: DocumentChoice,
): Promise<DocumentOffers> {
  const authorized = await authorizeDocumentDelivery(tx, deps, authority, saleId);
  const [sale] = await tx
    .select({
      id: sales.id,
      counterpartyTaxId: sales.counterpartyTaxId,
      correctsSaleId: sales.correctsSaleId,
      replacesOriginal: sales.replacesOriginal,
      locale: sales.locale,
      code: invoiceSeries.code,
      number: sales.invoiceNumber,
    })
    .from(sales)
    .innerJoin(invoiceSeries, eq(invoiceSeries.id, sales.seriesId))
    .where(eq(sales.id, authorized.saleId));
  if (sale === undefined) throw new AppError("sale.not_found", { saleId });
  const full = deliversAsFullInvoice(sale);
  if (!full && document !== "receipt")
    throw new AppError("management.request_invalid", { field: "document" });
  const offers = await readOfferedPrinters(
    tx,
    authorized.context.deviceId === null
      ? null
      : { deviceId: authorized.context.deviceId, profileId: authorized.context.profileId! },
    document,
  );
  const offered = offers.printers;
  let chosenPrinterId: string | null = null;
  let defaultPrinterId: string | null = null;
  let invoiceRevision: number | null = null;
  const deviceId = authorized.context.deviceId;
  if (deviceId !== null) {
    const state = offers.role!;
    const role = document === "invoice" ? "invoice" : "receipt";
    const eligible = (id: string | null) =>
      offered.some((printer) => printer.id === id) ? id : null;
    chosenPrinterId = role === "receipt" ? state.chosenId : eligible(state.chosenId);
    defaultPrinterId =
      role === "receipt" && state.chosenId !== null ? null : eligible(state.defaultId);
    const [revision] = await tx
      .select({ value: devices.invoiceRevision })
      .from(devices)
      .where(eq(devices.id, deviceId));
    invoiceRevision = revision?.value ?? 0;
  }
  let emailAllowed = deps.emailAvailable;
  if (authority.surface === "dashboard") {
    const session = await resolveManagementSession(tx, authority.managementSessionId, {
      touch: false,
    });
    emailAllowed = emailAllowed && holds(session.authority, "report.export");
  }
  if (full) await expireInvoiceDeliveryClaims(tx);
  const state = full
    ? await readInvoiceDeliveries(tx, saleId, {
        emailAvailable: await canEmailInvoice(tx, { kind: "sale", saleId }, emailAllowed),
        printers: async () => offered,
      })
    : null;
  const origin = deps.originSource.current();
  const languages = full
    ? [sale.locale]
    : [...new Set([sale.locale, ...(await readOfferedReceiptLanguages(tx))])];
  return {
    origin,
    applianceId: origin.applianceId,
    saleId: sale.id,
    invoiceType: full ? "F1" : "F2",
    invoiceNumber: formatInvoiceNumber(sale.code, sale.number),
    documents: full ? ["receipt", "invoice"] : ["receipt"],
    languages,
    language: sale.locale,
    context: authorized.context,
    designation: state?.originalCompleted === false ? "original" : "duplicate",
    printers: offered,
    chosenPrinterId,
    defaultPrinterId,
    invoiceRevision,
    actions: {
      print: full ? state!.actions.print !== null : offered.length > 0,
      email: state?.actions.email != null,
      replacesAttemptId: state?.actions.receiptInstead?.deliveryId ?? null,
      retryAttemptId: state?.actions.retryOriginal != null ? state.current!.id : null,
    },
  };
}

/** The active printers a document may be printed on, by name: on a device, those its profile
 * lists for the document's role (a portable receipt printer only while this device holds it), with
 * the device's state for that role; with no device, every active printer. */
export async function readOfferedPrinters(
  tx: Transaction,
  device: { deviceId: string; profileId: string } | null,
  document: DocumentChoice,
): Promise<{
  printers: DocumentOffers["printers"];
  role: { chosenId: string | null; defaultId: string | null } | null;
}> {
  // Both kinds can deliver a document. The device's profile narrows the list below.
  let offered: DocumentOffers["printers"] = await tx
    .select({ id: printers.id, name: printers.name, kind: printers.kind })
    .from(printers)
    .where(eq(printers.active, true));
  let role: { chosenId: string | null; defaultId: string | null } | null = null;
  if (device !== null) {
    const { deviceId } = device;
    const equipment = await readPrinterEquipment(tx, [deviceId], { lists: true });
    const roleName = document === "invoice" ? "invoice" : "receipt";
    role = equipment.roles.get(deviceId)!.find((candidate) => candidate.role === roleName)!;
    const allowed = new Set(
      equipment.listed
        .filter(
          (printer) =>
            printer.profileId === device.profileId && printer.role === roleName && printer.active,
        )
        .map((printer) => printer.id),
    );
    offered = offered.filter((printer) => {
      if (!allowed.has(printer.id)) return false;
      const info = equipment.printers.get(printer.id)!;
      return roleName === "invoice" || !info.portable || info.holderDeviceId === deviceId;
    });
  }
  offered.sort(byName);
  return { printers: offered, role };
}

function byName(a: { id: string; name: string }, b: { id: string; name: string }): number {
  return a.name < b.name ? -1 : a.name > b.name ? 1 : a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** The device's profile, for {@link readOfferedPrinters}; undefined for an unknown device. */
export async function readDeviceProfileId(
  tx: Transaction,
  deviceId: string,
): Promise<string | undefined> {
  const [device] = await tx
    .select({ profileId: devices.deviceProfileId })
    .from(devices)
    .where(eq(devices.id, deviceId));
  return device?.profileId;
}

export type InvoicePrinterChoice = DocumentOffers["printers"][number] & {
  own: "invoice" | "receipt" | null;
};

/** The A4 printers a full invoice staged on `origin`'s device may go to, by name: those its profile
 * lists for invoices, and its own invoice printer even when the profile does not list it. */
export async function readInvoicePrinterChoices(
  tx: Transaction,
  origin: Origin,
): Promise<InvoicePrinterChoice[]> {
  if (origin.source !== "device") return [];
  const profileId = await readDeviceProfileId(tx, origin.deviceId);
  if (profileId === undefined) return [];
  const listed = await readOfferedPrinters(tx, { deviceId: origin.deviceId, profileId }, "invoice");
  const own = await resolveInvoicePrinter(tx, origin);
  const choices = listed.printers.filter((printer) => printer.kind === "a4");
  if (own?.kind === "a4" && !choices.some((printer) => printer.id === own.id)) {
    choices.push(own);
    choices.sort(byName);
  }
  return choices.map(({ id, name, kind }) => ({
    id,
    name,
    kind,
    own: id === own?.id ? "invoice" : null,
  }));
}
