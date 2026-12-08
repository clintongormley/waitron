import { html, nothing } from "lit";
import type { WtToast } from "@waitron/ui/src/components/wt-toast.js";
import "./till-drawer-close.js";
import "./till-drawer-cash.js";
import "./till-waiter-float.js";
import { t } from "../i18n/t.js";
import type { TillApi } from "../api/client.js";
import type { WaiterFloatIntent } from "../widgets/till-waiter-float-menu.js";

/** The drawer screen open over the till: counting the drawer, taking cash out, or a waiter's float. */
export interface DrawerDialog {
  kind: "close" | "cash";
  printerId: string;
  printerName: string;
  opensDrawer: boolean;
  opener: HTMLElement | null;
  floatIntent?: WaiterFloatIntent;
}

export interface DrawerDialogView {
  dialog: DrawerDialog | null;
  api: TillApi;
  operatorName: string;
  canClockOut: boolean;
  clockBusy: boolean;
  dismiss(): void;
  /** The toast that reminds staff about the drawer key once cash is saved. */
  keyToast(): WtToast | null;
}

export function renderDrawerDialog(view: DrawerDialogView) {
  const { dialog, dismiss } = view;
  if (dialog === null) return nothing;
  if (dialog.floatIntent !== undefined)
    return html`<till-waiter-float
      .api=${view.api}
      .intent=${dialog.floatIntent}
      .printerId=${dialog.printerId}
      .printerName=${dialog.printerName}
      .operatorName=${view.operatorName}
      @waiter-float-dismiss=${dismiss}
    ></till-waiter-float>`;
  return dialog.kind === "cash"
    ? html`<till-drawer-cash
        .api=${view.api}
        .printerId=${dialog.printerId}
        .printerName=${dialog.printerName}
        .opensDrawer=${dialog.opensDrawer}
        .opener=${dialog.opener}
        @drawer-cash-dismiss=${dismiss}
        @drawer-cash-saved=${() => {
          const toast = view.keyToast();
          if (toast === null) return;
          toast.message = t(
            dialog.opensDrawer ? "drawer_close.key_if_needed" : "drawer_close.use_key",
          );
          toast.show();
        }}
      ></till-drawer-cash>`
    : html`<till-drawer-close
        .api=${view.api}
        .printerId=${dialog.printerId}
        .printerName=${dialog.printerName}
        .opensDrawer=${dialog.opensDrawer}
        .opener=${dialog.opener}
        .canClockOut=${view.canClockOut}
        .clockBusy=${view.clockBusy}
        @drawer-close-dismiss=${dismiss}
      ></till-drawer-close>`;
}
