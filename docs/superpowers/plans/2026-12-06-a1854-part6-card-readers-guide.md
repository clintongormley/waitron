# A1854 Part 6 — Card readers: a guide page, and two help bubbles (plan)

Status: DRAFT, for the watcher's approval. A fresh read's six points are folded in (the pairing
paragraph follows what the dialog does after a refused code and after the time runs out; the
"taking too long" cause and remedy are cut; the Solo's menu path and standalone use are sourced to
the 2026-09-11 device test, and the "new code" wording is cut; the browser-tab sentence is cut and the
battery dot is placed beside the percentage; `scripts/help-tooltip-mode.test.ts` joins the checks;
the Catalan note is corrected). Spec:
[2026-12-04-a1854-card-readers-design.md](../specs/2026-12-04-a1854-card-readers-design.md), "Part 6
— help (F29)". Parts 1–5b and the phone rows have landed (#5270, #5273, #5285, #5307, #5311, #5318,
#5327, #5339, #5350, #5358, #5368). Not fiscal; no migration; no permission or server-route change.
Receipts below are `file:line` on `main` at `9a1c8b76f7` (#5358); the function names given beside
`payments-screen.ts` lines are the stable pointer.

**What a manager can do when this lands:** open **Card readers** in the guide as its own page and
find, under its own heading, how to connect SumUp or Stripe, add a reader from the provider's list,
pair a new SumUp Solo with its code, read and act on Offline, Unknown and switched-off readers, remove
a reader and bring it back, and list the card machines that don't connect to Waitron. With help
switched on in the dashboard, the **Add a card reader** dialog and the SumUp pairing dialog each show
a "?" bubble that says the main points in two or three sentences and links to the right section of
that page. The old Card readers section on the Printers page becomes a one-line link to the new page,
so old links still land somewhere useful.

**Review path.** Light: no risk trigger (no money path, sign-in, migration, permission, grant or
server contract changes). The only cross-package touch is a new link list in `payments-sumup`, the
same shape `fiscal-verifactu` and `venue-service` already have (Q2). One PR.

## What is there today

**The guide's Card readers text** is one section of the Printers page:
`apps/server/src/guide/en/printers.md:154-178` (`## Card readers {#card-readers}`) and its Spanish
twin `es/printers.md:168-194`. It covers adding, the profile step, Edit and Used by, Details, the
Devices card-reader choice, battery, QR label and NFC sticker, Remove, bringing a reader back, and
Other card machines, as loose paragraphs with no sub-headings, so nothing can link to one task.
Other guide sentences about card readers:

- `table-service.md:379` (es `:405`) links `[Card readers](printers.md#card-readers)` "to remove a
  reader or add it again".
- `modules.md:9` ("check reader status on **Card readers**"), `:30` and `:35` ("remove them on /
  readers on **Card readers**"), es `:9`, `:32`, `:37`: plain bold names, no link. `modules.md`
  "Enable tips or a test account" `{#payment-settings}` (`:16`), as #5358 left it, sends tips to
  **Venue settings → Venue** and the test-accounts switch to **Settings** at the top of **Card
  readers**; this plan only links to it.
- `box-status.md:75-78` (the Card readers row), `staff.md:213-216` (profile ticks),
  `table-service.md:122-140`, `:363-381`, `:1294-1299`, `:1503-1509` (paying, slips, equipment):
  about the till or other pages, correct, unchanged.
- The guide has English and Spanish only (`GUIDE_LANGUAGES`, `apps/server/src/guide-catalogue.ts:5`).

One sentence there overstates: `printers.md:169` "Before paying, open **Devices** … to set its card
reader". A device with no reader of its own takes its profile's default
(`apps/server/src/payments-readers-routes.ts:76-83`), so setting one is a per-device choice, not a
step before paying. The new page words it that way.

**How a guide page is registered.** A page is a name in `GUIDE_PAGES`
(`apps/server/src/guide-catalogue.ts:6-31`), a short name per language in `GUIDE_FRAME_WORDS`
(`apps/server/src/i18n/guide-pages.ts:22-91`, typed `Record<GuidePage, string>`, so a missing name
is a type error), and the files `guide/en/<page>.md` and `guide/es/<page>.md`. The route reads only
listed names (`apps/server/src/guide-pages.ts:400-408`). No nav lists pages; the 404 page lists
`GUIDE_PAGES` in order (`guide-pages.ts:377-387`).

**What pins anchors and links.**

- `apps/server/src/guide-content.test.ts`: per-page section-id lists (Printers at `:167-179` pins
  `card-readers` last), every page renders in English (`:203`), every guide link names a page and a
  section it has (`:207-224`), Spanish twins have the same ids in order (`:226-235`), no stray files
  (`:237-247`).
- `apps/server/src/i18n/guide-pages.test.ts:44-50`: every page has a name in both languages.
- `apps/server/src/guide-box-word.test.ts`: reads every guide file for "server"/"equipo".
- `scripts/guide-links.test.ts:20-41`: every key in four keyed lists (dashboard, till,
  fiscal-verifactu, venue-service) names a page and section served in both languages; `:45-55`
  refuses a literal `/help/` path outside `packages/ui/src/guide-page-href.ts` and the server.
- The renderer refuses a bare `_` outside a word: measured here by bundling
  `apps/server/src/guide-markdown.ts` with esbuild and rendering one line each way, "ID starts with
  tmr_." failed "an _ that is neither inside a word nor emphasis", and "ID starts with `` `tmr_` ``."
  rendered `<code>tmr_</code>`. Numbered lists, tables and `###` are refused too
  (`docs/developers/conventions-ui.md:337-341`).

**How Printers' help bubbles work.** `apps/dashboard/src/help-guide.ts:4-43` maps a key to
`{page, section}`; `guideHref(key)` builds `/help/<en|es>/<page>#<section>` through
`guidePageHref` (`packages/ui/src/guide-page-href.ts:1-5`). The Add a printer dialog slots a
`wt-help-tooltip` with `slot="help"`, `mode="help-mode"`, `aria-label` = `fill("help.badge_label",
{part})`, `guide-href`, `guide-label` = `t("help.guide_link")`
(`apps/dashboard/src/screens/printers-screen.ts:5390-5397`). Its test asserts those five things
(`printers-screen.test.ts:1272-1286`). `wt-dialog` has the same `help` slot as `wt-modal`
(`packages/ui/src/components/wt-dialog.ts:755`). Packages keep their own list and words:
`packages/fiscal-verifactu/src/dashboard/help-guide.ts:1-10` with its own `help_label` /
`help_guide` strings (`fiscal-verifactu/src/dashboard/strings.ts:70-72`), and
`packages/venue-service/src/dashboard/help-guide.ts`.

**What the Card readers screens do now** (each fact the new page states is cited again beside its
section below):

- Title row: **Card readers** and **Add a card reader** (`payments-screen.ts:2539-2547`
  `render`, `:2235-2246` `#renderAddReader`); with no provider connected, **Connect a card
  provider** in its place (`:2238`), and with no provider and no readers the "Connect your card
  provider first" box in the table's place (`:2225-2233` `#needsCardProvider`, `:2610`;
  `apps/dashboard/src/screens/card-provider-needed.ts:7-27`). A Prepare box also shows the
  **Settings** box with the test-accounts switch under the simulated banner (`:2594`, `:2600`).
- Add: one provider goes straight to the list, several ask first (`:2203-2208` `#startAddReader`,
  `:2248-2284`). The **Add a card reader** dialog (`:2348-2457` `#renderDiscovery`) lists the
  account's readers; Pair a new reader opens the provider's own pairing dialog
  (`:983-1000` `#pairNew`, `:2293-2313` `#renderPairReader`).
- The SumUp pairing dialog is `packages/payments-sumup/src/dashboard/sumup-add-reader.ts`
  (`wt-dialog` at `:338-349`), drawn inside the package's shadow root, so only the package can slot
  a bubble into it.
- Details is `apps/dashboard/src/widgets/reader-details-dialog.ts`; Remove is the shared delete
  dialog with `apps/dashboard/src/widgets/reader-delete-copy.ts`; Other card machines is
  `apps/dashboard/src/screens/other-card-machines-panel.ts`.
- `payments-screen.ts` is 2,724 lines of its 2,750 cap (`scripts/product-file-size-limits.json:12`).
- No guarded Catalan or Valencian section covers `payments.` keys in
  `scripts/staff-catalogues.test.ts` (Printers' section regex at `:360-363` is the nearest). Two
  `payments.` keys do have Catalan, for the Devices screen: `payments.reader_unavailable` and
  `payments.reader_unpaired` (`apps/dashboard/src/i18n/strings/devices.ts:274-276`). The new keys
  need none, so this PR adds none, as Part 5 did.

## Task 1 — the Card readers guide page (server)

**Test first.** In `apps/server/src/guide-content.test.ts`, beside the Printers case, add
"the card readers guide in %s registers its sections" over `GUIDE_LANGUAGES`: it expects
`GUIDE_PAGES` to contain `"card-readers"` and the rendered ids to equal `["connect-provider",
"add-reader", "pair-sumup", "offline-unknown", "remove", "other-card-machines"]`; and in the Printers
case, that the page's rendered links include `{ page: "card-readers" }` (so the pointer cannot be
dropped silently). It fails first on `toContain("card-readers")`.

**Then:**

- `guide-catalogue.ts`: add `"card-readers"` after `"printers"`.
- `i18n/guide-pages.ts`: `"card-readers": "Card readers"` / `"Lectores de tarjetas"` (the nav's
  own words, `nav.payments`, `apps/dashboard/src/i18n/strings.ts:1701` and its Spanish twin).
- New `apps/server/src/guide/en/card-readers.md` and `es/card-readers.md` with the text below.
- `printers.md` (en, es): the `{#card-readers}` section keeps its heading and becomes one line,
  "Card readers have their own page in this guide: [Card readers](card-readers.md)." / "Los
  lectores de tarjetas tienen su propia página en esta guía:
  [Lectores de tarjetas](card-readers.md)." The Printers test's id list is unchanged.
- `table-service.md:379` (es `:405`): the link becomes `[Card readers](card-readers.md#remove)` /
  `[Lectores de tarjetas](card-readers.md#remove)`.
- `modules.md` (en `:9`, `:30`, `:35`; es `:9`, `:32`, `:37`): "check reader status on
  [Card readers](card-readers.md#offline-unknown)", and the two "remove them / readers on Card
  readers" mentions link `card-readers.md#remove`.
- Run `apps/server`'s guide tests (`guide-content`, `i18n/guide-pages`, `guide-box-word`,
  `guide-pages`), then open `/help/en/card-readers` and `/help/es/card-readers` on a `wa-wt` stack in
  light and dark and at 390 px wide, and look (CLAUDE.md §4: a string-rendered page is checked by
  eye).

The draft pages below were rendered with the real `renderGuide` (bundled with esbuild, as above):
both gave the six ids above in the same order, and every link resolved to a page and section that
exist (`modules#set-up`, `modules#payment-settings`, `table-service#pay-window`,
`table-service#outside-card`, and the page's own `add-reader`, `pair-sumup`, `remove`).

### English page (`apps/server/src/guide/en/card-readers.md`)

```markdown
# Card readers

Open **Card readers** in **Hardware** to see every reader and whether it is working. An amber dot
beside a reader's battery percentage means 20% or less, so charge that reader. If a reader's
battery percentage is missing, check its charge on the reader itself.

Click a reader's row to edit it: rename it or turn on **Prints its own slip**. **Used by** lists
the devices where it was chosen on the device and the device profiles that list it; choose
**Change in Device profiles** to change which profiles use it.

To let staff pick a reader up by scanning it, choose **QR label…** in its menu and stick the label
on it. In Chrome on an Android phone, **NFC sticker…** writes a sticker they tap instead.

```

Receipts: the amber dot sits before the percentage, at 20% or less,
`apps/dashboard/src/widgets/reader-list-columns.ts:25`, `:240-246`; no percentage when SumUp gives none or its last activity is over 10 minutes old,
`packages/payments-sumup/src/sumup-client.ts:428-438`; row click edits and the row is a link,
`payments-screen.ts:2686-2694`; Edit's switch, `apps/dashboard/src/widgets/reader-own-slip.ts:7-17`
(label `payments.prints_own_slip`, `strings.ts:3869`); Used by and its link,
`apps/dashboard/src/widgets/reader-used-by.ts:44-70` (the link only for a session that may change
profiles; the sentence holds for whoever sees it); QR label and NFC sticker,
`apps/dashboard/src/widgets/equipment-label-menu.ts:18-34`, the NFC item only where `NDEFReader`
exists, `widgets/equipment-nfc-sticker.ts:22-24`. The second and third paragraphs move from
`printers.md:163-165` and `:171-172`, less the browser-tab sentence, which does not change what
staff do.

```markdown
## Connect your card provider {#connect-provider}

Card readers take payments through your card provider's account, SumUp or Stripe, so connect it
before you add readers. Until one is connected, **Card readers** offers **Connect a card
provider** in place of **Add a card reader**. Choose it, select your provider's row, enter its
credentials and choose **Save**. For SumUp, enter your **API key**; if the key covers more than one
merchant, choose one under **Merchant**. Saving takes you back to **Card readers**. More in
[Set up a card provider](modules.md#set-up).

On a Prepare box, to take payments through your provider's test account instead of the card
simulator, see [Enable tips or a test account](modules.md#payment-settings).

```

Receipts: SumUp or Stripe, `payments.connect_provider_body` (`strings.ts:3805-3806`); the button in
place of Add, `payments-screen.ts:2235-2239` and the box `card-provider-needed.ts:16-27`; it opens
the providers list, `modules-screen.ts:41`; row click or Configure opens the provider's form,
`modules-screen.ts:400`, `:494`; its button is **Save**, `modules-screen.ts:561`; SumUp's fields,
`packages/payments-sumup/src/dashboard/strings.ts:11`, `:18-22`; back to Card readers after saving,
`modules-screen.ts:252`, `:258-266`; the test-accounts hint, `payments.test_providers_hint`
(`strings.ts:3726-3727`), and `modules.md:16-25` as #5358 left it.

```markdown
## Add a reader {#add-reader}

Choose **Add a card reader** beside the title. If more than one provider is connected, choose one
first. The list shows the readers on your provider's account:

- A reader **not in Waitron yet**: change its name if you like and choose **Add**.
- A reader marked **Removed or switched off**: choose **Add** to bring it back.

If your reader isn't listed, choose **Pair a new reader** and follow
[Pair a new SumUp Solo](card-readers.md#pair-sumup). With Stripe, **Pair a new reader** asks for
the reader's **Reader ID** from Stripe, which starts with `tmr_`.

After you add a new reader or bring back a removed one, Waitron asks which device profiles take
card payments on it. A new reader starts with every profile ticked that can take its payments; one
brought back starts with none. Tick the ones you want and choose **Done**, or **Add another
reader** to save and go back to the list; untick them all to leave it on none. You can tick
profiles with **Takes cards on a connected card reader** switched on.

To choose a reader for one device, open **Devices** in **Hardware**, click the device's row and
set its **Card reader**.

```

Receipts: provider choice, `payments-screen.ts:2203-2208`; the list and its rows,
`:2348-2438` (`payments.reader_not_in_waitron`, `payments.reader_retained` "Removed or switched
off…", `strings.ts:3810-3811`, `:3856`); what the server lists and brings back,
`apps/server/src/payments-reader-adoption-routes.ts:48-90`, `:130-140`; Stripe's dialog,
`packages/payments-stripe/src/dashboard/strings.ts` (`add_reader_heading`, `reader_id`,
`reader_id_hint` "Starts with tmr_") through `packages/payments-stripe/src/dashboard/panel.ts:19-25`;
the profile step after created or restored only, `payments-screen.ts:1068-1073`, after pairing
`:2300-2310` and `:1023-1027`; new ticks every eligible profile, brought back ticks none,
`apps/dashboard/src/widgets/equipment-profile-picker.ts:93-98` with `selectEligible` from
`payments-screen.ts:1068-1073`; Done, Add another reader and an empty Done,
`equipment-profile-picker.ts:131-153`, `:211-241`, `payments-screen.ts:1029-1037`; eligibility is the
profile's integrated-card switch, `apps/server/src/payments-reader-profiles.ts:21-24` (label
`device_profiles.till.connected_card`, `strings.ts:3677`); the device's **Card reader** field,
`apps/dashboard/src/screens/devices-screen.ts:130-133` (`devices.default_reader`,
`strings.ts:2314`), and a device without one takes its profile's default,
`payments-readers-routes.ts:76-83`.

```markdown
## Pair a new SumUp Solo {#pair-sumup}

A Solo that isn't on your SumUp account yet is paired with a code the reader shows. Pairing
switches off its standalone use: afterwards it only takes payments sent from Waitron.

In **Add a card reader**, choose **Pair a new reader**. On the Solo, log out, then open
**Connections**, then **Cloud API**, then **Connect**, and it shows a code. In **Pair a new SumUp
reader**, type a **Name** and the code in **Pairing code**, then choose **Pair**. Waitron waits up
to five minutes for the Solo to confirm, then asks which device profiles take card payments on it,
as in [Add a reader](card-readers.md#add-reader).

If the code is refused, the dialog says “Pairing did not work.”: check the code and choose **Pair**
again. If the time runs out, or the check after **Pair** fails, the dialog shows only **Try
again**: choose it to go back to the fields, with the name kept and the code cleared. **Back**,
beside **Pair**, returns to the list of readers on your account.

```

Receipts: Pair a new reader, `payments-screen.ts:2447-2454`, `:983-1000`; the dialog's title,
fields and button, `sumup-add-reader.ts:338-339`, `:371`, `:385`, `:437`, strings
`payments-sumup/src/dashboard/strings.ts:26-28`, `:33`; the Solo's steps are also the dialog's own
words, `strings.ts:31-32` (`payments.sumup.pairing_steps`); five minutes is Waitron's own wait,
`sumup-add-reader.ts:16` (`PAIRING_LIFETIME_MS`), with the countdown at `:404`. A refused code
(`payment.pairing_refused`, `packages/payments-sumup/src/card-provider.ts:198-204`) puts the dialog
back on its fields with "Pairing did not work." beside **Pair** and **Back**, the code still typed,
`sumup-add-reader.ts:203-210`, `:431-442`. Time running out, or a status check failing other than by
timing out, ends the attempt, `:233-253`, and the footer then holds only **Try again**, no Back,
`:419-427`; Try again keeps the name and clears the code, `:314-322`. Back returns to the list,
`sumup-add-reader.ts:432` and `payments-screen.ts:2306-2310`.

Claims about the SumUp Solo itself, and their source (the device test of 2026-09-11,
`docs/research/2026-09-10-sumup-solo-experiments.md`, which the watcher's note "WATCHER 2026-12-06
06:41 — A1854 4a" in `~/waitron-campaign/questions.md` named for this wording, and which the A1854
4a PR #5327's wording table cites for the pairing steps):

| Guide sentence | Source's words |
| --- | --- |
| "On the Solo, log out, then open **Connections**, then **Cloud API**, then **Connect**, and it shows a code." | §0.4: "On the reader: **log out** of the merchant account, then open **Connections → API → Connect**. The reader shows an 8–9 character pairing code"; and "The device's own menu reads **Connections → Cloud API**, not `Connections → API` as SumUp's Cloud API page words it (firmware 3.3.42.2, 2026-09-11)." |
| "Pairing switches off its standalone use: afterwards it only takes payments sent from Waitron." | §1a result: "pairing and standalone use are MUTUALLY EXCLUSIVE on firmware 3.3.42.2"; "The paired home screen shows only the SumUp logo. No amount entry, no charge screen — so the device cannot take a payment of its own while paired". Payments sent through the Cloud API worked on the paired reader in §0.6, the control run. |

The device test does not say whether the Solo shows a new code after one runs out, so the page
says only that Try again clears the code, and the bubble says only to choose Try again.

```markdown
## Offline or Unknown {#offline-unknown}

**Status** shows **Online**, with a green dot, when your card provider reports the reader
connected, and **Offline**, with an amber dot, when it reports it isn't. **Unknown**, with a grey
ring, means Waitron couldn't get the reader's status from the provider. Statuses update every
minute.

For an **Offline** reader, check that it is switched on, charged and connected, then choose
**Details** in its menu and **Check again**. **Details** also shows when the provider last saw the
reader, how it connects and who carries it.

For an **Unknown** reader, or one whose status says “Waitron is taking too long to answer.”, choose
**Details**, then **Check again**.

A reader marked **Unavailable** or **Unpaired** is switched off because its removal didn't finish,
and it takes no payments. Choose **Remove…** again; see [Remove](card-readers.md#remove).

```

Receipts: status words and dots, `apps/dashboard/src/widgets/reader-status.ts:15-51`, chosen in
`payments-screen.ts:2316-2324`; Online is SumUp's `ONLINE`, `sumup-client.ts:437`; Unknown is a
failed provider read, `packages/payments-sumup/src/card-provider.ts:211-218`; every 60 seconds,
`payments-screen.ts:867`; Details' lines and Check again,
`reader-details-dialog.ts:95-117`, `:146-153`; the timeout's status words,
`apps/dashboard/src/i18n/codes.ts:297-299` through `reader-status.ts:26-27` (the page names no cause
for it: the wait can be SumUp's as well as the box's, so it says only to check again); only a removal switches a reader off (every `disabledAt` writer is in
`apps/server/src/card-reader-delete.ts:214`, `:245`, `:277`), and a switched-off reader is kept out
of payments, `card-reader-delete.ts:201-202`; Unavailable vs Unpaired, `payments-screen.ts:2317`.

```markdown
## Remove {#remove}

Find the reader and choose **Remove…** in its menu. The confirmation shows what happens at your
provider and which devices and profiles stop using the reader; choose **Remove**. With SumUp
connected, this also takes the reader off your SumUp account. A Stripe reader, or a SumUp reader
while SumUp isn't connected, stays registered at the provider.

If the reader is taking a payment, it can't be removed yet. Finish or cancel that payment on the
device the message names (see [Take a whole or part payment](table-service.md#pay-window)), then
choose **Try again**.

If the provider doesn't confirm the removal, the reader stays listed as **Unavailable** and takes
no payments. Choose **Remove…** again later.

To use a removed reader again, choose **Add a card reader**. A reader still on your provider's
account is listed as **Removed or switched off**: choose **Add**, then tick its profiles again. A
device that had chosen it needs it chosen again in **Devices**. A SumUp reader taken off your SumUp
account needs [pairing again](card-readers.md#pair-sumup).

```

Receipts: the menu item, `reader-list-columns.ts:152-160`; the confirmation's sections and
**Remove**, `reader-delete-copy.ts:74-84`; what happens at the provider,
`card-reader-delete.ts:81-91`, `:143-149` (SumUp `canUnpair: true`,
`packages/payments-sumup/src/card-provider.ts:177`; Stripe `canUnpair: false`,
`packages/payments-stripe/src/card-provider.ts:190`); SumUp's removal deletes the reader at SumUp,
`payments-sumup/src/card-provider.ts:241-244`, `sumup-client.ts:445-451`; the payment refusal and
Try again, `card-reader-delete.ts:94-100`, `reader-delete-copy.ts:60-71`, `:83`; Cancel payment on
the till, `table-service.md:1507` in section `{#pay-window}`; provider doesn't confirm,
`apps/server/src/payments-api.ts:232-243`, `card-reader-delete.ts:201-218`,
`reader-delete-copy.ts:88-94`; a removal clears device and profile links,
`card-reader-delete.ts:269-280`; brought back by Add, `payments-reader-adoption-routes.ts:130-140`,
with the profile step, `payments-screen.ts:1068-1073`.

```markdown
## Other card machines {#other-card-machines}

Under **Other card machines** on **Card readers**, list each card machine that doesn't connect to
Waitron, so staff can record its payments by hand at the till. Choose **Add a machine**, give it a
name and choose **Where its payments go**: **SumUp account** or **Another bank**. Then choose
**Save**. To take a machine off the list, choose **Remove** beside it, then **Save**. At the till,
staff pick the machine as in [Use another card machine](table-service.md#outside-card).
```

Receipts: the panel's words and buttons, `other-card-machines-panel.ts:333-383`, `:398-437`
(strings `strings.ts:4000-4014`); Remove is staged until Save, `:231-238`; the till offers the
list, `apps/till/src/widgets/bill-pay-dialog.ts:2313-2340`.

### Spanish page (`apps/server/src/guide/es/card-readers.md`)

Same sections, ids and facts; every bold name is the Spanish screen's own word (`strings.ts` `es`
catalogue; SumUp and Stripe `es` in their packages' `strings.ts`). "servidor" for the box, never
"equipo"; "caja" is the till.

```markdown
# Lectores de tarjetas

Abre **Lectores de tarjetas** en **Hardware** para ver cada lector y si funciona. Un punto ámbar
junto al porcentaje de batería de un lector indica un 20 % o menos: carga ese lector. Si no aparece
el porcentaje de batería de un lector, comprueba su carga en el propio lector.

Haz clic en la fila de un lector para editarlo: cámbiale el nombre o activa **Imprime su propio
justificante**. **Usado por** muestra los dispositivos en los que se eligió en el propio
dispositivo y los perfiles de dispositivo que lo incluyen; elige **Cambiar en Perfiles de
dispositivo** para cambiar qué perfiles lo usan.

Para que el personal recoja un lector al escanearlo, elige **Etiqueta QR…** en su menú y pega la
etiqueta en él. En Chrome en un teléfono Android, **Pegatina NFC…** escribe una pegatina a la que
basta acercar el teléfono.

## Conectar tu proveedor de tarjetas {#connect-provider}

Los lectores cobran a través de la cuenta de tu proveedor de tarjetas, SumUp o Stripe, así que
conéctala antes de añadir lectores. Mientras no haya ninguno conectado, **Lectores de tarjetas**
ofrece **Conectar un proveedor de tarjetas** en lugar de **Añadir un lector de tarjetas**. Elígelo,
selecciona la fila de tu proveedor, introduce sus credenciales y pulsa **Guardar**. Con SumUp,
introduce tu **Clave de API**; si abarca más de un comercio, elige uno en **Comercio**. Al guardar,
vuelves a **Lectores de tarjetas**. Más información en
[Configurar un proveedor de tarjeta](modules.md#set-up).

En un servidor configurado para Preparar, para cobrar con la cuenta de prueba de tu proveedor en
lugar del simulador de tarjetas, consulta
[Activar las propinas o una cuenta de prueba](modules.md#payment-settings).

## Añadir un lector {#add-reader}

Elige **Añadir un lector de tarjetas** junto al título. Si hay más de un proveedor conectado, elige
uno antes. La lista muestra los lectores de la cuenta de tu proveedor:

- Un lector que **aún no está en Waitron**: cámbiale el nombre si quieres y elige **Añadir**.
- Un lector marcado **Eliminado o desactivado**: elige **Añadir** para recuperarlo.

Si tu lector no aparece, elige **Emparejar un lector nuevo** y sigue
[Emparejar un SumUp Solo nuevo](card-readers.md#pair-sumup). Con Stripe, **Emparejar un lector
nuevo** pide el **ID del lector** en Stripe, que empieza por `tmr_`.

Después de añadir un lector nuevo o recuperar uno eliminado, Waitron pregunta qué perfiles de
dispositivo cobran con tarjeta en él. Un lector nuevo empieza con marcados todos los perfiles que
pueden cobrar con él; uno recuperado, con ninguno. Marca los que quieras y elige **Listo**, o
**Añadir otro lector** para guardar y volver a la lista; desmárcalos todos para dejarlo sin
ninguno. Puedes marcar los perfiles que tengan activado **Cobra con tarjeta en un lector
conectado**.

Para elegir un lector en un solo dispositivo, abre **Dispositivos** en **Hardware**, haz clic en la
fila del dispositivo y elige su **Lector de tarjetas**.

## Emparejar un SumUp Solo nuevo {#pair-sumup}

Un Solo que aún no está en tu cuenta de SumUp se empareja con un código que muestra el propio
lector. El emparejamiento desactiva su uso autónomo: después solo acepta pagos enviados desde
Waitron.

En **Añadir un lector de tarjetas**, elige **Emparejar un lector nuevo**. En el Solo, cierra la
sesión, abre **Connections**, luego **Cloud API** y luego **Connect**, y muestra un código. En
**Emparejar un lector SumUp nuevo**, escribe un **Nombre** y el código en **Código de
emparejamiento**, y elige **Emparejar**. Waitron espera hasta cinco minutos a que el Solo confirme
y después pregunta qué perfiles de dispositivo cobran con tarjeta en él, como en
[Añadir un lector](card-readers.md#add-reader).

Si el código no se acepta, la ventana indica «El emparejamiento no funcionó.»: revisa el código y
elige **Emparejar** de nuevo. Si se acaba el tiempo, o falla la comprobación después de
**Emparejar**, la ventana solo muestra **Inténtalo de nuevo**: elígelo para volver a los campos,
con el nombre guardado y el código vacío. **Volver**, junto a **Emparejar**, regresa a la lista de
lectores de tu cuenta.

## Sin conexión o Desconocido {#offline-unknown}

**Estado** muestra **En línea**, con un punto verde, cuando tu proveedor de tarjetas indica que el
lector está conectado, y **Sin conexión**, con un punto ámbar, cuando indica que no lo está.
**Desconocido**, con un círculo gris, significa que Waitron no ha podido obtener del proveedor el
estado del lector. Los estados se actualizan cada minuto.

Si un lector está **Sin conexión**, comprueba que está encendido, cargado y conectado, y después
elige **Detalles** en su menú y **Volver a comprobar**. **Detalles** también muestra cuándo lo vio
el proveedor por última vez, cómo se conecta y quién lo lleva.

Si un lector está **Desconocido**, o su estado dice «Waitron está tardando demasiado en
responder.», elige **Detalles** y después **Volver a comprobar**.

Un lector **No disponible** o **Sin emparejar** está desactivado porque no terminó de eliminarse, y
no cobra. Elige **Eliminar…** de nuevo; consulta [Eliminar](card-readers.md#remove).

## Eliminar {#remove}

Busca el lector y elige **Eliminar…** en su menú. La confirmación muestra qué pasa en tu proveedor
y qué dispositivos y perfiles dejan de usar el lector; elige **Eliminar**. Con SumUp conectado,
también se quita el lector de tu cuenta de SumUp. Un lector de Stripe, o uno de SumUp mientras
SumUp no está conectado, sigue registrado en el proveedor.

Si el lector está haciendo un cobro, aún no se puede eliminar. Termina o cancela ese cobro en el
dispositivo que indica el mensaje (consulta
[Cobra toda la cuenta o una parte](table-service.md#pay-window)) y después elige **Reintentar**.

Si el proveedor no confirma la eliminación, el lector sigue en la lista como **No disponible** y no
cobra. Elige **Eliminar…** de nuevo más tarde.

Para volver a usar un lector eliminado, elige **Añadir un lector de tarjetas**. Un lector que sigue
en la cuenta de tu proveedor aparece como **Eliminado o desactivado**: elige **Añadir** y vuelve a
marcar sus perfiles. Un dispositivo que lo tenía elegido necesita que lo elijas de nuevo en
**Dispositivos**. Un lector SumUp que se quitó de tu cuenta de SumUp necesita
[emparejarse de nuevo](card-readers.md#pair-sumup).

## Otros datáfonos {#other-card-machines}

En **Otros datáfonos**, en **Lectores de tarjetas**, añade cada datáfono que no se conecta a
Waitron, para que el personal registre sus cobros a mano en la caja. Elige **Añadir un datáfono**,
ponle un nombre y elige **Adónde van sus pagos**: **Cuenta de SumUp** u **Otro banco**. Después
elige **Guardar**. Para quitar un datáfono de la lista, elige **Eliminar** junto a él y después
**Guardar**. En la caja, el personal elige el datáfono como en
[Usar otro datáfono](table-service.md#outside-card).
```

Spanish screen words used, from `strings.ts` `es` unless named: Lectores de tarjetas, Añadir un
lector de tarjetas, Conectar un proveedor de tarjetas, Batería, Usado por, Cambiar en Perfiles de
dispositivo, Imprime su propio justificante, Etiqueta QR…, Pegatina NFC…, aún no está en Waitron,
Eliminado o desactivado, Emparejar un lector nuevo, Listo, Añadir otro lector, Cobra con tarjeta en
un lector conectado, Lector de tarjetas (device field), En línea, Sin conexión, Desconocido, No
disponible, Sin emparejar, Detalles, Volver a comprobar, Eliminar…, Eliminar, Reintentar, Otros
datáfonos, Añadir un datáfono, Adónde van sus pagos, Cuenta de SumUp, Otro banco, Guardar; SumUp's
Clave de API, Comercio, Emparejar un lector SumUp nuevo, Nombre, Código de emparejamiento,
Emparejar, Inténtalo de nuevo, Volver; Stripe's ID del lector; the timeout's
«Waitron está tardando demasiado en responder.» (`codes.ts:299`). Linked headings are the Spanish
pages' own: «Configurar un proveedor de tarjeta», «Activar las propinas o una cuenta de prueba»,
«Cobra toda la cuenta o una parte», «Usar otro datáfono».

## Task 2 — the help bubble on Add a card reader (dashboard)

**Test first.**

1. `apps/dashboard/src/help-guide.test.ts`: "links Add a card reader to its guide section in both
   languages": `guideHref("card-readers.add-reader", "en-GB")` is `/help/en/card-readers#add-reader`
   and `"es"` gives `/help/es/card-readers#add-reader`. Fails first with a TypeError (the key is not
   in `GUIDE_LINKS`, so `guidePageHref` reads `section` of `undefined`).
2. Add `"card-readers.add-reader": { page: "card-readers", section: "add-reader" }` to
   `GUIDE_LINKS`. `scripts/guide-links.test.ts` now checks it against Task 1's page.
3. `payments-screen.test.ts`, in "reader discovery and status": "explains adding a card reader in a
   help bubble that links to the guide". After `openAdd(el)`, `q(el,
   "[data-test=reader-discovery] wt-help-tooltip")` has `slot="help"`, `mode="help-mode"`,
   `aria-label` = `fill("help.badge_label", { part: t("payments.discovery_heading") })`, text
   `t("payments.add_reader_help")`, `guide-href` = `guideHref("card-readers.add-reader")` and
   `guide-label` = `t("help.guide_link")` (the Printers case, `printers-screen.test.ts:1272-1286`).
   Fails first on the null tooltip.

**Then** in `#renderDiscovery`, inside the `wt-dialog` before `.discovery-body`, the same
`wt-help-tooltip` as Printers' (`printers-screen.ts:5390-5397`), and the
`@waitron/ui/src/components/wt-help-tooltip.js` import (not imported by `payments-screen.ts` today).
About 10 lines, taking the file to about 2,734 of 2,750; if it passes the cap, the
tooltip moves to a small render function in `apps/dashboard/src/widgets/` rather than raising it.

**Words** (`payments.add_reader_help`, English and Spanish only):

- en: "Readers on your card provider's account are listed here: give one a name and choose Add.
  Then choose which device profiles take card payments on it. A reader that isn't on the account
  yet needs pairing: choose Pair a new reader."
- es: "Aquí aparecen los lectores de la cuenta de tu proveedor de tarjetas: ponle un nombre a uno y
  elige Añadir. Después elige qué perfiles de dispositivo cobran con tarjeta en él. Un lector que
  aún no está en la cuenta necesita emparejarse: elige Emparejar un lector nuevo."

Receipts: the list is the provider's, `payments-reader-adoption-routes.ts:48-54`; the profile step,
`payments-screen.ts:1068-1073`; Pair a new reader, `:2447-2454`. The bubble's label reads "Help: Add a
card reader" / "Ayuda: Añadir un lector de tarjetas".

## Task 3 — the help bubble on the SumUp pairing step (payments-sumup)

**Test first.**

1. `scripts/guide-links.test.ts`: add `{ app: "payments-sumup", links: SUMUP_GUIDE_LINKS }`,
   importing `GUIDE_LINKS as SUMUP_GUIDE_LINKS` from
   `../packages/payments-sumup/src/dashboard/help-guide.js`. Fails first: the module does not exist.
2. New `packages/payments-sumup/src/dashboard/help-guide.ts`, the
   `fiscal-verifactu/src/dashboard/help-guide.ts` shape: `GUIDE_LINKS = { "pair-sumup": { page:
   "card-readers", section: "pair-sumup" } }` and `guideHref(link)` through `guidePageHref` and the
   kit's `currentLocale`. The root test passes against Task 1's page.
3. `sumup-add-reader.test.ts`: "explains pairing in a help bubble that links to the guide": the
   dialog's `wt-help-tooltip` has `slot="help"`, `mode="help-mode"`, `aria-label`
   `t("payments.sumup.help_label")`, text `t("payments.sumup.pair_help")`, `guide-href`
   `guideHref("pair-sumup")`, `guide-label` `t("payments.sumup.guide_link")`. Fails first on the null
   tooltip.

**Then** in `#renderForm` (`sumup-add-reader.ts:338-349`), the tooltip as the `wt-dialog`'s first
child with `slot="help"`, in every phase (the dialog is the pairing-code step), and the
`wt-help-tooltip.js` import (`@waitron/ui` is already a dependency, `packages/payments-sumup/package.json`).

**Words**, three keys in `SUMUP_STRINGS` (`en` and `es`, the package's whole catalogue):

- `payments.sumup.help_label`: "Help: Pair a new SumUp reader" / "Ayuda: Emparejar un lector SumUp
  nuevo".
- `payments.sumup.guide_link`: "Read more in the guide" / "Más información en la guía" (the
  dashboard's `help.guide_link` words, `strings.ts:1421` and its Spanish twin).
- `payments.sumup.pair_help`: "Type a name and the code the Solo shows, then choose Pair. Waitron
  waits up to five minutes for the Solo to confirm. If the time runs out, choose Try again." /
  "Escribe un nombre y el código que muestra el Solo, y elige Emparejar. Waitron espera hasta cinco
  minutos a que el Solo confirme. Si se acaba el tiempo, elige Inténtalo de nuevo."

Receipts: as the page's "Pair a new SumUp Solo" (`sumup-add-reader.ts:16`, `:419-427`, `:437`).

**Checks for Tasks 2 and 3:** the focused test files above, root `scripts/guide-links.test.ts`, and
root `scripts/help-tooltip-mode.test.ts`, which reads every `wt-help-tooltip` under `apps/` and
`packages/` for `mode="help-mode"` (`scripts/help-tooltip-mode.test.ts:16-17`).
The Stripe add dialog gets no bubble: it has no pairing code (spec: "on the pairing-code step").

## Task 4 — docs

- `docs/developers/conventions-ui.md` "How the dashboard links a guide" (`:438-456`): "The
  VeriFactu and Venue Service dashboards and the till have their own keyed lists" names the SumUp
  pairing dialog too, and "all four keyed lists" becomes five. A behaviour change retires the old
  receipt (CLAUDE.md §1).
- `docs/backlog.md` A1854 (`:685-692`; after #5358 it reads "Still open: Part 6 (the guide page)
  and Part 7 …"): "Still open: Part 7 (the dashboard's phone padding, 8 to 12 px on every page)",
  keeping the A1806 ticks sentence.
- The spec's Part 6 gains one dated as-built line: the page's opening paragraphs hold the list,
  Edit, Used by and labels (Q1), and the SumUp bubble's words live in `payments-sumup` (Q2).

## Order and size

One PR, Tasks 1 → 4 in order (Tasks 2 and 3 need Task 1's page for `scripts/guide-links.test.ts`).
Each task is well under one implementer's budget; one implementer can take all four. The PR shows
the guide page in English and Spanish, light and dark, desktop and 390 px wide, and both bubbles
open with help on, and states its added and removed lines for code, tests and guide text separately
from the diff.

Estimates:

- **Code** about 50 lines: `guide-catalogue.ts` 1, `i18n/guide-pages.ts` 2, dashboard
  `help-guide.ts` 1, `strings.ts` about 8 (two keys' worth across en and es), `payments-screen.ts`
  about 10, new `payments-sumup/src/dashboard/help-guide.ts` about 10, SumUp `strings.ts` about 12,
  `sumup-add-reader.ts` about 9.
- **Guide text** about 150 lines added and 46 removed: new `en/card-readers.md` about 72 and
  `es/card-readers.md` about 80; `printers.md` en −23 +1 and es −25 +1; `table-service.md` and
  `modules.md` one to three changed lines each, en and es.
- **Tests** about 55 lines: `guide-content.test.ts` about 14, `help-guide.test.ts` 4,
  `payments-screen.test.ts` about 16, `sumup-add-reader.test.ts` about 16, `scripts/guide-links.test.ts`
  2.
- **Docs** about 8 lines: `conventions-ui.md` 2, `backlog.md` 3, the spec 3.

**Which layer tests what.** The server's `guide-content.test.ts` checks the new page's section ids
in both languages, that every link on every page resolves, and that Printers' old section now links
to the page; `i18n/guide-pages.test.ts` checks the page's names; `guide-box-word.test.ts` checks the
box words in the new files; root `scripts/guide-links.test.ts` checks that both bubbles' keys name a
section both languages serve; `help-guide.test.ts` checks the dashboard's address per language; the
screen and dialog tests check only that each bubble is there with its label, words and address. No
test checks that a guide sentence is true; the receipts above and the look on a real stack do.

## Questions for the watcher

**Q1. Where do Edit, Used by, the labels and the battery-percentage line go?** The spec names six sections and
none of them is Edit (Used by was added to Edit in Part 5a, after the spec).

- (a) The page's opening paragraphs, before the first section, as Printers opens with its list
  (`printers.md:3-5`); the six headings stay exactly as the spec names them. **Recommended:** no
  departure from the owner-approved headings, and nothing links to Edit.
- (b) A seventh section, "Edit a reader" `{#edit-reader}`, after "Add a reader".

**Q2. Where do the SumUp bubble's link and words live?**

- (a) In `payments-sumup`: its own `help-guide.ts` and three strings, as `fiscal-verifactu` and
  `venue-service` do, plus one line in `scripts/guide-links.test.ts`. **Recommended:** the
  established shape, and the `CardProviderPanel` contract both providers implement is untouched.
- (b) The dashboard passes a help template into `renderAddReader`'s context: the guide link stays in
  `apps/dashboard/src/help-guide.ts`, but `packages/dashboard-kit/src/card-provider-panel.ts:34-38`
  and both providers' panels change.

## Not verified

- The Solo's menu path and standalone use rest on the 2026-09-11 device test (firmware 3.3.42.2,
  quoted above); a later firmware could word its menu differently. Nothing in Waitron checks it.
- "Unknown" is described from the code (a failed status read at SumUp); what in the world causes one
  is not stated on the page, because it was not measured. The same holds for "Waitron is taking too
  long to answer.", whose cause is not stated.
- The pages were rendered by the real renderer but not yet looked at in a browser; Task 1 does that.
