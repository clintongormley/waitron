# Connect a venue to Waitron Cloud

> 7 November 2026: the owner asked for A951-S on a new branch. The earlier A951 native-protocol
> build and its admission gates below belong to the parked branch. Use the [simple staff tunnel
> runtime](../../deploy/tunnel/README.md) for A951-S; this historical material adds no build steps to it.


The Cloud services screen in System connects this installation to a legal
business in Cloud. You need a local manager with `system.manage` and
a Cloud account with permission to register venues for that business.

If the screen offers **Sign in to Waitron Cloud**, choose it and sign in. See
[Sign in to Cloud from a Prepare box](#sign-in-to-cloud-from-a-prepare-box). If it offers
**Connect to Cloud**, pair by code as follows.

Choose **Connect to Cloud**, then **Open Cloud**, and sign in. If Cloud asks for the
code, enter the one shown locally. Then approve the business in Cloud. Return to Waitron, choose **Check connection**, check
the business, then choose **Connect this venue**. On a live box that takes over
from a Preparation box, the page says above the buttons what the press ends. The server checks
your local permission and its primary role again before signing the final request.

If another box is still registered for the venue, Cloud refuses that final request with
`registration_conflict` and the box reports `cloud.registration_conflict`: “Waitron Cloud says
another box is still connected for this venue.” The approved request stays saved, so **Check
connection** and **Connect this venue** can both be used again until the request expires.

Connected means the installation is registered. Remote access and backups remain
unconfigured until provisioned. Local remote-access operator setup is implemented;
managed backup setup follows separately. The screen shows configuration
and observed health separately; a five-minute-old observation reads Health unknown.
No account or Cloud call is
added to the sale path.

## Finishing a signed switch to Live

On a connected Preparation box, Go live asks Cloud to start the switch while practice
can still sell. It checks the signed status before it stops practice. You need the built-in
Administrator role when you press Go live and again at shutdown. The box also
checks the registration and expiry again at shutdown.

If Cloud refuses the start, Go live fails and practice carries on. Silence, a 5xx, 408 or 429
answer, or one the box cannot read counts as not reaching Cloud. If Cloud refuses the tunnel key
with `placement_conflict`, the box reads the connection again. If Cloud then shows no tunnel key
for it and the box has not recorded that the plan lacks remote access, it asks the tunnel service
for a new key, which **Start again** sends. It keeps its key in every other case.

Live gets a new signing key. Its `cloud/connection.json` holds the pending request
and the existing tunnel public key. If Live fails to open and you go back to
Preparation, the box restores the original connection. The server tests
`go-live-swap.boot.test.ts` and `cloud-client-go-live.test.ts` cover recovery
on the box and completion with a test Cloud service.

With `goLive.automatic` set, the primary asks for signed status before it
confirms the saved organisation and business. If Cloud already registered the box, the
job uses that reply. During Go live, the box accepts a different business only in the completed automatic
registration. The organisation can change with the business. A browser-approved import has no automatic flag.

On the main box, **Cloud services** shows **Connecting to Waitron Cloud** while
the job tries each minute. You can keep selling. If the request is missing or a key
conflicts, the job checks status only. The card says the connection wasn’t completed.
**Start again** asks for a fresh tunnel key and then starts a request for browser approval.

If the business has a pending transfer offer, the plan belongs to another
business or the account has no active owner, **Open Waitron Cloud** opens your
account. If Waitron Cloud cannot store your backups, the card offers only
**Try again**. In each case, **Try again** checks the same request immediately.
The job retries each minute.

After ten minutes and at least three failures, the bell opens **Cloud services**.
A successful pass clears the alert.

## Submit the box's tunnel key

Use the WireGuard container to carry remote traffic to the box. The old in-process TCP relay package
`@waitron/tunnel` and its `WAITRON_TUNNEL_RELAY_URL`, `WAITRON_TUNNEL_BOX_ID`,
`WAITRON_TUNNEL_TOKEN` and `WAITRON_TUNNEL_POOL_SIZE` settings are retired. Remove those
settings from your environment; boot no longer reads them. `WAITRON_TUNNEL_CONTROL_DIR`
still selects the WireGuard container's control directory.

The staff entrance carries dashboard requests and Cloud's `GET /public/availability` check
only. Joining a spare box does not use it: a new box asks to join at the main box's own
address, which the person types on its setup page. A staff connection does not enable the parked cloud-standby work.

Box Compose sets `WAITRON_TUNNEL_CONTROL_DIR` to the tunnel container's shared control directory.
The container saves its private key before publishing `public-key`. On a connected installation with remote access on, the primary Cloud worker and **Refresh
status** read that public file and submit it through the signed `tunnel-provision` action after a successful connection
refresh. That refresh renews the lease when needed and otherwise reads configuration. The directory is
optional, and an absent public-key file leaves provisioning alone. On a production box the switch
starts off. Turn it on at the pilot box when Cloud can assign its route.

Cloud chooses the cell and port for an eligible venue. A 200 reply can still say `unconfigured`.
An allocated peer says `provisioning` while the box and Cloud bring the route up. The configuration
writer and runtime apply the returned placement separately.

A lost reply is retried with the same saved key and a fresh request identifier. A
`placement_conflict` refusal is remembered in `cloud/connection.json` as `tunnelConflict: true`, so
neither the minute's job nor a restart submits again. Pressing **Refresh status** asks the
container for a fresh key and submits it once. If Cloud refuses that key too, the conflict is saved
again. If the container publishes no key within eight seconds, the press reports the conflict and
submits nothing. The box checks the person's permission and its own primary role again before asking
for the key and before submitting it. A press with no saved conflict keeps the container's key. A
public key file the box cannot read reports `cloud.tunnel_unavailable` and asks for no new key. A
later configuration that already matches the saved key needs no new submission, including while its
service reports a failure. A tunnel refusal leaves the successful Cloud control read available to the other services. A `remote_plan_required`
refusal appears when you open **Cloud services** and tells you to start the venue’s free trial in
Waitron Cloud Billing. After that, choose **Refresh status** to try again immediately.

You can still choose **Stop Cloud access**. This revokes the current registration; it does not
repair the conflicting placement or replace the container key. **Connect again** afterwards asks the
tunnel program for a fresh key, even when the old key file cannot be read. A bad public-key file is
reported separately from an unreadable saved Cloud connection.

## Refresh or stop Cloud access

While safe mode holds Cloud off, the primary box sends a separate renewal once a minute to check for a takeover.
It names the saved spare, as an ordinary renewal does. It does not save that lease or change the pending request.

In normal operation, the connected primary server checks Cloud once a minute. The server obtains a signed
one-hour access lease and renews it with ten minutes left. Every request also uses
the installation private key; copying a lease does not grant access. Background work
never extends your management login. Choose **Refresh status** to check immediately.

A Cloud outage keeps the last known configuration and shows that status is unavailable.
The startup replacement check sends a separate renewal without changing the saved lease or pending request. Regular pending requests are saved before sending, so a restart can recover a renewal or stop
request whose response was lost. Outside a Cloud Demo, a revoked installation gets a new identity
only when someone chooses **Connect again** on the primary. That
rechecks the person's permission, the primary role and the sign-in confirmation, sets aside a
completed reconnection record, asks the tunnel program for a fresh tunnel key, and checks again. It
then pairs with a new key and request. A production box keeps its Cloud venue id and names it in the
request. A test or Demo box forgets the id and names no venue, so Cloud adds the box as a new venue.
A Prepare box that can sign in makes the new key and waits for **Sign in to Waitron Cloud** instead
of pairing by code. Remote access stays off if it was off; on a production box it starts off either
way.

For a Live restore, prepare and reissue append the signed membership list to the signed request
when available. Status keeps nine elements. After the owner confirms the restore, Cloud can return
that list as `replacementChart` on a revoked reply to the previous registration
([Cloud contract](https://github.com/waitron-io/waitron-cloud/blob/ed82f4a67fade51c423fae8519c5b7f7bfc286cc/docs/waitron-integration-contract.md#L552-L558)).
The [replacement check](conventions-data.md#a-solo-box-stays-stopped-when-it-verifies-a-replacement)
uses the list. The flag alone only changes the Cloud notice.

A main box that is connected to Cloud and has a tunnel folder asks its paired spare for the public keys
the spare would use, and names them in its renewal, on a practice or a Live box alike. It does so, and
offers its connection in a planned handover, only while access from outside is on or Cloud lists
`remote_access` as `unconfigured`. The new box turns access on unless Cloud answers `unconfigured`. If
access was turned on and later off, you use **Connect to Cloud** on the new box. If the main box holds a
spare, turning access off or on sends a renewal at once, without waiting for the answer: off names
none, on names the spare. If Cloud cannot be reached at that moment, the next renewal tells it, tried
about once a minute. If the main box fails before Cloud has the renewal for off, the connection still
moves and access is on. A spare that joined while access was off is named at the first ordinary renewal
after access is turned on, up to about 50 minutes later. After an emergency takeover
the spare sends Cloud the new signed list with those keys and saves the connection Cloud gives it. Cloud
then returns that list as `emergencyChart` on a revoked reply to the old main box, which
[stops](conventions-data.md#a-main-box-stops-on-its-spares-list-from-cloud) if the list passes
its checks. If it does not, the box keeps selling and its Cloud access ends.

When another box has connected in a production box's place, Cloud answers the replaced box's
`renew`, `configuration`, `report` and `revoke` requests with `403 revoked` and `wentLive: true`,
except that a repeated `revoke` gets the reply Cloud saved the first time, which does not say that
the box was replaced. The box saves `wentLive` as `replaced`, and **Cloud services** and the bell say
it. **Connect again** then opens a window first; only its red button sends the request, which the
Cloud owner still has to approve. The other box keeps its Cloud access after the approval, and loses
it when this box finishes connecting with **Connect this venue**. Cloud's other requests answer a
plain `revoked`. After one of those, a production box only drops its lease, so its next `renew`
learns whether its access ended and whether it was replaced.

If the tunnel program does not answer within eight seconds, pairing goes ahead. The request for a
fresh tunnel key stays in the control directory. Once the tunnel program has made the key, the box
is connected and remote access is on, the minute's refresh offers it.

Cloud refuses a business that does not hold the named venue when a person approves the request in
the Cloud portal. If that person is an owner of the organisation that holds the venue, and may add
venues to the business they chose, Cloud notes the refusal on the request. The box learns of it when
someone chooses **Check connection**. A go-live request ignores the note. Anyone else's refusal is
not passed on: the request stays unapproved until it expires.

With the note, **Cloud services** keeps the code and the link, so an owner can still approve the
right business. It says what failed and, on the primary, offers **Connect again**. That asks the
person first, then asks Cloud once more, and again after the wait for the tunnel key. If Cloud no
longer sends the note, for example because the request has been approved, the box shows the new
answer and keeps its Cloud venue id. It also keeps the id if Cloud cannot be reached or answers that
the request is no longer available. Only if Cloud repeats the note does the box follow the **Connect
again** steps above but forget the id and name no venue. Once the request has expired, the page
offers **Start again** instead, which keeps the id.

When Preparation goes live on another box, Cloud answers the old box's `renew`, `configuration`,
`report` or `revoke` call with `403 {"error":"revoked","wentLive":true}`. A box whose saved
environment is `test` keeps that with the ended access (`apps/server/src/cloud-installation.ts`).
Its tills then show `venue.sells_elsewhere`, and Cloud services says that the restaurant sells on
another box and does not offer **Connect again**. Other calls never carry the field. After a plain `revoked` from one, a `test` box
asks again with a lifecycle call: the one already waiting to be sent, or else its ordinary renewal.
The contract asks for a plain renewal; a waiting call gets the same answer, and a renewal that Cloud
refuses because it names a spare is followed by a plain one. A stop that is waiting is not sent then;
it goes out with the next contact. If the call fails, access is not saved
as ended and the next contact asks again; if Cloud accepts it, access goes on. A production box
saves the field as `replaced` instead. [Cloud integration contract](https://github.com/waitron-io/waitron-cloud/blob/07ea4a04685487bc0a61769a062cd97fd7f13779/docs/waitron-integration-contract.md#take-a-preparation-venue-live-in-local-checks).

When a Cloud Demo has received its expiry date, Cloud Services shows **Cloud demo expired** at
that time, even if the box starts offline. The next installation refresh retires the connection
without sending a renewal. You can still use the local Demo. Cloud treats the expiry date as the
latest time its access pass can be used. The box uses its own clock to show expiry and retire the
connection, so a fast clock can do both early. A pass the box still holds can be used until the
next refresh or its own expiry. Correcting the clock after retirement leaves the connection
retired. A box that never received the date can still show Cloud as unavailable.

Cloud Demo access ends permanently when you stop it or the date passes.

Choose **Stop Cloud access**, read the consequences, then confirm. You need a live
local manager session. You can stop access even after this node loses its primary
role. This stops new Cloud control requests and credential grants, preserves the venue
and stored backups, and leaves local trading and subscriptions alone. It does not
cancel billing. The local remote-access gateway now enforces revocation and expiring signed route
authority. Storage credentials are part of the separate backup adapter.

## Reports of failed starts

The program that starts Waitron reports a start that failed, was refused, hung or met a full disk
(`apps/server/src/start-reports.ts`). It opens no database: it reads the choice from
`cloud/error-reports.json` and keeps waiting reports in `start-reports.json`. Nothing is sent until the box is connected to Cloud
and a running main box, or first setup, has written the choice there. A version that is not a
released one reports nothing. A report holds the source `start`, the code, version, time and count,
and an empty log list. An error with no code of its own is sent as `server.start_failed`, followed
by the name of our function where it stopped, when the program can tell. The failed-start page says that a report was sent only once Cloud has accepted
one for the failure it shows. The sentence appears by itself on a page already open, which asks for
it every three seconds.

## Configure the Cloud destination

Set `WAITRON_CLOUD_ORIGIN` to the exact portal origin, for example
`https://cloud.example.com`, without a trailing slash. HTTPS is required. A development
server with `WAITRON_ENV=dev` can use HTTP on `127.0.0.1`, `localhost` or `::1`.
Without this setting, the screen reports that Cloud services are unavailable.

The server derives the local venue from its provisioned location. Production maps
to Cloud's production environment; development and preproduction map to test.
Browser input cannot select the destination, installation key or local venue.

`cloud/connection.json` lives under `WAITRON_STATE_DIR` and contains the installation's
private key. Run one server process per node state directory. Writes use a fresh mode-0600 temporary file, sync it,
rename it and sync the directory before sending the first request to Cloud. Restart
and lost-reply tests exercise reuse of the saved key and request. These tests do not
simulate a power loss.

Keep this file out of replacement restores. The current secret/configuration capture
uses named file lists and does not include it. A managed replacement must obtain a
fresh Cloud identity while retaining the venue's identity; that lifecycle is separate
from pairing. Corrupt state fails closed instead of silently generating another key.

If a request expires or becomes unavailable, choose **Start again**. Waitron checks
Cloud before replacing the request. If Cloud has already completed it, Waitron recovers
that result. Network failures retain the current operation for a deliberate retry. On a Prepare
box that can sign in, **Start again** replaces the code request with **Sign in to Waitron Cloud**.

When pairing starts, the box signs the venue's display name into the request, trimmed and cut
to at most 120 Unicode code points, for Cloud's portal to use as the venue's name; `status` and `complete`
requests carry it empty. The request format is `waitron-cloud-pair-v3`, read by
`verifyPairingProof` in `@waitron/contract`. Cloud verifies pairing through its pinned copy of that
package, re-exported unchanged; on 19 November 2026 it pinned 0.2.33, which refuses v3. A box
running this code therefore pairs only with a Cloud that has adopted a release carrying v3, and
while Cloud uses that verifier unchanged it refuses a box that still signs v2.

The shared package also provides `pairingV4Payload` and `verifyPairingV4Proof` for Cloud sign-in.
Setup outside Demo, and a new sign-in from an installed Prepare box, use `pairingV5Payload` and
`verifyPairingV5Proof`, which have the same claim fields with a separate signed version marker.

For demo setup, the shared package provides `pairingDemoPayload`, `verifyPairingDemoProof`
and `PairingDemoClaims`. The signed demo marker is `waitron-cloud-pair-demo-v1`.
See the [action tuples](../../packages/contract/README.md) for what each message signs.

### Sign in to Cloud from a Prepare box

Outside production, a box with `WAITRON_CLOUD_ORIGIN` set and an HTTPS `WAITRON_MANAGEMENT_ORIGIN`
offers Cloud sign-in in Prepare. Development Live setup offers it too when starting empty. Cloud
returns to the management origin followed by `/cloud/pairing/callback`. For Prepare and Demo, Cloud
accepts only a `.local` name or a private IPv4 address as that origin, and refuses the sign-in from
any other. A test Cloud that lists one box's key accepts only the return address listed with it.

Setup offers sign-in only when it is opened at that origin. From another of the box's addresses,
Prepare's email step names that origin as a link, and Cloud services refuses to start sign-in and
links to `/cloud` at that name and port. The device must be able to reach the name. If you have
no session there, log in to the Dashboard there, then choose Cloud sign-in again.
To offer it in Demo setup as well,
set `WAITRON_DEMO_CLOUD_SIGN_IN=enabled`; a box installed from USB never offers it in Demo.

A Prepare setup signed in to Cloud may leave the mail server blank; the box checks that sign-in before
it makes the venue. It then reads its signed `configuration` from Cloud, stating its management
origin, because Cloud refuses a box's email until it holds that address. Every regular refresh's
`configuration` states it too. The reply to Provision says
in `cloudEmail` whether Cloud sends, `false` when Cloud cannot be reached, and setup's last page shows
it. Nothing has to be enabled: Cloud sends for a connected box, practice or live, that has no mail server of its own. You can leave
the mail server blank in the Live wizard without signing in to Cloud. When you go live on the same box,
you keep any saved mail server unless you supply another.
Command-line Live setup still requires a mail server (`first-setup-settings.ts`).

The page names the box by its short name, such as `box-cfac`. The box keeps those four characters in
its state file `setup-box-name`. Saving a Prepare or Demo venue makes a node identifier that starts
with them, then removes the file (`apps/server/src/setup-box-name.ts`). A development Live venue and
a box that joins another get a different name. They, and a box that restores, keep the file until a
reset. If the file cannot be written, the name lasts until the next restart. The link to Cloud
carries the short name, the administrator's email and the setup page's language after its `#`, as
`box`, `email` and `lang`. `lang` is `en` when setup is in English and `es` otherwise.

The file never holds a whole identifier. Prepare or Demo boxes set up from a disk copied before its
venue was saved therefore get different identifiers. If the setup page had already chosen a name
when the disk was copied, those boxes share the short name, and so the same network name.

The box creates its key after Setup accepts the administrator details and saves the key with the
first sign-in attempt. A cancelled attempt leaves the key available for a retry. The key file is
marked `setupOnly` until Setup saves the venue with that sign-in, and an installed box ignores a
marked file. Saving a Live venue outside development, or a spare, deletes a marked file. If the
deletion fails, the box logs it and the save continues.

The key file also holds the address of the Cloud account that signed in, when Cloud names it. The
box drops it with the held administrator details once the venue is saved, or earlier, when a
development Live setup is claimed. A Prepare save connects that account only when the page sends
`prepareCloudSignIn`. After the restart, `GET /setup-api/cloud/result` tells setup's last page
whether a Demo or Prepare box connected.

The box can accept a match to an existing business when Prepare setup finishes, after a
lost reply or when you sign in again from **Cloud services**. The box accepts a change of business and organisation
together. The venue and installation must stay the same. In Demo all four must match.
If a transfer offer blocks the connection, **Cloud services** shows the reason and
**Open Waitron Cloud** both on retry and when you return from signing in. The last setup page shows only whether the box connected.

An installed Prepare box with no Cloud connection makes a key when someone chooses **Sign in to
Waitron Cloud**. If its database already names a Cloud venue but its connection file is gone, it
pairs by code, unless it was restored from Waitron Cloud, when you
[reconnect it](#reconnect-a-restored-box-to-its-cloud-venue). A Prepare box already paired by code stays connected.

## Run the integration proof

The Cloud repository owns the local runner. Build this checkout's dashboard with
`pnpm --filter @waitron/dashboard build`, then set `WAITRON_CHECKOUT` to its absolute
path when following [Cloud's local-pairing guide](https://github.com/waitron-io/waitron-cloud/blob/main/docs/local-pairing.md).

The runner starts two actual Waitron servers through
`apps/server/scripts/cloud-integration-fixture.ts`, each with disposable SQLite files,
plus the Cloud API and browser. It verifies the two approval screens, a server restart,
a lost committed pairing reply and rejection of crossed installation proofs. It also
loses renewal and revocation responses after Cloud commits, restarts Waitron, and
checks that its real worker recovers both. Independent service configurations and
synthetic adapter observations stay with their intended venues; revoking one
installation leaves the other connected. These observations test the status protocol,
not an actual tunnel or restorable backup. The fixture uses
demo mode, provisions its venue with a throwaway preproduction allocation, and does not configure
fiscal/payment providers or create invoices. On a fixture directory's first start, a non-empty
`WAITRON_DASHBOARD_APP_DIR` in the environment the fixture is launched with replaces the built
dashboard; later starts reuse the saved value.

Open Cloud services by the box’s name or number. Only Cloud sign-in needs
`WAITRON_MANAGEMENT_ORIGIN` for both start and return. Other local changes use the
[shared page check](conventions-data.md#a-change-carrying-the-dashboards-sign-in-cookie-is-checked-for-the-page-that-sent-it).
Remote Cloud changes still require the staff address. Cloud sign-in and owner recovery stay local. An automatic status read leaves your
session idle time unchanged. Clicking Check connection or Refresh status counts as your activity.

The box signs each regular `configuration` request with a version-2 body that states its management
origin, such as `{"servicesVersion":2,"managementOrigin":"https://waitron.local:3000"}`, and Cloud
answers it with a fourth service, `content_translation`, beside the original three. Renewals and
reports still answer three. Services are matched by name, in any order. The box keeps the last
fourth entry it was given when a renewal or report answers three. A Cloud that predates version 2
refuses any `configuration` body other than `{}` as an invalid proof (401) (Cloud's
`packages/registration/src/installations.ts:28` at `eea0aa5`), and the box answers that by dropping its lease
(the `invalid_proof` branch of `exchange` in `apps/server/src/cloud-installation.ts`). A Cloud older than #1797 (`6c830bdf5`) refuses in
the same way an address stated by a live box, or one that is neither a `.local` name nor a private IPv4
address. Cloud, test and production alike, must therefore include #1797 before any box running this code
talks to it, including a box paired before it was upgraded to this version. Stopping access permanently retires the key. A stop
request waits for the local worker, rechecks your permission, and saves the stop intent before
contacting Cloud. Do not delete the state file to reconnect: while the old installation is still
registered, Cloud refuses a new key with `registration_conflict`. A box restored from a backup file
or a backup location connects as described at the top of this page. A box restored from a Cloud
snapshot reconnects to its venue through the steps in
[Reconnect a restored box to its Cloud venue](#reconnect-a-restored-box-to-its-cloud-venue)
instead.

## Translate all

Translate all asks Waitron Cloud to suggest the customer-facing names a venue is missing, so
nobody has to type every translation by hand. The box sends Cloud items that have, in some
enabled language, neither a name nor a suggestion waiting for review, each with its staff name,
its category, the names it already has and the languages it lacks. It adds up to 300 items whose names someone has saved, as examples of the
venue's style, and the venue's languages and country. It sends no prices, no people and no sales.

A runner on the primary (`apps/server/src/content-suggestion-runner.ts`) makes every call to
Cloud. When someone presses **Translate all**, the server records a job in
`content_suggestion_jobs` and wakes the runner. The runner submits it, and while Cloud is still working it asks for
progress again five seconds after each answer. Once Cloud has finished, the runner fetches the
results one page at a time, each reply at most 16 MiB (`COLLECT_REPLY_BYTES` in
`apps/server/src/cloud-translation.ts`), asking for each page by its position in the job's list
of items. It stores each page's suggestions in one transaction with the position of the next
page (`collect_cursor`) and the updated list of every item the job has accounted for so far
(`collected_refs`). The last page
finishes the job only if every item the box sent has come back, as a suggestion or as one Cloud
could not do, and the number accounted for equals Cloud's own count of the job's items; otherwise the job ends failed, shown as
`cloud.request_invalid`, and Cloud is never told the walk is complete. A later step of the runner
releases a finished job, so Cloud deletes its copy at once; it releases a job Cloud reports as
failed too. A job holds at most 1,000 items, context
items included, and 1 MiB, so a venue missing more names than that is sent as several jobs in turn: storing one job's last page
records the next, unless that page left an item unaccounted for, accounted for a number of items
other than Cloud's total, or Cloud stopped the job at the venue's monthly spending cap; either way
the run stops there.

A lost reply or a restart resumes from the job's row. The row keeps the job's body until Cloud
accepts it, and the row's own id is the operation ID, so a retried submit signs the same
fingerprint with the same operation ID and Cloud answers with the job it already made. A lost
page, or a restart part-way through the pages, fetches again from the saved position.

If a job ends part-way through collection, the box keeps the suggestions it already saved.
It counts each remaining item as one it could not translate, so the Translate all notice tells
you how many were missed.

When the box ends unfinished work because the service goes off, the local job expires,
Cloud refuses a status or collect request as invalid, or the last page fails the accounting
check, it asks Cloud to abandon the job. It signs the request with the original submit
operation ID, which the box has even if it lost the submit reply. Cloud acknowledges
abandon with HTTP 200 even if the job is already gone. [Cloud integration contract](https://github.com/waitron-io/waitron-cloud/blob/a6490b62cf8e2870450f49e9660df5d398684c9e/docs/waitron-integration-contract.md#L1339-L1344).

If Cloud refuses the abandon request as invalid, the box closes the job. If Cloud is
unreachable, the box retries until the existing 24-hour job lifetime runs out and makes
one final attempt. A pending cleanup can delay the next Translate all run. Cloud may
keep the job until its own expiry if that last attempt fails. The box closes the job
locally when status or collection reports it already gone, or when the installation is
disconnected.

Translation calls take the connection's lock only to renew the access lease, or to record that
Cloud refused the installation as revoked, which on a `test` box includes the follow-up above, or
its proof as invalid (`leaseState` and
`recordRefusal` in `apps/server/src/cloud-client-services.ts`). They never hold it for the translation
exchange itself, so no refresh or report waits, or is refused with `cloud.busy`, while a status or
collect call waits on Cloud. While a translation call holds the lock for one of those two things,
the box's own regular refresh waits for it; a report, or a refresh a person asks for, is still
refused.

The submit signature covers a fingerprint of the job (`jobSha256`, `jobBytes`), not the job
itself. The signing vectors are `apps/server/test/cloud-translation-vector.json` and the
contract's "Shared test vectors" section.

The exchange test checks the fake Cloud's paging, read through the translation client, against Cloud's examples in
`apps/server/src/cloud-translation.exchange.test.ts`. When the examples change, copy Cloud’s
`packages/translation/test/collect-vectors.json` byte for byte to
`apps/server/test/cloud-collect-vectors.json` and run the exchange test.

## Plan and prices

The Cloud services screen's **Plan and prices** section shows the venue's level, its billing
state, the last day of its trial or paid period and Cloud's published prices, with an **Open
Cloud account** link. A venue not yet connected has no **Plan and prices** section; the screen
offers a **Create a Cloud account** link instead: version 1 of Cloud's "Venue billing display" read answers a paired installation alone, so it
shows no prices. The box only displays these values; it switches nothing on or off from them.

The dashboard reads `GET /management-api/cloud/billing` (`system.manage`, on the primary only).
The server asks Cloud with the signed `billing-display` read (`fetchBillingDisplay` in
`apps/server/src/cloud-billing.ts`) at most once a minute per pairing for every dashboard together,
counted from when the read went to Cloud (from when it started, if the lease could not be renewed
first); a 429's `Retry-After` can make the wait longer, up to an hour
(`billing()` in `apps/server/src/cloud-client-services.ts`). The answer is kept in memory only, never on
disk. A reply outside the contract's shape is refused as `cloud.unavailable`, and so is one
whose `asOf` lies more than 60 seconds before the read was sent or after its reply arrived, and one whose
published prices take effect after the reply's own calendar day.
When the read fails, the screen clears the values it showed and says the details are not
available. A 404 whose body carries Cloud's own code (`{"error":"not_found"}`) means this Cloud does
not offer the read: the box answers `null` and the screen draws no section. Any other 404 is a
failure. [Cloud's code at ab8da0f67](https://github.com/waitron-io/waitron-cloud/blob/ab8da0f67/packages/account-http/src/installations.ts)
answers that way for an installation route it does not have, emergency start among them, and for this
read when it has no billing display. The section is also absent until the first answer or
failure, and a failure after a `null` does not bring it back. **Emergency start in Cloud** treats a
404 and its first read the same way. When Cloud has said it offers neither, **Open Cloud account**
stands beside **Refresh status** instead. The signing vector is `apps/server/test/billing-display-vector.json`, a copy of the
contract's.

## Emergency entrance facts

The box saves the emergency address, whether the entrance is open and the reply's `asOf`
in `cloud/connection.json`, tied to its registration and management origin. Emergency refresh replaces them
when the address or open state changes; lifecycle saves retain them.
A `null` answer (Cloud does not offer emergency start) removes them, so a till's next setup read no longer
offers the entrance; an `unavailable` answer or a failed read keeps them. The saved time prevents an older reply replacing those
facts after restart. Prices are not saved; the dashboard still needs
Cloud after restart. The minute worker refreshes emergency facts separately from other services.

Before serving tills, boot warms a memory projection through a local state read. Invalid optional
hints are discarded. Invalid Cloud state leaves the projection empty and the till can still load.
`/api/till` and `/api/menu-state` use that projection without reading the credential file or asking
Cloud. An open entrance adds only its address to setup;
unchanged facts leave its revision unchanged. A loaded till keeps these values through failed
reads and sign-out, and clears them when its server changes. The PIN-screen poll adds no setup read.

A loaded till with these facts offers Cloud after 20 seconds of router-observed main silence,
including without a spare. The separate precheck asks the main's known addresses and page origin
for its node id, without changing routing or the spare check. The dialog closes on recovery,
a server change or a cleared entrance. It shows a QR code for the address and the master-key line, and leaves
navigation to an explicit Open here. Cloud's display endpoint and hosting are still required
before a real venue receives an open entrance; this path starts no venue itself.

Unchanged facts take no write turn. Changed facts take the existing shared turn only to recheck
registration and save; its wait for that turn honours caller cancellation.
Removing them after a `null` answer does not wait: if the turn is busy or the write fails, the saved facts stay until
the next read that answers `null`. It goes ahead even when every caller has left. Those short writes can still cause
`cloud.busy` for another Cloud action. An optional file-write failure does not reject the live Cloud facts; the projection continues to follow the stored hints. Emergency read failures use `cloud.emergency_read_failed`
(`info` for unavailable Cloud), separate from connection-refresh failures; local warm-up and optional-write failures
use `cloud.emergency_state_failed`.

## A951-S tunnel configuration writer

Box Compose starts the tunnel companion and sets its shared control mount to
`/var/lib/waitron/tunnel`. On a standalone server, the writer runs when you set
`WAITRON_TUNNEL_CONTROL_DIR`.

The existing Cloud worker refreshes the installation once a minute. When Cloud supplies a
`provisioning` or `ready` remote-access placement, the writer matches its venue, installation
and peer key to this box, then replaces `peer.json` with the address, gateway public key and
endpoint. The private WireGuard key stays in the container's separate key volume. The writer
accepts only the runtime's staff port 443 and gateway UDP port 51820.

For the test-box trial, use the signed key submission described above. Cloud's existing operator
provisioning command remains available for manual setup. The writer consumes the resulting
placement from the signed response without another Cloud request.

A Cloud outage retains the last usable placement. A missing registration, revoked installation,
unconfigured or failed service, saved remote access off, missing peer key, invalid placement or a
placement for another box key removes the peer file. The last is not an error: the next refresh
submits this box's key, unless Cloud has already refused it.
A rejected saved connection also removes the peer. Startup clears a stale peer even without a
Cloud origin. When the worker is secondary, it reconciles locally recorded state without calling Cloud.
An authorised **Stop Cloud access** tries local removal before sending the revoke request. A local
removal error does not block saving and sending the Cloud stop, and is still reported afterwards.
An already-revoked installation retries local removal. Stop and startup also remove abandoned
writer temporary files, leaving other control files alone.

A failed replacement write preserves the previous complete file. Local configuration and file
errors use `cloud.tunnel_unavailable`; a refused placement can therefore leave the Cloud connection
active while its tunnel is off. The container notices removal on its next poll; this gives no
instant shutdown guarantee. The writer runs in Cloud's background refresh and when you change remote access in Cloud services.

The on/off choice belongs to this box. A replacement starts with its own choice; importing the
Cloud registration does not copy the old box's saved off choice.

The owner approved this simpler A951-S path on 6 November. The watcher explicitly approved
the operator-provisioned writer on 7 November at 03:06 in Lane E’s local `questions.md`. The
native-protocol plan and host-custody material below describe the earlier parked branch and add no steps to this build.

## Local remote-access integration

Cloud's [local remote-access runner](https://github.com/waitron-io/waitron-cloud/blob/main/docs/local-remote-access.md)
now provisions two actual Waitron servers behind one WireGuard/HAProxy gateway.
Staff HTTPS ends at the venue. Public HTTPS ends at the gateway, where a browser
challenge and an exact path allowlist protect the onward encrypted connection.
The only public endpoint in this milestone is `GET /public/availability`, which
returns `{ "available": true }` or a 503 with `false` according to the serving gate.
The box answers it on its remote-access staff listener too, because Cloud's
[public gate](https://github.com/waitron-io/waitron-cloud/blob/b5d4c9a233ce92d7b3b0d196ae13a20e340c76ae/packages/remote-access/src/public-gate.ts#L103)
sends it to the venue's staff hostname; that listener answers no other `/public/` path.
The test customer menu uses the separate listener below.

Your staff certificate private key stays in `WAITRON_STATE_DIR/cloud/staff.key`.
Generate a certificate signing request, the public request a certificate authority
needs, in the Waitron checkout:

```sh
pnpm --filter @waitron/server exec tsx src/bin-cloud-certificate.ts csr \
  /path/to/node-state staff-v-venue-id.example.com /tmp/staff.csr
```

Pass the CSR to the Cloud operator certificate command. After it returns a chain,
install that chain against the existing local key:

```sh
pnpm --filter @waitron/server exec tsx src/bin-cloud-certificate.ts install \
  /path/to/node-state staff-v-venue-id.example.com /tmp/staff-chain.pem
```

For the A951-S entrance, connect a test installation and turn on remote access. The signed Cloud
exchange supplies `remote_access.configuration.staffHostname`; you do not set the name locally.
Box Compose sets `WAITRON_STAFF_SOCKET` to the socket shared with the companion. The forwarder
waits for the socket before accepting staff connections. Keep the LAN listener's TLS files,
management origin and passkey hostname configured for the LAN.

The Cloud worker creates the staff key and requests its certificate for the current Cloud name.
On a test installation it opens the separate listener after the first valid chain arrives, or starts
with the valid installed chain. After a rename the box retains the old chain, but Dashboard
access waits for a valid certificate matching the newly assigned name. On a test installation,
availability checks can still use the old name while its installed certificate remains valid.
Ready replies refresh the listener immediately. Manual installations are checked every ten
seconds. Only a valid replacement changes both the TLS context and accepted HTTP origin. An invalid
replacement keeps the loaded context and logs `cloud.certificate_reload_failed`.

Each staff request checks the local saved Cloud connection before reading its body or forwarding
it. On a test installation, the listener can still answer `/public/availability` while
**Dashboard outside the restaurant** is off. Dashboard requests then return 404.
On a production main box, the staff listener needs the private socket, **Remote access**
and **Dashboard outside the restaurant**. A mirror opens no staff listener.
No Cloud network request runs on this admission path.

The worker reads the existing request from Cloud, so a lost reply or a box restart
resumes the accepted request with the retained staff key. It writes no local request
file and polls pending requests on the existing one-minute Cloud loop. Renewal starts when at most thirty days remain,
or one third of the certificate lifetime for shorter certificates. An unsuccessful
exchange leaves the installed chain in place.

Venue devices continue to use the LAN address. On 6 November a Mac browser signed
in through the public gateway with normal certificate trust, and an issued
replacement was installed without restarting the server
([PR #2525](https://github.com/clintongormley/waitron/pull/2525)). That bounded test
was stopped afterwards. The owner then authorised a separate managed demo: its
unprivileged app restarts through systemd and its separate tunnel through Docker.
Both recovered from a controlled process exit and the public page returned 200.
They are enabled for startup; a physical box reboot has not been tested. Automatic
renewal on the public demo and offline-sale checks remain open. A fresh Chromium sign-in through the
rented server's outside-home exit also passed with normal certificate trust. The gateway behavior below records the earlier
local proof, not a completed A951-S qualification.

The gateway removes revoked installations on its next signed configuration update.
Its cached authority lasts at most ten minutes during a Cloud management outage;
a restart cannot extend it. Expiry closes remote connections while local HTTPS
continues. The local peer container grants no access to the rest of your LAN and
has no SSH support feature.

### Choose a short address before printing table codes

On a department’s **Online table orders** tab, the Dashboard offers the link when a zone can take orders and the
address is ready. The box supplies it only when the remote configuration has
`showAddressReminder: true` and `publicAddressUrl` matches
`/account/remote-access/<venueId>#public-address` on the paired Cloud origin.

When you return to the tab, the Dashboard reads the box’s saved answer again.
If the box still has the old answer, the link can stay until the box receives
the next Cloud update and the page reads it. Both normally check once a minute.
The wait can be longer if Cloud cannot be reached.

### Pair a gateway with the customer menu

Route the gateway to the serving box's WireGuard address on port `8443`. Use the staff
hostname from the signed route for both TLS server name and HTTP Host, with no port in
the Host header. The box checks that
identity, the serving gate and the saved remote-access switch before serving the menu. Compose
shares `customer-menu.sock` with the tunnel companion, which forwards customer traffic
independently of staff HTTPS on port `443`. [Box listener](../../apps/server/src/customer-menu-public.ts)
· [Tunnel companion](../../deploy/tunnel/peer.sh)

Send GET or HEAD. Print the link without a language code so the restaurant can change
its default language later. With English as the default, `/menu/lunch` redirects to
`/en/menu/lunch`. With Spanish, Catalan, Valencian or Galician as the default, use
`/carta/lunch`. Both words work on printed links. The box redirects the other word to
the current one. A guest who chooses a language gets its word, as in `/es/carta/lunch`.
Languages without their own word use the restaurant's default word, or `menu` if
the default has none.

Only enabled languages have pages. For example, `/en` opens the English front page,
while `/carta/en` names a menu called `en`. The menu list opens the only menu directly
when there is just one. A query on any of these published page
paths redirects to that same path with the query removed. Forward relative redirects and
their cache headers. The box uses the new edition when a scheduled publication falls due.
An absent or switched-off menu returns 404. [Route contract](../superpowers/plans/2026-11-28-h-a1637-public-customer-menu.md#what-cloud-can-request)

With collection enabled, `/` and language roots show collection before the published menus.
Forward the ordering page (`/order`, `/pedir` or `/demanar`) and department links such as
`/pedir/deli` and `/ca-valencia/demanar/deli`. The box redirects aliases to the word for
the selected language. With several departments the ordering page lists them and their
times. With one it opens that department. An old department link shows the list even
when only one department still collects. Keep forwarding the order page
(`/_order/collect`), emailed links (`/_order/o/…`), payment returns (`/_order/back/…`)
and their requests under `/_order/api/` even after collection is switched off.

On the front page and collection entry pages, forward the box's
`X-Waitron-Collection` value to the gateway even on HEAD, redirects and 404s.
A paused or closed counter still sends `1` and its public number in
`X-Waitron-Collection-Phone` when available. If the collection header is missing,
keep the last answer. Clear the number when the box sends `0` or sends `1`
without a phone number. Keep the table contact separate. Deploy Cloud D801 and D802
before connecting a box that serves these paths.

You can embed read-only menus on another site. The combined front page and ordering
pages refuse embedding. Each menu, dish and list of menus links to
`/report` at `WAITRON_CLOUD_ORIGIN`, so check that page answers before you make a menu public.
The link replaces the whole browser page. In a sandboxed frame, the link needs permission to
replace the page: add `allow-top-navigation-by-user-activation`. With only
`allow-scripts allow-same-origin`, pressing it does nothing. Pages, redirects and brand icons keep
for at most 60 seconds. Content-named assets and listed photo recipes keep for one year. Asset and photo
requests require a query-free URL. The box caps customer work at eight concurrent requests
and 120 admissions per one-second window. It returns 429 when full and 503 when a read
times out or an admitted request reaches a box that cannot serve. Work still running after a timeout counts against
the limit until it finishes. [Box handler](../../apps/server/src/customer-menu-public.ts)

### Enable the production guest menu certificate

Start the box and pair it with Cloud. When the pilot gateway is ready, turn on **Remote access**
and wait for Cloud to assign the route. The box requests the certificate for the assigned
upstream hostname (`staffHostname`) on its Cloud loop. It starts the guest listener when
the first valid chain arrives and reloads a valid renewal while serving. If you connect again
after stopping Cloud access, the new pairing starts with Remote access off.

The gateway connects to port `8443` using the assigned upstream hostname for TLS and Host.
Check the public HTTPS address after the app starts serving the guest menu. You can leave
**Dashboard outside the restaurant** off while serving the menu.

### Staff-certificate status discovery, 6 November 2026

A box needs to discover the request Cloud already holds after a lost response or local chain.
The Cloud receiver must support this discovery form of the signed `staff-certificate-status`
action. The exchange uses installation authentication and an active lease. Cloud checks that
the installation is eligible for a certificate for its assigned name.

Send `{ "version": 1, "requestId": null }` for discovery. The reply has `version: 1`, the
`installationId`, the currently assigned staff `hostname`, the current configuration `revision`
and `request`. With no exchange row, `request` is null. Otherwise it contains the stored
`requestId`, `hostname`, `revision` and `csrDigest`. Return that metadata even when the stored hostname or revision is stale, so a replacement can name the exact predecessor. Discovery
returns no CSR, certificate or private key. A request naming a UUID and every submit retain their
existing bodies and replies; the ordinary status returns a chain only for a current matching request.

On each pass, first check the installed chain locally. End it without a certificate exchange if
it is valid for the configured hostname, matches the retained private key and is outside the
renewal window, regardless of the configuration revision. Otherwise create the CSR, creating
a missing key through a synced temporary file linked into place. The same key and hostname
must produce the same CSR bytes.

Refuse discovery unless its installation and configured hostname match and `request` is null
or fully well formed. A row matches when its CSR digest and stored revision match this CSR
and the reply's current revision. Poll a matching row. Install a ready chain only when it is
outside the renewal window and not expired. Keep polling a matching pending row. Cloud's
existing staff worker rechecks and renews a due chain under the same request ID; the box retains
the installed chain while that work is pending. A ready chain already due for renewal can be
replaced once in that pass, using the discovered predecessor.
Also replace a nonmatching row, or submit with a null predecessor when no row exists. Use a new
UUID and the discovery reply's current revision for every replacement.

Lease preparation and certificate requests share one eight-second abort signal. A lost submit reply is resolved by
the next discovery rather than by guessing its predecessor. Cloud's existing row holds this
request state; no local request file, table, job or route is needed. A valid installed chain stays
in place during failures and unrelated configuration changes.

### Recover a venue from a Cloud snapshot

If a venue server has failed, open **Restore from backup** on a fresh replacement and choose
**Restore from Waitron Cloud**, then **Start Cloud recovery**. The replacement shows a code and a
Cloud link. Sign in there, enter the code, choose the venue, and confirm that the old server and any
surviving peers are stopped. Return to the replacement and choose **Check approval**. The page lists the
venue's checked snapshots, with the latest selected unless the approval named one. Enter the selected
copy’s master key on the box, choose **Review backup**, and enter the recovery details it asks
for (the user guide's
[Prove access to the selected backup](../../apps/server/src/guide/en/backup-recovery.md#proof));
the page sends no restore until you have. Review the snapshot capture time before you confirm the
local restore; later changes are absent from that snapshot.

Before restoring, choose **Set up this box as the main Waitron server** only if the other boxes are off for good. If another box
still runs the restaurant, you can join it as a spare. If a check reports a write at a time
you haven’t confirmed, the page asks again. A check without a write time can use your
earlier Main choice. See `apps/setup/src/restore-refusal.ts` and the Cloud cases in
`apps/setup/src/setup-app.test.ts`.

If the box refuses the restore itself because of the old box, the replacement box or the invoice
numbers, the ticks under **Before you restore** stay for the same snapshot. Going back to the list or selecting another snapshot clears them.

When you restore a checked snapshot on a blank box with no `WAITRON_ENV`, the box takes the
snapshot’s environment. If you set `WAITRON_ENV`, it must match the snapshot.
The box checks the archive’s environment before replacing its database. It restores a retained
snapshot through the same local cold restore and module hooks as a backup file. It does not recover changes after the
snapshot, activate a Cloud route, or fence a running server. Reconnecting the replacement to its
Cloud venue is a separate step, described in the next section. On the Cloud page, **Back** leads to
the backup file page. Do not start trading on a replacement while another server may hold newer data.

The replacement saves its recovery request and signing key in `cloud/recovery.json` under
`WAITRON_STATE_DIR` before contacting Cloud. The file is mode 0600 and is outside the named
archive capture list. A lost reply or server restart reuses that request. When a request expires,
choose **Start a new request**; a network failure leaves the existing request intact. The
browser receives the code, link, deadline and selected snapshot details, while the archive key
and temporary storage credentials stay on the server. A managed restore excludes the captured
`backup.env`, so the replacement does not inherit the backup settings kept in that file. It does
inherit the database and the vault key, and with them the archive and bucket-copy choices in the
`backup` settings document. Their bucket access keys stay sealed under `backup.archive` and
`backup.stream`.

The Cloud account page authorizes a target to restore one venue. Until Cloud records the restore as
done, Cloud lets the target choose another of the checked snapshots it lists, within the same request
and its deadline. The box itself refuses another choice once it has staged a restore. Each download
is for the snapshot chosen at that moment. The account page does not confirm that local restore has
finished. Waitron stages and validates the encrypted archive, restarts, runs cold restore, then tries
to report completion to Cloud. Reporting is best effort and does not hold up the restored server if
Cloud is unavailable. If the box stops before the restore is saved, the next start opens setup and
drops the unfinished restore; retry the selected snapshot. If the cold restore fails, the box keeps its staged request and tries the same
snapshot at the next start. After three failed starts in a row it shows the recovery page instead,
where **Try again**, if the page has it, starts Waitron again. The box retries by itself after five minutes without
a page visit, report download or form submission unless a discard failed to finish or the cause waits
for another version ([which causes](../../deploy/README.md#when-the-app-will-not-boot)).
**Discard this recovery**, where that page offers it,
also deletes `cloud/recovery.json`, so restoring from Cloud again needs a new request and a new
approval.

### Reconnect a restored box to its Cloud venue

The restored server does not inherit the old server's Cloud connection, because
`cloud/connection.json` stays out of the archive. Instead of pairing it as a new venue, you
reconnect it to the existing Cloud venue as the old server's replacement after you restore using
**Restore from Waitron Cloud**. You need
a local manager with `system.manage`, the screen open at `WAITRON_MANAGEMENT_ORIGIN`, and a
server holding the primary role.

1. Open the Cloud services screen on the restored server and choose **Request reconnection**.
   If the restore has not yet been reported to Cloud, the server reports it first. It then asks
   its tunnel program for a fresh WireGuard key. Before it sends the reconnection request, it
   saves a fresh installation key and the public half of the WireGuard key in
   `cloud/replacement.json` under `WAITRON_STATE_DIR`, with mode 0600; the private half stays with
   the tunnel program. If the tunnel program gives no key within 8 seconds, nothing is saved or
   sent to Cloud as a reconnection request, and you can press again.
2. The screen shows the previous installation, the business and the venue, together with
   the original recovery code and an **Open Cloud** link. Use them so the owner of the Cloud
   venue can approve the replacement in Cloud.
3. Return to the restored server and choose **Check reconnection**. Once Cloud reports the
   owner's approval, the server rechecks your permission and its primary role, then imports the
   registration into its Cloud connection. The screen then reads **Connected**.

A lost reply or a restart reuses the saved request and keys, and **Check reconnection** recovers
Cloud's answer. If the server restarts after saving an approved reply but before importing it,
it finishes the import when it starts again. **Stop Cloud access** on a reconnected server also
records the stop in `cloud/replacement.json`, unless that file cannot be read. With the stop
recorded, if `cloud/connection.json` is lost, the import on the next start or **Check
reconnection** restores the connection with the stop still waiting, and the next check with
Cloud, once a minute or **Refresh status**, sends the stop again. A stop pressed while **Check
reconnection** is running may be refused as busy; if it is, press it again once the check
finishes.

You have one hour from the Cloud owner’s approval of the restore to finish reconnection.
If that hour has passed, choose **Connect to Cloud** (or **Sign in to Waitron Cloud**) and
select the existing restaurant. You can also use this option while waiting for approval or
if the box cannot read the saved request. While `cloud/replacement.json` exists, **Connect
to Cloud** also asks the tunnel program for a fresh WireGuard key when it starts a new pairing,
because Cloud refuses it a key that a reconnection request has named. Keep the previous
server out of service throughout.

If the screen says the saved reconnection request cannot be read, choose **Get a fresh
reconnection request**. The server keeps the unreadable `cloud/replacement.json` under a second
name in the same folder (`replacement.json.set-aside-<time>`), leaving `cloud/recovery.json` and
`cloud/connection.json` alone, saves a fresh installation key and the public half of a fresh
WireGuard key from the tunnel program in its place, then asks Cloud to reissue the request; the
Cloud owner approves it as in step 2. After a lost reply, **Check reconnection** sends the reissue
again with the same keys. A fresh request does not carry a stop recorded only in the unreadable
file.

When **Connect again** is available, choosing it sets a completed `cloud/replacement.json` aside
under the same kind of second name (`replacement.json.set-aside-<time>`), so the next start does
not import the old connection. Its contents stay until a reset.

Reconnecting registers the replacement with Cloud. On a live box Remote access starts off: turn it
on, or the printed menu address stays closed. For a test installation using the separate staff
entrance, the certificate worker requests its new chain after reconnection. Cloud access and
backups need their own checks afterwards. Cloud owns route placement and fencing. Continuous
complete-server recovery and planned handover of the final writes remain separate work.

### Reissue staff TLS after a restore

A recovery archive deliberately excludes `cloud/staff.key` and `cloud/staff.crt`.
If your LAN listener's TLS paths point at those missing files, Waitron refuses to start.
Keep the LAN certificate and management origin configured for the LAN. For the separate staff
entrance, reconnect the replacement to Cloud and turn on remote access;
the test-installation certificate worker creates a new staff key and opens that listener after
issuance. You can also use the certificate commands above without a running server.

The certificate commands do not reconnect the replacement to Cloud; use
[Reconnect a restored box to its Cloud venue](#reconnect-a-restored-box-to-its-cloud-venue)
first. Do not copy the old staff key.

## Deliver a managed snapshot locally

A paired Cloud connection exposes `reserveCapture(id)` and `publishCapture(id, metadata)`.
Use one UUID for the capture, keep it across retries and create the encrypted archive with
reserve's `recoveryKey`. The box asks Cloud for a signed address for a single backup
object. If Cloud refuses the option with HTTP 400 and `invalid_metadata`, the box repeats
the reservation once for temporary storage credentials. `uploadCloudCapture(grant, bytes)`
uploads the archive directly using the resulting grant. Pass the digest/size receipt plus
`capturedAt`, `retention`, `sourceNodeId` and `modules` to publication.

Capture calls wait for the current connection operation. Reserve renews the installation lease when needed. Cloud chooses the destination
and archive key version. The client checks the reply's installation, venue and capture IDs,
requires the signed address to name the reserved object at the returned HTTPS storage origin,
and keeps keys, signed addresses and credentials out of saved connection state.
Upload uses a conditional PUT. If a retry finds an existing object, publication checks its
actual bytes. Publication starts pending
verification. A trusted Cloud worker checks the restored archive separately.

Retry a pending capture with the same UUID, archive bytes and metadata. When you enable Cloud
as a destination, it follows the venue's archive schedule, which must be at least daily. The
backup run uses the same staged database copy for all destinations and encrypts the Cloud archive
with the key from the upload grant. The Cloud archive alone also holds `restore-key.json`
([what it is](conventions-data.md#local-backup-and-restore-pass-database-files)). Cloud must pass
every other entry on unchanged and in order, `backup-mark.json` included, or a restore
[refuses the backup](conventions-data.md#a-restore-refuses-a-backup-changed-after-it-was-made). The box keeps
the encrypted archive on disk for retries during the first day. If storage refuses the upload
as too large (HTTP 413), the box discards that capture and ends the attempt. The next scheduled
run can start a fresh copy. Otherwise the run tries to finish any pending capture first.
The first capture of each month in the venue's time zone is labelled monthly. An active production
or preparation installation with retained storage configured can enable Cloud backups. Demo leaves
them off.

When you take a preparation venue live, the box keeps your Cloud backup settings. If storage
is unavailable or the schedule fails to start, the switch still succeeds. A later Cloud refresh
can start backups. A restart reloads the schedule even if storage is still unavailable.
For a new venue, turn on Cloud backups in **Backups**. On startup, a
recent successful Cloud capture lets the shared schedule recover the venue's next due time.
Local and Cloud destinations share that time. An hourly interval starts when the run finishes,
so a long upload also delays the next local backup. The sweep checks space for Cloud separately
after local writes. If that check fails, only the Cloud destination reports a space failure. An interrupted capture still uses the recovery
path. Saving settings or rotating the local recovery key starts a backup immediately. Backup
status reads the saved Cloud capture time.

Run Cloud's `scripts/test-local-backups.mjs` with `WAITRON_CHECKOUT` pointing at this
installed checkout. It needs a Cloud that supports `servicesVersion` 2 (see
[Run the integration proof](#run-the-integration-proof)). It calls `apps/server/scripts/cloud-capture-client-fixture.ts` only on disposable
roots and exercises actual signatures, temporary storage access and Waitron restore hooks.
The fixture is not an operator command for a real venue.

The byte-array uploader accepts at most 512 MiB and has a 30-second request deadline.
Scheduled captures use `uploadCloudCaptureFile`, which streams the saved archive with a
fresh permission check before the request. Streamed uploads and recovery downloads allow
80 minutes per request and stop after two minutes without file progress. Each upload call
makes one attempt. A retry requests a new grant. The upload follows the
backup job's stop signal so shutdown does not record an upload failure.

### Local Prepare to Live check

On 17 December 2026, with Waitron
`48e35e01140cc0afe4d9f7b7e5ea6fee4abf01ba` and Cloud
`58d3f5ed288f15df5110cccfa862390aecc6f731`, the same printed HTTPS link
showed 3.25 through the Prepare gateway and 12.50 after a price edit through
the Live gateway. Cloud recorded the old installation as revoked and one
active successor. Live kept the product and started with none of the four Prepare sales.

The first scheduled backup reused the storage location with key version 2.
Cloud verified it. After owner-account confirmation in the fixture, Setup restored
the product and one suspended staff account with a disabled imported PIN.
The replacement reconnected to the same venue under a new installation ID.

This check used synthetic release stamps, local DNS, certificates and storage,
a simulated host clock and tunnel key rotation, and stand-ins for fiscal certificate
validation and filing. It did not exercise public Demo signup or deploy either service.

## A951 build intake

**6 November 2026: the owner stopped this implementation and replaced it with A951-S.** Start with
one remote dashboard entrance and one real browser-to-box path through the existing gateway.
The old branch stays private and parked. The intake below records the earlier proposal; it does
not add requirements to the replacement. Current work is listed in the
[backlog](../backlog/replication-cloud.md#a951-the-boxs-lasting-tunnel-and-public-certificate-client).


### Provisioning-source requirements agreement: 6 November 2026

Lane E’s 6 November engineering review accepts the complete D provisioning-source proposal at Cloud
commit `7ba21d208c33ab03df0dde7f9d7f300ef5aa0a48`, path
`docs/superpowers/plans/2026-11-06-a951-provisioning-sources.md`, complete-file SHA256
`ddbe01461646c4d7829b06d0f86ad19703ba77384802580423065fb891343477` over the complete blob with no final LF. No
engineering amendment was found necessary.

Acceptance covers isolated, unmounted source verification, policy composition and synthetic examples
only. The driver’s independent crypto inspection covers one private example, not product-validator,
interoperability, native execution, maxima or journal-fit qualification.

Installed source anchors, source-authority custody, physical mapping and durable
source/revocation/restart currentness remain unqualified. D retains durable Cloud enrollment and
currentness; E retains local host, key and registry qualification. Preserve all inherited budgets,
history, trust boundaries and integration gates.

Both ledgers still require both full executable consumers and exact scope/digests; launch requires
the accepted registry. Consumers/runtime remain NONE and admission CLOSED. Docs-only publication is
allowed; foundation finishing remains barred.

[Complete agreement and exact
provenance](../superpowers/plans/2026-10-22-a951-connection.md#provisioning-source-requirements-agreement-6-november-2026).

### Native publication requirements acceptance: 5 November 2026

E matches D582's acceptance of the exact private native grammar and engineering
requirements in [Waitron `54f734643828379ae7e96d639931f610184c8efa`](https://github.com/clintongormley/waitron/blob/54f734643828379ae7e96d639931f610184c8efa/docs/superpowers/specs/2026-11-05-a951-native-publication-protocol.md):
`waitron-a951-native-publication-v1` / `proposal-2026-11-05.1`, complete-file
SHA-256 `db920d5bd340d29c9cdaaf85dd42a0021ce1f401f8ff54740c6c9102a82f5018`, including final LF.
The campaign-local D disposition, `native-disposition.md`, has complete-file
SHA-256 `5a33aa87b52443b0d4595bba36f876dc8b3a8607c20c0d0f24207d8fe319888d`.
Both were independently rehashed for this intake. The [dated plan amendment](../superpowers/plans/2026-10-22-a951-connection.md#native-publication-requirements-acceptance-amendment-5-november-2026)
records the provenance and complete scope. It supersedes only the pending native
grammar-review status below; historical bodies and immutable proposal bytes stay
unchanged.

The agreement permits independently unconnected implementation and synthetic byte
examples. It covers the private records/control messages, invocation-bound caller
lifetime, publication/acknowledgement/effect ordering and retained-status,
replay/deadline/crash/budget requirements. It supplies no accepted executable
consumer, native runtime, private corpus or connected-appliance qualification.
Before the affected native boundary connects, both ledgers need matching companion
digest/scope and both full executable consumer commits, and launch must check the
root-provisioned accepted-contract registry. Canonical Cloud-ledger publication
and registry population are not evidenced by this intake.

D retains receiver/provisioning authentication, response/error semantics, Cloud's
one-use ledger and the shared signed corpus. Native realization, cross-store
durability, actual peak writes, crash/race/EOF/descriptor behavior and exact Debian
qualification remain open. All new native runtime checks remain UNRUN. Preserve
independent C/L permission boundaries and the owner's server-trust choice, the
single journal/reserve, every host/path/privacy gate, the exact 83-byte empty
production manifests and independent `.local`. Any required table stays
A1308/A760-held. Accepted executable consumers, connected acceptance and runtime
pair NONE; admission CLOSED. T3/T4/Cut A remains incomplete; no partial foundation
finish, push, PR or landing follows.

### Native publication protocol proposal and D582 disposition: 5 November 2026

E proposes the [private native protocol](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/specs/2026-11-05-a951-native-publication-protocol.md),
`waitron-a951-native-publication-v1` / `proposal-2026-11-05.1`, complete-file
SHA-256 `db920d5bd340d29c9cdaaf85dd42a0021ce1f401f8ff54740c6c9102a82f5018`, including final LF. It defines the E-owned
publication/acknowledgement/status return for D cross-review before native
integration. The [dated plan amendment](../superpowers/plans/2026-10-22-a951-connection.md#native-publication-protocol-proposal-5-november-2026)
records the exact scope and remaining checks.

D582's final disposition, relayed at about 18:55 on 5 November, accepts the
complete appliance successor's requirements only for isolated codec/shared
signed-corpus work, its provisioning policy/proof/path shapes as engineering
contract shapes, and local publication L. Cloud's consume C and local L are
independent winning points. The exact retained review has SHA-256
`c76c7cc464760f2dd511b6c26e18a9486f97b1cd533c97f4ca5544f87685c8db`.
This supersedes older requests to disposition L or maintain Cloud permission
through L; it supplies no connected or runtime acceptance. Both current-permission
transactions and all independent later safety fences still require proof.

D retains receiver/provisioning authentication, Cloud one-use ledger and the
signed corpus. Native private grammar agreement, constrained signer/caller
realization, cross-store durability, crash/replay/peak-budget and exact Debian
qualification remain open. The owner-selected server trust exception stands;
H/A/channel/PP bytes and all historical documents remain unchanged. No required
table is released from A1308. Full connected acceptance, accepted executable
consumers and runtime pair NONE; admission CLOSED, manifests empty and `.local`
independent. No partial foundation publication follows this documentation change.

### Complete appliance successor proposal: 5 November 2026

E publishes the [complete appliance successor](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/specs/2026-11-05-a951-appliance-v1-successor.md),
`waitron-a951-appliance-v1` / `proposal-2026-11-05.1`, full-file SHA-256
`5f88b065b2ac8a0c8d860dcaf195ec2abd5a8fe18d5e4c58a891c6702e71bc24`, including final LF. This is an unaccepted
proposal for D582 cross-review, not an executable or runtime acceptance.
The [dated plan amendment](../superpowers/plans/2026-10-22-a951-connection.md#appliance-successor-proposal-5-november-2026)
records the affected T1/T2/T3/T5 and qualification obligations.

The owner chose the existing server's current-permission check for v1. Keep normal
application database access, sign-in and TLS custody; do not introduce the rejected
protected store-owner/ingress service. A compromised server can supply false local
approval for the exact provisioned binding. Cloud must still independently recheck
its original current owner; the supervisor key authenticates a constrained server
assertion, not a human. Fixed helper actions, independent safety/packet/socket
guards and all remaining gates continue to apply.

Local issue is pending only; consume re-reads original live session/current
`system.manage` and durably spends inside the same short write turn, with no RPC.
The successor carries exact approval/context/pin encodings, original expiry and
Q/Permit correlations, action-specific anchor rules and unknown/replay ordering.
It proposes final server publication L after a fresh permission check, separate
from supervisor opening/acknowledgement. D must disposition that race/completion
boundary, private grammar, provisioning authentication, adapter semantics and
signer realization before affected integration. D then owns the shared signed
corpus and Cloud receiver/one-use ledger. No new owner-held secret is introduced.

G's 13:15 relay agrees the Debian target solely for engineering planning; its
canonical ledger return and runtime qualification remain separate. All inherited
artifact bytes remain unchanged. Full appliance acceptance, both executable
consumers and qualified pair remain **NONE**; admission **CLOSED**. All new runtime,
crash/race/size/native checks are UNRUN, A1308 holds any required table, the shared
journal/reserve gains no allowance, and G2–G7/privacy retain their remaining gates.
Production manifests remain empty and `.local` independent.

### Debian host-profile proposal: 5 November 2026

E publishes the [Debian successor](https://github.com/clintongormley/waitron/blob/9faf8661ebd08545d96518b1d7d09305dcdd654c/docs/superpowers/specs/2026-11-05-a951-debian13-host-profile.md),
`waitron-a951-host-custody-v1` / `proposal-2026-11-05.1`, full-file SHA-256
`616725294c22f06abc86d340b7206609c528b39f3ef93e38c0c0486c551dde90`, including final LF. Matching G acceptance is absent.
It incorporates the complete immutable predecessor and H by exact digest,
changing the target to native x86_64 Debian 13 and profile
`a951-debian13-systemd-docker-v1`. Pinset revision
`qualification-unpopulated-2026-11-05.1` has no accepted runtime entries.
All inherited custody, bounds, four-store/GUARD16 accounting, pin grammar and
positive/negative/deletion/restored matrix requirements remain unchanged.

The watcher reports the shared Debian box has returned. This supersedes the
Docker-date and wait-for-return wording below; preserve every historical byte.
Reported inventory is not qualification, and old Ubuntu/Mac receipts cannot
qualify this target. Use the shared helper one lane at a time. Leave owner
`/opt/waitron`, containers/networks and disk partitions untouched. Host
configuration/sleep/reboot tests must be safe for owner Waitron; configuration
changes need separate explicit approval. Sleep evidence remains missing.

Both this intake and Cloud's canonical ledger must record matching engineering
acceptance of the exact successor, scope and full executable consumer pins before
affected integration. Changed host bytes invalidate relevant receipts. Existing
isolated acceptances retain their exact scopes; G1–G7 retain their remaining gates.
Accepted host digest, both executable consumers and qualified runtime pair remain
NONE. Admission CLOSED, production manifests empty, `.local` independent.

### Routing acceptance: 5 November 2026 (D136)

Lane E matches Cloud D136's acceptance of the complete routing engineering
requirements solely for isolated T4 fixtures with injected synthetic local
contexts and policy. This completes the D136 intake named in the execution update
below and supersedes older pending-routing wording without rewriting historical
bodies or immutable artifacts.

| Pinned provenance                                                                                                                                                                                                                         | Exact Cloud words                                         | Intake consequence                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| [Cloud D136, `b1a8d7cee1056a0aac14adba53e03f270ac4263c`](https://github.com/waitron-io/waitron-cloud/blob/b1a8d7cee1056a0aac14adba53e03f270ac4263c/docs/waitron-integration-contract.md#a951-routing-revision-2-response-2026-10-23-d136) | “Cloud accepts the complete routing engineering artifact” | E matches requirements acceptance at the exact edition/digest, without executable or runtime acceptance. |

Accepted source: [Waitron
`4fbb76eafd7d426905d7e7561f85e807438fcbdc`](https://github.com/clintongormley/waitron/blob/4fbb76eafd7d426905d7e7561f85e807438fcbdc/docs/superpowers/specs/2026-10-23-a951-routing-v1-revision2.md),
`waitron-a951-routing-v1` / `proposal-2026-10-23.2`, full-document SHA-256
`974c4e98eb7d583d82ad1c573f9dcec01c63b2cc4f6630d38aeda22775d198d0`.
The [dated plan amendment](../superpowers/plans/2026-10-22-a951-connection.md#routing-acceptance-amendment-5-november-2026-d136)
incorporates the entire immutable artifact, including all boot-bound suspend-aware
contexts/deadlines, dispatch rechecks, grammar/adverse vectors and exact
read-split/suffix/fresh-forwarding expectations. These are future test expectations.

The production manifest remains revision `proposal-2026-10-23.1`, exactly 83 ASCII
bytes without final LF, SHA-256
`271fefd892b2c0f10ffab42f8e4a832a163b244733285f08d5a0ea1dfab1b012`.
Helper isolated-T3 and D560 mapping acceptance are unchanged. Accepted executable
Waitron consumer: **NONE**; accepted executable Cloud consumer: **NONE**; qualified
runtime pair: **NONE**. Before connecting consumers, record both resulting full
implementation commits, accepted artifacts and allowed path in both repositories,
then qualify that pair. This change implements no parser and adds no appliance,
host-amendment, G1 or G2 approval.

G2, unchanged opt-in test-only G3/client policy, G4, G5, G6 diagnostics/A980/D101
processing/access/destinations/retention and G7 retain their affected-path gates.
Native runs wait for the watcher to report the Debian 13 test box's return;
isolated T4 contract work does not. Admission **CLOSED**, production routes empty,
`.local` independent.

### Execution update: 5 November 2026

Docker is available. The dated 2 November entries below preserve the former
3 November wait; they no longer describe execution availability. Read the
[current host evidence](../operations/a951-host-evidence.md) for the Mac fixture
probes and read-only test-box inventory. Neither is native A951 qualification.
B3's approved shipped image is Debian 13. The owner chose Debian 13 on the
reinstalled test box. Hold native runs until it returns; write the Debian-profile
successor and advance E's independent D136 intake. Write no Ubuntu successor.
G1 executable consumers, G2 and the other affected gates remain open;
D560's exact documentation acceptance and the immutable artifacts are unchanged.

### G1 mapping acceptance: 2 November 2026 (D560)

Lane E accepts the documented
[G1 host/custody mapping](https://github.com/waitron-io/waitron-cloud/blob/b1a8d7cee1056a0aac14adba53e03f270ac4263c/docs/superpowers/specs/2026-11-02-a951-g1-host-custody-mapping.md),
`cloud-a951-g1-host-custody-v1` / `proposal-2026-11-02.1`, solely for isolated
engineering planning. Accepted mapping full-file SHA-256:
`2f16bd7c01c12849897501fae3bccabb770f9db4006e917b9964573bf994a9cf`,
including final LF.

| Pinned provenance                                                                                                                                                                                                                             | Exact source words                                                                                                                              | Intake consequence                                                          |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| [Cloud D560, `b1a8d7cee1056a0aac14adba53e03f270ac4263c`](https://github.com/waitron-io/waitron-cloud/blob/b1a8d7cee1056a0aac14adba53e03f270ac4263c/docs/waitron-integration-contract.md#a951-g1-hostcustody-mapping-response-2026-11-02-d560) | “Cloud accepts this documented mapping for isolated engineering planning, conditional on E's matching acceptance at this exact edition/digest.” | This entry records matching E acceptance of those documentation bytes only. |

Input Waitron pin: `bfb185b60bfe241b713fde536ddf87cbf4bb1ffc`.
Exact helper digest:
`da433f66a7dcb835e99eeb4a7e5c6f01f2bc9c69db369c44a5131247a4ab008f`.
Exact host-amendment digest:
`50001abafc7c3edea270821e0a8570f8c722969d62132070a46d9cd3729956d2`.
These identify source inputs. Full appliance acceptance, host-amendment acceptance,
both executable consumers and qualified runtime pair remain **NONE**.

The [new dated plan amendment](../superpowers/plans/2026-10-22-a951-connection.md#g1-mapping-acceptance-amendment-2-november-2026-d560)
incorporates the mapping's entire section 2 matrix by immutable reference and
carries section 9's focused T1/T2/T3/T5/T14 tasks. It preserves shared admission
heads separately from helper-owned replay and observation/custody progress,
separate protected PP messages, four independent 64 KiB safety copies with
256 lifetime history entries, and one aggregate 256 KiB journal containing its
16,384-byte emergency reserve. Intact reboot, damaged-state recovery and local
reconnect remain distinct authenticated paths.

Missing prerequisites remain **AP-establish/recover/reconnect, authenticated
AP-channel/one-use ledger, REG/POL/PEER/KEY, protected PP realization, actual G2,
GUARD16, the full revised appliance edition and complete signed-byte corpus**.
D132's remaining returns still gate affected integration. Existing permissions
supply required checks for future AP consumers, not implemented A951 approvals.
Cloud D136 routing acceptance stands; E's matching routing record remains required.

G2–G6 and all remaining device/origin gates retain their path scope.
**G7 execution remains BLOCKED on Docker/bench with the owner on 3 November 2026.**
New mapping/host vectors remain **UNRUN**. Admission CLOSED, `.local` independent,
original 83-byte production manifest without LF unchanged. No location concept,
live permission, fiscal, production, provider or customer-product change follows.
All five cuts already have owner build approval; no owner question is reopened.

Preserve every dated intake body and digest below verbatim. This entry supersedes
their pending-mapping wording only within the exact D560 documentation scope.

### Host/custody amendment: 2 November 2026

Review artifact [host/custody amendment](../superpowers/specs/2026-11-02-a951-host-custody-amendment.md):
`waitron-a951-host-custody-v1` / `proposal-2026-11-02.1`, full-file SHA-256
`50001abafc7c3edea270821e0a8570f8c722969d62132070a46d9cd3729956d2`.
Accepted amendment digest: **NONE**; accepted executable consumer/runtime pair:
**NONE**. Document review supplies neither bilateral acceptance nor host evidence.

The amendment decides the proposed native caller/service and supervisor socket
custody boundary and requires a fully populated exact-pin manifest and negative/
valid-positive host matrix. Names of future executables are proposals, not shipped
entries or measured hashes. The original helper file and its D130 acceptance digest
below are unchanged; isolated-profile acceptance supplies no real host proof.

**G1 mapping:** Lane G's future item after D462 maps appliance/helper closure,
history, reconnect and intact-reboot semantics against this digest under D132's
unchanged bounds. This local host amendment does not accept or implement that mapping.
**G7 host evidence:** Lane E's post-publication A951 execution remains **BLOCKED**,
waiting for Docker/bench with the owner on **3 November 2026**. Runtime admission
stays CLOSED. The date is an assigned dependency, not an executed qualification.
G2 current authority, G3 unchanged test-only staff, G4 upstream, G5 moves, G6 routing/
privacy and remaining device/origin gates retain their scope. Production customer
manifest empty; `.local` independent; no new owner build-permission question.

The dated intake bodies below remain historical receipts with their original
artifact digests; this entry does not rewrite them.

### A1018 dependency update: 24 October 2026

At 04:07 the owner approved the [revised handover design](../superpowers/specs/2026-10-23-a1018-simple-handover-design.md),
both Harbour Kitchen examples and the retained defaults. This settles the A1018
owner design question that the dated intake below still lists as pending.
After takeover M2 alone handles AEAT; returning M1 transfers only fiscal
originals and received outcomes. Exact formats, compatible A947 amendments,
separate A1018 build authority and physical runtime qualification remain open.
A951's other contract and runtime gates retain their scope.

### Current response disposition: 23 October 2026, D130/D132

Use this response and the [focused plan amendment](../superpowers/plans/2026-10-22-a951-connection.md#focused-d130d132-amendment-2026-10-23)
for current path-scoped gates. Only the D130/D132 review sections in the supplied
snapshots were read for this response. Their pins identify review sources;
this response supplies no runtime qualification.

| Pinned review source                                                                                                                                                                                                                                              | Full source-document SHA-256                                       | Exact source words, then intake consequence                                                                                                                                                                |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [D130 helper/routing response](https://github.com/waitron-io/waitron-cloud/blob/1ecaf2c5b43c8011e1aa2493a3d27f84b7b5a8e8/docs/waitron-integration-contract.md#a951-helper-and-routing-response-2026-10-23-d130), Cloud `1ecaf2c5b43c8011e1aa2493a3d27f84b7b5a8e8` | `45eac989f3af786b1ca6963f5fb921ad092c8bf71fb9c67b230b49988ed31183` | “Cloud accepts its engineering profile for T3 implementation with isolated fixtures.” Lane E matches that acceptance for the exact helper local profile below, with no live-adapter or host qualification. |
| [D130 manifest disposition](https://github.com/waitron-io/waitron-cloud/blob/1ecaf2c5b43c8011e1aa2493a3d27f84b7b5a8e8/docs/waitron-integration-contract.md#a951-helper-and-routing-response-2026-10-23-d130)                                                      | Same D130 source digest                                            | “Accept the exact 83 ASCII bytes displayed in that proposal, with no final newline” Lane E matches the separate empty-manifest acceptance; no nonempty routes or customer products are accepted.           |
| [D132 appliance response](https://github.com/waitron-io/waitron-cloud/blob/4e07a98a9dad1073289a76b086073afc36728191/docs/waitron-integration-contract.md#a951-appliance-response-2026-10-23-d132), Cloud `4e07a98a9dad1073289a76b086073afc36728191`               | `fd6bad29674a29bf8fec3e812c30acb2918ad8d4a9804411ef6227160aef434e` | “It did not accept the new appliance-to-helper mappings here.” The appliance and its integration mappings require D132’s returned amendments and a revised full-artifact disposition.                      |

**Matching E helper acceptance:** `waitron-a951-helper-v1` /
`proposal-2026-10-23.1`, [exact helper source at Waitron
`fc54735435bc88b5fe7ba376c074fe8010c63401`](https://github.com/clintongormley/waitron/blob/fc54735435bc88b5fe7ba376c074fe8010c63401/docs/superpowers/specs/2026-10-23-a951-local-helper-v1-proposal.md),
SHA-256 `da433f66a7dcb835e99eeb4a7e5c6f01f2bc9c69db369c44a5131247a4ab008f`.
This accepts the original engineering profile solely for isolated T3 implementation
with explicit injected policy. It accepts no appliance mapping, real G1/G2 proof,
live adapter or actual host/custody performance. All numbers remain requirements
from that exact helper profile, not measured Linux behavior.

**Matching E empty-manifest acceptance:** exact original 83 bytes without final
newline, revision `proposal-2026-10-23.1`, SHA-256
`271fefd892b2c0f10ffab42f8e4a832a163b244733285f08d5a0ea1dfab1b012`.
The [routing successor](../superpowers/specs/2026-10-23-a951-routing-v1-revision2.md)
is artifact edition `proposal-2026-10-23.2`. It returns D130’s boot-bound,
suspend-aware contexts/deadlines and literal read-boundary controls while retaining
the original manifest bytes and revision. Its full publication SHA-256 is
`974c4e98eb7d583d82ad1c573f9dcec01c63b2cc4f6630d38aeda22775d198d0`.
**Lane G disposition remains pending; full routing and shared-parser code are not accepted.**

The comparison pins Cloud `c0d0e800529ec6c1557fce9a4d68b9b43b7447dc` and
Waitron foundation `72aed2e21705c9d02b6beda5ef248410ffc9b73a` identify source
baselines, not implementations. D132 additionally compares Cloud
`1dc34b2e460ffcbf110fd11c9768d68a8704c0e9` with the same Waitron foundation.
Accepted appliance digest: **NONE**; accepted full-routing digest: **NONE**;
accepted executable Waitron consumer: **NONE**; accepted executable Cloud
consumer: **NONE**; real accepted consumer pair and qualified runtime pair: **NONE**.
Record resulting real consumers, scope and accepted full-artifact digests in both
repositories before connecting those implementations.

| Affected path         | Current disposition                                                                                                                                                                                                                                                                                                  |
| --------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G0                    | All five build cuts already approved. No repeat A951 owner build question.                                                                                                                                                                                                                                           |
| G1/T3 isolated helper | Exact original local profile accepted by E/G. Follow the focused T3 additions in the plan; external proofs remain injected and synthetic. Actual host/listener custody is G7 unverified.                                                                                                                             |
| G1/T1/T2/T5 appliance | Amendments required: actual approval/provisioning consumers; separately versioned helper custody/safety mapping for temporary closures versus durable stops, intact reboot and safety limits; complete signed-byte corpus; current helper/routing/A1018 references. No appliance acceptance or affected integration. |
| G2                    | Actual A947 current-authority/freshness/withdrawal mapping remains open. Keep endpoint ID distinct from the actual authority target and reconcile latest A1018/D88.                                                                                                                                                  |
| G3/G4/G5              | Staff-v1 client policy, independent public-upstream issuer/mTLS/mapping/transport, and moves/replacement remain gated for their paths. Staff v1 remains unchanged and test-only.                                                                                                                                     |
| G6/T4                 | Exact empty manifest accepted separately. Routing revision 2 and its full digest require new Lane G acceptance before shared-parser code.                                                                                                                                                                            |
| G6/T13, A980/D101     | Diagnostic/export schema and flow-scoped processing/access/destination/retention remain open, including staff metadata. No export permission follows from local receipts.                                                                                                                                            |
| G7/live runtime       | No runtime/host/device qualification supplied. Real admission disabled, production customer manifest empty, `.local` independent. No provider/host/customer/fiscal action or publication/pause control.                                                                                                              |

Latest A1018 source direction supplied for this response: canonical Cloud
`08a2a0d4290cf7fbd54a87d2493b6d9727f8f7ec`, accepted source
`d9252ac34f2b7e946e1154dd5af1a443c2c39ad4`. After takeover M2 alone handles
all AEAT communication, including returned M1 fiscal records and outcomes, as
required by [D132’s fourth return](https://github.com/waitron-io/waitron-cloud/blob/4e07a98a9dad1073289a76b086073afc36728191/docs/waitron-integration-contract.md#required-revisions-before-appliance-acceptance).
The A1018 owner design question remains pending; an accepted source pin is not
owner approval. No fiscal implementation or authority is supplied here.

### Historical intake retained below, labelled on 23 October 2026

The original intake and proposal notices below retain their publication state.
Their blanket “no accepted helper” wording is explicitly superseded **only for
D130’s exact isolated local-helper scope** and its separate empty-manifest
acceptance. Their appliance, full-routing, live-adapter and runtime gates remain;
neither the original body nor the original helper/appliance/routing proposals
are silently rewritten.

Before you implement the lasting connection, separate the owner's build approval
from the protocol agreement with Cloud. The owner approved the complete
[A951 plan](../superpowers/plans/2026-10-22-a951-connection.md) and all five cuts on
23 October 2026, answering “Go ahead and build.” (watcher relay about 06:45).
Start with Cut A. Keep each affected adapter unstarted until its pre-code agreement
is recorded; the plan permits isolated foundation fixtures without real admission.

### Cloud response published on 23 October 2026

Cloud published its [Cut A contract review](https://github.com/waitron-io/waitron-cloud/blob/ca5d2a996b93d16c55ccb79b8c3d2228792b5090/docs/waitron-integration-contract.md#a951-cut-a-contract-review-2026-10-23)
in PR #313 at `ca5d2a996b93d16c55ccb79b8c3d2228792b5090`.
Its disposition is **amendments required**. Lane G owns the Cloud response; Lane E
owns this intake, the client and the local helper boundary. Lane D retains D88
and gateway deployment. The review inspected Cloud
`b16f3ca630019f693d7db999aadc0167c0ef9027` and Waitron
`9a016bb85ae0dab7d334b6fd52929f49d3cf042f`; those source revisions do not
identify a qualified pair of running consumers.

The full published contract has SHA-256
`57df8883fb8dc50f5e0d93c63779ddb1c4831c16243e0df338a1cd6458522f4a`.
This pins the review document. **Accepted appliance, helper and parser artifact
digests: none.** Keep their adapters unstarted while the named owners resolve the
technical amendments. Existing staff-v1 compatibility is reaffirmed; its client
policy and the independent public-upstream agreement remain open.

| Published source                                                                                                                                                                               | Source wording                                                                                                                               | Consequence for this intake                                                                     |
| ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| [Cut A review](https://github.com/waitron-io/waitron-cloud/blob/ca5d2a996b93d16c55ccb79b8c3d2228792b5090/docs/waitron-integration-contract.md#a951-cut-a-contract-review-2026-10-23)           | “No A951 wire/helper/parser artifact is accepted by this review.”                                                                            | The response resolves ownership and the disposition, without opening G1 or G6.                  |
| [Scoped agreements](https://github.com/waitron-io/waitron-cloud/blob/ca5d2a996b93d16c55ccb79b8c3d2228792b5090/docs/waitron-integration-contract.md#what-each-scoped-agreement-still-needs)     | “Internal foundation fixtures may continue under the approved plan with explicit injected policy, no real admission and no customer routes.” | Isolated foundation work remains within the existing build approval.                            |
| [Staff-v1 compatibility](https://github.com/waitron-io/waitron-cloud/blob/ca5d2a996b93d16c55ccb79b8c3d2228792b5090/docs/waitron-integration-contract.md#existing-staff-v1-compatibility-facts) | “Neither is a transport grant or writer permission.”                                                                                         | Keep the existing control lease and machine proof separate from transport and writer authority. |

| Plan gate                 | Intake status and required next agreement                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G0, owner                 | Complete plan and all cuts approved. No repeat build question is needed.                                                                                                                                                                                                                                                                                                                                                      |
| G1, appliance and helper  | Lane E and Lane G are named; exact consumer pins and accepted artifact digests remain open. Return versioned positive/rejection vectors and agree authenticated bytes/actions, identity bindings, the three counters, certificate invalidation mapping, reports/replay and establishment/recovery. Pin helper framing, owned resources, addresses/ports, IPv4/IPv6 and expiry/removal rules before the T1 codec or T3 helper. |
| G2, current authority     | Pending the actual A947 interface and Cloud agreement. Inspect its eventual landed source and withdrawal/freshness result before real admission. Membership, installation status and a primary-role boolean supply no substitute. Isolated authority fixtures remain permitted.                                                                                                                                               |
| G3, staff v1              | Existing opt-in, test-only v1 compatibility reaffirmed. Agree response-byte/request-time bounds, polling/jitter/retry hints, reconciliation deadline, renewal and key cadence before T7/T8. Production issuance stays separately gated.                                                                                                                                                                                       |
| G4, public upstream       | Pending an independent issuer/trust, purpose, authentication, bounds, renewal/revocation and connection-closure contract before T10's adapter.                                                                                                                                                                                                                                                                                |
| G5, moves and replacement | Pending predecessor/phases, conditional commit/status, retirement/drain/expiry and recovery epochs before T11's adapters.                                                                                                                                                                                                                                                                                                     |
| G6, routing and privacy   | Return the versioned empty manifest and canonical digest, shared raw-request normalization vectors, authenticated gateway/venue/endpoint/epoch context and bounded diagnostic schema before cross-repository parsers or diagnostic export. A980/D101 flow acceptance precedes real metadata/traffic processing. Customer product agreements remain separate.                                                                  |
| G7, runtime and devices   | No runtime/device qualification is supplied by this intake. Keep real admission disabled until the applicable helper/host, executable pins, DNS/issuer and device/origin evidence is accepted.                                                                                                                                                                                                                                |

Keep timer policy explicit in synthetic fixtures. The plan's proposed ten-minute
transport grant, one-minute attempts, 30-second drain and CSR backoff are not accepted
runtime defaults. The existing one-hour control lease and 60-second proof window
keep their staff-v1 meanings.

Resolve the remaining artifact requests between Lane E and Lane G in both sides'
ledgers, coordinating D88 and gateway deployment with Lane D. Before coding each
affected adapter, record its versioned artifact, acceptance digest, both consumer
revisions and allowed scope in the canonical Cloud contract and this intake. The
published review is a response to the request, not acceptance of those artifacts.
No repeat owner build question is needed. Keep A947's actual authority interface,
the revised A1018 handover and D88 cold recovery as their separate dependencies.

### Local helper proposal for Lane G review

The [local-helper v1 proposal](../superpowers/specs/2026-10-23-a951-local-helper-v1-proposal.md)
returns the G1/T3 process and network boundary requested by Cloud. Lane E owns this
proposal; Lane G must accept or amend it in the canonical contract. Its proposed
bounds and wire examples are review material, not runtime defaults or observed
host behaviour. No helper implementation or real admission is supplied here.

Keep the helper agreement separate from the G1 appliance authentication and
recovery artifact, G2 current authority, G4 public-upstream trust, G5 moves and
G6 routing/diagnostics. Before affected code, record the accepted version/digest,
both consumer revisions and allowed scope in both repositories. The proposal's
publication hash identifies the review material; it is not an acceptance digest.

### Routing proposal for Lane G review

The [routing v1 proposal](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/specs/2026-10-23-a951-routing-v1-proposal.md)
returns the G6/T4 empty manifest, raw-request refusal vectors and local verified
forwarding-context boundary. Lane E and Lane G must agree its exact artifact and
consumer revisions before shared parser code. Its examples and limits are proposed
choices, not accepted routing policy or runtime evidence. Both production customer
manifests stay empty.

G4 must separately agree the upstream peer authentication and context mapping.
The G6/T13 diagnostic schema and A980/D101 processing acceptance remain open;
this routing proposal settles neither. No customer product or service is enabled.

### Appliance proposal for Lane G review

The [appliance v1 proposal](https://github.com/clintongormley/waitron/blob/cb1aeeb7b2/docs/superpowers/specs/2026-10-23-a951-appliance-v1-proposal.md)
returns G1/T1's authenticated messages, trust, counter and recovery boundary.
Its concrete formats and limits are proposed engineering choices. Lane E and
Lane G must record acceptance, the exact artifact digest, both full consumer
revisions and allowed scope before the affected codec or state adapter starts.
The helper and routing proposals remain separate, unaccepted artifacts.

Keep actual A947 authority, staff-v1 policy, public-upstream trust, moves,
diagnostic/privacy and runtime qualification as their scoped gates. Publication
of this proposal supplies no recovery permission, writer activation or real
remote admission. It requires no repeat owner build question.

### Earlier source inventory

The document digests below retain the initial inspection at Cloud
`d0f89fbf105f4b15360bf21821b8b22d6fffe0d8`. They are historical source
receipts, not accepted artifact digests or runtime qualification. Use the dated
response above for the current disposition; retain the A1018 handover revision
when reconciling later Cloud publications.

| Cloud document at the earlier pin                                   | SHA-256                                                            |
| ------------------------------------------------------------------- | ------------------------------------------------------------------ |
| `docs/waitron-integration-contract.md`                              | `1b0f35cff8cc7a69b79d9d785fa0f6058f387f385fadec63a97c3f6f720ef4b3` |
| `docs/product-and-platform.md`                                      | `f3ccc126d829b380d2bf31a4983406a4a15c05fc156454e8cd359ff9bbbb18ff` |
| `docs/superpowers/specs/2026-10-22-cloud-data-protection-design.md` | `34c27c92f952b2499c140533efd9193063821348977bf8fa83003001acf459d1` |


## Locked emergency-copy API

To qualify a restored copy before Cloud's launcher exists, build the server package and run
`node apps/server/dist/cloud-locked-entry.js`. This separate entry places the fresh copy and
serves the emergency page, `/health`, `/api/node` and `/locked-api/` endpoints over HTTPS. It does
not call ordinary boot. Cloud hosting, declaration and activation remain unfinished.

Supply `WAITRON_LOCKED_COPY` as a JSON launch object with `binding`, `venueDir`, `stateDir`,
`environment`, `cloud`, `tls: {certFile, keyFile}`, `origin`, `hostname` and `port`.
`cloud` is the fresh installation's control credentials (`origin`, `publicKey`, `privateKey`,
`environment` and `view.registration`). The optional `migrationsRoot` defaults to the bundle's
`drizzle` directory; source tests use `null`. This is the local entry adapter; no Cloud launcher
has been qualified against it. Keep source vault keys out of the process environment.

Supply `WAITRON_LOCKED_TOTP_KEYS` using the
[agreed purpose-key shape](../superpowers/plans/2026-11-17-a1188-locked-totp-purpose-keys.md)
and [shared synthetic examples](../superpowers/plans/2026-11-17-a1188-locked-totp-examples.md).
The child removes that payload from `process.env` before locking or placing the copy, and removes
the launch object after reading it. The keys remain in memory until the process exits. Removing
an environment variable does not promise that the operating system cannot show its startup value.

POST `/locked-api/session` from the emergency origin with `email`, `password` and either `totp`
or `recoveryCode`. An active person needs an enrolled authenticator and `node.manage`.
The response names `personId`, `displayName`, `copyOperationId`, `signedInAt`, `expiresAt`, `copyExpiresAt` and `remainingMs`,
and sets a Secure, HttpOnly, SameSite=Strict cookie. GET reads it; DELETE ends it. Sessions expire
after ten minutes, capped by the original copy deadline or TLS certificate expiry. Recovery-code use is
remembered only in this process; it does not consume the stored row. Authentication, sessions and
control renewals write neither database. Restarting keeps the original copy deadline and drops
all sessions. The process closes its immutable readers and exits on shutdown, deadline or required
control failure. A failed control check or expired control lease is logged and exits non-zero. Year-sized placement and start timing remain unqualified.

Build the separate emergency page with `pnpm --filter @waitron/setup build:emergency` before
starting the locked entry. Its default directory is `apps/setup/emergency/dist`; set
`emergencyAppDir` in the launch object to use a packaged copy. The ordinary setup build is separate.
Open the copy's HTTPS origin to sign in with your password and authenticator or recovery code.
After sign-in, you see your name, the copy's latest stop time, Cloud's last known contact with
the old box and any reason Cloud would refuse to start the venue. **Check again** retries an
unavailable status. The page offers no activation yet.

GET `/locked-api/status` requires the same locked session and checks the current copy against
Cloud's signed `emergency-copy-status` exchange. The HTTPS listener test uses a local Cloud
stand-in. A real venue needs Cloud P6's launcher and copy status endpoint.
Its owner-account link comes from `/locked-api/context`, using the server's configured Cloud origin.
The page uses the server's remaining session time, so a fast device clock does not end sign-in early.
