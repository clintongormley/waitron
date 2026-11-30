# A1703 Pay with a separate card machine

When your device can record a payment taken on a separate card machine and Pay offers no reader
charge, choose the large **Card** button to open the existing entry step. **Cash** sits below it on
an upright phone or a till. When cash is the only way the device can take payment, **Cash** is filled.

Lane H’s A1703 queue entry records the owner’s 30 November 13:23 picker answer “Yes, big Card
button (Recommended)” to “On a device that can't charge on a reader but may key cards, show a big
"Card" button beside Cash that records a payment taken on the separate machine. Done as a separate
small change.” The [A1695 Pay review](2026-11-30-o-a1695-pay-matches-ah2.md#the-owners-answer-and-what-is-built-2026-11-30) records why the question came up.
The watcher cleared this plan with changes at 14:54 and confirmed A1695 had landed in #4780 at
19:54. The 19:16 watcher relay records the owner’s answer “Fill Cash when alone (Recommended)” to
“Should Cash become the filled teal button when it's the only way left?”

- [ ] In `apps/till/src/widgets/bill-pay-dialog.test.ts`, check that Card is the main button on a
  handheld and a till with no reader charge and permission to key cards. Press it and check that
  the manual entry opens. Check that Cash is filled when it is the only way to pay. Run the tests
  and watch them fail before editing the product. The existing manual entry test covers the payment
  details.
- [ ] In `bill-pay-dialog.ts`, choose the filled action from the existing reader and device
  capabilities. In `quiet-pay.ts`, give Card the reader action's place ahead of Cash, using the
  existing button bar. Keep its existing click, disabled rule and test hook. Keep the desktop
  fallback link in place. The presented-bill form and payment requests are outside this change.
- [ ] Update the English and Spanish guides and the design system. Run the edited widget suite and
  the guide content and link checks. Capture current and proposed Pay in light mode, in English and
  Spanish, on a handheld and till. Include one reader control in English. Send the pictures to Lane P
  and then the owner before landing.

Estimate 20–35 added product lines and 35–60 added test lines. Allow about 16 changed lines for
guides and design. Use the Lane H finish-branch gates and current-head CI.
