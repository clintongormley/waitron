# A950 branch prerelease rehearsal

Check that the installed command upgrades a running Prepare box between signed prereleases and that Restore recovers it after a failed check. The owner asked “why not just release two versions from a branch where you can control the changes between them?” (Lane F `questions.md`, 30 November 16:34 CET).

**Release commands.** Land the fiscal-adjacent change in `scripts/release/release-source.mjs` on main before cutting alpha.1. When preparing or tagging a prerelease with no lower stable release, require the maintenance branch to contain the latest lower released version, including a prerelease. Keep the existing rule for stable releases and for prereleases with a lower stable release. Reuse the existing fork, branch protection, version order, declaration and CI checks. The publish job already accepts this ancestry.

In `scripts/release/waitron-release.test.mjs`, add prepare cases for the prerelease fallback and its refusal when the latest lower release is missing. Add one tag case that refuses before creating a tag when the branch lacks the latest lower prerelease. Run both release command and source suites, the release workflow guard and the declaration guard. Update `docs/operations/release.md`. Expect about 5–10 added command lines and 30–50 test lines.

**Tagged fork.** The watcher cleared this route on 1 December at 01:05 CET. Wait for the watcher to relay the owner's go before cutting `v0.1.0-alpha.1` with `pnpm release prepare` and `pnpm release tag` on current green main. Have a repository admin create the protected `maintenance/a950-rehearsal` branch at that exact tagged commit. Run the same release commands for `v0.1.0-alpha.2` from the rehearsal branch's own code. The fork contains both prereleases and the normal publish job signs them.

**Publication.** Check versions are free. Tell the producer both legally signed declarations cover rehearsal builds. After the first tag, change only the `text-size` heading in `apps/server/src/guide/{en,es}/appearance.md` and add the second signed declaration. Verify identical packaged migrations and producer settings. Land the declaration PRs and require exact-tip CI before each tag, then full tag CI and publication. Keep the protected branch, annotated tags, immutable declaration files, GitHub prereleases with declaration PDF and text, and SHA and version tags for all three images. Record the declaration PRs, SHAs, run IDs and digests. Both builds install by explicit tag. The offer publisher and box reject prerelease targets.

**Linux pass rule.** From a booked, isolated Debian guest, read and verify both published `waitron-release.json` files and all three image digests without registry credentials. Seed the retained installer and verifier, start signed alpha.1 with a synthetic fiscal sale and open order, and capture HTTPS `/health`, the version, images and row fingerprints. Keep the scheduled offer timer disabled at each checkpoint.

Run retained `waitron.sh install v0.1.0-alpha.2` with the existing guest port blocker after the copy. Require exit 1, the readiness bind refusal and a held `awaiting-choice` state with `copied=true`. Remove the blocker and run `waitron.sh restore`. Require healthy alpha.1 on its first start and matching baseline Compose, image selections and rows. Run once unblocked. Require exit 0, passed online trial, readiness and a sale in the disposable copy, then healthy alpha.2 with signed images, original live rows and “Make screen text bigger” at `/help/en/appearance#text-size`. A first-attempt failure stays in the record with its cause. Reuse the bench probes. Live offers, automatic rollback and window timing remain open.

## 1 December 2026 two-commit rehearsal

The owner agreed to rehearse without publishing a declaration (1 December, Lane F questions).
The watcher cleared two commit builds at 11:20 CET. This replaced the tagged-fork rehearsal above.

On an isolated Debian 13 arm64 preproduction virtual box, `waitron.sh install <commit>` built
[A](https://github.com/clintongormley/waitron/commit/490f6335edf7f1812e2e9eedb76fe17584a64315)
and then [B](https://github.com/clintongormley/waitron/commit/7ac2d7d8c0d09efc7d4c4487eb91020daf27a475).
The commits differ only in two guide headings. After the online trial passed, a probe held HTTPS
port 443 during the readiness check. The installer returned 1 and reported `awaiting-choice`
with `copied=true`. Restore returned A to health on its first start with the original image IDs
and identical fingerprints for the retained sale and order rows. A second install of B passed the
online trial, readiness and a €1.00 VeriFactu sale on a disposable copy. B served the new guide
headings, and the original live sale and open order were still present with matching row
fingerprints. Scheduled offers stayed off.

The next release rehearsal still needs two signed numbered releases and a physical preproduction
box. This run exercised matching migrations on a virtual box.
