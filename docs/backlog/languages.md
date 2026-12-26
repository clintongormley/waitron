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

- **Basque staff screens (A2236).** Preview sign-in, Tables, shared dates, numbers, loading messages, till recovery, order entry, Counter, kitchen boards, payments, refunds, invoices, hours, transfers and drawer close locally. In the Dashboard preview, check sign-in, Account, Users, Access roles, Overview, Orders, adjustments, Sales, Hours, the rota, device pairing and profiles, printers, the print queue, card readers, payment checks, Products, options, images, menus, set menus, prices and publishing. Preview Servers, Backups, Cloud services, Email, Box status, Alerts, Diagnostics, Invoices, Tax office and Purchases. Ask a Basque reader to check «eskualdatzea» for handing over the venue and «fakturazio-erregistroak» for the records returned by the former main box. Compare «AEATri bidaltzea» with the filing page title. Check «helmuga» for a backup destination, «tiradera» for a cash drawer and «Egun 1 falta da» when the certificate expires in one day. Check «Paseko pantaila (ikusteko soilik)», «Bateratu», «Atxikita», «Ostalaria», «Hornitzailea», «Trabatuta», «taula», «3 urratsetatik 1.a», «terminala» and the distinction between held payments and refunds awaiting confirmation with a Basque reader. Ask a Basque reader to check «plater-taldea» for a course, «gainordaina» for a surcharge, diet changes, price sources and the dates when takeaway VAT changes. Also check «txertatutako» for an included menu, «Serifaduna» and «Gailuarena» for fonts and «argitaratu» for going live. Ask a Basque reader to check «Abonatutakoak bakarrik» for credited orders, «lanpostua» for a rota slot and «lan-erregistroak» for working-time records. Check «Utzitakoen kartako balioa» against the full cancellation figure, «Bilketa» for collection, «Baimena» for leave, «Zerbitzuan» for Live, «Erakustaldia» for Demo, «Berretsi» against «Baieztatu», «Google-rekin» and the short weekday format with a Basque reader. Ask a Basque reader whether to use the printed «Faktura zuzentzailea» for «Fakturaren zuzenketa» on screen. Check refund reasons, tax identifiers, advance payments, booking deposits and cash floats with a Basque reader. Check the course, held order, station and Pass terms with a Basque reader. Ask a Basque reader to check the till and card terminal (datafonoa), the manager instructions and whether “fakturen zenbaketa berria” conveys new invoice numbering in the clock notice. A guest requesting Basque sees the venue’s menu language when supported, otherwise English, including the allergy warning. Check the allergy and diet names with a Basque reader and finish the [remaining screen families](../superpowers/plans/2026-12-23-d-a2236-basque-screens.md) before offering Basque to staff.

- **Printer checks before release (A2243).** In Catalan, Valencian and Galician, compare the
  printed ruler and QR questions with the Dashboard. Check that the drawer close and category
  sales totals fit both 58 mm and 80 mm rolls.
  Check that Galician receipts, invoices and staff reports print `1 310,00 €` with a space
  between digit groups, as on screen ([A2259](../superpowers/plans/2026-12-22-g-a2259-money.md)).

- **Galician for Setup and Dashboard release checks (A2064).** Check first setup,
  Dashboard sign-in, a saved setting and language changes in the
  [release build](../superpowers/plans/2026-12-15-e-a2064-galician-dashboard.md).
  The [Galician guide previews](../superpowers/plans/2026-12-21-k-a2218-galician-guides.md)
  cover all pages. Check the till link to [Table service](../../apps/server/src/guide/gl/table-service.md)
  at `#pay-window` after reload in the release build. Check Setup’s
  link to `email#test-results`. Match the Modules guide to the
  recovery buttons.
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
  Check certificate menu names on real devices, including Windows in Galician and Edge on Linux. Recheck the language choice in the table service guide.
  Check regional language names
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

- **Help (A2132).** Check Catalan and Valencian guide labels against the screens with speakers.
  Include the department Receipts tab, the floor plan editor, invoice and certificate controls,
  reader and booking settings, product allergens, time zone and the till’s account and order actions.
  In Content and images, recheck «Pas del menú» in Translations against «Ordre dels plats» in navigation and «ordre de plat» on Courses.
  The English and Spanish Modifiers guides use a different unit label from the Dashboard. Match the weight or volume setting in the Dashboard.
- **C125 release checks for staff languages.** Once `SUPPORTED_LOCALE_CODES` includes the language, check that
  `/management-api/staff/page` sorts by displayed roles and statuses. Local invitations and role-change emails mark a built-in role when a custom role has the same name in the recipient’s language. Check the translated messages and exports.
  Check Catalan and Valencian wording in Dashboard Staff roles, staffing needs, the rota, Hours, approvals and My schedule. Both languages also cover cancellation and discount reasons, the adjustment report and Bookings.
  On the Modules screen, both languages cover module names, filters, on/off controls, restart messages, Disconnect and the Stripe and SumUp connection forms.
  Check regional Cloud templates and delivery with the provider. For Catalan, Valencian and Galician preferences, account emails, security and role notices and certificate reminders request Spanish from Cloud at Spanish-language venues and English elsewhere.
  For Catalan, Valencian, Galician and Basque invoices, the box requests a Spanish email from Cloud and keeps the PDF in the invoice language. Once Cloud accepts each code and has its template, request that language instead. Check delivery with the provider.
  Regional role-change templates need to distinguish a built-in role from a venue role with the same name. The box sends Cloud only the built-in key for that role.
  For Galician recipients, local attendance, monthly hours and box alert emails still use Spanish at Spanish-language venues and English elsewhere. Cloud uses that venue fallback for those messages and daily reports in all three regional languages.
  Full invoice emails in Galician still show the data protection notice in Spanish when included.
  Check the built-in role notice in Access roles and both administrator-role refusals.
  Ask a Basque reader to check “Integratua” beside a same-name custom role and the distinction between “Gainbegiralea” and “Arduraduna” in the role picker.

- **Basque Dashboard modules preview (A2236).** Check bookings, floor plans, Calendar, holidays, seasons, opening hours, service periods, departments, kitchen stations and routes locally. Ask a Basque reader to check how to seat a named guest, the wording for one diner, “{name} taldean” for a joined table and the last orders time. Compare “sasoia” with the rota’s “denboraldia” and “Berandu” and “Oso berandu” with “Atzeratuta” on the till. Ask a Basque reader to check “Denbora” above “5 minutu” on a department’s Mahaiak tab. Check year forms in mixed date lists and “(a)” before “egunean” or “data”.
- **Basque setup preview (A2236).** Check Setup, restore, reset and the emergency switch locally. Ask a Basque reader to check “Lekua hartu duen Waitron zerbitzaria” for the replacement and “ordezko” for the spare, “Egin bat” for joining and the weekday in opening hours errors. Settle the emergency declaration language before release. The Basque preview sends English for the declaration.
- **Basque venue settings preview (A2236).** Check Venue settings, Languages, Translations, the receipt editor and Appearance locally. The regional legal explanations still appear in English. Ask a Basque reader to check “Izkinak” for corners, “Plater-taldea” for a course, “Serifaduna” and “Gailuarena” for typefaces, “legezko izena”, “zerga-helbidea”, “negozio-eguna”, “noiztik” and the page count. Compare “Salmentak” with the till’s “Zerbitzua” in the time zone message and “Posta elektronikoa” with “Helbide elektronikoa” on address fields.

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
  For A2242, only a native speaker’s reading of the staff screens in each of Catalan, Valencian and Galician remains.
  [Detail](languages.md#the-translations-need-a-native-or-official-check)

## Bundle: Regional languages

- Local attendance and monthly hours emails have staged Catalan and Valencian wording.
  Full invoices in either language use it for the privacy notice through the venue’s mail server.
  For attendance and monthly hours, check the venue fallback for Galician and Basque preferences and that the Dashboard Hours tab
  matches «Hores» in both monthly reminders.

- Check Basque guest bill dates and money on venue tablets (A2109). In Playwright Chromium 160.0.8195.19, `supportedLocalesOf("eu-ES")` returned an empty list for `Intl.DateTimeFormat`, `Intl.NumberFormat`, `Intl.ListFormat` and `Intl.RelativeTimeFormat`. In the guest bill test, choosing Basque now shows `Atzo`, `43,50 €` and `% 10` even without native Basque data. At b3429e21ff the same test showed `Yesterday`, `€43.50` and `10%`.

- **Catalan, Valencian, Galician and Basque — the receipt's words checked, and the whole app in all
  four (C125) — off hold (owner, 2026-11-08); Valencian is a variant of Catalan.**
  [Detail](languages.md#catalan-valencian-galician-and-basque--the-receipts-words-checked-and-the-whole-app-in-all-four-c125-owner-2026-10-02-off-hold-2026-11-08)
- The printed Basque date is the formatter's own pattern, «2026(e)ko urt. 15(a)», and on 58 mm
  paper it drops to its own line wherever it prints in words.

Staff can also choose Galician in Setup, Dashboard and the till.
Staff can choose Catalan and Valencian in [the first release](../superpowers/plans/2026-12-22-g-a2273-release.md).
The Hours download accepts both choices. Keep the server’s supported-language check for
languages still in preview. The offline custody tool still offers English and Spanish.
Recheck the spare and shutdown steps after A1552. Check the signed emergency-switch wording
against the final statements and review the wording version if the statement changes.
Check the old box’s browser language sentence, the restore key prompt and the clock refusals.
Check the print agent form and refusals too.
