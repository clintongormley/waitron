import { reopenedBillOf } from "./navigation.js";
import type { HistoricalReceipt } from "./screens/till-document-delivery.js";
import type { Drill } from "./state/till-app-types.js";

/** Whether the open drill's screen has its own top bar, which reaches the window's top and sides
 * as the table order's does. A kitchen device's own station and pass, the Counter's after-sale
 * receipt and a refund's acknowledgment have none and keep the page's padding. */
export function drillReachesEdges(state: {
  signingIn: boolean;
  deviceMode: boolean;
  drill: Drill | undefined;
  historicalReceipt: Pick<HistoricalReceipt, "kind"> | null;
}): boolean {
  if (state.signingIn) return false;
  if (reopenedBillOf(state.drill?.kind)) return true;
  switch (state.drill?.kind) {
    case "find-bill":
    case "hours":
    case "schedule":
    case "hours-approval":
      return true;
    case "ticket":
      return state.historicalReceipt?.kind === "invoice";
    case "station":
    case "expo":
      return !state.deviceMode;
    default:
      return false;
  }
}
