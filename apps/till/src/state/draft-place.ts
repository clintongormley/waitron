import type { OrderLine } from "./working-order.js";

export {
  draftGroupKey,
  heldOrder,
  heldViews,
  lineCourseId,
  placeDraftLines,
  placeFor,
  placeRelease,
  samePlace,
  type DraftPlace as Place,
  type HeldGroupView,
  type PlaceContext,
} from "@waitron/shared";

export type DraftPlacement = (
  before: ReadonlyMap<OrderLine, string | null>,
  after: readonly OrderLine[],
) => void;
