export const goLivePage = {
  legalName: "Casa Delgado S.L.",
  taxId: "B12345674",
  stripe: false,
  certificate: {
    revision: "1",
    timeZone: "Europe/Madrid",
    installed: {
      kind: "representante",
      organisation: "Casa Delgado S.L.",
      taxId: "B12345674",
      taxIdMatches: true,
      issuer: "FNMT-RCM",
      validFrom: "2026-03-14T09:00:00.000Z",
      validUntil: "2028-03-14T09:00:00.000Z",
      daysLeft: 428,
      stage: null,
      installedAt: "2026-12-16T10:20:00.000Z",
      source: "dashboard",
      installedByName: "Marta Puig",
      lastAcceptedAt: null,
    },
  },
};
export const noCertificate = {
  ...goLivePage,
  certificate: { revision: null, timeZone: "Europe/Madrid", installed: null },
};
