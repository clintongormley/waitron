export const ABSENCE_KINDS = ["holiday", "sick_leave", "leave", "unpaid"] as const;
export type AbsenceKind = (typeof ABSENCE_KINDS)[number];
