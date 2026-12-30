# Qualify a backup verifier release

A backup-data check and a recovery of a selling server answer different questions. Use the
private verifier to check a copy. Obtain recovery and fiscal activation authority separately.
The [callable interface](../developers/conventions-data.md#backup-data-verification-has-a-separate-authority-boundary)
describes its inputs, private scratch folder, deadline and cleanup requirements.

## Pin the build you will run

Build from the selected source revision. It must include `COPY_KEY_ENTRY`
(`apps/server/src/archive-entries.ts`): a build without it refuses every Cloud copy that holds
`restore-key.json`, as `archive_invalid` when nothing else about the copy is refused first. It must
also include `BACKUP_MARK_ENTRY` (`apps/server/src/archive-entries.ts`), because a build without it
refuses, in the same way, every copy that holds `backup-mark.json`. A build with it refuses a copy
that has no mark or a malformed one. It cannot tell whether the mark matches the copy, so a passed
check does not show that a copy is unchanged; the restore
[checks that](../developers/conventions-data.md#a-restore-refuses-a-backup-changed-after-it-was-made). Read
`currentBackupVerificationTarget()` and `BACKUP_VERIFICATION_MODULES` from that build's
`backup-verification.js`; use the image's `/app/drizzle` migrations. Do not reconstruct the
target from a saved table of digests. Record the source revision, runtime fingerprint, complete
module target and published image digest together. A local build alone is not evidence that an
image was published.

A850's first implementing source was
[`5516dd57e9ae4c52e1a68f35f1e1860ff00e2faa`](https://github.com/clintongormley/waitron/commit/5516dd57e9ae4c52e1a68f35f1e1860ff00e2faa).
That is historical provenance, not an instruction to use that old image for a newer target.
Later changes, including thread-free verification, require their own exact-build qualification.

## Switch Waitron Cloud to the new checker

Waitron Cloud test-opens every copy a box sends, using a checker built from one Waitron release. A box
that has moved to a newer release can send copies the older checker refuses. So a release can need one
more step, which the person who runs Waitron Cloud does once the tag's run is green and before boxes
install it. Switch only to the newest release, never to a later release on an older line.

You need the step after a release that changes any of these:

- the database or the backup format, because the old checker refuses copies from updated boxes;
- a module's data checks, version, dependencies or check version, because copies can still pass
  while updated boxes are offered none, and no email warns you;
- the checker's own code, such as its memory use or what a check accepts. The command then prints
  `No module differs.`, and Cloud keeps the old code until you type `yes`. A checker built before
  A2627 fails every copy that holds records of a venue whose invoice codes carry a prefix (`B2-S`).

If you are not sure, run the command: it lists what differs and changes nothing unless you type
`yes`. Run it from a clean Waitron Cloud checkout, on a machine with Docker and the same processor
type as the Cloud host. Set `WAITRON_CHECKOUT` to a Waitron checkout, `NODE_AUTH_TOKEN` to a token
that can read the private packages and `DATABASE_URL` to the Cloud database. For release `0.1.0`:

```sh
git -C "$WAITRON_CHECKOUT" fetch --tags https://github.com/clintongormley/waitron.git
node packages/backups/src/checker-switch-cli.ts v0.1.0
```

**Before the first real venue, switch the running Cloud once, in this order.** On 30 December 2026 no
running Cloud (the Amazon test Cloud and the LAN worker) had been switched to a checker that knows the
letters a venue's invoice numbers start with. Until it is, Cloud marks every backup of a venue with letters as
failed. No real venue exists yet, so nothing is lost by waiting until then.

1. Reset every box connected to that Cloud onto the new release. This erases their data, and an update alone
   does not start where the starting database was rewritten. The new checker refuses their older copies for
   good.
2. Switch the checker and its worker the same day. A copy the earlier checker called wrong counts as failed, so
   waiting longer lets the clean-up delete it before it is checked again.
3. Take a new copy on each box and see it pass on Cloud's **Backups** page.

Reset boxes only while no real venue is connected. Remove this part in the change that records the switch.

The command changes Cloud's database only. The worker that checks the copies has to change with it,
so read
[Cloud's own steps](https://github.com/waitron-io/waitron-cloud/blob/main/docs/backup-verifier-containment.md#switch-to-the-checker-from-another-waitron-release)
before you type `yes`. They cover the worker, open recoveries, going back, and the release gates that
must pass before you run this on a Cloud with real venues.

Restaurants keep selling throughout. After a switch, Cloud's **Backups** page shows every
**Verified** copy as **Pending** until it passes again, an owner can get the email about no checked copy from the last
48 hours, and a recovery already open pauses. Setup also offers fewer copies when a restaurant
restores from Waitron Cloud:

- **Before the switch**, a copy the old checker refuses is not offered. Older copies that passed
  stay on offer to the boxes that
  [can take them](../developers/conventions-data.md#backup-data-verification-has-a-separate-authority-boundary).
- **After the switch**, Cloud checks the copies again, one at a time, and setup offers none until it
  has passed.
- **A box still on the previous release** is not offered copies passed by the new checker if the
  release changed the database or a module's data checks, version, dependencies or check version.
  Install the new release on a replacement box before you restore.

Meanwhile the owner can still
[download a copy as a file](../../apps/server/src/guide/en/backup-recovery.md#source), whatever its
check result. Restore it on an empty box that runs the release that made it, or a newer one. A
damaged copy does not restore.

## Check the protocol and the recovery boundary

Run the retained protocol and recovery suites from the selected checkout:

```sh
pnpm --filter @waitron/server exec vitest run src/backup-verification-protocol.test.ts src/backup-verification-target.test.ts src/cloud-recovery-v2.test.ts src/cloud-recovery-older-checker.test.ts
```

Read the test count. These local checks do not establish Cloud child isolation or an ordinary
recovery of a particular backup.

The literal `VECTOR` in
[backup-verification-protocol.test.ts](../../apps/server/src/backup-verification-protocol.test.ts)
is the cross-implementation request example. Its request digest is
`ecac239bf44b948246432671c1f896219d079c9a3a11b1e3a96d7bd6240e786a`.
Use the complete literal with its target, not that digest on a different request.
The [target implementation](../../apps/server/src/backup-verification-target.ts) and its
[tests](../../apps/server/src/backup-verification-target.test.ts) retain the canonical
composition, migrations, policy and target encodings. File digests hash original bytes;
array digests hash UTF-8 JSON using lowercase SHA-256. Module and dependency ordering use
code-unit ordering. Dependency-range spaces are significant.

The [v2 recovery suite](../../apps/server/src/cloud-recovery-v2.test.ts) retains the target-bound
request, signed proof and descriptor comparisons alongside unchanged v1 exchanges. The
[older-checker suite](../../apps/server/src/cloud-recovery-older-checker.test.ts) restores a copy
checked by another release with the same migrations and one checked by a build one migration
behind, and refuses one whose migration was changed. Preserve
unrecognised or invalid saved state for diagnosis. Do not erase it to force a version fallback.

## Recover through setup

Start a fresh recovery in setup on the qualified build. Setup lists the checked copies
this build can take. It selects the copy named in Cloud approval, or the newest checked
copy when approval named none. A copy may have been checked by another
build whose migrations are the same, or fewer in some modules
([the rule and its limits](../developers/conventions-data.md#backup-data-verification-has-a-separate-authority-boundary)).
Check the selected copy’s date and time before you review it.
If the list is empty, [check which build the verifier is pinned to](#pin-the-build-you-will-run)
and choose **Check approval** when a checked copy is available.

Review the copy, use your venue's master key to prepare recovery, and confirm that the old box is
offline and this is your only recovery. After
the box restarts, check that Cloud acknowledges the same request and copy while approval is live.

Keep the same build from the first setup request until Cloud acknowledges the restore. Use a
bundle with its build identity and migrations so setup can compute the verification target.

If setup holds an unfinished version 1 request or a version 2 request from a different build,
close the old request in Cloud if you can. Keep the old setup state and start a new request
from an unprovisioned box with an empty state folder. If a restore is already staged, keep its
state and finish it on the build that staged it. A completed version 2 restore reports from the
build that performed it. A completed version 1 restore reports using its saved proof.

The [local setup trial](https://github.com/clintongormley/waitron/pull/4417) records the tested build and recovery outcome.

## Complete the joint qualification

Before enabling verified-snapshot admission or deployment enforcement, retain exact-build
evidence for the Cloud controller's child isolation, resource limits, independent deadline,
cleanup, strict result admission and current claim. Complete the coordinated target-bound v2
exchange and a genuine capture-to-ordinary-recovery exercise with the continuous source absent.
Use the [authorised disposable restore fixture](../developers/authorised-cloud-restore-fixture.md)
for that exercise; data verification alone supplies no activation authority.

Keep snapshots unavailable and enforcement off until the applicable joint gates pass. Record
which build and image passed, rather than treating A850's historical local results as current
Cloud acceptance. A result with `activation: "not_attempted"` must remain a data-check result.

The original handoff and canonical-vector receipt are retained in the pinned
[A850 source](https://github.com/clintongormley/waitron/blob/6afd12f2644e401d617b492826a1f1c44bd962e8/docs/superpowers/plans/2026-10-20-a850-backup-verification.md#task-27-completion-and-implementing-release--21-october-2026).
