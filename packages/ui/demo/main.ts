import { html, nothing, render } from "lit";
import { invoiceIdentifierFields } from "../src/invoice-identifier-fields.js";
import { sharedTaxIdFields, type SharedTaxId } from "../src/shared-tax-id-fields.js";
import {
  DROPDOWN_ICONS,
  applyTokens,
  registerIcons,
  periodStepper,
  periodStepperStyles,
  tickList,
  tickListStyles,
  type FloorMapFill,
  type FloorMapTable,
  type TableSelect,
  type WtDataTable,
} from "../src/index.js";
import "../src/components/wt-button.js";
import "../src/components/wt-icon-button.js";
import "../src/components/wt-card.js";
import "../src/components/wt-disclosure.js";
import "../src/components/wt-dialog.js";
import "../src/components/wt-invoice-email-dialog.js";
import "../src/components/wt-report-dialog.js";
import "../src/components/wt-text-preview.js";
import "../src/components/wt-modal.js";
import "../src/components/wt-form-actions.js";
import "../src/components/wt-form-error-summary.js";
import "../src/components/wt-data-table.js";
import "../src/components/wt-icon.js";
import "../src/components/wt-input.js";
import "../src/components/wt-file-input.js";
import "../src/components/wt-textarea.js";
import "../src/components/wt-price-input.js";
import "../src/components/wt-number-stepper.js";
import "../src/components/wt-stepper.js";
import "../src/components/wt-share-list.js";
import "../src/components/wt-spinner.js";
import "../src/components/wt-switch.js";
import "../src/components/wt-segmented-control.js";
import "../src/components/wt-slider.js";
import "../src/components/wt-tabs.js";
import "../src/components/wt-row-actions.js";
import "../src/components/wt-menu-row.js";
import "../src/components/wt-help-switch.js";
import "../src/components/wt-help-tooltip.js";
import "../src/components/wt-combobox.js";
import "../src/components/wt-address-lookup.js";
import "../src/components/wt-colour-chooser.js";
import "../src/components/wt-count-badge.js";
import "../src/components/wt-initials.js";
import "../src/components/wt-sum-lines.js";
import "../src/components/wt-choice-row.js";
import "../src/components/wt-floor-plan-canvas.js";
import "../src/components/wt-floor-map.js";
import "../src/components/wt-sheet.js";
import "../src/components/wt-step-sheet.js";
import "../src/components/wt-dish-facts.js";
import "../src/components/wt-answer-row.js";
import "../src/components/wt-count-row.js";
import "../src/components/wt-course-heading.js";
import "../src/components/wt-selecting-header.js";
import "../src/components/wt-toast.js";
import "../src/components/wt-notice.js";
import "../src/components/wt-banner.js";
import "../src/components/wt-stop-screen.js";
import "../src/components/wt-master-key-box.js";
import "../src/components/wt-master-key-input.js";
import "../src/components/wt-relative-time.js";
import "../src/components/wt-language-chooser.js";
import "../src/components/wt-theme-chooser.js";
import "../src/components/wt-venue-logo.js";
import "../src/components/wt-powered-by.js";
import "../src/components/wt-waitron-lockup.js";
import { WAITRON_LOCKUP_DARK_URL, WAITRON_LOCKUP_URL } from "../src/waitron-lockup.js";
import { MASTER_KEY_FIELD_WORDS } from "@waitron/recovery-pack/src/i18n/master-key-field.js";
import { MAX_PACK_PDF } from "@waitron/recovery-pack/src/pack-file.js";

registerIcons({
  ...DROPDOWN_ICONS,
  cart: "M1 2 h3 l2 8 h7 l2 -6 H5",
  plus: "M7.25 2.5H8.75V7.25H13.5V8.75H8.75V13.5H7.25V8.75H2.5V7.25H7.25Z",
  minus: "M2.5 7.25H13.5V8.75H2.5Z",
});

const panel = (theme: "light" | "dark") => `
  <div class="panel" data-theme="${theme}">
    <h2>${theme}</h2>
    <wt-segmented-control label="Ordered on its own by" value="public"></wt-segmented-control>
    <div class="row">
      <wt-button variant="primary">Pay</wt-button>
      <wt-button variant="secondary">Cancel</wt-button>
      <wt-button href="#dialog-examples-${theme}">Dialog examples</wt-button>
      <wt-button variant="danger">Void</wt-button>
      <wt-button variant="ghost"><wt-icon name="cart"></wt-icon> Basket</wt-button>
      <wt-button shape="round" variant="primary" aria-label="Add"
        ><wt-icon name="plus"></wt-icon
      ></wt-button>
    </div>
    <div class="row">
      <wt-icon-button label="Add" icon="plus"></wt-icon-button>
      <wt-icon-button class="demo-icon-toggle" label="Select basket" icon="cart"></wt-icon-button>
      <wt-icon-button label="Remove" icon="minus" disabled></wt-icon-button>
    </div>
    <div class="row">
      <wt-button size="sm">sm</wt-button>
      <wt-button size="md">md</wt-button>
      <wt-button size="lg">lg</wt-button>
    </div>
    <div class="row">
      <wt-button loading>Searching…</wt-button>
      <wt-button variant="secondary" unavailable>Pay</wt-button>
      <wt-button variant="primary" unavailable>Charge</wt-button>
      <wt-spinner size="sm" label="Loading"></wt-spinner>
      <wt-spinner label="Loading"></wt-spinner>
      <wt-spinner size="lg" label="Loading"></wt-spinner>
      <wt-placeholder style="width: 72px; height: 36px"></wt-placeholder>
    </div>
    <div class="row">
      <wt-count-badge count="3"></wt-count-badge>
      <wt-count-badge count="12" tone="warning"></wt-count-badge>
      <wt-count-badge count="120" tone="error"></wt-count-badge>
      <wt-count-badge count="5" tone="notice"></wt-count-badge>
      <wt-initials name="Javier Torres"></wt-initials>
      <wt-initials name="Javier Torres" size="lg"></wt-initials>
    </div>
    <wt-sum-lines
      style="margin-bottom:16px"
      label="What one hour of work costs"
      total-label="One hour of work costs"
      total="€18.17"
    ></wt-sum-lines>
    <wt-sum-lines
      style="margin-bottom:16px"
      label="Time off owed"
      total-label="Owed today"
      total="8 h"
    ></wt-sum-lines>
    <div>
      <wt-choice-row heading="Demo">A practice server. Nothing is filed to AEAT.</wt-choice-row>
      <wt-choice-row heading="Prepare your restaurant">Enter your real menus, then practise.</wt-choice-row>
      <wt-choice-row heading="Live">The real thing. Every sale is filed to AEAT.</wt-choice-row>
    </div>
    <wt-toast open message="2 new alerts" close-label="Close" duration="0"></wt-toast>
    <section class="demo-suggestions" style="font-family:var(--wt-font-family); font-size:var(--wt-font-size-md); color:var(--wt-color-text); display:grid; gap:var(--wt-space-3); padding:var(--wt-space-4); background:var(--wt-color-surface)">
      <wt-banner tone="suggestion" action-label="Review">
        <span slot="message"><strong>149 items</strong> to review</span>
        <wt-button slot="secondary" variant="secondary">Accept all</wt-button>
      </wt-banner>
      <div style="overflow:auto; height:calc(2 * var(--wt-tap-min) + var(--wt-space-2))">
        ${["English", "French", "Catalan"]
          .map(
            (language) => `
          <section style="min-height:calc(2 * var(--wt-tap-min) + var(--wt-space-2)); display:grid; align-content:start; gap:var(--wt-space-2)">
            <h3 tabindex="-1" style="margin:0; font:inherit; font-weight:bold; outline:none">${language}</h3>
            <wt-input label="Customer-facing name" value="Soup" suggestion="Suggested">
              <wt-icon-button slot="end" icon="undo" label="Undo suggestion"></wt-icon-button>
            </wt-input>
          </section>`,
          )
          .join("")}
      </div>
      <wt-form-actions slot="footer">
        <wt-button slot="cancel" variant="secondary">Close</wt-button>
        <wt-button slot="secondary" variant="secondary">Skip</wt-button>
        <wt-button variant="primary">Save and next</wt-button>
      </wt-form-actions>
    </section>
    <wt-banner message="Waitron was updated." action-label="Reload"></wt-banner>
    <wt-banner tone="neutral" message="Switching to Station…"></wt-banner>
    <wt-banner action-label="Show only these" action-variant="link">
      <wt-icon slot="icon" name="warning" aria-hidden="true"></wt-icon>
      <span slot="message"><strong>2 printers need attention.</strong> Shown first.</span>
    </wt-banner>
    <wt-banner tone="warning" message="Online bookings are paused for today. Other dates stay open." action-label="Resume online bookings" action-variant="secondary" action-loading></wt-banner>
    <wt-banner variant="panel" danger-icon="no-wifi" message="Can't reach the box." action-label="Try again" action-variant="secondary"></wt-banner>
    <wt-button class="open-stop-screen">Show disk warning</wt-button>
    <wt-stop-screen heading="Disk full" description="Waitron cannot operate.">
      <wt-button>Resume demo</wt-button>
    </wt-stop-screen>
    <p><wt-notice duration="0">Unpaired</wt-notice></p>
    <wt-master-key-box></wt-master-key-box>
    <wt-master-key-input required></wt-master-key-input>
    <p>
      Updated
      <wt-relative-time
        datetime=${new Date(Date.now() - 12 * 60_000).toISOString()}
        locale="en-GB"
      ></wt-relative-time>
      · Closes
      <wt-relative-time
        datetime=${new Date(Date.now() + 4 * 60_000 + 30_000).toISOString()}
        locale="en-GB"
        future
      ></wt-relative-time>
    </p>
    <wt-card raised>
      <span slot="header">Ticket</span>
      <wt-input label="Weight (kg)" value="1.25"></wt-input>
      <wt-input name="demo-password" label="Password" type="password" autocomplete="off"></wt-input>
      <div class="row" style="margin-top:16px">
        <wt-switch label="Training mode"></wt-switch>
        <wt-switch label="Enabled" checked></wt-switch>
        <wt-switch label="Bill requested" size="menu"></wt-switch>
      </div>
      <div class="row" style="margin-top:16px">
        <wt-slider label="Columns" name="columns" min="2" max="6" value="4"></wt-slider>
        <wt-slider label="Columns" min="6" max="10" value="6" disabled></wt-slider>
        <wt-slider label="Columns" min="2" max="6" value="2" error="Pick a number from 2 to 6"></wt-slider>
      </div>
      <div class="row" style="margin-top:16px">
        <wt-combobox
          label="Favourite tag"
          placeholder="Choose a tag"
          class="demo-combobox"
          allow-add
        ></wt-combobox>
        <wt-combobox
          label="Dietary tags"
          placeholder="Choose tags"
          class="demo-multi-combobox"
          multiple
          allow-add
        ></wt-combobox>
      </div>
      <div class="row" style="margin-top: var(--wt-space-4)">
        <wt-combobox variant="boxed" label="Card reader" search="never" class="demo-boxed"></wt-combobox>
        <wt-combobox
          variant="boxed"
          label="Receipt printer"
          search="never"
          class="demo-boxed"
          highlight
        ></wt-combobox>
      </div>
      <div
        class="demo-framed-camera"
        style="margin-top: var(--wt-space-4); padding-inline: var(--wt-space-4)"
      >
        <wt-button variant="secondary" class="start-framed-camera">Show the framed camera</wt-button>
      </div>
      <wt-address-lookup
        label="Street address"
        name="streetAddress"
        placeholder="Street and number"
        country-code="ES"
        unavailable-label="Suggestions are not available."
        class="demo-address-lookup"
        style="margin-top:16px"
      ></wt-address-lookup>
      <div class="row" style="margin-top:16px">
        <wt-colour-chooser
          label="Colour"
          name="colour"
          value="blue"
          class="demo-colour-chooser"
        ></wt-colour-chooser>
        <wt-colour-chooser
          label="Colour"
          name="colour-required"
          required
          error="Choose a colour."
          class="demo-colour-chooser"
        ></wt-colour-chooser>
      </div>
    </wt-card>
    <wt-floor-plan-canvas style="height: 240px; margin-top: 16px"></wt-floor-plan-canvas>
    <wt-floor-map style="height: 240px; margin-top: 16px"></wt-floor-map>
    <div class="row">
      <wt-row-actions align="start" label="Table 4" bottom-sheet sheet-heading="Table 4">
        <span slot="trigger">Table 4</span>
        <wt-menu-row action label="Allergies" value="Nuts" chevron divider></wt-menu-row>
        <wt-menu-row action label="Guests" value="3" chevron divider></wt-menu-row>
        <wt-menu-row action label="Name the party" value="Garcia" chevron></wt-menu-row>
      </wt-row-actions>
      <wt-row-actions align="start" label="Till menu" bottom-sheet style="--wt-menu-sheet-bottom-offset: 80px; --wt-menu-row-height: 46px">
        <span slot="trigger">Till menu</span>
        <div data-sheet-heading>Tonight in the dining room</div>
        <wt-menu-row action label="Add a spare table" value="3" chevron divider></wt-menu-row>
        <wt-menu-row action label="Taken off" value="1" chevron divider></wt-menu-row>
        <wt-menu-row action label="Back to the Dinner plan" chevron></wt-menu-row>
      </wt-row-actions>
    </div>
    <wt-card style="margin-top: 16px">
      <wt-menu-row href="#recovery-pack" label="Recovery pack" value="Made 20 Dec" chevron divider></wt-menu-row>
      <wt-menu-row href="#off-box-storage" label="Off-box storage" value="Yesterday 02:52" chevron>
        <div slot="below">
          <wt-lozenge tone="danger">Failed</wt-lozenge> The storage did not answer in time.
        </div>
      </wt-menu-row>
    </wt-card>
    <wt-sheet heading="Tables" style="margin-top: 16px">
      <p>Table 1 · Table 2 · Table 3</p>
    </wt-sheet>
    <div class="row">
      <wt-button variant="secondary" class="open-step-sheet">Step sheet</wt-button>
      <wt-step-sheet heading="Why?" back-label="Cancel 1 Croquettes · started, don't charge">
        <wt-menu-row action label="Entry error" chevron divider></wt-menu-row>
        <wt-menu-row action label="Item not available" chevron></wt-menu-row>
      </wt-step-sheet>
      <wt-button variant="secondary" class="open-form-sheet">Form sheet</wt-button>
      <wt-step-sheet modal form-layout heading="Refund a payment" close-label="Close refund">
        <wt-answer-row payment-icon="card" label="Card ending 0817" description="Paid €25" current>
        </wt-answer-row>
        <wt-answer-row payment-icon="cash" label="Cash" description="Paid €15"></wt-answer-row>
        <wt-form-actions slot="footer">
          <wt-button slot="cancel" variant="secondary" class="close-form-sheet">Cancel</wt-button>
          <wt-button variant="primary" class="close-form-sheet">Refund €10</wt-button>
        </wt-form-actions>
      </wt-step-sheet>
    </div>
    <div style="margin-top: 16px; max-width: 390px">
      <wt-dish-facts caption="Sent 13:16 by Clinton · Kitchen" heading="2 Croquettes" price="€15.60">
        Ham · <strong>Note:</strong> one without parsley<br />Fired 12 min ago · 0 of 2 served
        <span slot="pills">Guest allergy</span>
      </wt-dish-facts>
      <wt-count-row label="How many" value="1" min="1" max="2"></wt-count-row>
      <wt-count-row class="demo-blank-count" label="Guests" min="1" max="99" clearable></wt-count-row>
      <wt-count-row
        class="demo-blank-count"
        label="Seats"
        min="1"
        max="999"
        required
        error="Enter 1 to 999"
      ></wt-count-row>
      <wt-answer-row label="Started" description="Charge it" amount="€7.80"></wt-answer-row>
      <wt-answer-row label="Kitchen" description="Making it now" current></wt-answer-row>
      <wt-answer-row label="Manager special" description="Anything" mark="Manager"></wt-answer-row>
      <wt-answer-row label="Complaint" description="Free or a percentage" chevron></wt-answer-row>
      <wt-answer-row
        label="Full invoice F/3"
        description="Booking for 14 Dec 2026"
        amount="€1,000.00"
        opens
      ></wt-answer-row>
      <wt-answer-row label="Bar" description="Sending…" busy></wt-answer-row>
      <wt-answer-row label="Terrace" disabled></wt-answer-row>
      <wt-answer-row label="Not made" description="Don't charge" tone="danger"></wt-answer-row>
    </div>
    <wt-course-heading mark="sent" mark-label="Sent" style="margin-top: 16px">
      Drinks · fired 12 min ago
    </wt-course-heading>
    <wt-course-heading>
      Mains · held
      <wt-button slot="end" variant="secondary">Fire</wt-button>
    </wt-course-heading>
    <wt-selecting-header open label="3 selected" cancel-label="Cancel" style="margin-top: 16px"></wt-selecting-header>
    <wt-selecting-header
      layout="dashboard"
      open
      label="3 selected"
      cancel-label="Cancel"
      more-label="More actions"
    ></wt-selecting-header>
    <wt-selecting-header
      layout="dashboard"
      open
      label="1 selected"
      cancel-label="Cancel"
      select-all-label="Select all"
      selected-count="1"
      selectable-count="3"
    ></wt-selecting-header>
    <div style="max-width:320px">
      <wt-selecting-header
        layout="dashboard"
        open
        label="2 selected, 1 hidden"
        cancel-label="Cancel"
        more-label="More actions"
      ></wt-selecting-header>
    </div>
    <div class="row" style="margin-top:16px; flex-direction:column; align-items:stretch">
      <wt-disclosure heading="Kitchen" summary="No options">
        <wt-input label="Kitchen note"></wt-input>
      </wt-disclosure>
      <wt-date-range-filter heading="Dates" chosen="this-month"></wt-date-range-filter>
      <wt-disclosure heading="Long-form fields">
        <wt-textarea label="Description" hint="Shown to customers on the menu."></wt-textarea>
        <wt-textarea label="Kitchen note" value="No onion" maxlength="200" required></wt-textarea>
        <wt-textarea label="Allergens" error="Enter no more than 200 characters."></wt-textarea>
        <wt-textarea label="Previous note" value="No salt" disabled></wt-textarea>
      </wt-disclosure>
      <wt-disclosure heading="Descriptors" summary="2 tags" open>
        <wt-switch label="Vegetarian" checked></wt-switch>
      </wt-disclosure>
      <wt-disclosure heading="Nutritional information" summary="Check this field" has-error>
        <wt-input label="Calories" invalid error="Enter a number."></wt-input>
      </wt-disclosure>
    </div>
    <div class="row" style="margin-top:16px; flex-direction:column; align-items:stretch">
      <wt-price-input
        class="demo-price"
        label="Price (comma decimal)"
        name="price-comma"
        value="1,8"
        unit="ea"
        locale="es-ES"
      >
      </wt-price-input>
      <wt-price-input
        class="demo-price"
        label="Price"
        name="price"
        placeholder="1.8"
        unit="ea"
        locale="en-GB"
      >
      </wt-price-input>
      <wt-price-input
        class="demo-price"
        label="Price by weight"
        name="price-by-weight"
        unit="kg"
        error="Enter a price."
      >
      </wt-price-input>
      <wt-price-input label="VAT rate" name="vat-rate" fixed-unit unit="%" value="21">
      </wt-price-input>
    </div>
    <div class="row" style="margin-top:16px">
      <wt-number-stepper
        label="Minimum"
        name="minimum"
        min="1"
        clearable
        placeholder="None"
      >
      </wt-number-stepper>
      <wt-number-stepper
        label="Maximum"
        name="maximum"
        min="1"
        clearable
        placeholder="None"
      >
      </wt-number-stepper>
      <wt-number-stepper
        label="Quantity"
        name="quantity"
        value="1"
        min="1"
        max="1"
      >
      </wt-number-stepper>
      <wt-number-stepper label="Late after" name="late-after" value="15" min="1" unit="min">
      </wt-number-stepper>
    </div>
    <div class="row" style="margin-top:16px">
      <wt-stepper label="Burger" value="2" min="1"></wt-stepper>
      <wt-stepper class="demo-stepper-bin" label="Burger" value="1" min="1" max="1"></wt-stepper>
      <wt-stepper label="Burger" value="2" disabled></wt-stepper>
    </div>
    <div class="row" style="margin-top:16px">
      <wt-stepper variant="round" label="Guests" value="3" min="1"></wt-stepper>
    </div>
    <div
      class="row demo-period-stepper"
      style="margin-top:16px; align-items:center; font-family:var(--wt-font-family); color:var(--wt-color-text)"
    ></div>
    <wt-share-list class="demo-share-list" label="Shares"></wt-share-list>
    <wt-file-input name="photo" label="Photo" required accept="image/jpeg,image/png,image/webp" hint="JPEG, PNG or WebP, up to 20 MB"></wt-file-input>
    <wt-file-input name="photos" label="Photos" multiple compact></wt-file-input>
    <wt-tabs label="Venue settings">
      <section slot="status"><p>Choose Team to manage your staff in a table.</p></section>
      <section slot="team">
        <div class="row">
          <h3>Team</h3>
          <wt-row-actions align="start" label="Team actions">
            <wt-button icon="menu-add" class="create-member">Add team member</wt-button>
          </wt-row-actions>
          <wt-help-switch></wt-help-switch>
          <span style="position: relative; padding-inline-end: var(--wt-help-badge-target)">
            Selling unit
            <wt-help-tooltip
              mode="help-mode"
              aria-label="Help: Selling unit"
              guide-href="#guide"
              guide-label="Read more in the guide"
              >The unit you sell it in.</wt-help-tooltip
            >
          </span>
          <wt-row-actions label="Menu with help">
            <wt-menu-row help="Changes this person's name, role and PIN." help-label="Help: Edit">
              <wt-button icon="menu-edit">Edit</wt-button>
            </wt-menu-row>
            <wt-menu-row help="Removes this person from the team." help-label="Help: Delete">
              <wt-button icon="menu-delete" variant="danger">Delete</wt-button>
            </wt-menu-row>
          </wt-row-actions>
        </div>
        <wt-data-table class="demo-table" aria-label="Team"></wt-data-table>
      </section>
      <section slot="menu">
        <h3>Menu</h3>
        <wt-input type="search" variant="outlined" name="dish-search" value="Coffee"
          placeholder="Find a dish" clear-label="Clear search"></wt-input>
        <div class="demo-tick-list"></div>
        <wt-data-table class="demo-search-table" aria-label="Menu" searchable></wt-data-table>
      </section>
    </wt-tabs>
    <div id="dialog-examples-${theme}" class="row" style="margin-top:16px">
      <wt-button class="open-dialog">Open dialog</wt-button>
      <wt-button class="open-modal">Open form modal</wt-button>
      <wt-button class="open-report">Report a problem</wt-button>
      <wt-button class="open-invoice-email">Open invoice email</wt-button>
    </div>
    <wt-report-dialog></wt-report-dialog>
    <wt-text-preview label="Example report" text='{
  "code": "route.dish_not_sent",
  "source": "device",
  "version": "1.3.0",
  "time": 1764936000000,
  "count": 2,
  "logs": []
}'></wt-text-preview>
    <wt-invoice-email-dialog></wt-invoice-email-dialog>
    <wt-disclosure heading="Invoice identifier">
      <div class="invoice-identifier"></div>
    </wt-disclosure>
    <wt-disclosure heading="Shared tax ID">
      <div class="shared-tax-id"></div>
    </wt-disclosure>
    <wt-dialog heading="Void sale">
      This creates a corrective record.
      <wt-button slot="footer" variant="danger">Void</wt-button>
    </wt-dialog>
    <wt-modal size="standard" heading="Add printer">
      <wt-input name="printer-name" label="Printer name" value="Kitchen"></wt-input>
      <p>Connect a printer to send orders to your kitchen or print receipts.</p>
      <details>
        <summary>Preview a long form</summary>
        ${Array.from({ length: 16 }, (_, i) => `<p>Additional printer setting ${i + 1}</p>`).join("")}
      </details>
      <wt-form-actions slot="footer">
        <wt-button slot="cancel" variant="secondary" class="close-modal">Cancel</wt-button>
        <wt-button variant="primary" class="close-modal">Save</wt-button>
      </wt-form-actions>
    </wt-modal>
    <wt-modal size="compact" class="member-modal" heading="Add team member">
      <wt-form-error-summary heading="There is a problem with this form"></wt-form-error-summary>
      <wt-input name="member-name" label="Name" required autocomplete="name"></wt-input>
      <wt-form-actions slot="footer">
        <wt-button slot="cancel" variant="secondary" class="cancel-member">Cancel</wt-button>
        <wt-button variant="primary" class="save-member">Save</wt-button>
      </wt-form-actions>
    </wt-modal>
    <wt-language-chooser active="es-ES"></wt-language-chooser>
    <wt-theme-chooser active="device"></wt-theme-chooser>
    ${(["banner", "bar", "sign-in"] as const)
      .map(
        (size) => `<div class="row">
      <wt-venue-logo size="${size}" light="${WAITRON_LOCKUP_URL}" alt="Light only"></wt-venue-logo>
      <wt-venue-logo size="${size}" light="${WAITRON_LOCKUP_URL}" dark="${WAITRON_LOCKUP_DARK_URL}" alt="Light and dark"></wt-venue-logo>
    </div>`,
      )
      .join("")}
    <wt-waitron-lockup style="width: 120px; margin-top: 16px"></wt-waitron-lockup>
    <wt-powered-by label="Powered by"></wt-powered-by>
  </div>
`;

const app = document.querySelector("#app")!;
app.innerHTML = `<div class="panels">${panel("light")}${panel("dark")}</div>`;

for (const el of app.querySelectorAll<HTMLElement>(".panel")) {
  applyTokens(el);
  const suggestions = el.querySelector(".demo-suggestions")!;
  suggestions.querySelector("wt-form-actions")!.jumpTargets = [
    ...suggestions.querySelectorAll<HTMLElement>("section > h3"),
  ];
  for (const field of suggestions.querySelectorAll("wt-input")) {
    field.addEventListener("wt-change", () => (field.suggestion = ""));
    field.querySelector("wt-icon-button")!.addEventListener("click", (event) => {
      field.value = "";
      field.suggestion = "";
      (event.currentTarget as HTMLElement).remove();
      field.focus();
    });
  }
  el.querySelector("wt-dish-facts")!.nutrition = {
    allergens: { gluten: { kinds: ["wheat"] }, eggs: {}, milk: {} },
    diets: ["no_fish"],
    locale: "en",
    contains: "Contains",
    dietary: "Dietary",
  };
  const drinks = [
    { id: "coffee", label: "Coffee" },
    { id: "tea", label: "Black tea", disabled: true },
    { id: "water", label: "Sparkling water" },
  ];
  let selectedDrinks: ReadonlySet<string> = new Set(["tea"]);
  let drinkQuery = "";
  function drawDrinks() {
    const list = tickList({
      rows: drinks,
      getSelected: () => selectedDrinks,
      name: "drink",
      label: "Drinks",
      search: {
        value: drinkQuery,
        placeholder: "Search drinks",
        clearLabel: "Clear search",
        change(value) {
          drinkQuery = value;
          drawDrinks();
        },
      },
      empty: nothing,
      noMatches: "No drinks found",
      selectListed: { label: "Select all listed", accessibleLabel: "Select all listed drinks" },
      countLabel: (count) => `${count} selected`,
      change(value) {
        selectedDrinks = value;
        drawDrinks();
      },
    });
    render(
      html`<style>
          ${tickListStyles.cssText}</style
        >${list.filters}${list.choices}${list.count}`,
      el.querySelector(".demo-tick-list")!,
    );
  }
  drawDrinks();
  const weeks = [
    "23 – 29 Nov 2026",
    "30 Nov – 6 Dec 2026",
    "7 – 13 Dec 2026",
    "28 Dec 2026 – 3 Jan 2027",
  ];
  let week = 1;
  const drawWeek = () =>
    render(
      html`<style>
          ${periodStepperStyles.cssText}</style
        >${periodStepper({
          title: html`<h2>${weeks[week]}</h2>`,
          candidates: weeks,
          previousLabel: "Previous week",
          nextLabel: "Next week",
          previousDisabled: week === 0,
          nextDisabled: week === weeks.length - 1,
          onStep: (by) => {
            week += by;
            drawWeek();
          },
          todayLabel: "Today",
          onToday: () => {
            week = 1;
            drawWeek();
          },
        })}`,
      el.querySelector(".demo-period-stepper")!,
    );
  drawWeek();
  const identifier = el.querySelector<HTMLElement>(".invoice-identifier")!;
  const values: Parameters<typeof invoiceIdentifierFields>[0]["values"] = {
    taxId: "",
    identifierType: "tax-number",
    identifierCountryCode: "",
  };
  const drawIdentifier = () =>
    render(
      invoiceIdentifierFields({
        values,
        numberLabel:
          values.identifierType === "tax-number" ? "Customer NIF, NIE or CIF" : "Document number",
        typeLabel: "Identifier type",
        countryLabel: "Issuing country",
        documentLabel: (type) =>
          type === "tax-number" ? "Spanish tax ID" : type.replaceAll("-", " "),
        countryOptions: () => [
          { value: "FR", label: "France" },
          { value: "ES", label: "Spain" },
        ],
        error: () => "",
        change: (field, event) => {
          if (field === "identifierType")
            values.identifierType = event.detail.value as typeof values.identifierType;
          else values[field] = event.detail.value;
          drawIdentifier();
        },
      }),
      identifier,
    );
  drawIdentifier();
  const drawSharedTaxId = (value: SharedTaxId) =>
    render(
      sharedTaxIdFields({
        ...{ value, error: "", locale: "en-GB", onLeave: () => {} },
        change: drawSharedTaxId,
      }),
      el.querySelector<HTMLElement>(".shared-tax-id")!,
    );
  drawSharedTaxId({ on: true, letters: "B2" });
  const dateRange = el.querySelector("wt-date-range-filter")!;
  dateRange.choices = [
    { key: "this-month", label: "This month" },
    { key: "custom", label: "From / To" },
  ];
  dateRange.from = { name: "from", label: "From", value: "2026-11-01", required: true };
  dateRange.to = { name: "to", label: "To", value: "2026-11-30", required: true };
  dateRange.addEventListener("wt-date-preset", (event) => {
    dateRange.chosen = (event as CustomEvent<{ key: string }>).detail.key;
  });
  dateRange.addEventListener("wt-date-edit", (event) => {
    const { field, value } = (event as CustomEvent<{ field: "from" | "to"; value: string }>).detail;
    dateRange[field] = { ...dateRange[field]!, value };
  });
  const invoiceEmail = el.querySelector("wt-invoice-email-dialog")!;
  invoiceEmail.labels = {
    note: "We'll email your receipt to this address. You can ask for a paper copy at any time.",
    heading: "Send by email",
    address: "Customer email",
    invalid: "Enter a valid email address.",
    send: "Send",
    cancel: "Cancel",
  };
  invoiceEmail.send = () => invoiceEmail.dismiss();
  el.querySelector(".open-invoice-email")!.addEventListener(
    "click",
    () => (invoiceEmail.open = true),
  );
  const password = el.querySelector<HTMLElementTagNameMap["wt-input"]>(
    'wt-input[name="demo-password"]',
  )!;
  password.passwordVisibility = {
    show: "Show password",
    hide: "Hide password",
    shown: "Password shown",
    hidden: "Password hidden",
  };
  for (const selecting of el.querySelectorAll<HTMLElementTagNameMap["wt-selecting-header"]>(
    'wt-selecting-header[layout="dashboard"]',
  ))
    selecting.actions = selecting.selectAllLabel
      ? [{ id: "delete", label: "Delete", destructive: true }]
      : [
          { id: "move", label: "Move to…" },
          { id: "available", label: "Mark available" },
          { id: "unavailable", label: "Mark unavailable" },
          { id: "delete", label: "Delete", destructive: true },
        ];
  const plan = el.querySelector("wt-floor-plan-canvas")!;
  for (const row of el.querySelectorAll<HTMLElementTagNameMap["wt-count-row"]>(".demo-blank-count"))
    row.value = null;
  // A count row draws only the value its page keeps.
  for (const row of el.querySelectorAll("wt-count-row"))
    row.addEventListener("wt-count-change", ((e: CustomEvent<{ value: number | null }>) => {
      row.value = e.detail.value;
      row.error = "";
    }) as EventListener);
  const stepSheet = el.querySelector("wt-step-sheet")!;
  el.querySelector(".open-step-sheet")!.addEventListener("click", () => (stepSheet.open = true));
  stepSheet.addEventListener("wt-step-sheet-dismiss", () => (stepSheet.open = false));
  stepSheet.addEventListener("wt-step-sheet-back", () => (stepSheet.open = false));
  const formSheet = el.querySelector("wt-step-sheet[form-layout]")!;
  el.querySelector(".open-form-sheet")!.addEventListener("click", () => (formSheet.open = true));
  formSheet.addEventListener("wt-step-sheet-dismiss", () => (formSheet.open = false));
  for (const action of formSheet.querySelectorAll(".close-form-sheet"))
    action.addEventListener("click", () => (formSheet.open = false));
  plan.tables = [
    {
      key: "t1",
      label: "T1",
      fixed: false,
      placement: { x: 2, y: 2, width: 8, height: 4, shape: "rect", rotation: 0 },
    },
    {
      key: "t2",
      label: "T2",
      fixed: true,
      placement: { x: 14, y: 2, width: 6, height: 6, shape: "round", rotation: 0 },
    },
    {
      key: "b1",
      label: "Bar 1",
      shortLabel: "B1",
      fixed: false,
      placement: { x: 24, y: 3, width: 2, height: 2, shape: "rect", rotation: 45 },
    },
  ];
  plan.addEventListener("wt-table-select", (e) => {
    plan.selected = (e as CustomEvent<TableSelect>).detail.key;
  });
  const floorMap = el.querySelector("wt-floor-map")!;
  const mapTable = (
    id: string,
    x: number,
    fill: FloorMapFill,
    over: Partial<FloorMapTable> = {},
  ): FloorMapTable => ({
    id,
    label: id,
    placement: { x, y: 2, width: 6, height: 6, shape: "rect", rotation: 0 },
    fill,
    outline: null,
    pulse: null,
    cue: null,
    joinId: null,
    description: fill,
    ...over,
  });
  floorMap.tables = [
    mapTable("1", 0, "free"),
    mapTable("2", 8, "ready", { cue: { icon: "floor-ready", text: "2" } }),
    mapTable("3", 16, "danger", { pulse: "forgotten" }),
    mapTable("4", 24, "free", { outline: "clearing" }),
    mapTable("5", 32, "reserved"),
    mapTable("Terrace 6", 40, "seated", { joinId: "j1" }),
    mapTable("Terrace 7", 46, "seated", { joinId: "j1" }),
    {
      ...mapTable("8", 4, "free"),
      placement: { x: 4, y: 12, width: 6, height: 6, shape: "round", rotation: 0 },
    },
  ];
  const segmented = el.querySelector("wt-segmented-control")!;
  segmented.options = [
    { value: "public", label: "Anyone" },
    { value: "staff_only", label: "Staff only" },
    { value: "not_sold_separately", label: "Nobody" },
  ];
  const tabs = el.querySelector("wt-tabs")!;
  tabs.items = [
    { key: "status", label: "Status" },
    { key: "team", label: "Team" },
    { key: "menu", label: "Menu" },
  ];
  tabs.value = "team";
  const table = el.querySelector<WtDataTable<{ name: string; role: string }>>("wt-data-table")!;
  const memberModal = el.querySelector<HTMLElementTagNameMap["wt-modal"]>(".member-modal")!;
  const nameInput = memberModal.querySelector("wt-input")!;
  const memberErrors = memberModal.querySelector("wt-form-error-summary")!;
  let editing: { name: string; role: string } | undefined;
  const openMember = (row?: { name: string; role: string }) => {
    editing = row;
    memberModal.heading = row ? "Edit team member" : "Add team member";
    nameInput.value = row?.name ?? "";
    nameInput.error = "";
    memberErrors.errors = [];
    memberModal.open = true;
  };
  el.querySelector(".create-member")!.addEventListener("click", () => openMember());
  memberModal.querySelector(".cancel-member")!.addEventListener("click", () => {
    memberModal.open = false;
  });
  memberModal.querySelector(".save-member")!.addEventListener("click", () => {
    if (!nameInput.value.trim()) {
      nameInput.error = "Enter a name.";
      memberErrors.errors = [nameInput.error];
      return;
    }
    const member = { name: nameInput.value.trim(), role: editing?.role ?? "Staff" };
    table.rows = editing
      ? table.rows.map((row) => (row === editing ? member : row))
      : [...table.rows, member];
    memberModal.open = false;
  });
  table.rows = [
    { name: "Ada", role: "Manager" },
    { name: "Bea", role: "Staff" },
  ];
  table.columns = [
    { key: "name", label: "Name", cell: (row: { name: string }) => row.name },
    { key: "role", label: "Role", cell: (row: { role: string }) => row.role },
    {
      key: "actions",
      label: "Actions",
      align: "end",
      pinned: "end",
      cell: (row: { name: string; role: string }) => html`
        <wt-row-actions label=${`Actions for ${row.name}`}>
          <wt-button icon="menu-edit" @click=${() => openMember(row)}>Edit</wt-button>
          <wt-button
            icon="menu-delete"
            variant="danger"
            @click=${() => {
              table.rows = table.rows.filter((member) => member !== row);
            }}
            >Delete</wt-button
          >
        </wt-row-actions>
      `,
    },
  ];

  // viewKey is per theme so the light and dark panels don't share one session-storage entry.
  const searchTable =
    el.querySelector<WtDataTable<{ name: string; category: string; price: number }>>(
      ".demo-search-table",
    )!;
  searchTable.searchLabel = "Search menu";
  searchTable.viewKey = `demo-menu-view-${el.dataset.theme}`;
  searchTable.sortKey = "name";
  searchTable.sortDirection = "ascending";
  searchTable.rows = [
    { name: "Espresso", category: "Drinks", price: 1.8 },
    { name: "Flat white", category: "Drinks", price: 2.0 },
    { name: "Croissant", category: "Bakery", price: 2.2 },
    { name: "Bun", category: "Bakery", price: 2.6 },
    { name: "Omelette", category: "Food", price: 4.5 },
  ];
  searchTable.columns = [
    {
      key: "name",
      label: "Name",
      cell: (row) => row.name,
      sortValue: (row) => row.name,
      searchValue: (row) => row.name,
    },
    {
      key: "category",
      label: "Category",
      cell: (row) => row.category,
      sortValue: (row) => row.category,
      filter: {
        label: "Category",
        allLabel: "All categories",
        multiple: true,
        value: (row) => row.category,
        options: [
          { value: "Drinks", label: "Drinks" },
          { value: "Bakery", label: "Bakery" },
          { value: "Food", label: "Food" },
        ],
      },
    },
    {
      key: "price",
      label: "Price",
      numeric: true,
      cell: (row) => `€${row.price.toFixed(2)}`,
      sortValue: (row) => row.price,
    },
  ];

  const DEMO_TAGS = [
    { value: "dairy-free", label: "Dairy-free" },
    { value: "gluten-free", label: "Gluten-free" },
    { value: "halal", label: "Halal" },
    { value: "kosher", label: "Kosher" },
    { value: "nut-free", label: "Nut-free" },
    { value: "vegan", label: "Vegan" },
    { value: "vegetarian", label: "Vegetarian" },
  ];
  const single = el.querySelector<HTMLElementTagNameMap["wt-combobox"]>(".demo-combobox")!;
  single.options = DEMO_TAGS;
  for (const boxed of el.querySelectorAll<HTMLElementTagNameMap["wt-combobox"]>(".demo-boxed")) {
    boxed.options = [
      { value: "bar", label: "Bar" },
      { value: "terrace", label: "Terrace" },
    ];
    boxed.value = "bar";
  }
  // Added on a tap, because a scanner asks for the camera as soon as it is on the page.
  el.querySelector(".start-framed-camera")!.addEventListener("click", (event) => {
    const scanner = document.createElement("wt-qr-scanner");
    scanner.framed = true;
    scanner.label = "Camera";
    scanner.caption = "Point at a device's QR sticker · scan as many as you need";
    scanner.unavailable = "The camera is not available. Choose from the list.";
    (event.currentTarget as HTMLElement).replaceWith(scanner);
  });
  const address =
    el.querySelector<HTMLElementTagNameMap["wt-address-lookup"]>(".demo-address-lookup")!;
  address.provider = {
    suggest: async ({ query }) => [
      { id: "1", label: `${query} 1`, secondaryLabel: "28013 Madrid" },
      { id: "2", label: `${query} 2`, secondaryLabel: "28013 Madrid" },
    ],
    resolve: async () => ({
      lines: ["Calle Mayor 1"],
      locality: "Madrid",
      administrativeAreaCode: "28",
      postalCode: "28013",
      countryCode: "ES",
    }),
  };
  address.addEventListener("wt-address-chosen", (event) => {
    const { lines } = (
      event as CustomEvent<import("../src/components/wt-address-lookup.js").AddressChosenDetail>
    ).detail.address;
    address.value = lines.join(", ");
  });
  // A property, not a `search-placeholder` attribute: only `allowAdd` declares a kebab-case
  // attribute name, so lit would look for `searchplaceholder` and silently keep the default.
  single.searchPlaceholder = "Search or add new";
  single.addEventListener("wt-combobox-add", ((e: CustomEvent<{ text: string }>) => {
    const option = { value: e.detail.text.toLowerCase(), label: e.detail.text };
    single.options = [...single.options, option];
    single.value = option.value;
  }) as EventListener);

  const multi = el.querySelector<HTMLElementTagNameMap["wt-combobox"]>(".demo-multi-combobox")!;
  multi.options = DEMO_TAGS;
  multi.values = ["dairy-free", "gluten-free", "vegan"];
  multi.searchPlaceholder = "Search or add new";
  multi.addEventListener("wt-combobox-add", ((e: CustomEvent<{ text: string }>) => {
    const option = { value: e.detail.text.toLowerCase(), label: e.detail.text };
    multi.options = [...multi.options, option];
    multi.values = [...multi.values, option.value];
  }) as EventListener);

  const DEMO_COLOURS = [
    { value: "red", label: "Red", fill: "var(--wt-color-palette-red)", usedBy: ["Waiter"] },
    { value: "amber", label: "Amber", fill: "var(--wt-color-palette-amber)" },
    {
      value: "blue",
      label: "Blue",
      fill: "var(--wt-color-palette-blue)",
      usedBy: ["Runner", "Cook"],
    },
    { value: "green", label: "Green", fill: "var(--wt-color-palette-green)" },
    { value: "purple", label: "Purple", fill: "var(--wt-color-palette-purple)" },
    { value: "grey", label: "Grey", fill: "var(--wt-color-palette-grey)" },
  ];
  for (const chooser of el.querySelectorAll<HTMLElementTagNameMap["wt-colour-chooser"]>(
    ".demo-colour-chooser",
  )) {
    chooser.choices = DEMO_COLOURS;
    chooser.addEventListener("wt-change", ((e: CustomEvent<{ value: string }>) => {
      chooser.value = e.detail.value;
      chooser.error = "";
    }) as EventListener);
  }

  const PRICE_UNITS = ["ea", "kg", "l"];
  for (const price of el.querySelectorAll<HTMLElementTagNameMap["wt-price-input"]>(
    "wt-price-input",
  )) {
    price.addEventListener("wt-unit-click", () => {
      price.unit = PRICE_UNITS[(PRICE_UNITS.indexOf(price.unit) + 1) % PRICE_UNITS.length];
    });
    price.addEventListener("wt-change", () => {
      price.error = "";
    });
  }

  for (const stepper of el.querySelectorAll<HTMLElementTagNameMap["wt-number-stepper"]>(
    "wt-number-stepper",
  )) {
    stepper.decreaseLabel = (label) => `Decrease ${label}`;
    stepper.increaseLabel = (label) => `Increase ${label}`;
  }
  for (const s of el.querySelectorAll<HTMLElementTagNameMap["wt-stepper"]>(".demo-stepper-bin")) {
    s.removeLabel = (label) => `Remove ${label}`;
  }
  for (const list of el.querySelectorAll<HTMLElementTagNameMap["wt-share-list"]>(
    ".demo-share-list",
  )) {
    list.shares = [
      { name: "Guest 1", detail: "card · tip €2.44", amount: "€24.44", state: "paid" },
      { name: "Guest 2", detail: "card in progress", amount: "€24.43", state: "pending" },
      { name: "Guest 3", detail: "paying now", amount: "€24.43", state: "current" },
      { name: "Guest 4", detail: "to pay", amount: "€24.43", state: "due" },
    ];
  }
}

for (const trigger of app.querySelectorAll<HTMLElement>(".open-dialog")) {
  trigger.addEventListener("click", () => {
    const dialog = trigger.closest(".panel")!.querySelector("wt-dialog") as HTMLElement & {
      open: boolean;
    };
    dialog.open = true;
  });
}

const DEMO_MASTER_KEY = "88DP 74BA YPVB RRM5 XFV2 WPQY B5M5";
const DEMO_KEY_NAME = "2026-11-23 · QZJV";

for (const panel of app.querySelectorAll(".panel")) {
  const keyBox = panel.querySelector("wt-master-key-box")!;
  keyBox.masterKey = DEMO_MASTER_KEY;
  keyBox.keyName = DEMO_KEY_NAME;
  keyBox.pdfUrl = "about:blank";
  keyBox.copy = {
    name: (name) => `Master key · ${name}`,
    download: "Download",
    print: "Print",
    copy: "Copy",
    copied: "Copied.",
    copyFailed: "Copy did not work. Use Download or Print, or write the key down.",
    printFailed: "Your browser blocked printing.",
  };
  const keyInput = panel.querySelector("wt-master-key-input")!;
  keyInput.keyName = DEMO_KEY_NAME;
  keyInput.readPack = async () => async () => ({
    masterKey: DEMO_MASTER_KEY,
    masterKeyName: DEMO_KEY_NAME,
    masterKeyHeldBy: null,
  });
  keyInput.copy = MASTER_KEY_FIELD_WORDS.en;
  keyInput.maxPdfBytes = MAX_PACK_PDF;
  const stopScreen = panel.querySelector("wt-stop-screen")!;
  panel.querySelector(".open-stop-screen")!.addEventListener("click", () => {
    stopScreen.open = true;
  });
  stopScreen.querySelector("wt-button")!.addEventListener("click", () => {
    stopScreen.open = false;
  });
  const report = panel.querySelector("wt-report-dialog")!;
  report.copy = {
    heading: "Report a problem",
    scope:
      "Save only this browser's activity to a file you keep; nothing is stored on the box or sent anywhere.",
    warning:
      "Your description may identify someone. Do not include passwords, payment details or personal information.",
    description: "What happened?",
    preview: "Report preview",
    cancel: "Cancel",
    download: "Download report",
  };
  report.preview = '```json\n{"description":""}\n```';
  panel.querySelector(".open-report")!.addEventListener("click", () => {
    report.open = true;
  });
  report.addEventListener("wt-description-change", (event) => {
    report.description = (event as CustomEvent<{ value: string }>).detail.value;
    report.preview = `\`\`\`json\n${JSON.stringify({ description: report.description }, null, 2)}\n\`\`\``;
  });
  report.addEventListener("wt-report-download", () => {
    report.open = false;
  });
  const [hourCost, timeOffOwed] = panel.querySelectorAll("wt-sum-lines");
  hourCost!.lines = [
    { label: "Hourly wage", value: "€12.00" },
    { label: "Paid holidays", value: "€1.74" },
    { label: "Social security, 32.23%", value: "€4.43" },
  ];
  timeOffOwed!.lines = [
    { label: "November 2026", value: "+5 h" },
    {
      label: "Corrected 30 Dec 2026",
      value: "+3 h",
      detail: "Stock count in August, on paper · Alex Morgan",
    },
  ];
  const modal = panel.querySelector("wt-modal")!;
  panel.querySelector(".open-modal")!.addEventListener("click", () => {
    modal.open = true;
  });
  for (const button of modal.querySelectorAll(".close-modal")) {
    button.addEventListener("click", () => {
      modal.open = false;
    });
  }
}

for (const button of document.querySelectorAll<HTMLElementTagNameMap["wt-icon-button"]>(
  ".demo-icon-toggle",
)) {
  button.pressed = false;
  button.addEventListener("click", () => {
    button.pressed = !button.pressed;
  });
}
