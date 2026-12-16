# `@waitron/provisioning`

Two commands under one bundle, `waitron-provision`, matching how `@waitron/identity` names
`waitron-credentials`. Neither is an executable on your PATH: both are bundles you build and run by
path (below), so each manifest declares its name under `waitron.commands` rather than `bin` —
`scripts/manifest-commands.test.ts` records why.

The tool was first built in #11. This document is written for whoever runs the tool, not whoever
reads its source.

Older documents that send an operator to `waitron-provision instance` or `waitron-provision status`
are describing commands that no longer exist.

## Building and running it

```bash
pnpm --filter @waitron/provisioning build   # bundles src/bin.ts
node packages/provisioning/dist/bin.js <command>
```

`esbuild` produces `dist/bin.js` and that is the whole build. It used to copy every package's
`drizzle/` folder to `dist/drizzle` as well, because the bundle migrated: that was `instance`'s job,
and neither surviving command migrates the venue. With `--test-fiscal`, `venue` migrates a
separate retained preproduction sample database.

## The two commands

| Command   | What it needs                                       | How often           |
| --------- | --------------------------------------------------- | ------------------- |
| `keyring` | nothing at all — no venue directory, no files       | once per deployment |
| `venue`   | a migrated venue directory and host-state directory | once per venue      |

`venue` creates the taxpayer row, the venue, a node and its invoice series for simplified invoices (tickets), full invoices and the
correctives of each, then runs each composed module's provisioning seed (the fiscal module's registers the
node as a SIF and starts its chain) — replacing the retired `apps/server/sql/bootstrap-tenant.sql`
(removed 2026-08-04, #57).
An existing venue does not rerun those seeds on a setup retry. Recover a replacement box through
[restore](../../docs/operations/hour-recovery.md), or promote an admitted spare.

```text
usage: waitron-provision <command> [options]

  keyring                                            generate the credential key ring
  venue    [--venue-dir <path>] [--country <cc>] [--tax-id <nif>] [--legal-name <name>]
           [--taxpayer-domicile <address>]
           [--venue-name <name>] [--territory <t>] [--locale <l>]
           [--address-line1 <text>] [--address-line2 <text>]
           [--postal-code <code>] [--city <name>] [--province <name>]
           [--day-cutover <HH:MM>] [--series-code <code>] [--full-series-code <code>]
           [--corrective-series-code <code>] [--full-corrective-series-code <code>]
           [--admin-name <name>] [--admin-email <email>]
           [--admin-first-names <names>] [--admin-last-names <names>] [--yes] [--test-fiscal]
           [--recovery-pdf <absolute path of a new file, outside box state and venue directories>]
```

Most venue options are prompted for when omitted. `--full-series-code` defaults to `F` and
`--full-corrective-series-code` to `FR`, both without a prompt.
The venue's time zone follows `--country` and `--province`. For a Spanish venue, a province that does
not exist, one outside `--territory`, or a postcode that is malformed or belongs to another province,
is refused.
`--admin-first-names` and `--admin-last-names` are read from flags but never prompted for, so a
script that already drives `venue` non-interactively is not stopped by those questions.

### `keyring`

Generates the credential key ring `@waitron/credentials` seals every taxpayer credential under, prints
`WAITRON_CREDENTIALS_KEY` and `WAITRON_CREDENTIALS_KEY_VERSION` **once**, waits for an
acknowledgement, then clears the screen and the scrollback.

There is no way to recover this key. Losing it means re-sealing every certificate and every Stripe
key by hand — which for the fiscal certificate means obtaining it again.

Clearing the scrollback is a real improvement and **not** a guarantee, and the tool says so on
screen rather than implying the key is gone: a terminal configured to log its sessions to disk, or
tmux's own buffer under some configurations, still has it.

### `venue`

Stands a sellable venue up in one transaction: the taxpayer row (`taxpayer` holds exactly one), an
**admin person**, the venue, a node, and the invoice series for simplified invoices (tickets), full invoices and the correctives of each, and
then every composed module's provisioning seed — the fiscal module's registers the node as a
Veri\*Factu SIF and starts its chain. It replaced the retired
`apps/server/sql/bootstrap-tenant.sql`.

You select the **venue directory** holding the two SQLite files `openVenueDatabase` opens.
`venue` writes its setup through the venue file. There is no
connection string, no cluster, no role and no grant: the directory IS the database. It takes the
path from `--venue-dir`, then from `WAITRON_VENUE_DIR` (the same variable `apps/server` reads, so a
box's own setting is what stands its venue up), then from a prompt.

Set `WAITRON_STATE_DIR` to this node's host-state directory before you run `venue`.
It holds the owned setup attempt and durable module preparation. Without it, the command
refuses with `setup.not_ready` before opening the venue directory. For example:

```bash
WAITRON_STATE_DIR=/var/lib/waitron/state node packages/provisioning/dist/bin.js venue
```

The interactive Live flow owns its setup attempt and asks the box's internet time service whether
it is synchronised (`timedatectl show -p NTPSynchronized --value`); when it is not, it explains why
and stops. `timedatectl` reports on the machine the command runs on, so run it on the box
itself: where `timedatectl` is missing or fails, the answer is "not synchronised" and the command
stops (`src/timedatectl-reader.ts`;
`packages/fiscal-verifactu/src/initial-hour-setup.test.ts`, "the terminal with only the box's
clock explains and cancels without a question"). It asks nothing about the clock or recent setups.
When the name must wait, it prints why and the time it carries on at, and waits in the same run;
keep it running (`packages/provisioning/src/cli-first-setup.test.ts`, "the venue command claims
ownership, waits out its settle wait saying why and until when, before any venue write, and carries
on in the same run"). A setup that stops part way, because the command was stopped or refused after
it began, is not carried on by a later run: that run asks nothing, changes nothing, says what
happened, and is refused with `setup.attempt_conflict`, or `setup.attempt_uncertain` when activation
stopped and the box could not tell whether it finished (same file, "a retained setup (%s) is refused
before any question, and nothing on disk changes"). Start again on the box's setup page deletes what
the setup entered. It deletes nothing, and the page says why, if the setup already recorded
something that must be kept, such as an invoice, or if the box cannot confirm that deleting it is
safe. A setup whose activation began but stopped before it wrote anything to the venue database is
deleted too, when nothing else of it is left beyond what Start again deletes for a setup refused
before activation (`apps/server/src/first-setup-command-start-again.test.ts`, "a command cut off at
%s before its stamp, with an empty database and nothing outside it: Start again deletes it, and the
next command run completes"). The name is five
symbols for the UTC minute. Pass an absolute
`--recovery-pdf` destination outside both host state and the venue, naming a file that does not
exist yet: the command never writes over one, and refuses before it records anything. Confirm the password and that
you kept the resulting recovery pack. `--yes` does not answer the retention question. The [setup procedure](../../docs/operations/first-live-fiscal-setup.md)
explains the sequence and limits.

For an accepted production readiness test, set `WAITRON_SETUP_SETTINGS_FILE` to
your certificate/email JSON and add `--test-fiscal` to the same `venue` invocation. For the bundled
command, `WAITRON_MIGRATIONS_DIR` points to the packaged migration sets, as it does in the box
image. The command asks separately before submitting its preproduction sample, even with `--yes`,
and asks before it saves the recovery pack, so the five-minute confirmation that you kept the pack
cannot run out while you answer (`src/cli-first-setup.test.ts`, "a fiscal test question answered
more than five minutes late still completes, because it is asked before the recovery pack").
An ordinary invocation uses an existing matching accepted receipt. A rejected or uncertain test
leaves production unactivated, and the setup stops part way like any other refusal. See the [checkpoint inventory](../../docs/operations/a679-changed-checks.md#command-owned-readiness-2026-10-17)
for qualification and remaining A679 work. That record predates 8 November 2026, when the command
stopped carrying on a setup that stopped part way: where it says to repeat the command, choose
Start again on the box's setup page first.

The directory must already be **migrated** — boot does that (`apps/server/src/boot.ts` →
`applyMigrations`). This command migrates only its separate readiness sample. An unmigrated venue is refused
(`provisioning.database_unmigrated`), which is also what a mistyped path meets: opening a virgin
directory SUCCEEDS — it is created — so a read, not the open, is where a wrong path is caught.

**It STAMPS a migrated directory that carries no environment stamp**, from `WAITRON_ENV`: unset
means `preproduction`, `dev` means `preproduction`, and `production` has to be typed out in full
(CLAUDE.md §5 — a production invoice number is never reused, so the default that a mistake cannot
take back has to be the harmless one). Anything else is refused
(`provisioning.invalid_environment`), never rounded to the nearer of the two. This is what lets an
automated deployment stand a venue up with no browser and no setup wizard, which was the only path
that stamped before.

The stamp goes through `stampDeployment` (`@waitron/db`), the same primitive the setup wizard's
handler calls (`provisionVenue`, `apps/server/src/provision.ts`); the command writes it only once
activation has started. A directory already stamped for the **other** environment is refused with
`deployment.already_stamped` and nothing is minted, and a directory already stamped for THIS one
passes through untouched. It is
written after the confirmation prompt, never before: a stamp is permanent, so an operator who
declines leaves the directory exactly as it was found.

**2026-10-17:** the following historical checks predate the required host-state directory and
owned hour preparation. They do not qualify the current first Live setup flow.

Run against the built bundle on 2026-09-22, each case against its own directory: a virgin one gave
`provisioning.database_unmigrated`; a migrated, unstamped one printed
`stamp this venue directory preproduction — permanent, from WAITRON_ENV`, minted the venue and its
SIF, and read back `"preproduction"`; the same with `WAITRON_ENV=production` read back
`"production"`; one stamped `production` under an unset `WAITRON_ENV` gave
`deployment.already_stamped {"stamped":"production","requested":"preproduction"}`, left the stamp at
`production` and left `taxpayer` empty; `WAITRON_ENV=prod` gave
`provisioning.invalid_environment {"variable":"WAITRON_ENV","value":"prod"}` without opening
anything; and declining the prompt left the stamp `null`.

The admin person is seeded with two login secrets, both **required** and both read from an
environment variable or an echo-off prompt, **never** from `argv`: a till **PIN** (`WAITRON_ADMIN_PIN`, for the counter POS) and a dashboard **password**
(`WAITRON_ADMIN_PASSWORD`, for the management dashboard, ≥8 characters). Each is hashed at the CLI
boundary (`assertPinLength` / `assertPasswordLength` enforce the same floors the identity package
does), so only the hash ever reaches the plan or the database. The display name (`--admin-name`) and
required email (`--admin-email`) are not secrets, so they stay as flags. So are the admin's optional
real names (`--admin-first-names` / `--admin-last-names`), which land in `persons.first_names` /
`persons.last_names`; omit both and the person is seeded without a real name against them, which the
dashboard can fill in later. This is the ONLY place either secret is set for the FIRST admin:
`setPassword` and passkey enrollment are gated on an already-authenticated management session.

Dashboard management login is **email + password**: `loginManager` resolves the person by email. Both
the setup UI and the bare `venue` CLI require the first admin's email and thread it into `seed-admin`,
so the provisioned admin can sign in immediately. The C2b mirror-bundle adoption route takes the same
email, resolves it to an id with `personIdForLoginEmail`, and signs in through `loginManagerById`.

It reads what would be created, prints the plan headed by the venue directory and the environment
stamped on it, asks for confirmation (`--yes` skips it), applies, then prints the new `node` id and one
`seeded:` line per module seed that ran (the fiscal module's names its SIF id and installation
number). The SIF's `id_sistema_informatico` is **not** an option — it is the `WAITRON_ID_SISTEMA`
product constant (`W1`, owned by `packages/fiscal-verifactu`), which identifies Waitron's software,
not the venue.

`--territory` accepts a territory `@waitron/country-packs` lists in `FISCAL_TERRITORIES`: `ES-common`
(common-territory Spain, Veri\*Factu with IVA) or `GB-vat`, which selects `fiscal-none` and files
nothing; any other value is refused with `fiscal.regime_not_implemented`. The pure `planVenue` also
refuses a `--locale` count outside one-or-two (`provisioning.invalid_locales`) and duplicate codes
among the four series — simplified invoices (tickets), full invoices and the correctives of each (`provisioning.duplicate_series_code`) — before the directory is opened.
`--locale` is the language receipts print in by default. As in setup, the command takes exactly one,
offered by the country's pack, and the region's own where it fixes one (Catalan in Catalonia); two,
or any other language, is refused with `setup.request_invalid` naming `invoiceLocales`. Before `planVenue` runs, the command reaches the fiscal regime's own venue-field seat, which
refuses a legal name carrying a character XML forbids and any series code outside AEAT's character set or longer than
the 21-character base (`setup.request_invalid`, naming the offending field). A run against a database whose
taxpayer row names a different country or tax id is refused with `provisioning.foreign_taxpayer`, and
refused BEFORE the plan is applied: `venue` reads the stored identity and calls the shared
`assertNoForeignTaxpayer` first (`cli.test.ts` pins that the apply is never reached). `planVenue`
trims and upper-cases both values before that comparison, so a difference of letter case or
surrounding space is the SAME taxpayer and the re-run is the no-op a re-provision should be.
`provisioning.taxpayer_identity_mismatch` is a second, narrower refusal INSIDE `applyVenue`'s own
transaction.

## Module-owned series

If your filing seed declares a `series` contribution, it creates the invoice series itself.
Setup skips the base-series inserts and checks that `series.resolve` returns the complete active
set for the new node. On retry, setup calls that resolver without running the seed again. The
resolver must reject requested bases that differ from the active series configuration. The
seed also answers `series.bases(tx, node)`: the node's live series as the bases an operator
configures, without anything the module added to the codes it created; the configuration export
reads it.

## Secrets

Three, handled differently, **none ever in `argv`**.

| Secret                   | How it gets in or out                                                                              |
| ------------------------ | -------------------------------------------------------------------------------------------------- |
| Credential key ring      | OUTPUT of `keyring` only. Printed once, acknowledged, then screen and scrollback cleared.          |
| Admin till PIN           | INPUT (`venue`). `WAITRON_ADMIN_PIN`, or an echo-off prompt. No flag. Hashed at the CLI boundary.  |
| Admin dashboard password | INPUT (`venue`). `WAITRON_ADMIN_PASSWORD`, or an echo-off prompt. No flag. Hashed at the boundary. |

There used to be a fourth — the admin connection string. The storage switch retired it: a venue is a
directory of SQLite files, so there is no password to carry and `--venue-dir` is an ordinary flag.
`--admin-url` is still **not** an option, and neither is `--password` or `--key`. `argv` is
world-readable in `ps` and lands in shell history, so the parser is `strict` and any such flag is a
parse error rather than something silently accepted — `src/cli.test.ts`'s "refuses any flag that
would put a secret in argv" and "refuses --admin-url as a flag, in both argv forms" are what keep it
that way, the second of those precisely because an operator reaching for the retired flag must not
have their old connection string quietly ignored.

Supply login secrets through environment variables or private prompts. The Live flow still
asks for setup-password and kept-PDF confirmation:

```bash
WAITRON_VENUE_DIR=/var/lib/waitron/venue \
  WAITRON_ADMIN_PIN=... WAITRON_ADMIN_PASSWORD=... \
  node dist/bin.js venue --recovery-pdf /media/recovery/venue.pdf --country ES ... --yes
```

If nothing supplies the venue directory — no flag, no variable, and a prompt that answers nothing,
which is what an exhausted stdin or a Ctrl+D gives — the run stops with
`provisioning.venue_dir_missing`. It does not fall back to a default.

Answers cannot be piped in: lines that arrive together are all taken by the first prompt, and every
later prompt answers nothing. Pass flags and variables instead.

**Nothing this tool prints carries a secret.** The plan summary names the venue directory and the
environment stamped on it, both operator-supplied configuration, and the admin's PIN and password
appear nowhere — not in plaintext, not as a hash.

## What it refuses, and what to do about it

Every refusal is a structured code and its params on stderr — never a raw driver message.

| Code                                 | What happened                                                                                                             | What to do                                                                                                                                                                                                                           |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `provisioning.venue_dir_missing`     | Nothing supplied the venue directory: no `--venue-dir`, no `WAITRON_VENUE_DIR`, and the prompt answered nothing           | Set the variable, pass the flag, or answer the prompt.                                                                                                                                                                               |
| `provisioning.invalid_country`       | `--country` is not two ASCII letters                                                                                      | Type an ISO-3166-1 alpha-2 code, such as `ES`.                                                                                                                                                                                       |
| `provisioning.database_unmigrated`   | Nothing has migrated the venue directory — its venue file holds no `deployment` table                                     | Boot the box against that directory first: boot migrates it. Then stop the server, because while it runs it holds the folder and `venue` is refused. This is also what a mistyped path gives, because a virgin directory opens fine. |
| `provisioning.database_in_use`       | Another process, usually the running server, holds the venue folder                                                       | Stop that process (on a box, `docker compose stop app`), then re-run. The refusal comes before either database file is opened.                                                                                                       |
| `provisioning.invalid_environment`   | `WAITRON_ENV` is not `production`, `preproduction` or `dev`                                                               | Type one of those, or leave it unset for `preproduction`. `Production` and a space-padded ` production` are refused, never rounded.                                                                                                  |
| `deployment.already_stamped`         | The venue directory is stamped for the OTHER environment (`@waitron/db`'s code, not this package's)                       | Stop. One database per environment is a fiscal invariant; a pre-production database that took production numbering leaves a permanent hole in the series. Point at the right directory, or fix `WAITRON_ENV`.                        |
| `provisioning.state_unreadable`      | The venue directory could not be opened, or its stamp could not be read. `reason` is the error's own code                 | `ENOTDIR`: the path runs through a regular file. `ERR_SQLITE_ERROR`: the file is there and is not a database — a truncated or corrupt one; restore it from a backup. Both were run against the built bundle.                         |
| `provisioning.foreign_taxpayer`      | The venue already holds a DIFFERENT taxpayer                                                                              | Stop. One taxpayer per database is the isolation boundary — see the fiscal invariants below.                                                                                                                                         |
| `provisioning.venue_conflict`        | `applyVenue` hit a unique-key violation                                                                                   | Re-run. A same-venue re-run is a no-op.                                                                                                                                                                                              |
| `fiscal.regime_not_implemented`      | `--territory` names a fiscal regime with no module behind it                                                              | Give one of the territories named above, such as `ES-common`.                                                                                                                                                                        |
| `provisioning.invalid_locales`       | `--locale` was given no times, or more than twice                                                                         | Give one.                                                                                                                                                                                                                            |
| `provisioning.duplicate_series_code` | Two of `--series-code`, `--full-series-code`, `--corrective-series-code` and `--full-corrective-series-code` are the same | Give each invoice purpose a different code.                                                                                                                                                                                          |

Before a venue is live a code may be deleted freely (CLAUDE.md §3), and this package has deleted
several. SP-3c dropped `provisioning.id_sistema_invalid` when the software-id bound moved into
the fiscal module. Since Fi9, `sif.id_sistema_invalid` belongs to the legacy writers used in test
fixtures. Fiscal activation uses Waitron's software ID. The instance-path deletion dropped
`provisioning.role_over_privileged`, `role_unusable`, `role_creation_failed`,
`membership_grant_failed` and `grant_ineffective` along with the only code that threw them. The
venue command's own repointing dropped two more the same way — `provisioning.admin_uri_missing` and
`admin_uri_not_a_url`, which described a connection string this tool no longer takes, replaced by
`provisioning.venue_dir_missing`. Taking over the stamping dropped another,
`provisioning.database_unstamped`: an unstamped directory is what this command now STAMPS, so
nothing was left to refuse under that name, and the case it really caught — a directory nothing had
migrated — is `provisioning.database_unmigrated`, which says so.

The underlying driver error is deliberately not attached, not even as `cause`: Node's default
console formatting recurses into `.cause`, which would put a database's own words one level down
from where they were withheld.

## Known limitations

### A failure with no error code is still an opaque failure

A failure carrying no string `code` is rethrown untouched and reaches the operator as
`unexpected failure (Error)`. That is deliberate: it is not the engine's or the filesystem's verdict
on anything, and dressing it up as one would be a claim the code cannot support. The two failures
that DO carry one were measured against the real opener and are in the table above.

## Fiscal invariants this tool is bound by

- **One database per environment.** A pre-production database is never promoted:
  The series' recorded invoice numbers carry across, so pre-production sales would leave a permanent hole
  in the production series. `venue` stamps a directory that carries no stamp, from `WAITRON_ENV`,
  and refuses one stamped for the other environment — the refusal is `stampDeployment`'s own, not a
  second copy of the rule written here.
- **One taxpayer per database.** `venue` reads the stored `(country, tax_id)` before it applies and
  refuses a second, different one (`provisioning.foreign_taxpayer`), with a narrower refusal inside
  the transaction.

## Testing

No suite in this package needs a container. `src/schema-ahead.migrate.test.ts` is the heaviest: it
migrates a real venue directory in a temporary folder, which is what pins drizzle's journal
semantics — the artefact `findAheadSets` reads. Everything else is a pure function, an injected-IO
call, or a `useVenueDb` suite.

```bash
pnpm --filter @waitron/provisioning test:coverage
```

## Historical supplied allocation input on the Task 4 branch

**Superseded on the A679 candidate, 2026-10-19.** The CLI refuses
`WAITRON_INITIAL_VENUE_INPUT` as Live activation authority with
`provisioning.initial_input_invalid`. The built owned-CLI check now completes hour setup,
checks the new series and their counters and refuses mismatched state/venue roots without writes.
The following records the earlier supplied-allocation interface and its qualification context.

To carry identities chosen before signing, set `WAITRON_INITIAL_VENUE_INPUT` to a JSON file holding
`nodeId`, `administratorId` and an `inputs` array. Each array entry has `module`, `eventId`,
`sourceId` and opaque `input`. The CLI reads up to 128 KiB, validates the IDs and module selection,
and supplies them to the venue runner before its transaction. Missing/empty file configuration
leaves the injected-input option absent; a configured invalid file refuses before the environment
stamp and never prints its contents. See the [custodian procedure](../../docs/developers/paper-custodian.md#configure-the-task-4-host-collector)
for the independent host evidence settings.

The allocated seed is explicitly supplied in the host qualification tests. Its default selection
and the text identity transition remain Task 4 work, so this branch checkpoint is not a completed
venue setup procedure.
