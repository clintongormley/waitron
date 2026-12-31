import { isValidVenueTelephone } from "@waitron/country-packs";
import { MAX_RECEIPT_PHONE_LENGTH } from "@waitron/layouts/src/receipt-limits.js";
import { t } from "./i18n/t.js";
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
      .staleMessage=${t("printers.venue_stale")}
      .confirmOff=${onlineLinkConfirmation}
      .phoneError=${(phone: string) => (phone.length <= MAX_RECEIPT_PHONE_LENGTH && isValidVenueTelephone(phone, ctx.venueCountry) ? "" : t("receipts.invalid_phone"))}
      .ensurePhone=${async (phone?: string) => {
        const { receipt, policy } = await ctx.api.getDepartmentReceipt(subject.id);
        if (receipt.phone?.trim()) return true;
        if (!phone) return false;
        await ctx.api.putDepartmentReceipt(subject.id, { receipt: { ...receipt, phone }, policy });
        return true;
      }}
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
