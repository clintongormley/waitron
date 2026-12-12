/** What a person reads in Spanish when a refund ends, for the till refund window's tests. A line
 * starting with "!" is drawn in the normal text colour. */
export const SPANISH_ENDINGS = {
  buttons: ["Volver al ticket", "Buscar cuenta"],
  cashInTwoSteps: {
    title: "Devuelto",
    heading: "25,00 € devueltos en efectivo",
    details: [
      "!Da al cliente 6,50 € en efectivo.",
      "18,50 € devueltos en efectivo",
      "Este dispositivo no tiene ninguna impresora de tickets disponible.",
    ],
  },
  cancelled: { title: "Devolución anulada", heading: "No se devolvió nada", details: [] },
  unrecorded: {
    title: "Devuelto",
    heading: "6,00 € devueltos",
    details: ["!No se pudo registrar la devolución."],
  },
};
