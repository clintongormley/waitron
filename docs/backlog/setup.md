# The setup wizard, onboarding and the demo venue — detail

The open entries are listed in [the backlog](../backlog.md), under "The setup wizard, onboarding and the demo venue". This file holds
their full text.

## Setup wizard — the constraints A2's rework left behind (A2)

What constrains the next change to the wizard:

- **Detection must PROMOTE the match, not pre-open it in a full list.** The matched guide is
  lifted out with the rest behind one closed disclosure.
- **The demo tax ID is fixed and must never reach Prepare or Live.** Since W108 it is the country
  pack's demo value (`CountryPack.demo`; Spain's, `B00000000`, in `packages/country-es/src/spain.ts`),
  which passes Spain's own check as a company's: it is safe only because a demo box files nothing.
  Prepare and Live start with an empty tax ID and legal name, and leaving Demo for either clears both
  from the draft (`#onPatch`, `apps/setup/src/setup-app.ts`).
- **Default all four series codes to values with no trailing `-<name>`.** Each series a box opens
  is named `<code>-<installation name>`, and `stripOwnSuffixes`
  (`packages/fiscal-verifactu/src/reserved-series.ts`) removes a trailing `-<name>` that matches a
  recorded installation name, so the defaults are **S** (simplified invoices), **F** (full
  invoices), **SR** (correctives of simplified invoices) and **FR** (correctives of full invoices). Nothing in the dashboard can change or add a series today.
- **A sale's operation description comes from its department.** Save it on the **Details** tab
  of the department's dialog. When the department has none, the installed fiscal contribution's
  default fills it (`apps/server/src/sale-operation-description.ts`).

## The certificate export help has never been followed on a real machine

**Still open after #334:**

Nobody exported a
  certificate through Windows', macOS' or Firefox's own certificate store while reading the new
  guidance, so the instructions are unverified against the thing they describe. Fold this into the
  device walkthrough (item 1 of _What to work on next_) and tick it off per operating system in
  [ui-review.md](../ui-review.md).

### A834 link qualification, 2026-10-20

The macOS link in setup and the dashboard now uses `/en/`, matching Windows and Firefox. A headless Chromium opening of
all three URLs returned HTTP 200 and `html lang="en-GB"`; opening the old macOS `/eu/` URL
returned `html lang="eu-ES"`. This qualifies the site language, not a translated article or a
certificate export. The existing walkthrough above remains open.

| FNMT page opened | Source wording | Observation |
| --- | --- | --- |
| [Windows export](https://www.sede.fnmt.gob.es/en/preguntas-frecuentes/exp-imp-y-elim-de-certificados/-/asset_publisher/EwGOMAWPq4DV/content/1501-como-puedo-exportar-un-certificado-digital-con-google-chrome-en-windows-) | “Para exportar un certificado con Google Chrome” | English site controls; Spanish article text. |
| [macOS export](https://www.sede.fnmt.gob.es/en/preguntas-frecuentes/android-mac/-/asset_publisher/1RphW9IeUoAH/content/1379-como-puedo-exportar-mi-certificado-desde-el-llavero-de-mac-) | “Para exportar su certificado personal” | English site controls; Spanish article text. |
| [Firefox export](https://www.sede.fnmt.gob.es/en/preguntas-frecuentes/exp-imp-y-elim-de-certificados/-/asset_publisher/EwGOMAWPq4DV/content/1399-como-puedo-exportar-mi-certificado-con-mozilla-firefox-) | “Acudir al almacén de certificados” | English site controls; Spanish article text. |

`pnpm --filter @waitron/setup exec vitest run src/screens/cert-screen.test.ts` checks that both
setup languages render three FNMT links under `/en/` and retain the three article identifiers.
It does not fetch FNMT or check its translations.

## The demo data carries Catalan and Galician text (W109-3, #1321, Task 3 of the same plan) — DONE; the text is UNCHECKED by a speaker (owner decision 4, 2026-10-06) — OPEN

Every customer-facing text
in `casa-delgado-es` (`packages/country-es/src/demo/menu.ts`, `reasons.ts`,
`casa-delgado-es.ts`) has a Catalan and a Galician value, written by Claude; nothing
wrote them until Task 4 (W109-4), which now does in the areas that use them. The PR carries the side-by-side table. A speaker of each should
read it; the drafter was least sure of the Galician "Charcutaría", "Lombo embuchado", "Ventrecha de
bonito", "Luras á romana", "Polbo á feira", "Café só", "Tortilla de patacas" and the doneness
choices, and the Catalan "Salsitxó", "Llom embotit", "Filet al whisky", "Error en marcar" and
"Invitació de l'encarregat".

The demo's Drinks section labels in Catalan and Galician are drafts awaiting the
same check, left open by A321 (the demo's included Drinks menu opens onto four sections).

The restaurant's Coca-Cola Zero and bottled beer, which the deli also lists, are drafts too; least
sure: the Galician "Botellín" (staff and kitchen name) and the Valencian "Llanda de Coca-Cola Zero".

Also drafts, from A2364: the Catalan and Valencian "Sobrassada de Mallorca", "Formatge de Cabrales",
"Formatge Idiazábal" and "Pop en oli d'oliva", and the Galician "Sobrasada de Mallorca", "Polbo en
aceite de oliva" and "Salchichón ao peso" (staff name).

## A guided tutorial for Demo and Preparation (A250, owner 2026-10-03)

**OPEN, partly designed, not
to be built yet (owner: "we just mustn't forget it"); needs a spec before queueing.** A walk-through
that teaches a new user what to set up and in what order — devices, printers, device profiles, and
the other settings a venue needs before it trades — shown in Demo and Preparation
(`onboardingIntent` `demo` and `prepare`). The user can leave the tutorial at any point and come back
later to carry on where they stopped.

On first sign-in (A2618, 29 Dec 2026), Overview showed €0.00 and 0/0 tables with no setup list. In Menus, Add products showed “There are no products yet.” with Add products disabled and Cancel available.

Owner decisions from the 2026-10-03 brainstorm:

- **It teaches the real setup, never the pretend devices.** A lesson shows how to set up a real
  printer or card reader, or at least where to find the screen, even in Demo; it does not route the
  user through the pretend printer (A241) or the pretend card reader (A247), so it does not depend
  on them.
- **Two kinds of lesson.** A _tour_ ("here is where you do this") is ticked off by the person. A
  _required_ lesson ("you need to do this before going on") ticks itself when the server sees the
  work done, and the tutorial does not move past it until then. A person can also mark any lesson
  done or skip it by hand.
- **Everything the tutorial stores is per person**: each person's marks, skips and whether the
  tutorial is open. A required lesson still reads the venue's state, so it is ticked for everyone
  once anyone has done the work.

The owner's starting point for the lessons, in order (owner: "a good starting point"). The order
follows what depends on what: a newly approved device takes its printers from its profile's lists
(A238), so printers come before profiles and profiles before devices.

| #   | Lesson                                                            | Kind     | Ticks itself when                                |
| --- | ----------------------------------------------------------------- | -------- | ------------------------------------------------ |
| 1   | Products: what you sell, prices, VAT                              | Required | at least one product exists                      |
| 2   | Extras and options                                                | Tour     | —                                                |
| 3   | Menus: put products on a menu and publish it                      | Required | a menu is published                              |
| 4   | Kitchen: preparation stations and where tickets go                | Tour     | —                                                |
| 5   | Floor plan, for table service                                     | Tour     | —                                                |
| 6   | Printers: receipt and kitchen printers                            | Tour     | a printer exists (ticks, never blocks)           |
| 7   | Device profiles: what each kind of device may do, its printers    | Tour     | —                                                |
| 8   | Devices: open the till on the device, approve it in the dashboard | Required | a device is approved                             |
| 9   | Card payments: connect a card reader                              | Tour     | a reader exists (ticks, never blocks)            |
| 10  | Staff: the team and their PINs                                    | Tour     | a second person exists (ticks, never blocks)     |
| 11  | Receipts: what the receipt says                                   | Tour     | —                                                |
| 12  | A first sale on the till                                          | Required | a sale from a device (sample sales do not count) |
| 13  | Backups: a copy off the box                                       | Tour     | backups are set up (ticks, never blocks)         |
| 14  | Going Live: **Go live** in the Dashboard (Prepare only)           | Tour     | —                                                |

In Demo, lessons 1 and 3 tick themselves at once (the sample restaurant has products and a published
menu) and stay open as tours; lesson 14 is not shown, because Demo reaches Prepare by a wipe, not a
copy. The owner account made at setup already has a till PIN, which is why staff is not required.

Facts found while designing: going Live never happens on the same database — Prepare to Live is a
fresh database plus a copy, made on the same box by `apps/server/src/go-live-copy.ts` or carried to
another in a configuration file (`apps/server/src/configuration-export-api.ts`,
`apps/server/src/configuration-import.ts`) and Demo to Prepare is a wipe — so progress stored in the
venue database ends at Live unless that copy is made to carry it. The sample restaurant
is seeded in Demo only (`seedDemo`, called for `mode === "demo"` in `apps/server/src/setup-operation-routes.ts`);
both modes get the three default device profiles (`DEFAULT_DEVICE_PROFILES`,
`packages/layouts/src/device-profile.ts`).

Still open for the spec: whether a required lesson blocks every lesson after it or only those that
depend on it; whether any of content languages, rosters and working time,
purchasing or Cloud services gets a lesson; whether a printer or staff should be required; how the
tutorial is reopened (the Demo bar, A246, W36, is the obvious place); whether it spans the till as
well as the dashboard; and how each required lesson's check is read without slowing the dashboard.
It comes after the Demo bar (A246, W36) and A238, whose device and profile model it teaches.

## Android/iOS on-device install and trust rows

Run on 25 November 2026 on an Oppo Find X10 (ColorOS 17, Chrome 158.0.8127.42): the till's
"not trusted" page appeared after clicking past `NET::ERR_CERT_AUTHORITY_INVALID`; after the
certificate was installed `https://waitron.local/till` opened without a warning, the device kept its
registration, and the till installed as an app. Still to run: an iPhone or iPad, and another Android
phone.

With a throwaway authority made by the box's own code, the same phone opened the right name and the
right address, refused a wrong name (`NET::ERR_CERT_COMMON_NAME_INVALID`), and opened a name OUTSIDE
the authority's permitted names with no warning, as one Android phone did on 2026-09-08. With the
limit on a second certificate under an installed one, it refused the outside name; the same name
under an unlimited second certificate opened. The preboot recovery leaf (B3 design §7.5) did
not exist at the time, so the Oppo check used a stand-in.

On 26 November 2026, the owner checked the new box trust chain on a Pixel Tablet. The box name and
private address opened. The outside name signed by the box produced `NET::ERR_CERT_INVALID`, and
the same outside name opened under the unrestricted test control. iOS remains untested.
[Device result](https://github.com/clintongormley/waitron/pull/4407)

## A running business changes its tax ID

The owner, 29 December 2026: "it should be possible to change the tax ID of a running business, I would
imagine, no? it may be something we have to deal with at some stage." **Not started until the owner asks.**

*Example:* Ana runs her bar in her own name and forms a company. The bar, its staff and its guests stay the
same; its tax ID changes.

**What we know**

- One database holds one taxpayer, so today the new tax ID needs a new venue on a fresh database
  (`deploy/README.md` → _Moving to a new tax ID_).
- Invoices already issued stay with the old tax ID, in the old database.
- The menus, tables, printers and staff can come over in a configuration export; staff arrive suspended,
  with no PIN or password (`packages/db/src/configuration-transfer.ts`,
  `packages/identity/src/configuration-transfer.ts`, the same page of `deploy/README.md`).
- Bookings do not come over: that module exports nothing (`packages/composition/src/modules.ts`).

**What we do not know**

- Whether bookings, advance payments and gift money already taken may move to the new taxpayer, and
  with which papers. Nobody has asked an adviser.
- Whether the change can happen on the same box without a new venue.
- What a bill still open at the moment of the change becomes.

## Loose ends left by A496 (moving to a new tax ID).

- How long, and in what form, an old taxpayer's database must be kept. Not checked;
  `deploy/README.md` → _Moving to a new tax ID_ says so.
- The new-tax-ID procedure cannot tell the operator when the old box has sent its last sales to
  AEAT. Step 3 of `deploy/README.md` → _Moving to a new tax ID_ keeps the box on so it can; the
  only signal it names is the delay alert (`fiscal.submission_delayed`), raised after four hours,
  or at once when AEAT refuses a whole sending with a code that is not a technical fault of its own.
- A change of country cannot import a configuration. Setup refuses an export whose country
  differs from the new venue's (`provision`, `apps/server/src/boot-setup.ts`); importing across
  countries needs its own design.

## Loose ends left by #334.

- The certificate export help has never been followed on a real machine. Nobody exported a
  certificate through Windows', macOS' or Firefox's own certificate store while reading the new
  guidance, so the instructions are unverified against the thing they describe. The Spanish
  steps name Chrome, macOS and Firefox menus from memory ("Gestionar certificados importados de
  Windows", "Acceso a Llaveros", "Sus certificados"…). The three FNMT links use its English
  site, whose article text was still Spanish when opened on 2026-10-20; check the instructions
  on real Spanish systems (left open by C42, #837).
  [Detail](#the-certificate-export-help-has-never-been-followed-on-a-real-machine)

## Full-disk starts with ZFS, snapshots or compression

Does releasing the 8 MiB spare leave enough writable space to start the server and finish
**Start again** on a full ZFS disk, or with snapshots or compression enabled?
The [A2607 measurements](../developers/testing-guide.md#full-disk-starts-on-ext4-and-btrfs)
cover fresh ext4 and btrfs filesystems without snapshots or compression.

## A1186. The setup tour offers Waitron Cloud's level-2 trial (owner, 2026-10-29).

- **A1186. The setup tour offers Waitron Cloud's level-2 trial (owner, 2026-10-29).** Setup
  invites the owner to sign up for Cloud and try level 2 (remote access, translation, the
  rota solver, backups) free for 30 days, with no payment details. Sign-up and payment
  happen on Cloud's pages. [Cloud billing design](https://github.com/waitron-io/waitron-cloud/blob/4064f3044f4826235e399070e564a94e4dd7bdd0/docs/superpowers/specs/2026-10-29-cloud-billing-design.md) §4–§5.
  [Plan](../superpowers/plans/2026-10-29-a1186-cloud-trial-offer.md) and
  proposed EN/ES mockups (removed from the repository on 2026-11-02) propose a small
  completion invitation without building A250. **Build remains open**; Cloud's qualified
  trial journey is prerequisite G1 in the plan.

## `restoreFromArtifact` has no production caller

- **`restoreFromArtifact` has no production caller.** Since A1131bc slice 4 deleted the repair
  page's old recovery from backup, only tests and the test helper `apps/server/src/testing/staged-hour-restore.ts` call it
  (`apps/server/src/restore.ts`; `git grep -n -w restoreFromArtifact -- apps packages`), to place an
  archive. Decide whether those tests should
  place archives through `runStagedRestore` instead, then delete it. Left open by A1131bc slice 4.

## Qualify year-sized Cloud backups and revisit incremental copies with venue measurements

Pair the box and Cloud release candidates on near-cap publication and on capture, verification,
preview and staging of the representative year. Check an older raw archive on the same pair. The
box refuses ciphertext above 5 GiB or expanded archives above 20 GiB with `cloud.unavailable`.
A timed-out upload keeps its pending ciphertext for retries during the capture's first day.
In the paired run, check grant renewal, publication within the trial deadline and the deployed
verifier's time, peak memory and scratch on the representative capture.
In the storage primary-stop rehearsal, check that the first fresh reservation uses a signed
upload address, then publish and independently verify the backup within five minutes.
Record table sizes and comparison time for `payments`, `verifactu_records`, `working_orders`
and `working_order_lines`. Their comparison orders have at least 64 terms and still require a
temporary sort. Include samples with individual tables in the hundreds of MB and at the
representative year's size. The `print_jobs` controls reached the 1 GiB container ceiling with a
373 MB SQLite copy and ran out of memory with a 1.47 GB print table. Use those sizes as trial
points if a capture is dominated by one of the four tables.
Copies over 512 MB wait until the Cloud machine's size is settled (watcher, 28 December 2026): that
day the check of a copy with 1 GiB of photos ran out of time at Cloud's 270-second limit in both
runs on a busy Mac, and took 227 seconds in a third run without the limit. The checker needs 1 GiB of
memory, which does not fit beside Madrid's other programs.
See the [Cloud transfer plan](../superpowers/plans/2026-11-17-cloud-snapshot-stream.md).

The owner asked on 17 November 2026 at 23:16 and 23:19 for time-ordered IDs and real venue
measurements before revisiting content-named pieces, a read-only archive database and continuous
Cloud copies. The remaining input is a real venue measurement.
The [time-ordered ID plan](../superpowers/plans/2026-11-24-time-ordered-row-ids.md) covers the synthetic
comparison. Measure a live venue before using its result to choose a copy format.
Lane M's LEAN-BACKUPS investigation, `lean-backups-and-live-db.md`, found that one day touched
11,126 of 11,926 fixed 1 MiB pieces (M1). Consecutive compacted copies shared 29.6% of their
pages by content (M2). With the shipped print-payload retention, the representative year's
database was 3,305,828,352 bytes compacted and 1,001,932,236 bytes after gzip (M6).

The earlier limits were measured on 16 November 2026. At that point, Cloud revision `45cfc4eb6e35291ab0c5e161ab0871c8f97a0b40` caps encrypted objects at
512 MiB (`packages/backups/src/object-transfer.ts`, `MAX_OBJECT_BYTES`, and the metadata check
in `catalogue.ts`). Its bound verification container allows at most 256 MiB for the whole
scratch folder (`bound-container-verifier.ts`), including extracted database files. The verifier
child separately caps its encrypted input at 256 MiB (`waitron-data-verify-child.mjs`).
Waitron's verification bundle already decoded gzip before extraction
(`apps/server/src/backup-verification-archive.ts`). The Cloud scratch limit was separate. The deployed verifier image was not exercised by this probe.

Run from that Cloud checkout with Node 26.13.0:

```sh
node --input-type=module <<'JS'
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { stageReadable } from './packages/backups/src/object-transfer.ts';
import { createBoundContainerWaitronVerifier } from './packages/backups/src/bound-container-verifier.ts';
const control = await stageReadable(Readable.from([Buffer.from('x')]), 1);
assert.equal(control.receipt.size, 1);
await control.dispose();
await assert.rejects(stageReadable(Readable.from([]), 536870913), { message: 'backup.object_invalid' });
await assert.rejects(createBoundContainerWaitronVerifier({
  image: 'sha256:' + 'a'.repeat(64), owner: 'lane-j-size-probe',
  controller: { scope: 'probe', async reclaim() {}, async create() { throw Error('must not run'); }, async remove() {} },
  scratchMiB: 257,
}), { message: 'backup.verifier_configuration' });
JS
```

The one-byte control succeeded. The declared 536,870,913-byte object was refused with
`backup.object_invalid` before reading its body; `scratchMiB: 257` was refused with
`backup.verifier_configuration` before Docker ran. These check the receiving and configuration
boundaries, not a large archive restore. The watcher parked the Waitron change on 16 November
2026 pending a Cloud decision on both limits, alongside lane K's TEST-CLOUD-AWS. The watcher
also recorded that Cloud backups currently run only in test mode, with no real venue sending
them; this probe did not inspect deployment or venue use.

Measured on 14 November 2026 with bench revision `95e668a747`: 30 days at 250 bills
a day, seed 1, produced 1,061,224 rows and a 1,268,463,901-byte encrypted backup
(1,209.70 MiB). Scaling that artifact by 12 for the bench's 360-day year gives
15,221,566,812 bytes (14,516.42 MiB); the year figure is a linear estimate.
The backup used synthetic identity files and empty media folders. Even the measured month
exceeded the then-current setup upload limit of 256 MiB.
_14 November 2026, A1533: the compressed month below fits the 256 MiB upload budget;
this earlier raw measurement predates compression._

A second build with the same profile and revision measured 1,296,785,408 database bytes.
`dbstat` assigns 782,790,656 bytes (60.36%) to `print_jobs`, or 789,913,600 (60.91%)
with its indexes. Attendance source state and operation facts, each with indexes, use
11.69% and 7.89%. Its encrypted backup is 1,268,463,897 bytes (1,209.70 MiB).
The useful compression measurement is before encryption: encrypted bytes no longer expose
the database's repeated patterns. On the plain `venue.db` (a stand-in for the writer's
compacted `db.dump`, not a compressed backup-format measurement), gzip -6 took 14.48 seconds and
produced 230,623,991 bytes (output/input 0.177843); zstd -3 took 0.57 seconds and produced
152,964,251 bytes (0.117956). Both decompressed to the original SHA-256. Their linear
360-day estimates are 2,639.28 and 1,750.54 MiB respectively, still above the upload limit.
The writer measured above passed raw archive chunks straight to encryption. A1533 now inserts
gzip before encryption; Cloud snapshot creation keeps its separate raw writer.

After A1532's one-week payload cleanup, the same 30-day sample has a 676,794,368-byte
compact dump. On pinned `node:26-slim` digest `5adad64f9a1fca2d51972caa65983634c8a774eb300d72b20f7f2a0f60368072`
(Node 26.13.0, arm64), built-in gzip6 produced 144,176,204 bytes; zstd3 produced
125,429,021 bytes. Both decoded to SHA-256
`723ee9c29c6d54e04a1ca83395317940803736e6a4cdb13e88a5e786fe5fad58`.
A1533 uses stable gzip. Controlled captures with the same synthetic metadata and no module
contributions produced 676,798,984 raw encrypted bytes versus 144,176,735 compressed encrypted
bytes. Capture, including SQLite compaction and local storage, took 13.77 versus 18.27 seconds.
Data-only restore (decrypt, validate and place, without migrations or identity activation) took
4.98 versus 6.83 seconds. Both placed the exact dump hash above, refused a flipped final
ciphertext byte and validated after that byte was restored. These are single runs on the pinned
image, not a year-sized measurement or a full fiscal recovery rehearsal.

A synthetic near-256 MiB artifact probe measured 1,128 MiB peak resident memory on the former
raw buffer path and 1,884 MiB with the rejected 512 MiB decoded gzip buffer. File-backed
validation with its synchronous encrypted-input snapshot measured 743 MiB raw and 743 MiB gzip
with the same input shapes on the same image. The earlier 488/486 MiB file-path probe omitted
that snapshot and does not describe the final validator's memory use.
_15 November 2026: the three browser-used upload routes now stream ciphertext to scratch;
the [streamed-upload plan](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-15-large-backup-streamed-upload.md) supersedes
the former 256 MiB limit and buffered-HTTP measurements above. A year remains unmeasured._


An oversized committed attempt's Finish request now passes the readable-database gate and refuses
later with `setup.not_ready` (HTTP 503); the old size classification refused
`setup.attempt_uncertain` (409). The whole-branch review ran both versions and found no publication
or state change. Trace the Finish page's actual wording and preserve the refusal while giving an
actionable explanation if this size limit is reached. The review did not establish a normal way
for an unpublished setup to reach that size.

The archive's total-original byte cap lacks an isolated behavioural control: removing that check
survived the existing suites in review. Add a case that discriminates this limit from the other
artifact limits when replacing the snapshot buffers.

Local scheduled backups and local file restoration already pass files and stream database chunks;
see [the developer convention](../developers/conventions-data.md#local-backup-and-restore-pass-database-files).
This inventory comes from following source reads, not large-file runtime qualification of these
remaining paths. Next: exercise each operation above its current buffer budget before replacing
that operation's reader. Do not remove exact-content checks to make a large file fit.

Pair the box and Cloud release candidates on a year-sized backup and near-cap publication. In the paired rehearsal, verify a fresh signed upload after the storage primary stops. Measure the deployed verifier's resource use on the representative capture. Revisit continuous Cloud copies, content-named pieces and a read-only archive database after real venue measurements. The [time-ordered ID plan](../superpowers/plans/2026-11-24-time-ordered-row-ids.md) covers the synthetic trading-day comparison.

## Starter courses for Italy

When Italy's country pack is built, seed Antipasti, Primi piatti, Secondi piatti and Dolci.
Ask the owner then which fire immediately and which wait. Left open by A1458.

## Decisions and deliberate limits

### A1161. Start again keeps unexpected fiscal evidence

On 17 December 2026 the owner closed the request to let Start again discard damaged fiscal
evidence. Even with an empty venue database, an unreadable record does not prove that the box
never filed anything.

Veri\*Factu setup has had no document confirmation step since #1752
(`packages/fiscal-verifactu/src/initial-hour-setup.ts:303–309`). The box saves the setup record
as a whole. When #3099 combined the setup records, boxes with an older record required a venue
reset before updating. An unfinished setup could use Start again instead.

### A1573. A box certificate that cannot vouch for other websites on Android

The owner said “yes” to queueing the change on 25 November 2026 after [the Oppo run](#androidios-on-device-install-and-trust-rows). Devices install the public root. The box keeps only the signing key for the intermediate certificate whose name limits cover `waitron.local`, `localhost` and private IPv4 addresses. The B3 preboot certificate is covered by the separate [box image constraint](box.md#box-image-constraints-b3).

A1605 gives newly made roots distinct names. Update both boxes to a build that accepts the new names before using a newly named root across boxes for restore or handover.

- **A stopped join is reset with no sign-in, since A1558 PR 9 (2026-11-22).** This is the join-by-code plan's decision, cleared by the watcher on 2026-11-21; the owner landed #4003 on 2026-11-22, whose question named it. `POST /setup-api/reset-incomplete-adopt` still refuses unless the setup record is a join that stopped partway. The plan's reason: anyone on the network can make such a box start over, but "the next start's checks (`reset-request.ts:79-94`) still refuse to wipe a box that has a `trading.env`, holds a tenant, or holds an operational venue."

- **Damaged setup record, 2026-11-16:** the owner said “ok” at 19:19 to the warned way out for a fully damaged record only, relayed by the watcher at 19:20. Start again and Recover from backup may delete after an independent full database read finds no sales or fiscal records, warning that AEAT history is unknown. Menu and staff rows may be deleted. Readable records keep all refusals; missing, unreadable, oversized or valid-JSON invalid-envelope records, missing/unreadable databases, saved trading settings, node rows, documents and outside evidence remain excluded. The watcher cleared the plan at 20:31 and its narrower delivered scope at 21:23; the owner lands this change. The [A1089 setup-state bundle](self-service-refusals.md#setup-state) keeps the remaining damaged-record case with an installed box row.

- **A1458’s language choice applies to initial setup only** (watcher, 2026-11-09 12:45). A department
  you add later from the dashboard keeps the language derived from the country and receipt settings.
  No venue language setting or export-format change is part of A1458.

- **Demo and Preparation need no proof of who owns the box.** Whoever reaches an unconfigured box's
  setup page first can set up either; the owner accepted this when dropping the setup code
  (2026-10-26, B3 design §12.5). A production box offers neither (§12.1; A1384).

- **"Restore from my bucket" was walked on the test box on 2026-11-17** (main 0e5ac3c178,
  SeaweedFS 4.47 as the bucket; versitygw is refused by Backups because it ignores customer
  encryption keys). A Live pre-production venue with three paid, printed sales, a renamed printer
  and till, and its bucket copy on, was wiped and restored through setup with Review backup, pack
  1's details and the time confirmation: the same three invoices and totals, the printer (name,
  address, the till it serves), the till's name and the bucket copy came back; press to serving
  6.1 s. A copy is downloaded again on every Review, Proceed and Restore (8 times in one restore),
  each 0.8-1.1 s for copies of 0.4-2 MB, and nothing timed out; that is kept as it is (lane B
  ledger `a1420-ledger.md`, "BUCKET-RESTORE-RUN" and "re-run"). Four defects it found are fixed:
  the failed-start recovery page now answers on the box's network address (#3682), a restore
  can no longer be sent before Review backup (#3691), the setup page no longer says the server is
  ready when its start failed, and the restore forms take the copy's own environment from Review
  (#3702).
  On 2026-11-18, the Preparation rerun restored a fresh venue using the recovery pack and the
  named server key shown at setup. Its name and 05:15 business-day cutover survived, and it
  started in Preparation.

- **A restore through setup always needs Review backup's recovery details** (watcher, 2026-11-17
  19:30, lane B questions, option (b); kept by the watcher 2026-11-24, not asked). The file, bucket and Cloud restore pages
  refuse to send without them, and the setup server refuses a restore without them unless the box
  names a `WAITRON_RECOVERY_OPERATION_FILE`. Seen on the test box on 2026-11-17: a bucket restore
  sent without them was placed and the start failed with `sif.allocation_invalid`. A country pack
  offered for venue setup without a fiscal module would need both refusals revisited.

- **Older backups' hour records keep being accepted with `timeFloorMs`** (A1385): the field is
  validated as a whole millisecond and never used. The acceptance may be removed once a check of
  shipped backups, and of each box's retained
  `<state>/module-records/fiscal-verifactu.json` retained `hour-history` section, finds none
  carrying it.
- **Keep the full invoice number. Omit the separate series from screens, guides and prompts**
  (A2179, Lane G queue, owner, 2026-12-20). The owner said “That removal should have covered all
  occurrences” and “no invoice series anywhere. it isn't useful info”. This supersedes the
  controlled handover list and the earlier countdown wording below. Keep the countdown and
  explain the wait in terms of the time.
  The watcher clarified the scope on 2026-12-20 at 22:16 in Lane G’s questions.md. Keep the
  purpose on both custodian printouts and offline rows. Preserve raw evidence, signing inputs,
  diagnostic logs and explicit command-line overrides. A2158 covers the first setup screens.
- **First setup starts the invoice series during Provision** (A2158). **Controlled handover
  starts them after the details tick and Proceed** (owner, 2026-11-07, A1385 and 2026-11-09 and 2026-11-10, A1466). The first invoice
  commits a series, so nobody is asked whether to make one. To restore a backup as the main box,
  tick both boxes on "Restore this backup?" and choose **Restore backup**. The countdown starts the restore by itself.
  **Cancel** returns to the ticks (owner, 2026-12-13 13:38, A1612). A
  wait the setup box recorded before a reload carries on with no tick and no press. (Since A2371,
  2026-12-24, that reload, or a server restart, can move a first setup's wait later.) (Since A1420 PR
  3a, 2026-11-15: when the box cannot check its time over the internet, a page whose clocks agree
  shows both times and waits for the person to confirm them. First setup asks in the shared **Check
  the time** window when it has both the box’s and this device’s readings.) (Since EMERGENCY-SWITCH-SIMPLE 5a,
  2026-11-23, the owner's D1 and D2 of 2026-11-22: the emergency switch on a spare has no tick, no
  Proceed and no series list; its clock step starts by itself and starts the venue once a time slot
  is chosen. The controlled handover keeps the tick and Proceed.)
- **A stored series pick found taken is not retried (A1223 deleted, owner 2026-11-09):** the
  pick-time check already skips every name in the invoice series and records
  (`packages/fiscal-verifactu/src/hour-selection.ts`, the `used` loop over the history
  `hour-history-reader.ts` reads). Reading the code found no path a venue can take to the later
  refusal of a stored pick (`minute_in_use` with no time); this was read, not run; a bucket
  restore while the old box still runs, and the callers of `registro-sif.ts`, were not traced
  (A1466 plan, M10). The pages and the setup app keep calling it a fault in Waitron.
- **A reload between the deletion and Reconnect forgets which button was pressed (A1131bc slice 3,
  plan OQ2's default).** The page keeps the choice in memory only, so after a reload it opens its
  first screen, and the person chooses **Join or recover** there to restore.

**DECIDED (owner, 2026-10-29 ~10:38; A1206): Start again keeps no record of the names it
deletes.** The owner: "I think we must remove this concept of storing the used series name on
disk. It introduces too many complications. We use the current minute, with confirmed clock times,
and the latest invoice numbers if we have any." A new installation name is the box's current UTC
minute, taken only after a second clock on another machine agrees within 30 seconds, after setup's
and restore's 90–150 second wait. A1206 leaves the existing "strictly later than every name in the
history the box can still read" check as it was; the owner retired it at ~10:52 the same day ("If
later invoices exist then they are wrong, we should flag them up … but it doesn't stop us from
issuing the correct series based on the current minute, just as long as that minute series doesn't
exist in the database already"); A1207 replaced it (below). The start-again
note, its floor, A1098's Move floor, A1099's damaged-name-record floor and A1131's counting of a
held setup database's names are gone. A leftover note file is ignored; a plain `waitron.sh reset`
deletes it. The trade-off the owner accepts: a name an abandoned attempt used is forgotten once
Start again deletes the attempt, even one AEAT may already have seen. The 90-second wait keeps a
later setup or restore from repeating it while each box's clock is within 30 seconds of the true
time (`packages/fiscal-verifactu/src/hour-selection.test.ts`, "a $action that has forgotten an
earlier attempt's name still names a later minute when each clock was within 30 seconds"); if a box
and the machine that confirms its clock are both wrong by the same amount, the check passes, and
that setup can repeat an earlier attempt's name once its clock is more than about 90 seconds behind
the earlier attempt's. A promotion has no wait
(`settles` in `packages/fiscal-verifactu/src/hour-selection.ts` is setup and restore only), so it
is safe only if it comes long enough after a Start again, up to 120 seconds with each box 30
seconds off; that a promotion comes that late is reasoning about how long joining as a standby
takes, not measured.
(2026-12-24, A2371: a first setup's wait now counts from when its page was last opened, so it keeps
a setup from repeating a forgotten name only if that page was opened after the earlier attempt took
its name. The restore's is unchanged. `settles` also covers the conflict switch.)

**DECIDED (owner, 2026-10-29 ~10:52; A1207): a new installation name needs only that its minute is
not already in use.** The owner: "If later invoices exist then they are wrong, we should flag them
up to be dealt with (how?) but it doesn't stop us from issuing the correct series based on the
current minute, just as long as that minute series doesn't exist in the database already." Setup,
restore and promotion name the box's current UTC minute after the second clock and (setup and
restore) the 90–150 second wait, and refuse it only when a name in a history the box reads already
holds that minute; a later name, a later record, the newest invoice's time and the backup's creation
time no longer refuse or move it. Built with these defaults (A1207 plan, Q2–Q7; the owner answered Q1 and Q4 and accepted the limits stated below; the others were kept by the watcher 2026-11-24, not asked):
"in use" counts every history the choice read before (the database in hand, the module's own record
of its picks, earlier abandoned attempts of the same setup, the database a restore replaces, the
backup's record of names), exact names only (Q2); a minute in use is skipped as an equal name was
before (Q3). The owner on Q4 (2026-10-30): "If the existing minute is taken then we should just wait
for another minute before checking again. Explain that to the user and show a countdown." So the
box's refusal (reason `minute_in_use`) says how long until the next free minute and when to check
again. On 2026-10-30 the owner chose the setup and restore messages "The auto-generated
invoice series code (which is time-based) already exists in the database." and "Generating a new
code in: 52 seconds". The pages count down and check again by themselves. A promotion waits up to 150
seconds and is otherwise refused with those values. The owner then chose (2026-10-30) the Spanish
«Se generará un código nuevo en 00:52», the figure as two-digit minutes and seconds ("00:52", "02:30")
in both languages, and that a check the page makes by itself and loses on the network keeps the
countdown going and checks again about every 15 seconds. (Those words were replaced on 2026-11-10 at the owner's
request, A1466: "This invoice series code has already been used. Waitron creates a new one by itself when the countdown ends." and "New invoice series in 02:30", in Spanish «Este código de serie de facturas ya se ha usado. Waitron creará otro por sí solo cuando termine la cuenta atrás.» and «Nueva serie de facturas en 02:30».) Since A1420 PR 5 (2026-11-12), after a restore of a backup whose invoices are later than the box's time, the next sale is taken,
dated by the box's clock (Q5; `apps/server/src/hour-recovery-host.test.ts`, "a restore below the
backup's newest invoice names its minute, and the sale after it is taken, dated by the box's
clock", which runs the restore's hooks, not the restart after it); a later name held only in a database a restore
replaces is not in the database the restore places (Q6); a box whose clock went back behind
its own attempt's pick is still refused (Q7). What the owner accepts: later names and invoices no
longer stop anything; a box and the machine confirming its clock, behind by the same amount, name a
minute in the past; and no alert names a later name with no invoices under it or the series names
(A1207 plan, review experiment #7, a promotion only). The owner on Q1 (2026-10-30): "A later series
with no invoices is not a problem. It's only a problem when an invoice is issued. Also, if the box is
running fast and tries to file an invoice 3 days ahead, aeat will return an error code so we will
discover the problem quickly." (the owner's statement; not tested).
(2026-12-24, A2371: a first setup's wait now counts from when its page was last opened; the
restore's is unchanged.)

- **DECIDED (owner, 2026-10-28 ~15:25–15:40; A1131bc design revised 2026-10-29, not yet built):
  Recover from backup first wipes the failed setup, then restores.** (2026-10-29, A1206: the
  never-reuse note is retired, so the wipe adds nothing first.) (2026-10-30, A1131bc slice 2: Start
  again's half is built; Recover from backup's is slices 3–4.) (2026-10-31, A1131bc slice 3: Recover
  from backup's half is built; slice 4 deletes the old recovery code.) (2026-11-04, A1131bc slice 4:
  the old recovery code is deleted.) Someone who only
  opens a backup to look has still chosen to discard the setup. Wiping a failed setup needs no proof
  beyond reaching the repair page ("If you have access to the box you can reinstall it"); restoring
  needs the backup's own secrets. The design applies the same rule to Start again, which runs the same
  wipe; the A1098 "files found" page keeps its password, since moving files aside is not that wipe.
- **DECIDED (owner, 2026-10-26): beside a stopped recovery, Start again is offered even when the
  setup database holds records; the page says what is there and what is lost.** (2026-10-29, A1131bc
  slice 1: the confirmation no longer counts what is there; it says what Start again deletes and
  that no invoice was sent.) (2026-10-30, A1131bc slice 2: offered without a stopped recovery and
  without a password.) (2026-11-04, A1131bc slice 4: the setup page no longer reads, shows or
  discards an old recovery from backup, and the old recovery code is deleted.)
- **Built with it, to respect the owner's fiscal stop (A1131 part 1; awaiting the owner's
  confirmation in the PR):** Start again does not go ahead when the database holds an invoice or another
  row Waitron never deletes (said to be a fault), when the setup saved its trading settings, or
  when it finished. (2026-11-09, A1379: a setup that saved its trading settings is now deleted
  too.)
- **DECIDED (owner, 2026-10-29 ~11:00): "Yes. Start again can delete the failed setup dB."** —
  a setup database the box cannot fully read. Built in A1131bc slice 2: damage is SQLite's code 11
  or 26, or a table a reader expects missing; the box still refuses when the readable part shows a
  record Waitron never deletes, and keeps refusing as unsafe a database it may not open or over
  128 MiB, a damaged read beside a `-journal` file, a present database with a hot journal beside it,
  and a damaged `node.db` (plan, D3, N1, N2).

**DECIDED (owner, 2026-10-26 ~15:45; built as A1130): a renewal from the open backup recovery page
extends the recovery session's 15 minutes.** The page renews every 30 seconds while it is open
(`apps/setup/src/first-setup-backup-session.ts`), so the session that holds the decrypted backup key
can stay alive with no time limit while the open page's renewals keep reaching the box. The owner
accepted that cost so that someone still filling in the recovery form at minute 15 is not told the
recovery stopped. Without renewals or steps, the session still ends after 15 minutes
(`apps/server/src/first-setup-backup-lease.test.ts`). (2026-11-04, A1131bc slice 4: the setup page no
longer reads, shows, renews or discards an old recovery from backup, and
`first-setup-backup-session.ts` is deleted.) (2026-11-04, A1131bc slice 4: that page, its session
and `first-setup-backup-lease.test.ts` are deleted; nothing renews a recovery session any more.)

(2026-11-13, A1308 fl7: the older-layout start refusal is removed; the dated decision below describes the former layout.)

(2026-11-09, A1308 fl1: confirmation records are no longer written. Keep and Move choices
and set-aside files live under `records/choices/` and `records/set-aside/`; a plain reset keeps
`records/` and `tls/`. The older decision below records the previous layout.)

(2026-10-29: superseded by A1206 above — the note is retired; Q1's confirmation records and Q4's
reset rule for them remain.)
**DECIDED (owner, 2026-10-24): neither — Start again deletes the attempt after its empty-database
proof (or, with the database missing, after the person's recorded confirmation) and keeps one small
note of the last series name, which nothing but `waitron.sh reset --all` deletes (A1042).** The
question, left open by A1037, was whether a setup request should stop re-checking every kept
"start again" archive in full, or keep a cache; with no archives kept, there is nothing to re-check.
A box that still holds an archive or a first-setup workspace from an earlier Waitron is refused at
the start (`setup.workspace_unsupported`), and the page asks for Waitron to be reinstalled.

- **The note's file:** `first-setup-start-again.json` in the box's own state folder
  (`packages/provisioning/src/first-setup-start-again-note.ts`). It holds the last series name, the
  earliest moment a later name may be taken, and the module that gave it (2026-10-27, A1099: after
  Start again past a damaged name record it may hold no name, only the time floor). A write only ever replaces
  it with a later moment, and no backup carries it: a restore archive holding it is refused.
- **The floor:** first setup, a restore and a promotion all read the note as a
  time floor (the earliest moment a new name may be taken), so none of them issues a production
  series name before it.
- **Q1:** with the venue database missing, the repair page asks instead of refusing: it says the box
  cannot check whether anything was filed or sold, shows what the attempt's own record says it
  reached, and Start again goes ahead only once the person confirms nothing was; each confirmation
  is kept as a small record in `first-setup-start-again-confirmations/` in the state folder.
  A2028 (2026-12-12) applies this warning to an interrupted publication with matching trading
  settings and a missing database. See [the cases and limits](self-service-refusals.md#a1159-some-setup-databases-the-box-cannot-read-still-refuse-start-again).
- **Q2:** one note per box, whatever the tax number or environment.
- **Q3:** nothing deletes the note in normal operation (a read, a start, Start again, a restore or
  the in-app reset); a reinstall from the USB stick should keep it (a proposed change to B3's
  design) and every node of a venue should hold it (a failover requirement), neither built.
- **Q4:** a plain `waitron.sh reset` keeps the note and the confirmation records; `reset --all`
  removes them.
- **Q5:** A950's upgrade rollback must keep the newer note; an ordinary upgrade never writes it.
- **Q6:** practice setups — Demo, Preparation, Live on a development box, and the readiness test
  run — stay outside the note, as they stay outside every history check.

**DECIDED (owner, 2026-10-25 14:35): an unfinished backup recovery is disposable.** Start again
discards it once it has stopped, keeping its lock files (the `abandoned` tombstone: the recovery's
journal records and its restored copy's lock files stay, and the rest is deleted;
`packages/provisioning/src/first-setup-backup-discard.ts`). With the venue database missing, it does
so after the setup password and the missing-database confirmation; with it present, after the setup
password and the discard confirmation, and only for an empty, never-activated attempt
(`startAgainFirstSetup`, `apps/server/src/first-setup-resolution.ts`). A1042. (2026-10-28, A1131:
a database that holds records goes too, unless it holds a row Waitron never deletes, the setup saved
its trading settings, or it finished.) (2026-11-09, A1379: a setup that saved its trading settings
is now deleted too.) (2026-10-30, A1131bc slice 2: offered without a stopped
recovery and without a password.) (2026-11-04, A1131bc slice 4: the setup page no longer reads,
shows or discards an old recovery from backup.) (2026-11-04, A1131bc slice 4: no box makes such a
recovery any more; one whose state folder still holds its folder shows the reinstall page.)

**DECIDED (owner, 2026-10-17): setup, and the demo, start only for a country that has a country
pack.** A country without one is not offered at all, so no venue is set up against settings no pack
supplies.

A833 checked this on 2026-10-20 with a saved French-country draft and a provisioning request in
Demo, Preparation and Live. The screen marks the native country control invalid and sends no
venue patch; the request returns `400 setup.request_invalid` naming `country` before setup work.
Run `pnpm --filter @waitron/setup exec vitest run src/screens/venue-screen.test.ts` and
`pnpm --filter @waitron/server exec vitest run src/setup-api.test.ts` for these checks.

**The mode screen has no certificate note (2026-11-22, SETUP-FIRST-PAGE-PLAIN part 1),** superseding
the owner's 2026-09-29 decision that it stay as built (C40, #833): the owner approved pictures of the
first page without it (2026-11-22 22:08). The provisioning page keeps its own certificate link.

**The wizard has no spacing values of its own — DECIDED (owner, 2026-09-29): leave it.** It
borrows the pop-up's side spacing (`--wt-modal-inline-margin` and `--wt-modal-inline-padding`, in
`apps/setup/src/setup-app.ts`), so a later change to the pop-up's spacing moves the wizard too.

**A country with no demo data of its own gets the existing demo data in English, and every demo's
practice sales go through the venue's own fiscal module (W109-2, Task 2 of the same plan) —
DONE (#1324, 2026-10-07).** A pack's `demo.dataSet` is optional; a pack whose identity names none seeds
`casa-delgado-es` under its own identity, with English the default content language and English
staff names (`demoDataSetFor`, `demoLanguagesFor`, `apps/server/scripts/demo-seed/data-set.ts`).
`seedSales` takes its backend from the composition's fiscal seat (`fiscalSlot(...).makeBackend`)
instead of building `VerifactuBackend` itself. A United Kingdom venue's practice sales have no
fiscal record. Since A2525 (2026-12-27), `apps/server/scripts/demo-seed/seed-sales.golden.test.ts`
compares Spanish invoices, lines, fiscal records and submissions row for row. It derives the
expected payments from the captured totals and checks each link to the bill. Known limits,
not built: practice sales sit at fixed hours chosen for a Madrid business day, stamped with the
host's offset; they carry Spain's VAT rates, as every till sale does whatever the country
(`packages/shared/src/menu-document/vat-rates.ts`); and the guard holds a pack offered for Prepare or Live to
a demo identity too, because the venue screen has one country list for every mode (the plan's
reading of the owner's answer A — the alternative is hiding only the Demo choice). Correction to
the plan's prediction: a fallback demo in an area that requires languages does NOT list them as
missing when the data set carries text in them — the seed writes the set's own text for every
enabled language. Measured on a real database with the real migrations, not as a committed test:
the finish review (2026-10-07) seeded a Barcelona venue with a set that was not Spain's, and got
English default, `en`, `ca` and `es` enabled, every customer name in all three, and no missing
translations; the per-task review's earlier run found `ca` and `es` text written and no missing
translations. The finish review also removed the Catalan text from the
set: the Catalan texts were listed as missing translations, and the seed still completed.

- What A2's rework left as constraints on the next change to the wizard is under [Setup wizard — the
  constraints A2's rework left
  behind](setup.md#setup-wizard--the-constraints-a2s-rework-left-behind-a2).
