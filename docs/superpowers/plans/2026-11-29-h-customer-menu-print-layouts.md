# Customer menu Print, 5B layout choices

Lane H's watcher asked at 13:49 for the five layout thumbnails, then cleared the split below at 14:03 once the plan incorporates the review. Base is 5A2 `8ad221d3e`. Build 5B1 after both 5A slices land, then build 5B2 on landed 5B1. [Delivery 5B](2026-11-29-h-customer-menu-print.md#5b-finish-the-layout-choices) · [Design §§4–5](../specs/2026-11-24-customer-menu-design.md#4-styles)

## 5B1 · Two columns, Side panel and Card

A manager previews, prints and saves any of these layouts or the existing One column. Price list appears with its working renderer in 5B2. Reuse the published preview routes, print frame, measured sheets and 15 mm bottom clearance.

- Use `wt-choice-tile` pressed buttons with decorative CSS diagrams from mock 20 in `menu-print-editor.ts`. Show the position tick on existing Sections rows only in Side panel, disabled for omitted rows. Keep ticks across layout changes. Compare layout and ticks in `menu-online-save.ts`.
- Extend the shared `customer-menu-print.ts` validator with layouts and optional unique `sidePanelSections` row IDs. Keep the JSON object column and default. Declare the ID path in `configuration-transfer.ts` and remap it in `menu-copy.ts`.
- In the customer app's `customer-menu-print.ts`, fill Two columns in reading order. A New page starts a new sheet in every layout. In Side panel, ticked rows flow into the narrower trailing strip. Each area keeps its order and rows after a break move together to the new sheet. Use full width with no included panel rows. In both paper colour modes, fill the full-height strip with the style's heading colour and use white ink where its contrast suffices, or dark ink otherwise. Only the rest of the sheet switches to White.
- Card uses wider insets, a prominent centred title and an enlarged set price after the courses. Carry longer cards across sheets. Keep headings with the first dish, continued headings across sheets, the existing fit message for oversized blocks, and one allergen key after all content.

## 5B2 · Price list and Paper preview

A manager can also save and print Price list, and preview the paper while editing a style.

- Group exact displayed variant labels in first-seen order for the selected language. Print “–” for a missing price. Keep duplicate prices and their own declarations in the same cell. Show prices for unnamed variants and dishes without variants beside the dish name. Repeat headings and dish names for a second column group after all rows of the first. Keep set menus as course blocks with supplements and total.
- Carry print settings from `menu-customer-online-editor.ts` to `menu-customer-style-dialog.ts`. Keep its Phone/Computer/Paper switch visible and use the live style draft. Let each caller supply bounds to `menu-online-preview.ts`. The Print tab keeps its Print button, fitted desktop sheet and scrolling phone stack.

## Checks and size

Use failing cases first. Shared `customer-menu-print.test.ts` checks validation, `menu-copy.test.ts` checks copy IDs, and provisioning's `configuration-transfer.json-lists.test.ts` checks exported IDs. The customer app's `customer-menu-print.test.ts` checks paging, panel contrast and variant declarations. Its PDF cases compare printed sheets with the preview. Dashboard `menus-screen.customer-online.unsaved.test.ts` checks Save, Cancel and Print fit. `menu-customer-style-dialog.test.ts` checks Paper switching.

Allow roughly three hours each. 5B1 estimates 270–390 product and 95–150 test lines, including the saved panel IDs, transfer and copy paths. 5B2 estimates 150–240 product and 70–110 test lines, including sparse prices and separating the dialog's sizing from the reworked Print tab. This expands Delivery 5's combined estimate to cover those paths.

Each slice updates dashboard strings, both Products guides, design system and backlog as applicable. Run Delivery 5's unchanged golden fiscal and published till checks. Use finish-branch and current-head CI. Send Lane P and the owner pictures for each slice at 1440/1280/390 px, EN/ES and both dashboard themes, with browser-saved PDFs from Chrome, Firefox and Safari. Use a realistic style name. 5C owns the set-menu screen and Delivery 7 owns uploaded fonts.
