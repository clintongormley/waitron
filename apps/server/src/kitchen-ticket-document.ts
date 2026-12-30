import type { EscSetting } from "@waitron/printing";
import {
  formatCorrectionSlip,
  formatKitchenTicket,
  joinKitchenTickets,
  type CorrectionSlip,
  type KitchenTicket,
} from "./kitchen-ticket.js";

type SavedTicket<T extends KitchenTicket = KitchenTicket> = T extends KitchenTicket
  ? Omit<T, "firedAt" | "reprintedAt"> & { firedAt: string; reprintedAt?: string }
  : never;

export type KitchenTicketDocument = {
  version: 1;
  builder: "kitchen_ticket";
  timeZone: string;
  parts: [SavedTicket] | [SavedTicket, SavedTicket];
};

type SavedCorrection = {
  version: 1;
  builder: "correction_slip";
  timeZone: string;
  slip: CorrectionSlip;
  sourceIds?: string[];
  changedLines?: string[];
};
type KitchenPrintDocument = KitchenTicketDocument | SavedCorrection;

export function kitchenTicketDocument(
  { firedAt, reprintedAt, ...ticket }: KitchenTicket,
  timeZone: string,
): KitchenTicketDocument {
  return {
    version: 1,
    builder: "kitchen_ticket",
    timeZone,
    parts: [{ ...ticket, firedAt: firedAt.toISOString(), reprintedAt: reprintedAt?.toISOString() }],
  };
}

export function correctionSlipDocument(
  slip: CorrectionSlip,
  timeZone: string,
): KitchenPrintDocument {
  return { version: 1, builder: "correction_slip", timeZone, slip };
}

export function renderKitchenPrintDocument(
  document: KitchenPrintDocument,
  printer: EscSetting,
  copyTime?: Date,
): Uint8Array {
  const { timeZone } = document;
  if (document.builder === "correction_slip")
    return formatCorrectionSlip(document.slip, printer, timeZone);
  const render = ({ firedAt, reprintedAt, ...ticket }: SavedTicket) =>
    formatKitchenTicket(
      {
        ...ticket,
        firedAt: new Date(firedAt),
        reprintedAt: copyTime ?? (reprintedAt === undefined ? undefined : new Date(reprintedAt)),
      },
      printer,
      timeZone,
    );
  const [first, second] = document.parts;
  const bytes = render(first);
  return second === undefined ? bytes : joinKitchenTickets(bytes, render(second));
}

export function supportsKitchenPrintDocument(version: unknown, builder: unknown): boolean {
  return version === 1 && (builder === "kitchen_ticket" || builder === "correction_slip");
}

export function renderSavedKitchenPrintDocument(
  value: unknown,
  printer: EscSetting,
  copyTime?: Date,
): Uint8Array | undefined {
  if (
    typeof value !== "object" ||
    value === null ||
    !("version" in value) ||
    !("builder" in value) ||
    !supportsKitchenPrintDocument(value.version, value.builder) ||
    !("timeZone" in value) ||
    typeof value.timeZone !== "string"
  )
    return undefined;
  try {
    return renderKitchenPrintDocument(value as KitchenPrintDocument, printer, copyTime);
  } catch (error) {
    if (error instanceof TypeError || error instanceof RangeError) return undefined;
    throw error;
  }
}
