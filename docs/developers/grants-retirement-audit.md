> **2026-12-31, A2691:** The agreement table `convenio_config` was retired. Its row below links to the earlier classification.

> 2026-11-13, A1308 fk7: `station_printers` is replaced by `kitchen_stations.printer_ids`;
> its remaining UPDATE restriction no longer applies. This audit records the earlier tables.

> **2026-11-16, A1308 pp1:** `sessions`, `management_sessions` and `management_account_actions`
> are renamed to `till_sessions`, `dashboard_sessions` and `account_actions`. Both session tables
> now restrict person deletion through their person keys; the old table rows below are historical.

> **2026-11-22, A1308 fiscal 1:** This slice renamed the fiscal tables. See the
> [names it introduced](../../scripts/a1308/fiscal-rename-map.json).

> **2026-11-29, full invoice for a receipt PR 2:** `sale_substitutions` is dropped;
> `sale_reissues` is append-only in its place.

# Retirement of the old table-grants record

You cannot use the old database's grants to decide what today's storage refuses. The A805 audit
removed that record after checking each table it restricted. Use the module's `appendOnly()`
declarations and the write-path guard for their stated protections. The remaining restrictions
below need individual decisions; this audit does not authorise adding or removing protection.

**2026-11-16, A1308 mn13:** `media_image_data`, `media_image_blobs` and `media_image_edits` are replaced by `media_images` and `media_blobs`. A blob cannot be updated; either photo key restricts its deletion while referenced. See `packages/db/src/schema/media/images.ts` and `packages/db/triggers/core.sql`.

**2026-11-16, A1308 pa2:** `payments` now refuses every DELETE through
`packages/payments/triggers/payments.sql`. Its writable-ledger controls now use a timestamp UPDATE.

## What was checked

On 2026-10-19, at base `3351ca5073a81bf11596faef8aa744ab2c33ffc3`, the audit applied every set
from `orderedMigrationSets(ALL_MODULES)` through `migrationOptionsFor` and `applyMigrations` to a
new temporary venue on Node v26.11.1. It queried `sqlite_master` for tables and triggers and joined
the result to the modules' classification declarations and `scripts/write-path-tables.json`.
The database had 236 tables, including bookkeeping tables. All 64 names missing any of `SELECT`,
`INSERT`, `UPDATE` or `DELETE` in the old record are accounted for below.

The old letters were historical input, not a measurement of the old database. In particular,
table grants did not describe column grants: an absent `UPDATE` letter did not exclude an
`UPDATE(next_number)` grant on `invoice_series`. No current protection was inferred from a
`ledger`, `state` or `local` classification alone.

The unchanged checks ran as follows:

- `pnpm exec vitest run scripts/write-path-tables.test.ts scripts/append-only-triggers.test.ts scripts/classification-complete.test.ts`: 88 passed before retirement. The append-only suite tries an update and a delete against seeded rows in every declared table, with `payments` as its writable control.
- `pnpm --filter @waitron/server exec vitest run src/course-delete.test.ts src/table-removal.test.ts`: 39 passed.
- `pnpm --filter @waitron/identity exec vitest run src/account-action.test.ts`: 37 passed.
- `pnpm --filter @waitron/venue-service exec vitest run src/service-delete-settings.test.ts`: 12 passed.

## Append-only declarations

Each table below is declared `appendOnly()` and was included in the unchanged append-only suite.
That suite isolates the trigger pair by disabling foreign keys and check constraints and removing
other triggers in its own database. Its receipt concerns that pair, not every way to rewrite a row
or every enabled-module combination. The disabled-module protection issue remains open.

| Table                   | Declaration                                                                                              |
| ----------------------- | -------------------------------------------------------------------------------------------------------- |
| `daily_closes`          | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `order_amendments`      | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `registros_facturacion` | [packages/fiscal-verifactu/src/classification.ts](../../packages/fiscal-verifactu/src/classification.ts) |
| `sale_lines`            | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `sale_settlements`      | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `sale_substitutions`    | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `sale_voids`            | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `sales`                 | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `tenders`               | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `time_entries`          | [packages/workforce/src/classification.ts](../../packages/workforce/src/classification.ts)               |

## Writes confined to named files

_2026-11-01: A947 slice 3a removed `node_roles` and `mirror_config` and the file named for
`mirror_config` below; the guard's current table set is `scripts/write-path-tables.json`, and
[conventions-data.md](conventions-data.md#a-write-of-a-table-scriptswrite-path-tablesjson-lists-lives-only-in-the-files-it-names)
says what it holds now. The table below records 2026-10-19._

The guard checks source text against the allowed files. It does not make the database refuse a
write and does not follow a request through its call chain. The exact table-set check retains
`node_roles` alongside these four historical names; it no longer imports the retired record.

| Table           | Allowed writers                                                                                                                                                                                                                                            |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `deployment`    | [packages/db/src/deployment.ts](../../packages/db/src/deployment.ts)                                                                                                                                                                                       |
| `mirror_config` | `packages/db/src/mirror-config.ts` (deleted)                                                                                                                                                                                                               |
| `nodes`         | [packages/db/src/node-identity.ts](../../packages/db/src/node-identity.ts), [packages/db/src/reserved-identity.ts](../../packages/db/src/reserved-identity.ts), [packages/provisioning/src/venue-apply.ts](../../packages/provisioning/src/venue-apply.ts) |
| `tenants`       | [packages/provisioning/src/taxpayer-name.ts](../../packages/provisioning/src/taxpayer-name.ts), [packages/provisioning/src/venue-apply.ts](../../packages/provisioning/src/venue-apply.ts)                                                                 |

## Tables absent from the migrated database

`contadores_instalacion` and `menu_sections` were absent from `sqlite_master` after all sets ran.
No restriction on those removed names needs transferring to a current table by assumption.

## Deliberate deletion paths

These four tables previously lacked `DELETE` in the record. Their current code contains a
purposeful deletion path. The checks above ran unchanged; the paths remain subject to their
existing reference, permission and retention checks.

| Table                        | Current path                                                                                                                                                                 | Check                                                                                                                          |
| ---------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `dining_tables`              | Unused tables are physically removed after their references are released. [apps/server/src/table-removal.ts](../../apps/server/src/table-removal.ts)                         | [apps/server/src/table-removal.test.ts](../../apps/server/src/table-removal.test.ts)                                           |
| `kitchen_courses`            | Unreferenced courses are deleted; retained courses are disabled. [apps/server/src/course-delete.ts](../../apps/server/src/course-delete.ts)                                  | [apps/server/src/course-delete.test.ts](../../apps/server/src/course-delete.test.ts)                                           |
| `management_account_actions` | Issuing an account action prunes used or expired proofs of that purpose. [packages/identity/src/account-action.ts](../../packages/identity/src/account-action.ts)            | [packages/identity/src/account-action.test.ts](../../packages/identity/src/account-action.test.ts)                             |
| `zone_service_policies`      | Deleting a zone removes its owned policy configuration. [packages/venue-service/src/service-delete-settings.ts](../../packages/venue-service/src/service-delete-settings.ts) | [packages/venue-service/src/service-delete-settings.test.ts](../../packages/venue-service/src/service-delete-settings.test.ts) |

## Unresolved restrictions

Each table below has its own follow-up in [the backlog](../backlog.md). None is declared
`appendOnly()` or included in the write-path list. The trigger inventory contained no `DELETE`
trigger on any of these tables. Some have other restrictions, foreign keys or request checks;
this observation does not establish that a populated row can be removed through a product route.
Nor does it establish that the old restriction is still desirable. Decide that per table before
changing enforcement, keeping each legitimate mutation path.

| Table                    | Operations to review | Current declaration                                                                                      |
| ------------------------ | -------------------- | -------------------------------------------------------------------------------------------------------- |
| `bookings`               | `DELETE`             | [packages/bookings/src/classification.ts](../../packages/bookings/src/classification.ts)                 |
| `cadenas`                | `DELETE`             | [packages/fiscal-verifactu/src/classification.ts](../../packages/fiscal-verifactu/src/classification.ts) |
| `card_readers`           | `DELETE`             | [packages/payments/src/classification.ts](../../packages/payments/src/classification.ts)                 |
| `menus`             | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `change_log`             | `UPDATE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `content_languages`      | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `convenio_config`        | `DELETE`             | [packages/workforce-es/src/classification.ts](https://github.com/clintongormley/waitron/blob/1c55b8138a7052a6d42d690f3f3f9813024f4f2e/packages/workforce-es/src/classification.ts)         |
| `daily_close_chain`      | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `departments`            | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `devices`                | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `drawer_opens`           | `UPDATE`, `DELETE`   | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `employments`            | `DELETE`             | [packages/workforce/src/classification.ts](../../packages/workforce/src/classification.ts)               |
| `envio_flujo`            | `DELETE`             | [packages/fiscal-verifactu/src/classification.ts](../../packages/fiscal-verifactu/src/classification.ts) |
| `envios`                 | `DELETE`             | [packages/fiscal-verifactu/src/classification.ts](../../packages/fiscal-verifactu/src/classification.ts) |
| `floor_zones`            | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `incidents`              | `UPDATE`, `DELETE`   | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `ingredients`            | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `invoice_series`         | `UPDATE`, `DELETE`   | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `join_requests`          | `UPDATE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `kitchen_stations`       | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `location_menus`    | `UPDATE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `locations`              | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `management_sessions`    | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `menu_items`             | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `media_image_data`       | `UPDATE`, `DELETE`   | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `node_membership`        | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `payment_policy`         | `DELETE`             | [packages/payments/src/classification.ts](../../packages/payments/src/classification.ts)                 |
| `payment_refunds`        | `DELETE`             | [packages/payments/src/classification.ts](../../packages/payments/src/classification.ts)                 |
| `payments`               | `DELETE`             | [packages/payments/src/classification.ts](../../packages/payments/src/classification.ts)                 |
| `persons`                | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `print_agents`           | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `print_jobs`             | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `printers`               | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `products`               | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `registro_sif`           | `DELETE`             | [packages/fiscal-verifactu/src/classification.ts](../../packages/fiscal-verifactu/src/classification.ts) |
| `scheduled_runs`         | `DELETE`             | [packages/payments/src/classification.ts](../../packages/payments/src/classification.ts)                 |
| `sessions`               | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `station_printers`       | `UPDATE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `table_service_statuses` | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `tenant_receipts`        | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `tenant_themes`          | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `ticket_items`           | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |
| `workforce_chains`       | `DELETE`             | [packages/workforce/src/classification.ts](../../packages/workforce/src/classification.ts)               |
| `working_order_counters` | `DELETE`             | [packages/db/src/classification.ts](../../packages/db/src/classification.ts)                             |

**2026-11-23:** A1308 Fi7 settled `envio_flujo`, now `verifactu_sending_state`. The
`verifactu_sending_state_no_delete` trigger keeps the wait row after the drainer first creates it.
The drainer can still update the wait after a reply.

**2026-11-24.** A1308 Fi9 settled `registro_sif`, now `verifactu_identities`.
`verifactu_identities_no_delete` keeps each installation name even if it never signed an invoice.
`verifactu_identities_guard_update` lets activation set `revocado_en` once and holds the remaining
fields fixed.

**2026-11-23:** A1308 Fi6 settled `envios`, now `verifactu_submissions`. The
`verifactu_submissions_no_delete` trigger refuses deletion of a submission row.

**2026-11-23:** A1308 fi3 makes series retirement final. The series guard permits setting
`retired_at` once. Foreign keys from sales and Veri*Factu series conflicts keep referenced series
from being deleted.

**2026-11-23:** A1308 fi2 removes `cadenas`. The latest fiscal record supplies the chain head.

**2026-11-17:** A1308 os1 deletes `working_order_counters`; the next number comes from the bills.

**2026-11-16:** A1308 pp6 deletes `workforce_chains`; appends read the newest `time_entries` row.

**2026-10-19:** `table_service_statuses` was dropped by A757 slice 2; its row needs no decision.

**2026-10-21:** `tenant_themes` was dropped by A841 slice 2 (`custom_themes` replaced it).

**2026-11-10:** A1308 slice 4b dropped `payment_policy`; its row needs no decision.

For `media_image_data`, deletion through the
image's cascading foreign key is intentional (`packages/db/src/schema/media/images.ts`); the old
no-`UPDATE` restriction still needs a decision. For `incidents`, acknowledge/resolve updates are
real writes (`packages/core/src/incidents.ts`); the record cannot specify which columns may change.
Fiscal and working-time chain entries here are follow-ups only, with no authority to change their
invariants in this maintenance item.

Historical specs and plans retain their dated references to the removed record. For current
protections, use the declarations and the write-path guard rather than those references.
