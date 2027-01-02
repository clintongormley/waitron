# A2824: delete the checks that can never say no

2027-01-02. After the time zone check (A2820, part 10) the owner asked: "this is worth remembering - what other meaningless checks do we have littered throughout the code?" Four readers found 91. They were shown the worst and what
stays, and answered "y" to the clean-up, with everything about invoices last and landed by them.

## The rule

**A check is worth having only if its answer can have changed since it was last asked.** For each one: what could have changed it, and who or what would do it? If nothing, it goes. A question already answered in the same transaction goes too.
The owner: "why? why would it change?", and "the box should keep working as intended - if somebody breaks in and changes things manually then all bets are off". So a change made by hand, in the database or in the box's files, doesn't count.

**These stay:** the first check of what a request sends, even if no screen sends it; sign-in, permissions, and which device or box is asking; anything another person, device, box, Cloud, the clock, a printer or the network can change; a power
cut, a failing disk, a restore, an incomplete copy; and whatever stops two boxes both selling.

**Corrected the same day: the law does not ask for the check of the last invoice record before each new one.** `verify.ts` cites Orden HAC/1177/2024 art. 7.i. Article 3 of the same order says that for VERI\*FACTU systems, «en tanto actúen
como «VERI\*FACTU», no les serán de aplicación los artículos 6.b), 6.c), 6.d), 6.e), 6.f), 7.f), 7.h), 7.i), 7.j), 8 y 9» ([BOE-A-2024-22138](https://www.boe.es/buscar/act.php?id=BOE-A-2024-22138#a3), read 2 January 2027). Waitron is declared as
VERI\*FACTU only. Our own research had this on 6 November 2026 (`docs/compliance/research/2026-11-06-adviser-clock.md`); the comment was never changed. The owner, told this, answered "y" to deleting the check (part 4).

The first pull request adds this rule to `CLAUDE.md` section 3, beside "Keep the checks on what a request sends", with the two quotes in its topic file.

## Where the findings are

`~/workspace/.waitron-dev/claude/logic-map/simplify/checks/found/` on the owner's Mac: `fixed.json`, `money.json`, `watch.json`, `setup.json`, and `money-chains.md`, which lists every check of ten till actions in order. Read them with `show.py <file>`.
`fixed[4]` is the fifth entry of the first. Lines are as of ba86bbf049. The readers **ran nothing**, and some findings appear in two files. Line counts are estimates.

## Rules for every pull request

- **Look for the writer again before deleting.** The finding names the ones the reader looked for. If you find one it missed, the check stays, and the pull request says so.
- Delete the check, its error code, its words in every language and the tests that only reached it. Where a test reached it by changing the database by hand, the test goes.
- Keep the answer where it is used: many of these read a row that is needed. Only the allowance for "none" goes.
- For a question asked twice, keep the one that every path passes. **If removing a copy needs a flag or a second way in, leave it:** the code has to get smaller.
- Show that the refusals which are left still come, with the same words, and in an order that makes sense to a person.
- Lanes are changing payments, bookings and devices now (A2782, A2795, A2796): take those files after their pull requests land.

## 1. Facts set at setup

- **Does the box's own row exist?** (`fixed[4]`, 24 places.) Callers use `readVenueClock`. The start keeps its check.
- Is staff activity being recorded (`fixed[2]`, 83 places), is the staffing module on (`[10]`), are the payments and bookings tables there (`[7]`), is a module's setup finished (`[11]`), was this part of the server given what it needs (`[15]`).
- **First, two checks in the setup import:** exactly one default station, and at least one season. Then: is there a default station (`[1]`, `[13]`), does the venue have seasons (`[12]`).
- Does this order have a zone (`[0]`), does the area have VAT rates (`[9]`; a test over the supported areas replaces it), is there a taxpayer (`[8]`: one reader for a running box, which always answers, and the present one for setup and restore).
- Does the table with the list of boxes exist (`[5]`): only code that opens an unprepared database asks. Which environment is this, for every guest link (`[6]`): use the one the start holds, spelled the same, so that links already given out work.
- The box's name label every minute (`watch[13]`): it is already woken by a change.

## 2. Orders and payments, asked twice

- Sending an order (`money[0]`, `[1]`, `[16]`, `[17]`), the basket (`[2]`, `[3]`, `[4]`, `[5]`), the version the box has just read itself (`[6]`, `[7]`), moving and joining bills (`[18]`), Counter orders (`[10]`), printing and leaving unpaid (`[14]`),
  finishing a table (`[13]`), cancelling (`[8]`), `[21]`, `[22]`, `[23]`.
- "Is somebody else editing this bill?" and "is a payment under way?" are real questions. Each action still asks them once.
- **Leave** `[15]` and `[12]`: removing them makes the code longer.

## 3. Setup, restore and Cloud

- **The box's own files** (`setup[0]`, `[7]`, `[8]`, `[9]`, `[10]`, `[15]`, `[17]`, `[18]`, `[27]`). Reading one back: it must parse, and its version must be known. What can really change stays: the address of Cloud, the environment, which box. An answer
  from Cloud or another box is still checked in full when it arrives. `[0]` first: it runs on every guest's menu.
- Was setup given its functions (`[1]`, 29 places). The list of boxes, checked for its shape again (`[11]`); keep `assertHeldDocumentTrusted`.
- Asked twice: `[4]`, `[12]`, `[22]`, `[23]`, `[24]`, `[25]`. A Cloud backup is hashed once while it is prepared and once at the next start (`[5]`).

Test a power cut in the middle of writing each kind of file: the old file is still there, and the box starts.

## 4. Invoices and the identity they are issued under

Last. **The owner lands each one**, small, with full review. Every invoice test gives the same number, date and hash as before.

- **The protection of the records, every 10 seconds** (`watch[0]`): the job goes. The check at every start and before an upgrade stays. Change the rule in `CLAUDE.md` section 5, which names the trading watch, and its topic file.
- Three tries to add a record (`watch[4]`): one. A record that was already corrected is still refused in its own words.
- **The invoice series** (`watch[14]`, `fixed[3]`, `money[20]`): don't just delete the refusals. The writer finds the live series itself, once, so that no caller can pass a wrong one. Keep `requireCorrectiveSeries`, which checks a request.
- `watch[7]` (an impossible case is still refused, not filed), `[8]`, `[9]` (keep line 342), `[10]`, `[11]`, `[15]`, `[16]`, `[17]`, `[18]`; `money[9]`, `[19]`.
- **The check of the last record before each new one** (`watch[1]`, `money[24]`): goes from every sale, correction, customer change, replacement, cancellation and remedy (`record-sale.ts:227`, `record-correction.ts:591`, `record-customer-correction.ts:151`,
  `record-replacement.ts:128`, `record-void.ts:51`, `record-remedy.ts:203`), with its alert `chain.verification_failed`. **It stays before an upgrade** (`upgrade-checks.ts`), which is then the only caller. A restore keeps its own check that the copy is intact.
  Each record still carries the fingerprint of the one before it, which articles 7.a and 6.a ask of every system: the tests that show this stay. Delete the comment and the tests that cite article 7.i. After the next point, so that nothing still asks.
- **Refusing a correction while the last record looks wrong** (`watch[2]`, five places): goes. The owner said yes on 2 January. A refund of dishes or goodwill is recorded like a sale: the problem is noted, and the work goes on. First show by a test what was
  only read: damage the last record, and the refusal comes; make one more sale, and it is gone, with nothing repaired. Delete the till's words for it (`give-back-refusals.ts`, `codes.ts`) and the waiting state that depends on it.
- First setup, Go live and restore: `setup[3]`, `[6]`, `[13]`, `[14]`, `[19]`, `[20]`, `[21]`, `[26]`.

## 5. The old ways of naming an installation

The owner, told that no real box can reach them: "remove". An installation's name comes only from the box's own minute (16 and 22 October 2026). The paper slips, the Cloud register (dropped by the owner on 29 October, A1189) and the emergency
draw are still in the code, and only tests use them (`watch[5]`, `setup[2]`).

- This is the entry "Retire the historical allocation formats from `fiscal-verifactu`" in `docs/backlog/fiscal.md`, with the tests it names. It is larger than the readers' 1,500 lines: the paper files alone are about 2,100.
- **Order:** the setup side first (paper confirmation in `first-fiscal-delivery.ts`, `first-fiscal-evidence.ts` and what only they use), then the preparation of a name from paper or Cloud, then the formats themselves, then `paper-custodian`, its command and its page.
- **First move what the live route shares:** `hour-configuration.ts` spreads `initial-setup.ts`, and activation and the backup check read the same envelope. A name already in use, a restore, a takeover, Go live and a conflict switch give the same name, series and
  hash as before.
- An installation opened under an old kind of name exists only on test venues. Say in the pull request which ones would need a reset, and mark it "Resets venues" if any do.
- Each pull request is small, has full review, and is landed by the owner. It starts after part 4. Delete the backlog entry with the last one.

## Left alone, because the owner was not asked

- The seven repeated checks of test or live in the remedies (`watch[3]`), the missing taxpayer in the tax module (`watch[6]`), the "damaged" line on the Start again page (`setup[16]`), and `money[24]` to `[27]`.
- **Not read:** giving money back outside a refund, the day close, guests' ordering and online payment, most alerts, Cloud email and billing, passkeys. The nightly scan (A2823) gets to them.

## Who does what

Parts 1, 2 and 3 in three lanes, side by side, in small pull requests. Part 2 gets full review, because it is money; 1 and 3 get it where a pull request touches a file named in the fiscal list. Part 4 after them, then part 5, in one lane.
`fixed[14]` (is the time zone readable, for reports) belongs to part 10 of A2820 and is done there. Put each merged commit in the watcher's done note.
