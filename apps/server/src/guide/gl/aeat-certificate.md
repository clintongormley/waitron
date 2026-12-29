# Escolle un certificado que poidas usar na configuración

Para un local con vendas reais en España, escolle o ficheiro `.pfx` ou `.p12` do certificado
e introduce o contrasinal que usaches ao exportalo. A configuración non o pide nos modos
Demostración e Preparación.

## Comproba os datos do local {#venue-details}

Se configuras desde cero un local con vendas reais en España, escolle o certificado antes de
introducir os datos do local. Revisa o nome legal porque aparece nos tíckets. Completa os datos que falten.

Cun certificado persoal, revisa o nome e o NIF suxeridos. Se son os do teu asesor,
substitúeos polos do teu negocio. Cun certificado de empresa, podes corrixir o nome.
Para cambiar un NIF de só lectura, volve atrás e escolle o certificado correcto.

## Corrixe un rexeitamento do ficheiro {#refusals}

Waitron comproba o ficheiro antes de executar a proba fiscal ou de configurar o local.
Se o contrasinal é incorrecto, verás a explicación baixo **Contrasinal do certificado**.
Mira baixo **Ficheiro do certificado** se non se pode abrir, usa un cifrado antigo, carece de
chave privada, caducou, aínda non é válido ou corresponde a outro NIF.

Corrixe o contrasinal ou escolle outro ficheiro e preme **Seguinte**. Executa a proba fiscal
cando chegues a ese paso. Se falta a chave privada ou o cifrado é antigo, exporta de novo o
certificado coa súa chave privada e cun cifrado moderno. Tes as instrucións na pantalla do
certificado. Se Waitron segue a rexeitar un ficheiro exportado desde un Mac e tamén tes o
certificado instalado en Firefox, expórtao desde Firefox.

Se a proba fiscal indica que a AEAT non aceptou o certificado, preme **Volve**, escolle outro
certificado e repite a proba.

Se o ficheiro corresponde a outro NIF, escolle o certificado do local. Se o erro está no NIF do
local, preme **Volve** e corríxeo. Se xa non podes modificar os datos, escolle **Abandona este intento**
e despois **Introduce os novos datos de configuración**. Se non ves esa opción, usa **Comeza de novo**.

Se se rexeita o certificado ao rematar unha configuración interrompida, corríxeo primeiro.
Antes de continuar, Waitron pedirache que volvas confirmar que o local é teu.

Se o servidor non puido comprobar o certificado, preme outra vez **Seguinte** na configuración
ou **Garda** na xanela do certificado. Se a comprobación segue sen rematar, exporta de novo
o certificado cun cifrado moderno ou escolle outro ficheiro.

Se a configuración se detén durante a activación, segue [os pasos de recuperación](backup-recovery.md#interrupted-setup).

## Repite a comprobación en Axustes do local {#dashboard-check}

Abre **Axustes do local → Negocio** para instalar ou substituír o certificado. Se se che pide ao
instalalo, [confirma o inicio de sesión](staff.md#account-access).

Nun servidor de preparación podes instalalo cando queiras. As vendas de práctica nunca se envían
á AEAT.

Se os datos do certificado non se cargan despois de instalalo, preme **Téntao de novo**
para ler o certificado gardado sen volver instalalo.

Se a substitución falla por un erro HTTP ou por un fallo inesperado na comprobación, o
certificado actual segue instalado. Comproba a conexión a Internet ou escolle outro ficheiro
na xanela. Preme **Garda** para repetir a comprobación ou **Cancela** para saír sen substituír
o certificado. O estado HTTP por si só non indica se paga a pena esperar.

Se a ficha indica que a AEAT non aceptou o certificado, os rexistros fiscais quedan á espera.
Instala un certificado novo.

## Consulta o resultado da comprobación {#diagnosis}

Se ao volver premer **Garda** segues sen saber que fallou, abre **Diagnostica a conexión** na
ficha do certificado de **Axustes do local → Negocio** ou despois de que se rexeite un certificado.
Abrir o panel non envía ningunha consulta. O panel separa **Resultado observado**, **Causa**
e **Opcións dispoñibles**. Nin un estado HTTP nin unha conexión pechada abondan para saber
por que fallou a solicitude. Se a comprobación atopa o que lle pasa ao ficheiro, o panel dio
e non mostra **Causa**.

## Escolle o que queres examinar {#diagnosis-source}

Escolle **Certificado instalado** para examinar o ficheiro gardado neste servidor ou
**Substituto seleccionado, sen instalar** para usar o ficheiro e o contrasinal que escollas aquí.
Preme **Usa este certificado** e despois **Volve ler**. O servidor comproba o ficheiro escollido
sen consultar a rede. Se escolliches un substituto, non usa o certificado instalado no seu lugar.
Se non hai ningún certificado instalado, o panel pide directamente o ficheiro e o contrasinal.

O **Rexistro da instalación gardado** describe unha instalación anterior. Non deas por actuais
o tipo e a hora de instalación ata que o panel confirme que o ficheiro coincide co rexistro.
Se a comprobación local remata con éxito, verás o contorno configurado, o destino e
o tipo de ficheiro do certificado.

## Inicia sesión desde o panel {#diagnosis-authority}

Se podes ler a ficha pero non xestionar o sistema, escolle **Inicia sesión con permiso para xestionar o sistema**
ou **Detén**. Ao iniciar sesión pode cambiar a conta do Panel. Cada vez que cambien a conta ou os permisos,
volve escoller o ficheiro e introducir o contrasinal. Preme **Usa este certificado** e **Volve ler**.
Iniciar sesión non retoma a comprobación nin a acción de gardar.

## Interpreta o resultado {#diagnosis-results}

Se o ficheiro supera a comprobación local, **Executa a comprobación** envía unha única consulta
de só lectura con ese ficheiro. Non envía facturas nin instala nada. Para repetir a consulta,
preme **Comproba de novo**. O panel non a repite por si só. O resultado describe ese intento.
Non garante que un envío posterior vaia saír ben.
[Estado do servidor explica que rexistros quedan á espera](box-status.md#retry-now).

A comprobación dispón de 30 segundos para abrir o ficheiro, conectar e ler a resposta, e de
ata dous segundos máis para pechar os recursos. O panel distingue entre unha resposta demasiado
grande, o esgotamento do tempo, unha resposta ilexible e unha resposta HTTP. Se o navegador
perde a resposta, o resultado non está dispoñible e descoñécese a causa no destino.
Preme **Volve ler** para repetir a comprobación local ou **Detén** para saír.

Se o certificado instalado cambiou mentres tanto, preme **Detén e volve cargar a ficha gardada**.
Péchase o diagnóstico e o Panel le a ficha coa túa sesión. Abre de novo o diagnóstico, preme
**Usa este certificado** e examínao antes de repetir a consulta. **Volve ler** non pode usar
a versión anterior.

## Detén a comprobación, copia os datos ou escolle un substituto {#diagnosis-stop}

Preme **Detén** ou a tecla Esc para cancelar o intento e pechar o panel. O diagnóstico deixa
intactos o certificado instalado e os rexistros fiscais. **Copia os datos da comprobación** copia
un resumo cando o pides. Exclúe o ficheiro, o contrasinal e os datos de identidade do certificado.

Usa **Instala o certificado**, **Substitúe o certificado** ou **Edita o ficheiro seleccionado** para volver ao editor.
Só **Garda** no editor pode instalar un certificado, despois das súas propias comprobacións.
O panel non pode reparar a configuración de rede do servidor nin resolver un rexeitamento
externo persistente. O resumo pode axudarche a decidir que facer. Repetir a mesma comprobación
non soluciona o problema.
