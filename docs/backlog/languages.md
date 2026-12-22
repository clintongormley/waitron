# Interface languages — detail

The open entries are listed in [the backlog](../backlog.md), under "Interface languages". This file holds
their full text.

## Catalan, Valencian, Galician and Basque — the receipt's words checked, and the whole app in all four (C125, owner 2026-10-02; off hold 2026-11-08)

- **Off hold (owner, 2026-11-08): the staff screens should be offered in every official language.**
  **Valencian is a variant of Catalan** (owner, 2026-11-08). Only the words that differ get their own
  entry. Parked from
  2026-10-02 ("save the full translations for much later"). Asked for on C113's question
  ("Land, review words later, and add full translations for catalán, valenciano, and gallego";
  "Receipt + whole app"; Basque: "Treat it like the others"). The
  [C125 spec](../superpowers/specs/2026-11-30-c125-regional-languages.md) has the receipt wording
  sources and the remaining work for setup, dashboard and till.

- **Basque staff screens (A2236).** Preview sign-in and Tables locally. A guest requesting Basque sees the venue’s menu language when supported, otherwise English, including the allergy warning. Check the allergy and diet names with a Basque reader and finish the [remaining batches](../superpowers/plans/2026-12-22-k-a2236-basque.md) before offering Basque to staff.

- **Printer checks before release (A2243).** In Catalan, Valencian and Galician, compare the
  printed ruler and QR questions with the Dashboard. Check that the drawer close and category
  sales totals fit both 58 mm and 80 mm rolls.
  Check that Galician receipts, invoices and staff reports print `1 310,00 €` with a space
  between digit groups, as on screen ([A2259](../superpowers/plans/2026-12-22-g-a2259-money.md)).

- **Galician counts before release (A2252).** Use the same thousands space as money in
  the Orders and staff page ranges (`apps/dashboard/src/screens/orders-screen.ts` and
  `apps/dashboard/src/widgets/staff-list.ts`), adjustments
  (`packages/adjustments/src/dashboard/adjustment-report-presentation.ts`), filing
  (`packages/fiscal-verifactu/src/dashboard/fiscal-filing-screen.ts` and
  `packages/fiscal-verifactu/src/dashboard/filing-progress.ts`) and alerts
  (`packages/dashboard-kit/src/alert-messages.ts`). Check `1 310` beside `1 310,00 €`.

- **Galician for Setup and Dashboard release checks (A2064).** Check first setup,
  Dashboard sign-in, a saved setting and language changes in the
  [release build](../superpowers/plans/2026-12-15-e-a2064-galician-dashboard.md).
  The [Galician guide previews](../superpowers/plans/2026-12-21-k-a2218-galician-guides.md)
  cover all pages. Check the till link to [Table service](../../apps/server/src/guide/gl/table-service.md)
  at `#pay-window` after reload in the release build. Check Setup’s
  link to `email#test-results` when Galician is selectable. Match the Modules guide to the
  recovery buttons when those have Galician wording.
  Check Dashboard links to Servers, Backups and Backup recovery and the Products course link.
  Check Dashboard links to Sales, Invoices, Box status and the AEAT certificate guide.
  Check both Setup links to the AEAT certificate guide.
  Match the two choices at the end of Box status to the Galician startup waiting page before release.
  Preview Appearance, Content and images, and Modifiers locally. Check Users, Opening hours,
  Time zone and Data protection against the final staff, privacy and account labels.
  Check [staff downloads](../superpowers/plans/2026-12-22-g-a2064-exports.md) with Galician
  selected in the release build. An older box that does not recognise `gl-ES` can refuse
  the request for its workbook.
  Check that the signed emergency switch records Galician when you confirm the Galician statements.
  Check certificate menu names on real devices, including Windows in Galician and Edge on Linux. Recheck the language choice in the table service guide when Galician is offered.
  The public recovery page still selects English or Spanish. Check regional language names
  and names outside the Spain pack’s Galician list in the release browsers.

- **Galician for Point of Sale (A1998 release checks).** In the release build, check Counter
  wording for invoice limits, email-to-print fallback, payments
  and refunds, and run the [pairing, sign-in, reload and sale checks](../superpowers/plans/2026-12-11-h-a1998-galician-till.md).
  Choose Galician from the public menu and check that it stays selected after sign-in and reload.
  The till’s catalogue check requires Galician for new wording.

- **Regional [preview](../superpowers/plans/2026-12-22-a2252-regional-walk.md) before release.**
  Repeat pairing with Dashboard approval on a box. The development box accepted the three
  devices automatically. The local Catalan, Valencian and Galician tills took cash and returned
  it. Check the venue’s own menu names and refund reasons separately. The demo showed
  “Bottled beer” and “Complaint” alongside translated controls.

- **Help (A2132).** Devices, Card readers, Modules, Email, Appearance, Content and images, and Modifiers are staged in Catalan and Valencian for local preview.
  AEAT certificate, Fiscal filing, Invoices, Sales, Purchases and About Waitron are staged in both languages. Before release, check the certificate and filing controls against Setup and Dashboard and the Departments and zones name in Invoices, after A2136's PR 11 (lane J).
  Data protection is staged in Catalan and Valencian (A2150). Before release check Departments and zones and the Receipts tab against the final Dashboard labels.
  Table service is staged in Catalan (A2150). Before release, check the floor plan editor and department settings against the Dashboard, and PIN, collection name and Switch against the till.
  Before release, recheck Card readers and Modules against the provider, module and booking controls and Email against Setup.
  In Appearance and Content and images, check «Rebuts» against the department tab once both translations are available.
  Products is staged in Catalan and Valencian. Before release, check the Products list's allergen states (Not reviewed, None, Declared) and the till's Add to order against the screens, and the till's Add allergies, which has no staged Valencian.
  Users (the Staff page) is staged in Catalan and Valencian.
  Opening hours, Time zone and Point of Sale notices are staged in Catalan and Valencian. Before release, check Confirm time zone, Reload and Check status against the time zone screen, the till's Send to Waitron Cloud and Download report against the till's problem report, and Set aside against Fiscal filing.
  Table service is staged in Valencian. Before release, check its floor-plan, zone and Departments and zones labels, including Pay before sending, Quiet table, No order yet and the department's eat-here or take-away choices, against A2136's PR 11 (lane J), and the till's Device profile, Switch, Set someone's PIN and Name for collection against the till.
  In Content and images, recheck «Pas del menú» in Translations against «Ordre dels plats» in navigation and «ordre de plat» on Courses.
  The English and Spanish Modifiers guides use a different unit label from the Dashboard. Match the weight or volume setting in the Dashboard.
- **C125 release checks for staff languages.** Once `SUPPORTED_LOCALE_CODES` includes the language, check that
  `/management-api/staff/page` sorts by displayed roles and statuses. Local invitations and role-change emails mark a built-in role when a custom role has the same name in the recipient’s language. Check the translated messages and exports.
  Check the staged Catalan and Valencian wording in Dashboard Staff roles, staffing needs, the rota, Hours, approvals and My schedule. Both previews also cover cancellation and discount reasons, the adjustment report and Bookings.
  On the Modules screen, both previews cover module names, filters, on/off controls, restart messages, Disconnect and the Stripe and SumUp connection forms.
  Before release, check regional Cloud templates and delivery with the provider. For Catalan, Valencian and Galician preferences, account emails, security and role notices and certificate reminders request Spanish from Cloud at Spanish-language venues and English elsewhere.
  For Catalan, Valencian, Galician and Basque invoices, the box requests a Spanish email from Cloud and keeps the PDF in the invoice language. Once Cloud accepts each code and has its template, request that language instead. Check delivery with the provider.
  Regional role-change templates need to distinguish a built-in role from a venue role with the same name. The box sends Cloud only the built-in key for that role.
  For Galician recipients, local attendance, monthly hours and box alert emails still use Spanish at Spanish-language venues and English elsewhere. Cloud uses that venue fallback for those messages and daily reports in all three regional languages.
  Full invoice emails in Galician still show the data protection notice in Spanish when included.
  Check the built-in role notice in Access roles and both administrator-role refusals.
  Offer Galician to staff after Catalan and Valencian ship
  together and Galician reaches parity across the staff screens, public pages, guides, mail and exports.
  Add the Basque Built in qualifier with the role names in `packages/shared/src/i18n/person-list-labels.ts`.

- **Basque content-language names (A419 review, 2026-10-08):** give Valencian its own Basque
  display name and check the picker before offering the Basque interface.

### Decisions and deliberate limits

- The owner requested kitchen ticket translations on 28 November (A1654), “but yet they should exist”.
  For the Station and Pass screens, #5755 uses the allergen codes on the existing notice to choose
  the same regional names. The watcher confirmed on 11 December that this covers the kitchen notice
  display in stage 4.

- On 1 December 2026 the watcher [chose Spanish as the starting staff interface language](../superpowers/plans/2026-12-01-c125-4a-regional-staff.md) for new venues in provinces 03, 07, 08, 12, 17, 25, 43 and 46.
- On 22 December 2026 the owner chose “Suggest Spanish (Recommended)” for new venues in
  Galicia (15, 27, 32 and 36), relayed to Lane G at 09:35. Keep a saved language choice.
  The menu still starts in Galician and receipts start in Spanish.
- On 30 November 2026 at 19:28, the owner chose “Suggest Spanish (Recommended)” for new venues in
  03, 12 and 46. The Spain pack offers Valencian and suggests Spanish there. It keeps saved
  Spanish choices and Catalonia’s fixed Catalan receipt default.
- In the same picker the owner chose “Catalan+Valencian first (Recommended)” for staff interfaces.
  Both answers are recorded in `20261130-1922-K-c125-rollout.md` and were relayed to Lane K at 19:28.
- A Valencian receipt uses the venue’s main content language for recorded dish names, regardless
  of the language picked for the receipt’s headings. Valencian invoice emails use the shared
  Catalan opening. The email’s privacy paragraph stays Spanish until the broader wording slice.
- On 30 November 2026 the owner chose “Ship on sourced wording” for receipts. Use customer
  reports to identify wording to fix. The Basque duplicate mark stays BIKOIZKARIA while the tax
  adviser considers [Q68](../compliance/asesor-questions.md#q68-the-duplicate-mark-on-a-basque-invoice-added-2026-11-30).

## The translations need a native or official check

Go live with the current words;
staff report anything that reads wrong (owner, 2026-10-21). A terminology review remains
future work, alongside the parked full-interface translations above. This is no longer a
condition for go-live.

A1884 (2026-12-05) added three receipt words with no source rows in the C125 spec:
`correctsInvoiceInFull`, `restaurantService` and `takeawayGoods` in Catalan, Galician and Basque, and
the first two in Valencian, which inherits them from Catalan. Check them with the others.

## Bundle: Native speaker review

3 entries, size S. Their text is unchanged from the index they came from (backlog review, 2026-11-06).

- **The demo’s Catalan and Galician text needs a speaker’s check** (W109-3, #1321,
  owner decision 4, 2026-10-06). A speaker of each should read it.
  [Detail](setup.md#the-demo-data-carries-catalan-and-galician-text-w109-3-1321-task-3-of-the-same-plan--done-the-text-is-unchecked-by-a-speaker-owner-decision-4-2026-10-06--open)
- **The recovery page's Spanish has not been read by a native speaker.**
- **The translations need a native or official check**, including Catalan, Valencian, Galician
  and Basque starter-course words.
  [Detail](languages.md#the-translations-need-a-native-or-official-check)

## Bundle: Regional languages

- Local attendance and monthly hours emails have staged Catalan and Valencian wording.
  Full invoices in either language use it for the privacy notice through the venue’s mail server.
  For attendance and monthly hours, check the venue fallback for Galician and Basque preferences and that the Dashboard Hours tab
  matches «Hores» in both monthly reminders.

- Check Basque guest bill dates and money on venue tablets. Playwright Chromium 160.0.8195.19 returned no `eu-ES` support from `Intl.DateTimeFormat.supportedLocalesOf` or `Intl.NumberFormat.supportedLocalesOf` and showed €43.50 (A2109).

- **Catalan, Valencian, Galician and Basque — the receipt's words checked, and the whole app in all
  four (C125) — off hold (owner, 2026-11-08); Valencian is a variant of Catalan.**
  [Detail](languages.md#catalan-valencian-galician-and-basque--the-receipts-words-checked-and-the-whole-app-in-all-four-c125-owner-2026-10-02-off-hold-2026-11-08)
- The printed Basque date is the formatter's own pattern, «2026(e)ko urt. 15(a)», and on 58 mm
  paper it drops to its own line wherever it prints in words.

(bundle of 2, size L, needs the owner). C125, the staff screens in every official language, is off hold (owner, 2026-11-08). Stage 4 fills the staff catalogues. Dashboard Calendar, seasons, special days, holidays, opening hours, the menu timetable, Periods, departments, zones, tables and the floor plan editor have staged Catalan and Valencian wording. The [Catalan and Valencian rollout plan](../superpowers/plans/2026-12-01-c125-4a-regional-staff.md) stages copy and guide checks before the language choices appear. The Dashboard Venue settings tabs, Translations page and Appearance editor have staged Catalan and Valencian wording. In Catalan and Valencian venues, the Appearance preview names the sample product in the venue’s main content language. The Dashboard Products list and editor and the shared image library have staged Catalan and Valencian wording. The Dashboard Menus list, the Structure tab and the shared dashboard colour names have staged Catalan and Valencian wording. The shared waiting, retry and connection-failure labels have staged Catalan and Valencian wording. The Dashboard Menu editor has staged wording for Device home page shortcuts, Preview changes and warnings, and the Customer menu settings, print and style controls. The Dashboard also has staged wording for menu publication scheduling and live corrections. The Dashboard Set menus list and editor have staged wording for names and prices, dishes, inclusions and refusals. The Dashboard Products dialogs for units, extras, options and course order have staged Catalan and Valencian wording. The standalone Dashboard Units, Extras, Options and Courses pages have staged wording, including usage, deletion and course timing. Dashboard Orders, bill details, delivery windows and invoice customer search have staged Catalan and Valencian wording. Dashboard Overview has staged Catalan and Valencian wording, including the department table and closed-bill and deferred-payment labels shared with Sales & takings. The backup audit and handover copied-bills list share Orders labels. Dashboard Sales & takings has staged wording for the daily and custom-period views, category reports, drawer history, and the handover warning it shares with the VAT return. Dashboard VAT return and Check card payments have staged Catalan and Valencian wording for their controls, payment and refund outcomes, and the SumUp comparison. The Dashboard payment incident alerts have staged Catalan and Valencian wording. Their payment-check directions use the same page, section and action names as the Dashboard. Dashboard Invoices has staged Catalan and Valencian wording for the list, filters and month-file messages. The accountant workbook with its deferred-payments sheet, the tax-office month file, the corrections and wrong-VAT-rates workbooks, and the printed category sales page and drawer close ticket have staged Catalan and Valencian wording; in both languages the tax-office file writes amounts and VAT rates with a decimal comma, as the Spanish one does. The working-time record download (PDF and spreadsheet), the personal-data download's README and its working-time PDF and workbook, and the invoice customer's README have staged Catalan and Valencian wording; the Dashboard's hours export asks for them from a Catalan or Valencian screen. The server refuses `ca-ES` and `ca-ES-valencia` for the working-time download until they join `SUPPORTED_LOCALES`; the release PR deletes the refusal cases for them in `apps/server/src/attendance-export-request.test.ts` and `apps/server/src/personal-data-time-record.test.ts`, the test copy of `resolveActiveLocale` in `apps/server/src/testing/regional-locales.ts` that lets tests use the regional languages, and the check in `apps/server/src/attendance-export-request.ts` that refuses a regional language not yet in `SUPPORTED_LOCALES`. The copied bills workbook has staged Catalan and Valencian wording, and a downloaded problem report records a Catalan screen as `ca` and a Valencian one as `ca-ES-valencia`. The daily close download and local daily report email have staged Catalan, Valencian and Galician wording. The old box’s workbook follows a Catalan or Valencian request. Dashboard Returned invoices has staged wording for the table and tracking note. The Handover intervals table shares its source heading and both sections share their time-zone line with Copied bills. Dashboard Card readers, including the SumUp and Stripe Add dialogs and Other card machines, has staged Catalan and Valencian wording. Dashboard Diagnostics and Report a problem have staged Catalan and Valencian wording. Valencian says «hui» for today everywhere, shared dates included. The till has staged Catalan and Valencian wording for sign-in, pairing, the app shell, recovery, staff notices, Tables, parked orders, order entry, Counter, Station and Pass, the ways to pay, Cash, card and Paid screens, the Find a bill list, collection window, receipt actions and refund acknowledgments, and the payment deferral, refund, invoice correction and full-invoice delivery flows in the [till rollout](../superpowers/plans/2026-12-08-h-c125-4b-till-languages.md). The till has staged the My hours, attendance questions, clocking, approvals, cash movement, drawer close and change-fund wording. The till also has staged wording for printing the guest bill, taking the rest of a part payment, simplified invoice limits and discount steps. Counter Send outcomes, list refresh notices, the handover refusal and changes that would leave a bill overpaid are staged in both languages. Table-change notices, the copied-bill question, the unpaid bill label, zone refusals and the related bill and dish refusals are staged in both languages. The Cancel sheet, late-send questions and the bill state refusals for reopening have staged wording in both locales. My schedule and Department transfers have staged Catalan and Valencian wording, including shift cover, absences and the transfer refusal for a missing receiving desk. The till’s Hardware window, scan messages, handheld Pay sheet and Hardware help have staged Catalan and Valencian wording. Include the Till’s refund result in the Till catalogue audit of missing wording as the refund work in #5833 lands. Check shared UI wording, sign-in, a sale and same-name access roles in both locales as listed in the till rollout. The till’s Station and Pass use the same staged allergen names as the Dashboard and kitchen tickets for Catalan and Valencian, including warnings when a dish contains a recorded allergen. The Dashboard’s Courses help names the till’s «Envia ara» action for dishes marked «En espera». Dashboard backup, start, disk and restore incident wording is staged in both regional languages. Dashboard clock alerts have staged wording for clock corrections, disagreements, service failures and payments waiting for a confirmed time. The Dashboard previews also include the producer installation failure, the comparison with the AEAT clock, the restored record protection and the check of the previous invoice record. Dashboard Box status has staged wording for the summary, row actions, clock check and restart. Wi-Fi, checked shutdown and automatic upgrade controls have staged wording, including their action refusals. The shared sign-in confirmation, its Set password action and the full-disk refusal used by Retry now and automatic upgrade settings have staged wording in both regional languages. Dashboard card-reader alerts for low battery, failed checks and lost connection have staged Catalan and Valencian wording. Box status and Alerts share the staged alert messages, including filing, refunds, invoice delivery, printer status and background tasks. Fiscal filing, certificate replacement and connection checks have staged Catalan and Valencian wording. The offline custody tool has both translations, including the printed sheets. Its language buttons still offer English and Spanish. Check the custody and print agent language choices at release. The Box status guide is staged in Catalan and Valencian for local preview, including the direct Network link and the section on reading the log in Diagnostics. Recheck the spare and shutdown steps after A1552. Local box alert emails have staged Catalan and Valencian wording. Local account, security, role and certificate reminder emails are staged in Catalan, Valencian and Galician. Check the manager and venue choices when enabling both languages. The public standing-down, spare status and removed-spare pages have staged Catalan and Valencian wording. The page that confirms the box’s time during restore uses the till’s shared Check the time window. Before release, check both regional language choices, the key prompt and the clock refusals, and check that switching language preserves the address the browser returns to. The standing-down page takes its language from the browser. Before release, check both regional browser preferences there and follow the spare’s link into the emergency-switch page in each language. The Dashboard previews explain which records differ or are missing after handover and what happens to the old box’s data. The Dashboard catalogue has staged Catalan and Valencian for every handover code. Servers opens Setup’s handover screen. Its waiting messages and help link text are staged in both languages. The Servers, Backups, Restore, Printers and Kitchen service guides, including Setup’s direct link target `#emergency` in Servers, are staged in Catalan and Valencian. Check the instructions again when A1552 changes Servers. Before release, check both translations of Servers and Restore against the final labels for the handover and clock steps (`hand-over`), old box and workbook (`after-hand-over`, `handed-over`), intervals and copied bills (`reconciliation`), Cloud (`setup-cloud-sign-in`, `remote-access`, `error-reports`, `cloud-owner-recovery`, `cloud-emergency`), repair (`start-again-page.ts`, `recovery-page.ts`), connection (`i18n/connection-bootstrap-page.ts`), `cloud.replacement_reissue` and filing history, reusing the Restore wording in those catalogues. Recheck the old box’s browser language sentence then. The Dashboard Alerts page and bell have staged Catalan and Valencian wording for their controls, area and severity labels, sources and the generic alert message. Dashboard alerts for station printers, station and Pass screens, closed-station routing and paid dishes held for an unanswered allergy question are staged in both regional languages. Dashboard Prep stations and Routes have staged wording for the list, station editor, closure and removal, and route changes. The box’s startup waiting pages have staged Catalan and Valencian wording for peer and backup waits, shutdown and replacement, and the carry-on and download forms. «Continua com a servidor principal» matches the Servers warning in both previews. Before release, check that Users sorts access roles and statuses by their regional labels. Before release, check the signed emergency-switch language against the final statements in each preview. If the words change, review the declaration’s wording version. The [C125 spec](../superpowers/specs/2026-11-30-c125-regional-languages.md) records the owner’s release order and the receipt wording evidence. Print agent setup follows the staff language list. Check the form and refusals in Catalan, Valencian and Galician as each becomes available.
