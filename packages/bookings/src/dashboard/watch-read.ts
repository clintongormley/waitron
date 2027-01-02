import type { QueryController } from "@waitron/dashboard-kit";
import type { BookingApi } from "./client.js";
import { QUERY_DEPENDENCIES } from "./live-queries.js";

/** Keeps `show` told of what `read` answers. `queries` keeps a failure. */
export function watchRead<T>(
  queries: QueryController,
  slot: "tables" | "pauses" | "requests",
  api: () => BookingApi,
  read: (api: BookingApi) => Promise<T>,
  show: (value: T) => void,
): Promise<void> {
  let initial = true;
  return queries
    .watch(
      slot,
      {
        key: `bookings:${slot}`,
        dependencies: QUERY_DEPENDENCIES[slot].map((type) => ({
          type,
        })),
        // The end of the business day ends a pause without anything being written.
        refreshMs: 60_000,
        quietWhileConnected: slot === "requests",
        read: () => {
          const reader = initial ? api() : (api().background ?? api());
          initial = false;
          return read(reader);
        },
      },
      show,
    )
    .catch(() => undefined);
}
