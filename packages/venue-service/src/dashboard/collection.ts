import type { CollectionView, DashboardContribution } from "@waitron/dashboard-kit";
import { ModelWatches } from "./model-watch.js";
import { QUERY_DEPENDENCIES } from "./live-queries.js";

export const collection: NonNullable<DashboardContribution["collection"]> = {
  available: false,
  readPermission: "venue.view",
  editPermission: "venue.configure",
  create({ request, liveData }, departmentId) {
    const watches = new ModelWatches(liveData);
    const query =
      departmentId === undefined ? "" : "?departmentId=" + encodeURIComponent(departmentId);
    const url = "/management-api/venue-service/collection" + query;
    const read = () => request<CollectionView>(url, "GET", undefined, { passive: true });
    return {
      read,
      watch: (publish) =>
        watches.watch(
          "venue-service:collection" + query,
          QUERY_DEPENDENCIES.collection,
          read,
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
