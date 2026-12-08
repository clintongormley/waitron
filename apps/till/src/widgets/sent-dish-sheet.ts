import { html, nothing, type TemplateResult } from "lit";
import { html as staticHtml, unsafeStatic } from "lit/static-html.js";
import type { CurrentOrderGroup, CurrentOrderRow, TabLine } from "../api/kitchen-api.js";
import { allergenLabel } from "../i18n/allergen-names.js";
import type { StringKey } from "../i18n/strings.js";
import { clockTime, currentLocale, named, t } from "../i18n/t.js";
import { nutritionDietLabels } from "../diet-labels.js";
import type { RecallStep } from "../state/recall-offer.js";
import type { SentSlice } from "../state/sent-panel.js";
import { type SentWindowCount, sentWindowShare } from "../state/sent-window.js";
import { countedExtraText, quantityText, sentQuantityText } from "./dish-format.js";
import { dietLabel } from "./nutrition-icons.js";
import { optionAnswers } from "./option-snapshot.js";
import {
  type SentChangeStep,
  sentChangeAsk,
  sentChangeKitchen,
  sentStepBack,
  sentChangeRefusal,
} from "./sent-change-step.js";
import { mergeAllergenMaps } from "@waitron/menu/src/derivation.js";
import "@waitron/ui/src/components/wt-answer-row.js";
import "@waitron/ui/src/components/wt-dish-facts.js";
import "@waitron/ui/src/components/wt-icon.js";
import "@waitron/ui/src/components/wt-menu-row.js";
import "./fired-ago.js";

/** "Sent {time} by {name}", or "Held since…" for a held group. */
export function sentByText(group: CurrentOrderGroup): string {
  const time = clockTime(Date.parse(group.sentAt));
  const [withName, unnamed] =
    group.state === "held"
      ? (["table.group_held_since", "table.group_held_since_unnamed"] as const)
      : (["table.group_sent", "table.group_sent_unnamed"] as const);
  const at = (key: StringKey) => t(key).replace("{time}", () => time);
  return named(group.sentBy ?? "", at(withName), at(unnamed));
}

export type SentSheetAction = "fire" | "unserve" | "change" | "comp" | "station" | "void";

export interface SentSheetChoice {
  action: SentSheetAction;
  act: () => void;
  /** The tap leads to another step of the same sheet rather than closing it. */
  keepOpen?: boolean;
}

/** Which part of a partly served row Cancel… or Discount… takes. */
export interface SentPartStep {
  action: "void" | "comp";
  unserved: string;
  served: string;
  pick: (served: boolean) => void;
  /** Back to the dish's actions, the sheet staying open. */
  back: () => void;
}

export interface SentDishSheetView {
  row: CurrentOrderRow;
  /** The bill line of the row's dish, for its options. */
  line: TabLine | undefined;
  /** The bill line of one of the row's extras, for its options, note and allergens. */
  extraLine: (extra: CurrentOrderRow["extras"][number]) => TabLine | undefined;
  group: CurrentOrderGroup | undefined;
  station: string | undefined;
  quantity: string;
  price: string;
  state: TemplateResult | string | typeof nothing;
  /** "n of m served", where it says something. */
  served: string | undefined;
  /** Who at the table is allergic to the dish. */
  allergy: string | undefined;
  disabled: boolean;
  /** Move to station… was tapped and waits for the stations. */
  asking?: boolean;
  choices: readonly SentSheetChoice[];
  part?: SentPartStep;
  change?: SentChangeStep;
}

const CHOICES: Record<SentSheetAction, { icon: string; words: StringKey }> = {
  fire: { icon: "menu-fire", words: "table.destination_fire_now" },
  unserve: { icon: "menu-undo", words: "table.unserve" },
  change: { icon: "menu-edit", words: "table.change_sent" },
  comp: { icon: "menu-discount", words: "comp.title" },
  station: { icon: "menu-move", words: "table.move_station" },
  void: { icon: "menu-remove", words: "table.void_line" },
};

const ORDER: readonly SentSheetAction[] = ["fire", "unserve", "change", "comp", "station"];

function facts(view: SentDishSheetView): TemplateResult {
  const { row, line } = view;
  const caption = [view.group && sentByText(view.group), view.station]
    .filter(Boolean)
    .join(" ·\u00a0");
  const picks: (string | TemplateResult)[] = [
    ...(line === undefined ? [] : optionAnswers(line.optionSnapshots, { reads: "staff" })),
    ...row.extras.map((extra) => {
      const name = countedExtraText(extra.name, extra.quantity);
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
        ? nothing
        : html`<br />${t("allergens.sent_not_recorded")}`
      : nutrition.allergens === null
        ? html`<br />${t("product_info.not_reviewed")}`
        : Object.keys(allergens).length === 0
          ? html`<br />${t("allergens.as_served_none")}`
          : nothing;
  const pills = [
    ...Object.entries(allergens).map(([code, value]) =>
      allergenLabel(code, value, currentLocale()),
    ),
    ...nutritionDietLabels(undefined, nutrition?.dietaryDeclarations).map(dietLabel),
  ];
  return html`<wt-dish-facts
    data-sent-facts
    caption=${caption}
    heading=${`${sentQuantityText(row, view.quantity)} ${row.name}`}
    price=${view.price}
    >${picks.map((pick, at) => html`${at > 0 ? " · " : ""}${pick}`)}${note}${picks.length > 0 || row.note !== null ? html`<br />` : nothing}${view.state}${
      view.state !== nothing && view.served !== undefined ? " · " : ""
    }${view.served ?? nothing}${declared}${pills.map(
      (pill) => html`<span slot="pills" data-sent-allergen>${pill}</span>`,
    )}${
      view.allergy === undefined
        ? nothing
        : html`<span slot="pills" data-allergy-tag>${view.allergy}</span>`
    }</wt-dish-facts
  >`;
}

function choice(view: SentDishSheetView, { action, act, keepOpen }: SentSheetChoice) {
  const { icon, words } = CHOICES[action];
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
    <wt-icon name=${icon} size="lg" aria-hidden="true"></wt-icon>
    <wt-menu-row
      label=${t(words)}
      ?chevron=${t(words).endsWith("…")}
      ?busy=${busy}
    ></wt-menu-row>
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
 * order, with Cancel… last; or, where Cancel… or Discount… may take either part
 * of a partly served row and is tapped, which part it takes; or, after Change… on a fired dish,
 * whether the kitchen has started it, or what it can do once it has. */
export function sentDishSheet(view: SentDishSheetView): TemplateResult {
  const { part, change } = view;
  if (part !== undefined) {
    const back = sentStepBack("data-sent-part-back", t(CHOICES[part.action].words), part.back);
    return html`${back}${facts(view)}${parts(view, part)}`;
  }
  if (change?.kitchen === true) {
    const label = change.kitchenCan === undefined ? view.row.name : t("table.change_sent");
    const back = sentStepBack("data-sent-change-back", label, change.back);
    return html`${back}${facts(view)}${sentChangeKitchen(change, view.row.name, view.disabled)}`;
  }
  const cancelChoice = view.choices.find((each) => each.action === "void");
  const cancel = cancelChoice === undefined ? nothing : choice(view, cancelChoice);
  if (change?.ask === true) {
    const label = change.cancelOnly === true ? view.row.name : t("table.change_sent");
    const back = sentStepBack("data-sent-change-back", label, change.back);
    return html`${back}${facts(view)}${sentChangeAsk(change, view.disabled, cancel)}`;
  }
  const offered = ORDER.filter((action) => action !== "change" || change?.cancelOnly !== true);
  const ordinary = offered.flatMap((action) =>
    view.choices.filter((each) => each.action === action).map((each) => choice(view, each)),
  );
  return html`${facts(view)}${sentChangeRefusal(change)}${ordinary}${cancel}`;
}

/** What the sheet may offer for its dish; `*Served` takes the served part of a partly served row.
 * `change` is the step Change… opens. */
export interface SentOffers {
  fire: boolean;
  unserve: boolean;
  change: RecallStep | false;
  station: boolean;
  comp: boolean;
  compServed: boolean;
  void: boolean;
  voidServed: boolean;
}

export type SentLineAction = "fire" | "station" | "void" | "comp" | "void-served" | "comp-served";

/** The sheet's choices for `offers`. Cancel… and Discount… go straight to their one part, or,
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
  const plain = (["fire", "unserve", "change", "station"] as const)
    .filter((action) => offers[action])
    .map((action) => ({
      action,
      act: () => act(action),
      keepOpen: action === "station" || action === "change",
    }));
  return [...plain, ...split("comp"), ...split("void")];
}

/** What was recorded of a row, and nothing more: no kitchen item means no kitchen state. */
function rowState(row: CurrentOrderRow, now: number | undefined) {
  if (row.servedAt !== null) return t("table.row_served");
  if (!row.released) return t("table.group_held");
  if (row.firedAt === null && row.requestedAt !== null) return t("table.at_the_pass");
  const kitchen = row.kitchen;
  if (kitchen === null || kitchen.firedAt === null) return nothing;
  if (kitchen.state === "ready") return t("table.group_ready");
  if (kitchen.state === "preparing") return t("table.row_preparing");
  return html`<till-fired-ago .firedAt=${kitchen.firedAt} .now=${now}></till-fired-ago>`;
}

/** A sent slice's state: cancelled with its charge kept, held, or its row's recorded state. */
export function sentSliceState(
  slice: SentSlice,
  now: number | undefined,
): string | TemplateResult | typeof nothing {
  if (slice.kind === "cancelled_charged") return t("table.cancelled_charged");
  if (slice.kind === "held") return t("table.group_held");
  return rowState(slice.row, now);
}

/** "{served} of {quantity} served". */
export function servedOfText(
  { served, quantity }: SentWindowCount,
  dish: Parameters<typeof sentQuantityText>[0],
): string {
  return t("table.row_served_of")
    .replace("{served}", sentQuantityText(dish, served))
    .replace("{quantity}", sentQuantityText(dish, quantity));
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
