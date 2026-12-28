# Data protection and legal compliance — detail

The open entries are listed in [the backlog](../backlog.md), under “Data protection and legal
compliance”.

## A664 — archive or delete a venue's old data once it no longer has to be kept

- **Owner,
  2026-10-14; revised proposal adopted for specialist review 2026-10-17;
  relevant adviser agreement, implementation and verification remain open.** Read the
  [revised design](../superpowers/specs/2026-10-16-a664-data-retention-design.md),
  [unchanged primary-source register](../compliance/research/2026-10-16-a664-retention.md),
  [historical inventory with dated current delta](../superpowers/specs/2026-10-16-a664-retention-table-inventory.md)
  and [complete current field audit](../superpowers/specs/2026-10-16-a664-personal-data-audit.md).
  This is static schema review, not runtime inspection or proof of actual data prevalence.

  **Owner-adopted proposal for specialist review:** keep live undeleted business/evidence on
  one shared schedule based on the longest applicable legal floor, preserving necessary dinner
  allergy evidence rather than expiring it at service end. Six years is a discussion baseline (the
  owner noted on 18 November that some records need ten years, which ones to be confirmed:
  question 10 of the [19 November sheet](../compliance/2026-11-19-adviser-meeting.md));
  actual book/venue clocks, longer floors and proportionality require fiscal/commercial, labour
  and privacy agreement. Unnecessary identifying information is assessed separately for earlier
  removal, subject to remaining evidence duties. The schema has booking names/phones, account
  names/emails/telephones, invoice identities, staff links, card metadata/provider references,
  health fields and free-text/payload routes; no absence-of-personal-data assumption is accepted.

  Explicit deletion, supersession or archive opens a separate retirement assessment, potentially
  immediate or within the next daily sweep when no floor, hold, dependency or storage protection
  remains. UI visibility or status is never evidence of removal permission. Necessary archived
  evidence retains its duties; protected rows remain blocked pending separate approved storage
  design. No trigger/hash/allocation/restore change, bypass, folder rotation or artificial chain
  is authorised. Obsolete credentials/sessions and disposable delivery/queue machinery remain
  purpose-bound, never retained for years by the shared live schedule. Minimum necessary staff
  and evidence identity survives with its records.

  The [recorded owner decision](../superpowers/specs/2026-10-16-a664-data-retention-design.md#owner-decision-2026-10-17-adopted-for-specialist-review)
  supersedes the design snapshot’s pending approach question. Its three worked examples remain
  proposals subject to specialist agreement. The [dated Q48 revision](../compliance/asesor-questions.md#q48-a664-retention-and-evidence-process-added-2026-10-16)
  supersedes the initial short live-allergy expiry premise and separates fiscal, labour and privacy
  decisions. You will send Q48; no enquiry was sent by this campaign. **All product code, including
  reporting, waits for relevant G1–G3 design agreement; G4/G5 remain in force.** The existing
  finished print-job month choice remains subject to audit/replay dependencies. The wider privacy
  programme remains open under “The advisor gap”.

## A2330 — a restaurant's Cloud backups stop at two sizes it never chose

- Keep the continuous copy to Waitron Cloud in rehearsal. Before switching it on for
  restaurants, finish the Backups controls and alerts, check the last confirmed time across
  an offline shutdown and restart, and wait for Cloud Billing to apply renewals and lapses.
  In the Cloud portal, show the existing warning when a signed copy is dated over a minute
  ahead. With a weekly backup available and the continuous copy two minutes ahead, check
  that the warning appears and clears when the time is acceptable.
  The local replacement rehearsal used imitation storage. Amazon’s enforcement of temporary
  read-only access remains untested.

- Cloud still refuses a backup above 512 MiB compressed, about six months of trading
  (`MAX_OBJECT_BYTES` in Cloud’s `packages/backups/src/object-transfer.ts`). Even a smaller copy
  can fail verification because Cloud gives the checker 256 MiB of working space by default
  (`packages/backups/src/bound-container-verifier.ts`).
  The box and checker now allow 5 GiB encrypted and 20 GiB before compression
  (`apps/server/src/cloud-backup-limits.ts`). Qualify the larger files in Cloud and give
  operators advance warning based on backup size and verification time. See the
  [backup growth plan](../superpowers/plans/2026-12-26-a2330-backup-growth.md).
  Revisit upload timing only if a real restaurant hits the upload time limit.

  The months are an estimate for about 250 bills a day. They assume the backup grows evenly from
  nothing to the size of the synthetic representative year in
  [the measurements](setup.md#qualify-year-sized-cloud-backups-and-revisit-incremental-copies-with-venue-measurements):
  3,305,828,352 bytes compacted and 1,001,932,236 after gzip. No real venue has been measured.
  Cloud emails Waitron when a backup passes 256 MB, where an operator account is set
  (waitron-cloud #1729). A664 above covers data retention.

## libvips is LGPL-3.0-or-later

- **libvips is LGPL-3.0-or-later** and ships in the box image with its notices and a written
  source offer in `/app/third-party/` (`deploy/third-party/`). The legal advisor is asked to
  confirm it (`docs/compliance/action-plan.md`, 2026-09-23). Left open by photos shrunk
  on upload (#543).

## cairo, built into that libvips, is listed under the Mozilla Public License, and `/app/third-party/` carries neither its licence text nor a source offer for it

- sharp's libvips package lists cairo under the MPL (1.1 since 1.3.4, 2.0 in 1.3.3); that list is
  the package's `README.md`, copied into the image as `/app/third-party/libvips/NOTICES.md`
  (`deploy/Dockerfile`). cairo's own `COPYING` offers LGPL 2.1 or MPL 1.1. `deploy/third-party/` covers
  only the LGPL-3.0 libraries: it holds neither the MPL 1.1 nor the LGPL 2.1 text (the Debian base
  image's `/usr/share/common-licenses/` has both, unreferenced), and its source offer does not name
  cairo.
  The legal advisor is asked (`docs/compliance/action-plan.md`, 2026-10-16). **Next action:** add
  the licence text and source notice the answer calls for.

## A980 — data protection, Waitron's side

[Design, revision 2](../superpowers/specs/2026-10-22-a980-data-protection-design.md) (2026-10-24)
and its [build plan](../superpowers/plans/2026-10-24-a980-data-protection-build.md). The owner
answered all ten questions on 2026-10-22 (design §8). The open slices, by the design's numbers (S5, S7 and S8 were dropped
by the answers):

- **Bill names, like party names (design §2.2 row c5).** Since A803 slice 2 a waiter can name a
  bill: free text up to 40 characters, often a guest's name, kept in `working_orders.bill_name`
  (`packages/db/src/schema/orders.ts`). The register names it (the
  data-protection guide's "Table names and notes"); whatever the download or a deletion does with
  `parties.name` applies to it too. The slice puts it in no error's details and no log line, and
  the owner ruled it never goes on a kitchen ticket (2026-10-30).
- **Guests who order online are not in the data protection guide.** `data-protection.md` in the staff
  guide names guests who book and guests with allergies, but not the name and email an online order
  keeps in `collection_schedule`. Since A2374 (25 December 2026) Order details and Find
  a customer show both to everybody who may open the order. The guide needs its row, its notice text and its record entry,
  in five languages, before online ordering opens.
- **The rest of "who did what" in the download** (design §2.1 row s12). What is left:
  - **The core columns** the guard in `apps/server/src/personal-data-actions.coverage.test.ts`
    lists as missing from the download include the person who chose how to handle an
    unanswered card payment (`bill_payments.reader_chosen_by`), the person who kept an
    overpayment as a tip (`bill_kept_tips.kept_by`) and the actors in
    `sales`, `invoice_corrections`,
    `invoice_deliveries`, `invoice_pdf_downloads`, `device_invoice_save_operations`,
    `document_delivery_requests` and `document_page_reprints`.
    The maker of the venue's last recovery pack is the
    `madeBy` person id in the `recovery_pack` settings document, where the guard does not look. Its
    save also sets `settings.updated_by`, for the last pack's maker only, and writes a
    `settings.saved` activity row under the maker's id each time a pack is recorded; the staff download reads
    both (`apps/server/src/personal-data-staff-actions.ts`). Nothing clears `madeBy` when a person goes, as nothing clears
    `master_keys.made_by`.
  - **Other modules' actor columns**: fiscal operations and the person named only as
    `authorisedBy` inside signed handover evidence. The download reads the person who activated
    the switch from `handover_activations.person_id`. Adjustments, Payments, Menu, Bookings,
    Venue service and Handover have their own `personal-data.coverage.test.ts` guards. Each module's part is read
    only while that module is on, so its retained rows are left out of the download while it is off.
  - **`takeaway_vat_corrections.recorded_by`**, which the Menu guard lists as not in the download yet (A1659).
  - **The invoice number of an adjusted bill in `adjustments.json`.** The file gives the order
    number only, which is what the Adjustment report shows of each entry. The invoice number of the
    sale later filed from the bill could be found through `sales.working_order_id`, but formatting
    it needs `formatInvoiceNumber` from `@waitron/core`, a new dependency for the adjustments
    package, and one more lookup per row inside the snapshot turn (S2d decision 9).
  - **The table in `adjustments.json`.** An adjustment records the bill, not a table, and a bill's
    table is not one column: a party's bill reaches its tables through its party, a counter order
    names the table it is delivered to in `delivery_table_id`, and the bill's `label` is operator
    text that filing overwrites with the frozen table grouping (S2d decision 9).
- **The guide's record-of-processing paragraph, once the new GDPR article 30(5) takes effect**
  (2026-11-25). Parliament passed it on 24 November; the Council has still to adopt it, and it takes
  effect twenty days after publication in the Official Journal. Until then the guide is right: do not
  change it early. On the day, rewrite the first paragraph of "Your record of processing" in English
  and Spanish (`apps/server/src/guide/en/data-protection.md` and its Spanish twin) for the new limits,
  keeping the template for venues that still want or need one.
  [Text and our reading](../compliance/research/2026-11-06-adviser-privacy.md#record-exemption-2026-11-25);
  the questions for the specialist are P11 of the
  [curated list](../compliance/2026-11-06-adviser-questions.md#for-the-privacy-specialist).
- **A swap in the download carries no shift** (S2b decision 8, watcher 2026-11-24).
  Approval changes who works the published shift. The swap entry still omits the hours.
- **Measure the working-time, actions and adjustments parts, and the copy of a customer's data,
  on a box.** The PDF renders on the thread that serves sales, which is why the box's figure
  matters. Measure the working-time read and PDF on a box.
  The actions part (S2c) reads in write-lock turns of its own while the files are built, after the
  turn that reads the other parts. The two row turns scan their whole tables, because none of the
  person columns they select on has an index, so they grow with the venue's whole history, not
  only the person's (S2c decision 4). Repeat the turns and the file's size on a box.
  Measure the paged reads and file sizes for `staff-actions.json` and `workforce-decisions.json`
  against a venue with a long history.
  The adjustments part (S2d) reads in the first turn. Measure that read and the whole first turn
  on a box.
  The copy of a customer's data (A2374) reads what the ticked visits hold in one read transaction, then
  takes one write-lock turn per invoice or receipt. Repeat the S3 plan's decision 7 measurements on
  a box, against its stop rules, with the ZIP's size and the whole download's time.
- **Reduce the first snapshot turn's cost for a person heavy in two histories.** The
  [S2d plan](https://github.com/clintongormley/waitron/blob/eca67e9dcd4b89ccc3aecb0bdb946eda5f8a4aba/docs/superpowers/plans/2026-10-25-a980-s2d-line-voids.md#decisions-this-plan-makes-that-the-spec-does-not),
  decision 13, sets a 250 ms median stop rule for its Mac fixture with heavy working-time and
  adjustments histories.
  Options: give a module's part write-lock turns of its own, as the actions part has, or narrow the
  working-time read further.
- **What the box keeps with a tax number outside issued sales is not in the copy of a customer's
  data** (S3 decision 19): the customer typed for a full invoice on a bill
  (`working_orders.recipient_tax_id`, `recipient_legal_name`, `recipient_address` and
  `recipient_country_code`), with the email address staged for it (`working_orders.invoice_delivery`),
  kept while the bill's choice is a full invoice, whether or not one was issued from it; and the
  printer bytes of a printed full invoice (`print_jobs.payload`) while they remain available.
  **2026-11-14, A1532:** eligible print payloads are emptied after one week; their rows remain.
  Switching a bill back to a
  simplified invoice clears the staged customer (`setOrderInvoiceChoice`,
  `apps/server/src/working-order-invoice.ts`). A part payer's own customer
  (`bill_payments.recipient_tax_id`, `recipient_legal_name`, `recipient_address`,
  `recipient_country_code`, `recipient_identifier_type` and `recipient_identifier_country_code`) and
  how their invoice is sent, which can hold an email address (`bill_payments.invoice_delivery`), are
  kept for good on their payment row: `bill_payments_guard_update` keeps them unchanged and
  `bill_payments_no_delete` stops the row being deleted, so they stay even on a payment that failed
  or was declined and issued no invoice. The README says the
  box keeps such details and to ask the venue for them. Waits for the owner's answer below.
  Separately, a give-back keeps the address its corrective full invoice was to go to in
  `invoice_corrections.delivery`, never cleared, even when nothing was sent; the
  copy does not read that address. Include it when deciding how this existing download gap is handled.
- **A supplier found by tax number is not in the copy of a customer's data.** A purchase invoice
  from a supplier who is a sole trader carries that person's name and tax number
  (`purchase_invoices.supplier_tax_id`, `packages/db/src/schema/purchase-invoices.ts`; design
  §2.2), and the copy reads only the visits ticked in Find a customer. Its README says that it covers
  only those visits, and does not name supplier invoices. Ask the owner whether a supplier's request gets a download of its own when that work
  starts.
- **S3's defaults are kept as built** (by the watcher 2026-11-24, not asked: the best guess now, and a
  specialist confirms). The README is in the venue's language, not the newest invoice's (decision 10); nothing
  records who downloaded a customer's copy (decision 12); details kept outside issued sales are not in
  it (decision 19, the point above); and every
  invoice on a ticked visit that carries the customer's number is in it, with someone else's name on it
  too, the results showing each row's name before it is ticked (decision 20, changed by A2374). The last is on
  the privacy specialist's list as
  [Q63](../compliance/asesor-questions.md#q63-an-invoice-with-someone-elses-name-on-a-customers-tax-number-added-2026-11-24).
- **S9** — erase a booking guest's details on request. Waits for the privacy specialist (A664 G3).
- **S11** — clear a former employee's email a year after she leaves, keeping her name. Adds a
  migration; waits for the labour and privacy specialists (A664 G2, G3).
- **Receipts and invoices** — a privacy line waits for the specialist's answer to Q59 (design
  §4.1.1). Receipt Email omits the existing full-invoice notice; the processing-guide entries also
  need to cover the receipt customer's stored address and its email-provider recipient when this decision is settled.
- **The partial mask's remaining choices are kept** (by the watcher 2026-11-24, not asked; the S10 plan's decision 14): the
  ending after an email's last dot is kept whole, so a mistyped `jordi@puig.ferrer` logs as
  `j***i@p***g.ferrer`.

## Bundle: Third party licence notices

2 entries, size S. Their text is unchanged from the index they came from (backlog review, 2026-11-06).

- **libvips is LGPL-3.0-or-later** and ships in the box image with its notices and a written
  source offer in `/app/third-party/` (`deploy/third-party/`). The legal advisor is asked to
  confirm it (`docs/compliance/action-plan.md`, 2026-09-23).
  [Detail](data-protection.md#libvips-is-lgpl-30-or-later)
- **cairo, built into that libvips, is listed under the Mozilla Public License, and `/app/third-party/`
  carries neither its licence text nor a source offer for it**.
  **Next action:** add the licence text and source notice the answer calls for.
  [Detail](data-protection.md#cairo-built-into-that-libvips-is-listed-under-the-mozilla-public-license-and-appthird-party-carries-neither-its-licence-text-nor-a-source-offer-for-it)

## Decisions and deliberate limits

- **An administrator's sign-in that keeps the current session** (watcher, 2026-11-22 23:48). The Dashboard hides the actions from people who lack permission. If permission changes while the page is open, signing out lets an administrator sign in and carry on. The watcher retired the one-action sign-in proposal.

- **DB-GROWTH, 2026-11-15:** you chose to prune the activity log after about a month
  ("The activity log may be useful briefly (eg one month max) but we can prune it after that",
  recorded in Lane H's queue and the [plan evidence](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-15-db-growth-evidence.md#authority)).
  The watcher cleared a fixed 30-day cutoff at 23:01. Housekeeping removes older entries;
  UPDATE remains refused. This overrides A1543 for this log only; it does not
  authorise trimming fiscal, payment or other working records.

- **A1543, 2026-11-15:** the owner chose “Keep everything” at 19:32, recorded by the watcher in Lane J’s `questions.md` at 19:55. Do not trim the working records examined in the [proposal](../superpowers/specs/2026-11-15-a1543-working-records-proposal.md); revisit retention with A664 after the advisers. No seven-day cutoff or implementation was accepted. The proposal remains the audit and measurement record.

- **2026-11-09, A1404 Amazon acceptance:** the trial passed key rotation, the production recovery PDF and a fresh-target restore with row and sealed-secret checks; owned-resource cleanup left no bucket or uploads. [Receipt](../receipts/a1404/README.md#amazon-rotation-and-production-pdf-9-november-2026).

- **2026-11-09, A1404 encryption slice:** Litestream and recovery now receive a separate key derived from the backup key. Rotation reloads the stream after resealing. The provider still receives the database and customer key; the box’s local database is unencrypted. Real Amazon recovery-pack qualification after rotation remains in A1404; the A1324 paragraph below records the earlier decision.

- **A1324. The box does not encrypt the bucket copy, until A1404 lands.** The owner accepted this on
  2026-11-06 on advice that Litestream 0.5.17 had no encryption. That was wrong: it accepts a
  customer-supplied key, though nobody has run this. A key would sit on the box beside the bucket
  secret, so it protects nothing against someone who reaches the box. It would help when someone
  reaches the bucket without the box, such as a stolen storage login. The box relies on the provider's
  encryption, which it does not check. A test on real Amazon S3 on 2026-11-06 showed the bucket login
  alone refused and the right key restoring every row ([receipt](../receipts/a1324/README.md)).
  The owner approved building it, as A1404.
- **A980 S2c, decision 3:** no product path records a whole-sale void yet, so the voids list is
  empty on every box until one does. See the
  [S2c plan](https://github.com/clintongormley/waitron/blob/eca67e9dcd4b89ccc3aecb0bdb946eda5f8a4aba/docs/superpowers/plans/2026-10-25-a980-s2c-actions-admin-download.md).

- **A664, 2026-10-17:** you adopted the revised retention proposal for specialist review.
  Six years remains the discussion baseline. Q48 is yours to send; all product/report code
  waits for relevant fiscal/commercial, labour and privacy design agreement. G4/G5 remain
  required; this decision authorises no removal or fiscal invariant change. See the
  [dated decision](../superpowers/specs/2026-10-16-a664-data-retention-design.md#owner-decision-2026-10-17-adopted-for-specialist-review).
- **A980, 2026-10-22:** the owner's ten data-protection answers. A former employee's email is kept
  a year after she leaves, then cleared, keeping her name (O1); sign-in details are deleted at
  deactivation (O2); the full privacy notice lives on the venue's own web page (O3); staff download
  their own data, and anything else needs an admin-only permission (O5); a privacy line on receipts
  waits for research and the specialist (O4); no allergy-note hint (O6), no requests list (O7), no
  backup-storage check (O8); bug reports carry only what O9 (a) allows (in the A9 entry,
  `docs/backlog/alerts.md`); EN/ES guide templates for the record of processing and breach
  checklist (O10). See the design's
  [§8](../superpowers/specs/2026-10-22-a980-data-protection-design.md#8-owner-decisions-answered-2026-10-22).
- **A980 S2d, 2026-10-26:** line voids, comps and discounts are in the download as their own
  `adjustments.json`, from the adjustments module's part, not in `actions.json`; that settles in
  practice the S2c question the owner left open (should they have joined S2c?). An item taken off
  with **Remove** before its preparation started is not in the file: no row records who removed
  the line (an `order_group_events` row names the person only when the removal empties a held
  group, and that column is not in the download yet). See the
  [S2d plan](https://github.com/clintongormley/waitron/blob/eca67e9dcd4b89ccc3aecb0bdb946eda5f8a4aba/docs/superpowers/plans/2026-10-25-a980-s2d-line-voids.md)'s decisions 4 and 14.
- **A980 S2d follow-up, 2026-10-26:** the owner chose to keep each adjustment's reason in
  `adjustments.json` as the venue named it on the Voids and comps page, even though a reason's
  name can name someone (the question's example: a reason "Ana's mistake" appears in the copies of
  the person who used it and the person who approved it). The free-text note stays out (S2d
  decision 8). Relayed by the watcher, `questions.md:4377` in lane B's campaign folder.
- **A980 S3, 2026-10-26:** the copy of a customer's data, like the invoice customer's search and
  download it replaced (A2374), refuses on a mirror (403 `node.read_only`), unlike S2c's admin download of a person (the [S3 plan](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/plans/2026-10-26-a980-s3-invoice-customer-download.md)'s
  decision 14). The owner then decided that a mirror is to serve no dashboard at all, so this
  refusal is the permanent answer, not a wait for A1111, which is withdrawn. Relayed by the
  watcher, `questions.md:4400` in lane B's campaign folder.
- **A980 S1a, 2026-10-26:** the owner kept five of the
  [S1a plan](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/plans/2026-10-26-a980-s1a-notice-settings.md)'s six defaults (its
  "Open decisions for the owner"; decision B was overridden, and S1a2 built it: the A980 S1a2
  entry below).
  Relayed by the watcher, the "OWNER ANSWER — A980 S1a plan defaults A–F" section of lane B's
  questions file.
  - **A. Nothing but the Privacy card reads the setting until S1b.** A manager saves
    `https://barejemplo.es/privacidad` on the Privacy card and the card shows it, but on a box,
    which has no `WAITRON_PRIVACY_NOTICE_URL`, an invitation sent that afternoon carries no privacy
    link until S1b.
  - **C. A supervisor sees the values.** The card is shown under `venue.view`, read-only and with
    no Edit button without `venue.configure`.
  - **D. The card is last among the core cards**: Business, Venue, Business day, Defaults, Privacy,
    then the AEAT certificate on a venue with Veri\*Factu.
  - **E. Last save wins.** Each save sends only the fields it changed, so a second manager's save
    of a new web address leaves the first manager's new email in place, but had both changed the
    email, the later one replaces the earlier with no warning, as on the Defaults card.
  - **F. Stricter than `WAITRON_PRIVACY_NOTICE_URL`.** An address carrying a user name or
    password, a space inside it, or an invisible character is refused; `http://` stays accepted.
- **A980 S1a2, 2026-10-26:** the configuration export carries the privacy notice page and the
  privacy email, built with the four defaults of the
  [S1a2 plan](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/plans/2026-10-26-a980-s1a2-export-privacy-contact.md)'s "Open
  decisions for the owner". The owner kept A on 2026-11-24; B, C and D are
  kept by the watcher 2026-11-24, not asked:
  - **A. Carried with New tax ID too.** A new owner setting up from Bar Ejemplo's export with
    **New tax ID** sees Bar Ejemplo's address and email on the Privacy card until someone changes
    them; the guide says to check them. The owner, 2026-11-24: "the main use for setting up a venue from exported settings
    is starting a live venue from a preparation venue, no? in which case we'd want to keep everything the
    same. Normally selling a venue would also move the domain over, so you wouldn't want to change
    anything. i think we don't do anything special here. the new owner can edit whatever they need".
  - **B. A value the card would refuse stops the whole import**, with a sentence naming the field
    and saying to fix it on the box it came from. Alternative: import the rest and leave the
    refused value unset.
  - **C. Exports made before S1a2 are refused as from an older format** (format 9, the
    pre-production rule). Alternative: keep the old format, and import a file without the key with
    both values unset.
  - **D. Setup does not show the two values**; the Privacy card shows them after setup.
    Alternative: a line on the review screen saying they will be copied.
- **A980 S1b, 2026-10-27:** the staff emails, the sign-in page, Account settings and both
  downloads read the privacy page saved on the Privacy card, built with the two Part 1 defaults of
  the [S1b plan](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/plans/2026-10-27-a980-s1b-privacy-link-readers.md)'s "Open
  decisions for the owner", kept by the watcher 2026-11-24, not asked:
  - **A. Only the Privacy card shows the privacy email until S1b2.** Bar Ejemplo saves
    `privacidad@barejemplo.es`; Ana's invitation, the sign-in page, Account settings and Jordi's
    download show `https://barejemplo.es/privacidad` and not the email. S1b2 shows it to
    invoice customers. Alternative: the README's last line names it, "Contact Bar Ejemplo S.L. at
    privacidad@barejemplo.es to ask."
  - **B. A server that still has the retired `WAITRON_PRIVACY_NOTICE_URL` set ignores it
    silently.** Nothing warns, and the readers show the card's value, or nothing while the card is
    empty. Alternative: a start-up warning naming the retired variable.
- **A980 S1b2, 2026-10-27:** the email that sends a full invoice carries the invoice customers'
  privacy notice, with the venue's legal name and the privacy email and page saved on the Privacy
  card, built with the four Part 2 defaults of the
  [S1b plan](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/plans/2026-10-27-a980-s1b-privacy-link-readers.md)'s "Open decisions
  for the owner", kept as built (the owner landed #2124 on 2026-10-27; none asked by itself):
  - **C. The Tax Agency clause appears only for an invoice with a tax record.** Bar Ejemplo runs
    Veri\*Factu, so its invoice emails say "incluida la remisión a la Agencia Tributaria de un
    registro de la factura con su nombre y su NIF"; a box without Veri\*Factu, whose sales file
    nothing, says only "para emitir esta factura y cumplir sus obligaciones fiscales."
    Alternative: the clause always, as the guide's template has it.
  - **D. Your own mail server sends the privacy notice in Spanish for Galician and Basque invoices.** When you use
    your own mail server, English, Catalan and Valencian invoices carry the notice in the
    invoice language. Decide whether to translate the notice for Galician and Basque too.
  - **E. The notice shows on duplicates too.** Staff resend Jordi's invoice and the copy carries
    the same notice. On 27 October its text started "Factura F1/23 — DUPLICADO".
    [A1587](../superpowers/plans/2026-11-25-a1587-invoice-email-copy.md) puts the duplicate mark on
    the line below the opening sentence. Alternative: the original only.
  - **F. If the notice's facts cannot be read, the invoice email is not sent.** The read of the
    Privacy card's values fails for Jordi's invoice; the attempt is recorded with an unknown
    outcome, as when the invoice itself cannot be read. Nothing retries it by itself. Orders shows
    the attempt as "Uncertain" and "May not have been delivered.", and an alert says "Full invoice
    {invoice} may not have reached its customer. Check before sending it again." Staff allowed to
    export are offered "Send the email again" on the order in Orders while no original has reached
    the customer. So staff are told the invoice may not have reached Jordi even though nothing was
    sent. Alternative: send the invoice without the notice.

  Deliberate limit: no test fails if the server read the privacy values once at start instead of
  for each email. The worker test in `apps/server/src/invoice-delivery.test.ts` pins that each pass
  reads them afresh, with the values stored, changed and cleared between passes; the boot test in
  `apps/server/src/boot.invoice-delivery.test.ts` pins only that the server gives the worker the
  reader, with the values stored before it starts.
- **A980 S10, 2026-10-26:** what the log masks and what it leaves. The owner's answer on it
  (2026-10-26) was to mask partly; the rest is built with the default and kept by the watcher 2026-11-24, not asked (the [S10 plan](../superpowers/plans/2026-10-26-a980-s10-log-personal-data.md)'s decisions 4 to 7, 10 and 12 and its
  owner note 5). Masked in every line the server's logger writes, on `docker logs` as
  well as in `waitron.log` and on the recovery page: a person's name, email or tax number under a
  listed detail name. Masked partly, by the owner's decision of 2026-10-26 (the plan's decision 14, which
  also lists the choices made where the answer left a point open):
  each word, each tax number, and an email's part before the `@` and its domain name keep only
  their first and last character around `***`, so a refused invitation logs
  `{"email":"m***r@e***e.test",…,"event":"person.email_taken"}`. The
  venue's own legal name and tax number are masked too, because for a sole trader they are a
  person's: Jordi Puig Ferrer's refused restore logs
  `{"legalName":"J***i P***g F***r","taxId":"1***Z","venueName":"Bar del Port",…}`, while the setup wizard and the
  restore command still show them. A table's name for today, normally a booking's surname, travels
  as `todayName` and is masked: `{"todayName":"S***r","field":"name",…}`. Left visible: the names of
  things, even when they name someone (a floor-plan table named "García" still logs
  `{"label":"García",…}`, and so do a device named "Marta's phone" and a venue named after its
  owner); email-shaped text inside a message, because the mask goes by key, not by pattern; the
  answer to the request, which keeps every detail; and the frozen-process watchdog's own line,
  which writes no person's details today. The recovery page's tail still shows lines the last
  running server wrote, not only the failed start's, because they explain a stop that server saw.

## A1405. Erasing a person's data blocks it first, inside the database (owner, 2026-11-06)

**A1405. Erasing a person's data blocks it first, inside the database (owner, 2026-11-06).** The AEPD says erasure means blocking, then destroying (Informe 0148/2019; LOPDGDD art. 32). The owner chose real blocking over the sealed file of art. 32.4, which is allowed only where the system cannot block. An erased value leaves every screen, report, search and export, stays usable only for a claim, the authorities or the person's own request, and is destroyed when the period ends, three years where no other period applies. A980's S9 and S11 and A664's removal need this, and a restore must not make blocked values readable again. The shape the owner found reasonable, for the plan to test: one restricted table of blocked values, so that no ordinary read has to remember to skip anything. The original row stays with its field blanked. Each blocked row names its source table, row and field, the value, an erasure group, the date, the reason and the destroy date. The source is a plain table name and id, not a foreign key, and a blocked row outlives a source row that routine clean-up removes. Lookup starts from the record (Show blocked details) or from the person (a restricted search by name, phone or email, then the erasure group). One separate permission, and each look records a reason in the activity record. A restore re-applies erasures made since its backup. It adds a table, so it waits for the A1308 table hold to lift. [Findings](../compliance/research/2026-11-06-adviser-privacy.md)
