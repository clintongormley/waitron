> **A1612, 17 December 2026.** See `recoveryBinding` in `apps/setup/src/screens/recovery-entry.ts` for the event ID and [hour recovery](../../operations/hour-recovery.md) for the current clock checks.

> **A1207, 29 October 2026:** the 'strictly later than every name it knows' rule and the backup's time floor are retired; a name is refused when its minute is already in use, or while the box's clock is behind this attempt's own pick, and a minute in use gets new words (the 'a later minute is already in use' words remain only for a clock behind the attempt's own pick) ([A1207 plan](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/plans/2026-10-29-a1207-minute-not-in-database.md), Q4).
>
> **A1207, 30 October 2026:** a setup or restore whose minute is taken now waits with one countdown and checks again by itself, instead of the refusal with "carry on from" ([A1207 plan](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/plans/2026-10-29-a1207-minute-not-in-database.md), Part 1b).
>
> **A1385, 7 November 2026:** an attempt whose own pick turns up taken is called a fault in Waitron ([A1385 plan](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/plans/2026-11-06-a1385-series-name-leftovers.md)).

> **A1466, 10 November 2026:** neither page has Make the series or Check again. After the details tick (setup), or the key, both statements and the "These details are correct." tick (restore), the person presses **Proceed** (the handover start takes the details tick alone); the page then compares the clocks and makes the invoice series by itself, through any wait. Items 4, 8 and 10 below describe the earlier behaviour ([A1466 plan](https://github.com/clintongormley/waitron/blob/465e5915389b464a5d6f34937b02f777a0305ec0/docs/superpowers/plans/2026-11-09-a1466-series-made-by-themselves.md)).

> **A2371, 24 December 2026:** a first setup's wait now counts from when its setup page was last
> opened, so nothing may be left of it, and a later opening or a server restart can move a recorded
> wait's end. The wait
> of a restore and a conflict switch is unchanged. For a first setup only, this replaces items 7 and
> 11 of the slice 4a list below and §6.7's rule 2.

> **A947 slice 3a, 1 November 2026:** each box's own state now lives in its `node.db`, and the
> owner answered yes to both of the slice's questions on 31 October: the box's role is saved a
> moment after the switch's other saves (so §6.3 step 2's role flip is no longer in the same
> transaction), and a spare checks the main box's certificate fingerprint before it receives the
> venue's keys ([slice 3a plan](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/plans/2026-10-31-a947-3a-node-db.md)).

> **A1018, 2 November 2026: what the simple handover changes here.** The
> [A1018 design](2026-10-23-a1018-simple-handover-design.md) (owner-approved 24 October) and its
> [build plan](../plans/2026-11-02-a1018-handover-build.md) amend six parts of this design. The
> sections not named here stand. Slice numbers below are the build plan's.
>
> - **§6.3 (what the spare does):** step 1 keeps "stop following, apply, verify, then check the
>   person". Step 2's promotion now runs only after the A1018 emergency declaration is recorded in
>   the spare's `node.db` (Slice 7); the declaration's audit fields are the plan's "Emergency
>   declaration" format. Step 3's "starts filing … the old main box's records that reached it" is
>   unchanged and now explicitly sole: the old box never files again. The minute name is the next
>   free one, as §6.5 already says for a switch (the plan's Q2 default; 2026-11-02: the owner chose it).
> - **§6.4 (the hand-over):** replaced by A1018's controlled handover: a stepdown that is saved and
>   survives a reboot, a final copy compared against a signed indicator (a small signed summary of
>   the old box's final state), the spare's saved acceptance, the old box's relinquishment, then
>   activation, whose approval records "relinquished", not "offline" (Slices 2, 4, 5a and 5). "Waits
>   until its copy holds exactly that change" is replaced by the indicator's snapshot digest. A lost
>   answer never lets the old box resume.
> - **§7 item 1:** the boot check asks every other box the chart lists that finished joining, by a
>   signed query, and a till hands over a newer chart (Slice 3). «Seguir sin el equipo de reserva»
>   must name the other box and confirm it is switched off and that no other recovery is running,
>   and is refused when this box's `node.db` holds a handover (A1018 design §4, point 1).
>   A1018 Slice 3, 2026-11-03: built as «Seguir como equipo principal» ("Carry on as the main
>   box"), for a person holding `node.promote` (an administrator).
> - **§7.1 (the tail):** fiscal-only. The batch carries tax records, their chain and filing rows,
>   `envio_flujo`, every AEAT answer and every unanswered send — never sales, orders, payments,
>   cash, stock or printing rows, which stay in the returning box's archive. The topology design's
>   "`ledger` tables only" tail no longer applies to A947. Kept: the full-state batch, the frozen
>   sender, identical retries, the per-chain pause while a batch applies, a filing case where two
>   finished states disagree, and the rule that the receiver files and the sender files nothing.
>   The S2 re-run (5b) is amended to the fiscal-only batch, with a third control: a batch cut back
>   to missing records only (Slice 9). Records the spare never saw are kept in a separate store and
>   filed from there, sharing the drain's AEAT wait and chain order (Slice 11).
> - **§7.2 (becoming the spare):** check 1 is A1018's return receipt, for a controlled handover too
>   (its batch holds no records). Check 3's archive keeps every non-fiscal row. The archive is
>   **not** deleted after 90 days while any reconciliation item or filing case naming one of its
>   records is open, and retention otherwise follows A664's policy (A1018 design §5). The
>   manager's override still reaches check 2 only.
> - **§11:** 4e → Slices 2, 4, 5a, 5 and 6; 5a → Slice 3; 5b → Slice 9; 5c → Slices 10 and 11;
>   5d → Slice 13. 4b keeps "stop following" and the in-memory passkey challenge, and calls Slice
>   7's declaration and activation. A764's collection owner, which §6.3 left to the switch slice, is
>   Slice 4b. 3b, 3c, 4c, 4d and 5e are unchanged.

> **A947 slice 3b, 4 November 2026 (updated for the build plan's revision 3):** the
> [slice 3b plan](../plans/2026-11-04-a947-3b-spare-hosts-store.md) cuts 3b into eight pull
> requests. Two are FISCAL and landed by the owner: 3b-G (the start steps that decide whether a box
> files — what the start check trusts, how the boot reconcile reaches a peer, and a refusal to start
> for a box that lost its `node.db`) and 3b-F (a venue that files with Veri*Factu can add a spare;
> owner question Q1). The plan departs from this text in twelve places, each with its reason in the
> plan's "Departures from the approved design":
>
> 1. §11 says 3b is "Not fiscal": it has the two owner-landed pull requests above.
> 2. §4 item 5: each box's own name is `box-<id>.waitron.local`, not `equipo-<id>` (English-only code).
> 3. §3: the server carries the TLS between the boxes; versitygw and Litestream speak only on loopback.
> 4. §3: the store also requires the main box's client certificate, not only the pair's access key.
> 5. §4 item 5: `waitron.local` is also answered by a box waiting to sell, and by a box in setup mode
>    while no other box answers it. This was listed in the plan's departures table, was not put to
>    the owner, and was cleared by the campaign watcher on 2026-11-10.
> 6. The exposed-mirror guard is retired: a mirror listens on the venue's network with a listed
>    surface, and accepts promotion only from its own screen until 4c (the A947 4b plan, 2026-11-14, did not lift it).
> 7. A box that lost its `node.db` refuses to start rather than start as a selling box.
> 8. §4 item 1: no key ring rotation while a spare holds the ring; a spare that finished joining
>    cannot be removed in this version, so its venue does not rotate.
> 9. Resetting a box that joined another removes that venue's authority and key ring.
> 10. §11: the owner measures the first full copy after 3b's pull requests land.
> 11. §11's "every slice adds its step to the stream loop test": 3b-6's two-box steps run in their
>     own test file on a venue without Veri*Factu; the stream loop's Veri*Factu box gains its spare
>     steps in 3b-F.
> 12. One spare per venue in 3b: a second join is refused while one is joined.
>
> Only the first awaits an owner's answer (Q1); the plan states the rest so the owner can refuse
> any of them.

# A947 — Go-live on two local boxes: a spare box that takes over

**Date:** 2026-10-21, revised twice the same day for the owner's answers, amended 2026-10-22.
**Status:** design; all four questions and the owner's two follow-ups of about 22:25 answered
(§12); the owner approved the second revision on 2026-10-22 at about 02:40, and the amendment below
adds the owner's direction of about 03:12. Slice 4a is built on the branch
`feat/a947-4a-minute-names` (decisions made while building it are listed below); nothing else in
it is built.
**Item:** A947. **Refreshes:** the
[topology design](2026-09-16-sqlite-litestream-topology-design.md) §4.4 (on-prem primary → on-prem
mirror), §5 (promotion, return, tail shipper, split brain), §6 (trust and fencing) and §11 (build
order, slices 3–5). Where this document and that one differ, this one is newer; that one is not
rewritten, and carries a dated pointer here.

**Mock-ups:** removed from the repository on 2026-11-02.

> **Decisions made while building slice 4a (2026-10-22).** Where slice 4a's code does more, or
> other, than the text below says, it is recorded here and the text below is narrowed to match:
>
> 1. **A clock a little behind a backup's floor waits rather than being refused** (§6.7, "The extra
>    check", item 1). The name is the first minute that begins at or after the floor — the
>    backup's newest record, its creation time, or the minute after its newest name — and the
>    90-to-150-second wait, whichever is later. When that minute begins at most 150 seconds ahead
>    of the box's clock the box waits for it; further ahead it refuses `minute_not_later` with the
>    minute as `allowedFromMs`. It never takes a minute that begins before the floor.
>    Tests: `packages/fiscal-verifactu/src/hour-selection.test.ts`, "a backup floor at %s rounds up
>    to a minute start: %s" (a floor at 09:01:59 waits until 09:02:00; one at 09:02:10.5 is
>    refused, allowed from 09:03:00) — run as a re-registration with an activation row's time, not
>    a restore's backup floor; it covers a restore because both go through the same target
>    arithmetic (`packages/fiscal-verifactu/src/hour-selection.ts`, `earliestMs` and `targetMs`),
>    and no restore case waits for a floor within 150 seconds;
>    `apps/server/src/hour-recovery-host.test.ts`, "a backup's own floors" (a restore refused for a
>    floor days ahead, and one waiting once past both).
> 2. **Only taking the name needs the page's own comparison.** The reads that carry no comparison
>    id — the preview, prepare and resume — use this box's newest clock reading that itself admits
>    a name and is no more than 30 seconds old; a select must name its comparison.
>    Tests: `packages/fiscal-verifactu/src/hour-setup-clock.test.ts`, "a read with no comparison id
>    uses the newest reading that admits a name" and "a read with no comparison id does not use a
>    passing reading older than thirty seconds"; `hour-selection.test.ts`, "refuses a select that
>    names no clock comparison".
> 3. **A restore checks its backup once, and the newest page wins.** The page uploads the backup
>    once (`POST /setup-api/recovery/stage`) and the clock requests that follow carry only the
>    staged copy's id. A newer restore page's upload that passes its check replaces the staged copy,
>    and the older page's id is then refused until the server restarts (it remembers the last 64
>    replaced ids). An id the box no longer holds — after a restart, an
>    unused hour or a discard — is answered `restore.staged_copy_missing` instead, and the page
>    uploads again under the same restore event. A reloaded restore page starts a new 90-to-150-second
>    wait, because the setup app makes a new restore event id each time it builds the page
>    (`apps/setup/src/screens/recovery-allocation.ts`, `eventId: crypto.randomUUID()`) and waits are
>    kept per event (`packages/fiscal-verifactu/src/hour-selection.ts`, `sameEvent`).
>    Tests: `apps/server/src/hour-recovery-staged.test.ts`, "lets the newest restore event's checked
>    upload replace the copy, and keeps it when an upload fails its check" and "refuses a staged id
>    from another restore event, and answers a copy it no longer holds as missing";
>    `apps/setup/src/screens/recovery-copy.test.ts`, "uploads again under the same restore event
>    when the box no longer holds the staged copy". No test reloads a restore page end to end.
> 4. **When each page explains a clock refusal.** On the restore page, pressing «Comparar relojes»
>    / "Compare clocks" and getting a refusal shows the restore row's explanation (§6.5 tables);
>    for no second clock it also starts the quiet 15-second re-check, and for clocks that differ it
>    waits for «Comprobar otra vez». The setup page compares clocks by itself when it opens, and
>    shows no explanation and retries nothing until **Make the series** is pressed.
>    Tests: `packages/fiscal-verifactu/src/setup/recovery-hour.browser.test.ts`, "Compare clocks
>    with no second clock explains the wait and checks again by itself" and "Compare clocks with
>    clocks that differ explains the refusal, not a failure";
>    `packages/fiscal-verifactu/src/setup/first-hour.browser.test.ts`, "a preview refused for %s on
>    load shows the readings with no failure and no explanation".
> 5. **The setup and restore pages' refusal for a later minute in use** (`minute_not_later`), which
>    §6.5 words only for the switch dialog: «Todavía no se pueden crear las series: ya se usó un
>    minuto posterior a la hora de este equipo. Podrás seguir a partir de las 22:04.» / "The series
>    cannot be made yet: a later minute is already in use. You can carry on from 22:04." — «se
>    pueden», agreeing with «las series». Tests: `first-hour.browser.test.ts`, "says in Spanish that
>    the series cannot be made yet, with the plural verb"; `recovery-hour.browser.test.ts`, "says in
>    Spanish that the series cannot be made yet".
> 6. **The stream loop test gains no step in slice 4a**, though §11's preamble asks each slice for
>    one. Its two boxes take fixed test names, not minute names: box A through a fixture
>    (`applyAllocatedTestVenue`, name `S000001`), box B, rebuilt from the bucket, through the paper
>    path (`apps/server/src/testing/stream-loop-scenario.ts:470`,
>    `createPaperAllocationPreparation`, name `P000042`). No test checks this;
>    `git diff --stat origin/main...HEAD` over `apps/server/src/stream-loop.e2e.test.ts` and that
>    scenario file printed nothing.
> 7. **A recorded wait lapses 60 seconds after it is due; a later request starts a fresh
>    90-to-150-second wait** (`hour-selection.ts`, `WAIT_REUSE_MS`). So a select made hours after
>    its wait never takes a name without its own 90 seconds.
>    Tests: `hour-selection.test.ts`, "a select more than a minute after its wait's target starts a
>    new wait" (59 seconds past the target takes the name; an hour past waits again);
>    `initial-hour-setup.test.ts`, "a terminal run more than a minute after its wait's target waits
>    again" (60.001 seconds past waits again).
> 8. **A wait spends no password; only taking the name does** (the setup page). Each request of a
>    press checks the owner's password grant, and only the one that takes the name spends it, so
>    the page asks for the password once across the press, its waits and the name.
>    Tests: `packages/provisioning/src/first-setup-preparation.test.ts`, "keeps one password grant
>    through every wait and spends it only on taking the name" and "refuses a wait with a garbage
>    grant and records no wait"; `apps/setup/src/first-setup-session.test.ts`, "asks for the
>    password once across two waiting answers and the taken name".
> 9. **A browser counts as the box by its source address**: loopback, or any address one of the
>    box's interfaces holds, Docker bridges included (`apps/server/src/request-from-box.ts`,
>    `addressIsBox`). Its clock is then never the second clock. So a kiosk browser in a container on
>    a Docker bridge, or a browser on a host running the server under a bridge network or Docker
>    Desktop, would count as another device (§13); the box runs with the host's network
>    (`deploy/compose.yml:17`), where the rule holds.
>    Tests: `apps/server/src/request-from-box.test.ts`, "counts %s as the box itself" and "counts %s
>    as another device"; `hour-setup-clock.test.ts`, "a browser on the box itself is never the
>    second clock". No test runs a browser in a container.
> 10. **With no second clock, the page checks again every 15 seconds by itself**, and carries on
>     once a second clock appears; a re-check that again finds none keeps the 15-second rhythm
>     (`setup/clock-wait.ts`, `createSecondClockPoll`; renamed `createRecheckPoll` on 2026-10-30). On the setup page this starts only once
>     **Make the series** is pressed (item 4).
>     Tests: `first-hour.browser.test.ts` and `recovery-hour.browser.test.ts`, each "with no second
>     clock it explains itself and carries on when the internet arrives" and "a missing second
>     clock reported by the server starts the 15-second check"; `recovery-hour.browser.test.ts`,
>     "keeps the 15-second rhythm when a re-check again finds no second clock".
> 11. **The 90-to-150-second wait at a setup or restore counts from the box's reading at the first
>     select**, not from the comparison's; later selects keep the target that select stored. The
>     select reads the box's clock afresh: it must come after the comparison's reading on the box's
>     steady clock (else `clock_stale`) and match its wall-clock change to within a second (else
>     `clock_corrected`), so its wall time can be up to a second earlier than the comparison's.
>     Tests: `hour-setup-clock.test.ts`, "projects surviving observations forward before selecting
>     after an hour boundary" (the select uses a box reading 2 seconds after the comparison's) and
>     "a forward clock correction invalidates a reading"; `hour-selection.test.ts`, "setup checked
>     at %s waits until %s" and "a restart keeps the recorded target". The two bounds were tried by
>     a throwaway probe of `createSetupHourClock` (2026-10-22): the wall clock stepped back
>     900 ms was accepted, 1001 ms refused `clock_corrected`, the steady clock 1 ms back refused
>     `clock_stale`.
> 12. **The command-line setup prints the time to come back instead of counting down**: "Continues
>     at <time>; run the command again within a minute after that time (later, it waits again).",
>     then exits with status 1. Run again inside that minute, it takes the name, asking nothing.
>     Tests: `initial-hour-setup.test.ts`, "the terminal asks nothing, prints why it waits and until
>     when, and keeps the wait" and "the terminal run again after its wait's target selects that
>     minute's name, asking nothing"; `packages/provisioning/src/cli-first-setup.test.ts`, "the
>     venue command claims ownership, retains its settle wait and says why and until when, before
>     any venue write".
> 13. **The `hour-*` file names and identifiers, and the stored `source: "hour"` label, are kept for
>     now.** The rename is the backlog's fiscal entry "Rename the `hour-*` names to minute names".
>     No test checks this; it is a naming choice.

> **Amendment 2026-10-22 — every clock wait explains itself, with a countdown.** The owner, at
> about 03:12: "But explain that on the screen and provide a countdown for the user to see." What
> changed:
>
> - **§6.5, a new rule, "Every wait explains itself"**: wherever a box waits instead of taking a
>   name — the 90 to 150 seconds after the clock check at a setup or a restore (§6.7), a switch
>   waiting for the next minute (§6.2), and a box with no second clock yet — the screen the person
>   is looking at says why (the time has to be confirmed so that no invoice series is ever
>   repeated), what to do if anything, and a live countdown to when it goes ahead; a wait with no
>   fixed end says what will end it instead. The texts, in English and Spanish, and which slice
>   builds which screen: 4a the setup page and the restore page, 4c the switch dialog, 4d the
>   spare's switch page. Mock-up 8.
> - **Said plainly** (§6.5, clock rule 1): the visiting device's clock — a phone's, a till's, a
>   laptop's — is compared automatically, as the page's own reading; nobody types a time. The
>   owner's direction of about 03:05, to ask the person for the time when the only screen is the
>   box's own, was **withdrawn by the owner at about 03:10** ("it is probably safer to not ask the
>   user but to wait instead, as you have already designed it"): the box's own screen never counts
>   as the second clock, and nobody is asked to type a time there either.
> - **§11** slices 4a, 4c and 4d name the screens; §13 and the provenance table gain a line each.
>   Nothing else the owner approved changes.
> - **After the plan's review and its claim check, the same day**: each page's what-to-do names
>   only a way that works on that page today. A setup can be carried on from a phone with the
>   setup password (the server's recovery path moves the attempt to the new browser — run by the
>   claim check on a real server), so the setup page says so; a restore page names a device "that
>   has the backup". The owner's 03:12 example of what to do — "open this page from a phone or a
>   till, or connect the box to the internet" — is used where it works, on the no-second-clock
>   wait. The approved clock refusal's «…o corrige la que esté mal» ("or correct the one that is
>   wrong") asked for a correction nobody can make on the box (§13); it becomes «Prueba desde otro
>   móvil o caja. Si siguen sin coincidir, puede que la hora del equipo esté mal: pide ayuda.»,
>   because neither of the owner's two suggestions clears a disagreement under the 30-second rule
>   (a wrong phone still disagrees when the internet arrives; a wrong box disagrees with the
>   internet too). **An FYI to the owner**, not a question: his 03:12 wording was first moved onto
>   the refusal, and is now back on the wait it was written for. §13 gains a line on browsers that
>   reach the box through a Docker bridge.
>
> **Second revision 2026-10-21 — the owner's answers of about 22:25.** What changed, section by
> section. (An "installation code" is the short name a box's invoices carry, such as the `0CZZW`
> in `A-0CZZW/1`; AEAT, the tax agency, receives it as the installation number. A box "takes a
> name" — the code calls it an allocation — at setup, at a switch and the other moments listed
> below. The "recovery sheet" is the page printed at setup that holds a box's recovery key. A
> "floor" is a check that stops a box taking a name earlier than one it should know about.)
>
> - **§6.5, one name form for everything.** Every installation code is now **five symbols that
>   count the minutes since 1 January 2026, in UTC** (world time; Madrid is two hours ahead in
>   summer) — at first setup, at a switch, a hand-over, a restore, a re-registration and at A993's
>   automatic change. The first revision's hour code with a minute added (`06XV-40`), used only
>   for switches, is gone, and so is its comparison of two forms. Five symbols last until October
>   2089 (worked out in §6.5). The worked example now reads `A-0CZZW/1` and `A-0D00B/1`. A second
>   name in the same minute waits for the next minute — under a minute when the clocks agree, as
>   they normally do; 150 seconds is the worst the clock check allows, a departure from goal 2's
>   "at most the next minute".
> - **The clock check is tightened from 120 to 30 seconds, and nobody can click past it**
>   (§6.5), every time a box takes a name: a second clock from another device or the internet is
>   required, and a box clock more than 30 seconds behind **or ahead** of it is refused. A name now
>   lasts a minute, not an hour; and a test showed that a name taken by a fast clock is taken again
>   later by a box whose clock is right. **My call**, following lane A's decision after the review.
>   The cost, said plainly in §6.5: when two clocks disagree by more than 30 seconds nothing takes a
>   name until one is put right — a drifted spare cannot be switched to, a drifted till blocks a
>   right box, and a drifting main box goes unseen without a new alert — so every box now watches
>   its clock against the others and warns early; correcting a clock with no internet and no
>   terminal is an open point (§13).
> - **The setup question "Has anyone set up a Waitron box for this business in the last hour?"
>   goes**, from setup, from the restore form and from the switch (§6.2, §6.5); the build slice
>   says where it lives today.
> - **§6.7, the recovery sheet no longer carries the installation code, and the restore form
>   stops asking for it.** The sheet keeps the box's recovery key only, printed once per box; a
>   new series asks for no reprint. The first revision's "print the new sheet" prompt after a
>   switch is gone (§6.5, slice 4c).
> - **The owner's condition, "prove it" — run as a test, and not yet met** (§6.7). The run is
>   against the part of today's code that picks the name, with its demand for a typed code taken
>   out, as slice 4a would leave it (today's form cannot leave the code out: it refuses an empty
>   one). It **does not refuse**: once a person confirms past the clock warning it took a name
>   earlier than one already used; Thursday's sheet, which carries the old main box's own code, did
>   not stop it; and a restore in the same hour as a name it could not see took that very name, even
>   with both clocks right — because today's names change only once an hour, a case that goes away
>   with a name per minute. So this revision adds a floor: the clock rule above, and, for a setup or
>   a restore — the two that cannot see every name already used — a wait of 90 to 150 seconds before
>   the name is taken, checked by a sweep of clock errors; a till, phone or internet clock more than
>   15 seconds wrong can still lead to a repeat, and that is disclosed. **That the new rules refuse is not proven yet** _(2026-10-22: slice 4a added that test, `packages/fiscal-verifactu/src/minute-selection-unknown-name.test.ts`.)_: the proof is slice 4a's
>   committed test, and slice 4a takes the code off the sheet and the form only if that test passes
>   in the same pull request.
> - **Things found against B3, the USB installer design, and A993.** B3 runs a first setup on the
>   box's own screen, whose browser shares the box's clock and does not count as a second clock — so
>   a first setup there with no internet is refused unless a phone or till on the venue's network
>   opens the setup page too; the same holds for a switch started on the spare's own screen (§6.5,
>   §6.6, §13). A993's automatic change at start-up would then sell nothing until a second clock
>   exists, which at a one-box venue with no internet means a phone opening a page before the first
>   sale — an outside dependency that blocks a sale, which CLAUDE.md §5 forbids; A940's revision has
>   to decide it (§13). And B3 §7.5 puts the disk's recovery key on the same recovery sheet
>   and prints «Guarda esta hoja aunque otra la sustituya», which assumes later sheets; this
>   revision's "one sheet per box, no reprint" leaves that wording to B3's next revision (§6.7).
> - **Slice 4a** (§11) is now "the five-symbol minute name": its own fiscal pull request, which the
>   owner lands, **before** the switch slices; it lists every place in the code the change
>   touches, by file and line, and amends CLAUDE.md §5's "does not mint an installation number from
>   its clock" sentence.
> - **Mock-ups 2 and 6 redrawn**, with the five-symbol names, and 6 gains the old-backup restore.
>   `question.txt` asks one question: approve this second revision?
>
> **Revision 2026-10-21 — the owner's answers.** What changed, section by section:
>
> - **Question 1 (who switches): a manager, from any till** — as recommended. The owner then
>   added: "For the failover we can't wait one hour. We need to have an emergency suffix or prefix
>   to enable going live immediately." The first revision answered with an hour code plus the
>   minute for switches only; **the second revision replaces that with one five-symbol minute name
>   for every series** (§6.5). It touches invoice series, so it is its own fiscal slice, **4a**,
>   which the owner lands. The old "one case makes the venue wait" paragraph is gone.
> - **Question 2 (the proof at the switch): the manager's passkey, or password plus authenticator
>   code when one is enrolled** — the dashboard's sign-in, asked the same way on a till. The switch
>   no longer asks for the recovery sheet's installation code or the emergency (break-glass) key.
>   **§6.2** and mock-up 2 are rewritten; §6.2 says how this meets W41s's "fresh administrator
>   re-authentication".
> - **The owner's point that the counter till dies with the main box.** New **§6.6**: any device,
>   even one that has reloaded, reaches the switch — each box gets its own name under
>   `waitron.local`, the spare answers the venue's name with only its switch page while the main
>   box is silent, and a QR label on each box opens that page. It solves the two passkey traps (a
>   passkey works only under the name it was registered for; a phone passkey used at a till needs
>   the internet) and says what works with no internet. New slice **4d**; new mock-up 7. While
>   checking it, a defect in today's code turned up: both boxes put the same address,
>   `https://waitron.local`, in the membership chart, so a till's router sees one server, not two
>   (§2).
> - **"Do we need the recovery key for anything?"** New **§6.7** answers it. The answer the
>   watcher gave is half right and is corrected there: the recovery sheet plays no part in getting
>   back in when nobody can sign in.
> - **Question 3 (the returning main box): it hands over and becomes the spare by itself, but
>   only after three checks** — the new main box holds every handed-over record (count and
>   fingerprint), the new main box is healthy, and the returning box has archived its own
>   database. **§7.2** is rewritten; mock-up 4 is redrawn; new slice **5d**.
> - **Question 4 (a spare for every venue?): a choice** — as recommended (§4, §9).
> - **Slices** (§11): slice 4 now has five pull requests (4a the series name, 4b promotion
>   from a followed copy, 4c the screens, 4d reaching the switch, 4e the hand-over); slice 5 has
>   five (5d becoming the spare by itself, 5e copy-up).
> - New mock-ups 6 (the Friday worked example) and 7 (reaching the switch); mock-ups 2 and 4
>   redrawn; mock-up 5 stays as question 1 was asked.

---

## 0. Why this exists

The owner, on 2026-10-21 at about 08:25, asked whether the first venue can go live on one box:

> "For go live I want one box with failover to another local box. Shortly thereafter I want to add
> cloud, also the ability to run the main server in cloud from the outset. We need to get the
> necessary infrastructure in cloud built to support this and other services."

That replaces the September goal of a standalone box first, and the backlog line that accepted one
box with no failover "for exactly as long as Waitron is pre-production"
(`docs/backlog/replication-cloud.md`, "Replication, membership & failover — residuals"; updated in
this change).

So the go-live venue has **two boxes on site**. One sells — the **main box**. The other keeps a copy
of everything the main box writes, about a second behind, and does nothing else — the **spare box**.
When the main box dies in the middle of a dinner service, a manager switches the venue to the spare
box from any till, and the venue keeps selling with no internet. When the old main box comes back,
it hands over the sales the spare never saw, checks that the new main box has them and is healthy,
and becomes the new spare by itself.

"Main box" and "spare box" are the names staff and managers see. The code's words are primary and
mirror (`deployment mode`, `apps/server/src/promote.ts`); this document uses the staff words except
where it names code.

## 1. Goals, non-goals, anti-goals

**Goals.**

1. A venue with two boxes keeps selling when either box dies, with **no internet at all**.
2. Switching to the spare takes **one manager, at any till, in under two minutes**, during service —
   and **never waits for the next clock hour** (owner, 2026-10-21): normally at most for the next
   minute, when another name was already taken in this one; 150 seconds at the very worst the clock
   check allows (§6.5) — a departure named in §12.
3. Open tables survive the switch: an open bill on table 4 is still open on the spare.
4. Nothing is filed with AEAT twice, no invoice number is reused, and no chain forks — the fiscal
   rules of CLAUDE.md §5 and the W41s recovery contract hold unchanged.
5. A sale the main box took in its last second, which never reached the spare, is not lost: it is
   handed over when the old main box returns.
6. Adding the spare box needs **no internet** either (owner, 2026-10-02: "Adding a mirror while the
   internet is down").
7. The pieces are the ones the Cloud topologies will reuse, so a Cloud standby and a Cloud-hosted
   main server are the next step, not a rebuild (§10).

**Non-goals for go-live.**

- Cloud anything: a Cloud standby, a Cloud-hosted main server, Cloud promotion. They come next
  (§10); lane D's D88 designs the Cloud side in parallel.
- Switching automatically with nobody deciding (the owner chose a manager, question 1).
- Three or more boxes. The membership chart allows up to eight machines (`MAX_NODES`,
  `packages/membership/src/verify.ts`), but go-live needs two, and every rule here is written for
  two.
- Merging two divergent sets of open tables after a split brain (shelved since 2026-09-16, topology
  §5.3).

**Anti-goals — it fails even if it "works" when:**

- a switch can leave **two boxes selling at once** without somebody having been told, in plain words,
  that they are about to cause it;
- staff need a terminal, a laptop or a phone call to us to switch;
- adding the spare **silently stops** a backup the venue already had (the owner's bucket stream);
- the switch needs something the manager on shift cannot have to hand at 21:40 — which is why it
  asks only for the manager's own sign-in, never a sheet kept in an office (question 2);
- a device that has reloaded its page, or lost the box it was attached to, **cannot find the
  switch** (§6.6).

## 2. What exists today, and what is missing

Read from the tree on 2026-10-21 (A947's research; every pointer is a file this design builds on):

- **Promotion code exists.** `promoteMirrorToPrimary` (`apps/server/src/promote.ts`) takes an
  operator's fence attestation (`promotion.fence_not_attested`), refuses a node its own document
  marks fenced (`promotion.node_fenced`), runs each module's `provisioning.standby.activate` seat,
  checks the standard and full series, and commits the role flip and a new membership document in
  one transaction. A manager route calls it (`apps/server/src/promote-api.ts`). That route takes a
  person's id, password and an authenticator code, or an emergency "break-glass" key instead
  (`promote-api.ts:105-113`; break-glass first at `:147-150`); the code is asked only of a person
  who has one enrolled (`packages/identity/src/manager-login.ts:105-107`); it needs `node.promote`
  (`promote-api.ts:169`) and ends the session it opened (`:171`). It accepts no passkey.
- **Joining exists, but copies no data.** A spare fetches a bundle from the main box
  (`POST /management-api/mirror-bundle`, `apps/server/src/mirror-bundle-api.ts`; the fetch logs in
  with a password, and an authenticator code when the person has one,
  `apps/server/src/mirror-bundle-fetch.ts`). The bundle carries identity and setup only: the
  spare's node id, the tenant, the box certificate authority's **public** certificate (`ca.crt`; the
  bundle reads only `caCertPath`, so the private `ca.key` stays behind), the relay address, the account
  key, each module's dormant standby state, and module overrides (`apps/server/src/mirror-bundle.ts`).
  Under hour-coded series the fiscal module's standby state carries **no series**: the bundle
  refuses one (`series === "on-activation"`, `mirror-bundle.ts`), and the spare is held dormant
  (`packages/fiscal-verifactu/src/hour-dormant-standby.ts`). Because no rows follow, a joined box
  stays in adoption-pending for good (`apps/server/src/finish-adoption.ts`, "PendingAdoption").
- **The stream exists, to S3 only.** Slice 2 streams the main box's `venue.db` with Litestream 0.5.17
  to an owner's S3-compatible bucket: generations named `gen-<term>-<node>-<time>` with a create-only
  marker, a signed `current.json` pointer moved only by a conditional write, freshness, the alerts,
  the 256 MiB side-file pause, and the rebuild from the bucket (`packages/stream/src/*`,
  `apps/server/src/stream-host.ts`, `apps/server/src/restore-stream.ts`). Nothing streams box to
  box, and nothing follows a stream.
- **The fiscal side of a take-over is decided by A679 and W41s, not by this item.** W41s-4's
  decision A (owner, 2026-10-12) kept the standby dormant until take-over: "At promotion, require
  fresh administrator reauthentication, the old-machine-offline and no-parallel-recovery
  confirmations" ([decision](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-12-w41s4-standby-activation-decision.md), lines 39-41).
  The owner then replaced the paper register with **hour-coded series** (A679, approved 2026-10-16;
  [design](2026-10-16-a679-hour-coded-series-design.md)): "Standby admission | Keep it dormant
  without reserving a future hour. Promotion selects its hour when activation occurs", and "There
  is no register". At promotion the box picks a UTC hour **strictly later than every hour it knows
  of** — in code, a selected hour at or below the greatest spent hour refuses `hour_not_later`
  (`packages/fiscal-verifactu/src/hour-selection.ts:464-471`) and the wait runs to the next UTC
  hour (`:498`) — after comparing its clock with the browser's and, when online, an AEAT or an
  already configured Waitron origin's (flagging more than 120 seconds). For a recovery the operator
  types one installation code from the recovery sheet: "Your sheet prints only this node's current
  installation code. Enter that one four-character code in the recovery form" (owner, 2026-10-19,
  superseding the 2026-10-18 list). The server's hour selection takes the same proposal for a
  promotion and a recovery — an `answer` and a non-empty `installationCodes` list
  (`packages/fiscal-verifactu/src/hosted-hour-recovery.ts:79-86`; an empty list refuses
  `installation_codes_invalid`, `reported-hour-codes.ts:7`) — but no screen sends a promotion's
  yet: A679 names "Dormant promotion's host preparation" as still open. §6.5 and §6.7 change this
  for every allocation: one five-symbol minute name, no typed code, no "last hour" question. Activation itself landed with W41s-4 (#1700): for the **activating box's own
  rows only**, it revokes that box's live SIF (the "SIF" is the registered invoicing installation
  AEAT knows: taxpayer, software and installation number), inserts a new one, empties its chain
  head and retires its series for new ones (`packages/fiscal-verifactu/src/allocation.ts:434-460`,
  every step filtered by the activating node), reached through `standby.activate`. The old main
  box's SIF and series are left as they were; they are its own, and nothing issues on them while it
  is fenced. A promoted box therefore starts a **new installation identity, new series and a new
  chain**, never resuming the dead box's (CLAUDE.md §5).
- **Tills already follow whichever box sells — in principle.** Every 5 seconds a till's router
  asks each server in the membership chart's list (`routableServers`) whether it is accepting
  sales, and moves to the one that is, preferring the highest term; on a move it signs the person
  out, drops unsaved drafts and starts again against the new server
  (`apps/till/src/api/server-router.ts`, `apps/till/src/till-app.ts`). `acceptingSales` is true
  only on a primary that is neither a mirror nor fenced (`apps/server/src/boot.ts`). The print
  agent carries its own copy of this router (`packages/print-agent/src/router.ts`). **But today
  both boxes put the same address in the chart:** a box's `contactUrl` is its advertised origin
  (`boot.ts:1304` for the first box, `apps/server/src/adopt.ts:89` for a joining one), which is
  `https://waitron.local` unless configured otherwise (`apps/server/src/config.ts:549-551`), and the
  router keeps one entry per address (`server-router.ts:190-191`). So with two boxes the router
  sees one server. §4 gives each box its own address.
- **A returning box already fences itself at start when it has a peer configured**: it fetches the
  peer's chart, keeps it if newer, and if that chart fences it, starts as a secondary behind the
  read-only gate (`apps/server/src/boot.ts`, `membership-reconcile.ts`). Filing runs only on the
  `singleton_role = primary` box, re-read on every pass (`apps/server/src/singleton-pass.ts`).
- **Every box answers `waitron.local` with no role check** (`apps/server/src/mdns.ts:63-64`, a
  responder of our own that answers only the one name it is given, called from `boot.ts` with
  `BOX_HOSTNAME`, `:365`), and the install bakes that name in as the one origin every till is
  handed (`deploy/compose.yml`, `deploy/Dockerfile`; pairing shows `config.advertisedOrigin`,
  `boot.ts:1817`). Two boxes on one network today would both claim it.
- **Passkeys are bound to that one name, and the till has none.** A passkey is a sign-in key kept
  on a phone, a computer or a security key, unlocked by the person's fingerprint, face or PIN. The
  box registers and checks passkeys for one relying party — the name a passkey belongs to — set
  from `WAITRON_MANAGEMENT_RP_ID` and `WAITRON_MANAGEMENT_ORIGIN` (`apps/server/src/config.ts:484-492`),
  which the image sets to `waitron.local` and `https://waitron.local` (`deploy/Dockerfile:276-277`).
  Every passkey sign-in requires the person to unlock the key ("user verification",
  `packages/identity/src/passkey.ts:228-231`, checked at `:278-281`). Only the dashboard offers
  passkeys; the till signs in by PIN (`apps/till/src/api/client.ts:2642-2643`).
- **Each box has its own certificate authority, limited to the venue's names.** A box's
  certificate authority may sign only `waitron.local` and `localhost` and private addresses
  (`apps/server/src/self-signed-cert.ts:33-39`, marked critical); each box's certificate names
  `waitron.local`, `localhost` and the box's own private IPv4 addresses (`self-signed-cert.ts:176-178`,
  `apps/server/src/box-secrets.ts:57`). Devices trust that authority because it is installed on
  them at pairing (`apps/server/src/trust-page.ts`).
- **Only the primary sells** (CLAUDE.md §5), and the drain files across every SIF in the database
  with no node filter (`claimBatch`, `packages/fiscal-verifactu/src/drain.ts`).
- **Each box keeps its secrets' key outside the database.** Credentials in `tenant_credentials`
  (a `local` table that, like every table since slice 2, lives in the streamed `venue.db`) are
  sealed under `WAITRON_CREDENTIALS_KEY` from the box's own environment
  (`packages/credentials/src/keyring.ts`), so a copy of `venue.db` on another box cannot open the
  AEAT certificate or a card provider's keys. This is the open "vault-ring question"
  (`docs/backlog/replication-cloud.md`, "Fiscal-certificate distribution").

What is missing is everything between "a spare has joined" and "the spare is selling": the data
getting there, the spare keeping up, the switch, devices finding the switch and the new main box,
the old main box coming back, and the screens.

## 3. The shape: the spare box hosts the stream

```
   main box (sells)                         spare box (waits)
   ┌──────────────┐  Litestream, over LAN  ┌───────────────────────────────┐
   │ venue.db ────┼──────── S3 ───────────▶│ a small S3 store on its disk   │
   └──────────────┘                        │        │ follows (restore -f)  │
                                           │        ▼                       │
                                           │ a copy of venue.db, ~1 s behind│
                                           │        │ copies up, when online│
                                           └────────┼───────────────────────┘
                                                    ▼
                                         the owner's bucket (if they have one)
```

**The main box streams to an S3 store that runs on the spare box.** The spare follows that store
into a local copy of `venue.db`, so it is always about a second behind whether or not the internet is
up. When the venue has a bucket, the spare copies its store up to it.

Three reasons for this shape, each checked:

1. **Litestream 0.5 streams a database to one place only.** At tag v0.5.17,
   `cmd/litestream/main.go:794-795` (`776-777` at v0.5.18) refuses a second replica: "multiple replicas on a single
   database are no longer supported" (read 2026-10-21 with `curl` from
   `raw.githubusercontent.com/benbjohnson/litestream/v0.5.17`). So the main box cannot stream to
   the spare and to the bucket at once; the spare has to receive it and pass it on. This is the
   topology design's §4.4, unchanged.
2. **Slice 2 built everything on S3**, so the spare speaks S3 rather than the SFTP the topology design
   named. The generation marker, the pointer's conditional write, the bucket probe and the rebuild
   all work against any S3 store (`packages/stream/src/conditional.ts`, `pointer.ts`, `probe.ts`).
   SFTP offers no conditional write, so the pointer's tie-break (topology §2.2) could not run on it.
   This is **my call**, and the one place this design departs from §4.4's text.
3. **The store is versitygw**, which the test suites already run as the S3 server
   (`scripts/setup-s3-test-server.mjs`, pinned 1.8.0), and on which the stream loop test already
   checks the conditional write (`apps/server/src/stream-loop.e2e.test.ts`). It is Apache-2.0
   (GitHub API, `repos/versity/versitygw`, read 2026-10-21: `"spdx_id": "Apache-2.0"`, not
   archived, last push 2026-10-21). In the box image it is a new binary, so it ships with its licence
   notices in `/app/third-party/` (CLAUDE.md §3).

**Both boxes run the same image and can play either part.** Which one is the main box is a fact in
the membership document, not in how the box was installed — so the USB installer (B3) does not need
to know which box it is installing (§9).

**What crosses the LAN is the whole database**, sessions and sealed credentials included, so it
travels over TLS under the venue's certificate authority, and the S3 store accepts only the access
key minted for this pair at joining.

## 4. Adding the spare box

**A spare is a choice, not a requirement** (owner, question 4). Setup offers "Add a spare box to
this venue"; the Servers screen shows it; a venue with one box keeps today's "only one copy"
warning and, if its box dies, is restored from its bucket or archive onto a new box. The first
venue has two.

The setup wizard on a fresh box offers "Add a spare box to this venue" (today's "Add a mirror node",
which `apps/setup` currently marks as not working; backlog, "should the setup wizard still OFFER
'Add a mirror node'"). It finds the main box by its local name, a manager signs in, and:

1. **The bundle grows two secrets: the venue's credentials key and the certificate authority's
   private key.** The credentials key (`WAITRON_CREDENTIALS_KEY` and its version, plus a previous
   key while a rotation is open) lets the spare open the AEAT certificate and the card provider's
   keys the moment it is switched on, with no internet and nobody re-entering them; this answers the
   vault-ring question (§2) by making the two boxes share one ring. The authority's key (`ca.key`,
   held back today) lets the spare issue and later renew the certificates for the venue's name and
   its own (item 5), including after the old main box is gone for good, under the authority every
   device already trusts. Both are **my call**. The
   bundle already carries one secret, the account key, over the same signed-in channel, but these
   two are new to it, and the cost is stated: the venue's secrets now sit on two disks in the same
   building. The builder lists every row sealed under the ring and confirms each is venue-wide (the
   AEAT certificate, card keys, bucket keys).
2. **Each box's own signing key leaves `venue.db`.** Today a box's membership signing key is a
   `tenant_credentials` row with purpose `membership.node_key` (`apps/server/src/node-identity.ts`),
   and `purpose` is that table's whole primary key, so a database holds one such key. On a spare
   following the main box's copy that row is the **main box's** key — which, with a shared ring, the
   spare could open — and the spare has nowhere to keep its own. So every box's own signing key moves
   to its `node.db` (below), sealed there; the main box's public key reaches the spare in its `nodes`
   row as today. Then **the spare stores the main box's public key** and checks every membership
   document it later acts on against it — the owner's 2026-09-26 decision (A45's first point),
   unbuilt until now.
3. **No fiscal identity is reserved at joining.** Under A679 the spare joins dormant, with no series
   and no installation code (§2); its name is chosen when it is switched on (§6.5). This design adds nothing to
   that.
4. **The main box starts streaming to the spare.** A new place starts with a full copy of the
   database (to be measured on the pinned Litestream in slice 3b — the backlog has asked for this receipt since
   2026-10-02). The spare's `nodes` row is written by the main box and arrives in the stream, so
   the adoption-pending latch, which today waits for the spare to insert that row itself against a
   `locations` row it never receives, can finally close (`finish-adoption.ts`).
5. **Each box gets its own name, and the chart carries it.** Every box answers a name of its own
   beneath the venue's — `equipo-<first four characters of its node id>.waitron.local`, for
   example `equipo-7f3a.waitron.local` (the builder settles the exact form) — and each box's chart
   row carries that name as its `contactUrl` instead of `https://waitron.local`. That fixes the
   router seeing one server (§2), and lets a till, the switch dialog and the returning box address
   each box on its own. Each box's certificate names its own name as well as the venue's; the
   authority may sign it, because its permitted name `waitron.local` admits any name under it
   ("Any DNS name that can be constructed by simply adding zero or more labels to the left-hand side
   of the name satisfies the name constraint", RFC 5280 §4.2.1.10, read 2026-10-21 with `curl`).
   The venue's name `waitron.local` is answered only by the box that sells — and by the spare's
   switch page while the main box is silent (§6.6). Joining prints a **QR label** for each box
   (§6.6).
6. **If the venue streams to a bucket today**, the main box's one stream moves from the bucket to the
   spare, and the spare's copy-up (§8) carries it on. Joining refuses until copy-up is built rather
   than drop the venue's offsite copy without saying so (anti-goal 3).

None of these steps needs the internet. Joining needs the main box to be up; there is no way to
add a spare to a dead box, and the cold restore from a bucket or an archive stays the path for that
(CLAUDE.md §5, "Re-registering a filing node").

**The spare's own state lives in `node.db`.** The spare's copy of `venue.db` is overwritten,
byte for byte, by every change the main box makes, so nothing the spare needs to remember about
itself can live there. Today joining writes several such rows into `venue.db`: the spare's
`node_roles` mode, its `mirror_config`, its break-glass verifier (`mintBreakGlassKey`,
`apps/server/src/break-glass.ts`), its own `nodes` row at the end of adoption
(`apps/server/src/adopt.ts`, `finish-adoption.ts`), and its signing key (item 2). The break-glass
verifier matters even though the switch no longer asks for it (§6.2): it is the same secret as the
box's recovery sheet key (§6.7), so once the stream overwrites it, the spare's own sheet would stop
matching. Each either
moves to `node.db` or is written by the main box instead (the spare's `nodes` row, by the one
allocator), together with what is new: the follower's position, the pair's access key, the last
time the spare heard from the main box. The topology design reserved `node.db` for exactly this (its §2.1 pointer of 2026-09-25:
"`node.db` stays empty, reserved for slice 5's mirror box"). Its first tables are this design's one
migration (slice 3a), classified `local`.

> **Pointer, 2026-11-01 (slice 3a).** Built as five tables: `node_mode`, `node_mirror_link`,
> `node_recovery_key`, `node_signing_key` and `node_primary_key`. The follower's position, the pair's
> access key and the last time the spare heard from the main box are not among them.
> [Slice 3a plan](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/plans/2026-10-31-a947-3a-node-db.md).

## 5. While both are up

The spare runs in a **waiting** start mode. It holds its S3 store, follows it, copies up, answers its
own health and status pages, and serves the take-over. It does not sell, file, print or open a
drawer, and it does not mount the trading routes: the copy it follows is not its own to write.

**Freshness is measured, not assumed.** The spare reports how far its copy is behind (the last change
applied, against the main box's last change in the store), and the main box reports when the spare
last took a change. Three new alerts, by the existing alert machinery (`apps/server/src/alert-sources.ts`;
names to be settled against their siblings by the builder):

- **the spare is behind** — more than a minute behind while the main box is writing;
- **the spare is not answering** — the main box cannot reach the store for two minutes. The main box
  then streams to the bucket directly if the venue has one (topology §4.4, "Box B dies"; a retarget
  opens a new generation), and warns that the venue has one copy again if it does not.
- **the clocks disagree** — a box's clock differs from the other box's, or from a till's or phone's
  that talks to it, by more than 15 seconds, half the 30-second clock check (§6.5), so a drift is
  found before it blocks a switch, a restore or a re-registration. Every box raises it, the main box
  included, and it names both clocks without saying which is wrong (added in the second revision's
  review rounds).

They show on the bell and on the Box status page that A798 designs (A798 §4.3), as a "Spare box"
row. Staff see nothing while the spare is merely behind; what staff need is in §6.

## 6. Switching to the spare

### 6.1 What staff see

A till or handheld that loses the main box for **20 seconds** shows a red strip in the style of
A798's (A798 §4.2), worded for this case. It is new device-side work: A798's strip carries notices
the box sends, and a device that cannot reach the box shows only its own "unreachable" line today.
The wording: «El equipo principal no responde». A manager — anyone holding `node.promote`, the permission the existing promote route already checks
(`packages/identity/src/permissions.ts`, `apps/server/src/promote-api.ts`) — sees one more thing in
it: «Cambiar al equipo de reserva». Mock-up 1. A device that has reloaded its page, or was the
main box's own screen, reaches the same switch by §6.6.

The spare box also shows a banner on its own status page and on any screen attached to it.

### 6.2 What the manager does

Mock-up 2. One dialog, the same on a till, a handheld or the dashboard. It asks for three things
and nothing else:

1. **"The main box is switched off."** The dialog says to unplug it — not "it seems dead". This is
   the decommission-then-promote rule (owner, 2026-09-17; topology §5.2) and W41s's "old machine is
   offline" confirmation in one line, beside W41s's second, "no other recovery is in progress"
   (`noParallelRecovery` on the promote route). The first is the venue's real defence against two
   boxes selling at once; nothing in software can prove a partitioned box is off.
2. **The clock check.** The till's browser is the second clock A679 compares with the box's, and an
   AEAT or already configured Waitron origin the third when the internet is up; a disagreement over
   30 seconds (120 today; §6.5 says why it changes) stops the switch, with «Comprobar otra vez»;
   unlike today, no confirmation gets past it (§6.5). The spare then names its series with the five-symbol code
   of the current UTC minute (§6.5). The till's page sends its own clock reading by itself; nobody
   types a time. While the spare waits for the next minute, or has no second clock, the dialog says
   why and shows a countdown or what will end the wait (§6.5, "Every wait explains itself").
3. **The manager's own sign-in: their passkey, or their password plus their authenticator code
   when they have one enrolled** (owner, question 2: "I think we ask for the passkey or password
   (+authenticator code if configured)"). It is the dashboard's sign-in: a passkey with the
   person's fingerprint, face or PIN on the key (§2), or the password, followed by the code only
   for a person who has an authenticator enrolled (`manager-login.ts:105-107`; the dashboard asks
   for the code only after the box answers `totp.required`,
   `apps/dashboard/src/screens/login-screen.ts:672-673`). The same is asked on a till: the owner,
   "we should ask for the same info on the till". A till PIN is not enough (question 2's other
   option, not chosen). Where a passkey works and where it does not is §6.6.

**What the dialog does not ask** (owner, question 2: "I'm thinking we don't ask for the recovery
key, we wouldn't if the user were starting failover on cloud"):

- **The recovery sheet's installation code.** On a switch the spare's followed copy already holds
  every installation code and series the venue has used (§3), so the typed code would add no
  floor the copy does not (the original design called it "a confirmation more than a floor"). The
  selection stops requiring `installationCodes` and reads the copy's history instead — a fiscal
  change, in slice 4a. Since the owner's second answer nothing asks for the code at all, a restore
  included, and the sheet no longer prints it (§6.7).
- **The emergency (break-glass) key.** The switch dialog never sends it. The existing route keeps
  its break-glass path (`promote-api.ts:147-150`), untouched by this design, for the operator
  procedures that use it today.
- **A679's setup question "Has anyone set up a Waitron box for this business in the last hour?"**
  The owner's 22:25 answer removes it everywhere — setup, restore and switch — because every name
  now carries its minute (§6.5). The selection stops requiring an `answer` (slice 4a).

**How this meets W41s's "fresh administrator re-authentication".** It is still a fresh sign-in, by
a person holding `node.promote`, made at the switch for the switch: the box checks it on the spot,
grants nothing else with it, and ends the session it opened, as the route does today
(`promote-api.ts:171`). A passkey sign-in always requires unlocking the key (§2), so it proves the
person at least as well as a password and code. A password with no authenticator enrolled is the
weakest proof the switch accepts — the same the dashboard's sign-in accepts today; no rule in the
tree forces anyone to enrol an authenticator (searched for one by the research for this
revision). What W41s-4's text does not say is which credential; the owner's answer settles it.

**The cost:** every shift needs someone holding `node.promote` who can sign in at the venue — with
a password they know, or a passkey that works offline (§6.6). The owner cannot switch the venue
from outside it; a Cloud-side switch is §10's.

**No case makes the venue wait an hour.** The original design named one: a second switch inside
the same UTC hour had no later hour to take, and showed A679's countdown, up to an hour, with no
box selling. The owner ruled it out ("we can't wait one hour"). §6.5 replaces it: a switch never
waits for the hour; a switch in the **same minute** as an earlier name waits for the next minute.

**Before the dialog opens, the spare and the till both try the main box,** each at the main box's
own name (§4, item 5). If either can still reach it, the switch is refused with "the main box is
still answering", and the dialog offers the **hand-over** instead (§6.4). This catches the most
common false alarm — the main box is fine and one till's cable is out — without asking anybody to
judge it.

### 6.3 What the spare does

> **A1018, 2026-11-02:** step 2 now waits for a recorded emergency declaration, and step 3's filing is the spare's alone — see the dated A1018 block at the top.

> **Pointer, 2026-12-30 (A950):** in step 1, the chain check and the sign-in now run on an updated scratch copy of the stopped copy.

In this order, each step refusing cleanly before the next (the existing promotion's discipline):

1. **Stops following**, applies what its store already holds, runs `PRAGMA integrity_check` and the
   chain verifier over the tail of each chain (topology §5.1, step 1). Only now does it check the
   manager's sign-in, against the person rows and passkey rows of the copy it has just stopped
   writing: while following, Litestream is writing that file, so the spare does not read it as a
   live database. A passkey's challenge — the one-time value the key signs — is issued before
   this step, and today issuing one writes a row (`webauthn_challenges`,
   `packages/identity/src/passkey.ts:232-235`) to a `state` table that streams with the database
   (`packages/identity/src/classification.ts:40-44`); on a following spare that row would land in
   the copy Litestream is writing. So the waiting spare keeps the switch's challenge **in memory**
   and checks it there after stopping (slice 4b; moved to 4c by the watcher on 2026-11-14 — see §11's 4b line). The request names no person: it accepts any
   passkey registered for the venue's name (`passkey.ts:228-231` sets no allowed-key list), and the
   person is known from the key that answers. Stopping is **designed** to be reversible — a refused
   check resumes following, so nothing irreversible happens before the person is known — but
   resuming Litestream's follow after stopping it has **not been run**; slice 3c measures it, and
   if it cannot resume, a refused check restarts the follower from the store instead.
2. **Promotes** through `promoteMirrorToPrimary`: the five-symbol minute name (§6.5) and the module
   activation seat switch on a fresh identity, the series checks run, membership term *n+1* is
   signed and checked against the stored main-box key (§4, item 2), and the role flips — one
   transaction, the point of no return.

   > **Pointer, 2026-11-01 (slice 3a, owner's answer to its Q1).** Not one transaction: the role
   > lives in `node.db`, so it is saved after the venue save, and a role left behind is finished at
   > the next press or the next start (`finishPromotedRole`, `apps/server/src/promoted-role.ts`).
3. **Restarts** into the trading start mode, resets every in-flight AEAT claim it inherited
   (`resetInFlightClaims`, already built), and starts filing — its own new chain, and the old main
   box's records that reached it.
4. **Devices find it.** An open till needs nothing new beyond §4's own names: the chart lists the
   spare at its own name, and within about 5 seconds of the spare accepting sales the till's router
   moves to it (§2), signing the person out and dropping any unsaved basket — so staff sign in again
   and re-add what they had not saved. A till that reloads asks for the venue's name; the spare,
   which while waiting answered it only with its switch page (§6.6), now answers it as the main
   box (`waitron.local`, or the owner's own name once A917 lands), with a certificate it issues from
   the venue's authority, whose key the bundle now carries (§4). The same-site cookie receipt the
   backlog still owes from #257 is part of this slice.
5. **Opens a new generation** — to the owner's bucket if there is one, otherwise none, with the
   "one copy" warning — until a new spare joins.

**What survives:** everything that reached the spare — open tables, held orders, kitchen tickets,
device enrolments and sessions (they are rows of `venue.db`, stored as hashes; CLAUDE.md §3,
"Anything that works as a live login is stored as a hash"). So staff sign back in with their PIN and
carry on. **What does not:** whatever the main box wrote in its last second or so and never
streamed. A sale in that window was printed and paid; its record is on the dead main box's disk, and
it is handed over when that box returns (§7). A table opened in that window is gone, and staff
re-open it. A card payment in flight when the main box died is the open "provider cancellation
ownership" question (A764), which this design does not settle and the switch slice must.

### 6.4 The hand-over: when the main box still answers

> **A1018, 2026-11-02:** replaced by A1018's controlled handover — see the dated A1018 block at the top.

A main box that is up but failing — disk filling, a broken printer port, the owner wanting to swap
the hardware — can **hand over** without losing a second. The spare asks the main box to stop: the
main box fences itself — it stops selling, starts no new filing pass, **and waits for the answer to
any submission already sent**, up to the drain's own request deadline — then runs a last sync and
reports its last change; the spare waits until its copy holds exactly that change, then promotes as
in §6.3, under a five-symbol minute name of its own (§6.5). A submission still unanswered at the deadline
goes across as `enviando` and is settled as in §7.1. No fiscal step is skipped and the manager still
signs in (§6.2), but nobody unplugs anything. This is
the topology design's "if the old primary is reachable, ask it to fence and flush" (§5.1, step 1),
and on a LAN it is cheap.

### 6.5 Every series name: five symbols for the UTC minute

**What A679 decided, and the rules it rests on.** The owner approved A679 on 2026-10-16 at 14:50
([design](2026-10-16-a679-hour-coded-series-design.md), line 3). Its naming, which the owner's
answer below changes in one respect, the unit:

- "The suffix is the integer number of elapsed UTC hours, encoded most-significant digit first in
  exactly four Crockford base32 symbols" (line 39), from the epoch 1 January 2026 00:00 UTC
  (line 37; in code, `packages/fiscal-verifactu/src/hour-identity.ts:3-6`, four digits written at
  `:17`, and a code is exactly four symbols, `:31-33`). "There is no longer-code alternative"
  (line 31). "Never wrap, truncate, lengthen the code or silently change the epoch" (line 64).
- The installation number AEAT receives (`NumeroInstalacion`) is that same value (line 66).
- "Require a **strictly later hour** for a new activation. Do not pretend a future known hour is
  today by calculating `maximum + 1`" (line 131); "Promotion selects its hour when activation
  occurs" (line 149).
- One prefix per purpose, combined with the code: "`A`, `FF` and `R` with `06RC` become `A-06RC`,
  `FF-06RC` and `R-06RC`, each starting at one" (lines 353-355); in code a series is the prefix, a
  hyphen and the installation code, with prefixes of up to 21 characters from
  `[A-Za-z0-9/_.-]` (`packages/fiscal-verifactu/src/allocation-identity.ts:56-72`).

The outside rules A679 cites (its evidence table, lines 223-237), which this section relies on:
invoice numbering "dentro de cada serie será correlativa" (RD 1619/2012, art. 6.1(a)) — consecutive
within each series, with no rule on how a series is named; AEAT's combined series-and-number field
is 1–60 characters of printable ASCII (`TextoIDFacturaType`; Validaciones v1.2.2 §3.1.3.1, p.8), and
Waitron's own check is narrower, `A-Z a-z 0-9 / _ . -` (the separate `verifactu` repository,
published as `@waitron/verifactu`: `src/validate.ts:586-590` at commit `2dc7609`, and
`dist/validate.js:37` in the 0.2.1 package this repository installs); and the installation number
"no puede repetirse nunca" across the taxpayer's installations (AEAT developer FAQ v1.3, §4,
pp.9–10), where AEAT recommends a timestamp "(al menos fecha+hora+minuto+segundo)".
The installation number is free text of up to 100 characters (`NumeroInstalacion`,
`TextMax100Type`, in AEAT's `SuministroInformacion.xsd`; the `verifactu`
repository's copy, `schemas/SuministroInformacion.xsd:238` and `:581-585`). The box's own table
allows 1 to 30 characters (`registro_sif_numero_ck`,
`packages/fiscal-verifactu/src/schema/sif.ts:37`), so five need no migration.

**The owner's answers.** First (about 09:35): "For the failover we can't wait one hour. We need to
have an emergency suffix or prefix to enable going live immediately." Then (about 22:25): every
series name is five symbols that encode the UTC minute, always — "If we add one letter to make it
a 5 character prefix always then we always have the minutes encoded as well, which means we never
need to ask for the old code or wait for some timeout… It would simplify a number of edge cases."
This replaces A679's "four … symbols" and "never lengthen the code" for every series, and
supersedes the first revision's hour code with a minute added for switches only. The epoch, the
alphabet, the most-significant-first order and "strictly later" stay.

**The shape.** Every allocation — a first setup, a switch (§6.2), a hand-over (§6.4), a restore, a
re-registration, and A993's automatic change of installation — names its installation with the
number of whole UTC minutes since 1 January 2026 00:00 UTC, written most-significant first in
exactly five symbols of A679's alphabet (`0123456789ABCDEFGHJKMNPQRSTVWXYZ`, `hour-identity.ts:6`).
Its series are each configured prefix, a hyphen and that code, starting at one. There is one form;
nothing reads or makes a four-symbol code.

| | A679 as approved (four symbols, the hour) | This design (five symbols, the minute) |
| --- | --- | --- |
| Set up 16 Oct 2026, 11:40 UTC | `06RB`; `A-06RB/1` | `0CNNW`; `A-0CNNW/1` |
| Switch 23 Oct 2026, 19:40:50 UTC | `06XV` (or a wait to the next hour) | `0CZZW`; `A-0CZZW/1` |
| Switch 23 Oct 2026, 19:55:50 UTC | `06XV` taken: wait until 20:00 | `0D00B`; `A-0D00B/1` |

The codes come from a short script reproducing `encodeHourIdentity`'s alphabet and digit order
(`hour-identity.ts:6-22`) at hour and at minute resolution, run 2026-10-21 under Node v26.11.1:

```
node -e 'const E=Date.parse("2026-01-01T00:00:00Z"),A="0123456789ABCDEFGHJKMNPQRSTVWXYZ",M=60000,H=3600000;
const enc=(ms,n,u)=>{let m=Math.floor((ms-E)/u),s="";for(let i=0;i<n;i++){s=A[m%32]+s;m=Math.floor(m/32)}return s};
console.log("minutes:",32**5,"last minute starts",new Date(E+(32**5-1)*M).toISOString(),"| hours:",32**4,"last hour starts",new Date(E+(32**4-1)*H).toISOString());
for (const t of ["2026-10-16T11:40:00Z", …, "2026-10-24T09:02:00Z"]) console.log(t, enc(Date.parse(t),4,H), enc(Date.parse(t),5,M));'
minutes: 33554432 last minute starts 2089-10-18T16:31:00.000Z | hours: 1048576 last hour starts 2145-08-15T15:00:00.000Z
2026-10-16T11:40:00Z 06RB 0CNNW
2026-10-20T10:00:00Z 06VA 0CV6R
2026-10-23T19:40:50Z 06XV 0CZZW
2026-10-23T19:55:50Z 06XV 0D00B
2026-10-23T19:56:00Z 06XV 0D00C
2026-10-24T09:00:00Z 06Y9 0D0RW
2026-10-24T09:01:00Z 06Y9 0D0RX
2026-10-24T09:02:00Z 06Y9 0D0RY
```

The hour column matches the real `encodeHourIdentity`: the probe in §6.7 printed `06RB` and
`06XV` for the first and third instants, `06VA` for 20 October 10:00 and `06Y9` for 24 October
09:00 from the function itself.

**How long five symbols last.** 32⁵ = 33,554,432 minutes, about 63.8 years: the last valid minute
begins at 16:31 UTC on 18 October 2089 (the run above; A679's four symbols of hours reached
15:00 UTC on 15 August 2145). As A679 says for its own range, the code refuses past its end rather
than wrapping (line 64).

**One rule for choosing the minute.** Before it records a name, the box passes the clock check
(below), reads every installation code it knows of (the history — what a box can read is below)
and:

1. **Finds the earliest minute it may take**: the minute after the latest code it knows of —
   "strictly later than every name it knows of" — and not before the latest time its history
   records (today's time floor, `recordedTimeFloorMs`, `packages/fiscal-verifactu/src/hour-history.ts:102-106`,
   checked at `hour-selection.ts:468`).
2. **Takes the current minute if it is allowed**, read once from the box's own clock after the
   clock check has passed. That is the normal case.
3. **Otherwise waits, when the earliest allowed minute begins at most 150 seconds ahead** of this
   box's clock. The clock check (below) keeps a box's clock within 45 seconds of the true time when
   it takes a name — 30 seconds from the other clock's reading, plus 15 seconds allowed for that
   reading's own error — as long as the other clock really is within those 15 seconds. So an earlier
   name was taken by a clock at most 45 seconds fast, and this box's clock is at most 45 seconds
   slow: the minute after that name begins at most 45 + 45 + 60 = 150 seconds after this box's
   reading. The case that matters day to day is an earlier name taken in this same minute (the
   owner: the second one waits for the next minute): with clocks that agree to within a few
   seconds the wait is under a minute; 150 seconds is the worst the clock check allows. The wait
   ends when this box's own clock reaches that minute, and the box takes it then, as the current
   minute. The box never takes "the last minute plus one" ahead of its own clock: that is A679's
   `maximum + 1`, refused for the same reason (line 131).
4. **Refuses when the earliest allowed minute begins more than 150 seconds ahead.** With every
   clock checked that cannot happen unless some clock the boxes compared with was itself more than
   15 seconds wrong, so it is refused rather than waited out. Nothing is recorded, and a switching
   spare resumes following. "Manual confirmation … cannot override release, history or exhaustion
   floors" (A679 line 120), and this design adds no confirmation at all. The refusal names the time
   from which it will be allowed.
5. **Records the chosen code as spent before activating** (A679 line 134), so an interrupted
   allocation never reuses it.

**What the box can read, by kind of allocation.**

- **A switch, a hand-over**: the followed copy, which holds every SIF and series row of every box
  that has sold for this venue, the old main box's and every earlier switch's (§3). A box can only
  be promoted while it is a following spare (a fenced or returning box first becomes the spare,
  §7.2), so it has followed the box that sold most recently.
- **A re-registration and A993's automatic change**: the box's own live database, which holds the
  same rows.
- **A first setup and a restore from a backup**: only what that backup, or nothing, holds — plus a
  database still on the disk being restored onto, and the backup's own saved preparation state
  (`apps/server/src/recovery-preparation.ts:146-199`). Names made after the backup, or by a box
  this one never saw, are invisible. That is what the recovery sheet's code and the "last hour"
  question were meant to cover, and both go. §6.7 shows by a test what today's code does then,
  and the extra check this design adds for these two kinds.

**The clock check today.** Each usable reading becomes a range — the box's own clock with no
uncertainty (`packages/fiscal-verifactu/src/hour-setup-clock.ts:51-63`), the browser's with half the
challenge's round trip, which may last at most 5 seconds (`hour-setup-clock.ts:96-115`), and the
internet's (an HTTP `Date` header from AEAT or an already configured Waitron origin) with half a
second plus half the request's time, the request lasting at most 5 seconds — so at most 3 seconds
(`hour-clock-internet.ts:125-139`); the check itself would accept up to 5 seconds
(`hour-clock.ts:52-55`). Each range is the reading plus and minus its uncertainty
(`hour-clock.ts:96-108`). A disagreement is the earliest range's start to the latest range's end
being more than 120 seconds (`hour-clock.ts:111-114`). What it **refuses** outright, confirmation or
not: a box clock before the running release was committed (`:122-126`), outside the code's range
(`:127-128`), and readings that straddle a UTC hour (`:120-121`; after a confirmed disagreement only
the box's own range counts, `:148-151`). What it **only flags**: a disagreement, or no clock other
than the box's — either needs a person's confirmation (`:119`), and a confirmation then lets the
selection through (`:152-157`). The probe in §6.7 confirmed both halves on the running code.

**The clock check in this design — every time a box takes a name, with no confirmation**
(**my call**, following lane A's decision after the review; the owner decides).

1. **A second clock from another machine is required**: the browser of a device that is not the box,
   or the internet clock. A browser whose request reaches the server **from a source address that is
   the loopback address or one of the box's own network interface addresses** does not count,
   because it runs on the box and shares its clock. The rule looks at where the request comes from,
   never at the name it was sent to: tills reach the spare at `waitron.local` answered by the spare
   itself, and phones at the box's own name (§6.6), and their clocks count. The app runs with the
   host's network (`network_mode: host`, `deploy/compose.yml:17`), so it sees the real source
   address. With no second clock, the box takes no name. The visiting device's reading is taken
   automatically: the page reads its own clock and sends it, so nobody types a time — not on a
   phone or till, and not on the box's own screen, where the page waits instead (owner, about 03:05
   and 03:10 on 2026-10-22: a typed time on the box's own screen was proposed and withdrawn).
2. **The box's clock must lie within 30 seconds of every other usable clock's reading** (the middle
   of its range). **Behind or ahead, it is refused, and no confirmation gets past it.** The first
   version of this revision refused only a box clock that was behind, at setups and restores, and
   kept today's confirmation for a clock that was ahead. Review showed why that is not enough: a
   name taken by a fast clock lies in the future, and a later box with a right clock reaches it.
   Run on today's code (§6.7, cases F1 and F2): a box whose clock read 21:10 when the true time was
   19:10, with the browser right and the clock warning confirmed, took `06XX`; a restore at the true
   21:10, both its clocks right, from a backup that did not know it, took `06XX` again. A confirmed
   fast clock would also push rule 4's refusal onto every later switch.

So, **if every clock a box was checked against was within 15 seconds of the true time**, every box
that takes a name has a clock within 45 seconds of it. The 15 seconds is an allowance, not a
measurement: the readings' own measured uncertainty is at most 3 seconds (internet) or 2.5 seconds
(browser), and the remaining 12 seconds is a margin for a till's or a phone's clock being a little
wrong itself. A reference clock more than 15 seconds wrong, in either direction, can still lead to a
repeated name (§6.7 shows the arithmetic and a sweep); that is disclosed, not prevented.

**Why 30 seconds.** Readings that agree are at most about 5.5 seconds apart from measurement alone
(the internet reading's ±3 seconds and the browser's ±2.5 seconds), so the threshold must sit well
above that, or a slow link refuses comparisons that are fine. A name now lasts 60 seconds: at 120,
two clocks that pass the check could be two names apart; at 30 they are at most about half a name
apart, which is what keeps the switch's wait at 150 seconds and the setup's and restore's wait
(§6.7) at 90 to 150 seconds. How far real tills and boxes drift with the internet down has **not
been measured**; the 30 seconds is a starting value the two-box rehearsal checks (§11, §13). The
hour-boundary wait goes for minute names (**my call**): it existed so that clocks on either side of
an hour could not quietly pick different codes (A679 line 122), and here the rules above are what
keep names apart, so it would add up to 30 seconds' wait and no protection.

**What this costs, said plainly.** Whenever two clocks disagree by more than 30 seconds, no name is
taken until one of them is put right — and the box cannot tell which one is wrong. The cases:

- **A spare whose clock has drifted cannot be switched to** — the hard one, mid-service.
- **A till or phone whose clock has drifted blocks a box whose clock is right**: the switch or the
  restore is refused although the box is fine. So the refusal must not say the box is wrong. It
  says «La hora de este equipo y la de este dispositivo no coinciden (más de 30 segundos). Prueba
  desde otro móvil o caja. Si siguen sin coincidir, puede que la hora del equipo esté mal: pide
  ayuda.», with both readings, and a manager can try from another device. (Amended 2026-10-22: the
  approved «…o corrige la que esté mal» asked for a correction nobody can make on the box — there
  is no set-the-clock action, §13 — and connecting the box to the internet does not clear a
  disagreement either: a wrong device still disagrees, and a wrong box disagrees with the internet
  too. An FYI to the owner.) _2026-10-24: A798's design revision 7 (§4.9) adds a way for the box to
  set its own clock — from AEAT's time, two agreeing devices or an administrator's own device, never
  a typed time — in A798-B slice 9b, not built yet; until it lands there is still no set-the-clock
  action._
- **The main box's clock drifting goes unseen.** If the main box runs 20 seconds fast and the spare
  31 seconds fast, they differ by 11 seconds, no spare-against-main alert fires, and a switch checked
  against a right till is refused. And a main box out by more than 30 seconds blocks its own
  re-registration and A993's automatic change, with nothing having warned.

What softens them. **Every box watches its own clock**: while both boxes are up, each compares its
clock with the other box's and with the tills' and phones' that talk to it, and raises an alert on
the bell well before 30 seconds — at 15 — worded without blaming one side: «Los relojes no
coinciden: este equipo y la caja 2 difieren 18 segundos» (**my call**, an addition to §5's alerts).
A one-box venue gets the same alert against its tills. And a box that is online keeps its clock
synchronised: A798-B switches the host's time synchronisation on at install
(`docs/backlog/box.md:366-373`). What is **not** solved: correcting a box's clock when the internet
is down and nobody has a terminal — A798 no longer has the box correct its own clock (A798 design,
revision 2, line 33). That is an open point in §13.

**An alternative, not recommended.** Take the name from the checked reference clock (the other
machine's reading) instead of the box's, so that a wrong box clock never blocks a switch. It would
keep the venue selling through a drifted spare, but it takes a name ahead of or behind the box's own
clock, which A679's "never `maximum + 1`" rule exists to forbid, and the box would still date its
invoices by its own wrong clock.

**What the manager sees.** While waiting, the dialog's progress shows «Esperando al minuto
siguiente» with a countdown and the line «Ya se usó este minuto para cambiar de equipo». On a
refusal it shows «Todavía no se puede cambiar: otro cambio usó un minuto posterior a la hora de
este equipo. Podrás cambiar a partir de las 22:04» with this box's reading beside it, and says to
check the box's clock and call for help if the time looks wrong; this design adds no way round it,
as A679 adds none. Today's code refuses every same-or-earlier hour as `hour_not_later`
(`hour-selection.ts:464-471`); slice 4a makes that comparison by minute.

**Every wait explains itself, with a countdown** (owner, about 03:12 on 2026-10-22: "But explain
that on the screen and provide a countdown for the user to see"). Wherever a box waits instead of
taking a name, the screen the person is looking at says three things in plain words:

1. **Why it waits**: the time has to be confirmed so that no invoice series is ever repeated.
2. **What to do**, if anything.
3. **When it goes ahead**: a live countdown. A wait with no fixed end — no second clock yet — has
   no countdown; it says what will end it instead.

The box decides; the screen only shows. The box returns how long is left, the page counts that down
on its own timer, and at zero the page checks the clocks again and asks for the name; the box takes
it only if that new check passes, and a box that still needs time answers with a new countdown. The
page never takes a name by itself when its countdown ends. A refusal is not a wait: rule 4's
"allowed from 22:04" and the clock refusal below show no countdown, because nothing goes ahead by
itself — rule 4 refuses rather than waits out a clock that some reference got wrong.

| Case | Why | What to do, and when it goes ahead |
| --- | --- | --- |
| The 90 to 150 seconds after the check, at a setup or a restore (§6.7); a switch waiting for the next minute | «Esperamos a confirmar la hora para que ninguna serie de facturas se repita.» / "Waiting to confirm the time, so no invoice series is ever repeated." A switch adds the approved «Ya se usó este minuto para cambiar de equipo». | «No hace falta hacer nada; deja esta página abierta.» / "Nothing to do; keep this page open." Then «Sigue en 1:24» / "Continues in 1:24", counting down. |
| No second clock yet: no internet, and the page is on the box's own screen (or no other device's reading arrived) | «Para que ninguna serie de facturas se repita, la hora del equipo se compara con la de otro aparato o con internet.» / "So no invoice series is ever repeated, the box's time is compared with another device's or the internet's." On the box's own screen it adds «Esta pantalla está en el propio equipo y no cuenta.» / "This screen is on the box itself, so it does not count." | What to do, and what ends the wait, say only what works today (below). No countdown. The page checks again every 15 seconds. |
| Refused: this box and the other clock differ by more than 30 seconds | «Sin una hora confirmada no se crean series, para que ninguna se repita.» / "No series is made without a confirmed time, so none is ever repeated." | «La hora de este equipo y la de este dispositivo no coinciden (más de 30 segundos).» / "This box's time and this device's differ by more than 30 seconds.", then the page's what-to-do (below), both readings and «Comprobar otra vez» / "Check again". No countdown. |

What to do, by page — each names only a way that works on that page today:

| Page | No second clock: what to do | No second clock: what ends the wait | Clocks differ: what to do |
| --- | --- | --- | --- |
| Setup page | «Conecta el equipo a internet, o abre esta página desde un móvil o una caja del local y escribe la contraseña de la configuración.» / "Connect the box to the internet, or open this page on a phone or till on the venue's network and enter the setup password." | «Sigue sola cuando el equipo tenga internet, o en el móvil si sigues allí.» / "It carries on by itself once the box reaches the internet, or on the phone if you carry on there." | «Prueba desde otro móvil o caja. Si siguen sin coincidir, puede que la hora del equipo esté mal: pide ayuda.» / "Try from another phone or till. If they still differ, the box's time may be wrong: ask for help." |
| Restore page | «Conecta el equipo a internet, o abre esta página desde un móvil o un portátil del local que tenga la copia.» / "Connect the box to the internet, or open this page on a phone or laptop on the venue's network that has the backup." | «Sigue sola cuando el equipo tenga internet, o en el otro aparato si sigues allí.» / "It carries on by itself once the box reaches the internet, or on the other device if you carry on there." | «Prueba desde otro móvil o portátil que tenga la copia. Si siguen sin coincidir, puede que la hora del equipo esté mal: pide ayuda.» / "Try from another phone or laptop that has the backup. If they still differ, the box's time may be wrong: ask for help." |
| Switch dialog and switch page (4c, 4d) | «Cambia desde una caja o un móvil del local, o conecta el equipo a internet.» / "Switch from a till or phone on the venue's network, or connect the box to the internet." | «Sigue sola cuando el equipo tenga internet.» / "It carries on by itself once the box reaches the internet." | «Prueba desde otra caja o móvil. Si siguen sin coincidir, puede que la hora del equipo esté mal: pide ayuda.» / "Try from another till or phone. If they still differ, the box's time may be wrong: ask for help." |

2026-11-15, A947 4c: where the switch page's words differ from this row, and the words of A1018's
controlled handover page, are in §11 4c.

Why the setup page says "enter the setup password": a browser with no setup of its own that opens
the setup page is offered the recovery path (`apps/setup/src/setup-app.ts:1190-1204`), and with the
owner's setup password the server moves the open attempt to it — the claim check of 2026-10-22 ran
it on a real `startServer` in preproduction: a second browser with only the password got
`200 {"sameAttempt":true,"status":"claimed"}`, its clock challenge was served, the first
browser's was refused `403`, and a wrong password was refused `403` (the control). That run was
the server's route, not the setup app on a phone. Why the restore page names "that has the
backup": a restore from a backup file needs the file on the device doing it.

Which screens show it, by slice: **4a** the setup page and the restore page (the fiscal module's
setup screens, which the setup app shows); **4c** the switch dialog on a till, a handheld or the
dashboard; **4d** the spare's switch page, including on the spare's own screen, where with no
internet the "no second clock" row applies. (2026-11-15, A947 4c: the till opens the spare's
switch page rather than drawing a dialog, and the dashboard's way in moved to 4d; how each page's
words differ from this table is in §11 4c.) The command-line setup has no screen to count down
on: it prints the why line and the time it will go ahead. A993's change and its recovery page
follow the same rule in A940's design. Mock-up 8 draws the restore page waiting, and the setup page
on the box's own screen with no second clock.

**Why it can never collide with or reuse a name this box knows of.**

- **Against every earlier name at this venue**: rules 1–4 — a later minute than every code it
  knows, read from its own clock. There is one form, so two names are equal only when their
  minutes are.
- **A third switch**: the same rule, knowing both earlier codes.
- **The returning box**: it never issues on its old series again — it is fenced (§7), then its own
  database is archived and replaced by the copy it follows (§7.2). If it is promoted later, the
  activation retires its old series rows (`allocation.ts:452-455`, its own rows only) and it takes
  a new minute name under the same rule.
- **Against the retired paper and emergency forms** (`S000001`, `E` and 26 symbols;
  `allocation-identity.ts:1-7`): their series end in seven or twenty-seven characters with no
  hyphen, so the sixth character from the end is a digit or symbol; in a five-symbol series it is
  always the hyphen.
- **Within a series**, numbers run from one with no gaps, as before: nothing about numbering inside
  a series changes.

**What it does not prevent** (disclosed, as A679's own table does, lines 76-88): two of the same
taxpayer's venues taking a name in the same UTC minute with the same prefixes, neither knowing of
the other (A679's "Within one hour, independent boxes calculate the same suffix", line 74, narrowed
from an hour to a minute); a clock wrong by more than the comparison catches, which includes every
clock the box can compare being wrong together; an old box or a cloned disk that keeps selling on
its old series without entering any of this (the fence is what stops that, §7).

**Limits of the format.** At most one name a minute for the taxpayer, by rules 1–4 at one venue
and by luck across venues (above). The longest combined number is 21 (prefix) + 1 + 5 + 1 (`/`) +
10 (a ten-digit counter, the largest the paper allocation check tries,
`packages/fiscal-verifactu/src/initial-paper-candidates.ts:46`) = 38 characters, within AEAT's 60;
the installation number is 5 characters, within its 100 and the table's 30. The code's characters
are digits and capital letters, inside both AEAT's and Waitron's sets.

**On paper.** One more character on every printed invoice number. A 58 mm simplified receipt
prints the number and a numeric date on one line of 30 columns with at least two spaces between
(`apps/server/src/receipt-document.ts:212-218`; `packages/printing/src/layout.ts:8`); the date is
16 characters ("18/08/2026 00:34", `apps/server/src/receipt-dates.ts:43-53`). So with the prefix
`A` a number fits on that line up to `A-0CZZW/9999` (12 characters), where a four-symbol one fitted
up to `/99999`; from the ten-thousandth receipt of a series the date moves to its own
right-aligned line, and nothing is cut (`labelAmountLines`, `layout.ts:128-151`). An 80 mm receipt
has 42 columns and a date in words of 18 to 21 characters in Spanish, English and Catalan (Node
26.11's `Intl`, measured 2026-10-21 for the format `receipt-dates.ts:2` names), leaving 19
characters for the number. The receipt's QR code carries the number too; whether one more
character makes the code bigger is **not checked** — the printer falls back to smaller squares
rather than block a sale (`chooseQrDots`, `layout.ts:155-160`). Slice 4a's receipt tests print
both widths with a five-symbol number.

**What AEAT and the chain see.** The promoted box's first record carries a new installation number
(`0CZZW`) in its software block and starts a new chain — activation empties the box's chain head
(`allocation.ts:445-451`), so its first record is marked as the first of its chain
(`PrimerRegistro = "S"`, `packages/fiscal-verifactu/src/chain.ts:148-151`). Its receipts are
`A-0CZZW/1`, `/2` and on. The old main box's series stops at its last number; that box's
last-second records arrive with the tail (§7) and are filed under its own installation number and
its own chain, by whichever box is filing (the drain files every SIF in the database, §2). Nothing
is renumbered.

**Existing development and demo boxes.** Waitron is not live, so the change carries no
compatibility code and no reading of four-symbol names (CLAUDE.md §3, "No backwards-compatibility
or data-migration code until Waitron is in production"). A development or demo box whose database
already holds four-symbol names is reset (`wa-wt reset demo <name>`, CLAUDE.md §6), not migrated.
By my reading, such a box would otherwise refuse its next allocation, because the history check
(`projectHourHistory`) marks a row whose code is not a valid code as invalid (`hour-history.ts:78-83`) and the selection
refuses on any invalid row (`hour-selection.ts:463`); that was read, not run.

What changes in the code is listed by file and line in §11, slice 4a.

**Worked example** — Friday 23 October 2026, Bar Santet, Madrid summer time (UTC+2 until the 25th).
The main box, «Equipo de la barra», was set up on 16 October at 13:40 Madrid (11:40 UTC) as
`0CNNW`. Mock-up 6.

| Madrid time | What happens | Name |
| --- | --- | --- |
| 21:39:40 | The barra box's power supply trips. | — |
| 21:40:00 | Every till shows the red strip (20 s). | — |
| 21:40:50 | Marta, the manager on shift, taps «Cambiar» at the terrace till, ticks "unplugged", signs in with her password and the code on her phone. The trastienda box (spare) knows only `0CNNW`; it is 19:40 UTC, so it takes the current minute. | `0CZZW` |
| 21:41:30 | The trastienda box sells: first receipt `A-0CZZW/1`. Open tables are all there. | `A-0CZZW` |
| 21:47 | Someone finds the barra box's plug knocked out and plugs it back in. It learns it was replaced, hands over its three last-second sales, passes the three checks of §7.2, archives its database, wipes itself and starts following the trastienda box as the spare. | — |
| 21:55:10 | The trastienda box's disk fails. | — |
| 21:55:50 | Marta switches again, at the bar till. The barra box (now the spare) knows `0CNNW` and `0CZZW`; it is 19:55 UTC, a later minute, so it takes it at once. **Under A679 as approved it would have waited until 22:00.** | `0D00B` |
| 21:56:30 | The barra box sells again: `A-0D00B/1`. Its old `A-0CNNW` series is retired by that activation. | `A-0D00B` |
| (if) 21:55:58 | Had a third switch come inside minute 55, it would know `0D00B`, wait the 2 seconds until 21:56:00 and take `0D00C`. | `0D00C` |

AEAT ends the evening with three installation numbers for this venue — `0CNNW`, `0CZZW`, `0D00B`
— each with its own chain, every number in every series consecutive, none repeated. The trastienda
box's own last-second sales reach AEAT when it is repaired and hands them over.

### 6.6 Reaching the switch from any device

**The gap.** The counter till is often the main box's own screen, and dies with it (§9). A till or
handheld still showing the main box's page can switch — §6.1's strip is drawn by the page itself.
But a device that **reloads** asks for `https://waitron.local`, which nobody answers once the main
box is dead, and in the original design the spare answered that name only after promotion — so a
reloaded device had nowhere to go. The till registers no offline copy of its page that would
survive a reload (a search of `apps/till/src` for `serviceWorker` finds only the trust check,
`apps/till/src/trust-check.ts`, which probes for a script no box serves).

**The design: three ways in, one page.** The spare serves its **switch page** — the dialog of §6.2,
the spare's status, nothing that sells — and any device reaches it:

1. **At the venue's own name.** While the main box is silent, the spare answers `waitron.local`,
   but serves only its switch page there. "Silent" means the spare has failed to reach the main box
   at its own name (§4, item 5) for the strip's 20 seconds; the moment the main box answers again,
   the spare stops answering the venue's name. So a reloaded till or handheld lands on the switch
   page at the address it always uses — where passkeys work unchanged (below). The original design
   already required that a waiting spare not answer the venue's name otherwise; today's responder
   does it with no role check (§2), and its answer lasts 120 seconds in a device's cache
   (`MDNS_TTL_SECONDS`, `apps/server/src/box-lookup.ts`), so a device that looked the name up just
   before the main box died may need up to that long to find the spare — **not measured**; slice
   4d measures it on the till hardware and shortens the lifetime if needed. Partitions are covered
   by what already exists: if a device or the spare can still reach the main box, the switch is
   refused and the hand-over offered (§6.2).
2. **At the box's own name, from a QR label.** Each box carries a label printed at joining (§4,
   item 5): a QR code and, beneath it, the address in text — `https://equipo-7f3a.waitron.local/cambiar`
   — and the words «Si el equipo principal falla, escanea esto desde cualquier caja o móvil del
   local». Both boxes get one, because either can be the spare. Mock-up 7.
3. **On the spare's own screen**, if one is plugged in (B3 asks whether a box's screen is also a
   till): it shows the switch page. That screen's browser runs on the spare and shares its clock, so
   it is not the second clock §6.5 requires: with the internet down, a switch started there is
   refused, and the manager switches from a till or a phone instead (§13). The page says so, and why
   (§6.5, "Every wait explains itself").

**Trap (a): a passkey works only under the name it was registered for.** The box registers every
passkey for `waitron.local` (§2). A browser lets a page use that passkey only when its address is
`waitron.local` itself or a name beneath it — so the page at the venue's name (way 1) and at a
box's own name `equipo-7f3a.waitron.local` (way 2) can use it, and a page at the box's raw IP
address cannot. One exception exists: WebAuthn's "related origins" (Web Authentication Level 3,
§5.11) let a browser accept another name when the relying party's own server lists it in a file at
`https://<relying party>/.well-known/webauthn`, fetched from that name — here `waitron.local`, on
the LAN, so no internet is needed, but only while something answers `waitron.local`. Chromium's
refusal of the sibling name below says it tried that fetch ("an attempt to fetch the .well-known/webauthn
resource of the claimed RP ID failed"). This design does not use it: ways 1 and 2 need no such
file. Not tested with a file in place. Measured 2026-10-21 in Playwright's Chromium 156 with a virtual authenticator (a
software passkey): a passkey created at `https://waitron.local` signed in at
`https://equipo-7f3a.waitron.local` with the relying party `waitron.local`, its signed data naming
the subdomain as the origin. Three controls failed as they should: the same page asking for its own
name as relying party found no passkey; `https://127.0.0.1` was refused ("This is an invalid
domain"); and `https://reserva-waitron.local`, a sibling name rather than one beneath, was refused
("not a registrable domain suffix of, nor equal to the current domain"). Not measured: Safari,
Firefox, Android's own passkey handling, a real phone or security key. The box must also accept the
sign-in: the server library takes a list of allowed origins (`expectedOrigin: string | string[]`,
`@simplewebauthn/server` 14.0.3, `verifyAuthenticationResponse.d.ts:25`), so each box checks
passkeys against `https://waitron.local` and both boxes' own names, keeping `waitron.local` as the
one relying party (slice 4d). Whether every till's browser resolves a two-part `.local` name such as
`equipo-7f3a.waitron.local`: macOS 26.6 did (a name advertised with `dns-sd -P` resolved with
`dscacheutil`; a name never advertised returned nothing); Android, ChromeOS and Windows are **not
measured** — slice 4d measures them on the till hardware, and where one cannot, way 1 still works
and way 2 falls back to a password.

**Trap (b): a phone's passkey used at a till needs the internet.** When the passkey is on the
manager's phone and the sign-in happens on a till, the browser shows a QR code, the phone scans it,
and the two meet through the "hybrid" route. The FIDO specification describes it: "It involves both
network communication via a service called a tunnel service, and BLE transmissions to show
proximity. A tunnel service is a high-availability network service with a domain name known to the
authenticators that use it" (CTAP 2.2, §11.5, the 14 July 2025 edition, read 2026-10-21 with
`curl`); the two devices reach it over WebSockets. So it needs the internet and Bluetooth on both
devices. That is read from the specification, **not measured** with the internet unplugged.

**What works with no internet:**

| Proof at the switch | Internet down? |
| --- | --- |
| Password, plus the authenticator code if enrolled — the code is made on the phone with no network, and checked against the box's clock | Works |
| A passkey kept on the device doing the switch (the handheld or till itself) | Works, at way 1 or 2 |
| A passkey on a security key plugged into, or tapped on, the till | Works, at way 1 or 2 |
| A passkey on the manager's phone, used at a till by scanning its QR code | **Fails** — needs the tunnel service and Bluetooth |
| The manager's phone opening the switch page itself, from the QR label, with the passkey on that phone | Works, if the phone is on the venue's Wi-Fi (way 2, or way 1) |

So the dialog always shows «Usar mi contraseña» beside «Usar mi llave de acceso», and the
setup of a venue with two boxes tells each manager to know their password (or hold a passkey that
lives on a device in the venue). The last row is the quickest path in practice: the manager scans
the label with their own phone, on the venue's Wi-Fi, and switches there with their phone's passkey.

### 6.7 What the recovery sheet is still for

The owner asked: "Do we need the recovery key for anything?" The answer the watcher gave — a cold
restore needs the sheet's installation code and the node key; password recovery and break-glass are
for when nobody can sign in — is **half right**. Checked in the tree on 2026-10-21:

- **Confirmed, with corrections: restoring a box that files from a backup.** A cold restore, or a
  rebuild from the bucket, of a box that files with Veri\*Factu needs the recovery operation and the
  node recovery key printed on the sheet (`apps/server/src/restore-command.ts:281-286`; a box that
  files cannot skip it, `packages/fiscal-verifactu/src/allocated-lifecycle.ts:15-16`; CLAUDE.md §5,
  "Re-registering a filing node"). The key must be the sheet that was current when that backup was
  made. A restore also always needs the backup itself and its own backup recovery key or Cloud
  login, which are not on the sheet (`restore-command.ts:106-109`). A box that never filed restores
  with the backup alone (`allocated-lifecycle.ts:53-56`).
- **Also: re-registering a node, and downloading the node recovery pack.** The sheet's key may
  authorise a restore, a re-registration or a promotion
  (`apps/server/src/operation-authentication.ts:57`); of those, only a promotion may use a person's
  sign-in instead — a restore or re-registration without the key refuses
  `reauthentication_required` (`packages/fiscal-verifactu/src/hour-recovery-preparation.ts:44-51`).
  The recovery pack's download takes a manager holding `system.manage`
  (`apps/server/src/recovery-pack-api.ts:41,54`) and the key, checked against the box's verifier
  (`apps/server/src/recovery-pack.ts:59-61`).
- **Corrected: the sheet plays no part in getting back in when nobody can sign in.** A679 says so:
  the sheet "does not itself create a management session or reset a password"
  (A679 line 215). A forgotten password is reset by email (`POST /management-api/password-reset`,
  `apps/server/src/management-api.ts:907`); an administrator locked out of everything is reset from
  a shell on the box by `waitron-break-glass`, which needs no key
  (`apps/server/src/break-glass-command.ts:32-34`). The "break-glass code" setup shows is the
  sheet's key under another name (both write one verifier, `apps/server/src/break-glass.ts`), and
  today it can also promote a standby instead of a manager's sign-in (`promote-api.ts:147-150`) —
  the switch dialog no longer offers that (§6.2).
- **If the sheet and the password are both lost**, the owner's A732 answer is to reinstall the box
  and start again (quoted in the B3 design, `2026-10-21-b3-usb-installer-design.md:38-41`).

**The sheet drops the installation code; the restore form stops asking for it** (owner, about
22:25: "The recovery sheet no longer carries the installation code, and nothing asks for a reprint
after a new series"). The sheet keeps only the box's node recovery key, printed once per box, when
the box is set up or joins as a spare. A new series does not change the key — A993's "must not make
a new recovery key" stands, and each box keeps its own key with the box (§4, item 2) — so nothing
asks for a new sheet after a switch, a restore or A993's change. Today the sheet's document carries
`installationCodes` beside the key (`packages/fiscal-verifactu/src/recovery-document.ts:5-14`), the
printed sheet shows it as «Código de instalación» (`recovery-pdf-content.ts:121`), and the restore
form asks for it (`setup/recovery-hour.ts:426-437`); slice 4a removes all three. One conflict with
B3, left for B3's next revision: B3 §7.5 also puts the disk's recovery key on this sheet, and has
it say «Guarda esta hoja aunque otra la sustituya» because it expects later sheets
(`2026-10-21-b3-usb-installer-design.md:566-576`); with one sheet per box and no reprint, "keeps
only the node recovery key" means "of A679's two items"; the disk key B3 adds stays.

**What the typed code does today.** It is a floor and nothing else. The form's code reaches the
selection as `reportedIdentities` (`hosted-hour-recovery.ts:86`), which the selection adds to the
history as one more known code (`hour-selection.ts:189-201`, used at `:447`); a selected hour at or
below the greatest known one is refused `hour_not_later` (`:466-471`). Nothing compares the code
with the backup or the key: the key is checked on its own path (`withRecoveryKeyAuthority`,
`apps/server/src/recovery-preparation.ts:125-131`). It was also a weak floor on two boxes: the sheet
prints "this node's current installation code" (A679 line 399), so the old main box's sheet would
not have carried the spare's switch name unless someone printed a new one — the first revision's
reprint prompt, which the owner has now dropped.

**One more limit, found in review: today's form cannot leave the code out.** The recovery form's
proposal must carry a non-empty `installationCodes` list (`hosted-hour-recovery.ts:78-87`), and an
empty one is refused before any selection — the probe's case P printed
`refused installation_codes_invalid` for `reportedHourCodes([])`
(`reported-hour-codes.ts:6-7`). So "a restore without the code" is not a path today's restore can
take; what the probe below runs is **the selection with the code requirement removed, as slice 4a
would leave it**, one level below the form. And the code the owner's own example would type does
not protect it either: Thursday's sheet carries the old main box's own code, `06RB` (the sheet
prints "this node's current installation code", A679 line 399), and the probe's case S — B2 with
`06RB` typed — printed `selected 06VA`, earlier than the switch's `06XV`.

**The owner's condition: show by a test that a restore from an old backup, with the box's clock set
behind, refuses rather than reusing a name.** Run on 2026-10-21 against today's code (the main
branch at `dad6caf1c`; re-run in the review round and again in the third check on 2026-10-22, on
this branch, which changes no code; Node v26.11.1, Vitest 4.1.11):

```
env -u AI_AGENT -u CLAUDECODE pnpm --filter @waitron/fiscal-verifactu exec vitest run --project node src/zz-a947r2-old-backup-probe.test.ts
 Test Files  1 passed (1)
      Tests  19 passed (19)
```

"19 passed" counts the probe's 19 tests and says only that each ran: the probe asserts nothing
about selections, it prints them (one test prints the three F lines), and the results are the printed lines in the table below. The probe is kept outside the
repository, with its full output beside it:
`~/waitron-campaign/a947r2-probes/zz-a947r2-old-backup-probe.test.ts` and
`zz-a947r2-old-backup-probe.output.txt`. It calls the restore's own selection —
`createHourRecoveryPreparation(...).select` (`hour-recovery-preparation.ts:142-150`), which the
recovery form reaches through `/setup-api/recovery/preparation`,
`createSelectedRecoveryPreparation` (`apps/server/src/recovery-preparation.ts:206-215`) and the
fiscal module's recovery step (`hosted-hour-recovery.ts:78-87`) — with the facts the server would
hand it: the backup's history in the shape `readHourHistory` builds
(`hour-history-reader.ts:107-133`), a clock decision from `compareHourClocks`, and the typed code,
when there is one, as `reportedIdentities`. It writes no database row. Today's code still has hour
names, so the probe is in hours. That matters for one case: C repeats a name because the restore
falls in the **same hour** as the name it cannot see, not because its clock is 90 seconds behind
(its control C0, with both clocks right, printed the same name). With minute names, a restore nine
minutes later takes a different minute; the case that carries over is a restore inside the **same
minute** as a name it cannot see, which today's hour-only code cannot run — it is slice 4a's test.

The model: the backup knows names up to its main box's setup, 16 October 11:40 UTC (`06RB`); a
later name it does **not** know was taken by the spare's switch on 23 October 19:40:50 UTC
(`06XV`); the restore really happens on 24 October 09:00 UTC; the running release was committed on
15 October (an older image, so its floor does not help). Written down before the first run: a
**failing** case prints `selected` with a code at or below `06XV`; a **passing** one prints
`refused`; the **control** prints `selected` with a code above `06XV`. Cases C0, S and P were
added in the review round, and F1–F2 (which run the fast box's own allocation) in the third check.

| Case | Box clock | Other clocks | Typed code | Printed |
| --- | --- | --- | --- | --- |
| P — today's form with no code | — | — | empty list | refused `installation_codes_invalid` |
| A — clock before the backup's own name | 16 Oct 10:00 | browser the same | none | refused `hour_not_later` |
| A2 — clock before the release, confirmed | 20 Oct 10:00 (release 21 Oct) | browser right | none | refused `clock_unconfirmed` |
| B1 — clock days behind, not confirmed | 20 Oct 10:00 | browser right | none | refused `clock_unconfirmed` |
| **B2 — the same, a person confirms the clock** | 20 Oct 10:00 | browser right | none | **selected `06VA`, earlier than `06XV`** |
| **S — as B2, with Thursday's sheet code** | 20 Oct 10:00 | browser right | `06RB` | **selected `06VA`** |
| B3 — as B2, "last hour" answered "I don't know" | 20 Oct 10:00 | browser right | none | waits until 20 Oct 11:00, then `06VB` |
| **B4 — the browser on the same wrong clock** | 20 Oct 10:00 | browser 20 Oct 10:00 | none | **selected `06VA`, no confirmation asked** |
| **C — a restore in the same hour as the switch, clock 90 s behind** | 23 Oct 19:48:30 | browser 19:50:00 | none | **selected `06XV` — the switch's own name** |
| **C0 — control for C: both clocks right** | 23 Oct 19:50:00 | browser the same | none | **selected `06XV`** too: it is the hour, not the 90 s |
| C2 — as C, "last hour" answered "I don't know" | 23 Oct 19:48:30 | browser 19:50:00 | none | waits until 20:00, then `06XW` |
| D1 — as B2 with a sheet carrying the switch's code | 20 Oct 10:00 | browser right | `06XV` | refused `hour_not_later` |
| D2 — as B2 with the old database still on the disk | 20 Oct 10:00 | browser right | none | refused `hour_not_later` |
| D3 — AEAT's clock right, no browser, not confirmed | 20 Oct 10:00 | internet right | none | refused `clock_unconfirmed` |
| **D4 — the same, confirmed** | 20 Oct 10:00 | internet right | none | **selected `06VA`** |
| F1 — a box 2 h fast takes a name, not confirmed | 23 Oct 21:10 (true 19:10) | browser right | none | refused `clock_unconfirmed` |
| **F1 — the same, the clock warning confirmed** | 23 Oct 21:10 (true 19:10) | browser right | none | **selected `06XX`** |
| **F2 — a later restore at the true 21:10, from a backup that does not know F1** | 23 Oct 21:10 | browser the same | none | **selected `06XX` — F1's name again** |
| E1 — control: clock right | 24 Oct 09:00 | browser the same | none | selected `06Y9`, later than `06XV` |
| E2 — control: clock right, with the code | 24 Oct 09:00 | browser the same | `06XV` | selected `06Y9` |

**The finding: with the code requirement removed, today's name-picking code does not refuse a restore
from an old backup with the box's clock behind.** It refuses only until a person confirms the clock
(B1 → B2, D3 → D4), and then picks an earlier name than one already used; with a browser that
shares the box's wrong clock it asks nothing (B4). The typed code saves it only when the sheet
carries the newest name (D1); the sheet in the owner's own example carries an older one, and does
not (S). A restore in the same hour as a name it cannot see repeats that name even with right clocks
(C, C0) — because today's names change only once an hour; with a name per minute that case goes
away — and the "last hour" question covered it by waiting for the next hour (C2), but not a clock
days behind (B3). And a name taken by a box whose fast clock someone confirmed (F1) is taken again
later by a box whose clocks are right (F2). What did refuse, and is therefore a floor today, each proven by
the run:

- **the backup's own history** — A: `hour_not_later` from `hour-selection.ts:466-471`, fed by
  `projectHourHistory` (`hour-history.ts:100-106`). It holds only the backup's allocations:
  `readHourHistory` reads `invoice_series`, `registro_sif`, `fiscal_allocations` and
  `fiscal_reservations` (`hour-history-reader.ts:51-102`), not its sales;
- **the release the box runs** — A2: `clock_unconfirmed` (`hour-clock.ts:122-126`, through
  `canSelectHour`, `:154`, refused at `hour-selection.ts:427-436`), confirmation or not;
- **an unconfirmed clock disagreement** — B1, D3: `clock_unconfirmed` (`hour-clock.ts:114,119`,
  `:157`) — a floor only until somebody confirms;
- **a typed code carrying the newest name** — D1, against B2 as its control: `hour_not_later`;
- **a database still on the disk being restored onto** — D2: `hour_not_later` (it reaches the
  history through `recovery-preparation.ts:90-113,183-188`).

Two sources the owner named are not floors in today's code. **The bucket**: a restore takes one
source, never both (CLAUDE.md §5), so a restore from an archive never reads the bucket; a rebuild
from the bucket restores its newest copy, whose own history holds every name that streamed before
the box died (read, not run — the probe has no bucket case). **AEAT's list of a taxpayer's
installations**: no code asks AEAT for one; `reportedIdentities` come only from the typed form
(`hosted-hour-recovery.ts:86`) or a preparation's own saved state (`hour-selection.ts:383-386`).
AEAT's **clock** is a source today (`hour-clock-internet.ts:106-114`), and D3–D4 show what it does:
it flags, and a confirmation passes it.

**The extra check this design adds** (**my call**; slice 4a builds it, fiscal). Two parts.

- **Every time a box takes a name: §6.5's clock check** — a second clock from another machine, and
  the box within 30 seconds of it, ahead or behind, with no confirmation. That stops B2, C's
  90-second lag, D4 and F1; it stops B4 only when B4's browser runs on the box itself (a till with
  the same wrong date is the disclosed limit below).
- **At a first setup and a restore** — the two that cannot see every name already used:
  1. **The time floor also counts the backup's newest invoice record and the moment the backup was
     made**, not only its allocations, so a box whose clock is behind the backup's last sale never
     takes a minute that begins before that floor. (Amended 2026-10-22, slice 4a as built: when the
     first minute starting at or after the floor begins at most 150 seconds ahead of the box's
     clock, the box waits for it rather than refusing; further ahead it refuses `minute_not_later`
     and names that minute — the decisions list at the top, item 1.) This reads records; it changes
     none.
  2. **The name is taken 90 to 150 seconds after the check.** The box waits until its own clock has
     passed its checked reading by 90 seconds, then waits for the next minute to begin on its own
     clock, and takes that minute as the current one — it never takes a minute ahead of its own
     clock (A679 line 131). Why 90: if every reference clock is within §6.5's 15-second allowance,
     every box's clock is within 45 seconds of the true time when it takes a name. A name made just
     before this one, which this box cannot see, then begins at most 45 seconds after the true time
     of the check; this box's clock is at most 45 seconds slow, so the true time is at most its
     reading plus 45 seconds; that unseen name's minute begins at most 90 seconds after this box's
     reading, and the next minute to begin after that is later than it.

     While it waits, the setup or restore page says why and counts down to the moment it goes
     ahead (§6.5, "Every wait explains itself"; mock-up 8).

     Checked by a sweep rather than by this paragraph alone, run 2026-10-22 under Node v26.11.1:
     `node ~/waitron-campaign/a947r2-probes/restore-wait-sweep.mjs` (output beside it). It tries
     every half-second phase within a minute, gaps of 0–10 seconds between the unseen name and the
     check, and the two boxes' clocks at either extreme or exact, for a range of real reference
     errors. With this design's 90 seconds: no repeat for reference errors up to 15 seconds; a repeat
     becomes possible from 15.5 seconds (first at phase 14.5 s, the unseen box 45.5 s fast and this
     box 45.5 s slow). With the first fix round's 70 seconds, which had no allowance: a repeat from a
     reference error of 5.5 seconds (phase 24.5 s), the defect the third claim check found.

     The owner's words were "wait at most for the next minute"; this is up to two and a half
     minutes, for setups and restores only. The alternative, if the owner prefers it: take the
     current minute and disclose that a name made within the last two minutes or so by a box this
     one cannot know about could repeat.

What it still does not catch, disclosed: **a reference clock — a till, a phone, or the internet's —
more than 15 seconds wrong, in either direction**, at this box or at the box that took the unseen
name (the errors need not point the same way: one fast and one slow is the worst case in the sweep);
**every clock the box can compare being wrong together** (a till set to the same wrong date, with no
internet: B4's case with a separate device); and another of the taxpayer's venues taking a name in
the same minute, neither knowing of the other (§6.5).

**What the run proves, and what it does not — the owner's condition is not met yet.** Proven on
today's code: the five checks above that refused, and that with the code requirement removed a
confirmed or shared wrong clock, a stale sheet, a restore in the same hour as an unseen name, or an
earlier confirmed fast clock (F1, then F2) reuses or undercuts a name. **Not proven, because it is not built: that the new rules refuse.** _(2026-10-22: slice 4a added that test, `packages/fiscal-verifactu/src/minute-selection-unknown-name.test.ts`.)_ That proof is slice 4a's
committed test, `packages/fiscal-verifactu/src/minute-selection-unknown-name.test.ts`, run against
the minute code: B2, S, D4 and B4 (its browser sample arriving from the loopback source address and,
in a second case, from one of the box's own interface addresses) must refuse; F1's fast box must be
refused when it tries to take its name; a restore inside the same minute as a name it cannot see,
both clocks right, and one whose clock is 45 seconds slow with an unseen name taken just before by a
clock 45 seconds fast, must each take a later minute after the wait; A, A2, D1, D2 still refuse; E1 and E2
still select; and the new refusal is proven by deletion — with the clock rule removed, B2 selects
again. **Slice 4a removes the code from the sheet and the restore form only if that test passes,
in the same pull request.**

So for this design: the switch needs no sheet; a restore onto a box with no copy still needs the
sheet's key, and no longer its code.

## 7. When the old main box comes back

> **A1018, 2026-11-02:** item 1's boot check and «Seguir sin el equipo de reserva» are amended — see the dated A1018 block at the top.

Mock-up 4. The old main box powers on still believing it is the main box. Two things must happen
before it can do any harm, and **both are structural, not a runbook step:**

1. **It learns it was replaced before its first filing pass and before it serves a till.** At start it
   asks the spare (on the LAN, at the spare's own name) for the newest membership document — the
   boot reconciliation already does this for a configured peer and starts a fenced box as a
   secondary behind the read-only gate (§2). What is new is making the spare that configured peer
   at joining, and a till that reaches the box carrying a newer signed document handing it over
   (`persistNodeMembershipIfNewer`).
2. **A fenced box neither sells nor files.** Filing already needs `singleton_role = primary`, and a
   fenced box does not accept sales (§2). It does not answer the venue's name either (§4, item 5).
   Promotion marks the old main box `sell-only`, a standing
   `routableServers` still lists (`packages/membership/src/standings.ts`, `fence.ts`), so tills keep
   probing it — harmlessly, since it answers `acceptingSales: false` — until it rejoins. What is open is the order: the backlog records that "on
   the first boot after returning, a node runs as its stale-held-doc primary until the
   reconciliation restarts it; restart-based fencing leaves a one-tick window for one more fiscal
   pass on the superseded chain" (residuals, "Carry-ins"). Slice 5a closes it by deciding the role
   before the first filing pass, and when the spare cannot be reached at all the box waits rather
   than files: a box that has a spare and cannot find it does not assume it is still the main box.
   That last rule is **my call**; it trades a slower return for never filing on a chain that may
   have been superseded. It changes Ruling C7 for a box that has a spare — today an unreachable peer
   means "proceed" (`apps/server/src/membership-reconcile.ts`) — and the topology design's "proceed
   as primary" (§5.2). After a venue-wide power cut the main box may start first; it waits the
   minute or two until the spare answers, then carries on as the main box. Because it would otherwise stop a venue whose spare has died,
   the waiting box offers a manager «Seguir sin el equipo de reserva», with the same
   sign-in as the switch (§6.2) and the same "the other box is switched off" confirmation.

Then it **hands over its tail** — the rows it wrote that the spare never saw — and becomes the new
spare by itself once three checks pass (§7.2). The owner's 2026-09-24 decision, "a cut-off primary keeps streaming, into its own copy", with
the tail taken from that copy, was written for a box that is cut off but still running
(`docs/backlog/replication-cloud.md`, residuals). On a LAN the switch's first step is unplugging
that box, so on return its own `venue.db` *is* that copy, read directly, and nothing extra streams.
If the unplugging was skipped and the box kept running cut off from the spare, it has no store to
stream into; its database still holds everything, which is what the decision protects. In the Cloud
topologies the decision applies as written.

### 7.1 The tail, and the fix for the failed prototype scenario

> **A1018, 2026-11-02:** the tail is fiscal-only, and the S2 re-run gains a third control — see the dated A1018 block at the top.
>
> **A1018 Slice 9, 2026-11-03:** the re-run is in the [results note](../../research/2026-09-16-sqlite-failover-prototype.md#s2-re-run-with-a1018s-return-batch-2026-11-03): Parts F and G pass and the three controls fail; S2's row is still FAIL on Part D and Part E's second half, and whether the gate is read off F and G is the owner's call.
>
> **A1018 Slice 9, 2026-11-03, later:** the owner reads the gate from Parts F and G. Part D and Part E's second half are now controls of the retired design, expected to file twice, and S2 reads PASS — see the [results note](../../research/2026-09-16-sqlite-failover-prototype.md#s2-reads-pass-the-owners-reading-2026-11-03).

The topology design's tail shipper (§5.2) stands: one direction, once per return, `ledger` tables
only, rows keyed by the sender's node, parents before children, applied in one transaction. The
prototype's scenario S2 **failed** against it
([results](../../research/2026-09-16-sqlite-failover-prototype.md), "S2 — no second tax-agency
filing"): two shapes in its recorded run, and a third the review seat ran as a variant, which "is
**not part of S2's recorded run**". Each comes from **the sender filing after its batch was cut,
or its news not travelling**:

| Shape that filed a sale twice | Why | What removes it here |
| --- | --- | --- |
| A batch recomputed against a refreshed view of the receiver | The sender left out what the receiver already had, so the news that the sender had since FILED one of them never travelled | The batch carries the sender's **current state of every `envios`, `acks` and `envio_flujo` row it owns**, not only the rows the receiver lacks. Terminal-state-wins applies both ways (topology §5.2) |
| A batch taken while the sender was part-way through filing | A row was mid-filing when the batch was cut | The sender is **fenced before the batch is built** (§7, item 2), and a fence waits for answers already due (§6.4), so it starts no filing and has none in progress. What fencing cannot settle is a submission cut off by the power going: that row is `enviando` on the sender. The batch builder returns it to `pendiente` in the batch, as the restart reset (`resetInFlightClaims`) does at start, so the receiver files it and AEAT's duplicate handling settles it (below) without waiting out the five-minute recovery (`recoverStaleClaims`) |
| An unchanged earlier batch replayed after the sender filed (the variant) | The sender filed after the batch was cut | A fenced sender files nothing after it is fenced, so its state is **frozen**: every batch it can build is the same batch, and a replay applies nothing new |

The receiver also pauses filing for the sender's chains while a batch applies, as the topology
design already requires. The drain's per-chain block (`blockedSifIds`,
`packages/fiscal-verifactu/src/drain.ts`) is today built inside one pass from that pass's own
refusals, so the builder gives it an outside input; it is not a switch that exists yet.

**When two finished states disagree** — the receiver holds a record as refused while the sender
holds it as accepted, say — neither side wins: the apply opens a W41s filing case
(`packages/fiscal-verifactu/src/filing-cases.ts`) and leaves both facts recorded, because AEAT's
own copy is the only one that settles it.

**The fence makes the database frozen, and the frozen database makes every retry identical.** The
prototype could not show this, because nothing in it fenced a sender ("What this gate does NOT
establish": "Fencing a returning node. No scenario stops a node selling or filing"). So the gate for
the tail-shipper slice is to **re-run S2 with the fence modelled and the full-state batch**, with
the replay variant added to the scenario as a part of its own, and see it PASS — with two controls
that must still FAIL: the fence removed, and the batch cut back to the rows the receiver lacks. The
rig's drain has no five-minute recovery (the results note calls the stuck row "a **model gap**"),
so the re-run models the batch builder's return of `enviando` rows to `pendiente`, or a FAIL would
be the rig's rather than the design's. If S2 does not pass, the tail shipper is not built.

**One case begins at the switch, before any tail exists, and the rig cannot show it.** A record the
main box filed in its last second, after its last sync, reaches the spare still `pendiente`, and
the spare files it again. AEAT refuses the second with error 3000. The drain does not take that as
filed: it asks AEAT what it holds under that identity and counts the record filed only when the
fingerprint and installation match; missing evidence leaves the row waiting, and an original AEAT
holds as annulled is refused with `fiscal.duplicado_anulado` (`handleDuplicate`,
`packages/fiscal-verifactu/src/drain.ts`). So a byte-identical copy is settled as filed once the
spare can reach AEAT, which it needs for filing anyway. The annulled case — the main box filed a
cancellation in its last second too — opens a filing case on the spare; the cancellation itself
arrives with the tail. Both are named for slice 4b's tests, against the drain's real duplicate
handling, since the rig's stand-in for AEAT is not AEAT.

### 7.2 Becoming the new spare, by itself

> **A1018, 2026-11-02:** check 1 is A1018's return receipt, and the archive outlives any open reconciliation item or filing case — see the dated A1018 block at the top.

The owner, question 3: "Can it check the health status of the new primary and then decide whether
to wipe itself automatically?" Yes. Once its tail is handed over, the returning box **wipes itself
and becomes the spare with nobody touching it — but only when all three checks pass**, in this
order, each re-run from the start on a retry:

1. **The new main box holds every handed-over record, and the totals agree.** Not a "transfer
   finished" flag. Two parts, both required:
   - **Record by record.** The returning box sends, for every row in its tail, the row's table and
     key and what the new main box must hold. Rows that never change once written are compared
     exactly: an invoice record by its AEAT fingerprint (`huella`), any other such `ledger` row by
     a SHA-256 over its columns in a fixed order. Rows whose content changes by design are not
     compared by fingerprint, because the new main box may already have moved them on: the
     filing-state tables `envios`, `envio_flujo` and `acks` are `ledger` tables
     (`packages/fiscal-verifactu/src/classification.ts:13-15`), and §7.1 has the new main box file
     the old box's last records itself, so its row can read "accepted" where the old box sent
     "waiting". For those rows the check passes when the new main box holds the row and its state
     is the same as the one sent or further along this order, using the filing states the
     database allows (`packages/fiscal-verifactu/src/schema/envios.ts:54`): **not yet filed** —
     `pendiente` and `enviando`, equal here, since §7.1 returns `enviando` to `pendiente` in the
     batch — then **finished** — `aceptado`, `aceptado_con_errores`, `rechazado`, `detenido`, and
     `retenido` (a cancellation set aside with a filing case of its own, `drain.ts:861`). One step
     back is allowed: a finished row the new main box's reconcile has re-submitted reads
     `pendiente` again with `reconciled_resubmit_at` set (`schema/envios.ts:40-44`), and counts as
     further along. Two different finished states are §7.1's filing case — the row arrived, and
     the case keeps the archive (below). The builder lists, for every `ledger` table, which kind
     its rows are.
   - **The totals.** For every installation (SIF) the returning box holds **any** invoice record
     for — filed or not — the two boxes compare its number of invoice records and the fingerprint
     of its last record in chain order. A record the batch builder missed would leave the new main
     box one short, or with a different last fingerprint, even though every row that was sent
     arrived.
   - **Every record has its filing row.** Filing work is chosen only from `envios` rows marked
     `pendiente` (`packages/fiscal-verifactu/src/drain.ts:133,418,598`), and one is written beside
     each record as it is made (`backend.ts:252`). A record that arrived without its `envios` row
     would never be filed, and the two parts above would not notice. So, per installation, the two
     boxes also compare the number of `envios` rows, and the new main box confirms that every one
     of those invoice records has an `envios` row there; for each record not yet filed on the
     returning box, the new main box's row must be not yet filed or further along (the order
     above).

   This is the tail receipt the original design required; today `retireSelf` and
   `rejoinAsSecondary` lost the proofs that a box's rows reached the carrier before an irreversible
   step (backlog residuals, "retireSelf and rejoinAsSecondary lost their drain confirmations"), and
   this is that proof.
2. **The new main box is healthy.** All of, read from the new main box's own status, signed by its
   node key:
   - **selling**: `acceptingSales` is true, and its membership term is the one that fenced this box;
   - **filing**: its filing pass has run in the last five minutes, no record is refused, no filing
     case is open, and either AEAT answered it in the last fifteen minutes or nothing is waiting to
     be filed. With the internet down and sales waiting, this part fails — on purpose, since the
     owner's words were "filing to AEAT";
   - **its offsite copy current**: if the venue has a bucket, no `backup.stream_behind`, stopped,
     refused or unusable-settings alert is raised (`apps/server/src/alert-sources.ts`); if the venue
     has no bucket, there is nothing to check, and this box becomes its copy in a moment anyway.
3. **The returning box has archived its own database.** It writes a consistent copy of its own
   `venue.db` (the store's backup, not a file copy of a live database) to a folder on its own disk
   outside the venue folder the wipe empties, reads the copy back, runs `PRAGMA integrity_check` on
   it and compares its invoice-record count with the live file's. Only then does the wipe start.

When all three pass, it wipes its `venue.db`, joins as a fresh spare (dormant, as in §4; its old
SIF and series are never issued on again — if it is ever switched on, activation retires them and
it takes a fresh five-symbol minute name, §6.5), and follows. Its screen and the Servers screen say
so; nobody is asked.

**When a check fails**, the box stops before the wipe, says which check failed and why on its own
screen and on the dashboard's Servers screen, and keeps retrying every minute. A manager may press
«Convertir en equipo de reserva», after the same sign-in as the switch (§6.2), but that **overrides
only check 2** — a new main box that is selling but cannot reach AEAT, say. Checks 1 and 3 protect
records that may exist nowhere else, so while either fails the button is quiet and says why
(**my call**: the owner's words, "waits for a manager", leave which checks a manager may override
open; the conservative reading is that no manager can override the proof that the records arrived,
or the archive).

**The archive copy — what it is for and how long it is kept.** It is the old main box's database
exactly as it stood when the box came back. It is for: (1) a defect in the tail shipper found later
— the rows are still there to hand over again; (2) a filing case AEAT's answers open later about
one of its records — the original row and its chain are there to compare; (3) the new main box
dying before its copy reaches anywhere else. It is kept on that box's disk only — never streamed,
never in a backup, never shipped — for **90 days**, a starting value, then deleted by the box
itself, but only after it re-runs check 1's totals against whichever box is then the main box and
they still match; if they do not, it keeps the archive and raises an alert. It is kept longer while
any open filing case names one of its records, until that case closes. A newer
archive does not delete an older one. It holds what `venue.db` holds — sessions as hashes and
credentials sealed under the shared ring — so it is as sensitive as the database it copies, and it
stays on the box's own disk. The Servers screen lists each archive with its date.

## 8. Offsite copies with two boxes

> **15 November 2026:** this copy-up (slice 5e) is dropped; see §11's dated block.

When the venue has a bucket, the spare copies its store up to it, **mirroring rather than
accumulating** — deletions travel too. The prototype's S3 showed why: an additive copy into a place
holding another node's files restored that other node's ledger, with Litestream exiting 0
(topology §4.4, 2026-09-18). Two rules, both from the topology design: the copy-up writes only
generations the main box opened, and it never moves the bucket's pointer to a lower term than the one
the bucket already names. Restoring from the bucket stays exactly the slice-2 rebuild.

## 9. Placement, the installer, and what a second box costs

**Placement.** One box under the counter driving the counter screen, the other in the back room
(the hardware decisions, §5: "If the venue ever runs a second box this gets better, not worse: one in
the back room, one under the counter, and failover stops needing the internet"). **Both on the UPS
and both wired to the same switch.** A dead switch takes both boxes off the LAN at once, and no
failover covers it — the one single point this design leaves, said here so nobody discovers it.
Each box carries its QR label (§6.6) where a manager can scan it.

**Printers, the drawer and the counter screen.** Anything plugged into the main box by USB dies
with it. Under the hardware decisions' O5 the main box drives the counter screen and, usually, the
receipt printer and its drawer, so when the main box dies the counter till goes with it and the
switch is made from another till, a handheld, a manager's phone through the QR label, or the
spare's own screen (§6.6). The design therefore asks that, in a two-box venue,
the receipt and kitchen printers be on the network, not USB, so either box's print agent reaches
them (the agent already follows whichever box sells, §2; the failover-printing design,
2026-08-26, §3, runs agents on more than one host). A printer that must stay on USB is lost with
its box until it is moved, and the setup should say so when a second box joins.

**The installer (B3).** Both boxes are installed from the same stick, identically. The setup wizard
asks which job the box does — "Set up a new venue" or "Add a spare box to this venue" — so the stick
does not need to know.

**Cost to the venue** (estimates, from the deli hardware design §3, 2026-07-30, which priced the box
at "Local server — fanless mini-PC, 16 GB, NVMe … ~€250 … Estimate"):

- **About €250 for the second box**, the same model as the first — and only where the venue chooses
  a spare (question 4).
- **The UPS may need to be larger**: the deli design sized one ~650 VA unit (~€100, estimate) for
  one box; whether it carries two boxes, the switch and the tills through a power cut is a sizing
  check against the actual hardware, not done here.
- **Possibly a saving**: a box can drive a counter screen (hardware decisions, O5), so a two-counter
  venue's second box can also be its second till, which the hardware decisions price at €300–450
  for a separate machine. Whether a box's screen may serve as a till is B3's question 3; whatever
  B3 settles, a screen on the spare also shows its switch page (§6.6).
- **Running cost**: a fanless mini PC of this class draws 10–15 W (hardware decisions, §6), an
  estimate; no box has been measured.

## 10. After go-live: the Cloud

The same pieces carry over, which is why the spare speaks S3:

- **A Cloud standby** is a spare whose store is the Cloud bucket and whose follower runs in the Cloud
  (topology §4.1). The main box's stream goes to the Cloud instead of to a spare box, or to the spare
  box and on via copy-up.
- **A Cloud-hosted main server from the outset** streams to the Cloud bucket, and an on-site spare
  box follows that bucket (topology §4.2), buffering when the internet is down.
- **The contract with the Cloud side** — for lane D's D88 to agree — is: the venue prefix layout under
  `venues/<venue-id>/`, the generation names and their create-only marker, the signed `current.json`
  pointer and its conditional write, the follower reading a store it does not write, the membership
  document as the one statement of who is main, the five-symbol minute name every allocation takes (§6.5), which
  takes no names from Cloud ("Take no names from paper or Cloud", A679's restore table), and the
  switch's proof — a manager's own sign-in, no recovery sheet (owner, question 2: "we wouldn't if
  the user were starting failover on cloud").

W41s-10b ("Signed stream witnesses and fencing", lane E) designs a signed witness outside the box.
This design uses the pointer in the spare's store as the main box's outside witness on the LAN, and
adopts W41s-10b's format when it lands rather than inventing one.

**9 November 2026:** W41s-10b was retired. The format is the signed pointer in
`packages/stream/src/pointer.ts`, with A1418's signed generation claims.

## 11. Build order: slices 3–5, as pull requests

> **A1018, 2026-11-02:** 4e, 5a, 5b, 5c and 5d are mapped to A1018's build slices — see the dated A1018 block at the top.

> **Checked in the code, 15 November 2026 (lane A, read at main c1d9a91dcf; nothing new built):**
>
> - **4e is built** by A1018 Slices 2, 4, 5 and 6 (#2420, #2442, #2484, #2669). Asked to step
>   down, the main box starts no new filing batch but still sends one already claimed
>   (`apps/server/src/handover-stepdown.ts:89-95`, `packages/fiscal-verifactu/src/drain.ts:233`),
>   lets admitted work finish within the shutdown deadline (`handover-stepdown.ts:202-207`),
>   restarts restricted, and hands over a final copy with a signed summary that the
>   spare compares exactly, refusing `handover.copy_mismatch` (`handover-compare.ts`). Only a spare
>   accepts the offer (`handover-destination-api.ts:129`).
> - **5a is built** by A1018 Slice 3 (#2436): a box asks the other box before it sells or files,
>   waits for an answer, and an administrator can carry on (CLAUDE.md §5); a till hands a newer
>   chart to a box that answers with an older one (`apps/till/src/api/server-router.ts:370`).
> - **5e is not built, and the one backup service does not run on the spare.** The owner decided
>   on 4 November that scheduled backups are one service with swappable destinations (local
>   drive, own S3, Waitron Cloud). That service runs only on the box that files
>   (`apps/server/src/backup-supervisor.ts:266`, the same role check that turns on filing at
>   `boot.ts:2425`), and a spare stays in its waiting start (`boot.ts:2222`), which never reaches
>   the service (`boot.ts:3519`). The service has no rule about a paired spare, so on a two-box
>   venue the main box keeps sending scheduled backups to every destination. What a spare changes
>   is the live copy to the owner's bucket: once paired, the main box streams to the spare instead
>   (`stream-host.ts:329`), and a venue streaming to a bucket is refused when a spare joins
>   (`mirror-bundle-api.ts:343`, `mirror.bucket_stream_active`). Whether a two-box venue needs a
>   live copy off site as well as scheduled backups is with the campaign watcher.
>
> **Decision, 15 November 2026: 5e is dropped** (lane A's recommendation, cleared by the campaign
> watcher at 19:44, not the owner). Under the owner's one-backup-service decision, the main box's
> service already sends a two-box venue's scheduled backups off site, so a copy from the spare
> would add nothing. A two-box venue keeps no live copy in a bucket: joining still refuses while
> the venue streams to one. §8 and the 5e line in the slice list below record what was planned.
> A947's build is done until the owner's rehearsal on two real boxes (the paragraph after the
> slice list). _23 November 2026: the owner's emergency switch on two real boxes passed, and A947
> is complete; see the 23 November block under 3b._

Each line is one pull request. **Fiscal** ones wait for the owner to land (lanes land their own
pull requests except truly fiscal ones, owner 2026-10-21). Every slice adds its step to the stream
loop test (`apps/server/src/stream-loop.e2e.test.ts`), which grows into the two-box loop.

**Slice 3 — the spare keeps a copy.**

- **3a. Each box's own state leaves `venue.db`.** `node.db`'s first tables (the one migration);
  every box's signing key, and the spare's mode, mirror settings and break-glass verifier, move
  there (§4, items 2 and the `node.db` paragraph); the bundle's two new secrets; the stored
  main-box key and the three checks it guards. Not fiscal, but it moves the key that signs
  membership documents, so it takes the full review.
- **3b. The spare hosts the store, and joining brings the data.** versitygw in the box image, its
  licence notices, TLS under the venue authority, the pair's access key; each box's own name in its
  chart row and its certificate, and only the selling box answering the venue's name (§4, item 5);
  the main box's stream targets the spare; the first full copy over the LAN, measured on the pinned Litestream
  with the internet unplugged; the main box writes the spare's `nodes` row and adoption-pending
  closes; joining refuses while the venue streams to a bucket (until 5e). Not fiscal.

  **18 November 2026, the owner's two-box test
  ([3b plan](../plans/2026-11-04-a947-3b-spare-hosts-store.md), Task 6.11).** Run from 13:44 to
  19:19 by the owner with a guiding session. Both boxes ran build 7cf65e7eea, both pre-production.
  - **The main box** was the test box, `waitron.local`: Debian 13, 4 cores, 7.7 GB of memory, an
    86 GB disk with 13 GB free. It held a test venue that lane B had set up the day before, not
    the owner's venue and not a venue's real data, which is what Task 6.11 asked for. Its database
    was 4,063,232 bytes, plus about 0.9 MB of changes not yet folded into it.
  - **The spare** was a Lenovo ThinkCentre M710q Tiny: i7-7700T (4 cores, 8 threads), 16 GB of
    memory, a 238.5 GB NVMe disk, Debian 13.7.
  - **The internet was blocked, not unplugged.** A rule on the UniFi gateway blocked the two boxes
    from the internet, for both IP versions. Checked at 18:54 from both boxes: two outside
    addresses failed, and each box reached the other. Unlike unplugging, outside names still
    resolved through the gateway. The outside time servers could not be reached, but both boxes
    went on reporting their clocks as synchronised for the whole test, and the main box's restart
    took its time as confirmed that way (`clock_start.confirmed`, source "internet").
  - **Measured: the spare joined with the internet blocked.** Its `spare.first_copy_ready` line
    read `bytes` 4,063,232 and `ms` 12,095 (the 3b plan's D14 says where that count starts and
    ends). The spare put the copy in place and finished joining at 19:04:02, then restarted by
    itself as the spare. The main box's Servers page listed it as "Standby", its delay seen
    between 1 and 32 seconds, with "Last copy received" updating.
  - **Measured: the main box's restart did not wait.** Restarted at 19:09:37, it was healthy at
    19:09:44, and its `handover.start_check` line read `proceed` with the spare answered and
    counted. After the spare was removed at 19:17:14, a restart at 19:17:31 carried on with no
    other box to ask and was healthy at 19:17:38.
  - **Clocks.** Read at 18:54:44 and at 19:10:59: the main box and the spare were each within
    about 1 second of the Mac used for the test, both times.
  - **Not tested: the spare's watch of the main box, and so the emergency-switch prompt.** The
    main box's container ran with `WAITRON_ENV=dev`, set by lane B's test set-up.
    Development mode switches off Waitron's mDNS responder, the service that answers the box's
    own `.local` name on the venue's network. So the main box's own name,
    `box-158e.waitron.local`, answered nowhere, and the spare's page said "This spare cannot reach
    the main server" throughout. The join still worked only because the main box's operating
    system announces `waitron.local` itself. The session judged this an effect of the test
    set-up, not shown to be a product fault. A rerun needs a main box that is not in development
    mode: A1549 in [the backlog](../../backlog.md). (Run on 20 November 2026: see the block below.)
  - **Where the screens differed from the guide.** Entered as the main box's address,
    `https://192.168.10.10` was refused (`mirror.primary_url_invalid`) and only the name
    `https://waitron.local` worked; neither the guide, the field's hint nor the refusal says an
    address in numbers is refused. After the spare restarted, the page the join was started from
    stayed on "This server is joining" and never moved on, because the address it was opened at
    had stopped answering.
  - **The faults it found, and where each went.** Three in the install script
    (`deploy/waitron.sh`) were fixed the same evening in pull request
    [#3789](https://github.com/clintongormley/waitron/pull/3789), lane B's item
    WAITRON-SH-FRESH-BOX; two of the three fixes were run on a Debian 13 container, and no whole
    install on a real fresh box was run. Still open when this note was written: a joined spare that
    reports itself unhealthy from then on, and a normal first step of joining logged as an error,
    both lane J's item SPARE-AFTER-JOIN; and the joining screens' wording and the joining page
    that never moves on, lane B's item TWO-BOX-TEST-FOLLOWUPS.

  **20 November 2026, the owner's rerun (A1549): the spare's watch, the switch prompt and a full
  emergency switch.** Run from about 14:50 to 17:16 Madrid time (all times below are Madrid time)
  by the owner with a guiding session. Both boxes ran build eca67e9dcd, pre-production.
  - **Set-up.** The main box was the same test box, reset with `waitron.sh reset` and set up as a
    new pre-production venue by the owner, NOT in development mode. Moving the development compose
    override aside was not enough on its own: a venue set up in development mode records
    `WAITRON_ENV=dev` in its own `state/trading.env`, so the box stayed in development mode (no
    `mdns.responding`) until it was reset. After setup the main box answered
    `box-db91.waitron.local` and `waitron.local`; `dns-sd -G v4 box-db91.waitron.local` from the
    Mac returned 192.168.10.10. Backups were turned on to a folder (`/var/lib/waitron/backups`).
    The spare (the Lenovo) was reset with `waitron.sh --reset --yes install eca67e9dcd`; the
    internet was not blocked this time.
  - **Found and fixed: a reset spare showed the connection-repair page.** Resetting a box that
    had joined another left an empty `tls/` folder, and the next start served "The server's secure
    connection needs repair" instead of setup. Control on the same box: removing the empty folder
    and restarting minted a new certificate and reached setup. Fixed in
    [#3881](https://github.com/clintongormley/waitron/pull/3881) (the script's reset and the setup
    wizard's reset).
  - **Measured: the join.** Four refused sign-ins first (three wrong passwords, one unknown
    account; typing errors). Then `spare.first_copy_ready` read `bytes` 3,735,552 and `ms` 12,025,
    and the spare finished joining at 16:49:46 as `box-0793.waitron.local`. The main box logged
    `stream.spare_store_refused` (`mirror.peer_unresolved`) once at 16:49:34, then
    `stream.streaming` at 16:49:42; and `spare-settings.send_failed` (404) once at 16:49:40. Servers
    showed the spare as Standby, 23 s behind. The joined spare presented a certificate under the
    venue's authority: `curl --cacert` with only that authority verified it, and the owner's
    Chrome opened it with no warning, though the owner had skipped installing the spare's own
    certificate before joining.
  - **Measured: the spare's watch of the main box.** With the main box answering, the spare's page
    showed no "cannot reach the main server" line. The owner then unplugged the main box's network
    cable at about 16:55:48 (the Mac lost its health check at 16:55:50). The spare logged
    `main_silence.silent` at 16:56:16, and its page read "The main server has not answered for 24
    seconds. Open the switch page" from 16:56:19.
  - **Measured: the switch prompt on a till.** A till (Chrome on the Mac) first showed only its
    status line ("waitron.local: unreachable · box-db91.waitron.local: unreachable ·
    box-0793.waitron.local: standby, not promoted — Local server unreachable — waiting for the
    standby to be promoted"), then the red strip "The main server is not answering" with **Switch
    to the spare server**; the second's time was not captured. The till then showed
    "waitron.local: standby", the spare having taken the venue's name as designed. The button
    opened the spare's `/handover/emergency` page with `back=` the till.
  - **Measured: the full emergency switch.** Check this copy restarted the spare at 17:00:46 (it
    logged `handover.copy_mismatch` first; the page then showed the copy as expected). The owner
    declared and proceeded; `promotion.completed` at 17:07:40, and by 17:07:51 the spare answered
    `/api/node` as `serving-primary`, term 2, accepting sales, under both its own name and
    `waitron.local`; its start check read `proceed`, the old box `unreachable`, not counted. It
    took a backup to the folder at 17:07:51. New series `FS-0E757`, `FF-0E757`, `FR-0E757` beside
    the old box's `…-0E73Z`; the owner's €1.00 sale became `FS-0E757/1` at 17:13:37, its
    `registros_facturacion` row the first of a new chain (no previous record).
  - **Measured: the old box returning.** The owner plugged the old box back in at about 17:14:27.
    It stopped at 17:14:27 (`loop.stopped`, `mdns.stopped`), restarted at 17:14:32, and answered
    `/api/node` as `sell-only`, term 2, `acceptingSales: false` from 17:14:35, answering only
    `box-db91.waitron.local`. A poll at 17:14:27 still read `acceptingSales: true` while it was
    stopping. Its log names no reason for standing down.
  - **Measured: the old box rejoins as the new spare, but the switch never closes.** The old box
    showed "waiting to return its invoice records… Do not reset this box" for 35+ minutes; it
    held 0 sales and 0 invoice records, and a return with nothing in it never reaches "confirmed"
    (`apps/server/src/return-records.ts:58`). It was reset and joined the new main box as
    `box-5e40.waitron.local` (Standby, 36 s behind at 20:05): rejoining works. A controlled
    **Hand over the venue** to it was then refused, `handover.operation_in_progress`: the new main
    box still held the emergency switch as an open operation (state `activated` since 17:07:40),
    and no running code moves an emergency operation on to `return_complete` or
    `return_abandoned` (read). So after one emergency switch the venue cannot hand over again, and
    the replaced box's row (labelled "Former primary, now only sells", though it neither sells nor
    files) has no way to be removed. Campaign item A1561; a go-live blocker for failover.
    _2026-11-21, A1561: an empty return was already confirmed; the likeliest reason the return
    never arrived, not reproduced on the boxes, is that the start gave the return sender no venue
    certificate authority. The new main box now closes the handover once the old box's records are confirmed, or when an administrator
    chooses **Will not return** on Servers, and a former main box can then be removed._
  - **Test set-up effect, not the box image:** after the old box returned, `waitron.local` from the
    Mac resolved to it again, because that test box's operating system is named "Waitron" and runs
    avahi. The box image (`deploy/box/mkosi.conf`) installs no mDNS daemon; a `waitron.sh` install
    on a Debian host named "waitron" would show the same clash.
  - **Not measured:** the till's strip time to the second; a passkey sign-in; the switch labels;
    the spare-host clock (the internet time service was reachable throughout).
  - **Where it went.** The owner asked that findings be queued, not fixed during the run. Screen
    findings, in the owner's words, are campaign items A1555–A1559; the joining and switching
    screens (wall-of-text pages, the trust page pointing at `waitron.local`, the main box's
    password typed on the new box, the switch page's time zone taken from the browser —
    Europe/Rome against the venue's saved Europe/Madrid — and the series page that does not wait)
    are A1558, which starts with a plan for the owner.

  **23 November 2026, the owner's second rerun: the emergency switch with a till signed in.** Run
  from about 19:10 to 19:28 Madrid time by the owner; the campaign watcher relayed it at 19:28.
  - **Set-up.** Lane K set up both boxes fresh on build c8feeb29c9, as a new venue in preparation.
    This time the Lenovo was the main box, at `https://waitron.local`, and the test box
    (192.168.10.10) was the spare, following. No till was enrolled beforehand. The owner was asked
    to enrol a till, switch the main box off, and switch over from the till.
  - **Seen.** The owner: "the switch happened and the till connected, all very smooth!" The owner
    then made a sale on the new main box ("done"). The Lenovo came back, stood down and showed
    "This box no longer runs the venue". The new main box's Servers page listed it as "Replaced;
    not selling".
  - **Result.** The two points that failed on 20 November now pass: the switch screens, and the
    till signing in on the box that took over (the watcher's summary). With this run, A947's build
    and its check on two real boxes are complete, and its backlog entry is retired.
  - **Not in the record:** which device the till was, whether the internet was reachable, a
    passkey sign-in, and the clocks. Of the rehearsal this section's last paragraph asks for, the
    record does not show a plug pulled mid-sale, the old box rejoining as the spare, or a switch
    back. These stay open in the backlog's
    [failover residuals](../../backlog/replication-cloud.md#replication-membership--failover--residuals-afterwards).
  - **Where it went.** The owner's findings on the pages went to two campaign items: lane D's
    SWITCH-RERUN-FIXES (the switch screens and the till) and lane B's OLD-BOX-PAGE-FIXES (the
    replaced box's pages).

- **3c. The spare follows.** The waiting start mode; `restore -f` into the follower copy (follow mode
  exists at tag v0.5.18, `cmd/litestream/restore.go:38`, but has never been run in this repository —
  measure lag and a byte-identical restore against a direct one); the three alerts; the "Spare box"
  row on the Box status page and the Servers screen (mock-up 3). Not fiscal.

**Slice 4 — switching.**

- **4a. The five-symbol minute name, for every allocation.** **Fiscal — the owner lands it.** It
  needs nothing from slice 3 and **lands first, before 4b** (whose promotion takes its name) and
  before A993's automatic change (A940's design), which takes it too; built by whichever lane holds
  A679's remaining work, or here. Pre-live: no compatibility code and no reading of four-symbol
  names; development and demo boxes are reset (§6.5). What it changes, by file and line (read on
  2026-10-21 at `dad6caf1c`; tests that assert a four-symbol code change with them and are not
  listed):
  - **The code itself, four symbols of hours to five of minutes.**
    `packages/fiscal-verifactu/src/hour-identity.ts:3-6` (epoch, `HOUR_MS`, `HOUR_COUNT = 32 ** 4`,
    alphabet), `:17` (four digits written), `:24-29` (decode), `:31-33` (`isHourIdentity`: length 4);
    `hour-clock.ts:37-39` (`HOUR_MS`, `END_MS` from `32 ** 4`); `hour-selection.ts:70-72` (the same
    two), `:99-101` (the `-0000` placeholder that checks bases), `:148-153` (a recorded choice's
    code re-derived from its time), `:464-467` (current hour, greatest spent hour), `:528` (the
    chosen code); `hour-history.ts:11,100-101` (`greatestSpentHour`), `:78`; the `-0000` placeholder
    again at `hour-history-reader.ts:23-26` and `hour-dormant-standby.ts:75-79`;
    `allocation-envelope.ts:195-197,448`; `backup-verification-history.ts:227`;
    `backup-verification.ts:133` (a history row whose code is not an hour code reads
    "unsupported"); `initial-hour-setup.ts:53,64,331`; `hour-throwaway-allocation.ts:34`; the test
    fixture `apps/server/src/testing/backup-verification-fixture.ts:123,126,313`.
  - **The waits and the "last hour" question.** The question's text: `setup/first-hour.ts:444`
    (English) and `:488` (Spanish), its radio buttons `:557-559`, its value sent at `:283`; the
    command-line prompt `initial-hour-setup.ts:186`; the restore form's version, "Has this taxpayer
    started setup or recovery during this UTC hour?", `setup/recovery-hour.ts:342` and `:376-377`,
    its radio buttons `:467-475`, sent at `:292`. In the selection, the `answer` field
    (`hour-selection.ts:31,35,47,141,241,304-307,377-382`) and its wait for the next hour
    (`:492-523`, the target set at `:498`); a saved wait must fall on an hour (`:165-173`,
    `% HOUR_MS`). The hosted proposal's shape `["action", "answer", "installationCodes"]`
    (`hosted-hour-recovery.ts:78-87`). In their place: §6.5's minute rules 1–5 and §6.7's setup and
    restore floor, its two rules.
  - **The clock check, at every allocation.** `hour-clock.ts:114` (120 seconds → 30, measured from
    each other clock's reading, ahead or behind); the confirmation path `:119`, `:134-139` and
    `:141-157` goes — no confirmation passes the clock any more, and a check with no clock from
    another machine refuses (§6.5); the hour-boundary wait `:120-121` and `:148-151` goes. The
    browser sample needs the request's source address, so the route that carries it
    (`hosted-hour-recovery.ts:97-113`) learns whether its source address is the loopback address or
    one of the box's own interface addresses — the source, never the name the request was sent to
    (the app runs on the host's network, `deploy/compose.yml:17`). The setup
    screens' confirm-the-clock controls go with it (`setup/recovery-hour.ts:288-289`, the
    `confirm-clock` call). The spare's early clock alert joins §5's alerts (slice 3c).
  - **CLAUDE.md §5**, in the same pull request: its sentence "the box does not mint an
    installation number from its clock or a counter" is amended, since every allocation here names
    its installation from the clock. Checked with `git log -S`: the sentence came in with #1700
    (W41s-4, 2026-10-14); #1752 (A679, 2026-10-20) then made a restore's number come from the box's
    clock (`encodeHourIdentity(now)`, `hour-selection.ts:528`) without touching it, so it was
    already stale after #1752. Whether "mint" was meant to exclude a name derived from the clock
    and checked against history is an assumption I could not check.
  - **The recovery sheet's code and the restore form's field.** `recovery-document.ts:12,51,62-66`;
    `recovery-pdf-content.ts:22,121` (the printed «Código de instalación»);
    `completed-recovery-document.ts:51`; `initial-hour-setup.ts:127,292-294`;
    `setup/first-hour.ts:355`; the form `setup/recovery-hour.ts:18,25,120,181-186,293,337-339,359,
    371-373,394,426-437`; `reported-hour-codes.ts:5-16` with its callers
    `hosted-hour-recovery.ts:86`, `hour-selection.ts:288-291` and `setup/recovery-hour.ts:183`; the
    selection's `reportedIdentities` (`hour-selection.ts:37,48,134-139,189-201,242,383-386,396`);
    test harnesses that send codes, `apps/server/src/testing/staged-hour-crash.ts:205,234,281`,
    `testing/staged-hour-restore.ts:195,223`, `apps/server/test/hour-recovery-host.ts:299,409`,
    `test/owned-hour-setup.ts:96`, `test/hour-recovery-delivery.ts:18`.
  - **The backup's time floor** (§6.7, the floor's rule 1): the history reader `hour-history-reader.ts:51-102`
    also reads the backup's newest invoice record time, read-only, and the selection the backup's
    creation time.
  - **Printed numbers**: the receipt tests print a five-symbol number on 58 mm and 80 mm
    (`apps/server/src/receipt-document.ts:212-218`, `packages/printing/src/layout.ts:8`), and check
    the receipt's QR code (§6.5, "On paper").
  - **Runbooks**, in the same pull request: `docs/operations/hour-recovery.md:11,40` (the typed
    four-character code) and `docs/operations/first-live-fiscal-setup.md:20,33,42` (the "last hour"
    question and the sheet's code).
  - **The setup page and the restore page explain every wait** (§6.5, "Every wait explains
    itself", added 2026-10-22): the why, the what-to-do and a live countdown during the 90 to 150
    seconds; with no second clock, what will end the wait and a check every 15 seconds; at zero, a
    fresh clock check before the box takes the name. The confirm-the-clock controls and the "last
    hour" question go from both pages.
  - **Tests it adds**: §6.5's rules (two names in one minute, a third, a known later minute inside
    and beyond 150 seconds, the refusal naming its time, the durable record before activation); a
    five-symbol series with hyphenated and slashed prefixes beside the retired forms; and
    `packages/fiscal-verifactu/src/minute-selection-unknown-name.test.ts`, §6.7's old-backup cases
    with its proof by deletion.
- **4b. Promotion from a followed copy.** Stop, verify, check the person, `promoteMirrorToPrimary`
  with 4a's name and W41s's activation, the stored-key check, restart, the in-flight reset; tests
  for the spare re-filing an inherited record against the drain's real duplicate handling (§7.1).
  **Fiscal.** Built as
  [`2026-11-14-a947-4b-promote-from-followed-copy.md`](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-14-a947-4b-promote-from-followed-copy.md)
  (2026-11-14): the in-memory passkey challenge moved to 4c (watcher, 2026-11-14 16:12), and the
  switch page offers the copy the spare took when it joined, dated, when the followed copy cannot be
  taken (owner, 2026-11-14 16:16).
- **4c. Devices follow, and the take-over screens.** The strip, the dialog and its refusals (a till
  or the spare still reaching the main box), the switch's proof — a passkey or a password and, when
  enrolled, a code, on a till as on the dashboard (§6.2), and the dialog's explained waits and
  countdown (§6.5, "Every wait explains itself") — `node.promote` at the till, the venue name
  and certificate on the spare after promotion, the router's switch (no "print a new sheet" prompt:
  the owner dropped it, §6.7), and the card-payment ownership rule A764 asks for. Not fiscal, but it lands after 4b.
  Built to [`2026-11-14-a947-4c-devices-follow.md`](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-14-a947-4c-devices-follow.md)
  (2026-11-15): a till or handheld shows the strip after 20 s and opens the spare's own switch page,
  which links back to it; the till says "server" («servidor»), not «equipo»; no "ask for help" line
  when the clocks differ. On the till's sign-in screen everyone sees the switch button; a
  signed-in person sees it only with `node.manage`. The spare's
  page asks for a `node.manage` sign-in (plan D2). The switch page's no-second-clock wait also says
  «servidor» (a test forbids «equipo» there) and that it carries on by itself "while this page
  stays open"; A1018's controlled handover page keeps "Connect the box to the internet, or open this
  handover page on another phone or laptop." and "Keep this page open, or continue on the other
  device." Moved to 4d (watcher, 2026-11-14 22:01): the dashboard's entry, the
  spare's banner, the same-site cookie measurement and the switch's passkey.
- **4d. Reaching the switch from any device.** The spare's switch page; the spare answering the
  venue's name with only that page while the main box is silent, and stopping when it answers; the
  QR labels; the switch page's explained waits, including the "no second clock" text on the
  spare's own screen (§6.5); passkeys checked against the venue's and both boxes' own origins; measured on the till
  hardware: two-part `.local` names, the name cache after the main box dies, and a passkey at each
  way in (§6.6). Not fiscal.
  From 4c (2026-11-15): the dashboard reaches the switch by reloading (no dashboard strip), the
  spare's own banner when the main box is silent, the #257 same-site cookie measurement in a real
  browser on two `.local` names, and the switch's passkey (until then a password, plus a code when
  one is enrolled).
  4d-1 built (2026-11-15) to [the 4d plan](https://github.com/clintongormley/waitron/blob/0baa2c3869d2a4b5e4f7e632c081ad0b8da7a2ec/docs/superpowers/plans/2026-11-15-a947-4d-reach-the-switch.md), which
  departs from this design in six places: labels printed from Servers, not at joining; the label's
  words and the `/handover/emergency` path; nothing on the spare's own screen beyond the switch
  page; no passkey for the controlled handover; the name announced and withdrawn rather than its
  lifetime shortened; and the spare's banner on its closed page rather than Box status. Its D4 also
  serves, at the venue's name once the main box answers again, a short page that reloads, beside the
  switch page.
- **4e. The hand-over.** The main box fences on request, waits for answers already due, syncs, and
  reports its last change; the spare waits for exactly it. **Fiscal** (it fences a filing node).

**Slice 5 — the old main box comes back.**

- **5a. Fenced before the first pass.** The spare is the configured peer; boot decides the role
  before the first filing pass; a box with a spare waits for it rather than proceeding (the change
  to Ruling C7) with the manager's override; a till hands a newer document to a box it reaches.
  **Fiscal.**
- **5b. The prototype re-run.** S2 in `bench/sqlite-failover` with the fence, the full-state
  batch, the replay variant as a part of its own and the `enviando` return modelled, and both
  controls. The gate for 5c: no PASS, no tail shipper. Not fiscal (a rig).
- **5c. The tail shipper.** Sender and receiver, terminal-state-wins both ways, a filing case where
  two finished states disagree, and the per-record receipt (§7.2, check 1). A fresh-context review
  of its own before it is built (topology §5.2, risk 2). **Fiscal.**
- **5d. Becoming the spare by itself.** The three checks of §7.2, the archive and its 90-day expiry,
  the guarded wipe, a fresh dormant spare, the screens for a failed check and the manager's
  override of check 2 only (mock-up 4). **Fiscal** (it wipes a filing node's database).
- **5e. Copy-up — dropped 15 November 2026** (the decision in the dated block at the top of this
  section). As planned: the spare mirrors its store to the owner's bucket, deletions included,
  generation and pointer rules (§8); joining stops refusing a venue with a bucket. Not fiscal.

**Before the first venue goes live on two boxes:** a rehearsal on two real boxes on one switch —
pull the main box's plug mid-sale, switch from a reloaded handheld, sell, power the first box back,
watch it hand over and rejoin by itself, switch back — with the internet unplugged throughout, and
the clocks of both boxes and every till read at the start and the end, to check the 30 seconds of
§6.5. The rigs prove the parts; only the rehearsal proves the venue's evening.

## 12. Questions for the owner — all answered 2026-10-21

Asked one at a time in the campaign's questions file by the watcher, each with a worked example
(`docs/backlog/mockups/a947-two-box-failover/question.txt`, which keeps the questions as asked).

1. **Who switches to the spare: a manager, or the boxes by themselves? Answered: A, a manager, from
   any till** (about 09:25), as recommended: the red strip after 20 s, «Cambiar al equipo de
   reserva», and a refusal with a lossless hand-over when the main box is still up. **Follow-up**
   (about 09:35): "For the failover we can't wait one hour. We need to have an emergency suffix or
   prefix to enable going live immediately." → §6.5, slice 4a; replaced by follow-up 5.
2. **What proves it is a manager at the switch? Answered** (about 11:35): "The authenticator code
   may not exist. I think we ask for the passkey or password (+authenticator code if configured).
   I'm thinking we don't ask for the recovery key, we wouldn't if the user were starting failover
   on cloud. … Also we should ask for the same info on the till." → §6.2. In the same message:
   the till may die with the main box (→ §6.6) and "Do we need the recovery key for anything?"
   (→ §6.7).
3. **When the old main box comes back, what does it do by itself? Answered** (about 11:40): "Can it
   check the health status of the new primary and then decide whether to wipe itself
   automatically?" → §7.2: by itself, after three checks; a manager only when a check fails.
4. **Is a spare box required for every venue? Answered: A, a choice** (about 11:45), as recommended
   → §4.
5. **Follow-ups, about 22:25, on the first revision.** "Every series name is five symbols that
   encode the UTC minute, always" — one form for setup, switch, restore, re-registration and A993's
   change, the "last hour" question gone (→ §6.5, slice 4a). "The recovery sheet no longer carries
   the installation code, and nothing asks for a reprint after a new series", on the condition
   "prove it": a test showing that a restore from an old backup with the clock set behind refuses
   rather than reuses a name (→ §6.7: today's code does not, so this revision adds the floor).

**What is left for the owner:** approval of this second revision before the build is planned
(given 2026-10-22 at about 02:40; the amendment of about 03:12 adds §6.5's explained waits). The
calls marked **my call** are the ones to look at:

- **The clock check** (§6.5): 30 seconds instead of 120, every time a box takes a name; a second
  clock from another machine required (judged by where the request comes from); a box clock behind
  **or ahead** by more than that refused, with no confirmation (the ahead half following lane A's
  decision after the review); a 15-second allowance for a reference clock's own error. Its cost:
  when two clocks disagree by more than 30 seconds nothing takes a name — a drifted spare cannot be
  switched to, a drifted till blocks a right box, a drifting main box would go unseen — hence the
  clock alert on every box; and a box with no internet and a wrong clock has no way, in this design,
  to be put right (§13). The hour-boundary wait dropped.
- **Two departures from what the owner said.** A second switch in the same minute normally waits
  under a minute, but up to 150 seconds at the worst the clock check allows, where goal 2 says "at
  most for the next minute". A setup or a restore takes its name 90 to 150 seconds after the
  check (§6.7), where the owner expected at most the next minute; the alternative is no wait and a
  disclosed residual.
- The spare answering the venue's name with its switch page while the main box is silent (§6.6); a
  manager overriding only the health check, and the archive kept 90 days (§7.2).

And the owner's "prove it" condition is **not yet met**: §6.7's run shows today's name-picking code fails;
the proof that the new rules refuse is slice 4a's committed test, on which slice 4a's removal of
the code depends. _(2026-10-22: slice 4a added that test, `packages/fiscal-verifactu/src/minute-selection-unknown-name.test.ts`.)_

## 13. What this design does not settle, for the builder

- The exact names of the three alerts and the error codes, against their siblings.
- The 20-second strip delay and the one-minute and two-minute alert bounds are starting values, to be
  checked in the rehearsal; so are §7.2's five- and fifteen-minute filing bounds and the archive's
  90 days.
- The exact form of each box's own name and of the QR label's wording (§4, item 5; §6.6).
- Whether the router or the name carries a till across the switch, in each browser (§6.3, item 4).
- Whether every till platform resolves a two-part `.local` name, and how long a device keeps the
  dead main box's address (§6.6; slice 4d measures both).
  > **Pointer, 2026-11-15 (4d Task 8).** The lane's browser measurements (the device cookie and a
  > passkey across `waitron.local` and a server's own name) and the owner's checklist for the
  > tills and phones: [2026-11-15-a947-4d-measurements.md](../../research/2026-11-15-a947-4d-measurements.md).
  > The cookie reaches a server's own name only when it names the venue's domain, which by reading
  > a box does not set today.
  >
  > **Pointer, 2026-11-15.** The image now sets it (`WAITRON_VENUE_DOMAIN=waitron.local`,
  > `deploy/Dockerfile`).
- The card payment in flight at the moment of the switch (A764).
- The clock check's 30 seconds is a starting value: how far tills and boxes drift with the internet
  down is not measured, and the rehearsal measures it (§6.5).
- How a person puts a box's clock right when §6.5's clock check refuses it — at a setup, a
  restore or, worst, a switch: A798 no longer has the box correct its own clock (A798 design,
  line 33), and A798-B switches on the host's time synchronisation
  (`docs/backlog/box.md:366-373`); a box with no internet and a wrong clock needs a way this
  design does not give.
- B3's first setup on the box's own screen: that browser shares the box's clock, so with no
  internet the setup is refused unless a phone or till on the venue's network opens the setup page
  as well (§6.5, rule 1 of the clock check). B3's setup flow needs to allow for it.
- B3 §7.5's «Guarda esta hoja aunque otra la sustituya» on the recovery sheet assumes later sheets;
  with one sheet per box and no reprint (§6.7) B3's next revision rewords it.
- A993's automatic change runs at a start with no person present, so it has no browser clock: it
  needs the internet clock, or waits for a person. If it waits, the box sells nothing until a second
  clock exists — and at a one-box venue whose counter till is the box's own screen (B3's default)
  with no internet, that means a phone opening a page before the first sale: an outside dependency
  blocking a sale, which CLAUDE.md §5 ("Nothing EXTERNAL may block a sale") forbids. A940's revision
  must decide it.
- A switch started on the spare's own screen with no internet has no second clock and is refused
  (§6.6, way 3); the manager switches from a till or phone instead.
- A reference clock (till, phone or internet) more than 15 seconds wrong can still lead to a
  repeated name at a setup or restore (§6.7); the 15-second allowance is a starting value.
- A browser in a container on a Docker bridge network — a kiosk B3 might run — has an address that
  is none of the host's own, so it would count as another device's clock while sharing the box's.
  Slice 4a's rule looks only at the host's own addresses; B3 must not run a kiosk that way, or must
  extend the rule. The same holds for the server itself run under a bridge network or Docker
  Desktop (`deploy/compose.yml:21-24`): a browser on that host arrives from the bridge's gateway,
  which is not one of the container's own addresses, so the host's own screen would count as
  another device. The box runs with the host's network (`deploy/compose.yml:17`), where the rule
  holds.
- Sizing the UPS for two boxes.

## Provenance

| Claim | Source | How established |
| --- | --- | --- |
| The owner's go-live words | owner, watcher session 2026-10-21 ~08:25 | quoted in queue item A947 |
| The owner's four answers and their follow-ups | owner, watcher session 2026-10-21 ~09:25–11:45 | quoted from the campaign's questions file |
| Approval of the second revision; the typed time on the box's own screen proposed (~03:05) and withdrawn (~03:10); every wait explained with a countdown (~03:12) | owner, watcher session 2026-10-22 | quoted from the campaign's owner-answers file in the brief for the amendment |
| Litestream 0.5.17 refuses a second replica | `cmd/litestream/main.go:794-795` at tag v0.5.17 | `curl` of the raw file, 2026-10-21 |
| Follow mode exists at tag v0.5.17 | `cmd/litestream/restore.go:39` at tag v0.5.17 (`fs.BoolVar(&opt.Follow, "f", …)`) | `curl` of the raw file, 2026-10-21; never run in this repository |
| versitygw is Apache-2.0 and maintained | GitHub API `repos/versity/versitygw` | `curl`, 2026-10-21 |
| The conditional write holds on versitygw 1.8.0 | `apps/server/src/stream-loop.e2e.test.ts`; results note, "Standing obligations" | read |
| The bundle carries the authority's public certificate only, no series under hour codes, and no data | `apps/server/src/mirror-bundle.ts` (`readFile(caCertPath(…))`, the `on-activation` refusal), `finish-adoption.ts` | read 2026-10-21 |
| A box's signing key is a `tenant_credentials` row, one per database | `apps/server/src/node-identity.ts` (`membership.node_key`); the table's primary key is `purpose` | read by the fresh-context review, 2026-10-21 |
| Credentials are sealed under a key from each box's own environment | `packages/credentials/src/keyring.ts` | read 2026-10-21 |
| Dormant until take-over, with re-authentication and the offline confirmations | W41s-4 decision A, owner 2026-10-12 | [2026-10-12-w41s4-standby-activation-decision.md:39-41](https://github.com/clintongormley/waitron/blob/ebd0cc11d3bb50e77f2ace2b2ed8cb764b65375f/docs/superpowers/plans/2026-10-12-w41s4-standby-activation-decision.md) |
| No register; promotion selects its hour; strictly later; four symbols, never lengthened; one typed installation code for a recovery; 120-second clock check; promotion's preparation still open | A679, owner-approved 2026-10-16; PDF decisions of 2026-10-19 | `docs/superpowers/specs/2026-10-16-a679-hour-coded-series-design.md` lines 3, 31, 37-43, 64-66, 74, 120, 122, 131-134, 149, 215, 353-355, 399, re-read 2026-10-21 for the second revision |
| Five symbols of minutes, always; the sheet without the code and no reprint, on condition of a test | owner, about 22:25 on 2026-10-21 | quoted from the campaign's questions file in the brief for this revision |
| The hour code is exactly four symbols; a selected hour at or below the greatest spent hour refuses; the wait runs to the next hour | `packages/fiscal-verifactu/src/hour-identity.ts:3-6,17,31-33`; `hour-selection.ts:464-471,492-523,498` | read 2026-10-21 |
| Every place slice 4a changes | the `file:line` list in §11, slice 4a | `git grep` for `hour-identity`, `encodeHourIdentity`, `decodeHourIdentity`, `isHourIdentity`, `isHourAllocatedSeries`, `32 ** 4`, `HOUR_MS`, `reportedHourCodes`, `reportedIdentities`, `installationCodes`, "last hour" and the forms' wording, then each line read, 2026-10-21 at `dad6caf1c` |
| A series is prefix, hyphen, installation code; prefixes up to 21 characters of `[A-Za-z0-9/_.-]`; the retired forms; the table admits 1–30 characters | `packages/fiscal-verifactu/src/allocation-identity.ts:1-7,56-72`; `schema/sif.ts:37` | read 2026-10-21 |
| A promotion's hour selection takes an `answer` and a non-empty `installationCodes` list | `packages/fiscal-verifactu/src/hosted-hour-recovery.ts:79-86`; `reported-hour-codes.ts:7` | read 2026-10-21 |
| The typed code is a floor only; the restore's path from the form to the selection; what the history reader reads | `hosted-hour-recovery.ts:78-87`; `hour-selection.ts:189-201,447,466-471`; `apps/server/src/recovery-preparation.ts:90-113,125-131,146-199,206-215`; `hour-recovery-state.ts:34-92`; `hour-history-reader.ts:51-102` | read 2026-10-21 |
| With the code requirement removed, today's restore selection undercuts a name once a wrong clock is confirmed or shared, with a stale sheet code, and repeats one in the same hour or after a fast clock; today's form refuses an empty code list; the five floors that refused | the probe, `~/waitron-campaign/a947r2-probes/zz-a947r2-old-backup-probe.test.ts`, output beside it | run 2026-10-21 at `dad6caf1c` (15 tests), re-run in the review round with C0, S, F and P added (19 tests), and on 2026-10-22 with F replaced by F1–F2, which run the fast box's own allocation (still 19 tests); Node v26.11.1, Vitest 4.1.11; results are the printed lines quoted in §6.7, not the pass count; not committed |
| With a 15-second allowance for a reference clock's error, a 90-second restore wait repeats no unseen name for reference errors up to 15 s, and can from 15.5 s; the earlier 70 s wait could from 5.5 s | `~/waitron-campaign/a947r2-probes/restore-wait-sweep.mjs`, output beside it | run 2026-10-22 under Node v26.11.1 |
| The internet clock reading's uncertainty is at most 3 s; the box runs on the host's network | `packages/fiscal-verifactu/src/hour-clock-internet.ts:125-139`; `deploy/compose.yml:17` | read 2026-10-22 |
| CLAUDE.md §5's "does not mint an installation number from its clock" was already stale after #1752 | `git log -S` on `CLAUDE.md` (added by #1700, 2026-10-14) and on `hour-selection.ts`'s `identity: encodeHourIdentity(now)` (added by #1752, 2026-10-20) | run 2026-10-21 |
| Activation revokes the box's SIF, inserts a new one, empties its chain head, retires and inserts series — its own rows only | `packages/fiscal-verifactu/src/allocation.ts:434-460` | read 2026-10-21 |
| A chain's first record carries `PrimerRegistro = "S"` | `packages/fiscal-verifactu/src/chain.ts:148-151` | read 2026-10-21 |
| `NumeroInstalacion` is free text up to 100 characters; Waitron's series check is 1–60 of `A-Z a-z 0-9 / _ . -` | the separate `verifactu` repository at `2dc7609`: `schemas/SuministroInformacion.xsd:238,581-585` (its copy of AEAT's XSD); `src/validate.ts:586-590`; installed `@waitron/verifactu` 0.2.1 `dist/validate.js:37` | read 2026-10-21 |
| Consecutive numbering within each series; installation number never repeated; AEAT's series field | RD 1619/2012 art. 6.1(a); AEAT FAQ v1.3 §4 pp.9–10; Validaciones v1.2.2 §3.1.3.1 | quoted from A679's evidence table (its live research, 2026-10-16); not re-fetched for this revision |
| The five-symbol codes of the worked examples (`0CNNW`, `0CZZW`, `0D00B`, `0D00C`, `0CV6R`, `0D0RW`–`0D0RY`); 32⁵ minutes end in October 2089, 32⁴ hours in August 2145; Madrid is UTC+2 that day | the `node -e` script quoted in §6.5, reproducing `hour-identity.ts:6-22`; its hour column matches the real function's output in the probe; `zoneinfo` `Europe/Madrid` | run 2026-10-21 under Node v26.11.1 |
| The 58 mm line holds the number and a 16-character date in 30 columns; nothing is cut; 80 mm dates are 18–21 characters | `apps/server/src/receipt-document.ts:212-218`; `receipt-dates.ts:2,43-53`; `packages/printing/src/layout.ts:8,128-151,155-160` | read 2026-10-21; date lengths measured with Node 26.11's `Intl` for es, en, ca; the QR code's size not checked |
| The promote route's fields, break-glass first, `node.promote`, session ended; code asked only when enrolled | `apps/server/src/promote-api.ts:105-113,147-150,169,171`; `packages/identity/src/manager-login.ts:105-107` | read 2026-10-21 |
| Passkeys: one relying party from config, `waitron.local` in the image; user verification required; the till has PIN sign-in only | `apps/server/src/config.ts:484-492`; `deploy/Dockerfile:276-277`; `packages/identity/src/passkey.ts:228-231,278-281`; `apps/till/src/api/client.ts:2642-2643` | read 2026-10-21 |
| Both boxes carry the same `contactUrl`; the router keeps one entry per address | `apps/server/src/boot.ts:1304`; `adopt.ts:89`; `config.ts:549-551`; `apps/till/src/api/server-router.ts:190-191` | read 2026-10-21 |
| The mDNS responder answers one name, with a 120-second lifetime | `apps/server/src/mdns.ts:45,63-64` | read 2026-10-21 |
| The authority may sign only `waitron.local`, `localhost` and private addresses; each box's certificate names its IPs | `apps/server/src/self-signed-cert.ts:33-39,176-178`; `box-secrets.ts:57` | read 2026-10-21 |
| A name constraint admits any name with labels added on the left | RFC 5280 §4.2.1.10 | `curl` of rfc-editor.org's text, 2026-10-21 |
| The clock threshold can be confirmed past; confirmation cannot override history floors; 120 s proposed and accepted; what the check compares, refuses and only flags | `packages/fiscal-verifactu/src/hour-clock.ts:37-39,52-55,111-128,141-157`; `hour-setup-clock.ts:51-63,96-115`; `hour-clock-internet.ts:106-114`; A679 lines 5, 94, 120 | read 2026-10-21; the flag-then-confirm behaviour also run, in the probe |
| A passkey for `waitron.local` signs in at `equipo-7f3a.waitron.local`; refused at an IP and at a sibling name (Chromium reporting a failed `.well-known/webauthn` fetch); not found under the subdomain's own name | Playwright Chromium 156, virtual authenticator, certificate errors ignored, names mapped to 127.0.0.1 | run 2026-10-21 with three controls; other browsers and real authenticators not measured |
| The server library accepts a list of origins | `@simplewebauthn/server` 14.0.3, `verifyAuthenticationResponse.d.ts:25` | read 2026-10-21 |
| macOS resolves a two-part `.local` name over mDNS | `dns-sd -P` then `dscacheutil -q host`, macOS 26.6.2, with a never-advertised control | run 2026-10-21; other platforms not measured |
| Related origins: a relying party may list other names at `/.well-known/webauthn` | W3C Web Authentication Level 3, §5.11 | `curl` of w3.org/TR/webauthn-3, 2026-10-21; not tested with a file |
| Issuing a passkey challenge writes a streamed `state` row | `packages/identity/src/passkey.ts:232-235`; `packages/identity/src/classification.ts:40-44` | read 2026-10-21 |
| The filing-state tables are `ledger` tables; the filing states; work chosen only from `pendiente` rows written beside each record | `packages/fiscal-verifactu/src/classification.ts:13-15`; `schema/envios.ts:40-44,54`; `drain.ts:133,418,598,861`; `backend.ts:252` | read 2026-10-21 |
| A phone passkey used at a till needs a tunnel service and Bluetooth | FIDO CTAP 2.2 (14 July 2025), §11.5 | `curl` of fidoalliance.org, 2026-10-21; not measured offline |
| What the recovery sheet is needed for, and that it resets no password | `restore-command.ts:106-109,281-286`; `allocated-lifecycle.ts:15-16,53-56`; `operation-authentication.ts:57`; `hour-recovery-preparation.ts:44-51`; `recovery-pack-api.ts:41,54`; `recovery-pack.ts:59-61`; `management-api.ts:907`; `break-glass-command.ts:32-34`; A679 line 215 | read 2026-10-21 |
| A732's "reinstall the box and start again" | `docs/superpowers/specs/2026-10-21-b3-usb-installer-design.md:38-41` | read |
| S2's three failing shapes, and that nothing in the rig fenced a sender | the prototype results note | read |
| A 3000 answer is settled by asking AEAT and comparing fingerprint and installation; annulled is refused | `handleDuplicate`, `packages/fiscal-verifactu/src/drain.ts` | read 2026-10-21; the results note's older reading cites a path that has since moved to the `@waitron/verifactu` package |
| Box price and UPS estimate | `docs/superpowers/specs/2026-07-30-deli-hardware-design.md` §3 | read; estimates, not quotes |
| 10–15 W, O5, the two-box placement | `docs/superpowers/specs/2026-09-18-handheld-and-till-hardware-decisions.md` §5–§6 | read; reasoning, not measurement |
