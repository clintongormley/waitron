# Pasa a vendas reais

Cando remates de practicar, o teu servidor de preparación convértese no restaurante de verdade desde o Panel. Quedan os teus produtos, mesas, puntos de venda e persoal, e bórrase todo o que vendiches para practicar. Faino co local pechado, porque os puntos de venda paran mentres o servidor se reinicia.

Se o servidor está conectado a Waitron Cloud, segue conectado. Os códigos QR impresos das túas cartas deixan de funcionar mentres o servidor se reinicia e volve conectarse, e despois abren outra vez as mesmas cartas.

## Antes de pasar a En servizo {#before-you-start}

Só o pode facer un administrador que teña un enderezo electrónico na súa conta. En modo seguro, Waitron non pode pasar a En servizo. Escolle **Pasa a En servizo** na barra superior do Panel.

A páxina amosa o nome ou razón social e o NIF que levarán as túas facturas e o certificado co que se envían as túas vendas á AEAT. Se o nome ou o NIF non son correctos, escolle **Cambia** e escribe os correctos. Se o servidor ten un certificado, un NIF novo necesita **Valida o certificado** antes de gardar. Se o certificado instalado é dunha empresa con outro NIF, escolle **Substitúe o certificado**, abre o teu e escribe aí o teu NIF. Para usar outro certificado, escolle **Substitúe o certificado**, ou **Instala o certificado** se o servidor non ten ningún. Todos abren [a mesma xanela que Axustes do local](aeat-certificate.md#dashboard-check). Se o servidor non pode usar o seu certificado, a páxina di por que, e **Pasa a En servizo** aparece cando instalas un que funciona.

**Restaurantes que comparten NIF.** Na páxina, activa **Outro local usa este mesmo NIF** e escribe ata 6 letras ou cifras en **As túas facturas empezan por**, por exemplo, B2. Se xa as escribiches en Preparación, aparecen postas. Usa unhas distintas para cada restaurante; só un deles pode deixar a opción desactivada. Se non, dous servidores poden usar os mesmos números de factura, e a AEAT rexeita as facturas dun dos restaurantes. Se Waitron Cloud atopa outro local co mesmo NIF na túa conta, a páxina activa a opción. Avísate se ese local xa usa as túas letras ou se os dous deixades a opción desactivada. A comprobación non inclúe outras contas e depende de que Waitron Cloud responda. Tamén pode pasar por alto letras repetidas se outro local segue en Preparación e aínda non premeu **Pasa a En servizo**, ou se un servidor en servizo aínda non comunicou as súas letras. Revisa o que escribiches antes de escoller **Pasa a En servizo**, porque co servidor en servizo xa non se pode cambiar.

**Restaurantes coas mesmas letras, ou sen elas.** Pásaos a En servizo dun en un. Non escollas **Pasa a En servizo** nun servidor mentres outro dos seus estea pasando a En servizo, se estea configurando ou restaurando, estea substituíndo o principal ou estea [recuperando unha identidade de facturación en conflito](box-status.md#invoice-conflict). Abre a páxina **Pasa a En servizo** só cando ese servidor remate. Se daquela xa a tiñas aberta, volve cargala.

## Que se borra e que queda {#what-stays}

Bórranse para sempre todas as vendas, os pedidos abertos, as reservas, as horas traballadas e as compras de Preparación, incluídas as reservas futuras. Se cres que quererás volver velas, [descarga antes unha copia de seguridade](backups.md#download) e gárdaa co seu [paquete de recuperación](backups.md#recovery-pack). Con ela restáurase un servidor de preparación, non o teu restaurante de verdade.

Quedan:

- Os teus produtos, cartas, mesas e horarios de apertura.
- Os teus usuarios, cos mesmos contrasinais, PIN e claves de acceso, e as quendas desde hoxe. Todos menos ti volven iniciar sesión.
- Os teus puntos de venda e impresoras. Non fai falta vinculalos de novo.
- Os teus lectores de tarxetas SumUp.
- Os axustes do teu servidor de correo e das copias de seguridade.

**Stripe non queda.** Se o usas, os teus lectores de tarxetas deixan de funcionar ata que [configures Stripe de novo](modules.md#set-up) e os engadas.

## Pasa a En servizo {#go-live}

Marca **Entendo que non se pode desfacer**, escolle **Pasa a En servizo** e confirma que es ti se cho pide. Entón a páxina amosa tres pasos:

- **Comprobando o teu certificado coa Axencia Tributaria**.
- **Configurando o restaurante En servizo**. O servidor prepara os seus números de factura desde que abres a páxina **Pasa a En servizo**. Se escolles **Pasa a En servizo** antes de que pasen uns dous minutos e medio, este paso agarda o tempo que falte. O que vendan os puntos de venda mentres tanto segue sendo de práctica e tamén se borra.
- **Reiniciando o servidor**. Os puntos de venda volven funcionar cando volve o servidor.

Deixa o servidor aceso e a páxina aberta. Se a pechas, o servidor segue igualmente: escolle **Pasando a En servizo** na barra superior do Panel para ver por onde vai.

Se o servidor non pode comprobar a súa hora por internet, a páxina amosa a súa hora a carón da do teu dispositivo. Se as dúas son correctas, escolle **Confirma a hora**. Nese caso, os dous minutos e medio empezan a contar cando escolles **Pasa a En servizo**.

Cando a páxina di que o teu restaurante xa está En servizo, todas as vendas son reais e envíanse á AEAT.

## Garda o paquete de recuperación {#save-pack}

Escolle de seguida **Seguinte: paquete de recuperación** e descarga, imprime ou copia o paquete. Necesítalo para abrir as túas copias de seguridade, así que gárdao nun lugar seguro, lonxe do servidor. Garda tamén o que tiñas en Preparación, porque abre as túas copias anteriores. Despois escolle **Vai ao Panel**.

Se saíches sen gardalo, abre **Resumo** e, en **Pendente de facer**, escolle **Descarga un novo paquete de recuperación**. A mesma lista amosa que máis falta, como conectar Stripe.

## Se falla {#if-it-fails}

Non se perde nada de Preparación, e a páxina di por que fallou se o servidor o sabe. Escolle o botón que ofrece para esa causa ou **Comeza de novo**, ou escolle **Volve a Preparación** para seguir practicando. Se o servidor xa parara os puntos de venda e non puido abrilos de novo, non poden vender ata que escollas **Volve a Preparación**.

Se a Axencia Tributaria rexeitou o teu certificado e cres que agora o aceptaría, escolle **Valida o certificado**, a carón do certificado na páxina **Pasa a En servizo**, para preguntarlle de novo.

Se o servidor se reinicia pero o restaurante En servizo non se abre, o servidor amosa unha páxina propia. Se ofrece **Volve a Preparación**, escólleo e introduce o correo e o contrasinal dun administrador ou a chave mestra. Se di que o cambio entre Preparación e En servizo non rematou, escolle **Téntao de novo**. Unha vez aberto o restaurante En servizo, non hai volta atrás.

## Pasa a En servizo noutro servidor {#another-box}

Faino así se o restaurante de verdade vai funcionar noutra máquina. Exportas a configuración coa que practicaches, impórtala nun servidor baleiro e comezas a vender alí. Faino cando teñas o local pechado.

Ten a man:

- Un servidor baleiro. Se só tes un, podes [restablecelo](servers.md#reset-this-box) despois de descargar a exportación. Bórranse entón os seus datos de práctica e os seus puntos de venda deixan de funcionar ata que os vincules de novo.
- O ficheiro do certificado para a AEAT e o seu contrasinal. Consulta [Escolle un certificado que poidas usar na configuración](aeat-certificate.md).
- Se usas o teu propio servidor de correo, ten á man o nome, o usuario e o contrasinal. A exportación non os inclúe. Consulta [Configura un servidor de correo](email.md#set-up).

Antes de seguir, garda noutro sitio unha copia de seguridade completa do servidor de preparación e o seu [paquete de recuperación](backups.md#recovery-pack). Cos dous podes [restaurar a copia](backup-recovery.md#source) nun servidor baleiro e volver comezar.

Para facer esa copia, [descárgaa](backups.md#download) desde o panel do servidor de preparación e conserva o ficheiro noutro dispositivo.

Cloud pode negarse a conectar o servidor novo, por exemplo con **Esta solicitude non está dispoñible.** Pode ocorrer se o servidor de preparación ten unha localización de copias gardada en Waitron Cloud, aínda que desactivases esas copias. Nese caso, o local aínda non se pode conectar e as súas cartas en liña seguen no servidor de preparación. Se ese servidor está conectado a Cloud, usa un segundo servidor en lugar de restablecelo: despois de restablecelo, as súas cartas quedan pechadas ata que conectes a configuración nova.

## Exporta a túa configuración {#export}

No servidor de preparación, remata os cambios e descarga unha [exportación da configuración](backups.md#configuration-export). O que cambies despois nese servidor non está no ficheiro.

Se o servidor está conectado a Waitron Cloud, descarga a exportación mentres siga conectado e antes de restablecelo. Só así conserva o ficheiro o enderezo web dos códigos QR impresos das túas cartas. Deixa aceso o servidor de preparación para que as súas cartas sigan abertas ata que conectes o novo.

A exportación non inclúe as vendas, os dispositivos vinculados e a impresora que usa cada un, os datos do provedor de tarxetas e do servidor de correo, a conexión con Cloud nin os axustes das copias de seguridade.

## Configura o servidor novo {#set-up}

**Restaurantes que comparten NIF.** En **O teu local**, activa **Outro local usa este mesmo NIF** e escribe ata 6 letras ou cifras en **As túas facturas empezan por**, por exemplo, B2. Usa unhas distintas para cada restaurante; só un deles pode deixar a opción desactivada. Se non, dous servidores poden usar os mesmos números de factura, e a AEAT rexeita as facturas dun dos restaurantes. A configuración non pode comprobalo: revisa o que escribiches antes de escoller **Configura este servidor**, porque co servidor en servizo xa non se pode cambiar.

**Restaurantes coas mesmas letras, ou sen elas.** Configúraos dun en un. Non configures un servidor mentres outro dos seus se estea configurando ou restaurando, estea pasando a En servizo, estea substituíndo o principal ou estea [recuperando unha identidade de facturación en conflito](box-status.md#invoice-conflict). Abre a páxina de configuración só cando ese servidor remate. Se daquela xa a tiñas aberta, volve cargala e énchea outra vez, ou agarda tres minutos desde que remate o outro servidor antes de escoller **Configura este servidor**.

Conecta o servidor novo á rede do local e acéndeo. Mentres o de preparación estea aceso, `waitron.local` pode abrir ese, así que usa o enderezo con números que amosa a pantalla do novo, como `http://192.168.1.21/setup/trust`. Un servidor que restableciches séguese abrindo en `waitron.local`.

Na páxina do certificado do servidor novo pode aparecer o aviso «Se o local xa usa Waitron para vendas reais, non instales este certificado.» As vendas do servidor de preparación son de proba. Comproba que o enderezo é o do servidor novo, instala o seu certificado e continúa.

Escolle **Comeza un restaurante novo**. Se a configuración atopou o servidor de preparación, ofrece primeiro **Engade como reserva**: non escollas esa opción. **Comeza un restaurante novo** está debaixo, en **Outras opcións**. Activa **Entendo que non se pode desfacer** e confirma. Desde ese momento, este servidor envía todas as vendas á AEAT.

En **Importa unha configuración**, escolle o ficheiro, introduce a súa frase de acceso e escolle **Revisa a configuración**. Escolle **Mismo NIF** se vai emitir as facturas a mesma empresa, ou **NIF novo** se as vai emitir outra. Despois enche os datos da túa conta, comproba os datos do local e engade o certificado. Se usas o teu propio servidor de correo, introduce os seus datos e escolle **Envía unha mensaxe de proba**. Revisa o resumo, escolle **Configura este servidor** e mantén a páxina aberta ata que remate. Se che pregunta se a hora é correcta, compróbaa e responde.

Ata que o servidor poida [enviar correos](email.md#set-up), imprime os tíckets e as facturas. Non se poden enviar por correo as invitacións ao persoal nin as mensaxes para restablecer contrasinais.

Garda o [paquete de recuperación](backups.md#recovery-pack) novo. O do servidor de preparación non abre as copias do novo.

## Se o servidor de preparación usaba Waitron Cloud {#connect-cloud}

Salta este apartado se nunca te conectaches a Cloud. Serve se escolliches **Mismo NIF** e descargaches a exportación co servidor de preparación conectado. Se non, os códigos QR impresos non se conservan e o servidor novo conéctase a Cloud como un local novo.

As cartas importadas que estaban en liña conservan os seus códigos QR impresos, agás que as elimines ou cambies o seu enderezo.

O último paso, **Conecta este local**, non se pode desfacer. Ao escollelo:

- O servidor de preparación perde o acceso a Cloud.
- As súas copias de seguridade en Waitron Cloud elimínanse aos 30 días.
- Os códigos QR das túas cartas deixan de funcionar uns minutos. Despois abren as cartas do servidor novo.

No servidor novo, abre **Sistema → Servizos na nube**, escolle **Conecta con Cloud** e despois **Abre Cloud**. Inicia sesión coa conta de Cloud propietaria do local, comproba que Cloud amosa o local correcto e escolle **Aprobar este local** (en inglés, **Approve this venue**). Se Cloud che pide verificar a túa identidade, volve escollelo despois.

De novo no servidor, escolle **Comproba a conexión**. Comproba o negocio e escolle **Conecta este local**. Pasados uns minutos, escanea un código QR impreso cun móbil para ver que se abre a carta. Pode que o servidor siga dicindo un anaco que o enderezo público aínda non está listo.

Ao cabo dun minuto, máis ou menos, se o servidor de preparación está aceso e ten internet, a súa páxina **Servizos na nube** di **Este restaurante xa vende noutro servidor.** Os seus puntos de venda amosan [o mesmo aviso](till-notices.md#notices).

## Apaga o servidor de preparación {#switch-off}

Salta este apartado se restableciches o teu único servidor.

Os puntos de venda vinculados ao servidor de preparación seguen cobrando vendas de práctica, aínda que o novo xa estea en marcha. Se o servidor novo ocupou o seu lugar en Cloud, amosan o aviso anterior. Se non, a pantalla de pedido non o indica. Nos dous casos, **Efectivo** e **Outro datáfono** amosan **Preparación** a carón do título. O tícket leva sempre a marca de documento de proba. Non son vendas reais e non chegan á AEAT. Apaga ese servidor antes de vincular ningún punto de venda co novo e non volvas acendelo. Aos poucos minutos, `waitron.local` abre o servidor novo.

## Antes da primeira venda real {#before-first-sale}

Repasa esta lista no panel do servidor novo.

- **Cartas:** as cartas que publicaches durante a preparación chegan publicadas, cos mesmos prezos, e as versións programadas conservan a súa data. En **Cartas**, busca as que estean marcadas como **Sen publicar**: os puntos de venda non as ofrecen. Abre cada unha que queiras usar, escolle **Revisa e publica** e despois **Publica agora**.
- **Horario:** abre **Calendario** e comproba o horario das catro [tempadas](opening-hours.md#seasons). Se non o cambiaches durante a preparación, é de 10:00 a medianoite, todos os días.
- **Impresoras:** as impresoras USB, Bluetooth e de rede seguen activadas ou desactivadas, como estaban. Se o servidor novo é outra máquina, conéctalle as impresoras USB e volve emparellar as Bluetooth. Segue [Despois de importar unha configuración](printers.md#after-import), que tamén explica que facer cos axentes de impresión doutros dispositivos e coas impresoras de oficina (A4). Despois comproba en **Estacións de preparación** que cada estación ten unha impresora ou unha pantalla. Un prato enviado a unha estación sen ningunha das dúas non chega á cociña. Por último, abre **Impresoras** e escolle **Imprime unha páxina de proba** no menú da fila de cada impresora que uses.
- **Dispositivos:** en cada punto de venda, móbil e tableta, [instala o certificado do servidor novo](table-service.md#certificate-trust) e [vincula o dispositivo](devices.md#add-a-device). Despois comproba en **Dispositivos** que impresora usa cada punto de venda. Se restableciches o mesmo servidor, o seu certificado non cambiou e só tes que vinculalos.
- **Persoal:** agás a túa, as contas importadas aínda non poden iniciar sesión. Primeiro comproba que o servidor pode [enviar correos](email.md#set-up). En **Usuarios**, escolle **Activa e envía unha invitación** no menú **⋮** de cada persoa. Consulta [Acceso á conta](staff.md#account-access).
- **Tarxetas:** [configura o teu provedor de tarxetas](modules.md#set-up) e engade os teus lectores.
- **Conta bancaria:** se escolliches **NIF novo** e pechas contas con pagamento aprazado, [introduce a conta bancaria do negocio](table-service.md#business-details).
- **Hora:** se o punto de venda di que os cobramentos agardan pola hora do servidor, [confírmaa](box-status.md#clock-waiting).
- **Copias de seguridade:** abre **Copias de seguridade** e comproba que [están activadas](backups.md#archives). Unha copia do servidor de preparación restaura un servidor de preparación, non o teu restaurante real.
