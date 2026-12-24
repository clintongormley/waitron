// A bare side-effect import so TypeScript augments the real "@waitron/shared" module.
import "@waitron/shared";
// Type-only, so it adds no runtime edge back to the module that side-effect-imports this file.
import type { ProductUsingUnit } from "./unit-types.js";
import type { MemberRef, OvertakenEdition } from "@waitron/shared";

/** @waitron/menu's contribution to the shared error registry — DOMAIN-CONCEPT prefixes. */
declare module "@waitron/shared" {
  interface ErrorParams {
    "category.not_found": { categoryId: string };
    "category.invalid": { field: "name" | "color" };
    "category.parent_cycle": Record<string, never>;
    /** Another category with the same parent already has this name, ignoring case and surrounding
     * whitespace. `field` beside the siblings' `{ name }` lets the dashboard place it, as
     * `product.invalid` does. */
    "category.name_taken": { field: "name"; name: string };
    /** A category's numbers of subcategories, products (disabled ones included), active products
     * or routing rules differ from those the client read before deleting it, or none were sent for
     * it. */
    "category.contents_changed": { categoryId: string };
    /** A sale line's classification snapshot names a category that does not exist, holds
     * an empty name, repeats a category in its chain, or ends at a category that is not the
     * product's main reporting category. */
    "sale_classification.invalid": {
      productId: string;
      reason: "unknown_id" | "empty_name" | "repeated_id" | "wrong_leaf";
    };
    /** A unit precision must be a whole number from zero through three. */
    "unit.precision_invalid": Record<string, never>;
    "unit.invalid": { field: "staffName" | "staffAbbreviation" };
    "unit.name_taken": { field: "staffName"; name: string };
    /** A quantity is malformed, non-positive, too precise, or past nine integer digits. */
    "quantity.invalid": { reason: "format" | "positive" | "precision" | "limit" };
    /** A unit id names no unit. */
    "unit.not_found": { unitId: string };
    /** The unit a reassignment would move products to names no unit. */
    "unit.target_not_found": { unitId: string };
    /** Waitron provides this unit, so a venue can neither edit nor delete it. */
    "unit.built_in": { unitId: string };
    /** A unit cannot be deleted while products are assigned to it. */
    "unit.in_use": { products: ProductUsingUnit[] };
    "unit.translation_required": { field: "name" | "abbreviation"; language: string };
    /** Content configuration requires distinct languages and an enabled default. */
    "content.languages_invalid": Record<string, never>;
    "content.translation_stale":
      | { kind: string; id: string; language: string; field: "name" | "abbreviation" }
      | { scope: "configuration" };
    /** A Translate all job is already submitting or running for the venue. */
    "content.suggestion_job_running": Record<string, never>;
    /** The Cloud account has not agreed to menu text going to the named language-model providers. */
    "content.suggestion_consent_required": Record<string, never>;
    /** Cloud refused the job at the venue's spending cap; `fits` is how many items would fit. */
    "content.suggestion_limit_reached": { fits: number };
    "content.suggestion_languages_limit": { limit: number };
    /** Cloud accepted the job but the translation provider failed for all of it. */
    "content.suggestion_service_unavailable": Record<string, never>;
    /** Cloud no longer holds the job's results, or holds no such job for this installation. */
    "content.suggestion_expired": Record<string, never>;
    /** The suggestion being discarded is gone. */
    "content.suggestion_not_found": { suggestionId: string };
    "content.translation_unavailable": {
      kind: string;
      id: string;
      language: string;
      field: "name" | "abbreviation";
    };
    "content.translation_batch_invalid": Record<string, never>;
    "content.translation_refused": {
      kind: string;
      id: string;
      language: string;
      field: "name" | "abbreviation";
      causeCode: string;
      causeParams: Readonly<Record<string, unknown>>;
    };
    "content.translation_invalid": { field?: string };
    /** Required content has no text in the configured default language. */
    "content.translation_required": { language: string };
    /** A content-language save leaves out a language the venue's country pack keeps enabled for its area. */
    "content.language_required": { language: string };
    /** `detected` names the type when it is recognisable: a fact about the bytes, never the
     * bytes. */
    "media.unsupported_type": { detected?: string };
    "menu.not_found": { menuId: string };
    "menu.deleted": { menuId: string };
    "customer_menu.address_invalid": { field: "address" };
    "customer_menu.address_taken": { field: "address" };
    "customer_menu.style_name_taken": { field: "name" };
    "customer_menu.style_is_default": { menus: string[] };
    "customer_menu.style_in_use": { menus: string[] };
    "customer_menu.not_published": { menuId: string };
    "menu.delete_default": { menuId: string };
    "set_menu.invalid": {
      field: "setPrice" | "lines" | "count" | "courseId" | "courseIds" | "variants" | "surcharge";
    };
    "set_menu.not_found": { menuId: string; field?: string };
    "set_menu.not_publishable": { menuId: string; count: number };
    "set_menu.dish_sold_by_measure": { productId: string };
    "set_menu.dishes_only": { menuId: string };
    "set_menu.wrong_place": { menuId: string; field?: string };
    "menu.name_taken": { field: "name" };
    "menu.reset_required": { menuId: string };
    "menu.clashes_unresolved": { menuId: string; count: number };
    /** The menu's working state no longer hashes to what its preview showed, so nothing was
     * published. */
    "menu.changed_since_preview": { menuId: string };
    /** An order line was priced against a menu version that is not live; `liveVersionId` is null
     * when the menu has no live version among the ones the order may sell from. */
    "menu.version_changed": { menus: { menuId: string; liveVersionId: string | null }[] };
    /** Placing the edition would let it overtake these queued ones, ascending by number. */
    "menu_publication.overtakes_queued": { menuId: string; overtaken: OvertakenEdition[] };
    /** The version has no schedule row, or is a version of another menu. */
    "menu_publication.not_found": { menuId: string; versionId: string };
    "menu_publication.not_queued": {
      menuId: string;
      versionId: string;
      state: "activated" | "cancelled";
    };
    /** An activation time not after the request's own instant. */
    "menu_publication.time_past": { activatesAt: string };
    /** The draft is identical to the edition it would follow, live or queued. */
    "menu_publication.unchanged": { menuId: string; number: number };
    /** The venue clock never shows this date and time: a forward clock change skips it. */
    "menu_publication.time_skipped": { date: string; time: string };
    /** The venue clock shows this date and time twice, and the request chose neither occurrence. */
    "menu_publication.time_repeated": {
      date: string;
      time: string;
      occurrences: { at: string; offset: string }[];
    };
    /** A patch to a live menu version was refused. `change` is the index of the change; `field` is
     * "target", "field" or the field's name; `reason` is the code the value's own check threw, or
     * `image.not_found` for a picture the media library does not hold, for the dashboard to word. */
    "menu_patch.invalid": { change: number; field: string; reason?: string };
    /** A patch names a menu with no live version. */
    "menu_patch.not_published": { menuId: string };
    /** The live version is no longer the one the patch was made against. */
    "menu_patch.base_changed": {
      menuId: string;
      baseVersionId: string;
      liveVersionId: string;
      liveNumber: number;
    };
    /** The products' declarations, or the queued versions a patch can correct, are no longer the ones
     * its review showed. */
    "menu_patch.declarations_changed": { menuId: string };
    /** The patch would leave the live version, and every queued version it names, as they were. */
    "menu_patch.unchanged": { menuId: string };
    /** A Device Home Page shortcut names a product or section the menu's working structure does not reach. */
    "menu.shortcut_unreachable": { ref: MemberRef; field?: string };
    /** A menu offer operation names no item the menu's structure reaches; menuId is present when
     * the route supplies it. */
    "menu_item.not_found": { menuId?: string; menuItemId: string };
    /** A variant follows its parent onto every menu and is never offered on its
     * own. */
    "menu_item.variant_not_allowed": { productId: string };
    /** An ordinary menu was given its own price for a product sold through its Active variants. */
    "menu_item.has_variants": { menuItemId: string; productId: string };
    /** A variant field is malformed or a submitted variant identity is duplicated. */
    "product.variant_invalid": { field: string };
    /** A submitted variant identity is not a variant of the product or, in a menu's variant prices,
     * not an Active one. */
    "product.variant_not_found": { variantId: string; field?: string };
    /** A product is Inactive or Unavailable, or its menu path is disabled. */
    "product.unavailable": { productId: string };
    /** A line ordered a product on its own whose published offer is `not_sold_separately`. It
     * still sells as an extra on another dish. */
    "product.not_sold_separately": { productId: string };
    /** A product with Active variants was sold as itself: a dish line from a menu offer that named
     * no variant, a dish line on the plain `productId` path or an extras pick (neither can name a
     * variant), or a raised quantity on a held line whose product has gained one since. */
    "product.variant_required": { productId: string };
    /** A selected variant is disabled or absent from the menu offer. */
    "product.variant_unavailable": { variantId: string };
    /**
     * A save would leave a product with at least one Active variant while an extras list offers it.
     * `extraLists` is every such list. `field` is `variants.<i>.active` of the first variant a
     * parent's save leaves Active, or `active` on a variant's own save.
     */
    "product.offered_as_extra": { field: string; extraLists: { id: string; name: string }[] };
    "product.name_taken": { field: string; name: string };
    /** A request field is missing or malformed; `field` names it. */
    "product.invalid": { field: string };
    "product.not_found": { productId: string; field?: string };
    "product.deleted": { productId: string; field?: string };
    /** A variant cannot follow its product's takeaway rate again: that would change the rate of
     * a day before today (`own_rate_before_today`) or drop a change it has scheduled after today
     * (`scheduled_changes`). `productRate` is its product's rate today. */
    "product.takeaway_vat_history": {
      productId: string;
      field: "takeawayVatRate";
      reason: "own_rate_before_today" | "scheduled_changes";
      productRate: string;
    };
    /** An editor save changed the takeaway rate, but the rate it read is missing or is no longer
     * the one in force today. `rate` is today's: null on a variant following its product. */
    "product.takeaway_vat_changed": {
      productId: string;
      field: "takeawayVatRate";
      rate: string | null;
    };
    /** A scheduled takeaway rate change from `from` is not the one the request named: it has
     * started (`started`), or the day holds another rate or none (`changed`). */
    "product.takeaway_vat_change_gone": {
      productId: string;
      from: string;
      reason: "started" | "changed";
    };
    "product.on_live_menu": {
      products: { id: string; name: string }[];
      menus: { id: string; name: string }[];
    };
    /** `memberId` names a member the section's list does not hold. */
    "menu_section.not_found": { sectionId: string; memberId?: string; field?: string };
    /** A section write's value is malformed; `field` names it. */
    "menu_section.invalid": { field: string };
    "menu_section.translation_required": { field: string; language: string };
    /** Holding the child would let a section reach itself. */
    "menu_section.member_cycle": { sectionId: string; childSectionId: string; field?: string };
    /** The list repeats a reference, or a draft names an owned section twice. */
    "menu_section.member_duplicate": { sectionId: string; field?: string };
    /** `sectionId` is a list a menu owns, which the write refused. */
    "menu_section.wrong_role": { sectionId: string; role: string; field?: string };
    /** A member reference, selection or draft placement cannot be used. */
    "menu_section.membership_invalid": { field?: string };
    /**
     * An options list's authoring body, or an ORDER-time selection list, is refused. `field` is the
     * dotted path of the offending value (`"labels.0.kitchenName"`, `"listId"`), so the editor can
     * put the refusal beside the input that caused it.
     */
    "options.invalid": { field: string };
    /** An options list id names no list. */
    "options.not_found": { optionListId: string };
    "options.translation_required": { field: string; language: string };
    /**
     * An order line answered an active options list with nothing, or with a label that list does not
     * carry or has withdrawn: the body's SHAPE was fine and its CONTENT is not orderable.
     */
    "options.label_required": { optionListId: string };
    /**
     * An extras list's authoring body or an ORDER-time selection body
     * is refused. `field` is the dotted path of the offending value in that body (`"maxPicks"`,
     * `"items.1.maxQuantity"`, `"lists.0.listId"`), so the editor can put the refusal beside the
     * input that caused it.
     */
    "extras.invalid": { field: string };
    /** An extras list id names no list. */
    "extras.not_found": { extraListId: string };
    /**
     * An order line's answer to an extras list breaks one of that list's COUNTS (`minPicks`,
     * `maxPicks`, an item's `maxQuantity`): the body's SHAPE was fine and its CONTENT is not
     * orderable.
     */
    "extras.limit_exceeded": { extraListId: string };
    "extras.translation_required": { field: string; language: string };
    /**
     * An extras list save names a product with at least one Active variant, Available or not; the
     * till never offers such a product as an extra. `field` is `items.<i>.productId` of the first.
     */
    "extras.product_has_variants": { field: string; productId: string };
    /** A configuration export's menu row holds a value no export writes; `field` is
     * `<table>.<column>`. Declared with identical params in `apps/server/src/errors.ts`. */
    "setup.request_invalid": { field: string };
  }
}
