export interface PayTerms {
  unit: "hour" | "month" | "year";
  amountCents: number;
  paymentsPerYear: number | null;
  extraHourCents: number | null;
  socialSecurityBasisPoints: number | null;
}
