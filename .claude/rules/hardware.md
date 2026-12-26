---
paths:
  - "apps/print-agent/**"
  - "packages/print-agent/**"
  - "packages/printing/**"
  - "deploy/**"
  - "apps/server/src/*-ticket*.ts"
  - "apps/server/src/*receipt*.ts"
  - "apps/server/src/*-slip*.ts"
  - "apps/server/src/print-*.ts"
  - "apps/server/src/equipment-label*.ts"
  - "apps/server/src/table-label*.ts"
  - "apps/server/src/test-page*.ts"
  - "apps/server/src/category-sales-page*.ts"
  - "scripts/bluetoothctl-*.mjs"
---

# Rules for printers and the print agent

The root `CLAUDE.md`'s rules still apply. Paths below are written from the repository root; links
are relative to this file.

## From §3: Screens, forms and the dashboard

- **A narrower roll in a wider receipt printer needs an explicit print area before native
  centring.** Guard: `apps/server/src/receipt-ticket.test.ts`.
- **The hardware transport seam is `@waitron/print-agent`, and it is database-free.** It imports no
  other package in this repo, and `@waitron/printing` depends on IT, never the reverse. The guard is
  the `import-x/no-restricted-paths` zone in `eslint.config.js`.
- **A container that must reach a hot-plugged USB printer mounts `/dev:/dev:ro`**, plus
  `device_cgroup_rules: ["c 180:* rwm"]` and `group_add: ["7"]` — not a `/dev/usb` subdirectory bind
  and not a hard `devices:` line.
- **The print agent runs under `deploy/apparmor/waitron-print-agent`, named through
  `WAITRON_PRINT_AGENT_APPARMOR` only after `waitron.sh` has loaded it; a `bluetoothctl` call that
  sends a bus message the profile does not list is refused until the profile gains a rule for it.**
  Guards, weaker than their names: image-smoke and `scripts/deploy-image-env.test.ts`.
