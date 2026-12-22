# A2267 · First signed release rehearsal · Lane I queue · 2½ hours, 3 hours maximum

## Reuse search

- `rg -l 'waitron-release.json|release-trust|signed release' scripts bench deploy .github/workflows docs/operations` — follow `docs/operations/release.md`, replay `.github/workflows/ci.yml` and run `deploy/waitron.sh` unchanged. The Docker stubs in `scripts/waitron-sh.test.mjs` cannot prove which images ran.
- `rg --files bench | rg 'box-installer|upgrade'` — reuse QEMU settings from `bench/box-installer/run.mjs` and [A950’s data checks](2026-12-01-a950-branch-prerelease-rehearsal.md). Skip its commit builds and `bench/box-installer/upgrade.mjs`, which bypasses the numbered installer.

## Rehearsal and pass rules

1. **Start the owner checklist (15 minutes).** Draft `~/waitron-campaign-i/receipts/a2267/owner-steps.md` before setting up the lab. For each owner action give the exact command or click, success check and undo or point of no return. Start with the three placeholder producer secrets. Set the permission variable before replacing them, require a green full main run before tagging and mark signing steps 2 and 3 done per the watcher. No adviser answer blocks 0.1.0. Confirm version, producer name, tax number, address, signing place and [A940’s adviser questions](../../backlog/fiscal.md) (Q53/question 9, d and f). Separate later library wording. Cover the public archive, declaration review, signature, tag, full CI, retries, assets and installation.
2. **Isolate the release (30 minutes).** In `mktemp -d` boot disposable Debian 13 arm64 guests with their own Docker and no Mac home, credentials or shared mounts. Require `gh auth status` to report no login before release work. Use a standalone clone with hooks and only a local bare origin. Route only ghcr.io to the private registry on the builder. On the box also route GitHub assets, API and raw files to the lab. Verify routing first. Trust the lab authority only inside guests. Never print keys or secrets, publish externally, push real tags or access the real release environment.
3. **Publish locally (65 minutes).** Replace both public keys only in the clone with disposable Ed25519 public keys. Keep private keys outside Git. For 0.1.0 then 0.1.1 review functions, template and draft. On clean `release/<version>` run `pnpm release prepare <version> --place Test` with fictitious producer details. Confirm only the dummy declaration. Integrate locally and run `pnpm release tag <version>` on updated main. Check annotation and commit.
4. Replay each publish and release step in `ci.yml` by hand. Record substitutions, including local `gh` for PRs, simulated green CI at that commit and asset storage. Start with an empty registry (missing main should give exit 3). Check source, producer and unused version. Seed :main with a different fictitious tax number. Require refusal without WAITRON_PRODUCER_CHANGE_ALLOWED and success with the new number allowed. Build stamped arm64 images with both Dockerfiles. Require in-image `check-producer` and `check-release` to pass. Push print agent, tunnel then app. Run `scripts/release/github-release.sh`, `scripts/release/sign-release-list.mjs`, then `github-release.sh --signed-file`. Match PDF and text to the app pulled by digest and verified JSON to version, commit and three digests.
5. **Exercise the box (55 minutes).** Seed the retained installer, Node, verifier, trust link and public keys per `deploy/box/build.sh`. Record manual seeding as a gap. Run `sudo bash /opt/waitron-host/waitron.sh install v0.1.0` first with the signed file absent (404), then with an unrelated key’s signature. Expect nonzero exits with `could not verify signed release` and `Invalid release signature` respectively, before source fetch or pull. Restore the genuine file, install, record a preproduction sale and open order.
6. Upgrade once to v0.1.1 without repeating refusals. If time runs out report the upgrade as unrun. Both valid installs must exit zero with HTTPS health 200, correct version, image digests and declaration bytes. Check upgrade trial, readiness, disposable-copy sale and unchanged original row fingerprints.
7. **Finish the handoff (15 minutes).** Record commands, exits, hashes and pass or named failure in adjacent `results.md`. Mark simulations, unrun steps, maintenance, prereleases, rotation, offers and producer changes explicitly. List unverified owner checks in both files. Confirm custody of #3844’s keys and offline spare before reuse, current signing secret, tag-only v* policy, WAITRON_PRODUCER_NAME, WAITRON_PRODUCER_TAX_ID, WAITRON_PRODUCER_ADDRESS and anonymous tunnel pull. Verify the real repository still has no v* tags or releases. Remove only this run’s resources.

This plan and the first publication instructions enter Git here (zero product and test lines). Name the faulty production part before fixing. Allow one diagnosis and one fix per result. Repair only blocking stand-ins. Below about 150 product lines get watcher clearance for files and sizes, reproduce test-first on a separate branch, fix, record the rerun and use finish-branch. Otherwise report a sized item.

```
Land-check:
product: 0-0
tests: 0-0
files:
- docs/operations/release.md
- docs/superpowers/plans/2026-12-22-i-a2267-release-rehearsal.md
```
