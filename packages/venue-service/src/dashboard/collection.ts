import type { CollectionView, DashboardContribution } from "@waitron/dashboard-kit";
import { ModelWatches } from "./model-watch.js";
import { QUERY_DEPENDENCIES } from "./live-queries.js";

export const collection: NonNullable<DashboardContribution["collection"]> = {
  available: false,
  readPermission: "venue.view",
  editPermission: "venue.configure",
  create({ request, liveData }) {
    const watches = new ModelWatches(liveData);
    const url = "/management-api/venue-service/collection";
    return {
      watch: (publish) =>
        watches.watch(
          "venue-service:collection",
          QUERY_DEPENDENCIES.collection,
          () => request<CollectionView>(url, "GET", undefined, { passive: true }),
          publish,
          (error) => publish(null, error),
          () => {},
        ),
      async save(doc, expectedRevision) {
        await request(url, "PUT", { doc, expectedRevision });
        watches.reread(["settings.collection"]);
      },
    };
  },
};
