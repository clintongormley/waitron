import type { AllergyPatch, AllergyDish, PartyAllergySnapshot } from "@waitron/module";
import type {
  OptionSelection,
  ExtraSelection,
  Dining,
  HardwareUnit,
  PendingDiscountView,
  ServedSetMenuCopy,
} from "@waitron/shared";
import type { TillCourse } from "./device-session-api.js";
import type {
  GroupLine,
  GroupRelease,
  OrderGroup,
  TabLine,
  PrintProblemRead,
} from "./kitchen-api.js";
import type {
  CustomItemApproval,
  GroupCommand,
  BillEditExpected,
  BillEditState,
  SaleLine,
} from "./order-types.js";
import {
  type TillSaleResult,
  type BillParty,
  type BillBalance,
  PaymentsApi,
} from "./payments-api.js";
import type { TillRequest, ReadOptions } from "./till-request.js";

/** Record (`requested: true`) or take back the party's bill request. */
export interface BillRequestCommand extends GroupCommand {
  requested: boolean;
}
/** A group submission: the groups in the order they go in the party's sequence, or one held group
 * added to the existing held group `joinGroupId`. */
export interface GroupSubmission extends GroupCommand {
  allergy?: AllergyPatch;
  expectedEdit: BillEditExpected;
  groups: {
    lines: GroupLine[];
    release: GroupRelease;
    joinGroupId?: string;
    afterGroupId?: string;
    beforeGroupId?: string;
  }[];
  joinGroupId?: string;
}
/** The answer to a group submission: the tab the lines landed on, the party's revision after it, and
 * the groups created or joined. */
export interface SubmittedGroups {
  tabId: string;
  revision: number;
  groups: OrderGroup[];
}

export interface FreshDraftLine {
  custom?: { name: string; unitPriceGross: string };
  setMenuId?: string;
  sourceLineId: null;
  source: null;
  id: string;
  menuItemId: string;
  variantId: string | null;
  /** The published menu version the line was priced against; null means the live one. */
  menuVersionId: string | null;
  options: OptionSelection[];
  extras: ExtraSelection[];
  note: string | null;
  /** A decimal string of up to three places. */
  quantity: string;
  /** The waiter's course override; null means the product's default course. */
  courseId: string | null;
  /** Read-only course identity derived from the stored selection. */
  course?: TillCourse;
  /** The waiter's chosen making station; null follows the venue route. */
  makeAt?: string | null;
  /** Never merged with another line, either way; Split quantity's rows carry it. */
  noMerge: boolean;
  slot: number;
  joinGroupId: string | null;
  afterGroupId: string | null;
  beforeGroupId?: string;
  releaseOverride?: GroupRelease;
  unavailable: boolean;
}

export type DraftLine = FreshDraftLine;

export type FreshDraftLineInput = Omit<
  FreshDraftLine,
  "id" | "unavailable" | "course" | "source" | "sourceLineId"
> & { id?: string; sourceLineId?: null };

export type DraftLineInput = FreshDraftLineInput;

export interface SaleDeadEndAnswer extends DeadEndAnswer {
  needsPreparation: boolean;
  allergy?: { snapshot: PartyAllergySnapshot | null; dishes: AllergyDish[] };
  numbered: boolean;
}

export interface DeadEndAnswer {
  sends: boolean;
  deadEnds: {
    key: string;
    name: string;
    quantity: string;
    unitName?: Record<string, string>;
    hardwareUnit?: HardwareUnit;
    stationId: string;
    stationName: string;
    why: "closed" | "switched_off";
  }[];
  stations: { id: string; name: string; open: boolean }[];
  revision?: number;
}
/** A bill's saved unsent dishes at the revision last read or saved. */
export interface Draft {
  id: string;
  partyId: string;
  billId: string;
  ownerId: string;
  ownerName: string;
  revision: number;
  lines: DraftLine[];
  /** The owner before the draft was last taken over; null when it never was. `name` is "" for a
   * person the server has no name for. */
  takenOverFrom: { personId: string; name: string } | null;
}
/** A save of the signed-in person's draft: `draftId` null and `revision` 0 start a new one. */
export interface DraftSave {
  billId: string;
  draftId: string | null;
  revision: number;
  expectedEdit: BillEditExpected;
  lines: DraftLineInput[];
}

export interface BillDraftSnapshot {
  invoice?: TillSaleResult;
  draft: Draft | null;
  edit: BillEditState;
}

export interface PartyDraftSnapshot {
  drafts: Draft[];
  billEdits: BillEditState[];
}

/** What a quote of the bill says one of its discounts takes off, and whether it holds. */
export interface QuotedDiscount {
  id: string;
  deduction: string;
  holds: PendingDiscountView["holds"];
}

export interface DraftPreview {
  billId: string;
  billRevision: number;
  draftId: string | null;
  draftRevision: number | null;
  exact: boolean;
  total: string;
  /** What each of the bill's discounts takes off with the draft sent; `total` takes them off. */
  discounts: QuotedDiscount[];
  menus: { key: string; setMenuId: string; menuVersionId: string; charge: string }[];
  copies: {
    setMenuId: string;
    versionId: string;
    name: string;
    terms: ServedSetMenuCopy["terms"];
  }[];
  lines: DraftPreviewLine[];
}

export type DraftPreviewLine = ({ lineId: string } | { draftLineId: string; portion: number }) & {
  quantity: string;
  charge: string;
  setMenu: { key: string; place: number | null } | null;
  extras: { charge: string }[];
};

export interface DraftTakeover {
  revision: number;
  expectedEdit: BillEditExpected;
  submissionId: string;
}

/** The box's `RecallAsk`: every dish line of the row, and the dish as the till read it. */
export interface RecallAsk {
  lineIds: string[];
  expectedBillRevision: number;
  expectedPartyRevision: number;
  expectedEdit: BillEditExpected;
  submissionId: string;
  line: {
    menuItemId: string;
    variantId: string | null;
    options: OptionSelection[];
    extras: ExtraSelection[];
    note: string | null;
  };
}

export type RecalledLine = BillDraftSnapshot & {
  revision: number;
  partyRevision: number;
  recalledLineId: string;
};

export interface DraftDiscard {
  submissionId: string;
  revision: number;
  expectedRevision: number;
  expectedEdit: BillEditExpected;
  reasonId?: string;
  note?: string | null;
  approver?: { personId: string; pin: string };
}

export interface DiscardedDraft {
  invoice?: TillSaleResult;
  draftId: string;
  billId: string;
  revision: number;
  adjustmentIds: string[];
  party: BillParty;
}
/** The ended menus a send confirms the kitchen agreed to, the stations that agreed when the window
 * named any, with a manager's PIN where one is needed. */
export interface LateSend {
  menuIds: string[];
  stationIds?: string[];
  override?: { personId: string; pin: string };
}
/** A submission of lines of the draft at `draftRevision`, each group naming that revision's line
 * ids, in the order the groups go in the party's sequence. */
export interface DraftSubmission extends GroupCommand {
  intent?: "pay-and-send";
  allergy?: AllergyPatch;
  expectedEdit: BillEditExpected;
  draftRevision: number;
  groups: {
    lineIds: string[];
    release: GroupRelease;
    joinGroupId?: string;
    afterGroupId?: string;
    beforeGroupId?: string;
  }[];
  joinGroupId?: string;
  billId?: string;
  lateSend?: LateSend;
  closedOrder?: DraftPreviewOptions["closedOrder"];
  closedZoneId?: string;
  /** The way the screen showed the bill. */
  dining: Dining;
}
export function draftSubmissionGroups(
  groups: readonly (Omit<DraftSubmission["groups"][number], "lineIds"> & {
    lineIndexes: readonly number[];
  })[],
  ids: readonly string[],
): DraftSubmission["groups"] {
  return groups.map(({ release, lineIndexes, joinGroupId, afterGroupId, beforeGroupId }) => ({
    release,
    lineIds: lineIndexes.map((index) => ids[index]!),
    ...(joinGroupId === undefined ? {} : { joinGroupId }),
    ...(afterGroupId === undefined ? {} : { afterGroupId }),
    ...(beforeGroupId === undefined ? {} : { beforeGroupId }),
  }));
}

/** The groups placed, and the draft as it is left: null once every line was sent. */
export type SubmittedDraft = SubmittedGroups & BillDraftSnapshot;
/** One bill’s saved unsent dishes; `lineCount` counts rows, not units. */
export interface UnsentDraft {
  billId: string;
  /** Null when the bill was stored with no number, a fault in Waitron. */
  billNumber: number | null;
  ownerId: string;
  ownerName: string;
  lineCount: number;
  dishCount?: number;
  /** The draft's `updated_at` as the box stored it. */
  savedAt: string;
}
/** `GET /api/parties/:id/split-sources`: the party's own open and presented bills, in number order,
 * and the party's revision read in the same transaction. */
export interface SplitSources {
  partyRevision: number;
  bills: { billId: string; lines: TabLine[]; balance: BillBalance }[];
}

export type DraftPreviewOptions = ReadOptions &
  Pick<import("@waitron/module").ClosedZoneConfirmation, "closedOrder">;

export class DraftsApi extends PaymentsApi {
  readonly #request: TillRequest;
  constructor(request: TillRequest) {
    super(request);
    this.#request = request;
  }
  /** A party's order groups in sequence, with its revision and its kitchen tickets that have not
   * printed → `GET /api/parties/:partyId/groups`. */
  listGroups(
    partyId: string,
    options: ReadOptions = {},
  ): Promise<{ revision: number; groups: OrderGroup[] } & PrintProblemRead> {
    return this.#request(`/api/parties/${partyId}/groups`, "GET", undefined, options.signal);
  }
  submitGroups(
    partyId: string,
    submission: GroupSubmission,
    options: ReadOptions = {},
  ): Promise<SubmittedGroups> {
    return this.#request(`/api/parties/${partyId}/groups`, "POST", submission, options.signal);
  }
  /** Saved outboxes and every bill's editing state, read together. */
  listDrafts(partyId: string, options: ReadOptions = {}): Promise<PartyDraftSnapshot> {
    return this.#request(`/api/parties/${partyId}/drafts`, "GET", undefined, options.signal);
  }
  getDraftPreview(
    partyId: string,
    billId: string,
    options: DraftPreviewOptions = {},
  ): Promise<DraftPreview> {
    return this.#request(
      `/api/parties/${partyId}/bills/${billId}/draft-preview${options.closedOrder ? "?" + new URLSearchParams(options.closedOrder).toString() : ""}`,
      "GET",
      undefined,
      options.signal,
    );
  }
  /** The box's price for these lines of the bill's saved draft, saving nothing. */
  previewDraftLines(
    partyId: string,
    billId: string,
    lines: readonly DraftLineInput[],
    options: DraftPreviewOptions = {},
  ): Promise<DraftPreview> {
    return this.#request(
      `/api/parties/${partyId}/bills/${billId}/draft-preview`,
      "POST",
      { lines, closedOrder: options.closedOrder },
      options.signal,
    );
  }
  /** Every open and presented bill of this party, with its dishes and balance. */
  getSplitSources(partyId: string, options: ReadOptions = {}): Promise<SplitSources> {
    return this.#request(`/api/parties/${partyId}/split-sources`, "GET", undefined, options.signal);
  }
  /** Replace this bill's outbox at its observed editing state. */
  saveDraft(
    partyId: string,
    save: DraftSave,
    options: ReadOptions = {},
  ): Promise<BillDraftSnapshot> {
    return this.#request(`/api/parties/${partyId}/drafts`, "PUT", save, options.signal);
  }
  addDraftCustomItem(
    partyId: string,
    command: {
      billId: string;
      submissionId: string;
      expectedEdit: BillEditExpected;
      custom: { name: string; unitPriceGross: string; takeawayRateBp: number | null };
      makeAt: string | null;
      customItemApproval?: CustomItemApproval;
    },
    options: ReadOptions = {},
  ): Promise<BillDraftSnapshot> {
    return this.#request(
      `/api/parties/${partyId}/drafts/custom-item`,
      "POST",
      command,
      options.signal,
    );
  }
  discardDraft(
    partyId: string,
    draftId: string,
    command: DraftDiscard,
    options: ReadOptions = {},
  ): Promise<DiscardedDraft> {
    return this.#request(
      `/api/parties/${partyId}/drafts/${draftId}/discard`,
      "POST",
      command,
      options.signal,
    );
  }
  askDraftDeadEnds(
    partyId: string,
    draftId: string,
    lineIds: string[],
    options: ReadOptions = {},
  ): Promise<DeadEndAnswer> {
    return this.#request(
      "/api/dead-ends/draft",
      "POST",
      { partyId, draftId, lineIds },
      options.signal,
    );
  }
  askSaleDeadEnds(
    request:
      | ({ step: "pay" | "place"; lines: SaleLine[]; dining?: Dining } & {
          closedOrder?: import("@waitron/module").ClosedZoneConfirmation["closedOrder"];
          zoneId?: string;
          workingOrderId?: string;
        })
      | (SaleLine & { workingOrderLineId?: string })[],
    workingOrderId?: string,
    closedOrder?: import("@waitron/module").ClosedZoneConfirmation["closedOrder"],
  ): Promise<SaleDeadEndAnswer> {
    return this.#request(
      "/api/dead-ends/sale",
      "POST",
      Array.isArray(request)
        ? { step: "edit", lines: request, workingOrderId, closedOrder }
        : request,
    );
  }
  setMakeAt(
    workingOrderId: string,
    revision: number,
    lines: Record<string, string>,
    expectedEdit: BillEditExpected | null,
  ): Promise<{ revision: number }> {
    return this.#request(`/api/working-orders/${workingOrderId}/make-at`, "PUT", {
      revision,
      lines,
      expectedEdit,
    });
  }
  splitDraft(
    partyId: string,
    draftId: string,
    command: GroupCommand & {
      expectedEdit: BillEditExpected;
      destinationEdit?: BillEditExpected;
      toTableId?: string;
      otherPartyId?: string | null;
      expectedOtherPartyRevision?: number;
      expectedEdits?: BillEditExpected[];
      closedZoneId?: string;
      lineIds: string[];
    },
    options: ReadOptions = {},
  ): Promise<{
    billId: string;
    revision: number;
    source: BillDraftSnapshot;
    destination: BillDraftSnapshot;
  }> {
    return this.#request(
      `/api/parties/${partyId}/drafts/${draftId}/split`,
      "POST",
      command,
      options.signal,
    );
  }
  /** Transfer the shown bill's saved outbox in place, with replay under the same submission id. */
  takeOverDraft(
    partyId: string,
    draftId: string,
    command: DraftTakeover,
    options: ReadOptions = {},
  ): Promise<BillDraftSnapshot> {
    return this.#request(
      `/api/parties/${partyId}/drafts/${draftId}/take-over`,
      "POST",
      command,
      options.signal,
    );
  }
  /** Take a sent dish back into the bill's New order; a repeat of the submission id answers as the first. */
  recallLine(
    partyId: string,
    billId: string,
    ask: RecallAsk,
    options: ReadOptions = {},
  ): Promise<RecalledLine> {
    return this.#request(
      `/api/parties/${partyId}/bills/${billId}/recall`,
      "POST",
      ask,
      options.signal,
    );
  }
  /**
   * Send lines of the signed-in person's draft as groups →
   * `POST /api/parties/:partyId/drafts/:draftId/submit`. A repeat with the same submission id answers
   * as the first. Rejects, among others, the `draft.*` refusals, `party.out_of_date`,
   * `party.not_open`, `submission.id_reused` and pricing refusals such as `menu.version_changed`.
   */
  submitDraft(
    partyId: string,
    draftId: string,
    submission: DraftSubmission,
    options: ReadOptions = {},
  ): Promise<SubmittedDraft> {
    return this.#request(
      `/api/parties/${partyId}/drafts/${draftId}/submit`,
      "POST",
      submission,
      options.signal,
    );
  }
}
