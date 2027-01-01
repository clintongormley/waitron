import type { ReadmeWords } from "./personal-data-readme.js";

export const galicianReadme: ReadmeWords = {
  title: "Os teus datos en {venue}",
  employmentWithPay: "Se hai un salario rexistrado, tamén figura desde cada data en que cambiou.",
  employmentWithoutPay: "Esta copia non inclúe o teu salario.",
  prepared: "Preparado para {name} o {date}.",
  filesHeading: "Que contén cada ficheiro",
  files: {
    "profile.json": {
      holds: "o teu nome, datos de contacto, idioma, rol e estado da conta.",
      use: "O local usa estes datos para organizar o traballo, contactar contigo e decidir que podes facer.",
      sentTo: [
        "Un responsable ou administrador pode descargar unha exportación da configuración co teu nome, datos de contacto, idioma, rol e estado da conta, mesmo despois de que deixes de traballar no local. Protéxea cunha frase de acceso que escolle.",
      ],
      kept: [
        "O teu perfil queda no servidor cando se desactiva a túa conta. O servidor non o elimina.",
      ],
    },
    "sign-in.json": {
      holds:
        "como inicias sesión, se tes PIN, contrasinal, aplicación de autenticación ou inicio de sesión con Google (nunca os propios segredos), as túas claves de acceso, cantos códigos de recuperación tes, os teus inicios de sesión, os correos da conta que se xeraron para ti e as configuracións que empezaches e non remataches.",
      use: "O servidor usa estes datos para protexer a túa conta.",
      sentTo: [
        "Os correos da conta (invitacións, restablecementos do contrasinal e códigos para cambiar o correo) envíanse a través do servizo de correo que configurou o local, se o ten.",
        "Se vinculas o inicio de sesión con Google, o servidor pídelle a Google que confirme a túa identidade cada vez que o vinculas ou o usas e garda o identificador de Google da túa conta. Este ficheiro só indica se o vinculaches.",
      ],
      kept: [
        "Cando se desactiva a túa conta, o servidor elimina o PIN, o contrasinal, as claves de acceso, a aplicación de autenticación, os códigos de recuperación e o inicio de sesión con Google.",
        "As sesións do punto de venda quedan no servidor cando rematan. Cando pechas sesión no panel, o servidor elimina a sesión actual. As sesións do panel que deixas abertas quedan no servidor mesmo despois de caducar. O historial de actividade recolle os inicios e peches de sesión do panel e o servidor consérvao durante 30 días.",
        "Cando se xera outro correo da conta do mesmo tipo para ti, elimínase o rexistro do correo usado ou caducado. Se caduca unha vinculación con Google sen rematar, elimínase a seguinte vez que alguén inicia sesión ou empeza unha vinculación con Google.",
      ],
    },
    "employment.json": {
      holds:
        "as datas de inicio e fin dos teus contratos, e as súas condicións desde cada data de efecto: xornada completa ou parcial, minutos semanais, o perfil de regras, as regras distintas para ti e, se se sabe, quen rexistrou as condicións; os teus datos de antes de Waitron, cada vez que se gardaron: o día desde o que contan as túas horas, as horas que levabas traballadas, as vacacións que xa colleras e o tempo libre que se che debía, coa data límite para collelo; as horas e as vacacións engadidas á man á nómina, tamén as que se quitaron despois; e as correccións do tempo libre que se che debe, das horas que tes que recuperar ou das vacacións que che quedan, co seu motivo. Destes datos, engadidos e correccións consta tamén quen os rexistrou, se se sabe, e quen quitou o engadido á nómina.",
      use: "O local usa os teus minutos contratados para calcular as horas adicionais.",
      sentTo: [
        "Un responsable ou administrador pode descargar unha exportación da configuración cos teus contratos de traballo e cos teus datos de antes de Waitron, mesmo despois de que deixes de traballar no local. Só contén o teu salario se o seu acceso o permite.",
      ],
      kept: [
        "Só se pode eliminar un contrato de traballo se a súa data de inicio aínda non chegou.",
      ],
    },
    "rota.json": {
      holds:
        "as túas quendas (horarios, cando se publicou cada unha por primeira vez con ese horario e estado do seu cadro de quendas), os días e as horas en que non podes traballar ou que prefires (día da semana: 0 é domingo e 6 é sábado), con quen os rexistrou, e os cambios de quenda que pediches ou che ofreceron, co nome da outra persoa e quen decidiu sobre o cambio. Se se rexeitou un cambio, tamén figura o motivo se se indicou.",
      use: "O local usa estes datos para planificar o cadro de quendas.",
      sentTo: [
        "Un responsable ou administrador pode descargar unha exportación da configuración cos días e as horas en que non podes traballar ou que prefires, mesmo despois de que deixes de traballar no local.",
      ],
      kept: [
        "Só se pode eliminar unha quenda se o seu cadro é un borrador ou se non forma parte de ningún cadro. Ao eliminala, elimínanse os cambios que a ofrecen. O servidor non elimina os demais cambios. Mentres a túa conta estea activa, un responsable ou administrador pode quitar os días e as horas en que non podes traballar ou que prefires, ata que pasen.",
      ],
    },
    "absences.json": {
      holds:
        "as túas ausencias, o tipo (vacacións, baixa por enfermidade, outro permiso ou ausencia sen soldo), as datas, se se aprobaron, quen o decidiu e as notas que haxa. Se se rexeitou a solicitude, tamén figura o motivo se se indicou. De cada cambio ves as datas anteriores, o novo último día ou a cancelación, quen fixo o cambio e cando.",
      use: "O local ten en conta as túas ausencias ao planificar o cadro de quendas.",
      kept: ["O servidor non elimina as ausencias."],
    },
    "attendance.json": {
      holds:
        "as preguntas que che fixo o servidor sobre fichaxes de entrada ou saída que faltan ou sobre unha saída automática, o correo de recordatorio sobre fichaxes que faltan se o servidor o preparou, as respostas que deches ti ou un supervisor, responsable ou administrador e quen as autorizou, e a actividade que o servidor rexistra para detectar estes casos (inicios de sesión, pedidos, pagamentos e descansos).",
      use: "O servidor usa estes datos para manter completo o teu rexistro da xornada.",
      sentTo: [
        "Os recordatorios envíanse a través do servizo de correo que configurou o local, se o ten.",
      ],
      kept: [
        "O servidor non elimina estas preguntas, correos, respostas nin rexistros de actividade.",
      ],
    },
    "clock-entries.json": {
      holds:
        "as túas fichaxes de entrada e saída, descansos, correccións e confirmacións, coas horas, diferenzas horarias, orixes das fichaxes e identificadores das persoas que interviñeron.",
      use: "O local conserva estes datos como rexistro das horas que traballaches.",
    },
    "staff-roles.json": {
      holds:
        "os roles do persoal que podes desempeñar e a zona e o rol de cada quenda túa que os teña asignados.",
      use: "O local usa estes datos para planificar quen cobre cada zona.",
      sentTo: [
        "Un responsable ou administrador pode descargar unha exportación da configuración cos roles do persoal que podes desempeñar, mesmo despois de que deixes de traballar no local.",
      ],
      kept: [
        "Deixas de ter un rol do persoal cando un responsable ou administrador cambia quen o ten ou elimina o rol. Ao eliminar unha quenda elimínanse a zona e o rol asignados.",
      ],
    },
    "time-record.pdf": {
      holds:
        "o teu rexistro da xornada neste local, co inicio e a fin do traballo, os descansos, todas as correccións e decisións e os períodos pechados, tal e como aparecen na exportación da xornada.",
      use: "O local conserva estes datos como rexistro das horas que traballaches.",
      sentTo: [
        "Un responsable ou administrador pode descargar o rexistro da xornada, incluído o teu. O rexistro indica quen ten dereito a velo.",
      ],
      kept: [
        "O servidor non elimina o teu rexistro da xornada e rexeita modificar ou eliminar as súas fichaxes. Cada corrección engádese como unha fichaxe nova.",
        "A data «Conservar ata» marca a fin do prazo legal de conservación, que se conta desde a fin do período que abrangue esta copia e non desde a data de cada fichaxe.",
      ],
    },
    "time-record.xlsx": {
      holds: "o mesmo rexistro da xornada que en time-record.pdf, en formato de folla de cálculo.",
      use: "O local conserva estes datos como rexistro das horas que traballaches.",
    },
    "actions.json": {
      holds:
        "as vendas completas xa rexistradas que autorizaches anular, as devolucións que pediches, autorizaches ou cuxo resultado rexistraches e as aperturas do caixón que fixeches ou autorizaches. Indica cantas houbo de cada tipo e, para cada unha, cando se fixo e o número de factura e o importe se os hai. Para cada devolución indica a propina devolta, se foi en efectivo, con tarxeta ou fóra de Waitron e se se completou, fallou ou segue pendente. Para cada apertura indica por que se abriu o caixón e se outra persoa llo autorizou a quen o abriu. Para cada devolución e apertura indica como interviñeches. Tamén inclúe o efectivo que contaches, engadiches ou retiraches, cun signo menos nas retiradas. O peche do caixón amosa o ingreso no banco como importe positivo ou cero. Para cada pagamento dunha conta que pediches ou confirmaches indica o importe, a propina, o método, o estado, cando se pediu, o número de factura se se facturou a conta e, se confirmaches o resultado, cando se rexistrou o pagamento como recibido ou fallado. Para cada reimpresión dun tícket que pediches indica o número de factura e a hora da solicitude.",
      use: "O local conserva estes datos para xustificar o diñeiro que cobra e devolve.",
      kept: [
        "O servidor non elimina as vendas anuladas, as devolucións nin as aperturas do caixón.",
      ],
    },
    "service-actions.json": {
      holds:
        "os eventos dos teus pedidos (incluídos os borradores dos que te fixeches cargo), os envíos de grupos e as ordes de preparación, as aperturas e peches de grupos de comensais, cando respondiches á pregunta sobre alerxias dun grupo, os traslados de pratos (cos identificadores das estacións), os cambios nos pedidos, a última cancelación rexistrada de cada prato e as confirmacións de pratos atrasados. Para cada pedido de Mostrador só ves a última vez que o deixaches en espera se fuches a última persoa en facelo. Unha acción de grupo pode aparecer dúas veces. Un traslado ou unha división pode levar unha cancelación ou confirmación a outra liña e un prato e os seus extras poden compartir unha confirmación. Nos pratos atrasados aparece a hora de envío se quedou rexistrada. Para as contas reabertas, as marchas sen pagar, os peches para pagar máis tarde e as respostas sobre contas copiadas ves o número de pedido, o teu papel e a hora. Hai unha entrada por cada papel.",
      use: "O local usa estes datos para saber como se xestionaron os pedidos e quen fixo cada acción.",
    },
    "staff-actions.json": {
      holds:
        "as contas, borradores e liñas nos que figuras agora como a persoa que os edita, a titular ou á que se atribúe a venda, as alertas que confirmaches, a túa actividade rexistrada por tipo e hora, os tíckets que entregaches e os axustes que gardaches por última vez se ninguén os gardou despois. Para os correos rexistrados sobre ti ou que pediches figuran o tipo, o estado, a hora en que se puxeron na cola e o teu papel. Inclúe os reintentos manuais dos recordatorios de asistencia. Os orixinais están en attendance.json. Tamén ves cando creaches unha chave mestra.",
      use: "O local usa estes datos para dar conta das accións do persoal.",
      kept: ["O servidor elimina do historial a actividade de hai máis de 30 días."],
    },
    "tips.json": {
      holds:
        "os períodos nos que participaches na repartición de propinas de cada departamento e a túa parte diaria en céntimos.",
      use: "O local usa estas datas para calcular a túa parte das propinas.",
    },
    "workforce-decisions.json": {
      holds:
        "as decisións que tomaches sobre ausencias, cambios de quenda e asistencia doutras persoas do persoal, coas referencias dos rexistros, os resultados e as horas das decisións. Tamén figuran os períodos do cadro de quendas que publicaches e cando o fixeches. Das condicións de contrato, das cifras de antes de Waitron e dos días e as horas en que non poden traballar ou que prefiren que rexistraches para outras persoas, e das cifras de perfís de regras que rexistraches, dá as referencias dos rexistros e as datas e horas. Tamén figuran as referencias e datas das horas ou dos días de vacacións que engadiches á nómina doutras persoas ou retiraches dela e das horas que lles deixaches para librar. Se corrixiches o saldo de horas ou de vacacións doutra persoa, só ves a referencia e a data da corrección.",
      use: "O local usa estes datos para dar conta das decisións sobre o persoal.",
    },
    "handover-activations.json": {
      holds: "cando cambiaches a outro servidor e se o cambio foi controlado ou de emerxencia.",
      use: "O local usa estes datos para seguir os cambios de servidor principal.",
    },
    "department-transfers.json": {
      holds:
        "os traslados entre departamentos que solicitaches ou resolviches, incluídas as retiradas. Cada entrada inclúe o número de pedido, os identificadores dos departamentos e o estado. createdAt indica cando enviaches a solicitude e resolvedAt cando a resolviches. Se fixeches ambas as cousas, ves as dúas horas.",
      use: "O local usa estes datos para seguir os pedidos entre departamentos.",
    },
    "payment-actions.json": {
      holds:
        "os pagamentos con tarxeta que pediches ou resolviches e as devolucións que autorizaches ou confirmaches. Ves o número de pedido, o importe e a hora, ademais do resultado de cada resolución e devolución. O mesmo pagamento ou devolución tamén pode aparecer en actions.json.",
      use: "O local conserva estes datos para xustificar os pagamentos con tarxeta e as devolucións.",
    },
    "adjustment-credits.json": {
      holds:
        "os pratos con axustes que se che atribuíron, co número de pedido, a hora, o valor segundo a tarifa e o importe descontado. Un prato tamén pode aparecer en staff-actions.json.",
      use: "O local conserva estes datos para saber a quen se lle atribuíu a venda dos pratos.",
    },
    "payment-holds.json": {
      holds:
        "o número de pedido de cada pagamento retido sobre o que decidiches, que decidiches e cando.",
      use: "O local conserva estes datos para xustificar como resolveu unha discrepancia nun pagamento.",
    },
    "menu-publications.json": {
      holds:
        "as edicións que publicaches ou programaches e as cancelacións rexistradas ao teu nome, co identificador da carta, o nome actual da carta, o número de edición, a acción (created abrangue a publicación, a programación e os cambios nunha carta publicada) e a hora da creación orixinal ou da cancelación. Un cambio nunha carta publicada pode cancelar unha edición programada a nome de quen a edita. A edición que a substitúe ten un número novo e conserva a autoría e a hora orixinais.",
      use: "O local usa estes datos para saber quen publicou, programou ou cancelou unha edición da carta.",
      sentTo: [
        "Un responsable ou administrador pode descargar unha exportación da configuración coas edicións ao teu nome que seguen á venda ou programadas, mesmo despois de que deixes de traballar no local.",
      ],
    },
    "bookings-created.json": {
      holds: "o identificador de cada reserva que creaches e cando a creaches.",
      use: "O local usa estes datos para saber quen tomou cada reserva.",
    },
    "booking-requests-answered.json": {
      holds: "o identificador de cada solicitude de reserva dun cliente á que respondiches.",
      use: "O local usa estes datos para saber quen respondeu a cada solicitude.",
    },
    "booking-payments-recorded.json": {
      holds:
        "o identificador de cada pagamento previo ao día da reserva que rexistraches, o identificador da reserva e cando rexistraches o pagamento.",
      use: "O local usa estes datos para saber quen rexistrou cada pagamento dunha reserva.",
    },
    "adjustments.json": {
      holds:
        "as cancelacións de artigos e os descontos que fixeches ou aprobaches para outra persoa. Indica cantos houbo de cada tipo (cancel para unha cancelación, comp para unha invitación, discount_percent e discount_amount). Para cada un indica cando se fixo, o número de pedido, o artigo e a cantidade (ningún artigo nos descontos sobre toda a conta), a porcentaxe se o desconto é porcentual, o importe descontado, o valor segundo a tarifa do artigo ou da conta á que se aplicou, o motivo elixido se o houbo, a fase do artigo (unsent, sen enviar; held, en espera; fired, enviado a preparar; served, servido), se se mantivo o cobramento, se empezara a preparación e como interviñeches.",
      use: "O local conserva estes datos para xustificar os importes que se descontan das contas e quen o decidiu.",
      kept: [
        "O servidor non elimina nin modifica as cancelacións ou descontos unha vez rexistrados.",
      ],
    },
  },
  machineReadable:
    "Os ficheiros .json son unha copia que poden ler outros programas e que podes levar a outro servizo.",
  originHeading: "De onde proceden os datos",
  origin:
    "Ti ou un supervisor, responsable ou administrador do local introducistes os teus datos ou importáronse ao configurar o servidor. O resto rexistrouse automaticamente mentres usabas Waitron.",
  sentToHeading: "Quen máis recibe os datos",
  backup:
    "Se o local configurou copias de seguridade, estas conteñen unha copia de toda a base de datos, incluídos estes datos, onde queira que o local as garde.",
  keptHeading: "Canto tempo se conservan",
  decides:
    "Pregúntalle ao local canto tempo conserva os teus datos e por que. Pode que figure no seu aviso de privacidade.",
  rightsHeading: "Os teus dereitos",
  rights:
    "Podes pedirlle ao local que corrixa ou elimine os teus datos, que limite o seu uso ou que che dea outra copia nun formato que poidas levar a outro servizo. Tamén podes opoñerte ao seu uso. O local debe responder no prazo dun mes. Se precisa máis tempo, ata dous meses máis, debe avisarte e explicarche por que dentro dese primeiro mes. Tamén podes presentar unha reclamación ante unha autoridade de protección de datos.",
  ask: "Contacta con {venue} para solicitalo.",
  notice: "Podes consultar o aviso de privacidade do local en {url}",
  unnamedVenue: "o local",
};
