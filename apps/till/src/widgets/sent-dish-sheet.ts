import { formMessageStyles } from "@waitron/ui";
import { css, html, nothing, type TemplateResult } from "lit";
import { html as staticHtml, unsafeStatic } from "lit/static-html.js";
import {
  menuSheetBackIconStyles,
  menuSheetBackStyles,
} from "@waitron/ui/src/components/menu-sheet-styles.js";
import type {
  CurrentOrderGroup,
  CurrentOrderRow,
  CurrentOrders,
  TabLine,
} from "../api/kitchen-api.js";
import type { StringKey } from "../i18n/strings.js";
import { clockTime, currentLocale, fill, named, t } from "../i18n/t.js";
import { nutritionDietLabels } from "../diet-labels.js";
import type { RecallStep } from "../state/recall-offer.js";
import type { SentSlice } from "../state/sent-panel.js";
import { sentWindowShare } from "../state/sent-window.js";
import {
  dishUnitPrice,
  sentExtraText,
  quantityText,
  sentDishText,
  sentUnitText,
} from "./dish-format.js";
import { optionAnswers } from "./option-snapshot.js";
import {
  type SentChangeStep,
  sentChangeAsk,
  sentChangeKitchen,
  sentStepBack,
  sentChangeRefusal,
} from "./sent-change-step.js";
import { decimal, divideDecimal, formatMoney, MONEY_SCALE } from "@waitron/shared";
import { mergeAllergenMaps } from "@waitron/menu/src/derivation.js";
import "@waitron/ui/src/components/wt-answer-row.js";
import "@waitron/ui/src/components/wt-button.js";
import { type DishNutrition } from "@waitron/ui/src/components/wt-dish-facts.js";
import "@waitron/ui/src/components/wt-dish-facts.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "@waitron/ui/src/components/wt-stepper.js";

function groupTime(group: CurrentOrderGroup, key: StringKey): string {
  return t(key).replace("{time}", () => clockTime(Date.parse(group.sentAt)));
}

type Taker = Pick<CurrentOrderRow, "takenBy" | "online">;

function takenByText(portions: readonly Taker[]): string {
  const names = new Set(portions.map((row) => row.takenBy).filter(Boolean));
  const labels = Array.from(names, (name) => named(name ?? "", t("table.taken_by"), ""));
  if (portions.some((row) => row.online)) labels.push(t("table.online"));
  return labels.join(" · ");
}

export function sentByText(group: CurrentOrderGroup, portions: readonly Taker[]): string {
  const [withName, unnamed] =
    group.state === "held"
      ? (["table.group_held_since", "table.group_held_since_unnamed"] as const)
      : (["table.group_sent", "table.group_sent_unnamed"] as const);
  if (portions.some((row) => row.online))
    return [groupTime(group, unnamed), takenByText(portions)].join(" · ");
  return named(group.sentBy ?? "", groupTime(group, withName), groupTime(group, unnamed));
}

export function sentSheetState(slice: SentSlice, orders: CurrentOrders | null) {
  const { row } = slice;
  const group = orders?.groups.find((group) =>
    group.rows.some(
      (member) => member.lineId === row.lineId && member.workingOrderId === row.workingOrderId,
    ),
  );
  return {
    group,
    state: sentSliceState(slice, group),
  } as const;
}

export function sentFactsLines(row: CurrentOrderRow, lines: readonly TabLine[]) {
  return {
    line: lines.find(
      (line) => line.id === row.lineId && line.lineNo === row.lineNo && line.parentLineNo == null,
    ),
    extraLine: (extra: CurrentOrderRow["extras"][number]) =>
      lines.find((line) => line.id === extra.lineId && line.parentLineNo === row.lineNo),
  };
}

export type SentSheetAction =
  "unserve" | "change" | "recorded" | "comp" | "station" | "bill" | "void";

export interface SentSheetChoice {
  action: SentSheetAction;
  act: (event: Event) => void;
  /** The tap leads to another step of the same sheet rather than closing it. */
  keepOpen?: boolean;
  /** In place of the action's own. */
  words?: StringKey;
}

/** Which part of a partly served row Cancel dish or Discount… takes. */
export interface SentPartStep {
  action: "void" | "comp";
  unserved: string;
  served: string;
  pick: (served: boolean) => void;
  /** Back to the dish's actions, the sheet staying open. */
  back: () => void;
}

/** An extra as a dish sheet's facts name it. */
export type SheetExtra = Parameters<typeof sentExtraText>[0];

/** What a dish sheet's facts read of its dish: a sent row, or a dish not yet sent. */
export type SheetDish<E extends SheetExtra> = Pick<
  CurrentOrderRow,
  | "name"
  | "note"
  | "nutrition"
  | "takenBy"
  | "online"
  | "sentAt"
  | "countsWholePortions"
  | "unitName"
  | "hardwareUnit"
> & { extras: readonly E[] };

/** A dish sheet's top. With no `group` and no `station`, it has no caption. */
export interface DishFactsView<E extends SheetExtra> {
  row: SheetDish<E>;
  portions?: readonly Taker[];
  /** The bill line of the dish, for its options. */
  line: TabLine | undefined;
  /** The bill line of one of its extras, for its options, note and allergens. */
  extraLine: (extra: E) => TabLine | undefined;
  group?: CurrentOrderGroup;
  station?: string;
  quantity: string;
  price: string;
  state?: TemplateResult | string | typeof nothing;
  served?: string;
  allergy?: string;
}

export interface SentDishSheetView {
  row: CurrentOrderRow;
  portions?: readonly Taker[];
  /** The bill line of the row's dish, for its options. */
  line: TabLine | undefined;
  /** The bill line of one of the row's extras, for its options, note and allergens. */
  extraLine: (extra: CurrentOrderRow["extras"][number]) => TabLine | undefined;
  group: CurrentOrderGroup | undefined;
  station: string | undefined;
  quantity: string;
  price: string;
  state: TemplateResult | string | typeof nothing;
  fullyServed?: boolean;
  unitPriceAmount?: string;
  /** "n of m served", where it says something. */
  served: string | undefined;
  /** Who at the table is allergic to the dish. */
  allergy: string | undefined;
  disabled: boolean;
  /** Move to station… was tapped and waits for the stations. */
  asking?: boolean;
  choices: readonly SentSheetChoice[];
  serves?: TemplateResult | typeof nothing;
  quantityActions?: { count: number; add?: () => void; remove?: () => void };
  recordedOptions?: { show: () => void; back?: () => void };
  part?: SentPartStep;
  change?: SentChangeStep;
}

export const CHOICES: Record<SentSheetAction, { icon: string; words: StringKey }> = {
  unserve: { icon: "menu-undo", words: "table.unserve" },
  change: { icon: "menu-edit", words: "line.options.button" },
  recorded: { icon: "menu-edit", words: "line.options.button" },
  comp: { icon: "menu-discount", words: "comp.title" },
  station: { icon: "menu-move", words: "table.move_station" },
  bill: { icon: "menu-move", words: "table.move_to_another_bill" },
  void: { icon: "menu-remove", words: "cancel.one" },
};

const ORDER: readonly SentSheetAction[] = [
  "recorded",
  "unserve",
  "change",
  "comp",
  "station",
  "bill",
];

/** The dish's facts at the top of its sheet: its quantity and name, price, options, extras, note
 * and allergens, under who sent it where a group or station is given. */
export function dishFacts<E extends SheetExtra>(
  view: DishFactsView<E>,
  header?: { subtitle: string; control: TemplateResult | typeof nothing },
): TemplateResult {
  const { row, line } = view;
  const state = view.state ?? nothing;
  const caption =
    header === undefined
      ? [view.group && sentByText(view.group, view.portions ?? [row]), view.station]
          .filter(Boolean)
          .join(" ·\u00a0")
      : "";
  const picks: (string | TemplateResult)[] = [
    ...(line === undefined ? [] : optionAnswers(line.optionSnapshots, { reads: "staff" })),
    ...row.extras.map((extra) => {
      const name = sentExtraText(extra);
      const line = view.extraLine(extra);
      const said: (string | TemplateResult)[] = [
        ...optionAnswers(line?.optionSnapshots, { reads: "staff" }),
        ...(line?.note == null
          ? []
          : [html`<strong>${t("table.sent_note")}:</strong> ${line.note}`]),
      ];
      return said.length === 0
        ? name
        : html`${name} (${said.map((each, at) => html`${at > 0 ? " · " : ""}${each}`)})`;
    }),
  ];
  const before = picks.length > 0 ? " · " : "";
  const note =
    row.note === null
      ? nothing
      : html`${before}<strong>${t("table.sent_note")}:</strong> ${row.note}`;
  const nutrition = row.nutrition;
  const allergens = row.extras.reduce(
    (merged, extra) => mergeAllergenMaps(merged, view.extraLine(extra)?.nutrition?.allergens ?? {}),
    nutrition?.allergens ?? {},
  );
  const declared =
    nutrition == null
      ? row.sentAt === undefined
        ? undefined
        : t("allergens.sent_not_recorded")
      : nutrition.allergens === null
        ? t("product_info.not_reviewed")
        : Object.keys(allergens).length === 0
          ? t("allergens.as_served_none")
          : undefined;
  return html`<wt-dish-facts
    data-sent-facts
    caption=${caption}
    heading=${
      header?.control === nothing || header === undefined
        ? sentDishText(row, view.quantity)
        : row.name
    }
    price=${header === undefined ? view.price : nothing}
    .subtitle=${header?.subtitle}
    .nutrition=${
      {
        allergens,
        diets: nutritionDietLabels(undefined, nutrition?.dietaryDeclarations),
        locale: currentLocale(),
        contains: t("allergens.contains"),
        dietary: t("product_info.dietary"),
      } satisfies DishNutrition
    }
    >${header?.control ?? nothing}${picks.map((pick, at) => html`${at > 0 ? " · " : ""}${pick}`)}${note}${
      header === undefined
        ? html`${picks.length > 0 || row.note !== null ? html`<br />` : nothing}${state}${
            state !== nothing && view.served !== undefined ? " · " : ""
          }${view.served ?? nothing}`
        : nothing
    }${declared === undefined ? nothing : html`<p slot="nutrition-status">${declared}</p>`}${
      view.allergy === undefined
        ? nothing
        : html`<span slot="pills" data-allergy-tag>${view.allergy}</span>`
    }</wt-dish-facts
  >`;
}

export function dishSheetAction(icon: string, label: string, opens: boolean, busy = false) {
  return html`<wt-icon name=${icon} size="lg" aria-hidden="true"></wt-icon>
    <wt-menu-row label=${label.replace(/…$/, "")} ?chevron=${opens} ?busy=${busy}></wt-menu-row>`;
}

function choice(view: SentDishSheetView, { action, act, keepOpen, ...given }: SentSheetChoice) {
  const { icon, words } = { ...CHOICES[action], ...given };
  // `action` is one of CHOICES' keys, never outside text.
  const marker = unsafeStatic(`data-sent-line-${action}`);
  const busy =
    (action === "station" && view.asking === true) ||
    (action === "change" && view.change?.busy === true);
  return staticHtml`<button
    type="button"
    data-row-choice
    data-sent-action
    ${marker}
    data-tone=${action === "void" ? "danger" : nothing}
    ?data-keep-open=${keepOpen === true}
    aria-busy=${busy ? "true" : nothing}
    aria-disabled=${busy ? "true" : nothing}
    aria-label=${action === "unserve" ? `${t(words)} · ${view.row.name}` : nothing}
    ?disabled=${view.disabled && !busy}
    @click=${busy ? undefined : act}
  >
    ${dishSheetAction(icon, t(words), true, busy)}
  </button>`;
}

function parts(view: SentDishSheetView, part: SentPartStep): TemplateResult {
  const tone = part.action === "void" ? "danger" : "";
  return html`<wt-answer-row
      data-sent-part="unserved"
      label=${part.unserved}
      tone=${tone}
      ?disabled=${view.disabled}
      @click=${() => part.pick(false)}
    ></wt-answer-row
    ><wt-answer-row
      data-sent-part="served"
      label=${part.served}
      tone=${tone}
      ?disabled=${view.disabled}
      @click=${() => part.pick(true)}
    ></wt-answer-row>`;
}

/** An opened sent row's More sheet: the dish's facts, then the actions the screen offers for it in
 * order, with Cancel dish last; or, where Cancel dish or Discount… may take either part
 * of a partly served row and is tapped, which part it takes; or, after Change… on a fired dish,
 * whether the kitchen has started it, or what it can do once it has. */
export function sentDishSheet(view: SentDishSheetView): TemplateResult {
  const { part, change, recordedOptions } = view;
  const facts = dishFacts(view);
  if (recordedOptions?.back !== undefined)
    return html`${sentStepBack("data-sent-options-back", t("line.options.button"), recordedOptions.back)}${facts}`;
  if (part !== undefined) {
    const back = sentStepBack("data-sent-part-back", t(CHOICES[part.action].words), part.back);
    return html`${back}${facts}${parts(view, part)}`;
  }
  if (change?.kitchen === true) {
    const label = change.kitchenCan === undefined ? view.row.name : t("table.change_sent");
    const back = sentStepBack("data-sent-change-back", label, change.back);
    return html`${back}${facts}${sentChangeKitchen(change, view.row.name, view.disabled)}`;
  }
  const cancelChoice = view.choices.find((each) => each.action === "void");
  const cancel = cancelChoice === undefined ? nothing : choice(view, cancelChoice);
  if (change?.ask === true) {
    const label = change.cancelOnly === true ? view.row.name : t("table.change_sent");
    const back = sentStepBack("data-sent-change-back", label, change.back);
    return html`${back}${facts}${sentChangeAsk(change, view.disabled, cancel)}`;
  }
  const undo = view.fullyServed
    ? view.choices.find(({ action }) => action === "unserve")
    : undefined;
  const undoWords = `${t("table.row_served")} · ${t("expo.undo")}`;
  const offered = ORDER.filter(
    (action) =>
      (action !== "change" || (recordedOptions === undefined && change?.cancelOnly !== true)) &&
      (action !== "unserve" || undo === undefined),
  );
  const choices: readonly SentSheetChoice[] =
    recordedOptions === undefined
      ? view.choices
      : [...view.choices, { action: "recorded", act: recordedOptions.show, keepOpen: true }];
  const ordinary = offered.flatMap((action) =>
    choices.filter((each) => each.action === action).map((each) => choice(view, each)),
  );
  const quantity = view.quantityActions;
  const control =
    quantity === undefined
      ? nothing
      : html`<wt-stepper
          slot="heading-control"
          data-sent-quantity
          data-keep-open
          .value=${quantity.count}
          .min=${quantity.remove === undefined ? quantity.count : 0}
          .max=${quantity.add === undefined ? quantity.count : null}
          .label=${view.row.name}
          .decreaseLabel=${(label: string) => fill(t("action.decrease"), { label })}
          .increaseLabel=${(label: string) => fill(t("action.increase"), { label })}
          ?disabled=${view.disabled}
          @wt-change=${(event: CustomEvent<{ value: number }>) => {
            const stepper = event.currentTarget as HTMLElementTagNameMap["wt-stepper"];
            stepper.value = quantity.count;
            if (event.detail.value < quantity.count) quantity.remove?.();
            else if (event.detail.value > quantity.count) quantity.add?.();
          }}
        ></wt-stepper>`;
  let unitPrice = view.price;
  if (view.unitPriceAmount !== undefined) {
    const price = formatMoney(
      divideDecimal(decimal(view.unitPriceAmount), decimal(view.quantity), MONEY_SCALE),
      currentLocale(),
    );
    unitPrice =
      view.quantity === "1" && view.row.countsWholePortions !== false
        ? price
        : dishUnitPrice(price, sentUnitText(view.row));
  }
  const subtitle = [
    unitPrice,
    typeof view.state === "string"
      ? view.state
      : view.group && groupTime(view.group, "table.group_sent_unnamed"),
    takenByText(view.portions ?? [view.row]),
    view.served,
  ]
    .filter(Boolean)
    .join(" · ");
  return html`${dishFacts(view, { subtitle, control })}${
    undo === undefined
      ? view.serves
      : html`<div class="sent-sheet-serves">
          <wt-button
            data-sent-action
            data-sent-line-unserve
            variant="secondary"
            aria-label=${`${undoWords} · ${view.row.name}`}
            ?disabled=${view.disabled}
            @click=${undo.act}
            ><wt-icon name="choice-check" size="lg" aria-hidden="true"></wt-icon
            >${undoWords}</wt-button
          >
        </div>`
  }${ordinary}${cancel}${sentChangeRefusal(change)}`;
}

/** What the sheet may offer for its dish; `*Served` takes the served part of a partly served row.
 * `change` is the step Change… opens. */
export interface SentOffers {
  unserve: boolean;
  change: RecallStep | false;
  station: boolean;
  comp: boolean;
  compServed: boolean;
  void: boolean;
  voidServed: boolean;
}

export type SentLineAction = "station" | "void" | "comp" | "void-served" | "comp-served";

/** The sheet's choices for `offers`. Cancel dish and Discount… go straight to their one part, or,
 * where both parts are offered, ask which (`ask`). */
export function sentChoices(
  offers: SentOffers,
  act: (action: SentLineAction | "unserve" | "change") => void,
  ask: (action: "void" | "comp") => void,
): SentSheetChoice[] {
  const split = (action: "void" | "comp"): SentSheetChoice[] => {
    const whole = offers[action];
    const served = offers[action === "void" ? "voidServed" : "compServed"];
    if (whole && served) return [{ action, act: () => ask(action), keepOpen: true }];
    if (whole) return [{ action, act: () => act(action) }];
    return served ? [{ action, act: () => act(`${action}-served`) }] : [];
  };
  const plain = (["unserve", "change", "station"] as const)
    .filter((action) => offers[action])
    .map((action) => ({
      action,
      act: () => act(action),
      keepOpen: action === "station" || action === "change",
    }));
  return [...plain, ...split("comp"), ...split("void")];
}

function sentSliceState(
  slice: SentSlice,
  group: CurrentOrderGroup | undefined,
): string | typeof nothing {
  const { row } = slice;
  if (slice.kind === "cancelled_charged") return t("table.cancelled_charged");
  if (slice.kind === "served")
    return row.servedAt === null
      ? t("table.row_served")
      : `${t("table.row_served")} ${clockTime(Date.parse(row.servedAt))}`;
  if (slice.kind === "held" || !row.released) return t("table.group_held");
  if (row.firedAt === null && row.requestedAt !== null) return t("table.at_the_pass");
  const kitchen = row.kitchen;
  if (kitchen === null || kitchen.firedAt === null) return nothing;
  if (kitchen.state === "ready") return t("table.group_ready");
  if (kitchen.state === "preparing") return t("table.row_preparing");
  if (group) return nothing;
  return `${t("table.group_fired")} ${clockTime(Date.parse(kitchen.firedAt))}`;
}

/** The which-part step for `action`: `unserved` and `served` are the row's two parts. */
export function sentPartStep(
  action: "void" | "comp",
  unserved: readonly SentSlice[],
  served: readonly SentSlice[],
  pick: (served: boolean) => void,
  back: () => void,
): SentPartStep {
  const count = (some: readonly SentSlice[]) => quantityText(sentWindowShare(some).quantity);
  const done = count(served);
  return {
    action,
    unserved: t("table.part_unserved").replace("{n}", count(unserved)),
    served: done === "1" ? t("table.part_served_one") : t("table.part_served").replace("{n}", done),
    pick,
    back,
  };
}

/** For the styles of whatever holds a dish sheet, after `actionChoiceStyles`: its choices and
 * facts. */
export const dishSheetStyles = css`
  .sent-part-back {
    ${menuSheetBackStyles}
  }
  .sent-part-back > wt-icon {
    ${menuSheetBackIconStyles}
  }
  ${formMessageStyles}
  [data-sent-dish-sheet] > .form-message {
    padding-inline: var(--wt-menu-row-padding-start);
    margin-block-end: 0;
  }
  button[data-sent-action] > wt-icon {
    margin-inline-start: var(--wt-menu-row-padding-start);
  }
  wt-button[data-sent-line-unserve] > wt-icon {
    color: var(--wt-color-success);
  }
  [data-sent-action] > wt-menu-row {
    --wt-menu-row-padding-start: 0;
  }
  /* This tree's own strong rule would otherwise win over the facts' slotted weight. */
  [data-sent-facts] strong {
    font-weight: var(--wt-font-weight-medium);
  }
  [data-sent-action][data-tone="danger"],
  [data-sent-action][data-tone="danger"] > :is(wt-icon, wt-menu-row) {
    color: var(--wt-color-danger);
  }
`;
