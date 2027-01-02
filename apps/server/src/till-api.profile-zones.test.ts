import { bookingSlot, seedBooking } from "@waitron/bookings/testing/booking-slot.js";
import { defaultLayout } from "./testing/floor-sets.js";
import { insertA4Printer } from "@waitron/db/testing/printers.js";
import { seedDeviceProfiles } from "@waitron/db/testing/seed.js";
import { seedPersons } from "@waitron/identity/test/person-rows.js";
import { floorLabelSuffix } from "./testing/floor-label.js";
import { testTradingAdmission } from "./testing/trading-admission.js";
import { orderingSecret } from "./guest-visit.js";
import { randomUUID } from "node:crypto";
import { readBillEditState } from "./bill-editing.js";
import { Hono } from "hono";
import { sql, eq, inArray } from "drizzle-orm";
import { beforeAll, describe, expect, it, vi } from "vitest";
import {
  diningTables,
  guestTableOrders,
  floorPlans,
  parties,
  billPayments,
  invoiceDeliveries,
  sales,
  removeIdsFromJson,
  deviceProfiles,
  kitchenStations,
  printers,
  printJobs,
  ticketItems,
  workingOrderLines,
  taxpayer,
  workingOrders,
  type Transaction,
  withTransaction,
  floorZones,
} from "@waitron/db";
import { completeBillPayment } from "./bill-payment-settlement.js";
import { lookUpInvoices } from "./invoice-lookup-api.js";
import { orderZoneCondition } from "./zone-access.js";
import { manifestSets, migrationOptionsFor } from "@waitron/migrations";
import { useVenueDb } from "@waitron/db/testing/venue-db.js";
import { addProductToMenu, createMenu, createProduct } from "@waitron/menu";
import { ADJUSTMENT_ACTIONS } from "@waitron/adjustments";
import { bookingTables } from "@waitron/bookings";
import { hashPin } from "@waitron/identity";
import { CAPABILITY_FLAGS } from "@waitron/layouts";
import { SimulatorPaymentProvider } from "@waitron/payments";
import {
  configureZone,
  createDepartment,
  createServiceZone,
  setProfileServiceAccess,
} from "@waitron/venue-service";
import { offerMenuThroughZone } from "@waitron/venue-service/testing/zone-menus.js";
import { DEVICE_COOKIE } from "./device-session.js";
import {
  ALL_MODULES,
  enabledCustomerBookings,
  enabledFloorAnnotators,
  enabledTableRemovals,
  VENUE_SERVICE,
} from "./modules.js";
import type { Logger } from "./logger.js";

import { placeGroups } from "./testing/group-submit-fixture.js";
import { createTable } from "./testing/live-table.js";
import { mountTillApi } from "./till-api.js";
import { mountDeviceApi } from "./device-api.js";
import { createStation } from "./kitchen.js";
import { moveDishesToStation } from "./testing/order-writer-fixture.js";
import { createPairingMode } from "./pairing-mode.js";
import type { StationQueueGroup } from "./working-order-station-queue.js";
import { claimA4ForTest } from "./testing/a4-print-job.js";
import { parkOrder } from "./working-order-open.js";
import { enrolDeviceForTest } from "./testing/enrol.js";
import { listInvoicePrinter } from "./testing/invoice-printer.js";
import { printOrderForTest } from "./testing/issue-order.js";
import { serveLine } from "./testing/serve-line.js";
import { publishWorkingMenu } from "./testing/publish-menu.js";
import {
  OPERATOR,
  inTx,
  order,
  partyRow,
  pay,
  revisionOf,
  seatWithNoAllergies as seat,
  setupPartyVenue,
  split,
  type PartyVenue,
} from "./testing/party-venue.js";
import { oneBill, moveGuests } from "./testing/table-action-fixture.js";
import { offerProducts, routeProductTo } from "./testing/zone-offers.js";
import { setStationsWaitForPass } from "./testing/pass-waiting.js";

/*
 * Route-to-zone map. Every till route, with where the zone it acts in is read from and the case that
 * fails when its gate is removed. "body" is a zone the request names; "order" is the zone recorded
 * on the working order (a bill, a sale's order and an order's lines are all working orders); "party"
 * is the zone of the party's first table (`partyZone`, which also prices the party's rounds), and for
 * a closed party every zone of its family's non-abandoned bills (`partySubjectZones`,
 * `zone-access.ts`; case file `zone-access.finished-party.test.ts`); "table"
 * is the table's own zone. A subject that names nothing, or sits in no zone, is left to the route.
 *
 * | Route                                                   | Zone from              | Case that fails without the gate                     |
 * | ------------------------------------------------------- | ---------------------- | ---------------------------------------------------- |
 * | GET /api/bills, /api/bills/:workingOrderId, /api/transactions, /api/find-bill/options | every original order | find-bill-api.test.ts: "hides out-of-scope bills, transactions and options", "lists only its own zones' owed bills and counter orders"; allowed: "allows a legitimate bill with no recorded zone even when the permitted-zone set is empty" |
 * | GET /api/tender-refunds/:refundId/receipt | admitted session; original-sale zones | tender-refund-receipt-api.test.ts: "GET needs no payment or print capability while POST requires print-receipt", "checks every original source zone on read and reprint and admits the allowed case" |
 * | POST /api/tender-refunds/:refundId/reprint | print-receipt; original-sale zones | same refusal and allowed cases; document only, never drawer |
 * | GET /api/transactions/:saleId/receipt; POST /api/transactions/:saleId/reprint | every source order (`resolveTransactionScope`: the sale's own, an advance's bill and each corrected invoice's) | transaction-receipt-api.test.ts: "checks a receipt's own zone and its corrective's source zone on read and reprint"; allowed orderless controls in "reads paid and orderless original sales and a correction by their own identity" |
 * | GET/POST /api/transactions/:saleId/deliveries; POST /:deliveryId/to-receipt or /:deliveryId/retry; GET /api/transactions/:saleId/receipt-print; POST /retry or /handover | every source order of the orderless sale (`resolveTransactionScope`: an advance's bill and each corrected invoice's) | transaction-receipt-api.test.ts: "orderless delivery checks its corrected invoice's zone before any status or action" |
 * | GET /api/transactions/:saleId/refundable-tenders; POST /api/transactions/:saleId/refunds; GET /api/tender-refunds/:refundId; POST /api/tender-refunds/:refundId/retry | every source order (`resolveTransactionScope`: the sale's own, an advance's bill and each corrected invoice's) | tender-refund-api.test.ts: "checks the sale's zone on all four routes and a corrected invoice's zone on the list and create routes, and serves the reads and retry once allowed"; orderless control in "reads refundable money for admitted staff, completes cash once and preserves the filed invoice" |
 * | GET /api/transactions/:saleId/give-back; POST /api/transactions/:saleId/give-back/preview; POST /api/transactions/:saleId/give-back | every source order (`resolveTransactionScope`: the sale's own, an advance's bill and each corrected invoice's), through `checkAccess`, as the refund routes | give-back-api.test.ts: "refuses a till whose profile does not serve the receipt's zone", for the first two; give-back.test.ts: "refuses a profile that takes no cash, a till outside the receipt's zone and a kitchen screen, writing nothing", for the third, which then gives back on an allowed till |
 * | POST /api/transactions/:saleId/full-invoice/preview; POST /api/transactions/:saleId/full-invoice | every source order (`resolveTransactionScope`: the sale's own, an advance's bill and each corrected invoice's), through `checkZones` | full-invoice-reissue-api.test.ts: "refuses a till whose profile does not serve the receipt's zone, writing nothing", for both; allowed: "files the credit and the full invoice, queues both records and prints the full invoice then the credit on receipt paper" |
 * | GET /api/transactions/:saleId/customer-change; POST /api/transactions/:saleId/customer-change | every source order (`resolveTransactionScope`: the sale's own, an advance's bill and each corrected invoice's), through `checkAccess`, as the give-back routes | customer-change.test.ts: "refuses a till whose profile does not serve the invoice's zone, writing nothing", for both; allowed: "files one R4 'S' (by substitution) naming the corrected name, sent to the printer chosen" |
 * | GET /api/invoice-corrections/:id | every original source order of the correction's invoice, through `checkAccess`, as the refund routes | invoice-correction-api.test.ts: "refuses a till outside the invoice's zone, and answers it once the zone is its own" |
 * | GET /api/invoice-corrections | every source order of each open correction's invoice, and of each waiting card refund's sale, through `saleScopeInZones` (find-bill-transactions.ts), the set `checkAccess` reads for the GET by id | invoice-correction-api.test.ts: "lists open corrections in the till's zones only", "answers the card refunds still waiting beside the open corrections, in the till's zones only"; allowed: the same case, once the zone is its own |
 * | POST /api/invoice-corrections/:id/cash | every original source order of the correction's invoice, through `withCorrectionAuthorization`'s `checkAccess` | invoice-correction-api.test.ts: "refuses a till outside the invoice's zone, writing nothing, and gives cash once the zone is its own" |
 * | POST /api/invoice-corrections/:id/file; POST /api/invoice-corrections/:id/close | every original source order of the correction's invoice, through `withCorrectionAuthorization`'s `checkAccess` | invoice-correction-api.test.ts: "refuses a till outside the invoice's zone, writing nothing, and files and closes once the zone is its own" |
 * | GET /api/working-orders/:id/kitchen-note | canonical party, or the order's recorded or pickup zone | till-api.kitchen-note.test.ts: "refuses the %s scope outside profile zones and serves it once allowed"; retained bill: "checks the survivor party zone when a retained bill resolves to that party's note" |
 * | PUT /api/working-orders/:id/kitchen-note | canonical party, or the order's recorded or pickup zone | same scope refusal/allowed control |
 * | GET /api/parties/:id/kitchen-note | party | same scope refusal/allowed control |
 * | PUT /api/parties/:id/kitchen-note | party | same scope refusal/allowed control |
 * | GET /api/parties/:id/allergy | surviving party | till-api.allergy.test.ts: "checks party zones for GET and serves an allowed control" |
 * | PUT /api/parties/:id/allergy | surviving party | same suite: "checks party zones for PUT and serves an allowed control" |
 * | POST /api/parties/:id/allergy/send-preview | surviving party | same suite: "checks party zones for POST and serves an allowed control" |
 * | POST /api/bills/:id/move/allergy-preview | source bill and destination table | till-api.allergy-move.test.ts: "preview checks the source zone and admits an allowed control", "preview checks the destination zone and admits an allowed control" |
 * | GET /api/clock/state | none: own attendance | till-clock-api.test.ts "rejects a profile without clock-in on state" |
 * | POST /api/clock/in | none: own attendance | till-clock-api.test.ts "rejects a profile without clock-in on in" |
 * | POST /api/clock/out | none: own attendance | till-clock-api.test.ts "rejects a profile without clock-in on out" |
 * | POST /api/clock/break-start | none: own attendance | till-clock-api.test.ts "rejects a profile without clock-in on break-start" |
 * | POST /api/clock/break-end | none: own attendance | till-clock-api.test.ts "rejects a profile without clock-in on break-end" |
 * | POST /api/clock/department | none: own attendance | till-clock-api.test.ts "rejects a profile without clock-in on department" |
 * Clock-route allowed control: till-clock-api.test.ts "allows admitted staff with only clock-in and no service-zone access".
 * | POST /api/box-clock/challenge, /api/box-clock/confirm | none: the box's own clock, never a zone's | till-box-clock-api.test.ts "serves a staff member whose till's profile has no selling action" |
 * | GET /api/attendance/inbox | none: own record | till-attendance-api.test.ts "rejects a profile without clock-in on inbox" |
 * | GET /api/attendance/hours | none: own record | till-hours-api.test.ts "clock-only staff read their own completed hours passively without recording activity" |
 * | GET /api/attendance/day | none: own record | till-attendance-api.test.ts "serves own history to clock-only staff without service zones and keeps reads passive" |
 * | GET /api/attendance/commands/:commandId | none: requester-owned receipt | till-attendance-api.test.ts "hides foreign receipts and refuses another worker's question, item and target even for an admin operator" |
 * | POST /api/attendance/commands | none: own question/item/target scope | same foreign-item case in till-attendance-api.test.ts |
 * | GET /api/attendance/manager/lookups | none: venue-wide manager record | till-attendance-api.test.ts "reads and approves another person's finished day from a manager's clock-only till" |
 * | GET /api/attendance/manager/queue | none: venue-wide manager record | same clock-only manager case |
 * | GET /api/attendance/manager/day | none: venue-wide manager record | same clock-only manager case |
 * | POST /api/attendance/manager/commands | none: venue-wide manager record | same manager settlement case |
 * | POST /api/attendance/manager/approve-days | none: venue-wide manager record | same clock-only manager case |
 * Attendance allowed control: till-attendance-api.test.ts "serves own history to clock-only staff without service zones and keeps reads passive".
 * | POST /api/session/till-use | none: the session's own sign-in | attendance-sign-in.test.ts "refuses an unauthenticated call, an ended session and a mismatched person as PUT /api/session/phone does" |
 * | /api/session/visit and its staff, activity, PIN and phone routes | only the proved device and visit's person; no sale or zone access | till-api.sign-in.test.ts |
 * | /api/session/pin-recovery request, check and complete | paired till; no zone access | till-api.session-pin.test.ts |
 * | GET/PUT /api/device/zones | current admitted session; PUT checks live profile/selection snapshot and subset | device-zones-api.test.ts: "refuses a foreign zone or profile...", "rechecks %s %s..."; allowed: "serves admitted staff..." |
 * | GET  /api/default-service-zone/offers                   | device's selected counters | "starts Counter in a selected counter...", "opens its saved counter..." |
 * | GET  /api/service-zones/:zoneId/offers                  | path zone              | refuses GET /api/service-zones/:zoneId/offers        |
 * | GET  /api/menu-state?zoneId                             | query zone; or start   | refuses GET /api/menu-state?zoneId                   |
 * | GET  /api/last-orders?zoneId&billId                     | query zone; query bill | refuses GET /api/last-orders (zone), (bill); allowed: till-api.last-orders.test.ts "gives each dish its stop and station while Lunch runs, read at 14:30", "gives Lunch's menus at 15:20 to a bill whose party, joined or not, ordered during Lunch, and to no other" |
 * | GET  /api/invoice-delivery-options                      | query order; query zone, for a bill not saved yet only | refuses GET /api/invoice-delivery-options (order), (zone); a bill not saved yet: "reads the device's invoice printer for a bill not saved yet"; a saved bill ignores the zone: "reads a saved bill's invoice options whatever zone the till sends with it" |
 * | POST /api/sale-preview                                | body zone; body order  | refuses POST /api/sale-preview (zone), (order)     |
 * | POST /api/working-orders                                | body zone; body order  | refuses POST /api/working-orders (zone), (order)     |
 * | POST /api/custom-item-approval | none: it names no order | custom-item-approval.test.ts: "the approval route" |
 * | GET  /api/working-orders                                | list, by order zone    | "lists only the profile's zones, tables and orders"  |
 * | GET  /api/working-orders/:id                            | order                  | refuses GET /api/working-orders/:id                  |
 * | GET  /api/working-orders/:id/placed                     | order                  | refuses GET /api/working-orders/:id/placed           |
 * | PUT  /api/working-orders/:id                            | order                  | refuses PUT /api/working-orders/:id                  |
 * | PUT  /api/working-orders/:id/invoice-choice             | order                  | refuses PUT .../invoice-choice                       |
 * | PUT  /api/working-orders/:id/receipt-language           | order                  | refuses PUT .../receipt-language                     |
 * | PUT  /api/working-orders/:id/label                      | order                  | refuses PUT .../label                                |
 * | PUT  /api/working-orders/:id/dining                     | order                  | refuses PUT .../dining                               |
 * | DELETE /api/working-orders/:id                          | order                  | refuses DELETE /api/working-orders/:id               |
 * | POST /api/working-orders/:id/place                      | order                  | refuses POST .../place                               |
 * | POST /api/working-orders/:id/rounds                     | order                  | refuses POST .../rounds                              |
 * | POST /api/orders/:id/ready  | recorded or pickup zone | refuses POST /api/orders/:id/<verb>|
 * | GET /api/orders/collection/pause/:id and POST /api/orders/collection/pause | counter zone | refuses both below |
 * | GET  /api/orders/counter-waiting                        | list, by pickup or recorded zone | "lists only the profile's zones, tables and orders"  |
 * | POST /api/orders/:id/collect                            | recorded or pickup zone | refuses POST /api/orders/:id/collect                 |
 * | POST /api/orders/:id/start-now                            | recorded or pickup zone | refuses POST /api/orders/:id/start-now                 |
 * | POST /api/orders/:id/cancel-refunded                    | recorded or pickup zone | refuses POST /api/orders/:id/cancel-refunded         |
 * | POST /api/orders/:id/reprint                            | recorded or pickup zone | refuses POST /api/orders/:id/reprint                 |
 * | GET  /api/sales/:id                                     | order                  | refuses GET /api/sales/:id                           |
 * | GET  /api/sales/:id/receipt                             | order                  | refuses GET /api/sales/:id/receipt                   |
 * | POST /api/sales/:id/receipt/handover                    | order                  | refuses POST .../receipt/handover                    |
 * | POST /api/working-orders/:id/payment-slip              | order                  | refuses POST .../payment-slip                        |
 * | POST /api/sales/:id/receipt/retry                       | order                  | refuses POST .../receipt/retry                       |
 * | GET  /api/sales/:id/deliveries                          | order                  | refuses GET /api/sales/:id/deliveries                |
 * | POST /api/sales/:id/deliveries                          | order                  | refuses POST /api/sales/:id/deliveries               |
 * | POST /api/sales/:id/deliveries/:deliveryId/to-receipt   | order                  | refuses POST .../deliveries/:deliveryId/to-receipt   |
 * | POST /api/sales/:id/deliveries/:deliveryId/retry        | order                  | refuses POST .../deliveries/:deliveryId/retry        |
 * | POST /api/sales/:id/receipt                             | order                  | refuses POST /api/sales/:id/receipt                  |
 * | POST /api/sales/:id/reprint                             | order                  | refuses POST /api/sales/:id/reprint                  |
 * | POST /api/working-orders/:id/split-after-print          | order; body table, inside the write | refuses POST /api/working-orders/:id/split-after-print; table: "refuses Reopen naming a table in another department's zone, filing nothing" |
 * | GET  /api/tables/state, /api/zones                      | list, by table or zone | "lists only the profile's zones, tables and orders"  |
 * | GET  /api/tables/:id/seat-booking                       | table                  | refuses a seating booking read outside the profile's zones |
 * | GET and POST /api/tables/:id/move-booking              | source and target      | refuses to read or move a booking outside the profile's zones |
 * | GET /api/bookings/:id/also-booked | booking and chosen table | till-booking-api.test.ts checks each zone separately |
 * | GET and PATCH /api/bookings/:id, POST /api/bookings/:id/cancel | the booking's table; body table | refuses to read, change or cancel a booking at a table outside the profile's zones; allowed, and one at no table: till-booking-api.test.ts "refuses a table outside the zones, now or chosen" |
 * | POST /api/tables/:id/seat                               | table                  | refuses POST /api/tables/:id/seat                    |
 * | POST /api/tables/:id/seat (withTableIds)                | body tables            | refuses POST /api/tables/:id/seat (other tables)     |
 * | POST /api/tables/:id/move-delivery                      | order, source, target  | refuses POST /api/tables/:id/move-delivery           |
 * | POST /api/tables/:id/warnings/:kind/snooze | table | refuses POST /api/tables/:id/warnings/:kind/snooze |
 * | POST /api/tables/:id/warnings/quiet_table/checked | table | refuses POST /api/tables/:id/warnings/quiet_table/checked |
 * | POST /api/tables/:id/guest-job/pay | table | refuses POST /api/tables/:id/guest-job/pay |
 * | POST /api/tables/:id/guest-job/answer | table | refuses POST /api/tables/:id/guest-job/answer |
 * | POST /api/tables/:id/cleared                            | table                  | refuses POST /api/tables/:id/cleared                 |
 * | POST /api/tables/:id/today/move                         | table                  | refuses POST /api/tables/:id/today/move              |
 * | POST /api/tables/:id/today/rotate                       | table                  | refuses POST /api/tables/:id/today/rotate            |
 * | POST /api/tables/:id/today/take-off                     | table                  | refuses POST /api/tables/:id/today/take-off          |
 * | POST /api/tables/:id/today/put-back                     | table                  | refuses POST /api/tables/:id/today/put-back          |
 * | POST /api/tables/:id/today/place                        | table                  | refuses POST /api/tables/:id/today/place             |
 * | POST /api/tables/:id/today/seats                        | table                  | refuses POST /api/tables/:id/today/seats             |
 * | POST /api/tables/:id/today/back                         | table                  | refuses POST /api/tables/:id/today/back              |
 * | POST /api/tables/:id/today/mark-moved                   | table                  | refuses POST /api/tables/:id/today/mark-moved        |
 * | POST /api/tables/:id/today/leave-here                   | table                  | refuses POST /api/tables/:id/today/leave-here        |
 * | POST /api/tables/:id/today/merge                        | table; body target     | refuses .../today/merge (table), (target)            |
 * | POST /api/tables/:id/today/split-off                    | table; body parts      | refuses .../today/split-off (table), (part)          |
 * | POST /api/tables/:id/today/name                         | table                  | refuses POST /api/tables/:id/today/name              |
 * | POST /api/zones/:id/today/reset                         | path zone              | refuses POST /api/zones/:id/today/reset              |
 * | POST /api/zones/:id/today/update-layout                 | path zone              | refuses POST /api/zones/:id/today/update-layout      |
 * | POST /api/parties/:id/finish/preview | party | refuses POST /api/parties/:id/finish/preview |
 * | POST /api/parties/:id/finish | party | refuses POST /api/parties/:id/finish |
 * | POST /api/parties/:id/bill-request                      | party                  | refuses POST /api/parties/:id/bill-request           |
 * | PUT  /api/parties/:id/name                              | party                  | refuses PUT /api/parties/:id/name                    |
 * | POST /api/parties/:id/bills                             | party                  | refuses POST /api/parties/:id/bills                  |
 * | PUT  /api/parties/:id/guests                            | party                  | refuses PUT /api/parties/:id/guests                  |
 * | POST /api/parties/:id/move, /join                       | party; body table      | refuses POST /api/parties/:id/<move|join> (party), (table) |
 * | POST /api/parties/:id/split-table                       | party; each bill of the selection | refuses POST /api/parties/:id/split-table, (whole bill), (loose source) |
 * | GET  /api/parties/:id/bills|groups|current-orders|drafts | party                  | refuses GET /api/parties/:id/<read>                  |
 * | POST /api/parties/:id/groups                            | party                  | refuses POST /api/parties/:id/groups                 |
 * | POST /api/parties/:id/groups/:gid/fire|ready|served|snooze|unsnooze | party | refuses POST /api/parties/:id/groups/:gid/<verb>  |
 * | POST /api/parties/:id/served, /unserved                 | party                  | refuses POST /api/parties/:id/<served|unserved>      |
 * | PUT  /api/parties/:id/groups/order                      | party                  | refuses PUT /api/parties/:id/groups/order            |
 * | POST /api/parties/:id/groups/move, /groups/split-line, /groups/fire-line | party                  | refuses POST /api/parties/:id/groups/<move|split-line> |
 * | POST /api/parties/:id/drafts/custom-item | party | refuses POST /api/parties/:id/drafts/custom-item |
 * | PUT  /api/parties/:id/drafts                            | party                  | refuses PUT /api/parties/:id/drafts                  |
 * | GET  /api/parties/:id/split-sources                     | party                  | refuses GET /api/parties/:id/split-sources           |
 * | GET  /api/parties/:id/bills/:billId/draft-preview       | party                  | refuses GET /api/parties/:id/bills/:billId/draft-preview |
 * | POST /api/parties/:id/bills/:billId/draft-preview       | party, before the body's shape and lines | refuses POST /api/parties/:id/bills/:billId/draft-preview; "lets the Deli quote lines on its own bill..."; "checks a quote's zone before its body's shape" |
 * | GET /api/parties/:id/lines/:lineId/cancellation; POST /api/parties/:id/lines/:lineId/cancel-item | party, current profile inside the transaction | line-cancel-api.test.ts: "checks the party zone for %s and admits it once allowed" |
 * | POST /api/parties/:id/cancel-items | party, current profile inside the transaction | cancel-items-api.test.ts: "refuses a table outside the device's zones, and admits it once allowed" |
 * | GET /api/working-orders/:id/lines/:lineId/cancellation; POST /api/working-orders/:id/lines/:lineId/cancel-item | bill, current profile inside the transaction | line-cancel-api.test.ts: "checks Counter take-orders, admission and zone for %s before acting" |
 * | GET /api/make-now/cancellations | retained line's bill or the void event's source bill, current profile inside the transaction | line-cancel-api.test.ts: "returns only visible full voids for Make now" |
 * | POST /api/parties/:id/drafts/:did/discard | party | own refusing row below; allowed: draft-discard.test.ts |
 * | POST /api/parties/:id/drafts/:did/take-over, /submit, /split | party                  | refuses POST /api/parties/:id/drafts/:did/<verb>     |
 * | POST /api/parties/:id/bills/:billId/recall              | party                  | refuses POST /api/parties/:id/bills/:billId/recall   |
 * | POST /api/parties/:id/bills/:billId/link                | party                  | refuses POST /api/parties/:id/bills/:billId/link     |
 * | POST /api/parties/:id/unpaid-departure                  | party                  | refuses POST /api/parties/:id/unpaid-departure       |
 * | GET /api/bills/:id/close-without-paying                 | bill                   | refuses GET /api/bills/:id/close-without-paying      |
 * | POST /api/bills/:id/close-without-paying                | bill                   | refuses POST /api/bills/:id/close-without-paying     |
 * | POST /api/parties/:id/end-meal                          | party                  | refuses POST /api/parties/:id/end-meal               |
 * | GET  /api/working-orders/:id/lines                      | order or paid transfer’s current serving zone | refuses GET /api/working-orders/:id/lines and department-transfer-api.test.ts paid cases |
 * | POST /api/working-orders/:id/lines/move-station         | recorded or pickup zone | refuses POST .../lines/move-station                  |
 * | PUT  /api/working-orders/:id/lines/:lineNo              | order                  | refuses PUT .../lines/:lineNo                        |
 * | PATCH /api/working-orders/:id/lines/:lineNo/course      | order                  | refuses PATCH .../lines/:lineNo/course               |
 * | POST /api/working-orders/:id/lines/send        | order                  | refuses POST .../lines/send                 |
 * | POST /api/working-orders/:id/department-transfers         | order source zone       | department-transfer-api.test.ts: refuses a source zone outside the sender profile |
 * | POST /api/department-transfers/:id/withdraw               | request's source tab    | department-transfer-api.test.ts: refuses withdrawal outside the sender zone |
 * | POST /api/department-transfers/:id/allergy-preview        | destination table       | department-transfer-api.test.ts: seats a parked Counter order |
 * | POST /api/department-transfers/:id/accept                 | body destination zone   | department-transfer-api.test.ts: refuses a receiving zone outside the designated profile |
 * | POST /api/department-transfers/:id/decline                | designated desk's department | department-transfer-api.test.ts: refuses decline from an undesignated profile in the destination |
 * | POST /api/bills/:id/merge                               | order; body order      | refuses POST /api/bills/:id/merge (into), (from)     |
 * | POST /api/bills/:id/close                               | order                  | refuses POST /api/bills/:id/close                    |
 * | PUT  /api/bills/:id/name | bill's party; order when it has none | refuses PUT /api/bills/:id/name, (no number); "naming a paid bill after a party merge" |
 * | POST /api/bills/:id/move-dishes                         | order; body order/table | refuses POST /api/bills/:id/move-dishes (from), (to), (table) |
 * | POST /api/bills/:id/move                                | order; body table/zone; party when a paid bill's move finishes its table | refuses POST /api/bills/:id/move (bill), (table), (counter); move-paid-bill.test.ts: "needs the table's own zone only when the move finishes the table" |
 * | GET  /api/working-orders/:id/payments                   | order                  | refuses GET /api/working-orders/:id/payments         |
 * | POST /api/working-orders/:id/payments/preview           | order                  | refuses POST .../payments/preview                    |
 * | POST /api/working-orders/:id/payments                   | order; basket zone     | refuses POST …/payments and …/payments (basket zone)  |
 * | POST /api/working-orders/:id/guest-split                | order                  | refuses POST .../guest-split                         |
 * | POST /api/working-orders/:id/refunds/:refundId/check, /count | order | refuses POST .../refunds/:refundId/check and /count |
 * | POST /api/working-orders/:id/payments/:paymentId/refunds| order                  | refuses POST .../payments/:paymentId/refunds         |
 * | POST /api/working-orders/:id/item-payments, /preview    | order                  | refuses POST .../item-payments, /preview             |
 * | POST /api/working-orders/:id/overpaid/keep-as-tip       | order                  | refuses POST .../overpaid/keep-as-tip                |
 * | POST /api/working-orders/:id/use-tip                    | order                  | refuses POST .../use-tip                             |
 * | POST /api/working-orders/:id/booking-payments           | order                  | refuses POST .../booking-payments                    |
 * | POST /api/working-orders/:id/close-deferred          | order, inside the write | refuses POST .../close-deferred                  |
 * | GET  /api/working-orders/:id/deferred-closure           | order                  | refuses GET .../deferred-closure                     |
 * | POST /api/working-orders/:id/copied-bill-answer      | order, inside the write | refuses POST .../copied-bill-answer              |
 * | POST /api/working-orders/:id/reopen                     | order, inside the write | refuses POST /api/working-orders/:id/reopen      |
 * | GET  /api/working-orders/:id/reopening                  | order                  | reopened-bill-read.test.ts: "cannot read or reopen another zone's bill, and still can its own" |
 * | POST /api/working-orders/:id/close-reopened             | order, inside the write | refuses POST .../close-reopened                  |
 * | POST /api/working-orders/:id/adjustments, /preview      | order                  | refuses POST .../adjustments, /preview               |
 * | DELETE /api/working-orders/:id/discounts/:discountId    | order                  | refuses DELETE .../discounts/:discountId; "lets the Deli remove a discount on its own order" |
 * | POST /api/working-orders/:id/take-offs/:recordId/put-back | order                | refuses POST .../take-offs/:recordId/put-back        |
 * | GET  /api/invoices/lookup                               | list, by order zone    | "shows a Deli invoice to the Deli ...", "fills ... twenty Deli invoices ..." |
 * | POST /api/device/orders/:id/ready | order, against the device's pass zones | refuses the display's POST /api/device/orders/:id/<verb> |
 * | POST /api/device/parties/:id/groups/:gid/ready | party, against the device's pass zones | refuses the display's POST /api/device/parties/:id/groups/:gid/<verb> |
 * | POST /api/device/pass-screen/release | party's zone, or bill's recorded or pickup zone | "A773 pass release" below |
 *
 * The invoice lookup searches the customer's legal name as well as numbers, so it is filtered like
 * the other lists, reading on past the rows it hides until a page of twenty shows.
 *
 * A kitchen display's pass levers (`/api/device/...`) read the order's or the party's zone as its
 * pass board does and check it against the zones of the device's pass screen, not a zone of the
 * profile: a zone outside them, or no zone on a pass with a zone list, is refused
 * `kitchen_screen.zone_not_allowed`.
 *
 * Where the check runs: first inside the route's own transaction, except where the route's work
 * runs in a helper that opens its own transaction — POST
 * `/api/working-orders`, GET, PUT and DELETE `/api/working-orders/:id`, `/placed`,
 * `/invoice-choice`, `/receipt-language`, `/place`, `/rounds`, `/collect`, `/split-after-print`,
 * `/api/sales/:id/receipt`, `/reprint` and the four bill-payment routes — where it reads just
 * before, outside any transaction. `/split-after-print` checks a table its body names inside its
 * write.
 *
 * Not zone-gated: `GET /api/adjustment-approvers?permission=venue.configure`, `GET /api/stations/:stationId/today`,
 * `PUT /api/stations/:stationId/today` name no zone; the session, staff, till, locale and product
 * reads; the kitchen's `/api/device/station-screen`, `/api/device/station-watch-board`, notice, ticket-item and
 * `/api/device/working-orders/:id/lines/move-station` routes, scoped by the device's station screen
 * ("a kitchen display" below; for the move route, "refuses a dish at a station the screen does not
 * work, and moves nothing" in `apps/server/src/device-api.station-move.test.ts`);
 * `/api/device/stations`, which needs a station screen and lists every active station;
 * `/api/device/pass-board` and `/api/device/pass-monitor-board`, scoped by the device's pass
 * screen or pass monitor ("A773 pass board" below); `GET /api/kitchen/entry-counts` uses that
 * scope or the station screen's offered stations (till-api.expo-board.test.ts).
 * `PUT /api/device/kitchen-screen-display` is
 * scoped by the pass screen or pass monitor it names; the till's All stations
 * board `/api/expo/board` ("A773 pass board: all stations" in `till-api.expo-board.test.ts`)
 * `/api/ticket-items/:id/advance`, which checks the session and that the dish is still at the
 * station the request names;
 * the drawer open, entry and close routes, which use the device's assigned drawer
 * (`drawer-close-api.test.ts` covers continuing a count on another assigned till and refusing a
 * count or entry for a different drawer), the refund drawer, authorizer and reason lists and
 * `GET/PUT /api/device/equipment`, which name no zone.
 */

const suite = useVenueDb({
  migrations: migrationOptionsFor(manifestSets(), null),
  resetPerTest: false,
  timeoutMs: 120_000,
});

const noopLog: Logger = () => {};

/** What the lookup routes hand their lookup for a session on `profileId`. */
const lookupScope = (tx: Transaction, profileId: string) => orderZoneCondition(tx, profileId);

interface Fixtures {
  /** Restaurant: the provisioned department, with the counter, tables and bar zones. */
  bar: string;
  counter: string;
  restTables: string;
  /** Deli: a department of its own. */
  deliCounter: string;
  deliTables: string;
  /** A Deli open counter order with one line, a Deli table with a seated party and a round. */
  deliOrder: string;
  deliTable: string;
  deliParty: string;
  deliTab: string;
  /** The same, in the Restaurant. */
  restOrder: string;
  restTable: string;
  restFreeTable: string;
  restParty: string;
  restTab: string;
  /** A Deli menu's item, also offered in the bar. */
  deliSpecial: string;
  deliItem: string;
  /** The Deli tables zone's offer of the product the Deli round orders. */
  deliTablesItem: string;
}

let v: PartyVenue;
let app: Hono;
let f: Fixtures;
let restaurantProfile: string;
let deliProfile: string;
/** Anna on a till whose profile is the Restaurant's, starting at the bar. */
let restaurant: string;
/** Anna on a till whose profile has no department row. */
let plain: string;
/** Anna on a till whose profile is the Deli's, starting at the Deli counter. */
let deli: string;
let personId: string;

async function signIn(profileId: string): Promise<string> {
  const device = await enrolDeviceForTest(suite.db, v.cfg, {
    name: `Till ${randomUUID()}`,
    profileId,
  });
  const login = await app.request("/api/session", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: `${DEVICE_COOKIE}=${device.deviceId}.${device.token}`,
    },
    body: JSON.stringify({ personId, pin: "5555" }),
  });
  expect(login.status).toBe(200);
  return `${login.headers.get("set-cookie")!.split(";")[0]!}; ${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
}

/** The device a {@link signIn} cookie names. */
function deviceOf(cookie: string): string {
  return cookie.split(`${DEVICE_COOKIE}=`)[1]!.split(".")[0]!;
}

async function profile(): Promise<string> {
  const [row] = await seedDeviceProfiles(suite.db, {
    name: `Till ${randomUUID()}`,
    formFactor: "pos",
    capabilities: [...CAPABILITY_FLAGS],
  });
  return row!.id;
}

async function departmentOf(tx: Transaction, zoneId: string): Promise<string> {
  const [row] = await tx
    .select({ departmentId: floorZones.departmentId })
    .from(floorZones)
    .where(eq(floorZones.id, zoneId));
  return row!.departmentId;
}

async function seatWithRound(tableId: string, menuItemId: string) {
  const seated = await seat(v, tableId);
  await inTx(v, (tx) =>
    placeGroups(tx, v.cfg, seated.partyId, {
      groups: [{ lines: [{ menuItemId, quantity: "1" }], release: "hold" }],
      operatorId: OPERATOR,
    }),
  );
  return seated;
}

async function park(zoneId: string, menuItemId: string): Promise<string> {
  const id = randomUUID();
  await parkOrder({ db: suite.db }, v.cfg, {
    id,
    lines: [{ menuItemId, quantity: "1" }],
    zoneId,
    operatorId: OPERATOR,
  });
  return id;
}

const guestRing = { current: { version: 1, key: Buffer.alloc(32, 7) } };
beforeAll(async () => {
  v = await setupPartyVenue(suite.db);
  app = new Hono();
  mountTillApi(
    app,
    {
      admission: testTradingAdmission(),
      db: suite.db,
      backend: v.backend,
      clock: v.clock,
      guestRing,
      tableRemovals: enabledTableRemovals(ALL_MODULES),
      cfg: v.cfg,
      floorAnnotators: enabledFloorAnnotators(ALL_MODULES),
      customerBookings: enabledCustomerBookings(ALL_MODULES),
      secureCookies: false,
      venueLocale: v.cfg.locale,
      cardProvider: new SimulatorPaymentProvider(suite.db),
    },
    noopLog,
  );
  mountDeviceApi(
    app,
    { db: suite.db, cfg: v.cfg, secureCookies: false, pairingMode: createPairingMode() },
    noopLog,
  );
  const zones = await inTx(v, async (tx) => {
    const restaurantId = await departmentOf(tx, v.tables.zoneId);
    const bar = await createServiceZone(tx, { name: "Bar", departmentId: restaurantId });
    await configureZone(tx, {
      zoneId: bar.id,
      departmentId: restaurantId,
      orderStart: "counter",
    });
    const deli = await createDepartment(tx, { name: "Deli" });
    const deliCounter = await createServiceZone(tx, {
      name: "Deli counter",
      departmentId: deli.id,
    });
    const deliTables = await createServiceZone(tx, {
      name: "Deli tables",
      departmentId: deli.id,
    });
    const barOffers = await offerProducts(tx, { zone: { zoneId: bar.id } });
    const deliCounterOffers = await offerProducts(tx, {
      zone: { zoneId: deliCounter.id },
      orderStart: "counter",
    });
    const deliTablesOffers = await offerProducts(tx, {
      zone: { zoneId: deliTables.id },
      orderStart: "table",
    });
    // A menu the Deli sells from, offered in the bar as well.
    const specials = await createMenu(tx, { name: "Deli specials" });
    const pastrami = await createProduct(tx, {
      categoryId: null,
      name: "Pastrami",
      pricingUnit: "each",
      unitPrice: "9.00",
    });
    const special = await addProductToMenu(tx, { menuId: specials.id, productId: pastrami.id });
    await publishWorkingMenu(tx, specials.id);
    await offerMenuThroughZone(tx, deliCounter.id, specials.id);
    await offerMenuThroughZone(tx, bar.id, specials.id);
    const deliTable = await createTable(tx, { label: "D1", zoneId: deliTables.id });
    return {
      bar: bar.id,
      deliCounter: deliCounter.id,
      deliTables: deliTables.id,
      deliTable: deliTable.id,
      deliItem: deliCounterOffers.offerFor(v.productId("Water")),
      deliTablesItem: deliTablesOffers.offerFor(v.productId("Water")),
      barItem: barOffers.offerFor(v.productId("Water")),
      deliSpecial: special.id,
    };
  });
  const deliSeated = await seatWithRound(zones.deliTable, zones.deliTablesItem);
  const restTable = await v.table("R1");
  const restSeated = await seatWithRound(restTable, v.item("Water"));
  f = {
    bar: zones.bar,
    counter: v.counter.zoneId,
    restTables: v.tables.zoneId,
    deliCounter: zones.deliCounter,
    deliTables: zones.deliTables,
    deliOrder: await park(zones.deliCounter, zones.deliItem),
    deliTable: zones.deliTable,
    deliParty: deliSeated.partyId,
    deliTab: deliSeated.tabId,
    restOrder: await park(zones.bar, zones.barItem),
    restTable,
    restFreeTable: await v.table("R2"),
    restParty: restSeated.partyId,
    restTab: restSeated.tabId,
    deliSpecial: zones.deliSpecial,
    deliItem: zones.deliItem,
    deliTablesItem: zones.deliTablesItem,
  };
  const [person] = await seedPersons(suite.db, {
    displayName: "Anna",
    pinHash: hashPin("5555"),
    role: "admin",
  });
  personId = person!.id;
  restaurantProfile = await profile();
  await inTx(v, async (tx) =>
    setProfileServiceAccess(tx, restaurantProfile, {
      departmentId: await departmentOf(tx, v.tables.zoneId),
      allowedZoneIds: null,
      startingZoneId: f.bar,
    }),
  );
  restaurant = await signIn(restaurantProfile);
  plain = await signIn(await profile());
  deliProfile = await profile();
  await inTx(v, async (tx) =>
    setProfileServiceAccess(tx, deliProfile, {
      departmentId: await departmentOf(tx, f.deliCounter),
      allowedZoneIds: null,
      startingZoneId: f.deliCounter,
    }),
  );
  deli = await signIn(deliProfile);
}, 120_000);

async function send(
  cookie: string,
  method: string,
  path: string,
  body?: unknown,
): Promise<{
  status: number;
  body: { error?: { code: string } } & Record<string, unknown>;
}> {
  const response = await app.request(path, {
    method,
    headers: { cookie, ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const text = await response.text();
  return { status: response.status, body: text === "" ? {} : JSON.parse(text) };
}

const notAllowed = (zoneId: string) => ({
  status: 403,
  body: { error: { code: "service_zone.not_allowed", params: { zoneId } } },
});

type Row = readonly [
  name: string,
  method: string,
  path: (f: Fixtures) => string,
  body: ((f: Fixtures) => unknown) | undefined,
  zone: (f: Fixtures) => string,
];

const id = randomUUID();
const deliOrderZone = (x: Fixtures) => x.deliCounter;
const deliTableZone = (x: Fixtures) => x.deliTables;
const adjustment = () => ({
  submissionId: randomUUID(),
  expectedRevision: 0,
  action: ADJUSTMENT_ACTIONS[0],
  lineId: null,
  reasonId: randomUUID(),
});
const saleLines = (x: Fixtures) => [{ menuItemId: x.deliItem, quantity: "1" }];

const ROUTES: readonly Row[] = [
  [
    "GET /api/service-zones/:zoneId/offers",
    "GET",
    (x) => `/api/service-zones/${x.deliCounter}/offers`,
    undefined,
    deliOrderZone,
  ],
  [
    "GET /api/menu-state?zoneId",
    "GET",
    (x) => `/api/menu-state?zoneId=${x.deliCounter}`,
    undefined,
    deliOrderZone,
  ],
  [
    "GET /api/last-orders (zone)",
    "GET",
    (x) => `/api/last-orders?zoneId=${x.deliCounter}`,
    undefined,
    deliOrderZone,
  ],
  [
    "GET /api/last-orders (bill)",
    "GET",
    (x) => `/api/last-orders?zoneId=${x.bar}&billId=${x.deliOrder}`,
    undefined,
    deliOrderZone,
  ],
  [
    "GET /api/invoice-delivery-options (order)",
    "GET",
    (x) => `/api/invoice-delivery-options?orderId=${x.deliOrder}`,
    undefined,
    deliOrderZone,
  ],
  [
    "GET /api/invoice-delivery-options (zone)",
    "GET",
    (x) => `/api/invoice-delivery-options?orderId=${id}&zoneId=${x.deliCounter}`,
    undefined,
    deliOrderZone,
  ],
  [
    "POST /api/sale-preview (zone)",
    "POST",
    () => "/api/sale-preview",
    (x) => ({ step: "pay", lines: saleLines(x), zoneId: x.deliCounter }),
    deliOrderZone,
  ],
  [
    "POST /api/sale-preview (order)",
    "POST",
    () => "/api/sale-preview",
    (x) => ({ step: "edit", lines: [], workingOrderId: x.deliOrder }),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders (zone)",
    "POST",
    () => "/api/working-orders",
    (x) => ({ dining: "eat_in", id: randomUUID(), lines: saleLines(x), zoneId: x.deliCounter }),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders (order)",
    "POST",
    () => "/api/working-orders",
    (x) => ({ dining: "eat_in", id: x.deliOrder, lines: saleLines(x) }),
    deliOrderZone,
  ],
  [
    "GET /api/working-orders/:id",
    "GET",
    (x) => `/api/working-orders/${x.deliOrder}`,
    undefined,
    deliOrderZone,
  ],
  [
    "GET /api/working-orders/:id/placed",
    "GET",
    (x) => `/api/working-orders/${x.deliOrder}/placed`,
    undefined,
    deliOrderZone,
  ],
  [
    "PUT /api/working-orders/:id",
    "PUT",
    (x) => `/api/working-orders/${x.deliOrder}`,
    () => ({ dining: "eat_in" }),
    deliOrderZone,
  ],
  [
    "PUT /api/working-orders/:id/invoice-choice",
    "PUT",
    (x) => `/api/working-orders/${x.deliOrder}/invoice-choice`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "PUT /api/working-orders/:id/receipt-language",
    "PUT",
    (x) => `/api/working-orders/${x.deliOrder}/receipt-language`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "PUT /api/working-orders/:id/label",
    "PUT",
    (x) => `/api/working-orders/${x.deliOrder}/label`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "PUT /api/working-orders/:id/dining",
    "PUT",
    (x) => `/api/working-orders/${x.deliOrder}/dining`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "DELETE /api/working-orders/:id",
    "DELETE",
    (x) => `/api/working-orders/${x.deliOrder}`,
    undefined,
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/place",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/place`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/rounds",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/rounds`,
    () => ({}),
    deliOrderZone,
  ],
  ...(["ready"] as const).map((verb): Row => [
    `POST /api/orders/:id/${verb}`,
    "POST",
    (x) => `/api/orders/${x.deliOrder}/${verb}`,
    () => ({}),
    deliOrderZone,
  ]),
  [
    "POST /api/orders/:id/collect",
    "POST",
    (x) => `/api/orders/${x.deliOrder}/collect`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/orders/:id/start-now",
    "POST",
    (x) => `/api/orders/${x.deliOrder}/start-now`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/orders/:id/cancel-refunded",
    "POST",
    (x) => `/api/orders/${x.deliOrder}/cancel-refunded`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "GET /api/orders/collection/pause/:id",
    "GET",
    (x) => `/api/orders/collection/pause/${x.deliCounter}`,
    undefined,
    deliOrderZone,
  ],
  [
    "POST /api/orders/collection/pause",
    "POST",
    () => "/api/orders/collection/pause",
    (x) => ({ zoneId: x.deliCounter, minutes: 15 }),
    deliOrderZone,
  ],
  [
    "POST /api/orders/:id/reprint",
    "POST",
    (x) => `/api/orders/${x.deliOrder}/reprint`,
    () => ({}),
    deliOrderZone,
  ],
  ["GET /api/sales/:id", "GET", (x) => `/api/sales/${x.deliOrder}`, undefined, deliOrderZone],
  [
    "GET /api/sales/:id/receipt",
    "GET",
    (x) => `/api/sales/${x.deliOrder}/receipt`,
    undefined,
    deliOrderZone,
  ],
  [
    "POST /api/sales/:id/receipt/handover",
    "POST",
    (x) => `/api/sales/${x.deliOrder}/receipt/handover`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/payment-slip",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/payment-slip`,
    (x) => ({ paymentId: x.deliOrder }),
    deliOrderZone,
  ],
  [
    "POST /api/sales/:id/receipt/retry",
    "POST",
    (x) => `/api/sales/${x.deliOrder}/receipt/retry`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "GET /api/sales/:id/deliveries",
    "GET",
    (x) => `/api/sales/${x.deliOrder}/deliveries`,
    undefined,
    deliOrderZone,
  ],
  [
    "POST /api/sales/:id/deliveries",
    "POST",
    (x) => `/api/sales/${x.deliOrder}/deliveries`,
    () => ({ medium: "print", printerId: randomUUID(), requestKey: randomUUID() }),
    deliOrderZone,
  ],
  [
    "POST /api/sales/:id/deliveries (email)",
    "POST",
    (x) => `/api/sales/${x.deliOrder}/deliveries`,
    () => ({ medium: "email", recipient: "customer@example.test", requestKey: randomUUID() }),
    deliOrderZone,
  ],
  [
    "POST /api/sales/:id/deliveries/:deliveryId/to-receipt",
    "POST",
    (x) => `/api/sales/${x.deliOrder}/deliveries/${id}/to-receipt`,
    () => ({ requestKey: randomUUID() }),
    deliOrderZone,
  ],
  [
    "POST /api/sales/:id/deliveries/:deliveryId/retry",
    "POST",
    (x) => `/api/sales/${x.deliOrder}/deliveries/${id}/retry`,
    () => ({ requestKey: randomUUID() }),
    deliOrderZone,
  ],
  [
    "POST /api/sales/:id/receipt",
    "POST",
    (x) => `/api/sales/${x.deliOrder}/receipt`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/sales/:id/reprint",
    "POST",
    (x) => `/api/sales/${x.deliOrder}/reprint`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/split-after-print",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/split-after-print`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/tables/:id/seat",
    "POST",
    (x) => `/api/tables/${x.deliTable}/seat`,
    () => ({}),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/seat (other tables)",
    "POST",
    (x) => `/api/tables/${x.restFreeTable}/seat`,
    (x) => ({ withTableIds: [x.deliTable] }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/warnings/:kind/snooze",
    "POST",
    (x) => `/api/tables/${x.deliTable}/warnings/no_order_yet/snooze`,
    (x) => ({ partyId: x.deliParty, dueAt: new Date().toISOString() }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/warnings/quiet_table/checked",
    "POST",
    (x) => `/api/tables/${x.deliTable}/warnings/quiet_table/checked`,
    (x) => ({ partyId: x.deliParty, dueAt: new Date().toISOString() }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/move-delivery (order)",
    "POST",
    (x) => `/api/tables/${x.restFreeTable}/move-delivery`,
    (x) => ({ orderId: x.deliOrder, targetId: x.restFreeTable }),
    deliOrderZone,
  ],
  [
    "POST /api/tables/:id/move-delivery (source)",
    "POST",
    (x) => `/api/tables/${x.deliTable}/move-delivery`,
    (x) => ({ orderId: id, targetId: x.restFreeTable }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/move-delivery (destination)",
    "POST",
    (x) => `/api/tables/${x.restFreeTable}/move-delivery`,
    (x) => ({ orderId: id, targetId: x.deliTable }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/guest-job/pay",
    "POST",
    (x) => `/api/tables/${x.deliTable}/guest-job/pay`,
    () => ({ submissionId: id }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/guest-job/answer",
    "POST",
    (x) => `/api/tables/${x.deliTable}/guest-job/answer`,
    () => ({ kind: "calling", dueAt: new Date().toISOString() }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/cleared",
    "POST",
    (x) => `/api/tables/${x.deliTable}/cleared`,
    () => ({}),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/today/move",
    "POST",
    (x) => `/api/tables/${x.deliTable}/today/move`,
    () => ({ x: 1, y: 1, zoneRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/today/rotate",
    "POST",
    (x) => `/api/tables/${x.deliTable}/today/rotate`,
    () => ({ zoneRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/today/take-off",
    "POST",
    (x) => `/api/tables/${x.deliTable}/today/take-off`,
    () => ({ zoneRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/today/put-back",
    "POST",
    (x) => `/api/tables/${x.deliTable}/today/put-back`,
    () => ({ zoneRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/today/place",
    "POST",
    (x) => `/api/tables/${x.deliTable}/today/place`,
    () => ({ x: 1, y: 1, zoneRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/today/seats",
    "POST",
    (x) => `/api/tables/${x.deliTable}/today/seats`,
    () => ({ seats: 2, zoneRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/today/back",
    "POST",
    (x) => `/api/tables/${x.deliTable}/today/back`,
    () => ({ zoneRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/today/mark-moved",
    "POST",
    (x) => `/api/tables/${x.deliTable}/today/mark-moved`,
    () => ({ zoneRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/today/leave-here",
    "POST",
    (x) => `/api/tables/${x.deliTable}/today/leave-here`,
    () => ({ zoneRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/today/merge (table)",
    "POST",
    (x) => `/api/tables/${x.deliTable}/today/merge`,
    (x) => ({ targetId: x.restFreeTable, side: "right", zoneRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/today/merge (target)",
    "POST",
    (x) => `/api/tables/${x.restFreeTable}/today/merge`,
    (x) => ({ targetId: x.deliTable, side: "right", zoneRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/today/split-off (table)",
    "POST",
    (x) => `/api/tables/${x.deliTable}/today/split-off`,
    (x) => ({ expectedParties: [], partIds: [x.restFreeTable], zoneRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/today/split-off (part)",
    "POST",
    (x) => `/api/tables/${x.restFreeTable}/today/split-off`,
    (x) => ({ expectedParties: [], partIds: [x.deliTable], zoneRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/tables/:id/today/name",
    "POST",
    (x) => `/api/tables/${x.deliTable}/today/name`,
    () => ({ name: "x", zoneRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/zones/:id/today/reset",
    "POST",
    (x) => `/api/zones/${x.deliTables}/today/reset`,
    () => ({ zoneRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/zones/:id/today/update-layout",
    "POST",
    (x) => `/api/zones/${x.deliTables}/today/update-layout`,
    () => ({ zoneRevision: 0, setId: randomUUID(), layoutRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/parties/:id/finish",
    "POST",
    (x) => `/api/parties/${x.deliParty}/finish`,
    () => ({ expectedPartyRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/parties/:id/finish/preview",
    "POST",
    (x) => `/api/parties/${x.deliParty}/finish/preview`,
    () => ({ expectedPartyRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/parties/:id/bill-request",
    "POST",
    (x) => `/api/parties/${x.deliParty}/bill-request`,
    () => ({ submissionId: randomUUID(), expectedPartyRevision: 0, requested: true }),
    deliTableZone,
  ],
  [
    "PUT /api/parties/:id/name",
    "PUT",
    (x) => `/api/parties/${x.deliParty}/name`,
    () => ({ name: "Renamed", expectedPartyRevision: 0 }),
    deliTableZone,
  ],
  [
    "POST /api/parties/:id/bills",
    "POST",
    (x) => `/api/parties/${x.deliParty}/bills`,
    () => ({ expectedPartyRevision: 0 }),
    deliTableZone,
  ],
  [
    "PUT /api/bills/:id/name",
    "PUT",
    (x) => `/api/bills/${x.deliTab}/name`,
    (x) => ({
      name: "Ann",
      expectedPartyRevision: 0,
      expectedEdit: { billId: x.deliTab, editorVersion: 0, draftId: null, draftRevision: null },
    }),
    deliTableZone,
  ],
  [
    "PUT /api/bills/:id/name (no number)",
    "PUT",
    (x) => `/api/bills/${x.deliOrder}/name`,
    (x) => ({
      name: "Ann",
      expectedPartyRevision: 0,
      expectedEdit: { billId: x.deliOrder, editorVersion: 0, draftId: null, draftRevision: null },
    }),
    deliOrderZone,
  ],
  [
    "PUT /api/parties/:id/guests",
    "PUT",
    (x) => `/api/parties/${x.deliParty}/guests`,
    () => ({ guestCount: 4, expectedPartyRevision: 0 }),
    deliTableZone,
  ],
  ...(["move", "join"] as const).flatMap((verb): Row[] => [
    [
      `POST /api/parties/:id/${verb} (party)`,
      "POST",
      (x) => `/api/parties/${x.deliParty}/${verb}`,
      (x) => ({
        [verb === "move" ? "toTableId" : "tableId"]: x.restFreeTable,
        expectedPartyRevision: 0,
        expectedEdits: [
          { billId: x.deliTab, editorVersion: 0, draftId: null, draftRevision: null },
        ],
      }),
      deliTableZone,
    ],
    [
      `POST /api/parties/:id/${verb} (table)`,
      "POST",
      (x) => `/api/parties/${x.restParty}/${verb}`,
      (x) => ({
        [verb === "move" ? "toTableId" : "tableId"]: x.deliTable,
        expectedPartyRevision: 0,
        expectedEdits: [x.restTab, x.deliTab]
          .sort()
          .map((billId) => ({ billId, editorVersion: 0, draftId: null, draftRevision: null })),
      }),
      deliTableZone,
    ],
  ]),
  [
    "POST /api/parties/:id/split-table",
    "POST",
    (x) => `/api/parties/${x.deliParty}/split-table`,
    (x) => ({
      tableId: x.deliTable,
      selection: oneBill(null),
      expectedPartyRevision: 0,
      expectedEdits: [],
    }),
    deliTableZone,
  ],
  [
    "POST /api/parties/:id/split-table (whole bill)",
    "POST",
    (x) => `/api/parties/${x.restParty}/split-table`,
    (x) => ({
      tableId: x.restTable,
      selection: { wholeBillIds: [x.deliTab], loose: [] },
      expectedPartyRevision: 0,
      expectedEdits: [],
    }),
    deliTableZone,
  ],
  [
    "POST /api/parties/:id/split-table (loose source)",
    "POST",
    (x) => `/api/parties/${x.restParty}/split-table`,
    (x) => ({
      tableId: x.restTable,
      selection: { wholeBillIds: [], loose: [{ billId: x.deliTab, lineIds: [id] }] },
      expectedPartyRevision: 0,
      expectedEdits: [],
    }),
    deliTableZone,
  ],
  ...(["bills", "groups", "current-orders", "drafts"] as const).map((read): Row => [
    `GET /api/parties/:id/${read}`,
    "GET",
    (x) => `/api/parties/${x.deliParty}/${read}`,
    undefined,
    deliTableZone,
  ]),
  [
    "POST /api/parties/:id/groups",
    "POST",
    (x) => `/api/parties/${x.deliParty}/groups`,
    (x) => ({
      submissionId: randomUUID(),
      expectedPartyRevision: 0,
      groups: [],
      expectedEdit: { billId: x.deliTab, editorVersion: 0, draftId: null, draftRevision: null },
    }),
    deliTableZone,
  ],
  ...(["fire", "ready", "served", "snooze", "unsnooze"] as const).map((verb): Row => [
    `POST /api/parties/:id/groups/:gid/${verb}`,
    "POST",
    (x) => `/api/parties/${x.deliParty}/groups/${id}/${verb}`,
    () => ({ submissionId: randomUUID(), expectedPartyRevision: 0, minutes: 5 }),
    deliTableZone,
  ]),
  ...(["served", "unserved"] as const).map((verb): Row => [
    `POST /api/parties/:id/${verb}`,
    "POST",
    (x) => `/api/parties/${x.deliParty}/${verb}`,
    () => ({ submissionId: randomUUID(), expectedPartyRevision: 0, items: [] }),
    deliTableZone,
  ]),
  [
    "PUT /api/parties/:id/groups/order",
    "PUT",
    (x) => `/api/parties/${x.deliParty}/groups/order`,
    () => ({ submissionId: randomUUID(), expectedPartyRevision: 0, heldGroupIds: [] }),
    deliTableZone,
  ],
  [
    "POST /api/parties/:id/groups/fire-line",
    "POST",
    (x) => `/api/parties/${x.deliParty}/groups/fire-line`,
    () => ({ submissionId: randomUUID(), expectedPartyRevision: 0, lineId: randomUUID() }),
    deliTableZone,
  ],
  [
    "POST /api/parties/:id/groups/split-line",
    "POST",
    (x) => `/api/parties/${x.deliParty}/groups/split-line`,
    () => ({ submissionId: randomUUID(), expectedPartyRevision: 0, lineId: randomUUID() }),
    deliTableZone,
  ],
  [
    "POST /api/parties/:id/groups/move",
    "POST",
    (x) => `/api/parties/${x.deliParty}/groups/move`,
    () => ({ submissionId: randomUUID(), expectedPartyRevision: 0, moves: [], target: "new" }),
    deliTableZone,
  ],
  [
    "POST /api/parties/:id/drafts/custom-item",
    "POST",
    (x) => `/api/parties/${x.deliParty}/drafts/custom-item`,
    (x) => ({
      billId: x.deliTab,
      submissionId: randomUUID(),
      expectedEdit: { billId: x.deliTab, editorVersion: 0, draftId: null, draftRevision: null },
      custom: { name: "Flowers", unitPriceGross: "5.00", takeawayRateBp: null },
      makeAt: null,
    }),
    deliTableZone,
  ],
  [
    "PUT /api/parties/:id/drafts",
    "PUT",
    (x) => `/api/parties/${x.deliParty}/drafts`,
    () => ({ draftId: null, revision: 0 }),
    deliTableZone,
  ],
  [
    "GET /api/parties/:id/split-sources",
    "GET",
    (x) => `/api/parties/${x.deliParty}/split-sources`,
    undefined,
    deliTableZone,
  ],
  [
    "GET /api/parties/:id/bills/:billId/draft-preview",
    "GET",
    (x) => `/api/parties/${x.deliParty}/bills/${x.deliTab}/draft-preview`,
    undefined,
    deliTableZone,
  ],
  [
    "POST /api/parties/:id/bills/:billId/draft-preview",
    "POST",
    (x) => `/api/parties/${x.deliParty}/bills/${x.deliTab}/draft-preview`,
    () => ({ lines: [{ id: randomUUID(), menuItemId: "not an id", quantity: "0" }] }),
    deliTableZone,
  ],
  [
    "POST /api/parties/:id/bills/:billId/link",
    "POST",
    (x) => `/api/parties/${x.deliParty}/bills/${x.deliTab}/link`,
    undefined,
    deliTableZone,
  ],
  [
    "POST /api/parties/:id/bills/:billId/recall",
    "POST",
    (x) => `/api/parties/${x.deliParty}/bills/${x.deliTab}/recall`,
    (x) => ({
      submissionId: randomUUID(),
      lineIds: [id],
      expectedBillRevision: 0,
      expectedPartyRevision: 0,
      expectedEdit: { billId: x.deliTab, editorVersion: 0, draftId: null, draftRevision: null },
      line: { menuItemId: id, variantId: null, options: [], extras: [], note: null },
    }),
    deliTableZone,
  ],
  ...(["take-over", "submit", "split"] as const).map((verb): Row => [
    `POST /api/parties/:id/drafts/:did/${verb}`,
    "POST",
    (x) => `/api/parties/${x.deliParty}/drafts/${id}/${verb}`,
    (x) => ({
      expectedEdit: { billId: x.deliTab, editorVersion: 0, draftId: id, draftRevision: 0 },
      submissionId: randomUUID(),
      expectedPartyRevision: 0,
      revision: 0,
      draftRevision: 0,
      groups: [],
      ...(verb === "submit" ? { dining: "eat_in" } : {}),
    }),
    deliTableZone,
  ]),
  [
    "POST /api/parties/:id/drafts/:did/split (table)",
    "POST",
    (x) => `/api/parties/${x.restParty}/drafts/${id}/split`,
    (x) => ({
      expectedEdit: { billId: x.restTab, editorVersion: 0, draftId: id, draftRevision: 0 },
      submissionId: randomUUID(),
      expectedPartyRevision: 0,
      lineIds: [id],
      toTableId: x.deliTable,
      otherPartyId: null,
      expectedEdits: [],
    }),
    deliTableZone,
  ],
  [
    "POST /api/parties/:id/drafts/:did/discard",
    "POST",
    (x) => `/api/parties/${x.deliParty}/drafts/${id}/discard`,
    (x) => ({
      submissionId: randomUUID(),
      revision: 0,
      expectedRevision: 0,
      expectedEdit: { billId: x.deliTab, editorVersion: 0, draftId: id, draftRevision: 0 },
    }),
    deliTableZone,
  ],
  [
    "POST /api/parties/:id/unpaid-departure",
    "POST",
    (x) => `/api/parties/${x.deliParty}/unpaid-departure`,
    (x) => ({ billId: x.deliTab, expectedPartyRevision: 0, reason: "Left" }),
    deliTableZone,
  ],
  [
    "POST /api/parties/:id/end-meal",
    "POST",
    (x) => `/api/parties/${x.deliParty}/end-meal`,
    (x) => ({
      billId: x.deliTab,
      expectedPartyRevision: 0,
      expectedEdits: [],
      submissionId: randomUUID(),
    }),
    deliTableZone,
  ],
  [
    "GET /api/working-orders/:id/lines",
    "GET",
    (x) => `/api/working-orders/${x.deliTab}/lines`,
    undefined,
    deliTableZone,
  ],
  [
    "POST /api/working-orders/:id/lines/move-station",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/lines/move-station`,
    () => ({ submissionId: randomUUID(), lineIds: [id], stationId: id }),
    deliOrderZone,
  ],
  [
    "PUT /api/working-orders/:id/lines/:lineNo",
    "PUT",
    (x) => `/api/working-orders/${x.deliOrder}/lines/1`,
    () => ({ revision: 0 }),
    deliOrderZone,
  ],
  [
    "PATCH /api/working-orders/:id/lines/:lineNo/course",
    "PATCH",
    (x) => `/api/working-orders/${x.deliTab}/lines/1/course`,
    () => ({}),
    deliTableZone,
  ],
  ...(["send"] as const).map((verb): Row => [
    `POST /api/working-orders/:id/lines/${verb}`,
    "POST",
    (x) => `/api/working-orders/${x.deliTab}/lines/${verb}`,
    () => ({}),
    deliTableZone,
  ]),
  [
    "GET /api/bills/:id/close-without-paying",
    "GET",
    (x) => `/api/bills/${x.deliTab}/close-without-paying`,
    undefined,
    deliTableZone,
  ],
  [
    "POST /api/bills/:id/close-without-paying",
    "POST",
    (x) => `/api/bills/${x.deliTab}/close-without-paying`,
    () => ({
      submissionId: randomUUID(),
      ending: "unpaid",
      shown: "",
      expectedPartyRevision: 0,
      expectedEdits: [],
    }),
    deliTableZone,
  ],
  [
    "POST /api/bills/:id/merge (into)",
    "POST",
    (x) => `/api/bills/${x.deliTab}/merge`,
    (x) => ({
      fromBillId: x.restTab,
      expectedEdits: [x.restTab, x.deliTab]
        .sort()
        .map((billId) => ({ billId, editorVersion: 0, draftId: null, draftRevision: null })),
    }),
    deliTableZone,
  ],
  [
    "POST /api/bills/:id/merge (from)",
    "POST",
    (x) => `/api/bills/${x.restTab}/merge`,
    (x) => ({
      fromBillId: x.deliTab,
      expectedEdits: [x.restTab, x.deliTab]
        .sort()
        .map((billId) => ({ billId, editorVersion: 0, draftId: null, draftRevision: null })),
    }),
    deliTableZone,
  ],
  [
    "POST /api/bills/:id/close",
    "POST",
    (x) => `/api/bills/${x.deliTab}/close`,
    (x) => ({
      expectedEdits: [{ billId: x.deliTab, editorVersion: 0, draftId: null, draftRevision: null }],
    }),
    deliTableZone,
  ],
  [
    "POST /api/bills/:id/move-dishes (from)",
    "POST",
    (x) => `/api/bills/${x.deliTab}/move-dishes`,
    (x) => ({ toBillId: x.restTab, lineIds: [] }),
    deliTableZone,
  ],
  [
    "POST /api/bills/:id/move-dishes (to)",
    "POST",
    (x) => `/api/bills/${x.restTab}/move-dishes`,
    (x) => ({ toBillId: x.deliTab, lineIds: [] }),
    deliTableZone,
  ],
  [
    "POST /api/bills/:id/move-dishes (table)",
    "POST",
    (x) => `/api/bills/${x.restTab}/move-dishes`,
    (x) => ({ toTableId: x.deliTable, lineIds: [], expectedEdits: [] }),
    deliTableZone,
  ],
  [
    "POST /api/bills/:id/move (bill)",
    "POST",
    (x) => `/api/bills/${x.deliTab}/move`,
    (x) => ({
      to: { tableId: x.restFreeTable },
      expectedEdits: [{ billId: x.deliTab, editorVersion: 0, draftId: null, draftRevision: null }],
    }),
    deliTableZone,
  ],
  [
    "POST /api/bills/:id/move (table)",
    "POST",
    (x) => `/api/bills/${x.restTab}/move`,
    (x) => ({
      to: { tableId: x.deliTable },
      expectedEdits: [x.restTab, x.deliTab]
        .sort()
        .map((billId) => ({ billId, editorVersion: 0, draftId: null, draftRevision: null })),
    }),
    deliTableZone,
  ],
  [
    "POST /api/bills/:id/move (counter)",
    "POST",
    (x) => `/api/bills/${x.restTab}/move`,
    (x) => ({
      to: { counter: { zoneId: x.deliCounter } },
      expectedEdits: [{ billId: x.restTab, editorVersion: 0, draftId: null, draftRevision: null }],
    }),
    deliOrderZone,
  ],
  [
    "GET /api/working-orders/:id/payments",
    "GET",
    (x) => `/api/working-orders/${x.deliOrder}/payments`,
    undefined,
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/payments/preview",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/payments/preview`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/payments",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/payments`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/payments (basket zone)",
    "POST",
    () => `/api/working-orders/${randomUUID()}/payments`,
    (x) => ({
      submissionId: randomUUID(),
      kind: "share",
      shareOf: 1,
      method: "cash",
      tendered: "10.00",
      dining: "eat_in",
      basket: { zoneId: x.deliCounter, lines: saleLines(x) },
    }),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/item-payments/preview",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/item-payments/preview`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/item-payments",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/item-payments`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/payments/:paymentId/attest",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/payments/${id}/attest`,
    () => ({ outcome: "failed", note: "Confirmed", override: { personId: id, pin: "1234" } }),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/refunds/:refundId/check",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/refunds/${id}/check`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/refunds/:refundId/count",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/refunds/${id}/count`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/payments/:submissionId/check",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/payments/${id}/check`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/payments/:submissionId/count-paid",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/payments/${id}/count-paid`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/payments/:submissionId/replace",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/payments/${id}/replace`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/payments/:submissionId/cancel",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/payments/${id}/cancel`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/guest-split",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/guest-split`,
    () => ({ submissionId: randomUUID(), people: 2, paid: 0 }),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/payments/:paymentId/refunds",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/payments/${id}/refunds`,
    () => ({}),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/overpaid/keep-as-tip",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/overpaid/keep-as-tip`,
    () => ({ submissionId: randomUUID(), overpaid: "5.00", tip: "5.00" }),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/use-tip",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/use-tip`,
    () => ({ submissionId: randomUUID(), amount: "2.00", outstanding: "2.00" }),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/booking-payments",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/booking-payments`,
    () => ({ submissionId: randomUUID(), advanceSaleId: randomUUID() }),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/close-deferred",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/close-deferred`,
    () => ({
      submissionId: randomUUID(),
      expectedRevision: 0,
      expectedEdit: null,
      expectedTotal: "1.00",
      invoiceType: "F2",
      recipient: null,
      receiptLanguage: "es",
      delivery: null,
      partyFinish: null,
    }),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/copied-bill-answer",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/copied-bill-answer`,
    () => ({ expectedRevision: 0, expectedEdit: null, answer: "normal" }),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/reopen",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/reopen`,
    () => ({ expectedRevision: 0 }),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/close-reopened",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/close-reopened`,
    () => ({ how: "unchanged", expectedRevision: 0 }),
    deliOrderZone,
  ],
  [
    "GET /api/working-orders/:id/deferred-closure",
    "GET",
    (x) => `/api/working-orders/${x.deliOrder}/deferred-closure`,
    undefined,
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/adjustments",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/adjustments`,
    () => ({ ...adjustment(), action: "comp" }),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/adjustments/preview",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/adjustments/preview`,
    () => adjustment(),
    deliOrderZone,
  ],
  [
    "DELETE /api/working-orders/:id/discounts/:discountId",
    "DELETE",
    (x) => `/api/working-orders/${x.deliOrder}/discounts/${id}`,
    () => ({ submissionId: randomUUID(), expectedRevision: 0, expectedEdit: null }),
    deliOrderZone,
  ],
  [
    "POST /api/working-orders/:id/take-offs/:recordId/put-back",
    "POST",
    (x) => `/api/working-orders/${x.deliOrder}/take-offs/${id}/put-back`,
    () => ({ submissionId: randomUUID(), expectedRevision: 0, expectedEdit: null }),
    deliOrderZone,
  ],
];

describe("a kitchen display", () => {
  it("receives the Restaurant's and the Deli's work at its station, and cannot browse either department's orders", async () => {
    const [station] = await suite.db
      .select({ id: kitchenStations.id })
      .from(kitchenStations)
      .where(eq(kitchenStations.isDefault, true));
    const [kitchen] = await seedDeviceProfiles(suite.db, {
      name: `Kitchen ${randomUUID()}`,
      formFactor: "kds",
      capabilities: ["prepare-orders"],
    });
    const device = await enrolDeviceForTest(suite.db, v.cfg, {
      name: `Kitchen ${randomUUID()}`,
      profileId: kitchen!.id,
      stationId: station!.id,
    });
    const display = `${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
    const fire = async (tableId: string, menuItemId: string) => {
      const seated = await seat(v, tableId);
      await inTx(v, (tx) =>
        placeGroups(tx, v.cfg, seated.partyId, {
          groups: [{ lines: [{ menuItemId, quantity: "1" }], release: "fire" }],
          operatorId: OPERATOR,
        }),
      );
      return seated;
    };
    const deliTable = await inTx(v, (tx) =>
      createTable(tx, {
        label: `D${floorLabelSuffix().padStart(4, "0")}`,
        zoneId: f.deliTables,
      }),
    );
    const restTable = () => v.table(`R${floorLabelSuffix().padStart(4, "0")}`);
    const deliRound = await fire(deliTable.id, f.deliTablesItem);
    const restRound = await fire(await restTable(), v.item("Water"));
    // One more order from each department, its dish then moved to another station.
    const pastry = await inTx(v, (tx) =>
      createStation(tx, { name: `Pastry ${randomUUID().slice(0, 4)}` }),
    );
    const elsewhere = [
      await fire(
        (
          await inTx(v, (tx) =>
            createTable(tx, {
              label: `D${floorLabelSuffix().padStart(4, "0")}`,
              zoneId: f.deliTables,
            }),
          )
        ).id,
        f.deliTablesItem,
      ),
      await fire(await restTable(), v.item("Water")),
    ];
    for (const round of elsewhere) {
      const lines = await suite.db
        .select({ id: workingOrderLines.id })
        .from(workingOrderLines)
        .where(eq(workingOrderLines.workingOrderId, round.tabId));
      await inTx(v, (tx) =>
        moveDishesToStation(
          tx,
          v.cfg,
          round.tabId,
          {
            submissionId: randomUUID(),
            lineIds: lines.map((line) => line.id),
            stationId: pastry.id,
          },
          { deviceId: v.cfg.origin.deviceId, personId: OPERATOR },
        ),
      );
    }

    const queue = await send(display, "GET", "/api/device/station-screen");
    expect(queue.status).toBe(200);
    const orders = (queue.body.stations as { queue: StationQueueGroup[] }[])[0]!.queue.map(
      (group) => group.orderId,
    );
    expect(orders).toEqual(expect.arrayContaining([deliRound.tabId, restRound.tabId]));
    for (const round of elsewhere) expect(orders).not.toContain(round.tabId);

    for (const path of [
      "/api/working-orders",
      `/api/working-orders/${deliRound.tabId}`,
      `/api/working-orders/${restRound.tabId}`,
      `/api/parties/${deliRound.partyId}/current-orders`,
      `/api/parties/${restRound.partyId}/bills`,
    ]) {
      const answer = await send(display, "GET", path);
      expect({ path, status: answer.status, code: answer.body.error?.code }).toEqual({
        path,
        status: 401,
        code: "session.required",
      });
    }
  });
});

describe("a kitchen display's pass levers", () => {
  async function restaurantPass(): Promise<string> {
    const [row] = await seedDeviceProfiles(suite.db, {
      name: `Pass ${randomUUID()}`,
      formFactor: "kds",
      capabilities: ["take-orders", "prepare-orders", "hand-over-orders", "run-the-pass"],
    });
    const device = await enrolDeviceForTest(suite.db, v.cfg, {
      name: `Pass ${randomUUID()}`,
      profileId: row!.id,
      kitchenScreen: { kind: "pass", stationIds: null, zoneIds: [f.restTables, f.bar] },
    });
    return `${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
  }

  for (const verb of ["ready"] as const) {
    it(`refuses the display's POST /api/device/orders/:id/${verb}`, async () => {
      const answer = await send(
        await restaurantPass(),
        "POST",
        `/api/device/orders/${f.deliOrder}/${verb}`,
      );
      expect(answer).toEqual({
        status: 403,
        body: {
          error: { code: "kitchen_screen.zone_not_allowed", params: { zoneId: f.deliCounter } },
        },
      });
    });

    it(`refuses the display's POST /api/device/parties/:id/groups/:gid/${verb}`, async () => {
      const answer = await send(
        await restaurantPass(),
        "POST",
        `/api/device/parties/${f.deliParty}/groups/${randomUUID()}/${verb}`,
        { submissionId: randomUUID(), expectedPartyRevision: 0 },
      );
      expect(answer).toEqual({
        status: 403,
        body: {
          error: { code: "kitchen_screen.zone_not_allowed", params: { zoneId: f.deliTables } },
        },
      });
    });
  }
});

describe("A773 pass board", () => {
  it("lists no card for a Requested burger outside the pass screen's or pass monitor's zones", async () => {
    const grill = await inTx(v, (tx) =>
      createStation(tx, { name: `Grill ${randomUUID().slice(0, 4)}` }),
    );
    const deliTablesBurger = await inTx(v, async (tx) => {
      await routeProductTo(tx, v.productId("Burger"), grill.id);
      await setStationsWaitForPass(tx, true, [grill.id]);
      return (
        await offerProducts(tx, { zone: { zoneId: f.deliTables }, orderStart: "table" })
      ).offerFor(v.productId("Burger"));
    });
    const fire = async (tableId: string, menuItemId: string) => {
      const seated = await seat(v, tableId);
      const placed = await inTx(v, (tx) =>
        placeGroups(tx, v.cfg, seated.partyId, {
          groups: [{ lines: [{ menuItemId, quantity: "1" }], release: "fire" }],
          operatorId: OPERATOR,
        }),
      );
      return placed.groups[0]!.id;
    };
    const deliTable = await inTx(v, (tx) =>
      createTable(tx, {
        label: `D${floorLabelSuffix().padStart(4, "0")}`,
        zoneId: f.deliTables,
      }),
    );
    const deliGroup = await fire(deliTable.id, deliTablesBurger);
    const restGroup = await fire(
      await v.table(`R${floorLabelSuffix().padStart(4, "0")}`),
      v.item("Burger"),
    );
    for (const [kind, path] of [
      ["pass", "/api/device/pass-board"],
      ["pass_monitor", "/api/device/pass-monitor-board"],
    ] as const) {
      const [kds] = await seedDeviceProfiles(suite.db, {
        name: `Pass ${randomUUID()}`,
        formFactor: "kds",
        capabilities: [],
      });
      const device = await enrolDeviceForTest(suite.db, v.cfg, {
        name: `Pass ${randomUUID()}`,
        profileId: kds!.id,
        kitchenScreen: { kind, stationIds: null, zoneIds: [f.restTables, f.bar] },
      });
      const answer = await app.request(path, {
        headers: { cookie: `${DEVICE_COOKIE}=${device.deviceId}.${device.token}` },
      });
      expect(answer.status).toBe(200);
      const { board } = (await answer.json()) as {
        board: Record<
          "held" | "toFire" | "inProgress" | "ready",
          { target: { kind: string; groupId?: string } }[]
        >;
      };
      const groups = [...board.held, ...board.toFire, ...board.inProgress, ...board.ready].map(
        (card) => card.target.groupId,
      );
      expect(groups).not.toContain(deliGroup);
      expect(board.toFire.map((card) => card.target.groupId)).toContain(restGroup);
    }
  });
});

describe("A773 pass release", () => {
  it.each([
    [
      "a party",
      (x: Fixtures) => ({ kind: "group", partyId: x.deliParty, groupId: randomUUID() }),
      deliTableZone,
    ],
    ["a bill", (x: Fixtures) => ({ kind: "bill", workingOrderId: x.deliOrder }), deliOrderZone],
  ] as const)(
    "refuses a till pass's release of %s outside its profile's zones, writing nothing",
    async (_name, target, zone) => {
      const device = await enrolDeviceForTest(suite.db, v.cfg, {
        name: `Till pass ${randomUUID()}`,
        profileId: restaurantProfile,
        kitchenScreen: { kind: "pass", stationIds: null, zoneIds: null },
      });
      const deviceCookie = `${DEVICE_COOKIE}=${device.deviceId}.${device.token}`;
      const login = await app.request("/api/session", {
        method: "POST",
        headers: { "content-type": "application/json", cookie: deviceCookie },
        body: JSON.stringify({ personId, pin: "5555" }),
      });
      expect(login.status).toBe(200);
      const cookie = `${deviceCookie}; ${login.headers.get("set-cookie")!.split(";")[0]!}`;
      const written = () =>
        inTx(v, async (tx) => ({
          items: await tx.select().from(ticketItems),
          jobs: await tx.select().from(printJobs),
        }));
      const before = await written();
      const answer = await send(cookie, "POST", "/api/device/pass-screen/release", {
        submissionId: randomUUID(),
        target: target(f),
        ticketItemIds: [randomUUID()],
        expectedContext: "0".repeat(64),
      });
      expect(answer).toEqual(notAllowed(zone(f)));
      expect(await written()).toEqual(before);
    },
  );
});

describe("a Restaurant profile on another department's zone", () => {
  it("refuses layout warnings outside the profile's zones", async () => {
    const url = `/api/zones/${f.deliTables}/today/layout-warnings?action=reset`;
    expect(await send(restaurant, "GET", url)).toEqual(notAllowed(f.deliTables));
    expect(await send(plain, "GET", url)).toEqual({ status: 200, body: [] });
  });

  it("refuses a seating booking read outside the profile's zones", async () => {
    expect(
      await send(
        restaurant,
        "GET",
        `/api/tables/${f.restFreeTable}/seat-booking?withTableIds=${f.deliTable}`,
      ),
    ).toEqual(notAllowed(f.deliTables));
    const path = `/api/tables/${f.deliTable}/seat-booking`;
    expect(await send(restaurant, "GET", path)).toEqual(notAllowed(f.deliTables));
    expect(await send(plain, "GET", path)).toEqual({ status: 200, body: null });
  });

  it.each(["GET", "POST"] as const)(
    "refuses to read or move a booking outside the profile's zones (%s)",
    async (method) => {
      for (const [source, targetId] of [
        [f.deliTable, f.restFreeTable],
        [f.restFreeTable, f.deliTable],
      ]) {
        const path = `/api/tables/${source}/move-booking`;
        const answer =
          method === "GET"
            ? await send(restaurant, method, `${path}?time=13:45&targetId=${targetId}`)
            : await send(restaurant, method, path, {
                time: "13:45",
                targetId,
                bookingId: randomUUID(),
              });
        expect(answer).toEqual(notAllowed(f.deliTables));
      }
    },
  );

  it("refuses to read, change or cancel a booking at a table outside the profile's zones", async () => {
    const [near, far] = await inTx(v, async (tx) =>
      Promise.all(
        [f.restFreeTable, f.deliTable].map(async (tableId) =>
          seedBooking(tx, {
            ...(await bookingSlot(tx, "2027-01-08", "21:00:00")),
            partySize: 4,
            contactName: "Marta Ruiz",
            tableId,
            createdBy: OPERATOR,
          }),
        ),
      ),
    );
    for (const [method, path, body] of [
      ["GET", `/api/bookings/${far!}`],
      ["PATCH", `/api/bookings/${far!}`, { partySize: 6 }],
      ["POST", `/api/bookings/${far!}/cancel`, {}],
    ] as const)
      expect(await send(restaurant, method, path, body)).toEqual({
        status: 404,
        body: { error: { code: "booking.not_found", params: { bookingId: far! } } },
      });
    expect(
      await send(restaurant, "PATCH", `/api/bookings/${near!}`, { tableId: f.deliTable }),
    ).toEqual(notAllowed(f.deliTables));
    expect((await send(deli, "GET", `/api/bookings/${far!}`)).status).toBe(200);
  });

  it.each(ROUTES)("refuses %s", async (_name, method, path, body, zone) => {
    const answer = await send(restaurant, method, path(f), body?.(f));
    expect(answer).toEqual(notAllowed(zone(f)));
  });

  it("lets the Deli remove a discount on its own order, past the zone check the Restaurant fails", async () => {
    const [order] = await inTx(v, (tx) =>
      tx
        .select({ revision: workingOrders.revision })
        .from(workingOrders)
        .where(eq(workingOrders.id, f.deliOrder)),
    );
    const body = {
      submissionId: randomUUID(),
      expectedRevision: order!.revision,
      expectedEdit: null,
    };
    const path = `/api/working-orders/${f.deliOrder}/discounts/${randomUUID()}`;

    const refused = await send(restaurant, "DELETE", path, body);
    const admitted = await send(deli, "DELETE", path, { ...body, submissionId: randomUUID() });

    expect(refused).toEqual(notAllowed(f.deliCounter));
    expect(admitted.body).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "discountId" } },
    });
  });

  it("lets the Deli quote lines on its own bill, past the zone check the Restaurant fails", async () => {
    const path = `/api/parties/${f.deliParty}/bills/${f.deliTab}/draft-preview`;
    const body = { lines: [{ id: randomUUID(), menuItemId: "not an id", quantity: "0" }] };

    const refused = await send(restaurant, "POST", path, body);
    const admitted = await send(deli, "POST", path, body);

    expect(refused).toEqual(notAllowed(f.deliTables));
    expect(admitted.body).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "lines.0.quantity" } },
    });
  });

  it("checks a quote's zone before its body's shape", async () => {
    const path = `/api/parties/${f.deliParty}/bills/${f.deliTab}/draft-preview`;

    const refused = await send(restaurant, "POST", path, []);
    const admitted = await send(deli, "POST", path, []);

    expect(refused).toEqual(notAllowed(f.deliTables));
    expect(admitted.body).toMatchObject({
      error: { code: "management.request_invalid", params: { field: "body" } },
    });
  });

  it("leaves the refused Deli party, table and order as they were", async () => {
    await send(restaurant, "PUT", `/api/parties/${f.deliParty}/name`, {
      name: "Renamed",
      expectedPartyRevision: 0,
    });
    await send(restaurant, "DELETE", `/api/working-orders/${f.deliOrder}`);
    const [order] = await inTx(v, (tx) =>
      tx
        .select({ status: workingOrders.status })
        .from(workingOrders)
        .where(eq(workingOrders.id, f.deliOrder)),
    );
    expect(order!.status).toBe("open");
    expect((await partyRow(v, f.deliParty)).name).toBeNull();
  });

  it("refuses Reopen naming a table in another department's zone, filing nothing", async () => {
    const { partyId, tabId } = await seat(v, await v.table(`Left ${randomUUID().slice(0, 8)}`));
    await order(v, tabId, "Draught beer");
    await withTransaction(suite.db, (tx) => serveLine(tx, v.cfg, tabId, 1));
    await printOrderForTest(
      { admission: testTradingAdmission(), db: suite.db, backend: v.backend, clock: v.clock },
      v.cfg,
      tabId,
      OPERATOR,
    );
    const left = await send(restaurant, "POST", `/api/parties/${partyId}/unpaid-departure`, {
      billId: tabId,
      expectedPartyRevision: await revisionOf(v, partyId),
      expectedEdits: [await withTransaction(suite.db, (tx) => readBillEditState(tx, tabId))],
      reason: "Left without paying",
    });
    expect(left.status, JSON.stringify(left.body)).toBe(200);
    const reopen = (tableId: string) =>
      send(restaurant, "POST", `/api/working-orders/${tabId}/split-after-print`, {
        to: { tableId },
        otherPartyId: null,
        expectedEdits: [],
      });
    const filed = () =>
      suite.db.all(sql`select (select count(*) from sales) as sales,
        (select count(*) from verifactu_records) as records,
        (select count(*) from working_orders) as bills`)[0];
    const before = filed();

    const refused = await reopen(f.deliTable);

    expect(refused).toEqual(notAllowed(f.deliTables));
    expect(filed()).toEqual(before);
    const reopened = await reopen(await v.table(`Free ${randomUUID().slice(0, 8)}`));
    expect(reopened.status, JSON.stringify(reopened.body)).toBe(200);
  });
});

describe("naming a paid bill after a party merge", () => {
  it("checks the receiving party's zone", async () => {
    const source = await seat(v, await v.table("Merged source", f.restTables));
    await order(v, source.tabId, "Water", "Flan");
    await split(v, source.partyId, source.tabId, [2]);
    await pay(v, source.tabId, "2.00");
    const deliTable = await v.table("Merged destination", f.deliTables);
    const survivor = await seat(v, deliTable);
    const sourceRevision = await revisionOf(v, source.partyId);
    const survivorRevision = await revisionOf(v, survivor.partyId);
    await inTx(v, (tx) =>
      moveGuests(tx, v.cfg, source.partyId, deliTable, {
        operatorId: OPERATOR,
        expectedPartyRevision: sourceRevision,
        otherPartyId: survivor.partyId,
        expectedOtherPartyRevision: survivorRevision,
      }),
    );
    const naming = async (name: string) => ({
      name,
      partyId: survivor.partyId,
      expectedPartyRevision: await revisionOf(v, survivor.partyId),
      expectedEdit: await inTx(v, (tx) => readBillEditState(tx, source.tabId)),
    });
    expect(
      await send(restaurant, "PUT", `/api/bills/${source.tabId}/name`, await naming("Old zone")),
    ).toEqual(notAllowed(f.deliTables));
    const named = await send(deli, "PUT", `/api/bills/${source.tabId}/name`, await naming("Ann"));
    expect(named).toMatchObject({ status: 200, body: { billName: "Ann" } });
  });
});

describe("device display zones keep profile permissions", () => {
  it("starts Counter in a selected counter even when the saved starting zone is a table", async () => {
    const cookie = await signIn(restaurantProfile);
    const current = await send(cookie, "GET", "/api/device/zones");
    expect(current.status).toBe(200);
    const saved = await send(cookie, "PUT", "/api/device/zones", {
      ...current.body,
      selectedZoneIds: [f.counter, f.restTables],
      startingZoneId: f.restTables,
    });
    expect(saved.status).toBe(200);
    const offers = await send(cookie, "GET", "/api/default-service-zone/offers");
    expect(offers.status).toBe(200);
    expect(offers.body.context).toMatchObject({ zoneId: f.counter, serviceMode: "prepay" });
    expect((offers.body.zones as { id: string }[]).map((zone) => zone.id)).toEqual([f.counter]);
    expect((await send(cookie, "GET", `/api/service-zones/${f.bar}/offers`)).status).toBe(200);
    expect((await send(cookie, "GET", `/api/working-orders/${f.restOrder}`)).status).toBe(200);
    expect(await send(cookie, "GET", `/api/service-zones/${f.deliCounter}/offers`)).toEqual(
      notAllowed(f.deliCounter),
    );
  });

  it("refuses a fresh Counter read when the display selection contains only a table zone", async () => {
    const cookie = await signIn(restaurantProfile);
    const current = await send(cookie, "GET", "/api/device/zones");
    expect(
      (
        await send(cookie, "PUT", "/api/device/zones", {
          ...current.body,
          selectedZoneIds: [f.restTables],
          startingZoneId: f.restTables,
        })
      ).status,
    ).toBe(200);
    expect(await send(cookie, "GET", "/api/default-service-zone/offers")).toEqual({
      status: 409,
      body: {
        error: { code: "device_profile.no_service_zone", params: { profileId: restaurantProfile } },
      },
    });
    expect((await send(cookie, "GET", `/api/service-zones/${f.bar}/offers`)).status).toBe(200);
  });
});

describe("a profile with no department row", () => {
  it.each(ROUTES.filter(([, method]) => method === "GET"))(
    "answers %s without a zone refusal",
    async (_name, method, path) => {
      const answer = await send(plain, method, path(f));
      expect(answer.body.error?.code).not.toBe("service_zone.not_allowed");
    },
  );

  it("starts at the first effective counter and lists every department's counter zones", async () => {
    const answer = await send(plain, "GET", "/api/default-service-zone/offers");
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ context: { zoneId: f.bar } });
    const zones = (answer.body.zones as { id: string }[]).map((zone) => zone.id);
    expect(zones).toEqual(expect.arrayContaining([f.counter, f.bar, f.deliCounter]));
  });

  it("lists every zone, table and open order", async () => {
    const zones = await send(plain, "GET", "/api/zones");
    expect((zones.body as unknown as { id: string }[]).map((zone) => zone.id)).toEqual(
      expect.arrayContaining([f.deliTables, f.deliCounter, f.restTables]),
    );
    const tables = await send(plain, "GET", "/api/tables/state");
    expect((tables.body as unknown as { id: string }[]).map((table) => table.id)).toEqual(
      expect.arrayContaining([f.deliTable, f.restTable]),
    );
    const orders = await send(plain, "GET", "/api/working-orders");
    expect((orders.body as unknown as { id: string }[]).map((order) => order.id)).toEqual(
      expect.arrayContaining([f.deliOrder, f.restOrder]),
    );
  });
});

describe("a Restaurant profile in its own zones", () => {
  async function guestJobs(id: string) {
    const response = await send(restaurant, "GET", "/api/tables/state");
    const rows = response.body as unknown as { id: string; signals: { kind: string }[] }[];
    return rows
      .find((row) => row.id === id)!
      .signals.filter((signal) => ["calling", "sat_down", "allergy"].includes(signal.kind));
  }

  it("declines and reopens only the shown phone order in the waiter's room", async () => {
    const tableId = f.restFreeTable;
    const submissionId = randomUUID();
    const phoneId = randomUUID();
    const visit = {
      tableId,
      phoneId,
      partyId: null,
      openedAt: Date.now(),
      joinCount: 0,
      generation: 0,
      departureNumber: 0,
    };
    const details = {
      arrivedAt: new Date(visit.openedAt).toISOString(),
      reasons: ["first"],
      previous: { dishes: 0, cents: 0 },
      guests: 2,
      allergies: ["milk"],
      lines: [
        {
          name: "Soup",
          quantity: 1,
          variant: null,
          price: "1.00",
          options: [],
          extras: [],
          allergens: { milk: {} },
        },
      ],
    };
    const held = {
      submissionId,
      tableId,
      phoneId,
      dishes: 1,
      cents: 100,
      reason: "first",
      pending: { visit, body: {}, partyId: null, details },
    };
    await suite.db
      .insert(guestTableOrders)
      .values([held, { ...held, submissionId: randomUUID(), tableId: f.deliTable }]);
    const list = () => send(restaurant, "GET", "/api/tables/guest-orders");
    expect(await list()).toMatchObject({ status: 200 });
    expect((await list()).body).toEqual([
      {
        tableId,
        submissionId,
        zoneId: f.restTables,
        room: expect.any(String),
        table: expect.any(String),
        dishes: 1,
        cents: 100,
        reason: "first",
        alert: false,
        ...details,
      },
    ]);
    const answer = (table: string, kind: string, id: string = submissionId) =>
      send(restaurant, "POST", `/api/tables/${table}/guest-job/answer`, { kind, submissionId: id });
    const read = () =>
      suite.db
        .select()
        .from(guestTableOrders)
        .where(eq(guestTableOrders.submissionId, submissionId))
        .get();
    for (const kind of ["accept", "decline", "allow"]) {
      expect(await answer(f.deliTable, kind)).toEqual(notAllowed(f.deliTables));
    }
    expect(await answer(f.restTable, "accept")).toMatchObject({
      status: 409,
      body: { error: { code: "order.not_waiting" } },
    });
    expect((await answer(f.restTable, "decline")).status).toBe(409);
    expect((await read())?.pending?.visit).toEqual(visit);
    expect((await answer(tableId, "decline")).status).toBe(204);
    expect(await read()).toMatchObject({ pending: null, reason: "declined" });
    expect((await list()).body).toEqual([
      { tableId, submissionId, zoneId: f.restTables, reason: "declined" },
    ]);
    await answer(tableId, "allow", randomUUID());
    expect((await read())?.reason).toBe("declined");
    expect((await answer(tableId, "allow")).status).toBe(204);
    expect((await read())?.reason).toBe("declined_reopened");
    expect((await list()).body).toEqual([]);
  });

  it("closes the shown order when Accept finds the visit has expired", async () => {
    const tableId = f.restFreeTable;
    const submissionId = randomUUID();
    const phoneId = randomUUID();
    const visit = {
      tableId,
      phoneId,
      partyId: null,
      openedAt: 0,
      joinCount: 0,
      generation: 0,
      departureNumber: 0,
    };
    const body = { submissionId, table: { bill: { newBill: { name: null, knownSeated: false } } } };
    await inTx(v, (tx) => orderingSecret(tx, guestRing));
    await suite.db.insert(guestTableOrders).values({
      submissionId,
      tableId,
      phoneId,
      dishes: 1,
      cents: 100,
      reason: "first",
      pending: {
        visit,
        body,
        partyId: null,
        details: {
          arrivedAt: new Date(visit.openedAt).toISOString(),
          reasons: ["first"],
          previous: { dishes: 0, cents: 0 },
          guests: null,
          allergies: null,
          lines: [],
        },
      },
    });
    const past = await inTx(v, async (tx) => {
      const departmentId = await departmentOf(tx, f.restTables);
      const { id: zoneId } = await createServiceZone(tx, { name: "Garden", departmentId });
      await configureZone(tx, { zoneId, departmentId, orderStart: "table" });
      const old = await createTable(tx, { label: "Garden 1", zoneId });
      const { setId } = await defaultLayout(tx, zoneId);
      await tx.insert(floorPlans).values({ zoneId, setId, savedAt: new Date().toISOString() });
      return seedBooking(tx, {
        ...(await bookingSlot(tx, "2025-01-08", "21:00:00")),
        partySize: 2,
        contactName: "Alex",
        tableId: old.id,
        createdBy: OPERATOR,
      });
    });
    expect(
      await send(restaurant, "POST", `/api/tables/${tableId}/guest-job/answer`, {
        kind: "accept",
        submissionId,
      }),
    ).toMatchObject({ status: 410, body: { error: { code: "visit.ended" } } });
    expect(
      await suite.db
        .select()
        .from(guestTableOrders)
        .where(eq(guestTableOrders.submissionId, submissionId))
        .get(),
    ).toMatchObject({ pending: null, reason: "visit.ended", sentAt: null });
    expect(
      await suite.db.select().from(bookingTables).where(eq(bookingTables.bookingId, past)).get(),
    ).toMatchObject({ tableId: null, tableLabel: "Garden 1" });
  });

  it("answers only the call shown, even at a free table", async () => {
    const dueAt = new Date().toISOString();
    const table = eq(diningTables.id, f.restFreeTable);
    await suite.db.update(diningTables).set({ callingAt: dueAt }).where(table);
    const answer = (at: string) =>
      send(restaurant, "POST", `/api/tables/${f.restFreeTable}/guest-job/answer`, {
        kind: "calling",
        dueAt: at,
      });
    const read = () =>
      suite.db
        .select({ call: diningTables.callingAt, coming: diningTables.onMyWayAt })
        .from(diningTables)
        .where(table);
    expect((await answer(new Date(0).toISOString())).status).toBe(204);
    expect(await read()).toEqual([{ call: dueAt, coming: null }]);
    expect(await guestJobs(f.restFreeTable)).toEqual([{ kind: "calling", dueAt }]);
    expect((await answer(dueAt)).status).toBe(204);
    expect(await read()).toEqual([{ call: null, coming: expect.any(String) }]);
    expect(await guestJobs(f.restFreeTable)).toEqual([]);
  });

  it("keeps the allergy job when staff acknowledge seating", async () => {
    const dueAt = new Date().toISOString();
    const party = eq(parties.id, f.restParty);
    await suite.db.update(parties).set({ satDownAt: dueAt, allergyJobAt: dueAt }).where(party);
    const answer = (kind: string, tableId = f.restTable, shown = dueAt) =>
      send(restaurant, "POST", `/api/tables/${tableId}/guest-job/answer`, {
        kind,
        dueAt: shown,
        partyId: f.restParty,
      });
    const read = () =>
      suite.db
        .select({ sat: parties.satDownAt, allergy: parties.allergyJobAt })
        .from(parties)
        .where(party);
    expect((await answer("sat_down", f.restFreeTable)).status).toBe(204);
    expect(await read()).toEqual([{ sat: dueAt, allergy: dueAt }]);
    expect(await guestJobs(f.restTable)).toEqual([
      { kind: "sat_down", dueAt },
      { kind: "allergy", dueAt },
    ]);
    expect((await answer("sat_down")).status).toBe(204);
    expect(await read()).toEqual([{ sat: null, allergy: dueAt }]);
    expect(await guestJobs(f.restTable)).toEqual([{ kind: "allergy", dueAt }]);
    expect((await answer("allergy", f.restTable, new Date(0).toISOString())).status).toBe(204);
    expect(await read()).toEqual([{ sat: null, allergy: dueAt }]);
    expect((await answer("allergy")).status).toBe(204);
    expect(await read()).toEqual([{ sat: null, allergy: null }]);
  });

  it("starts at the profile's starting zone and lists only its own counter zones", async () => {
    const answer = await send(restaurant, "GET", "/api/default-service-zone/offers");
    expect(answer.status).toBe(200);
    expect(answer.body).toMatchObject({ context: { zoneId: f.bar } });
    const zones = (answer.body.zones as { id: string }[]).map((zone) => zone.id);
    expect(zones).toEqual(expect.arrayContaining([f.bar, f.counter]));
    expect(zones).not.toContain(f.deliCounter);
    const state = await send(restaurant, "GET", "/api/menu-state");
    const atBar = await send(restaurant, "GET", `/api/menu-state?zoneId=${f.bar}`);
    expect(state).toEqual(atBar);
  });

  it("orders a Deli menu's item where the bar offers it", async () => {
    const orderId = randomUUID();
    const answer = await send(restaurant, "POST", "/api/working-orders", {
      dining: "eat_in",
      id: orderId,
      lines: [{ menuItemId: f.deliSpecial, quantity: "1" }],
      zoneId: f.bar,
    });
    expect(answer.status).toBe(200);
    const read = await send(restaurant, "GET", `/api/working-orders/${orderId}`);
    expect(read.status).toBe(200);
  });

  it("opens a new order with no zone named in the profile's starting zone", async () => {
    const orderId = randomUUID();
    const answer = await send(restaurant, "POST", "/api/working-orders", {
      dining: "eat_in",
      id: orderId,
      lines: [{ menuItemId: f.deliSpecial, quantity: "1" }],
    });
    expect(answer.status).toBe(200);
    const zones = await inTx(v, (tx) => VENUE_SERVICE.findOrderZones(tx, [orderId]));
    expect(zones.get(orderId)).toBe(f.bar);
  });

  it("lists only the profile's zones, tables and orders", async () => {
    const zones = await send(restaurant, "GET", "/api/zones");
    const zoneIds = (zones.body as unknown as { id: string }[]).map((zone) => zone.id);
    expect(zoneIds).toEqual(expect.arrayContaining([f.restTables, f.bar]));
    expect(zoneIds).not.toContain(f.deliTables);
    expect(zoneIds).not.toContain(f.deliCounter);
    const tables = await send(restaurant, "GET", "/api/tables/state");
    const tableIds = (tables.body as unknown as { id: string }[]).map((table) => table.id);
    expect(tableIds).toContain(f.restTable);
    expect(tableIds).not.toContain(f.deliTable);
    const orders = await send(restaurant, "GET", "/api/working-orders");
    const orderIds = (orders.body as unknown as { id: string }[]).map((order) => order.id);
    expect(orderIds).toContain(f.restOrder);
    expect(orderIds).not.toContain(f.deliOrder);
    expect(orderIds).not.toContain(f.deliTab);
  });

  it("reads the device's invoice printer for a bill not saved yet", async () => {
    const ids = { restaurant: randomUUID(), deli: randomUUID() };
    for (const [profile, id] of [
      ["restaurant", ids.restaurant],
      ["deli", ids.deli],
    ] as const) {
      await insertA4Printer(suite.db, { id, name: `Invoices ${profile}`, host: id });
    }
    await withTransaction(suite.db, async (tx) => {
      await listInvoicePrinter(tx, {
        profileId: restaurantProfile,
        printerId: ids.restaurant,
        isDefault: true,
      });
      await listInvoicePrinter(tx, {
        profileId: deliProfile,
        printerId: ids.deli,
        isDefault: true,
      });
    });
    try {
      for (const [session, profile, id] of [
        [restaurant, "restaurant", ids.restaurant],
        [deli, "deli", ids.deli],
      ] as const) {
        expect(
          await send(session, "GET", `/api/invoice-delivery-options?orderId=${randomUUID()}`),
        ).toEqual({
          status: 200,
          body: {
            deviceId: deviceOf(session),
            printers: [{ id, name: `Invoices ${profile}`, kind: "a4", own: "invoice" }],
            emailAvailable: false,
            emailNeedsReceiptContact: false,
          },
        });
      }
    } finally {
      await withTransaction(suite.db, (tx) =>
        removeIdsFromJson(tx, deviceProfiles.printerLists, [ids.restaurant, ids.deli]),
      );
      await suite.db.delete(printers).where(inArray(printers.id, [ids.restaurant, ids.deli]));
    }
  });

  it("reads a saved bill's invoice options whatever zone the till sends with it", async () => {
    expect(
      await send(
        restaurant,
        "GET",
        `/api/invoice-delivery-options?orderId=${f.restOrder}&zoneId=${f.deliCounter}`,
      ),
    ).toEqual({
      status: 200,
      body: {
        deviceId: deviceOf(restaurant),
        printers: [],
        emailAvailable: false,
        emailNeedsReceiptContact: false,
      },
    });
  });

  it("lists only the profile's orders waiting at the counter", async () => {
    const deliPlaced = await park(f.deliCounter, f.deliItem);
    const restPlaced = await park(f.bar, f.deliSpecial);
    await inTx(v, (tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, deliPlaced)),
    );
    await inTx(v, (tx) =>
      tx.update(workingOrders).set({ status: "placed" }).where(eq(workingOrders.id, restPlaced)),
    );
    const waiting = await send(restaurant, "GET", "/api/orders/counter-waiting");
    const orders = waiting.body as unknown as { id: string; zoneId: string | null }[];
    expect(orders.find((order) => order.id === restPlaced)).toMatchObject({ zoneId: f.bar });
    expect(orders.map((order) => order.id)).not.toContain(deliPlaced);
    const all = await send(plain, "GET", "/api/orders/counter-waiting");
    expect(all.body).toContainEqual(
      expect.objectContaining({ id: deliPlaced, zoneId: f.deliCounter }),
    );
  });

  it("refuses a Restaurant zone moved to the Deli after the profile was saved, as it refuses the Deli's", async () => {
    const { terrace, table } = await inTx(v, async (tx) => {
      const zone = await createServiceZone(tx, {
        name: "Terrace",
        departmentId: await departmentOf(tx, v.tables.zoneId),
      });
      await offerProducts(tx, { zone: { zoneId: zone.id }, orderStart: "table" });
      return {
        terrace: zone.id,
        table: (await createTable(tx, { label: "T9", zoneId: zone.id })).id,
      };
    });
    const { partyId } = await seat(v, table);
    expect((await send(restaurant, "GET", `/api/service-zones/${terrace}/offers`)).status).toBe(
      200,
    );
    expect((await send(restaurant, "GET", `/api/parties/${partyId}/bills`)).status).toBe(200);
    const [deli] = await inTx(v, (tx) =>
      tx
        .select({ departmentId: floorZones.departmentId })
        .from(floorZones)
        .where(eq(floorZones.id, f.deliCounter)),
    );
    await inTx(v, (tx) => configureZone(tx, { zoneId: terrace, departmentId: deli!.departmentId }));
    expect(await send(restaurant, "GET", `/api/service-zones/${terrace}/offers`)).toEqual(
      notAllowed(terrace),
    );
    expect(await send(restaurant, "GET", `/api/parties/${partyId}/bills`)).toEqual(
      notAllowed(terrace),
    );
  });

  it("refuses a Restaurant zone deactivated after the profile was saved", async () => {
    const patio = await inTx(v, async (tx) => {
      const zone = await createServiceZone(tx, {
        name: "Patio",
        departmentId: await departmentOf(tx, v.tables.zoneId),
      });
      await offerProducts(tx, { zone: { zoneId: zone.id } });
      return zone.id;
    });
    expect((await send(restaurant, "GET", `/api/service-zones/${patio}/offers`)).status).toBe(200);
    await inTx(v, async (tx) =>
      tx.execute(sql`update floor_zones set active = false where id = ${patio}`),
    );
    expect(await send(restaurant, "GET", `/api/service-zones/${patio}/offers`)).toEqual(
      notAllowed(patio),
    );
  });

  it("cannot order once no zone of the profile is left", async () => {
    const profileId = await profile();
    const zoneId = await inTx(v, async (tx) => {
      const restaurantId = await departmentOf(tx, v.tables.zoneId);
      const zone = await createServiceZone(tx, {
        name: "Snug",
        departmentId: restaurantId,
      });
      await setProfileServiceAccess(tx, profileId, {
        departmentId: restaurantId,
        allowedZoneIds: [zone.id],
        startingZoneId: zone.id,
      });
      return zone.id;
    });
    const cookie = await signIn(profileId);
    await inTx(v, async (tx) =>
      tx.execute(sql`update floor_zones set active = false where id = ${zoneId}`),
    );
    expect(await send(cookie, "GET", "/api/default-service-zone/offers")).toEqual({
      status: 409,
      body: { error: { code: "device_profile.no_service_zone", params: { profileId } } },
    });
    expect(await send(cookie, "POST", "/api/address-lookup", { kind: "available" })).toEqual({
      status: 200,
      body: { available: false },
    });
  });
});

describe("the invoice lookup", () => {
  const ids = (body: Record<string, unknown>, key: string) =>
    (body[key] as { workingOrderId: string }[]).map((row) => row.workingOrderId);

  /** A seated party's bill, invoiced in full to `legalName` and paid. */
  async function invoiced(tableId: string, menuItemId: string, legalName: string): Promise<string> {
    await inTx(v, (tx) =>
      tx.update(taxpayer).set({ taxpayerDomicile: "Calle Mayor 1, 28013 Madrid" }),
    );
    const { tabId } = await seatWithRound(tableId, menuItemId);
    const lines = await send(plain, "GET", `/api/working-orders/${tabId}/lines`);
    const chosen = await send(plain, "PUT", `/api/working-orders/${tabId}/invoice-choice`, {
      revision: lines.body.revision,
      expectedEdit: await inTx(v, (tx) => readBillEditState(tx, tabId)),
      invoiceType: "F1",
      recipient: {
        taxId: "B12345674",
        legalName,
        address: "2 Main Street, 28013 Madrid, Madrid",
        countryCode: "ES",
      },
    });
    expect(chosen).toMatchObject({ status: 200 });
    // Through the payment's completion, as `bill-payments.test.ts` files one: the till's payment
    // route refuses a bill chosen for a full invoice.
    await inTx(v, async (tx) => {
      const [payment] = await tx
        .insert(billPayments)
        .values({
          workingOrderId: tabId,
          submissionId: randomUUID(),
          fingerprint: "f",
          kind: "contribution",
          method: "card",
          applied: 200,
          state: "pending",
          requestedBy: OPERATOR,
          source: v.cfg.origin.source,
          deviceId: v.cfg.origin.deviceId,
        })
        .returning({ id: billPayments.id });
      await completeBillPayment(
        tx,
        {
          admission: testTradingAdmission(),
          db: suite.db,
          backend: v.backend,
          clock: v.clock,
          log: noopLog,
        },
        v.cfg,
        payment!.id,
        new Date(),
      );
    });
    return tabId;
  }

  it("a refused foreign-zone delivery read leaves another sale's claim untouched", async () => {
    const table = await v.table(`R${floorLabelSuffix().padStart(4, "0")}`);
    const orderId = await invoiced(table, v.item("Water"), "Restaurant customer");
    const deliveryId = await inTx(v, async (tx) => {
      const [sale] = await tx
        .select({ id: sales.id })
        .from(sales)
        .where(eq(sales.workingOrderId, orderId));
      const at = new Date(Date.now() - 61_000);
      const delivery = await claimA4ForTest(tx, sale!.id, OPERATOR, at);
      return delivery.id;
    });
    const before = await suite.db
      .select()
      .from(invoiceDeliveries)
      .where(eq(invoiceDeliveries.id, deliveryId));
    expect(await send(restaurant, "GET", `/api/sales/${f.deliOrder}/deliveries`)).toEqual(
      notAllowed(f.deliCounter),
    );
    expect(
      await suite.db.select().from(invoiceDeliveries).where(eq(invoiceDeliveries.id, deliveryId)),
    ).toEqual(before);
    expect((await send(plain, "GET", `/api/sales/${orderId}/deliveries?medium=a4`)).status).toBe(
      200,
    );
    expect(
      await suite.db
        .select({ status: invoiceDeliveries.status })
        .from(invoiceDeliveries)
        .where(eq(invoiceDeliveries.id, deliveryId)),
    ).toEqual([{ status: "unknown" }]);
  });

  const deliTable = (label: string) =>
    inTx(v, async (tx) => (await createTable(tx, { label, zoneId: f.deliTables })).id);
  const deliTableItem = async () =>
    (
      await inTx(v, (tx) =>
        offerProducts(tx, { zone: { zoneId: f.deliTables }, orderStart: "table" }),
      )
    ).offerFor(v.productId("Water"));

  it("shows a Deli invoice to the Deli and to a profile with no department, never to the Restaurant", async () => {
    const deliInvoice = await invoiced(
      await deliTable("D8"),
      await deliTableItem(),
      "Lookup Deli Invoices SL",
    );
    const restInvoice = await invoiced(
      await v.table("R9"),
      v.item("Water"),
      "Lookup Sala Invoices SL",
    );
    const as = async (cookie: string) => {
      const answer = await send(cookie, "GET", "/api/invoices/lookup?q=Invoices");
      expect(answer.status).toBe(200);
      return ids(answer.body, "invoices");
    };
    expect(await as(restaurant)).toEqual([restInvoice]);
    expect(await as(deli)).toEqual([deliInvoice]);
    expect((await as(plain)).sort()).toEqual([deliInvoice, restInvoice].sort());
  });

  it("fills the Restaurant's page past twenty Deli invoices that match first", async () => {
    const restInvoice = await invoiced(await v.table("R10"), v.item("Water"), "Packed Sala SL");
    const item = await deliTableItem();
    for (let index = 0; index < 21; index++) {
      await invoiced(await deliTable(`DI${index}`), item, `Packed Deli ${index} SL`);
    }
    const answer = await send(restaurant, "GET", "/api/invoices/lookup?q=Packed");
    expect(ids(answer.body, "invoices")).toEqual([restInvoice]);
  });

  it("reads one page, however many Deli invoices the Restaurant's lookup hides", async () => {
    const reads = (lookUp: (tx: Transaction) => Promise<unknown>) =>
      withTransaction(suite.db, async (tx) => {
        const spies = [
          vi.spyOn(tx, "select"),
          vi.spyOn(tx, "selectDistinct"),
          vi.spyOn(tx, "execute"),
        ];
        try {
          await lookUp(tx);
          return spies.reduce((count, spy) => count + spy.mock.calls.length, 0);
        } finally {
          for (const spy of spies) spy.mockRestore();
        }
      });
    const restaurantOnly = (tx: Transaction) => lookupScope(tx, restaurantProfile);
    expect(await reads(async (tx) => lookUpInvoices(tx, "Packed", await restaurantOnly(tx)))).toBe(
      await reads(async (tx) => lookUpInvoices(tx, "Packed Sala", await restaurantOnly(tx))),
    );
  });
});

it("POS cannot start a counter order with only a selected floor zone", async () => {
  const profileId = await profile();
  await inTx(v, async (tx) => {
    await setProfileServiceAccess(tx, profileId, {
      departmentId: await departmentOf(tx, f.restTables),
      allowedZoneIds: [f.restTables, f.counter],
      startingZoneId: f.restTables,
    });
  });
  const cookie = await signIn(profileId);
  const current = await send(cookie, "GET", "/api/device/zones");
  expect(
    (
      await send(cookie, "PUT", "/api/device/zones", {
        ...current.body,
        selectedZoneIds: [f.restTables],
        startingZoneId: f.restTables,
      })
    ).status,
  ).toBe(200);
  expect(await send(cookie, "GET", "/api/default-service-zone/offers")).toEqual({
    status: 409,
    body: { error: { code: "device_profile.no_service_zone", params: { profileId } } },
  });
});

it("POS opens its saved counter and lists only selected counters", async () => {
  const profileId = await profile();
  const cookie = await signIn(profileId);
  const current = await send(cookie, "GET", "/api/device/zones");
  expect(
    (
      await send(cookie, "PUT", "/api/device/zones", {
        ...current.body,
        selectedZoneIds: [f.restTables, f.counter, f.deliCounter],
        startingZoneId: f.deliCounter,
      })
    ).status,
  ).toBe(200);
  const answer = await send(cookie, "GET", "/api/default-service-zone/offers");
  expect(answer.status).toBe(200);
  expect(answer.body.context).toMatchObject({ zoneId: f.deliCounter });
  expect(answer.body.offers).toContainEqual(expect.objectContaining({ id: f.deliItem }));
  const zoneIds = (answer.body.zones as { id: string }[]).map((zone) => zone.id);
  expect(new Set(zoneIds)).toEqual(new Set([f.counter, f.deliCounter]));
});

it("offers each table its own department's menu on an unrestricted profile", async () => {
  const cafe = await inTx(v, async (tx) => {
    const department = await createDepartment(tx, { name: "Cafe" });
    const zone = await createServiceZone(tx, { name: "Cafe tables", departmentId: department.id });
    await configureZone(tx, { zoneId: zone.id, departmentId: department.id, orderStart: "table" });
    const table = await createTable(tx, { label: "C1", zoneId: zone.id });
    const menu = await createMenu(tx, { name: "Cafe drinks" });
    await addProductToMenu(tx, { menuId: menu.id, productId: v.productId("Water") });
    await publishWorkingMenu(tx, menu.id);
    await offerMenuThroughZone(tx, zone.id, menu.id);
    return { tableId: table.id, menuId: menu.id };
  });

  const tables = await send(plain, "GET", "/api/tables/state");
  expect(tables.status).toBe(200);
  const rows = tables.body as unknown as { id: string; zoneId: string }[];
  for (const [tableId, own, other] of [
    [f.restTable, v.tables.menuId, cafe.menuId],
    [cafe.tableId, cafe.menuId, v.tables.menuId],
  ] as const) {
    const table = rows.find((row) => row.id === tableId);
    expect(table).toBeDefined();
    const response = await send(plain, "GET", `/api/service-zones/${table!.zoneId}/offers`);
    expect(response.status).toBe(200);
    const menus = (response.body.offers as { menuId: string }[]).map((offer) => offer.menuId);
    expect(menus).toContain(own);
    expect(menus).not.toContain(other);
  }
});
