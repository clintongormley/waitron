# Recuperar desde una copia

Conserva el paquete de recuperación de cada clave maestra que aún necesiten tus copias de seguridad.

Las copias programadas y la copia en directo usan cada una la carpeta que elijas, sin añadir una carpeta para el local. Elige carpetas distintas para las copias programadas y la copia en directo. Ninguna puede estar dentro de la otra.

Con las copias programadas activadas, elige **Hacer copia ahora** en **Copias de seguridad** para hacer una copia en tus destinos guardados. Consulta el estado en esa página para ver el resultado. Cuenta como una de tus copias guardadas, así que, con un límite de dos, dos copias manuales sustituyen a las anteriores.

Reserva una carpeta para cada copia en directo. Cuando Waitron diga que la carpeta contiene una copia que no puede usar, elige **Cambiar la ubicación** e introduce otra carpeta.

Puedes compartir una carpeta de copias entre servidores: cada servidor elimina solo sus propias copias. Tras una restauración, elige una carpeta nueva si quieres conservar para siempre todas las copias anteriores, porque el servidor restaurado puede eliminarlas pasados 90 días, o antes si cambias cuántas copias guardar o qué antigüedad pueden tener. Waitron deja intactas las copias de otros servidores y los archivos que no reconoce; gestiona esos archivos cuando necesites más espacio.

## Desbloquea tu servidor principal {#disk-unlock}

Si la pantalla del servidor indica **Waitron necesita la clave maestra para arrancar**, escribe la clave maestra de tu paquete de recuperación con el teclado conectado. Puedes separar los grupos con espacios. La pantalla muestra los caracteres mientras escribes. Si la clave es incorrecta, puedes volver a intentarlo de inmediato.

Si ves **Waitron no puede abrir el disco** y no hay un campo para la clave, recupera una copia de seguridad.

Si no se puede crear una clave nueva al preparar el disco, guarda ambas claves.

## Si otro servidor se ha hecho cargo del local {#replaced-box}

El servidor de sustitución es ahora el principal de tu local. Deja este servidor apagado.

Deja apagado el servidor anterior incluso después de confirmar la sustitución en Waitron Cloud. Ambos pueden aceptar ventas hasta que el anterior sepa que lo han sustituido y se detenga. Puede que nunca se detenga por sí solo si sigue sin conexión, tiene un servidor de reserva, lo desvinculas, vinculas el nuevo con un código o alguno usa una versión anterior. Si restauras la misma copia en dos servidores, el primero puede seguir aceptando ventas incluso después de que confirmes la segunda sustitución.

Revisa los pagos antes de volver a cobrar. Un cliente puede haber pagado con el móvil sin que la venta figure en el servidor anterior. El datáfono puede haber cobrado sin que se imprima el recibo. Los cobros en efectivo posteriores a la copia, las facturas sin enviar y las comandas sin imprimir pueden estar solo en el servidor anterior.

Para volver a usar este servidor, guarda la copia de seguridad más reciente del servidor de sustitución y apágalo. Si aparece **Recuperar desde una copia de seguridad**, elige esa opción, vuelve a iniciar sesión e introduce la clave maestra. Este servidor rellena los datos guardados de la ubicación de la copia de seguridad. En un servidor nuevo, ten también a mano los datos de almacenamiento.

Para restaurar desde la línea de comandos, detén el servicio de Waitron y ejecuta el comando de restauración indicado en la sección sobre los comandos del operador (`bin-restore.js`) de la guía de instalación. Usa las credenciales que permiten abrir y autorizar la copia elegida. Vuelve a iniciar el servicio cuando el comando termine correctamente.

Si el comando de restauración se interrumpe, ejecútalo de nuevo antes de iniciar el servicio.

Antes de añadir `--confirm-old-box-gone`, comprueba que el servidor de sustitución está apagado. Un servidor de sustitución activo que no haya subido datos a tu ubicación de la copia de seguridad recientemente puede superar la comprobación.

Si solo tienes una copia anterior al traspaso, perderás todo el trabajo posterior. Antes de restaurar, la configuración pregunta si este es el servidor principal o uno de reserva. Si este servidor conserva un registro del traspaso, la página indica el número del servidor que lo sustituyó. En la línea de comandos necesitas tanto una operación de recuperación autorizada con la clave maestra como `--confirm-successor-gone`. Es posible que un disco nuevo o restablecido no conserve constancia del traspaso.

La copia del servidor de sustitución deja fuera las ventas que este servidor registró entre el momento en que el otro se hizo cargo y la parada de este. Después de restaurar aquí, esas ventas solo quedarán en la copia de la base de datos anterior que Waitron guarda aparte. Conserva esa copia si este servidor pudo registrar ventas durante ese tiempo. Si la descartas, perderás esas ventas.

## Si se interrumpe la configuración o Waitron no puede abrir los datos de tu local {#interrupted-setup}

Si la página ofrece **Restaurar los ajustes**, conservas la carta, las facturas y todas las ventas, incluso las posteriores a la última copia de seguridad. Introduce la clave maestra del paquete de recuperación con el que se protegieron los ajustes. Comprueba que ningún otro servidor registra ventas de este local, marca la casilla y elige **Restaurar los ajustes**.

Si Waitron no se ha iniciado y ves **Abrir la configuración**, elige esta opción para ver las dos formas de recuperar el local. Si te lo pide, introduce el correo y la contraseña de un administrador o la clave maestra. **Volver** vuelve a la página anterior sin mover ningún archivo.

Si la página ofrece **Recuperar desde una copia de seguridad** y **Configurar de nuevo**, elige **Recuperar desde una copia de seguridad** y ten a mano la clave maestra de la copia. Puedes perder las ventas posteriores a esa copia. Si no tienes una copia, elige **Configurar de nuevo** para introducir los datos desde cero.

Ambas opciones apartan los archivos anteriores en el servidor. Si el servidor está configurado para practicar pero contiene ventas reales, o al revés, introduce el correo y la contraseña de un administrador o la clave maestra. Si la página indica que se interrumpió la configuración inicial o que Waitron no puede abrir los datos de este local, no necesitas contraseña. Tras elegir **Recuperar desde una copia de seguridad**, verás las opciones de recuperación al reiniciarse el servidor. Si hay otro servidor con Waitron en marcha, elige **Añadir este servidor como reserva** para abrir la página de unión tras el reinicio. Elige **Configurar este como servidor Waitron principal** solo si el servidor de sustitución, de haberlo, está apagado definitivamente.

Vuelve a cargar la pestaña que usaste para la configuración. Si ves **Detener esta configuración**, elige **Cancelar** para que la otra persona pueda continuar. Si la detienes, termina su configuración y el servidor se reinicia. Pulsa **Reconectar** cuando vuelva a arrancar.

Si la configuración se detuvo antes de terminar, elige **Empezar de nuevo**. Tras el reinicio podrás configurar un local nuevo o restaurar una copia.

Si la página dice **La nueva configuración de este servidor no terminó**,
elige **Recuperar desde una copia de seguridad**. Elige **Configurar de nuevo** solo si no tienes copia.
Introduce el correo y la contraseña del administrador que inició la configuración. **Parar** te devuelve a
las dos opciones sin cambiar los archivos.

Al confirmar cualquiera de las dos opciones, el servidor mueve los archivos sin cambios a una carpeta
nueva y reinicia la configuración.
Protege la carpeta. Contiene una copia del archivo de claves del servidor y quien la copie podrá leer
los secretos guardados en esos archivos. Si se añaden, quitan o modifican archivos después de abrir la página,
el servidor rechaza la elección y no cambia nada: apaga y vuelve a encender el
servidor para volver a comprobarlos. A partir de la sexta contraseña incorrecta, la página te hace esperar antes del siguiente
intento, nunca más de 15 minutos, y cada 15 minutos sin una contraseña incorrecta se perdona una. Si
el servidor no puede terminar de mover los archivos, su página ofrece **Reintentar**, que termina de
moverlos; después el servidor empieza una
configuración inicial nueva.

Usa la conexión segura del servidor. Si el navegador no confía en ella, elige primero **Configurar
conexión segura** si aparece ese enlace. **Comprobar de nuevo** vuelve a leer la conexión
sin repararla. **Detener** finaliza este intento; puedes cerrar la pestaña o comprobar de nuevo.
Si la reparación sigue fallando, detente aquí. Esta página no puede reparar todos los archivos
de certificados guardados ni sustituir un certificado instalado por separado. Para uno instalado
por separado, comprueba la dirección HTTPS del servidor y detente si muestra un aviso. Si tu
dispositivo bloquea la instalación del certificado, usa uno del local que la permita.
Antes de eliminar un certificado, compara su nombre y su huella con los que muestra este servidor.

Apaga el servidor anterior y coordínate con los otros locales: solo una persona debe recuperar este contribuyente a la vez.

## Elige tu copia {#source}

En un servidor nuevo no hace falta instalar su certificado: acepta el aviso del navegador
y elige **Unirse o recuperar** en la primera pantalla. En «Unirse a un local existente o
recuperarlo», elige **Restaurar desde mi ubicación de la copia de seguridad** para una copia programada o la copia en directo en tu
propio almacenamiento, o **Restaurar desde una copia de seguridad** para un archivo de copia de seguridad. Para una copia de Waitron Cloud, elige **Restaurar desde una copia
de seguridad** y después **Restaurar desde Waitron Cloud**.

**Añadir un servidor de reserva**: este servidor se une al principal y guarda una copia de los datos del
local. Cuando termina de unirse, puede sustituirlo: consulta [Traspasar el local a un servidor
de reserva](servers.md#hand-over) e [Iniciar aquí si ha fallado el servidor principal](servers.md#emergency).
Un servidor nuevo no puede unirse a un principal que ya no está: en ese caso, elige una opción de
restauración.

Para un archivo de copia, elige **Subir un archivo** y busca el archivo en el móvil u ordenador que
estás usando. No cierres la página hasta que el archivo aparezca como **Subido**, el primero de la
lista de **Archivo de copia de seguridad**. También puedes conectar al servidor una memoria USB o un
disco que contenga el archivo, pulsar **Buscar de nuevo** y elegirlo en la misma lista. Un archivo local
de más de 4 GB necesita una memoria USB o un disco. Después, escribe la clave maestra del archivo en
**Clave maestra** o elige el paquete de recuperación que la contiene.

Si guardas copias en Waitron Cloud, también puedes descargar una como archivo. Inicia sesión en Waitron
Cloud con la cuenta propietaria del local, abre el local y, en **Copias de seguridad**, elige **Descargar**
junto a la copia que quieras, a ser posible una marcada como **Verificada**. Si Cloud te lo pide, verifica
tu identidad. No cambies el nombre del archivo: el servidor reconoce por su nombre los archivos de una
memoria USB. En el servidor nuevo, elige **Subir un archivo** o conecta la memoria, como se explica arriba.
El archivo se abre con la clave maestra de esa copia.

Después de [conectar el servidor nuevo al local con el que practicaste](going-live.md#connect-cloud), Cloud
conserva las copias de práctica 30 días en **Copias de preparación**. La configuración no las ofrece desde
Cloud, y un servidor con ventas reales no se puede restablecer. Para abrir una, descárgala a tiempo y
restaura el archivo en otro servidor vacío.

Para una copia en tu propio almacenamiento, introduce el **Nombre del bucket**, la región, la carpeta
y las dos claves de acceso. Si usas un proveedor distinto de Amazon S3, introduce también la dirección
de almacenamiento. Elige **Buscar copias**. Comprueba la fecha y, si hay copias de varios servidores,
el número del servidor. Elige la copia e introduce su **Clave maestra** o selecciona su paquete de
recuperación. Mantén la página abierta mientras el servidor descarga el archivo.

Para Waitron Cloud, elige **Iniciar la recuperación desde Cloud**, introduce el código que
muestra la página en tu cuenta de Waitron Cloud (**Abrir Waitron Cloud**) y aprueba allí la
solicitud. En el servidor, elige **Comprobar la aprobación**. Si hay copias comprobadas, el servidor selecciona la que se indicó en la aprobación de Cloud o, si no se indicó ninguna, la copia comprobada más reciente.
Si hay más de cinco copias, elige **Mostrar más** para ver copias anteriores.

Para usar una copia mensual sin comprobar, elige el mes que quieras. Cloud comprueba esa copia.
Si supera la comprobación, vuelve a elegir esa copia.
Si no aparece ninguna copia, vuelve a pulsar **Comprobar la aprobación** cuando haya una disponible.

Comprueba la fecha y la hora de la copia seleccionada. Introduce su **Clave maestra** o elige
su paquete de recuperación. También puedes elegir otra copia después de pulsar **Revisar copia**.
Si la página muestra «¿Restaurar esta copia de seguridad?», pulsa **Volver** hasta que veas la lista. Selecciona la
otra copia, introduce su clave maestra y vuelve a pulsar **Revisar copia**.

Elige un servidor con espacio libre suficiente para la base de datos recuperada y las copias
temporales necesarias para abrir la copia de seguridad.

Cuando restauras desde una memoria USB o un disco, mantén esta página abierta mientras el servidor
copia el archivo. Si la página se cierra antes de que termine la copia, el servidor deja de copiar y no
restaura nada: abre la página y vuelve a restaurar.

Después elige **Revisar copia**. Si te lo pregunta, elige **Configurar este como servidor Waitron principal** solo si el servidor anterior, el que lo sustituyó y los de reserva están apagados definitivamente. Si otro servidor sigue gestionando el local, elige **Añadir este servidor como reserva** para unirte a él. Si la página indica que un servidor seguía en marcha, comprueba de nuevo qué servidor sigue en marcha antes de elegir.

La página muestra el local, la empresa y la fecha de la copia, y
su **Modo**, **En vivo** o **Preparación o demostración**; **Más sobre esta copia** muestra el
resto. El servidor restaurado funciona en ese modo. Compruébalos antes de continuar.
Mantén separados producción y preproducción. Si el manifiesto está dañado o incompleto, elige otra
copia completa. Si el formato no es compatible, instala una versión de Waitron que lo admita antes
de volver a intentarlo.

En «¿Restaurar esta copia de seguridad?», comprueba la fecha de la copia. Si aparece
**Desconocida**, el servidor no tiene la fecha de la última escritura en la ubicación de la
copia de seguridad. Pueden faltar ventas y cambios recientes. La restauración sustituye la base de datos
de este servidor. Se pierden las ventas y los cambios posteriores a la copia.

Si Waitron Cloud ofrece una copia en directo más reciente, elige **Usar la copia en directo** para revisarla con la misma aprobación. **Volver** te devuelve a la lista.

Para un archivo, si la página muestra **Copia en directo**, la copia de tu ubicación de la copia de seguridad se actualizó después de crear el archivo que elegiste. Elige **Usar la copia en directo** para revisarla, con su ubicación y su clave maestra ya rellenadas. **Volver** te devuelve al archivo. Si el servidor no puede consultar esa ubicación, la página no dice nada.

En **Antes de restaurar**, marca cada casilla solo cuando hayas comprobado que se cumple.

- Ningún otro servidor que funcione tiene ventas más recientes.
- Nadie más está configurando ni restaurando un servidor de esta empresa.

Elige **Restaurar la copia**.

Si aparece «El servidor anterior ha estado activo hace poco, así que puede que siga funcionando» al revisar una copia en directo de Cloud, asegúrate de que el servidor anterior esté apagado, espera 11 minutos y vuelve a elegir **Revisar copia**.

Si aparece «Este servidor no puede restaurar esta copia», **Elegir otra copia** te devuelve
a «Unirse a un local existente o recuperarlo». Para una copia de Waitron Cloud, te
devuelve a la lista de copias.

Conserva los paquetes de recuperación anteriores. Puede que necesites una de sus claves
maestras para abrir una copia.

En un servidor restaurado desde Waitron Cloud, si **Servicios Cloud** dice que no se puede
leer la solicitud guardada de reconexión, elige **Obtener una nueva solicitud de reconexión** y pide
al propietario de Cloud que apruebe la nueva solicitud en Cloud.

## Identifícate ante la copia elegida {#proof}

Al terminar la Preparación, el paso **Paquete de recuperación** muestra la clave maestra una sola
vez. Elige **Descargar**, **Imprimir** o **Copiar**, guarda el paquete o la clave copiada fuera del servidor y elige
**Continuar**. Abre **Copias de seguridad** desde el aviso del
panel para configurar tus copias.

El servidor usa la clave maestra que introdujiste al revisar la copia. Si usas un archivo o la
ubicación de la copia de seguridad, «¿Restaurar esta copia de seguridad?» puede pedirte otra
clave maestra. Elige el PDF del paquete de recuperación de esa clave, escanea su código QR o
escribe la clave. Si Waitron Cloud rechaza la clave, vuelves al campo **Clave maestra** de la
página de Cloud.

Si **Copias** no puede confirmar la clave guardada, conserva tanto la clave anterior como la que
acabas de guardar. Al cambiar una clave, aún puedes copiar o descargar ambas claves mostradas
tras este rechazo. No sigas cambiando claves y sal de la página sin volver a enviar. Esta página
no puede diagnosticar el conflicto de configuración ni confirmar qué clave abre una copia concreta;
no sustituyas ninguno de los dos registros de claves basándote en este mensaje.

Si las copias programadas están desactivadas porque no se pueden usar sus ajustes guardados, abre
**Copia programada** en **Copias de seguridad**. Elige de nuevo los destinos
y el horario, e indica cuántas copias guardar y qué antigüedad pueden tener: la página deja vacíos los dos
límites porque el servidor no puede leer los que guardaste. **Activar las copias** sustituye los ajustes guardados; sal sin aplicarlos
para conservarlos. Elige una carpeta de copias fuera de la carpeta scratch del servidor; los arranques vacían scratch para quitar las copias temporales. Si se rechaza una carpeta, corrígela antes de volver a aplicar. Los ajustes pueden
guardarse aunque el servidor no pueda cargarlos: lee el aviso que hay encima de los botones antes de confiar en una copia nueva.

Si **Copias de seguridad** indica que no se pueden usar los ajustes guardados, abre **Copia programada** y elige **Lo que ha
registrado el servidor**. El panel enumera las veces que el servidor no ha podido usar sus ajustes de
copias guardados desde que se inició, de la más reciente a la más antigua y como máximo cinco, cada
una con lo que falló: por ejemplo, el número de clave con que se cerraron los ajustes y los números
de clave que tiene este servidor. Después describe el registro guardado tal como está ahora: cuándo se
escribió por última vez y, si se puede leer, las carpetas y el almacenamiento fuera del servidor que indica y si existe cada
carpeta. Indica si el servidor tiene una clave de cifrado de copias válida. Muestra el ID de la clave de acceso
del almacenamiento, pero nunca su secreto, y la clave de cifrado de copias solo por su huella. El panel solo
lee y no cambia nada: **Leer de nuevo** vuelve a leer los datos y no activa las copias, y **Parar**
cierra el panel. Tampoco repara nada; para sustituir los ajustes guardados, elige de nuevo los
destinos y aplícalos. Conserva las claves de cifrado de copias y los archivos de copia existentes.

Si la campana o **Estado del servidor** indica que no se han podido borrar las copias antiguas de la
ubicación de la copia de seguridad, de Waitron Cloud o del servidor de reserva, puedes seguir haciendo
copias y las que ya tienes están a salvo. El servidor lo vuelve a intentar cada día mientras la copia
esté en marcha. Si el aviso sigue, un encargado o administrador puede
usar **Estado del servidor → Servidor**, **Reiniciar el servidor** cuando no estéis atendiendo. Esto inicia una
copia completa con un marcador nuevo; las cajas dejan de vender durante el reinicio.

Si la copia en directo indica que el servidor no ha podido usar los ajustes guardados, abre
**Copia en directo** en **Copias de seguridad** y elige **Cambiar la ubicación**. Corrige los campos señalados. **Probar** comprueba el acceso, la escritura segura y el cifrado sin cambiar los ajustes.
Lee un archivo de prueba con la clave correcta y comprueba que no se pueda leer con una clave incorrecta ni sin clave.
Si el proveedor permite leer el archivo sin la clave correcta, elige otro proveedor.
**Probar** también indica si los ajustes del proveedor bloquean las claves de cifrado proporcionadas por el cliente.
**Guardar y activar** puede habilitar esas claves y repite las comprobaciones. El cambio en los ajustes del proveedor se mantiene si falla una comprobación posterior. **Cancelar** deja los ajustes
guardados como estaban. Este formulario no puede diagnosticar un fallo de configuración del propio
servidor. Conserva las claves de cifrado de copias y las copias existentes si el rechazo persiste.

Si la copia en directo se detiene o se rechaza, abre [Copias de seguridad](backups.md#bucket-copy) para
ver el motivo y qué puedes hacer.

Si otro servidor sustituyó a este, apaga este servidor para que solo uno atienda al local.

## Después de elegir Restaurar la copia {#series}

Si este navegador guardó observaciones de facturas del contribuyente y entorno seleccionados, la
página muestra **Facturas vistas en este dispositivo** en **Más sobre esta copia**. Cada entrada indica un número de factura
que guardó el navegador, su fecha de expedición y su huella. Compáralas con el
historial que conservas: la lista puede estar incompleta y desaparece si borras los datos del
navegador. Puedes recuperar desde un dispositivo nuevo o aunque el almacenamiento del navegador no esté
disponible. Las observaciones permanecen en este navegador y no se envían con la solicitud de
recuperación. El informe lee el almacenamiento disponible en esta dirección de Waitron; no busca
observaciones en otros dispositivos.

Mantén abierta la página «Preparando la restauración» mientras el servidor comprueba su reloj.
La restauración empieza sola al terminar la cuenta atrás. **Cancelar** te devuelve a
«¿Restaurar esta copia de seguridad?» con las casillas marcadas. Si vuelves a elegir
**Restaurar la copia**, empieza otra espera.

Si el servidor no puede comprobar la hora por internet, se abre **Comprobar la hora**.
Compara los dos relojes. Elige **Sí** solo si ambos marcan la hora correcta. Si coinciden
pero la hora es incorrecta, elige **No**.

Si no coinciden, elige **Este dispositivo** para poner el servidor en hora con este dispositivo.
La página sigue sola. Si eliges **El servidor**, **Las dos horas están mal** o **No**, corrige
la hora de este dispositivo, vuelve a conectarte al servidor y elige **Comprobar otra vez**.

El servidor comprueba el historial y la hora aunque la clave abra la copia. Si la comprobación
de la hora impide la restauración, resuelve la causa y elige **Volver a comprobar** junto a **Cancelar**.

Si, después de elegir el botón de restaurar, el servidor necesita que vuelvas a confirmar su hora,
la página donde lo elegiste muestra la hora del servidor y la de este dispositivo: comprueba que las
dos son correctas y elige **Confirmar la hora**, o **Este dispositivo** si la hora del servidor está
mal. Si esa página se cerró, abre cualquier página del servidor en un móvil, ordenador o caja de la
red del local. **Comprobar la hora** muestra los dos relojes. Elige **Sí** si coinciden y están
bien, o **Este dispositivo** si solo ese reloj está bien. Cuando se abra **Clave maestra**,
introduce la clave de la copia elegida y elige **Continuar**. Después la restauración sigue sola. Si Waitron no
arranca, elige **Reintentar** donde la página lo ofrezca, o **Descartar esta recuperación** y vuelve a
restaurar.
Tras tres arranques fallidos, el servidor vuelve a intentarlo solo si pasan cinco minutos sin que nadie abra la página de recuperación, descargue su informe ni envíe un formulario desde ella.
Si la causa es la propia versión instalada, el servidor espera a que se instale otra y solo hace otro intento cada vez que lo apagas y lo vuelves a encender.
Si eliges **Reintentar** y Waitron sigue sin arrancar, la página de recuperación vuelve a aparecer tras ese único intento.

Si la página no encuentra el servidor después de restaurar, muestra **Panel** y **Punto de venta**.
Abre uno de los dos. Puede que el navegador te avise otra vez sobre el certificado del servidor,
porque la restauración lo cambia: acepta el aviso. Si la página sigue sin cargar, inténtalo de nuevo
en unos minutos.

Si la copia no tiene ningún administrador activo con contraseña, elige otra copia de seguridad.

## Si una recuperación se interrumpe {#resume}

Si la copia descargada no ha superado las comprobaciones, inténtalo de nuevo o elige otra copia de seguridad.

Si sigue guardada una restauración anterior, se ejecutará cuando arranque el servidor. Elige otra restauración para sustituirla.

Hasta que eliges el botón de restaurar, la página conserva lo que introdujiste solo mientras sigue
abierta. Cambiar el archivo, los datos de la ubicación de la copia de seguridad o la clave descarta lo que comprobó, y al recargar se abre
la primera pantalla de la página; desde ahí elige **Unirse o recuperar**, o en «Configura este
servidor» **Unirse a un local o recuperarlo** (**Recuperar un local** cuando esa página
ha encontrado otro servidor Waitron), y empieza de nuevo la restauración. Si el servidor rechaza la restauración, la página vuelve al formulario o a «¿Restaurar esta copia de seguridad?». La página conserva la clave que usaste para abrir el archivo o la copia en directo. Vuelve a introducir la clave cuando te la pidan los datos de recuperación.

Cuando empieza la restauración, la página dice «Configurando este servidor» y te pide que la
mantengas abierta. El servidor guarda la solicitud y se reinicia. Si se detiene después de guardar la
solicitud, el siguiente arranque la ejecuta; si se detiene mientras escribe la copia en su sitio,
cada arranque siguiente la vuelve a ejecutar.

Deja abierta la página de configuración hasta que te diga que el servidor está listo o te indique qué hacer,
o hasta que se abra **Panel** o **Punto de venta**.

## Después de una recuperación {#after-recovery}

Mantén el servidor antiguo apagado y desconectado de la red. Si vuelve a arrancar antes de
verificar el servidor de sustitución, puede seguir vendiendo y emitiendo facturas.

Las ventas posteriores a la copia no están en el servidor. Si no llegaron a la AEAT, tampoco pueden
aparecer en **Remisión a la AEAT**. Conserva los tickets en papel y el dinero del cajón.

Abre **Ventas e impuestos → Remisión a la AEAT** y mira
[Historial que puede faltar](fiscal-filing.md#missing-history). En **Cambios de identidad sin
traspaso** aparece la restauración con la última factura que tiene la copia, si tiene alguna. El
servidor antiguo puede haber emitido facturas posteriores que la copia no tiene.

Una cuenta pagada después de hacer la copia puede volver a estar abierta en la caja. Mira los
tickets en papel y pregunta a los clientes antes de cobrarla. Una cuenta que estaba abierta en la
copia pregunta [**¿Ha pagado esta mesa?**](table-service.md#copied-bill) antes de cobrarla. Estas
cuentas aparecen en [**Cuentas de antes de un traspaso o una
restauración**](servers.md#reconciliation), en **Intervalos del traspaso**.

Cuando el servidor tenga conexión, comprobará los registros de la AEAT. Las facturas que la AEAT
tiene y que este servidor no emitió aparecerán entonces en **Facturas que la
AEAT tiene y este servidor no emitió**. Elige **Exportar estos casos para tu asesor fiscal** y
entrégale el archivo. No vuelvas a registrar esas ventas: la AEAT ya las tiene.

Si el local usa Waitron Cloud, vuelve a conectar el servidor recuperado en **Sistema → Servicios Cloud**.

- Si aparece **Solicitar reconexión**, elige esa opción y después **Abrir Cloud**. Pide
  al propietario de Cloud que apruebe allí la solicitud con el código que muestra el servidor. De
  vuelta en el servidor, elige **Comprobar reconexión**.
- Si la solicitud ha caducado o no ves ese botón, elige **Conectar con Cloud** o **Iniciar sesión en Waitron
  Cloud**, la opción que aparezca.
- Si el servidor muestra un código, elige **Abrir Cloud** y pide al propietario de Cloud que
  apruebe allí la solicitud. De vuelta en el servidor, elige **Comprobar conexión** y después
  **Conectar este local**.
- Si el acceso remoto está desactivado, activa **Acceso remoto**.

## Volver a conectar los dispositivos después de una recuperación {#reconnect-devices}

Las cajas y las pantallas de estación que se emparejaron antes de hacer la copia y se abrieron en
`https://waitron.local` se vuelven a conectar solas. Vuelve a emparejar los dispositivos que
añadiste después de la copia.

Si abriste un dispositivo en una dirección IP y la dirección del servidor ha cambiado, abre en ese
dispositivo `/app/` en la dirección nueva, por ejemplo `https://192.168.1.20/app/`, y [vuelve a
emparejarlo](devices.md#add-a-device).

Si el servidor está conectado por cable, su dirección está en **Red**, en [Estado del
servidor](box-status.md#network).

El agente de impresión del servidor se vuelve a conectar solo. Si un agente de otro ordenador no
se conecta, abre `http://localhost:9110` en ese ordenador. Si aparece **Conectar a otra red**,
elige esa opción, espera cinco minutos y vuelve a cargar la página. Escribe la dirección del
servidor en **Dirección del servidor**, empezando por `https://`, por ejemplo
`https://192.168.1.20`, elige **Guardar** y [vuelve a emparejar el
agente](printers.md#print-agents).

Si es otro servidor, conecta a él las impresoras USB del anterior y [vuelve a emparejar sus
impresoras Bluetooth](printers.md#after-import).

## Un conflicto de facturación en un servidor en marcha {#invoice-conflict}

Si el servidor conserva tus pedidos y pagos pero deja de emitir facturas por un conflicto de
identidad, sigue [Recuperar una identidad de facturación](box-status.md#invoice-conflict) con la
clave maestra actual del local. Ese procedimiento cambia la identidad activa sin restaurar una copia.
Conserva el registro rechazado y su incidencia abierta. Desconecta cualquier servidor antiguo o
copiado antes de continuar.
