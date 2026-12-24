# A2280-5E · Open a collection order from its receipt and hear when it’s ready

## Reuse search

- `rg 'invoiceMail|enqueueMail|readyToHandOver|guestMenuWords' apps packages` found the composer to extend, queue to reuse and till decision to share. Extend the existing collectionReleaseJob pass (collection-release-job.ts), avoiding separate kitchen hooks and a second send record.
- `git show f2f1201987:apps/server/src/collection-key.ts` gives O’s repeatable key. Combine O’s routes with G’s #6996 base `e0b3ce7ca6` (H questions, 24 Dec 01:31). [PR5](2026-12-23-g-a2280-collection.md) at `47fae4829f`, emails only. G keeps the page and Cancel.

**Current design** · [§5](../specs/2026-12-22-online-ordering-design.md#5-collection), spec status dated 22 Dec 2026 quotes “all good” for the overall design. [Current drawings](../../../DESIGN.md#current-drawings) lists settings b6/d1 (22 Dec), no email frame. Keep the plain text and attachment. The watcher cleared a formatted receipt link on 24 Dec at 02:20 in H questions.

**Pieces used** · Reuse `invoice-email.ts`’s subject, opening, total and duplicate mark. Extend `packages/shared/src/i18n/guest-menu.ts`’s **View order** wording with a Ready sentence naming venue and ungrouped order number. Keep the receipt’s existing language for its link too. Use the saved guest language for Ready (watcher, H questions, 24 Dec 01:51). Use the link pattern from `account-email.ts` with `html-page.ts` escaping and a Basque label in the receipt catalogue. Leave Ready without a link and the PDF unchanged. Name failed Ready deliveries in the existing Dashboard Email list.

## One PR · three hours

- [ ] **Receipt.** In `invoice-mail.ts` follow delivery → sale → working order → collection schedule. Only include the private link for the original collection sale sent to its saved address, including resends. At each composition call `createOrderKey(tx, ring, workingOrderId)` with boot’s key ring. Share the listener’s ready `customerMenuStatus().origin` in `boot.ts`. Append `/_order/o/<orderKey>` (shared `contracts/online-ordering-v1.md:559,764`). Keep the key out of queue data and logs. Use the current public origin. If the origin or key is unavailable or the key has expired (verifyOrderKey), send the receipt immediately without a link.
- [ ] **Ready.** Share both the waiting-order decision from `counter-ready.ts` and eligibility from `listCounterWaiting` in Shared with plain inputs. Leave held orders alone. After due releases in the primary’s existing job, check today’s settled, released, uncancelled, uncollected orders without a Ready row. Use batched `readOrderProgress` and the shared decision. This includes Now, Start now, nothing to cook and cancellation of the last outstanding dish. With no cooking, even Now waits for the promised time before notifying the guest. Staff can hand over earlier (watcher 06:55 and 07:04, 24 Dec).
- [ ] **Send once.** Add `collection_ready` to the kind check, person exception and lifetime map. In the transaction enqueue once with order ID as subject and `collection_ready:<id>` as dedupe key. Use a 30-second Undo delay via nextAttemptAt and one hour from enqueue to expiry. Register `collection-ready-mail.ts` at boot. At claim recheck the order and saved address even after the business day changes. Cancel on cancellation or handover, defer temporary unreadiness with `later`. Retry clear refusals, including failures before handover to the mail server, on the existing account-mail schedule (watcher 14:24, 24 Dec). Never repeat uncertain sends. A claim cannot recall mail already in flight.

**Dependencies** · Start at G’s confirmed base. Rebase on main after #6996 and O’s routes land, then regenerate the baseline. O’s send returns `{workingOrderId, orderKey}`. Require G’s page to open the mailed URL signed out on a second phone before landing. Build alongside lane A’s D768 (watcher, 24 Dec 01:51). H proposed optional invoice facts.orderUrl and collection_ready facts.orderNumber to A. Check both ends before landing. For each paid Cloud send or retry, include the receipt’s orderUrl and allow Ready only when emailRelay.grant.collectionMail is true. Otherwise send the receipt without the link and withhold Ready (watcher, H questions, 24 Dec 03:47).

**Checks** · Run named cases red then green. In `collection-send.test.ts` compare reply, replay and receipt retry URLs, check unrelated recipients, changed or absent host and expiry. In `bill-payments-loop.test.ts` drive the job with no phone through partial preparation, final dish, line cancellation, release without cooking, Undo then redo and restart. Inspect one queue row and run `runMailPass` through refusal, unknown outcome, cancellation and handover before claim. Check both transports, the paid grant in `cloud-email.test.ts`, and the link wording in the receipt’s fallback language. Check the new kind in `outgoing-mail.test.ts`. Draw both messages on a phone for P and the owner.

<details>
<summary>Reset, verification and landing</summary>

Rebuild on latest main, no reserved slot. Count generated reset lines separately (100–300 additions per G’s plan). Run `pnpm --filter @waitron/server migration-baseline rebuild --set core`, the five schema checks in `.claude/rules/data.md` and H2’s unchanged `write-path.e2e.test.ts`. Flag venue reset first in the PR and include `Design rule change:`. After finish-branch and P’s current-head pass, file the rule 7 request with P’s report and flag owner review before landing. H never merges.

```text
Land-check:
product: 200-330
tests: 180-430
files:
- docs/superpowers/plans/2026-12-24-h-a2280-collection-emails.md
- apps/server/src/boot.ts
- apps/server/src/boot.box-emails.test.ts
- apps/server/src/order-state-counts.ts
- apps/server/src/guide/*/email.md
- apps/server/src/invoice-mail.ts
- apps/server/src/invoice-email.ts
- apps/server/src/invoice-email.test.ts
- apps/server/src/i18n/invoice-email-message.ts
- apps/dashboard/src/api/email-theme-api.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/cloud-and-email.ts
- apps/dashboard/src/i18n/strings/email-gl.ts
- apps/dashboard/src/screens/email-screen.test.ts
- apps/server/src/collection-send.test.ts
- apps/server/src/collection-ready-mail.ts
- apps/server/src/bill-payments-loop.test.ts
- apps/server/src/collection-release-job.ts
- packages/db/src/schema/outgoing-mail.test.ts
- apps/server/src/working-order-counter.ts
- apps/server/src/cloud-email.ts
- apps/server/src/cloud-email.test.ts
- apps/server/src/mail-sender.ts
- apps/till/src/state/counter-ready.ts
- packages/shared/src/counter-ready.ts
- packages/shared/src/counter-ready.test.ts
- packages/shared/src/index.ts
- packages/shared/src/i18n/guest-menu.ts
- packages/db/src/schema/outgoing-mail.ts
- packages/db/src/outgoing-mail.ts
- packages/db/drizzle/0000_baseline.sql
- packages/db/drizzle/meta/0000_snapshot.json
- packages/db/drizzle/meta/_journal.json
- scripts/migration-baseline-epoch.json
```
</details>
