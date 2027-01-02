# Correo electrónico

Antes de depender del correo, envía una prueba con la configuración de tu proveedor. En el panel,
la prueba llega a la dirección de tu propia cuenta. Durante la configuración, llega a la dirección
del administrador que has introducido.

Antes de guardar o quitar el servidor de correo, confirma tu identidad en la ventana compartida si se te pide.
[La confirmación](staff.md#account-access) dura 15 minutos o hasta que termine tu sesión.

## Configura un servidor de correo {#set-up}

Fuera de Demostración, abre **Sistema → Correo**. Con **Gestionar servidores**
(Admin de forma predeterminada), elige **Configurar servidor de correo** o **Cambiar servidor de
correo**, introduce los ajustes de tu proveedor y envía una prueba antes de guardar. Introduce
de nuevo los datos de acceso al cambiar un servidor con autenticación. Waitron nunca muestra la
contraseña guardada. Para abrir **Correo** necesitas **Gestionar datos del personal**. La sección **Servidor de correo** también requiere **Gestionar copias de seguridad, actualizaciones y certificados**.

Los mensajes enviados por tu servidor guardado y la prueba de esta página muestran el nombre del
local junto a la dirección del remitente. Si la página indica que la dirección guardada no es válida,
elige **Cambiar servidor de correo** y corrige **Dirección del remitente** antes de repetir la prueba.

Si añades tu propio servidor de correo, introduce sus datos y envía una prueba a la dirección del administrador. La configuración solo prueba un servidor de
correo que ofrezca inicio de sesión con nombre de usuario y contraseña. Si el tuyo acepta correo sin
iniciar sesión, omítelo si el asistente te lo permite. Si no, usa uno con inicio de sesión durante la configuración.
Después añade el tuyo en **Sistema → Correo**, donde **Usar
autenticación** puede quedar desactivado. Puedes omitir el servidor en **Empezar un local nuevo**, en desarrollo o si
has iniciado sesión en Waitron Cloud en **Prepara tu local**. Un servidor conectado a
Cloud envía sus correos a través de Cloud mientras no tenga un servidor de correo propio.
Cloud no envía [algunos avisos sobre el servidor](box-status.md#emails), como el de que el servidor
principal espera al de reserva. Para recibirlos necesitas tu propio servidor de correo.
Si usas tu propio servidor, al guardarlo las invitaciones y los códigos para restablecer
contraseñas llegan a buzones reales. Consulta **Sistema → Correo** para ver cómo se envían las
facturas. Si guardas tu propio servidor de correo, tiene prioridad. Los
servidores de desarrollo guardan las facturas localmente.

Para enviar tickets y facturas por correo, añade también un correo de contacto en la pestaña **Recibos** del
departamento, en **Departamentos**.

En Demostración, usa **Bandeja de correo** en la barra superior. Con **Gestionar permisos del personal**,
puedes leer los mensajes guardados debajo de la lista. Haz clic con el botón derecho en un mensaje
para abrirlo en otra pestaña. Si abriste un mensaje desde la lista, usa **Atrás** para volver a ella.

## Usa una contraseña de aplicación de Google Workspace {#google-workspace}

En la cuenta de Google que usas para enviar correo, activa la **Verificación en dos pasos**.
Abre `https://myaccount.google.com/apppasswords` y crea una contraseña de aplicación.
En **Sistema → Correo** en Waitron, activa **Usar autenticación**. Escribe tu dirección de correo
completa de Google Workspace en **Usuario**, pega la contraseña de aplicación en **Contraseña**
y envía una prueba.

Si Google no ofrece contraseñas de aplicación, revisa la política de inicio de sesión de tu
organización. Por ejemplo, una política que solo permite llaves de seguridad puede bloquearlas.

## Escribe los correos de recogida {#guest-emails}

Si usas tu propio servidor de correo, abre **Sistema → Correo → Correos a clientes**.
En **Pedido listo**, indica dónde recoger el pedido. Coloca el cursor donde quieras
que aparezca el número y elige **Número de pedido**. Waitron lo rellena en cada pedido.

En **Recibo de recogida**, puedes añadir un mensaje encima del enlace al pedido.
Deja un idioma en blanco para usar el aviso habitual o enviar el recibo sin mensaje
adicional. Guarda los dos correos a la vez.

## Envía el informe diario de ventas por correo {#daily-report}

En **Sistema → Correo**, activa **Enviar el informe diario por correo**, elige los destinatarios
y guarda. Cada destinatario necesita una dirección de correo en su cuenta y acceso a **Ventas y
recaudación**. Configura un servidor de correo en la misma página o conecta
el servidor a Waitron Cloud.

Después del cierre automático, el correo muestra los totales del último día de actividad terminado.
Si una cuenta no se puede cerrar, el correo sale igualmente, más o menos una hora después de terminar el
día. Puede que los totales no incluyan una parte de esa cuenta o la cuenta entera.
**Avisos** indica la cuenta hasta que se cierre, y el correo no se vuelve a enviar.
La cuenta figura entonces en el día en que la cierra el servidor.
Abre el enlace y pulsa **Descargar informe diario** para guardar el informe completo del servidor.
También puedes recibir este correo tras un reinicio del servidor.

Para consultar un día anterior, abre **Ventas y recaudación** y selecciona la fecha. Elige una
impresora y pulsa **Imprimir ventas por categoría**, o pulsa **Descargar para tu gestor (XLSX)**
si puedes exportar informes.

## Correo de cuentas a través de Cloud {#cloud-account-email}

Tu servidor de correo guardado envía las invitaciones, los correos para restablecer contraseñas y
los códigos de cambio de correo. Si dejas en blanco el servidor de correo en un servidor
conectado a Cloud, Cloud envía esos mensajes, y **Sistema → Correo** dice que Waitron
Cloud envía tus correos.

En un servidor de producción o configurado para enviar registros fiscales de prueba, los encargados con correo
electrónico pueden recibir recordatorios de caducidad del certificado a través de Cloud
si el servidor está conectado y no tiene un servidor de correo.

Introduce la contraseña temporal de la invitación en **Contraseña** al iniciar sesión en el panel.
Abre el panel desde una red que pueda acceder al servidor. Si tu nombre aparece en la lista de
inicio de sesión de una caja vinculada, elígelo e introduce los seis dígitos de la invitación para
configurar tu PIN. La invitación de Cloud solo muestra tus roles integrados
y no incluye el enlace opcional de privacidad del local. Si solicitas otra contraseña temporal, usa la del
correo más reciente. Un mensaje anterior aún puede llegar después.
Si dependes del correo de Cloud y deja de estar disponible, restablece Cloud. Fuera de
Demostración, también puedes añadir un servidor de correo en **Sistema → Correo**. Si los ajustes
de correo guardados no funcionan, las invitaciones, los correos para restablecer contraseñas y
los códigos de cambio de correo que ya están en cola quedan pendientes. Corrige los ajustes y
envía otra prueba antes de solicitar otra contraseña temporal.

## Consulta los fallos de entrega {#delivery-failures}

Si hay correos que ya deberían haber salido y llevan más de una hora esperando, **Avisos** lo indica.
El botón **Ir a Correo** del aviso abre **Sistema → Correo**.

Con **Gestionar permisos del personal**, abre **Sistema → Correo** y consulta **No se pudo entregar**
mientras Waitron Cloud envíe tus correos. Para los fallos de entrega de los últimos 31 días,
verás la dirección, el mensaje, la fecha y la hora en la zona horaria de tu dispositivo, y el motivo.

Puedes volver a enviar una factura, un informe diario de ventas, un aviso del servidor, una pregunta
de asistencia, un correo de cobertura o cambio de turno o un recordatorio mensual de Horas. **Reintentar envío** aparece mientras el servidor
pueda volver a preparar el mensaje para la misma dirección. Para las preguntas de asistencia, el
servidor termina primero de procesar los cambios de ese día.

Si la dirección ya funciona, elige **Reintentar envío**, escribe la dirección completa que se muestra
y pulsa **Enviar de nuevo**. Cloud te indica si ha puesto el correo en cola, si la dirección sigue
bloqueada o si tienes que esperar. Si Cloud te pide que esperes, puedes volver a intentarlo desde la
fecha y la hora que se muestran. Si Cloud no puede confirmar el reintento, pulsa **Reintentar envío**,
vuelve a escribir la dirección y pulsa **Comprobar y enviar**. Waitron consulta primero el intento
anterior. Si sigue sin saber qué ocurrió, solo puede enviar otra copia cuando hayan pasado 24 horas
desde el intento anterior.

Si Waitron Cloud pausa algunos correos, revisa **No se pudo entregar** y elige
**Reanudar envíos** cuando aparezca. El aviso te indica si solo Waitron puede reanudar los envíos.

## Comprueba el resultado de la prueba {#test-results}

Una prueba aceptada significa que el servidor de correo ha recibido el mensaje. Revisa tu bandeja,
incluido el correo no deseado. Si no aparece, comprueba la dirección del destinatario y la
información de entrega de tu proveedor.

Si el resultado indica que no se ha encontrado el nombre del servidor, revisa cómo está escrito.
Si rechaza el certificado, usa el nombre del servidor de tu proveedor y un certificado de confianza.
Si Waitron marca **Puerto**, revisa el puerto en la configuración de tu proveedor. La configuración
solo prueba servidores de correo que ofrecen inicio de sesión con nombre de usuario y contraseña.
Si el tuyo acepta correo sin iniciar sesión, consulta [Configura un servidor de correo](email.md#set-up).

Si el servidor de correo rechaza el cifrado, comprueba **Cifrado** y **Puerto** en los ajustes de
tu proveedor antes de enviar otra prueba. Cambiar el cifrado conserva el puerto que has escrito.

Si el servidor rechaza el usuario o la contraseña, revisa ambos antes de repetir la prueba. Si el
servidor de correo no responde a tiempo, revisa el puerto y el cifrado antes de enviar otra prueba.

La prueba puede terminar sin confirmar que el servidor de correo haya aceptado el mensaje.
El mensaje puede llegar igualmente, así que revisa tu bandeja de entrada. Durante la configuración,
envía otra prueba para confirmar los ajustes.

Si la configuración te pide probar el correo, repite la prueba después de cambiar los ajustes o
la dirección del administrador. Continuar se habilita cuando el servidor acepta una prueba con
esos ajustes para esa dirección.

## Quita un servidor de correo {#remove}

Con **Gestionar servidores** (Admin de forma predeterminada), elige **Quitar servidor de correo**, lee la confirmación y elige **Quitar**.
**Cancelar** conserva los ajustes. Al quitar el servidor también se borran sus datos de acceso; introdúcelos de nuevo
si lo configuras más adelante.

Para usar otro, elige **Cambiar servidor de correo**. Si quitas tu servidor de correo
y el servidor está conectado a Cloud,
Cloud envía [tus correos](email.md#cloud-account-email), salvo
[algunos avisos sobre el servidor](box-status.md#emails). Un servidor de producción o de pruebas sin
conexión con Cloud deja de enviar correos, incluidos los recibos, las facturas, las invitaciones y los
correos para restablecer contraseñas. Las ventas continúan. En un servidor de desarrollo sin conexión con Cloud, consulta el buzón de prueba. Si los
ajustes no se cargan tras quitar el servidor, vuelve a cargarlos. El servidor ya se ha quitado.
