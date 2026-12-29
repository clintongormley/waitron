# Elige un certificado que la configuración pueda usar

Para un local español en modo real, elige tu archivo de certificado `.pfx` o `.p12` e introduce la
contraseña que usaste al exportarlo. La configuración no lo pide en Demo ni en Preparación.

## Revisa los datos del local {#venue-details}

Si empiezas desde cero en modo real en España, elige el certificado antes de introducir los
datos del local. Revisa el nombre legal porque aparece en los recibos. Completa los datos que falten.

Con un certificado personal, revisa el nombre y el NIF sugeridos. Si son los de tu asesor,
sustituye ambos por los de tu negocio. Con un certificado de empresa, puedes corregir el nombre.
Para cambiar un NIF de solo lectura, vuelve atrás y elige el certificado correcto.

## Corrige un archivo rechazado {#refusals}

La configuración comprueba el archivo antes de ejecutar la prueba fiscal o crear el local. Una
contraseña incorrecta se explica bajo **Contraseña del certificado**. Si el archivo no se puede
abrir, usa un cifrado antiguo, no incluye la clave privada, ha caducado, aún no es válido o es de
otro NIF, la explicación aparece bajo **Archivo del certificado**.

Corrige la contraseña o elige otro archivo y pulsa **Siguiente**. Si falta
la clave privada o el cifrado es antiguo, exporta de nuevo el certificado con su clave privada y un
cifrado moderno. Las instrucciones de exportación están en la pantalla del certificado.
Si un archivo exportado desde un Mac sigue rechazado y el certificado también está instalado en Firefox, expórtalo desde Firefox.

La prueba fiscal se ejecuta al configurar el servidor. Si la AEAT rechaza el certificado, pulsa **Editar** junto al certificado en la página de revisión y elige otro archivo.

Si el archivo es de otro NIF, elige el certificado del local. Si el NIF del local es el incorrecto,
pulsa **Volver** y corrígelo. Si la configuración dice que los datos están fijados, pulsa
**Abandonar este intento** y después **Introducir nuevos datos**; si no aparece, usa **Empezar de
nuevo**.

Si se rechaza el certificado al terminar una configuración interrumpida, corrígelo primero. Después
se te pedirá que confirmes de nuevo que eres quien inició la configuración antes de continuar.

Si el servidor no pudo comprobar el certificado, pulsa **Siguiente** de nuevo en la configuración o **Guardar** de nuevo en la ventana del certificado. Si la comprobación no consigue terminar tras varios intentos, exporta de nuevo el certificado con cifrado moderno o elige otro archivo.

Si la configuración se detiene durante la activación, sigue [los pasos de recuperación](backup-recovery.md#interrupted-setup).

## Repite una comprobación en Ajustes del local {#dashboard-check}

Abre **Ajustes del local → Negocio** para instalar o sustituir el certificado. Si se te pide al instalarlo, [confirma tu identidad](staff.md#account-access).

En un servidor de preparación puedes instalarlo cuando quieras; las ventas de práctica nunca se envían a la AEAT.

Si no se cargan los datos del certificado tras instalarlo, pulsa **Reintentar** para consultar el certificado guardado sin volver a instalarlo.

Si al sustituir un certificado aparece un error HTTP o un fallo inesperado en la comprobación,
el certificado actual sigue instalado. Comprueba la conexión a internet o elige otro archivo en la
ventana del certificado. Pulsa **Guardar** para repetir la comprobación. Pulsa
**Cancelar** para parar sin sustituir el certificado actual. El código HTTP por sí solo no indica si esperar ayudará.

Si la ficha del certificado dice que la AEAT no aceptó el certificado, los registros fiscales
esperan. Instala un certificado nuevo.

## Averigua qué ha observado una comprobación {#diagnosis}

Si repetir Guardar no explica el fallo, abre **Diagnosticar conexión** desde la ficha del certificado
en **Ajustes del local → Negocio** o después de que se rechace un certificado. Abrir el panel no envía ninguna consulta.
Separa **Observado**, **Causa** y **Opciones**: un código HTTP o una conexión cerrada
no determinan por sí solos por qué ha fallado la solicitud. Si la comprobación encuentra qué le pasa
al archivo, el panel lo dice y no muestra **Causa**.

## Elige qué vas a inspeccionar {#diagnosis-source}

Elige **Certificado instalado** para inspeccionar el archivo del certificado guardado en este servidor,
o **Sustitución elegida, sin instalar** para el archivo y la contraseña que elijas aquí.
Pulsa **Usar este certificado** y luego **Volver a leer**. Esta acción comprueba el archivo del certificado elegido
localmente, sin enviar una consulta de red. No sustituye tu archivo por el certificado instalado.
Si no hay ningún certificado instalado, el panel pide directamente el archivo y su contraseña.

El **Registro de instalación guardado** describe una instalación anterior. Su tipo y su fecha no
son datos actuales verificados hasta que el panel indique que el archivo del certificado coincide con ese
registro. Tras una inspección local satisfactoria, puedes ver el entorno configurado, el destino
y el tipo de archivo del certificado.

## Identifícate al realizar la acción {#diagnosis-authority}

Si puedes leer la ficha pero no administrar el sistema, pulsa **Iniciar sesión con permiso para gestionar el sistema** o **Parar**. Al identificarte puedes cambiar la cuenta del panel. Después
de un cambio de cuenta o permisos, vuelve a elegir el archivo e introducir su contraseña, pulsa **Usar este certificado** y luego **Volver a leer**. Identificarte no reanuda una comprobación ni pulsa Guardar por ti.

## Interpreta el resultado con sus límites {#diagnosis-results}

Tras una inspección local satisfactoria, **Comprobar** envía una consulta de solo lectura con ese
archivo del certificado. No presenta facturas ni instala nada. **Comprobar de nuevo** inicia otro intento explícito;
el panel no reintenta automáticamente. Una consulta completada describe ese intento, no garantiza
que una presentación posterior vaya a funcionar. [Estado del servidor explica los registros
pendientes](box-status.md#retry-now).

La comprobación permite 30 segundos para abrir el archivo, conectar y leer la respuesta, y hasta
dos segundos más para cerrar los recursos. Una respuesta demasiado grande, un tiempo agotado,
una respuesta ilegible y una respuesta HTTP son observaciones distintas. Si el navegador pierde
la respuesta, el resultado no está disponible y no se ha determinado ninguna causa remota.
Puedes pulsar **Volver a leer** para una nueva inspección local o **Parar**.

Si el certificado instalado ha cambiado mientras tanto, pulsa **Parar y recargar la ficha guardada**.
Esta acción cierra el diagnóstico y realiza una lectura normal de la ficha con tu sesión iniciada.
Vuelve a abrir el diagnóstico, pulsa **Usar este certificado** e inspecciona antes de comprobar otra vez.
**Volver a leer** no puede reutilizar la revisión antigua.

## Para, copia o elige una sustitución {#diagnosis-stop}

**Parar**, o Escape, cancela el intento y cierra el panel. El diagnóstico deja sin cambios el
certificado instalado y los registros fiscales. **Copiar datos observados** copia un resumen limitado
del diagnóstico cuando lo eliges; excluye el archivo, la contraseña y los datos de identidad del certificado.

Usa **Instalar certificado**, **Sustituir certificado** o **Cambiar archivo** para volver al editor separado.
Solo **Guardar**, en ese editor, puede instalar un certificado tras realizar sus propias comprobaciones.
Este panel no repara la configuración de red del servidor ni un rechazo externo persistente.
Su evidencia te ayuda a elegir el siguiente paso, pero otra comprobación idéntica no es una reparación.
