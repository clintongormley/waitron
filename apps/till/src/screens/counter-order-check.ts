import type { AllergyPatch } from "@waitron/module";
import { formatMoney } from "@waitron/shared";
import {
  askCounterDeadEnds,
  counterAddition,
  hasCounterAdditions,
} from "../state/counter-round.js";
import type { LateSend } from "../api/drafts-api.js";
import * as customRates from "../state/custom-item-rates.js";
import type { CounterPlacementOptions } from "./till-counter-placement.js";
import { showMarkedLateSend, type LateSendPrompt } from "../widgets/late-send-prompts.js";
import type { SendCheck } from "../widgets/late-send-dialog.js";
import { currentLocale, fill, t } from "../i18n/t.js";
import type { StringKey } from "../i18n/strings.js";
import { newOrderItems } from "../state/new-order-count.js";
import { discountedTotalOut } from "../state/bill-total.js";
import { diningShown } from "../widgets/dining-choice.js";

export type RoundAnswer = { patch: AllergyPatch; preview: string };

export async function checkCounterOrder(
  options: CounterPlacementOptions,
  step: "pay" | "place" | "edit",
  current: () => boolean,
  carry: (agreement: LateSend) => void,
  lateSend?: LateSend,
  clearInactive = false,
  carryAllergy?: (patch: AllergyPatch, preview: string) => void,
  repeat?: RoundAnswer,
  back?: () => void,
  closeWord?: StringKey,
) {
  const { store } = options;
  const round = step === "edit";
  let previous: SendCheck | undefined;
  let preview = "";
  let removed: boolean;
  do {
    removed = false;
    const proceed = await askCounterDeadEnds(options.api(), store, options.counterZone(), {
      ...options.menuOffers.closedCounter.confirmation,
      step,
      proceedWithoutAnswer: false,
      unread: () => {
        if (current()) options.say(step === "pay" ? "sale.error" : "place.error");
      },
      clearInactiveChoices: clearInactive,
      open: options.openDeadEnds,
      check: async ({ askName, numberedSend, allergy, marked }) => {
        if (!current()) return false;
        let late: LateSendPrompt | undefined;
        if (options.counterService()?.zoneOpen !== false)
          showMarkedLateSend(
            (prompt) => (late = prompt),
            marked,
            lateSend,
            "send",
            async (answer) => carry(answer),
            options.removeMarked,
            true,
          );
        const dining =
          !round &&
          diningShown(
            store.dining,
            store.persisted ? (options.diningChoice() ?? "none") : null,
            store.diningStart,
          )?.switchable;
        const unassigned =
          allergy?.snapshot?.answer === "allergies"
            ? allergy.dishes.filter(
                ({ line }) =>
                  line.kind === "submitted" ||
                  (line.kind === "working" &&
                    !allergy.snapshot?.ticks.some((tick) => tick.workingLineId === line.id)),
              )
            : undefined;
        // A refusal can send the same round back through routing. Dish positions only
        // mean the same thing while the box still shows the same dishes and guests.
        if (round && allergy) preview = JSON.stringify(allergy);
        const reuse = round && allergy && repeat?.preview === preview ? repeat.patch : undefined;
        const askAllergy = !reuse && allergy && (!allergy.snapshot?.answer || unassigned?.length);
        if (askName || dining || late || askAllergy) {
          const n = newOrderItems(store.lines.filter((line) => !round || counterAddition(line)));
          const pay =
            step !== "pay"
              ? undefined
              : closeWord
                ? t(closeWord)
                : discountedTotalOut(store, options.billDiscounts.counterFor(store.id))
                  ? t("action.pay")
                  : fill(t("bill_pay.amount_pay"), {
                      amount: formatMoney(store.total, currentLocale()),
                    });
          const check: SendCheck = {
            heading:
              pay ??
              (n === 1 ? t("counter_check.one") : fill(t("counter_check.many"), { n: String(n) })),
            action: pay ?? fill(t("table.foot_send"), { n: String(n) }),
            ...(step === "place" && store.unplaced && { back }),
            closedCount: late?.count ?? 0,
            askName,
            allergy: askAllergy
              ? { ...allergy, dishes: unassigned ?? allergy.dishes, partyId: null }
              : undefined,
            label: askName ? previous?.label : undefined,
            dining: dining ? (previous?.dining ?? store.dining) : undefined,
            numberedSend,
            insets: options.insets(),
          };
          previous = check;
          const accepted = await new Promise<boolean>((resolve) =>
            options.presentLateSend({
              dishes: late?.dishes ?? [],
              periodNames: [],
              purpose: "send",
              check,
              agree: () => {
                void late?.agree();
                resolve(true);
              },
              remove: () => {
                if (current()) {
                  late?.remove();
                  removed = round ? hasCounterAdditions(store) : store.lineCount > 0;
                }
                resolve(false);
              },
              cancel: () => resolve(false),
            }),
          );
          if (!accepted || !current()) return false;
          if (check.dining && check.dining !== store.dining) {
            await options.switchDining(check.dining);
            if (!current() || store.editsHeldFor || check.dining !== store.dining) return false;
          }
        } else if (previous) return false;
        if (reuse) carryAllergy?.(reuse, preview);
        return (await customRates.basketRatesChosen(store, options.rates.ask)) && current();
      },
    });
    if (!current()) return false;
    if (proceed && previous?.patch && carryAllergy) {
      if (previous.label) store.label = previous.label;
      carryAllergy(previous.patch, preview);
      return true;
    }
    if (proceed && previous?.label) {
      const label = previous.label;
      if (round) store.label = label;
      else if (!(await saveCollectionName(options, label, current))) return false;
    }
    if (!removed) return proceed;
  } while (removed);
  return false;
}

export async function saveCollectionName(
  options: CounterPlacementOptions,
  label: string,
  current: () => boolean,
) {
  const { store } = options;
  const save = store.persisted && !store.dirty;
  if (save) {
    const saved = await options.api().setWorkingOrderLabel(store.id, {
      expectedEdit: options.counterExpectedEdit(store.id),
      label,
      revision: store.revision,
    });
    if (!current()) return false;
    store.markChoiceSaved(saved.revision);
  }
  store.label = label;
  if (save) options.commitBasket(options.basketPayload());
  return true;
}
