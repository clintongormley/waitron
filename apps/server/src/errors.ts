// A bare side-effect import: it makes TypeScript augment "@waitron/shared" rather than declare a
// fresh ambient module.
import "@waitron/shared";
import "@waitron/orders-sales/errors.js";
import type { Dining } from "@waitron/shared";
import type { VerifyFailure } from "@waitron/membership";
import type { ProbeFailure } from "@waitron/stream";
import type { JoinLimit } from "./box-join-requests.js";
import type { CancellationContext } from "./line-cancel-context.js";
import type { BillEditState } from "./order-drafts.js";
import type { UnservedDish } from "./finish-party-service.js";
import type { UnservedBillDish } from "./meal-end.js";

/**
 * This host's contribution to the shared error registry, by declaration merging. A code names the
 * DOMAIN CONCEPT, lowercase and dot-namespaced, never the throwing package; `server.*` is reserved
 * for facts about the process itself.
 *
 * No code's params may carry a secret: the shared error boundary
 * (`packages/server-kit/src/error-boundary.ts`) writes them into the response and the log, and the
 * unauthenticated recovery page shows the log's tail. A param holding a person's name, email or tax
 * number uses a name on `PERSONAL_LOG_KEYS` (`./log-personal-data.ts`), which the log masks, named
 * for whose it is (`guestName`, never a bare `name`).
 *
 * Reachability: every file that throws one of these imports "./errors.js" directly, and this
 * package has no public barrel — it is an application, not a library.
 */
declare module "@waitron/shared" {
  interface ErrorParams {
    "set_menu.moves_with_set_menu": { dishName: string };
    "set_menu.worked_out_by_bill": Record<string, never>;
    "module.not_prepared": { module: string };
    "module.providers_enabled": Record<string, never>;
    "module.disabled": { module: string };
    "handover.payment_difference": Record<string, never>;
    "handover.return_refused": { reason: string };
    "handover.return_outstanding": { operationId: string; sourceNodeId: string };
    "handover.return_not_outstanding": { sourceNodeId: string };
    /** A reset was ordered without accepting the loss, and this venue holds no completed return from that box. */
    "handover.reset_loss_unaccepted": Record<string, never>;
    "handover.reset_query_refused": { reason: string };
    "handover.old_box_data_query_refused": { reason: string };
    /** The download route's target is no longer the replaced old main box this box may ask. */
    "handover.old_box_data_unavailable": Record<string, never>;
    "handover.old_box_data_wipe_ordered": Record<string, never>;
    "handover.old_box_unreachable": Record<string, never>;
    /** Any other failure after reaching the old box; the cause is the error's log-only `reason`. */
    "handover.old_box_data_refused": Record<string, never>;
    "handover.old_box_data_too_large": Record<string, never>;
    /** Another download of the old main box's data is running, on this box or the old box. */
    "handover.old_box_data_busy": Record<string, never>;
    /**
     * A reset was ordered for a former main box other than the one whose key this box pinned when
     * it joined: the peer route answers no other old box's questions, so it would never collect it.
     */
    "handover.reset_not_previous_main": Record<string, never>;
    /**
     * A replaced old main box set aside, on its reset, invoice-record or working-time chains this
     * box lacks or holds differently. `recordsMissing` says some are missing rather than only
     * different, which picks the wording.
     */
    "chain.set_aside_on_reset": { nodeId: string; orderId: string; recordsMissing: boolean };
    "attendance.state_changed": Record<string, never>;
    "sale.department_missing": Record<string, never>;
    "department.operation_description_required": { departmentId: string | null };
    "table.delivery_in_progress": { tableId: string; workingOrderId: string };
    /** `field`: the form's field that asked for it. */
    "invoice_delivery.email_unavailable": { field?: string };
    /** `field`: the form's field that asked for it. */
    "invoice_delivery.printer_invalid": { field?: string };
    "invoice_delivery.receipt_invalid": Record<string, never>;
    "invoice_delivery.active": Record<string, never>;
    "invoice_delivery.not_found": Record<string, never>;
    /** The invoice customer download's tax number is on no issued invoice. */
    "invoice_customer.not_found": Record<string, never>;
    /** A tax-office month file is still being built, for this person or another; one builds at a time. */
    "tax_office.export_running": Record<string, never>;
    /** Building the month's file would take the disk below the low-space line, room included. */
    "tax_office.space_low": { freeBytes: number; neededBytes: number };
    /** A month file's writing was stopped before it took the disk under the low-space line, and
     * the partial file deleted; `writtenBytes` is how much the file had taken in by then. */
    "tax_office.space_ran_out": { writtenBytes: number };
    /** No ready month file on the box for this person. */
    "tax_office.download_missing": Record<string, never>;
    "invoice_delivery.full_invoice_required": Record<string, never>;
    /** Find a bill does not email this full invoice. */
    "invoice_delivery.corrective_only": Record<string, never>;
    /** Paper instead of A4 would print nowhere: the till resolves no receipt printer. */
    "invoice_delivery.receipt_unavailable": Record<string, never>;
    /** The agent's A4 claim is no longer the delivery's current one, or this process never handed it out. */
    "invoice_delivery.claim_lost": Record<string, never>;
    /** No page printer with that id, or no discovery entry an agent reported
     * recently enough for the discovered list to show it. */
    "page_printer.not_found": Record<string, never>;
    /** The discovery entry carries no office report, or one whose printer cannot print an A4 invoice. */
    "page_printer.not_printable": Record<string, never>;
    /** The page printer has no print agent to send it a test page; adding it again re-points it. */
    "page_printer.no_agent": Record<string, never>;
    "venue.business_day_invalid": {
      field: string;
      reason: string;
      clocksChangeOn?: string;
      saveFrom?: string | null;
    };
    "venue.time_zone_repair_not_needed": Record<string, never>;
    "venue.time_zone_repaired": {
      nodeId: string;
      timeZone: string;
      previousRevision: number;
      clockRevision: number;
      oldCategory: "missing" | "invalid";
      oldFingerprint: string;
    };
    "venue.business_day_changed": Record<string, never>;
    "venue.business_day_locked": { reason: string };
    "venue.detail_invalid": { field: string; reason: string };
    "venue.detail_read_only": { field: string };
    "venue.detail_locked": {
      field: string;
      reason: "geography_context";
    };
    "venue.detail_changed": { field: string };
    "fiscal.clock_drift": { seconds: number };
    /** An alert's code, never thrown: a correction the tax agency refused for a future date, and the
     * one the box issued again in its place. */
    "fiscal.correction_issued_again": { number: string; newNumber: string };
    "fiscal.certificate_not_used": Record<string, never>;
    "fiscal.certificate_too_large": Record<string, never>;
    "fiscal.certificate_diagnosis_busy": Record<string, never>;
    "fiscal.certificate_diagnosis_unavailable": Record<string, never>;
    "cloud.owner_recovery_admin_required": Record<string, never>;
    "cloud.owner_recovery_not_available": Record<string, never>;
    "cloud.address_lookup_expired": Record<string, never>;
    "cloud.unavailable": Record<string, never>;
    "cloud.tunnel_unavailable": Record<string, never>;
    "cloud.tunnel_conflict": Record<string, never>;
    "cloud.tunnel_plan_required": Record<string, never>;
    "cloud.tunnel_refused": Record<string, never>;
    "cloud.request_unavailable": Record<string, never>;
    "cloud.state_invalid": Record<string, never>;
    "cloud.emergency_spare_copy_unavailable": Record<string, never>;
    "cloud.menu_changed": { menuId: string; menu: string };
    "cloud.binding_conflict": Record<string, never>;
    "cloud.registration_conflict": Record<string, never>;
    "cloud.busy": Record<string, never>;
    "cloud.not_primary": Record<string, never>;
    "cloud.wrong_address": { address: string };
    "cloud.not_configured": Record<string, never>;
    "problem_report.conflict": Record<string, never>;
    "problem_report.invalid": Record<string, never>;
    "problem_report.not_found": Record<string, never>;
    "cloud.request_invalid": Record<string, never>;
    "cloud.request_not_found": Record<string, never>;
    "cloud.replacement_not_restored": Record<string, never>;
    "cloud.replacement_state_invalid": Record<string, never>;
    "cloud.replacement_refused": Record<string, never>;

    "emergency_copy.binding_invalid": { field: string };
    "emergency_copy.binding_expired": { expiresAt: string };
    /** A `-wal` or `-journal` beside the placed file. */
    "emergency_copy.journal_present": Record<string, never>;
    "emergency_copy.node_db_present": Record<string, never>;
    /** The `node.db` beside the file records the placement of a different binding. */
    "emergency_copy.other_binding_placed": Record<string, never>;
    "emergency_copy.hash_mismatch": Record<string, never>;
    "emergency_copy.integrity_failed": Record<string, never>;
    "emergency_copy.environment_mismatch": {
      copy: string | null;
      binding: string;
      process: string;
    };
    "emergency_copy.venue_mismatch": Record<string, never>;
    "emergency_copy.stream_mismatch": Record<string, never>;
    "emergency_copy.source_not_primary": Record<string, never>;
    "emergency_copy.chart_unverified": Record<string, never>;
    "emergency_copy.copy_node_known": Record<string, never>;
    "emergency_copy.chain_broken": { module: string };
    /** Vault key variables this process's environment sets, which would win over the copy's ring. */
    "emergency_copy.vault_key_in_environment": { variables: string[] };
    /** An existing `trading.env` names a node other than the copy. */
    "emergency_copy.trading_node_differs": Record<string, never>;
    /** An existing `trading.env` names an environment other than the binding's. */
    "emergency_copy.trading_environment_differs": Record<string, never>;
    /** Vault key variables an existing `trading.env` sets, which would replace the copy's ring. */
    "emergency_copy.vault_key_in_trading_env": { variables: string[] };
    /** A copy is placed, but the state folder holds no `trading.env`. */
    "emergency_copy.trading_env_missing": Record<string, never>;
    /** A copy is placed, but the ring in the state folder's `secrets.env`, if any, does not open its key. */
    "emergency_copy.placed_key_unopenable": Record<string, never>;

    /** Only a receipt, full invoice, kitchen ticket or refund receipt reprints on another printer. */
    "print_job.own_printer_only": { id: string };
    "print_job.payload_expired": { id: string };
    "print_job.sale_payload_expired": { id: string };
    /** The reprint's printer is disabled, deleted or narrower than the printout. */
    "print_job.printer_unsuitable": { id: string; printerId: string };
    /** This server owns the transient printer-discovery queue; the printing module owns persisted printers.
     * No free probe slot; retry after a request expires. */
    "printer.probe_busy": Record<string, never>;
    "printer.bluetooth_command_busy": { kind: "pair" | "forget"; seconds: number };
    /** Pair names an address the named print agent has not reported in a fresh Bluetooth scan. */
    "printer.bluetooth_not_discovered": { address: string };
    /**
     * A receipt printer was asked for at an address a print agent reported as an office printer.
     * Weaker than its name: it matches only the host text (ignoring case) and port an agent
     * reported recently (`isListed`, `print-api.ts`); a different port, a name instead of an
     * address, or an edit through PATCH is accepted.
     */
    "printer.office_printer": Record<string, never>;
    "account_action.delivery_unavailable": Record<string, never>;
    /** A captured message was asked for while email uses SMTP or is not configured. */
    "email.test_inbox_unavailable": Record<string, never>;
    /** The local capture inbox holds no message with the requested id. */
    "email.message_not_found": Record<string, never>;
    "email.retry_unavailable": Record<string, never>;
    "email.retry_address_mismatch": { field: "recipient" };
    "email.settings_not_allowed": Record<string, never>;
    /** A test message was asked for by someone whose own account has no email address to send to. */
    "email.test_recipient_missing": Record<string, never>;
    /** A required environment variable is absent or empty. `variable` is our own declared name. */
    "server.config_missing": { variable: string };
    /** A production start of a bundle whose release stamp names no release version. */
    "server.unreleased_build": Record<string, never>;
    /**
     * A restore's start is waiting to confirm the box's time before it names new invoice series.
     * `confirmed`: the waiting app holds a confirmation the start has not yet refused.
     */
    "server.waiting_for_clock": { confirmed: boolean };
    /**
     * A supplied environment variable cannot be used. Carries the variable NAME and a reason CODE,
     * never the value: an operator who pasted a secret into the wrong variable must not have it land
     * in an error's params.
     *
     * `value`/`otherVariable`/`otherValue` are the one exception, used only by `config.ts`'s
     * tick-cadence cross-checks: those compare TWO variables, either of which may be the one the
     * operator set, and a millisecond integer is not a secret.
     */
    "server.config_invalid": {
      variable: string;
      reason: string;
      value?: number;
      otherVariable?: string;
      otherValue?: number;
    };
    /**
     * A required node identity environment variable is unset (absent, or the empty string). `key`
     * is the variable NAME and is the only field: the value is never echoed, so a secret pasted into
     * the wrong variable cannot land in an error's params.
     */
    "server.node_config_missing": { key: string };
    /**
     * The node identity is malformed or names no node row in the venue database. `key` names the
     * variable and is the only field; the rejected value is not carried, for the reason
     * `server.node_config_missing` gives.
     */
    "server.node_config_invalid": { key: string };
    /**
     * A taxpayer's credential exists but this host cannot use it — a field the purpose registry
     * declares is absent from the sealed row, or its value is not one of the accepted ones. `field`
     * is a name from `PURPOSES`, so it is ours to echo.
     */
    "credentials.unusable": { purpose: string; field: string };
    /** No node with this id. The id is a caller-supplied uuid, not a secret. */
    "node.not_found": { id: string };
    "node.read_only": Record<string, never>;
    "upgrade.settings_stale": Record<string, never>;
    "upgrade.settings_busy": Record<string, never>;
    "upgrade.settings_unavailable": Record<string, never>;
    "node.spare": Record<string, never>;
    /**
     * This box's node.db holds neither a mode row nor a signing key for it, yet the held chart names
     * it something other than the serving primary: it may be a spare that lost its node.db, so it
     * refuses to start rather than sell beside the main box.
     */
    "node.state_missing": Record<string, never>;
    "node.membership_missing": Record<string, never>;
    /**
     * This box's node.db records an emergency copy of the venue that has not been activated (its
     * role is still `mirror`), or this start names another node id than the copy's, or none, so an
     * ordinary start refuses before it changes venue.db or node.db.
     */
    "node.emergency_copy_unactivated": Record<string, never>;
    /** A change carrying the dashboard's sign-in cookie was sent by a page other than the box's
     * own (`Origin` or `Sec-Fetch-Site`), so it was not run. */
    "management.origin_refused": Record<string, never>;
    "till.origin_refused": Record<string, never>;
    /** The box is stepping down: it takes no new request beyond the few that report its state. */
    "handover.stepping_down": Record<string, never>;
    /**
     * A box that holds a restriction, or is the source of an open handover, was asked to carry on
     * as the main box: it cannot undo a handover it knows of.
     */
    "handover.known_handover": { successorNodeId: string };
    /**
     * A box's signed query or handover offer came from a key this box's stored keys and held chart
     * do not vouch for; on the handover source routes, also a box it vouches for that is not the operation's
     * destination.
     */
    "handover.peer_unknown": Record<string, never>;
    /**
     * A final copy was asked of a box that has not stepped down for this operation: its
     * restriction is missing, is not a handed-over one, or names another operation, successor or
     * membership term; or this box holds no source record of the operation, or that record's
     * binding names another operation, another source or another destination.
     */
    "handover.not_stepped_down": { operationId: string };
    /**
     * A caller asked for the status, the final copy or the indicator of a handover operation this
     * box holds no record of.
     */
    "handover.operation_unknown": { operationId: string };
    /**
     * The final copy's file was missing or differed from the indicator, and a copy taken again
     * from venue.db does not match the indicator either: venue.db changed after the indicator was
     * signed.
     */
    "handover.final_copy_changed": { operationId: string };
    /**
     * The spare could not reach the box handing over to it, or what that box answered was not
     * something the spare can act on. The spare asks again by itself.
     */
    "handover.source_unreachable": Record<string, never>;
    /** A handover offer reached a box that is not a mirror, so it has no way to take over. */
    "handover.not_a_spare": Record<string, never>;
    /** An older spare refused an offer while another promotion was running. An abandoned handover can replay it. */
    "handover.promotion_running": Record<string, never>;
    /**
     * A handover offer's taxpayer, environment, chart term or chart digest differs from this box's
     * own, this box holds no chart, or its chart does not name the offer's source `serving-primary`.
     */
    "handover.membership_mismatch": { operationId: string };
    /** A handover was started on a box whose held chart does not name it the serving main box. */
    "handover.not_main_box": Record<string, never>;
    /** A handover was started in a venue where no enabled module can prepare a promotion. */
    "handover.venue_not_supported": Record<string, never>;
    /**
     * A handover named a box the held chart does not list as a spare, or a spare answered that the
     * operation is no longer waiting for the offer.
     */
    "handover.destination_not_spare": { destinationNodeId: string };
    /**
     * This box's own `nodes` lacks a row for the chosen spare holding the key the chart vouches
     * for, so the copy it would send could not start that spare.
     */
    "handover.destination_not_joined": { destinationNodeId: string };
    /** A handover named a spare whose chart address is empty or is this box's own. */
    "handover.destination_unaddressable": { destinationNodeId: string };
    /** A handover's spare did not answer in time, or gave an answer this box could not verify. */
    "handover.destination_unreachable": { destinationNodeId: string };
    /** A start request repeats a handover this box closed at a restart, before it stepped down. */
    "handover.restarted_before_stepdown": Record<string, never>;
    /**
     * A newer chart stepped this box down while a handover was starting, so the handover did not
     * go ahead. Also the refusal stored when the restricted start closes that handover.
     */
    "handover.superseded_during_start": Record<string, never>;
    /**
     * A start request repeats a handover whose taxpayer, environment, chart term or chart digest
     * differ from this box's own now, so this box closed it rather than offer it again.
     */
    "handover.membership_changed": Record<string, never>;
    /** A handover's two boxes hold different values in `backup.env`. */
    "handover.backup_settings_differ": Record<string, never>;
    /**
     * A handover's two boxes switch off different modules in their settings, or run images shipping
     * different migrations, or the copy's journal stands behind the receiving box's image.
     */
    "handover.modules_differ": Record<string, never>;
    "handover.key_ring_mismatch": Record<string, never>;
    "handover.source_check_failed": Record<string, never>;
    /** The box handing over could not read `file`, one of its own files a handover needs. */
    "handover.settings_unreadable": { file: string };
    /** A handover's spare could not read `file`, one of its own files a handover needs. */
    "handover.destination_settings_unreadable": { file: string };
    /**
     * A start request repeats a handover whose settings on this box differ from those its stored
     * offer signed, so this box closed it rather than offer it again.
     */
    "handover.settings_changed": Record<string, never>;
    /** A final-state indicator's signature is not the handing-over box's own. */
    "handover.indicator_untrusted": Record<string, never>;
    /** The copy has no matching confirmation for this handover. */
    "handover.copy_mismatch": Record<string, never>;
    /** The copy fails the database's own integrity check. */
    "handover.copy_damaged": Record<string, never>;
    /** The archive does not admit this mirror's key under its held main box. */
    "handover.copy_predates_destination": Record<string, never>;
    /** The selected backup file is not under the backup key this box holds; only the master key
     * `keyName` names opens it. */
    "handover.backup_needs_master_key": { keyName: string };
    /** A declaration got an answer, or activation got no restriction naming this successor. */
    "handover.source_still_answering": { sourceServersUrl?: string };
    /** Neither a verified answer nor one of the allowed silence reasons was obtained. */
    "handover.source_not_established": Record<string, never>;
    /** Only this source's prepared controlled destination may be replaced. */
    "handover.controlled_unresolved": { operationId?: string };
    /** `module`'s records in the copy a spare received fail that module's own check. */
    "handover.chain_broken": { module: string };
    /** The old box's retained selections and the spare's own would leave their file too little room. */
    "handover.preparation_state_too_large": Record<string, never>;
    /**
     * At the start that places the accepted copy, this box's own preparation file could not be read
     * or could not take the old box's retained selections, so the copy was not placed.
     */
    "handover.preparation_state_unusable": Record<string, never>;
    /**
     * At the start that places the accepted copy, a file step failed with `errno`. The copy is kept
     * and pressing Retry on the recovery page tries again.
     */
    "handover.placement_failed": { errno: string };
    /**
     * At the start that places the accepted copy, the disk ran out of room with the copy needing
     * `neededBytes`. The copy is kept and pressing Retry on the recovery page tries again.
     */
    "handover.placement_no_room": { neededBytes: number };
    "handover.no_room_at_offer": Record<string, never>;
    /**
     * The spare has too little room to place the copy it accepted. It asks the old box to give up
     * filing once there is room.
     */
    "handover.no_room_to_place": Record<string, never>;
    /** `module`'s summary, worked out from the received copy, is not the one the old box signed. */
    "handover.summary_mismatch": { module: string };
    /** The spare could not work out `module`'s summary from the copy it received. */
    "handover.summary_unreadable": { module: string };
    /** The copy has no usable record of the spare that would have to start from it. */
    "handover.copy_lacks_destination": Record<string, never>;
    /** The person who authorised the handover may not move the venue, according to the copy. */
    "handover.authoriser_not_permitted": Record<string, never>;
    /**
     * The old box answered this box's acceptance with something other than a relinquishment of
     * exactly what it accepted, so this box has not taken over filing and keeps asking.
     */
    "handover.relinquishment_invalid": Record<string, never>;
    /**
     * This box's held chart no longer has the operation's source as the main box, so this box asks
     * the old box for nothing more and does not take over from it. A chart naming the old box again
     * clears it.
     */
    "handover.source_no_longer_main": { operationId: string };
    /**
     * The file this box accepted is missing, so it does not ask the old box to give up filing: that
     * would leave neither box able to go forward.
     */
    "handover.accepted_copy_missing": Record<string, never>;
    /** `POST /api/node/enrol-self` not proven to come from this box: a non-loopback address, or the
     * remote staff entrance. Self-enrol is a
     * loopback-only trust gate: anything that can reach the box's loopback can already read its
     * vault, so enrolling a loopback caller grants nothing new; a LAN caller must not. */
    "node.enrol_not_local": Record<string, never>;
    /** This node cannot give a print agent a token: it is not the serving main box, or, on a spare,
     * the main box its chart names could not be reached or did not give one (`node-enrol-api.ts`,
     * `print-agent-enrol-api.ts`). */
    "node.enrol_unavailable": Record<string, never>;
    /**
     * The HTTP listener's socket failed to bind. `code` is the raw OS error code (`EADDRINUSE`,
     * `EACCES`) — never the `Error` itself, whose `.message` can embed the bind address. `listener`
     * names any listener but the main one.
     */
    "server.listen_failed": { port: number; code: string; listener?: string };
    /**
     * `StartedServer.close()` rejected during a signal-initiated shutdown. `errorCode` is `codeOf`'s
     * structured classification, never the caught value's `.message`.
     */
    "server.shutdown_failed": { errorCode: string };
    "box.shutdown_in_progress": Record<string, never>;
    "box.shutdown_spare_unchecked": Record<string, never>;
    "box.shutdown_bucket_unchecked": Record<string, never>;
    "box.shutdown_unavailable": Record<string, never>;
    /**
     * Shutdown did not finish within the deadline, so the process is exiting anyway (a box restarts
     * by SIGTERM → shutdown → exit → Docker restart, so a shutdown that never finishes is a box that
     * never comes back). Logged only. Not logged when `close()` has already rejected: that exit is
     * `server.shutdown_failed`.
     */
    "server.shutdown_timeout": { deadlineMs: number };
    /**
     * A caught value that is NOT an AppError reached the till API's `run` wrapper — an unclassified
     * fault. The response carries only this code and no params, so nothing internal leaks; `run`
     * logs the `codeOf` classification under `till.failed`.
     */
    "server.internal": Record<string, never>;
    /**
     * The container's start-up program was given arguments, which it never takes: `docker compose
     * run app <command>` appends `<command>` to it. No params: the arguments are operator input.
     * `runEntry` (`node-entry.ts`) prints the first and a count of the rest on stdout, and never
     * writes them to the recovery state.
     */
    "server.entry_arguments_refused": Record<string, never>;
    /**
     * The database could not be reached. Nothing constructs it; `classifyBootFailure`
     * (`boot-failure.ts`) returns it and the recovery page has wording for it.
     */
    "provisioning.database_unreachable": { attempts: number };
    /**
     * A driver failure whose message says the database lacks a table or column this image expects.
     * A classification by `classifyBootFailure` (`boot-failure.ts`) of an already-thrown error;
     * nothing constructs it with params, and the recovery page renders fixed text keyed on the code.
     */
    "provisioning.schema_mismatch": { errcode: number | null };
    /**
     * This host is configured for one environment and the database belongs to another. Thrown
     * before migrations run, so nothing is written. Neither value is a secret — both are already in
     * the host's own configuration.
     */
    "deployment.environment_mismatch": { databaseEnvironment: string; hostEnvironment: string };
    /**
     * The demo seed was asked to write sample data — menu, staff and back-dated fiscal
     * records — under a production stamp. Refused before anything is written: a production chain
     * can never be corrected (CLAUDE.md §5). `environment` is the resolved host value — always
     * `production`, the only value refused — and not a secret.
     */
    "deployment.demo_data_refused": { environment: string };
    /**
     * An append-only trigger is absent or carries other text: found after migrating, the start is
     * refused; found while trading, the server stops. Both lists hold trigger names, never a secret.
     */
    "append_only.triggers_changed": { missing: string[]; altered: string[] };
    /**
     * A start found an append-only trigger missing before migrating, and migrating put it back.
     * Built as data by `appendOnlyRestoredAlertSource`, never thrown.
     */
    "append_only.triggers_restored": Record<string, never>;
    /**
     * An inbound hosted-payment webhook failed signature verification; nothing acts on the event
     * until the `payments.stripe` `webhookSecret` verifies the raw bytes. Carries NOTHING — never the
     * signature, the raw body or the secret.
     */
    "payment.webhook_signature_invalid": Record<string, never>;
    /**
     * A verified webhook whose `external_ref` resolves to no local `initiated` payment. Log-only,
     * never thrown: the route acks 2xx so Stripe stops retrying, and `reconcile`'s `missing_local`
     * class backstops the settlement.
     */
    "payment.webhook_unresolved": { provider: string; externalRef: string };
    "payment.provider_in_use": { activeReaders: number; readerNames?: string[] };
    "payment.provider_disabled": { providerId: string };
    "payment.not_stuck": { paymentId: string };
    "payment.resolve_unsupported": { providerId: string };
    "reader.check_unsupported": { providerId: string };
    "payment.outcome_unknown": {
      paymentId: string;
      reason: "unreachable" | "ambiguous" | "refund_reference_missing";
      providerStatus?: string;
    };
    /** No card reader with this id. `id` is the reader uuid the caller already holds, not a secret. */
    "reader.not_found": { id: string };
    /** Adoption names a reference absent from the provider account. Public provider id only. */
    "reader.not_listed": { providerId: string };
    /**
     * A Delete asked the provider to remove the reader an adoption names after the
     * adoption's list request began, whether or not the provider removed it. Public provider id only.
     */
    "reader.removed_while_adding": { providerId: string };
    /**
     * A reader operation was asked for a provider that has no sealed credential. `providerId` is the
     * public provider token (`"sumup"`/`"stripe"`), never a credential.
     */
    "reader.provider_disconnected": { providerId: string };
    /**
     * A Delete of this reader is running, so a second Delete, a change of the profiles it is
     * assigned to, or an adoption of the same provider reader (`providerRef`) is refused until it
     * ends. `readerId` is the reader's
     * uuid, which the reader list shows under the same permission; not a secret.
     */
    "reader.unpair_in_progress": { readerId: string };
    /**
     * An active card reader's battery is at or below the warning floor — a dashboard alert, not a
     * thrown request error (`alert-sources.ts`). `reader` is the display name, `percent` a whole
     * percentage; neither is a secret.
     */
    "reader.battery_low": { reader: string; percent: number };
    "device.battery_low": { device: string; percent: number };
    "reader.status_unavailable": { reader: string };
    "reader.offline": { reader: string };
    /** The till was asked to ring a sale with no lines; refused before any menu read or fiscal write. */
    "sale.empty_basket": Record<string, never>;
    "sale.charged_not_recorded": {
      workingOrderId: string;
      reason:
        | "disk_full"
        | "clock_unusable"
        | "clock_unconfirmed"
        | "issuance_refused"
        | "partial_refund";
      recoveryUrl?: string;
    };
    /** An extras pick on a dish not sold in whole portions: its unit is kg, g or mg (`soldBy:
     *  "weight"`), else allows decimal places (`"fraction"`), else measures an amount, such as ml
     *  (`"measure"`). A child line is priced at the dish's quantity times the pick count, so on such
     *  a dish an extra's quantity would not be a number of extras. */
    "extras.unsupported_product": {
      productId: string;
      soldBy: "weight" | "fraction" | "measure";
    };
    /**
     * A line's free-text kitchen `note`, after trimming, is longer than the limit. `length` is the
     * trimmed length and `limit` the cap.
     */
    "working_order.note_too_long": { length: number; limit: number };
    /**
     * An operation needed an open shift session and none was supplied — the till's session cookie was
     * absent or named no open session. The cookie's value is never echoed.
     */
    "session.required": Record<string, never>;
    /**
     * A till request named a person who is not the one signed in on the device, or named nobody.
     * `personId` is the person named, or `null` when there was no id.
     */
    "session.person_not_signed_in": { personId: string | null };
    // `working_order.not_found` is declared in @waitron/db's errors.ts.
    /**
     * A request was made from a copy of an order that another write has since changed: the
     * `revision` it carried, or the way of selling it showed, is not the order's. `revision` is
     * the order's current one; the caller reloads the order and tries again.
     */
    "working_order.out_of_date": { workingOrderId: string; revision: number };
    "working_order.automatic_settlement": Record<string, never>;
    "sale.full_invoice_unavailable": Record<string, never>;
    "invoice.choice_locked": Record<string, never>;
    /** The bill's invoice type or customer is no longer the one the till showed for it. */
    "invoice.choice_changed": { workingOrderId: string };
    /**
     * Declared by `@waitron/venue-service` too, with the same params. When an order opens: a request
     * for a way its department or region does not offer, `dining` being the way they fix. On a
     * switch: an order whose own department does not leave the way to the till, or in a region
     * without takeaway VAT, `dining` being the order's way.
     */
    "order.dining_fixed": { dining: Dining };
    /** The order's way of selling can no longer be switched: its kitchen has it, or a payment has started. */
    "order.dining_locked": { reason: "sent" | "paid" };
    /** Dishes move only between two orders sold the same way (eaten here or taken away). */
    "order.dining_differs": { fromOrderId: string; toOrderId: string };
    /** A switch to takeaway names, in `lineIds`, the custom lines still needing a takeaway rate. */
    "order.custom_item_rate_required": { workingOrderId: string; lineIds: string[] };
    /**
     * A working order this caller tried to REOPEN or AMEND is not `placed` (still open, settled,
     * abandoned, or absent — one code for all).
     */
    "working_order.not_placed": { workingOrderId: string };

    "working_order.not_settled": { workingOrderId: string };
    /**
     * `handOver` (through `handOverOrder`) found the order ALREADY collected, or a move to another
     * station found the order handed over. Caught before the
     * write because `working_orders_enforce_transition` permits the `collected_at` stamp only from
     * NULL, so a second stamp would surface as a raw trigger error.
     */
    "working_order.already_collected": { workingOrderId: string };
    // `table.not_found` is declared in @waitron/db's errors.ts.
    /**
     * The name is already in use in this venue. A floor-plan save sends `label`, the saved label
     * asked for; with `takenBy`, the saved table is left with no short name and another zone's
     * table, named by `takenBy`, shows that name as its own short name. A till's name for today
     * sends `todayName`, the name asked for, with `field: "name"`; it is masked in the log because
     * it is normally a booking's surname, and `field?: never` keeps it from travelling as `label`.
     */
    "table.label_taken":
      { label: string; takenBy?: string; field?: never } | { todayName: string; field: "name" };
    /** A floor-plan save sent a short name another table holds; `takenBy` is that table's full name. */
    "table.short_name_taken": { shortName: string; takenBy: string; field: "shortName" };
    "table.inactive": { tableId: string };
    /** A change to today's plan named a table with no today's row, or a spare where it needs a place. */
    "table.not_on_today_plan": { tableId: string };
    /** A change to today's plan named a table taken off for today. */
    "table.taken_off": { tableId: string };
    /** A change to today's plan would move, turn or place a fixed table. */
    "table.fixed": { tableId: string };
    /** A change to today's plan would turn or take off a table in one of today's merges. */
    "table.merged": { tableId: string };
    /** Taking a table off for today found an order with food on its way to it. */
    "table.delivery_pending": { tableId: string };
    /** A delivery move named a table outside the order's recorded zone. */
    "table.delivery_other_zone": Record<string, never>;
    /** Mark moved would join separate tables while a member has an open delivery order. */
    "table.open_delivery_order": { tableId: string };
    /**
     * The table still needs clearing (`dining_tables.needs_clearing_since` is set), so
     * no party may be seated at it, moved to it or joined to it until Mark cleared.
     */
    "table.needs_clearing": { tableId: string };
    /**
     * The table's reset row waits for Mark moved, so no party may be seated at it, moved to it or
     * joined to it, and it may not be merged.
     */
    "table.needs_moving": { tableId: string };
    /**
     * A bill was moved to a table its own party already holds, a party joined a table it holds, or
     * guests were moved to the only table their party holds.
     */
    "table.already_in_party": { tableId: string };
    /**
     * Split a table named a table the party does not hold, or the id names no table. One code for
     * both, so the answer does not confirm another party's table exists.
     */
    "table.not_joined": { tableId: string; partyId: string };
    /** Split a table named the party's only table, which would leave the party with none. */
    "table.not_shared": { tableId: string; partyId: string };
    /** A party still holds the table, so no party may be seated at it (`openTab`). */
    "tab.already_open": { tableId: string };
    /**
     * A party verb found the party is not open — Finish, a new service command, an unpaid
     * departure, or a bill action on a party's bill (`guardParty`) — or the id names no party, or a
     * party id in a route is not a UUID. One code for all, as `tab.not_open` is.
     */
    "party.not_open": { partyId: string };
    "party.not_found": { partyId: string };
    /**
     * A command carried a party revision another write has since moved past, so it was prepared
     * from a stale copy of the party; or it named a party it read at a table or on a bill where that
     * party no longer is, or read a table free that this party now holds (`refuseMovedParty`).
     * `revision` is the party's current one; the caller reloads and acts again. The sibling of
     * `working_order.out_of_date`.
     */
    "party.out_of_date": { partyId: string; revision: number };
    /**
     * Finish table found a bill of the party — its own, or one kept by a party merged into it — that
     * still owes, or a closed bill paid over its total whose extra money is still held.
     */
    "party.bill_outstanding": { partyId: string };
    "party.unserved_dishes": { partyId: string; dishes: UnservedDish[] };
    "unpaid_departure.nothing_outstanding": { partyId: string };
    /**
     * Record unpaid departure found a bill it would invoice — open, or presented with no invoice
     * yet — holding a dish the kitchen is not making: never sent, held in its group or by its
     * kitchen item, or waiting for the pass and not served whole. Staff
     * cancel it first.
     */
    "unpaid_departure.unfired_dishes": { workingOrderId: string };
    /** Print the bill found the bill already has its ticket. */
    "meal_end.already_issued": { workingOrderId: string };
    /**
     * Print the bill found the bill needs paper (a simplified invoice, or a full invoice not staged
     * for A4 or email) and this device's receipts resolve to no printer.
     */
    "meal_end.no_printer": { workingOrderId: string };
    /**
     * Print the bill found the full invoice staged for A4 or email could not be handed to that
     * destination (an A4 printer switched off since it was chosen, or the delivery not queued), so
     * nothing was issued. Staff choose another destination and print again.
     */
    "meal_end.delivery_unavailable": { workingOrderId: string; medium: "a4" | "email" };
    /**
     * Print the bill found dishes on the bill neither served in full nor cancelled, and was not told
     * to print anyway.
     */
    "meal_end.unserved_dishes": { workingOrderId: string; dishes: UnservedBillDish[] };
    /** What giving money back on the receipt would do now is not what its preview showed, or the
     * receipt has a refund the press did not list. */
    "give_back.changed": { saleId: string };
    /** A give-back's card refund was not made, so nothing went back on that part. */
    "give_back.refund_failed": { refundId: string; tenderId: string };
    /** Why Give money back shows a dish nothing to give back: the payments on account
     * `invoiceNumbers` the ticket took off paid for it. A reason it shows, never thrown. */
    "give_back.paid_by_advance": { invoiceNumbers: string[] };
    /** Dishes that would be corrected, or goodwill, while the receipt's closed bill is still paid
     * `money` over its total. */
    "give_back.overpaid_first": { money: string };
    "invoice_correction.not_settled": { saleId: string };
    /** The cash a correction's cash request asks for is more than the invoice's cash payments still
     * hold for the sale, tips not counted. */
    "invoice_correction.cash_short": { correctionId: string; cashLeft: string; amount: string };
    /** The invoice already has a correction that is still open. */
    "invoice_correction.already_open": { saleId: string; correctionId: string };
    /** Change customer is refused while a give-back on the invoice is still open. */
    "customer_change.give_back_open": { saleId: string; correctionId: string };
    /** The payments a correction of the invoice pays from, its own and those of the advances it
     * took off, hold less money still refundable than the correction would give back. */
    "invoice_correction.money_short": { saleId: string; moneyLeft: string; gross: string };
    /** A refund on an advance's payment, while the invoice's own payments still hold `money`
     * outside the correction. */
    "invoice_correction.own_money_left": { correctionId: string; money: string };
    /** A refund on an advance's payment, while the advance `invoiceNumber`, taken off before it,
     * still holds `money` outside the correction. */
    "invoice_correction.advance_money_left": {
      correctionId: string;
      money: string;
      invoiceNumber: string;
    };
    "invoice_correction.not_found": { correctionId: string };
    /** The correction belongs to another invoice, or has ended. */
    "invoice_correction.not_open": {
      correctionId: string;
      state: "open" | "filed" | "discarded" | "closed";
    };
    /** The refund would give back more than the correction has left; what it has left. */
    "invoice_correction.leg_too_large": { correctionId: string; left: string };
    /** None of the correction's refunds has given money back yet, so there is nothing to file. */
    "invoice_correction.nothing_back": { correctionId: string };
    /** Close refused: money has gone back and the correction can still be filed on this box. */
    "invoice_correction.still_correctable": { correctionId: string };
    /** The split asked with is no longer what this correction would file; the fresh one. */
    "invoice_correction.split_changed": {
      saleId: string;
      gross: string;
      vatBreakdown: Array<{ rate: string; base: string; tax: string }>;
      moneyRefundable: string;
    };
    "invoice_correction.chain_unsound": { saleId: string };
    /** A refund on the invoice is still waiting for the card company's answer: one of the
     * correction's when filing or ending it, any refund on the invoice when opening one. */
    "invoice_correction.refund_pending": { saleId: string; refundId: string };
    /** A cash payment asked to join a correction through Refund a payment; cash goes back through
     * the correction's own cash request. */
    "invoice_correction.cash_route_only": { correctionId: string };
    /** An incident: an open correction's earliest refund went through over an hour ago, at
     * `completedSince`; the payment check's alert. */
    "invoice_correction.unfinished": {
      correctionId: string;
      saleId: string;
      moneyBack: string;
      completedSince: string;
    };
    /** An incident: a correction's money all went back, but filing its corrective automatically on
     * the opening approval was refused with the code `refusal`; the payment check's alert. */
    "invoice_correction.filing_refused": {
      correctionId: string;
      saleId: string;
      moneyBack: string;
      refusal: string;
    };
    /** The bill cannot be closed as a deferred payment; `reason` says why. */
    "deferred_close.ineligible":
      | {
          workingOrderId: string;
          reason:
            "non_positive" | "prior_tender" | "correction" | "void" | "final_without_deferral";
        }
      | {
          workingOrderId: string;
          /** An old box invoiced a card charge of this bill before it returned its records. */
          reason: "sold_by_old_box";
          /** That invoice, as printed, and the day it was issued (`YYYY-MM-DD`). */
          invoiceNumber: string;
          issuedOn: string;
        };
    /** The request's invoice type or total is not the bill's. */
    "deferred_close.conflict": { workingOrderId: string };
    "draft.taken_over":
      | { draftId: string; ownerId: string; ownerName: string }
      | {
          billId: string;
          draftId: string | null;
          ownerId: string;
          ownerName: string | null;
          edit: BillEditState;
          conflicts?: BillEditState[];
        };
    /** The draft has been submitted, so no command can act on it. */
    "draft.already_submitted": { draftId: string };
    "draft.out_of_date":
      | { draftId: string; revision: number }
      | {
          billId: string;
          draftId: string | null;
          revision: number | null;
          edit: BillEditState;
        };
    /**
     * The id names no draft that is open or submitted, or names one of another party than the one
     * the request is on. A discarded draft is not found.
     */
    "draft.not_found": { draftId: string };
    /**
     * A group command needs a HELD group — a join, a move into or out of one, a fire, a reorder —
     * and this one has fired. `groupId` is the group named or the group a moved line sits in.
     */
    "group.not_held": { groupId: string };
    /** Fire now named a held dish that has been cancelled in full: nothing is left to send. */
    "group.line_cancelled": { lineId: string };
    /**
     * A snooze, or clearing one, named a held group that is not the one waiting: the party's first
     * held group is. `groupId` is the group named.
     */
    "group.not_waiting": { groupId: string };
    /**
     * No group of this party has the id (a removed group included), a moved line is not a dish
     * line in one of the party's groups, or a served line is not a dish line on a bill of the party.
     * One of the two ids is named.
     */
    "group.not_found": { groupId: string } | { lineId: string };
    /**
     * A bill holding a line of a held group was asked to move to the counter. A counter order has
     * no party and so no groups to hold the line in; fire the group first.
     */
    "group.held_leaves_party": { tabId: string; lineNo: number };
    /**
     * A line was named while its group is held, or marked served before the waiter has asked for
     * it or while one of its extras is held.
     */
    "group.line_held": { tabId: string; lineNo: number };
    /** The advances taken on a bill are worth more than its meal, so the rest's invoice would
     * come to less than nothing. */
    "advance.exceeds_bill": { mealTotal: string; advances: string };
    /** Keep the difference that would keep nothing, or naming another amount staying on the
     * booking's payment than the bill leaves now, `kept`. */
    "advance.keep_changed": { workingOrderId: string; kept: string };
    /** The booking's payment `advanceSaleId` is not one Pay lists today, or a bill has already
     * taken it off, or nothing is left of it. */
    "advance.not_waiting": { advanceSaleId: string };
    /** Keep the difference on a booking's payment while `workingOrderId`, another bill of the
     * same party, is still open: the payment's credit could be owed to that bill. */
    "advance.party_bill_open": { workingOrderId: string };
    /** A refund of the advance `saleId` after the invoice `finalSaleId` took it off, unless it can
     * correct both (`refuseUncorrectableAdvance`). `invoiceNumber` is `finalSaleId`'s own number, or
     * that of the full invoice it was since made; its own payments still hold `finalMoneyLeft`.
     * While its bill is not fully paid, that is what has been paid on it so far, and `reopenBill`
     * marks a table's bill, `finalNotFullyPaid` any other with something paid on it. */
    "advance.taken_off_final_invoice": {
      saleId: string;
      finalSaleId: string;
      invoiceNumber: string;
      finalMoneyLeft: string;
      finalNotFullyPaid?: true;
      reopenBill?: true;
    };
    /** The bill `workingOrderId` was to be issued, paid or closed while a correction of its advance
     * `saleId`, numbered `invoiceNumber`, is still open. */
    "advance.correction_open": { workingOrderId: string; saleId: string; invoiceNumber: string };
    "bill.allergy_answered": { billId: string };
    "bill.unsent_dishes": { billId: string };
    /** A cancel of one or several dishes that removes their charge would leave the bill paid off, so
     * the box would issue its invoice or settle it; it is refused unless the request carries
     * `closeConfirmed: true`. `billTotal` is the bill's total before and after the whole request. */
    "bill.cancel_would_close": {
      workingOrderId: string;
      billTotal: { before: string; after: string };
    };
    /** An incident: an order for collection was cancelled, and the card provider shows `amount` of
     * its payment returned by a refund this box has no record of. */
    "bill.collection_refunded_elsewhere": { orderId: string; orderNumber: number; amount: string };
    /** Moving the last dish off a bill would leave the applied money on an empty bill. */
    "bill.received_exceeds_total": { workingOrderId: string; excess: string };
    /** An answer to "Has this table paid?" for a bill that carries no copy mark, or is no longer open
     * or placed. */
    "copied_bill.not_marked": { workingOrderId: string };
    /** A bill copied from the old box is refused a new payment, Pay for items, Print bill, Left
     * unpaid, Close without paying, Close as paid later, Reopen bill, closing a reopened bill,
     * cancelling, and dishes moved onto or off it, until it is answered; a card payment already under way still completes. */
    "copied_bill.unanswered": { workingOrderId: string };
    /**
     * The bill would come to less than its payments on account with their own receipts.
     * `advances` is what the receipts credit, and `excess` is the shortfall.
     */
    "bill.below_advances": { workingOrderId: string; advances: string; excess: string };
    /** Paying for chosen items chose every dish on the bill: that is paying the whole bill. */
    "bill.all_items_chosen": { workingOrderId: string };
    /** Keep as tip on a bill that holds nothing paid over its total. */
    "bill.not_overpaid": { workingOrderId: string };
    /** Keep as tip or a refund asking for an amount that no longer matches what the bill is paid over
     * its total now, `overpaid`. */
    "bill.overpaid_changed": { workingOrderId: string; overpaid: string };
    /** Printing a bill, recording it as an unpaid departure, or taking a booking's advance off it,
     * when it holds, or would then hold, more than it comes to; or closing a reopened bill that comes
     * to less than its advances, itself or before another bill is paid; or moving a paid bill to the
     * Counter while it holds more than it comes to. */
    "bill.overpaid": { workingOrderId: string };
    /**
     * Money has been taken on the bill. Paying it in one go by the
     * single-payment routes, placing it and merging it with another bill are refused while it has
     * any pending or received bill payment, even one given back in full; abandoning it and finishing its table are refused while it still holds money,
     * except by Reopen bill, which moves the money to the reopened bill. Close without paying's
     * cancel refuses a bill holding a payment on account, or a placed bill with no receipt that
     * holds any money.
     */
    "bill.payments_received": { workingOrderId: string };
    /** The bill has been presented (placed), so it takes no new order. */
    "bill.presented": { workingOrderId: string };
    /** The bill is closed (paid, or closed as a deferred payment), so it takes no new order, and moves
     * only to the Counter, while it has kitchen food to come. */
    "bill.paid": { workingOrderId: string };
    /** Close this bill is for a bill with no dishes on it; one was added since the till read it. */
    "bill.not_empty": { workingOrderId: string };
    /** Close this bill would leave the seated party no bill to show; Finish table frees the table. */
    "bill.last_bill": { workingOrderId: string };
    /** An order named a bill that is not the party's: a bill of another party, or of none. */
    "bill.other_party": { workingOrderId: string };
    "bill.pay_before_send": Record<string, never>;
    "bill.pay_or_remove_before_move": Record<string, never>;
    "bill.not_at_table": { workingOrderId: string };
    /** Close without paying: the bill is no longer as the till showed it. */
    "bill.changed": { workingOrderId: string };
    /** Close without paying: the payments already cover the served dishes. */
    "bill.served_dishes_paid": { workingOrderId: string };
    /** Close without paying: the unserved dishes can't be taken off the receipt, because it spreads
     * its amounts across VAT rates or takes off a payment on account they were counted against. */
    "bill.receipt_not_reducible": { workingOrderId: string };
    /** Reopen bill refuses a bill its party left without paying; `/split-after-print` only once
     * that party has closed and the request names no table or counter to reopen it at. */
    "bill.left_unpaid": { workingOrderId: string };
    /** The bill is open, was abandoned or holds no receipt, so there is nothing to reopen. */
    "bill.not_closed": { workingOrderId: string };
    /** The bill was closed, has been reopened and has not closed again. */
    "bill.reopened": { workingOrderId: string };
    "bill.collection_cancelled": { workingOrderId: string };
    /** Corrections took the bill's receipt or full invoice, and its payments on account, to zero. */
    "bill.closed_at_zero": { workingOrderId: string };
    /** Close, no changes: the bill differs from the bill as last closed. */
    "bill.changed_since_last_close": { workingOrderId: string };
    /** A reopened bill would charge a dish less than was given back on it, as goodwill or for the dish. */
    "bill.dish_holds_goodwill": { workingOrderId: string };
    /** A close names a bill with no open reopening. */
    "bill.not_reopened": { workingOrderId: string };
    /** Reopen bill found no ticket on the bill. */
    "bill.not_issued": { workingOrderId: string };
    /**
     * Reopen bill found dishes neither served in full nor taken off service, printed with Print
     * anyway; Mark served on `released` ones lets it carry on. `canStop`: the asking device may stop
     * dishes (no device, or a profile with `take-orders`), something on the bill was served or its
     * charge kept, and the bill was not handed over.
     */
    "bill.unserved_dishes": {
      workingOrderId: string;
      dishes: UnservedBillDish[];
      canStop: boolean;
    };
    /**
     * A merge, or a move of every dish, would move `workingOrderId`'s full invoice onto
     * `intoWorkingOrderId` without the till saying which customer the dishes are invoiced to, or
     * either bill's full invoice changed since the till asked, or a move sent an answer but leaves
     * something on `workingOrderId`.
     */
    "bill.merge_invoice_choice_required": { workingOrderId: string; intoWorkingOrderId: string };
    /**
     * A merge or move of dishes from `workingOrderId` into `intoWorkingOrderId`, a bill holding
     * `percentBp` off the whole bill (its first such percentage), was sent with no answer to Keep
     * or Discard while a discount of the dishes' old bill would go with them or be dropped.
     */
    "bill.original_discounts_choice_required": {
      workingOrderId: string;
      intoWorkingOrderId: string;
      percentBp: number;
    };
    /** No bill payment was found for `paymentId`, the id the caller sent. */
    "bill.payment_not_found": { paymentId: string };
    "bill.payment_not_stuck": { paymentId: string };
    /**
     * What became of a pending card bill payment is not confirmed, so nothing was recorded and the
     * payment stays pending. `reason`: `unreachable` (the provider could not be asked), `ambiguous`
     * (the provider's answer, or its row's state named by `providerStatus`, does not settle it),
     * `attempting` (the provider row is still attempting, so the card may yet be charged),
     * `copied` (no provider row on a bill from a copy: the reader's row may not have reached it).
     */
    "bill.payment_outcome_unconfirmed": {
      paymentId: string;
      reason: "unreachable" | "ambiguous" | "attempting" | "copied";
      providerStatus?: string;
    };
    /**
     * A refund asked for more than the bill payment can still give back. `applied` and `tip` are
     * what it can: a refund may take up to `applied`, and the tip comes back only with the whole of
     * what is left of the payment.
     */
    "bill.refund_exceeds_payment": { paymentId: string; applied: string; tip: string };
    "tender.refund_exceeds_payment": { tenderId: string; applied: string; tip: string };
    "tender.refund_exceeds_cancelled": { tenderId: string; cancelled: string };
    /** A refund, outside Correct invoice, of payment money beyond what the cancelled dishes it pays
     * for still owe and what Correct invoice could not give back now. */
    "tender.refund_needs_correction": { tenderId: string };
    /** A refund, outside Correct invoice, of the money a payment on account (`saleId`, numbered
     * `invoiceNumber`) took, before an invoice took it off. Once one has, it is refused
     * `advance.taken_off_final_invoice`. */
    "tender.refund_of_advance": { tenderId: string; saleId: string; invoiceNumber: string };
    "tender.refund_unavailable": { tenderId: string };
    "tender.refunded_on_another_box": { tenderId: string };
    /** The provider shows `money` of the payment returned by a refund this box has no record of. */
    "tender.refunded_elsewhere": { money: string };
    "tender.refund_in_progress": { tenderId: string };
    "tender.refund_not_found": { refundId: string };
    "tender.refund_not_stuck": { refundId: string };
    "tender.refund_outcome_unconfirmed": { refundId: string };
    "tender.attestation_contradicted": { refundId: string; evidence: "never_sent" };
    /** A bill refund of a payment that paid for its own ticket, an advance (`saleId`, numbered
     * `invoiceNumber`): a payment on account is not refunded this way. Once an invoice took
     * it off, `advance.taken_off_final_invoice` instead. */
    "bill.refund_of_advance": { paymentId: string; saleId: string; invoiceNumber: string };
    /**
     * A standalone-terminal refund lacks explicit confirmation, or the connected provider offers
     * no refund route Waitron can record before asking.
     */
    "bill.refund_unsupported": { paymentId: string };
    /**
     * A card refund of the bill is still pending: until the card provider shows its outcome, the
     * bill's payments, what its lines charge, and its invoice stay as they are.
     */
    "bill.refund_in_progress": { workingOrderId: string };
    /** No refund of a bill payment with this id; `refundId` is the id the caller sent. */
    "bill.refund_not_found": { refundId: string };
    /** A manager's action was refused: the refund is no longer pending, or its request is still
     * running in this process. */
    "bill.refund_not_stuck": { refundId: string };
    /**
     * The card provider did not show what became of a pending refund, so nothing was recorded and
     * the bill stays locked. `reason`: `not_found` (no such refund there), `ambiguous` (more than
     * one could be it), `unreachable` (the provider could not be asked), `pending` (the provider
     * has not finished it).
     */
    "bill.refund_outcome_unconfirmed": {
      refundId: string;
      reason: "not_found" | "ambiguous" | "unreachable" | "pending";
    };
    /**
     * A manager's recorded outcome is contradicted by Waitron's own record, so it was not recorded.
     * `evidence`: `captured` (the provider's record shows the card charged), `never_sent` (the
     * refund never reached the provider).
     */
    "bill.attestation_contradicted": { id: string; evidence: "captured" | "never_sent" };
    /**
     * An incident: the provider captured a card bill payment for its amount, but the loop could not
     * record it received, its invoice included, so the payment stays pending and its bill locked.
     * `errorCode` is the refusal's code, `unknown` for an error that carries none.
     */
    "payment.bill_settle_failed": {
      billPaymentId: string;
      workingOrderId: string;
      amount: string;
      errorCode: string;
    };
    "payment.tender_refund_unresolved": {
      refundId: string;
      saleId: string;
      tenderId: string;
      amount: string;
      pendingSince: string;
    };
    "payment.tender_refund_outcome_conflict": {
      refundId: string;
      saleId: string;
      tenderId: string;
      amount: string;
      providerRefundRef: string | null;
    };
    /**
     * An incident: the card provider shows a bill refund made that Waitron had already recorded as
     * failed. Nothing was recorded; the money went back to the payer.
     */
    "payment.refund_outcome_conflict": {
      refundId: string;
      billPaymentId: string;
      workingOrderId: string;
      amount: string;
      providerRefundRef: string | null;
    };
    /**
     * An incident: a card refund of a bill has been pending for more than an hour, so its bill is
     * locked until the card provider shows the outcome or a manager records a confirmed one.
     */
    "payment.refund_unresolved": {
      refundId: string;
      billPaymentId: string;
      workingOrderId: string;
      amount: string;
      pendingSince: string;
    };
    // The four `booking.*` codes are declared in @waitron/bookings/src/errors.ts.
    /**
     * A tab verb found the order it was asked to modify is not open, is cancelled, or is absent;
     * or, for a verb on a party's bills, is an open order of no party: a counter order.
     */
    "tab.not_open": { tabId: string };
    "tab.cancel_context_changed": { context: CancellationContext };
    /**
     * A dish given free that holds a share of the price paid gives money back only together with
     * the bill's last paid dish. `free_item`: its own Cancel and refund, or at Finish its tick while
     * not every paid dish is ticked. `not_listed`: the free items named differ from those coming
     * back, including any named on a cancel that brings none back. `served`: one of those was served.
     */
    "tab.free_item_with_dish": { reason: "not_listed" | "free_item" | "served" };
    /**
     * No such line on the bill the request names: `lineNo` or `lineId` says how it was named. A
     * party's cancellation address names the party, not a bill, so it answers `partyId`.
     */
    "tab.line_not_found":
      | { tabId: string; lineNo: number }
      | { tabId: string; lineId: string }
      | { partyId: string; lineId: string };
    /**
     * A bill named as BOTH source and destination of a merge (`mergeBills`, or `moveOrderLines`).
     * Refused first: moving a bill's lines onto itself would abandon it or empty it.
     */
    "tab.merge_self": { tabId: string };
    /** A transfer named the SAME tab as source and destination. */
    "tab.transfer_self": { tabId: string };
    /**
     * A transfer named a `quantity` outside `0 < quantity ≤ line.quantity`, not a valid decimal, with
     * more integer digits than a quantity holds, or finer than the line's unit counts; or part of a
     * line whose part and rest, each priced as its own line, would not add up to the line's price.
     * `quantity` is the caller's own text.
     */
    "tab.transfer_quantity_invalid": { tabId: string; lineNo: number; quantity: string };
    /**
     * A served or unserved mark named a `quantity` that is not a positive decimal in the line's
     * unit's decimal places, more than is left to serve on the line, or, for an undo, more than is
     * served. `quantity` is the caller's own text.
     */
    "tab.serve_quantity_invalid": { tabId: string; lineNo: number; quantity: string };
    /**
     * A transfer batch named the same source `line_no` more than once. Refused because each entry is
     * checked against the line's quantity before the batch, so repeats would not conserve quantity.
     * `lineNo` is the first that repeats.
     */
    "tab.transfer_duplicate_line": { tabId: string; lineNo: number };
    /**
     * A transfer would separate a modifier from its dish: an entry names a CHILD modifier line (it
     * moves only with its dish), or a PARTIAL split names a dish that carries modifier children
     * (their quantity would no longer match the dish's). Also a partial split that takes a dish's
     * extras with it — asked for by a give-away or a discount of part of a dish, and by Pay for
     * items — when an extra is not a whole count for each dish, so its two parts would not add up
     * to it (the give-away and discount path refuses that case first as
     * `adjustment.quantity_invalid`), or when an extra's two parts, each priced as its own line,
     * would not add up to its price. `lineNo` is the offending source line.
     */
    "tab.transfer_modifier_line": { tabId: string; lineNo: number };
    /**
     * A send or a raise would add more than `limit` portions of one dish at once. Each portion is
     * its own line, and one write of a few thousand lines fails in the store.
     */
    "tab.portions_too_many": { limit: number };
    /** No floor-plan zone with this id. */
    "zone.not_found": { zoneId: string };
    /**
     * This set's layout of the zone was saved since the editor's copy was read. `revision` is the
     * layout's current one; the caller reloads the layout and saves again.
     */
    "floor_plan.out_of_date": { zoneId: string; revision: number };
    /** A layout save's entry is out of range; `field` is its path, such as `tables.0.seats`. */
    "floor_plan.invalid": { field: string };
    /** No floor plan set with this id among the venue's active departments' sets. */
    "floor_plan_set.not_found": { setId: string };
    /** A floor plan set request names something the set cannot take; `field` names it. */
    "floor_plan_set.invalid": { field: string };
    /**
     * The till's read of today's room is older than the room: `revision` is the room's revision
     * after this request's catch-up, which the refusal rolls back with everything else; a caller
     * should re-read the floor before trying again.
     */
    "floor_today.out_of_date": { zoneId: string; revision: number };
    /** The layout the till offered or reset onto is no longer the zone's; the till reads again. */
    "floor_today.layout_changed": { zoneId: string };
    "merge.seats_required": Record<string, never>;
    /** A table named to split off a group is not one of its members. */
    "merge.member_invalid": { tableId: string; field: "partIds" };
    /** The split names every member of the group, which would leave it with none. */
    "merge.split_all": { tableId: string; field: "partIds" };
    /** The split names every table a party holds, which would leave it with none. */
    "merge.strands_party": { tableId: string; field: "partIds" };
    /** A floor-plan zone name already exists in this venue. `name` is the operator's own text. */
    "zone.name_taken": { name: string };
    /** A kitchen-station name already exists in this venue. `name` is the operator's own text. */
    "station.name_taken": { name: string };
    "station.is_default": { stationId: string };
    "station.screen_in_use": { stationId: string; count: number };
    "station.work_in_progress": { stationId: string; count: number };
    // `station.not_found` is declared in @waitron/db's errors.ts.
    /**
     * No kitchen notice with this id in this venue (for a station's own display, at its station).
     * Declared by `@waitron/venue-service` too, with the same params: it throws it for an unknown
     * notice, and the acknowledge routes here for an id that is not a UUID.
     */
    "kitchen_notice.not_found": { noticeId: string };
    /**
     * A line was fired but no routing cell applies and the venue has no active
     * default station. Firing fails loud rather than silently dropping food from the kitchen.
     * `dishes`: the staff names of the dishes no active station can make, other than those
     * refused `station.no_replacement`, each once, in line order, joined by ", ".
     */
    "station.no_default": { dishes: string };
    "station.no_replacement": { stationId: string; productIds: string[] };
    /**
     * A per-line kitchen ticket-item bump is not legal from the item's current state (a skip, a
     * repeat, or a Ready item going back once it is off its station's screen: fully served, its
     * order collected or cancelled, or made on the spot at the sending device). Its conditional
     * UPDATE is the check: an illegal move matches no row.
     */
    "ticket.invalid_transition": { ticketItemId: string };
    // `ticket_item.not_found` is declared in @waitron/venue-service's errors.ts.
    "ticket.already_fired": { workingOrderId: string; stationName?: string };

    "ticket.not_fired": { workingOrderId: string };
    /**
     * A move named a line with no kitchen record: never sent, or a dish needing no preparation.
     * Before a send, `make_at_station_id` chooses where a dish will be made.
     */
    "ticket.not_sent": { workingOrderId: string; lineId: string };
    "ticket.extra_not_movable": { workingOrderId: string; lineId: string };
    /** A move named a dish made at the sending till, always fired and ready; its station is its maker. */
    "ticket.made_here": { ticketItemId: string };
    /**
     * A ticket-item bump was refused because the item is not released yet (`fired_at` is null:
     * held, or Requested and waiting for the pass). Distinct from `ticket.invalid_transition`, an
     * illegal move on a fired line.
     */
    "ticket.item_held": { ticketItemId: string };
    /**
     * A pass's Fire named other dishes, or another digest, than the card it sees now: refresh it.
     */
    "ticket.pass_context_changed": Record<string, never>;
    /**
     * A recall or station move named a line already preparing or ready. A move also refuses a line
     * sent out of the kitchen or partly served. Recalling un-fires a line back to held only while
     * nothing is cooking; the correction for a started line is a cancel. An edit (`applyLineEdits`)
     * changing or lowering a started dish, or a whole-order save leaving it out, is refused the same
     * way.
     */
    "ticket.already_started": { ticketItemId: string; stationName?: string };
    /**
     * An edit (`applyLineEdits`) would change a dish some of which has been marked served, or a
     * whole-order save (`updateHeldOrder`) would leave it out or lower its count. `lineId` is the
     * served line.
     */
    "ticket.already_served": { workingOrderId: string; lineId: string };
    /** Taking a sent dish back into New order (`recallLine`) named one New order cannot hold as it
     * stands: a discount or price cut on it or an extra, a custom item, part of it cancelled, or a
     * set menu's dish. `lineId` is the line that carries it. */
    "line_recall.discounted": { workingOrderId: string; lineId: string };
    "line_recall.custom_item": { workingOrderId: string; lineId: string };
    "line_recall.cancelled_part": { workingOrderId: string; lineId: string };
    "line_recall.set_menu_dish": { workingOrderId: string; lineId: string };
    /**
     * A whole-order save (`updateHeldOrder`) would leave out or lower a dish stamped sent that has
     * no kitchen record, such as a drink handed over at the bar. `lineId` is the sent line.
     */
    "ticket.already_sent": { workingOrderId: string; lineId: string };
    /** A kitchen-course name already exists in this venue. `name` is the operator's own text. */
    "course.name_taken": { name: string };
    /**
     * No kitchen course with this id in this venue; where only an active course will do
     * (`requireLiveCourse`, `moveCourse`), also a deleted one.
     */
    "course.not_found": { courseId: string };
    // `management.request_invalid` is declared in `@waitron/shared` (`src/errors.ts`).
    /**
     * A request to a device-authenticated route carried no usable device identity — the
     * `waitron_device` cookie was absent, malformed, named no device, carried a wrong token, or
     * named a revoked device — or a till sign-in session's device has been revoked
     * (`requireSession`). NO params: the cookie is a bearer secret.
     */
    "device.unauthorized": Record<string, never>;
    /**
     * Refused because of the station: a device's station screen does not offer it, or a till
     * session advanced a dish that has since left the station the request named. `stationId` names
     * the dish's current station when a dish is involved, otherwise the refused station.
     */
    "device.forbidden_station": { stationId: string };
    /**
     * A device whose active profile does not permit the action tried it (`assertProfileAction`,
     * `device-session.ts`). `action` names the refused operation: the profile action, or the
     * symbol a route that predates the action names passes.
     */
    "device.forbidden_action": { action: string };
    /** A cash payment from a device whose profile does not take cash (`assertTakesCash`). */
    "device.cash_not_allowed": Record<string, never>;
    /**
     * A device's active profile cannot change while a card payment it started is still unresolved
     * (`payments.state` `attempting` or `initiated`): the payment finishes or is cancelled first.
     * A device cannot be deleted while such a payment, or a pending bill payment or bill refund it
     * started, is unresolved (`deleteDevice`).
     */
    "device.payment_in_progress": Record<string, never>;
    /**
     * A switch named a profile the device is not approved for: never approved, withdrawn since the
     * till last read the list, retired, of another form factor, or unknown.
     */
    "device_profile.not_approved": Record<string, never>;
    /** The person signed in on the device may not sign in on the profile they tried to switch to. */
    "device_profile.not_admitted": Record<string, never>;
    /** A manager approved, for a device, a profile of another form factor than its active one. */
    "device_profile.incompatible": { field: "approvedProfileIds" };
    /**
     * Accepting a device under a name another active device already has
     * (`devices_label_active_key`). The admin renames the device.
     */
    "device.name_taken": Record<string, never>;
    /** The venue's region fixes its receipt language; `language` is that fixed language, never the
     * caller's value. */
    "receipt.language_fixed": { field: "receiptLanguage"; language: string };
    /** A receipt-language change refused because `count` open orders hold a line. */
    "receipt.language_orders_open": { field: "receiptLanguage"; count: number };
    "receipt.not_printed": Record<string, never>;
    /** An original receipt ended where it waited because a payment taken before any printer took
     * it could not be added to it. Not thrown; stored as the job's `last_error` by
     * `refreshWaitingOriginals`. */
    "receipt.out_of_date": Record<string, never>;
    /** A receipt, original or copy, asked of a device with no active receipt printer. */
    "receipt.no_printer": Record<string, never>;
    /**
     * A receipt, original or copy, asked on a chosen printer that is not among this device's
     * switched-on receipt printers now.
     */
    "receipt.printer_unavailable": Record<string, never>;
    /**
     * A request named equipment the device may not newly choose: unknown, not on its profile's list
     * for the role, switched off, or an unavailable or unpaired reader
     * (`selectDeviceEquipment`). `field` carries the FIELD NAME only, never the id value.
     */
    "device.binding_invalid": { field: EquipmentField };
    /**
     * A list choice not confirmed as a takeover, or a manager's choice, named a portable item another
     * device holds. Names that device and the person signed in on it, if anyone.
     */
    "device.equipment_held": {
      field: EquipmentField;
      holderDeviceId: string;
      holderDeviceName: string;
      holderPersonName: string | null;
    };
    /**
     * A knock arrived at `POST /api/device/join` while pairing mode is shut, or after it shut during
     * the knock — the ordinary state, not an anomaly. NO params: nothing about the window is the
     * joiner's business.
     */
    "device.pairing_closed": Record<string, never>;
    /**
     * A renewal or a number check named a hold on the join window this server does not hold: it
     * lapsed, was released, or was taken before a restart. NO params.
     */
    "device.pairing_hold_lapsed": Record<string, never>;
    /**
     * This node already holds the cap of pending DEVICE join requests; an uncapped list is a
     * denial-of-service on the admin's attention. Per kind, so agents mid-install cannot lock
     * devices out.
     */
    "device.join_full": Record<string, never>;
    /**
     * Too many knocks in one fixed window — the per-process, global, in-memory limiter
     * (`enrol-rate-limit.ts`) refused this one before any database work. NO params: a blanket
     * throttle is not a fact about the caller.
     */
    "device.join_rate_limited": Record<string, never>;
    "recovery.rate_limited": Record<string, never>;
    /**
     * The admin tapped a number that is not this request's. The request is DELETED, not offered
     * again: a wrong tap denies, which is what makes one-in-three an acceptable guess rate.
     */
    "device.join_mismatch": Record<string, never>;
    /**
     * A knock proved it came from a disabled device's browser, but by the time its transaction ran
     * the device had changed: another knock from it had replaced its token, or Pair had enabled it.
     * The knock is refused with no new cookie, so the browser keeps the one it has; asking again is
     * the recovery. NO params.
     */
    "device.join_stale": Record<string, never>;
    /**
     * A node's own print agent asked to self-enrol against a row that was deliberately revoked;
     * self-enrol refuses rather than reactivating it, so a revoke sticks until an admin re-allows it.
     */
    "device.join_revoked": Record<string, never>;
    /**
     * The id names no pending join request. A device accept for a missing UUID with no live claim
     * answers `join_request.unclaimed`.
     */
    "join_request.not_found": Record<string, never>;
    /**
     * Another login matched this device request's number first and holds it while its Add dialog
     * stays open. NO params: the dashboard's list names who is pairing it from its next refresh.
     */
    "join_request.claimed": Record<string, never>;
    /**
     * The device approval route found no live claim of this login's on that id: this login never
     * matched the number, another login did, the id is a well-formed one naming no pending request (a
     * malformed id, or a print agent's pending request, answers `join_request.not_found` first), or the
     * match ended with the hold it was made under — which ends the request too, so the device must
     * ask again. NO params.
     */
    "join_request.unclaimed": Record<string, never>;
    /**
     * A self-signed server certificate was asked for with an empty `hostnames` list. The minter
     * refuses before generating a key.
     */
    "setup.cert_hostnames_empty": Record<string, never>;

    /** A setup or provisioning field cannot be used. Fiscal venue validators and the core and
     * menu configuration checks (`packages/db/src/configuration-transfer.ts`,
     * `packages/menu/src/configuration-transfer.ts`) also raise this code;
     * editing routes translate it to their own request error. `field` carries only the field name,
     * never its value, because certificate fields can contain credentials. */
    "setup.request_invalid": { field: string };
    "configuration_export.menu_changed": {
      menuId: string;
      menu: string;
      dish?: string;
      draft?: string;
      live?: string;
    };
    /** The configuration export found this box's own stored data or a module's table declarations
     * unusable; `field` names which part, for the log. */
    "configuration_export.source_invalid": { field: string };
    /** The finished export is over the size setup accepts as an upload. */
    "configuration_export.too_large": Record<string, never>;
    "setup.mode_not_allowed": { environment: "production" } | { installationOrigin: "usb" };
    /**
     * The same adopt request was sent again after an earlier attempt failed past its first write to
     * this node. Adopt has no resume path, and running it again mints a second standby identity, so
     * the request is refused and the saved operation left as it is.
     */
    "setup.adopt_incomplete": Record<string, never>;
    /**
     * A reset from the setup wizard was asked for, but no adopt stopped partway on this box: there
     * is no saved operation, it is not an adopt, or that adopt never wrote here or finished.
     */
    "setup.reset_unavailable": Record<string, never>;
    /**
     * Start again, or its summary, will not go ahead: the setup already finished, or the setup
     * database holds rows Waitron never deletes.
     */
    "setup.start_again_refused": { cause: "setup-finished" | "kept-records" };
    /** Start again was asked for over a connection that is not encrypted. */
    "setup.connection_insecure": Record<string, never>;
    /** Setup or a restore will not finish: a clock step made from the setup or restore page has
     * no note saved yet (`setup-clock-set.ts`), and the box's full start alerts only noted steps.
     * The failed write is its `cause`; a full disk answers `storage.disk_full` instead. */
    "setup.clock_step_unsaved": Record<string, never>;
    /**
     * A manual open-drawer request found no active cash drawer choice on the requesting device (its
     * own, else its profile's default), so there is nothing to send the kick through. `deviceId`
     * names the device.
     */
    "drawer.no_printer": { deviceId: string };
    "drawer.not_attached": { printerId: string };
    "drawer.close_invalid_field": { field: string };
    "drawer.entry_invalid_field": { field: string };
    "drawer.assignment_changed": Record<string, never>;
    "waiter_float.refund_at_till": Record<string, never>;
    /**
     * A promote was requested without the operator attesting that the OLD node is physically
     * neutralised. Software cannot verify a partitioned peer, and two submitters under one NIF is
     * unrecoverable, so the promote refuses before any state change.
     */
    "promotion.fence_not_attested": Record<string, never>;
    /**
     * A mirror→primary promote minted a membership document at term N+1 over the held N, but a
     * document at term ≥ N+1 had landed meanwhile; the term-guarded write
     * (`persistNodeMembershipIfNewerTx`) refused it, so the whole promote transaction aborts and the
     * node stays a mirror. A re-run recovers.
     */
    "promotion.membership_superseded": { heldTerm: number; mintedTerm: number };
    /**
     * A promote was refused because this node's held membership document marks it fenced
     * (`sell-only`/`evicted`). Promoting it would resume fiscal submission on a superseded chain —
     * two submitters under one NIF (CLAUDE.md §5).
     */
    "promotion.node_fenced": { standing: "sell-only" | "evicted" };
    /**
     * This request could not use the venue’s master key. On a wrong or replaced key, `keyName` is
     * the name of the current master key of the database checked, when it has one; on the restore
     * clock routes it is the name staging read from the backup copy and saved beside the key, when
     * it saved one. The binding refusals carry none. When a typed master key does not open a backup
     * file, `masterKeyId` (16 hex characters), `keyNumber` and `keyName` are what the file's header
     * names.
     */
    "promotion.break_glass_invalid": { keyName?: string; masterKeyId?: string; keyNumber?: number };
    /**
     * `retireSelf` was invoked on a node that is NOT fenced (serving, absent from the chart, or with
     * no membership document). Only a fenced node retires itself.
     */
    "node.retire_not_fenced": Record<string, never>;
    /**
     * `retireSelf` found the node fenced but its held document names no serving-primary carrier, so
     * there is no survivor to hand over to.
     */
    "node.retire_no_carrier": Record<string, never>;
    /**
     * `retireSelf`'s eviction document lost its term race to a newer one
     * (`persistNodeMembershipIfNewer`), so the eviction was not applied. A re-run recovers.
     */
    "node.retire_superseded": { heldTerm: number; mintedTerm: number };
    /**
     * The box runs setup mode (it was reset, or never set up), so no management route exists.
     * Setup mode answers it to every `/management-api/*` and `/api/*` request, which a dashboard tab
     * left open still sends.
     */
    "node.reset": Record<string, never>;
    /**
     * `rejoinAsSecondary` was invoked on a node that is NOT fenced. A serving node must never be
     * wiped (its own tail could still be unshipped); refused before any irreversible step.
     */
    "rejoin.not_fenced": Record<string, never>;
    /**
     * `rejoinAsSecondary` found the node fenced but its held document names no serving-primary
     * carrier, so there is nothing to re-adopt from after the wipe.
     */
    "rejoin.no_carrier": Record<string, never>;
    "rejoin.loss_not_accepted": Record<string, never>;
    /**
     * A mirror could not be assembled because the primary has no stamped environment — it was never
     * provisioned, so there is nothing to mirror.
     */
    "mirror.not_provisioned": Record<string, never>;
    /**
     * This `venue.db` holds no venue row, or a joining spare's holds no `nodes` row for it: the main
     * box's copy is not in place yet.
     */
    "mirror.venue_not_copied": Record<string, never>;
    /**
     * A mirror was pointed at a primary of a different deployment environment. One database serves
     * one environment (CLAUDE.md §5); refused before adopt writes anything. `expected` is this box's
     * environment and `actual` the primary's.
     */
    "mirror.environment_mismatch": { expected: string; actual: string };
    /**
     * A join's hello carried a malformed new-box identity, or a contact address that is plain http
     * at a host other than this machine (`parseHello` in `box-join-api.ts`). The new box's key is
     * not echoed.
     */
    "mirror.standby_invalid": Record<string, never>;
    /**
     * A joining box could not fetch, parse or check the bundle from the primary. Never carries the
     * upstream error's `.message`, which can embed a URL or connection detail.
     */
    "mirror.bundle_fetch_failed": Record<string, never>;
    /** No box but this one answered for another box's `.local` name within the time limit. */
    "mirror.peer_unresolved": Record<string, never>;
    /**
     * A box joining as a spare already holds a sealed vault row. Joining replaces its key ring with
     * the main box's, so that row would never open again; nothing has been written.
     */
    "mirror.vault_not_empty": Record<string, never>;
    /**
     * A box joining as a spare has a vault key variable set in its own environment that differs from
     * the main box's ring. That variable wins over `secrets.env` at every start, so the ring the join
     * writes would be hidden; nothing has been written. No params: a key is never echoed.
     */
    "mirror.vault_key_differs": Record<string, never>;
    /**
     * The membership document could not be written because every read-mint-write round lost its
     * term race. Issuing a join's bundle refuses rather than force a write that would drop
     * the winner's node from the chart; transient, so the caller retries. `attempts` is the round
     * bound, a constant of this process. A machine's removal (`removeStandby`) and
     * clearance (`clearRemovedMachine`) raise it the same way.
     */
    "membership.write_contended": { attempts: number };
    /**
     * The chart this box holds is too broken to read (`malformed`), or vouched for by no key it
     * stores itself (its own, or the main box's it pinned). The first comes only from a fault; the
     * second also from a Cloud peer, or, in a venue of three or more boxes after two promotions, a
     * main box that no key this box trusts vouched for, which the backlog records. Screens show the
     * generic text.
     */
    "membership.held_untrusted": { reason: VerifyFailure };
    /**
     * An admin asked to remove or clear a machine this node's held membership chart lists neither
     * among its machines nor as cleared, or no chart is held.
     */
    "membership.node_not_found": Record<string, never>;
    /** Only the chart's serving primary removes or clears a machine, and this node is not that. */
    "membership.not_primary": Record<string, never>;
    /** The machine asked to be removed or cleared is the serving primary, this node. */
    "membership.node_is_primary": Record<string, never>;
    /**
     * A reset was ordered for a machine the chart does not list as a former main box
     * (`sell-only`), or for one no takeover here or activation in this venue replaced.
     */
    "membership.node_not_replaced": Record<string, never>;
    /**
     * The machine asked to be removed is a former main box (`sell-only`), this venue holds no
     * completed return of its records, and the request did not state, as exact `true`, that
     * it has been reset or will never be switched on again.
     */
    "membership.reset_statement_required": Record<string, never>;
    /**
     * The standby asked to be removed has a `nodes` row in this database (its store answered,
     * `spare-join.ts`) and the request did not carry both retirement declarations as exact `true`.
     */
    "membership.standby_joined": Record<string, never>;
    /**
     * The machine asked to be cleared is not removed (`evicted`): only a removed machine's place in
     * the chart can be freed.
     */
    "membership.node_not_removed": Record<string, never>;
    "membership.self_reset_unavailable": {
      reason:
        | "environment"
        | "local_address_required"
        | "joined_another_box"
        | "remove_other_boxes"
        | "reset_pending";
    };
    /**
     * A join named a standby node id this node's held chart lists as `evicted` or
     * has cleared. A fresh join mints a fresh id.
     */
    "mirror.standby_removed": Record<string, never>;
    /**
     * A join named a standby node id this node's held chart does not list, and
     * the chart already lists `limit` (MAX_NODES) machines, the most a chart may hold. Clearing a
     * removed machine frees a place.
     */
    "mirror.membership_full": { limit: number };
    /**
     * A spare asked to join while this box's pair link streams to a spare the held chart does not
     * list as evicted or cleared.
     */
    "mirror.spare_already_joined": Record<string, never>;
    /** A spare asked to join while this venue streams to a bucket; a venue streams to one place. */
    "mirror.bucket_stream_active": Record<string, never>;
    /** A joining spare's box name is already a listed box's; a fresh join draws a new node id. */
    "mirror.standby_name_taken": Record<string, never>;
    /** The two boxes' clocks, both given as ISO times, are 10 minutes or more apart. */
    "mirror.clocks_apart": { primaryAt: string; standbyAt: string };
    /** A join hello, or a later message of that join, came from an address the hello does not list. */
    "mirror.join_address_mismatch": Record<string, never>;
    /**
     * A join message the main box cannot accept: a bad signature, a `seq` not greater than the last,
     * a second reveal with another nonce (which ends the request) or an unknown `protocol`. The new
     * box also uses it when the main box's reveal or approved answer does not check.
     */
    "mirror.join_invalid": Record<string, never>;
    /**
     * A join limit was reached; `retryAt` is when it frees, as an ISO time on the main box's clock;
     * `max` and `minutes` are the limit itself (`JoinFull` in `box-join-requests.ts`).
     */
    "mirror.join_full": { limit: JoinLimit; retryAt: string; max: number; minutes: number };
    /** A reveal's code equals one a listed request shows; the request ended and no nonce was sent. */
    "mirror.join_code_taken": Record<string, never>;
    /** The main box holds no such join request: unknown, expired, ended, or the main box restarted. */
    "mirror.join_not_found": Record<string, never>;
    /**
     * Add as spare before the new box chose Join; nothing was built and the request stays waiting.
     */
    "mirror.join_not_confirmed": Record<string, never>;
    /**
     * An approve, or a Dismiss, arrived while an earlier approve was still preparing the new box's
     * copy.
     */
    "mirror.join_in_progress": Record<string, never>;
    /**
     * The new box's cancel arrived while the main box was approving the request, had approved it,
     * or had stopped approving it after listing the new box. A new box still waiting keeps
     * following the request; one already holding an answer forgets its join, and a person removes
     * the main box's listing of it by choosing Remove from venue, then Clear from list, on its
     * Servers page.
     */
    "mirror.join_approving": Record<string, never>;
    /**
     * An approve while another request's copy is being prepared, or was approved less than 2
     * minutes ago unless a newer request from its address has since ended it; the request stays
     * waiting.
     */
    "mirror.join_other_approved": Record<string, never>;
    /**
     * The request ended while its copy was built, or the approval failed after the chart had
     * listed the spare; either way the chart lists it.
     */
    "mirror.join_stopped_after_listing": Record<string, never>;
    /**
     * This box already has a join attempt, or is starting or cancelling one; a held attempt must be
     * cancelled first.
     */
    "mirror.join_waiting": Record<string, never>;
    /**
     * A join cancel, Yes or start without the current join's handle, while the page holding that handle
     * read the join's state in the last 15 seconds.
     */
    "mirror.join_in_use": Record<string, never>;
    /** A Finish joining without the current join's handle. */
    "mirror.join_handle_invalid": Record<string, never>;
    /** A secret file's path, from a backup archive being restored, would land outside the state
     * folder or on a first-setup host file. */
    "recovery.archive_path_unsafe": Record<string, never>;
    "recovery.pack_invalid": { reason: string };
    /** A recovery pack was asked for over a connection that is not encrypted. */
    "recovery.pack_connection_insecure": Record<string, never>;
    /** A recovery pack was asked for by a page on another site (`Origin` or `Sec-Fetch-Site`). */
    "recovery.pack_origin_refused": Record<string, never>;
    /** The box is missing one of its own persisted secret files, so a complete backup archive
     * cannot be built. `missing` is the state-dir-relative path (e.g. `secrets.env`). A server
     * fault, not a client error: the box has lost part of its own unrecoverable state. */
    "recovery.state_incomplete": { missing: string };
    /** A `reload()` on `BackupSupervisor` or `StreamHost` was called while another reload on the
     * same object was still in flight; the second is refused rather than allowed to interleave its
     * teardown with the first. */
    "backup.reload_in_progress": Record<string, never>;
    /** The bucket's copy marker changed or records a newer claim, so the existing copy cannot be retried. */
    "backup.stream_held_by_another_box": Record<string, never>;
    /** Test or Save found a pair link: the venue copies to its
     * standby. */
    "backup.spare_stream_active": Record<string, never>;
    /** WAITRON_BACKUP_RECOVERY_KEY is unset (or, for a join, too short to use) where one is
     * needed: a backup destination is configured (refused at load so an unattended backup can
     * never write an unencrypted or box-key-encrypted artifact), or a spare asks this box to join while its `backup.env` holds no usable key
     * (`mirror-bundle-api.ts`), refused on this box before anything is reserved; or a backups
     * Save or the bucket copy's Test or Save finds no key held, which only "Change the backup key" then
     * writes. */
    "backup.recovery_key_missing": Record<string, never>;
    /** "Change the backup key" found a `WAITRON_BACKUP_KEY_NUMBER` in `backup.env` that is not a
     * backup key's number: guessing one could give back a key a removed box still holds. A new
     * master key, made with a new recovery pack, starts its own numbers safely. */
    "backup.key_number_unknown": Record<string, never>;
    /** WAITRON_BACKUP_RECOVERY_KEY is shorter than `min` characters. */
    "backup.recovery_key_too_short": { min: number };
    "backup.destinations_invalid": { reason: string };
    /** A box's backup settings this box would not take: a message over 64 KiB (`size`), one that
     * is malformed or of another kind (`envelope`), a body that is not exactly
     * `{ toNodeId, settings }` naming this box (`body`), or settings it would not write as its
     * `backup.env` (a name outside `WAITRON_BACKUP_`, a value that is not text, or one the file
     * would not keep). `reason` names the check and never a value, which may be the backup
     * recovery key. */
    "spare.settings_invalid": { reason: string };
    /** A box's backup settings were signed by a key this box does not vouch for, with a signature
     * that does not verify, or by a box the held chart does not name `serving-primary`. Answered
     * only to another box. */
    "spare.settings_sender_unknown": Record<string, never>;
    /** A box's backup settings were sent to a box that is not a mirror: a box that took over
     * keeps its own settings. Answered only to another box. */
    "spare.settings_not_a_spare": Record<string, never>;
    /**
     * This box's `nodes` row for its spare holds another public key than the pair link names: a
     * fault in Waitron, logged only. The link stays `pending` and is not asked again until the
     * server next starts or the link is replaced.
     */
    "spare.join_key_mismatch": { peerNodeId: string };
    /**
     * A module declared a `backup.nonDbState` `source` the resolver map carries no entry for. Fails
     * the backup loudly rather than skip that state. `source` is the module's own identifier.
     */
    "backup.source_unresolved": { source: string };
    /**
     * A module declared a `backup.nonDbState` source whose `kind` `collectModuleNonDbState` has no
     * branch for. Fails the backup loudly rather than treat a new kind as a flat directory.
     */
    "backup.source_kind_unsupported": { kind: string };
    /**
     * A backup admin route (`apply`/`disable`/`rotate`) or the bucket copy's Test, Save or switch-off was refused
     * because this node is not the primary; only the primary runs the backup duty. */
    "backup.not_primary": Record<string, never>;
    /** No backup file under the id asked for: none ready to save or delete, or none being made to
     * cancel. */
    "backup.download_missing": Record<string, never>;
    "backup.not_enabled": Record<string, never>;
    "backup.run_in_progress": Record<string, never>;
    /**
     * After `apply`/`rotate`, the EFFECTIVE recovery key the box will encrypt under does not equal
     * the key the box holds. The route fails loud rather than orphan archives under a key no master
     * key gives. No params — the keys are secrets. */
    "backup.effective_mismatch": Record<string, never>;
    /**
     * `rotate` wrote the new key to `backup.env`, then failed to store the archive settings' new
     * revision. The new key is in effect and is never put back; only the revision is stale, and the
     * rotation time and fingerprint still tell an old recovery pack apart. `keyFingerprint` is the
     * key's 8-hex fingerprint, never the key. `reloadErrorCode` is set when the reload that followed
     * failed too, and `sealedState` when re-locking this node's state did not seal. */
    "backup.rotation_metadata_failed": {
      effectiveKeyChanged: true;
      keyFingerprint: string;
      keyRotatedAt: string;
      reloadErrorCode?: string;
      sealedState?: "no_key" | "failed";
    };
    /**
     * A backup admin route body failed shape validation before any write. `field`
     * names the offending field, never the value, which could be the recovery key. */
    "backup.cloud_needs_daily": { field: "schedule" };
    "backup.cloud_unavailable": { field: "cloud" };
    "backup.request_invalid": { field: string; reason?: string; scratchRoot?: string };
    "backup.stream_test_failed": { reason: ProbeFailure };
    /** Archives in the stream's bucket were asked for while no bucket is configured. */
    "backup.stream_not_configured": Record<string, never>;
    /** `disable` found no stored archive record. */
    "backup.not_configured": Record<string, never>;
    /** The stored archive settings (`backup.archive`) are not a record this server wrote.
     * `reason` names the part that failed, never its value, which could be a secret. */
    "backup.archive_settings_invalid": { reason: string };
    /** A stored archive record could not be read. `disable` has no settings to keep switched off,
     * the bucket copy's Test or Save cannot check its folder against the
     * archive's; an archive Save replaces the record. `reason` is the read's error code, never the
     * record. */
    "backup.archive_settings_unreadable": { reason: string };
    /** The bucket copy's stored settings (`backup.stream`) could not be read, so an archive Save
     * choosing a bucket cannot check or reuse them; `PUT /api/backup/stream` replaces the record.
     * `reason` is the read's error code, never the record. */
    "backup.stream_settings_unreadable": { reason: string };
    /** An archive bucket's folder for this venue would sit inside, or contain, the stream's venue
     * folder in the same bucket. No params: they would be the owner's bucket settings. */
    "backup.archive_namespace_overlap": Record<string, never>;
    /** Save's test of an archive bucket — write, read back, list and delete one object — failed or
     * ran out of time. `reason` is a code, or `timed_out`, `read_mismatch` or `not_listed`; never
     * the provider's message. */
    "backup.archive_test_failed": { reason: string };
    /**
     * The `primaryUrl` a mirror was pointed at fails to parse, uses a scheme other than http/https,
     * or names a host the SSRF policy refuses (a private/link-local/CGNAT/metadata literal IP over
     * any scheme, or a non-loopback host over plain http). It covers LITERAL-IP SSRF only: a public DNS hostname over https
     * is trusted, so DNS rebinding to an internal address is NOT blocked here.
     *
     * NO params: the URL is attacker-controlled and is never echoed — it can carry a credential in
     * its userinfo or an internal host.
     */
    "mirror.primary_url_invalid": Record<string, never>;
    // `reason` is a fixed enum string, never a raw input value.
    "diagnostics.invalid_verbosity": { reason: "level" | "ttl" };
    /** No incident with this id exists in this venue. Also answered for a malformed id, to a
     * session that can see no alerts, and to a note sent with marking an alert handled. */
    "alert.not_found": { id: string };
    /** An alert source failed while being read. Its alerts are replaced by this one, under the
     * source's own area and permission. Built as data, never thrown. */
    "alert.source_unavailable": { area: string };
    /** A backup destination's newest good backup is overdue (`isOverdue` in `backup-status.ts`; the
     * Waitron Cloud copy by the two-day limit alone), it holds no archive, or it could not be
     * listed. `destination` is the backend id (never a secret). Built as data by the backups alert
     * source, never thrown. */
    "backup.destination_overdue": { destination: string };
    /** A backup destination's most recent attempt failed. `destination` is the backend id (never a
     * secret). Built as data by the backups alert source, never thrown. */
    "backup.destination_failed": { destination: string };
    /** The most recent backup run stopped before reaching any destination; `errorCode` is the code
     * it threw, `unknown` for an error that is not an AppError. `spaceLow` is set only when
     * `errorCode` is `backup.staging_space_low`; `neededBytes` and `availableBytes` only then too,
     * from that error's params.
     * Built as data by the backups alert source, never thrown. */
    "backup.run_stopped": {
      errorCode: string;
      spaceLow?: true;
      neededBytes?: number;
      availableBytes?: number;
    };
    /** A small object put to a bucket destination, or read from any destination, is larger than
     * `maxBytes` (`SMALL_OBJECT_MAX_BYTES`, `storage-backend.ts`). */
    "backup.destination_object_too_large": { maxBytes: number };
    /** A call to one destination did not finish within `timeoutMs`: an upload plus
     * its pruning (the saved destination timeout), or a status listing
     * (`STATUS_READ_TIMEOUT_MS`, `backup-status.ts`). */
    "backup.destination_timed_out": { timeoutMs: number };
    "backup.check_no_archive": Record<string, never>;
    "backup.check_older_key": { masterKeyReference: string };
    "backup.check_secrets_unopenable": Record<string, never>;
    /** The backup staging folder's filesystem reported fewer than `neededBytes` free, so the tick
     * stopped before writing more there. `neededBytes` is what the step needed: from a room step
     * (before the copy, and after encrypting), the need plus the free-space floor; from the check
     * right after the copy, the copy's size. `availableBytes` is what it reported. `afterDeleting`
     * is set only by a room step: false when it refused before deleting anything, true when it
     * refused on the reading taken after its deletions (or after a deletion failed). */
    "backup.staging_space_low": {
      neededBytes: number;
      availableBytes: number;
      afterDeleting?: boolean;
    };
    "start.unplanned_stop": { lastRunningAt: string; lastRunningOffsetMinutes: number };
    "start.selling_unconfirmed": Record<string, never>;
    "start.shutdown_paused": { errorCode: string };
    "start.shutdown_upload_stalled": Record<string, never>;
    "start.replaced": Record<string, never>;
    /** A backup run deleted `count` of its oldest backups to make room for itself; `date` and
     * `lastDate` are the venue's calendar days the oldest and newest of them were taken,
     * `YYYY-MM-DD`, and `severalDays` says they differ. Recorded as an incident, never thrown. */
    "backup.archives_deleted": {
      count: number;
      date: string;
      lastDate: string;
      severalDays: boolean;
    };
    /** A destination's work was stopped because the backup duty stopped or reloaded. A
     * cancellation, never recorded as the destination failing. */
    "backup.destination_cancelled": Record<string, never>;
    /** Neither an archive destination nor a live copy that is on and current: no copy of the data
     * is being kept. Built as data by the backups alert source, never thrown. `toSpare`: the copy
     * goes to the standby's store, not the owner's bucket. */
    "backup.disabled": { toSpare?: true };
    /** The dashboard's stored archive settings could not be read or used, so archives are off.
     * Built as data by the backups alert source, never thrown. */
    "backup.archive_settings_unusable": Record<string, never>;
    /** Ordinary buckets use a fifteen-minute threshold and `minutes`; `toSpare` uses >60 seconds,
     * `seconds` and `phase`. Ongoing alert built as data by the backups alert source, never thrown. */
    "backup.stream_behind": {
      minutes?: number;
      seconds?: number;
      phase?: "upload" | "apply";
      toSpare?: true;
    };
    /** The live copy stopped Litestream at the side-file limit. Built as data by the backups alert
     * source, never thrown. */
    "backup.stream_paused": { toSpare?: true };
    "backup.stream_retention_blocked": { toSpare?: true };
    /** The live copy stopped because the pointer changed under it, or names a newer term: usually
     * another box writing this venue; it can also be a late pointer write by this box from before a
     * restart, or, on a bucket that refuses a conditional write to a missing object with 412, a
     * pointer that was deleted. Built as data by the backups alert source, never
     * thrown. */
    "backup.stream_refused": { reason: "pointer_changed" | "pointer_newer_term"; toSpare?: true };
    "backup.stream_settings_unusable": {
      reason: "config_unsafe" | "folder_in_use";
      toSpare?: true;
    };
    /** The copy's bucket refuses this box's key or fails the bucket check; or, when the copy goes to
     * the standby (`toSpare`), its store cannot be reached or refuses this box. Built as data by the
     * backups alert source, never thrown. */
    "backup.stream_bucket_unusable": { toSpare?: true };
    /** The live copy is set up but not running, and nobody stopped it: its supervisor failed, the
     * pinned Litestream cannot run, it could not start, or it refused for a reason with no wording
     * of its own. `reason` is the status's short tag. Built as data by the backups alert source,
     * never thrown. */
    "backup.stream_stopped": { reason: string | null; toSpare?: true; numberedKeyRequired?: true };
    /** This node's last attempt to rewrite its sealed state row failed, so the row a rebuild reads
     * is out of date or missing. `errorCode` is the failure's cause, `unknown` when unnamed. Built
     * as data by the sealed-state alert source, never thrown. */
    "backup.sealed_state_failed": { errorCode: string };
    /** The box's disk fell below `SPACE_LOW_BYTES` (`free-space-watch.ts`) free and no reading
     * since has reached `SPACE_OK_BYTES`. `freeBytes` is the latest reading. Built as data by the
     * box alert source, never thrown. */
    "storage.space_low": { freeBytes: number };
    /** Ongoing alert built as data by the clock-disagrees alert source, never thrown. */
    "clock.peer_disagrees": { peer: boolean; differenceMs: number };
    /** Two or more fresh devices agree with each other that the box's clock is more than a minute
     * off, and the box's time service is not synchronised. `deviceAt` is the box's time moved by
     * their mean difference. Built as data by the clock-disagrees alert source, never thrown. */
    "clock.disagrees": { count: number; deviceAt: string; boxAt: string };
    /** The box's time service is synchronised and this device's latest reading is more than a
     * minute from the box's clock. A staff notice for that device alone, never thrown. */
    "clock.device_wrong": Record<string, never>;
    /** The box's time service is switched off (`off`), on with no time unit running (`stopped`),
     * running but not synchronised (`unsynchronised`), or the box's clock service did not answer in
     * production (`unreachable`). Built as data by the clock-sync alert source, never thrown. */
    "clock.sync_off": { reason: "off" | "stopped" | "unsynchronised" | "unreachable" };
    /** Built as data by the customer-menu alert source, never thrown, like the next two. */
    "customer_menu.unreachable": Record<string, never>;
    "customer_menu.cloud_ended": Record<string, never>;
    "customer_menu.box_replaced": Record<string, never>;
    /** The box did not set or confirm its clock from an administrator's device or a till, and
     * asked its host to set nothing: the request came from the box itself, no stop holds or the
     * start is not waiting (`not_stopped`), the host service did not answer, the time service says
     * the clock is synchronised, the person's device is within a minute of the box (`agrees`), the
     * device's time was measured before a step of the box's clock, the time would be before
     * 28-10-2024 or from 2100 on (`target_invalid`), an earlier step's record could not yet be
     * written (`pending_step`), a till or an administrator asked the box to keep its time while
     * the clock reads before 28-10-2024 (`stopped`), or, for a staff member on a till, the box's
     * start-up is over (`not_start_up`). */
    "clock.set_refused": {
      reason:
        | "same_machine"
        | "stopped"
        | "not_stopped"
        | "not_start_up"
        | "host_unavailable"
        | "synchronised"
        | "agrees"
        | "stale"
        | "target_invalid"
        | "pending_step";
    };
    /** The box asked its host to set the clock: `refused`, the clock moved by a second or less;
     * `unverified`, it moved further, but the box could not confirm it landed where it was asked
     * to. */
    "clock.set_failed": { reason: "refused" | "unverified" };
    /** The box waits to confirm its time, for a `StartClockCause`. The time service or a person ends
     * any wait, for `identity_change` once the new fiscal installation is open; two devices end all
     * but that and `future_date_refused`. Thrown as a refusal with no values. The clock-unconfirmed
     * alert source and the till's clock-check notice source build it as data, typed as a plain
     * record rather than through this map: both send `agreed` (`startClockAgreed`) and `cause`; the
     * alert source adds `hostSilent`, that the start check's latest read of the box's clock service
     * went unanswered, and, for `future_date_refused`, `refusedOn`, the refused sale's issue date. */
    "clock.unconfirmed": { agreed?: number; hostSilent?: boolean };
    /** The box's time is confirmed, but the opening of its new fiscal installation is refused or
     * fails for something else. Built as data by the identity-change alert source, never thrown. */
    "sif.identity_change_blocked": Record<string, never>;
    /** The box's host service cannot take this request: `missing`, no connection to its socket
     * was made (`detail` is the connection error's code); `unsupported`, the host does not take the
     * request (`detail` is the host's word). */
    "box_host.unavailable":
      | { reason: "missing"; detail: string }
      | { reason: "unsupported"; detail: "unknown_request" | "request_invalid" };
    /** The box's host service failed a request: the connection was lost, timed out or answered
     * something unreadable, or the host refused it with one of the protocol's own words. */
    "box_host.failed": {
      reason:
        | "lost"
        | "timeout"
        | "malformed"
        | "request_invalid"
        | "actor_invalid"
        | "fields_invalid"
        | "host_failed";
    };
    /** The routes that ask the box's host service (network, screen, and the USB drive list and
     * release) already have as many requests open as they allow, so this one was not sent; or the
     * host answered `busy` to a storage list or release. */
    "box_host.busy": Record<string, never>;
    /** The box's host service answered `busy` to a scan, join or forget. */
    "box_network.busy": Record<string, never>;
    /** The box's host service answered `no_wifi` to a scan or join. */
    "box_network.no_wifi": Record<string, never>;
    /** The box's host service answered `not_saved` to a forget: the network named is not the one
     * the box has saved. */
    "box_network.not_saved": Record<string, never>;
    /** The Wi-Fi password breaks the host protocol's rules for its key type, so nothing was sent
     * to the host. */
    "box_network.password_invalid": { field: "psk"; keyMgmt: "wpa-psk" | "sae" };
    /** A Wi-Fi join was not sent over an encrypted connection from the box's own page. */
    "box_network.join_connection_insecure": { reason: "unencrypted" | "other_origin" };
    "restore.request_waiting": Record<string, never>;
    /** A restore's clock-waiting route was sent by a page on another site (`Origin` or
     * `Sec-Fetch-Site`). */
    "restore.clock_origin_refused": Record<string, never>;
    "restore.flow_unreadable": Record<string, never>;
    "restore.administrator_password_missing": Record<string, never>;
    /** A restored box's first start (a certificate for this machine, the next membership term)
     * failed, so the box sells but does not copy to the bucket. Built as data by
     * `firstStartAlertSource`, never thrown. */
    "restore.first_start_failed": Record<string, never>;
    /** A restore could not read the bucket's term within its deadline, or reading the settings,
     * opening the bucket or reading it failed without a code of its own. Logged, never shown. */
    "restore.pointer_unreadable": Record<string, never>;
    /** A bucket term leaves too little room to advance the chart. Logged, never shown. */
    "restore.bucket_term_invalid": Record<string, never>;
    /** After a restore, the held membership document cannot be read or is not shaped as a
     * document (`reason` is `malformed`; on any restored start not finishing an adoption), or, at the
     * start that finishes the restore, fails its check against the copy's own node keys (`reason` is
     * the check's own failure). The start is refused and nothing is signed over it. */
    "restore.membership_invalid": { reason: VerifyFailure };
    /**
     * The restore gate (`restore-gate.ts`) refused: the backup's environment differs from the one
     * the restore names. One database per environment (CLAUDE.md §5).
     */
    "restore.environment_mismatch": { backup: string; target: string };
    /**
     * The restore gate refused: for some module the backup's applied schema version is NEWER than
     * this binary's. A module the target does not run at all is ignored, not refused.
     */
    "restore.schema_too_new": { module: string; backup: number; target: number };
    /**
     * An archive entry name is unsafe, repeats a destination already named in the archive, names
     * a destination that already exists as a folder (or a link to one), or names a secret ending
     * in a suffix the restore gives its own working files (`.incoming`, `.restore-previous`,
     * `.tmp`, `.replaced`).
     * Duplicates are refused by `validateArtifact`; escapes by `restore-entry-guard.ts`, before any
     * write, both lexically (an absolute name or a `../` escape) and through symlinks (a parent
     * directory that is a pre-existing symlink out of the target). The archive's integrity check
     * proves its bytes are authentic, not that its entry names are safe. `name` is
     * attacker-influenced but not a secret.
     */
    "restore.unsafe_entry_path": { name: string };
    /**
     * The decrypted archive lacks `manifest.json` or `db.dump`, without which nothing can be
     * restored. `missing` is the fixed entry name.
     */
    "restore.archive_incomplete": { missing: string };
    "restore.manifest_invalid": { reason: "invalid" | "unsupported" };
    /** A staging or decoding capacity refusal is not evidence that the archive is damaged. */
    "restore.archive_resource_limit": Record<string, never>;
    /** A backup file chosen on a USB drive is gone or cannot be read: the drive was probably
     * pulled after the list. */
    "restore.drive_file_unreadable": Record<string, never>;
    /**
     * The restore met a top-level archive entry it does not know how to route. Fails loud rather
     * than drop data on the cold-recovery path; the fix is to teach the restore to
     * route the new entry, never to widen this. `name` is attacker-influenced but not a secret.
     */
    "restore.unexpected_entry": { name: string };
    /** The artifact's `secrets/trading.env` is absent or lacks one of the identity keys the restore
     * hooks need (`WAITRON_NODE_ID`; an empty value is
     * missing). Validation refuses with the target intact, before identity set-aside or database
     * restore. `missing` is the fixed key or file name. */
    "restore.identity_incomplete": { missing: string };
    /** The artifact's identity names a node the restored database does not hold, or the restored
     * copy holds no taxpayer row, no venue row, or more than one venue row. */
    "restore.identity_unknown": { nodeId: string };
    /** More than one module's restore hook returned replacement series; only one may own the node's
     * numbering. `modules` is the comma-joined list of their names. */
    "restore.series_conflict": { modules: string };
    /** A module's restore hook, or the series work its outcome led to, threw an `AppError`: `module`
     * is the module's name (`core` when the node's own series contract failed with no module
     * returning series) and `code` the inner code, so the CLI's `restore.*` reporting shows both
     * without learning any module's namespaces. A non-`AppError` throw is not wrapped. */
    "restore.hook_failed": { module: string; code: string };
    /** Placing the restored database failed after part of the old one had been moved aside
     * (`restoreDatabase`, restore-file-placement.ts). `previous`: every part was put back, so the server's old
     * database is unchanged. `set_aside`: a part could not be put back, and what was not is in
     * `folder`, a folder inside the venue folder, which must be moved back before the server starts.
     * Carries no filesystem error text, which can name paths. */
    "restore.placement_failed": { kept: "previous" } | { kept: "set_aside"; folder: string };
    /** A start found no `venue.db` but a folder inside the venue folder, `folder`, into which a
     * restore moved the old database and which still holds files (`clearReplacedDatabases`,
     * restore-file-placement.ts). They may be the venue's only copy, so the folder is kept and the
     * start refused until they are moved back or a restore is run again. */
    "restore.database_set_aside": { folder: string };
    /** The owner's bucket holds no current pointer to rebuild from. */
    "restore.stream_pointer_missing": Record<string, never>;
    /** As `restore.stream_pointer_missing`, and the folder asked for holds scheduled backups' files. */
    "restore.stream_only_backup_files": Record<string, never>;
    "restore.stream_folder_required": { folders: string[] };
    /** The file or bucket copy a restore found is not the one the person reviewed (setup sends
     * the reviewed copy's `selectedSourceId`); nothing was staged. */
    "restore.copy_changed": Record<string, never>;
    "restore.successor_unconfirmed": { successorNodeId: string | null };
    "restore.stream_pointer_unverified": {
      reason: "signature" | "key_or_access";
    };
    /** The live generation received a change within the last ten minutes on the bucket's own
     * clock, so the old box may still be selling; refused until the operator confirms it is gone.
     * `lastChangeAt` is an ISO time on the bucket's clock. */
    "restore.stream_source_live": { lastChangeAt: string };
    /** Whether the old box is still writing could not be checked: the difference between this
     * box's clock and the bucket's could not be measured (`clock`), or — an archive whose database
     * holds bucket settings — the bucket could not be read (`bucket`). Refused until the operator
     * confirms the old box is gone. */
    "restore.stream_source_unchecked": { reason: "clock" | "bucket" };
    /** The restored copy is a venue the operator has not confirmed: its legal name, tax id and
     * venue name, which the operator must recognise before anything is staged. */
    "restore.stream_venue_unconfirmed": { legalName: string; taxId: string; venueName: string };
    /** Carries no SQLite text, which can name paths. */
    "restore.stream_integrity_failed": Record<string, never>;
    /** The restored copy holds no sealed state row for the node the pointer names, so the box's
     * vault key and certificate authority cannot come back with it. */
    "restore.stream_state_missing": { nodeId: string };
    /** The disk filled while the copy was being downloaded from the bucket. */
    "restore.stream_disk_full": Record<string, never>;
    /** A restore's clock request names a staged backup copy this box no longer holds. The page
     * stages the backup file again under the same restore event. A copy a later stage replaced since
     * the server started, among the last 64 replaced, is refused as `setup.request_invalid`
     * instead. */
    "restore.staged_copy_missing": Record<string, never>;
    // The server's working-order paths throw these contributed venue-service codes directly.
    "order.service_context_missing": { workingOrderId: string };
    "service_zone.mode_incompatible": {
      zoneId: string;
      expected: string;
      actual: string;
    };
    /** Join tables refuses a table in a service zone other than the party's, when both have one. */
    "service_zone.join_mismatch": { orderZoneId: string; tableZoneId: string };
    /** Raised by `raiseDishesNotSent` (`./dish-not-sent-alert.ts`). */
    "route.dish_not_sent": {
      dishes: string;
      workingOrderId: string;
      orderNumber: number;
      orderLabel: string | null;
      allergyUnanswered?: true;
      atDayClose?: true;
    };
    /** Raised by the release alert for held work left at a closed station. */
    "route.released_at_closed_station": {
      station: string;
      dishes: string;
      workingOrderId: string;
      orderNumber: number;
      orderLabel: string | null;
    };
    /** Raised by the release alert for work at a closed station that waits for the pass. */
    "route.waiting_at_closed_station": {
      station: string;
      dishes: string;
      workingOrderId: string;
      orderNumber: number;
    };
  }
}

/** The request field naming each equipment role. */
export type EquipmentField =
  | "receiptPrinterId"
  | "paymentSlipPrinterId"
  | "cashDrawerPrinterId"
  | "invoicePrinterId"
  | "cardReaderId";
