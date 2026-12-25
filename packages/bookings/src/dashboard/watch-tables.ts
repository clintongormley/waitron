import type { QueryController } from "@waitron/dashboard-kit";
import { tablesInNumberOrder } from "./booking-form.js";
import type { BookingApi, DashboardTable } from "./client.js";
import { QUERY_DEPENDENCIES } from "./live-queries.js";

/** Keeps `show` told of the venue's tables, in number order. `queries` keeps a failure. */
export async function watchTables(
  queries: QueryController,
  api: () => BookingApi,
  show: (tables: DashboardTable[]) => void,
): Promise<void> {
  try {
    let initial = true;
    await queries.watch(
      "tables",
      {
        key: "bookings:tables",
        dependencies: QUERY_DEPENDENCIES.tables.map((type) => ({ type })),
        refreshMs: 60_000,
        read: () => {
          const reader = initial ? api() : (api().background ?? api());
          initial = false;
          return reader.listTables();
        },
      },
      (value) => show(tablesInNumberOrder(value)),
    );
  } catch {
    // The controller keeps the failure.
  }
}
