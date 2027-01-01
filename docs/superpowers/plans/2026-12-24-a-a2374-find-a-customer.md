# A2374: Find a customer, on the Dashboard and the till

> 2027-01-01 (A2776). The November split maps and mover are retired. To replay a split, use the map and mover from the commit that added that map. Find it with `git log -1 --diff-filter=A -- scripts/<map>-split.json`.

Design: [Find a customer](../specs/2026-12-24-a2374-find-a-customer-design.md) ("the design").
**The owner approved both halves** on 24 December 2026, recorded by the watcher at 17:37. Dashboard: "Yes, build it (Recommended)", as drawn, with the weekday rule and the menu beside the title. Till: "Yes, everybody (Recommended)": everybody sees bookings to come with name, phone and note, changing or cancelling one asks for a manager's PIN, and one with money paid is cancelled on the Dashboard.

"Main" is `9595199979`. "Lane F's branch" is `feat/f-a2287-booking-search` (#7003), which contains #6958. **Everything about code is read, unless it says "run".** No product code was written and no product test suite was run. "The box" is the Waitron machine. "The list" is the box's own list of searchable words. A "visit" is one order, or a booking whose guests have not sat down.

## 1. Reuse search

Searched main with `git grep` in `apps`, `packages` and `scripts` for `waitron_search_rank|foldForSearch`, `fts5|create temp`, `subscribeToChanges|change_log`, `JobDefinition|wakeOn`, `withReadTransaction`, `readFindTransactions|findTransactionsRelation`, `merged_into_bill_id|reopened_from`, `listOrdersTablePage|orderScope`, `contact_name|bookings\.`, `floorAnnotators|relocation`, `telephone|callingCode`, `DialogEntryHistory|orderDetailPath`, `personal_data.export` and `Find a bill or receipt`. Read lane F's two diffs, `docs/developers/shared-pieces.md` and the pictures.

| Found | Use |
| --- | --- |
| The change feed: every transaction already records which rows it changed, and `subscribeToChanges` tells listeners after the commit (`packages/db/src/change-feed.ts`, `tenancy.ts`) | **Used.** It tells the list what to write again. So no new triggers |
| The job runner (`apps/server/src/job-runner.ts`, `job-catalogue.ts`): retries, stops, and the `job.failing` alert | **Used** to build the list and keep it right |
| `db.withReadTransaction` (`packages/store/src/index.ts`), a read that does not take the place for writing | **Used** for the search |
| `foldForSearch` (`packages/shared/src/text-search.ts`) | **Used** for accents and capitals |
| `waitron_search_rank`, today's matcher on Orders, Invoices and Find a bill | **Kept** on Orders and Invoices, for overpaid bills, and on the till while the list is not ready |
| Lane F's `customer-search-index.ts` | **Not extended.** Its choice of columns, its batches with pauses and its test of forgotten columns are taken over (section 4) |
| `telephone.callingCode`, "34", in `packages/country-es/src/spain.ts:473` | **Used** for phones |
| `findTransactionsRelation(inZones, { saleIds })`, from A2362 | **Used.** Search hands it the matching sales, as a chosen date does today |
| `tableNames` in `apps/server/src/overpaid-bills.ts`; `reopenedChainIds` in `reopened-bills.ts` | **Used** for an order's tables, and as the pattern for following a reopened bill |
| `rowsSql` and `orderScope` (`orders-list.ts`) | **Extended** with one filter, a list of ids, so the page shows the same status, total and limits as Orders |
| Order details; the booking window; the booking ⋮, Seat, payment and email windows | **Used.** The last three move out of `bookings-screen.ts` into one file for both pages |
| `booking-payment-row.ts`, a booking's payment line | **Used**; moved to `packages/ui` with its words, in the pull request where the till needs it |
| `mountFloorBookingMoveApi` and `floor-move-booking.ts`: the box refuses, and only then the approver's PIN window opens | **Used**: the same server helpers and the same PIN window |
| `wt-data-table`, `phoneRowJoined`, `rowLinkColumn`, `wt-selecting-header`, `DialogEntryHistory`, `findBillRow` | **Used** as they are |
| Lane F's grouped window and its words | **Not used**: the owner chose one table (24 Dec, 13:22) |

**Current design.** Dashboard: the design's drawings `dash-*` in `~/waitron-campaign/receipts/a2374/draw/`, approved 24 December 2026, 17:37. Till: `till-*` in the same folder, approved the same minute; for the rest of the screen, `till/be` with "one list" (26 November and 7 December) and the calmer phone till's `f2` (10 December). Set aside: lane F's drawing 7.
**Pieces used:** those above, and `wt-input`, `wt-dialog`, `wt-form-actions`, `wt-number-stepper`, `wt-combobox`, `wt-button unavailable`, `emptyReadMessage`, `firstReadNotice`, `tableNoMatches`. **New shared pieces:** none.

## 2. The pull requests

| | What somebody can do afterwards | Needs | Lines (product / tests) |
| --- | --- | --- | --- |
| **1. The list, and Find a bill on the till** | Type "marta", "li bo" or a phone number and see that guest's bills from any day. Three of the five jobs | – | 1,000–1,350, of which about 220 moved / 1,000–1,400 |
| **2. Who the guest is** | Order details on the Dashboard shows who booked or collects, with phone or email. Bookings' menu and windows sit in one file | – | 600–850, of which about 450 moved / 300–500 |
| **3. Find a customer on the Dashboard** | One page for bookings, orders and invoices; change or cancel a booking there | 1, 2 | 900–1,800 / 850–1,560 |
| **4. Bookings on the till** | Find, change and cancel a booking by the phone | 1, 2 | 900–1,300 / 850–1,250 |
| **5. The copy of a person's data** | An administrator ticks rows and downloads one file. Find an invoice customer goes | 3 | 500–1,050 / 700–1,300 |

**Order.** 1 and 2 can be built side by side; both add a few lines to `packages/module/src/module.ts` and `boot.ts`. Start 3 and 4 when 1 and 2 are on main, and 5 when 3 is. Then none is stacked on another.

**Against the design's five.** Its first two are one here: the list alone would give nobody anything. Its third is split, because together 2 and 3 are about 2,000 lines.

**Orders and Invoices keep today's search.** The owner approved a design that said they would use the new list; that sentence is now changed there, and **he has to be told** (question 1). None of the five jobs needs it once the page exists, no drawing shows it, and it would change the matching and order of two more screens.

**No migration.** The list is in the server's memory only: never on disk, never in a backup. So no pull request here needs a turn with the starting database.

## 3. What I tried

**Run** in `node:26-slim` (Node 26.13.1, SQLite 3.54.1) on a busy Mac (load 23 to 36). A scratch script used main's real tables, triggers, change feed and transactions, with the checks on values and on links between tables switched off, and its own code for the list. The filter, sorting and page are a copy of the product's code, with only the matching changed. The restaurant is invented.

**One year:** 115,340 orders, 118,127 receipts and invoices, 12,880 bookings, 13,989 online orders, 73,603 card payments.

| Question | Result |
| --- | --- |
| Building the list | 3.8 and 4.4 s, in steps of at most 35 ms; 29 MB, and the server's memory grew by 51 to 53 MB |
| "bo li" / "li bo" | 23 / 30 ms, the same 268 results |
| "marta ruiz" / "garcía" / "garcia" | 53 / 58 / 53 ms |
| "marta terrace 3" (name and table saved apart) / "terrace 12" | 94 / 116 ms |
| "terrace" (23,149 visits), cut at 1,000 | 116 and 147 ms in two runs; 185 and 225 ms for a device limited to one zone |
| "1187" / "42" / "12.50" / "12" | 10 / 18 / 31 / 58 ms. Numbers typed in full came first, but receipts numbered 1187 stood before order 1187, so the plan puts the order's number first |
| One bill saved, middle value, with and without the list listening, in turn, 1,500 pairs, three rounds | 1.761 and 1.790, 1.178 and 1.196, 0.973 and 0.988 ms |
| The words written afterwards | One bill 0.3 to 0.5 ms; 100 bills 2.8 ms; 1,000 bills 32 ms |

**Five years** (576,700 orders): built in 29.6 s, steps of at most 61 ms, 146 MB, the server's memory grew by 202 MB. "bo li" 100 ms, "garcía" 312, "1187" 22, "terrace" 475 (753 with one zone), "marta terrace 3" 563.

**Today,** Any date with words takes 1.1 to 3.8 s, and an amount 2.1 s (A2362's figures, same image).

**The cases that decide the way of building it. All passed:**

- *Right visit.* A bill reopened and split: the booking's phone finds the old receipt, its credit and the new receipt. Payments moved to another bill, with the product's own `carryReceivedPayments`: the payer's email and the card's digits find the new bill, not the old. A receipt made a full invoice: the phone finds the credit and the invoice too, and the invoice's customer finds it together with the table. A sale returned by the other box: its bill's guest finds it. Merged bills: the booking finds the bill that lives on. A renamed guest and a renamed table are found by the new name.
- *Forgetting.* A blanked phone and a deleted booking are no longer found. A blanked online guest is still found while a payment holds the same email, and not once that is blanked too.
- *Never in a sale's way.* A sale that fails leaves nothing. A sale saved during the build is found. A build stopped between two batches ended after 3 ms, and one made to fail left the next sale saving; the next build was whole.
- *The same list when built again,* compared word for word after all of the above.

I wrote those rows by script, in the order the product writes them. The links of a deposit, and a renamed table with old delivery orders, I only read. The product's own routes are for the tests in 1.2 to 1.5.

## 4. Lane F's branch, file by file

| File | What happens |
| --- | --- |
| `apps/server/src/customer-search-index.ts` and its test | **Replaced** in 1. Taken over: which columns are searched, batches with a pause, throwing a failed list away, the test of forgotten columns |
| `packages/bookings/src/customer-search.ts` and its test; `booking-seats.ts`, `module.ts`, `modules.ts`, bookings `index.ts` | **Changed**: one read by booking ids, in 2. `advanceBookings` is dropped |
| `boot.ts`, `boot.promote` and `boot.mirror` tests | **Dropped**: the job runner starts the list, and a mirror's job does not apply |
| `invoice-customer-data.ts`, `-api.ts` and their tests | **Export half taken** in 5 (the building of the files, the second permission check, no-store). **Search and grouping dropped**: rows are ticked by a person |
| `personal-data-readme.ts`, `i18n/personal-data-readme.ts` and their test; the guides `data-protection.md` and `staff.md`; `invoice-customer-tax-id.ts` deleted; `invoice-customer-fixture.ts`, `customer-fix-readers`, `boot.personal-data-export`, `read-only-exemptions` and `start-full-disk` tests | **Taken** in 5, with the page's name and button |
| `orders-list.ts` (exports the status rule) | **Dropped**: 3 filters the existing list by id |
| `invoice-customer-dialog*`, `orders-api.ts`, `count-text.ts`, `strings*`, `client*.test.ts`, `dashboard-app.test.ts`, `orders-screen.test.ts`, `t.test.ts`, the three `scripts/` tests, bookings and dashboard-modules `dashboard/index.ts` | **Dropped**: they draw or check the old window |
| `english-only.ts`, `test-durations.json`, `conventions-data.md`, backlog, two A2287 plans | **Written again** where still true. The two plans are not landed |

**The two pull requests:** close #6958 when 1 lands. Keep #7003 open as a draft until 5 has taken its export, then close it. Both closing notes name the pull request that took the work.

## 5. Pull request 1: the list, and Find a bill on the till

> 25 December 2026: built as two, cut at the till's screen, as the watcher said (24 Dec, 18:58), because the whole would pass 1,350 product lines. **1a, the box:** 1.1 to 1.7, the box's part of 1.8, and 1.10. After it, words typed with Any date chosen find a guest by name, phone or email, and quickly. **1b, the till:** its part of 1.8, 1.9 and 1.11, stacked on 1a. After it, typing looks at every date by itself, and a row names its guest.

### How the list works

1. It is a small database of its own in the server's memory, apart from the restaurant's. It holds one line for each order and for each person's detail.
2. The change feed already says which rows a sale changed, once that sale is saved. The list only notes their ids.
3. A job writes the words of the noted rows again, from what is saved by then. A search first does the same for whatever is still noted, so a new booking is found at once.
4. A line holds only its own record's words, never which visit it belongs to. That is followed at the moment somebody searches, from the saved links. So a bill that is merged, split, credited or returned needs nothing written again.
5. If the list is not ready or fails, it is thrown away and built again, and the till's search works on Today exactly as on main.

**Why not the other ways.** Triggers that write words inside the sale can refuse the sale. Following each writer in the code misses the next one. Building the list again at quiet moments would leave a new booking unfound for a while, and comparing whole tables grows with the years. The feed names every changed row already, and costs nothing new inside a sale except adding ids to a set after it.

### What it holds

| Line for each | Words | Written again when this changes |
| --- | --- | --- |
| order | bill names, the party's name, table names, the online guest's name and email | the order, its party, its collection. A table's new name, or who sits where: every order of the parties sitting there, paid ones too. A table's new name also reaches every order delivered to it. A finished party's orders keep the names they had |
| sale with a customer | the customer's name and tax number | the sale |
| emailed receipt or invoice | the address | the delivery |
| guest's payment | the email left when paying online | the payment |
| booking (from the Bookings module, when it is on) | name, phone | the booking |

Beside it, a small table of numbers: sale totals, payment and refund amounts, and the card's last four digits. Those columns have no index: before I added this table and the cut below, "12.50" took 559 ms and "1187" 589 ms (run).
**Order and invoice numbers are not in the list.** A number typed in full is looked up in the restaurant's own indexes, "1187" and "S/1187" alike. **A bare whole number of two digits or more also finds the order and invoice numbers that start with it** (118 finds 1187), after an exact number. Digits from the middle or the end of a number no longer find it; that is none of the five jobs.

**Left out:** staff, notes, invoice details typed on a bill but not issued, print jobs. A booking's notes may hold health details, so they are shown but never searched.

**Matching.** Every typed word must be found on the visit, in any order. The words are cut in JavaScript, folded, and stored after two spaces each in SQLite's full-text table of three-letter pieces. So one or two letters match only the start of a word, and three or more match anywhere. Typed words never reach SQL as text: they are cut to letters and digits, quoted and bound.
**Phones.** Digits only, without the venue country's prefix after + or 00; the typed text is treated alike. Several number words in a row are looked for as one phone when together they have six digits or more, and as words of their own too, so a phone held in a zone the device may not see hides nothing else. For the same reason an email is looked for whole only. The saved phone does not change.
**Links followed:** `merged_into_bill_id`, `reopened_from`, `bookings.tab_id`, `corrects_sale_id`, `credits_sale_id`, `sale_reissues`, `returned_sale_bills`, and for a deposit `bill_advances` and `booking_advances`. The last one comes from the Bookings module.

**Order of the results.** An order number typed in full first, then an invoice number typed in full, then newest first. An amount written as money ("12.50", "12 €") comes first as today; for a plain "12" the amounts come after the words. An amount alone lists only the rows of that amount, or with a payment of it, as today.
**Very common words.** When more than 1,000 rows match and no date, kind or member of staff is chosen, only the newest 1,000 are kept, after the zone limit, and the count reads "1,000+". An exact number is added after that cut, so it is never lost. Lane P looks at the count.

**Who waits.** The search reads through `withReadTransaction`, so it never holds the place for writing. The server does one thing at a time, though, so a sale that arrives during a search still waits for that search's milliseconds.

**Forgetting a person.** Blanking or deleting a value removes its words with the next search or pass, with no extra code. This is an ordinary full-text table; I claim only that the value is no longer found. When blocking a person's data is built (A1405), it blanks these columns, so it needs nothing here.

### Who sees what

No new permission. The till's search keeps its session check and its limit to the device's zones, checked on every result. No booking is shown yet, but **a booking's phone finds its past bill for everybody signed in at the till**, within the device's zones. That follows from the owner's answer that everybody sees bookings.
**The typed text** travels as `/api/transactions?q=…`, as now. It is a background request: it is not in the address bar, and the box's log replaces it with `***` (`request-id.ts:92`). The Dashboard's new page sends it in the body. Orders keeps it in the page's own address, as now, so that a filtered list can be linked to.

### Tasks

Command: `pnpm --filter <package> exec vitest run <file> --maxWorkers=2 --reporter=default`, one at a time. See each test fail on its own check, then write the code. A new file first gets an empty function, so that a test does not fail only because the file is missing. **Most cases of tasks 1.2 to 1.5 end by comparing the list with one built again.**

**1.1 Words and phones (`@waitron/shared`), about 90 lines.** `searchWords`, `searchPhone` and `searchQuestion` in a new `packages/shared/src/word-search.ts`.
- `word-search.test.ts`: "drops only the venue country's prefix"; "keeps +44"; "offers number words in a row as one phone and as words"; "keeps S/4 together"; "a typed quote mark or star is no search command".

**1.2 The list itself, with online guests as its only source (`@waitron/server`, `@waitron/db`), about 220 lines.** `apps/server/src/customer-search-list.ts`: the database in memory, the build in batches of 256 with a pause and a stop between them, the noted ids, the catching up, and `preparing`, `ready` or `failed`. The job `customer.search` in `customer-search-job.ts`: marked `stop` in the catalogue, does not apply on a mirror, woken by the tables it copies, retried by the runner after 5 s and at most every 10 minutes. `collection_schedule` has no `id` column, so its change names no row; in `packages/db/src/classification.ts` it gains `related: [{ type: "working_orders", column: "order_id" }]`, as `print_jobs` has for its printer.
- `customer-search-list.test.ts`, on the real venue database: "finds Li Bo and Bo Li either way round"; "one or two letters match only the start of a word"; "a sale saved between two batches is found"; "a sale that fails leaves no words"; "a blanked guest is no longer found"; "a deleted row's place, taken by a new row, finds only the new one". `customer-search-job.test.ts`: "a stop during the build ends it"; "a failed build throws the list away, the next sale saves, and the next pass builds it"; "builds nothing on a mirror". `classification.test.ts`: the collection names its order.
- The line's key comes from SQLite's row number, which an in-place `VACUUM` may change. The server never runs one, only `VACUUM INTO`, which makes a copy (searched); one comment at the key says so.

**1.3 Orders, parties, tables (`@waitron/server`), about 90 lines.** Through the real routes: "a table's guest and table are found together"; "a renamed guest and a renamed table are found by the new words and not the old"; "a moved party's bills are found by the new table and still by the old"; "a finished delivery is found by its table's new name and still by the one on its receipt"; "merged bills give the bill that lives on"; "a bill reopened and split gives the old receipt, its credit and the new receipts".

**1.4 Sales, payments and numbers, about 130 lines.** In a new `customer-search-visits.ts`, the links. Through the real routes: "a correction, a credit and a full invoice made from a receipt belong to its order"; "payments carried to a new bill find that bill"; "a sale returned by the other box is found by its bill's guest"; "a deposit is found by its booking and by the bill it was used on"; "an amount, a payment's part and a card's digits are found".
- "names every column with a name, phone or email that is not searched": **weaker than its title**, because it goes by the usual column names. Lane F's pattern gains `parties.name`, `working_orders.label` and `bill_name`. Show once that it fails for a column `guest_phone`.

**1.5 Bookings bring their own words (`@waitron/module`, `@waitron/bookings`, `@waitron/composition`), about 60 lines.** The server may not name Bookings, so a module gives `searchSource`: its table, its word and phone columns, the column with the order it became, and the table of its deposits. Only modules that are switched on.
- `packages/bookings/src/search-source.test.ts`: "its columns exist". In the list's test: "a booking's phone finds the bill it was seated on, also after a merge and after a split"; "with Bookings off, no booking is copied and a sale still saves".

**1.6 Starting it, about 30 lines.** `boot.ts` (4,587 of its 4,622 lines) adds the job to the runner and hands the list to the till's routes. The runner stops it when the box closes or steps down. The job's name for the shipped `job.failing` alert: "preparing the search for customers", in every language of `alert-messages.ts`.
- `job-catalogue.test.ts`, `health.test.ts` (their lists of jobs); `boot.test.ts`: "answers the till before the list is ready"; "closing the box during the build ends it". The table of jobs in `apps/server/README.md`.

**1.7 Find a bill asks the list (`@waitron/server`), about 130 lines.** `GET /api/transactions` reads in `withReadTransaction`. When the list is ready and the kind is not Overpaid, the matching sales go in as `saleIds`, together with a chosen date's. Not ready, failed or Overpaid: exactly today's path. An error of the list during a search counts as failed and is answered by today's path. A new date value, `unchosen`, lets the box decide: every date when the list answers, otherwise Today. The answer already says which dates it covers.
- `find-bill-word-search.test.ts` (new): "finds an online order by its guest's name and email"; "finds a table by the phone of its booking, on any date"; "finds nothing of a zone the device may not see", by name, phone, number and amount; "1187 lists order 1187 first, though newer phones and invoices contain it"; "lists the refund and the correction of the order it found"; "keeps the kind, the staff and a chosen date"; "pages without repeats"; "1,000 and more"; "while preparing, unchosen means Today and today's matcher"; "after a failure, the same"; "a sale is not refused or kept behind an open search". All of `find-bill-transactions.test.ts` must still pass untouched, without the list.

**1.8 The row names its guest, about 60 lines.** Main's bold line is the bill's label, or the party's name, or the tables. An issued receipt's label is already "Marta Ruiz · Terrace 3" (`receipt-order.ts:64`), so adding a name beside it would print it twice. `tableName` therefore stays as it is, and the row gains two optional fields: `tables`, and `guestName` (the party's name, the bill's typed name, or the online guest). The till's bold line is `tables` when there are any, else as now. The guest stands in the grey line, unless the bold line, or a full invoice's customer in the grey line, already says the name.
  Both fields are on the row only, not in `SalePlace`. So `invoice-corrections.ts` does not change, and refunds under way keep today's line.
  Seating from the Dashboard passes no name today (`packages/bookings/src/bookings.ts:522`). `CoreServices.seatTable` gains an optional `name`, and Bookings passes the booking's; the server's own `seatTable` takes one already.
- `find-bill-transactions.test.ts`: "a receipt issued through the till's route gives its tables and its guest apart". `bookings.test.ts`: "a booking seated from the Dashboard names its table's party". `till-find-bill-screen.test.ts`: "Terrace 3, then Marta Ruiz · Card ··0091"; "says a name once when there is no table".

**1.9 Any date (`@waitron/till`), about 110 lines and 220 moved.** With no date chosen, the till sends `unchosen` with words and Today without; Show more asks for the range the first page covered, `any` or `today`; the chip shows what the box answered, **Any date** or **Today**. A chosen date stays. The line reads **Newest first** while the rows are in that order, and **Best match first** when a number typed puts an older sale above a newer one. New hint. The date column grows from 48 to about 88 px when a row is from another day. `till-find-bill-screen.ts` has 997 of its 1,000 lines, so first move the unpaid bills' reading and drawing (about lines 293 to 515) to `find-bill-owed.ts`, unchanged, in a commit of its own.
- `till-find-bill-screen.test.ts`: "typing looks at any date, and clearing goes back to Today"; "the chip says Today while the box answers for Today only"; "keeps a date somebody chose"; "with "Ana" typed, heads the rows Newest first"; "says Best match first when a number typed puts an older sale above a newer one"; "Show more keeps to the dates the first page covered"; "widens the date column only when another day is listed".

**1.10 Measure.** With the product's own code, on `node:26-slim`, for one year and for five as in section 3: the start (time, memory, longest step); the whole answer for the searches in section 3, with and without a zone limit, and "terrace" with a kind chosen, when the cut does not apply; one bill saved with and without the list, in turn. **Limits,** in 95 of 100 tries: one year, a name, phone or number under 200 ms and any search under 500 ms; five years, under 400 and 900 ms; a saved bill's middle value not more than 0.2 ms over main's. Anything over goes to the watcher with the figures. They go in the pull request.

**1.11 Words, guides, pictures.** The hint in five languages (design, "New words"). "Find a bill or receipt" in `table-service.md`, five languages: what the field finds, that an exact number comes first and two digits or more also find the numbers that start with them, and Any date. Pictures of the results at 390 and 1180, both themes, beside the drawings.
Root guards: `english-only`, `product-file-size`, `staff-catalogues`, `classification-complete`, `live-subscriptions`, `ongoing-alert-codes`, `workspace-cycles`.

**Risks:** the zone limit, and memory after several years. No migration, no new permission. **It changes no file on the fiscal paths**; compared with `fiscal-paths.txt`, the block below matches none.

**Pull request 1a, the box**

```
Land-check:
product: 900-1050
tests: 2000-2450
files:
- packages/shared/src/word-search*.ts
- packages/shared/src/party-name*.ts
- packages/shared/src/index.ts
- packages/module/src/module.ts
- packages/module/src/search-source.ts
- packages/module/src/index.ts
- packages/bookings/src/search-source*.ts
- packages/bookings/src/bookings.ts
- packages/bookings/src/bookings.test.ts
- packages/bookings/src/testing/fake-core.ts
- packages/bookings/src/index.ts
- packages/composition/src/modules.ts
- packages/db/src/classification.ts
- packages/db/src/classification.test.ts
- packages/orders-sales/src/find-bill-*.ts
- apps/server/README.md
- apps/server/src/customer-search-*.ts
- apps/server/src/testing/customer-search.ts
- apps/server/src/testing/bill-venue.ts
- apps/server/src/modules.ts
- apps/server/src/job-catalogue.ts
- apps/server/src/job-catalogue.test.ts
- apps/server/src/boot.ts
- apps/server/src/boot.customer-search.test.ts
- apps/server/src/till-api-deps.ts
- apps/server/src/till-table-routes.ts
- apps/server/src/floor-today-seat-api.test.ts
- apps/server/src/find-bill-*.ts
- apps/server/test-durations.json
- apps/dashboard/src/i18n/alert-messages.ts
- docs/developers/design-system.md
- docs/developers/testing-guide.md
- scripts/corrective-sums.test.ts
- docs/superpowers/plans/2026-12-24-a-a2374-find-a-customer.md
- docs/superpowers/specs/2026-12-24-a2374-find-a-customer-design.md
```

**Pull request 1b, the till**

```
Land-check:
product: 230-330
tests: 150-260
files:
- apps/till/src/api/find-bill-types.ts
- apps/till/src/api/find-bill-api.ts
- apps/till/src/api/find-bill-client.test.ts
- apps/till/src/screens/find-bill-*.ts
- apps/till/src/screens/till-find-bill-screen*.ts
- apps/till/src/till-app-find-bill*.test.ts
- apps/till/src/i18n/strings.ts
- apps/till/src/i18n/strings/find-bill*.ts
- apps/server/src/guide/*/table-service.md
- docs/superpowers/plans/2026-12-24-a-a2374-find-a-customer.md
- docs/superpowers/specs/2026-12-24-a2374-find-a-customer-design.md
```

## 6. Pull request 2: who the guest is

**2.1 Read a booking by its order (`@waitron/bookings`, `@waitron/module`).** One module read, `customerBookings`: by booking ids or by order ids, giving the booking as Bookings lists it, with its payments. An order that took over a merged bill, or that came from a reopened one, gives that bill's booking.
- `packages/bookings/src/customer-bookings.test.ts`: "gives the booking of the bill that lives on"; "gives it for a bill reopened and split"; "gives nothing for an order without one".

**As built, 25 December 2026:** `read(tx, orderIds)` gives the bookings seated on exactly those orders. It gives no payments and follows no link between orders: `apps/server/src/order-guest.ts` follows them, through `ordersLeadingTo`, and the merged and reopened cases are in `apps/server/src/customer-search-visits.test.ts`. Reading by booking ids and reading payments had no caller here, so pull request 3 adds both, with their first use.

**2.2 The box adds the guest to an order.** In a new `apps/server/src/order-guest.ts`: `booking` (name, phone, guests, date, time, status), only for a person with `booking.manage`; `collection` (name, email, time) for anybody who may read the order. `orders-detail.ts` gains one field.
- `orders-api.test.ts`: "names who booked, only with the bookings permission"; "names who collects an online order".

**2.3 Order details shows it first.** New `apps/dashboard/src/widgets/order-guest.ts`, because `order-detail-dialog.ts` has 993 of its 1,000 lines. **Booking** or **Collection** above the money; "Online order 1042 · 2 Dec 19:32" under the title in place of Counter.
- `order-detail-dialog.test.ts`: "an online order names its guest and its number, and no longer says Counter"; "shows no guest for a plain table".

**As built, 25 December 2026:** an order that is not paid still has no line under the title, as on main, so its online number shows once it is paid. When two booked parties end on one bill, only one booking shows: that of the order itself, else the earliest.

**2.4 One file for a booking's menu and windows.** New `packages/bookings/src/dashboard/booking-actions.ts`: ⋮, Seat, the booking window, payment, no-show, cancel, refund and email, moved unchanged from `bookings-screen.ts` with their single-press rule. It says when a booking changed; the page reads again. The ⋮'s last line becomes **Cancel booking**, with a text of its own; the wide row's button stays **Cancel**.
- All tests of `bookings-screen*` stay as they are, except the menu's word. `booking-actions.test.ts`: "tells its page once when a booking changed".

Root guards: `product-file-size`, `staff-catalogues`, `shared-ui-users`, `shared-refusal-lines`, `live-subscriptions`. Guides: `sales.md`, one sentence, five languages. **Risks:** a read by id and a permission (2.2).

```
Land-check:
product: 600-850
tests: 300-500
files:
- packages/bookings/src/customer-bookings*.ts
- packages/bookings/src/bookings.ts
- packages/bookings/src/classification*.ts
- packages/bookings/src/index.ts
- packages/bookings/src/dashboard/*.ts
- packages/module/src/booking-seats.ts
- packages/module/src/index.ts
- packages/module/src/module.ts
- packages/composition/src/modules.ts
- apps/server/src/order-guest*.ts
- apps/server/src/orders-detail.ts
- apps/server/src/orders-api*.ts
- apps/server/src/customer-search-visits*.ts
- apps/server/src/modules*.ts
- apps/server/src/boot.ts
- apps/server/src/boot.node-configuration.test.ts
- apps/server/src/testing/order-venue.ts
- apps/server/src/guide/*/sales.md
- apps/server/src/guide/*/modules.md
- apps/dashboard/src/api/orders-api.ts
- apps/dashboard/src/dashboard-app.test.ts
- apps/dashboard/src/screens/orders-screen*.test.ts
- apps/dashboard/src/widgets/order-guest*.ts
- apps/dashboard/src/widgets/order-detail-dialog*.ts
- apps/dashboard/src/widgets/order-reprint-dialog.test.ts
- apps/dashboard/src/i18n/order-guest-words.test.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/orders*.ts
- apps/dashboard/src/i18n/strings/users-and-access-roles*.ts
- docs/backlog/data-protection.md
- docs/superpowers/plans/2026-12-24-a-a2374-find-a-customer.md
```

**Files added to the list on 25 December 2026,** with the reason for each:
- `bookings.ts`: the query that lists bookings, now shared with the read by order.
- `classification*.ts`: a changed booking also tells an open Order details window.
- `packages/module/src/index.ts`, `apps/server/src/modules*.ts`: how the server gets the module's new read.
- `customer-search-visits*.ts`: the links between merged and reopened orders already live there.
- `boot.node-configuration.test.ts`, `testing/order-venue.ts`: they prove, and use, that wiring.
- `guide/*/modules.md`: on a phone, Cancel is now Cancel booking.
- `dashboard-app.test.ts`, `orders-screen*.test.ts`, `order-reprint-dialog.test.ts`: their sample orders need the two new fields.
- `order-guest-words.test.ts`: the new words in five languages.
- `users-and-access-roles*.ts`: the help of **Manage bookings** now says it shows who booked an order's table.
- `docs/backlog/data-protection.md`: the guide does not name online guests yet.
- this plan. `scripts/shared-ui-users.test.ts` left the list: it did not change.

## 7. Pull request 3: Find a customer on the Dashboard

**3.1 The box's answer.** `POST /management-api/customers/find` with `{ text, pages }`, in a new `apps/server/src/customer-find-api.ts`. It reads in `withReadTransaction`, so it never holds the place for writing. The list gives the visits; orders go through `rowsSql` with a new `ids` filter and `orderScope`, bookings through `customerBookings`. **Without `booking.manage`, every hit on a booking's own words is left out,** so a phone number does not lead to the order either. A number typed in full comes first, then Coming up, then Past; the answer holds every row from the first to the last of the `pages` asked, fifty to a page, in one read. Each row says which detail matched. Not ready: `{ state }`. While the list is being prepared the page keeps its loading piece and asks again; after a failure it shows "Couldn't load" with Try again. A box that has handed over, or a mirror, refuses this request like any other `POST`; it gets no exemption in `read-only-exemptions.ts`.
- `customer-find-api.test.ts`: "one order is one row, whatever invoices it has"; "a seated booking joins its order"; "coming up soonest first, past latest first, the exact number before both"; "without reports, only today's and unfinished orders"; "without the bookings permission, a booking's phone finds nothing, its order included, and the answer shows no trace"; "a sale is saved while a search is open"; "a list being prepared, and a failed one, say so"; "refuses an unknown session, and says nothing typed in the log or the refusal"; "a customer with a tax number shows it under the name".

**Left by pull request 2:** `customerBookings` gains reading by booking ids and reading payments. And once the search can open one bill by either of two guests, Order details should name both bookings; today it names one.

**3.2 A booking by its id.** `GET /management-api/bookings/:id` through the same `gated` check. `routes.test.ts`: "needs the bookings permission"; "answers not found for another id".

**3.3 How the page gets Bookings.** The Dashboard may not name a module, so what a module gives it gains `customerBookings`: draw the ⋮, open a booking, draw a payment line. `contract.test.ts` and `packages/bookings/src/dashboard/index.test.ts`.

**3.4 The page.** `apps/dashboard/src/screens/find-customer-screen.ts`, `/find`, third in the sidebar. `dashboard-app.ts` has 3,982 of its 4,000 lines: at most 15 more, and never raise the cap. A press writes `/find/order/<id>` or `/find/booking/<id>`, so Back returns to the same results. The row's link is the order's or booking's own address. **One difference from the design:** a cancelled or missed booking's link is `/find/booking/<id>`, because Bookings refuses to open it. **Another:** one letter alone asks nothing here; two do.
- `find-customer-screen.test.ts`: "keeps the last results until the new ones come, and drops a late answer"; "Close returns to the same results and the same row"; "a new tab opens the visit, not an empty search"; ⋮ only on the rows the design names; the two headings only together; Show more; Try again; nothing found; Bookings off. "Never writes what was typed in the address."

**3.5 A past booking's facts**, and dates. New `packages/bookings/src/dashboard/booking-facts.ts`, 576 px wide. `formatUpcomingMinute` in `packages/shared/src/date-time.ts`: "Fri 8 Jan 21:00", "Today 21:00", the year only when a year or more away. `date-time.test.ts`, five languages.

**3.6 The way in from Bookings**: the same field, which opens the page ready to type. `bookings-screen.test.ts`.

**3.7 Words, guides, pictures.** The design's words. Guides: a new part in `sales.md`, five languages. Pictures at 390 and 1280 beside the drawings; `find-customer-screen.a11y.test.ts`.

Root guards: `dashboard-table-customisation`, `live-subscriptions`, `product-file-size`, `staff-catalogues`, `shared-ui-users`, `no-hardcoded-chrome-views`, `english-only`; also `read-only-exemptions.test.ts`. **Risks:** permissions, and reads by id (3.1, 3.2).

The watcher cleared up to 1,700 new product lines, moved lines not counted, and 1,550 test lines, and that a booked guest's name still finds the order without the bookings permission, because it is the party's name on Orders already (25 December 2026, 15:26 and 16:19).

```
Land-check:
product: 900-1800
tests: 850-1560
files:
- apps/server/src/customer-find-api*.ts
- apps/server/src/customer-search-*.ts
- apps/server/src/orders-list*.ts
- apps/server/src/order-guest*.ts
- apps/server/src/orders-api*.ts
- apps/server/src/orders-detail*.ts
- apps/server/src/party-table-names.test.ts
- apps/dashboard/src/widgets/order-guest*.ts
- apps/dashboard/src/widgets/order-detail-dialog*.ts
- apps/server/src/boot.ts
- apps/server/src/boot.customer-search.test.ts
- apps/server/src/read-only-exemptions.test.ts
- apps/server/src/guide/*/sales.md
- apps/server/test-durations.json
- packages/bookings/src/routes*.ts
- packages/bookings/src/customer-bookings*.ts
- packages/bookings/src/bookings.ts
- packages/module/src/booking-seats.ts
- packages/module/src/index.ts
- packages/bookings/src/dashboard/*.ts
- packages/bookings/src/testing/customer-bookings.ts
- packages/dashboard-kit/src/contract*.ts
- packages/dashboard-kit/src/index.ts
- packages/shared/src/date-time*.ts
- packages/shared/src/index.ts
- packages/db/src/english-only.ts
- apps/dashboard/src/access-rule.ts
- apps/dashboard/src/api/*.ts
- apps/dashboard/src/dashboard-app*.ts
- apps/dashboard/src/navigation*.ts
- apps/dashboard/src/screens/find-customer-*.ts
- apps/dashboard/src/screens/orders-screen*.ts
- apps/dashboard/src/testing/find-customer-fixture.ts
- apps/dashboard/src/widgets/order-printing.ts
- apps/dashboard/src/i18n/*.ts
- apps/dashboard/src/i18n/strings/*.ts
- scripts/dashboard-table-customisation.test.ts
- scripts/shared-ui-users.test.ts
- docs/backlog/box.md
- docs/backlog/data-protection.md
- docs/superpowers/specs/2026-12-24-a2374-find-a-customer-design.md
- docs/superpowers/plans/2026-12-24-a-a2374-find-a-customer.md
```

## 8. Pull request 4: bookings on the till

**4.1 The module's part.** `customerBookings` gains `upcoming` (still Booked, from today on, among given ids), `change` and `cancel`. Both refuse `booking.invalid_transition` unless the booking is still Booked, checked by the writing statement itself. `change` calls the shipped `updateBooking`, which does that already. `cancel` cannot call the shipped `cancelBooking`: it also closes a booking whose guests have sat down, and it wants a Dashboard session, which a till has not. So it moves only a Booked booking to Cancelled, and then refuses `booking.payments_changed` if a payment waits. That check is the shipped one with no payment named (`refuseUnlessConfirmed` in `apps/server/src/booking-advance-outcome.ts`), offered to the module as `refuseWaitingAdvances`. No money is credited here, so no session is needed. Payments already used, kept or refunded do not stop it.
- `customer-bookings.test.ts`: "refuses to change a booking whose guests have sat down"; "refuses to cancel one, and leaves the bill open"; "refuses to cancel once a deposit waits, also one paid since the window opened"; "cancels when its only deposit was refunded".

**4.2 The routes.** New `apps/server/src/till-booking-api.ts`: `GET`, `PATCH /api/bookings/:id` and `POST /api/bookings/:id/cancel`. Reading needs any signed-in person. Changing and cancelling follow the booking move: the person's session, `take-orders`, `booking.manage` or an approver's PIN, its limit on wrong PINs, everything checked again in the writing transaction. A booking at a table outside the device's zones is refused; one without a table is not. `/api/transactions` answers `upcoming` beside its rows, only on the first page and with no kind, no staff and no past date chosen.
- `till-booking-api.test.ts`: "everybody reads name, phone and note"; "without the permission, nothing changes until an approver's PIN"; "refuses a table outside the zones, now or chosen"; "changes only what was sent". Rows in `till-api.profile-actions.test.ts`, `till-api.profile-zones.test.ts`, and the walk in `till-api.session-person.test.ts`.

**4.3 The till's rows.** Bookings above the bills, day, name, "Booking · 21:00 · 4 guests", table. Coming up and Past only when both have rows. `till-find-bill-screen.test.ts`.

**4.4 The booking's window.** New `apps/till/src/widgets/found-booking-dialog.ts`: facts, payments, Change (guests, date, time, table), Cancel, and the shipped PIN window. The payment line moves to `packages/ui/src/booking-payment-line.ts`. `found-booking-dialog.test.ts`: "greys Cancel booking with a deposit and says why on a press"; "a wrong PIN keeps the changes"; "opens the PIN window only after the box refused"; "sends once".

**4.5 The name.** With Bookings on, the title, the line in More and the field on All zones say **Find a bill or booking**, also in Basque. Every sentence that names the screen says **Find a bill**: about 60 lines in English, 45 of them in the guides, and as many in each other language. Three sentences lie on fiscal paths and wait for pull request 5: two in `packages/fiscal-verifactu/src/dashboard/strings*.ts` and one in `guide/*/fiscal-filing.md`. Until then, those say "Find a bill or receipt".
- `alerts.test.ts`, `codes.test.ts`, `refund-wording.test.ts` and the others that quote it.

Root guards: `staff-catalogues`, `shared-ui-users`, `product-file-size`, `guide-links`; `till-app.ts` gets no new code. **Risks:** permission, reads and writes by id, two people changing one booking.

```
Land-check:
product: 900-1300
tests: 850-1250
files:
- packages/bookings/src/customer-bookings*.ts
- packages/bookings/src/dashboard/*.ts
- packages/module/src/booking-seats.ts
- packages/bookings/src/testing/fake-core.ts
- packages/module/src/testing/booking-advances*.ts
- apps/server/src/booking-advance-*.ts
- packages/ui/src/booking-payment-line*.ts
- packages/ui/src/i18n/*.ts
- packages/shared/src/date-time*.ts
- apps/server/src/till-booking-api*.ts
- apps/server/src/till-api.ts
- apps/server/src/till-api-deps.ts
- apps/server/src/till-api-errors.ts
- apps/server/src/till-api.profile-actions.test.ts
- apps/server/src/till-api.profile-zones.test.ts
- apps/server/src/till-api.session-person.test.ts
- apps/server/src/till-table-routes.ts
- apps/server/src/find-bill-*.ts
- apps/server/src/boot.ts
- apps/server/src/guide/*/content-and-images.md
- apps/server/src/guide/*/data-protection.md
- apps/server/src/guide/*/modules.md
- apps/server/src/guide/*/servers.md
- apps/server/src/guide/*/table-service.md
- apps/server/test-durations.json
- apps/dashboard/src/i18n/alert*.ts
- apps/till/src/api/client.ts
- apps/till/src/api/find-bill-api.ts
- apps/till/src/api/find-bill-types.ts
- apps/till/src/api/find-bill-client.test.ts
- apps/till/src/api/till-booking-*.ts
- apps/till/src/i18n/*.ts
- apps/till/src/i18n/strings/*.ts
- apps/till/src/screens/find-bill-*.ts
- apps/till/src/screens/found-bill-opening.ts
- apps/till/src/screens/till-find-bill-screen*.ts
- apps/till/src/screens/till-floor-screen*.ts
- apps/till/src/widgets/found-booking-*.ts
- apps/till/src/widgets/till-shell*.ts
- apps/till/src/widgets/give-back-*.test.ts
- apps/till/src/widgets/customer-change-screen*.ts
- apps/till/src/widgets/floor-move-booking.ts
- apps/till/src/till-app-floor-job-list.test.ts
- apps/till/src/till-app-find-bill*.test.ts
- scripts/shared-ui-users.test.ts
- apps/dashboard/src/screens/dashboard-sales-screen.test.ts
- apps/server/src/booking-advance.ts
- apps/server/src/boot.node-configuration.test.ts
- apps/server/src/floor-booking-move-api.ts
- apps/server/src/guide/*/sales.md
- apps/server/src/testing/bill-venue.ts
- apps/server/src/testing/signed-in-till.ts
- apps/server/src/till-api.setup-revision.test.ts
- apps/server/src/till-setup.ts
- apps/till/src/api/device-session-api.ts
- apps/till/src/state/find-bill-name.ts
- apps/till/src/till-app-all-zones-paging.test.ts
- apps/till/src/till-startup.ts
- apps/till/src/widgets/find-bill-dialog.ts
- apps/till/test/find-bill-fixtures.ts
- docs/developers/shared-pieces.md
- packages/bookings/src/bookings.ts
- apps/dashboard/src/i18n/strings.ts
- apps/dashboard/src/i18n/strings/users-and-access-roles*.ts
- apps/server/src/booking-advance-outcome.ts
- apps/server/src/testing/order-venue.ts
- docs/developers/design-system.md
- packages/bookings/src/errors.ts
- packages/shared/src/index.ts
- scripts/staff-catalogues.test.ts
- docs/backlog/till.md
- docs/superpowers/plans/2026-12-24-a-a2374-find-a-customer.md
```

## 9. Pull request 5: the copy of a person's data

**5.1 The file.** Lane F's building and README, for the visits a person ticked: `POST /management-api/customers/copy` with their ids. `personal_data.export` is checked before anything else and again before the file leaves. Bookings with their notes, orders, online payments, full invoices, and the receipts that were emailed, as PDFs (owner, 14:03: "yes, with receipts"). Another guest's email on the same order stays out. The old search and download routes go.
- `invoice-customer-data-api.export.test.ts`, `-data.files.test.ts`, `-data.pdfs.test.ts`: "a manager without the right gets nothing"; "a right lost while the file is made stops it"; "leaves out the other payer of a shared bill"; "holds an emailed receipt as a PDF".

**Changed while building (the watcher, 25 December 2026, up to 21:47).** The page sends whom each ticked row is for, as Find a customer said, or nobody when the row shows only a number; the file holds what belongs to that person and leaves everybody else out. The README says only that something was left out; the page names the details left out to the administrator. Limits 1,050 product and 1,300 test lines.

**5.2 Ticks on the page.** ⋮ beside the title, the dark bar, ticks that survive a new search, the red line, Sign in as an administrator. `find-customer-copy.test.ts`.

**5.3 What goes.** The button on Orders, `invoice-customer-dialog.ts` with its tests, and their words. "Find a bill" in the three places left by 4.5. Guides `staff.md` and `data-protection.md`, five languages.

Root guards: `dashboard-table-customisation`, `shared-ui-users`, `staff-catalogues`, `guide-links`; also `read-only-exemptions` and `start-full-disk`. **Risks:** a permission over personal data, reads by id.
**It touches fiscal paths, by name only:** `apps/server/src/invoice-customer-data*.ts`, `packages/fiscal-verifactu/src/dashboard/strings*.ts` and the fiscal guide page. So the gate sends it to the owner's desk. No invoice, number, chain, filing or refund changes, here or in 1 to 4.

```
Land-check:
product: 500-1050
tests: 700-1300
files:
- apps/server/src/invoice-customer-*.ts
- apps/server/src/testing/invoice-customer-fixture.ts
- apps/server/src/customer-*.ts
- apps/server/src/personal-data-readme*.ts
- apps/server/src/i18n/personal-data-readme.ts
- apps/server/src/boot.ts
- apps/server/src/boot.personal-data-export.test.ts
- apps/server/src/read-only-exemptions.test.ts
- apps/server/src/start-full-disk.e2e.test.ts
- apps/server/src/guide/*/staff.md
- apps/server/src/guide/*/data-protection.md
- apps/server/src/guide/*/fiscal-filing.md
- packages/fiscal-verifactu/src/dashboard/strings*.ts
- packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.test.ts
- apps/dashboard/src/api/*.ts
- apps/dashboard/src/dashboard-app*.ts
- apps/dashboard/src/screens/find-customer-*.ts
- apps/dashboard/src/screens/orders-screen*.ts
- apps/dashboard/src/widgets/invoice-customer-dialog*.ts
- apps/dashboard/src/i18n/*.ts
- apps/dashboard/src/i18n/strings/*.ts
- docs/developers/conventions-data.md
- scripts/dashboard-table-customisation.test.ts
- scripts/shared-ui-users.test.ts
- apps/dashboard/src/testing/find-customer-fixture.ts
- apps/dashboard/src/widgets/count-text.ts
- apps/dashboard/test-durations.json
- apps/server/src/boot.mirror.test.ts
- apps/server/src/boot.node-configuration.test.ts
- apps/server/src/errors.ts
- apps/server/src/i18n/personal-data-readme.test.ts
- apps/server/src/personal-data-export-api.ts
- apps/server/src/tax-office-export.ts
- apps/server/src/testing/customer-copy.ts
- apps/server/test-durations.json
- docs/backlog/data-protection.md
- docs/backlog/dependencies.md
- docs/developers/shared-pieces.md
- packages/country-packs/src/invoice-tax-number.test.ts
- packages/country-packs/src/invoice-tax-number.ts
- scripts/dashboard-client-split.json
- docs/superpowers/plans/2026-12-24-a-a2374-find-a-customer.md
- apps/dashboard/src/widgets/title-row.ts
- docs/compliance/asesor-questions.md
- docs/superpowers/plans/2026-10-24-a980-data-protection-build.md
- docs/superpowers/specs/2026-12-24-a2374-find-a-customer-design.md
- scripts/staff-catalogues.test.ts
```

**In all five:** the guide pages (`.md`) are not counted as product. The design's "Design rule change" texts for each part go in its pull request as `Design rule change:`; lane P alone edits DESIGN.md. The design numbers its parts otherwise: its 2 is here 1, its 3 is split over 2 and 3. The backlog entry changes in a docs-only commit after each landing. Each ends with `/finish-branch` and, for its screens, lane P.

## 10. Not proven

- **The whole answer's time** with the product's own code, on this Mac or on a real box. Task 1.10 settles the first. The spare box should be tried once before the first restaurant.
- **Several years of trade.** After five years as busy as mine, 316 orders a day, the list took 202 MB, 30 s to build after each start, and up to 0.75 s for a very common word. A new restaurant starts with none of that. If it is too much for a small box one day, the list can hold the last three years only.
- **A change saved outside the usual transaction** is reported with the next one (read in the feed's own comments, not run). Until then the list has the old words.
- **While the list is being prepared or has failed,** typing looks at Today only, as on main. Somebody who chooses Any date then waits 1 to 4 s, as today.
- **Two bills split from one table:** a booking's phone finds the bill it was seated on, and the bills made from it by reopening; its name finds every bill of the party.

## 11. Questions for the watcher

1. **Tell the owner that Orders and Invoices keep today's search.** He approved a design that said they share the list. One sentence for him: "Searching by a guest's name, phone or email works on Find a customer and on the till, not in the search boxes of Orders and Invoices, which stay as they are." Recommended: yes.
2. **Only the start of a number finds it on the till:** "1187" finds order 1187, and first; "118" finds it too, but "187" no longer does. Today any part of a number matches. Recommended: accept it; the guide says so.
3. **"1,000+" for very common words.** Without it, "terrace" took 434 ms, and 677 ms with one zone, instead of 116 and 185. Recommended: yes, and lane P looks at it in 1.
4. **The bold line shows the table and the grey line the guest** (task 1.8), for every named party, not only for a booking. Recommended: yes, and lane P sees it in 1.
5. **Three old names of the screen stay until 5** (task 4.5), so that 4 does not go to the owner only for a word. Recommended: yes.
6. **Lane F's pull requests:** close #6958 with 1 and #7003 with 5. Recommended: yes, and tell lane F now that neither is to be rebased.
7. **Five pull requests.** Only 5 changes files on the fiscal paths, by name only, so only 5 goes to the owner's desk. Recommended: yes.

## 12. Standing questions

1. **Should it exist?** The owner asked for it, twice. Today a booking cannot be searched and an online order cannot be found by name.
2. **Its true size:** about 3,900 to 5,500 product lines in five parts, about 670 of them moved, and 3,700 to 5,400 of tests. Lane F's branch, 4,121 added lines, does not land as well.
3. **Who approved it?** The owner, the drawings and the till's bookings, 17:37. The watcher cleared the plan, 24 December, 18:58.
4. **Left behind?** No. The scratch folder, its containers and its volume are deleted.
5. **Does it exist already?** Partly, and it is used: section 1.
