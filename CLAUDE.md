# Waitron — working notes for Claude

A Spanish restaurant POS with Veri\*Factu fiscal compliance. It files invoice records with AEAT (the
Spanish tax agency) and takes card payments.

**What makes this codebase unusual:** some mistakes here cannot be fixed afterwards. Fiscal records
are append-only and hash-chained, invoice numbers are never reused, and chains cannot be merged or
migrated. A wrong filing is not repairable by editing data. That is why the conventions below are
strict and why claims in comments are held to an unusual standard.

**How to read this file.** Each entry is the rule, one line on what it cost, and a pointer. This file
and its area rule files (below) hold the RULES; the receipts that paid for them — the mechanism, the
measurement, the incident — live in the topic files below. Read the topic file before you work in
its area, and whenever you need to check a claim rather than follow it.

| Topic file                                                 | Read it before you touch                                                      |
| ---------------------------------------------------------- | ----------------------------------------------------------------------------- |
| [ci-and-gates.md](docs/developers/ci-and-gates.md)         | CI, the pre-push hook, shards, coverage, test concurrency                     |
| [conventions-ui.md](docs/developers/conventions-ui.md)     | a screen, a form, a `wt-*` primitive, the dashboard shell, printing, hardware |
| [conventions-data.md](docs/developers/conventions-data.md) | the database, SQL, migrations, module boundaries, provisioning                |
| [testing-guide.md](docs/developers/testing-guide.md)       | a test — especially a database or browser test                                |
| [workflow-guide.md](docs/developers/workflow-guide.md)     | starting or landing a branch, or running the dev stack from a worktree        |
| [DESIGN.md](DESIGN.md)                                     | anything a person sees — the rulebook, then the `docs/design/` file it names  |
| [shared-pieces.md](docs/developers/shared-pieces.md)       | building a screen — the shared pieces to reuse before drawing your own        |
| [design-system.md](docs/developers/design-system.md)       | using a shared component in code — its inputs, events and limits              |
| [products.md](docs/developers/products.md)                 | a product's three names, what each surface shows, the translation gap report  |
| [writing-claims.md](docs/developers/writing-claims.md)     | writing a sentence about how something behaves — a comment, a doc, a spec     |

`docs/backlog.md` answers "what should I work on?"; this file answers "how".

**Area rules live in `.claude/rules/`** — `ci.md`, `ui.md`, `hardware.md`, `data.md` and `testing.md`
— and apply as fully as the rules here. Claude Code loads each one the first time a session reads a
file its `paths:` list covers (the Read tool, `cat` or `sed`; the Grep tool, `git diff` or
`git show` loads nothing). **So a review, or any work that sees a change only as a diff, first reads the rule files
whose `paths:` cover the changed files. Codex does not load them by itself: before it reads or
changes a file, it reads the rule files whose `paths:` cover that file.**

---

## 1. Writing claims — the house's dominant defect class

Comments and docs that assert more than the code delivers are this repo's most common defect, by a
wide margin. This section stays in full deliberately: it applies to every change, in every area.
The instances behind each rule are in [writing-claims.md](docs/developers/writing-claims.md#root-receipt-excerpts-moved-on-2026-10-23).

- **A claim of necessity or impossibility needs a receipt** — the command that was run, or a cited
  `file:line`.
- **Reading is not verification.** Run the thing.
- **State the experiment, not the conclusion.** If the sentence describes more than what you ran,
  narrow it.
- **A measurement taken where both answers look alike measures nothing.** Before running a probe,
  say what the FAILING case would print; if that is what you expect to see anyway, you are not
  running a probe. A control in the other direction is the cheapest fix. A receipt someone hands you
  is still a claim.
- **A sentence about what ANOTHER part of the system does is checked by following the call chain to
  that part, not by reading the boundary you just edited.**
- **"Pre-existing", "not a regression", "harmless", "unreachable" and "narrow" are claims.** Check
  with `git log`/`git blame` first; unchecked, say "I believe this predates the branch".
- **The correction is a new claim, and deserves MORE scrutiny than the text it replaces.**
- **Before asserting a convention, grep the siblings** — identifiers AND prose.
- **A behaviour change retires every receipt about the old behaviour — editing a file is not
  auditing it.** Read the runbooks and the README paraphrases across the whole base-to-tip range,
  not the three lines of context a diff shows; per-task review cannot see this class. **The PATH SET
  matters:** read every claim stated in prose, wherever it lives, not only the ones written beside
  an identifier.
- **Claims about the outside world need receipts too — and the source's own words.** Every external
  claim gets a provenance row. Quote, then paraphrase. Two sources that seem to contradict usually
  describe different paths.
- **A class's representative has to be a value the two sides could treat differently.** Pick it from
  what the FORMAT allows, not from the first value that comes to mind.
- **The code is what matters; comments go stale.** Keep a comment only for an invariant, or a
  non-obvious why, that the code cannot show — never history, narrative, or a restatement of the
  code. The receipt lives in the commit message and the PR thread, with at most a one-line pointer.
  Cut on touch, and deliberate pruning sweeps are wanted (owner decision 2026-09-23). Prefer
  deleting to rewording: a rewording is a new claim. A comment another rule here requires at its
  site stays: a guard's "weaker than its name" hedge, a decision "stated at its site", a "commented
  decision". A sweep shows it changed nothing but comments with
  `node scripts/comments-only.mjs <base>`, weaker than its name: it reads committed changes only and
  never reads a changed `.md` file — its full limits are in
  [writing-claims.md](docs/developers/writing-claims.md).

---

## 2. The gate

Run focused behavioral tests while implementing, including a failing test before a fix. Let the
normal pre-push hook run the local checks once.
Do not add a whole-workspace local run solely to finish a branch. Broader local runs remain useful
for investigating failures or behavior across packages. Required CI checks must pass on the current head.

The pre-push hook (`.husky/pre-push`) checks sign-offs, frozen install, changed-file formatting,
lint and English, scoped package types and, when a push changes `CLAUDE.md`, a rule file or a file
directly in `docs/developers/`, the pointer check. Global or unknown scopes keep whole-repository
formatting and lint.
Which pushes stop early, and which keep the full gate: [ci-and-gates.md](docs/developers/ci-and-gates.md).

**Coverage thresholds: every package, and the root project, holds `98/98/98/95`** (owner decision
2026-09-23). A new package holds it from its first commit. The bar is negotiable only
where the rest of a gap could be closed solely by tests that assert nothing useful, and a gap is
never closed by hiding code a test could reach — adding an exclude or an ignore comment over it, or
moving it under `src/testing/`. Guard: `scripts/coverage-thresholds.test.ts`, weaker than its name.
More: [ci-and-gates.md](docs/developers/ci-and-gates.md#coverage-thresholds-one-bar-for-every-package).

**A mutation floor of 90 breaks the run in every mutation-tested package — `ui`, `ui-core`,
`shared`, `fiscal`, `db`, `node-db` and `handover`** (the owner's 90-everywhere decision of 2026-09-19). WHERE it bites
differs, and neither `fiscal`'s nor `db`'s floor is package-wide. Guard:
`scripts/mutation-break-thresholds.test.mjs`, weaker than its name. Which package bites where:
[ci-and-gates.md](docs/developers/ci-and-gates.md).

More of this section's traps, about CI, workflows, deploy and the bench, are in
`.claude/rules/ci.md`; test traps are in `.claude/rules/testing.md`, and the migration trap in
`.claude/rules/data.md`.

Traps, each of which cost a round trip. The mechanism behind every one is in
[ci-and-gates.md](docs/developers/ci-and-gates.md#root-detail-moved-on-2026-10-26) — read it before changing anything about CI, the
hook, or how tests are scheduled. What named guards miss:
[ci-and-gates.md](docs/developers/ci-and-gates.md#root-receipts-moved-on-2026-11-11).

Receipts moved on 2026-11-24 are in [ci-and-gates](docs/developers/ci-and-gates.md#root-receipts-moved-on-2026-11-24).

- **`prettier --check` on an IGNORED path prints the same line as a clean one.** `docs/` is ignored,
  except `docs/design/`, so `pnpm exec prettier --file-info <file>` is the one that discriminates — it prints
  `"ignored": true`.
- **Check every command's exit status.** Use `&&` for dependent validation steps, or capture each
  status separately.
- **PR CI runs scoped package tests without package-wide coverage; ordinary main pushes run no
  package tests in `ci.yml`; nightly, manual and release runs enforce `98/98/98/95` coverage.** A PR
  tests only the changed packages, not their dependents (owner, 2026-11-08, A1461); those are
  typechecked on the PR and tested nightly. Staff guide Markdown and guide tests get focused checks
  unless other paths already select the server suite. Root coverage remains on every run. Verify the current
  head's selected jobs, and the full run's coverage or merge jobs before claiming full coverage.
  Shard counts must not exceed the package's test-file count. Guard: `scripts/ci-workflow.test.mjs`,
  weaker than the rule.
  Read `changes` outputs `code`, `scope`, `packages`
  and `full`. Main's named package gates are false even when `scope` and `packages` name code
  changes. PR evidence is not reused. Container publication, including `:main`, follows
  full scheduled/manual main verification or a fully checked release tag, never an ordinary main
  push.
  [Modes and
  limits](docs/developers/ci-and-gates.md#scoped-tests-and-full-verification).
- **`mutation-db`'s whole files are packed by the committed `packages/db/mutation-costs.json`, not
  by bytes.** Refresh it with `scripts/mutation-costs.mjs` from a nightly run's reports when a shard
  nears its 25-minute limit or `packages/db` gains files. Guard: the cost-table cases in `scripts/mutation-shard.test.mjs`,
  weaker than their name.
  [Receipt](docs/developers/ci-and-gates.md#dbs-mutation-shards-are-packed-by-estimated-cost).
- **Keep product TypeScript files to 1,000 lines or their recorded cap.** Move code into a new file
  when you reach the cap. Add or raise a cap only with the watcher's or owner's approval.
  Guard: `scripts/product-file-size.test.ts`, weaker than its name. [Scope and shrinking caps](docs/developers/ci-and-gates.md#product-file-size).
- **The pnpm changed-since filter silently matches nothing in a `git worktree`**, and all feature work
  happens in one. Verify anything touching the filter in a clone or on a real PR.
- **`pnpm --filter ""` is a hard error**, and an unquoted `$PACKAGES` expansion still GLOBS. Both
  gates build filters as positional parameters under `set -f … set +f`.
- **A scoped `pnpm` run that selects nothing REPORTS SUCCESS.** CI checks the selection with
  `scripts/changed-packages.mjs runnable test:coverage`; the hook checks `runnable typecheck`.
  A green selection guard alone does not mean a check ran.
- **The workspace root is outside `pnpm -r`**, so root config is linted but never typechecked, and
  `eslint.config.js` is not type-aware.
- **Two TypeScript compilers are installed on purpose, and there is no `tsc` at the ROOT.**
- **A name-filtered test run does not load the package's guard suites** nor any e2e suite pinning a
  shared wire body with `toEqual`.
- **`pnpm test <file> -t "name"`, with or without `--filter <pkg>`, drops the `-t` and runs the
  whole file, passing** (pnpm 9.15.0); put a bare `--` before the `-t`.
  **`pnpm run test` and `exec vitest run` are the other way round: they keep a plain `-t`, and a
  bare `--` drops it.** Read the skipped count. Nothing guards it. [Receipt](docs/developers/testing-guide.md#pnpm-test-drops-a-name-filter-without-a-bare-double-dash).
- **Adding a workspace package requires naming it in the root guards' shard lists.**
  A missing entry can crash a guard rather than assert.
- **A hardcoded cross-package list goes stale when a manifest or scope changes, and scoped CI hides
  it.** Grep for tests that pin the list and run those guards. A PR only typechecks dependents and
  the nightly tests them, so run the affected consumers' tests locally.
- **Browser-mode packages run real headless Chromium.** Decide concurrency by measured headroom
  (`memory_pressure | grep free`): beside another session only well above 15% free (owner, 2026-09-24),
  never beside background whole-workspace coverage.

**Claude never pushes with `--no-verify`**; the owner may, in an emergency (owner decision
2026-10-03), and the failure still has to be fixed because CI runs the same checks. The hook's
failure message says so beside its skip hint, pinned by `scripts/pre-push.test.mjs`. A hook failure
the PR does not reproduce still needs investigation: package scoping may skip that
check in CI. A green scoped run does not overrule the hook's failure.

---

## 3. Conventions reviewers enforce

One line each; the receipt for every one is in its topic file. **Read that file before working in the
area** — these lines tell you what the rule is, not why it exists or how it broke. Where a guard is
called weaker than its name, the topic file lists what it does not see. Receipts moved on 2026-11-21:
[ui](docs/developers/conventions-ui.md#root-receipts-moved-on-2026-11-21).

Receipts moved on 2026-11-24 are in [conventions-ui](docs/developers/conventions-ui.md#root-receipts-moved-on-2026-11-24) and
[conventions-data](docs/developers/conventions-data.md#root-receipts-moved-on-2026-11-24).

The rest of this section is in `.claude/rules/ui.md`, `.claude/rules/hardware.md` and
`.claude/rules/data.md`; what stays here applies across areas.

- **Build from plain, reusable actions, even when that takes an extra step; add a shortcut only for what proves frequent.
  Special code for a rare case is a sign that the design is wrong** (owner, 2027-01-01): remove the path that causes it, unless money or
  a tax record stays wrong with no way for staff to fix it (watcher, 2027-01-01). Nothing guards it. [Receipt](docs/developers/conventions-data.md#rare-cases-get-no-special-code).
- **Keep the checks on what a request sends, even for values the screen never sends** (owner, 2027-01-01, on menu requests).
  The A2763 spec, section 6, applies this to every request: check each fact once, where the request arrives or where its row is
  first read, and remove a check only if another already makes it, or the box cannot reach that state. Nothing guards it.
  [Receipt](docs/developers/conventions-data.md#keep-the-checks-on-what-a-request-sends).

### Screens, forms and the dashboard — [conventions-ui.md](docs/developers/conventions-ui.md#root-detail-moved-on-2026-10-26)

- **Say what happened, why, and what the person can do about it or what will retry automatically.
  Never guess. Name a button only when the screen shows it. Be specific and concise. Prefer
  “this backup” to “it” and “saved”, “updated” or “deleted” to “made”. The screen
  keeps the choices left visible as controls, with an in-place administrator or owner sign-in where
  more rights are needed and a safe Stop before anything destructive. Never send the person to
  somebody else. A failure with no known cause says only "Request unsuccessful, please try
  again."** (owner, 2026-10-25, 2026-12-05 and 2027-01-01, A2785).
  Nothing guards it. Receipt and the owner's few exceptions:
  [conventions-ui.md](docs/developers/conventions-ui.md#refusals-say-what-failed-the-screen-shows-the-choices-left).
- **The Waitron machine is "box" in English and "servidor" in Spanish, never "equipo"; the
  dashboard page keeps its name "Servers"** (owner, 2026-11-22). The spare is "spare box", and
  "servidor de reserva" in the other four languages, never "standby", "servidor en espera" or
  "servidor de recanvi" ("servidor de reserva" on the
  Dashboard: watcher, 2026-12-24; the English name and the other surfaces: lane B, A2380). Guards, weaker than their names:
  `apps/till/src/i18n/box-word.test.ts`, `apps/dashboard/src/i18n/box-word.test.ts`,
  `packages/fiscal-verifactu/src/dashboard/box-word.test.ts`, `apps/server/src/i18n/box-word.test.ts`,
  `packages/fiscal-verifactu/src/setup/box-word.browser.test.ts`, `apps/server/src/guide-box-word.test.ts`,
  `apps/setup/src/i18n/box-word.test.ts`, `packages/recovery-pack/src/i18n/box-word.test.ts` and the
  box-word cases in `apps/print-agent/src/setup-page.test.ts` and
  `scripts/box/installer-presentation.test.mjs`.
  [Limits](docs/developers/conventions-ui.md#the-waitron-machine-is-box-and-servidor).
- **A sentence never says "bucket" ("contenidor" in Catalan and Valencian) except in the field's
  own name ("Bucket name"): the live backup's place is "your backup location" ("la ubicación de
  la copia de seguridad") and the scheduled backups' is "Off-box storage"** (owner, 2026-12-02,
  A1796). Guards:
  `apps/setup/src/i18n/box-word.test.ts`, `apps/dashboard/src/i18n/box-word.test.ts`,
  `apps/server/src/i18n/box-word.test.ts`, `apps/server/src/guide-box-word.test.ts` and
  `packages/recovery-pack/src/i18n/box-word.test.ts`, their bucket cases weaker than their names.
  [Limits](docs/developers/conventions-ui.md#backup-location-and-point-of-sale).
- **The device app opens at `/app/` and uses "Waitron" as its installed name, page title, and name
  on the offline page** (owner, 2026-12-12, A2024). Keep the existing "Point of Sale" ("Punto de
  venta", "Punt de venda") labels in setup and guides, including links beside Dashboard. Guide
  prose uses "till" (A1796). Name checks: `apps/till/src/manifest.test.ts` for installation,
  `scripts/dev-cross-app-links.test.ts` for the title and `apps/till/src/offline-navigation.test.ts`
  for the English and Spanish offline sentence.
- **Each surface shows ONE of a product's three names — staff, customer-facing or kitchen — and a fixture gives the three DIFFERENT text**. Which surface reads which: [products.md](docs/developers/products.md).
- **Every staff-notice code a source sends is worded by the till's `staffNoticeText`**; a code it
  does not name is drawn as "The box needs attention". Guard:
  `scripts/staff-notice-codes.test.ts`, weaker than its name — it reads `code: "…"` literals as
  text. See [conventions-ui.md](docs/developers/conventions-ui.md).
- **Dashboard subscription names travel with their server sources.** Guard: `scripts/live-subscriptions.test.ts`, weaker than its name. [Detail](docs/developers/conventions-ui.md).
- **Dashboard login offers methods without revealing account enrolment.** Never query account status
  or passkey enrolment to choose the public screen. A modal passkey prompt requires an explicit
  action: navigation, refresh, logout and session expiry never open one. Save the authenticated email and the successful method only with Remember selected, never
  in tab storage.
- **A login refusal never reveals account existence** (owner, 2026-09-30): unknown, suspended,
  pending, wrong-secret and till-profile-inadmissible accounts answer `password.invalid` or `pin.invalid`
  after the same hashing work, as one sentence with no field marked. Only missing/malformed
  input marks a field; the real cause is a log-only `reason`. Owner-approved exception: `passkey.not_registered`.
  From outside, Log in without a code asks everybody for one instead.
  An email sign-in through a queue keyed by person id takes its id from `personIdForLoginEmail`,
  stable per address, or attempts sent at once finish sooner for an unknown address.
  Guards: identity login and route suites, weaker than the set looks.
  [Detail](docs/developers/conventions-ui.md#a-logins-refusal-never-says-whether-the-account-exists).
- **A deleted receipt or kitchen printer comes back under its existing id when discovery or a manual receipt/kitchen Add finds the same USB or Bluetooth key, network host and port, or cloud-poll id and no active printer already holds it; it keeps its name, settings and history but none of its assignments. An office (A4) printer never takes over a deleted receipt printer's registration. A deleted device keeps its row and settings; its browser, still holding its device proof, asks to rejoin, and a manager's acceptance brings it back under its existing id, with its ended sign-ins still ended. A device whose proof is gone joins with a new id. A card reader's one removal action, Delete, also takes it out of its provider account where the provider can and is connected; if that call fails, the reader stays listed, switched off. A removed reader whose provider registration was left in place comes back under its existing id, name and slip setting when a provider-verified Add finds the same provider reference, its assignments still cleared; one removed at the provider is not brought back; an unpaired reader still listed returns under its id only through a provider-verified Add once the provider lists it again; a new provider reference gets a new id** (owner, 2026-11-10, A1484, "1"; single action, owner, 2026-12-05, A1854, named Delete 2026-12-13, A2036).

### Data, modules and migrations — [conventions-data.md](docs/developers/conventions-data.md#root-detail-moved-on-2026-10-26)

- **General code is English only** (owner, 2026-09-07 and 2026-10-19), including literals, comments,
  identifiers, file names, seeds, starter content and tests. Exceptions:
  `packages/fiscal-verifactu`, AEAT wire names, translation files/guides and Spain-specific packages
  (`country-es`, `workforce-es`, reporting's modelo 303) for official Spain-only text/terms (owner,
  2026-10-20, A913).
  [Receipt](docs/developers/conventions-data.md#root-receipts-moved-on-2026-11-02). Country packs
  also provide English and own demo data; Spain receipts use the venue's receipt language, never
  English. Starter content is English in code and translated at setup; its words in other languages
  go in the writing package's `src/starter-content.ts`, which the guard skips by exact path (owner,
  2026-10-20, A918); non-English screen tests read expected strings. Domain terms have one declaring
  module vocabulary; fiscal terms never enter the base. Guard: `scripts/english-only.test.ts`,
  weaker than its name.
  [Limits](docs/developers/conventions-data.md#spanish-domain-terms-are-deliberate-and-a-module-declares-its-own).
- **A test-only dependency closes a workspace dependency loop as surely as a runtime one.** A suite
  needing packages from both ends of a loop goes in a package nothing depends on. Guard:
  `scripts/workspace-cycles.test.ts` — it reads each `package.json`, not pnpm's own graph.
- **A change adding third-party code or a binary to the image carries its licence notices, shipped
  in `/app/third-party/`** (owner, 2026-09-24). Guard: the third-party blocks in
  `scripts/deploy-image-env.test.ts`, weaker than their name.
- **An empty value is a valid value** — to whatever receives it, so a reader must turn `""` into
  "unset" itself. An env or prompt value set to `""` falls back to its default exactly as an unset
  one does (`isUnset`, `apps/server/src/env-value.ts`); a path never goes through `resolve("")`; and a reader with no default refuses `""`
  explicitly.
- **Every `WAITRON_*` variable a program reads is declared in
  [environment-variables.ts](packages/shared/src/environment-variables.ts) or the print agent's
  [config.ts](apps/print-agent/src/config.ts).** TypeScript server and package readers use
  `readVariable`. At startup the box logs unknown names and ignores names in the wrong box file.
  Guard: `scripts/environment-variables.test.ts`, weaker than its name.
  [Detail](docs/developers/conventions-data.md#environment-variables-have-one-inventory).
- **No backwards-compatibility or data-migration code until Waitron is in production.** Until then
  any installation may be reset at any time instead of carrying its data forward (owner,
  2026-10-03). This rule expires the day a real venue is live; add its replacement in the same
  change. Its replacement: from go-live, retiring a module also ships a way for an older export that
  names it to load, by ignoring or converting its configuration, so an export always moves forwards
  (owner, 2026-11-07).

---

## 4. Testing

The rest of this section is in `.claude/rules/testing.md`, except its rules for product code and for
diagnosing CI, which are in `.claude/rules/ui.md`, `.claude/rules/data.md` and
`.claude/rules/ci.md`; what stays here applies to any run, claim or source file, not only to
writing a test.

One line each; the mechanism, the measurement and the incident behind every one are in
[testing-guide.md](docs/developers/testing-guide.md#root-detail-moved-on-2026-10-26),
[its 2026-11-02 excerpts](docs/developers/testing-guide.md#root-receipts-moved-on-2026-11-02) and
[what named guards miss](docs/developers/testing-guide.md#root-receipts-moved-on-2026-11-11).
**Read it before writing a database or browser test** — most of these rules exist because a test
passed while proving nothing.

- **Under an AI agent (`AI_AGENT`, `CLAUDECODE`, `CODEX_SANDBOX` or `CODEX_THREAD_ID` set), Vitest
  hides a passing test's console output.** Pass `--reporter=default` to see it.
- **A Vitest run that shows no `Tests` count is no evidence that anything passed, whatever its exit
  status.** Read the count, never a blank output or the exit status of a pipe; under a reporter
  that prints none, read the reporter's own result.
- **An interrupted run can ORPHAN its vitest workers**, which spin at ~100% CPU until `kill -9`;
  Vitest 5's watchdog process normally kills them.
  `pnpm reap` sweeps these, scoped by ppid 1 AND the shapes vitest leaves in `ps`, never a bare `vitest` match.
- **Concurrent coverage runs must not share a package's report directory, and an intentional second
  one belongs OUTSIDE the package.**
- **Prove a guard by deletion**, and confirm a negative control fails for the reason you think.
- **A proof by deletion says nothing about what the guard wrongly REFUSES, and that needs its own
  case** — the legitimate call that must still be served.
- **Re-run deletion controls after restructuring the code they tested, and move the proof to the
  guard that still catches it.**
- **Measure the old version in a throwaway worktree, never by swapping files in the working one.**
  `git worktree add --detach <dir> <base-sha>`, `pnpm install` in it, and `git worktree remove` it
  after; a copy set aside that cannot be avoided goes in `mktemp -d`.
- **Every A1308 slice runs `apps/server`'s `pnpm protection-list` before and after its change, never
  in CI. `pnpm bench` runs from time to time, not per slice (owner, 2026-11-10): a slice that
  changes a sale-path read says so in its PR, in a line starting `Sale-path read changed:`, and a
  30-day run follows once three such slices have landed or on request (watcher, 2026-11-10,
  A1480). `bench compare` exits 0 whenever it can read and parse both files, so read what it
  prints.** Nothing guards it.
  [How and limits](docs/developers/testing-guide.md#the-protection-list),
  [when the bench runs](docs/developers/testing-guide.md#when-the-bench-runs).
- **A claim about how SQLite plans a query, or what it was built with, is measured where
  `node:sqlite` reports the same SQLite and STAT4 as the box image's base (`node:26-slim`), never
  with a Mac's Homebrew Node, which links its own SQLite** (watcher, 2026-11-10, A1474). Cost: the
  Mac's SQLite was taken for the box's, and a wrong correction about A1469's figures reached the
  owner. Nothing guards it. [Command](docs/developers/testing-guide.md#the-bench).
- **A fixture no check reads is unverified data, and a green suite resting on it proves nothing.**
  When a fixture describes something an authority will judge, run the real check over it.
- **Treat “there is a test” as unfinished: name the assertion that fails if behaviour is deleted.**
  Coverage alone and “doesn't throw” do not answer it; `pnpm --filter @waitron/ui mutation` checks it.
- **A test grid that varies two inputs separately never tests them together: list the pairs a
  person meets, above all the screen's default load.** Cost: #339's image library answered every
  first visit with a 500 after green CI. Nothing guards it.
  [Receipt](docs/developers/testing-guide.md#a-matrix-that-varies-two-inputs-separately-never-tests-them-together).
- **Use `/* v8 ignore start */` … `/* v8 ignore stop */`, never `/* v8 ignore next */`.**
  Nothing guards it.
- **A page asserted as a STRING, or reached only through its API, has nothing checking that it
  renders.** Open it and LOOK, in both themes and at phone width. `apps/server`'s string-rendered
  pages have no harness: write the rendered string to a file and open it with the workspace's
  playwright Chromium.

---

## 5. Fiscal invariants — the unrecoverable ones

- **The node owns the fiscal identity, chain and invoice series; a till is a cash register.**
  Guard: `scripts/no-till-as-issuer.test.ts`, weaker than its name: reads text.
  [Limits](docs/developers/conventions-data.md#the-node-owns-fiscal-identity).

Mechanisms and full guard limits: [data](docs/developers/conventions-data.md#root-detail-moved-on-2026-10-26),
[data, 2026-11-02](docs/developers/conventions-data.md#root-receipts-moved-on-2026-11-02),
[printing](docs/developers/conventions-ui.md#root-detail-moved-on-2026-10-26),
[stream tests](docs/developers/testing-guide.md#root-detail-moved-on-2026-10-26),
[data, 2026-11-11](docs/developers/conventions-data.md#root-receipts-moved-on-2026-11-11),
[data, 2026-11-14](docs/developers/conventions-data.md#root-receipts-moved-on-2026-11-14),
[data, 2026-11-15](docs/developers/conventions-data.md#root-receipts-moved-on-2026-11-15) and
[data, 2026-11-21](docs/developers/conventions-data.md#root-receipts-moved-on-2026-11-21).

- **Printing never opens the drawer. Cash and hand-keyed card enqueue separate audited `drawer`
  jobs; documents contain no drawer commands and connected-card payments open nothing.** On a device, taking cash
  separately requires `take-cash` through `assertTakesCash`. Never manually resend drawer jobs.
  Which drawer opens and who may open it:
  [conventions-ui.md](docs/developers/conventions-ui.md#root-receipts-moved-on-2026-11-06). Guards,
  weaker than the rule.

- **Every receipt or invoice Waitron issues must be printed or emailed** (owner, 2026-12-11: "any
  time we issue any type of receipt or invoice we must either print it or email it, by law"). Not
  yet true on every path: [backlog](docs/backlog.md#fiscal-records-invoices-and-the-asesor), A2011.
  Nothing guards it.

- **One database per environment.** A pre-production database is never promoted. `WAITRON_ENV`
  governs this; unset means `preproduction`, `production` must be typed out, and `dev` is
  preproduction plus `config.devMode`. A box joining as a spare with it unset takes the main box's
  environment; set, the environment it names (`dev` names preproduction) must match or the join is
  refused (owner, 2026-11-21). The database also records Demo or Preparation, so every copy of it
  carries that; a start refuses a `WAITRON_ONBOARDING_INTENT` that disagrees, and a box that knows no
  mode charges no card and marks its receipts as practice. Guards:
  `apps/server/src/spare-join-environment.e2e.test.ts`,
  `apps/server/src/spare-practice-mark.e2e.test.ts` and
  `apps/server/src/boot.practice-mode.test.ts`, weaker than the rule: named cases only.
- **A production start on a bundle built without a release version refuses
  `server.unreleased_build`; a start from source is not refused.** Guards:
  `apps/server/src/release-check.test.ts` and `apps/server/src/unreleased-build.e2e.test.ts`,
  weaker than the rule. [Detail](docs/operations/release.md)
- **A released version's declaration never changes: `v<version>.md` stays byte for byte what its
  tag holds.** Guard: `scripts/released-declarations.test.ts`, weaker than the rule: a version's
  missing tag is caught only once a higher version is declared.
- **Nothing EXTERNAL may block a sale, though a start must have its time confirmed first — and a till
  needs the venue's PRIMARY.** AEAT, the card network and the internet are never on the sale path of
  whichever node is primary, except that, on a box that files records and whose time service is not
  synchronised, a start, or a clock jump of over a minute once the clock watch's next look (15
  seconds after the last ends) finds it, waits for two devices or a person to confirm its time
  before any later payment (owner, 2026-11-10; the jump, 2026-11-11), and AEAT refusing as dated in
  the future (`1112`) a record written since its time was last confirmed makes it wait for a person
  or its time service (owner, 2026-11-10 and 2026-11-11; that two devices do not end it, A1420 D9, owner, 2026-11-24), and a producer change makes the start wait until its new installation is open: records chain locally and the outbox drains later; a card falls back to 4G, a standalone terminal or cash. The till follows
  the primary and never chooses; only the primary sells. Fiscal submission is an outbox, never
  inline. A solo primary also stops new sales and filing after it verifies a newer
  backup in its bucket signed with its own node key. The saved stop survives an offline start.
  Outside a restore's first start, a main box with no planned restart mark and no counted peer checks
  its configured bucket and, if it is a solo Live box, its active Cloud registration, sharing up to 60
  seconds; if either stays silent and neither proves replacement, it trades and emails managers. At
  this check, or while serving once any restore's first start has finished, a solo Live box stops sales
  and new filing when Cloud's revoked reply carries a membership list signed with this box's own key
  and numbered higher than the one it holds; an equal number does not stop it. A Live main box with a
  spare also stops, in safe mode too, when that reply carries a list numbered higher than its own and
  signed by the box its own list holds as its spare
  ([detail](docs/developers/conventions-data.md#a-main-box-stops-on-its-spares-list-from-cloud)).
  [Replacement check](docs/developers/conventions-data.md#a-solo-box-stays-stopped-when-it-verifies-a-replacement).
  Detail:
  [conventions-data.md](docs/developers/conventions-data.md).
- **A box that is not a mirror, whose held chart lists another box that finished joining, asks it
  by signed query, trusting only the venue's authority (`tls/ca.crt`), before selling or filing,
  and waits while every box it counts is silent (a box it took over from, or demoted by its own
  promotion, it asks but ignores silence from; one whose signed answer says it is still joining it sets
  aside, [3b plan](docs/superpowers/plans/2026-11-04-a947-3b-spare-hosts-store.md) D19, which the
  owner landed with #2942, 2026-11-13), until one answers or an administrator carries on over
  HTTPS for that start only. After a declared or completed emergency switch, an
  administrator can use Take over again over HTTPS only after the replacement stays silent through
  the check after sign-in and the backup check allows it. A planned handover, a removal or Wipe it
  hears of while stopped by that switch, and a replacement confirmed by Cloud or backup stay final.
  Before asking, a box whose `node.db` holds neither a role nor a signing key for it
  refuses to start (`node.state_missing`) if it has its own local mark for giving up filing,
  or if its held chart lists it and does not name it the serving primary.**
  **The replaced box stops by itself when the two see each other, and Carry on is refused while the other box answers.**
  (Owner, 2026-12-30, A2644. The page calls this **Take over as the main box**.)
  A selling box repeats the check. An unresolved `handover.peer_unknown` or a list that only
  removes this box during that check pauses sales and filing without recording a permanent handover.
  A removal brought by a till alone does not stop a selling box.
  [Limits](docs/backlog/replication-cloud.md#setup-replay-incomplete-adoption-and-membership-trust).
  **After a refusal, a box may read the chart from the same peer's till route within the same
  startup deadline. A verified chart can stop the box under the usual term and standing rules.
  Only a signed status tied to the question can supply agreement. A non-mirror box that reaches the
  peer check with a saved spare link and no chart refuses to start (`node.membership_missing`).**
  The watcher cleared the peer and missing-chart checks for the owner's landing (2026-12-01,
  A1729) and the handover mark separately (2026-12-14, A1274).
  Guards: `apps/server/src/boot-peer-check.test.ts`, `boot.start-check.test.ts`,
  `waiting-start.test.ts`, `boot.joining-spare-answers.test.ts`, `boot.node-state-missing.test.ts`,
  `handover-two-boxes.test.ts`, `handover-relinquish.test.ts` and `boot.reconcile.test.ts`,
  weaker than the rule: named cases only.
  [Detail](docs/superpowers/plans/2026-11-02-a1018-handover-build.md#slice-3-as-built-2026-11-03).
- **The bucket stream never waits on the bucket to sell or fails `/health`; its local checkpoint
  can hold the write lock and delay sales.** The separate startup check can wait after an
  unplanned stop, as above. Fifteen minutes behind (a paired spare's copy:
  over 60 seconds) raises `backup.stream_behind` unless a stopped/refused/unusable-settings alert
  explains it. Guards: stream loop/pause e2e, health bucket-copy cases and the threshold cases in
  `apps/server/src/alert-sources.test.ts`, weaker than the rule: named cases only; stream cases skip
  without binaries.
- **`verifactu_records` is immutable: never work around its append-only update/delete triggers.**
  Triggers are the whole enforcement and cannot prevent `DROP TABLE`. Boot restores missing triggers
  on existing tables; boot and the trading watch refuse changed/missing triggers. `append-only-watch`
  is weaker than its name. [Receipt](docs/developers/conventions-data.md#root-receipts-moved-on-2026-11-15).
- **Every start of a box that files records writes no fiscal record and moves no money until its
  time is confirmed: by the box's internet time service being synchronised, by two enrolled devices
  at different addresses reading within 5 seconds of it, or by a person confirming or correcting the
  date and time on a till or on Box status; AEAT is not asked, and orders still reach the kitchen** (owner,
  2026-11-10; "or on Box status": owner, 2026-11-10 16:37, "Admins keep them", and 2026-11-22). While an upgrade's
  producer-change note waits, the start keeps waiting, synchronised or not, until the new installation
  is open: the time service's or a person's confirmation is held until then, and two devices do not
  end the wait (who may confirm: owner, 2026-11-22). Guards:
  `apps/server/src/start-clock-check.test.ts`, `apps/server/src/clock-unconfirmed-gate.test.ts`,
  `apps/server/src/boot.start-clock-gate.test.ts` and `apps/server/src/boot.identity-change.test.ts`, weaker than the rule.
  [Detail](docs/developers/conventions-data.md#every-start-confirms-the-boxs-time-before-it-trades).
- **While the box's internet time service is synchronised, a till's time, a jump or the latest
  record's time never stops a sale; a box already waiting carries on at the clock watch's first look
  that reads it synchronised** (owner, 2026-11-11 14:34). **When it is not synchronised, on a box
  that files records, payments and
  records also wait after the clock jumps by more than a minute against the box's steady clock,
  until the time is confirmed as at a start** ("We only stop if we have reason to suspect that the time is wrong and we can't talk to
  NTP"). **A refusal by AEAT of a record dated in the future (`1112`) sends a box whose time
  service is not synchronised back to waiting once, if that record was written since the time was
  last confirmed; a box synchronised when the refusal arrives is never sent back, two devices do
  not end that wait, and such refusals never start a hold on later records** (the stop, owner,
  2026-11-10 14:59, and 2026-11-11 14:34; no hold, 2026-11-10 15:31; devices, A1420 D9,
  owner, 2026-11-24 21:46: "keep it as built and drop the question"). Guards:
  `apps/server/src/clock-watch.start-up.test.ts`, `apps/server/src/clock-correction.test.ts`,
  `apps/server/src/start-clock-check.test.ts`, `apps/server/src/clock-watch.future-date.test.ts`,
  `apps/server/src/boot.start-clock-gate.test.ts` and
  `packages/fiscal-verifactu/src/drain.future-date.test.ts`, weaker than the rule.
  [Detail](docs/developers/conventions-data.md#every-start-confirms-the-boxs-time-before-it-trades).
- **A record's time is never compared with the latest record's: the start confirms the time, and
  once it is confirmed the box records with its clock however far a later sync moves it** (owner,
  2026-11-10); a time a person confirms or sets from their own device is
  never compared with the latest record (owner, 2026-11-11 14:34). After replay, call the seat's
  `refuseUntilRecordable` (by then: waiting, or before 28-10-2024) before reader/refund/drawer
  work; pause both refund recovery loops while waiting. Recheck card-refund send/outcome in their
  dating transaction after provider waits, against the same check. Still store money already
  moved. Guards: `packages/fiscal-verifactu/src/chain.earlier-time.test.ts` and
  `apps/server/src/clock-unconfirmed-gate.test.ts`, weaker than the rule ([limits](docs/developers/conventions-data.md#who-may-confirm-or-set-the-clock)). **The box's
  internet time service keeps its clock; Waitron sets it only through the host service, from a till's
  time (a staff member's while the start waits for its time, or during a stop until the internet
  confirms that start or during start-up; a **Manage boxes** holder’s while the start waits or
  the clock reads before 28-10-2024), a **Manage boxes** holder’s own device, the device showing
  the clock step of the setup page (with the browser's hold on the attempt, `X-Waitron-Setup-Owner`), the restore page (under the master
  key that opens its backup file, or its kit), the done screen or waiting page while that restore's start waits (under the backup's
  master key) or the handover page (signed in as a `node.manage` holder), when that person chooses
  **This device** (**Your device is correct** on the emergency switch) (owner, 2026-11-10; 2026-11-12) — never from devices alone and never while it
  keeps time over the internet — and every step it verifies, or sees move the clock by over a
  second, is alerted and emailed (a step made before the venue exists, at its first full start that
  is neither a mirror nor fenced, unless the topic file's losses apply)** (owner, 2026-11-10).
  **Waitron never reads AEAT's time, even to warn of drift**
  (owner, 2026-11-11 14:34, "Instead we rely on NTP", and 2026-12-28 22:14,
  "Yes, remove it (Recommended)"). Guards:
  `apps/server/src/clock-correction.test.ts`, `apps/server/src/clock-set.route.test.ts`,
  `apps/server/src/till-box-clock-api.test.ts`, `scripts/waitron-box-sh.test.mjs`,
  `apps/server/src/setup-clock-set.test.ts`, `apps/server/src/boot.box-emails.test.ts`, weaker than
  the rule. [Detail](docs/developers/conventions-data.md#the-box-sets-its-own-clock).
- **Never put our own metadata into a hash.** `entorno` must not enter `computeHuella`;
  differing only in it must leave hashes identical.
- **A production box that keeps its database opens a new installation for another producer only at the
  start of a release the checked upgrade installed, whose note names that producer (owner,
  2026-11-06), once that start's time is confirmed (owner, 2026-11-22); every other full start, neither a
  mirror's nor fenced, whose open chain's latest record names another producer refuses
  `sif.producer_changed`**, so a stray setting opens nothing. A restore, a promotion, a Go live or a conflict switch opens its own. The publish job refuses a new tax number
  unless `WAITRON_PRODUCER_CHANGE_ALLOWED` holds it. Guards:
  `apps/server/src/boot.producer-change.test.ts`, `apps/server/src/boot.identity-change.test.ts`,
  `packages/fiscal-verifactu/src/identity-change.test.ts`,
  `packages/fiscal-verifactu/src/identity-change-authority.test.ts`, the producer cases in
  `scripts/box/upgrades/host.test.mjs`, `scripts/box/upgrades/candidate.test.mjs` and
  `scripts/box/upgrades/transaction.test.mjs`, and the publish cases in
  `scripts/ci-workflow.test.mjs`, weaker than the rule.
  [Detail](docs/developers/conventions-data.md#a-change-of-producer-opens-a-new-installation) and
  [publish job](docs/developers/ci-and-gates.md#the-publish-job-requires-guards-and-checks-the-producers-settings).
- **Restore, promotion and Go live start a new chain under a new installation name.**
  Setup/Go live/restore/promotion/conflict switch use five symbols for the box's UTC minute, after a second
  clock agrees within 30 seconds. The box's internet time service saying it is synchronised carries
  on by itself, and AEAT's time is not read for it (owner, 2026-11-11; 2026-11-13).
  Another machine's clock counts only once the person proved on that page (the browser's hold on first setup,
  `X-Waitron-Setup-Owner`, the backup's master key on restore, a `node.manage` sign-in on promotion, the venue's
  current master key on the conflict switch) confirms both times or sets the box's clock from that
  machine (owner, 2026-11-13; the conflict switch's proof, 2026-11-15 and 2026-11-21). A restore's start uses the restore page's choice while the box's boot id
  is unchanged and its clock has not been stepped since. Otherwise it waits until the time service
  synchronises or the master key confirms again, held by the browser that pressed Restore
  backup or typed on the waiting page. The setup page's Provision likewise uses a device time the
  person confirmed on that page, while the box has not rebooted, the server has not restarted and
  its clock has not been stepped (the owner landed #3600 with this choice named, 2026-11-17); on a development box, for a preproduction setup, Provision takes the box's own clock instead, also after a restart or a clock step (owner, 2026-11-17, #3695).
  Go live accepts a confirmation from another device with a fresh `node.manage` proof
  for one run only, while the box stays on the same
  boot and its clock stays within one second of the time carried forward from confirmation. Live's
  first start checks again (owner, 2026-12-28, "Yes, as in first setup (Recommended)").
  A producer change takes the box's current minute once the time service says it is synchronised, or
  on a weaker confirmation: any person the till or Box status lets confirm the time (owner,
  2026-11-22), even with no second clock (A993 decision 3, the plan's).
  A minute whose name is already in a history the box reads is not taken. Its waits, its other refusals and when a name can repeat:
  [conventions-data.md](docs/developers/conventions-data.md#root-receipts-moved-on-2026-11-06). Only
  preproduction throwaway skips second-clock/history checks; refuse it outside preproduction. On a development box (`WAITRON_ENV=dev`) a preproduction first setup on the setup page takes the box's own clock as its second clock (owner, 2026-11-17); the person still confirms it there.
  Restore takes one source; working-time chain continues from its head. Guards:
  go-live-refusals/go-live-build/go-live-api.boot/hour-selection/hour-clock/hour-clock-time-service/hour-setup-clock/hour-setup-defaults/hosted-hour-recovery/start-clock-waiting/minute-selection-unknown-name
  suites (the last weaker than its name) and `packages/workforce/src/restore-continuation.test.ts`,
  weaker than the rule.
- **A box holding a `node_handover_restriction` row starts restricted, before every worker. After
  an emergency switch or a replacement confirmed by backup, if the other box is silent, it may wait
  instead, also before every worker and with sales and filing stopped, for an administrator to take
  over (after an emergency switch only) or to recover from backup; a background duty is stopped through `apps/server/src/background-duties.ts`, or is a job on the
  runner whose mark in `apps/server/src/job-catalogue.ts` says it stops at a stepdown or why it
  keeps running.** Guards: `apps/server/src/boot.restricted-quiet.test.ts` and
  `apps/server/src/handover-stepdown.test.ts`'s "every closer is either atStepdown or carries a
  reason" and `apps/server/src/job-catalogue.test.ts`, weaker than their names.
- **Every filing-node start resets sales left “being sent” to waiting before the first filing pass.**
  Only one process may file; tools using `exclusive: false` file nothing. Guards:
  `apps/server/src/restart-reset.test.ts` and `apps/server/src/boot.test.ts`, weaker than the rule:
  no check proves that every non-exclusive tool abstains.

---

## 6. Workflow

The commands, the dev stack and the receipts are in
[workflow-guide.md](docs/developers/workflow-guide.md#root-detail-moved-on-2026-10-26). **Model selection is not a waitron rule** —
it lives in the global `~/.claude/CLAUDE.md` and is shared by every repo. When CODEX drives, the roles reverse: Codex implements and Claude reviews — so establish who is driving
before treating an implementation as a rule violation.

- **Never commit directly to `main`.** Feature work happens in a worktree
  (`python3 ~/workspace/tools/worktree.py new waitron <branch> --headless` — not a plain
  `git worktree add`, which `/land-branch` cannot tear down). Claude always passes `--headless`;
  only the owner runs it without (owner decision 2026-09-27). Name the branch right at creation.
- **A `docs/`-only change is exempt from the PR ceremony, except in `docs/design/`**: branch, `commit -s`, fast-forward `main`,
  push direct. A ROOT `CLAUDE.md` or `README.md` is format-checked and takes the normal flow.
- **Every commit needs `git commit -s`.** **A PR that goes `BEHIND` is not rebased for that alone**
  (owner decision 2026-09-05): if what `main` gained is documentation, or code only in files this
  branch did not touch, land it with `gh pr merge --squash --admin` — which bypasses the up-to-date
  requirement and NOTHING else, never a failing check or an open review. Where `main` changed a code
  file this branch also changed, it lands that way only when four checks pass, with their results
  in a PR comment before merging (owner, 2026-11-12, A1520; the fourth, 2026-11-16): a clean
  `git merge-tree --write-tree`, no identifier or error code `main` removed or renamed in those
  files on any line the branch adds, and, on the merged tree for every package both sides changed,
  a typecheck and a run of the test files `main` added or changed since the merge base. Cost: #3448
  passed the other three and left a failing test on `main` (a test's request body is not
  typechecked). If both sides changed a file with a size limit, `scripts/product-file-size.test.ts`
  passes on the merged tree too (watcher, 2026-12-10; cost: #5667 left it failing on `main`). Rebase
  only for `CONFLICTING` or a failed check. Procedure:
  [workflow-guide.md](docs/developers/workflow-guide.md#commits-pull-requests-and-merging).
  Other package-level failures caused only by combining branches are checked at the next full run,
  not at merge; the owner accepted this delay on 2026-11-08 (A1452). **Never
  `gh pr update-branch`** — its merge commit carries no sign-off and fails DCO.
- **Treat Dependabot PRs like any other, including strict sign-off** (owner, 2026-09-27).
  Check version-pinning guards and front-end qualification for npm-only bumps.
  Procedure: [workflow-guide.md](docs/developers/workflow-guide.md).
- **A campaign lane never merges its own PR: it files a landing request, and the watcher's landing
  gate lands it or brings it to the owner** (owner, 2026-12-20: "i like having you as the first
  line of defence to decide whether things should be escalated to me. i don't want to give the
  lanes too much autonomy as they aren't objective"). Fiscal changes, changes added beyond the
  spec, and a PR the owner named still wait for the owner (owner, 2026-12-19); the gate puts them
  on the owner's desk.
- **Keep a plan-review checkout fixed until its wrapper returns; driver commits invalidate it too.**
  Receipt: [workflow-guide.md](docs/developers/workflow-guide.md#keep-a-plan-review-checkout-fixed-until-the-wrapper-returns).
- **Read a review report for completed findings, not just a successful wrapper exit.** Receipt:
  [workflow-guide.md](docs/developers/workflow-guide.md).
- **Merging requires resolved conversations.** Copilot is off here; the second model on the diff is
  Codex in `/finish-branch`'s run-it seat, before the PR exists. Verify CI runs belong to the current
  head SHA.
- **After merging, delete the feature branch, local and remote, and verify the remote one is gone** —
  it has repeatedly survived.
- **Run `pnpm install` in main after every pull**, as `/land-branch` does.
  Diff an untracked file that blocks the pull before deleting it.
- **Before a PR, run focused behavior checks, then `/finish-branch`.** §2 says what runs where.
- **Every agent that edits files or runs tests works in its own worktree**, or the agents take
  turns.
- **Development and loopback-only servers never advertise the appliance's LAN name.**
  Guard: `apps/server/src/mdns.test.ts`.
- **The dev stack from a worktree is started with `wa-wt demo <worktree-name>` or
  `wa-wt onboarding <worktree-name>`**, never a bare `pnpm dev*`.
- **The first port slot (5190/5191/8080) is the owner's alone: Claude's `wa-wt` stacks take slots
  1–7, never stop the owner's, and keep their data and settings in
  `~/workspace/.waitron-dev/claude/<name>`** (owner, 2026-11-14). The owner's demo venue, shared
  by the owner's checkouts, survives moving between them, so a branch's migrations can fail on its
  rows. Claude rebuilds it only from the main checkout (`wa-wt reset demo waitron`, which stops and
  restarts the owner's stack when one is running); `wa-wt reset own demo <name>` rebuilds Claude's own copy. Cost: a Claude
  reset on slot 2 rewrote the main checkout's `.env`, and the owner's next start got a dashboard that
  could not reach its server.
  Guards: `wa-wt.test.sh` in `~/workspace/tools`, weaker than its name, and
  `apps/server/scripts/dev-setup.test.ts`,
  `apps/server/scripts/dev-onboard.test.ts` and `apps/server/scripts/dev-server.test.ts` for
  `WAITRON_DEV_ENV_FILE`. [Detail](docs/developers/workflow-guide.md#the-owners-dev-stack-and-claudes).
- **Mock-ups and screenshots are never committed, and not copied to Drive** (owner, 2026-11-02):
  they stay in the working folder of whoever made them and are shown to the owner directly. Cost:
  184 MiB of them in the tree when removed. Guard:
  `scripts/no-mockups-in-docs.test.ts`, weaker than its name: reads tracked file names, not
  content. [Limits](docs/developers/workflow-guide.md#mock-ups-and-screenshots-are-never-committed).

**Docs.** `docs/backlog.md` answers "what should I work on?" — read it before starting anything
unprompted, and **update it in the same change that makes it stale**. A change that finishes an
entry DELETES it rather than marking it done. **A loose end found in review is fixed in that pull
request; if that really cannot be done, it joins an existing bundle in its area. It, or a point a
finished entry leaves open, gets a short entry of its own in the same area only if a person would
notice it, it could cost money or a filing, or it breaks a written rule. Everything else stays in
the pull request thread** (owner, 2026-11-06). Cost: the list grew by about 25 entries a day, about
half of them from reviews. A decision a comment or doc cites moves to its area's
`## Decisions and deliberate limits` instead of being deleted. How, and where long detail goes:
`docs/backlog.md` → _How to keep this file honest_. Specs live in `docs/superpowers/specs/`, plans in
`docs/superpowers/plans/`, both committed deliberately. Session handoffs in `docs/handoffs/` are
gitignored — never open a PR for one. Historical docs record what was true when written: add a dated
pointer rather than rewriting them. The legal track is separate, in
`docs/compliance/action-plan.md`. [Receipt](docs/developers/workflow-guide.md#documentation-rules).

---

## 7. Keep this file current — it is part of the work, not a chore

Every rule above was paid for by a defect, a wasted round trip, or a review finding. When you pay
that price again, the lesson goes here, or in its area's rule file, in the same change that fixes
it.

**Add an entry when:** a review finds a defect whose _shape_ could recur; a trap costs real time; you
discover a convention by grepping rather than reading; a decision gets made that a future session
would otherwise relitigate.

**Where it goes.** This file, or an area rule file, holds the RULE — one to three lines, plus what
it cost and a pointer. The receipt goes in the matching topic file under `docs/developers/`. That split is what keeps this
file loadable: it is read into every session, so a paragraph here is paid for on every turn of every
session, while a paragraph in a topic file is paid for only when somebody needs it.
Guard: `scripts/claude-md-pointers.test.ts`, weaker than "every pointer": it reads text
and skips root-level filenames, bare directories, unlisted extensions and link anchors. It checks
that each rule file's `paths:` is non-empty, each glob matches a file and every app and package is
covered, not that a rule's own files are. Its path rules and examples are in
[writing-claims.md](docs/developers/writing-claims.md).

**Which file.** A rule that governs one area goes in that area's `.claude/rules/` file; a rule whose
work spans areas, or that applies whatever files a session reads (running commands, making claims),
stays here. A new area file lists its folders in `paths:` and is named in the paragraph near the top
of this file. Write paths in a rule file from the repository root, and links relative to the file.

**Do not add:** one-off bugs with no reusable shape, anything the code or types already state plainly,
or the narrative of what a session did — that belongs in the commit or the PR thread. **A count is a
receipt that goes stale**, so describe the property, not the number. **If a guard enforces the rule,
name the guard and stop; a guard WEAKER than its name says so in the same line**, with what it misses
in the topic file. **Prune as well as append**: delete a superseded rule and say so in the commit; a
written rule with standing violations needs a guard, not another paragraph. **Contained, not capped**
(owner decision 2026-10-07): no byte limit and no gate on its size, and never purged because it is a few bytes over a number; move a receipt to its topic file
and delete a superseded rule whenever you touch an entry, and sweep when the file has grown
noticeably, as a loose guide past about 71 KB. The whole of this:
[writing-claims.md](docs/developers/writing-claims.md#root-receipts-moved-on-2026-11-06).
