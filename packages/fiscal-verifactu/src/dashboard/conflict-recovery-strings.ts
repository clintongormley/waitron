export const CONFLICT_RECOVERY_STRINGS = {
  en: {
    "conflict_recovery.title": "Recover from an invoice identity conflict",
    "conflict_recovery.inspect": "Check conflict",
    "conflict_recovery.stop": "Stop",
    "conflict_recovery.key_required": "Enter the venue's current master key.",
    "conflict_recovery.key_refused": "The master key was refused.",
    "conflict_recovery.failed": "Request unsuccessful, please try again.",
    "conflict_recovery.connection_refused":
      "Recovery needs a direct secure connection to this box. Open this box's HTTPS recovery address directly in your browser, then try again or choose Stop.",
    "conflict_recovery.not_primary": "This box cannot write invoices in its current role.",
    "conflict_recovery.no_conflict": "This box has no active invoice identity conflict.",
    "conflict_recovery.explanation":
      "New invoices are stopped because this box's invoice identity conflicts with a filing response or an AEAT lookup. A copied box, an old box still issuing invoices or another invoicing product may be using the same identity.",
    "conflict_recovery.preserved":
      "Switching keeps your orders, payments and history. Existing filing results and cases stay unchanged. Switching does not repair missing history or stop another box.",
    "conflict_recovery.offline": "I have taken the old or copied box offline *",
    "conflict_recovery.parallel": "Nobody else is recovering this identity *",
    "conflict_recovery.confirm": "Confirm both isolation answers before continuing.",
    "conflict_recovery.compare": "Compare clocks",
    "conflict_recovery.switch": "Switch identity",
    "conflict_recovery.confirm_why":
      "The box could not check its time over the internet. Check that both times below are right, then press Confirm the time.",
    "conflict_recovery.confirm_time": "Confirm the time",
    "conflict_recovery.clock_disagrees":
      "The clocks do not agree. Check this box's clock and this device's clock, then compare again or choose Stop.",
    "conflict_recovery.clock_missing":
      "A second clock has not confirmed the box's time. Check this device's clock and compare again, or choose Stop.",
    "conflict_recovery.complete": "Identity switched. New invoice series:",
    "conflict_recovery.uncertain":
      "The switch result is not confirmed. Stop cannot undo a switch already committed.",
    "conflict_recovery.restart":
      "This attempt cannot be continued. Start a new attempt with a fresh clock comparison, or choose Stop. Invoices stay stopped until an identity switch is confirmed.",
    "conflict_recovery.again": "Start a new attempt",
    "conflict_recovery.limited":
      "Too many recovery requests are running or have arrived recently. Wait a minute, enter the current key again and try again, or choose Stop.",
    "conflict_recovery.wait":
      "Waiting for an available minute: {seconds} seconds. The box checks every five seconds. Compare clocks again when the wait ends; switching always needs your choice.",
    "conflict_recovery.leave_title": "Leave recovery?",
    "conflict_recovery.leave_message":
      "Leaving clears the master key and your confirmations. It cannot undo an identity switch already committed. Reopen recovery to check its result.",
    "conflict_recovery.keep": "Keep working",
    "conflict_recovery.discard": "Leave and clear key",
  },
  "gl-ES": {
    "conflict_recovery.title": "Recuperar a identidade de facturación en conflito",
    "conflict_recovery.inspect": "Comprobar conflito",
    "conflict_recovery.stop": "Deter",
    "conflict_recovery.key_required": "Introduce a chave mestra actual do local.",
    "conflict_recovery.key_refused": "Rexeitouse a chave mestra.",
    "conflict_recovery.failed": "Non se puido completar a solicitude. Téntao de novo.",
    "conflict_recovery.connection_refused":
      "A recuperación precisa unha conexión segura directa con este servidor.",
    "conflict_recovery.not_primary":
      "Este servidor non pode emitir facturas coa súa función actual.",
    "conflict_recovery.no_conflict":
      "Este servidor non ten ningún conflito activo de identidade de facturación.",
    "conflict_recovery.explanation":
      "Detívose a emisión de facturas porque a identidade de facturación deste servidor entra en conflito cunha resposta de envío ou cunha consulta á AEAT. É posible que unha copia do servidor, un servidor antigo que aínda emite facturas ou outro produto de facturación use a mesma identidade.",
    "conflict_recovery.preserved":
      "O cambio conserva os pedidos, os pagamentos e o historial. Os resultados dos envíos e os casos existentes non cambian. O cambio non recupera o historial que falta nin detén outro servidor.",
    "conflict_recovery.offline": "Desconectei o servidor antigo ou a copia *",
    "conflict_recovery.parallel": "Ninguén máis está a recuperar esta identidade *",
    "conflict_recovery.confirm": "Falta confirmar as dúas condicións de illamento.",
    "conflict_recovery.compare": "Comparar reloxos",
    "conflict_recovery.switch": "Cambiar identidade",
    "conflict_recovery.confirm_why":
      "O servidor non puido comprobar a hora por internet. Comproba que as dúas horas sexan correctas e preme «Confirmar a hora».",
    "conflict_recovery.confirm_time": "Confirmar a hora",
    "conflict_recovery.clock_disagrees": "As horas dos reloxos non coinciden.",
    "conflict_recovery.clock_missing": "Un segundo reloxo non confirmou a hora do servidor.",
    "conflict_recovery.complete": "Cambiouse a identidade. Novas series de facturación",
    "conflict_recovery.uncertain":
      "Non se confirmou o resultado do cambio. «Deter» non pode desfacer un cambio xa aplicado.",
    "conflict_recovery.restart":
      "Non se pode continuar con este intento. A emisión de facturas segue detida ata que se confirme o cambio de identidade.",
    "conflict_recovery.again": "Comezar outro intento",
    "conflict_recovery.limited": "Hai demasiadas solicitudes de recuperación en curso ou recentes.",
    "conflict_recovery.wait":
      "Á espera dun minuto dispoñible. Faltan {seconds} segundos. O servidor compróbao cada cinco segundos. Cando remate a espera, volve comparar os reloxos. O cambio sempre precisa a túa confirmación.",
    "conflict_recovery.leave_title": "Saír da recuperación?",
    "conflict_recovery.leave_message":
      "Ao saír bórranse a chave mestra e as túas confirmacións. Non se desfai un cambio de identidade xa aplicado. Podes volver abrir a recuperación para comprobar o resultado.",
    "conflict_recovery.keep": "Seguir traballando",
    "conflict_recovery.discard": "Saír e borrar a chave",
  },
  es: {
    "conflict_recovery.title": "Recuperar una identidad de facturación en conflicto",
    "conflict_recovery.inspect": "Consultar conflicto",
    "conflict_recovery.stop": "Detener",
    "conflict_recovery.key_required": "Introduce la clave maestra actual del local.",
    "conflict_recovery.key_refused": "La clave maestra se ha rechazado.",
    "conflict_recovery.failed": "No se pudo completar la solicitud. Inténtalo de nuevo.",
    "conflict_recovery.connection_refused":
      "La recuperación necesita una conexión segura directa con este servidor. Abre su dirección HTTPS de recuperación directamente en el navegador y vuelve a intentarlo, o elige Detener.",
    "conflict_recovery.not_primary":
      "Este servidor no puede emitir facturas con su función actual.",
    "conflict_recovery.no_conflict":
      "Este servidor no tiene ningún conflicto activo de identidad de facturación.",
    "conflict_recovery.explanation":
      "No se pueden emitir facturas nuevas porque la identidad de facturación de este servidor entra en conflicto con una respuesta de envío o una consulta a Hacienda. Una copia, un servidor antiguo que sigue facturando u otro programa de facturación podrían estar usando la misma identidad.",
    "conflict_recovery.preserved":
      "El cambio conserva tus pedidos, pagos e historial. Los resultados de envío y las incidencias existentes no cambian. El cambio no repara el historial que falta ni detiene otro servidor.",
    "conflict_recovery.offline": "He desconectado el servidor antiguo o copiado *",
    "conflict_recovery.parallel": "Nadie más está recuperando esta identidad *",
    "conflict_recovery.confirm":
      "Confirma las dos respuestas sobre el aislamiento antes de continuar.",
    "conflict_recovery.compare": "Comparar relojes",
    "conflict_recovery.switch": "Cambiar identidad",
    "conflict_recovery.confirm_why":
      "El servidor no ha podido comprobar su hora por internet. Comprueba que las dos horas de abajo son correctas y pulsa Confirmar la hora.",
    "conflict_recovery.confirm_time": "Confirmar la hora",
    "conflict_recovery.clock_disagrees":
      "Los relojes no coinciden. Comprueba el reloj de este servidor y el de este dispositivo y vuelve a compararlos, o elige Detener.",
    "conflict_recovery.clock_missing":
      "Un segundo reloj no ha confirmado la hora del servidor. Comprueba el reloj de este dispositivo y vuelve a compararlos, o elige Detener.",
    "conflict_recovery.complete": "Identidad cambiada. Nuevas series de facturas:",
    "conflict_recovery.uncertain":
      "No se ha confirmado el resultado del cambio. Detener no puede deshacer un cambio ya confirmado en el servidor.",
    "conflict_recovery.restart":
      "No se puede continuar este intento. Inicia otro con una nueva comparación de relojes, o elige Detener. La facturación sigue detenida hasta que se confirme el cambio de identidad.",
    "conflict_recovery.again": "Iniciar otro intento",
    "conflict_recovery.limited":
      "Hay demasiadas solicitudes de recuperación en curso o recientes. Espera un minuto, vuelve a introducir la clave actual e inténtalo de nuevo, o elige Detener.",
    "conflict_recovery.wait":
      "Esperando un minuto disponible: {seconds} segundos. El servidor comprueba cada cinco segundos. Vuelve a comparar los relojes cuando termine la espera; el cambio siempre requiere tu elección.",
    "conflict_recovery.leave_title": "¿Salir de la recuperación?",
    "conflict_recovery.leave_message":
      "Al salir se borran la clave maestra y tus confirmaciones. No se puede deshacer un cambio de identidad ya confirmado en el servidor. Abre la recuperación otra vez para consultar el resultado.",
    "conflict_recovery.keep": "Seguir trabajando",
    "conflict_recovery.discard": "Salir y borrar la clave",
  },
};
export type ConflictRecoveryString = keyof typeof CONFLICT_RECOVERY_STRINGS.en;
