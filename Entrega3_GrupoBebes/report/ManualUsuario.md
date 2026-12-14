# Manual de usuario
**Aplicación:** Turbine · **Equipo:** Bebés · **Versión:** 1.0 (14/12/2026)

> **Cómo leer este manual.** El texto sigue los casos de uso, las decisiones del cliente del 09/12 y el catálogo de pantallas de [DisenoInterfaz.md](DisenoInterfaz.md). Las imágenes son **capturas de la demo** (13/12/2026, con datos ficticios), en `capturas_manual/`: escritorio a 1440 × 900 y, donde aporta, móvil a 390 × 844. Los bocetos del diseño están en DisenoInterfaz. Si un botón se llama distinto en la demo que en el texto, manda el texto, que describe la aplicación tal como está diseñada; las diferencias están en [ImplementacionOpcional.md](ImplementacionOpcional.md).

## 1. Introducción

Turbine es la aplicación interna con la que la empresa gestiona su facturación y sus cobros. Con ella el equipo gestiona las empresas cliente, prepara y emite sus facturas, las envía, sigue los cobros y coordina quién se ocupa de cada cliente. Todo queda registrado: lo emitido no se modifica y cada acción importante guarda quién la hizo y cuándo.

Va dirigida a tres perfiles:

| Perfil | Qué hace |
|---|---|
| **Usuario operativo** | Trabaja con los clientes de su cartera: los da de alta, prepara y emite sus facturas, las envía, sigue sus cobros e incidencias y propone excepciones para revisión. |
| **Administrador** | Lo mismo que el Usuario operativo, sobre todos los clientes. Además aprueba solicitudes, emite rectificativas, concilia cobros, asigna clientes y gestiona usuarios. |
| **Superadministrador** | Lo mismo que el Administrador. Además configura los parámetros globales y consulta la auditoría. Hay exactamente uno; deja de serlo cediendo su rol. |

Este manual describe la aplicación **tal como está diseñada**. Existe además una demo web que implementa la mayor parte; sus diferencias están en [ImplementacionOpcional.md](ImplementacionOpcional.md).

## 2. Primer acceso

**Requisitos:** un navegador actualizado en ordenador, tableta o móvil, y una cuenta. Las cuentas las crea un Administrador; no hay registro libre.

1. **Activa tu cuenta.** Al darte de alta recibirás una invitación por correo. Sigue el enlace y elige tu contraseña.
2. **Inicia sesión** (pantalla UI-01) con tu correo corporativo y tu contraseña.
3. Al entrar se abre el **Panel principal** (UI-02).

![Inicio de sesión](capturas_manual/escritorio/01_inicio_sesion.png)

**Si olvidas la contraseña:**

1. En el inicio de sesión, pulsa «¿Olvidaste la contraseña?», escribe tu correo y pulsa «Enviar enlace». La respuesta es siempre la misma, exista o no la cuenta, para no revelar qué correos están dados de alta.
2. Abre el enlace del correo que recibirás. Caduca a las 24 horas y solo sirve una vez; si ha caducado, pide otro.
3. Escribe la contraseña nueva dos veces (al menos 8 caracteres) y pulsa «Guardar contraseña». Se cierran las sesiones que tuvieras abiertas y la cuenta se desbloquea si estaba bloqueada.
4. Vuelve al inicio de sesión y entra con la contraseña nueva.

![Recuperar la contraseña](capturas_manual/escritorio/01b_recuperar_contrasena.png)

**Buenas prácticas de seguridad:**
- Tras **5 intentos fallidos** la cuenta se bloquea **15 minutos**. Espera y vuelve a intentarlo, o recupera la contraseña.
- La sesión se cierra sola tras **30 minutos sin actividad**. Lo que estabas escribiendo en un borrador de factura se guarda automáticamente.
- Para cambiar de usuario en un equipo compartido, usa **Cambiar de cuenta** (UI-15): eliges la cuenta, escribes su contraseña y se cierra la sesión anterior.

![Cambiar de cuenta](capturas_manual/escritorio/15_cambiar_cuenta.png)

## 3. Visión general de la interfaz

![Panel principal (escritorio)](capturas_manual/escritorio/02_panel_principal.png)

<img src="capturas_manual/movil/02_panel_principal.png" alt="Panel principal (móvil)" width="260">

- **Menú lateral** (a la izquierda; en el móvil, la barra inferior con Inicio, Clientes, Facturas, Bandeja y **Más**, que abre el resto de opciones). Solo muestra lo que tu perfil puede usar:

| Opción | Pantalla | Usuario operativo | Administrador | Superadministrador |
|---|---|:-:|:-:|:-:|
| Dashboard | Panel principal (UI-02) | ✓ | ✓ | ✓ |
| Clientes | Mi cartera (UI-16) / Clientes (UI-03) | ✓ (solo su cartera) | ✓ | ✓ |
| Facturas | UI-06 | ✓ | ✓ | ✓ |
| Incidencias | UI-09 | ✓ | ✓ | ✓ |
| Mensajes | UI-12 | ✓ | ✓ | ✓ |
| Aprobaciones | UI-11 | — | ✓ | ✓ |
| Cobros | UI-13 | — | ✓ | ✓ |
| Usuarios | UI-10 | — | ✓ | ✓ |
| Configuración | UI-14 | — | — | ✓ |

- **Barra superior:** buscador de clientes y facturas, **Búsquedas guardadas** y, a la derecha, tu nombre y perfil. Desde ahí se cambia de cuenta y se cierra la sesión.
- **Panel principal:** la **bandeja de trabajo** con lo que tienes pendiente (tareas, avisos y alertas, por prioridad) y las cifras del mes (facturado, cobrado, pendiente, vencido). Pulsar un elemento de la bandeja abre directamente la factura, el cliente o la aprobación.
- **Ventanas:** crear o modificar algo abre una ventana o un panel sobre la pantalla en la que estás. **Cancelar** vuelve sin cambios.
- **Estados con color:** cada factura muestra su estado documental (borrador, pendiente de aprobación, emitida…), su estado de cobro (pendiente, parcial, pagada, vencida) y su estado de envío.
- **Avisos:** los errores de un formulario aparecen junto al campo; el resultado de cada acción, en un mensaje breve abajo a la derecha.

## 4. Operaciones principales

### Para todos los perfiles

### 4.1. Atender el trabajo pendiente
**Quién puede realizarla:** todos los perfiles.

**Antes de empezar:** haber iniciado sesión.

**Pasos:**
1. Abre **Dashboard** (UI-02).
2. Revisa la **bandeja de trabajo**: los elementos más urgentes salen arriba.
3. Pulsa un elemento para ir a la factura, cliente o aprobación afectada y atiéndelo.
4. Marca el aviso como leído o resuelto.

**Resultado esperado:** el aviso sale de la bandeja de pendientes.

**Si algo sale mal:** si un elemento ya no está disponible (otro compañero lo resolvió), la bandeja se actualiza al volver.

### Usuario operativo (y también Administrador)

### 4.2. Dar de alta un cliente
**Quién puede realizarla:** Usuario operativo, Administrador, Superadministrador.

**Antes de empezar:** tener los datos fiscales de la empresa (país, identificación fiscal, moneda y dirección).

**Pasos:**
1. En **Clientes** (UI-03 o UI-16), pulsa **Nuevo cliente**.
2. Rellena el formulario. País, moneda y condiciones de pago vienen propuestos; cámbialos si hace falta.
3. Revisa el resumen: indica qué datos faltan todavía para poder facturar.
4. Confirma.

![Mi cartera (Usuario operativo)](capturas_manual/escritorio/16_mi_cartera.png)

**Resultado esperado:** el cliente aparece en la lista, asignado a ti si eres Usuario operativo.

**Si algo sale mal:**
- *«Posible duplicado»*: ya existe un cliente con el mismo nombre, identificador fiscal, correo o teléfono. Ábrelo y úsalo en lugar de crear otro.
- *Datos no válidos*: el campo marcado indica qué corregir.

### 4.3. Consultar un cliente y su historial
**Quién puede realizarla:** Usuario operativo (solo los clientes de su cartera), Administrador, Superadministrador.

**Pasos:**
1. En **Clientes**, busca o filtra el cliente y ábrelo.
2. La **ficha del cliente** (UI-04) muestra sus datos, su relación comercial, sus facturas, su saldo y sus contactos. Pulsa una factura para ver sus acciones. En el móvil, las secciones de la ficha están plegadas, salvo Facturas: pulsa el título de una sección para abrirla o cerrarla.
3. *(Administrador)* Pulsa **Historial** para ver todo lo ocurrido con el cliente en orden cronológico: cambios, facturas, cobros, comunicaciones e incidencias. Puedes filtrar por tipo.
4. Si quieres tenerlo a mano, márcalo como **favorito** (☆ en la ficha). Tus favoritos y los últimos clientes que has consultado aparecen arriba en **Clientes**.

![Ficha del cliente](capturas_manual/escritorio/04_ficha_cliente.png)

![Historial del cliente](capturas_manual/escritorio/04b_historial_cliente.png)

**Resultado esperado:** ves toda la información del cliente en una pantalla.

**Si algo sale mal:** *«Este cliente no pertenece a tu cartera»*: como Usuario operativo solo ves los clientes que tienes asignados o delegados. Pide a un Administrador que te lo asigne.

### 4.4. Gestionar los contactos de un cliente
**Quién puede realizarla:** quien tenga acceso al cliente.

**Pasos:**
1. En la ficha del cliente, pulsa **Gestionar contactos**. Un cliente puede tener varios contactos; la ficha los muestra todos. Elige **Nuevo contacto**, o **Editar** o **Eliminar** en uno existente.
2. Indica nombre, correo, teléfono, idioma y canal preferido (correo o WhatsApp).
3. Marca por separado el **consentimiento** de cada canal. Sin consentimiento de WhatsApp, los envíos van por correo.
4. Marca **Contacto de facturación** en el contacto que debe recibir las facturas.
5. Guarda.

**Resultado esperado:** las facturas y recordatorios irán a ese contacto, en su idioma y por su canal.

**Si algo falla:** el contacto de facturación no se puede eliminar; marca antes otro como de facturación. Tampoco se elimina un contacto al que ya se le han enviado facturas o recordatorios, porque se conserva para el historial; puedes editarlo.

### 4.5. Configurar la relación comercial
**Quién puede realizarla:** quien tenga acceso al cliente. La facturación recurrente la configura un Administrador.

**Pasos:**
1. En la ficha del cliente, pulsa **Gestionar relación** (UI-05).
2. Indica el plan, la fecha de inicio y las condiciones de pago, y guarda.
3. *(Administrador)* En la misma ventana, activa la **facturación recurrente**: indica el importe mensual y revisa el cálculo de la primera factura.

![Relación comercial](capturas_manual/escritorio/05_relacion_comercial.png)

**Resultado esperado:** la relación queda guardada con su historial. Con la facturación recurrente activa, cada día 1 se genera la factura del mes.

**Si algo sale mal / a tener en cuenta:**
- Si la fecha de inicio es futura, el cliente queda **pendiente de activación** y no se le factura hasta entonces.
- Si la fecha de inicio no es día 1, la primera factura se **prorratea** por días. Una excepción a ese prorrateo necesita aprobación (4.10).

### 4.6. Crear y emitir una factura
**Quién puede realizarla:** quien tenga acceso al cliente.

**Antes de empezar:** el cliente debe tener sus datos fiscales completos.

**Pasos:**
1. En **Facturas** (UI-06) o en la ficha del cliente, pulsa **Nueva factura**.
2. En el panel (UI-07), elige el cliente y añade las líneas: concepto, cantidad, precio e impuesto. El total se calcula solo.
3. Pulsa **Crear borrador**. El borrador se guarda y puedes seguir con él más tarde (aparece en Facturas como *borrador*).
4. Abre el borrador, revisa la previsualización y pulsa **Emitir**. La aplicación te recuerda que una factura emitida **no se puede modificar**.

![Nueva factura](capturas_manual/escritorio/07_factura_nueva.png)

**Resultado esperado:** la factura recibe su número de serie, su PDF definitivo y el estado *emitida*. Puedes descargar el PDF desde el detalle (UI-08).

**Si algo sale mal:**
- *«Faltan datos fiscales del cliente»*: complétalos en la ficha del cliente.
- *Pendiente de aprobación*: si el importe supera el umbral o lleva un descuento o un cambio manual, la factura no se emite: pasa a **Aprobaciones** con su motivo y te avisaremos al resolverse (4.10).
- *Aviso de importe atípico*: el total es muy distinto de lo habitual en ese cliente. Revísalo; no impide emitir.
- Un borrador se puede borrar; una factura emitida no. Para corregirla, un Administrador emite una **rectificativa** (4.13).

### 4.7. Enviar una factura y resolver un fallo de envío
**Quién puede realizarla:** quien tenga acceso al cliente.

**Antes de empezar:** la factura está emitida y el cliente tiene contacto de facturación (4.4).

**Pasos:**
1. Abre la factura (UI-08) y pulsa **Enviar**.
2. La aplicación elige el canal y el idioma del contacto, usa la plantilla correspondiente y adjunta el PDF.

![Detalle de factura](capturas_manual/escritorio/08_factura_detalle.png)

**Resultado esperado:** el estado de envío pasa a *enviada* y el envío aparece en **Mensajes** (UI-12), con destinatario, plantilla y fecha.

![Mensajes](capturas_manual/escritorio/12_mensajes.png)

**Si algo sale mal:** si el envío falla (buzón inexistente, correo mal escrito…), el sistema lo reintenta solo unas cuantas veces. Si sigue fallando, la factura queda en *fallo de envío*, se abre una **incidencia** y recibes un aviso con el motivo. Corrige el contacto (4.4) y pulsa **Reintentar** en Mensajes: se reenvía la misma factura, sin crear otra ni gastar numeración.

### 4.8. Seguir el cobro de una factura
**Quién puede realizarla:** quien tenga acceso al cliente.

**Pasos:**
1. En **Facturas**, filtra por estado de cobro (pendiente, parcial, vencida, pagada).
2. Abre una factura y pulsa **Ver saldo**: muestra el total, lo cobrado, las rectificativas y lo pendiente, y de dónde sale cada cifra.
3. Si hace falta, envía un **recordatorio** manual. Los automáticos salen solos según la cadencia configurada; no se envían a facturas pagadas ni en disputa.

![Facturas](capturas_manual/escritorio/06_facturas.png)

**Resultado esperado:** sabes qué falta por cobrar y desde cuándo.

**Si algo sale mal:** si el cliente discute la factura, pide a un Administrador que la marque **en disputa** (Más acciones): se paran sus recordatorios hasta que se resuelva. Una deuda que no se va a cobrar la da de **baja contable** un Administrador, con aprobación del Superadministrador.

### 4.9. Gestionar incidencias y comentarios
**Quién puede realizarla:** quien tenga acceso al cliente.

**Pasos:**
1. Abre **Incidencias** (UI-09) o crea una nueva desde un cliente o una factura, con su tipo, prioridad y descripción.
2. Ve actualizándola y añade **comentarios** internos. Un comentario marcado como *restringido* solo lo ven los Administradores.
3. Cuando esté resuelta, ciérrala.

![Incidencias](capturas_manual/escritorio/09_incidencias.png)

**Resultado esperado:** la incidencia queda con su historial y sus comentarios.

### 4.10. Proponer una excepción y consultar mis solicitudes
**Quién puede realizarla:** quien tenga acceso al cliente.

**Pasos:**
1. Una factura sobre el umbral, un descuento o un cambio manual de importe o fecha pasa a revisión al intentar emitirla; indica el **motivo**.
2. Consulta en **Aprobaciones → Mis solicitudes** si está pendiente, aprobada o rechazada, y el comentario de quien la resolvió.

**Resultado esperado:** si se aprueba, la factura se emite o el cambio se aplica sin que tengas que repetirlo.

**Si algo sale mal:** si se rechaza, lee el comentario, corrige y vuelve a enviarla. Nadie puede aprobar su propia solicitud (salvo el Superadministrador, cuyas solicitudes no necesitan aprobación).

### 4.11. Dar de baja a un cliente
**Quién puede realizarla:** quien tenga acceso al cliente.

**Pasos:**
1. En la ficha del cliente, pulsa **Solicitar baja**, en la **Zona de riesgo**.
2. Indica el motivo y la fecha, y confirma.

**Resultado esperado:** dejan de generarse sus facturas recurrentes. Sus deudas anteriores se siguen reclamando y sus datos se conservan el tiempo que exige la ley (6 años para facturas y cobros).

### Administrador

### 4.12. Aprobar o rechazar solicitudes
**Quién puede realizarla:** Administrador, Superadministrador (nunca quien hizo la solicitud).

**Pasos:**
1. Abre **Aprobaciones** (UI-11). Cada solicitud muestra el cliente, el importe, el umbral y el motivo.
2. Pulsa **Aprobar** o **Rechazar**. Al rechazar, el **comentario es obligatorio**.

![Aprobaciones](capturas_manual/escritorio/11_aprobaciones.png)

**Resultado esperado:** quien la pidió recibe un aviso. Si se aprueba, la factura se emite o el cambio se aplica.

**Si algo sale mal:** si otro Administrador la resolvió a la vez, verás que ya está resuelta; solo cuenta la primera decisión.

### 4.13. Emitir una factura rectificativa
**Quién puede realizarla:** Administrador, Superadministrador.

**Pasos:**
1. Abre la factura emitida y elige **Más acciones → Rectificar**.
2. Indica la corrección y el **motivo**.

**Resultado esperado:** se emite una rectificativa en su propia serie (TR), vinculada a la original, que no se modifica; el saldo se recalcula. Si la original ya estaba cobrada y el abono deja dinero de más, se devuelve desde Cobros (4.14).

**Si algo sale mal:** si la rectificativa supera el umbral, pasa antes por aprobación.

### 4.14. Conciliar cobros y devolver lo cobrado de más
**Quién puede realizarla:** Administrador, Superadministrador.

**Pasos para conciliar:**
1. Abre **Cobros** (UI-13). Aparecen los cobros recibidos de la pasarela o del banco sin asociar, parciales o excesivos.
2. Asocia cada movimiento con su factura.
3. Si te equivocaste, pulsa **Deshacer**: la factura recupera su saldo.

![Cobros](capturas_manual/escritorio/13_cobros.png)

**Pasos para devolver lo cobrado de más** (ventana UI-17):
1. En un cobro con importe *sin aplicar*, pulsa **Devolver**.
2. Revisa el resumen: lo cobrado, lo aplicado a la factura y lo que queda sin aplicar.
3. Indica el importe (por defecto, todo lo que sobra) y el **motivo**.
4. Pulsa **Devolver**.

![Devolver excedente](capturas_manual/escritorio/17_devolver_excedente.png)

**Resultado esperado:** el dinero vuelve al cliente **por el mismo medio de pago y a la misma cuenta de la que vino**. No se puede elegir otra cuenta, para que la aplicación no sirva para mover dinero de un sitio a otro. El cobro muestra la devolución con su referencia.

**Si algo sale mal:** si la pasarela o el banco rechazan la devolución, queda como *fallida*, el importe vuelve a estar sin aplicar y los Administradores reciben una alerta; puedes reintentarla. No se puede devolver más de lo que sobra.

### 4.15. Asignar, reasignar y delegar clientes
**Quién puede realizarla:** Administrador, Superadministrador.

**Pasos para asignar** (cliente sin responsable):
1. En la ficha del cliente, abre la **asignación**, elige el Usuario operativo y confirma.

**Pasos para reasignar** (el cliente ya tiene responsable; ventana UI-19):
1. En la ficha del cliente, abre la **asignación** y pulsa **Solicitar reasignación**. Para pasar toda la cartera de un usuario, también puedes usar **Reasignar cartera** en Usuarios.
2. En la ventana, elige qué clientes pasan: **Los elegidos** (los que has seleccionado) o **Toda la cartera** del responsable actual. Después, elige el nuevo responsable y escribe el **motivo**.
3. Pulsa **Pedir aprobación**. La petición queda pendiente en **Aprobaciones**: la aprueba **otro** Administrador o el Superadministrador.
4. Al aprobarse, los clientes pasan al nuevo responsable con sus tareas e incidencias abiertas, y se avisa al nuevo responsable, al anterior y a quien la pidió.

![Solicitar reasignación](capturas_manual/escritorio/19_solicitar_reasignacion.png)

**Pasos para delegar** (vacaciones o bajas):
1. En **Clientes → Delegaciones**, elige el titular, el suplente y la fecha de fin.

**Resultado esperado:** mientras dura la delegación, el suplente trabaja con los clientes del titular con sus mismas capacidades; al llegar la fecha, el acceso se retira solo.

**Si algo sale mal:** no puedes aprobar tu propia petición de reasignación. Lo que pide el Superadministrador se aplica sin aprobación.

### 4.16. Gestionar usuarios
**Quién puede realizarla:** Administrador, Superadministrador.

**Pasos:**
1. Abre **Usuarios** (UI-10). La columna *A su nombre* muestra los clientes, tareas e incidencias abiertas de cada uno.
2. **Nuevo usuario:** nombre, correo y rol. Recibirá la invitación por correo.
3. **Cambiar rol:** elige el nuevo rol y guarda.
4. **Desactivar:** el usuario pierde el acceso, pero se conserva su historial.

![Usuarios](capturas_manual/escritorio/10_usuarios.png)

**Si algo sale mal:**
- *«Tiene tareas o incidencias abiertas…»*: no se cambia el rol de quien tiene trabajo sin cerrar. Ciérralo o reasígnalo antes.
- *«Tiene clientes asignados…»*: un Usuario operativo no sube de rol mientras tenga clientes. Usa **Reasignar cartera** (4.15) y, cuando se apruebe, cambia el rol.
- No puedes cambiar tu propio rol, ni tocar al Superadministrador.

### Superadministrador

### 4.17. Ceder el rol de Superadministrador
**Quién puede realizarla:** el Superadministrador.

**Antes de empezar:** ni tú ni quien te sustituye podéis tener tareas o incidencias abiertas.

**Pasos** (formulario UI-18):
1. En **Usuarios**, en tu fila, pulsa **Ceder mi rol**.
2. Elige el **Administrador** que te sustituye.
3. Elige qué haces tú después: **quedarme como Administrador**, **pasar a Usuario operativo** o **dejar la aplicación**.
4. Pulsa **Ceder rol**. Aparece un resumen de lo que va a pasar: revísalo y pulsa **Confirmar y ceder** (o **Volver** para cambiar algo).

![Ceder superadministración](capturas_manual/escritorio/18_ceder_superadministracion.png)

![Confirmación de la cesión](capturas_manual/escritorio/18b_ceder_confirmacion.png)

**Resultado esperado:** el cambio se hace de una sola vez y siempre hay exactamente un Superadministrador. El nuevo recibe un aviso. Si elegiste dejar la aplicación, tu sesión se cierra y tu cuenta queda desactivada (no se borra).

### 4.18. Configurar los parámetros globales
**Quién puede realizarla:** el Superadministrador.

**Pasos:**
1. Abre **Configuración** (UI-14).
2. Cambia el parámetro, por ejemplo el **umbral de aprobación** (importe máximo o porcentaje de descuento; se pide aprobación al superar cualquiera de los dos), las series de numeración o las plantillas y la cadencia de los recordatorios.
3. Pulsa **Guardar cambios**.

![Configuración](capturas_manual/escritorio/14_configuracion.png)

**Resultado esperado:** el cambio rige **desde ese momento**; no afecta a facturas ni condiciones anteriores. Queda el historial de valores anteriores.

### 4.19. Consultar la auditoría
**Quién puede realizarla:** el Superadministrador.

**Pasos:**
1. En **Configuración**, despliega el **Registro de auditoría**.
2. Filtra por usuario, fecha, tipo de operación u objeto, y abre un registro para ver el detalle (valor anterior y nuevo).
3. Si lo necesitas, expórtala a CSV.

![Registro de auditoría](capturas_manual/escritorio/20_auditoria.png)

**Resultado esperado:** ves quién hizo qué y cuándo, incluidos los accesos denegados y las exportaciones. La auditoría no se puede modificar ni borrar.

## 5. Problemas frecuentes y ayuda

| Problema | Qué puede hacer el usuario |
|---|---|
| No puedo entrar: «cuenta bloqueada» | Has fallado 5 veces la contraseña. Espera 15 minutos o recupera la contraseña. |
| El enlace para recuperar la contraseña no funciona | Caduca a las 24 horas. Pide uno nuevo desde el inicio de sesión. |
| Me ha sacado de la aplicación | La sesión se cierra tras 30 minutos sin actividad. Vuelve a entrar; los borradores se guardan solos. |
| No veo un cliente | Como Usuario operativo solo ves tu cartera. Pide a un Administrador que te lo asigne o te lo delegue. |
| No me deja emitir: faltan datos fiscales | Completa país, identificación fiscal, moneda y dirección en la ficha del cliente. |
| Mi factura no se ha emitido: está «pendiente de aprobación» | Supera el umbral o lleva una excepción. Espera la decisión en Aprobaciones → Mis solicitudes. |
| Me han rechazado una solicitud | Lee el comentario del aprobador, corrige y vuelve a enviarla. |
| Hay un error en una factura emitida | Una emitida no se modifica: pide a un Administrador una rectificativa. |
| Un envío ha fallado | Revisa el correo del contacto de facturación y pulsa Reintentar en Mensajes. |
| El cliente ha pagado de más | Un Administrador lo devuelve desde Cobros, por el mismo medio y a la misma cuenta. |
| No me deja cambiar el rol de un compañero | Tiene trabajo abierto o clientes asignados: ciérralo o reasígnalo antes. |
| No encuentro una opción del menú | El menú solo muestra lo que tu perfil puede usar (apartado 3). |

Para cualquier otra duda, consulta con un Administrador de tu equipo.

## 6. Cobertura (anexo técnico breve)

| Apartado del manual | Caso de uso | Pantallas |
|---|---|---|
| 2 | CU-48 | UI-01, UI-15 |
| 4.1 | CU-37 | UI-02 |
| 4.2 | CU-01 | UI-03, UI-16 |
| 4.3 | CU-02 | UI-03, UI-04, UI-16 |
| 4.4 | CU-03 | UI-04 |
| 4.5 | CU-10, CU-17 | UI-04, UI-05 |
| 4.6 | CU-15, CU-16 | UI-06, UI-07, UI-08 |
| 4.7 | CU-27, CU-28 | UI-08, UI-12 |
| 4.8 | CU-33, CU-29, CU-31, CU-36 | UI-06, UI-08 |
| 4.9 | CU-40, CU-41 | UI-09 |
| 4.10 | CU-22, CU-24 | UI-07, UI-11 |
| 4.11 | CU-12 | UI-04 |
| 4.12 | CU-23 | UI-11 |
| 4.13 | CU-19 | UI-08 |
| 4.14 | CU-35 (FA-1, FA-3), CU-34 | UI-13, UI-17 |
| 4.15 | CU-50 (FA-1) | UI-03, UI-04, UI-10, UI-11, UI-19 |
| 4.16 | CU-49 (FA-1) | UI-10 |
| 4.17 | CU-49 (FA-2) | UI-10, UI-18 |
| 4.18 | CU-54, CU-21, CU-30 | UI-14 |
| 4.19 | CU-52 | UI-14 |

**Casos del núcleo sin apartado propio:** CU-09 (privacidad), CU-14 (tarifas globales) y CU-53 (copias de seguridad) se gestionan desde Configuración y no tienen pantalla propia en esta versión ([DisenoInterfaz.md](DisenoInterfaz.md), apartado 2). CU-34 (cobro de la pasarela) lo inicia la pasarela, sin intervención del usuario.
