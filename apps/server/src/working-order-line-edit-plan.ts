import type { AllergyPatch } from "@waitron/module";
import "./errors.js";
import type { ChangedDishSettlement } from "./bill-discounts-rewrite.js";
import type { Transaction } from "@waitron/db";
import { readContentLanguages, assertQuantityPrecision, MAX_UNIT_PRECISION } from "@waitron/menu";
import type { ClosedZoneConfirmation, ZoneMenuOffer } from "@waitron/module";
import {
  AppError,
  compareDecimal,
  decimal,
  type Decimal,
  type OptionSnapshot,
  type ExtraSelection,
  subtractDecimal,
  perDishExtraPicks,
} from "@waitron/shared";
import { readStationChanges, refuseChangesAfterSending } from "./changes-after-sending.js";
import {
  type CustomItemConfirmation,
  type CustomItems,
  type CustomOrderLine,
  isCustomLine,
  STORED_CUSTOM,
  type StoredCustomRise,
} from "./custom-item.js";
import { requireMakeAtStation } from "./dead-ends.js";
import { isStarted } from "./kitchen-ticket-state.js";
import type { LateSendConfirmation } from "./late-send.js";
import {
  namedPicks,
  asksNoNewAnswer,
  editUnsentLineOptions,
  editLineOptions,
  editLineExtras,
} from "./modifier-selection.js";
import { VENUE_SERVICE } from "./modules.js";
import { extraQuantityFor } from "./order-line-quantities.js";
import { type GrowingPortion, readGrowingPortions } from "./order-portions.js";
import { RETAINED_COURSE } from "./retained-course.js";
import { setMenuOfferLookup } from "./set-menu-offers.js";
import type { TradingContext } from "./trading-context.js";
import {
  type EditableOrder,
  type EditableParent,
  type LineIntent,
  type RequestedLine,
  type EditableLine,
  kitchenStateOf,
  assertProductsSellable,
} from "./working-order-edit-state.js";
import type { RoutingOnce } from "./working-order-kitchen-fire.js";
import { readBasketOffers } from "./working-order-offers.js";
import {
  productOptionLists,
  type OfferModifiers,
  NO_MODIFIERS,
  offerModifiers,
  extrasListsFor,
  STORED_SET_MENU_OFFER,
  STORED_RISE,
  STORED_DEPARTMENT,
  FROZEN_OPTIONS,
  FROZEN_EXTRAS,
  ADDED_EXTRAS_ONLY,
  ON_SENT_DISH,
  priceOrderLines,
} from "./working-order-pricing.js";
import { addedPortions } from "./working-order-removal.js";

/** A stored dish a basket save replaces with a new line of the same menu item at another
 * variant: the index in the save's fresh lines of the line replacing it. */
export interface VariantSwap {
  fromId: string;
  freshIndex: number;
}

export interface LineEditPlan {
  allergy?: { patch: AllergyPatch; freshIndexes: number[]; openingRetry: boolean };
  edits: { parent: EditableParent; intent: LineIntent }[];
  removed: EditableParent[];
  fresh: (RequestedLine | CustomOrderLine)[];
  /** Lets `fresh` hold a new custom line; without it one is refused. */
  customItemConfirmation?: CustomItemConfirmation;
  /** Removed lines each replaced by a fresh line of the same menu item at another variant. */
  swaps?: VariantSwap[];
  changedDishes?: ChangedDishSettlement;
  /** Refuse a lower count where a removal would be refused, rather than take it. */
  refuseSentDrop?: true;
  /** A sent line keeps its options answers while the edit names none it does not hold: a rename
   * cannot be told from a change. A line not yet sent goes through `editUnsentLineOptions`. */
  keepRecordedAnswers?: true;
  /** The kitchen agreed to change a dish it has started: lifts `ticket.already_started` at
   * {@link agreedStationOf}'s station only, in a per-line edit. */
  kitchenAgreed?: true;
}

/**
 * The one station whose kitchen agreed to an edit of `dishes`, one request's row: the first dish
 * holding started work answers with its own ticket's station, or, with no ticket of its own, the
 * one station holding its started parts; with nothing started, the first dish's own station.
 */
function agreedStationOf(dishes: readonly EditableParent[]): string | undefined {
  const startedAt = (dish: EditableParent) =>
    new Set(
      [dish, ...dish.children].flatMap(({ ticket }) =>
        ticket !== null && isStarted(ticket.state) ? [ticket.stationId] : [],
      ),
    );
  const dish = dishes.find((candidate) => startedAt(candidate).size > 0) ?? dishes[0];
  if (dish === undefined) return undefined;
  const started = startedAt(dish);
  return dish.ticket?.stationId ?? (started.size === 1 ? [...started][0] : undefined);
}

type Action = "free" | "change" | "raise" | "drop";

export interface PreparedLineEdit {
  parent: EditableParent;
  action: Action;
  /** The dish quantity the stored row takes. */
  quantity: Decimal;
  note: string | null;
  makeAt: string | null;
  optionSnapshots: OptionSnapshot[];
  kept: { child: EditableLine; perDish: number }[];
  removedChildren: EditableLine[];
  /** Index of this edit's added-extras group in the priced result. */
  addedAt: number | null;
  /** Whether the note, options answer or extras change, not only the quantity. */
  modified: boolean;
  /** Portions a whole portion's rise adds as copies of it, in its cohort. */
  copies: number;
  portion: GrowingPortion | undefined;
}

export async function prepareLineEdits(
  tx: Transaction,
  cfg: TradingContext,
  orderId: string,
  order: EditableOrder,
  plan: LineEditPlan,
  zoneId: string | undefined,
  routing: RoutingOnce,
  lateSend?: LateSendConfirmation,
  zoneConfirmation?: ClosedZoneConfirmation,
  customItems?: CustomItems,
) {
  const stationChanges = await readStationChanges(
    tx,
    order.lines.flatMap((line) => (line.ticket === null ? [] : [line.ticket.stationId])),
  );
  const refuseServed = (line: EditableParent): void => {
    const served = [line, ...line.children].find((part) => part.servedQuantity > 0);
    if (served !== undefined) {
      throw new AppError("ticket.already_served", { workingOrderId: orderId, lineId: served.id });
    }
  };
  const refuseSent = (line: EditableParent, fired: EditableLine["ticket"] | undefined): void => {
    if (fired != null)
      throw new AppError("ticket.already_fired", {
        workingOrderId: orderId,
        stationName: stationChanges.get(fired.stationId)!.name,
      });
    const parts = [line, ...line.children];
    const sent = parts.find((part) => part.sentAt !== null);
    if (sent !== undefined && parts.every((part) => part.ticket === null)) {
      throw new AppError("ticket.already_sent", { workingOrderId: orderId, lineId: sent.id });
    }
  };
  const agreedStation =
    plan.kitchenAgreed === true
      ? agreedStationOf(plan.edits.map(({ parent }) => parent))
      : undefined;
  const agreedStarted = plan.edits.some(({ parent }) =>
    [parent, ...parent.children].some(
      ({ ticket }) =>
        ticket !== null && ticket.stationId === agreedStation && isStarted(ticket.state),
    ),
  );
  /**
   * Refuses what the kitchen state forbids, the stations' choice only for a change; answers
   * which record first shows fired work. A bare raise leaves the started work alone, so it is not
   * refused as started; nor is work at the station whose kitchen agreed.
   */
  const firedWork = (
    line: EditableParent,
    change: boolean,
    bareRaise = false,
    kitchenAgreed = false,
  ) => {
    const records = [line, ...line.children].flatMap((part) =>
      part.ticket === null ? [] : [part.ticket],
    );
    const started = records.find(
      (record) => isStarted(record.state) && !(kitchenAgreed && record.stationId === agreedStation),
    );
    if (started !== undefined && !bareRaise) {
      throw new AppError("ticket.already_started", {
        ticketItemId: started.id,
        stationName: stationChanges.get(started.stationId)!.name,
      });
    }
    if (change) refuseChangesAfterSending(orderId, records, stationChanges);
    return records.find((record) => record.firedAt !== null);
  };
  const wasSent = (parent: EditableParent): boolean =>
    [parent, ...parent.children].some(
      (part) => part.sentAt !== null || part.ticket?.firedAt != null,
    );
  let firedRefusal: AppError | undefined;
  const keepFirstFired = (error: unknown): void => {
    if (!(error instanceof AppError) || error.code === "ticket.already_started") throw error;
    if (error.code === "ticket.already_fired") firedRefusal ??= error;
    else if (firedRefusal === undefined) throw error;
  };
  if (plan.refuseSentDrop) {
    for (const parent of order.parents) {
      if (!wasSent(parent)) continue;
      try {
        const edit = plan.edits.find((edit) => edit.parent.id === parent.id);
        const picks = namedPicks(edit?.intent.extras?.set);
        const drops =
          edit === undefined ||
          compareDecimal(decimal(edit.intent.quantity), parent.quantity) < 0 ||
          parent.children.some((child) => {
            const pick = picks.find(
              (pick) => pick.listId === child.extraListId && pick.productId === child.productId,
            );
            return (
              compareDecimal(
                extraQuantityFor(
                  pick?.quantity ?? 0,
                  decimal(edit.intent.quantity),
                  child.priceQuantity,
                ),
                child.quantity,
              ) < 0
            );
          });
        if (!drops) continue;
        refuseServed(parent);
        refuseSent(parent, firedWork(parent, false));
        // refuseSent already refused sends without a ticket.
        const held = (parent.ticket ??
          parent.children.find((part) => part.ticket !== null)?.ticket)!;
        throw new AppError("ticket.already_fired", {
          workingOrderId: orderId,
          stationName: stationChanges.get(held.stationId)!.name,
        });
      } catch (error) {
        keepFirstFired(error);
      }
    }
  }
  const menuItemOf = (line: EditableParent): string => {
    if (line.menuItemId === undefined) {
      throw new AppError("order.service_context_missing", { workingOrderId: orderId });
    }
    return line.menuItemId;
  };
  const variantOf = (line: EditableParent) =>
    line.parentProductId === null ? {} : { variantId: line.productId! };

  const asksModifiers = ({ intent }: (typeof plan.edits)[number]) =>
    intent.options !== null || intent.extras !== null;
  // A custom line has no lists to answer.
  for (const { parent, intent } of plan.edits)
    if (parent.custom && (intent.options !== null || intent.extras !== null))
      throw new AppError("management.request_invalid", {
        field: intent.options !== null ? "options" : "extras",
      });
  const needsModifiers = plan.edits.some(asksModifiers);
  const contentConfig = needsModifiers ? await readContentLanguages(tx, cfg.locale) : undefined;
  const defaultLanguage = contentConfig?.defaultLanguage ?? "";
  // With a refusal held, only edits to existing lines can change the answer.
  const freshForSnapshot =
    firedRefusal === undefined
      ? plan.fresh.filter((line): line is RequestedLine => !isCustomLine(line))
      : [];
  let snapshot = needsModifiers
    ? await readBasketOffers(tx, orderId, zoneId, freshForSnapshot, [
        ...freshForSnapshot.map((line) => line.menuItemId),
        ...plan.edits.filter(asksModifiers).map(({ parent }) => parent.menuItemId),
      ])
    : undefined;
  const offerById = new Map(snapshot?.offers.map((offer) => [offer.id, offer]));
  const recordedKeys = plan.edits.flatMap(({ parent }) =>
    parent.setMenuId === null
      ? []
      : [
          {
            setMenuId: parent.setMenuId,
            menuVersionId: parent.menuVersionId,
            menuItemId: menuItemOf(parent),
          },
        ],
  );
  const recorded = await setMenuOfferLookup(tx, null, recordedKeys, [], "stored");
  const recordedOffer = (line: EditableParent) =>
    line.setMenuId === null
      ? undefined
      : recorded.offerFor({
          setMenuId: line.setMenuId,
          menuVersionId: line.menuVersionId,
          menuItemId: menuItemOf(line),
        });
  const offerOf = (line: EditableParent) =>
    line.setMenuId === null ? offerById.get(menuItemOf(line)) : recordedOffer(line)?.offer;

  // A stored line whose dish the live version no longer offers has no published lists left: its
  // options answer, which carries no price, is checked against the dish's own lists instead.
  const withdrawnDishes = needsModifiers
    ? plan.edits
        .filter(asksModifiers)
        .flatMap(({ parent }) =>
          parent.setMenuId !== null || offerOf(parent) !== undefined
            ? []
            : [parent.parentProductId ?? parent.productId!],
        )
    : [];
  const ownOptions = await productOptionLists(tx, withdrawnDishes);
  const modifiersByOffer = new Map<ZoneMenuOffer, OfferModifiers>();
  const modifiersOf = (line: EditableParent): OfferModifiers => {
    const offer = offerOf(line);
    if (offer === undefined) {
      const dishId = (line.parentProductId ?? line.productId!).toLowerCase();
      return { ...NO_MODIFIERS, options: ownOptions.get(dishId) ?? [] };
    }
    let modifiers = modifiersByOffer.get(offer);
    if (modifiers === undefined) {
      modifiers = offerModifiers(offer, contentConfig!);
      modifiersByOffer.set(offer, modifiers);
    }
    return modifiers;
  };
  const offerUnitOf = (line: EditableParent) => {
    const offer = offerOf(line);
    if (line.parentProductId === null) return offer?.unit;
    return offer?.variants.find((variant) => variant.id === line.productId)?.unit;
  };

  const changes: PreparedLineEdit[] = [];
  // Every line priced now, in one offer read: a new dish line, which the kitchen gets as `kitchen`
  // says, the carrier of extras added to a stored line, whose dish row is not kept, or a raised
  // line's check, whose rows are discarded.
  const pricing: (RequestedLine | CustomOrderLine | StoredCustomRise)[] = [...plan.fresh];
  const pricedAs: (
    | {
        kind: "line";
        kitchen: EditableOrder["newWork"];
        /** The stored line whose group the new one joins, for units added apart from it. */
        joins?: EditableParent;
        /** The sent dish whose kitchen decision the added units follow. */
        origin?: EditableParent;
        inheritMakeAt?: boolean;
        /** Written as portions of a cohort of their own: units added apart from a dish that is a
         * portion, or any new line. */
        expand?: boolean;
      }
    | { kind: "extras" }
    | { kind: "check" }
  )[] = plan.fresh.map(() => ({
    kind: "line",
    kitchen: order.newWork,
    expand: true,
  }));
  const raised: (RequestedLine | StoredCustomRise)[] = [];
  const extrasChangedIds: string[] = [];
  const resent: string[] = [];
  let chargesUnchanged = plan.removed.length === 0 && plan.fresh.length === 0;
  const portionOf = await readGrowingPortions(
    tx,
    plan.edits.map(({ parent }) => parent.id),
  );
  let destination: Awaited<ReturnType<typeof VENUE_SERVICE.resolveZoneContext>> | undefined;
  let destinationOffers: readonly ZoneMenuOffer[] | undefined;
  // Only a new plate can change price. Both menus must belong to the same
  // running period so the added plate still faces the original cutoff.
  const extraPlate = async (parent: EditableParent, line: RequestedLine) => {
    if (!zoneId || !parent.offerMenuId || parent.setMenuId !== null) return line;
    const context = (destination ??= await VENUE_SERVICE.resolveZoneContext(tx, zoneId));
    if (context.departmentId !== parent.offerDepartmentId) return line;
    const local = await routing.departmentService(context);
    if (!local.customerMenuId || local.orderableMenuIds.includes(parent.offerMenuId)) return line;
    const all = await (await routing()).lastOrdersFor(context.departmentId);
    if (
      !all?.runs.some(
        (run) =>
          run.occurrenceKey === local.periodOccurrenceKey &&
          run.menuIds.includes(parent.offerMenuId!),
      )
    )
      return line;
    destinationOffers ??= (
      await VENUE_SERVICE.listZoneOffers(tx, zoneId, {
        withDefault: false,
        at: routing.at,
      })
    ).offers;
    const match = destinationOffers.find(
      (offer) =>
        offer.menuId === local.customerMenuId &&
        offer.productId === (parent.parentProductId ?? parent.productId) &&
        offer.ordering !== "not_sold_separately" &&
        (parent.parentProductId === null
          ? offer.variants.length === 0
          : offer.variants.some((variant) => variant.id === parent.productId)),
    );
    if (!match)
      throw new AppError("service_zone.offer_not_allowed", { zoneId, menuItemId: line.menuItemId });
    if (!offerById.has(match.id)) snapshot = undefined;
    return { ...line, menuItemId: match.id };
  };

  const planEdit = async (planned: (typeof plan.edits)[number]) => {
    const { parent, intent } = planned;
    assertQuantityPrecision(
      intent.quantity,
      parent.setMenuId === null ? (parent.unitPrecision ?? MAX_UNIT_PRECISION) : 0,
      { positive: true },
    );
    const requested = decimal(intent.quantity);
    const rise = compareDecimal(requested, parent.quantity);
    if (
      intent.makeAt !== undefined &&
      intent.makeAt !== null &&
      ((parent.sentAt === null &&
        parent.ticket === null &&
        intent.makeAt !== parent.makeAtStationId) ||
        ((parent.sentAt !== null || parent.ticket !== null) && rise > 0))
    )
      // A custom line keeps any station that exists, active or not.
      await requireMakeAtStation(tx, intent.makeAt, parent.custom ? "existing" : "active");
    const modifiers = asksModifiers(planned) ? modifiersOf(parent) : NO_MODIFIERS;
    let optionSnapshots = parent.optionSnapshots;
    if (intent.options !== null) {
      const wholeOrder = plan.keepRecordedAnswers === true;
      const sent = wasSent(parent);
      if (
        !wholeOrder ||
        !sent ||
        !asksNoNewAnswer(modifiers.options, intent.options.set, parent.optionSnapshots)
      ) {
        const edit = wholeOrder && !sent ? editUnsentLineOptions : editLineOptions;
        optionSnapshots =
          edit(modifiers.options, intent.options.set, parent.optionSnapshots, defaultLanguage) ??
          parent.optionSnapshots;
      }
    }
    const extras =
      intent.extras === null
        ? {
            kept: parent.children.map((child) => ({
              child,
              perDish: perDishExtraPicks(child.quantity, parent.quantity, child.priceQuantity),
            })),
            added: [],
            removed: [],
          }
        : editLineExtras(
            extrasListsFor(modifiers.extras, offerUnitOf(parent)),
            modifiers.extraProducts,
            intent.extras.set,
            {
              children: parent.children,
              dishQuantity: parent.quantity,
            },
            defaultLanguage,
          );
    const extrasChanged = extras.added.length > 0 || extras.removed.length > 0;
    if (extrasChanged) extrasChangedIds.push(parent.id);
    const changed =
      intent.note !== parent.note ||
      (parent.sentAt === null &&
        parent.ticket === null &&
        intent.makeAt !== undefined &&
        intent.makeAt !== parent.makeAtStationId) ||
      optionSnapshots !== parent.optionSnapshots ||
      extrasChanged;
    if (!changed && rise === 0) return;
    // A stored line keeps its unit price (bar a dish's own comp or discount applied to its price,
    // which gives that dish's share back once its extras change), so its extras and its quantity
    // move what it charges; its options answer is filed on the sale line, and a card at the reader
    // files the answer it priced.
    if (extrasChanged || rise !== 0 || optionSnapshots !== parent.optionSnapshots)
      chargesUnchanged = false;
    const refusedDrop = rise < 0 && plan.refuseSentDrop === true;
    if (changed || refusedDrop) refuseServed(parent);
    const fired = firedWork(
      parent,
      changed || rise > 0,
      !changed && rise > 0,
      plan.kitchenAgreed === true,
    );
    if (refusedDrop) refuseSent(parent, fired);
    const action: Action =
      fired === undefined ? "free" : changed ? "change" : rise > 0 ? "raise" : "drop";
    // Added set-menu units each need their own place. A comp or a discount, applied or held, covers
    // only the units it was given on.
    const addedApart =
      action === "free" && rise > 0 && (parent.adjusted || parent.setMenuId !== null);
    const portion = portionOf.get(parent.id);
    // A whole portion rises by copies of itself, so the filed row is what raising it in place gave.
    const copies =
      action === "free" && rise > 0 && !addedApart && portion !== undefined && !portion.measured
        ? addedPortions(parent.id, parent.quantity, requested)
        : 0;

    // The picks the line carries after the edit, as a request names them.
    const picks: ExtraSelection[] =
      intent.extras === null
        ? [...new Set(parent.children.map((child) => child.extraListId))].map((listId) => ({
            listId: listId!,
            picks: extras.kept
              .filter(({ child }) => child.extraListId === listId)
              .map(({ child, perDish }) => ({ productId: child.productId!, quantity: perDish })),
          }))
        : (intent.extras.set as ExtraSelection[]);
    const inheritMakeAt =
      intent.makeAt === undefined ||
      (intent.makeAt === null && parent.ticket?.stationChosenAt != null);
    const storedOffer = recordedOffer(parent);
    const asOffered = (quantity: string): RequestedLine => ({
      [STORED_SET_MENU_OFFER]: storedOffer,
      [RETAINED_COURSE]: true,
      [STORED_RISE]: true,
      [STORED_DEPARTMENT]: parent.offerDepartmentId,
      courseId: parent.courseId,
      menuItemId: menuItemOf(parent),
      ...variantOf(parent),
      quantity,
      makeAt: inheritMakeAt ? parent.makeAtStationId : intent.makeAt,
      ...(intent.note === null ? {} : { note: intent.note }),
      [FROZEN_OPTIONS]: optionSnapshots,
      extras: picks,
    });
    // Never priced again from the till or the menu: units beside a comp or discount are charged at
    // the price before it.
    const customRise = (quantity: string): StoredCustomRise => ({
      courseId: parent.courseId ?? undefined,
      [STORED_CUSTOM]: {
        productId: parent.productId!,
        name: parent.name,
        unitPriceGross: parent.listUnitPriceGross ?? parent.unitPriceGross,
      },
      quantity,
      makeAt: inheritMakeAt ? parent.makeAtStationId : (intent.makeAt ?? null),
      note: intent.note,
    });
    if (action === "raise" || (action === "change" && rise > 0) || addedApart) {
      const added = subtractDecimal(requested, parent.quantity);
      pricing.push(parent.custom ? customRise(added) : await extraPlate(parent, asOffered(added)));
      pricedAs.push(
        addedApart
          ? {
              kind: "line",
              kitchen: kitchenStateOf(parent),
              joins: parent,
              origin: parent,
              inheritMakeAt,
              expand: portion !== undefined,
            }
          : {
              kind: "line",
              kitchen: "fire",
              origin: parent,
              inheritMakeAt,
              expand: portion !== undefined,
            },
      );
    }
    if (action === "free" && rise > 0 && !addedApart)
      raised.push(parent.custom ? customRise(requested) : asOffered(requested));
    if (action === "change") {
      resent.push(parent.productId!, ...extras.kept.map(({ child }) => child.productId!));
    }
    const quantity =
      (action === "change" && rise > 0) || addedApart || copies > 0 ? parent.quantity : requested;
    let addedAt: number | null = null;
    if (extras.added.length > 0) {
      addedAt = pricing.length;
      pricing.push({
        menuItemId: menuItemOf(parent),
        ...variantOf(parent),
        quantity,
        [FROZEN_OPTIONS]: [],
        [FROZEN_EXTRAS]: extras.added,
        [ADDED_EXTRAS_ONLY]: true,
        [STORED_DEPARTMENT]: parent.offerDepartmentId,
        [STORED_SET_MENU_OFFER]: storedOffer,
        ...([parent, ...parent.children].some(
          (part) => part.sentAt !== null || part.ticket !== null,
        )
          ? { [ON_SENT_DISH]: { stationId: parent.ticket?.stationId ?? null } }
          : {}),
      });
      pricedAs.push({ kind: "extras" });
    }
    changes.push({
      parent,
      action,
      quantity,
      note: intent.note,
      makeAt:
        parent.sentAt === null && parent.ticket === null && intent.makeAt !== undefined
          ? intent.makeAt
          : parent.makeAtStationId,
      optionSnapshots,
      kept: extras.kept,
      removedChildren: extras.removed,
      addedAt,
      modified: changed,
      copies,
      portion,
    });
  };
  for (const edit of plan.edits) {
    try {
      await planEdit(edit);
    } catch (error) {
      keepFirstFired(error);
    }
  }
  if (firedRefusal !== undefined) throw firedRefusal;

  await assertProductsSellable(tx, resent);

  // Raising a line the kitchen does not have sells more of it at its stored price, so the dish and
  // its extras must still be offered and sellable, and the zone must take new service: priced with
  // the rest, and the price discarded.
  // Append these checks so they do not shift the added-extras groups that `addedAt` points to.
  for (const line of raised) {
    pricing.push(line);
    pricedAs.push({ kind: "check" });
  }

  for (const parent of plan.removed) {
    refuseServed(parent);
    refuseSent(parent, firedWork(parent, false));
  }

  // Priced before anything is written, so a refused line leaves the order as it was.
  // A custom line keeps any station that exists, active or not; pricing checks it.
  await requireMakeAtStation(
    tx,
    plan.fresh.flatMap((line) => (isCustomLine(line) || line.makeAt == null ? [] : [line.makeAt])),
  );
  const priced = await priceOrderLines(
    tx,
    cfg,
    orderId,
    pricing,
    zoneId,
    snapshot,
    "ignore",
    "added",
    lateSend,
    routing,
    zoneConfirmation,
    customItems,
  );
  return {
    changes,
    priced,
    pricedAs,
    extrasChangedIds,
    chargesUnchanged,
    agreedStation,
    agreedStarted,
  };
}
