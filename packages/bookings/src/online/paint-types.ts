export interface BookingBlock {
  profileId: string;
  startsAt: string;
  endsAt: string;
}

export type SeasonPaintDay = { weekday: number; blocks: BookingBlock[] };
export type SpecialPaintDay = {
  dateId: string;
  date: string;
  blocks: BookingBlock[] | null;
  seasonBlocks: BookingBlock[];
};
