# A1671 slice 2 · Appearance wording, help and guides

[Appearance design](../specs/2026-11-29-appearance-design.md), §§4b, 4d (Hard to read), 4f, 4h, 4i and 6.
In waitron-39 at about 16:52 CET on 29 November, the owner answered “y” to “Is this the look to write up and
queue?” after seeing f1–f10. See the relay in `desk/approvals/a1671-appearance-owner-words.md`.
The watcher confirmed the Themes toolbar under its heading at 17:06 and assigned slice 2 at 20:20.
The proposed copy corrections below go to the watcher before build and to the owner with the pictures.

You can see where the look shows, open its guide or Menus, understand a theme switch or shade fix, and find
the Themes actions. Allow 100–150 product lines and 80–120 test lines, plus guides and design text.
Slice 3 owns swatches, mistyped-code feedback and slider marks. The backlog has no A1671 entry.

## Words to picture

| Place | English | Spanish |
| --- | --- | --- |
| f1 heading and pills | Shows on · The dashboard · Tills and handhelds · Station screens · Receipts and invoices: the logo | Se ve en · El panel · Cajas y terminales de camarero · Pantallas de estación · Tickets y facturas: el logotipo |
| f1 theme choice | Each screen can use Light or Dark, or follow the device. | Cada pantalla puede usar el tema Claro u Oscuro o seguir el ajuste del dispositivo. |
| f1 customer menus | Customer menus have their own style. Open a menu on **Menus**, go to Customer menu and choose Style. | Las cartas para clientes tienen su propio estilo. Abre una carta en **Cartas**, entra en Carta para clientes y elige Estilo. |
| f2/f3/f8 preview | Every screen shows one of these, by its own Light or dark setting. | Cada pantalla muestra una de estas dos versiones según su ajuste de tema claro u oscuro. |
| f6 effects | It changes: · the dashboard, now · tills and handhelds that are signed in, plus station screens, usually within 15 seconds · the logo on the next receipt or invoice, reprints included, if the department has no logo of its own | Cambia: · el panel, al momento · las cajas y los terminales de camarero con sesión iniciada, y las pantallas de estación, normalmente en 15 segundos · el logotipo en el siguiente ticket o factura, incluidas las reimpresiones, si el departamento no tiene logotipo propio |
| f6 note | Staff see the change mid-service. You can put Waitron back in use at any time. | El personal ve el cambio durante el servicio. Puedes volver a poner en uso el tema de Waitron en cualquier momento. |
| f7 warning ending | **Fix and save** uses {value} there. | **Corregir y guardar** usa {value} ahí. |
| f8 opening | Theme in use: {name}. Saving changes every screen and updates the logo on the next receipt unless the department uses its own. | Tema en uso: {name}. Al guardar cambian todas las pantallas y se actualiza el logotipo del siguiente ticket, salvo si el departamento usa el suyo. |
| Themes tag | Built in | Integrado |

Viewers without Menus access see only the first customer-menu sentence. Reuse the existing guide-link, button
and dialog heading labels. The f1 choice drops “in its account menu” because station screens have a corner
chooser (`apps/till/src/widgets/till-shell.ts`). The f6 timing describes the 15-second check, whose replies
can wait longer (`apps/till/src/state/menu-state-poll.ts`). The f6/f8 logo qualification follows
`apps/server/src/receipt-venue-logo.ts`. Fresh copies take the active theme's logo when eligible. An already
queued receipt keeps its bytes on automatic retry (`receipt-print.test.ts`, `packages/printing/src/runtime.test.ts`).

## Build and check

- [ ] **Look.** In `apps/dashboard/src/screens/look-card.test.ts` first expect four wrapping pills, conditional
  set-by-hand rows and localized guide URLs. Filter the empty colour and text rows in `look-card.ts`.
  Use a visible anchor with the shared help icon, `help.guide_link` and `guideHref("appearance.look")`
  from `apps/dashboard/src/help-guide.ts`. Pass `.canOpen=` through `appearance-screen.ts` from
  `dashboard-app.ts`, as Printers does. Collapse the existing `#renderScreen` docblock to its one-line
  invariant to keep the cap. Check the Menus link and viewer copy in `dashboard-app.test.ts`.
  Add the bilingual copy to `apps/dashboard/src/i18n/strings.ts`. Pin f8 and the preview wording in
  the Look and `theme-preview.test.ts` cases.
- [ ] **Dialogs.** In `apps/dashboard/src/widgets/theme-switch-dialog.test.ts` first expect the f6 effects, note
  and separate warning list. Render them in `theme-switch-dialog.ts`. In `look-card.themes.test.ts` prove
  the f7 shade matches the actual saved result and a prompt without Fix and save makes no promise about it.
  In `look-card.ts` add the ending only where Fix and save is offered and changes that value. Use
  `deriveTheme(fixed)` for the brand shade, and the existing text-size forms for text. Keep
  `saveDialogLine` unchanged for name and switch. Let `hard-to-read-dialog.ts` accept Lit templates
  alongside plain lines so the localized action name can be bold as in f7.
- [ ] **Themes.** In `themes-card.test.ts` check Built in and the shared toolbar row. Move Add theme to
  `toolbar-end` and set `align="end"` on the pinned menu in `themes-card.ts`. In the signed-in
  `dashboard-app.test.ts` fixture at 1440, measure the open popup's sides against the card before and after.
- [ ] **Guides and checks.** Update `apps/server/src/guide/{en,es}/appearance.md` under `look`, `edit`,
  `hard-to-read`, `save`, `themes`, `switch` and `logo-receipts`. In the latter say to reprint to get the
  new logo on a copy of a receipt that's already queued. Keep the existing anchors and update Appearance
  in `docs/developers/design-system.md`. Run the changed tests red then green, the Appearance and changed
  dialogs' accessibility suites, dashboard typecheck, `apps/server/src/guide-content.test.ts` and
  `scripts/guide-links.test.ts`. Show f1/f10, f2/f3/f8 and f6/f7 in both themes at 1440 and 390 px.
  Note the toolbar under its heading, Add theme alone at narrow widths, open menu and the copy corrections.
  Send the comparisons to Lane P for the Impeccable frame review, then to the owner.
