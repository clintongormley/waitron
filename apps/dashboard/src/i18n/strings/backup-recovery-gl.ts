import {
  PACK_DOWNLOADED,
  PACK_WARNING,
  PACK_KEY_LABEL,
  SETUP_PACK_LEAD,
} from "@waitron/recovery-pack/src/i18n/pack-words.js";
export const galicianBackupRecovery = {
  "action.decrease": "Reduce {label}",
  "action.increase": "Aumenta {label}",
  "problem_report.title": "Informa dun problema",
  "recovery_pack_dialog.heading": "Imprime o paquete de recuperación",
  "recovery_pack_dialog.make": "Imprime o paquete de recuperación",
  "recovery_pack_dialog.limited":
    "Hai demasiadas solicitudes de recuperación en curso ou recibidas hai pouco.",
  "recovery_pack_dialog.lost_new_key":
    "A nova chave mestra non chegou a este navegador. O servidor mantivo a chave actual.",
  "recovery_pack_dialog.not_kept":
    "O servidor non aceptou a nova chave mestra e conservou a actual.",
  "recovery_pack_dialog.disk_host_unavailable":
    "O servidor non puido preparar o disco para esta chave mestra porque o servizo de disco non estaba dispoñible. Aínda pode facer falta calquera das dúas chaves mestras.",
  "recovery_pack_dialog.disk_host_retry":
    "O servidor non puido preparar o disco para esta chave mestra. Aínda pode facer falta calquera das dúas chaves mestras.",
  "recovery_pack_dialog.not_known":
    "É posible que o servidor estea a usar esta nova chave mestra. O navegador non puido confirmalo.",
  "recovery_pack_dialog.lost":
    "Este navegador non recibiu o paquete de recuperación. Preme Téntao de novo para pedir outra copia.",
  "recovery_pack_dialog.try_again": "Téntao de novo",
  "recovery_pack_dialog.stop": "Detén",
  "backup_check.heading": "Comproba unha copia de seguridade",
  "backup_check.intro": "Non se restaura nada.",
  "backup_check.submit": "Comproba a copia de seguridade",
  "backup_check.working": "Comprobando a copia de seguridade…",
  "backup_check.success": "A copia de seguridade do {date} ábrese coa chave mestra.",
  "backup_check.no_archive": "Aínda non hai ningunha copia de seguridade.",
  "backup_check.older_key":
    "A copia de seguridade máis recente precisa a chave mestra con data do {keyName}.",
  "backup_check.secrets": "Non se puideron abrir os datos secretos da copia de seguridade.",
  "backup_check.wrong_key": "Esta chave mestra non abriu a copia de seguridade.",
  "backup_check.keys": "Chaves",
  "backup_check.last": "Última comprobación",
  "backup_key_dialog.text":
    "As novas copias de seguridade usarán a chave de copia de seguridade {number}, agás en Waitron Cloud. Os servidores que retiraches non poderán lelas. As copias antigas seguen abríndose coa túa chave mestra.",
  "backup_key_dialog.done":
    "As novas copias de seguridade xa usan a chave {number}, agás en Waitron Cloud.",
  "master_key_refusal.no_master_key": "Este local aínda non ten chave mestra.",
  "backup_key_dialog.saved_not_loaded":
    "Gardouse a configuración, pero o servidor non puido cargala.",
  "backup_key_dialog.unconfirmed":
    "Gardouse a chave {number}, pero o servidor non puido confirmar que as copias de seguridade a usen.",
  "master_key_dialog.heading": "Queres xerar unha chave mestra nova?",
  "todo.dismissed": "Lembrete descartado: {name}",
  "todo.title": "Pendente de facer",
  "todo.tills_title": "Caixas",
  "todo.pack":
    "Non se descargou, imprimiu nin copiou. Necesítalo para abrir as copias de seguridade.",
  "todo.pack_action": "Xera o paquete de recuperación",
  "todo.tills": "Aínda non se engadiu ningunha caixa.",
  "todo.tills_action": "Engade unha caixa",
  "todo.cards": "Aínda non se pode usar ningún lector de tarxetas.",
  "todo.cards_action": "Conecta un provedor",
  "todo.stripe": "Os lectores de tarxetas non funcionan ata que conectes Stripe.",
  "todo.stripe_action": "Conecta Stripe",
  "todo.email": "O servidor non pode enviar tíckets por correo.",
  "todo.email_action": "Configura o correo",
  "todo.email_unprinted":
    "O servidor non pode enviar tíckets por correo e ningunha caixa ten impresora de tíckets.",
  "todo.contact":
    "Os tíckets de {department} non se poden enviar por correo porque falta o seu correo de contacto.",
  "todo.contact_unprinted":
    "Os tíckets de {department} non se poden enviar por correo porque falta o seu correo de contacto, e ningunha caixa ten impresora de tíckets.",
  "todo.contact_action": "Engade un correo de contacto",
  "todo.backups": "Non hai copias de seguridade fóra deste servidor.",
  "todo.backups_action": "Configura as copias",
  "master_key_dialog.taken": "Alguén xa descargou, imprimiu ou copiou un paquete de recuperación.",
  "master_key_dialog.text":
    "Faino só se perdiches a chave mestra ou se puido vela alguén que non debería tela. As copias de seguridade anteriores aínda precisan a chave antiga. Conserva o paquete antigo e todos os anteriores mentres gardes copias que poidan precisar algunha desas chaves. A nova chave móstrase unha soa vez, nun novo paquete de recuperación.",
  "master_key_dialog.make": "Xera unha chave mestra nova",
  "master_key_dialog.stop": "Detén",
  "master_key_shown.heading": "Paquete de recuperación",
  "master_key_shown.lead": SETUP_PACK_LEAD["gl-ES"],
  "master_key_shown.earlier":
    "Se tes un paquete de recuperación anterior, gárdao: abre as túas copias de seguridade anteriores.",
  "master_key_shown.warning": PACK_WARNING["gl-ES"],
  "master_key_shown.downloaded": PACK_DOWNLOADED["gl-ES"],
  "master_key_shown.backup_key_unchanged":
    "O servidor aceptou a nova chave mestra, pero as copias de seguridade aínda usan a chave de copia antiga.",
  "master_key_shown.key_name": PACK_KEY_LABEL["gl-ES"],
  "master_key_shown.download": "Descarga",
  "master_key_shown.print": "Imprime",
  "master_key_shown.copy": "Copia",
  "master_key_shown.copied": "Copiada.",
  "master_key_shown.copy_failed":
    "Non se copiou esta chave mestra. Selecciona a chave mestra nesta páxina e cópiaa ti.",
  "master_key_shown.print_failed":
    "O navegador bloqueou a impresión deste paquete de recuperación. Preme «Descarga» e despois imprime o ficheiro.",
  "master_key_shown.continue": "Continúa",
  "backup_evidence.heading": "O que rexistrou o servidor",
  "backup_evidence.happened": "Que pasou",
  "backup_evidence.no_failures":
    "Non se rexistraron fallos ao usar a configuración gardada das copias de seguridade desde o último arranque do servidor.",
  "backup_evidence.again_rewritten": "Volveu pasar tras gardar de novo a configuración ({time}).",
  "backup_evidence.again_changed": "Volveu pasar tras cambiar a configuración gardada.",
  "backup_evidence.written_then": "A configuración que leu fora gardada ({time}).",
  "backup_evidence.cause.key_version_unknown":
    "A configuración gardada cifrouse coa chave número {n}. Este servidor ten a chave número {m}, polo que non pode abrila.",
  "backup_evidence.cause.key_version_unknown_two":
    "A configuración gardada cifrouse coa chave número {n}. Este servidor ten as chaves número {m} e {p}, polo que non pode abrila.",
  "backup_evidence.cause.decrypt_failed":
    "A configuración gardada indica a chave número {n} deste servidor, pero a chave dese número non a abre. Pode que se substituíse a chave, que se cambiase o rexistro gardado ou que veña doutro servidor. Waitron non pode saber cal foi a causa.",
  "backup_evidence.cause.decrypt_failed_plain":
    "A configuración lida indicaba un número de chave que ten o servidor, pero a chave dese número non a abriu. Pode que se substituíse a chave, que se cambiase o rexistro ou que veña doutro servidor. Waitron non pode saber cal foi a causa.",
  "backup_evidence.cause.malformed":
    "Abriuse o rexistro gardado, pero non contén unha configuración de copias de seguridade.",
  "backup_evidence.cause.settings_invalid":
    "Abriuse a configuración gardada, pero hai un problema nesta parte: {part}.",
  "backup_evidence.cause.recovery_key_missing":
    "A configuración gardada leuse correctamente, pero o servidor carece da chave necesaria para cifrar as copias de seguridade.",
  "backup_evidence.cause.recovery_key_too_short":
    "A configuración gardada leuse correctamente, pero a chave de cifrado das copias de seguridade deste servidor ten menos de {min} caracteres.",
  "backup_evidence.cause.unknown":
    "O servidor non puido usar a configuración das copias de seguridade ({code}). Waitron non dispón de máis detalles sobre o fallo.",
  "backup_evidence.part.not_json": "formato",
  "backup_evidence.part.fields": "campos",
  "backup_evidence.part.revision": "versión",
  "backup_evidence.part.enabled": "estado de activación",
  "backup_evidence.part.destinations": "lista de destinos",
  "backup_evidence.part.destination": "destino",
  "backup_evidence.part.bucket": "nome do depósito",
  "backup_evidence.part.duplicate_id": "destinos (dous teñen o mesmo identificador)",
  "backup_evidence.part.duplicate_dir": "cartafoles (dous indican o mesmo cartafol)",
  "backup_evidence.part.buckets": "nomes dos depósitos",
  "backup_evidence.part.retention": "conservación das copias",
  "backup_evidence.part.destinationTimeoutMs": "tempo límite para un destino",
  "backup_evidence.part.schedule": "horario",
  "backup_evidence.part.contents": "contido",
  "backup_evidence.now_heading": "O rexistro gardado agora",
  "backup_evidence.rewritten":
    "A configuración gardouse de novo tras o último fallo. Os datos de abaixo corresponden ao rexistro novo.",
  "backup_evidence.removed": "O rexistro que fallou eliminouse e xa non é o que está gardado.",
  "backup_evidence.absent":
    "Neste servidor non hai unha configuración de copias de seguridade gardada.",
  "backup_evidence.written": "Última escritura: {time}, cifrada coa chave número {n}.",
  "backup_evidence.box_keys": "Este servidor ten a chave número {m}.",
  "backup_evidence.box_keys_two": "Este servidor ten as chaves número {m} e {p}.",
  "backup_evidence.cannot_tell":
    "Waitron non pode identificar o cartafol ou almacenamento que indicaba esta configuración.",
  "backup_evidence.folder": "Cartafol",
  "backup_evidence.look.folder": "Existe e é un cartafol.",
  "backup_evidence.look.missing": "Non existe.",
  "backup_evidence.look.not_a_folder": "Existe, pero non é un cartafol.",
  "backup_evidence.look.unknown": "Non se puido comprobar.",
  "backup_evidence.address": "Enderezo",
  "backup_evidence.region": "Rexión",
  "backup_evidence.bucket": "Nome do depósito",
  "backup_evidence.access_key_id": "Identificador da chave de acceso",
  "backup_evidence.archive_folder": "Cartafol do arquivo",
  "backup_evidence.key_heading": "Chave de cifrado das copias de seguridade",
  "backup_evidence.key.missing": "Este servidor non ten chave de cifrado das copias de seguridade.",
  "backup_evidence.key.too_short":
    "A chave de cifrado das copias de seguridade deste servidor é demasiado curta.",
  "backup_evidence.key.usable":
    "Este servidor ten unha chave de cifrado válida para as copias de seguridade, coa pegada {fingerprint}.",
  "backup_evidence.key.usable_plain":
    "Este servidor ten unha chave de cifrado válida para as copias de seguridade.",
  "backup_evidence.reads_now":
    "Agora a configuración gardada lese correctamente. As copias de seguridade seguen desactivadas ata que se garde de novo a configuración, se substitúa a chave de cifrado ou se reinicie o servidor. Non se cambiou nada.",
  "backup_evidence.turn_on":
    "Se volves escoller os destinos no formulario de abaixo e premes «{apply}», substitúese o rexistro gardado.",
  "backup_evidence.turn_on_new":
    "Se escolles os destinos no formulario de abaixo e premes «{apply}», gárdase unha nova configuración.",
  "backup_evidence.choices":
    "«{read_again}» volve ler estes datos sen cambiar nada nin activar as copias de seguridade. «{stop}» pecha este panel sen enviar nada.",
  "backup_evidence.failed": "Non se puido cargar o que rexistrou o servidor.",
  "backup_evidence.not_permitted":
    "Esta conta xa non pode xestionar o servidor. Os datos non se poden mostrar. Ao iniciar sesión como administrador, péchase primeiro a sesión actual.",
  "backup_evidence.read_again": "Volve ler",
  "backup_evidence.stop": "Detén",
};
