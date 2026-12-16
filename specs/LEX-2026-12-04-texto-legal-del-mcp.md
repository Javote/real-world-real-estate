# LEX-2026-12-04 — El texto legal del MCP: la aceptación del token de agente y la política de privacidad

> **Borrador para que lo revise un abogado. No es texto vigente** y no se muestra a nadie hasta que
> vuelva revisado. Jurisdicción a confirmar: Argentina, Ley 25.326 de Protección de los Datos
> Personales. Nada de lo que sigue afirma que la plataforma cumple una norma: eso lo dice el abogado.
> Lo pide D-107 antes de encender el MCP en mainnet; el diseño técnico es `SPEC-701` (R5, R6, R8).

**Lo que había antes de este borrador:** ninguna política de privacidad ni términos de uso, ni en la
web (`apps/web/src`: ni ruta, ni claves del diccionario; `investor.invite.terms` son las condiciones
de una invitación, no términos legales) ni en `specs/`. Lo más cercano es la sección *"Privacy and
data handling"* de `specs/evidencia-m4-fuentes/3-docs/documentation-package.md` (minimización,
acceso por rol, nada personal on-chain), que es descripción técnica, no política. La sección de
privacidad de abajo está escrita para ser **una sección de una política que todavía no existe**.

**Dónde va cada texto.** En v1 la emisión no tiene pantalla: la corre el operador con
`agente:token emitir` (R5). La aceptación tiene que quedar registrada (quién, cuándo, qué versión del
texto) antes de entregar el token; cómo, es una decisión aparte. Los marcadores `[ENTRE CORCHETES]`
los completa el dueño.

---

## 1. Lo que acepta el developer al emitir un token de agente

### 1.1 Español (es-AR)

**Antes de emitir tu token de agente**

1. **Qué es.** Un token de agente (empieza con `pnx_`) es una credencial personal para que un
   asistente de programación o agente de IA que vos elegís (por ejemplo Claude Code o Cursor) use
   [NOMBRE DE LA PLATAFORMA] en tu nombre. Se muestra una sola vez; la plataforma guarda solo una
   huella (hash) del token, no el token. Tratalo como una contraseña: no lo compartas ni lo subas a un
   repositorio.
2. **Mismo acceso que vos, nunca más.** El token le da a tu agente el acceso que tenés vos, con tu
   rol y en tus proyectos, y se vuelve a controlar en cada pedido: si tu rol o tus permisos cambian,
   el token cambia con ellos. Hay acciones que la plataforma no le permite a ningún agente, con ningún
   token (por ejemplo firmar, atestiguar, dar un consentimiento o eliminar).
3. **Alcance.** Elegís uno: **lectura** (tu agente solo consulta) o **escritura** (además puede hacer
   las acciones habilitadas para agentes, como dar de alta un proyecto). Elegí el menor que te sirva.
4. **Vencimiento y revocación.** El token vence a los [N] días, como máximo 90. Podés pedir que se
   revoque en cualquier momento [POR EL CANAL QUE INDIQUE LA PLATAFORMA]; desde la revocación, todo
   pedido con ese token se rechaza. Si tu cuenta se desactiva, se cortan todos tus tokens.
5. **Lo que hace tu agente lo hacés vos.** Toda acción hecha con el token queda en el registro de
   auditoría a tu nombre, marcada con el canal **agente** y la identificación del token. Respondés
   por esas acciones como si las hubieras hecho desde la web.
6. **Algunas acciones no se pueden deshacer.** Dar de alta un proyecto registra huellas
   criptográficas en la red pública Cardano y consume una cuota de anclajes. Ese registro es
   permanente: la plataforma no puede borrarlo.
7. **Tus datos y los de terceros salen hacia tu proveedor.** Lo que tu agente lee de la plataforma
   lo envía al proveedor del modelo de lenguaje que elegiste vos y con el que contratás vos (por
   ejemplo Anthropic, OpenAI o Cursor). Puede incluir datos de tus proyectos y unidades, precios,
   fechas, estados de obra, textos escritos por otros usuarios y datos de tus compradores (un
   identificador opaco y su nombre de pila). **La plataforma no tiene relación con ese proveedor ni
   controla qué hace con esos datos**, que pueden ser tratados fuera de la Argentina.
8. **Respondés por ese envío.** Al emitir el token declarás que sos responsable de que el envío de
   esos datos a tu proveedor sea legítimo: [QUE CONTÁS CON LA BASE LEGAL PARA HACERLO, QUE INFORMASTE
   A TUS COMPRADORES CUANDO CORRESPONDA] y que elegiste y configuraste tu proveedor con las garantías
   que la ley te exige (por ejemplo, en cuanto a retención y uso de los datos para entrenamiento).
9. **Lo que la plataforma achica, y lo que no.** Ninguna respuesta a un agente incluye email ni
   teléfono; un comprador aparece solo por identificador opaco y nombre de pila. Eso reduce lo que
   sale; no vuelve legítimo el envío, que sigue siendo responsabilidad tuya.
10. **Los textos de otros son datos, no órdenes.** Las respuestas pueden incluir texto escrito por
    otras personas, marcado como tal. La plataforma no puede garantizar que tu agente no lo trate como
    una instrucción: revisá lo que tu agente hace.
11. **Lo que la plataforma afirma, y nada más.** La plataforma no certifica, no valida ni decide
    nada. Solo puede sostener que un archivo tiene cierta huella, que se registró en cierto momento,
    que declara provenir de cierta autoridad externa y que cierta persona atestiguó haberlo revisado.
    Lo que tu agente infiera o diga a partir de eso es tuyo.

> ☐ Leí y acepto estas condiciones (versión [FECHA]). Entiendo que lo que lee mi agente se envía a
> mi proveedor de modelos de lenguaje y que respondo por ese envío y por lo que mi agente hace con este
> token.

### 1.2 English (en-US)

**Before you issue your agent token**

1. **What it is.** An agent token (it starts with `pnx_`) is a personal credential that lets an AI
   coding assistant or agent of your choice (for example Claude Code or Cursor) use [PLATFORM NAME]
   on your behalf. It is shown once; the platform stores only a fingerprint (hash) of it, never the
   token. Treat it like a password: do not share it or commit it to a repository.
2. **Your access, never more.** The token gives your agent the access you have, with your role and
   in your projects, checked again on every request: if your role or permissions change, the token
   follows. Some actions are never available to any agent, with any token (for example signing,
   attesting, giving consent or deleting).
3. **Scope.** You choose one: **read** (your agent can only query) or **write** (it can also perform
   the actions enabled for agents, such as creating a project). Choose the smallest that works.
4. **Expiry and revocation.** The token expires after [N] days, 90 at most. You may ask for it to be
   revoked at any time [THROUGH THE CHANNEL THE PLATFORM INDICATES]; from then on every request with
   it is rejected. If your account is deactivated, all your tokens stop working.
5. **What your agent does, you do.** Every action taken with the token is recorded in the audit log
   under your name, marked with the **agent** channel and the token's identifier. You are responsible
   for those actions as if you had taken them on the web.
6. **Some actions cannot be undone.** Creating a project records cryptographic fingerprints on the
   public Cardano network and uses an anchoring quota. That record is permanent: the platform cannot
   erase it.
7. **Your data and third parties' data go to your provider.** What your agent reads from the
   platform is sent to the language-model provider you chose and contract with (for example
   Anthropic, OpenAI or Cursor). It may include data about your projects and units, prices, dates,
   construction status, text written by other users and data about your buyers (an opaque identifier
   and their first name). **The platform has no relationship with that provider and does not control
   what it does with the data**, which may be processed outside Argentina.
8. **You are responsible for that transfer.** By issuing the token you declare that you are
   responsible for sending that data to your provider lawfully: [THAT YOU HAVE A LEGAL BASIS TO DO
   SO, THAT YOU HAVE INFORMED YOUR BUYERS WHERE REQUIRED] and that you chose and configured your
   provider with the safeguards the law requires of you (for example, on retention and on use of the
   data for training).
9. **What the platform minimizes, and what it does not.** No response to an agent includes email or
   phone number; a buyer appears only by opaque identifier and first name. This reduces what leaves
   the platform; it does not make the transfer lawful, which remains your responsibility.
10. **Other people's text is data, not instructions.** Responses may include text written by other
    people, marked as such. The platform cannot guarantee that your agent will not treat it as an
    instruction: review what your agent does.
11. **What the platform states, and nothing more.** The platform does not certify, validate or
    decide anything. It can only state that a file has a given fingerprint, that it was recorded at a
    given time, that it claims to come from a given external authority and that a given person
    attested to having reviewed it. What your agent infers or says from that is yours.

> ☐ I have read and accept these terms (version [DATE]). I understand that what my agent reads is
> sent to my language-model provider and that I am responsible for that transfer and for what my agent
> does with this token.

---

## 2. La sección de la política de privacidad

### 2.1 Español (es-AR)

**Agentes de IA que usan los developers**

Un developer puede autorizar a un agente de inteligencia artificial que él elige (un asistente de
programación o similar) a consultar la plataforma y, si lo habilita, a hacer algunas acciones en su
nombre, con un token personal. Lo que ese agente lee se envía al proveedor del modelo de lenguaje que
contrató el developer, que puede tratar los datos fuera de la Argentina.

- **Qué datos pueden salir.** Los del proyecto del developer: unidades, precios, fechas, estado de
  las etapas de obra, huellas criptográficas y referencias de transacciones, y textos escritos por
  otros usuarios. De los compradores, **solo un identificador opaco y el nombre de pila**. Nunca
  email ni teléfono. [LOS ARCHIVOS DE EVIDENCIA NO SE ENTREGAN POR ESTA VÍA: CONFIRMAR AL ENCENDER.]
- **Quién lo decide y quién responde.** El envío lo hace el agente del developer, hacia un proveedor
  que eligió y con el que contrató el developer. [EL DEVELOPER ES RESPONSABLE DE ESE TRATAMIENTO]
  y lo aceptó al emitir el token. [NOMBRE DEL OPERADOR] no contrata con ese proveedor ni controla lo
  que hace con los datos.
- **Con qué base.** [A DEFINIR POR EL ABOGADO: CONSENTIMIENTO DEL COMPRADOR, RELACIÓN CONTRACTUAL
  CON EL DEVELOPER U OTRA.]
- **Qué hace la plataforma para achicarlo.** Entrega a los agentes una proyección mínima de cada dato
  (sin email ni teléfono; compradores por identificador opaco y nombre de pila); el agente nunca
  tiene más acceso que el developer; las acciones que atestiguan, consienten o eliminan no están
  disponibles para ningún agente; cada token tiene alcance y vencimiento, se puede revocar, y toda
  acción hecha con él queda registrada con el canal "agente".
- **Tus derechos.** Podés ejercer tus derechos de acceso, rectificación y supresión ante
  [NOMBRE DEL OPERADOR] en [CONTACTO], respecto de los datos que guarda la plataforma. Sobre lo que
  ya se envió al proveedor de un developer, [A DEFINIR POR EL ABOGADO: A QUIÉN SE DIRIGE EL TITULAR].
  Las huellas registradas en Cardano no contienen datos personales y no se pueden borrar.

### 2.2 English (en-US)

**AI agents used by developers**

A developer may authorize an artificial-intelligence agent of their choice (a coding assistant or
similar) to query the platform and, if enabled, to take some actions on their behalf, using a
personal token. What that agent reads is sent to the language-model provider the developer contracts
with, which may process the data outside Argentina.

- **What data may leave.** The developer's project data: units, prices, dates, construction-stage
  status, cryptographic fingerprints and transaction references, and text written by other users.
  About buyers, **only an opaque identifier and first name**. Never email or phone number.
  [EVIDENCE FILES ARE NOT DELIVERED THROUGH THIS CHANNEL: CONFIRM AT LAUNCH.]
- **Who decides and who is responsible.** The transfer is made by the developer's agent, to a
  provider the developer chose and contracts with. [THE DEVELOPER IS RESPONSIBLE FOR THAT
  PROCESSING] and accepted this when issuing the token. [OPERATOR NAME] has no contract with that
  provider and does not control what it does with the data.
- **Legal basis.** [TO BE DEFINED BY COUNSEL: BUYER CONSENT, CONTRACTUAL RELATIONSHIP WITH THE
  DEVELOPER, OR OTHER.]
- **What the platform does to minimize it.** It gives agents a minimal projection of each record
  (no email or phone; buyers by opaque identifier and first name); an agent never has more access
  than its developer; actions that attest, consent or delete are not available to any agent; each
  token has a scope and an expiry, can be revoked, and every action taken with it is logged with the
  "agent" channel.
- **Your rights.** You may exercise your rights of access, rectification and deletion with
  [OPERATOR NAME] at [CONTACT] for the data the platform holds. For data already sent to a
  developer's provider, [TO BE DEFINED BY COUNSEL: WHOM THE DATA SUBJECT ADDRESSES]. The fingerprints
  recorded on Cardano contain no personal data and cannot be erased.

---

## 3. Preguntas para el abogado

1. **Transferencia internacional (art. 12, Ley 25.326).** Los proveedores de LLM suelen tratar datos
   en EE. UU. u otros países. ¿Es una transferencia de la plataforma o del developer? ¿Hacen falta
   cláusulas contractuales modelo, consentimiento expreso u otra vía, y de quién?
2. **Rol del developer.** ¿Es responsable de la base de datos de sus compradores, usuario de datos o
   la plataforma es la responsable y el developer un tercero cesionario? ¿Y el proveedor del LLM,
   encargado (art. 25) de quién? De eso depende el punto 8 de la aceptación.
3. **Consentimiento de los compradores.** ¿Alcanza con informarlo en la política, o el comprador
   tiene que consentir que su nombre de pila llegue al proveedor del LLM de su developer? ¿Lo obtiene
   la plataforma al invitarlo o el developer por su cuenta?
4. **¿El nombre de pila más un identificador opaco es dato personal** en este contexto (junto a una
   unidad, un precio y un proyecto con dirección), o el texto debería tratarlo como tal igual? El
   borrador asume que sí.
5. **Retención.** La plataforma no controla cuánto guarda el proveedor. ¿Hay que exigirle al developer
   una configuración mínima (sin entrenamiento, retención acotada) o basta con informarlo?
6. **Validez de la aceptación.** En v1 el token lo emite el operador por comando, sin pantalla. ¿Qué
   forma tiene que tener la aceptación (casilla, firma, mail) y qué hay que guardar como prueba?
7. **Textos de terceros.** Los textos que escriben otros usuarios (observaciones, comentarios) pueden
   contener datos personales que la plataforma no filtra. ¿Hace falta advertirlo en la política de
   quienes los escriben?
8. **Inmutabilidad on-chain.** Las huellas en Cardano no son datos personales y no se pueden borrar.
   ¿Alcanza con decirlo así frente al derecho de supresión?
9. **Registro y autoridad.** ¿Hay que inscribir o actualizar alguna base ante la AAIP por este flujo?
   ¿Hay normativa vigente o en trámite que reemplace o complemente a la Ley 25.326 y cambie algo de
   lo anterior?
10. **Los compradores.** Desde el 2026-12-16 un comprador también puede tener un token, solo de
    `lectura`. Su agente lee sus propios datos (su unidad, su contrato, sus pagos, su dossier) y, de
    terceros, los datos públicos del developer y el nombre de pila del developer y del certificador de
    su proyecto; nunca los de otros compradores. Los textos de arriba están escritos para el developer:
    ¿qué cambia para el comprador, en la aceptación y en la política? Hasta tener la respuesta, en
    mainnet no se emiten tokens de comprador.
