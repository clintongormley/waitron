import { onlineLinkConfirmation } from "./widgets/online-address-input.js";
import { customerBookingPath } from "@waitron/shared";
import { html } from "lit";
import type {
  DashboardModuleContext,
  DashboardPermissionContinuation,
  TableCodesProvider,
} from "@waitron/dashboard-kit";
import { currentContentLanguages } from "@waitron/ui";
import type { DashboardApi } from "./api/client.js";

export function departmentPanel(
  panel: string,
  subject: { id: string; name: string },
  ctx: {
    api: DashboardApi;
    venueCountry: string | undefined;
    configure: boolean;
    tableCodes: TableCodesProvider | undefined;
    continuation: DashboardPermissionContinuation;
    bookings: DashboardModuleContext | undefined;
  },
) {
  if (panel === "department-phone" && ctx.tableCodes)
    return html`<dashboard-table-codes-page
      .provider=${ctx.tableCodes}
      .departmentId=${subject.id}
      .permissionContinuation=${ctx.continuation}
    ></dashboard-table-codes-page>`;
  if (
    ctx.bookings?.guestBooking &&
    (panel === "department-online-booking-view" || panel === "department-online-booking")
  )
    return html`<online-booking-tab
      .request=${ctx.bookings.request}
      .departmentId=${subject.id}
      .confirmOff=${onlineLinkConfirmation}
      .hasPhone=${async () => !!(await ctx.api.getDepartmentReceipt(subject.id)).receipt.phone?.trim()}
      .bookingUrl=${
        ctx.configure
          ? async (language: string) => {
              const cloud = await ctx.api.getCustomerMenuCloudStatus("collection");
              return cloud.status === "ready"
                ? cloud.origin + customerBookingPath(language)
                : undefined;
            }
          : undefined
      }
      .language=${currentContentLanguages().defaultLanguage}
      .readOnly=${!ctx.configure || panel === "department-online-booking-view"}
    ></online-booking-tab>`;
  return panel === "department-receipt" && ctx.configure
    ? html`<dashboard-department-receipt-editor
        .api=${ctx.api}
        .venueCountry=${ctx.venueCountry}
        .subject=${subject}
      ></dashboard-department-receipt-editor>`
    : null;
}
