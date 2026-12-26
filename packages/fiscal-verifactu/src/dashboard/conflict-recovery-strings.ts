const catalan = {
  "conflict_recovery.title": "Recupera una identitat de facturació en conflicte",
  "conflict_recovery.inspect": "Comprova el conflicte",
  "conflict_recovery.stop": "Atura",
  "conflict_recovery.key_required": "Falta la clau mestra actual del local.",
  "conflict_recovery.key_refused": "No s’ha acceptat la clau mestra.",
  "conflict_recovery.failed": "No s’ha pogut completar la sol·licitud. Torna-ho a provar.",
  "conflict_recovery.connection_refused":
    "La recuperació requereix una connexió segura directa amb aquest servidor.",
  "conflict_recovery.not_primary": "Amb la funció actual, aquest servidor no pot emetre factures.",
  "conflict_recovery.no_conflict":
    "Aquest servidor no té cap conflicte actiu d’identitat de facturació.",
  "conflict_recovery.explanation":
    "S’ha aturat l’emissió de factures perquè la identitat de facturació d’aquest servidor entra en conflicte amb una resposta d’enviament o una consulta a l’AEAT. Pot ser que una còpia del servidor, un servidor antic que encara emet factures o un altre programa de facturació facin servir la mateixa identitat.",
  "conflict_recovery.preserved":
    "El canvi conserva les comandes, els pagaments i l’historial. Els resultats dels enviaments i els casos existents no canvien. El canvi no recupera l’historial que falta ni atura cap altre servidor.",
  "conflict_recovery.offline": "He desconnectat el servidor antic o la còpia *",
  "conflict_recovery.parallel": "Ningú més no està recuperant aquesta identitat *",
  "conflict_recovery.confirm": "Cal confirmar totes dues condicions d’aïllament.",
  "conflict_recovery.compare": "Compara els rellotges",
  "conflict_recovery.switch": "Canvia la identitat",
  "conflict_recovery.confirm_why":
    "El servidor no ha pogut comprovar l’hora per internet. Comprova que les dues hores que es mostren són correctes i prem Confirma l’hora.",
  "conflict_recovery.confirm_time": "Confirma l’hora",
  "conflict_recovery.clock_disagrees": "Les hores dels rellotges no coincideixen.",
  "conflict_recovery.clock_missing": "Ha fallat la comprovació de l’hora.",
  "conflict_recovery.complete": "S’ha canviat la identitat.",
  "conflict_recovery.uncertain":
    "No s’ha confirmat el resultat del canvi. «Atura» no pot desfer un canvi ja aplicat.",
  "conflict_recovery.restart":
    "No es pot continuar aquest intent. L’emissió de factures continua aturada fins que es confirmi el canvi d’identitat.",
  "conflict_recovery.again": "Comença un altre intent",
  "conflict_recovery.limited": "Hi ha massa sol·licituds de recuperació en curs o recents.",
  "conflict_recovery.wait":
    "S’espera un minut disponible. Falten {seconds} segons. El servidor ho comprova cada cinc segons. Quan acabi l’espera, torna a comparar els rellotges. El canvi sempre requereix la teva confirmació.",
  "conflict_recovery.leave_title": "Vols sortir de la recuperació?",
  "conflict_recovery.leave_message":
    "Si surts, s’esborraran la clau mestra i les confirmacions. No es desfarà cap canvi d’identitat ja aplicat. Pots tornar a obrir la recuperació per comprovar-ne el resultat.",
  "conflict_recovery.keep": "Continua treballant",
  "conflict_recovery.discard": "Surt i esborra la clau",
};

export const CONFLICT_RECOVERY_STRINGS = {
  en: {
    "conflict_recovery.title": "Recover from an invoice identity conflict",
    "conflict_recovery.inspect": "Check conflict",
    "conflict_recovery.stop": "Stop",
    "conflict_recovery.key_required": "Enter the venue's current master key.",
    "conflict_recovery.key_refused": "The master key was not accepted.",
    "conflict_recovery.failed": "Request unsuccessful, please try again.",
    "conflict_recovery.connection_refused":
      "Recovery needs a direct secure connection to this box.",
    "conflict_recovery.not_primary": "This box cannot write invoices in its current role.",
    "conflict_recovery.no_conflict": "This box has no active invoice identity conflict.",
    "conflict_recovery.explanation":
      "New invoices are stopped because this box's invoice identity conflicts with a filing response or an AEAT lookup. A copied box, an old box still issuing invoices or another invoicing product may be using the same identity.",
    "conflict_recovery.preserved":
      "Switching keeps your orders, payments and history. Existing filing results and cases stay unchanged. Switching does not repair missing history or stop another box.",
    "conflict_recovery.offline": "I have taken the old or copied box offline *",
    "conflict_recovery.parallel": "Nobody else is recovering this identity *",
    "conflict_recovery.confirm": "Both confirmations are required.",
    "conflict_recovery.compare": "Compare clocks",
    "conflict_recovery.switch": "Switch identity",
    "conflict_recovery.confirm_why":
      "The box could not check its time over the internet. Check that both times below are right, then press Confirm the time.",
    "conflict_recovery.confirm_time": "Confirm the time",
    "conflict_recovery.clock_disagrees": "The clocks do not agree.",
    "conflict_recovery.clock_missing": "The time check failed.",
    "conflict_recovery.complete": "Identity switched.",
    "conflict_recovery.uncertain":
      "The switch result is not confirmed. Stop cannot undo a switch already committed.",
    "conflict_recovery.restart":
      "This attempt cannot be continued. Invoices stay stopped until an identity switch is confirmed.",
    "conflict_recovery.again": "Start a new attempt",
    "conflict_recovery.limited": "Too many recovery requests are running or have arrived recently.",
    "conflict_recovery.wait":
      "Waiting for an available minute: {seconds} seconds. The box checks every five seconds. Compare clocks again when the wait ends; switching always needs your choice.",
    "conflict_recovery.leave_title": "Leave recovery?",
    "conflict_recovery.leave_message":
      "Leaving clears the master key and your confirmations. It cannot undo an identity switch already committed. Reopen recovery to check its result.",
    "conflict_recovery.keep": "Keep working",
    "conflict_recovery.discard": "Leave and clear key",
  },
  "eu-ES": {
    "conflict_recovery.title": "Konpondu fakturazio-identitatearen gatazka",
    "conflict_recovery.inspect": "Egiaztatu gatazka",
    "conflict_recovery.stop": "Gelditu",
    "conflict_recovery.key_required": "Lokalaren uneko gako nagusia falta da.",
    "conflict_recovery.key_refused": "Ez da gako nagusia onartu.",
    "conflict_recovery.failed": "Eragiketak huts egin du, saiatu berriro.",
    "conflict_recovery.connection_refused":
      "Berreskuratzeko, zuzeneko konexio segurua behar da Waitron zerbitzari honekin.",
    "conflict_recovery.not_primary":
      "Uneko rolarekin, Waitron zerbitzari honek ezin du fakturarik jaulki.",
    "conflict_recovery.no_conflict":
      "Waitron zerbitzari honek ez du fakturazio-identitatearen gatazka aktiborik.",
    "conflict_recovery.explanation":
      "Faktura berrien jaulkipena eten da, Waitron zerbitzari honen fakturazio-identitatea ez datorrelako bat bidalketa baten erantzunarekin edo AEATri egindako kontsulta baten emaitzarekin. Baliteke zerbitzariaren kopia batek, oraindik fakturak jaulkitzen dituen aurreko Waitron zerbitzariak edo beste fakturazio-programa batek identitate bera erabiltzea.",
    "conflict_recovery.preserved":
      "Identitatea aldatzean, eskaerak, ordainketak eta historia gordetzen dira. Aurreko bidalketen emaitzak eta kasuak ez dira aldatzen. Aldaketak ez du falta den historia berreskuratzen, eta ez du beste Waitron zerbitzaririk geldiarazten.",
    "conflict_recovery.offline": "Aurreko Waitron zerbitzaria edo kopia deskonektatu dut *",
    "conflict_recovery.parallel": "Beste inor ez da identitate hau berreskuratzen ari *",
    "conflict_recovery.confirm": "Bi baieztapenak behar dira.",
    "conflict_recovery.compare": "Alderatu erlojuak",
    "conflict_recovery.switch": "Aldatu identitatea",
    "conflict_recovery.confirm_why":
      "Waitron zerbitzariak ezin izan du ordua Internet bidez egiaztatu. Egiaztatu beheko bi orduak zuzenak direla eta sakatu «Berretsi ordua».",
    "conflict_recovery.confirm_time": "Berretsi ordua",
    "conflict_recovery.clock_disagrees": "Erlojuak ez datoz bat.",
    "conflict_recovery.clock_missing": "Ordua egiaztatzeak huts egin du.",
    "conflict_recovery.complete": "Identitatea aldatu da.",
    "conflict_recovery.uncertain":
      "Ez da aldaketaren emaitza baieztatu. «Gelditu» sakatzeak ezin du dagoeneko egindako aldaketa desegin.",
    "conflict_recovery.restart":
      "Ezin da saiakera honekin jarraitu. Fakturen jaulkipenak etenda jarraituko du identitate-aldaketa baieztatu arte.",
    "conflict_recovery.again": "Hasi beste saiakera bat",
    "conflict_recovery.limited":
      "Berreskuratze-eskaera gehiegi daude martxan edo iritsi dira azkenaldian.",
    "conflict_recovery.wait":
      "Minutu libre baten zain. Falta den denbora: {seconds} s. Waitron zerbitzariak bost segundotik behin egiaztatzen du. Itxaronaldia amaitzean, alderatu berriro erlojuak. Identitatea aldatzeko, zure baieztapena behar da beti.",
    "conflict_recovery.leave_title": "Berreskuratzetik irten nahi duzu?",
    "conflict_recovery.leave_message":
      "Irtetean, hemen sartutako gako nagusia eta zure baieztapenak kenduko dira. Dagoeneko egindako identitate-aldaketa ez da desegingo. Berreskuratzea berriro ireki dezakezu emaitza egiaztatzeko.",
    "conflict_recovery.keep": "Jarraitu lanean",
    "conflict_recovery.discard": "Irten eta kendu sartutako gakoa",
  },
  "ca-ES": catalan,
  "ca-ES-valencia": {
    ...catalan,
    "conflict_recovery.stop": "Para",
    "conflict_recovery.connection_refused":
      "La recuperació necessita una connexió segura directa amb este servidor.",
    "conflict_recovery.not_primary": "Amb la funció actual, este servidor no pot emetre factures.",
    "conflict_recovery.no_conflict":
      "Este servidor no té cap conflicte actiu d’identitat de facturació.",
    "conflict_recovery.explanation":
      "S’ha parat l’emissió de factures perquè la identitat de facturació d’este servidor entra en conflicte amb una resposta d’enviament o una consulta a l’AEAT. Pot ser que una còpia del servidor, un servidor antic que encara emet factures o un altre programa de facturació usen la mateixa identitat.",
    "conflict_recovery.preserved":
      "El canvi conserva les comandes, els pagaments i l’historial. Els resultats dels enviaments i els casos existents no canvien. El canvi no recupera l’historial que falta ni para cap altre servidor.",
    "conflict_recovery.parallel": "Ningú més està recuperant esta identitat *",
    "conflict_recovery.confirm": "Cal confirmar les dos condicions d’aïllament.",
    "conflict_recovery.confirm_why":
      "El servidor no ha pogut comprovar l’hora per internet. Comprova que les dos hores siguen correctes i prem «Confirma l’hora».",
    "conflict_recovery.uncertain":
      "No s’ha confirmat el resultat del canvi. «Para» no pot desfer un canvi ja aplicat.",
    "conflict_recovery.restart":
      "No es pot continuar este intent. L’emissió de factures continua parada fins que es confirme el canvi d’identitat.",
    "conflict_recovery.wait":
      "S’espera un minut disponible. Falten {seconds} segons. El servidor ho comprova cada cinc segons. Quan acabe l’espera, torna a comparar els rellotges. El canvi sempre necessita la teua confirmació.",
    "conflict_recovery.leave_title": "Vols eixir de la recuperació?",
    "conflict_recovery.leave_message":
      "Si ixes, s’esborraran la clau mestra i les confirmacions. No es desfarà cap canvi d’identitat ja aplicat. Pots tornar a obrir la recuperació per a comprovar-ne el resultat.",
    "conflict_recovery.discard": "Ix i esborra la clau",
  },
  "gl-ES": {
    "conflict_recovery.title": "Recupera a identidade de facturación en conflito",
    "conflict_recovery.inspect": "Comproba o conflito",
    "conflict_recovery.stop": "Detén",
    "conflict_recovery.key_required": "Introduce a chave mestra actual do local.",
    "conflict_recovery.key_refused": "Non se aceptou a chave mestra.",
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
    "conflict_recovery.compare": "Compara os reloxos",
    "conflict_recovery.switch": "Cambia a identidade",
    "conflict_recovery.confirm_why":
      "O servidor non puido comprobar a hora por internet. Comproba que as dúas horas sexan correctas e preme «Confirma a hora».",
    "conflict_recovery.confirm_time": "Confirma a hora",
    "conflict_recovery.clock_disagrees": "As horas dos reloxos non coinciden.",
    "conflict_recovery.clock_missing": "Fallou a comprobación da hora.",
    "conflict_recovery.complete": "Cambiouse a identidade.",
    "conflict_recovery.uncertain":
      "Non se confirmou o resultado do cambio. «Detén» non pode desfacer un cambio xa aplicado.",
    "conflict_recovery.restart":
      "Non se pode continuar con este intento. A emisión de facturas segue detida ata que se confirme o cambio de identidade.",
    "conflict_recovery.again": "Comeza outro intento",
    "conflict_recovery.limited": "Hai demasiadas solicitudes de recuperación en curso ou recentes.",
    "conflict_recovery.wait":
      "Á espera dun minuto dispoñible. Faltan {seconds} segundos. O servidor compróbao cada cinco segundos. Cando remate a espera, volve comparar os reloxos. O cambio sempre precisa a túa confirmación.",
    "conflict_recovery.leave_title": "Saír da recuperación?",
    "conflict_recovery.leave_message":
      "Ao saír bórranse a chave mestra e as túas confirmacións. Non se desfai un cambio de identidade xa aplicado. Podes volver abrir a recuperación para comprobar o resultado.",
    "conflict_recovery.keep": "Segue traballando",
    "conflict_recovery.discard": "Sae e borra a chave",
  },
  es: {
    "conflict_recovery.title": "Recuperar una identidad de facturación en conflicto",
    "conflict_recovery.inspect": "Consultar conflicto",
    "conflict_recovery.stop": "Detener",
    "conflict_recovery.key_required": "Introduce la clave maestra actual del local.",
    "conflict_recovery.key_refused": "No se ha aceptado la clave maestra.",
    "conflict_recovery.failed": "No se pudo completar la solicitud. Inténtalo de nuevo.",
    "conflict_recovery.connection_refused":
      "La recuperación necesita una conexión segura directa con este servidor.",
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
    "conflict_recovery.confirm": "Se necesitan ambas confirmaciones.",
    "conflict_recovery.compare": "Comparar relojes",
    "conflict_recovery.switch": "Cambiar identidad",
    "conflict_recovery.confirm_why":
      "El servidor no ha podido comprobar su hora por internet. Comprueba que las dos horas de abajo son correctas y pulsa Confirmar la hora.",
    "conflict_recovery.confirm_time": "Confirmar la hora",
    "conflict_recovery.clock_disagrees": "Los relojes no coinciden.",
    "conflict_recovery.clock_missing": "Falló la comprobación de la hora.",
    "conflict_recovery.complete": "Identidad cambiada.",
    "conflict_recovery.uncertain":
      "No se ha confirmado el resultado del cambio. Detener no puede deshacer un cambio ya confirmado en el servidor.",
    "conflict_recovery.restart":
      "No se puede continuar este intento. La facturación sigue detenida hasta que se confirme el cambio de identidad.",
    "conflict_recovery.again": "Iniciar otro intento",
    "conflict_recovery.limited": "Hay demasiadas solicitudes de recuperación en curso o recientes.",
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
