# Customer menu Print, Delivery 5

A manager prints a published menu from its Customer menu tab. Each slice ships a working print flow. Claude reviewed the plan, and the watcher cleared it on 29 November 2026. [Design, sections 1, 4 and 5](../specs/2026-11-24-customer-menu-design.md#5-print).

**Trial.** Chrome 159, Firefox 160 and the macOS WebKit print harness matched all five layouts on A4 portrait, A5 landscape and A3 landscape, using 42 Casa Delgado and deli dishes or 47 with the set lunch. The first WebKit run had alternating blank pages at 2 mm of vertical room. At 15 mm, all 45 comparisons passed. The watcher’s 02:22 instruction clears the Safari trial as a build prerequisite. Before landing, check Safari’s own print window from an embedded frame and bring any difference to the watcher. Receipts and trial pages are under `receipts/customer-menu-print/trial/` in Lane H.

## 5A1. Print a regular menu in one column

- Extend the existing guest projection and management customer preview route with Print mode. Read the published menu in the selected language and keep sections in menu order. Print loose dishes and set menus first, before the sections. Keep Online and public previews as they are.
- Store paper, direction, photo size (None initially), allergens, page colour and One column in `customer_print_preferences` on `menus`, leaving the section list empty. Validate imports and rebuild the core starting migration. State the venue reset at the start of the PR. Keep language in the view. Replace the Online-only settings route with `GET` and `PUT …/customer-settings`, checked by `menu.manage`, and save `{ styleId, online, print }` in one transaction for regular menus.
- Follow mock 20. Put Online and Print next to Style and Change…, with print settings on the left and pages on the right. Above the pages put the count, Language and Print or save as PDF. Put the editor in `menu-print-editor.ts`; the existing controller owns the shared draft and Save, including Online sharing confirmation. Switching views preserves both drafts and Cancel restores both. Photos offers None, Small and Large.
- Render with the existing appearance and declaration helpers in `customer-menu-print.ts`. Use the current draft, reserve photo space, wait for fonts and images before enabling Print, and keep 15 mm of room at the bottom. Keep a dish together and its first heading with it. Print the same pages from a frame with `@page`, explicit breaks and `print-color-adjust: exact` with the WebKit spelling. Print a key for icon mode and keep the currency visible.
- The route suite checks permission, the unpublished preview, combined Save and rollback, with existing Online and public response assertions preserved. The dashboard draft suite checks switch, Cancel and Save. The renderer suite checks pagination and that only the frame prints. The Chromium PDF comparison uses `preferCSSPageSize` and `pdfjs-dist` to check page contents and count. Estimate 500–650 product and 160–220 test lines, plus the generated baseline and guides.

## 5A2. Choose what goes on the pages

Add section rows with a drag handle, include tick and New page. Store published top-level section and include ids with each row. An included menu stays in a single row and prints under that row's name, including a direct include. Give loose dishes and set menus one row, first until moved. Append a newly published section after the saved order. Test section reconciliation and copy remapping once in `packages/menu`, import validation and remapping in configuration transfer, and Save preserving a reordered list in the dashboard. Extend print coverage for New page. This slice uses the field shipped in 5A1. Estimate 180–250 product and 90–120 test lines.

## 5B. Finish the layout choices

Add Two columns, Side panel, Card and Price list to the same editor and renderer. Side panel has its own per-section checkbox. Card continues over further sheets when needed. Price list uses printed variant names in first-seen order and continues with repeated dish names if the columns need a second group. Add the paper preview to `menu-customer-style-dialog.ts`. Extend the browser and PDF cases for column breaks, side sections and distinct prices. Estimate 260–380 product and 90–140 test lines.

## 5C. Print a set menu

After 5B, add Print in `set-menus-screen.ts` with its own style and Card default. Host the shared draft controller there. Admit set menus in the shared settings and style routes and the existing preview route’s Print mode. Select a frozen copy in the live `document.setMenus` by latest `liveVersions().since`, then menu id as a tie-break. Test two containing releases and the no-published-copy message. Estimate 160–230 product and 70–110 test lines.

Print shows currency throughout. The optional off switch waits for a country pack cleared to omit it. Uploaded fonts follow in Delivery 7. [Spain, consumer law art. 60](https://www.boe.es/buscar/act.php?id=BOE-A-2007-20555#a60), [Valencian trade law art. 28](https://www.boe.es/buscar/act.php?id=BOE-A-2011-6875#a28).

For each slice, qualify its layouts from the real dashboard in Chrome, Safari and Firefox. Cover all six paper/orientation pairs across a small set with varied photos, allergens and both page colours. Check page colours with browser background preferences left at their default. Update both Products guides, design system and backlog. Explain that loose dishes and set menus print first, and include a menu with loose dishes in the captures. Run changed tests, unchanged menu and fiscal gates, and the normal merge checks. Give the watcher 1440, 1280 and 390 px captures across EN/ES, both dashboard themes, light and dark styles and photos on/off, plus saved PDFs for the shipped layouts.

**29 November print review.** The watcher cleared Lane P's corrections at 11:31. Centre photos
above dish text, set menu prices at the foot of their cards, variant prices on a centred line,
widen the heading gaps and keep the running title and key secondary in 5A1. In 5A2, the
**Outside sections** row gives loose dishes and set menus the same order, inclusion and page
break choices as other rows. It starts first and has no heading on paper.
