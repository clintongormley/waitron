# Find the venue’s address by name (A1662 part 2)

“also, we can autocomplete on the venue's name as well, not just the street” (owner, 29 November,
relayed by waitron-54). The backlog asks for an address from the name. In connected Spanish setup,
type in **Venue name** and choose a business to fill its editable address. Keep the name you typed
so you control how the venue's name is written. Check the address and press **Next**, or enter it by hand. Prepare and
eligible live rehearsals use the existing Cloud gate. Demo and configuration imports keep manual
entry. The owner's note names the demo box. Its setup mode is unverified.

1. **Try the existing route first.** Under ADDRESS-PROOF, use the isolated
   `waitron-feat-e-a1662-venue-name-suggestions` setup box. Point its Cloud origin at Test Cloud.
   In Prepare, open **Sign in to Waitron Cloud** with a Test Cloud account and return to Venue
   in the same tab. Use the test HTTPS return address agreed with Lane J. The watcher's 14:04
   note records a successful signed lookup with the replacement Maps key.
   Type public venue names into the current venue Street field. Cloud at `1f2252e57` validates
   each selected label as an address line (`address-lookup-google.ts:88–107`). Try about 15 venues across single sites, same-name
   branches, the Canaries and an incomplete street label. Reopen Venue before each case to reset
   its search allowance and enter one whole name. Record the exact filled street, postcode, city
   and province against the public address. Proceed when the matches fill those fields correctly
   and the labels distinguish same-name branches. A missing match or wrong fill, including a
   business name in Address line 1, goes to step 3. Count a Google 503 as a provider outage.
   Google says the label usually contains the business name
   and address.
   [Places Autocomplete reply](https://developers.google.com/maps/documentation/places/web-service/reference/rest/v1/places/autocomplete#PlacePrediction)
2. **If the existing route fills the address, make the setup-only change.** In
   `apps/setup/src/screens/venue-screen.ts`, put the existing `wt-address-lookup` on Venue name
   with its current label, errors, help, `name="venueName"` and Enter handling. Pass the provider
   without the street-word filter. Reuse the venue fill and credit on Street. Cancel both venue
   lookups on any manual venue-address or province edit. Keep the component's own cancellation
   on name or country changes. Each field has its own five searches. Show an address from another
   country under the field where you chose it. In
   `venue-screen.address-lookup.test.ts`, first fail, then pass keyboard selection that fills the
   address and keeps the typed name, and a held reply after a manual postcode edit.
   Rerun its existing street and unavailable-provider cases. Estimate 35–60 production and 45–75
   test lines. Update the English and Spanish Servers guides at `#setup-cloud-sign-in` to say that
   you can choose a business from Venue name and check its address, and that the search text may
   go to Google Maps. Use the 13:56 demo-box readback in the PR. Close the backlog entry after
   confirmation on the connected box.
3. **If the existing route fails, hand the measured failure to the watcher for Lane J.** If it
   returns a business label that validates to the wrong address, Cloud may need to identify the
   selected place and return its structured Spanish address. If the business is absent, first
   determine what kept it out of the predictions. Settle any new provider charge and cap with the
   watcher before planning a Cloud change. The current two-service budget stays in force.

### D663 handoff, 30 November 2026

The first trial found omitted street numbers and postcodes and business names copied into the
street. After [Cloud #1511](https://github.com/waitron-io/waitron-cloud/pull/1511) merged, the
watcher cleared the box contract at 00:37. In `apps/server/src/cloud-address-lookup.ts`, preserve
usable candidate `placeId` values and sign a version 1 validation with `selectedPlaceId` or
`selectedText`. In `packages/country-packs/src/cloud-address-provider.ts`, associate the ID with
its search. `apps/setup/src/api/cloud-address-provider.ts` lets a partial draft reach the venue
form. The server test checks the signed request. The country-packs and setup app tests check the
chosen place, text fallback and editable draft. The watcher cleared up to 15 repeat searches at
00:52 after Lane J opens the private Test Cloud window. Compare the street line, street number
and postcode against the first trial before landing.

At 01:00 the watcher confirmed that setup leaves any missing part blank for the person to fill in.
Only the setup route exposes and accepts place IDs. The dashboard and till routes keep their
text-only searches. The watcher accepted the measured +83 product and +138 test lines with the
three boundary checks kept. The setup-only restriction and its server checks bring the branch
to +95 product and +153 test lines.
