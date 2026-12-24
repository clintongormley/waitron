import { css, html, type TemplateResult } from "lit";
import type { WtRowActions } from "@waitron/ui";
import "./device-sheet.js";
import { listedRole } from "./equipment-dialog.js";
import type { DeviceSheetPick, SheetInvoicePrinter, TillDeviceSheet } from "./device-sheet.js";
import { type PayEquipmentPick, type PayNotice } from "./pay-equipment.js";
import type { DeviceEquipment, EquipmentRole } from "../api/device-session-api.js";
import type { CapabilityFlag } from "../layout.js";
import type { EquipmentCode } from "../state/equipment-nfc.js";
import { type FixedReader, payNeedsReader, payPrinterOf } from "../state/pay-equipment.js";

/** The pay dialog's inputs the sheet shows, as the app passes them. */
export interface PayDeviceSheetInputs {
  readonly panelInset: number;
  readonly equipment: DeviceEquipment | null;
  readonly capabilities: readonly CapabilityFlag[];
  readonly equipmentSaving: { role: EquipmentRole; id: string } | null;
  readonly equipmentErrors: Partial<Record<EquipmentRole, string>>;
  readonly notice: PayNotice | null;
  readonly nfcPermission: PermissionState | null;
  readonly nfcUnavailable: boolean;
  readonly readerReason: string | null;
  readonly readerHint: string | null;
  readonly fixedReader: FixedReader | null;
  readonly invoicePrinter: SheetInvoicePrinter | null;
}

/** What the app gives a window that is not Pay but holds the sheet: its inputs and its picks. */
export interface DeviceSheetSource {
  devices(panelInset: number): PayDeviceSheetInputs;
  pick: (event: CustomEvent<PayEquipmentPick>) => void;
  sticker: (event: CustomEvent<EquipmentCode>) => void;
  askNfc(): void;
}

/** Puts the sheet's button, in a `wt-dialog`'s `help` slot, at the end of the heading. */
export const deviceSheetHeadingStyles = css`
  wt-dialog::part(heading-row) {
    width: 100%;
    align-items: center;
    justify-content: space-between;
    padding-inline-end: 0;
  }
`;

export function offerReaderChoice(
  host: PayDeviceSheetInputs & { takesReaderCard: boolean },
): boolean {
  return (
    payNeedsReader(host) &&
    (host.readerReason !== null ||
      listedRole(host.equipment, "card_terminal", host.capabilities) !== undefined)
  );
}

function emit<T>(host: HTMLElement, type: string, detail: T): void {
  host.dispatchEvent(new CustomEvent<T>(type, { detail, bubbles: true, composed: true }));
}

/**
 * Pay's device button, on a phone or a till. Its picks leave `host` as the folded row's events, so the app
 * sends them the same way: a list pick as `pay-equipment-pick`, a sticker as `pay-equipment-sticker`.
 * An Invoice printer pick leaves as `pay-invoice-printer-pick`, each opening over that row as
 * `pay-device-sheet-open`, and each closing as `pay-device-sheet-close`.
 */
export function payDeviceSheet(
  host: HTMLElement & PayDeviceSheetInputs,
  disabled: boolean,
  toggled?: (open: boolean) => void,
): TemplateResult {
  return renderDeviceSheet(host, host, disabled, toggled);
}

export function renderDeviceSheet(
  target: HTMLElement,
  host: PayDeviceSheetInputs,
  disabled: boolean,
  toggled?: (open: boolean) => void,
): TemplateResult {
  const printer = payPrinterOf(host.equipment);
  const mayPrint = host.capabilities.includes("print-receipt");
  return html`<till-device-sheet
    slot="action"
    .panelInset=${host.panelInset}
    .equipment=${host.equipment}
    .capabilities=${host.capabilities}
    .disabled=${disabled}
    .badge=${mayPrint && printer.kind === "switched_off"}
    .noPrinter=${mayPrint && host.equipment !== null && (printer.kind === "unset" || printer.kind === "none_listed")}
    .saving=${host.equipmentSaving}
    .errors=${host.equipmentErrors}
    .notice=${host.notice}
    .nfcPermission=${host.nfcPermission}
    .nfcUnavailable=${host.nfcUnavailable}
    .readerReason=${host.readerReason}
    .readerHint=${host.readerHint}
    .fixedReader=${host.fixedReader}
    .invoicePrinter=${host.invoicePrinter}
    @device-sheet-toggle=${(event: CustomEvent<{ open: boolean }>) => {
      toggled?.(event.detail.open);
      if (!event.detail.open) emit(target, "pay-device-sheet-close", {});
      else if (host.invoicePrinter !== null) emit(target, "pay-device-sheet-open", {});
    }}
    @device-sheet-invoice-pick=${(event: CustomEvent<{ value: string }>) => {
      event.stopPropagation();
      emit(target, "pay-invoice-printer-pick", event.detail);
    }}
    @device-sheet-nfc=${(event: Event) => {
      event.stopPropagation();
      emit(target, "pay-equipment-nfc", {});
    }}
    @device-sheet-pick=${(event: CustomEvent<DeviceSheetPick>) => {
      event.stopPropagation();
      const pick = event.detail;
      if (pick.via === "scan")
        emit<EquipmentCode>(target, "pay-equipment-sticker", { kind: pick.kind, id: pick.id });
      else
        emit<PayEquipmentPick>(target, "pay-equipment-pick", {
          role: pick.role,
          id: pick.id,
          takeOver: pick.takeOver,
        });
    }}
  ></till-device-sheet>`;
}

/** Opens the sheet in `root` once it has drawn; a disabled sheet stays shut. */
export async function showPayDeviceSheet(root: ParentNode): Promise<void> {
  const sheet = root.querySelector<TillDeviceSheet>("till-device-sheet");
  if (sheet === null) return;
  await sheet.updateComplete;
  await sheet.shadowRoot?.querySelector<WtRowActions>("wt-row-actions")?.updateComplete;
  sheet.show();
}
