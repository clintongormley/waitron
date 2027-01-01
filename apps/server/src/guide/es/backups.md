# Copias de seguridad

Usa **Copias de seguridad** en el panel para elegir dónde guardas las copias y preparar lo que necesitas si falla el servidor. Guarda una copia fuera del servidor para no perder tu única copia junto con él.

## Paquete de recuperación {#recovery-pack}

Si ves un código en la pantalla del servidor, escanéalo con un teléfono conectado a la misma red. Inicia sesión en el teléfono. Escanear el código no crea ningún paquete ni una clave maestra nueva.

Si nadie guardó el paquete de recuperación, inicia sesión como administrador en el panel del restaurante real. En **Resumen**, en **Falta por hacer**, elige **Descargar un nuevo paquete de recuperación**. Guarda también el paquete anterior si lo tienes. Lo necesitas para abrir las copias de seguridad anteriores.

En **Copias de seguridad**, abre **Paquete de recuperación** y elige **Imprimir**. Escribe tu clave maestra, elige **Imprimir el paquete de recuperación** y vuelve a identificarte si se te pide. Usa **Descargar PDF** o **Abrir para imprimir** e imprime el paquete dos veces. Guarda cada uno bajo llave en un lugar distinto, fuera del servidor: si pierdes el servidor y uno de los paquetes, el otro sigue abriendo tus copias.

La primera página tiene la clave maestra, cinco pasos breves para cuando el servidor falle o se pierda, y dónde estaba cada una de tus copias el día que hiciste el paquete. Si el servidor no pudo leer o imprimir esas ubicaciones, la página lo dice. Nunca lleva la contraseña ni las claves de acceso de tu almacenamiento, así que guárdalas también en un lugar seguro, lejos del servidor.

El paquete de la primera configuración no puede nombrar ninguna copia, porque las copias de seguridad se configuran después. Imprime un paquete nuevo cuando las tengas configuradas y cada vez que cambies dónde se guardan. Mientras no lo hagas, o si la página no pudo mostrar esas ubicaciones, **Paquete de recuperación**, en **Copias de seguridad**, indica que el paquete no está al día.

Si la clave maestra se ha perdido o alguien que no debía ha podido verla, abre **Más** en **Copias de seguridad**, entra en **Claves y comprobación** y elige **Crear una clave maestra nueva**. Descarga el paquete nuevo o imprímelo dos veces y elige **Continuar**. Guarda uno en cada lugar: los paquetes anteriores no abren las copias hechas con la clave nueva. Guarda el paquete antiguo, y todos los anteriores, mientras guardes alguna copia de seguridad que pueda necesitar una de esas claves.

Revisa **Paquete de recuperación** en **Copias de seguridad** después de cambiar dónde se guardan tus copias, de abrir el arranque de emergencia en Cloud o de crear una clave maestra nueva. Imprime un paquete nuevo si el tuyo no está al día. Conserva los paquetes que abren tus copias anteriores. Si pierdes un paquete o queda expuesto, sigue [Pérdidas habituales](data-protection.md#breach-losses). Para el arranque de emergencia, consulta [Consultar el arranque de emergencia en Cloud](servers.md#cloud-emergency).

## Comprueba una copia {#check-a-backup}

Comprueba que tienes la clave que necesitas antes de que falle el servidor. En **Copias de seguridad**, abre **Más** y entra en **Claves y comprobación**. Elige **Comprobar una copia**, introduce la clave maestra y elige **Comprobar la copia**. El servidor comprueba la copia programada más reciente de la carpeta o el almacenamiento fuera del servidor que hayas configurado para las copias. La página muestra la fecha de la última comprobación correcta si se hizo con la clave maestra actual en los últimos 30 días.

Si la copia necesita una clave anterior, usa el paquete que contiene la clave indicada en el mensaje. Si no se abrieron los secretos de la copia, elige **Crear una clave maestra nueva** y vuelve a comprobarlo después de la próxima copia, o elige **Informar de un problema**.

## Exportar la configuración {#configuration-export}

Para reutilizar tu configuración en un local nuevo, abre **Más** en **Copias de seguridad** y entra en **Exportar la configuración**. Introduce y confirma una contraseña de exportación de al menos 12 caracteres y elige **Descargar configuración**. Guarda el archivo descargado y su contraseña en un lugar seguro. Si lo que necesitas es recuperar este local desde una copia, sigue [Recuperar desde una copia](backup-recovery.md#source).

Si no tienes permiso para ver los salarios, la exportación de la configuración no los incluye.

Al importar la configuración, verás las estaciones que se quedan sin impresora ni pantalla y las impresoras que tenían.

Si usas el modo de preparación con una conexión activa a Cloud, solo puedes exportar si cada carta publicada coincide con su borrador. Abre **Revisar y publicar** para ver los cambios. Puedes publicarlos o editar el borrador para que coincida con la carta publicada.

Para abrir el restaurante de verdad con la configuración con la que has practicado, sigue [Pasar a ventas reales](going-live.md).

## Copias programadas {#archives}

En **Copias de seguridad**, abre la página **Copia programada** para elegir dónde y cuándo se hacen las copias. En un servidor nuevo, la página propone **Una carpeta de este servidor** con `/var/lib/waitron/backups`, la carpeta de copias del propio servidor. Para usar otra carpeta, escribe su ruta completa. Si falla el disco del servidor, perderás la copia guardada allí. Elige almacenamiento fuera del servidor o Waitron Cloud para guardar una copia fuera del servidor.

Para usar **Almacenamiento compatible con S3**, introduce el nombre del bucket, la región, el ID de la clave de acceso y la clave de acceso secreta de tu proveedor. Indica un **Punto de enlace** o una **Carpeta (opcional)** si hace falta. Puedes elegir solo el almacenamiento o guardar copias tanto en la carpeta como en el almacenamiento.

Elige los días y la hora y establece cuántas copias guardar y qué antigüedad pueden tener. Deja seleccionado **Tras el cierre** si quieres hacer las copias tras el cierre y los informes del día. Después elige **Activar las copias**.

Si el aviso que hay encima de los botones indica que el servidor no ha podido cargar los ajustes nuevos y puedes elegir **Activar las copias**, vuelve a seleccionarlo.

Si puedes elegir **Waitron Cloud**, usa la conexión del servidor con Cloud. Waitron Cloud puede leer las ventas, los datos del personal y de los clientes, las reservas y las notas de alergias de estas copias, porque guarda la clave de su base de datos. En **Días**, selecciona **Todos los días** para activar las copias en Cloud, aunque Cloud reciba una por semana. Waitron Cloud decide cuándo caducan sus copias antiguas.

Si ves **Waitron Cloud · semanal**, Waitron elige el día de la copia en Cloud. Consulta cada destino por separado. La primera fecha indica cuándo recibió la última copia y **Próxima copia** indica cuándo está prevista la siguiente. Si pierdes el servidor y también el de reserva, si hay uno, y necesitas restaurar la copia semanal, puedes perder las ventas de una semana o más si fallaron los envíos.

Con las copias activadas, cambia lo que necesites en la página **Copia programada** y elige **Guardar cambios**, o elige **Cancelar** para volver a los ajustes guardados. La parte superior de la página muestra cuándo se guardó la última copia en cada destino y, debajo, cualquier fallo y su motivo. En **Copias de seguridad**, revisa la primera línea de cada parte y la hora de cada fila, y atiende los fallos que se muestren.

Si Cloud deja de estar disponible y no está desactivado en modo seguro, abre la página **Copia programada** en **Copias de seguridad** y elige **Quitar Waitron Cloud**. Mantén una carpeta o almacenamiento fuera del servidor seleccionado y guarda los cambios.

## Descargar una copia de seguridad {#download}

Un administrador puede descargar una copia completa del restaurante en un solo archivo de hasta 4 GB, aunque las copias programadas estén desactivadas. Puede hacerlo en el panel del servidor principal, también desde fuera del local si están activados [Acceso remoto y Panel fuera del restaurante](servers.md#remote-access).

En **Copias de seguridad**, elige **Descargar** e inicia sesión de nuevo si se te pide. El archivo se descargará automáticamente cuando esté listo. Mientras tanto puedes usar otras páginas del panel, pero déjalo abierto. Si la descarga no empieza, un aviso te la ofrece.

El servidor conserva el archivo durante una hora. En esa hora, el botón muestra el tamaño del archivo y, si lo pulsas, descarga otra vez el mismo. Para crear uno nuevo, elige antes **Borrar el archivo de la copia**.

El archivo contiene los datos de ventas y personal y solo se abre con tu clave maestra, así que conserva el [paquete de recuperación](backups.md#recovery-pack) que la contiene. Cuando alguien descarga un archivo, el servidor envía un correo con el nombre de esa persona a todos los administradores que tengan dirección de correo, si puede enviar correos.

## Guarda tus claves {#keys}

La clave maestra, en la primera página de tu paquete de recuperación, abre los archivos de copia y las copias en directo y autoriza su restauración. También la necesitas para restaurar una copia de Waitron Cloud. Conserva el paquete con la clave maestra que necesita cada copia.

Para cambiar la clave de las copias, abre **Más** en **Copias de seguridad** y entra en **Claves y comprobación**. Elige **Cambiar la clave de las copias** y escribe la clave maestra. Las copias nuevas, salvo las de Waitron Cloud, usan entonces la clave siguiente, que un servidor que hayas quitado no puede leer.

Conserva las claves y los paquetes antiguos de las copias que aún guardes. Consulta [Identifícate ante la copia elegida](backup-recovery.md#proof) para saber qué necesitas al restaurar.

## Copia en directo en tu ubicación de la copia de seguridad {#bucket-copy}

Demostración no ofrece esta copia.

En **Copias de seguridad**, elige **Configurar** bajo **Copia en directo sin configurar** e introduce los datos de conexión de la ubicación de la copia de seguridad. Elige **Probar** y después **Guardar y activar**. Revisa **Última copia confirmada** y **Cambios por copiar** para saber cómo de reciente es tu copia. Si pierdes el servidor, pierdes las ventas posteriores a esa copia. **Última copia confirmada** indica cuánto tiempo ha pasado desde que se hizo.

Usa **Cambiar la ubicación** para actualizar la conexión. Si necesitas restaurar la copia en otro servidor, sigue [Elige tu copia](backup-recovery.md#source).

Si la copia se detiene, lee el motivo en la primera parte de **Copias de seguridad**. Si aparece **Volver a iniciar la copia**, vuelve a intentarlo con los ajustes guardados. Si la carpeta contiene una copia que Waitron no puede usar, elige una carpeta sin usar en **Cambiar la ubicación**.

Si la ubicación de la copia de seguridad indica que otro servidor puede estar guardando la copia, usa **Cambiar la ubicación** solo si sabes que este servidor atiende al local. Si la ubicación de la copia de seguridad indica que otro servidor puede haber tomado el relevo, la copia seguirá detenida aunque reinicies el servidor. Elige una carpeta nueva solo si sabes que este servidor atiende al local. Si otro servidor sustituyó a este, apaga este servidor.
