# A2280-5E · Open a collection order from its receipt and hear when it’s ready

## Reuse search

- `rg 'invoiceMail|enqueueMail|readyToHandOver|guestMenuWords' apps packages` found the composer to extend, queue to reuse and till decision to share. No polling or second send record.
- `git show f2f1201987:apps/server/src/collection-key.ts` gives O’s repeatable key. Combine O’s routes with G’s #6996 base `e0b3ce7ca6` (H questions, 24 Dec 01:31). [PR5](2026-12-23-g-a2280-collection.md) at `47fae4829f`, emails only. G keeps the page and Cancel.

**Current design** · [§5](../specs/2026-12-22-online-ordering-design.md#5-collection), owner approved 22 Dec 2026. [Current drawings](../../../DESIGN.md#current-drawings) lists settings b6/d1 (22 Dec), no email frame. Keep main’s plain text and attachment.

**Pieces used** · Reuse `invoice-email.ts`’s subject, opening, total and duplicate mark. Extend `packages/shared/src/i18n/guest-menu.ts`’s **View order** wording with a Ready sentence naming venue and ungrouped order number. Use `collectionSchedule.language` for both emails. Leave the PDF unchanged.

## One PR · three hours

- [ ] **Receipt.** In `invoice-mail.ts` follow delivery → sale → working order → collection schedule. Only include the private link for the original collection sale sent to its saved address, including resends. At each composition call `createOrderKey(tx, ring, workingOrderId)` with boot’s key ring. Share the listener’s ready `customerMenuStatus().origin` in `boot.ts`. Append `/_order/o/<orderKey>` (shared `contracts/online-ordering-v1.md:559,764`). Never store or log the key.
- [ ] **Ready.** Move `counter-ready.ts`’s waiting-order decision into Shared. Keep held orders unchanged. Feed it Counter’s `readOrderProgress` counts and handover eligibility. Enqueue in the final Station move or Pass transaction, excluding Undo and replay. Check timed and manual release, including resending missed dishes and nothing to cook. For **Now** check after the order is marked settled (`bill-payment-settlement.ts:531–538` releases first).
- [ ] **Dispatch.** Add `collection_ready` to the kind check, person exception and lifetime map. Call `enqueueMail` with order ID as `subjectId` and unique `dedupeKey` of `collection_ready:<id>`. Register `collection-ready-mail.ts` at boot. Require paid, released, wholly ready, uncancelled and uncollected at enqueue, claim and in `mail-sender.ts` after composition, just before sending to the saved email. Cancel stale claims. No Ready retries or reopening after restart. Once sending starts, delivery is outside the box’s control.

**Open dependencies** · O returns `{orderKey, order}`. Verify G’s page opens the link signed out on another phone before landing. Settle unavailable or changed host handling with the watcher. Agree saved-language, link and Ready fields with B/C before building Cloud delivery. Cloud receives structured fields only (`mail-sender.ts:497–526`, `paid-mail-retry.ts:75`). Its invoice lacks a link and there’s no Ready template in `cloud-email.ts:405–435`.

**Checks** · Run each named Vitest case red then green with `useVenueDb`. In `collection-status.test.ts`, “receipt survives replay and retry” compares both replies and the mailed URL, verifies the key and excludes unrelated recipients. In `bill-payments-loop.test.ts`, “Ready without cooking” covers Now and later. In `collection-ready-mail.test.ts`, “last dish only” checks the queue with the phone closed, waiting extras, unsent dishes, Station, Pass, Undo, redo and restart. “Stopped before send” drives `runMailPass` through cancellation and handover after claim, with one successful control. Check actual subjects and bodies in every guest language. Draw both delivered messages at phone width for P and the owner.

<details>
<summary>Reset, verification and landing</summary>

Rebuild on latest main, no reserved slot. Run `pnpm --filter @waitron/server migration-baseline rebuild --set core`, the five schema checks in `.claude/rules/data.md` and H2’s unchanged `write-path.e2e.test.ts`. Flag venue reset first in the PR and include `Design rule change:`. After finish-branch and P’s current-head pass, file the rule 7 request with P’s report and flag owner review before landing. H never merges.

```text
Land-check:
product: 200-330
tests: 180-300
files:
- docs/superpowers/plans/2026-12-24-h-a2280-collection-emails.md
- apps/server/src/boot.ts
- apps/server/src/invoice-mail.ts
- apps/server/src/invoice-email.ts
- apps/server/src/collection-status.test.ts
- apps/server/src/collection-ready-mail.ts
- apps/server/src/collection-ready-mail.test.ts
- apps/server/src/collection-release.ts
- apps/server/src/bill-payment-settlement.ts
- apps/server/src/bill-payments-loop.test.ts
- apps/server/src/working-order-kitchen-service.ts
- apps/server/src/pass-undo.ts
- apps/server/src/working-order-counter.ts
- apps/server/src/mail-sender.ts
- apps/server/src/cloud-email.ts
- apps/till/src/state/counter-ready.ts
- packages/shared/src/counter-ready.ts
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
