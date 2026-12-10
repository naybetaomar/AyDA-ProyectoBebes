# Diagramas UML de secuencia

## Selección de escenarios

Se han elegido escenarios sobre todo de los casos de uso del **núcleo** de la primera versión (apartado 1.4 de los requisitos). CU-57/58 son complementarios, pero se incluyen porque son la única entrada por la API externa. Entre ellos se han elegido los que pasan por las piezas más importantes de la arquitectura:

- el proxy de permisos;
- la fachada de la API externa;
- el planificador;
- los adaptadores de proveedores externos;
- los avisos (eventos) entre áreas.

Entre todos, los eventos entre áreas aparecen al menos en una secuencia. «Impago sobre el límite» no lo dispara ningún caso de uso, sino una tarea diaria del planificador, así que tiene su propio escenario automático. Las variantes de un mismo caso de uso (un flujo alternativo o de excepción relevante) van en un diagrama aparte.

| Diagrama | Caso de uso y escenario | Responsable |
|---|---|---|
| `cu15_1_emitir_factura.puml` | CU-15, flujo principal: emisión directa | Abdelnaybet |
| `cu15_2_emitir_requiere_aprobacion.puml` | CU-15, FA-3: supera el umbral y pasa a aprobación | Abdelnaybet |
| `cu19_1_emitir_rectificativa.puml` | CU-19 (1), flujo principal: emisión de la rectificativa | Abdelnaybet |
| `cu19_2_abono_recalculo_cobro.puml` | CU-19 (2): el área 6 recibe el abono y recalcula el cobro de la original (A-27) | Abdelnaybet |
| `tarea_1_vencimientos.puml` | Tarea diaria del planificador (1): facturas que pasan a vencidas | Abdelnaybet |
| `tarea_2_impagos.puml` | Tarea diaria del planificador (2): alertas de impago (UR-92, UR-93; la alerta se ve en CU-37) | Abdelnaybet |
| `cu17_1_generar_recurrentes.puml` | CU-17 (1), flujo principal: generación mensual por el planificador | Luca |
| `cu17_2_recuperacion_tras_caida.puml` | CU-17 (2): recuperación tras una caída a mitad de la generación | Luca |
| `cu27_enviar_factura.puml` | CU-27, flujo principal: envío por correo; el fallo emite «fallos de envío» | Ana |
| `cu28_gestionar_fallo_envio.puml` | CU-28: consultar el fallo, corregir el contacto y reintentar | Ana |
| `cu48_1_acceso_correcto.puml` | CU-48 (1), flujo principal: acceso correcto | Guillermo |
| `cu48_2_credencial_incorrecta.puml` | CU-48 (2): credencial incorrecta | Guillermo |
| `cu48_3_cuenta_bloqueada.puml` | CU-48 (3): cuenta bloqueada | Guillermo |
| `cu22_proponer_excepcion_prorrateo.puml` | CU-22: proponer una excepción de prorrateo (la propuesta de una factura sigue CU-15, diagrama 2) | Cristóbal |
| `cu23_1_aprobar_solicitud.puml` | CU-23 (1), flujo principal: aprobar (FE-1 y FA-1 como alternativas) | Cristóbal |
| `cu23_2_rechazar_solicitud.puml` | CU-23 (2), FA-2: rechazar con comentario | Cristóbal |
| `cu34_registrar_cobro_pasarela.puml` | CU-34, flujo principal: la pasarela notifica un pago y se concilia solo (FE-1, evento repetido) | Loraine |
| `cu35_1_conciliar_manualmente.puml` | CU-35 (1), flujo principal: bandeja y conciliación manual (FA-2 en nota) | Loraine |
| `cu35_2_deshacer_conciliacion.puml` | CU-35 (2), FA-1: deshacer una conciliación | Loraine |
| `cu35_3_devolver_excedente.puml` | CU-35 (3), FA-3: devolver el importe cobrado de más (Q-12) | Añadida en la Entrega 3 |
| `cu57_consultar_datos_api.puml` | CU-57: un sistema externo consulta los datos de un cliente (FE-1 y FE-2 como alternativas) | Imad |
| `cu58_enviar_solicitud_api.puml` | CU-58: un sistema externo pide la baja de un cliente (FE-1 como alternativa) | Imad |

## Notación

Todos los diagramas siguen las mismas reglas:

- **Participantes:** instancias con el nombre subrayado (`: ServicioFacturacion`, `r : FacturaRectificativa`).
- **Llamadas:** solo se numeran las llamadas. Las respuestas son flechas discontinuas sin número.
- **Creación:** los objetos se crean con una flecha discontinua hacia la caja del participante, que aparece a esa altura.
- **Base de datos:** el acceso a la base de datos se dibuja como un mensaje hacia un punto en el borde derecho («buscar… en BD», «guardar… en BD»). La persistencia no es una clase del dominio.
- **Avisos entre áreas (eventos):** flecha verde. Indica que el área que emite no llama a la que escucha (ver «Lógica entre áreas en un solo sentido» en `diagrama_clases.md`). Resume el mecanismo Observer de la Entrega 3 (PD-06): el emisor llama a `PublicadorEventos.publicar()`, que, al confirmarse la transacción, entrega el `EventoDominio` a cada escuchador con `alOcurrirEvento()`. El detalle está en `pd06_observer_secuencia`.
- **Comprobación de permisos:** toda petición de un usuario, de la API, de la pasarela o del planificador entra por el proxy de permisos, que la autoriza y la registra en la auditoría antes de llamar al servicio. La única excepción es el inicio de sesión (CU-48), que ocurre antes de que haya un solicitante.

## CU-15: Emitir factura puntual

**Diagrama 1. Emisión directa.** El Usuario operativo pide emitir una factura y el proxy comprueba su rol y que el cliente esté en su cartera (RB-15). `ServicioFacturacion` usa el `GeneradorPuntual` (Factory Method), que crea la factura y sus líneas, calcula los totales y comprueba el umbral. Como no lo supera, el servicio busca el periodo contable abierto y la serie ordinaria, y llama a `factura.emitir()`. La factura toma el siguiente número de la serie (RB-01) y deja la transición en el historial. Al final, `GestorDocumentos` genera el PDF y se guarda todo.

**Diagrama 2. Supera el umbral (FA-3).** Igual hasta la comprobación del umbral. Como lo supera, la factura pasa a pendiente de aprobación y `ServicioFacturacion` crea la solicitud en `ServicioAprobaciones` (área 4). La factura no se emite todavía. Cuando se resuelve la solicitud, el área 4 emite «solicitud resuelta» y `ServicioFacturacion.alResolverSolicitud()` emite la factura (diagrama 1, desde el paso de emitir) o la devuelve a borrador (CU-23).

**Decisiones**

- La serie y el periodo los pide el servicio, no `Factura`, para que el área 3 no dependa del área 4.
- FE-1 (doble clic): la petición repetida se detecta y solo se emite una factura (FR-87). Se indica en una nota en lugar de en un diagrama aparte.

## CU-19: Emitir factura rectificativa

El caso se divide en dos diagramas para que se lean bien. El corte está en el evento «abono emitido»: el primero acaba cuando el área 3 lo emite y el segundo empieza cuando el área 6 lo recibe.

**Diagrama 1. Emisión de la rectificativa.** El Administrador pide rectificar una factura emitida. El proxy solo deja pasar a Administrador y Superadministrador (RB-21); un Usuario operativo recibe la denegación (FE-1). El `GeneradorRectificativa` comprueba que la original esté emitida (PRE-2), crea la rectificativa con las líneas corregidas y comprueba el umbral. `ServicioFacturacion` busca la serie de tipo rectificativa y llama a `emitir()`. La rectificativa numera y deja su historial, y después marca la original como rectificada sin modificarla (POST-1, RB-11).

Si la rectificativa es un **abono** (total negativo, `esAbono()`), emite el evento «abono emitido».

**Diagrama 2. El área 6 recalcula el cobro.** `ServicioCobros` (área 6) recibe «abono emitido» y recalcula el saldo de la original:

- **Saldo 0 o negativo:** si la original no estaba pagada, `ServicioCobros` pide a `ServicioFacturacion.registrarEstadoCobro()` que la pase a pagada. El área 6 emite «estado de cobro cambiado» y `ServicioRecordatorios.alCambiarEstadoCobro()` (área 5) cancela los recordatorios pendientes de esa factura (A-27, RB-37).
- **Saldo negativo:** el abono supera el saldo pendiente. Lo habitual es que se corrija una factura ya cobrada, pero también pasa si se abona más de lo que se debía. La original se marca con `ServicioFacturacion.marcarCobroExcesivo()` y la diferencia **se devuelve al cliente por el mismo medio de pago** (Q-12, RB-40): el Administrador deshace la parte sobrante de la conciliación y la devuelve desde la bandeja (CU-35, diagrama 3).

**Decisiones**

- El abono va en un fragmento `opt` al final del diagrama 1: la única diferencia con una rectificativa positiva es el aviso al área 6. Una rectificativa positiva tiene su propio estado de cobro y no lanza el aviso, así que el diagrama 2 solo ocurre con abonos.
- El aviso se entrega cuando la emisión ya está guardada, para que el área 6 calcule el saldo con el abono incluido.
- FA-1 (sobre el umbral) sigue el mismo camino que el diagrama 2 de CU-15 y no se repite.
- POST-2 (el saldo del cliente refleja la corrección) no necesita ningún paso: el saldo del cliente no se guarda, se calcula al consultarlo (CU-33) y ya incluye el abono.

## Tarea diaria: vencimientos y alertas de impago

**Escenario automático, sin actor.** El planificador (área 10) entra por el proxy de permisos con la identidad de sistema: no es un rol de usuario, solo puede lanzar las tareas programadas y en la auditoría queda como «Sistema». Si el proxy la rechaza, se registra como fallo en `EjecucionProceso` y salta una alerta (CU-56).

El planificador lanza `ejecutar(ACTUALIZACION_VENCIMIENTOS)`: crea la `EjecucionProceso` y se la pasa a la `TareaAutomatica` de ese tipo, que llama al servicio del área 6 por su proxy y anota lo procesado. La tarea se divide en dos diagramas, uno por paso, dentro de la misma ejecución: el diagrama 1 la crea y el diagrama 2 la finaliza.

1. **Vencimientos (diagrama 1).** `ServicioCobros.actualizarVencimientos()` pasa a VENCIDA las facturas pendientes sin ningún cobro cuyo vencimiento ha pasado, con `ServicioFacturacion.registrarEstadoCobro()`. Es la transición «Pendiente → Vencida (Sistema)» de la Entrega 1.
2. **Límites de impago (diagrama 2).** `ServicioCobros.comprobarImpagos()` lee los dos límites de `ConfiguracionGlobal`:
   - Revisa **todas** las facturas con saldo y el vencimiento pasado (`estaVencida()`), no solo las que acaban de vencer. Las que vencieron hace días siguen envejeciendo, y son ellas las que cruzan el límite de días (UR-92).
   - Comprueba la deuda de cada cliente afectado con `consultarSaldo()` (UR-93).
   - Si se supera un límite, emite «impago sobre el límite». El área 7 lo escucha (`ManejadorAlertasCobro`) y crea la alerta (`FACTURA_VENCIDA` o `ALERTA_DEUDA`), que el usuario ve en su pantalla de trabajo (CU-37).

**Decisiones**

- **La alerta no se repite.** El área 6 avisa cada día mientras siga el impago, y el área 7 no crea otra alerta si ya hay una sin resolver del mismo tipo y para la misma factura o cliente. Así el área 6 no guarda si ya avisó, y si la tarea falla un día, al siguiente avisa igual. Para comprobarlo, `Notificacion` guarda la factura o el cliente de la alerta.
- **UR-93 puede llegar con hasta un día de retraso.** La deuda también crece al emitir una factura (área 3), pero solo se comprueba en esta tarea. Comprobarlo también al emitir obligaría al área 3 a conocer los límites de cobro. Se acepta para la primera versión.
- **Detecta el área 6 y avisa el área 7.** El área 6 es la que conoce el saldo y el vencimiento; el área 7 solo crea la alerta.

## CU-17: Generar facturas recurrentes

**Diagrama 1. Generación mensual.** El día 1 de cada mes el planificador lanza `ejecutar(FACTURACION_RECURRENTE)`: crea la `EjecucionProceso` y se la pasa a la `TareaAutomatica`, que entra por `ProxyFacturacion` con la identidad de sistema. `ServicioFacturacion.generarRecurrentes()` busca las configuraciones activas que aún no tienen factura ese mes y, para cada una:

- comprueba con `seFactura()` que no está en pausa ni dada de baja;
- toma el importe del tramo vigente (`importeVigente()`);
- crea la factura con el `GeneradorRecurrente` (Factory Method), que aplica el prorrateo el primer mes si el alta fue después del día 1;
- la emite como en CU-15 (serie, número y PDF) y la guarda junto con el avance de la serie.

Cada configuración se guarda en **su propia transacción**. Si una falla (por ejemplo, el cliente no tiene datos fiscales completos), solo se deshace esa: no consume número de la serie y las demás se generan igual. `generarRecurrentes()` devuelve un `ResultadoGeneracion` con las facturas y los fallos. Al final, la tarea anota en la ejecución lo procesado y cada fallo (`registrarFallo()`), y el planificador la finaliza. El Administrador ve los fallos en el estado del sistema (CU-56).

**Diagrama 2. Recuperación tras una caída.** Si el sistema se cae a mitad de la generación, al volver a arrancar el planificador encuentra la ejecución que quedó en curso, le registra el fallo y la finaliza. Después lanza una ejecución nueva, y `generarRecurrentes()` solo encuentra las configuraciones que se quedaron sin factura.

**Decisiones**

- **Sin duplicados.** La búsqueda excluye las configuraciones que ya tienen factura del mes, y además la base de datos impide guardar dos facturas del mismo mes para la misma configuración (`{único: configuración + periodoInicio}`, FR-100). Si aun así choca (dos ejecuciones a la vez), esa configuración se trata como un fallo más y no se duplica. Repetir la generación es seguro.
- **Excepción sin prorrateo (FA-1).** Si se aprobó la excepción de CU-22, la configuración ya tiene aplicado `aplicarExcepcionSinProrrateo()` y el generador no prorratea. Se indica en una nota.
- El resultado de cada ejecución lo ve el Administrador en el estado del sistema (CU-56).

## CU-27 y CU-28: Enviar factura y gestionar el fallo

**CU-27. Enviar la factura.** El Usuario operativo pide enviar una factura emitida y `ProxyEnvio` comprueba que el cliente está en su cartera. `ServicioEnvio.enviarFactura()`:

1. Obtiene el contacto de facturación del cliente y comprueba el consentimiento para su canal preferido. WhatsApp solo con un número válido y consentimiento (RB-28).
2. Compone el texto con la plantilla (`generarTexto()`) y obtiene el PDF de `GestorDocumentos`.
3. Crea el `Mensaje`, registra el intento y lo envía por `CanalEnvio` (patrón Adapter). En el diagrama, `AdaptadorCorreo` llama al servicio de correo simulado.
4. Según el resultado:
   - **Aceptado:** marca el mensaje como enviado y pide al área 3 que pase la factura a `ENVIADA`.
   - **Rechazado:** marca el mensaje como fallido con el motivo, pide al área 3 `FALLO_ENVIO` y emite «fallos de envío». El área 7 (`ManejadorAlertasEnvio`) crea la alerta de la pantalla de trabajo (CU-37).

**CU-28. Gestionar el fallo.** Desde la alerta, el usuario consulta los mensajes de la factura (`consultarMensajes()`) y ve el motivo del fallo. Si es un dato de contacto erróneo, lo corrige (CU-03). Después reintenta con `reintentarEnvio()`. Si vuelve a fallar se emite de nuevo «fallos de envío», y con tres fallos seguidos el área 7 abre una incidencia (FE-1, FR-80).

**Decisiones**

- **El área 5 no toca la factura.** Pide el cambio de estado de envío al área 3 (`registrarEstadoEnvio()`), y cada cambio deja su historial (tipo ENVIO, FR-09).
- **El reintento usa el mismo mensaje y la misma factura.** Solo suma un intento: la factura no se duplica ni consume numeración.
- **Detecta el área 5 y avisa el área 7.** El área 5 no sabe nada de alertas ni de incidencias; solo emite el evento.
- Corregir el contacto es otro caso de uso (CU-03) y aparece como referencia.

## CU-48: Acceder al sistema

La persona escribe su email y su credencial, y la interfaz llama a `ServicioAcceso.autenticar()`. No pasa por el proxy, porque todavía no hay solicitante. El email se pasa a minúsculas antes de buscarlo. Hay un diagrama por cada resultado:

- **Diagrama 1. Acceso correcto.** Comprueba que la cuenta no está bloqueada (`estaBloqueado()`) y la credencial. Pone los intentos fallidos a 0 (`reiniciarIntentos()`), crea la `Sesion`, deja el usuario en el `ContextoSeguridad` (`establecer()`) y registra el acceso en la auditoría.
- **Diagrama 2. Credencial incorrecta.** Si el email no existe, solo registra el fallo. Si existe, suma un intento fallido (`registrarIntentoFallido()`); al quinto seguido, la cuenta queda bloqueada 15 minutos (A-07).
- **Diagrama 3. Cuenta bloqueada.** No comprueba la credencial ni suma intentos. Registra el intento y responde hasta cuándo dura el bloqueo.

| Condición (en este orden) | Respuesta | Efecto en los intentos | Auditoría | Diagrama |
|---|---|---|---|---|
| El email no existe | «Credenciales incorrectas» | Ninguno (no hay usuario) | `LOGIN_FALLIDO`, sin usuario | 2 |
| Existe y `estaBloqueado(ahora)` | «Cuenta bloqueada hasta…» | Ninguno: no se comprueba la credencial | `LOGIN_BLOQUEADO` | 3 |
| Existe, no bloqueado, credencial incorrecta | «Credenciales incorrectas» (la misma que sin email) | +1; al 5.º seguido, `bloqueadoHasta = ahora + 15 min` (A-07) | `LOGIN_FALLIDO` | 2 |
| Existe, no bloqueado, credencial correcta | Acceso concedido y sesión | Vuelven a 0 | `LOGIN` | 1 |

El bloqueo se levanta solo al pasar `bloqueadoHasta`, sin intervención. Una sesión abierta caduca a los 30 minutos sin actividad (A-06): `validarSesion()` la rechaza en la siguiente petición.

**Decisiones**

- **El mismo error si el email no existe y si la credencial no coincide,** para no revelar qué emails están dados de alta.
- **`ServicioAcceso` registra él mismo en la auditoría,** porque el inicio de sesión no pasa por el proxy.
- **La caducidad de la sesión** (30 minutos sin actividad, A-06) la comprueba `validarSesion()` en cada petición. No hace falta una tarea programada.

## CU-22 y CU-23: Proponer una excepción y resolverla

**CU-22. Proponer una excepción de prorrateo.** El Usuario operativo propone no cobrar el prorrateo del primer mes de una facturación recurrente. La factura todavía no existe, así que la propuesta va sobre la `ConfiguracionRecurrente`. `ProxyAprobaciones` comprueba que el cliente está en su cartera (FE-1, RB-15). `ServicioAprobaciones.solicitarExcepcionProrrateo()` toma el solicitante del `ContextoSeguridad`, lee de la configuración el importe que se dejaría de facturar (`calcularPrimeraCuota()`) y crea la `SolicitudExcepcion` PENDIENTE. Al guardarla emite «solicitud creada», y el área 7 (`ManejadorSolicitudesResueltas`) avisa a cada aprobador (paso 4).

La **propuesta de una factura** (descuento, importe o fecha manual) no se repite: es el diagrama 2 de CU-15, con el tipo de la modificación y el motivo de `DatosFactura`. La factura queda pendiente de aprobación sin número (RB-25).

**CU-23 (1). Aprobar.** El Administrador abre la bandeja con `listarPendientes()` y aprueba una solicitud. `ServicioAprobaciones.aprobar()` toma el aprobador del `ContextoSeguridad`, lee el umbral de `ConfiguracionGlobal` y comprueba dos casos, que son las alternativas del diagrama:

- **FE-1, autoaprobación:** el aprobador es quien la pidió (FR-74). No aplica al Superadministrador: sus solicitudes se aprueban al crearse (Q-11, RB-04).
- **FA-1, supera el umbral:** el importe supera el umbral y el aprobador no es Superadministrador (RB-04). La solicitud sigue pendiente hasta que la resuelva un Superadministrador.

Si puede aprobar, `s.aprobar()` guarda el aprobador, el comentario y la fecha (paso 4), y el servicio emite «solicitud resuelta». El área 3 (`alResolverSolicitud()`) aplica lo aprobado (paso 5): en una excepción de prorrateo llama a `aplicarExcepcionSinProrrateo()`; en una factura, la emite como en el diagrama 1 de CU-15. El área 7 avisa al solicitante.

**CU-23 (2). Rechazar (FA-2).** El comentario es obligatorio. `s.rechazar()` deja la solicitud rechazada y se emite «solicitud resuelta». Si era una factura, el área 3 la devuelve a borrador con `volverABorrador()`, conservando lo propuesto y dejando el historial, para que el solicitante la corrija y la reenvíe (POST-2). Si era una excepción de prorrateo, no se aplica. El área 7 avisa al solicitante con el motivo (CU-37).

**Decisiones**

- **El área 4 no toca la factura ni la configuración.** Solo resuelve la solicitud y emite el evento; quien la pidió (área 3, o área 6 en una baja contable) actúa al recibirlo. Así la dependencia va del área 3 a la 4 y no al revés.
- **El umbral lo lee el servicio, no la interfaz.** La interfaz no accede a `ConfiguracionGlobal`: todo pasa por el proxy.
- **Las comprobaciones de FE-1 y FA-1 se repiten al rechazar.** Se indica en una nota del diagrama 2 en lugar de dibujarlas otra vez.


## CU-34 y CU-35: Registrar el cobro de la pasarela y conciliar

**CU-34. Cobro notificado por la pasarela.** No hay usuario ni sesión. El receptor de webhooks (`ReceptorWebhooks`, vista 1 de la arquitectura) recibe el aviso de la pasarela, deja la `IdentidadSistema` en el `ContextoSeguridad` y entra por `ProxyCobros`, igual que el planificador. `ServicioCobros.registrarNotificacion()` solo conoce la interfaz `ReceptorNotificacionesPago`. `AdaptadorStripe` traduce el aviso de Stripe a un `MovimientoCobro` (patrón Adapter). El servicio busca en la base de datos un movimiento con el mismo origen e identificador externo:

- **Ya existe (FE-1):** el evento se ignora y no se contabiliza dos veces. La base de datos lo garantiza con `{único: origen + idExterno}`.
- **Es nuevo:** se guarda (POST-1) y se intenta `conciliarAutomaticamente()`. Si la referencia identifica una sola factura, `m.aplicarA()` crea la `Conciliacion` por el importe que cabe en el saldo; si el cobro lo supera, `ServicioFacturacion.marcarCobroExcesivo()` marca la factura y el excedente queda en el movimiento (A-28, Q-12). Si la referencia falta o es ambigua, el movimiento queda en revisión para CU-35.

**CU-35 (1). Conciliación manual.** El Administrador (PRE-3) abre la bandeja con `consultarBandejaConciliacion()`: movimientos pendientes, parciales o en revisión. Asocia un movimiento con una factura y un importe; `conciliarManualmente()` toma el usuario del `ContextoSeguridad`, comprueba el importe y la moneda, y `m.aplicarA()` crea la `Conciliacion` con quien la hizo. Si el importe es menor que el saldo, el pago queda parcial (FA-2).

**CU-35 (2). Deshacer (FA-1).** `c.deshacer()` guarda la fecha y el motivo; la fila no se borra, así queda la traza. El importe vuelve a estar sin aplicar y el movimiento reaparece en la bandeja.

En los tres casos, si el estado de cobro de la factura cambia, `recalcularEstadoCobro()` pide a `ServicioFacturacion.registrarEstadoCobro()` que lo aplique y guarde el historial, y emite «estado de cobro cambiado». `ServicioRecordatorios` (área 5) cancela los recordatorios si la factura queda pagada, o los mantiene sobre el saldo (RB-37).

**Decisiones**

- **La pasarela también pasa por el proxy,** con la `IdentidadSistema` como solicitante: así la notificación queda en la auditoría como «Sistema» y la única entrada sin proxy sigue siendo el inicio de sesión (CU-48). La conciliación automática queda sin `realizadoPor`.
- **Conciliar solo crea la `Conciliacion`.** Lo aplicado y lo sin aplicar del movimiento, y el saldo de la factura, son derivados: deshacer no tiene que recalcular nada guardado.
- **Una conciliación por movimiento y factura** mientras no se deshaga (FR-87): un segundo intento de conciliar lo mismo lo rechaza el índice único parcial de `conciliacion`.
- **El área 6 no modifica la factura.** Decide el estado de cobro, pero lo aplica el área 3, igual que el estado de envío en CU-27.
- **El dinero cobrado de más se devuelve** (diagrama 3, Q-12, RB-40). Desde la bandeja, el Administrador indica el importe; `MovimientoCobro.solicitarDevolucion()` crea la `Devolucion`, que toma el origen y la cuenta del movimiento (no se pueden elegir), y `ServicioCobros` la ejecuta con el `EjecutorDevoluciones` del mismo proveedor (Stripe o banco). Si falla, queda `FALLIDA`, el importe vuelve a estar sin aplicar y el área 7 genera una alerta.

## CU-57 y CU-58: La API externa

El sistema externo solo conoce `FachadaAPI` (patrón Facade). Las dos operaciones empiezan igual: la fachada busca el `ConsumidorAPI` por el hash de la credencial, comprueba con `autenticar()` y `haAlcanzadoLimite()`, y decide:

- **Credencial inválida o consumidor inexistente:** responde `NO_AUTORIZADA` (FE-2 de CU-57).
- **Límite alcanzado:** responde `LIMITE_EXCEDIDO` (FE-1 de CU-57).
- **Correcta:** deja la `IdentidadSistema` de la API en el `ContextoSeguridad` y llama a los servicios **a través de sus proxies**, como cualquier otra entrada.

En todos los casos guarda una `LlamadaAPI` con el resultado (POST-1).

**CU-57. Consultar datos.** La fachada pide las facturas del cliente (`consultarFacturas()`, área 3) y su saldo (`consultarSaldo()`, área 6), y devuelve un `DatosConsultaCliente`: solo los datos autorizados, en DTO, nunca las entidades del dominio.

**CU-58. Solicitar la baja de un cliente.** La fachada comprueba la baja con `comprobarBaja()` del área 2, la misma regla que aplica la interfaz en CU-12 (RB-31), y crea la `SolicitudExterna`:

- **Hay motivo (FE-1):** `s.rechazar(motivo)` y responde `RECHAZADA`.
- **No hay motivo:** el área 7 crea una tarea de revisión (`crearTarea()`), `s.validar(t)` la enlaza y responde `CORRECTA`. La baja la hace después una persona (CU-12 FA-1).
- **Reintento:** antes de crear nada, la fachada busca una `SolicitudExterna` validada de baja del mismo consumidor y cliente cuya tarea siga sin completar. Si existe, responde `CORRECTA` con esa misma solicitud y solo registra la `LlamadaAPI`: un sistema externo que repite la petición porque no recibió la respuesta no genera una segunda tarea (FR-87).

**Decisiones**

- **La fachada recibe la credencial, no el consumidor.** Una credencial mala no tiene `ConsumidorAPI`, y aun así la llamada queda registrada.
- **La API no da de baja a nadie.** Solo valida la petición y deja una tarea; la decisión sigue siendo de una persona.
- **Las mismas reglas que la interfaz.** La API no duplica validaciones: llama a las operaciones de cada área por su proxy.

## Variantes de un mismo caso de uso

Cuando un caso de uso tiene varios diagramas, todos parten de la misma situación y se separan en un único punto de decisión. Lo que hay antes de ese punto es igual en todos.

| Diagramas | Situación de partida común | Punto en que se separan | Variantes |
|---|---|---|---|
| CU-15 (1, 2) | Usuario operativo con el cliente en su cartera; factura en borrador | Comprobación del umbral (`requiereAprobacion(umbral)`) | 1: no lo supera → se emite. 2: lo supera → pendiente de aprobación y `solicitar()` al área 4 |
| CU-17 (1, 2) | Planificador; `TareaProgramada` de facturación recurrente | Al arrancar, ¿hay una `EjecucionProceso` EN_CURSO del mismo tipo? | 1: no → generación normal. 2: sí → se cierra con fallo y se relanza; la búsqueda solo encuentra lo pendiente |
| CU-19 (1, 2) | Factura original emitida | No es una alternativa: el 2 continúa al 1 cuando la rectificativa es un abono | 1: emitir la rectificativa. 2: el área 6 escucha «abono emitido» y recalcula el cobro |
| CU-23 (1, 2) | Solicitud PENDIENTE; aprobador distinto del solicitante | Decisión del aprobador | 1: aprobar. 2: rechazar (la factura vuelve a borrador) |
| CU-35 (1, 2) | Administrador en la bandeja de conciliación | Acción elegida | 1: conciliar un movimiento con una factura. 2: deshacer una conciliación vigente |
| CU-48 (1, 2, 3) | Persona sin sesión que envía email y credencial | Búsqueda del usuario, `estaBloqueado()` y credencial, en ese orden (tabla de CU-48) | 1: acceso. 2: credencial incorrecta o email inexistente. 3: cuenta bloqueada |

## Repetir sin duplicar (idempotencia)

Varias operaciones pueden llegar dos veces: un doble clic, un reintento de la pasarela, una tarea que se relanza tras una caída o un sistema externo que no recibió la respuesta. La tabla dice qué mensaje o nota de cada secuencia lo muestra y qué lo garantiza.

| Situación | Dónde se ve | Qué lo garantiza |
|---|---|---|
| Doble clic al emitir (CU-15 FE-1) | Nota final de `cu15_1` | `emitir()` solo actúa sobre un borrador: la segunda petición encuentra la factura ya emitida y no toma otro número (FR-87) |
| Generación recurrente repetida o relanzada (CU-17) | Búsqueda de `cu17_1` («sin factura ese mes») y nota de la transacción; `cu17_2` | La búsqueda excluye lo ya facturado; `{único: configuración + periodoInicio}`; una transacción por configuración (FR-100, NFR-15) |
| Reintento de un envío fallido (CU-28) | Nota final de `cu28` | `reintentarEnvio()` usa el mismo `Mensaje`: solo suma un intento; la factura no se duplica |
| Aviso de la pasarela repetido (CU-34 FE-1) | `alt` «ya existe» de `cu34` | `{único: origen + idExterno}` en `MovimientoCobro` (FR-25, FR-87) |
| Conciliar dos veces lo mismo (CU-35) | Nota tras guardar la conciliación en `cu35_1` | Índice único parcial `(movimiento, factura)` mientras no se deshaga (FR-87) |
| Reintento de la API al pedir una baja (CU-58) | `alt` «ya existe s0» de `cu58` | Búsqueda de una solicitud validada del mismo consumidor y cliente con la tarea abierta |

Qué de todo esto está además comprobado con pruebas automáticas se recoge en los escenarios de calidad de la arquitectura.

## Trazabilidad

| Diagrama | Caso de uso | Participantes / responsabilidades |
|---|---|---|
| `cu15_1_emitir_factura.puml` | CU-15 (flujo principal, FE-1 en nota) | `InterfazWeb`; `ProxyFacturacion` (RB-15, auditoría); `ServicioFacturacion` (orquesta); `GeneradorPuntual` (crea); `FacturaPuntual`, `LineaFactura`, `HistorialEstadoFactura`; `ConfiguracionGlobal` (umbral); `SerieFacturacion` (número, RB-01); `GestorDocumentos` (PDF) |
| `cu15_2_emitir_requiere_aprobacion.puml` | CU-15 FA-3, CU-22 | Los anteriores y `ServicioAprobaciones` (área 4), que crea la `SolicitudExcepcion` |
| `cu19_1_emitir_rectificativa.puml` | CU-19 (flujo principal, FE-1 y FA-1 en nota) | `ProxyFacturacion` (RB-21); `ServicioFacturacion`; `GeneradorRectificativa`; `FacturaRectificativa`; la factura original (`marcarRectificada()`); `GestorDocumentos` (PDF) |
| `cu19_2_abono_recalculo_cobro.puml` | CU-19 (abono), A-27, RB-37 | `ServicioCobros` (área 6: escucha el abono, `calcularSaldoPendiente()`); `ServicioFacturacion` (área 3: `registrarEstadoCobro()`, `marcarCobroExcesivo()`) y la factura original; `ServicioRecordatorios` (área 5, `alCambiarEstadoCobro()`) |
| `cu17_1_generar_recurrentes.puml` | CU-17 (flujo principal; FA-1 en nota) | `Planificador`, `TareaAutomatica` y `EjecucionProceso` (área 10); `ProxyFacturacion` (identidad de sistema); `ServicioFacturacion` (`generarRecurrentes()`, `emitir()`); `ConfiguracionRecurrente` (`seFactura()`, `importeVigente()`); `GeneradorRecurrente`; `FacturaRecurrente` (`aplicarProrrateo()`); `ResultadoGeneracion` (facturas y fallos por configuración) |
| `cu17_2_recuperacion_tras_caida.puml` | CU-17 (recuperación), FR-100, CU-56 | `Planificador` y `EjecucionProceso` (`registrarFallo()`, `finalizar()`); `TareaAutomatica`; `ProxyFacturacion`; `ServicioFacturacion` |
| `cu27_enviar_factura.puml` | CU-27, RB-28, FR-09 | `ProxyEnvio`; `ServicioEnvio` (`enviarFactura()`); `Cliente` (`contactoFacturacion()`) y `Contacto` (`tieneConsentimiento()`) (área 1); `PlantillaComunicacion` (`generarTexto()`); `GestorDocumentos` (PDF); `Mensaje`; `AdaptadorCorreo` y `ServicioCorreoSimulado` (Adapter); `ServicioFacturacion` y `Factura` (`registrarEstadoEnvio()`) |
| `cu28_gestionar_fallo_envio.puml` | CU-28 (FE-1 en nota), CU-03 (referencia), FR-80 | `ProxyEnvio`; `ServicioEnvio` (`consultarMensajes()`, `reintentarEnvio()`); `Mensaje` (`registrarIntento()`, `marcarEnviado()`, `marcarFallido()`); `AdaptadorCorreo`; `ServicioFacturacion` |
| `cu48_1_acceso_correcto.puml` | CU-48 (flujo principal), A-06 | `ServicioAcceso` (`autenticar()`); `Usuario` (`estaBloqueado()`, `reiniciarIntentos()`); `Sesion`; `ContextoSeguridad` (`establecer()`); `RegistroAuditoria` |
| `cu48_2_credencial_incorrecta.puml` | CU-48 (credencial incorrecta), A-07 | `ServicioAcceso`; `Usuario` (`estaBloqueado()`, `registrarIntentoFallido()`); `RegistroAuditoria` |
| `cu48_3_cuenta_bloqueada.puml` | CU-48 (cuenta bloqueada), A-07 | `ServicioAcceso`; `Usuario` (`estaBloqueado()`); `RegistroAuditoria` |
| `cu22_proponer_excepcion_prorrateo.puml` | CU-22 (flujo principal; FE-1 en nota), RB-25 | `ProxyAprobaciones` (RB-15); `ServicioAprobaciones` (`solicitarExcepcionProrrateo()`); `ContextoSeguridad` (`solicitanteActual()`); `ConfiguracionRecurrente` (`calcularPrimeraCuota()`); `SolicitudExcepcion`; `ManejadorSolicitudesResueltas` y `ServicioNotificaciones` (área 7) |
| `cu23_1_aprobar_solicitud.puml` | CU-23 (flujo principal, FE-1, FA-1), FR-74, RB-04 | `ProxyAprobaciones`; `ServicioAprobaciones` (`listarPendientes()`, `aprobar()`); `ContextoSeguridad`; `ConfiguracionGlobal` (umbral); `SolicitudExcepcion` (`aprobar()`); `ServicioFacturacion` (`alResolverSolicitud()`); `ConfiguracionRecurrente` (`aplicarExcepcionSinProrrateo()`); `ManejadorSolicitudesResueltas` |
| `cu23_2_rechazar_solicitud.puml` | CU-23 FA-2, POST-2, CU-37 | `ProxyAprobaciones`; `ServicioAprobaciones` (`rechazar()`); `SolicitudExcepcion` (`rechazar()`); `ServicioFacturacion` (`alResolverSolicitud()`); `Factura` (`volverABorrador()`); `HistorialEstadoFactura`; `ManejadorSolicitudesResueltas` y `ServicioNotificaciones` (área 7) |
| `cu34_registrar_cobro_pasarela.puml` | CU-34 (flujo principal, FE-1), A-28, NFR-27 | `ReceptorWebhooks`; `ProxyCobros` (identidad de sistema); `ServicioCobros` (`registrarNotificacion()`, `conciliarAutomaticamente()`, `calcularSaldoPendiente()`, `recalcularEstadoCobro()`); `AdaptadorStripe` (`traducirNotificacion()`, Adapter); `MovimientoCobro` (`aplicarA()`, `marcarEnRevision()`); `Conciliacion`; `ServicioFacturacion` y `Factura` (`marcarCobroExcesivo()`, `registrarEstadoCobro()`); `ServicioRecordatorios` (área 5) |
| `cu35_1_conciliar_manualmente.puml` | CU-35 (flujo principal, FE-1, FA-2), FR-87, RB-37 | `ProxyCobros`; `ServicioCobros` (`consultarBandejaConciliacion()`, `conciliarManualmente()`, `recalcularEstadoCobro()`); `ContextoSeguridad`; `MovimientoCobro` (`aplicarA()`); `Conciliacion`; `ServicioFacturacion` y `Factura` (`registrarEstadoCobro()`); `ServicioRecordatorios` (área 5) |
| `cu35_3_devolver_excedente.puml` | CU-35 FA-3, RB-40, Q-12 | `ProxyCobros`; `ServicioCobros` (`devolverExcedente()`); `ContextoSeguridad`; `MovimientoCobro` (`solicitarDevolucion()`); `Devolucion` (`marcarEjecutada()`, `marcarFallida()`); `EjecutorDevoluciones` (`devolver()`) |
| `cu35_2_deshacer_conciliacion.puml` | CU-35 FA-1, RB-37 | `ProxyCobros`; `ServicioCobros` (`deshacerConciliacion()`, `recalcularEstadoCobro()`); `ContextoSeguridad`; `Conciliacion` (`deshacer()`); `ServicioFacturacion` y `Factura` (`registrarEstadoCobro()`); `ServicioRecordatorios` (área 5) |
| `cu57_consultar_datos_api.puml` | CU-57 (flujo principal, FE-1, FE-2), POST-1, NFR-50 | `FachadaAPI` (Facade, `consultarDatos()`); `ConsumidorAPI` (`autenticar()`, `haAlcanzadoLimite()`); `LlamadaAPI`; `ContextoSeguridad` (`IdentidadSistema`); `ProxyFacturacion` y `ServicioFacturacion` (`consultarFacturas()`); `ProxyCobros` y `ServicioCobros` (`consultarSaldo()`); `DatosConsultaCliente` |
| `cu58_enviar_solicitud_api.puml` | CU-58 (flujo principal, FE-1, reintento), CU-12 FA-1, RB-31, FR-87 | `FachadaAPI` (`enviarSolicitud()`, sin duplicar ante reintentos); `ConsumidorAPI`; `LlamadaAPI`; `ContextoSeguridad`; `ProxyRelacionComercial` y `ServicioRelacionComercial` (`comprobarBaja()`); `SolicitudExterna` (`rechazar()`, `validar()`); `ProxyNotificaciones` y `ServicioNotificaciones` (`crearTarea()`); `Tarea` |
| `tarea_1_vencimientos.puml` | Transición «Pendiente → Vencida», CU-56 (fallo de la tarea) | `Planificador`, `TareaAutomatica` y `EjecucionProceso` (área 10); `ProxyCobros` (identidad de sistema); `ServicioCobros` (`actualizarVencimientos()`); `ServicioFacturacion` y `Factura` (`registrarEstadoCobro()`) |
| `tarea_2_impagos.puml` | UR-92, UR-93, CU-37 (alerta) | `Planificador`, `TareaAutomatica` y `EjecucionProceso` (área 10); `ProxyCobros`; `ServicioCobros` (`comprobarImpagos()`, `estaVencida()`, `consultarSaldo()`); `ConfiguracionGlobal` (límites); `ManejadorAlertasCobro` y `ServicioNotificaciones` (área 7) |

## Consistencia

- **Con el diagrama de clases.** Los participantes y operaciones del dominio y de los servicios existen en los diagramas de clases con el mismo nombre y los mismos parámetros. `InterfazWeb` es un componente de la arquitectura, no una clase. Cada servicio tiene su proxy (`ProxyFacturacion`, `ProxyAprobaciones`, `ProxyEnvio`, `ProxyCobros`…), que implementa la misma interfaz que el servicio; el diagrama de clases del área 9 dibuja dos como ejemplo y nombra el resto. `GestorDocumentos` es infraestructura, con sus operaciones (`guardar()`, `generarPdf()`, `obtenerPdf()`) declaradas en los diagramas de las áreas 1 y 5. `comprobarCredencial()` (CU-48) es una operación privada de `ServicioAcceso`.
- **Con la arquitectura.** Los participantes siguen las capas de la vista 1: la interfaz y la API entran por el proxy de permisos, el proxy llama al servicio del área, y el servicio usa el dominio, la configuración, el gestor de documentos y la persistencia. Los avisos en verde son los mismos que las flechas verdes de la vista 2.
- **Comprobación automática.** Un script (`trabajo_interno/revision_contratos.py`) recorre los mensajes de todas las secuencias y comprueba que cada operación existe en la clase del participante con el mismo número y tipo de argumentos. El resultado y las correcciones están en el apartado «Contratos entre áreas» del diagrama de clases.
- **Diferencia de nivel de abstracción.** Las secuencias no muestran el mecanismo de los eventos (Observer, Entrega 3) ni las clases de persistencia: el acceso a la base de datos se resume en un mensaje.
