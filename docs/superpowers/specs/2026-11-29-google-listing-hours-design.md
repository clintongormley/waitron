# Send each venue's opening hours to its Google listings

Status: approved by the owner on 2026-11-29. Backlog entry A1512. Not needed for go-live
(owner, 2026-11-29: "this doesn't have to be ready for go live, we can add it later").

## 1. Why

Waitron already holds every department's opening hours in Calendar: a weekly timetable for each
season, plus special days that change a date's hours or close it. Today a venue owner who wants
Google Maps to show the right hours must type them again into Google, and keep doing so every time a
season or a holiday changes them. The owner's aim, from the backlog entry of 2026-11-11: the hours
and closures kept in Waitron update the venue's Google listing, **so Google Maps never shows a closed
venue as open.**

Success: an owner links their Google listing once, and from then on every change they make in
Calendar reaches Google Maps by itself, including closures planned for months ahead.

## 2. Decisions (owner, 2026-11-29)

1. **Which departments feed which listing is the venue's choice.** One venue may have a single
   listing for the whole venue; another may have a listing per department, for one or more of its
   departments.
2. **A listing is linked either to the whole venue or to one department.**
   - Linked to the whole venue, the listing shows the venue open whenever **any** department is
     open.
   - Linked to a department, it shows **only that department's** hours.
3. **One timetable per listing.** Google's extra named timetables (its "more hours") are not used.
   The owner has never seen a listing show one schedule per department on Maps, and a single
   timetable is simpler.
4. **Approved as proposed** ("yes to all"):
   - Venue links and department links can be mixed, such as one listing for the whole building and
     another for the deli alone.
   - Zone closures do not count: a shut terrace does not make its department closed.
   - Google's usual week is the current season's week. For a window of coming months, every date
     whose hours differ from that week is sent to Google as a dated exception. That covers special
     days, closures and the first weeks of the next season. When a season starts, its week becomes
     the usual week.
   - Waitron sends whenever hours change, and checks once a day. If Google refuses a change,
     managers get an alert. A sale never waits on Google.
   - **Waitron overwrites hours changed directly in Google.** The hours are kept in one place, and
     the screen says that changes made in Google will be replaced.
5. **A listing whose season has no open hours is marked "Temporarily closed" in Google** for that
   season, and the mark is cleared when a season with open hours starts (owner, 2026-11-29,
   choosing this over sending the closed season as dated closures). For example, a beach bar shut
   from November to March shows Google's "Temporarily closed" banner through the winter.
6. **Waitron Cloud does everything that faces Google** (approach A in §5).
7. **It is a level 2 (Connected) paid feature.** Levels are defined by Cloud's billing design
   (`waitron-cloud/docs/superpowers/specs/2026-10-29-cloud-billing-design.md` §2): level 2 is
   per venue, at about €10 a month, and "a lapsed level 2 venue keeps selling".

## 3. Goals, non-goals and anti-goals

**Goals**

- An owner connects a Google account from the dashboard, sees the Google listings that account
  manages, and links each one to the whole venue or to one department.
- Each linked listing's usual week and dated exceptions follow Calendar without anyone retyping
  them.
- A failure to update Google is seen by a manager, in words that say what to do.

**Non-goals**

- Google's extra named timetables (decision 3).
- Any listing field other than its hours and its "temporarily closed" mark (decision 5): name,
  phone, address, photos, menus, posts, reviews, "permanently closed".
- Reading hours from Google into Waitron.
- Creating or verifying a Google listing. The owner does that in Google.
- Other channels (Apple Maps, TripAdvisor and the like). The architecture's sub-project 19 names
  them; they are not part of this design.
- Prep-station hours and the "Last orders" times. Only department hours count.
- A way for someone running their own box without Waitron Cloud to use their own Google app
  (approach C in §5). It could be added later.

**Anti-goals: these would make it a failure even if it worked**

- Google Maps shows the venue or a department as open while Calendar has it closed.
- A sale, a payment or any till action waits on Google or on Waitron Cloud.
- A Google secret or Google permission is kept on the box, where it would reach its backups.
- Waitron changes a listing field other than its hours and its "temporarily closed" mark, or
  sets that mark for anything but a season with no open hours.

## 4. Constraints

**Google must approve Waitron's Google project before anything can be sent.** Google's
prerequisites page (developers.google.com/my-business/content/prereqs, last updated 2026-08-28)
requires that every applicant "Manage a Google Business Profile that is verified and active for 60+
days. This GBP can be the applicant's own office or headquarters or it could belong to one of the
clients they manage", and "Have a website representing the business listed on the GBP". The
request is made through Google's contact form ("Application for Basic API Access") from an email
address that is an owner or manager of that listing. An unapproved project's quota is "0 QPM"; an
approved one gets "300 QPM". The approval is for **Waitron's one project**, not per venue or per
listing.

**Google probably also reviews the sign-in screen.** Several third-party guides say the access this
needs (`https://www.googleapis.com/auth/business.manage`) is one Google classes as "sensitive", so
an app open to the public has to pass Google's app verification: a privacy policy, a demo video,
possibly days to weeks of review. Until then only test accounts added by hand can sign in. Sources:
[Unified.to](https://docs.unified.to/guides/how_to_set_up_google_business_profile_api_access_and_get_oauth_2_credentials),
[ReviewPanel](https://www.reviewpanel.dev/blog/register-gbp-api),
[Google's general verification page](https://developers.google.com/apps-script/guides/client-verification).
None of these is Google's own documentation for this access, so treat this as unconfirmed until the
application is made.

**Each owner gives permission once, and verifies their own listings in Google.** Google's OAuth
setup page (developers.google.com/my-business/content/oauth-setup) describes the "merchant consent
dialog" that the owner accepts, after which Google emails them a notice and the app may act for
them until they remove its access in their Google account. Merchants handle "initial sign-in,
acknowledging the consent dialog, and handling ownership claims" themselves. Waitron can only
update listings the connected Google account owns or manages.

**How Google holds hours.** In Google's location record
(developers.google.com/my-business/reference/businessinformation/rest/v1/locations):

- `regularHours`: "Operating hours for the business", one weekly timetable.
- `specialHours`: "Special hours for the business. This typically includes holiday hours, and
  other times outside of regular operating hours. These override regular business hours. This
  field cannot be set without regular hours."
- The weekly timetable's `periods` are marked "Required", so Google's usual week cannot be "closed
  every day" (found by the design's reviewer, not yet tried against Google).
- `openInfo.status` (developers.google.com/my-business/reference/businessinformation/rest/v1/accounts.locations):
  "Indicates whether or not the Location is currently open for business. All locations are open by
  default, unless updated to be closed." One value is `CLOSED_TEMPORARILY`, "the location has been
  temporarily closed". The same record has `canReopen`, output only: "Indicates whether this
  business is eligible for re-open". What makes a listing not eligible is not stated, so clearing
  the mark has to be tried against Google (§8, call 8).

**The box always dials out to Waitron Cloud, and Cloud holds the keys for outside services.**
Address lookup, translation and email already work this way: the box sends a signed request over
its Cloud connection (`apps/server/src/cloud-translation.ts`, `MachineServiceAction`;
`apps/server/src/cloud-address-lookup.ts`), and Cloud calls the provider with keys only it holds.
Box owners have no terminal (they cannot register a Google app or edit the box's settings file),
which is why the box's existing Google login (`WAITRON_GOOGLE_CLIENT_ID`, an app registered by
whoever runs the box) is no model here.

**Waitron's hours model.** `resolveDepartmentsDays` (`packages/venue-service/src/day-resolver.ts`)
gives each department's opening ranges for each business day: the season's week, with a special
day's paint laid over it, or nothing when the special day closes it all day. A business day can
start at a time other than midnight and can run past midnight; Calendar already joins periods that
touch ("09:00–00:00 means continuous opening", the Opening hours guide).

## 5. Approaches

- **A. Waitron Cloud does everything that faces Google. Chosen** (owner, 2026-11-29). The owner signs
  in to Google through Cloud; Cloud keeps the Google permission and holds Waitron's one approved
  Google app. The box works out each listing's hours and sends them to Cloud, which passes them to
  Google. The box never holds a Google secret, and the pattern is the one address lookup already
  uses. Cost: it needs the box connected to Cloud, and part of the work is in the Cloud repository.
- **B. Cloud handles only the sign-in, and the box calls Google itself.** Not chosen. The box would
  hold the owner's Google permission, which would reach its backups. Google's short-lived access passes
  are renewed with the app's secret, which only Cloud may hold, so the box would still depend on
  Cloud about hourly: the same dependence on Cloud, plus a secret on every box.
- **C. The box does everything with its own Google app.** Not chosen. Only someone running their own
  box could do it, and each would need Google's approval (a listing active 60 days, a website). It
  can be added later for them without changing the box's side of A.

## 6. The design

### 6.1 What the owner sees

A **Google listings** page in the dashboard (placement: §8, call 1). It shows one of four states:

- **Needs level 2.** The venue is not on level 2: a short line saying what the feature does and
  that it comes with level 2, with the way to upgrade.
- **Not connected.** A **Connect Google account** button. It opens Google's sign-in through
  Waitron Cloud; the person chooses their Google account and accepts Google's permission screen,
  then lands back on this page.
- **Connected.** The Google account's address, a **Disconnect** button, and a table of the
  listings that account manages: each row shows the listing's name and address, and a **Sends**
  choice: *Not linked*, *Whole venue*, or one of the venue's departments. Each linked row also shows
  when Google was last updated and whether that worked. A line above the table says: hours are
  kept in Waitron's Calendar, and changes made in Google will be replaced.
- **Connection lost.** Google no longer accepts the permission (the owner removed it in their
  Google account, or changed their password, or Google withdrew it): a line saying so and a
  **Reconnect** button. The links are kept and resume after reconnecting.

Disconnecting stops all sending and forgets the links. It leaves the listings' hours in Google as
they last were.

A department that is deleted drops its links, and the row returns to *Not linked* (§8, call 6).
(Departments cannot be switched off: `departments.active` becomes false only on deletion,
`packages/venue-service/src/service-delete.ts`.)

### 6.2 Working out a listing's hours

For each linked listing, the box works out:

1. **The days it covers**: for a department link, that department's resolved days; for a venue
   link, every department's resolved days joined together, so a moment counts as open when
   any department is open then. Ranges that touch or overlap are joined. Zone closures are ignored.
2. **The usual week**: the current season's week for that department (or, for a venue link, the
   join of every department's season week), laid out as seven days.
3. **Dated exceptions**: for each date in the window (§8, call 3), the date's actual hours are
   compared with the usual week's hours for that weekday. A date that differs is sent as an
   exception: closed, or open for its own ranges. Special days, all-day closures and the first
   weeks of the next season all come out of this one comparison.

Hours are sent as the venue's wall-clock times. A range that crosses midnight is sent as Google
expects, opening on one day and closing on the next. Days are Google's calendar days, not Waitron's
business days: a business day running 20:00–02:00 opens on its own date and closes on the next.

On the day a season starts, its week becomes the usual week, and the exceptions are worked out
again from it.

**A season with no open hours** (decision 5). Google's usual week must have at least one open
period, so it cannot carry a closed season. For a listing whose current season has no open hours
(for a venue link: no department has any):

- From the first day of that season, Waitron marks the listing "Temporarily closed"
  (`openInfo.status`), and on the first day of the next season with open hours it marks it open
  again.
- While the mark stands, Google's usual week is the next season with open hours, so the listing is
  right the moment the mark is cleared. Dated exceptions are worked out against that week as usual.
- Before the closed season starts, its dates inside the window come out of the normal comparison
  as dated closures, so someone checking Maps for a date in the coming closure already sees it
  closed.
- A run of special days that closes the venue is not a closed season, and stays dated closures
  (§8, call 9).

### 6.3 When the box sends

- **When hours change**: after any saved change to seasons, special days, department hours, a
  department being added or deleted, the business-day start, or a listing's link. Saves made close
  together are gathered into one send a short while after the last of them.
- **Once a day**, so the window moves forward and a season change takes effect, and so any change
  made in Google is replaced. The daily check reads the hours Google currently shows for the
  listing (Google's `getGoogleUpdated`) and updates only when they differ from what Waitron would
  send.

Google's limits shape this (developers.google.com/my-business/content/limits, last updated
2026-08-28): "Edits: 10 per minute per Google Business Profile (cannot be increased)" and "Update
Location requests: 10000 QPD" across Waitron's whole Google project, besides 300 requests a minute.
Updating every listing every day regardless would cap Waitron below 10,000 linked listings, which is
why the daily check updates only on a difference.
- Sending is a background job on the box's job runner (`apps/server/src/job-catalogue.ts`), never
  inside a save's request or on a sale's path. A save does not wait for Google.

The box sends each listing's full set of hours, the usual week plus every exception in the window,
so a send replaces both of Google's hours fields whole. Nothing else on the listing is touched.

### 6.4 The route to Google, through Cloud

- **Connecting.** The dashboard asks the box to start a connection; the box asks Cloud over its
  signed connection; Cloud runs Google's sign-in with Waitron's Google app, asking for offline
  access to Business Profile, and keeps the resulting permission, tied to that venue. The box keeps
  only what it needs to show the page: that the venue is connected, and the account's address.
- **Listing the listings.** The box asks Cloud for the listings the connected account manages;
  Cloud asks Google and returns each listing's Google id, name and address.
- **Sending.** The box sends Cloud a listing's id, its hours and whether it is temporarily closed;
  Cloud updates that listing's `regularHours`, `specialHours` and `openInfo.status` in Google and answers with Google's result, which the box shows
  and, on a refusal, raises as an alert.
- **Disconnecting.** The box tells Cloud, which withdraws the permission at Google and deletes it.
  Disconnecting is always allowed, whatever the venue's level.
- **Level check.** Cloud refuses connecting, listing and sending for a venue not on level 2, and the
  box shows **Needs level 2**. When a venue drops to level 1, Cloud withdraws the Google permission
  and deletes it, as the billing design's downgrade rule clears a venue's paid services
  (`waitron-cloud/docs/superpowers/specs/2026-10-17-test-cloud-free-paid-design.md`, "Configuration,
  races and downgrades", which `2026-10-29-cloud-billing-design.md` §2 carries over to
  production). The box keeps its links, so after upgrading again the owner reconnects and sending
  resumes (§8, call 5).
- **One venue per listing.** Cloud refuses to link a listing another venue already links, saying it
  is linked elsewhere, so two venues never overwrite each other's hours.
- **Only production reaches real listings.** Waitron's approved Google project is used only by the
  production Cloud, for production installations. Test Cloud uses its own Google project in
  Google's testing mode, with test accounts, so a development or preproduction box built from a
  real venue's data can never overwrite that venue's real listing.

### 6.5 Alerts

One alert, raised when a send to Google fails for a reason a person can act on, and cleared by the
next send that works: Google no longer accepts the permission (reconnect), the listing is gone or
no longer managed by that account (relink), or Google refused the hours (shown in Google's words
where it gives them). A failure that is likely to pass by itself, such as Cloud or Google
unreachable, is retried by the next send and raises the alert only after a day without success. A
recorded incident code needs an area claim and English and Spanish wording (the
`scripts/alert-codes.test.ts` rule).

### 6.6 Before any of this can run (owner's steps, in Google)

1. Create the Google Cloud project for Waitron Cloud.
2. Apply for Business Profile API access ("Application for Basic API Access") from an email address
   that manages a listing verified and active for 60 days or more, with a website listed. El
   Santet's listing, if the owner manages it, together with its website or waitron.io, may qualify.
3. Configure the permission screen (app name, logo, waitron.io, privacy policy and terms links)
   and, if Google requires it, apply for its verification.
4. Until verification passes, add the trial venue's Google account as a test user.

These take Google's review time, so they can start long before the build.

## 7. Where the work lives

- **This repository (the box):** working out the hours (§6.2), the Google listings page (§6.1),
  storing the links, the send job (§6.3), the Cloud requests on the box's side (§6.4), the alert
  (§6.5), the guide page in English and Spanish.
- **Waitron Cloud:** the Google app and its secret, the sign-in and its return page, keeping and
  withdrawing each venue's Google permission, listing the listings, updating hours, the level 2
  check.

## 8. Calls made in writing this up (correct any of them)

1. **Placement.** The Google listings page sits in the dashboard's Venue setup group, next to
   Calendar, and Calendar shows a one-line link to it ("Google Maps: 2 listings follow these
   hours"). Its look is drawn as a mock-up before the build, as the house's screens are.
2. **Who may connect and link.** Whoever may change opening hours in Calendar.
3. **The window for dated exceptions** is the next 12 months, unless Google limits how many dated
   exceptions a listing may hold, in which case it is as far as that limit allows.
4. **Success means Google accepted the hours.** Google may show different hours on Maps (its own
   edits, or suggestions from the public). The daily check (§6.3) reads what Google shows and
   sends again when it differs; the page does not track Google's review of each change.
5. **Dropping below level 2 withdraws the Google permission** (following the billing design's
   downgrade rule) but keeps the box's links. The listings keep the hours they last had; after
   upgrading, the owner reconnects.
6. **A department's link goes when the department is deleted.** The listing then stops being
   updated, and the page shows it as *Not linked* so the owner can link it elsewhere.
7. **One venue per listing, and only production reaches real listings** (§6.4).
8. **Building waits for Google's approval of the project** (§6.6, step 2). Several behaviours can
   only be checked against real Google: how a dated exception overrides a usual-week range that
   runs past midnight, whether a listing has a limit on dated exceptions (call 3), and whether a
   listing Waitron marked "Temporarily closed" can always be marked open again (`canReopen`). Building against a stand-in first would mean
   rework.
9. **Only a season with no open hours sets the "Temporarily closed" mark.** A closure painted as
   special days, however long, is sent as dated closures.

## 9. Left to the builder

- Whether the box's side is a new module or part of venue-service, within the house's module
  rules (a new product domain is a module; generic code never learns it exists).
- How the links are stored (a module's configuration is one settings document; a link is to a
  Google listing id and to the venue or a department id).
- How a send avoids repeating itself when nothing changed, within Google's 300 requests a minute
  across every venue.
- The exact form of the Cloud requests, following the existing `MachineServiceAction` pattern.
- How a business-day range that crosses midnight, or a date with no season, is turned into
  Google's fields, within §6.2.
