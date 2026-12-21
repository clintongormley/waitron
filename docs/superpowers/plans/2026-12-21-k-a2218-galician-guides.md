# A2218 · Galician staff guides · C125 step 4

## Reuse search

- At `91bf21653d`, `wc -l apps/server/src/guide/en/*.md` found 26 pages and 8,028 lines. Translate current English alongside Spanish. Keep the [Catalan and Valencian workflow](2026-12-17-k-c125-4a-backups-guide.md). Table service alone takes 2,022 lines, so append complete sections in three PRs.
- With `mountGuidePages`, Products returned 200 in English and Spanish. Catalan and Valencian rendered locally but returned 404. Keep the recursive guide copy, `GUIDE_LANGUAGES`, `GUIDE_FRAME_WORDS`, `SUPPORTED_LOCALES` and `guide-page-href.ts` unchanged. After PR 08 recheck that `/help/gl/products` returns 404 and `guidePageHref` still gives `/help/en/products#course` for `gl-ES`.
- `rg` in A1998’s till `i18n/strings/{sign-in,floor,kitchen,order-gl,pay-gl}.ts` found «Punto de venda», «Mostrador», «conta», «tícket», «Pase» and «servidor». Match bold labels to staged Setup, Dashboard, module and till strings. Keep [C125’s allergen names](../specs/2026-11-30-c125-regional-languages.md#galician-staff-allergen-wording-checked-on-12-december-2026).

## Current design

- [C125 step 4](../specs/2026-11-30-c125-regional-languages.md#staged-implementation-plan) covers linked Help. Keep [Formats, Patterns and the plain page](../../../DESIGN.md#current-drawings) (one-of-each round 13, pB-recovery 390/1280, 2 Dec). Help has no separate drawing. Keep main’s layout under the 7 Dec rule.

## Pieces used

- In `apps/server/src/`, use `guide-catalogue.ts` for lookup, `guide-markdown.ts` for headings, lists, emphasis and links, and `guide-pages.ts` for the themed card, logo and highlighted section.

## Each batch

- [ ] In `guide-content.test.ts`, require each new page or section and watch it fail before translating. Extend `Language` only. Adding `gl` to `checkedLanguages` would demand unfinished pages. In 01–02 compare ordered IDs and sorted links including repeats against English up to (excluding) `#service-steps`, then `#bar-seating`. In 03 replace this temporary check with full-page `linkCases`, ordered IDs and link-target checks. Add each subsequent page to `linkCases`. In 10 check privacy placeholders and avoid telling staff whether to notify.
- [ ] Run `pnpm --filter @waitron/server exec vitest run src/guide-content.test.ts src/guide-pages.test.ts src/guide-box-word.test.ts` and `pnpm exec vitest run scripts/guide-links.test.ts`. Require green counts. The root suite checks served languages. Check Setup’s direct certificate, emergency and email links and Media’s upload/find links against Galician as they land.
- [ ] Render from disk with `renderGuide(markdown, GUIDE_PAGES)` and `renderBoxPage("gl", title, html)` in a private `mktemp -d` folder. Preview only on loopback with extensionless page links. Check wrapping, highlights and labels in Chromium. Give Lane P local pictures at 390 and 1280 px in both themes. Update both backlogs. After `finish-branch`, file each landing request with its heading and Lane P’s current-head pass. The watcher lands it.

Ask a Galician speaker about «Enviouse a rolda» (Counter), «quenda de pratos en espera» (held course), «No pase» (ready food), «Traspaso entrante dunha conta» (between departments) and «Adía o pagamento» (defer payment). A full native read is optional.

**Finish.** In 11 require a Galician file for every `GUIDE_PAGES` entry, with no English fallback. Give Lane G all 26 linked previews for [A2064](2026-12-15-e-a2064-galician-dashboard.md). Check Dashboard → Products → `#course` and till → `#pay-window` after reload in the release candidate. Keep Galician off the staff list until Catalan and Valencian ship and all C125 release checks pass.

## Batches

Allow three hours and under 1,000 changed lines per PR, about 8,000 translated lines and 45–121 added test lines overall. The gate counts Markdown as documentation. No runtime or generated code changes.

<details>
<summary>11 landing checks with English line counts and exact paths</summary>

### 01 · Bills and refunds · 717 lines through `#separate-terminal`

    Land-check:
    product: 0-0
    tests: 12-28
    files:
    - apps/server/src/guide/gl/table-service.md
    - apps/server/src/guide-content.test.ts
    - docs/backlog.md
    - docs/backlog/languages.md

### 02 · Orders and transfers · 688 lines from `#service-steps` through `#ready-bar`

    Land-check:
    product: 0-0
    tests: 1-5
    files:
    - apps/server/src/guide/gl/table-service.md
    - apps/server/src/guide-content.test.ts
    - docs/backlog.md
    - docs/backlog/languages.md

### 03 · Seating and payment · 617 lines from `#bar-seating` to end

    Land-check:
    product: 0-0
    tests: 4-12
    files:
    - apps/server/src/guide/gl/table-service.md
    - apps/server/src/guide-content.test.ts
    - docs/backlog.md
    - docs/backlog/languages.md

### 04 · Equipment and setup · 659 lines

    Land-check:
    product: 0-0
    tests: 6-12
    files:
    - apps/server/src/guide/gl/devices.md
    - apps/server/src/guide/gl/card-readers.md
    - apps/server/src/guide/gl/printers.md
    - apps/server/src/guide/gl/modules.md
    - apps/server/src/guide/gl/email.md
    - apps/server/src/guide/gl/about.md
    - apps/server/src/guide-content.test.ts
    - docs/backlog.md
    - docs/backlog/languages.md

### 05 · Servers and recovery · 879 lines

    Land-check:
    product: 0-0
    tests: 3-8
    files:
    - apps/server/src/guide/gl/servers.md
    - apps/server/src/guide/gl/backups.md
    - apps/server/src/guide/gl/backup-recovery.md
    - apps/server/src/guide-content.test.ts
    - docs/backlog.md
    - docs/backlog/languages.md

### 06 · Box status, filing and sales · 855 lines

    Land-check:
    product: 0-0
    tests: 6-12
    files:
    - apps/server/src/guide/gl/box-status.md
    - apps/server/src/guide/gl/aeat-certificate.md
    - apps/server/src/guide/gl/fiscal-filing.md
    - apps/server/src/guide/gl/invoices.md
    - apps/server/src/guide/gl/sales.md
    - apps/server/src/guide/gl/purchases.md
    - apps/server/src/guide-content.test.ts
    - docs/backlog.md
    - docs/backlog/languages.md

### 07 · Appearance and menu content · 875 lines

    Land-check:
    product: 0-0
    tests: 3-8
    files:
    - apps/server/src/guide/gl/appearance.md
    - apps/server/src/guide/gl/content-and-images.md
    - apps/server/src/guide/gl/modifiers.md
    - apps/server/src/guide-content.test.ts
    - docs/backlog.md
    - docs/backlog/languages.md

### 08 · Products · 783 lines

    Land-check:
    product: 0-0
    tests: 1-4
    files:
    - apps/server/src/guide/gl/products.md
    - apps/server/src/guide-content.test.ts
    - docs/backlog.md
    - docs/backlog/languages.md

### 09 · Staff and hours · 601 lines

    Land-check:
    product: 0-0
    tests: 3-8
    files:
    - apps/server/src/guide/gl/staff.md
    - apps/server/src/guide/gl/opening-hours.md
    - apps/server/src/guide/gl/time-zone.md
    - apps/server/src/guide-content.test.ts
    - docs/backlog.md
    - docs/backlog/languages.md

### 10 · Data protection · 598 lines

    Land-check:
    product: 0-0
    tests: 3-12
    files:
    - apps/server/src/guide/gl/data-protection.md
    - apps/server/src/guide-content.test.ts
    - docs/backlog.md
    - docs/backlog/languages.md

### 11 · Kitchen service and till notices · 756 lines

    Land-check:
    product: 0-0
    tests: 3-12
    files:
    - apps/server/src/guide/gl/kitchen-service.md
    - apps/server/src/guide/gl/till-notices.md
    - apps/server/src/guide-content.test.ts
    - docs/backlog.md
    - docs/backlog/languages.md

</details>
