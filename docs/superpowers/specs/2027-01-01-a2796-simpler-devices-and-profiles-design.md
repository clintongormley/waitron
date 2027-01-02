# A2796: simpler devices, profiles and hardware choices, and eight faults

2027-01-01. The owner reviewed **Devices, profiles and equipment** on the logic map the same day: **"Do it"** to all fifteen suggestions, and **"Every department"** for the Waiter profile.
They left no notes, and did not answer the refusals one by one, so those stay unless a part below names them.

## What was decided

1. A profile for a till, phone or tablet can serve **Every department**. Waiter starts with it. This keeps the owner's decision of 1 December (A1761: Waiter opens on the tables with every zone showing).
2. A default belt printer goes to a phone by the card reader's rule (owner, 7 October): a free default goes to the active device that had the old default, or to the only active device using the default.
3. A save sends only what was changed. What isn't sent stays as it is.
4. A device, or a profile, is saved whole or not at all, its card reader included.
5. Changing a till's profile on the Dashboard keeps every printer and card reader that the new profile lists, as on the till.
6. The box makes the whole copy of a profile. **Somebody who can't change card readers gets a copy that has them.**
7. Zones are refused only for a zone, or a profile, that the device no longer has. The last save wins.
8. A sticker tapped while nobody is signed in is ignored. Tests pin the opposite; no owner decision for it was found.
9. Hardware a profile can't use is not offered on the device.

Unchanged: who may take a printer or reader from whom; a reader that is taking a payment is never moved; a profile in use can't be deleted; every check on an incoming request that is the only one; the
15-second hardware read, which also carries the till's notices and its clock.

## Where the findings are

`~/workspace/.waitron-dev/claude/logic-map/simplify/devices/` on the owner's Mac: `work/found/box.json`, `devices.json`, `profiles.json` and `till.json`, one array each. `box[2]` is the third entry of
the first. Read them with `../show-findings.py <file>`. Lines are as of c49b1ae77e; the box's own files for this area had not changed by 0fdc4dddc0. The readers **ran nothing**. The builder opens every place
again and says in the pull request what differed.

Where this says "run", it was, with a control: `probe-profiles.test.ts` and `probe-devices.test.ts` (copy into `apps/server/src`) or `probe-checkin.test.ts` (copy into `packages/db/src`). Case 7 of
`probe-devices` proves nothing: even its control printed nothing, because that database has no change feed. Use `probe-checkin` for part 1.

## Rules for every pull request

- Small, and each stands on its own. Existing assertions stay, except those for behaviour removed here.
- A fault gets a failing test first. If that test passes, there is nothing to fix. This matters most for the ones marked "read only".
- Never delete the only check on an incoming request.
- User guides, `docs/design/` and the recorded decisions change with the behaviour, in every language.

## 1. A device that checks in doesn't make the others reload

**As built, 2 January 2027.** Check-ins and battery reports send `devices.seen`, heard only by the Dashboard's `listDevices`. The finding below ("Run: …") describes the code before this.

Run: saving the last-seen time, or the battery, sends the same `devices` change as a new name. Every till, phone and kitchen screen then reads its tables, orders, menus and hardware again (`box[0]`).

Give `devices` a quiet message of its own, as `dining_tables` has in `packages/db/src/classification.ts`: `last_seen_at`, `battery_level`, `battery_charging` and `battery_reported_at`.
The Devices page listens to it. Before choosing who else does, check each read that decides whether a screen is dark (`station-outputs-down.ts`): a screen that comes back sends a change today.
Test both ways: a check-in reaches the Devices page and no till read; a new name still reaches both. Count the reads per minute before and after, with ten devices.

## 2. Every department

Run: on a new venue, every save of Waiter is refused `device_profile.access_invalid`, a new name included, and so is Duplicate. Counter and Kitchen work. The demo venue hides it, because its Waiter has a
department (`profiles[0]`).

- The box: `departmentId: null` means every department for a till, phone or tablet, and `setProfileServiceScope` accepts it. A new profile that leaves the field out is still refused, and so is a starting zone or a list of
  zones without a department.
- The form: **Every department** is the first choice under Department. Zones and Starting zone are not drawn with it, and both are saved empty. It can be chosen for any till, phone or tablet profile, and changed
  back.
- The list says "Every department" under Where it serves. "Department unavailable" stays for a department that isn't there.
- Duplicate copies it.
- A new profile still starts with no choice made, and Save asks for one. Nobody gets every department by leaving the field alone.

**The choice, the form without its two fields and the list wait for a drawing the owner approves.** The box's half doesn't.

## 3. One set of rules for who has what

Full review. This is the core, and parts 4, 5 and 8 build on it.

- Put the shared rules for printers and card readers in one place without a database (`box[2]`): what a device has now, and what changes hands. Each package reads its rows and writes the answer. Leave the
  payment rule outside it: a reader that is taking a payment is kept.
- **The belt printer** (run): with a fixed printer or a card reader as the default, the phone has it at once; with a belt printer it has none until somebody picks it (`box[3]`). It follows decision 2. The same
  when a default printer is marked as a belt printer. On the till, Inherit then names a free printer and takes it, as it does for a reader (`till[6]`, `till[7]`).
- Edit on the Dashboard shows what the device really has, from the box's answer, not what the default would be (`devices[4]`, read only).
- A kitchen profile is saved with no printers, and nothing asks again (`box[6]`).
- One check of a profile's printers, in the store. **The route's copy is the only one that refuses a deleted office printer**, so move that first (`profiles[14]`, `box[7]`).
- One reading for each request: the hardware read, the card reader and the profile (`box[4]`, `box[18]`, `box[20]`, `till[15]`), and the shared "still signed in" check in both places that write it out
  (`box[15]`). Show the number of statements for one hardware read before and after.

## 4. One save, with only what changed

After part 3.

- **One rule for every printer, prep station and list:** sent only if it was changed; absent leaves it alone (`devices[2]`, `profiles[5]`). Run: a receipt printer deleted while a profile is open makes even
  a new name fail with `printer.not_found`. Read only: renaming a till puts back the receipt printer that a waiter replaced meanwhile.
- **The card reader goes in the same request**, for a device and for a profile (`devices[0]`, `profiles[1]`), and nothing is saved unless all of it is. Keep both checks that the reader's own routes make
  when a reader is sent: the card reader permission and `requireEconomicWrite`. Without a reader in the request, neither is asked.
  Then the second list of unsaved changes goes, and so do the separate routes and the read of a device's own reader (`devices[1]`, `box[11]`). Search for other callers first.
- The Dashboard picks a printer through the same function as the till (`box[1]`). An unchanged choice is skipped, because a listed printer that has been switched off stays chosen.
- **Changing the profile keeps what the new one lists** (`devices[3]`, read only). The window shows that before Save.
- **A prep station filter must not empty the list** when the stations couldn't be read (`profiles[8]`, read only).

Test two faults in one request. The order of refusals may change, and only there.

## 5. The box makes the copy

After part 4. `POST /device-profiles/:id/copy` takes only the name and copies everything in one go: settings, printers, zones, staff roles, kitchen screens and card readers (`profiles[2]`, `box[19]`).
Run: a kitchen profile whose only prep station was deleted can't be duplicated, though one whose only zone was can. Copy what is stored, without the checks meant for a person's choice (`profiles[9]`).
A printer that is switched off is copied too. Say so in a test.

## 6. Zones

Run: renaming a zone while a waiter has Zones open refuses the save with "These zone choices changed."

- The save no longer sends or compares the mark of everything about the profile (`box[13]`, `till[14]`). Refused: a different profile, and a zone the profile doesn't have. The till may keep the mark in the answer to see
  that something changed.
- The till doesn't read the zones again after a good save (`till[2]`, read only).
- "This zone can't be hidden while this order is in progress." is said only when an order is in the way. A payment that is still being sent gives its own sentence, or the save waits for it (`till[12]`, read only).

## 7. Hardware on the till

- **Only what the profile can use** (`till[4]`, `devices[6]`). Run, on the box: a phone that can't take cards takes the reader from a waiter who can. One table of what each piece of hardware needs, for Hardware, Pay
  and the Dashboard. The box refuses such a choice too. A device that already has the reader keeps it until somebody takes it, as today: the owner was not asked to change that. A till that doesn't know its permissions yet hides nothing.
- **Ignore a sticker while nobody is signed in** (`till[13]`).
- Hardware and Switch profile open at once with what the till has, and refresh (`till[10]`). A list that changes under an open window drops only a pick that is gone.
- A reader that is taking a payment is greyed out in Hardware, as in Pay (`till[5]`). The box's refusal stays.
- The Settings button on a till with no zones goes, with its window (`till[9]`). Check that both things are under More on that till.
- One reading of the hardware at sign-in and at a profile switch (`till[3]`), one piece of code for stickers (`till[1]`), and `till[8]` and `till[11]`.

Leave the older Pay window's reader and printer row (`till[0]`): it belongs to **Take a payment on a bill**, which the owner has not reviewed.

## 8. The Dashboard pages

After part 4, because they share files.

- Edit a profile opens from the row on the page, as Devices, Printers and Prep stations do (`profiles[3]`). Change "Devices and profiles" under "Couldn't load" in `docs/design/dashboard-devices.md` to match.
- **A printer or reader that is switched off is marked in the Devices list**, wide and on a phone (`devices[5]`). Use the words Edit already uses (`printerChoiceDetail`). **This waits for a drawing**, the same one as part 2.
- A link to one device opens it as soon as the devices are read (`devices[7]`).
- The profile page keeps its form in one piece, as the others do (`profiles[4]`), and no longer remembers an order nobody can change (`profiles[6]`). Card readers stay in name order.
- The smaller ones marked SAME: `profiles[7]`, `[10]` to `[13]`, and `devices[8]`, `[9]`, `[13]`, `[14]`, `[17]`.

## 9. What can't happen

Last. Some of it touches files that parts 3 to 8 change.

- The Devices filters for "Profile deleted" and for no profile, and the fields behind them (`devices[10]`, `box[10]`). Keep "Profile deleted" on a device that asks to come back: it can happen there.
- "Its request to come back" in Delete (`box[9]`). Run: a second Delete in another tab succeeds and throws that request away. It is refused `device.not_found`, and the request stays.
- `devices.deleted_at` (`box[8]`): Delete never sets it. One place does, a stand-in row for a refund taken over from another box (`collection-return.ts`). Prove that the refund still returns without it.
- `printers.held_at` and `devices.invoice_revision`, and the code nothing calls (`box[17]`, `box[16]`, `devices[12]`).
- A deleted profile keeps its card readers, so deleting one of those readers names a profile that's gone (`box[12]`). The owner was not shown this one; it is a plain fault, and two lines.

**Three columns go, so test venues are reset once.** Put them in one pull request, and share A2774's, A2775's, A2780's or A2788's reset if it has not landed.

## Left alone, because the owner was not asked

Reading the card readers again after a refused save (`profiles[15]`); Save on a new profile before the departments arrive (`profiles[16]`); hiding the reader from somebody without the permission
(`devices[11]`); one sentence for a sticker with no use (`till[16]`); the demo list of devices at a start (`till[19]`).

## Who lands it

Nothing here decides or files tax. Parts 3, 4, 7 and 9 get full review: who can take money, permissions, two devices wanting one thing, and the database's columns. **For the owner before landing:** the drawing for parts 2 and 8,
then pictures of both as built.

## Order

1 at any time, in any lane, and first if one is free: it helps every till. 3, then 4, then 5 and 8, in one lane. 2's box half at any time before 5. 6 and 7 in another lane; 7's table of what
hardware needs comes after 3. 9 last.

A2769's remaining parts also touch zones and prep stations, A2774 how the print agent sends, and A2780 the cash drawer's permission: check each before starting.

Put each merged commit in the watcher's done note. The logic map counts code as simplified from those commits.
