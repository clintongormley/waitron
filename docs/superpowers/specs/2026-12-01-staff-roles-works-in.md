# Staff roles list shows where each role works

On 1 December 2026 the owner said the Staff roles page "lacks a column saying where the role
applies". An Impeccable critique of the page scored it 24 out of 40, with "you have to remember
where a role works, or open each role" as its worst point. It is saved at
`.impeccable/critique/2026-12-01T10-05-32Z__ffing-src-dashboard-staff-roles-screen-ts-b1db19bb.md`
in the main checkout.

A role's **Works in** setting decides which roles Calendar's staffing editors offer in each
department and prep station (`roleWorksIn`, `packages/staffing/src/slots.ts`). The list shows only
Name and People, so a manager who finds a role missing on a department's rota cannot see why
without opening every role. A role saved as "Only in these places" with no place ticked is accepted
today (`staffRoleScope`, `packages/staffing/src/staff-roles.ts`), then appears in no staffing editor
at all, and looks like any other role in the list.

The owner chose every point below in this session against pictures of the real page with the
change drawn on it. Five issues are in scope; the owner chose "all five".

**Frames:** `~/waitron-campaign-shared/mockups/2026-12-01-staff-roles-works-in/`:

- `before-desktop.png`: the page today.
- `list-desktop.png` and `list-390.png`: the list with the new column, at desktop and phone width.
- `dialog-no-places.png`: the Add dialog refusing a role with no places.
- `mock.mjs` and `dialog.mjs`: the scripts that drew them.

Bartender, Cleaner and Runner in the list frames are pretend rows added to show three places, the
cut-off and "No places". The dialog frame leaves out the Places field's required star, which
decision 5 asks for.

**Code:** `packages/staffing/src/dashboard/staff-roles-screen.ts` (the list),
`staff-role-dialog.ts` (the dialog), `strings.ts` (English and Spanish wording),
`packages/staffing/src/staff-roles.ts` (the reads and the save rule), `routes.ts`, and
`dashboard/live-queries.ts`.

## 1. Decisions

1. **A Works in column, second, between Name and People.** Its heading is "Works in", the
   dialog's own label. The owner approved `list-desktop.png` as drawn.
   - A role that works everywhere reads **Everywhere**, painted `--wt-color-text-muted`, so the
     limited roles stand out.
   - A limited role lists its places by name, separated by commas: departments first, then prep
     stations, each in the order `listStaffingAreas` gives (the same order as the dialog's grouped
     list). Up to three names are shown, then "plus N more", worded like the People column's
     `staffing.role.holders_more`.
   - A department and a prep station can share a name. Only when two names in one cell are the same
     does each get its kind, through the existing `staffing.role.place_department` and
     `staffing.role.place_station` strings.
   - A limited role with no places reads **No places**, in the ordinary text colour. The owner
     declined the warning colour.
2. **The server sends the place names**, as it already sends holders' names. Each listed role
   gains its places' names in `listStaffRolesWithHolderNames`. The painters' read (`?holderNames=false`)
   does not need them. The `"staff-roles"` entry in `live-queries.ts`, which today names
   `staff_roles`, `person_staff_roles` and `persons`, also names the department and prep-station
   tables, so renaming or deleting a place updates the column live.
3. **A Works in filter** in the table's Filters panel, choosing several places at once. A role that
   works Everywhere matches every place, because it does work there. A role with no places matches
   none. (The owner was not asked about the Everywhere case; this spec decides it. Raise it if the
   build shows a reason to decide otherwise.)
4. **The table remembers its columns** (`viewKey`), and Works in and People can be hidden with the
   show-columns button. Name is always shown. On a phone the columns stay as on desktop and the
   table scrolls sideways (owner, choosing `list-390.png` as drawn over starting with People
   hidden on phones).
   **2026-12-12, A1920:** the phone part is replaced by the owner's answer of 7 Dec 2026, "Yes,
   every list (Recommended)": on a phone each role is one row, with Works in and People under its
   name. See [the plan](../plans/2026-12-12-n-a1920-roles-and-stations-phone.md).
5. **The dialog refuses a role with no places.** With "Only in these places" chosen and no place
   ticked, Places shows "Choose at least one place" under the field, the form's usual bottom
   message "Correct the highlighted fields to continue." appears, and Save stays disabled until a
   place is ticked or Everywhere is chosen (owner approved `dialog-no-places.png`). While
   "Only in these places" is chosen, Places carries the required star. When the message first
   appears follows design-system.md → Forms. A role already left with no places (its last place
   was deleted) opens with the same refusal, so any save must fix it.
   **2026-12-06, A1888:** Places still shows the error under its field. The short-form rule
   removes the generic bottom message. See [Forms](../../developers/design-system.md#forms).
   **2026-12-28, A2565:** A role whose last place was deleted still opens with Places red.
   The sentence under the empty field is gone (owner, “Yes, everywhere”, 09:54).
   See [Required](../../../DESIGN.md#inputs--fields).
6. **The server refuses an empty place list too**, on create and on edit, with its own error
   code (a name such as `staff_role.places_required`, declared in `packages/staffing/src/errors.ts`
   with English and Spanish wording). The dialog shows that refusal under Places as "Choose at
   least one place", not as the existing `staffing.role.areas_invalid` ("no longer available")
   wording. A role whose list becomes empty because a place was deleted keeps the empty list.
   Deleting a place must never widen a role to Everywhere.
7. **A click on a row opens the Edit dialog**, as Access roles, Devices, Device profiles and Units
   do (`rowClick`). Delete stays in the row menu, and so does Edit…. A read-only viewer's rows open
   nothing.
8. **The intro reads "The jobs your staff do, who can do each, and where."**, with its Spanish
   twin.
9. **The guide follows.** `apps/server/src/guide/en/staff.md` and its Spanish twin,
   section `{#staff-role-areas}`: say the list shows where each role works and can be filtered by
   place, and that a role limited to places needs at least one. Keep it to what changes what staff
   do.

## 2. For the builder

- Before adding the server refusal, find every path that writes a role's places: the routes,
  configuration import, provisioning, the demo seed and test fixtures. Each must either supply a
  place or Everywhere, or show where it deliberately keeps an empty list. Name in the PR what you
  checked.
- Wording goes in English and Spanish in `strings.ts`. The Spanish for "Everywhere" is already
  there as the dialog's option.
- Tests:
  - the column's four cases: Everywhere, one to three places, more than three, and no places;
  - the shared-name case;
  - the filter with an Everywhere role and a no-places role;
  - the dialog refusal, both new and for a role that already has no places;
  - the server's refusal code on create and edit;
  - a renamed department updating the column without a reload.
- The PR shows screenshots of the list at desktop and 390px in both themes, and of the dialog
  refusal, beside the frames above.
