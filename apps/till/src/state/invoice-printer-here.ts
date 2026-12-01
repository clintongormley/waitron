import type { DeviceEquipment } from "../api/device-session-api.js";
import type { InvoiceDeliveryChoice } from "../api/invoice-delivery-api.js";

/**
 * A printed choice another device saved, which this device replaces with its own invoice printer
 * when it issues the invoice (the server's `usedInvoiceDelivery`). False while this device's id is
 * unknown.
 */
export function savedElsewhere(
  delivery: InvoiceDeliveryChoice,
  hereId: string | undefined,
): boolean {
  return (
    delivery.medium !== "email" &&
    delivery.deviceId !== undefined &&
    hereId !== undefined &&
    delivery.deviceId !== hereId
  );
}

/** This device's own invoice printer while it is switched on, as the equipment read lists it. */
export function ownInvoicePrinter(
  equipment: DeviceEquipment | null,
): { id: string; name: string; kind: "a4" | "receipt" | undefined } | null {
  const role = equipment?.roles.find((each) => each.role === "invoice");
  const resolved = role?.resolved;
  if (role === undefined || resolved == null || !resolved.available) return null;
  const item = [role.chosen, role.default, ...role.choices].find(
    (each) => each?.id === resolved.id,
  );
  return { id: resolved.id, name: resolved.name, kind: item?.kind };
}
