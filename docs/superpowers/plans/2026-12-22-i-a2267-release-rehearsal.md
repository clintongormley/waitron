# A2267 · First signed release rehearsal · Lane I queue · 3 hours

## Reuse search

- `rg -l 'waitron-release.json|release-trust|signed release' scripts bench deploy .github/workflows docs/operations` — follow `docs/operations/release.md`, replay `.github/workflows/ci.yml` and run `deploy/waitron.sh` unchanged. The Docker stubs in `scripts/waitron-sh.test.mjs` cannot prove which images ran.
- `rg --files bench | rg 'box-installer|upgrade'` — reuse QEMU settings from `bench/box-installer/run.mjs` and [A950’s data checks](2026-12-01-a950-branch-prerelease-rehearsal.md). Skip its commit builds and `bench/box-installer/upgrade.mjs`, which bypasses the numbered installer.

## Rehearsal and pass rules

**30 min · Isolate.** Use `mktemp -d`, a standalone clone with hooks and only a local bare origin, a disposable builder and a fresh Debian 13 amd64 VM with systemd and Docker Compose. Mirror dependencies including Mailpit, then block outbound traffic. Verify private DNS and HTTPS for `github.com` assets, `api.github.com` commit metadata, `raw.githubusercontent.com` files by commit and a local `ghcr.io` registry. Trust the lab authority in guests, Docker and BuildKit. Simulate only GitHub operations with a local `gh` handling PRs, exact-commit CI results and assets. No real credentials, remote publication, real tags or access to the real `release` environment.

**75 min · Publish locally.** Use a fictitious producer and two disposable Ed25519 pairs. Commit only public halves to the clone’s `deploy/box/release-keys/{current,spare}.pem`. For 0.1.0 then 0.1.1 review functions, template and draft, run `pnpm release prepare <version> --place Test` on clean `release/<version>`, confirm only the dummy declaration, integrate locally and run `pnpm release tag <version>` on updated main.

Require correct annotation and commit, source, producer and unused-version checks, stamped amd64 builds (`deploy/Dockerfile`, `deploy/tunnel/Dockerfile`), passing in-image `check-producer` and `check-release`, then print-agent, tunnel and app pushes in order. Run `scripts/release/github-release.sh` for declarations, `scripts/release/sign-release-list.mjs` with the current key, then `github-release.sh --signed-file`. Match PDF/text bytes to the app pulled by digest and verified `waitron-release.json` to version, commit and three registry digests.

**55 min · Exercise the box.** Seed retained installer, Node, verifier, trust link and public keys per `deploy/box/build.sh`, without venue state. Run `sudo bash /opt/waitron-host/waitron.sh install v0.1.0`. Record a synthetic preproduction sale and open order.

- Serve the second payload over HTTPS with status 200, first omitting the signature, then signing with an unrelated third key. Require `install v0.1.1` to exit nonzero with `Invalid release envelope` and `Invalid release signature` respectively, before source fetch or pull. Check version one remains healthy and unchanged.
- Restore the genuine file and repeat. Both signed installs must exit zero with HTTPS `/health` 200, matching running version, three image digests and declaration bytes. Require upgrade trial, readiness, disposable-copy sale and unchanged original row fingerprints.

**20 min · Hand over.** Under `~/waitron-campaign-i/receipts/a2267/` write two files of 30–60 lines each.

- `results.md` records commands, exits, hashes, pass or named failure per step. Mark simulations and blocked checks unverified. Name the faulty production part before fixing. Allow one diagnosis and one fix per result. Repair only blocking stand-ins. Below about 150 product lines get watcher clearance for revised files and sizes, reproduce with a failing test, fix and rerun. Otherwise file a sized item. Remove only this run’s resources.
- `owner-steps.md` starts with version, producer name, tax number, address, signing place and [A940’s adviser questions](../../backlog/fiscal.md) (Q53/question 9, d and f). Separate first-release decisions from later library wording. Give each exact owner-only command or click in order, success check and undo or irreversible boundary. Cover public archive, offline spare, `v*`-only environment, producer settings, declaration review and signature, tag, full CI, retries, assets and install. Mark rotation, maintenance, offers and producer changes conditional. Never print keys or secrets.

Only this plan enters Git.

```
Land-check:
product: 0-0
tests: 0-0
files:
- docs/superpowers/plans/2026-12-22-i-a2267-release-rehearsal.md
```
