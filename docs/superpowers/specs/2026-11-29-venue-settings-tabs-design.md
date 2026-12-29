# Venue settings splits into Business, Venue and Languages tabs, and says less in code words

Status: approved by the owner on 2026-11-29, from the mock-ups below. Backlog entry A1666.

_2026-12-29 (A2595): **Validate certificate** replaced Diagnose connection. It shows only when a
certificate is installed, and the words in §7 are gone._

## 1. Why

An Impeccable critique of the dashboard's Venue settings page on 2026-11-29 scored it 25 out of 40
(`.impeccable/critique/2026-11-29T11-30-41Z__oard-src-screens-venue-settings-screen-ts-f09395d2.md`
in the main checkout, not committed). Two reviewers worked separately: one read the source and drove
the page in a headless browser at 1440×900 and 390×844 in light and dark; the other ran the
automated checker, which found nothing because it cannot see inside a component's shadow DOM, where
this whole page is drawn. The reviewers drove another lane's running dashboard, built before #4620,
so the Languages card was judged from source. What they found:

- **One tab on its own.** `VENUE_SETTINGS_TABS` lists `venue-details` and `kitchen`
  (`apps/dashboard/src/screens/venue-settings-screen.ts`), but no module adds a panel to `kitchen`,
  so the page draws a tab strip holding only "Venue details". Two tab labels in the wording files,
  `venue_settings.tab.kitchen` ("Stations") and `venue_settings.tab.receipts` ("Receipts"), are
  used by nothing.
- **Seven cards of equal weight.** The details invoices and tax records carry (legal name, tax ID,
  registered address, bank account) look the same as the privacy email.
- **The Business card's three Change buttons sit in its header**, away from the rows they change.
  At 390px they stack above the card's details.
- **Renaming the venue needs an extra "I have reviewed these changes" click** before Save works
  (`#needsAcknowledgement` in `venue-details-panel.ts`), even while the name field shows an error;
  changing the legal name, which does involve the tax agency, has none.
- **The risky windows use the code's words**: the time-zone preview ("Preview instant (UTC)",
  "reporting clock resolver") and Diagnose connection ("Current material type", "Confirm selected
  source"). Diagnose shows whenever the certificate card loads, even on a box that does not file.
- **The business-day window disables Save while opening hours clash and never says why**; the demo
  listed 28 clash lines.
- Smaller points: "· locked" in lower case with its reason printed again under each locked field;
  the address notice showing when no address changed; no loading text on Defaults and Privacy; a
  label column one third of the card wide; card padding of 24px where DESIGN.md says 16.

## 2. Decisions (owner, 2026-11-29)

1. **Three tabs: Business, Venue, Languages**, in that order; Business opens first. "More tabs"
   was the owner's suggestion; Business first, "ok, it doesn't really matter".
2. **The Kitchen tab is retired**, with the unused `kitchen` and `receipts` tab labels.
3. **Venue settings moves to the bottom of the sidebar's Venue setup group**, below Appearance:
   "most of these settings will be set up once and never changed".
4. **The tax identity is set apart** (owner's answer to the critique: "Set it apart") by having a
   tab of its own, with an opening line saying what it is for.
5. **Renaming the venue, or changing its postcode or city, no longer needs the acknowledge click**
   ("change as suggested"). Each warning becomes one short line under the field that changed, and
   Save works at once. The acknowledge step stays only for province and time zone. This reverses
   that part of the venue-details plan the owner approved on 2026-10-05
   (`docs/superpowers/plans/2026-10-05-venue-details.md`, "Allow with warning").
6. **Everything else in the critique is fixed too** (owner's scope answer: "Everything").

## 3. The frames

The mock-ups are in `~/waitron-campaign-shared/mockups/2026-11-29-venue-settings-tabs/`
(`tabs.html` and its pictures; never committed). The yellow notes are explanations, not part of the
screen.

| Frame | Picture | Shows |
| --- | --- | --- |
| `f1` | `1-business.png` | Business tab, desktop, with Venue settings last in the sidebar |
| `f2` | `2-venue.png` | Venue tab, desktop |
| `f3` | `3-languages.png` | Languages tab, desktop |
| `f4` | `4-phone-business.png` | Business tab at 390px |

The frames show light theme only. Dark theme follows the tokens as every other card does.

## 4. How it looks

### 4.1 The page and its tabs (`f1`–`f4`)

- One `h1`, "Venue settings", then a `wt-tabs` strip: **Business**, **Venue**, **Languages**
  (Spanish: **Negocio**, **Local**, **Idiomas**, matching the existing card names). The selected
  tab has the teal underline; the others are muted text. Nothing else on the strip.
- Tab keys and addresses: `business`, `venue`, `languages`, at `/venue-settings/view/<key>`. An
  unknown or old key (`venue-details`, `kitchen`) opens Business, as today's restore already does
  for an unknown key. Page search lists each tab under its label (`nav-destinations.ts` already
  adds one entry per tab).
- Cards keep today's look (white surface, hairline border, 16px corners) with two changes that apply
  to every user of `settingsCardStyles` (`apps/dashboard/src/widgets/settings-card.ts`):
  - **Inner padding 16px** (`--wt-space-4`), as DESIGN.md's Cards rule says, in place of 24px.
  - **The label column is about 260px wide**, not one third of the card, so values sit close to
    their labels on a wide screen. Below the existing 48rem breakpoint labels still stack above
    values. Use a `--wt-*` token for the width; add one if none fits.
  Check each of the other screens using the shared card (Appearance's look and themes cards,
  Printers) by looking at them after the change.
- The card being edited keeps its teal border: it marks the place you are, and Save marks the thing
  to do, which DESIGN.md's One Teal Rule allows. (The critique counted three teals there; this was
  considered and kept.)

### 4.2 Business tab (`f1`, `f4`)

Two cards, in this order.

**Business**

- Heading "Business", no button in the header.
- One muted line under the heading: **"Invoices and tax records carry these details."** (Each part
  is true today: the legal name goes into fiscal records, the registered address prints on full
  invoices, and the bank account prints on invoices for bills closed as a deferred payment; see the
  `venue_details.*_note` strings.)
- A help-mode badge on the heading (`wt-help-tooltip mode="help-mode"`): "Change the legal name only
  after registering it with the tax agency. Invoices already issued keep their details." with a
  link to the guide section that covers these details.
- Five rows, each divided from the next by a hairline (DESIGN.md: rows divide with a hairline when
  a row carries its own action; the action-less rows sit between them and share the dividers):
  1. Legal name: value, then a **Change** button at the row's trailing end.
  2. Tax ID: value, no button.
  3. Country: value, no button.
  4. Registered business address: value or muted "Not set", then **Change**.
  5. Bank account: value or muted "Not set", then **Change**.
- Each **Change** is a secondary `wt-button`, 44px tall, labelled "Change" on screen with an
  accessible name naming its row ("Change legal name", "Change registered address", "Change bank
  account": today's button words). Each opens the same window it opens today.
- At 390px (`f4`): the label sits over the value on the left, and the Change button sits to the
  right of that pair, vertically centred on it.

**AEAT certificate** (the fiscal module's panel, its `tab` moved from `venue-details` to
`business`)

- Unchanged, except: **Diagnose connection is drawn only when `card.filing` is true**, the same
  condition the card already uses for its install action (`certificate-card.ts`, `#action`). On a
  box that does not file, the card shows only "This box does not send records to AEAT, so it needs
  no certificate."
- A help-mode badge on its heading linking to `aeat-certificate.md`.

### 4.3 Venue tab (`f2`)

Four cards, in this order. Each keeps its own **Edit** or **Change start** button in its header, as
today, since each card has one action.

1. **Venue**: venue name, address, time zone. Editing in place as today, with the changes in §5.
2. **Business day**: "Starts at", with **Change start** opening today's window, with the changes in
   §6.
3. **New products** (today's Defaults card, renamed, once A1654 slice 1b has moved the receipt
   language into Languages): one row, label **"VAT when taken away"**, value the rate, and under it
   a muted line **"Each new product starts with this rate."** Spanish: card **"Productos nuevos"**,
   label **"IVA para llevar"**, line **"Cada producto nuevo empieza con este tipo."** Edit in place
   as today.
4. **Privacy**: unchanged.

New products and Privacy show "Loading…" (`role="status"`) while their read is in flight, and their
existing retry message if it fails, as the Languages card already does.

### 4.4 Languages tab (`f3`)

The Languages card exactly as A1654's design draws it
(`docs/superpowers/specs/2026-11-28-languages-and-translations-design.md` §4.1), alone on its tab.
Nothing about the card changes here; only its place.

### 4.5 Sidebar

`{ screen: "venue-settings", … order: 10 }` in `apps/dashboard/src/dashboard-app.ts` moves after
Appearance (order 90), so Venue settings is the last item of Venue setup.

## 5. The Venue card's edit form

**Owner revision, 30 November 2026 at 19:32.** Remove the name, postcode, city and address hints
below and the paragraph under locked Province. Put the Province explanation beside its label in
Help. Field refusals still appear under the field, and the time zone keeps its own lock reason.

**15 December 2026 (A2076):** the time zone follows the province and nobody edits it. The
acknowledge step, the time zone's lock reason, the time-zone change warning and the clock preview
described below are gone.

- **No acknowledge step for name, postcode or city.** Each change shows its warning as one muted
  line directly under that field, and Save becomes available as soon as the draft changes (the
  Forms contract's usual rule). Shorter words:
  - Name: **"Past receipts, saved orders and departments keep the old name."**
  - Postcode: **"Use a postcode in the saved province."**
  - City: **"Review public holidays after changing the city."** naming the page where public
    holidays are set as the sidebar names it. Today's text says "in Hours", and the sidebar has no
    page called Hours; check where holidays are chosen and name that.
- **The acknowledge step stays for province and time zone.** After the person clicks "I have reviewed these changes", focus moves to Save, so it is
  not lost when the button disappears.
- **No warning shows while the form has a field error.**
- **The address notice** ("Receipts printed from now on, including copies of earlier sales, use the
  new address.") shows only when an address field has changed: street, line 2, postcode, city or
  province.
- **Locked fields:** drop the "· locked" suffix after the value. Each locked field keeps one muted
  reason line under it, joined to the field with `aria-describedby`. When province and time zone are
  both locked for the same reason, show one line after the time zone instead of two, for example:
  **"Province and time zone are locked because the venue has recorded sales."** (reason wording from
  today's `REASONS` map).
- **The time-zone change warning** (`venue_details.clock_warning`, 70 words) becomes: **"Opening
  hours, special dates, bookings and day overrides keep their times and dates. Past reports and
  recorded working hours do not change. The next backup keeps its time; later backups and account
  emails follow the new clock."**
- **The clock preview speaks plainly.** Replace:

  | Key | Today | New |
  | --- | --- | --- |
  | `venue_details.current_clock` | Saved clock | Now |
  | `venue_details.proposed_clock` | Proposed clock | After saving |
  | `venue_details.local_time` | Local civil date and time | Local date and time |
  | `venue_details.transitions` | Next clock changes within 400 days | Next clock changes (within 400 days) |
  | `venue_details.resolved_cutover` | Resolved business-day start (local time and UTC instant) | Business day starts |
  | `venue_details.cutover_mapping` | The preview uses the reporting clock resolver. … | If the business day starts during a clock change, it can start at a different time that night. Check the times above. |

  The UTC values (`venue_details.preview_at`, `venue_details.clock_change`, the UTC half of the
  resolved start) move behind a closed disclosure labelled **"Times in UTC"**. Spanish follows the
  same meaning.

## 6. The business-day window

- When the preview finds clashes and Save is disabled, one sentence sits on its own line above the
  buttons: **"Change these opening hours first, then save."** (Spanish: **"Cambia primero estos
  horarios y luego guarda."**)
- The list shows at most five distinct clash lines; the rest join the existing "and {count} more"
  line (`business_day.conflicts_more`), its count the hidden lines plus the server's
  `unlistedCount`.
- The **Open opening hours** link (`business_day.open_hours`, a plain `<a href="/opening-hours">`
  today) must not drop the typed start silently. Check what happens today when it is followed with
  a changed start; if the dashboard does not already ask about the unsaved change, route the link
  through the same leave question the dashboard uses for other departures (`draftScopeFor` already
  covers this window's draft).

## 7. Diagnose connection words

Replace "material" and "source" throughout `packages/fiscal-verifactu/src/dashboard/strings.ts`
with plain words, English and Spanish together:

| Key | Today | New |
| --- | --- | --- |
| `aeat_certificate.diagnosis.confirm` | Confirm selected source | Use this certificate |
| `aeat_certificate.diagnosis.kind` | Current material type | Certificate file type |
| `aeat_certificate.diagnosis.unverified` | This saved record has not been verified against the current material. | This saved record has not been checked against the certificate file. |
| `aeat_certificate.diagnosis.verified` | The current material matches the saved installation record. | The certificate file matches the saved installation record. |
| `aeat_certificate.diagnosis.query` | … using the selected material. … | … using the chosen certificate file. … |
| `aeat_certificate.diagnosis.intro` | Opening this panel sends no query. Read again inspects the selected material locally. Run check sends one read-only query; it files no invoice and installs nothing. | Opening this panel sends nothing to AEAT. Read again checks the chosen file without contacting AEAT. Run check sends AEAT one read-only request; it files nothing and installs nothing. |
| `aeat_certificate.diagnosis.busy` | Inspecting selected material… | Checking the certificate file… |
| `aeat_certificate.diagnosis.revision_changed` | … confirm the source. … | … choose the certificate again. … |

Any other string in that file using "material" or "source" for the certificate file follows the
same change.

## 8. Accessibility checks

- Look at a focused field with an error in the Venue card. The reviewer saw a box-shaped teal ring
  around it; DESIGN.md shows focus on a field as a thicker bottom line only. If the shared field
  primitive draws the ring, fix it there, for every screen.
- Each row's Change button has its row's name (§4.2).

## 9. Guide and design docs

- English and Spanish guides: every sentence naming the "Venue details" tab or the "Defaults" card
  names the new tab or card instead. Today's hits in `apps/server/src/guide/en/`:
  `data-protection.md` (Privacy, now on Venue), `content-and-images.md` (Languages; Defaults → the
  receipt language is in Languages), `time-zone.md` ("Venue details" and "choose **Edit**": say
  **Venue** tab and the Venue card's **Edit**), `servers.md`, `table-service.md` (registered
  address and bank account, now on Business, each with its own Change), and the AEAT certificate
  mentions in `aeat-certificate.md`, `fiscal-filing.md` and `box-status.md`. Grep again before
  editing; the Spanish twins change with them.
- `docs/developers/design-system.md`: rewrite the Venue settings paragraph to describe the three
  tabs, which cards edit in place (Venue, New products, Privacy) and which open a window (Business
  rows, Business day, Languages), ending the current contradiction between its Page composition
  section and its Venue settings paragraph.

## 10. Checks the build adds

- The tab list and order, the default tab, and an old `venue-details` or `kitchen` address opening
  Business.
- Each panel on its tab, the AEAT certificate panel included.
- A Business row's Change opens that row's window; Tax ID and Country have no button.
- Diagnose absent when `card.filing` is false, present when true.
- A name change: warning line under the field, Save available with no acknowledge click; a field
  error hides the warnings; a time-zone change still needs the acknowledge click, and focus lands on
  Save after it.
- The address notice absent for a name-only change, present for an address change.
- The business-day sentence present only while clashes disable Save; at most five lines plus "and
  {count} more".
- Venue settings last in Venue setup.
- Screenshots at 1440 and 390, light and dark, of each tab, compared with `f1`–`f4` before landing.

## 11. Order and dependencies

Build after A1654 slice 1b (lane K's `feat/k-a1654-receipt-language`) lands: it moves the receipt
language out of Defaults, which is what leaves the New products card with one field.

## 12. Not in this work

- Whether a locked time zone that is wrong can be put right after sales: the page explains the
  lock; it offers no way round it, and this design adds none.
- Editing several cards at once.
