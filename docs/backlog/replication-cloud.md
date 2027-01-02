# Replication, failover and the cloud — detail

The open entries are listed in [the backlog](../backlog.md), under "Replication, failover and the cloud".

## A1018. Agree and build the hosted writer stop-proof contract

The two-box fixture now sends the preview source required by #3142 along with its identifier
and time (#3172). Physical-box qualification remains the owner's. Hosted placements remain
with A1188 and A1505.

**Owner design approval, 24 October 2026, 04:07.** The owner approved the
[current design](../superpowers/specs/2026-10-23-a1018-simple-handover-design.md)
as published at Waitron `2c13c7f55dd53a6a7b4d4423ccdc166df5af7397`: both Harbour
Kitchen handovers (§§8–9) and the retained defaults (§§3, 5 and 7). M2 alone handles
AEAT after either takeover. The owner’s later returned-fact decision is recorded under
[Decisions and deliberate limits](#decisions-and-deliberate-limits); it supersedes the original
fiscal-only return boundary.
The owner gave build authority on 2026-11-01. The
[build plan](../superpowers/plans/2026-11-02-a1018-handover-build.md) sets the formats as
[local-only, version 1](../superpowers/plans/2026-11-02-a1018-handover-build.md#formats-local-only-version-1),
and the A947 amendment is written (the dated A1018 block at the top of the
[A947 design](../superpowers/specs/2026-10-21-a947-two-box-failover-design.md)). Its
[two owner questions](../superpowers/plans/2026-11-02-a1018-handover-build.md#questions-for-the-owner)
were answered (a) by the owner on 2026-11-02: Q1, returned invoices count in modelo 303 (Slice
12b, pending the venue's tax adviser); Q2, the emergency takes the next free minute. Physical runtime
qualification on real boxes remains the owner's, after A947 3b/3c
([owner task](../superpowers/plans/2026-11-02-a1018-handover-build.md#owner-task-physical-qualification-on-real-boxes)).

**Built so far:** Slice 0 (docs, main `b0e22a9feb`), Slice 1 (#2417: `@waitron/handover`, the
handover tables in `node.db`, the server's handover store and signer), Slice 2 (the stepdown and
the restricted start), Slice 3 (#2436: a box asks the other box before it sells, and waits if it
cannot reach it), Slice 4 (the final copy and its indicator), Slice 4b (A764: every payment
records the box that started it, and each box's card sweep resolves only the payments it owns; what
it leaves open is under _Payments and card readers_ in [the backlog](../backlog.md)), Slice 5 (the
controlled handover's server half, proved only by a simulation of two boxes in one process and
reachable on real boxes after A947 3b; what it leaves open is under _Replication, failover and the
cloud_ in [the backlog](../backlog.md)) and Slice 9
(S2's Parts F and G and three controls in `bench/sqlite-failover`; S2's row reads PASS since the
owner's reading of 2026-11-03, see below).
**2026-11-11 — Slice 7:** simulated clients can declare, prepare and activate the spare.
The signed declaration in `handover_activations.evidence` records the last dated activity
the copy holds; Reporting → Handover intervals now reads these committed emergency activations. The watcher
deferred both gap tables and the preview, and accepted no declaration withdrawal for this
simulated-only slice.
**2026-11-12 — Slice 8:** `/handover/emergency` on a joined spare checks the copy after sign-in,
records the one-way shutdown declaration and opens the existing clock check and activation.
A reload or another device resumes the saved declaration without declaring it again. A process
restart rechecks the copy against its signed declaration at activation. The page retains the one
entered password/code in memory and asks for a replacement only if the authenticator code expires,
as the watcher cleared at 03:59. Real-box and Cloud qualification remain open. The bounded
[page plan](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-12-a1018-8-emergency-page.md) was cleared by the watcher on 12 November;
the last checked address it needs is kept across restarts since A947 3b-5a ([#2898](https://github.com/clintongormley/waitron/pull/2898)), so it no longer waits on that.

The read-only interval list shows both current box names, the copy’s latest sale/order time or Unknown, labelled
venue-zone declaration and activation times, and the entered reason. **12a follow-up PR 1** adds a [warning beside sales/cash-up/category reports and VAT](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-12-a1018-12a-warnings-return-completion.md), linking report viewers to the handover dates. It does not identify affected report periods. The interval read remains passive. The [durable receiver completion work](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-12-a1018-return-completion.md) records accounted batch digests against the matched takeover in venue.db; a complete advertised inventory confirms receipt across restart and later venue copies. Report warnings remain general date reminders; receipt does not reconstruct cash-ups or confirm missing activity and amounts. Already stopped senders need a restricted restart to resend; no backfill is performed. Acknowledgement, assignment and resolution remain outside this cut. A1342’s marker is now stored and returned invoices are listed. Reports show a general notice, without identifying affected invoices or periods; duplicates are not identified.

Left for the slices that add the callers:
- A delayed `waitHandover` can overwrite the waiting reason a later step recorded.
- `currentBinding` (no taxpayer row) and `waitHandover` (unknown operation) treat a missing row as a
  fault in Waitron; the handover's routes check for a held chart first but refuse no missing
  taxpayer row with a code.
- A restriction already recorded is never rewritten (`handover.restriction_conflict`), so Slice 3
  and Task 10.3 skip the write when one exists.

Left by Slice 2:
- `stepDown`'s replay check reads only this process's in-memory record of its first call, a
  restricted box never builds a `stepDown`, and nothing checks the binding's `sourceNodeId`
  against this box: the first route to reach `stepDown` (Slice 3's Task 3.3) must decide each,
  and whether `handover.operation_conflict`'s wording fits a stepdown's refusal.
- A restricted box's `/health` body is the same as a box whose trading is not admitted yet, so an
  operator reading it cannot tell the two apart.
- A streamed download leaves the gate's count when its response returns, before its body ends.
- The close-deadline log does not name the step still running.
- A drain stopped early reads as a successful pass to `/health`'s last-success time.
- `boot.restricted-quiet.test.ts`, `handover-stepdown.real.test.ts` and
  `handover-stepdown.crash.test.ts` each copy migrations and build their boot environment inline.
  Share their repeated setup through `apps/server/src/testing/`. The two stepdown suites also
  each define a fake AEAT transport.

Left by Slice 9 (the S2 re-run, [research note](../research/2026-09-16-sqlite-failover-prototype.md#s2-re-run-with-a1018s-return-batch-2026-11-03)):
- S2's row reads PASS (owner, 2026-11-03): its gate is read from the new parts F (return batch
  from a fenced sender) and G (replay), and the old parts D and E's second half, which still model
  the tail ship from an unfenced sender and file a sale twice, are controls of the retired design
  ([research note](../research/2026-09-16-sqlite-failover-prototype.md#s2-reads-pass-the-owners-reading-2026-11-03)). The plan's gate for Slices 10 and 11 is met.
- The third control (no "being sent" → "waiting" return) shows a record never filed, not a second
  filing as Task 9.2 expected: the rig's filing run picks up only waiting rows.
- No control drives the receiver's per-chain pause; a one-off run on a throwaway copy with the
  pause ignored filed record 1 twice.

Left open by Slice 5a (the relinquished fact: a promotion whose old box relinquished filing stores
a version 2 approval):
- The Cloud restore check puts fixed fields before `...binding`, so a binding key such as `mode`
  would override one (`cloud-preparation.ts`); no test shows the binding's key checks stop that.
- In `hour-recovery-preparation.ts`, removing `promotion &&` from the offline rule or from `select`
  fails no test (the first is redundant).
- `node-operation-preparation.test.ts` has no promotion case that passes
  `oldMachineRelinquished: false` explicitly.
- `backup-verification-history.test.ts`'s `relinquishedPromotion` helper repeats about 55 lines of
  `activation()`.

**Amended Cloud agreement published, 2026-10-23 (D133):**
**2026-11-12 clarification:** the fiscal-only boundaries in this October agreement are historical;
the [later returned-fact decision](#returned-originals-and-their-recorded-facts-a1342-2026-11-10)
also carries the recorded payment facts without replaying live effects.
[Cloud #323](https://github.com/waitron-io/waitron-cloud/pull/323), signed
`08a2a0d4290cf7fbd54a87d2493b6d9727f8f7ec`, publishes the
[canonical correction](https://github.com/waitron-io/waitron-cloud/blob/08a2a0d4290cf7fbd54a87d2493b6d9727f8f7ec/docs/waitron-integration-contract.md#handover-between-local-and-hosted-machines-a1018); full shared-contract SHA-256
`157556c31753ccf64cc9f8f0a7144f20683325231d212cd344e259b644366d02`.
Cloud accepts the revised direction at Waitron `d9252ac34f2b7e946e1154dd5af1a443c2c39ad4`:
M2 alone handles AEAT after either takeover, preserving old originals' generating identities;
returning M1 transfers missing fiscal originals and all received outcomes without AEAT contact.

Cloud account, venue and operation authority must explicitly bind to the proposed
venue `node.manage` actor. Organisation ownership, support, purchase, matching email or a
provider-resource stop alone grants no venue declaration/activation permission; missing binding
waits. Local-to-local has no Cloud binding dependency. The authentication bridge's format,
expiry/revocation/replay checks remain unbuilt and require joint specification and qualification.

One protocol covers local-to-local, local-to-Cloud, Cloud-to-Cloud and Cloud-to-local. Local
handover works with no Cloud or internet. Controlled: reachable M1 durably steps down, quiesces
every business writer, finishes bounded admitted work and transfers complete final state;
M2 checks its indicator before using its own node identity and fresh fiscal identity, chain and series. Emergency:
a freshly authenticated authorised person declares M1 shut down and no parallel recovery,
accepts the last copy's uncertainty, and M2 activates its own fresh chain. Physical power-off
and provider-console stop are human declarations, not automatic proof. No outside authority,
supervisor, attestation or periodic lease is required. An isolated old M1 can keep selling until
it learns of the takeover; tills selecting one machine do not prove one venue writer.

The five points are explicit in the revision: stepdown survives reboot and an uninformed M1
checks M2 or a till before trading or AEAT contact, waiting for an authorised human if neither answers;
the emergency screen warns about business divergence; only fiscal records return, with a
recommended reconciliation list rather than imported payment totals; **M2 alone handles all
AEAT communication after either takeover**, filing old originals it already holds or receives
later in their original generating identities, and new sales in its own identity; and the
recommended declarant holds `node.manage` with fresh passkey or password plus enrolled TOTP,
never a till PIN alone. The other proposed defaults remain as presented; the M2 assignment is
the owner's direction. Audit the actor, declaration, reason, machines, last copy, time and operation.

Returning M1 stays restricted from business work and all AEAT contact. It transfers missing
fiscal originals, necessary chain/filing state, every received AEAT outcome even for originals
already copied, and unresolved request facts. M2 applies known results and handles uncertainty
and duplicates through existing recovery/filing-case paths, retaining conflicting facts.
No emergency predecessor ownership hold prohibits M2 from filing copied old records; existing
domain holds and the temporary filing pause while a return batch applies remain.
Controlled moves still require complete final-copy acceptance, source relinquishment and
M2's recorded assumption before activation. Durable restrictions and checkpoints survive
retries/reboots; unknown possible activation waits on the selected M2. A pre-acceptance crash
may use the explicit same-M2 emergency replacement only under the design's retained-state
checks, never as a timeout escape from a possible filing assignment.

This relay accords with [A947 §7.1](../superpowers/specs/2026-10-21-a947-two-box-failover-design.md#71-the-tail-and-the-fix-for-the-failed-prototype-scenario):
“the receiver files it and AEAT's duplicate handling settles it”. [Asesor Q2](../compliance/asesor-questions.md#q2-may-a-node-other-than-the-till-transmit-the-tills-records-to-aeat)
requires the generating installation's `IdSistemaInformatico` and `NumeroInstalacion`, rather
than the relaying node's identity. The [5 October observation beside Q34](../compliance/asesor-questions.md#q34-sending-the-old-installations-unsent-records-after-the-switch-added-2026-10-03)
reports “`EstadoRegistro: "Correcto"` for each of its two first records”; it does not verify
old-tail continuation after M2's new chain starts, interleaving or resending an old-server-filed
record. The authorised A1034 [run 39970201368](https://github.com/waitron-io/verifactu/actions/runs/39970201368)
now records those synthetic test-service observations, including an unchanged A3 duplicate and
consulta matching its original fingerprint and generating installation. The [current design §6](../superpowers/specs/2026-10-23-a1018-simple-handover-design.md#6-point-4-m2-alone-communicates-with-aeat-after-takeover) gives the receipt and limits. No physical transfer,
fencing, conflicting tail, production or legal acceptance is established, and no transfer or
authentication format is invented.

Old nonfiscal changes stay in a restricted archive, never merged or re-run. Reconciliation
references are new M2-owned records. No automatic wipe precedes fiscal receipts, matching
transferred totals, health and verified archive gates. A lost disk leaves an explicit unknown
gap and the standing consultation/month-end follow-up, not invented fiscal originals or a
claim that AEAT restores business data. Preserve A947 §7.1's receiver-files/sender-files-nothing
direction and S2 full-state/replay controls. The A947 amendment (2026-11-02) covers §§6.3, 6.4,
7, 7.1, 7.2 and 11: the checkpoints, the fiscal-only tail, business reconciliation and the
archive's deletion, not a reversal of emergency filing ownership.
Cold restore stays an explicit fresh-chain/data-loss choice with its existing recovery
source, operation, key and sole-recovery gates, no new hard-stop demand and no silent fallback.

The shared Cloud contract home remains `docs/waitron-integration-contract.md`
in the Cloud repository.
Four questions for Cloud were sent on 2026-11-02 to the campaign watcher for Cloud's lane G: the
authentication bridge, the declaration's provider-resource field, a hosted M2 not in M1's chart,
and Cloud's resource journal bound to the same operation. No local slice waits for the answer.
Wire formats for a Cloud placement, Cloud authorisation mapping and joint behavioural/adverse
controls remain open; no provider work is authorised.

## Setup replay, incomplete adoption and membership trust

**Still open after A63 (#712):**

- **(i) and (v) A former spare can't always learn it was removed.** Check trust when the
  receiver's list is stale and the other box gives no usable answer. A2644 pauses sales on an
  unresolved `handover.peer_unknown` even from a box whose silence would allow sales
  (`apps/server/src/boot.reconcile.test.ts`). Lane A’s two-server trials on 30 December 2026
  showed both boxes can sell and file for as long as the two boxes cannot reach each other.
  Once the link worked both ways, both still sold for up to 28.9 seconds in those trials.
  Slow or failed replies can extend that time. A one-way link can leave both selling,
  including when only the old main box can reach the new one after “Will not return”.
  A box the old main box removed after taking over can reappear as a spare on the new
  main box without a message.
  If the new main box returns briefly and fails, the old box can stay stopped without Take over.
  If each box removed the other, both may sell. After restoring an old backup, the wrong box
  can keep selling while the right one waits until someone switches the wrong one off.

## Fiscal-certificate distribution

Rebuild on the asynchronous adopt (see the residuals). Open
design question: how the dormant certificate is protected when the seal must happen after the
initial copy ([design](../superpowers/specs/2026-09-07-fiscal-cert-distribution-design.md),
[plan](../superpowers/plans/2026-09-07-fiscal-cert-distribution.md)). Beside it, **the vault-ring
question**: `venue_credentials` is `local` and a blob sealed under one node's ring cannot be opened
under another's. Since A947 slice 3a a spare receives the main box's ring when it joins
(`credentialsRing` in `apps/server/src/mirror-bundle.ts`, written by `apps/server/src/adopt.ts`), so
rows a copy of `venue.db` brings open there. Since 3b-6a a spare receives that copy, and since 3b-F
a spare of a venue that files with Veri*Factu does too; nothing yet delivers a ring the main box
changes after the join (A1273). Re-encrypting the certificate when restoring onto Cloud also
remains open.

## Waitron retains

The implemented Cloud connection screen and manager adapter; first-contact trust bootstrap; and the cloud-standby end-to-end
proof. **Do not restart the cloud-standby work until the Waitron↔Waitron-Cloud boundary contract is
settled.** The proof to run then: on-prem primary → adopt → mirror → human promotion → tills reroute
to the promoted cloud → the venue sells and files. Local maintenance requirements remain in
[Box maintenance and remote support](../superpowers/specs/2026-09-11-box-maintenance-and-remote-support.md);
its cloud support-service proposal is tracked in Cloud and is not approved by this move.

## Validate every supported object store

Cloud owns its production-provider checks in the
[Cloud backlog](https://github.com/waitron-io/waitron-cloud/blob/main/docs/backlog.md);
Waitron retains the engine's required semantics and checks for claimed self-host targets.
Topology §12.2's real-store gate remains open; the conditional-write promotion tie-break must be
demonstrated on each target (risk 11). Each owner's bucket is checked by the Backups screen's Test
and Save (`probeBucket`, `packages/stream/src/probe.ts`), which refuse a bucket that does not
refuse a stale conditional write, and the loop test runs that check against versitygw. Waitron
Cloud's production store still needs its own run.

## A restored box whose cloud peer does not answer during its first start signs the next term and removes the marker

- The earlier two-boot probe used the unsigned chart request removed in A1725. The signed startup
  check can report that a peer took over when a different, verified chart at the held term fences
  the starting box and names another primary (`apps/server/src/start-peer-check.test.ts`). The full
  restore-then-restart sequence on two running boxes remains unmeasured.

## The restored membership row's check (`assertRestoredMembershipValid`, #678) trusts the keys the restored copy holds

- A copy whose `nodes.public_key` for this node was rewritten, with its
  document re-signed by the matching key, passes, and the next term is signed over the added node
  (the case "passes a document re-signed with a key the copy's own node row was changed to name"
  pins that). Since A947 slice 3a the three paths that sign over the held chart check it against
  keys `node.db` holds instead, and refuse a chart signed by a key only `venue.db` names (the case
  "refuses a document signed by a key only venue.db names" in
  `apps/server/src/membership-trust.test.ts`); this restore start's check is unchanged.

## A mirror, fenced or adopting start does not check the held row's signature

- A mirror or fenced start
  checks only that it can be read and is shaped as a document (A53); a start still finishing an
  adoption checks neither. Promotion, `retireSelf` and the standby chart append
  (`apps/server/src/promote.ts`, `apps/server/src/retire.ts`, `apps/server/src/mirror-bundle-api.ts`)
  check the held row against the keys `node.db` holds since A947 slice 3a
  (`assertHeldDocumentTrusted`, `apps/server/src/membership-trust.ts`; limits A1275, A1276). A
  restored mirror's own start is not covered.

## Replication, membership & failover — residuals (Afterwards)

A spare can join a Veri*Factu venue and take over. `handover-two-boxes.test.ts` exercises the
handover and the reset old box's later emergency switch on separate databases, without real
box restarts. On 23 November 2026 the owner ran an emergency switch on two real boxes with a till
signed in, and it passed (the dated block in
[A947 design](../superpowers/specs/2026-10-21-a947-two-box-failover-design.md) §11). The owner's
2026-10-21 request, “For go live I want one box with failover to another local box”, is that
design's target. A second box is a choice for later venues (the owner's answer to question 4 of
that design). The November runs showed the old box standing down. They did not measure
which box sent the first live filing.

- **A waiting or restricted box can serve a certificate issued before its address changed.**
  If you open the carry-on page over HTTPS at the new IP address, the browser may warn that the
  certificate does not cover it. The box waits to refresh its certificate because an answer from
  a peer can still put it into restricted mode, which preserves its certificate files.
  [Certificate checks at startup](../developers/conventions-data.md#a-box-that-joined-another-holds-that-venues-authority-as-its-own-and-both-resets-remove-it).
- **Some old boxes still cannot return their last records through a checked reset.** A full fenced
  start receives no reset orders. Self-retirement keeps the old box's records on disk. Once the main
  box records the eviction, it refuses the old box's reset requests. Terminal rejoin requires and
  logs `--accept-loss` before wiping. The remaining return
  work belongs with [A1342](#a1342-return-a-stopped-boxs-records-before-reset) and
  [A1418](../superpowers/specs/2026-11-07-a1418-box-stop-intent-design.md).
- **Re-admission and chart capacity.** A returned `sell-only` box occupies a chart slot until it
  retires or a manager removes it on Servers (since A1561: once its records came back, or with a
  statement that it was reset or will never be switched on again); an administrator can clear an `evicted` entry. Re-admission must retire the node's
  previous chart entry and delete its live `fiscal.aeat` row. It must retire, not add.
- **Main box address updates outside an active backup pair.** A main without an active backup
  stream still leaves its former address in the list. When an active pair exists, other boxes still
  need to receive the new address.
- **Fiscal-certificate distribution.** The old distribution design was reverted. The spare gets
  the shared ring at join, but later ring changes, restore onto Cloud and the dormant certificate's
  protection still need the [distribution work](#fiscal-certificate-distribution).
- **Split-brain and payments.** Examine selling, the fiscal chain, pending card payments and
  printing together (owner, 2026-08-26), including the till's timed-out-card choices. Settle
  [provider cancellation ownership](payments.md#decisions-and-deliberate-limits) (A764).
- **Carry-in qualification.** Measure the installation reservation cost of a bundle fetch and
  qualify provision/adopt serialization on one box. Verify that node identity is established
  before signing.

The streaming and stored-primary-key decisions remain under
[Decisions and deliberate limits](#decisions-and-deliberate-limits).

## A1205: more than one spare box at a venue, after go-live (owner, 2026-10-29)

Today a venue
has one main box and at most one spare: Litestream 0.5 streams a database to one place only, so
the main box streams to a store on the spare and the spare passes it on to the bucket
([A947 design](../superpowers/specs/2026-10-21-a947-two-box-failover-design.md), "The main box
streams to an S3 store that runs on the spare box"). The owner's idea: a till box (A1203) is
similar hardware, so it could also be a spare. Needs a design: how a second spare receives the
stream, which spare takes over, and how alerts and the update order (A950) work with two.

## A1342: return a stopped box's records before reset

**Refunds and checks still open**

When staff or a guest try a card refund and SumUp already shows the whole payment returned, before
the refund is sent or after SumUp refuses it, Waitron refunds nothing more and from then on
refuses cash for that payment; before that it still pays cash. Still open: who corrects the sale
if the old box never returns (the owner's choice); a partial refund already recorded here; a bill
paid over on several cards, where the amount left does not go down when SumUp returned one of
them, so cash from another card can give back too much; a table left open when the payment on
account that holds the money was the one returned; the Dashboard, which refuses that cash without
saying why; and Bills, which still says the money is left to refund. Fix Bills before
opening online ordering to restaurants (words in the
[plan](../superpowers/plans/2026-12-25-a1342-refund-already-returned.md#what-stays-open)).
Before sending a card refund, the box checks SumUp. An uncertain payment status stops the
card refund even when the list is empty. When the payment and captured amount
match, a newly listed partial refund on a bill stops that send and raises a warning.
On the first part of a paid receipt’s refund, the window reloads unless staff cancelled an
order. When staff correct a dish or give a goodwill refund, the amount already
returned by the provider counts towards the correction up to what the bill still
owes. A refund staff recorded here does not reduce a later payout this way.
The check reads only the selected card. Until the daily check finds a return on
another card, staff can pay that amount again in cash or on the selected card.
A return missing from SumUp’s answer can also go out twice.

If both returns appear together and the box cannot tell them apart, the daily check waits.
After more than an hour, a recovery pass warns staff with refund rights in **Check card payments**.
Once the outcome is confirmed, the next payment check that runs can use the saved list and warn
staff with report access about the outside refund. By default it reads periods starting less than
31 days ago. If the answer ages out, that check needs fresh evidence. The next
day close corrects an advance payment's receipt by itself on a bill opened before that business day that has no
final receipt (A2793). For any other receipt staff press **Reopen bill** and then **Close**, or leave the reopened
bill to the night's close ([A2396](../superpowers/plans/2026-12-26-a2396-found-refunds.md)).
The check does not look for Stripe refunds.
**Reopen bill**, at its table or on its receipt in Bills, then **Pay**, takes such money again. The box refuses a
payment on the closed bill (A2759).
A 5.00 refund made in SumUp's own app on a 10.00 card payment with its own receipt stops **Print** and
**Close** on a bill never closed, while 5.00 of food is left. The next day close files the right 5.00 (A2793).
If the refund is found only after that day close, the bill has its final receipt: 10.00 stays filed until staff
press **Reopen bill** and then **Close**, which file 5.00 (A2770). On such a bill, if
the whole 10.00 was refunded and the guest does not pay the 5.00 again, **Close** is refused, and the night's
close files the right 5.00. If staff pressed **Refund** on the closed bill and the box counted the app's money
towards it, **Reopen bill** and **Close** then print two more papers that cancel out. After a switch of boxes,
such a refund found only by the replaced box leaves the reopened bill stuck: **Close** is refused and 10.00
stays filed for 5.00 of food (run, 1 January 2027; no way out found). Deposits of 10.00 and 3.00, every dish
taken off and 20.00 given back, 10.00 of it in the app, keep 3.00 filed, as after a late card refund
([limits](fiscal.md#decisions-and-deliberate-limits)).
Lane L's read (run, 1 January 2027) found two more limits. **After a switch of boxes, when both
boxes found the same refund** and staff reopened and closed the bill on both, the returned records correct the
receipt twice: 0.00 stays filed for 5.00 of food, and **Close** is refused. Recording 5.00 as paid files 5.00, but
the drawer count is then 5.00 out. **On a bill never closed,** Bills still counts the refunded money as paid, where
**Pay** does not.
Limits of the day close's own correction (A2793):
- The card check starts at 01:00 UTC. A venue whose day ends earlier normally finds the evening's refunds after its
  close: 5.00 eaten and 5.00 back then needs **Reopen bill** and **Close**, and the other cases wait almost a day.
- With 15.00 of food on the bill, none of it marked served, and the whole 10.00 refunded in the app, 0.00 is
  filed (15.00 before A2793), as when the 10.00 is given back in cash from its receipt. **Reopen bill** is then refused.
- With 5.00 eaten, a day close whose check of the box's records fails keeps 10.00 filed: it still issues the final
  receipt. **Reopen bill** and then **Close** file 5.00.
- Staff who record part of an app refund again as made outside Waitron lower what is filed; the guest is owed the
  rest in any case.
- Two boxes that both serve, and each correct the same refund before their records join, file the correction twice.
  With nothing eaten and the whole 10.00 back, -10.00 stays filed, with no way out found; before A2793 such a bill
  kept 10.00 too much, also with none. With 5.00 eaten and 5.00 back, 0.00 is filed until staff press
  **Reopen bill**, take 5.00 and **Close**.
- On a bill no member of staff opened or took a payment on, such as a table guests opened and paid by phone, the
  correction needs a member of staff who cancelled a dish or moved one to another bill (A2800). Discarding a dish
  not yet sent does not count. With nobody to name, only the alert comes: with a dish left on the bill, the day
  close issues its final receipt and **Reopen bill** works; with none left, 10.00 stays filed, and **Reopen
  bill**, **Refund** and a correction of the receipt are all refused (run, 2 January 2027).
- The correction names whoever opened the bill's table, as a receipt the day close issues does: after a move to a
  free table, whoever moved it. With no opener, it names whoever last took a payment on the bill, or else
  the member of staff who last cancelled a dish on it or moved one to another bill.
- An order for a later day is corrected too, and stays open.
- The box's first look after a restart does the same work, so it can file the correction before the next day close.
- After a switch of boxes, a bill the old box gave its final receipt, whose refund is found once the old records are
  back, keeps 10.00 filed for 5.00 of food: **Reopen bill** and **Close** are both refused (run, 2 January 2027).
- After an emergency switch, the old box can still find and correct a refund made in the app. With 10.00 paid in
  advance by card, 3.00 in cash, nothing eaten and 5.00 back in the app, 5.00 stays filed once its records are
  back, and staff can't correct it on the till. The new box says 3.00 is owed to the guest where it is 8.00, and
  **Refund** pays only the 3.00 (run, 2 January 2027; watcher: it stays as a limit).

A trial that counted the old box's refund on the new box (24 December 2026, not landed;
`~/waitron-campaign-j/receipts/a1342-readback/report2`) made both boxes file a correction for the
one refund, and the old box could then not return its records, because the database allows a SumUp
refund reference once per payment (`refunds_provider_event_key`). A refund that either box found in SumUp
itself is now matched by SumUp's reference and counted once (A2396). One confirmed by hand here, that the
other box found, still counts twice. A power cut while SumUp's list is read after its refusal still leaves
that refund pending; an ordinary stop saves the refusal first.
Two boxes' corrections of one receipt
both arrive now (A2409), and Alerts says so, as it does when both sold one
bill ([limits](fiscal.md#decisions-and-deliberate-limits)).
Question 15 on the [19 November sheet](../compliance/2026-11-19-adviser-meeting.md) asks what
is still owed and which invoice to correct when both boxes issued one.
Staff still have to settle differences between the two boxes’ payments and refunds.
A sale can still exceed the byte limit even with its payments packed together.
A document the old box
made before the new box's copy but printed after it stays waiting to print in that copy (run,
26 December 2026), so the new box can print a second original.
In server tests the new box can refund €5 against a full invoice or replacement issued only on
the old box. Oversized returns can still omit the dishes.
In server tests, reopening an unchanged €37 bill after a €5 refund on the old box shows
€32 paid and nothing due. Check the printed full invoice and the missing €9.50 overpayment
when correction lines return (A2473).
Top sellers and category sales can overstate sales after a refund on the old box (A2463).

Returning sales does not copy bill payments or tip history. After an emergency switch,
the Alerts page lists missing cash and card payments and completed refunds, including money
set aside when a bill ended. It flags card payments and refunds whose outcome the old box
did not learn. An advance with a receipt can still show as due on the bill.
Recording it again can duplicate the receipt. A refund that this box also found in SumUp is counted
once but still listed when its payment has no receipt, or when the old box had only found it too.
The warning shows up to 20 entries and counts the rest when their IDs fit. It does not reconstruct
who kept a tip or when. The tip total can be wrong if the bill history is missing.

After an emergency switch, a refund the old box recorded after settlement blocks more refunds on that payment,
even if it failed. There are six exceptions.
All but the fifth exclude cancelled collection orders. The first three (A2668, A2683) count whichever box recorded the answer,
before or after the last copy. First, the refund was sent and the card company's own record says it failed. Second,
a manager recorded that the refund was not made, whether or not the copy shows it as sent. Third, the refund failed with
no send recorded, unless the old box had recorded that the card company listed the whole payment as returned. The new box does not check for that when it asks about the refund.
The new box never sends a refund the copy shows as unsent. Its background check, **Check with provider** and the same
refund pressed again ask the card company: a refund it does not list fails; one it lists takes the outcome shown there.
With no answer, or a list that cannot be read, the refund waits, and a manager can record that it was made or not made. With SumUp, a refund
made before the time the old box wrote it down, as when that box's clock ran even a second ahead, waits for a manager; one
made more than two minutes before that time is not found, so the money can go back twice.
€5.00 can go back twice, in cash or by card: if the old box also paid it back after its last copy, and the card company
did not yet list it when the new box asked, or the new box did not ask, the new box cannot know, and can pay it again.
For an unsent refund on an open bill, **Check card payments** in the Dashboard still says **Not sent**, which only the
copy says: a manager who trusts that and records "not made" can let the money go back twice.
€5.00 given back once can also be filed twice. A closed €30.00 bill has €5.00 given back: if the old box hears that it was
made after its last copy, and the new box hears it too before the old box's records return, both file −€5.00. €20.00 is then
filed where €25.00 is right, with the alert that the invoice was corrected twice. The same already happens for a refund the
copy shows as sent.
Recording a manager's word does not ask the card company, with or without a switch: a mistaken "not made" lets the
money go back twice, and a mistaken "made" stops it going back.
Fourth (A2690), the last copy shows the card company refused the only attempt outright, with no record of a full return.
Staff can give the money back in cash, by card or outside Waitron without a manager recording “not made”.
A refusal on a retry does not settle an unanswered first attempt.
If the old box gave €5 back after its last copy, in cash, by card or outside Waitron, staff can pay the same €5
again in cash or by card before the old records return. In the A2690 review, the guest paid €35 and got €10 back.
When both boxes closed the bill, two −€5 corrections left €25 filed and Waitron raised `bill.corrected_twice`.
When the old box had not closed the bill, €30 was filed and Waitron gave no double-payment alert.

The fifth exception is a declined SumUp refund at collection cancellation. Staff can try the card again on a recorded sale once every emergency source box with
a refund on that payment has returned its records, unless a payment difference or a full return
blocks it. If the refund failed here but completed there,
the accountant can compare the two outcomes in Payment differences when the invoice records match. The excess alert does not cover that difference.

The sixth exception (A2547) is a refund the old box completed: what is left of that payment can be refunded, even if the
old box never comes back. It still blocks when it gave back a tip staff had kept, when the records back so far show a
difference in the payments of that receipt, or when more went back than the payment holds beside its tips: 33.00 paid with
a 3.00 tip, 22.00 refunded there and 10.00 kept here as a tip.

A payment with its own receipt (a deposit or a booking's payment) has more limits, all run on 1 January 2027:

- A refund the old box made on a reopened bill it had not printed at the last copy blocks more of that payment here
  until **Print** has closed the bill. Otherwise the same money could go back twice. When what is left of the payment is
  more than the dishes, **Print** is refused too (`bill.overpaid`): 28.00 paid, 10.00 back there, the meal now 15.00.
  **Keep as tip** then **Print** closes it.
- If the old box printed that bill after the last copy, and **Print** is pressed here before its records are back, both
  corrections stand once they are. On a 30.00 bill paid 15.00 by deposit and 15.00 in cash, 10.00 of the deposit
  refunded there and the meal now 15.00, 5.00 is filed, with the alert that the receipt was corrected twice. This
  happens whether or not more is refunded here, and did before A2547.
- When the old box refunded part of it after the last copy, more is refused once its records are back
  (`sale.correction_history_unusable`), though Pay offers it. In the 28.00 example the bill then closes with 18.00
  filed for a 15.00 meal.
- When staff here refund part of it before those records are back, on a bill still reopened, no close was found for
  the bill afterwards: **Print** and **Close** are refused (`sale.correction_history_unusable`).

A refund the old box made after its last copy is unknown
here until its records are back, so the same money can go back twice; a bill already closed at the switch does not ask
**Already refunded?** first.
If the receiving box lacks a refund made before settlement and the payment is refunded twice
after an emergency switch, the alert may show too little or never appear.

The alert can also be wrong about a tip after an emergency switch (A2576), because it compares the
payment's totals: the old box's returned records do not say when staff kept an overpayment as a tip,
or which tip a refund gave back. The first two cases need a second kept tip or a second tip on the
same payment.

- **It says too much was refunded when nothing was.** Both boxes know staff kept 1.00 as a tip. The
  old box then keeps 12.00 more and gives back 12.00 of its 13.00, and the new box gives back the
  1.00. The alert says 1.00 too much. The wrong amount can be as much as the kept tip both boxes knew.
- **It says nothing though a tip went back twice.** The old box kept 12.00 more before both gave back
  the guest's own 1.00; or the payment held a guest's 1.00 and a kept 1.00 and both gave back the kept
  one; or the new box kept another 12.00 from that payment before the old box's records came back.
- **The clocks disagree.** The old box's time for a kept tip is compared with the new box's time for
  the switch. If the clocks differ, or the new box's clock is put back after the switch, a tip kept or
  given back that close to the switch can be counted on the wrong side of it, and the alert says too
  much or nothing. One kept tip is enough for it to say nothing.

If both boxes have a pending refund for the same charge, confirmation can still wait for the local
refund to settle. A signed answer that leaves money unresolved no longer stops later batches from that box.

A return takes a bill in any state the old box left it in while a card refund waited (A2467).
If the main box never held the bill, it is stored as settled, with no dishes. Still open (run,
26 December 2026):

- If the old box reopened the bill after the main box's copy, the refund then finishes, but no
  correction is filed: 12.00 went back on a 37.00 receipt that still says 37.00. It is the same whether
  the main box held the bill open, held it closed or never held it, and for a refund by **Give money
  back** on a bill it never held. An alert says so. It goes once the receipt matches the money kept, as
  when staff correct it, or once the refund fails and no earlier one is left uncorrected. If the old
  box also corrected the receipt after the copy, the alert stays until a person marks it handled. A
  table bill it held open, still unanswered and unchanged, closes as paid on the old box only if the
  old box sends again after the refund finishes. Confirmation ends timed retries. Restarting the old box can send the
  records again (lane L, 27 December 2026).
- If the old box had already heard that a refund on the reopened bill was made, but the bill was not
  closed again, no correction is filed and no alert says so.
- After an emergency switch, when both boxes took €37 and the old box was giving back €12,
  the spare kept its own payment and recorded both amounts in Alerts. In the split refund test
  the alert showed €37 taken, €5 returned and €7 still waiting. All 26 invoices arrived
  in the server test. In these cases the spare still lacks the old payment and refund.
  When staff had only reopened the bill, all 26 invoices arrived while confirmation waited.
  After staff closed the bill, a retry stored the €37 payment and a second charge was refused.
  In Lane L’s repeat test on 27 December the second box died before the first returned its
  records. The third received all 26 invoices but the return stayed unfinished.
- When both boxes put one card payment on a receipt of their own, because it was under way at the
  last copy, the return completes and an alert names the old box's receipt and the refund still under
  way (12.00). The refund is not stored here, so this box never asks the card company about it: staff
  check it there. Both receipts stay filed, 37.00 each, and another alert says two boxes issued them
  for the same sale (server test, 2 January 2027).
- If this box recorded that payment as failed, as when SumUp did not find it, and the old box recorded
  it as paid, the return does not complete. In the review's trial the old box's receipts and the
  waiting refund were stored, and alerts named the stopped return and the refund. The refund stayed
  waiting, because this box asks about it under its own number for the payment (2 January 2027).
- If a manager whose account was made on the old box after the copy settled a stuck card payment there, a
  refund of it was under way, and this box never held the payment, the return's whole batch is refused on
  every try and its receipts are not stored: this box does not know that manager. It was so before
  A2791 too (fiscal package trial, 2 January 2027).
- Both invoices and 101 cash payments arrived in the fiscal package test. Both boxes need to
  understand packed payments for that case. The 256 KiB limit and the 100-row limit on the packed batch still apply.
- A refund waiting on a payment not yet on a receipt, as on a part-paid bill, does not come back.

**Automatic duplicate identification:** agree which returned invoices count as duplicates before
planning it; no matching rule has been agreed. This is the remaining replication entry requested
by the watcher on 14 November at 00:48. Acknowledgement, responsibility and resolution stay
unplanned.

Correction lines, correction reprints and real-box
qualification remain open. A1342’s marker is now stored and returned invoices are listed. Reports show a general notice, without identifying affected invoices or periods; duplicates are not identified.

Normal return preserves original identities and chains and uses the main box’s outbox.
Before its own records, the old box sends other boxes' invoice records the main box lacks: those
after the main box's last matching record, or whole chains it holds none of; a chain the two boxes
disagree on is left to the set-aside.

**Two boxes' corrections of one receipt can still be stored out of order** (left open by A2021).
Each batch is stored in filing order, after what the main box already holds. So an earlier box's
correction goes in second when a later box's correction of the same receipt is already stored: when
the main box made that later correction itself or already held it in the copy it took over on, or
when the old box's own records went in before the earlier boxes' were sent or accepted.
`apps/server/src/return-records.ts` sends the old box's own records either way, including on a pass
before the main box's summary is first heard. A late restatement is stored when the main box records
a takeover from the box that filed it ([A2409](../superpowers/plans/2026-12-25-a2409-accept-old-box.md)).
The tax office list and a reprint name the invoice each correction was filed against, with one gap
(run, 25 December 2026): the first of three boxes corrects a full invoice's customer details after the
second took over, the second corrects the same invoice by differences, and both reach the third. The
second box's correction is then shown as correcting the first box's, on the list and on paper; its
filed record is right.
After the return the main box goes on from its own version of the invoice, or else from that of the
box taken over last (`newestVersionFirst`), not from the version stored last. Two limits of that:

- When the old box gave back 5.00 on a full invoice and the main box changed its customer, any
  further customer change or refund of that invoice there is refused with
  `sale.correction_history_unusable` (run, 26 December 2026). A full invoice on which both boxes gave
  money back refuses both too, and a receipt both boxes corrected refuses a further refund, and would
  still do so if its dishes came back. When only the old box gave money back from a
  receipt or invoice after its last copy, a further refund from that receipt or invoice on the main box is
  refused the same way, while refunding the closed bill's payment works and files nothing; one it gave back before the copy leaves the rest refundable (run, 1 January 2027).
- A box that takes charge back under its own id would still count as taken over: it could restate a
  version another box already restated, and the lists could name the wrong invoice for its own
  corrections. The same ordering could select another box’s receipt for a deposit deducted on both
  boxes (A2443, simulated return to the original id). No route to that was found (run, 26 December 2026, after a controlled and after an
  emergency takeover, once the old box's records were back): the main box's handover to the old box is
  refused `handover.destination_not_spare`, an offer signed by the main box and put to the old box
  itself `handover.not_a_spare`, and an emergency switch on the old box `node.read_only`. Reset and
  joined again, it has a new id (`handover-two-boxes.test.ts`). Whoever builds a route adds the
  "and has not taken over again since" test of `sales_customer_correction_insert` to
  `sales_restatement_names_latest`, `versionNamedBySql`, `newestVersionFirst` and `excessRefunds`.

When the old box issued a full invoice for A/1 and the new box replaced the refused receipt A/1, both documents stood for €37.00 each without an alert (lane L, #7382, 26 December 2026).

Use matching versions on both boxes. In a review run on 27 December 2026, the new box
confirmed a return without dishes. A later return pass using the same databases sent the
missing line. The run did not test a restart or an upgrade on real boxes.

In [A2443](../superpowers/plans/2026-12-26-i-a2443-return-lines.md) server tests, the new box
used the old box’s invoice lines to refund €5 against a €25 full invoice or replacement.
If linked records and dishes exceed 256 KiB, the sender first leaves out dishes for parent
sales whose records are outside the group. That kept all 130 dishes on an invoice forwarded
to a third box that already held the receipt. If the group still exceeds the limit, the
sender leaves out all its dishes. In the 300-dish example the receipt arrived, but the
new box refused the refund because the items were missing.

**A2463. A correction that closed no reopened bill still comes back without its lines:** a refund's,
or **Close without paying**'s. In Lane L’s trial the old box sold and
fully refunded a €25 steak after the copy. With only the sale lines returned, Top sellers and
category sales counted two steaks (€45.46 net), up from one (€22.73 net). Return those correction
lines together with `invoice_corrections`. Recheck correction reprints and further refunds
([A2420 checks, 26 December](../superpowers/plans/2026-12-26-i-a2420-return-invoices.md)).

**A2473.** Recheck Pay when correction lines return. For a €50 bill with €37 recorded here,
the €13 cash payment on the old box appears in Alerts and €13 remains due here. Check that
a corrected full invoice lists its own dishes on paper. When the old box reduced a €30 bill
to €20.50 after the last copy, the spare missed the €9.50 in Overpaid. Check with and without
a copy of the bill.

Check refunds from the deposit itself. In the [#7613](https://github.com/clintongormley/waitron/pull/7613)
server review, the old box refunded €27.50 from a €60 deposit on a €71.50 bill. After the
records returned, staff reopened the bill without changing it. Pay asked for €27.50 again.
Print alone filed another €27.50, bringing the invoiced total back to €71.50 instead of €44.
With #7619 included, both actions failed and the bill stayed open.

**A2530. Recheck edits after a refund.** After a €5 refund on a €37 bill, adding a €3 beer
on the spare can put €8 due on Pay.
Adding that beer to the €50 bill can turn €13 due into €9 overpaid. Print refused both
edits in server tests on 28 December. Also check a deposit bill open at the last copy.
If the old box returned €11 and then €5 more, does Pay still ask for €5 after staff
answer the copied bill question?

The correction that closes a reopened bill comes back with its lines (A2530), for the Overpaid list,
the reports and its paper; no later correction is worked out from them. What stays (server tests,
27 and 28 December 2026, unless marked):

- Where the bill itself is not on this box, the correction keeps no lines: the daily VAT counts it,
  Top sellers and category sales still count the dish taken off. So does one whose lines were left out
  of a large return, or that an older box sent, and Overpaid then shows only part of what is owed.
- The new box counts what the old box returns on the day it comes back, except a refund still under way, which counts
  when this box hears its answer (A2458, in [fiscal.md](fiscal.md#decisions-and-deliberate-limits)); the old box counts
  it on its own days. A part payment
  taken before the copy stays on the earlier day even though the sale counts later.
- Money the second box gives back after a third box's last copy is not known to the third, whose
  Overpaid list still shows it (run on a first version of A2530, 27 December 2026).
- A dish the old box took off after the last copy leaves the Overpaid list between **Reopen bill** and
  **Print** on the new box (run on a first version of A2530, 27 December 2026).

From any other box a late restatement is refused at every retry if the stored one is by differences or restates the
same version, and the earlier boxes' batches after it are not sent. The old box's own restatement of an earlier box's
correction is refused until the main box has accepted the earlier boxes' records. Where the late
one is by differences, whichever kind the stored one is, Find a bill, the dashboard and the printed
document judge a correction by differences by what the receipt stood at in storage order, so the
earlier one can be named the cancellation, or a real cancellation a correction. When an earlier
box's records clash, a later box's correction of one of its sales can be refused in a later batch,
because the corrected sale was sent only with the clashing records; the earlier boxes' batches after
it are not sent. If the last batch then goes in, the alert that the return has stopped goes although
the clashing records are missing. Fixing the order means changing when records are sent, or reading filing position
instead of storage order.

Completed and pending tender refunds travel with their payments. Pending card refunds carry
their original capture and its bill, in any state, without order lines; the new main uses its
existing recovery worker to check the provider outcome without sending another refund. If the new
main still holds that payment as under way, it first takes the old box's answer for it. The old
box's own working-time entries return after its invoice records (A1558 PR 11). The new
main box's **Wipe and remove** orders the old box to reset: once the return is confirmed, or,
accepting the loss, while it is awaited or after Will not return. The
old box asks for that order every 30 seconds while it is restricted (every 5 minutes after a
refusal), and resets at its next start. Remove and Clear leave the outstanding order available
to the pinned old main until it acknowledges the wipe. They do not reopen the return route.
The reset deletes the old box's venue data, including any omitted lines and local backups that this
return does not carry, unless the order accepted the loss or the main box lacks invoice records
or working-time entries the old box holds: then it sets its databases and other venue state aside in `records/` instead, and still removes
its local backups (A1558 PR 10). A box that never reaches the main
box is reset with `waitron.sh reset --force-production`. Correction
is an internal authenticated API; it appends a corrective record on the main box’s own chain.
The correction refuses a returned sale whose invoice lines did not travel (the whole-credit probe reported `sale.correction_lines_mismatch` on main at `febf58a351` after the probe supplied the department by hand, and on the A1308 os8 candidate).
Real-box qualification remains open. Reset-to-clean-setup is qualified. Completed current-contract rejoin remains
with A947 3b-6. The return compares stored row shapes without negotiating software versions.
Complete it before upgrading either box to a different table layout, and never upgrade only the old box: since A2409
its sales carry a `paper` field, which a main box on an earlier version refuses (run, 26 December 2026).

Reports show a general notice, without identifying affected invoices or periods. **Bills from before a switch or restore**, on Handover intervals, marks a bill the old box was paid for and this box also invoiced (A1660 piece 4); acknowledgement, responsibility and resolution remain unplanned. A filing result held only by the old box is not applied to a record already on the new main; a late payment on an older box's sale whose invoice record the new main already holds is not included in this return. After an emergency switch, a bill the new main's copy still holds open may already have been sold by the old box. Staff are asked "Has this table paid?" first, and the box refuses Pay, Pay for items, Print bill, Left unpaid, Close as paid later, Reopen bill, cancelling a placed order, moving dishes onto or off such a bill, and Refund, Keep as tip or Close on a reopened one, until they answer (A1660 piece 2). When this box holds the bill an old box's returned sale was sold on, the hand-back records that bill in `returned_sale_bills`, and a table bill still asking whose returned sale is ordinary, paid (settled, not credited away, and not closed as a deferred payment) and for the bill's total here closes by itself as paid on the old box, unless it has changed since an emergency switch first marked it (a dish added, sent, cancelled or changed, or a discount given or taken off, here), or a payment or refund under way, money held or dishes saved on a till without being sent keep it here (A1660 3b). A bill only a restore marked keeps asking. Every other copied bill keeps asking and is listed as **Not answered yet** on that list ([design](../superpowers/specs/2026-11-30-a1660-bills-after-emergency-switch-design.md)). An A802 correction's row and refund links do not travel (`invoice_corrections` and `invoice_correction_refunds` are not in the return), so cash an unfinished correction gave back arrives as ordinary refunds, and no correction on the new main can cover it.

## A box the chart no longer names main keeps filing its earlier records

Enrollment prerequisite (2026-11-09): new enrollment retains this box’s signed spare endorsement in
its held chart, and later charts retain its own verified endorsements of listed, non-evicted nodes.
Earlier enrollments are not backfilled. Records-return recovery remains separate from the bucket stop.

The third-box admission cases below remain separate work.

Remaining third-box cases from A1342. Owner 2026-11-09 17:04 accepted the two-box bucket-evidence
stop as clearing the before-A947-3b-6 gate; it does not close these third-box cases. The older
receipts below describe those cases, rather than the returned-main T versus T+1 incident.

Since A1425 the Veri\*Factu backend's `refuseNewIssuance` and `appendToChain` refuse a box the held
chart does not name `serving-primary` (`fiscal.chain_handed_over`), so such a box writes no new record
and refuses sales and bill payments before money moves; refunds call `refuseNewRefund`, which does not
read the chart, so they still go through. The filing loop (`packages/fiscal-verifactu/src/drain.ts`)
does not read the chart, so it still sends the records it wrote before.

A venue with no fiscal regime (`NoneBackend`, `packages/fiscal-none/src/backend.ts`) has neither
check, so neither refuses a GB box left `serving-secondary` with another box named main. In #2570's
review on 2026-11-08 such a box committed a cash sale through the core write path; the probe did not
start a real server. The owner's ruling that a box that is not the main one refuses a
sale before money moves does not yet reach this regime.

A box left `serving-secondary` by a third box's promotion also keeps the tills opened from it, because it still answers
that it accepts sales, at the same term as the main box, and on a tie the till's server router takes
the first server in its list, which is the address the till's page came from. So on those tills 'Wait
for the till to move to the main server' does not come true until this entry is done. In #2570's
review on 2026-11-08 the real `/api/node` handler and `ServerRouter`, given those answers and opened
from the old box, stayed on the old box for ten polling rounds, and moved to the main box when the old
box answered `acceptingSales: false`. A real three-box start has not been run for this.

The same class, from the 5.8b review: a chart naming a third box main with M2 `serving-secondary`,
saved after the role, then a kill: the real start answers `acceptingSales: true`, with M2 `activated`
and primary, and the third box is not asked because it has not joined. That chart was hand-signed
with M1's key. `nextStandings` would give `sell-only`, which does fence, but only for a box that was
main in the chart it minted from; a third box promoted from M1's first chart would leave M2
`serving-secondary`, which was not run.

## A placed copy can lose a newer chart

Three points from the reviews of A1018 Slice 5's placing, left open by that slice:
- A newer chart still naming the old box is lost at placing, so M2 then mints below a term another
  box may hold, and such a box would answer `not_newer`. Not run for that exact case.
- The check judges by who is main and ignores the term. With the copy at term 5 naming the old box
  and the old file at term 4 with a third box main, a real start did not place and waited on
  `handover.source_no_longer_main`, where placing was safe.
- Ruling R41's way back loses the chart that cleared the wait: after a start that placed, the chart
  read term 3, not 7. The superseded term 6 sent again was then accepted, which stops activation (the
  safe side). With no re-send M2 would mint term 4, below the 7 others hold.

Nothing real mints a chart naming the old box after a third box's promotion (read); the tests' way
back is signed by M2's own key. `mintNextMembershipDocument`'s `minTerm` exists if a ruling wants it.

<a id="the-module-preparation-file-grows-with-every-write-and-a-handover-cannot-promise-room-in-it"></a>
<a id="bundle-series-and-module-preparation-gaps-at-handover"></a>

## The preparation budget still limits later operations

The shared 1 MiB preparation budget still limits later operations. In A1724, both test spares filled
with prepared revisions had room for two more wait-and-select attempts after promotion. How a
deployed spare reaches the retained-history size tested in A1899 remains unverified.
[A1724 measurements](https://github.com/clintongormley/waitron/pull/4839).

## A1185: a venue not yet connected sees no prices

The Cloud services screen shows the plan
and prices only once connected, because Cloud's "Venue billing display, version 1" answers a
paired installation alone; whether Cloud publishes a price list anyone can read is an open owner
question (2026-10-29). Until then the screen offers only "Create a Cloud
account". Left open by A1185.

## A1188. Someone at the venue can start the venue in the cloud when the box has died (owner, 2026-10-29)

The A1323 master key replaces the emergency code (owner, 2026-11-21): the emergency start in Cloud
needs the master key typed in, and emergency start can be switched on at any time, including after
the box has died, from the owner's Cloud sign-in.
[A1323](box.md#a1323-one-master-key-for-the-venue).

Part of A1018 and Cloud's P6. The tills learn the venue's cloud address and
show the emergency link to an administrator when the box disappears. The locked copy Cloud
restores after the master key is typed in offers only an administrator sign-in; a manager
holding `node.manage`, signing in with password and authenticator code, makes A1018's
declaration that the box is off, and only if the Cloud owner agreed in advance.
[Cloud billing design](https://github.com/waitron-io/waitron-cloud/blob/main/docs/superpowers/specs/2026-10-29-cloud-billing-design.md) §7.
Design approved 2026-10-29: administrators by default, and other roles once A1002 lets a venue
give them the permission; printers and drawers wait for A1175's Android app, while card readers
follow, being reached over the internet (owner, 2026-10-29).
Local selected-backup placement preserves an admitted spare's identity and records its archive
source in the emergency declaration. Since A947 3b-F (#3172) a spare of a venue that files with
Veri*Factu can join, with nothing fiscal written at the join. The locked Waitron entry
uses A1425 part 3's placement of the copy under its own identity; the hosted start still waits for Cloud's launcher, part 4's declaration and activation, and year-sized timing qualification. The emergency-card adapter is built; its facts need
Cloud's display endpoint. The card lists permission/authenticator readiness. The till entrance is
built, including the entrance without a spare. There is no emergency code: while emergency start is
open, the recovery pack's first page carries a QR code for the venue's Cloud address, and the Cloud
card links to Backups' Print the recovery pack. The hosted runtime remains open.
The [part 1 plan](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-14-a1188-part1-emergency-card.md) proposes two
card slices and pins Cloud’s 14 November 13:33 CET agreement to the contract values.
The [part 2 plan](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-15-a1188-part2-till-facts.md) covers saved facts and the till entrance; Claude reviewed it and the watcher cleared slice 2a on 15 November.
Cloud agreed the [part 3 proposal](../superpowers/plans/2026-11-15-a1188-part3-locked-start.md) on 15 November: fresh-node placement, the emergency TLS/lease profile, copy status and a repeated-start bound. The [dated design amendment](../superpowers/specs/2026-10-29-a1188-cloud-emergency-start-design.md#9-what-waitron-needs-cloud-to-agree) pins the agreement. Part 3a now provides the separate locked HTTPS process and read-only sign-in API; part 3b adds the separate English/Spanish sign-in and actor/expiry page. Cloud launcher and production qualification remain open.
The [reconciled build plan](../superpowers/plans/2026-11-15-a1188-part3-locked-entry-build.md) and [purpose-key proposal](../superpowers/plans/2026-11-17-a1188-locked-totp-purpose-keys.md) replace the retired account-key input, with [synthetic examples](../superpowers/plans/2026-11-17-a1188-locked-totp-examples.md). Claude reviewed the amendment and its corrections; the watcher cleared publication and independent placement/lifecycle work on 17 November at 17:16. Cloud agreed the replacement input in #1276 at `42b58657453af6f802c89580925090fe97ac9a28`; watcher 18:30 released the reviewed reader/API scope. The source-derived purpose keys open authenticator text without loading the source vault ring; sessions and pending recovery-code use stay in memory. See the [developer API](../developers/cloud-connection.md#locked-emergency-copy-api). No owner approval of this amendment is claimed.
Lane G agreed the [part 4 confirmation request, replies, expiry and replay](../superpowers/plans/2026-11-17-a1188-part4-declaration-contract.md) on 18 November. The [Waitron plan](../superpowers/plans/2026-11-18-a1188-part4-waitron.md) keeps declaration and activation pending. Live access to the signed-in status read waits for Cloud D115/P6. Before live activation, Cloud must prove that the old box's remote access and backup writes, including outstanding grants, are refused before it replies confirmed.
Part 4's activation must move the copy's role in its `node.db` off `mirror` and keep it off: while
it is `mirror`, an ordinary start refuses with `node.emergency_copy_unactivated` (A1425 part 3).
Part 3's locked start runs on a copy this check refuses, so it must choose its mode before
`bootServer`'s and `runAdmittedEntry`'s call to `refuseUnactivatedEmergencyCopy`.
The watcher resumed the card on 2026-11-15 at 05:46, requiring a post-agreement plan read
before build. Cloud hosting, endpoint and authenticated-route qualification remain open:
[A1188 design](../superpowers/specs/2026-10-29-a1188-cloud-emergency-start-design.md).

Design approved 2026-10-29. The hosted start still waits for Cloud's launcher, part 4's declaration and activation, and year-sized timing qualification. Local selected-backup placement groundwork keeps the spare's own identity; since A947 3b-F (#3172) a spare of a Veri*Factu venue can join as well: [A1188 design](../superpowers/specs/2026-10-29-a1188-cloud-emergency-start-design.md). The emergency-card adapter is built; its facts need Cloud’s display endpoint. [Part 1 plan](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-14-a1188-part1-emergency-card.md). [Part 2 plan](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-15-a1188-part2-till-facts.md) covers saved facts and the till entrance; Cloud agreed the [part 3 proposal](../superpowers/plans/2026-11-15-a1188-part3-locked-start.md) on 15 November and its purpose-key input on 17 November (Cloud #1276). Part 3a provides a separate locked HTTPS process with read-only sign-in and memory-only sessions; its [developer API](../developers/cloud-connection.md#locked-emergency-copy-api) reuses A1425 placement. Part 3b adds the separate English/Spanish sign-in and actor/expiry page. Cloud launcher, declaration/activation (part 4) and production qualification remain open. The watcher cleared this API cut on 17 November; no owner approval of the key amendment is claimed. Lane G agreed the [part 4 confirmation request and replies](../superpowers/plans/2026-11-17-a1188-part4-declaration-contract.md). The [Waitron plan](../superpowers/plans/2026-11-18-a1188-part4-waitron.md) leaves live use of the locked page's status read waiting for Cloud D115/P6 and year-sized qualification. Live activation waits for Cloud to prove that the old box's remote access and backup writes are refused before it replies confirmed. Qualify with a current-baseline year copy before go-live.

## The membership route ignores a different chart at the term this box holds.

The start check
counts a trusted chart at the held term with another body that fences this box, and names
another box as serving primary, as a takeover
(`apps/server/src/boot-peer-check.ts`), but `POST /api/node/membership` answers `{ accepted: false }`
and steps nothing down (`apps/server/src/node-membership-api.ts`). Left open by A1018 Slice 3.


## The start check may still stop for a chart whose signer was evicted while it asked.

If a
chart that fences this box is refused at the save because a chart committed during the check
evicts its signer, the check still answers "superseded" and names that chart's serving primary
as its successor. Read, not run. Left open by A1018
Slice 3.


## Bundle: Remaining setup and failover gaps

- **Recovery actions left open by A2790.** Check access before offering Start for a Cloud emergency
  start. Offer file upload if USB fails during a switch, restart when it frees disk space, a change
  of account for recovery pack access and Reload on the unavailable connection page.
- **Reset a removed spare without a terminal.** Check that the administrator still has access before allowing the reset (left open by A2656, #7919).
- **Setup replay, incomplete adoption and membership trust.** Check which replies a box can
  trust when its list is out of date, especially after a restore or when each box removed the other.
  [Detail](replication-cloud.md#setup-replay-incomplete-adoption-and-membership-trust)
- **Replication, membership & failover residuals.** Check simultaneous setup and joining,
  retirement and rejoining, address changes, certificates and payments.
  [Detail](replication-cloud.md#replication-membership--failover--residuals-afterwards)
- **SQLite slice 2 Task 9a.** Restore fencing, membership trust and term handling.
  [Detail](replication-cloud.md#loose-ends-left-by-sqlite-slice-2-task-9a)
- **What A1558 left open (23 November 2026).** Chrome and Safari accepting the warning for a box's IP address during a join is not yet tried on
  real boxes.

## Bundle: Everything needing a third box or a Cloud peer

8 entries, size L. Their text is unchanged from the index they came from (backlog review, 2026-11-06).

- **A1205: more than one spare box at a venue, after go-live (owner, 2026-10-29).** The owner's
  idea: a till box (A1203) is similar hardware, so it could also be a spare. Needs a design: how a
  second spare receives the stream, which spare takes over, and how alerts and the update order
  (A950) work with two.
  [Detail](replication-cloud.md#a1205-more-than-one-spare-box-at-a-venue-after-go-live-owner-2026-10-29)
- **The membership route ignores a different chart at the term this box holds.** Left open by A1018
  Slice 3.
  [Detail](replication-cloud.md#the-membership-route-ignores-a-different-chart-at-the-term-this-box-holds)
- **The start check may still stop for a chart whose signer was evicted while it asked.** Read, not
  run. Left open by A1018 Slice 3.
  [Detail](replication-cloud.md#the-start-check-may-still-stop-for-a-chart-whose-signer-was-evicted-while-it-asked)
- **A new box has no way out while a third box is main.** At `copy_accepted` or `filing_assumed` it
  waits on `handover.source_no_longer_main`, and the emergency path refuses from those states (read,
  not run); at `filing_assumed` neither the old box nor the new one files. Slice 6 has to show it.
  Left open by A1018 Slice 5 (Ruling R43).
- **A healthy third box makes a new main box wait, with nothing wrong.** The chart it minted carries
  only its own endorsement and `peerKeyOf` does not read `nodes`, so the third box's answer is
  `not_verified` (`apps/server/src/boot-peer-check.ts`, run). A neighbour of A1276, a different
  symptom. Predates A1018 Slice 5 (Ruling R44).
- **A placed copy can lose a newer chart.** Placing replaces the old file's chart, so a newer chart
  still naming the old box is lost and M2 can mint below a term another box holds; placing's check
  ignores the term; R41's way back loses the chart that cleared the wait. Nothing real mints such a
  chart today. [Detail](replication-cloud.md#a-placed-copy-can-lose-a-newer-chart)
- **A1275: a Cloud peer's chart is refused on the checked paths** (promotion, retiring, adding a
  spare). [Detail](replication-cloud.md#a1275-a-cloud-peers-chart-is-refused-on-the-checked-paths)
- **A1276: after two promotions, a box can refuse the main box's chart**, in a venue of three or
  more boxes, when no key it trusts vouched for that main box. Measured at the helper, not end to end.
  [Detail](replication-cloud.md#a1276-after-two-promotions-a-box-can-refuse-the-main-boxs-chart)

## Decisions and deliberate limits

- **Spare join retries (A2817, owner, 2 January 2027).** A new request replaces an unfinished first message from the same address. Keep the limits of six codes in 15 minutes and three waiting boxes. Only the page holding the code can confirm it. On another page, Start again cancels the request and asks the same main box for a new code. See [part 2](../superpowers/specs/2027-01-02-a2817-simpler-spare-box-design.md#2-join-again-and-the-limits).

**Removal before a spare's first copy (A1731).** With the spare's store unreachable, the running main
box accepted Remove without declarations, marked the spare removed and deleted the pending link.
`boot.joining-spare-answers.test.ts` records a cash sale before and after the removal and checks that
no spare row appeared. The spare's emergency-switch preview and payment requests both returned 404
before and after removal. Its status stayed pending, and the main box logged the removal without a
new dashboard alert in the rehearsal. The spare had no chart in either read. The chart sender only
starts on the full boot path (`postChartToSource` in `apps/server/src/boot.ts`, source read).
`spare-join.test.ts` checks that a successful storage probe also leaves a removed link gone, with
no spare row and no copy restart.

On 29 December 2026, the pending status above is historical. A1735 added the message that
the join ended (#4864) and the option to start again (#4870).

**A spare can retry from its placed copy when the signed digest identifies it.** Opening with a
different SQLite version can prevent that match. A damaged retained file can also stop the start
after the placed copy has been opened, even with the same SQLite version. If the old box still holds
the exact `<state>/handover/<operation>/venue.db`, restore it to
`<state>/handover/<operation>/accepted.db` on the spare. If the start fails with
`handover.copy_mismatch` or `handover.accepted_copy_missing` (the code is in the page's saved report), restore
the file and wait: that page has no **Try again**, and the box tries again after five minutes in which nobody opens it. If the spare is running and the handover says the
old box is no longer main, stop the spare before restoring the file, then start it again.

If the report names `handover.preparation_state_unusable`, the accepted database may already be
in place. Repair the preparation file before the box's next start.

<a id="a1279-a-local-secondary-promotes-only-over-a-chart-it-signed-itself"></a>

**In-process promotion of a local secondary was retired (A1279, watcher, 2026-11-24).**
The job runner's `roleChanged()` method has no production caller. Its jobs check eligibility on each
turn and its services recheck periodically. Wire the method when a change needs jobs to wake sooner
on a role change.

**Setup keeps offering to join as a spare (owner, 2026-11-22), settling the question open since
#443.** Setup's first page offers joining, and leads with **Join it as a spare** when another box
answers the venue's name: the owner asked at 20:53, "Can we not detect that another box answers to
waitron.local, say that, and offer to join?", and approved the pictures at 22:08.

**A replaced main box whose set-aside is refused at the start, after the main box received its
acknowledgement, is left restricted, and removed once the main box acts on the acknowledgement;
only a terminal reset recovers it (the watcher,
2026-11-21 12:22).** The reset-order duty tests the set-aside's renames before it saves anything
(`probeEnvironmentMove`, `apps/server/src/reset-order-duty.ts`), so this needs the start's renames
to fail after that test passed. The start then writes the reset marker's phase
`set_aside_refused`, logs `replaced-reset.set_aside_unavailable` and carries on restricted,
wiping nothing (`apps/server/src/replaced-reset.ts`). The main box has removed the box on the
acknowledgement, or, if that removal was refused, its row still offers Remove; once removed, its
later reset queries are refused as no longer a member. Its page says it
was asked to wipe itself but could not set its records aside, that nothing on it was changed, and
that it can be switched off
(`apps/server/src/i18n/restricted-page.ts`). Recovering the machine takes
`waitron.sh reset --force-production`.

**A box in setup mode can be trusted by mistake while it answers the venue's name; accepted, with
a warning (owner, 2026-11-21).** Such a box answers `waitron.local` once its ask hears no other box
(3b-2). A till refuses it by default, because each box makes its own certificate authority
(`apps/server/src/box-secrets.venue-name.test.ts`, "refuses a second box's certificate for
waitron.local"). Three ways round that stay open: a person installs the authority its plain-HTTP
page offers for download (#330); a person clicks past the browser's certificate warning, since
nothing in `apps/server` sets a `Strict-Transport-Security` header (`landing-listener.test.ts`
pins its absence on the plain-HTTP page only, #290); or an operator gives the box a `WAITRON_TLS_*`
pair from an authority the tills already trust (#141). Each matters only while the box answers
`waitron.local` (`watchVenueName` in `apps/server/src/mdns.ts`). The owner answered "y" to the watcher's "D plus B": accept the three ways as a deliberate
limit (D), and warn on the new box's certificate page (B). On 23 December 2026 the watcher narrowed
the warning to real sales (A2325). On a box with no node identity, the warning tells you not to
install the certificate if the venue already uses Waitron for real sales. It appears once in the page’s
language over HTTP and HTTPS before the first step of the certificate guide and beside the download on the
connection page. In setup, the guide shows the spare instructions instead when another box
answers `waitron.local` and this box has a numbered address. In recovery the box does not ask,
so the guide keeps the warning when it offers the certificate
(`apps/server/src/trust-page.ts`, `apps/server/src/connection-bootstrap-page.ts`).

**A pre-production main box that is trading gives `waitron.local` way to another box; a production one keeps
answering it, with no alert (watcher, 2026-11-28, A1648).** A pre-production main box that is
trading runs the same ask as setup mode (`watchVenueName`, `apps/server/src/mdns.ts`), but stops
answering `waitron.local` only once asks it made while answering have kept hearing another box for
longer than the other box's slowest whole ask (`VENUE_NAME_GIVE_WAY_AFTER_MS`); it answers again
when an ask hears nobody. A box in setup mode beside it hears it and goes quiet within that time,
so the trading box keeps the name, unless it stopped answering between two of its asks. Of two
trading boxes, the one already answering usually keeps it; when both make their deciding asks
within one ask of each other, both go quiet until their next asks and the choice then starts
again, so it can happen more than once; in a simulation about one start in four of two boxes
switched on together did this. The cost: when a second box starts, both answer for up to about two
minutes; the watcher accepted about 80 s (2026-11-28 19:43) before this was measured. Until it
gives way it answers, and a failed ask changes nothing, so a failure never takes it away from its
tills (lane A's choice, looser than setup mode's). While it has given way, its certificate guide and
connection page send a person to its own address instead of `waitron.local`. A box in setup mode
does the same on its connection page, as its certificate guide already did. Production boxes and
spares never ask; a spare answers the name only while its main box is silent. A box in its waiting
start answers the name without asking, in either environment.

**`cloud/replacement.json` and `cloud/recovery.json` stay until a reset (owner, 2026-11-09).** They are not deleted when the replacement flow ends: every start resumes a completed replacement, and a later stop is recorded in it. The owner's answer: "option A — move the files only; both stay until a reset, as today." Since 2026-11-20 (CLOUD-RECONNECT-AFTER-REMOVAL, lane C's choice; kept by the watcher 2026-11-24, not asked): **Connect again** moves a completed `cloud/replacement.json` to a second name in the same folder (`replacement.json.set-aside-<time>`), so the next start does not import the old connection; its contents still stay until a reset.

**Restore and conflict recovery use the venue master key.** The key reader in
`apps/server/src/operation-authentication.ts` decodes the printed code.

### A stop made while `cloud/replacement.json` is unreadable is not recorded in it

If that file is
later repaired and `cloud/connection.json` lost, the next start restores the connection without
the stop and the next check sends `renew`, so a stop Cloud had not yet heard is lost (left open
by C29, #808). Since A1500, **Get a fresh reconnection request** is a second way back: it sets the
unreadable file aside and, once the Cloud owner approves, imports the connection without the stop.
Kept by the watcher 2026-11-24, not asked; the two other ways were to refuse Stop access while the
replacement file is unreadable, or to record the stop somewhere that survives the repair.

### Integrity waits and waiting reasons

Restore and emergency handover use the same provisional, unmeasured thirty-minute
SQLite integrity budget as controlled handover, plus up to five seconds waiting for worker stop.
This bounds the caller's wait, not native execution or file closure; other module checks and the
backup download are outside it. A check that needs longer than the budget will be refused on
another attempt too. A closed HTTP connection aborts its check; retry the request. Discarding an
attempt can leave its deleted file's space held until native work ends; another attempt needs
room for a fresh copy meanwhile.
The background joining check has no interactive deadline and keeps its duty stop signal.
Closed-folder cleanup retries independently every sixty seconds, skipping files whose integrity
worker still runs. `handover-fetch.test.ts` covers a worker exit and failed removal while a live
comparison remains pending, and stopping the timer.

The same suite's “persists a reason after failed writes without repeating waiting and error log
lines” injects a write refusal: `recordWait` calls the logger before trying the row write, and
stores the reason after a retry succeeds. While node.db refuses writes, it cannot retain the new
reason in that row. A log call does not establish that a log sink on a full disk retained it.


**HANDOVER-WORDS, 16 November 2026:** the watcher cleared keeping a refused copy’s module name
in the log only (`handover.chain_broken` and `handover.summary_mismatch`). The screen describes
the failed check without naming the module. This is watcher clearance, not an owner decision.

**A1321 retiring a spare, 2026-11-14:** Servers' Remove takes a spare that finished joining once
an administrator declares it switched off and no other recovery in progress; the declarations are
not stored. A removed spare that is offline is not told (the
[design's return boundary](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/specs/2026-11-08-a1321-retire-spare-design.md)); it is
reused only by resetting it and adding it as a new spare.

**A1018 local scope, 14 November 2026:** The watcher dropped Slice 13's archive/wipe/self-wipe
work on 14 November at 00:48 under the warn-only reset decision. Slice 14's selected-backup
placement moved to A1188 part 0 and landed as
[#3142](https://github.com/clintongormley/waitron/pull/3142), ae5413fe34.
Task 7.4b's extra emergency wait is deliberately unbuilt: the owner chose the next free minute
on 2 November ([Q2](../superpowers/plans/2026-11-02-a1018-handover-build.md#questions-for-the-owner)).
The watcher said not to rebuild Slices 10/11 on 12 November at 10:10; Task 10.6 stays with A1342.
Automatic duplicate identification needs an agreed matching rule, retained with A1342;
acknowledgement, responsibility and resolution remain unplanned.

**A1018 R40, 2026-11-14:** A box goes back to being main only by being reset, rejoining as a spare
and taking the normal controlled handover; a hand-back to a former main that kept its files is
not built (owner, closing #3126, 09:44), so every new main starts with a clean fiscal slate.

**A1018 R39, 2026-11-14:** The dormant-series prerequisite is dropped: the bounded source check
found no production route or duty that changes a filing box's live series outside an allocation.
The fixture-only mismatch does not authorise a build.

**A1724, 2026-12-01.** The `invoice_series` writer guard passed for setup, allocation and restore.
The cash route checks the series before writing a payment (`bill-payments.ts` and `invoice-selection.ts`).
The duplicate lookup and both restore refusals passed. Setup starts with one base per purpose and
hour promotion refuses a second prefix. The “when the plan names a series the node does not have,
and adds no series” case in `venue-apply.test.ts` refused and kept the stored fiscal series.
The generic reuse branch was checked by reading. `establishReservedStandbyIdentity` has callers
only in suites and the `testing/dormant-contract.ts` helper. The bounded check found no supported
writer that introduces a second standard series from valid data. SQLite accepts distinct codes
of the same purpose, so a copy already holding both can still carry them.

### Returned originals and their recorded facts (A1342, 2026-11-10)

The watcher’s 2026-11-09 20:11 note records the owner’s choice of inserts into fiscal records,
sales, devices, chain heads, delivery outcomes, tenders, settlements, voids and substitutions,
using existing source metadata and dead registrations for absent devices (2026-11-28: substitutions
dropped from the return with the F3, [design](../superpowers/specs/2026-11-28-corrections-by-substitution-design.md) D9; 2026-11-30: the return also copies a receipt's `sale_reissues` row, which links it to its
credit and full invoice ([plan](../superpowers/plans/2026-11-28-full-invoice-for-a-receipt.md) Task 4.4b, cleared by
the watcher on 2026-11-28 11:07; not an owner decision). This supersedes the
18:59 records-only boundary; it does not replay drawer, printing, stock or other live effects.
2026-12-26: each returned sale can also bring one `invoice_deliveries` row saying how its paper or
email went (A2409; the watcher, 25 December 23:32; not an owner decision).
2026-12-30: a receipt still printing there comes back as not delivered, not as perhaps delivered, unless a DUPLICADO of
it had printed or an email of it was sent or may have arrived (A2011; the watcher, 30 December 03:42; not an owner decision; [limits](fiscal.md#uncertain-receipt-delivery)).
The watcher’s 2026-11-10 15:40 note records the owner’s “Approve all three (Recommended)” for
bounded batches of at most 100 and exact-clash acceptance. The owner then said “Split it into two
PRs” (watcher 19:30). The watcher cleared ordinary return/correction as PR1 at 19:45, with clashes
stopped and no return filing case or acceptance.

**2026-12-23:** [A2270](../superpowers/plans/2026-12-22-k-a2270-payment-clashes.md) replaces manual acceptance for payment differences.

**2026-11-11:** The owner's 10 November 21:41 choice “1” puts exact-clash acceptance in a separate
signed handover record, checked against signed return evidence. The 19:30 split says “no new
acceptance rule in fiscal-verifactu”; `filing-cases.ts` remains untouched. The watcher cleared the
payment-only [PR2 plan](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-11-a1342-clash-acceptance.md) at 16:59 on
11 November. Node-local signed evidence and decisions drive retry; venue activity history retains
who accepted which clash across backup and handover for the live log’s 30-day retention,
without deciding product behaviour. Earlier backup points retain their own history.

**2026-11-12, A1342-3:** The owner's 13:52 direction is that a spare taking over becomes the new
main, and the old main returns its data to it; switching roles again uses the same handover.
The watcher at 15:58 cleared the [plain-stop rework](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-12-a1342-plain-stop-rework.md):
record clashes stop the return with a specific message on the old box, without record acceptance,
downloads or a new receipt field. Payment-clash acceptance stays separate.

**2026-12-28, A2485:** A second box's cancellation of the same receipt is no longer a record clash:
each box keeps its own, the return completes, and the old box's later sales are filed and reported.
The sale keeps one cancelled mark, the new box's, so the old box's reason, and who cancelled there,
are not kept on the new box. Still open:

- Both boxes correcting the same refused record still stops the return.
- The agency's test service accepted the second cancellation without an error in both orders, and
  its look-up then showed the second cancellation's fingerprint
  ([findings, section 20](../compliance/verifactu-findings.md#20-one-invoice-cancelled-by-two-installations-added-2026-12-28-a2485)).
  Were the agency ever to refuse one, 3001 would open one filing case and one alert that no button
  puts right, and 3000 (duplicate) to the new box's own cancellation would stop the new box selling
  (`sif.allocation_invalid`), as it can without a return.

The owner said at 16:25 on 11 November, recorded by the watcher in Lane J's `questions.md`:
“i don't think we should refuse, just warn. It may be impossible to transfer the data for some
reason, we shouldn't block them from reusing the box”. Reset therefore remains available, with a
warning that it deletes venue data and that an unfinished return is not confirmed.
The reviewed plan is [return originals before reset](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-09-a1342-return-records.md).

**A mirror serves no dashboard (owner, 2026-10-26; scope narrowed by the watcher, 2026-11-08).**
A spare shows its status and refuses restaurant screens and data. Its ambient administrator is
retired; an already-issued viewer token is revoked at trading boot. The authenticated switch
screen belongs to A947. Promotion and signed-peer endpoints retain their own authentication.


**Owner decision 2026-11-04 — a minute name the old box selected but never activated counts as
used** (A1018 Slice 4's Ruling R3, landed in #2442). The handover manifest marks
`module-preparation-state.json` transferred, and Slice 5's Task 5.7 merges the old box's retained
selections into the new box's own preparation file, so a new box never takes such a name. The
alternative the owner declined: such a name does not count, and the row goes back to source-only.
2026-11-14: fl9 carries the same selections in the one `module-records/<module>.json#prepared`
indicator row and places them in each module's prepared section.

**SQLite + Litestream replaces PostgreSQL** (owner decision 2026-09-16). The architecture is
[SQLite + Litestream topologies](../superpowers/specs/2026-09-16-sqlite-litestream-topology-design.md).
The prototype's S2 result, a handed-over batch re-filing a sale the receiver already filed,
costs one wasted AEAT call (error 3000, already read as filed). It produced the fence-before-ship
rule in topology design §5.2; the
[results note](../research/2026-09-16-sqlite-failover-prototype.md) holds the completed gate's receipts.

**Owner decision 2026-09-24 — a cut-off primary keeps streaming, into its own copy.** Raised by #590
(slice 2 Task 6), whose `StreamHost` streams on any node whose role is primary, while the Cloud
snapshot worker also requires the node not be fenced (`cloudPrimary`, `apps/server/src/boot.ts`).
Invoices a primary has recorded and chained but not yet sent to AEAT exist only in its database, and
Litestream copies the whole file page by page — it cannot pick out the fiscal tables — so the way to
carry them across is to keep streaming everything and extract the fiscal records afterwards, from a
restore of that node's copy, on the promoted side. So when slice 3 builds fencing and promotion: a
fenced primary does NOT stop streaming; it streams into its OWN generation and never writes over the
live one, and the tail shipper files what that copy holds that the promoted side lacks. Watch for the
rule #590's review described — a node refuses itself once the bucket's pointer names another
generation — which, if it stops a fenced node's stream the moment the promoted node claims the
pointer, would cut off exactly the tail this decision is meant to keep. Invoices already sent to AEAT
stay recoverable from AEAT either way.

**Owner decision 2026-09-26 (A45's first point) — a standby checks a promotion against the
primary's key, built in slice 3.** A restored membership document's signature is checked only at
the start that finishes a restore (#678); A53 added a check that it can be read and is shaped as a
document on every restored start not finishing an adoption. Promotion, `retireSelf` and the standby chart append
(`apps/server/src/promote.ts`, `apps/server/src/retire.ts`, `apps/server/src/mirror-bundle-api.ts`)
sign over the held document without checking it, because a mirror's stored keys name only itself,
so a document its primary genuinely signed fails the check there (measured, see Task 9a's #678
entry). The owner chose to leave those paths unchecked now and, as part of the failover work: a
standby stores the primary's key when it joins, and promotion, `retireSelf` and the standby chart
append check the held document against it. Not built; until then those paths stay unchecked.
_2026-11-01: built in A947 slice 3a._ Joining pins the main box's key in `node.db`
(`pinPrimaryKeyTx`, `apps/server/src/adopt.ts`), and the three paths check the held document
against this box's own key and that pinned key (`assertHeldDocumentTrusted`,
`apps/server/src/membership-trust.ts`). Its limits are A1275 and A1276.

- **A stray "relinquished" fact outside a promotion is left as it is** (owner, 2026-11-03,
  answer (a) to Slice 5a's choice: both ways the code then handled it stayed). One of them, in the
  emergency context builder, dropped the fact and stored an ordinary version 1 approval; A2771
  deleted that builder. The other remains: for a binding that carries `oldMachineRelinquished`,
  the cloud restore check (`packages/fiscal-verifactu/src/cloud-preparation.ts`) keeps it and
  refuses the request `event_mismatch`. It writes no version 2 row, and no product code sends such
  a binding.
- **Translate all keeps the suggestion routes’ existing primary checks** (owner, 2026-10-15,
  lane B question 3, answer (a)). Do not add a separate primary check to discarding a suggestion;
  follow the sibling translation-save route and the shared read-only guard for writes.
- **A missing or revoked Cloud connection uses `cloud.not_configured`** (owner, 2026-10-15,
  lane B question 4, answer (b)). Say “This server is not connected to Waitron Cloud” in English
  and “Este servidor no está conectado a Waitron Cloud” in Spanish.
- **A Demo venue does not offer a bucket copy** (watcher, 2026-11-17 19:30, lane B questions, point 2,
  answer (a); kept by the watcher 2026-11-24, not asked). Its copy could not be restored, since restoring needs a server key a
  Demo venue never has and no restore path names a Demo invoice series. The Backups page leaves out
  **Live backup** when the venue's setup choice is Demo; an unknown choice still shows it.
  _2026-11-25, A1323 PR 3b: there is no server key; restore needs the master key, which a Demo
  venue now has._
- **A placed Cloud emergency copy seals its new signing key with a fresh key ring of its own; the
  venue's ring, and with it the AEAT certificate and card credentials, reaches the copy only at
  A1188 part 4's activation** (watcher, 2026-11-17 02:31, A1425-3 decision 5, answer (a); not the
  owner's). The plan's words: "The venue's ring, and with it the AEAT certificate and card
  credentials, reaches the copy only at part 4".
- **Approving or refusing a Cloud owner recovery is allowed only from the venue's own network; a
  request through the Cloud remote-staff tunnel is refused** (watcher, 2026-11-17 14:51; built by
  #3653). The plan's words: "Venue access only: refuse Cloud remote-staff tunnel access, since
  recovery through Cloud itself does not establish local presence".

From the Cloud connection integration (2026-09-24): Cloud owns the two-server WireGuard/HAProxy proof, bot gate, DNS
override, gateway replacement and revocation.

From the shared account controls: Cloud has published private `@waitron-io/ui-core@0.1.0` (see the [release receipt and setup](https://github.com/waitron-io/waitron-cloud/blob/main/docs/shared-ui-release.md))
and owns the release workflow and account screens.

Cloud product and infrastructure work moved to the
[Waitron Cloud backlog](https://github.com/waitron-io/waitron-cloud/blob/main/docs/backlog.md)
on 2026-09-22: provisioning, cloud-only redundancy, trials, remote access, provider integration
and cloud operations. See [documentation ownership](../cloud-ownership.md).

## A951. The box's lasting tunnel and public-certificate client

**Owner decision, 9 November 2026: the original A951 is dropped.** A951-S replaces it.
Use the existing Cloud gateway and one outbound WireGuard container. Staff use
password sign-in on the box; staff-host passkeys enrol separately. Venue devices keep using
`.local`, and local sales never depend on Cloud or the internet. Customer pages stay later.

Remote dashboard access, Settings on/off and retirement of the old TCP relay are implemented in
[PR #2543](https://github.com/clintongormley/waitron/pull/2543). Trial details and limits stay in its
thread.

Translate all returned one editable menu suggestion on the test box. The live Google address
trial still needs its Cloud provider. Provider keys stay on the gateway host and come from the owner.

The owner accepts that a compromised Cloud could obtain a staff certificate and intercept logins,
that the sign-in page and a bug in the remote entrance face the internet, and that this version
has no protected owner service, strict instant shutdown or independent protection against a
compromised box server. The watcher lifted the A760 landing freeze and table hold on 7 November.

The [old plan](../superpowers/plans/2026-10-22-a951-connection.md) and its linked protocol and host
artifacts are historical references for the dropped implementation. They do not add work or
gates to A951-S.


## A1273: the shared key ring has no rotation path to the spare

Left open by A947 slice 3a, for slices 3b and 3c. A spare receives the main box's key ring once,
when it joins (`credentialsRing` in `apps/server/src/mirror-bundle.ts`; `apps/server/src/adopt.ts`
writes it over the spare's `secrets.env`). `waitron-credentials rotate` re-seals the main box's
vault rows and its own signing key under the ring's current version (`rotateCredentials`,
`packages/credentials/src/store.ts`), and nothing sends that ring to a spare that has already
joined. From reading, not run: a spare holding a copy of `venue.db` taken after a rotation could
not open the rows sealed under the new version. Wanted: a way for the ring to reach the spare, or a
rule that a rotation re-joins it.
Since 3b-5b the plan's decision D7 holds instead: `rotate` refuses `credentials.rotation_spare_joined`
while `node.db` holds a pair link, re-sealing nothing (`packages/credentials/src/cli.test.ts`). A
ring changed by hand in `secrets.env` is not stopped, and the bucket-copy risk below is untouched.
A related risk, found by reading only, not run (2026-11-09): a ring rotated after the bucket copy's sealed state bundle was last refreshed could leave a bucket
restore unable to read newer rows (`credentials.key_version_unknown`).
Read, not run: because `waitron-credentials rotate` opens the database beside the running server
(`packages/credentials/src/bin.ts`, `exclusive: false`) and the join bundle carries the ring the
server loaded at start (`apps/server/src/boot.ts`, `apps/server/src/mirror-bundle.ts`), a spare
joining between rotation and restart may receive a ring without the new key version, and its
emergency switch does not compare the two boxes' rings.

## A1275: a Cloud peer's chart is refused on the checked paths

Left open by A947 slice 3a. Promotion (both functions), retiring and the spare-adding route check
the held chart against the keys this box stores itself: its own, and the main box's key pinned when
it joined, plus a spare one of those endorsed (`readStoredTrustSet` and `assertHeldDocumentTrusted`,
`apps/server/src/membership-trust.ts`). A chart a Cloud peer signs is vouched for by none of them,
so once one exists those paths would refuse it `membership.held_untrusted`. Not run with a Cloud peer: none signs charts today. Decide with the Cloud standby
work which keys a box trusts.

## A1276: after two promotions, a box can refuse the main box's chart

Left open by A947 slice 3a. A box trusts only its own key and the ONE main-box key it pinned when it
joined (`pinPrimaryKeyTx` has one production caller, `apps/server/src/adopt.ts`), and a chart carries
only its signer's own endorsement. So in a venue of three or more boxes, after two promotions, a box
can hold a chart from a main box that no key it trusts vouched for. It then refuses to be promoted
or to retire (`membership.held_untrusted`, reason `endorsement_invalid`). Two sequences:

- (a) Main box M; spares S1 and S2 join under M. M fails and S1 is promoted. Spare D joins under S1,
  so D trusts D and S1. S1 fails and S2 is promoted. S2's chart carries M's endorsement of S2, and D
  never trusted M, so D refuses it. The main box changed only once since D joined. Control: the
  same chart with S1 vouching for S2 is trusted.
- (b) The original main box M, which trusts only itself, holds the chart of S2 after S1 and then S2
  are promoted, with S1 vouching for S2. M refuses it. Control: S1's chart with M vouching for S1
  is trusted.

Measured at the helper the trust check calls (`verifyDocumentSigner` in `@waitron/membership`, with
trust sets built by hand), on the slice's branch; not run end to end. That replication delivers
S2's chart to D, or to a returned M, is not proven. Go-live is two boxes, where this cannot arise.
Fix idea: at join, also pin the main box's own trusted keys.

## A1296: code-quality follow-ups from A947 slice 3a's finish review

Raised by the finish-branch simplify review (2026-11-01) and not applied there, because each is a
restructuring wider than a review fix:

- The venue and node handles travel as separate fields under four names (`nodeDb`, `node`,
  `ownerNode`, `nodeDatabase()`), with three near-identical pair types (`VenueDatabase`,
  `VenueAndNodeHandles`, `MigrationFiles`). Pass one pair type.
- Matching lock nests use `withVenueAndNodeTransaction`; the remaining sites do work before or
  between venue transactions. Keep their separate commit/check stages when consolidating them,
  such as credential rotation, spare join and return records.

## A1282: browser trust after a connection repair replaces the certificate authority

After a connection repair issues a new certificate authority, a browser accepting only the old
certificate refuses new HTTPS connections. In the 2026-11-12 disposable-box check, the existing
one-minute refresh requested Servers, alerts and the disk stop; all three failed with
`ERR_CERT_AUTHORITY_INVALID`. Servers kept the old fingerprint and showed a connection error;
a fresh navigation was refused too. The open work is how you trust the box again after a repair,
not a notification to refresh the fingerprint.

Evidence: `~/waitron-campaign-d/receipts/a1282/refresh.log`, `browser-events.json` and screenshots.
The Chromium check accepted only the original served leaf key through a temporary SPKI exemption,
with `ignoreHTTPSErrors: false`; it did not install an authority in the operating system.

## Loose ends left by the Cloud connection integration

- Customer remote setup UI and production deployment remain open.
- Shutdown waits for an in-progress local database copy or encryption step. Next: measure that
  shutdown latency, real venue uplink budgets and spool disk use, and stream archive assembly
  beyond its current in-memory 512 MiB format limit. Cloud documentation:
  `docs/authenticated-captures.md` in waitron-cloud.
- Continuous complete-server recovery, planned final-write handover and production recovery remain
  open. Cloud owns route placement and fencing in its backlog.
- A1818: planned and emergency moves are built for live venues too, and Cloud's `CLOUD_BOX_MOVES` is
  off. The paired Test Cloud rehearsal comes first (D684, D685, A1847), with the spare joined before the
  main box connects to Cloud; then the guide; then the owner's yes to turn it on.
  [Steps and pass rules](../superpowers/plans/2027-01-01-a2771-cloud-moves-by-itself.md#rehearsal-on-test-cloud-only)
  [Planned](../superpowers/plans/2026-12-02-a1818-planned-cloud-handover.md#pr-3b--waitron-sender)
  [Emergency](../superpowers/plans/2026-12-04-a1847-emergency-cloud-sender.md)
  [Late pairing](../superpowers/plans/2026-12-04-a1866-late-cloud-pairing.md)
- A stop made while `cloud/replacement.json` is unreadable is not recorded in it.
  [Decision](../backlog/replication-cloud.md#a-stop-made-while-cloudreplacementjson-is-unreadable-is-not-recorded-in-it)
- The Litestream stream's sealed-state restore and activation still need integration with Cloud
  storage and owner recovery. Connected does not mean those services are configured. Cloud service
  ownership stays in the Cloud backlog; this repository owns its adapter, screen and node-side
  behavior. Public hosting, ingress controls and Cloud audit/retention remain deployment work.

## Loose ends left by the SQLite failover-loop prototype gate

Receipts in
[the results note](../research/2026-09-16-sqlite-failover-prototype.md).

- **Validate every supported object store.**
  [Detail](../backlog/replication-cloud.md#validate-every-supported-object-store)
- The store pointer and a new generation are exercised for a rebuild, not for a promotion. A
  promoted node's generation, and Cloud's recovery orchestration (tracked in the
  [Cloud backlog](https://github.com/waitron-io/waitron-cloud/blob/main/docs/backlog.md)), remain;
  settle the Waitron ↔ Waitron Cloud contract before assigning them.
- 250 sales a day is still an assumption nothing in this repository measures, so the days-per-GiB
  figure rescales but does not hold.
- Three scenarios have no mutation receipts (S1, S6, `smoke`), two branches of the litestream
  wrapper are driven by no scenario, and the runner's own `main()` is undriven — a later task
  should pin them or delete them.

## Loose ends left by SQLite slice 2 Task 9a

- A38 (#669) asks whether callers of `readNodeMembership` can trust the restored row. The restore trust questions below track that check.

- [Restore fencing when the cloud peer does not answer](#a-restored-box-whose-cloud-peer-does-not-answer-during-its-first-start-signs-the-next-term-and-removes-the-marker).
- The pointer's term is taken without checking its signature, as the supervisor already does, so
  whoever can write the bucket can push a restored box's term up (never down).
- [Trust in the restored copy’s own keys](#the-restored-membership-rows-check-assertrestoredmembershipvalid-678-trusts-the-keys-the-restored-copy-holds).
- [Signature checks on a mirror, fenced or adopting start](#a-mirror-fenced-or-adopting-start-does-not-check-the-held-rows-signature).

## If a later slice moves local tables into node.db

A947 slice 3a moved five tables into `node.db` with no change-log triggers: `node.db` has no
`change_log`, and `withTransaction`, which drains it, refuses the node handle
(`packages/db/src/tenancy.ts`). A later slice that moves a table whose changes must be delivered,
or `change_log` itself, decides again how the drain crosses the two files: SQLite refuses a trigger
body that writes another attached database, so either `change_log` is reclassified to the file its
writers live on, or the triggers stop writing it directly and something above them does (P3).

## A1438. Code Waitron and Cloud share, published like ui-core (owner, 2026-11-08)

**A1438. Code Waitron and Cloud share, published like ui-core (owner, 2026-11-08).** The
box builds pairing and machine requests through the database-free workspace package `@waitron/contract`,
which also supplies the access-lease format. The box still reads leases through its own saved-state adapter.
The UI publisher now checks and uploads both packages, including `@waitron-io/contract`.
The v4 signing format is published in `@waitron-io/contract@0.2.37`. The contract also provides
a separate v5 encoder and verifier for sign-in in setup outside
Demo and from an installed Prepare box. The installed test-box
[sign-in integration](../superpowers/plans/2026-11-20-setup-cloud-sign-in.md) passed a joint test
on 20 November using Waitron [#3893](https://github.com/clintongormley/waitron/pull/3893)
and Cloud [#1343](https://github.com/waitron-io/waitron-cloud/pull/1343).
Outside production, a box with a Cloud address and an HTTPS address of its own offers sign-in in
Prepare and development Live, then files the saved venue after restart. Signed in to the test
Cloud, Prepare also lets you leave the venue mail server blank, and Cloud sends the venue's email.
The administrator form comes before Cloud sign-in in Prepare and when starting empty in
development Live. The hosted test release and live Google qualification remain open. The address
picker requires one Spanish business with no tax number or venues. Adding a venue to an
existing Cloud business still needs manual address entry and wider Cloud support.
For the [staff language release](languages.md), the watcher accepted the venue’s fallback
language for Cloud mail on 22 December 2026 at 09:31. Check account and security notices
before release against the [venue language rules](languages.md).

Cloud installs the private package with its workflow token. Remaining: the sign-in
rules (with A1437 and Cloud's D608), then the message list and texts (with Cloud's D610 and the
email relay). Roles, storage, sessions and
screens stay apart. [Plan](../superpowers/plans/2026-11-09-a1438-code-shared-with-cloud.md).

## A1418. A box records how it stopped, and a replaced box stays stopped (owner, 2026-11-07)

**A1418. A box records how it stopped, and a replaced box stays stopped (owner, 2026-11-07).** One
admin action takes a box out of service with a full, checked backup; a shutdown waits for an admin
at the next start, a power cut waits a minute, a restart does not wait.
[A1418 design](../superpowers/specs/2026-11-07-a1418-box-stop-intent-design.md), approved 2026-11-07.
A restored box now takes a term above the pointer and the generations it can read in its backup
bucket. A solo box that verifies the replacement’s newer copy stops selling and filing.
Outside a restore’s first start, a main box without a planned restart or a peer to wait for gives its backup location
and active Live Cloud connection one minute between them. It emails managers if it starts still
waiting. A solo box also stops on a higher membership term signed by its own key and returned by
Cloud after a confirmed restore. Both boxes can sell until proof arrives, possibly indefinitely
offline, disconnected, paired by code or on older versions. A phone payment may have no local sale,
a reader payment may have no printed receipt, and cash taken since the copy, unsent invoices and
unprinted kitchen tickets may be on the old box alone. Restoring the same copy twice can give both
boxes the same term, so the first replacement may keep selling. Removing a spare after taking the
copy can also raise the old box’s term to match the restored one. Confirming a replacement
before its first start succeeds or with a list over 32,768 bytes leaves Cloud without the proof.
Checking the result later does not send the list.

**A2550 (owner, 2026-12-28).** A replaced box stays stopped without a Carry on button. Restore the live backup to return service to it.

**A2684 (30 December 2026).** After an emergency switch to a spare, the old main box can offer **Take over as the main box** again when the spare stops answering. A completed planned handover stays final. If the live backup confirms the replacement, the old box offers **Recover from backup** instead. [Switching back](../../apps/server/src/guide/en/servers.md#handed-over).

The [remaining slices](../superpowers/plans/2026-11-26-h-a1418-box-stop-intent.md) cover more
shutdown choices. Other evidence that a box was replaced still needs a decision.
A1557 (2026-11-20) added [the shared backup operation](../../apps/server/src/backup-supervisor.ts)
for scheduled and manual backups. A standalone main box that does not send backups to Waitron Cloud can save
and check a final copy at every saved backup destination before it records the next-start hold.
With no saved destination and a numbered backup key, an administrator can download the checked
final copy and confirm saving it before the box records the next-start hold.
If that backup check fails, an administrator can retry, cancel or explicitly shut down with
an unchecked copy. If a saved S3 backup upload times out, the administrator can keep waiting
with the same staged backup. A standalone main box that streams to a bucket confirms the bucket
has its final update before recording the next-start hold. The administrator can retry the bucket
check with the same checked backup. The remaining shutdown work covers Cloud backups, shutdown
of a spare. On a paired main box, Box status offers checked shutdown or opens
Servers for a controlled handover. Checked shutdown confirms the upload to the spare's store
before recording the administrator hold. Decide separately whether a spare's answer can ever
clear that hold when it might have missed an off-box restore. Box status names the failed
destination when a saved copy fails to upload or read back. If several uploads fail, it names
the first failing destination in the Backups list.

## A1425. Every restore takes its own identity (owner, 2026-11-07)

**A1425. Every restore takes its own identity (owner, 2026-11-07).** A restored box still
keeps the old box's identity. Part 3, cut to Cloud's emergency copy (Cloud agreed on 15 November),
gives a copy Cloud placed a machine identity of its own, in three pull requests
([plan](https://github.com/clintongormley/waitron/blob/28f9998ef84db3fb671b1e59a7a5916b0d317da4/docs/superpowers/plans/2026-11-17-a1425-3-fresh-identity-restore.md)), all three built: the
read-only checks of the placed file and the placement that gives the copy its own `node.db`,
signing key and `trading.env`, which nothing calls until A1188 part 3's locked start; and an
ordinary start's refusal of a placed copy not yet activated, or started under another id
(`node.emergency_copy_unactivated`), before it changes `venue.db` or `node.db`. The rest of part 3
waits for a later part that covers every restore. Part 2, a staff
route that cancels a sale, is built only if a venue needs one before go-live.
[Design](../superpowers/specs/2026-11-07-restore-takes-new-identity-design.md), approved 2026-11-07.

The [local archive plan](../superpowers/plans/2026-12-15-i-a1425-local-restore-cuts.md)
covers unpaired boxes without streaming. All implementation waits for Cloud to agree
on ordinary recovery and for agreement with A1188 part 4 on how the replacement box
joins the trusted list at the old address.

**Restoring a backup from before a handover.** On the same disk, a handover mark for the
source or a readable local handover naming its successor requires separate confirmation that
the successor is switched off for good. A reset or a fresh disk can leave neither clue.
The backup can still bring back the former main’s ID and signing key. Offer the newest
copy and record both replacements when giving each restore its own identity.
