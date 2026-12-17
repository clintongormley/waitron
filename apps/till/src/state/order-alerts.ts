import type { CurrentOrders } from "../api/kitchen-api.js";
import type { SentSection } from "./sent-sections.js";
export type OrderAlert = NonNullable<CurrentOrders["courseLateness"]>[number];
export function orderAlert(
  waits: OrderAlert[] | undefined,
  section?: SentSection,
): OrderAlert | undefined {
  return waits
    ?.filter(
      (wait) =>
        !section ||
        (wait.groupId === (section.group?.id ?? null) &&
          section.rows.some((row) =>
            row.left.some(
              ({ row: dish }) =>
                dish.workingOrderId === wait.workingOrderId && dish.courseId === wait.courseId,
            ),
          )),
    )
    .sort((a, b) =>
      a.band === b.band
        ? Date.parse(a.waitingSince) - Date.parse(b.waitingSince)
        : a.band === "forgotten"
          ? -1
          : 1,
    )[0];
}
