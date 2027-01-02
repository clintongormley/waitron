import type { handoverEn } from "./handover.js";

export const handoverGl: Record<keyof typeof handoverEn, string> = {
  "handover.heading": "Traspasa o local",
  "handover.copy":
    "Obtendo a copia máis recente do servidor principal. Mantén os dous servidores conectados. As vendas seguirán detidas ata que o novo servidor estea listo.",
  "handover.read_failed": "Esta páxina non puido comprobar como vai o traspaso. Téntao de novo.",
  "handover.wait":
    "O traspaso está en espera porque non rematou o último paso. Esta páxina volverá comprobalo automaticamente.",
  "handover.check_failed":
    "A copia do servidor principal non superou as comprobacións, polo que este servidor non pasou a levar o local. Este servidor volverá tentalo automaticamente.",
  "handover.check_help": "Se segue fallando, consulta como cambiar ao servidor de reserva",
  "handover.space":
    "Este servidor non ten espazo libre abondo para o traspaso, polo que o traspaso está en espera. Esta páxina volverá comprobalo automaticamente.",
  "handover.source":
    "Este servidor non recibiu unha resposta válida do servidor principal. Asegúrate de que os dous servidores estean conectados e poidan comunicarse. O traspaso continuará automaticamente.",
  "handover.done": "Este servidor pasou a levar o local.",
  "handover.restarting": "O local iniciouse aquí; este servidor estase a reiniciar.",
  "handover.continue": "Continúa neste servidor",
  "handover.closed":
    "O traspaso rematou antes de que este servidor pasase a levar o local, polo que o local non está en funcionamento neste servidor.",
  "handover.sign_in":
    "Identifícate como administrador para confirmar os datos e iniciar o local aquí. Usa un código novo do autenticador.",
  "handover.preparation_mismatch":
    "O traspaso cambiou despois de o confirmares, polo que o local non se iniciou neste servidor. Volve iniciar sesión para confirmar os datos actuais.",
  "handover.email": "Correo electrónico do administrador",
  "handover.password": "Contrasinal",
  "handover.code": "Código do autenticador, se está configurado",
  "handover.compare": "Continúa á comprobación do reloxo",
  "handover.starting": "Iniciando o local neste servidor…",
  "handover.try_again": "Téntao de novo",
  "handover.email_invalid": "Introduce un correo electrónico válido.",
  "handover.zone": "As horas de abaixo están no fuso horario do local.",
  "handover.emergency.sign_in_heading": "Identifícate para cambiar",
  "handover.emergency.sign_in": "Un administrador ten que identificarse.",
  "handover.emergency.change_email": "Cambia",
  "handover.emergency.change_email_label": "Cambia o correo electrónico",
  "handover.emergency.sign_in_with": "Identificarse con",
  "handover.emergency.use_password": "Usa o teu contrasinal",
  "handover.emergency.use_passkey": "Usa a túa clave de acceso",
  "handover.emergency.sign_in_password": "Inicia sesión co contrasinal",
  "handover.emergency.passkey_failed":
    "Non puideches iniciar sesión con esta clave de acceso. Volve tentalo coa clave ou usa o teu contrasinal.",
  "handover.emergency.passkey_wrong_address":
    "A túa clave de acceso só funciona se abres este servidor en {address}. Abre esta páxina nese enderezo ou usa o teu contrasinal.",
  "handover.emergency.passkey_again":
    "Hai que volver comprobar a túa clave de acceso para que este servidor poida continuar. Volve usar a clave de acceso ou usa o teu contrasinal.",
  "handover.emergency.passkey_lapsed":
    "A sesión que iniciaches coa clave de acceso neste servidor de reserva caducou. Volve iniciar sesión.",
  "handover.emergency.held_passkey_refused":
    "A copia deste servidor de reserva non aceptou a túa clave de acceso. Inicia sesión co teu contrasinal.",
  "handover.emergency.copy": "Copia gardada neste servidor de reserva",
  "handover.emergency.selected_backup": "Copia de seguridade seleccionada",
  "handover.emergency.followed": "Última copia do servidor principal",
  "handover.emergency.still_catching_up":
    "Pode levar un tempo. Segue agardando ou preme «Usa a copia que garda este servidor de reserva».",
  "handover.emergency.followed_restarting":
    "Actualizando a copia. Mantén esta páxina aberta mentres se reinicia o servidor.",
  "handover.emergency.followed_not_admitted":
    "Este servidor non figura como reserva na última copia do servidor principal, polo que non pode usala. Usa a copia que xa garda este servidor de reserva ou un ficheiro de copia de seguridade.",
  "handover.emergency.followed_ahead":
    "A última copia do servidor principal precisa dunha versión de Waitron máis recente ca a deste servidor de reserva. Usa a copia que xa garda este servidor de reserva ou un ficheiro de copia de seguridade.",
  "handover.emergency.followed_failed":
    "A última copia do servidor principal non superou as comprobacións neste servidor de reserva, polo que non se pode usar. Usa a copia que xa garda este servidor de reserva ou un ficheiro de copia de seguridade.",
  "handover.emergency.use_held": "Usa a copia que garda este servidor de reserva",
  "handover.emergency.held_waiting":
    "Este servidor de reserva se está reiniciando. Mantén esta páxina aberta.",
  "handover.emergency.held_joined":
    "É a copia de cando se incorporou este servidor de reserva, o {joined}. Non ten nada posterior.",
  "handover.emergency.held_undated":
    "É a copia de cando se incorporou este servidor de reserva. Non ten nada posterior.",
  "handover.emergency.spare_joined": "Este servidor de reserva incorporouse o {joined}.",
  "handover.emergency.backup_intro":
    "Conecta a este servidor de reserva a memoria USB ou o disco coa copia e escolle o ficheiro. Substitúe a copia deste servidor de reserva, que se reinicia antes de continuar.",
  "handover.emergency.use_backup": "Usa esta copia",
  "handover.emergency.choose_another_file": "Escolle outro ficheiro",
  "handover.emergency.backup_needs_master_key": "Esta copia necesita a chave mestra do {name}.",
  "handover.emergency.backup_restarting":
    "Aplicando a copia seleccionada. Mantén esta páxina aberta mentres se reinicia o servidor.",
  "handover.emergency.backup_too_old":
    "Este servidor non figura nesta copia como reserva do servidor principal actual, polo que non pode usala. Escolle unha copia de seguridade máis recente.",
  "handover.emergency.backup_invalid":
    "Non se puido abrir esta copia de seguridade. Escolle outra copia.",
  "handover.emergency.copy_changed":
    "Esta copia cambiou mentres lías os seus datos, polo que non se cambiou de servidor. Revisa os novos datos e continúa.",
  "handover.emergency.latest_activity": "Última venda ou pedido nesta copia",
  "handover.emergency.no_date": "Esta copia non ten ningunha venda nin pedido con data.",
  "handover.emergency.servers": "Abre a páxina Sistema → Servidores no servidor principal anterior",
  "handover.emergency.sourceSwitchedOff": "O servidor principal anterior está apagado.",
  "handover.emergency.noParallelRecovery":
    "Ninguén máis está intentando pasar o local a un novo servidor principal neste momento.",
  "handover.emergency.missingTailAccepted": "Acepto que podería faltar a actividade máis recente.",
  "handover.emergency.reason": "Por que fas o cambio?",
  "handover.emergency.reason_long": "Non uses máis de 500 caracteres.",
  "handover.emergency.continue": "Continúa",
  "handover.emergency.declare": "Cambia a este servidor",
  "handover.emergency.leave": "Volve",
  "handover.emergency.leave_till": "Volve a Punto de venda",
  "handover.emergency.progress": "Abre o progreso do traspaso",
  "handover.emergency.controlled_link": "Abre o traspaso pendente",
  "handover.emergency.code_expired":
    "Pode que o código do autenticador caducase. Introduce un código novo e volve iniciar sesión.",
  "handover.emergency.sign_in_failed":
    "Non puideches iniciar sesión neste servidor. Comproba o correo electrónico, o contrasinal e o código do autenticador e téntao de novo.",
  "handover.emergency.connection":
    "Esta páxina non usa unha conexión segura, polo que non podes cambiar a este servidor desde aquí. Abre a páxina deste servidor nun enderezo que comece por https:// e téntao de novo.",
  "handover.emergency.permission":
    "Esta conta non ten permiso para iniciar o local neste servidor. Inicia sesión con outra conta.",
  "handover.emergency.throttled":
    "Demasiados intentos de inicio de sesión. Agarda un minuto e téntao de novo.",
  "handover.emergency.source_answered":
    "O servidor principal anterior segue respondendo, polo que este servidor aínda non pode pasar a levar o local. Apaga o servidor principal anterior e téntao de novo.",
  "handover.emergency.controlled":
    "Hai un traspaso planificado sen rematar, polo que este servidor aínda non pode pasar a levar o local. Abre ese traspaso e remátao primeiro.",
  "handover.emergency.copy_failed":
    "Este servidor non puido confirmar que a súa copia coincida co cambio rexistrado, polo que non pasou a levar o local. Cada servidor pode ter datos que non ten o outro.",
  "handover.emergency.copy_unchecked":
    "Esta copia non superou as comprobacións, polo que este servidor non pode usala. Téntao de novo ou usa un ficheiro de copia de seguridade.",
  "handover.emergency.copy_unchecked_only":
    "Esta copia non superou as comprobacións, polo que este servidor non pode usala.",
  "handover.emergency.changed":
    "O local ou o cambio de servidor xa non coincide co que leu esta páxina, polo que non se realizou este paso. Recarga a páxina para ver o estado actual.",
  "handover.emergency.trust":
    "Este servidor non puido confirmar que o servidor principal anterior estea apagado, polo que aínda non pode pasar a levar o local. Apaga o servidor principal anterior, comproba que este servidor estea conectado á rede do local e téntao de novo.",
  "handover.emergency.disk_full": "O disco deste servidor está cheo.",
  "handover.emergency.failed": "Non se puido completar a solicitude. Téntao de novo.",
  "handover.emergency.checking_heading": "Comprobando o servidor principal",
  "handover.emergency.spare_intro":
    "Este é o servidor de reserva do local. Garda unha copia do local e pode tomar o relevo se o servidor principal fallou.",
  "handover.emergency.main_checking": "Comprobando se o servidor principal responde…",
  "handover.emergency.main_answering": "O servidor principal responde",
  "handover.emergency.main_answering_body":
    "Respondeu a este dispositivo, polo que non é necesario cambiar. Volve e segue traballando.",
  "handover.emergency.still_move": "Aun así necesito pasar o local a este servidor",
  "handover.emergency.still_move_body":
    "Abre a páxina Servidores do servidor principal para facer o traspaso. Se está averiado, apágao e volve comprobar.",
  "handover.emergency.main_servers": "Abre a páxina Servidores do servidor principal",
  "handover.emergency.main_check_again": "Comproba de novo",
  "handover.emergency.silent_heading": "O servidor principal non responde",
  "handover.emergency.silent_for": "Non responde dende hai {duration}.",
  "handover.emergency.silent_copy":
    "Este servidor de reserva garda unha copia do local e pode tomar o relevo do servidor antigo.",
  "handover.emergency.before_heading": "Antes de cambiar",
  "handover.emergency.before_body":
    "Comproba que o servidor principal está enchufado e que o cable de rede está conectado. Se volve funcionar, segue usándoo como servidor principal.",
  "handover.emergency.what_heading": "Que fai o cambio",
  "handover.emergency.what_body":
    "Este servidor de reserva pasará a ser o novo servidor principal. O servidor principal antigo debe estar apagado antes de facer o cambio. Non se pode desfacer.",
  "handover.emergency.start": "Comeza o cambio",
  "handover.emergency.preparing_heading": "Preparando o local",
  "handover.emergency.step_follow":
    "Aplicando os cambios que este servidor xa recibiu do servidor principal",
  "handover.emergency.step_check": "Comprobando a copia",
  "handover.emergency.proceed": "Continúa",
  "handover.emergency.use_backup_file": "Usa un ficheiro de copia de seguridade en seu lugar",
  "handover.emergency.keep_open":
    "Mantén esta páxina aberta. Este servidor pode reiniciarse. A páxina continúa automaticamente.",
  "handover.emergency.ready_heading": "Listo para cambiar",
  "handover.emergency.switching_heading": "Este servidor está pasando de reserva a principal",
  "handover.emergency.switching_body":
    "O cambio quedou rexistrado, pero non rematou. Identifícate para finalizalo.",
  "handover.emergency.switching_to": "Cambiando a este servidor",
  "handover.emergency.step_switch": "Cambio rexistrado: este servidor pasa a levar o local",
  "handover.emergency.step_clock": "Comprobando a hora do servidor",
  "handover.emergency.step_clock_internet": "Reloxo do servidor sincronizado coa hora de internet",
  "handover.emergency.step_clock_confirmed": "Hora do servidor confirmada",
  "handover.emergency.keep_open_restart":
    "Mantén esta páxina aberta mentres se reinicia o servidor.",
  "handover.emergency.done_heading": "Este servidor leva agora o local",
  "handover.emergency.done_warning": "Non restablezas o servidor principal antigo!",
  "handover.emergency.done_old_box":
    "Pode ter datos que este servidor aínda necesita. Cando se volva acender, enviará os seus rexistros de facturación e as súas horas traballadas a este servidor e despois retirarase.",
  "handover.emergency.done_afterwards": "Despois, podes escoller {action} na {page} do panel.",
  "handover.emergency.done_action": "Borra e retira",
  "handover.emergency.done_servers": "páxina Servidores",
  "handover.emergency.open_till": "Abre o Punto de venda",
};
