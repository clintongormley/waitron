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

Times show seconds/peak process MiB including imports. Starred peaks include failed expansion, retried separately. Lane H `receipts/a2330/` (Waitron `fcef995678`, Cloud `6ace2bd7ba`) scaled copies of 20 bench days at 250 bills/day after print cleanup to [M6](../../backlog/setup.md#qualify-year-sized-cloud-backups-and-revisit-incremental-copies-with-venue-measurements) proportions. Database only, 3.14–3.21:1 compression, byte-matched extraction with raised local limits. Chain estimates scale the genuine 5,000-record check (1.538 s/232 MiB, `chain.log`). No network, full verification or live restore measured.

**Per restaurant**, assume 29 daily + 12 monthly copies at current size and 30 transfers. Cloud `docs/superpowers/plans/2026-11-30-d667-real-spain-layout-cost.md:31–34` quotes Amazon’s “$0.023/$0.024 per GB-month” (Spain/Paris) and “$0.02/GB” to Paris. Encrypted GiB × (41 × 0.047 + 30 × 0.02) gives $1.26 at 512 MiB (`docs/cloud-cost-model.md:115–117`). I couldn’t verify the owner-approved total. Estimates exclude requests, compute, restores and shared disk.

## PR 1 · Waitron

Trial **5 GiB encrypted** to bound transfer and storage (261 MiB spare), **20 GiB expanded** to bound decompression. Stream hashing, upload, download, decoding and extraction. Keep 512 MiB buffer cap and free-space reserve. Raise checker limits from 16 GiB/5 min to 64 GiB/30 min. Send expanded bytes after Cloud accepts them. Test exact caps, one byte over, grant renewal, truncation, digest, approval and cleanup.

Land-check:
product: 25-90
tests: 70-160
files:
- apps/server/src/cloud-*
- apps/server/src/backup-verification*
- docs/backlog/*.md

## PR 2 · Cloud

Match 5 GiB for streamed venue files, proof readers and proxy only. **The 4 GiB test machine’s 20 GiB disk falls short** (Cloud `docs/test-cloud-amazon-access.md:16`, `docs/test-cloud.md:492–504,741–746`). Leave 256 MiB memory-backed scratch (tmpfs) unchanged. Raise private disk and controller ceiling from 16 to 64 GiB for three compressed files, two expanded and overhead. Allow 12 GiB for publication retries and 6 GiB for worker downloads ($7.22/month shared for 82 GiB gp3). One CPU/1 GiB RAM remains unproved. File recovery took 281 s against 270 s usable. Raise attempt/worker lease from 5/6 to 30/31 minutes including watchdog, preserving 30 s cleanup.

Store expanded size. Replace the 256 MiB email threshold (`backup-alarm.ts`, `account-mail.ts`). Email the configured Waitron operator daily at 90% of either size or check time, or when 28 days’ growth predicts a breach within eight weeks. Test triggers and clearing. Operators can expand disk, improve bandwidth or qualify higher caps. Sudden jumps can outrun warning. Preserve the last verified copy.

**Keep 512 MiB until** a genuine year and valid five-year-sized file pass upload, publication retry, retained check, replacement preview, staging and restore. Measure peak disk/RAM and failure cleanup. Prove both single PUTs at 5 GiB, 14-minute transfers within 15-minute grants (>51 Mbit/s), 45-second publication, 50-second client and 55-second signed deadline. If needed, split transport (`packages/stream/src/s3-file-store.ts`) or renew proof before commit.

Land-check:
product: 100-240
tests: 130-300
files:
- packages/backups/**
- packages/account-http/**/backup-alarm*
- packages/registration/**/account-mail*
- packages/registration/migrations/*
- deploy/test-cloud/*
- deploy/backup-verifier/*
- docs/*.md
- docs/backlog/data-lifecycle.md
