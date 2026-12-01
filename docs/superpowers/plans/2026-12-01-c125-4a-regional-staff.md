# C125-4a · Staff screens in Catalan and Valencian

Staff can choose either language in setup, dashboard and till, keep it after sign-in and read recovery, alerts, help and kitchen allergy notices in that language. Related mail and exports use their existing language choices. This implements stage 4 of the [regional languages spec](../specs/2026-11-30-c125-regional-languages.md). Watcher clearance follows Claude's review.

The owner's picker answers were “Suggest Spanish (Recommended)” and “Catalan+Valencian first (Recommended)” (Lane K `questions.md`, 30 Nov 19:28 and 21:23, `desk/done/20261130-1922-K-c125-rollout.md`). “Ship on sourced wording” was relayed at 22:29. The watcher assigned the kitchen notice contract to its first regional screen reader on 1 Dec at 03:05. Receipt PR #4806, starter content, guest wording, fiscal rules and later staff languages stay outside this batch.

## Stage the words before enabling the choices

- Keep `packages/shared/src/locales.ts` at `en-GB` and `es-ES` until release. C125-2 wired setup's `match-browser-locale.ts` and server `login-locale.ts` to `matchLocale` and the shipped list. Reuse those paths, app `t.ts` and dashboard-kit's `registerCatalogue` and `pickLocale`.
- Keep Catalan complete against the English key types. Resolve `ca-ES-valencia` overrides, then shared `ca-ES`, then English. Keep the exact saved tag and give Valencian its own picker and content label. Trace `SupportedLocale` consumers and independent English/Spanish selectors in their owning batches. Retain provider language limits and fixed legal text.
- Check staged topics for keys, nonblank text, named placeholder counts, plural pairs, markup and links as applicable. Compare the raw Catalan maps and Catalan plus Valencian overrides with the English keys. Exercise changed behavior with a failing test first. Each PR has focused checks, review and current-head CI.

## Pull request batches

Split the groups at complete screens, module features or guide sections to target three hours per PR and about 1,000 changed lines including tests. Estimates name code/copy and test lines separately.

| Batch | Files and checks | Code/copy + tests |
| --- | --- | --- |
| Setup shell/start and venue<br>Restore/handover/finish | `apps/setup/src/i18n/strings/`, `t.ts`, `setup-app.ts`, initial-owner/setup strings and the existing module setup contracts. Include fiscal setup and recovery-pack wording. Run setup `strings.test.ts`, `initial-setup-screen.test.ts` and `setup-app-first-fiscal.test.ts`. | 1,200–1,650 + 80–150 |
| Dashboard sign-in/shell/staff<br>Box/backup<br>Devices/printers<br>Venue/menu<br>Sales/payments | Compose regional topic files against `apps/dashboard/src/i18n/strings.ts`. Include `codes.ts`, `alert-messages.ts`, role and domain names. Run kit `i18n.test.ts`, dashboard `t.test.ts`, `alerts.test.ts` and `login-screen.test.ts`. | 5,400–6,500 + 160–260 |
| Dashboard modules | Stage each owner's `src/dashboard/strings.ts`, the fiscal custodian and `dashboard-modules/src/i18n/module-labels.ts`. Split venue-service by Calendar, floor/service and kitchen. Run owner catalogue or screen tests. | 2,400–3,100 + 120–220 |
| Till sign-in/device/offline<br>Floor/orders<br>Kitchen/Counter<br>Payments/refunds<br>Shift/attendance | Compose regional topic files against `apps/till/src/i18n/strings.ts`. Include codes, staff notices, allergen and help copy. Reuse `offline-worker.ts` and exercise a failed navigation and its recovery link. Run till `strings.test.ts`, `staff-notices.test.ts` and `till-app.test.ts`. | 3,050–3,700 + 110–190 |
| Kitchen allergy display | Extend `packages/shared/src/kitchen-notice-types.ts` at the display boundary. In `till-kitchen-counter-routes.ts` and `device-api.ts`, supply labels for station queues, changed notices and Pass using `kitchenAllergenLabel` on stored avoids and clashes. Carry the display type to `kitchen-allergy-block.ts`. Preserve stored blocks, change comparisons and print paths. Run `till-api.allergy-kitchen.test.ts` and till `station-queue.allergy.test.ts` for an existing block, a changed notice and both regional label paths, plus `kitchen-ticket.allergy.test.ts` as a print control. | 90–180 + 75–140 |
| Public entry/trust<br>Waiting/recovery<br>Restricted/old box | `connection-bootstrap-page.ts`, `trust-page.ts`, cloud callback, `recovery-surface.ts`, `waiting-start.ts` and server `i18n/`. Run `connection-bootstrap.test.ts` and recovery suites in their boot modes. | 1,250–2,000 + 110–200 |
| Mail and exports | Follow account, role, attendance, box and report mail and drawer-close, accountant, attendance, tax-office and personal-data exports to their owning formatters and contracts. Run `i18n/email-copy.test.ts`, `accountant-export.test.ts`, `attendance-export-pdf.test.ts` and `personal-data-export-api.readme.test.ts`. | 800–1,550 + 100–180 |
| Guides by task | Stage `apps/server/src/guide/ca/`. Use Catalan for Valencian, with twins only where wording differs. Reuse `guide-catalogue.ts`, `guide-pages.ts`, the guide build copy and `help-guide.ts`. Check staged IDs and anchor targets in `guide-content.test.ts` and `scripts/guide-links.test.ts`. Open regional routes with the release. | 6,000–7,500 + 70–140 |
| Release | Add `ca-ES` and `ca-ES-valencia` to the shared list after staged parity passes. Run `language-match.test.ts`, `match-browser-locale.test.ts`, `login-locale.test.ts`, `me-api.test.ts`, `till-api.bootstrap.test.ts` and `person-locale.test.ts` for selection, adoption and refusal. | 20–100 + 90–170 |

## Release checks

- On the built candidate, complete setup through the owner write, dashboard sign-in and settings, and a till sign-in and sale in both languages. Read a recovery refusal, a guide anchor, Station and Pass, an alert and sample mail/exports. Check exact Valencian after reload, stale replies, weighted/tied browser preferences, alias and `q=0`, dates/plurals, language metadata, clipping and English/Spanish controls.
- Confirm with the watcher what venue fallback to test in `venue-locale.test.ts`. When `ca-ES` is shipped, Spain's current area defaults can select it, including in 03, 12 and 46. Receipts have their own suggestion.
- Send Lane P pictures of key screens before landing each relevant PR. Capture both languages on the release candidate. Keep the pictures in the lane folder and update the language backlog as work lands.
- Estimate 20–26k code/copy and 0.9–1.7k test lines, roughly 25–35 PRs. The spec counts 9,871 English catalogue entries. `wc -l apps/server/src/guide/en/*.md` gives 6,529 guide lines as a reference.
