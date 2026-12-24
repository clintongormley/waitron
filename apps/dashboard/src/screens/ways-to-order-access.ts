import type {
  CollectionProvider,
  DashboardContribution,
  DashboardModuleContext,
  TableCodesProvider,
} from "@waitron/dashboard-kit";

/** The ways to order a person may open; none leaves Ways to order out of the sidebar. */
export interface OnlineOrdering {
  collection?: { provider: CollectionProvider; canEdit: boolean };
  tableCodes?: TableCodesProvider;
}

export function onlineOrderingOf(
  { collection, tableCodes }: DashboardContribution,
  ctx: DashboardModuleContext,
  permissions: readonly string[],
): OnlineOrdering {
  const online: OnlineOrdering = {};
  if (collection?.available && permissions.includes(collection.readPermission))
    online.collection = {
      provider: collection.create(ctx),
      canEdit: permissions.includes(collection.editPermission),
    };
  if (tableCodes?.available && permissions.includes(tableCodes.requiresPermission))
    online.tableCodes = tableCodes.create(ctx);
  return online;
}
