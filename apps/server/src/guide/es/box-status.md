# Estado del servidor

**Estado del servidor** muestra en una sola página si cada parte del servidor funciona: las ventas,
Hacienda, las copias de seguridad, las impresoras, los lectores de tarjetas, el reloj y el espacio en
disco. También es donde se libera espacio cuando el disco del servidor se llena, y donde un encargado o administrador
reinicia Waitron en el servidor cuando una alerta lo indica. Para leer el
registro del servidor, usa **Diagnóstico**.

Abre **Vender** para comprobar las ventas, los envíos a Hacienda, las impresoras y los lectores de tarjetas. En **Servidor** tienes las copias, el reloj, el disco, la red y los botones para reiniciar y apagar. En **Actualizaciones** puedes consultar la **Versión de Waitron**, configurar las actualizaciones automáticas y, mientras hay una actualización, ver **Sistema del servidor**. El punto de cada pestaña indica el problema más urgente.

## Abre la página {#open}

En la pantalla del servidor, el panel muestra **Abrir en el teléfono** al guardar o elegir un archivo o imprimir desde el navegador. Conecta el teléfono a la misma red, escanea el código, inicia sesión y repite la acción en el teléfono. Para abrir un enlace externo, basta con escanear el código. Si eliges **Pasar a En vivo**, la ventana se llama **Pasa a En vivo desde tu móvil u ordenador**: escanea el código e inicia sesión, y la página se abre allí. Las impresoras de Waitron siguen imprimiendo como siempre.

En la pantalla del servidor solo puedes ver y guardar un informe de problema nuevo si has iniciado sesión, tienes conexión y puedes guardar informes. No puedes descargarlo allí.

Para guardar un archivo sobre un problema del panel, elige el botón con un bocadillo y un signo de exclamación
en la barra superior (**Informar de un problema**).
Abre el panel por HTTPS si no aparece el botón.
Con la sesión iniciada y conexión, abre **Detalles técnicos** para revisar el archivo. Pulsa **Informar de un problema** para guardarlo en el servidor para los encargados y administradores. Antes de iniciar sesión, sin conexión o con acceso solo para inspeccionar facturas, puedes descargarlo en otro dispositivo. El envío a Cloud es un paso aparte después de guardarlo.

Si en **Detalles técnicos** aparece **Informe adjunto para Cloud**, revísalo antes de guardar. Después de guardar, pulsa **Enviar a Waitron Cloud** para enviarlo. Incluye códigos de error, la versión de Waitron y datos básicos de la instalación. El servidor te indica si Cloud lo ha recibido o si volverá a intentar enviarlo. Si lo envías con una descripción, esta queda pendiente de que un administrador la revise en el servidor. Si eres administrador, envías tu propia descripción directamente.

Durante la configuración, elige **Informar de un problema** en la cabecera de la página. Puedes
guardar un informe aunque el servidor no responda o esta página ya abierta pierda la conexión.

En otro dispositivo, describe qué ha pasado, revisa la vista previa de la descarga y elige
**Descargar informe**. El archivo incluye tu descripción y la actividad reciente de este navegador.
No incluyas contraseñas, datos de pago ni información personal en tu descripción.

En un móvil, usa el botón con un bocadillo de diálogo y una exclamación.

Si Waitron no arranca, o se detiene por sí solo, el servidor muestra una página que lo indica. En esa página, elige **Detalles técnicos** al final de la página para leer el error y el registro. En otro dispositivo también puedes elegir **Descargar detalles**. El archivo, en inglés, incluye el código de error, la versión de Waitron y las últimas líneas del registro del servidor, o indica por qué se ha omitido el registro.

Si el disco está lleno, consulta **Qué ocupa el espacio** al final de la página. Lo que más ocupa aparece primero.

Abre **Sistema → Estado del servidor**, justo encima de **Diagnóstico**. Solo la ven las personas
que tienen **Gestionar copias de seguridad, actualizaciones y certificados**.

La página vuelve a leer el servidor más o menos cada 15 segundos, así que puedes dejarla abierta.
Estas lecturas automáticas no cuentan como actividad, así que tener la página abierta no mantiene
tu sesión iniciada.

En un servidor sustituido solo ves Reloj, Espacio en disco y Red, sin pestañas. Puedes reiniciar un servidor sustituido. No ofrece **Liberar** ni permite cambiar la red wifi.

## Consulta el registro del servidor {#diagnostics}

Abre **Sistema → Diagnóstico**. La lista muestra avisos y errores al abrirse, con las horas de la
zona horaria del local. Fíjate en la fecha delante de la hora para reconocer las entradas de días
anteriores. Busca por evento, detalle o identificador de solicitud. Puedes omitir los acentos o
escribir parte del identificador. Para reproducir un problema, elige **Activar el registro
detallado**. Justo después de reproducirlo, elige **Todos los niveles (últimos 5 minutos)**.

En **Informes de problemas**, pulsa **Actualizar informes** para ver los nuevos informes de las cajas y del panel. Abre un informe para leer la descripción, desplegar **Detalles técnicos** o pulsar **Descargar informe**. **Eliminar…** borra el informe del servidor cuando confirmas. El servidor añade un informe propio cuando no puede leer por completo una respuesta de la AEAT.

Si eres administrador, lee las descripciones del personal en **Descripciones de problemas
pendientes de revisión**. Elige **Enviar descripción** para compartirla con Waitron Cloud o
**Descartar descripción** para borrarla del servidor. Pulsa **Actualizar descripciones** para
comprobar si hay nuevas solicitudes.

## Lee las filas {#rows}

Las filas sin punto no indican ningún problema.

- **Verde** significa que la parte está bien.
- **Ámbar** significa que algo necesita atención o está sin configurar.
- **Rojo** significa que algo no se puede guardar o cobrar: el disco está lleno, la hora del
  servidor es tan incorrecta que no se puede registrar una venta, o los cobros esperan a que se
  confirme la hora del servidor. Cualquiera de ellos pone también en rojo **Ventas**.

Cada fila muestra los avisos de esa parte. Las filas **Copias de seguridad**, **Servidor de reserva**,
**Impresoras** y **Lectores de tarjetas** tienen un botón **Ir a …**, como **Ir a Copias de seguridad**,
que abre su propia página si tienes acceso y la fila está en ámbar, en rojo o marcada como **No necesario**. Un aviso que tiene su propia página añade un botón
para esa página. Los avisos que no corresponden a ninguna fila se cuentan encima de las pestañas, junto a
**Ver todos los avisos**.

En **Hacienda**, selecciona **caso** donde aparezca en una incidencia o en el resumen de un solo
caso abierto. El caso se abre sobre [Remisión a la AEAT](fiscal-filing.md#cases). Puedes abrirlo en
otra pestaña si haces clic mientras pulsas Ctrl o Cmd, o si usas el menú de enlaces del navegador.
Si un motivo o el resumen abarca varios registros, **Ir a Remisión a la AEAT** abre la lista.

Cuando no pasa nada, cada fila dice:

- **Ventas**: **Se registran con normalidad**, con la hora en **Última venta**.
- **Hacienda**: **Se envían con normalidad**, y cuándo aceptó Hacienda registros del servidor por
  última vez (la hora, según el reloj del servidor, en que el servidor empezó esa ronda de envío). Un
  servidor que no envía registros a Hacienda lo dice.
  Antes de tu primera venta real, puedes ver **Todavía no hay nada que enviar**.
  En Demostración y Preparación verás **Las ventas de práctica no se envían**.
- **Copias de seguridad** muestra la hora de la copia más reciente entre las programadas y la copia en directo.
  Si una copia se retrasa, verás el aviso aunque otra esté al día.
  Abre [Copias de seguridad](backups.md) para ver los detalles.
- **Servidor de reserva** muestra la copia en el servidor de reserva cuando hay uno emparejado.
  En ese caso, **Copias de seguridad** solo muestra las copias programadas.
  Muestra el retraso medido en segundos y cuándo se recibió la
  última copia. Deja ambos servidores encendidos cuando veas **Recibiendo los últimos cambios** o
  **Reconstruyendo la copia**.
  Si ves **El servidor no puede saber cuándo se hizo la copia**, abre la página **Servidores** para comprobar el par.
  Al cambiar, primero se pone al día la copia de este servidor de reserva. La campana avisa si hay cambios pendientes durante más de un minuto o no se puede contactar con el servidor de reserva durante dos minutos.
- **Impresoras**: **Sin problemas**, y los nombres de las impresoras configuradas.
  Aquí y en la campana verás el nombre de la estación si un plato enviado en las últimas 24 horas no tiene ticket impreso y la estación no tiene impresora ni pantalla de estación en uso.
- **Lectores de tarjetas**: **Sin problemas**, y los nombres de los lectores configurados. Un
  lector que su proveedor de tarjetas da como sin conexión aparece aquí, como **«Barra» está sin
  conexión.** Mientras la campana o esta página están abiertas, el servidor pregunta al proveedor como
  mucho cada cinco minutos, así que puede aparecer con unos minutos de retraso. Esta fila no aparece
  cuando los pagos con tarjeta están desactivados.
  Si solo usas datáfonos independientes, verás sus nombres sin punto.
- **Reloj** indica si el servidor está sincronizado con la hora de internet. Si el servidor de reserva discrepa, o un dispositivo mientras el servidor no mantiene su hora por internet, compara ambos relojes antes de elegir cuál corregir.
- **Espacio en disco**: cuánto espacio queda libre del total, y cuánto ocupan tus datos,
  las copias guardadas en el servidor, los registros de actividad y todo lo demás. **Todo lo demás**
  incluye unos 8 MB que el servidor guarda en reserva para poder arrancar y quitar, con el disco
  lleno, lo que ya no necesita. Tras un arranque que usó ese espacio, las cajas siguen paradas
  hasta que quedan libres unos 24 MB y el servidor ha vuelto a apartar los 8 MB.
  Si ves **Disco sin bloquear**, quien robe el disco podrá leer todo lo que hay en él.

Si no usas impresoras o lectores de tarjetas, elige **Marcar como no necesario** en la fila vacía para quitar el punto ámbar. Elige **Marcar como necesario** para recuperarlo.

Consulta **Versión de Waitron** para ver cuándo terminó el intento y si el servidor
instaló la versión ofrecida o volvió a la anterior.
Si recibes un correo sobre una actualización revertida,
abre **Sistema → Estado del servidor → Actualizaciones** y consulta esta fila.

Si una actualización espera una copia, comprueba la versión y la hora de la última copia
confirmada fuera de este servidor. Si solo ves la versión, se desconoce la hora de la copia.
Elige **Ir a Copias de seguridad** para revisar el almacenamiento.
Una copia nueva por sí sola no quita el aviso. Se refiere al último intento de actualización.

Si la actualización no puede esperar, elige **Actualizar sin una copia nueva**. Comprueba la
versión y el horario antes de pulsar **Permitir la actualización**. Si el servidor se estropea
durante la instalación, podrías perder las ventas posteriores a la última copia fuera del
servidor. El permiso solo vale para esa versión.
El servidor intenta antes hacer una copia. Si desactivas la instalación automática o borras
el horario, también se retira el permiso.
Para retirarlo antes de que empiece la
instalación, elige **Esperar a una copia**.

Después de que falle un envío a Hacienda, la fila **Hacienda** dice cuántos registros esperan, y si
el servidor los reintenta solo o al menos uno está retenido. También dice **Sin enviar desde**
y cuándo se hizo el más antiguo.

Si no se han podido cargar los avisos, la página sigue mostrando todas las filas, aunque una parte
puede parecer bien sin estarlo; pulsa **Reintentar** para cargarlos. Si algunas comprobaciones no
se han podido hacer, la página avisa de que puede no mostrar todos los problemas.

## Configura el horario nocturno de actualización {#automatic-upgrades}

En **Sistema → Estado del servidor → Actualizaciones**, **Actualizaciones automáticas** indica si están activadas y en qué horario. Elige **Cambiar**. Introduce las horas
de inicio y fin en la hora local del establecimiento, con al menos 60 minutos entre ambas. La
hora de fin puede ser después de medianoche.

**Permitir la instalación automática** está activado de forma predeterminada. Mientras lo esté, el
servidor instala las versiones nuevas por sí solo durante ese horario, pero solo si nadie ha vendido
ni pagado en los últimos diez minutos y no hay ninguna cuenta abierta. Si hay copias de seguridad
configuradas fuera del servidor, primero comprueba que haya una al día. Si no puede confirmarlo,
normalmente mantiene su versión y vuelve a intentarlo la noche siguiente. Si Waitron no
arranca y el servidor muestra la página de recuperación, sigue esperando a ese horario,
pero normalmente no espera a que se cierren las cuentas ni a que haya una copia de seguridad al día.

Si hay un servidor de reserva, este instala primero la versión nueva. El principal sigue vendiendo y
la instala por la noche, cuando el de reserva ya la tiene. Si uno de los dos servidores
muestra la página de recuperación, la versión reparada no se instala sola. Si el servidor de reserva falla en los pocos
minutos en que el principal cambia de versión, puede que por la mañana el principal siga esperándolo y no
venda. A los diez minutos, el servidor principal envía un correo a los encargados y administradores, si el restaurante tiene su propio servidor de correo.
Si es un restaurante real conectado a Waitron Cloud, Cloud también envía un correo al propietario de la
cuenta de Cloud cuando han pasado al menos dos horas desde el último contacto con el servidor.
El servidor principal vuelve a vender por sí solo cuando el de reserva responde que no ha tomado el relevo. Si el de reserva está apagado, la
página del principal permite a un administrador elegir
[**Tomar el relevo como servidor principal**](servers.md#carry-on).

La campana avisa a los encargados y administradores cuando una actualización no ha
terminado y el servidor ha vuelto a la versión anterior, cuando el servidor de reserva no se ha podido actualizar, cuando una actualización automática ha
instalado una versión nueva que al principio no arrancó bien, cuando no se ha instalado una versión
nueva porque no se ha podido confirmar que haya una copia de seguridad al día fuera del servidor,
o cuando una versión nueva lleva más
de 14 días esperando.

Para pausar la instalación y conservar el horario, desactiva **Permitir la instalación automática**
y elige **Guardar**. Para omitir la instalación de actualizaciones ofrecidas, borra ambas horas y
guarda. Elige **Cancelar** para conservar los ajustes guardados.

## Actualiza el sistema del servidor {#box-system}

El sistema en el que funciona Waitron necesita correcciones de seguridad de vez en cuando. Abre **Sistema → Estado del servidor → Actualizaciones**. La fila **Sistema del servidor** solo aparece mientras hay una actualización, o el resultado de una, que mostrar.

Elige **Preparar actualización**. El servidor descarga las correcciones y las instala en una segunda copia de su sistema, mientras las cajas siguen vendiendo. Cuando la fila indique **La actualización está lista**, elige **Actualizar y reiniciar**. La página lo pregunta antes: elige **Actualizar y reiniciar** para seguir o **Parar** para dejarlo.

Ninguna caja puede vender hasta que el servidor vuelva a arrancar. Después, el servidor comprueba la actualización, durante diez minutos como máximo. Mientras tanto, las cajas pueden vender, y **Reiniciar el servidor** y **Apagar este servidor** aparecen en gris hasta que termina. Si la actualización no funciona, el servidor vuelve al sistema que tenía antes, así que puede reiniciarse dos veces. Si el servidor se bloquea, apágalo y vuelve a encenderlo: arrancará con el sistema que tenía antes. La fila indica si la actualización ha funcionado.

Si la fila indica que el disco se abrió con la clave maestra, apaga el servidor y vuelve a encenderlo. Cuando arranque sin pedir la clave maestra, elige otra vez **Preparar actualización**.

Los encargados y administradores pueden preparar e instalar la actualización, y la campana les avisa cuando hay una.

Si hay un servidor de reserva, este actualiza su propio sistema por sí solo entre las 03:00 y las 05:00, hora local, aunque las actualizaciones automáticas estén desactivadas. Solo lo hace mientras los dos servidores están encendidos. Solo se reinicia el de reserva. Las impresoras conectadas a él esperan hasta que vuelve a arrancar. Si su nuevo sistema no arranca bien, el de reserva vuelve al que tenía antes y solo lo intenta de nuevo cuando se ha instalado en él una versión nueva de Waitron. La campana avisa cuando al sistema del servidor de reserva le faltan correcciones de seguridad.

## Consultar la red {#network}

Cuando tu servidor puede informar de su red, **Red** muestra la conexión por cable y su dirección,
el nombre de la Wi-Fi actual y el de la Wi-Fi guardada. Pulsa **Conectar a una Wi-Fi**, elige tu red,
introduce su contraseña y pulsa **Conectar**. Las redes con seguridad no compatible aparecen,
pero no se pueden seleccionar.

Cambiar la Wi-Fi puede desconectar esta página. Si no tienes conexión por cable, ten a mano un
cable de red o la pantalla local del servidor para volver a conectarte. Introduce contraseñas
solo desde el panel HTTPS en la dirección del propio servidor.

Que el servidor acepte la solicitud no confirma el cambio. **Último cambio** indica qué ha
pasado con la conexión en uso; la copia de arranque se indica por separado. Una copia pendiente
o fallida no garantiza Wi-Fi en el próximo arranque. La tarjeta se actualiza aproximadamente
cada minuto, por lo que el resultado puede tardar un par de minutos en aparecer. Si se desconoce
el resultado de la solicitud, consulta **Último cambio** antes de reintentar. Si no se ha podido
cargar la red, pulsa **Reintentar**. Si falta la tarjeta, vuelve a abrir **Estado del servidor**.

Para eliminar la red guardada, pulsa **Olvidar la Wi-Fi guardada** y comprueba el nombre en
la confirmación. **Parar** la conserva; **Olvidar la Wi-Fi guardada** pide al servidor que la
elimine. Para volver a usarla, busca la red e introduce su contraseña de nuevo.

## Vuelve a intentar los registros que esperan {#retry-now}

Después de un envío fallido, el servidor hace una pausa. Si quedan registros pendientes y el servidor tiene el certificado, pulsa **Reintentar ahora** en la fila **Hacienda** para saltarte la pausa.

Después de pulsarlo, la fila dice cuántos registros se volverán a intentar. Puede que no salgan
enseguida: Hacienda pide una espera entre dos envíos, y los registros se intentan cuando permite el
siguiente envío, salvo que un lote completo de 1.000 registros puede salir enseguida. Si el servidor
sigue sin poder conectar con Hacienda, vuelven a esperar.

Sin el certificado, la fila explica por qué el servidor no puede enviar los registros. Instala el certificado en **Ajustes del local → Negocio**. El servidor lo vuelve a intentar en cinco minutos como mucho.

## Recupera una identidad de facturación en conflicto {#invoice-conflict}

Si este servidor deja de emitir facturas porque su identidad entra en conflicto con una respuesta
de envío o una consulta a Hacienda, mantén desconectado cualquier servidor antiguo o copiado. Una identidad nueva no impide
que otra máquina siga vendiendo.

Abre `/recovery/fiscal-conflict` en este servidor mediante HTTPS. Necesitas la clave
maestra actual del local; iniciar sesión en el panel no sustituye esa clave. Escríbela en **Clave
maestra**, o elige **Elegir el PDF del paquete de recuperación** y el paquete que la tiene, o escanea
su código QR de la clave maestra con **Escanear el paquete de recuperación**, y después
elige **Consultar conflicto** para ver la factura y la identidad afectadas. Confirma que has desconectado
el servidor antiguo o copiado y que nadie más lo está recuperando, y elige **Comparar relojes**. Si el
servidor no puede comprobar su hora por internet, la página muestra la hora del servidor y la de este
dispositivo: comprueba que las dos son correctas y elige **Confirmar la hora**.

Si no hay un minuto disponible, espera la cuenta atrás. La página vuelve a comprobarlo cada cinco
segundos. Cuando termine la espera, compara los relojes otra vez. Si el servidor no puede comprobar
su hora por internet, la página te pide confirmar la hora otra vez: elige **Confirmar la hora**.
Comprueba la identidad elegida y pulsa **Cambiar identidad**. La cuenta atrás nunca la cambia por
ti. Se conservan tus pedidos, pagos e historial. Los resultados de envío y las incidencias existentes no cambian. Una factura
encontrada al consultar Hacienda puede no estar en el historial de este servidor.

Si se pierde la respuesta, la página consulta el resultado del mismo intento. Un resultado sin
confirmar no significa que la identidad haya cambiado. Usa **Consultar conflicto** para volver a
comprobarlo con la clave actual. Elige **Iniciar otro intento** solo cuando la página lo ofrezca;
escribe la clave otra vez y repite la comparación de relojes. **Detener** borra la clave y tus
confirmaciones y detiene las comprobaciones de esta página. No puede deshacer un cambio ya
confirmado en el servidor: si detuviste la página mientras lo enviaba, ábrela otra vez para consultar
el resultado.

## Libera espacio en el servidor {#free-space}

El botón **Liberar** de la fila **Espacio en disco** muestra cuánto puede liberar antes de que lo
pulses, por ejemplo **Liberar 120 MB**. Si apenas queda espacio que liberar, el botón desaparece. Si el disco está casi lleno o lleno y las copias ocupan espacio, puedes abrir **Copias de seguridad** desde esta fila.

**Liberar** solo borra archivos que el servidor ya no necesita:

- informes de fallos de hace más de una semana
- registros de actividad anteriores a los dos más recientes
- lo que dejó una copia de seguridad que se interrumpió a medias

Nunca toca las ventas, los ajustes ni tus copias de seguridad. Cuando termina, la página dice
cuánto ha liberado.

Mientras se está haciendo una copia de seguridad, **Liberar** no toca la carpeta de trabajo de las
copias, ni siquiera lo que dejó en ella una copia interrumpida, y la página dice que esos archivos
no se cuentan.

Los tamaños bajo **Espacio en disco** muestran qué está llenando el disco. En **Copias de
seguridad**, abre la página **Copia programada** para elegir cuántas copias conservar. Sal sin cambiar los ajustes para parar.
Conserva la base de datos, la clave de cifrado de copias y las copias guardadas.

Antes de cada copia de seguridad, si falta espacio en el disco, el servidor puede borrar sus copias
más antiguas de ese disco para hacer sitio. Nunca borra la copia más reciente de una carpeta, una
copia anterior a la última restauración o puesta en marcha desde cero del servidor, ni una copia en
almacenamiento fuera del servidor. Si aun así no basta, la copia no se hace y la campana dice cuánto espacio necesita. Mientras
las copias están activadas, el servidor también borra sus copias más antiguas de ese disco, con los mismos
límites, cuando al disco le quedan menos de unos 2 GB libres, hasta tener unos 2,5 GB libres. Si
el servidor arranca con el disco lleno, puede borrarlas de la misma forma para tener sitio para
arrancar y, una vez en marcha, te avisa en la campana y por [correo](box-status.md#emails), igual
que en los demás casos.

La fecha de una copia de seguridad sale del reloj del servidor cuando se hizo. Por eso, durante un
tiempo después de que el servidor [ponga su propio reloj en hora](box-status.md#clock-own-device), cuando
el servidor borra copias antiguas conserva las más recientes de las copias hechas antes del cambio,
tantas como conserva de las demás, además de las que conserva como siempre; y cuando hace sitio,
borra las últimas las copias hechas antes del cambio. Esto dura tantos días como se
conservan las copias, y solo cubre los cambios que hizo el propio servidor, no uno que hiciera su
servicio de hora.

Esta página no puede borrar otros archivos ni trasladar tus datos a un disco mayor.

Si la campana indica que no se ha guardado la última copia por falta de espacio en el disco, abre **Estado del servidor → Servidor** y revisa **Espacio en disco**.
Pulsa **Liberar** si está disponible, o sal sin pulsarlo para no hacer la limpieza. Liberar espacio
no inicia una copia. Si no basta, **Liberar** no puede borrar otros archivos por ti; conserva la
base de datos, la clave de cifrado de copias y las copias guardadas.

## Cuando el servidor no tiene espacio {#out-of-space}

Cuando el disco está lleno, los dispositivos TPV muestran **Disco lleno.
Waitron no puede funcionar.** En Estado del servidor, **Vender → Ventas** y **Servidor → Espacio en disco** se ponen
en rojo.

Si ves la ventana roja en el panel, pulsa **Abrir Estado del servidor**. Si ves **Iniciar sesión
como encargado**, úsalo para abrir el inicio de sesión del encargado. También puedes abrir
**Comprobar pagos con tarjeta** durante la parada: abre primero Estado del servidor y elígelo en el menú.

Pulsa **Liberar** para liberar espacio. En cuanto hay espacio suficiente, las cajas vuelven a
poder guardar por sí solos; no hace falta reiniciar nada.

Después de pulsar **Liberar**, esta página y la campana de avisos del mismo panel vuelven a leer
el servidor en ese momento. Una campana abierta en otro ordenador se pone al día en un minuto, más o
menos.

Si **Liberar** no libera bastante, sigue la línea de la pestaña **Servidor** sobre cómo ganar más
espacio.

Si **Configurar conexión segura** avisa del espacio en disco, libera espacio primero.
Elige **Comprobar de nuevo** en esa página para volver a leer el espacio y sigue sus instrucciones de conexión.
Reinstalar deja el servidor como nuevo y pierde su contenido salvo que restaures una copia de seguridad.

## Reinicia el servidor {#restart}

Abre la pestaña **Servidor**. **Reiniciar el servidor** reinicia Waitron en el servidor sin apagarlo. Ninguna caja
puede vender hasta que Waitron vuelva a arrancar, así que la página lo pregunta antes: elige
**Reiniciar** para seguir o **Parar** para dejarlo. Úsalo cuando una alerta lo indique. La página
se pone al día sola cuando vuelve el servidor.

Los encargados y administradores pueden reiniciar el servidor.

Si llega un pedido o un cobro mientras Waitron se detiene para una actualización
nocturna, espera a que vuelva a arrancar con la versión anterior.

## Pon la hora desde tu propio dispositivo {#clock-own-device}

Con **Gestionar servidores** (Admin de forma predeterminada), puedes ajustar la hora desde tu propio dispositivo o aprobar el ajuste en una caja. El personal puede seguir confirmándola desde una caja mientras el arranque espera.

Si el reloj marca una fecha anterior al 28 de octubre de 2024, las cajas muestran
**No se pueden registrar ventas: la hora del servidor es incorrecta**, y la campana también lo dice,
con la fecha que marca el reloj del servidor. Entonces nada puede confirmar la hora.
La salida es poner la hora bien. Si el [servicio de hora](box-status.md#clock-service) del servidor
funciona, corrige la hora en cuanto contacta con un servidor de hora por internet; mientras tanto, o
si el servicio no funciona, usa **Comprobar con la hora de este dispositivo** en la fila **Reloj**,
o pon la hora desde una caja durante el [arranque](box-status.md#clock-at-start). Si tu cuenta no tiene
**Gestionar servidores**, elige **Iniciar sesión como administrador**. Esto cierra primero tu sesión.
La comprobación abre un diálogo con la hora del servidor y la de tu dispositivo.

- Cuando están más separadas y el servidor puede poner su reloj en hora, el diálogo pregunta **El
  reloj del servidor marca … Tu dispositivo marca … ¿Usar la hora de tu dispositivo?** Pulsa **Usar
  esta hora**, y el servidor pone su reloj a la hora de tu dispositivo y los cobros se reanudan. El
  diálogo dice **El servidor ya está en hora.** El servidor solo puede poner su reloj en hora mientras
  no se pone en hora por internet.
- Si no, dice **El servidor no ha podido comprobar que su hora está a menos de un minuto de la de tu
  dispositivo.** y solo ofrece **Cerrar**. Por el tiempo que tarda la
  respuesta, dos horas separadas por algo menos de un minuto también pueden recibir este mensaje.
  Mientras los cobros [esperan la hora del servidor](box-status.md#clock-waiting) y no responde la
  parte del servidor que lee su hora de internet, dice en cambio que la hora del servidor no se puede
  corregir hasta que esa parte responda.

Poner la hora puede cerrar tu sesión en el panel de gestión. Cuando el reloj se mueve más de media
hora, en cualquier sentido, termina toda sesión del panel que se estaba usando justo antes, así que
el diálogo añade **Vuelve a iniciar sesión para seguir.** Un paso menor hacia delante acorta, en lo
que mide el paso, el tiempo que una sesión del panel puede quedarse sin usar antes de terminar; un
paso menor hacia atrás no termina ninguna sesión. La sesión en los dispositivos TPV sigue abierta.

Si el servidor se niega a poner su reloj en hora, el diálogo dice por qué encima de sus botones. Por
ejemplo, cuando la parte del servidor que pone su reloj en hora no responde, dice **Este servidor no
puede poner su propio reloj en hora: la parte del servidor que lo hace no responde. Si el servidor
tiene conexión a internet, puede que su servicio de hora aún corrija el reloj por sí solo.** Cuando
el reloj del servidor ha cambiado mientras lo comprobabas, o el servidor no había terminado de
guardar su último cambio de hora, cierra el diálogo y vuelve a comprobarlo.

El servidor da por buena la hora de tu dispositivo, así que comprueba antes que tu móvil u ordenador
tiene la hora bien. Por la misma razón, nunca funciona desde la pantalla del propio servidor: ahí la
hora del dispositivo es la del servidor, y el servidor lo rechaza con **Esta pantalla es la del propio
servidor, así que su reloj es el del servidor.**

Cada vez que el servidor pone su reloj en hora, sea quien sea o lo que sea que lo puso, la campana
tiene un aviso que lo dice, con la hora de antes y la de después y cuánto se movió el reloj, por
ejemplo **El reloj del servidor se puso con la hora del dispositivo de Ana: adelantado 2 días y 3
horas, de 2026-10-21 18:40 a 2026-10-23 21:40.**, y el servidor envía un
[correo](box-status.md#emails) a las personas que tienen **Gestionar copias de seguridad, actualizaciones y certificados**. Si el servidor intenta poner su
reloj en hora y no puede confirmar el cambio, el aviso muestra la hora de antes y la de después
del intento. Si el servidor no puede anotar el cambio en ese momento (por ejemplo, con el disco
lleno) y se reinicia antes de poder hacerlo, ese cambio no tiene aviso ni correo.

## Justo después de un arranque {#clock-at-start}

Cuando el servidor arranca con su hora en duda y no puede confirmarla por sí mismo,
un empleado puede poner o confirmar la hora desde una caja, para que el local no tenga que esperar
a un administrador. Un reinicio del servidor cuenta como arranque, sea tras un corte de luz, una
actualización, **Reiniciar el servidor** o a mano.

Aquí se llama arranque al tiempo que va desde que el servidor arranca hasta que el reloj deja de
parar los cobros. En el medio minuto siguiente al arranque, más o menos, cuando el servidor ha
visto que no puede confirmar su hora por sí mismo, cada dispositivo TPV con la sesión iniciada
fuera de las páginas de fichaje y de asistencia termina su línea roja de la hora con **Comprobar
la hora**. Si el reloj del servidor
marca una fecha anterior al 28 de octubre de 2024 o el servidor no envía registros a Hacienda,
el dispositivo TPV muestra el botón en su siguiente consulta, en unos 15 segundos. Cualquier
empleado con la sesión iniciada puede pulsarlo. La [guía de Avisos del Punto de venta](till-notices.md#notices)
explica qué muestra el diálogo y qué hace cada botón.

La caja envía su propia hora. Cuando está a más de un minuto de la del servidor, **Este dispositivo**
pone el reloj del servidor a esa hora, y **El servidor** mantiene el reloj del servidor sea cual sea la
hora de la caja mientras el servidor espera a que se confirme su hora y los cobros no
están parados además porque el reloj marca una fecha
anterior al 28 de octubre de 2024; si no, **El servidor** pide a la persona que corrija la hora de
la caja. Cuando está a menos de un minuto, **Sí** mantiene el reloj del servidor. Cuando el servidor pone su reloj en hora, la campana y el
correo nombran al empleado y a la caja. Cuando se usa la hora de la caja, las lecturas de otros
dispositivos no lo impiden.

El arranque termina en cuanto el servidor ve que el reloj ya no para los cobros. Desde entonces, en cuanto
internet ha confirmado la hora del servidor, un empleado ya no puede poner la hora desde una caja, hasta que su reloj salte, o Hacienda rechace una venta por tener fecha futura, y vuelva a esperar su
hora.

## Cuando los cobros esperan la hora del servidor {#clock-waiting}

Al arrancar, **Reloj** indica **No se puede cobrar hasta que se confirme la hora del servidor**.
Ves la fecha y la hora del servidor y cuántos dispositivos coinciden. La campana también te avisa.
Los pedidos siguen llegando a la estación.

Si el reloj se adelanta o se atrasa más de un minuto sin estar sincronizado por internet,
también ves **El reloj del servidor ha saltado**. Puedes confirmar la hora de las mismas maneras.

Si Hacienda rechaza una venta con fecha futura mientras el reloj no está sincronizado, ves
**Hacienda ha rechazado una venta por su hora**. No basta con que los dispositivos coincidan.
Confirma o corrige la hora aquí o usa **Comprobar la hora** en una caja.

Cuando un nuevo productor del software necesita una nueva instalación fiscal, ves la fecha y la
hora del servidor sin el número de dispositivos. Tampoco basta con que coincidan en este caso.

El servidor confirma su hora por sí solo en cuanto su [servicio de hora](box-status.md#clock-service)
contacta con un servidor de hora por internet, o, salvo si espera por una venta
rechazada o por una nueva instalación fiscal, en cuanto dos dispositivos TPV conectados coinciden con su reloj, aunque
estén en la pantalla de inicio de sesión.

Con **Gestionar servidores** puedes confirmarla antes en esta página.

- Si la fecha y la hora que muestra la fila **Reloj** son correctas, pulsa **La fecha y la hora son
  correctas**.
- O pulsa **Comprobar con la hora de este dispositivo**. Si tu dispositivo está a menos de un minuto
  del servidor, eso confirma la hora del servidor. Si la diferencia es mayor y el servidor puede poner su
  reloj en hora, el diálogo ofrece **Usar esta hora**, que pone el reloj del servidor a la hora de tu
  dispositivo y la confirma.

Mientras no responda la parte del servidor que lee su hora de internet, la fila **Reloj** lo dice.
El servidor espera entonces así en cada arranque, y su hora se puede confirmar, pero no corregir,
hasta que esa parte responda.

## El servicio de hora del servidor {#clock-service}

Cuando el servidor puede consultar el servicio de hora, ves **Sincronizado con la hora de internet** o **No sincronizado con la hora de internet**. Si el servicio no responde, la fila dice **El servidor no puede saber si su reloj está sincronizado**.

Cuando el servicio no mantiene el reloj en hora, la campana avisa a las personas que tienen **Gestionar copias de seguridad, actualizaciones y certificados**. El aviso llega solo por la campana, no por correo, y dice por qué:

- **El servicio de hora del servidor está desactivado, así que nada mantiene su reloj en hora.**
- **El servicio de hora del servidor está activado pero no funciona, así que nada mantiene su reloj
  en hora.**
- **El servicio de hora del servidor no ha contactado con ningún servidor de hora, así que su reloj
  puede desviarse.** Comprueba que el servidor tiene conexión a internet.
- **Este servidor no puede ver ni controlar su servicio de hora: la parte del servidor que lo hace no
  responde. Si el servidor tiene conexión a internet, puede que su servicio de hora aún mantenga el
  reloj en hora por sí solo.** Solo lo dice el servidor de un local en funcionamiento; un portátil o
  un servidor de pruebas no dice nada.

Mientras la parte del servidor que pone su reloj en hora no responde, el servidor solo puede
confirmar una hora que ya es correcta.

## Dispositivos como testigos de la hora {#clock-witnesses}

Un servidor no puede saber por sí solo que su reloj está mal, así que lo compara con otros relojes.
Los dispositivos TPV envían su propia hora al servidor cada 15
segundos, más o menos, mientras hay alguien con la sesión iniciada en ellos o mientras muestran la
pantalla de inicio de sesión. Las pantallas de estación no envían la suya. Un dispositivo TPV que funciona en el propio servidor no cuenta, y los dispositivos con una misma dirección de red cuentan
como uno.

Mientras el servicio de hora del servidor mantiene su reloj en hora por internet, el servidor se fía
de su propio reloj: un dispositivo TPV con la sesión iniciada que se aleja de él más de un minuto
muestra **La hora de este dispositivo es incorrecta**, y la
campana no avisa por la hora de los dispositivos.

Si no, cuando dos o más dispositivos coinciden entre sí en que el reloj del servidor va desviado más de un
minuto, la campana avisa a las personas que tienen **Gestionar copias de seguridad, actualizaciones y certificados**: **2 dispositivos coinciden en que marcan 2026-10-23 21:40, pero el servidor marca 2026-10-23
21:10. Comprueba la fecha y la hora del servidor en Estado del servidor.** El personal de las cajas
no ve nada de esto.

Los dispositivos nunca ponen la hora
del servidor por sí solos.

## Correos sobre el servidor {#emails}

El servidor envía un correo a todas las personas que tienen **Gestionar copias de seguridad, actualizaciones y certificados** y tienen dirección de
correo cuando:

- puede que falten facturas en la Agencia Tributaria. Necesitas tu propio servidor de correo para
  este aviso. Si el servidor se reinicia, puedes volver a recibir el aviso o perder uno pendiente
  de envío;
- a su disco le quedan unos 2 GB libres o menos, después de borrar las copias antiguas que puede;
- su disco está lleno, así que no se puede guardar nada;
- su reloj marca una fecha anterior al 28 de octubre de 2024, así que no se puede registrar ninguna
  venta;
- el servidor principal lleva diez minutos, al arrancar, esperando una respuesta del servidor de
  reserva, así que no hace ventas ([por qué espera](servers.md#waiting)). Necesitas tu propio servidor
  de correo para este aviso. Lo vuelve a intentar cada minuto hasta que el correo sale o termina la
  espera. Si se reinicia mientras espera, puedes volver a recibirlo;
- puso su propio reloj en hora, o lo intentó y no pudo confirmar que el cambio se aplicara;
- borró copias de seguridad antiguas para hacer sitio;
- no se hizo una copia de seguridad por falta de espacio;
- una copia programada en un sitio se retrasa y la última correcta en ese sitio tiene más de dos
  días. Tras un día con el servidor encendido, puedes recibir el correo aunque no se haya
  registrado ningún fallo. Si nunca se ha guardado una copia allí, los dos días cuentan desde el
  primer fallo. Recibes otro correo cuando se guarda una copia allí. Para la copia en directo o la
  del servidor de reserva, recibes un aviso si el problema persiste y otro cuando la copia se pone
  al día.

Cuando alguien [descarga una copia de seguridad](backups.md#download), el servidor también envía un
correo a todos los administradores que tengan dirección de correo.

Cada persona recibe un correo por problema, en su propio idioma, o en el del local si no ha
elegido ninguno. Si no se puede enviar, porque el servidor no tiene internet o el servidor de
correo lo rechaza (por ejemplo, porque los ajustes del servidor de correo tienen una contraseña
equivocada), el servidor lo vuelve a intentar al cabo de un minuto y después con esperas cada vez
más largas, durante un día como mucho. Así, el correo llega en cuanto se arregla la conexión o
los ajustes, si es dentro de ese día. Si la conexión se corta después de entregar el correo al
servidor de correo, el servidor no puede saber si salió y no lo vuelve a enviar.
Si el problema termina antes, por ejemplo porque se puso bien la hora, el servidor deja de
intentarlo y no envía nada. Si se
borraron copias, el servidor lo sigue intentando mientras su aviso esté abierto en la campana,
durante un día como mucho. El correo de disco lleno no se puede guardar con el disco lleno, así
que el servidor lo envía en el acto y lo vuelve a intentar cada minuto mientras el disco siga
lleno; los demás correos, salvo el de la espera al servidor de reserva, esperan a que vuelva a haber
espacio. Un disco lleno al que solo
se le libera parte del espacio sigue casi sin espacio, así que quien no recibió el correo de
disco lleno recibe en su lugar el de poco espacio. Un reinicio mientras el disco o la
hora siguen con problemas, o mientras sigue sin haber espacio para una copia, puede enviar el mismo
correo otra vez. Un servidor
conectado a Cloud y sin servidor de correo propio puede enviar alertas por falta de espacio, copias de
seguridad, actualizaciones revertidas y correcciones del reloj.
Añade tu propio servidor de correo en **Sistema → Correo** para recibir alertas por facturas que
puedan faltar en la Agencia Tributaria, por disco lleno, por un reloj inutilizable o porque el servidor
principal espera al de reserva.

Cada vez que el servidor pone su reloj en hora envía su propio correo, aunque lo vuelva a poner en
hora antes de un minuto, lo que marca como resuelto el aviso del primer cambio. Cuando el aviso de
un cambio está resuelto, el servidor deja de intentar enviar su correo a un encargado cuya dirección
rechazó del todo después el servidor de correo, y un reinicio en el minuto antes de que el correo
quede en cola lo pierde. El aviso en sí
sigue en la página **Avisos**, en **Resueltos**.

Un servidor cuyo reloj marca una fecha anterior al 28 de octubre de 2024 normalmente no puede enviar
su correo: con una fecha tan temprana no puede comprobar el certificado del servidor de correo.

## Cuando no coincide un importe de tarjeta {#card-amount-mismatch}

Si no coincide un importe de tarjeta, lee las dos cifras de la alerta antes de volver a cobrar:
lo que solicitó Waitron y lo que indicó el proveedor de pagos. Comprueba el cobro en el panel del
proveedor.

## Pasar a En vivo desde Preparación {#go-live}

Un servidor de preparación pasa a En vivo desde la página **Pasar a En vivo**, no desde Estado del servidor. Sigue [Pasar a ventas reales](going-live.md). Si el servidor no tiene conexión a internet o le falta espacio, el botón de esa página abre Estado del servidor, donde puedes [comprobar la red](box-status.md#network) o [liberar espacio](box-status.md#free-space).

## Apagar este servidor {#shutdown}

En un servidor principal sin servidor de reserva y que no envía copias a Waitron Cloud, puedes apagarlo si las copias de seguridad están activadas y tienes al menos un destino guardado. Si tienes una clave de copia numerada y no hay ajustes de copia guardados, puedes descargar la copia. Abre **Estado del servidor → Servidor** y elige **Apagar este servidor**. Introduce tu contraseña de administrador cuando se te pida. Si necesitas una contraseña, créala primero en **Configuración de la cuenta**. Pide a las personas de la lista que fichen la salida antes de continuar. Para imprimir otra copia del paquete de recuperación, que tiene la clave maestra que necesitarás para restaurar, elige **Imprimir el paquete de recuperación** y escribe la clave maestra, si tienes el permiso **Gestionar copias de seguridad, actualizaciones y certificados**.

En un servidor principal con un servidor de reserva vinculado, elige **Transferir al servidor de reserva** para abrir la página **Servidores** y transferir el servicio. Elige **Comprobar y apagar** para pausar las ventas hasta que un administrador vuelva a abrir el servidor principal después de encenderlo de nuevo. Deja ambos servidores encendidos mientras Waitron comprueba la copia final y envía la última actualización al servidor de reserva. Si la comprobación se pausa, lee el motivo y elige **Volver a comprobar**. Mientras el servidor principal esté apagado, el de reserva puede indicar que no consigue conectarse a él.

Waitron pausa el trabajo, guarda una copia completa en cada destino guardado y comprueba todas las copias. Si no tienes un destino guardado, elige **Descargar la copia comprobada**. Si la descarga se detiene, vuelve a elegir **Descargar la copia comprobada**. Comprueba el nombre y el tamaño del archivo en Descargas. Guarda el archivo y la clave maestra donde puedas acceder a ellos desde el siguiente servidor. Elige **He guardado la copia** para confirmarlo. Waitron solicita el apagado del servidor después de la comprobación. Esta página puede perder la conexión. Si ves **Ya puedes apagar el servidor** o el servidor sigue encendido después de que Waitron solicite el apagado, apágalo manualmente. Si falla la comprobación, lee el motivo y elige **Volver a hacer la copia** para guardar una nueva o **Cancelar y reanudar el trabajo** para seguir usando el servidor. Usa **Apagar de todos modos** solo si tienes que apagarlo antes de tener una copia comprobada. Espera a que termine el apagado. Si más adelante necesitas restaurar, quizá tengas que usar una copia anterior.

Si **Estado del servidor** indica un destino, comprueba esa carpeta o ese almacenamiento fuera del servidor. Si fallan varios envíos, **Estado del servidor** indica el primer destino con un fallo en la lista de **Copias de seguridad**. Abre **Copias de seguridad** para ver el resultado de cada envío.

Si este servidor guarda una copia en directo en tu ubicación de la copia de seguridad, déjalo encendido hasta que Waitron confirme que la ubicación de la copia de seguridad recibió la última actualización. Si la comprobación se pausa, comprueba la conexión con la ubicación de la copia de seguridad y elige **Volver a comprobar** para continuar con la misma copia. Si necesitas reiniciar la copia en directo o cambiar sus ajustes, elige **Cancelar y reanudar el trabajo**, abre **Copias de seguridad** y corrige la copia antes de intentar apagar el servidor otra vez.

Si se agota el tiempo de espera al guardar la copia de seguridad completa en almacenamiento fuera del servidor, elige **Seguir esperando** para continuar con la misma copia. Si esa opción ya no está disponible, vuelve a intentar la comprobación para hacer una nueva copia. Deja el servidor encendido mientras Waitron comprueba la copia.

Al volver a arrancar, inicia sesión por HTTPS y elige **Seguir vendiendo en este servidor** para reabrirlo. Elige **Mantenerlo detenido** si otro servidor tomó el relevo.
