import { TrieRouter } from "hono/router/trie-router";

const management = new TrieRouter<boolean>();

// Only these operations may reach the ordinary Dashboard permission checks from outside.
function allow(method: string, paths: string) {
  for (const path of paths.trim().split(/\s+/))
    management.add(method, "/management-api/" + path, true);
}

allow(
  "GET",
  `
departments/:id/table-types
absences access-roles adjustments/reasons adjustments/reasons/:reasonId/delete-impact
adjustments/report adjustments/report/entries adjustments/settings alerts alerts/handled approvals/count
attendance/commands/:commandId attendance/day attendance/export attendance/hours attendance/totals attendance/totals.xlsx
attendance/lookups attendance/month-close attendance/queue attendance/totals/:personId bookings bookings/:id
bookings/:id/payment-delivery bookings/departments/:departmentId/paint/seasons/:id bookings/departments/:departmentId/paint/special-days/:id
bookings/departments/:departmentId/profiles bookings/departments/:departmentId/settings
categories
categories/:id cloud/billing cloud/customer-menu cloud/emergency cloud/emergency/people
cloud/outside-dashboard/mail cloud/status content-language-rules content-languages content-suggestions content-translation-gaps
content-translations content-translations/cells contracts contracts/:personId
courses courses/:id/delete-impact
demo-printer/jobs device-profile-kitchen-screens device-profiles device-profiles/:id devices
devices/:id/delete-impact diagnostics/recent diagnostics/verbosity disk-stop email email/failures
email/message/:id email/settings email/settings/daily-report email/settings/guest events
fiscal-certificate fiscal-filing floor-plan-sets/:setId/zones/:zoneId/floor-plan folders/summary
google/config images images/:id locales me/attendance/commands/:commandId me/attendance/day
me/attendance/export me/attendance/export-options me/attendance/hours me/attendance/inbox me/attendance/totals
me/personal-data/export me/schedule/absences me/schedule/shifts me/schedule/swaps
media/fonts/:file menu-settings menus menus/:id/customer-preview menus/:id/customer-settings
menus/:id/customer-style menus/:id/delete-impact menus/:id/home menus/:id/live menus/:id/preview
menus/:id/publications menus/:id/read menus/:id/set-menu menus/:id/status menus/:id/structure
menus/status menus/structures modifiers/extras modifiers/extras/:id
modifiers/extras/:id/dependants modifiers/options modifiers/options/:id
modifiers/options/:id/dependants modules orders orders/:id orders/:id/money orders/printers
orders/staff page-printers page-printers/:id/delete-impact page-printers/:id/test-page
passkey/signals payments/abandoned-refunds payments/backup-audit payments/bill-payments
payments/bill-refunds payments/device-profiles/:id/readers payments/devices/:id/reader
payments/held payments/other-card-machines payments/providers
payments/providers/:id/available-readers payments/reader-holders payments/reader-profile-choices
payments/readers payments/readers/:id/delete-impact payments/readers/:id/status payments/settings
payments/tender-refunds payments/tip-sharing print-agents print-jobs
print-jobs/:id/preview printer-profiles printer-stations printers printers/:id/delete-impact
printers/:pid/stations problem-reports/descriptions problem-reports/preview problem-reports/saved
problem-reports/saved/:id products products/:id/editor products/:id/extra-usage purchase-invoices
purchase-invoices/:id receipt-preview/paper-widths reports/categories reports/copied-bills
reports/copied-bills/download reports/corrections reports/daily-close reports/drawer-closes
reports/handover-intervals reports/handover-warning reports/modelo-303 reports/overdue-orders
reports/overview reports/period reports/printers reports/returned-invoices reports/wrong-vat-rates
roster roster/breaches roster/cost roster/time-off rule-profiles sections/:id sections/:id/members session/me session/me/profile staff
staff-roster staff/:id/personal-data/export staff/page staffing/areas staffing/month staffing/rota
staffing/seasons/:seasonId staffing/special-days/:specialDayId staffing/staff-roles
staffing/staff-roles/:staffRoleId/empty-devices stations stations/:id/delete-impact
stations/:sid/printers stations/pass-coverage still-to-do swaps table-codes/address table-codes/availability
table-codes/printers tables tax-office/invoices
tax-office/invoices/:saleId/preview tax-office/month-download tax-office/month-download/:id/file
theme-logo-print themes themes/:id/fonts/:file units units/:id units/:id/attached-extras-count
units/:id/delete-impact units/:id/extra-usage units/:id/products venue-defaults venue-details
venue-details/business-day-start/preview venue-details/time-zone-repair
venue-details/tax-id
venue-languages venue-printers venue-privacy
venue-service venue-service/collection venue-service/departments-and-zones
venue-service/departments/:departmentId/delete-impact
venue-service/departments/:departmentId/transfers
venue-service/departments/:departmentId/transfers/profiles venue-service/departments/:id/receipt
venue-service/floor-plan-sets venue-service/floor-plan-sets/:setId/delete-impact
venue-service/floor-plan-sets/period-choices venue-service/holidays
venue-service/menu-periods/:periodId/delete-impact venue-service/menu-periods/last-order-choices
venue-service/menu-periods/painted-in venue-service/opening-hours
venue-service/opening-hours/month venue-service/opening-hours/season-days
venue-service/opening-hours/year venue-service/routing
venue-service/seasons/:seasonId/delete-impact venue-service/special-days
venue-service/special-days/:id venue-service/stations/:stationId/service-times
venue-service/stations/service-times venue-service/table-ordering zones zones/:id/delete-impact
`,
);

allow(
  "POST",
  `
departments/:id/table-types
absences/:absenceId/decide access-roles account-actions/complete address-lookup
adjustments/reasons alerts/incidents/:id/handled attendance/approve-days attendance/commands
attendance/totals/:personId/keep
attendance/totals/:personId/corrections
attendance/totals/:personId/payroll
contracts/:personId/limits attendance/month-close bookings bookings/:id/cancel bookings/:id/complete bookings/:id/no-show
bookings/departments/:departmentId/profiles
bookings/:id/payments bookings/:id/payments/:saleId/give-back
bookings/:id/payments/:saleId/invoice-deliveries bookings/:id/seat categories cloud/check
cloud/complete cloud/error-reports cloud/owner-recovery/approve cloud/owner-recovery/read
cloud/owner-recovery/refuse cloud/outside-dashboard cloud/refresh cloud/remote-access cloud/replacement/check
cloud/replacement/prepare cloud/replacement/reissue cloud/revoke cloud/sign-in/return
cloud/sign-in/start cloud/start content-suggestions/jobs courses customers/copy customers/find
device-profiles device-profiles/:id/copy diagnostics/verbosity email/failures/:messageId/retry
email/failures/resume email/settings/test
fiscal-certificate/check fiscal-certificate/read
fiscal-certificate/validate
fiscal-outbox/retry fiscal-records/remedy
folders/delete folders/move images me/attendance/commands me/schedule/absences me/schedule/swaps
me/schedule/swaps/:swapId/accept menus menus/:id/customer-style menus/:id/delete
menus/:id/duplicate menus/:id/patch menus/:id/publications
menus/:id/publications/:versionId/cancel menus/:id/publish menus/:id/set-menu/copy-dishes
menus/:id/set-menu/dishes modifiers/extras modifiers/options orders/:id/invoice-deliveries
orders/:id/invoice-deliveries/:deliveryId/retry orders/:id/invoice-pdf
orders/:id/overpaid/keep-as-tip orders/:id/payments/:paymentId/refunds
orders/:id/refunds/:refundId/resolve orders/:id/reprint orders/:id/terminal-refund
orders/:id/use-tip page-printers
page-printers/:id/test-page passkey/auth/options passkey/auth/verify passkey/register/options
passkey/register/verify password-reset payments/bill-payments/:id/attest
payments/bill-payments/:id/resolve payments/bill-refunds/:id/attest
payments/bill-refunds/:id/resolve payments/held/:id/outcome payments/partial-refunds/:id/release
payments/partial-refunds/:id/retain payments/providers/:id/connect
payments/providers/:id/disconnect payments/readers payments/readers/adopt
payments/tender-refunds/:id/attest payments/tender-refunds/:id/resolve print-agents/:id/allow
print-agents/:id/revoke print-jobs/:id/resend print-jobs/move-stuck printers
printers/:id/equipment-label printers/:id/print-test-page printers/:id/sample-receipt
printers/:id/test-drawer printers/:id/test-print printers/:pid/stations problem-reports
problem-reports/:id/send problem-reports/descriptions/:id/discard
problem-reports/descriptions/:id/send problem-reports/saved/:id/delete products
products/:id/live-declarations products/editor products/menus purchase-invoices receipt-preview
reports/accountant-export reports/categories/print reports/drawer-closes/:closeId/print roster
roster/:versionId/publish roster/:versionId/shifts section-members/remove sections/:id/members
sections/:id/members/:memberId/replace sections/:id/members/move-in sections/:id/members/products
sections/:id/sections sections/delete session session/me/fresh-sign-in
session/me/fresh-sign-in/passkey-options session/me/passkey-offer session/me/profile/email/confirm
session/me/recovery-codes session/me/totp/begin session/me/totp/finish staff staff/:id/deactivate
staff/:id/invitation staff/:id/reactivate staff/:id/reset-login staff/:id/reset-pin
rule-profiles staffing/rota/change-week staffing/rota/copy-previous-week staffing/rota/shifts staffing/staff-roles stations stations/:id/default
stations/:sid/printers/:pid swaps/:swapId/decide table-codes/print table-codes/replace
tax-office/invoices/:saleId/pdf tax-office/months/:month themes units units/:id/products/reassign
venue-details/time-zone-repair
venue-service/departments venue-service/departments/:departmentId/menu-periods
venue-service/floor-plan-sets venue-service/floor-plan-sets/:setId/copy
venue-service/floor-plan-sets/:setId/delete venue-service/floor-plan-sets/:setId/make-default
venue-service/menu-periods/:periodId/delete venue-service/routing/preview
venue-service/routing/product-items-preview venue-service/special-days venue-service/zones
zones/:id/table-codes
`,
);

allow(
  "PUT",
  `
access-roles/:id/name access-roles/:id/permissions adjustments/reason-order
adjustments/reasons/:reasonId adjustments/settings bookings/departments/:departmentId/settings
bookings/departments/:departmentId/paint/seasons/:id bookings/departments/:departmentId/paint/special-days/:id
bookings/departments/:departmentId/profiles/:profileId
content-translations contracts/:personId
courses/:id/position
device-profiles/:id email/settings email/settings/daily-report email/settings/guest
floor-plan-sets/:setId/zones/:zoneId/floor-plan menu-settings/default-color
menus/:id/customer-settings menus/:id/customer-style menus/:id/home
menus/:id/set-menu/items/:itemId/variants menus/:id/set-menu/lines menus/:id/structure
modules/:id/state payments/device-profiles/:id/readers payments/devices/:id/reader
payments/other-card-machines payments/providers/:id/state payments/readers/:id/profiles
payments/settings payments/tip-sharing products/:id/course products/:id/editor
products/availability products/takeaway-vat sections/:id/members/:memberId/folder
sections/:id/members/:memberId/position session/me/locale session/me/password session/me/pin
session/me/profile staff/:id
rule-profiles/venue-rules rule-profiles/:id
staffing/seasons/:seasonId staffing/special-days/:specialDayId staffing/staff-roles/:staffRoleId
staffing/staff-roles/:staffRoleId/holders still-to-do theme-in-use
themes/:id venue-default-menu venue-defaults venue-details/bank-account
venue-details/business-day-start venue-details/legal-name venue-details/registered-address
venue-details/tax-details venue-details/tax-id
venue-languages venue-printers venue-privacy venue-service/collection
venue-service/departments/:departmentId/settings venue-service/departments/:departmentId/transfers
venue-service/departments/:id/receipt venue-service/holiday-area venue-service/routing/cell
venue-service/seasons venue-service/seasons/:seasonId/weeks venue-service/special-days/:id
venue-service/zones/:zoneId
venue-service/zones/:zoneId/service-settings venue-service/zones/:zoneId/settings
`,
);

allow(
  "PATCH",
  `
table-types/:id
bookings/:id categories/:id courses/:id devices/:id images/:id menus/:id menus/:id/customer-style
menus/:id/items/:itemId menus/:id/publications/:versionId modifiers/extras/:id
modifiers/options/:id page-printers/:id payments/readers/:id print-agents/:id printers/:id
purchase-invoices/:id roster/shifts/:shiftId sections/:id staffing/rota/shifts/:shiftId
stations/:id themes/:id units/:id venue-details venue-service/departments/:departmentId
venue-service/departments/:departmentId/sale-policy/:field venue-service/floor-plan-sets/:setId
venue-service/menu-periods/:periodId venue-service/zones/:zoneId/sale-policy/:field zones/:id
`,
);

allow(
  "DELETE",
  `
attendance/totals/:personId/payroll/:id
table-types/:id
access-roles/:id adjustments/reasons/:reasonId
bookings/departments/:departmentId/profiles/:profileId content-suggestions/:id courses/:id
device-profiles/:id devices/:id email/settings images/:id modifiers/extras/:id
modifiers/options/:id page-printers/:id payments/readers/:id printers/:id
products/:id/takeaway-vat-changes/:from purchase-invoices/:id roster/shifts/:shiftId sections/:id
sections/:id/members/:memberId session session/me/passkeys/:id session/me/totp
rule-profiles/:id staffing/rota/shifts/:shiftId staffing/staff-roles/:staffRoleId stations/:id
stations/:sid/printers/:pid themes/:id units/:id venue-service/departments/:departmentId
venue-service/special-days/:id zones/:id
`,
);

export function outsideManagement(method: string, path: string): boolean {
  return management.match(method === "HEAD" ? "GET" : method, path)[0].length > 0;
}
