# A2330 · Restore five years of trading from one Cloud backup

## Reuse search

Searched both repos for `MAX_CLOUD_`, `MAX_OBJECT_BYTES`, `scratchVolume`, `UploadPartCommand` and `backup_alarm`. Keep one nightly file through Waitron’s `cloud-archive-target.ts` and `cloud-recovery.ts` and Cloud’s `object-transfer.ts`. Extend disk checking and operator email. Try single uploads first. No incremental copies.

## What fits today

Cloud refused all three files before reading (512 MiB cap). Years two and five exceed the box’s 4 GiB expanded limit before reservation. Five also exceeds 2 GiB encrypted.

| Years | Expanded → encrypted GB | Make | Stage locally | Decrypt + expand | Unpack | Chain, estimated seconds | USD/month |
|---|---|---|---|---|---|---|---|
| 1 | 3.306 → 1.030 | 132/487 | 2.5/362 | 53/530 | 10/360 | 28 | 2.42 |
| 2 | 6.401 → 2.023 | 327/459 | 12/355 | 10/547* + 57/339 | 19/349 | 56 | 4.76 |
| 5 | 16.000 → 5.095 | 829/457 | 35/348 | 40/502* + 164/414 | 76/365 | 140 | 11.99 |

Times show seconds/peak process MiB including imports. Starred times cover decryption alone. Their peaks cover the failed open (49 and 80 seconds). Expansion ran separately. Lane H `receipts/a2330/` (Waitron `fcef995678`, Cloud `6ace2bd7ba`) scaled copies of 20 bench days at 250 bills/day after print cleanup to [M6](../../backlog/setup.md#qualify-year-sized-cloud-backups-and-revisit-incremental-copies-with-venue-measurements) proportions. Database only (no node or module files), 3.14–3.21:1 compression, byte-matched extraction with raised local limits. Chain estimates scale the genuine 5,000-record check (1.538 s/232 MiB, `chain.log`). No network, full verification or live restore measured.

**Per restaurant**, assume 29 daily + 12 monthly copies at current size and 30 transfers. Cloud `docs/superpowers/plans/2026-11-30-d667-real-spain-layout-cost.md:31–34` quotes Amazon’s “$0.023/$0.024 per GB-month” (Spain/Paris) and “$0.02/GB” to Paris. Assuming the same billing divisor for transfers, encrypted GiB × (41 × 0.047 + 30 × 0.02) gives a constant-size estimate of $1.26 at 512 MiB (`docs/cloud-cost-model.md:115–117`). The Cloud cost model and D667 supply the rates. Estimates exclude requests, compute, restores and shared disk.

## PR 1 · Waitron

Raise the box and checker to **5 GiB encrypted** (261 MiB spare at this workload, targeting one PUT) and **20 GiB expanded** to bound decompression. Keep the existing streams in `cloud-archive-target.ts`, `cloud-backup-upload.ts`, `cloud-recovery.ts` and `backup-compression.ts`. Keep whole-buffer calls at 512 MiB to bound memory. Test both caps and one byte over, truncation, digest and cleanup.

Today’s 14 minutes needs 10/19/49 Mbit/s for these files, before overhead. No venue link measured. Use 80 minutes for upload and recovery (`cloud-recovery.ts:171`) to allow 5 GiB at 10 Mbit/s. Test a sale and till requests during a slow transfer, no overlapping backup when the next is due, and the next scheduled run after completion. Check each release against the other side’s current version. Match the checker’s disk and time limits below.

Land-check:
product: 25-90
tests: 70-160
files:
- apps/server/src/cloud-*
- apps/server/src/backup-verification*
- docs/backlog/*.md

## PR 2 · Cloud

Raise streamed venue files, proof readers and proxy to 5 GiB in this PR. Allow 80 minutes in capture, storage, recovery and proxy. Keep 15-minute grants (watcher, 26 December 21:03). Test an upload and a download through the local proxy whose grants expire mid-transfer. Each restore attempt gets temporary credentials for one GET and rechecks approval afterwards. A retry requests fresh credentials. For PR 2, keep the download for Review and restore using #7369’s slot in `recovery-preparation.ts`. Budget 150 minutes of approval from selection for one 80-minute transfer, 60 minutes of review and 10 minutes for checks. Measure the checks before rollout and require fresh approval on expiry. Keep one file. Use multipart transport from `packages/stream/src/s3-file-store.ts` if single PUT fails at the cap.

**Cloud’s 4 GiB test machine cannot fit this on its 20 GiB disk** (`docs/test-cloud-amazon-access.md:16`, `docs/test-cloud.md:492–504,741–746`). Select the private disk volume instead of 256 MiB memory scratch. Bound it and its controller at 64 GiB (three compressed copies plus two expanded and margin), publication retries at 12 GiB and worker downloads at 6 GiB ($7.22/month shared for 82 GiB gp3). File recovery took 281 s against 270 s usable, plus an estimated 140 s for the chain. Trial 30/31-minute attempt/lease including watchdog and 30 s cleanup to bound stalled work. Full integrity checks, chain memory and one CPU/1 GiB RAM remain unproved.

Before merge the Cloud implementer runs the existing local upload, publication retry, retained check and replacement restore on isolated Linux with those limits and valid five-year-sized data. Check both PUTs, throttled transfer, publication within 45 s (client 50 s, proof 55 s), peak disk/RAM, approval and failure cleanup. Adjust from failures before enabling. No live service.

Owner’s live check, still unrun. With a fresh 15-minute signed test URL for an unused object and a disposable 16 MiB file, expect HTTP success after about 17 minutes. Keep the URL private.

`curl --fail --show-error --limit-rate 16K --max-time 1200 --header 'If-None-Match: *' --upload-file "$TEST_FILE" --write-out '%{http_code} %{time_total}' "$SIGNED_TEST_URL"`

Replace the 256 MiB alarm in `backup-alarm.ts` and `account-mail.ts`. Require an operator address before rollout. Email Waitron daily at 90% of size, transfer or check time. Test crossing and clearing. At measured growth that leaves about 26 weeks for size. Operators contact the venue about bandwidth and increase capacity or arrange retention work (A664). Faster growth, better than 4:1 compression or sudden slowdowns can defeat notice. Keep the last verified copy.

Land-check:
product: 100-240
tests: 130-300
files:
- packages/backups/**
- packages/account-http/**
- packages/registration/**/account-mail*
- packages/stream/src/s3-file-store*
- deploy/test-cloud/*
- deploy/backup-verifier/*
- docs/*.md
- docs/backlog/data-lifecycle.md
