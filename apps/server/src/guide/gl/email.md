# Correo electrónico

Antes de usar o teu servidor de correo, envía unha proba cos axustes do provedor.
Desde o panel, a proba chega ao enderezo da túa conta. Durante a configuración,
chega ao enderezo que introduciches para a persoa administradora.

Antes de gardar ou retirar un servidor de correo, confirma o inicio de sesión na xanela
compartida se se che pide. A [confirmación](staff.md#account-access) dura 15 minutos ou ata que remate
a sesión se remata antes.

## Configura un servidor de correo {#set-up}

Fóra de Demostración, abre **Sistema → Correo electrónico**. Co permiso **Xestiona servidores**
(o rol Administrador teno por defecto), escolle **Configura o servidor de correo**
ou **Cambia o servidor de correo**, introduce os axustes do provedor e envía unha proba antes de
gardar. Se cambias un servidor con autenticación, volve introducir os datos de acceso.
Waitron nunca amosa o contrasinal gardado. Para abrir **Correo electrónico** precisas
**Xestiona os datos do persoal**. Para a sección **Servidor de correo** tamén precisas
**Xestiona as copias de seguridade, as actualizacións e os certificados**.

Tanto as mensaxes que envías polo servidor gardado como a proba desta páxina levan
o nome do local xunto ao enderezo do remitente. Se a páxina indica que o enderezo gardado
non é válido, escolle **Cambia o servidor de correo** e corrixe **Enderezo do remitente**
antes de repetir a proba.

Se engades o teu propio servidor de correo, introduce os seus datos e envía unha proba ao enderezo de administración. O asistente só
proba servidores que admitan usuario e contrasinal. Se o teu acepta correo sen iniciar sesión,
omíteo se o asistente cho permite. Se non, usa un con autenticación durante a configuración.
Despois engade o teu en
**Sistema → Correo electrónico**, onde podes deixar **Usa autenticación** sen marcar.
Podes omitir o servidor de correo en **Comeza un local novo**, en desenvolvemento ou se
iniciaches sesión en Waitron Cloud en **Prepara o teu local**. Un servidor conectado
a Cloud envía os correos a través de Cloud mentres non teña un servidor de correo propio.
Cloud non envía [algúns avisos sobre o servidor](box-status.md#emails), como o de que o servidor
principal agarda polo de reserva. Para recibilos precisas un servidor de correo propio.
Ao gardar o teu propio servidor de correo, as invitacións e as mensaxes para restablecer
o contrasinal chegan a caixas de entrada reais. Consulta en **Sistema → Correo electrónico**
como se envían as facturas. Se gardas un servidor de correo
propio, ten preferencia. Os servidores de desenvolvemento gardan localmente os correos das facturas.

Para enviar tíckets e facturas por correo, engade tamén un correo de contacto na lapela **Tíckets** do
departamento, en **Departamentos**.

En Demostración, abre **Caixa de entrada** na barra superior. Con **Xestiona os permisos do persoal**
podes ler as mensaxes capturadas debaixo da lista. Preme co botón dereito nunha mensaxe para
abrila noutra lapela. Se a abriches desde a lista, escolle **Atrás** para volver.

## Usa un contrasinal de aplicación de Google Workspace {#google-workspace}

Na conta de Google que usas para enviar correo, activa **Verificación en dous pasos**.
Abre `https://myaccount.google.com/apppasswords` e crea un contrasinal de aplicación.
En Waitron, activa **Usa autenticación** en **Sistema → Correo electrónico**.
Introduce o enderezo completo de Google Workspace en **Usuario**, pega o contrasinal
de aplicación en **Contrasinal** e envía unha proba.

Se Google non ofrece contrasinais de aplicación, consulta a política de inicio de sesión
da túa organización. Por exemplo, se só permite chaves de seguridade, pode bloquear estes contrasinais.

## Escribe os correos de recollida {#guest-emails}

Se usas o teu servidor de correo, abre **Sistema → Correo electrónico → Correos á clientela**.
En **Pedido listo**, indica onde recoller o pedido. Pon o cursor onde queiras que apareza
o número e escolle **Número de pedido**. Waitron éncheo para cada pedido.

En **Recibo de recollida**, podes engadir unha mensaxe enriba da ligazón ao pedido.
Deixa un idioma en branco para usar o aviso habitual ou enviar o recibo sen mensaxe
adicional. Garda os dous correos á vez.

## Envía por correo o informe diario de vendas {#daily-report}

En **Sistema → Correo electrónico**, activa **Envía o informe diario por correo**,
escolle os destinatarios e garda os cambios. Cada persoa precisa un enderezo de correo
na súa conta e acceso a **Vendas e cobramentos**. Configura un servidor de correo nesa
mesma páxina ou conecta o servidor a Waitron Cloud.

Tras o peche automático, o correo amosa os totais da última xornada comercial rematada.
Se unha conta non se pode pechar, o correo sae igualmente, máis ou menos unha hora despois de rematar a
xornada. Pode que os totais non inclúan unha parte desa conta ou a conta enteira.
**Avisos** indica a conta ata que se peche, e o correo non se volve enviar.
A conta figura entón no día en que a pecha o servidor.
Abre a ligazón e escolle **Descarga o informe diario** para gardar o informe completo
desde o servidor. Tamén podes recibir esta mensaxe despois de que o servidor se reinicie.

Para consultar un día anterior, abre **Vendas e cobramentos** e escolle o día.
Escolle unha impresora e preme **Imprime as vendas por categoría** ou, se podes exportar
informes, escolle **Descarga para a asesoría (XLSX)**.

## Correo da conta a través de Cloud {#cloud-account-email}

As invitacións, as mensaxes para restablecer contrasinais e os códigos para cambiar
o enderezo usan o servidor de correo gardado. Se o deixas en branco nun servidor
conectado a Cloud, Cloud envía esas mensaxes, e **Sistema → Correo electrónico** di que Waitron
Cloud envía os teus correos.

Nun servidor de produción ou configurado para envíos de proba á Axencia Tributaria, as persoas responsables
con enderezo de correo poden recibir recordatorios da caducidade do certificado a través
de Cloud se o servidor está conectado e non ten servidor de correo.

Ao iniciar sesión no panel, escribe en **Contrasinal** o contrasinal temporal da invitación.
Abre o panel nunha rede con acceso ao servidor. Se o teu nome aparece na lista de inicio
de sesión dun punto de venda emparellado, escólleo e introduce as seis cifras da invitación
para definir o PIN. A invitación de Cloud só mostra os teus roles predefinidos
e non inclúe a ligazón opcional de privacidade do local. Se solicitas outro contrasinal temporal, usa a mensaxe máis recente.
Unha mensaxe anterior pode chegar máis tarde.

Se dependes do correo de Cloud e deixa de estar dispoñible, restablece Cloud.
Fóra de Demostración tamén podes engadir un servidor de correo en **Sistema → Correo electrónico**.
Se os axustes gardados non funcionan, as invitacións, os restablecementos de contrasinal
e os códigos de cambio de enderezo que xa están na cola agardan ata que funcionen. Corrixe os axustes
e envía outra proba antes de solicitar un novo contrasinal temporal.

## Comproba os fallos de entrega {#delivery-failures}

Se hai correos que xa deberían ter saído e levan máis dunha hora agardando, **Avisos** indícao.
O botón **Vai a Correo electrónico** do aviso abre **Sistema → Correo electrónico**.

Co permiso **Xestiona os permisos do persoal**, mentres Waitron Cloud envíe os teus correos,
abre **Sistema → Correo electrónico** e consulta **Non se puido entregar**.
Para cada fallo dos últimos 31 días verás o enderezo, a mensaxe, a data e a hora
no fuso horario do dispositivo e o motivo.

Podes volver enviar unha factura, un informe diario de vendas, un aviso do servidor,
unha pregunta sobre unha fichaxe, un correo de cobertura ou cambio de quenda ou un recordatorio mensual de horas.
**Volve tentar o envío** aparece mentres o servidor poida crear de novo a mensaxe
para o mesmo enderezo. Para as preguntas sobre fichaxes, o servidor remata primeiro de procesar
os cambios dese día.

Se o enderezo xa funciona, escolle **Volve tentar o envío**, escribe o enderezo completo
que aparece e escolle **Volve enviar**. Cloud indica se puxo a mensaxe na cola, se o enderezo
segue bloqueado ou se tes que agardar. Se tes que agardar, podes volver tentalo a partir
da data e hora indicadas. Se Cloud non pode confirmar o novo intento, escolle outra vez
**Volve tentar o envío**, escribe o enderezo e escolle **Comproba e envía**.
Waitron comproba primeiro o intento anterior. Se segue sen poder confirmar que pasou,
só pode enviar outra copia cando pasen 24 horas desde ese intento.

Se Waitron Cloud pausa algúns correos, revisa **Non se puido entregar** e escolle
**Retoma o envío** cando apareza. Se só Waitron pode retomar o envío, o aviso indícao.

## Comproba o resultado da proba {#test-results}

Se o servidor de correo aceptou a proba, recibiu a mensaxe. Mira na caixa de entrada
e no correo lixo. Se non aparece, comproba o enderezo do destinatario e os datos de entrega
do provedor de correo.

Se o resultado indica que non se atopou o nome do servidor, comproba como o escribiches.
Se se rexeita o certificado, usa o nome do servidor de correo do provedor e un certificado
de confianza. Se Waitron marca **Porto**, comproba o porto nos axustes do provedor.
O asistente proba servidores que admitan usuario e contrasinal. Se o teu acepta correo
sen iniciar sesión, consulta [Configura un servidor de correo](email.md#set-up).

Se o servidor de correo rexeita o cifrado, compara **Cifrado** e **Porto** cos axustes
do provedor antes de enviar outra proba. Cambiar o cifrado conserva o porto que introduciches.

Se o servidor rexeita o usuario ou o contrasinal, comproba ambos antes de repetir a proba.
Se non responde a tempo, comproba o porto e o cifrado antes de enviar outra proba.

A proba pode rematar sen confirmar se o servidor aceptou a mensaxe. Aínda pode chegar,
así que mira na caixa de entrada. Durante a configuración, envía outra proba para confirmar os axustes.

Se o asistente che pide probar o correo, repite a proba tras cambiar os axustes ou o enderezo
de administración. Poderás continuar cando o servidor de correo acepte unha proba con eses
axustes para ese enderezo.

## Retira un servidor de correo {#remove}

Con **Xestiona servidores** (o rol Administrador teno por defecto), escolle
**Retira o servidor de correo**, le a confirmación e escolle **Retira**. **Cancela** conserva
os axustes. Ao retirar o servidor tamén borras os datos de acceso gardados. Se volves
configuralo, introdúceos de novo.

Para usar outro, escolle **Cambia o servidor de correo**. Se retiras o teu servidor de correo
e o servidor está conectado a Cloud, Cloud envía [os teus correos](email.md#cloud-account-email), agás
[algúns avisos sobre o servidor](box-status.md#emails). Un servidor de produción ou de proba sen
conexión con Cloud deixa de enviar correos, incluídos os tíckets, as facturas, as invitacións e as
mensaxes para restablecer o contrasinal. As vendas continúan.
Nun servidor de desenvolvemento sen conexión con Cloud, consulta a caixa de entrada de proba.
Se os axustes non se volven cargar tras retirar o servidor de correo, tenta cargalos de novo.
O servidor de correo xa se retirou.
