# A2008 first cut · Read the dish rows across the kitchen

On Station, Pass and Pass display, cooks can read the whole kitchen name, the waiter's dish note and the guest allergy warning from farther away. Remove the dish Diet line, including confirmed and pending labels. Keep the allergen marks for dishes and extras. The watcher cleared this cut with four changes on 12 December at 00:28 in Lane E’s questions.md.

**Current design**

- [Kitchen boards spec](../specs/2026-12-11-a2008-kitchen-boards-design.md) §3.5 and §3.12, DESIGN.md's `k1` Pass, redrawn `k3` Station, `k6` Pass display, `k8` tablet and `k9` phone, approved 11 December 2026. Station notes frame 5 supplies the speech-mark icon, approved 29 November. Use DESIGN.md's current quantity and extra rules.

**Pieces used**

- Under `apps/till/src/widgets/`, use `dishLine` in `dish-format.ts`; `kitchenBoardStyles`, `dishNote`, `dishModifiers` and `dishAllergens` in `kitchen-board-parts.ts`; `kitchenNoteIcon` in `kitchen-note-icon.ts`; `kitchenExtraLine` and `kitchenExtraStyles` in `kitchen-extra.ts`; `kitchenAllergyBlock` in `kitchen-allergy-block.ts`; and `queueCrossRefs` in `queue-crossrefs.ts`. The two board widgets own their controls and order notes.

**Build and verify**

1. In `station-queue.test.ts`, keep the 1024 px case's card bounds and require the whole 26 px name to wrap with Overview shown or hidden. In `pass-board.dishes.test.ts`, check the frozen note's icon, 19 px size and full ink. In both suites, require the Diet row to be absent for confirmed, meat and pending fixtures. Run these cases to see the new assertions fail before implementation.
2. Share the typography in `kitchen-board-parts.ts`. Add kitchen tokens for names (1.625rem, weight 700), details (1.1875rem) and extra-bold warnings (800) to `packages/ui-core/src/tokens/structure.css`. Remove the station ellipsis in `station-queue-styles.ts` and update the width comment in `kitchen-board-fit.ts`. Give notes and option answers full ink on dishes the board handles, keep extras muted at the new size per DESIGN.md’s later 11 December 15:39 rule, and apply the larger danger text to dish warnings within `[data-item]`. Keep the current styling for the dish’s Contains row, cross-references, move attribution and station labels.
3. Remove dish Diet rendering in `station-queue.ts` and `pass-board.ts`. Retire its unused helper, styles, tests and strings in `diet-badges*`, `strings.ts` and `strings/table-allergies.ts`. Keep the basket's absence check via its selectors. Remove extras’ suitability marks, including for extras prepared at another station. Preserve allergen assertions. Migrate the pass screen case and the diet-dependent station and pass accessibility cases to extra allergen marks and notes. Update the live patch paragraph in English and Spanish `guide/*/products.md`.
4. Run each changed test file and `kitchen-allergy.look.test.ts`. Under Lane P's Impeccable finish review, compare dish rows on all three boards in both themes at 1512, 1024 and 390 px. Use k3 for Station at every width, and k6 for Pass display. Only dish rows are judged against the drawings in this cut. The header, card shell, lateness border and buttons still use the current design. Update the shared pieces, design system and A2008 backlog entry. Name the kitchen typography exception and Diet removal in the PR's `Design rule change:` line.

The watcher cleared four layout fixes on 12 December at 01:54 in Lane E’s questions.md. Align the name, option answers, note, other-station details and Contains. Draw the indented extras after the options and before the note. On Station, put the state word under the name. Held dishes use normal ink. Keep the question name in each option answer. Take Lane P’s four requested examples.

Estimate about 95 production and 100 test lines added, with 110 production and 115 test lines removed. The following PRs cover the shared card shell, status captions, headings and header/menu, then actions and Undo, station views and Overview, held allergies, profile switching, device text size and dashboard wording.
