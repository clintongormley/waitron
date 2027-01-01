# A2763: tidy up the menu package's repeated and unused code

2027-01-01. Approved by the owner the same day: asked "Shall I go ahead with those three" (the first
being "Send the menu tidy-up to the watcher as a few small pull requests, starting with the test-only
code. The first two faults would go with it."), the answer was **"Yes"**.

## What this is

Three readers read `packages/menu` in full at ebf27da510, after A2734 and A2735 landed, looking for
functions that do the same job. This removes the copies that give the same answers, the exported
functions only tests use, and three small faults found on the way. Apart from those three faults nobody
sees a difference.

Every finding has its files, lines, known differences and risks in
`~/workspace/.waitron-dev/claude/logic-map/simplify/` (`names.json`, `structure.json`,
`products.json`), on the owner's Mac. Line numbers are as of ebf27da510.

**How far each is checked.** The readers compared every copy line by line by reading. Three menu-graph
replacements were also compared on 4,000 random menus. Nothing else was run. So each one is a
proposal: the builder opens every copy and its callers again, and drops any that turns out to
differ, saying so in the pull request.

## Rules for every pull request

- Small: one group below, split further if it grows. Each stands on its own.
- Existing assertions stay as they are. A test may change how it sets up or which function it calls,
  never what it expects. The three faults are the exception, each with a failing test first.
- A merge that needs a flag or an option for each caller is not worth it. Leave those copies.
- Say the product lines before and after.
- A change to a read on the sale path says so in a line starting `Sale-path read changed:`.

## 1. Code only tests use

`testonly.cjs`, in the same folder, lists 23 exported functions, 439 lines, that no product file names.
It matches names as text, so search for each one again first.

- **Delete, and move their tests to what the product uses:** `setMainReportingCategory`,
  `deactivateProduct`, `deleteCategory`, `dineInVatRateAt`, `findContentTranslationGap`,
  `defaultLanguageText`, `setMenuVariantPrice`, `listMenuVariants`, `priceBasket`.
- **Move to test helpers, because many tests set up with them:** `setMenuVariants` (about 20 files).
  Where a test checks price rules through it, it checks Save (`saveMenuStructure`) instead, since that
  is what the screen uses. **A rule only the old function has moves to Save; it is not dropped** (owner,
  2027-01-01, section 6).
- **Leave:** `createSectionIn` and `setProductVariants`, which the demo data uses; `diffMenuDocuments`;
  `listAvailableProducts`, until the demo data and about 25 test files move off it.
- **Wait until the open A2736 pull requests have landed, then look again:** the older translation
  readers `listTranslationTargets`, `resolveTranslationTargets`, `listAbsentTranslationRefs`,
  `listContentTranslationGaps`, `listTranslationGapReport`, and the helpers only they use.

## 2. The same work done twice when reading and building menus

- `placesOf` walks the whole menu again for each dish; `offersOn` already holds the same paths.
- `menuPrices` reads the variant prices and the offer rows again straight after `offersOn` read them.
- `readLiveDocuments` and `readRecordedDocuments` each hold the same document cache. Only the live one
  compares the content hash, and a test relies on that: keep that answer.
- `cancelMenuPublication` and `rescheduleMenuPublication` open with the same lookup and refusals.
- `delete.ts` reads every live and queued menu document with the same block twice.
- `removeMember` is `removeMembers` with one entry, and `takeOffMenus` repeats its last steps.
- `wouldCreateCycle` repeats `reachableFrom`; a menu's top section is looked up in several ways; product
  names by id and menu item ids are each read by several copies of one query.

**Fault to fix here: the delete warning can leave out a menu** (`delete.ts:97`). Dinner includes Lunch
and Lunch includes Drinks, all published; Lunch's draft then drops Drinks. Deleting Drinks names
Lunch but not Dinner, whose live menu still shows it. It should name both. Found by reading, so the
failing test comes first; if it passes, there is no fault and nothing to fix.

## 3. Products, options and request reading

- `assertExtraListForWrite` and `assertExtraList`; `getSellableUnit` and `getUnit`: identical pairs.
- `productOptionLists` in the server copies part of `walkAttachedModifiers`.
- A unit is put together from a product read in three ways. Extras must keep writing
  `measure: false`, or every published menu would show an unpublished change.
- The counts and lists of products that carry an extras list or an options list are one query, twice.
- `product-editor-input.ts` and `contract-input.ts` each read an object and an id the same way.
- The small ones marked MERGE and HIGH in the files, where they fall in files already being changed.

**Fault to fix here: a product's description skips the check its other translated text gets**
(`product-editor-input.ts:151`). A text over 4,096 bytes saves on the product and is then refused when
the live menu is corrected. Use the same check as the customer name, and show the refusal on the
description field. An over-long description already saved must still open, so it can be shortened.

## 4. Backup checks

Six modules each walk their foreign keys by hand to show that no row points at a missing one:
`db/src/backup-evidence.ts`, and `backup-verification.ts` in menu, adjustments, venue-service, staffing
and payments. The server already runs SQLite's own `foreign_key_check` on both copies before any module
is asked (`apps/server/src/backup-verification.ts`, `integrity`, at lines 242 and 290).

**Delete the six walks if that is proved, rather than sharing them.** The proof: for each module, a
backup with a row pointing at a missing one is refused by the server with the walk gone; and every
foreign key in the module's schema is declared in the migrated database. In a scratch database,
`foreign_key_check` reported a missing row, a missing parent table and a broken two-column key, and
ignored empty keys, as the walks do. If anything is caught only by a walk, share one copy from
`@waitron/db` instead. Then share the small helpers (`ident`, `first`, `hasTable`) from there.

Leave the copies in `packages/fiscal-verifactu` alone.

## 5. The accountant's list splits VAT with its own copy of the sum

`refundVatShares` (`apps/server/src/accountant-export.ts:149`) rounds the VAT and takes the base as what is
left. Invoices, and every other place that splits a price, round the base first. The two disagree when
the amount lands on exactly half a cent: one amount in 26 at 4%, and never at 10% or 21%. Refunding
10.53 at 4% gives 10.12 + 0.41 in the list and 10.13 + 0.40 on an invoice.

**Fix: call `splitGross` from `@waitron/menu`, which the server already uses.** Replace the three lines that
work out `tax` and the base, correct the comment above, and add the 10.53 case as the failing test. Tried
on 2027-01-01. Nothing filed changes: the list only reports. Owner, the same day: "If you're reusing the same
code, it should all work."

This one goes early: it is small and a person could notice it.

## 6. Put back the checks on menu requests

The owner, 2027-01-01, on checks for things the screen never sends: **"i think we should probably keep
these checks. (1) it protects us from losing data in the future when the UI or backend changes out of sync
with the other and (2) it makes it harder for somebody malicious to send incorrect data to our backend"**.
This replaces the "no" of 31 December, which A2734 and A2739 were built on.

Nine wrong requests were sent to main at 2027-01-01's code
(`~/workspace/.waitron-dev/claude/logic-map/simplify/probe-wrong-menu-requests.test.ts`; copy it into
`packages/menu/src` to run it):

| Request | Today |
| --- | --- |
| A set menu saved as an ordinary menu | **Saved, and its dish supplements are wiped** (3.50 became nothing) |
| A variant placed as a dish | **Saved** |
| An ordinary menu placed as a set menu | **Saved** |
| One dish's price sent twice | **Saved**, the last one wins |
| A price for another dish's variant | Raw database error |
| Another menu's section | Raw database error |
| A live correction that isn't a list | Raw error, before anything is saved |
| A live correction with no target | Raw error, before anything is saved |
| A live correction whose price is a number | Refused properly |

**Build:** each of the first eight is refused with the code it had before A2734 and A2739, or the nearest one
that still exists, naming the field. Failing test first for each. Keep the tree, the "left out and named" rule
for things a colleague has deleted, and "the draft's names win": those don't change. Put each check in one place,
where the request arrives or where the save first reads the row, never in both.

**Also add the rule to CLAUDE.md**, in the same pull request: the box checks every request where it arrives, even
for values the screen never sends, once per fact; what may be deleted is a second copy of a check, or code for a
state the box cannot reach.

This goes first: it protects saved data.

## Not included

- Anything that decides or files VAT: moving `baseFromGross` to `@waitron/shared` so that `packages/core`
  can drop its two copies, which give the same answer, and the takeaway rate writers,
  `setTakeawayVatRate` among them. Tax code comes last, and only with the owner's approval.
- The older `POST /management-api/products` request, which no screen in the code calls. Removing it is a
  question for the owner.
- Copies that disagree (marked DIFFERS) other than the three faults, and the copies of canonical JSON, whose
  text is hashed and stored.

## When it is done

Put the merged commits on the watcher's done note. They go in the logic map's record, which then counts
this code as tidied for as long as it stays unchanged.
