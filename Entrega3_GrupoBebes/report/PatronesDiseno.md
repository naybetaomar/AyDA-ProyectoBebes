# Patrones de diseño
**Equipo:** Bebés · **Versión:** 1.0 (10/12/2026)

Este documento reúne los patrones que usa el diseño de Turbine. Los cinco primeros (PD-01 a PD-05) ya estaban en la Entrega 2 y aquí se documentan con el formato de ficha. Los tres últimos (PD-06 a PD-08) se añaden en esta entrega. Todos responden a un problema concreto del sistema: se han elegido por necesidad, no por cantidad, y el apartado 3 explica los que se consideraron y se descartaron.

Las rutas de los modelos son relativas a esta carpeta (`report/`). Los diagramas de la Entrega 2 que han cambiado están en `../entrega2_updated/`. Los que no han cambiado son los de la Entrega 2 entregada (`entrega2.pdf`); en el repositorio del grupo están en `Entrega2_GrupoBebes/entrega2/`.

## 1. Resumen

| ID | Patrón | Categoría | Problema concreto | Elemento afectado |
|---|---|---|---|---|
| PD-01 | Factory Method | Creacional | Tres tipos de factura con los mismos pasos de creación, y solo cambia la clase que se crea | `GeneradorFactura` y subclases (área 3) |
| PD-02 | Adapter | Estructural | Cada proveedor de cobro (pasarela, banco) tiene su propia interfaz para avisar de un pago, dar extractos y hacer devoluciones | `ReceptorNotificacionesPago`, `ProveedorExtractos`, `EjecutorDevoluciones` (área 6) |
| PD-03 | Adapter | Estructural | Cada canal de envío (correo simulado, SendGrid, WhatsApp) tiene su propia interfaz | `CanalEnvio` y adaptadores (área 5) |
| PD-04 | Proxy (de protección) | Estructural | Permisos por rol y cartera, y auditoría, en todas las operaciones de todas las áreas | `ProxyPermisos` y un proxy por servicio (área 9) |
| PD-05 | Facade | Estructural | Los sistemas externos necesitan un punto de entrada simple que aplique las mismas reglas que la interfaz | `FachadaAPI` (área 11) |
| PD-06 | Observer | Comportamiento | Unas áreas deben reaccionar a lo que pasa en otras sin que estas las conozcan | `PublicadorEventos`, `EscuchadorEventosDominio` (área 7) |
| PD-07 | State | Comportamiento | Lo que se puede hacer con una factura depende de su estado documental, y una emitida no se puede tocar | `EstadoFactura` y subclases (área 3) |
| PD-08 | Command | Comportamiento | El planificador lanza muchas tareas distintas, de áreas distintas, y debe registrarlas, reintentarlas y relanzarlas igual | `TareaAutomatica` y tareas concretas (área 10) |

## 2. Documentación de cada aplicación

### PD-01 — Factory Method: creación de los tipos de factura

**Contexto y trazabilidad:** área 3. Clases `GeneradorFactura`, `GeneradorPuntual`, `GeneradorRecurrente`, `GeneradorRectificativa`, `Factura` y subclases. Casos de uso CU-15 (factura puntual), CU-17 (recurrentes) y CU-19 (rectificativa); RB-01, RB-25.

**Problema de diseño:** las tres clases de factura se crean siguiendo los mismos pasos: validar los datos, calcular los totales y comprobar si supera el umbral de aprobación (RB-25). Lo único que cambia es qué clase se instancia y qué datos propios lleva (la configuración recurrente o la factura original). Sin el patrón, `ServicioFacturacion` tendría un `switch` por tipo en cada operación de emisión. Esa lógica común quedaría repetida o mezclada, y un tipo nuevo obligaría a tocar el servicio.

**Intención y justificación:** el Factory Method deja la secuencia común en la clase base (`generar()`) y delega la creación a un método que redefine cada subclase (`crearFactura()`). Favorece el principio abierto/cerrado: un tipo nuevo es una subclase nueva y el servicio no cambia. Es preferible a una fábrica simple con `switch` porque la parte común (validar, totales, umbral) también queda en un único sitio.

**Participantes:**

| Rol del patrón | Clase/interfaz concreta | Responsabilidad |
|---|---|---|
| Creator | `GeneradorFactura` | `generar()`: valida, llama a `crearFactura()`, calcula totales y comprueba el umbral |
| ConcreteCreator | `GeneradorPuntual`, `GeneradorRecurrente`, `GeneradorRectificativa` | `crearFactura()`: crea su tipo de factura |
| Product | `Factura` (abstracta) | Interfaz común de las facturas |
| ConcreteProduct | `FacturaPuntual`, `FacturaRecurrente`, `FacturaRectificativa` | Cada tipo, con sus datos propios |

**Estructura:**

![PD-01 Factory Method](../diagrams/pd01_factory_method_clases.png)

Fuente: `../entrega2_updated/entrega2/diagramas/clases/area03/area3_2_factory_method.puml`.

**Comportamiento:** en CU-15 (`cu15_1_emitir_factura`), `ServicioFacturacion` llama a `GeneradorPuntual.generar(datos)`. Esta ejecuta los pasos comunes y llama a su `crearFactura()`. Con CU-17 y CU-19 ocurre igual con sus generadores.

**Consecuencias:** el servicio no conoce las clases concretas y los pasos comunes no se duplican. A cambio, hay una jerarquía de generadores paralela a la de facturas (cuatro clases más). Cambio futuro que facilita: una factura proforma o de anticipo sería `GeneradorProforma` y `FacturaProforma`, sin tocar `ServicioFacturacion`.

**Integración:** sin cambios de estructura respecto a la Entrega 2. Las secuencias usan ahora `requiereAprobacion(umbral : UmbralAprobacion)`, por la decisión del cliente Q-01.

### PD-02 — Adapter: proveedores de cobro

**Contexto y trazabilidad:** área 6. Clases `ReceptorNotificacionesPago`, `ProveedorExtractos`, `EjecutorDevoluciones`, `AdaptadorStripe` y `AdaptadorBanco`. Casos de uso CU-34 (cobro por la pasarela), CU-35 (conciliar y devolver); FR-25, NFR-27, RB-40.

**Problema de diseño:** el cobro llega por dos proveedores (Stripe y el banco), cada uno con su API y su formato. Si `ServicioCobros` hablara directamente con ellos, conocería el formato de cada uno y cambiar de proveedor obligaría a modificarlo (en contra de NFR-27). Además, la devolución del dinero cobrado de más (Q-12) tiene que salir **por el mismo proveedor** del que entró, así que el servicio necesita una forma uniforme de pedírsela a cualquiera de ellos.

**Intención y justificación:** el Adapter traduce la interfaz de cada proveedor a interfaces propias del sistema. Se usan **tres interfaces pequeñas** (recibir avisos, leer extractos, devolver) en lugar de una grande: así ningún adaptador implementa operaciones que su proveedor no ofrece (principio de segregación de interfaces). Es preferible a llamar a cada API desde el servicio porque el formato de cada proveedor queda encerrado en su adaptador.

**Participantes:**

| Rol del patrón | Clase/interfaz concreta | Responsabilidad |
|---|---|---|
| Target | `ReceptorNotificacionesPago`, `ProveedorExtractos`, `EjecutorDevoluciones` | Lo que `ServicioCobros` necesita: traducir un aviso, obtener movimientos, devolver |
| Adapter | `AdaptadorStripe`, `AdaptadorBanco` | Traducen entre el sistema y la API de cada proveedor |
| Adaptee | `ClienteStripe`, `ApiBanco` (externos, simulados) | Interfaces de los proveedores, que no se modifican |
| Client | `ServicioCobros` | Usa solo las interfaces Target; elige el adaptador según `MovimientoCobro.origen` |

**Estructura:**

![PD-02 Adapter de cobros](../diagrams/pd02_adapter_cobros_clases.png)

Fuente: `../entrega2_updated/entrega2/diagramas/clases/area06/area6_2_adapter_servicio.puml`.

**Comportamiento:** en CU-34 (`cu34_registrar_cobro_pasarela`), el receptor de webhooks entrega el aviso y `AdaptadorStripe.traducirNotificacion()` lo convierte en un `MovimientoCobro`. En la devolución (`cu35_3_devolver_excedente`, nueva), `ServicioCobros` elige el `EjecutorDevoluciones` según el origen del movimiento y llama a `devolver()`. Stripe hace el reembolso del cargo y el banco, una transferencia a la cuenta del ordenante.

**Consecuencias:** cambiar o añadir un proveedor (por ejemplo, PayPal) es escribir otro adaptador. Si devuelve dinero, implementa también `EjecutorDevoluciones`. El coste es una clase por proveedor y la traducción de datos en cada una. La garantía de «misma cuenta» no depende del adaptador: la `Devolucion` no guarda cuenta propia y la toma del movimiento.

**Integración:** respecto a la Entrega 2, se añade la interfaz `EjecutorDevoluciones`, que implementan los dos adaptadores (decisión Q-12, RB-40).

### PD-03 — Adapter: canales de envío

**Contexto y trazabilidad:** área 5. Clases `CanalEnvio`, `AdaptadorCorreo`, `AdaptadorSendGrid` y `AdaptadorWhatsApp`. Casos de uso CU-27 y CU-28; NFR-27, A-03, Q-05.

**Problema de diseño:** las facturas y los recordatorios se envían por correo o WhatsApp. En la demo estos servicios estaban simulados, y el cliente ha pedido poder enviar correos reales (Q-05). Si `ServicioEnvio` llamara a cada servicio directamente, pasar del correo simulado a SendGrid obligaría a modificarlo.

**Intención y justificación:** es la misma solución que en PD-02. `CanalEnvio` es la interfaz que necesita el sistema (`enviar(mensaje)`) y cada adaptador la traduce a su proveedor. El adaptador de correo se elige por configuración (`proveedor_correo = SIMULADO | SENDGRID`), así que el cambio no toca el código del servicio.

**Participantes:**

| Rol del patrón | Clase/interfaz concreta | Responsabilidad |
|---|---|---|
| Target | `CanalEnvio` | `enviar(mensaje)`, que devuelve si se ha enviado |
| Adapter | `AdaptadorCorreo`, `AdaptadorSendGrid`, `AdaptadorWhatsApp` | Construyen la petición de cada proveedor a partir del `Mensaje` |
| Adaptee | `ServicioCorreoSimulado`, `ApiSendGrid`, `ServicioWhatsAppSimulado` | Servicios externos |
| Client | `ServicioEnvio` | Elige el canal según el contacto (RB-28) y la configuración |

**Estructura:**

![PD-03 Adapter de envío](../diagrams/pd03_adapter_envio_clases.png)

Fuente: `../entrega2_updated/entrega2/diagramas/clases/area05/area5_2_servicios_adapter.puml`.

**Comportamiento:** en CU-27 (`cu27_enviar_factura`), `ServicioEnvio` crea el `Mensaje` y llama a `CanalEnvio.enviar()`. Si falla, el reintento automático (`reintentarEnviosFallidos()`, Q-03) vuelve a usar el mismo canal con el mismo mensaje.

**Consecuencias:** pasar de la simulación a un proveedor real ha supuesto una clase nueva y una clave de configuración. El coste es que cada proveedor tiene sus propios límites (SendGrid, por ejemplo, 100 correos al día en su prueba gratuita), y el adaptador debe traducir sus errores a un resultado uniforme.

**Integración:** respecto a la Entrega 2, se añaden `AdaptadorSendGrid` y `ApiSendGrid`.

### PD-04 — Proxy de protección: permisos y auditoría

**Contexto y trazabilidad:** área 9. Clases `ProxyPermisos`, un proxy por servicio (`ProxyFacturacion`, `ProxyCobros`, `ProxyUsuarios`…), `ControlAcceso`, `ContextoSeguridad` y `RegistroAuditoria`. RB-15, RB-21, RB-22, NFR-03, `Matriz_permisos.md`.

**Problema de diseño:** cada operación de cada área debe comprobar el rol y la cartera del solicitante y dejar constancia en la auditoría. Hacerlo dentro de cada servicio repetiría la misma lógica en once áreas, y bastaría olvidarla en un método para abrir un agujero de seguridad.

**Intención y justificación:** cada servicio tiene un proxy con **su misma interfaz**. El proxy comprueba el permiso y registra la auditoría antes de delegar en el servicio real. Las comprobaciones quedan en un único sitio y los servicios solo contienen lógica de negocio. El solicitante lo da `ContextoSeguridad`, así que ninguna firma cambia. Es preferible a comprobar dentro de cada servicio (lógica repetida) y a un filtro genérico en la entrada (que no conoce el cliente ni la factura afectados).

**Participantes:**

| Rol del patrón | Clase/interfaz concreta | Responsabilidad |
|---|---|---|
| Subject | `IServicioFacturacion`, `IServicioUsuarios`… | Interfaz común del proxy y del servicio |
| RealSubject | `ServicioFacturacion`, `ServicioUsuarios`… | La lógica de negocio |
| Proxy | `ProxyPermisos` (abstracto), `ProxyFacturacion`, `ProxyUsuarios`… | `autorizarYRegistrar()` y delegación |
| (apoyo) | `ControlAcceso`, `ContextoSeguridad`, `RegistroAuditoria` | Decidir el permiso, saber quién pide, registrar |

**Estructura:**

![PD-04 Proxy de permisos](../diagrams/pd04_proxy_permisos_clases.png)

Fuente: `../entrega2_updated/entrega2/diagramas/clases/area09/area9_2_patron_proxy_permisos.puml`.

**Comportamiento:** todas las secuencias con interfaz o API entran por el proxy. Por ejemplo, en `cu35_3_devolver_excedente`, `ProxyCobros.autorizarYRegistrar()` se ejecuta antes de `ServicioCobros.devolverExcedente()`. Un rechazo lanza `AccesoDenegado` y también queda auditado.

**Consecuencias:** las reglas de acceso se cambian en un solo sitio, y la auditoría no depende de que cada desarrollador se acuerde de ella. El coste es una clase proxy por servicio y una indirección más en cada llamada. Cambio futuro que facilita: las operaciones nuevas de esta entrega (`solicitarReasignacion()`, `cederSuperadministracion()`, `devolverExcedente()`) se protegen añadiéndolas al proxy y a `OperacionProtegida`, sin tocar `ControlAcceso`.

**Integración:** se añaden las operaciones protegidas `SOLICITAR_REASIGNACION`, `RESOLVER_REASIGNACION` y `CEDER_SUPERADMINISTRACION` (decisiones Q-10 y Q-13).

### PD-05 — Facade: API para sistemas externos

**Contexto y trazabilidad:** área 11. Clase `FachadaAPI`. CU-57 (consultar datos) y CU-58 (pedir una baja); RB-31, FR-87.

**Problema de diseño:** un sistema externo necesita consultar un cliente o pedir una baja. Hacerlo implica autenticar al consumidor, comprobar su límite de llamadas, registrar cada llamada y usar los servicios de varias áreas (2, 3, 6 y 7) con sus proxies. Exponer todo eso al exterior acoplaría a los integradores con la estructura interna.

**Intención y justificación:** la fachada ofrece dos operaciones simples (`consultarDatos()` y `enviarSolicitud()`) y orquesta por dentro las llamadas a las áreas, **a través de sus proxies**: la API aplica las mismas reglas que la interfaz (RB-31). Es preferible a publicar los servicios internos porque estos pueden cambiar sin romper a los integradores.

**Participantes:**

| Rol del patrón | Clase/interfaz concreta | Responsabilidad |
|---|---|---|
| Facade | `FachadaAPI` | Autentica, limita, registra y orquesta |
| Subsistema | Proxies y servicios de las áreas 2, 3, 6 y 7; `ConsumidorAPI`, `LlamadaAPI`, `SolicitudExterna` | Hacen el trabajo real |
| Client | Sistema externo | Solo conoce la fachada |

**Estructura:**

![PD-05 Facade de la API](../diagrams/pd05_facade_api_clases.png)

Fuente: `area11_api_externa.puml`, sin cambios desde la Entrega 2 (en el repositorio, `Entrega2_GrupoBebes/entrega2/diagramas/clases/area11/`).

**Comportamiento:** secuencias `cu57_consultar_datos_api` y `cu58_enviar_solicitud_api`. Esta última no duplica la solicitud si el sistema externo repite la petición.

**Consecuencias:** se oculta la estructura interna y se centraliza el control de la API. El coste es que la fachada crece con cada operación nueva que se publique. Cambio futuro que facilita: versionar la API (por ejemplo, una v2 con más datos) sin cambiar los servicios.

**Alcance en la demo:** la demo no publica la API externa; sus tablas (`consumidor_api`, `llamada_api` y `solicitud_externa`) existen en el script, pero están vacías (ver `ImplementacionOpcional.md`). El patrón responde a un requisito del cliente (FR-87, CU-57 y CU-58), no a la demo. Es necesario y no solo un nombre porque la fachada hace trabajo propio que ningún servicio interno hace: autenticar al consumidor con su clave, aplicar su límite de llamadas, registrar cada llamada y no duplicar una solicitud repetida. Sin ella, cada integrador tendría que conocer y llamar en orden a los proxies de cuatro áreas.

**Integración:** sin cambios respecto a la Entrega 2.

### PD-06 — Observer: avisos entre áreas

**Contexto y trazabilidad:** áreas 3, 4, 5, 6, 7 y 9. Clases nuevas `PublicadorEventos`, `EventoDominio` y `TipoEvento`, y la interfaz `EscuchadorEventosDominio` (ya existía, con otra firma). Eventos: abono emitido (A-27), solicitud creada o resuelta (CU-22, CU-23, CU-36), estado de cobro cambiado (RB-37), impago sobre el límite (UR-92), fallos de envío (FR-80), devolución fallida (RB-40) y rol cambiado (RB-42).

**Problema de diseño:** varias áreas tienen que reaccionar a lo que pasa en otras. Cuando se emite un abono, cobros recalcula la factura original. Cuando cambia el estado de cobro, recordatorios cancela o reanuda los avisos. Cuando se resuelve una solicitud, facturación, cobros y notificaciones actúan. Si el emisor llamara directamente a cada interesado, facturación dependería de cobros, cobros de recordatorios… Se crearían dependencias circulares entre áreas, en contra de la regla del diseño de que la lógica entre áreas va en un solo sentido, y cada interesado nuevo obligaría a modificar al emisor.

**Intención y justificación:** el Observer invierte la dependencia: el emisor publica un `EventoDominio` y los interesados, suscritos a ese tipo de evento, reaccionan. Se usa la **variante con un publicador central** (canal de eventos) en lugar de que cada servicio guarde su lista de observadores. Hay ocho tipos de evento y cinco emisores distintos, y un único `PublicadorEventos` evita repetir la gestión de suscripciones. Favorece el bajo acoplamiento y el principio abierto/cerrado: un interesado nuevo se suscribe sin tocar al emisor. Es preferible a las llamadas directas por lo dicho, y a una cola de mensajes externa porque el sistema es un monolito y no necesita esa complejidad.

**Participantes:**

| Rol del patrón | Clase/interfaz concreta | Responsabilidad |
|---|---|---|
| Subject | `PublicadorEventos` | `suscribir()` y `publicar()`; entrega cada evento a sus suscritos |
| Observer | `EscuchadorEventosDominio` | `alOcurrirEvento(evento)` |
| ConcreteObserver | `ServicioCobros`, `ServicioFacturacion`, `ServicioRecordatorios`, `ManejadorAlertasCobro`, `ManejadorAlertasEnvio`, `ManejadorSolicitudesResueltas`, `ManejadorCambiosRol` | Reaccionan a los eventos a los que están suscritos |
| (estado notificado) | `EventoDominio`, `TipoEvento` | Qué ha pasado, cuándo y sobre qué entidad |
| (emisores) | `ServicioFacturacion`, `ServicioAprobaciones`, `ServicioCobros`, `ServicioEnvio`, `ServicioUsuarios` | Publican sin saber quién escucha |

**Estructura:**

![PD-06 Observer: clases](../diagrams/pd06_observer_clases.png)

Fuente: `../sources/pd06_observer_clases.puml`.

**Comportamiento:** cuando se emite un abono (CU-19), `ServicioFacturacion` publica `ABONO_EMITIDO`. `PublicadorEventos` se lo entrega a `ServicioCobros`, que recalcula la original. Si su estado de cobro cambia, cobros publica `ESTADO_COBRO_CAMBIADO` y lo recibe `ServicioRecordatorios`. Ninguno conoce al siguiente.

![PD-06 Observer: secuencia](../diagrams/pd06_observer_secuencia.png)

Fuente: `../sources/pd06_observer_secuencia.puml`. En los diagramas de secuencia de la Entrega 2, la flecha verde «evento» resume este mecanismo.

**Consecuencias:**
- **Beneficios:** las áreas emisoras no dependen de las que escuchan y añadir un interesado no toca al emisor.
- **Costes:** el flujo es menos visible al leer el código, porque no se ve quién reacciona. Hay que decidir qué pasa si un escuchador falla. Decisiones:
  - el evento se entrega **al confirmarse la transacción** del emisor, para que nadie reaccione a datos que luego se deshacen;
  - un fallo en un escuchador se registra como `ErrorTecnico` y no deshace la operación del emisor.
- **Cambio futuro que facilita:** enviar un correo al cliente cuando su factura queda pagada sería un escuchador nuevo de `ESTADO_COBRO_CAMBIADO`, sin tocar cobros.

**Integración:** `area7_2_patrones_notificaciones`, en `../entrega2_updated/`, incluye `PublicadorEventos`, `EventoDominio`, `TipoEvento` y `ManejadorCambiosRol`. La firma pasa de `alOcurrirEvento(evento : String, datos : Object)` a `alOcurrirEvento(evento : EventoDominio)`, con tipos concretos, y se actualizan las secuencias de CU-22 y CU-23. Las notas de `area3_2`, `area5_2` y `area6_2` indican qué servicios escuchan.

### PD-07 — State: estado documental de la factura

**Contexto y trazabilidad:** área 3. `Factura` (contexto) y las clases nuevas `EstadoFactura`, `EstadoBorrador`, `EstadoPendienteAprobacion`, `EstadoEmitida`, `EstadoRectificada` y `OperacionNoPermitida`. RB-01, RB-11, RB-25; tabla de transiciones de estado de los requisitos; CU-15, CU-19, CU-22 y CU-23.

**Problema de diseño:** lo que se puede hacer con una factura depende de su estado documental. En borrador se editan las líneas y se emite o se manda a aprobación. Pendiente de aprobación, solo se emite (si se aprueba) o vuelve a borrador (si se rechaza). Emitida, solo se rectifica. Rectificada, nada. En la Entrega 2 el estado era un enumerado, y cada método de `Factura` empezaba con un `if (estadoDocumental == …)`. Esas comprobaciones repetidas son fáciles de olvidar, y olvidarse de una permitiría, por ejemplo, editar una factura emitida, que la ley prohíbe (RB-11).

**Intención y justificación:** el State convierte cada estado en una clase que implementa solo las operaciones que admite. La clase base `EstadoFactura` lanza `OperacionNoPermitida` por defecto, así que **lo no previsto está prohibido** sin necesidad de comprobarlo. `Factura` delega cada operación documental en su estado actual. Es preferible a los condicionales porque las reglas de cada estado quedan juntas y un estado nuevo no obliga a revisar todos los métodos.

**Participantes:**

| Rol del patrón | Clase/interfaz concreta | Responsabilidad |
|---|---|---|
| Context | `Factura` | Guarda `estadoDocumental` y delega en `estado()` |
| State | `EstadoFactura` (abstracta) | Declara las operaciones documentales; por defecto las rechaza |
| ConcreteState | `EstadoBorrador`, `EstadoPendienteAprobacion`, `EstadoEmitida`, `EstadoRectificada` | Implementan lo que cada estado admite y el cambio al siguiente |

**Estructura:**

![PD-07 State: clases](../diagrams/pd07_state_clases.png)

Fuente: `../sources/pd07_state_clases.puml`. En el modelo global es el diagrama `area3_3_patron_state`.

**Comportamiento:** al emitir un borrador, `Factura.emitir()` delega en `EstadoBorrador.emitir()`. Este asigna el número de la serie (RB-01) y cambia el estado a `EMITIDA`. Si después se intenta añadir una línea, `EstadoEmitida` no redefine esa operación y se lanza `OperacionNoPermitida`.

![PD-07 State: secuencia](../diagrams/pd07_state_secuencia.png)

Fuente: `../sources/pd07_state_secuencia.puml`.

**Consecuencias:**
- **Beneficios:** las transiciones de la tabla de requisitos quedan expresadas en el código, una clase por estado.
- **Costes:** cuatro clases más.
- **Persistencia sin cambios:** los objetos estado no tienen datos, así que hay uno por estado compartido por todas las facturas, y en la base de datos se sigue guardando solo el enumerado. La tabla `factura` no cambia, y el disparador del script que impide editar líneas fuera de borrador sigue siendo la última barrera.
- **Alcance:** el estado de cobro y el de envío siguen siendo enumerados. Sus cambios los deciden otras áreas (cobros y envío), no dependen de qué operaciones admite la factura, y aplicarles el patrón añadiría clases sin resolver ningún problema.
- **Cambio futuro que facilita:** un estado «anulada antes de enviar» sería una subclase más.
- **Por qué no basta el enumerado con disparadores:** los disparadores de la base de datos impiden tocar una factura emitida, pero actúan al final, cuando la operación ya ha llegado a guardarse, y solo cubren algunas reglas. El State hace explícito en el código del dominio qué operaciones admite cada estado: la interfaz puede preguntar qué ofrecer, el error es de negocio y con un mensaje claro, y las reglas se prueban sin base de datos. Los disparadores siguen como última defensa, por si algo se salta la aplicación.

**Integración:** `area3_1_modelo_facturacion` añade `Factura.estado()` y la dependencia con `EstadoFactura`. El diagrama nuevo `area3_3_patron_state` está en `../entrega2_updated/entrega2/diagramas/clases/area03/`.

### PD-08 — Command: tareas automáticas del planificador

**Contexto y trazabilidad:** área 10. `Planificador`, `TareaAutomatica`, las tareas concretas, `EjecucionProceso` y `TareaProgramada`. CU-17 (generación recurrente y recuperación tras una caída), CU-56 (estado del sistema), FR-86, NFR-15; tareas nuevas de las decisiones Q-03 (reintentos de envío) y Q-06 (plazos de conservación).

**Problema de diseño:** el planificador lanza trece procesos de ocho áreas: facturación recurrente, recordatorios, vencimientos, reintentos de envío, conservación de datos… Todos deben ejecutarse igual: con la identidad de sistema, registrando una `EjecucionProceso` con lo procesado y los fallos, y pudiendo relanzarse tras una caída sin duplicar nada. Si el planificador llamara directamente a cada servicio, conocería trece operaciones distintas y su `ejecutar()` sería un gran `switch`.

**Intención y justificación:** el Command encapsula cada proceso en un objeto con una interfaz común (`ejecutar(ejecucion)`). El planificador (invocador) solo conoce esa interfaz: busca el comando por su tipo, prepara el contexto, lo ejecuta y registra el resultado. Relanzar o reintentar es volver a ejecutar el mismo comando. Es preferible a las llamadas directas porque desacopla cuándo se ejecuta algo (`TareaProgramada`, con su `cron`) de qué se ejecuta (la tarea) y de quién lo hace (el servicio).

**Participantes:**

| Rol del patrón | Clase/interfaz concreta | Responsabilidad |
|---|---|---|
| Command | `TareaAutomatica` | `tipo()` y `ejecutar(ejecucion)` |
| ConcreteCommand | `TareaFacturacionRecurrente`, `TareaRecordatorios`, `TareaVencimientos`, `TareaReintentoEnvios`, `TareaConservacionDatos`… (una por `TipoProceso`) | Llama al servicio de su área y anota el resultado |
| Invoker | `Planificador` | `registrar()` y `ejecutar(tipo)`: identidad de sistema, `EjecucionProceso`, finalizar |
| Receiver | Los servicios a través de sus proxies (`IServicioFacturacion`, `IServicioCobros`…) | Hacen el trabajo |
| Client | La configuración del arranque | Crea las tareas y las registra en el planificador |

**Estructura:**

![PD-08 Command](../diagrams/pd08_command_clases.png)

Fuente: `../sources/pd08_command_clases.puml`.

**Comportamiento:** lo muestran las secuencias de la Entrega 2 `cu17_1_generar_recurrentes` y `tarea_1_vencimientos`. El planificador deja la `IdentidadSistema`, crea la `EjecucionProceso`, ejecuta la tarea (que llama al servicio por su proxy y anota los fallos) y la finaliza. En `cu17_2_recuperacion_tras_caida`, el planificador cierra la ejecución interrumpida y vuelve a ejecutar el mismo comando.

**Consecuencias:**
- **Beneficios:** todas las tareas se registran, se auditan y se recuperan de la misma forma. El planificador no depende de los servicios.
- **Costes:** una clase por tipo de proceso.
- **Cambio futuro que facilita:** esta misma entrega ha añadido `REINTENTO_ENVIOS` y `CONSERVACION_DATOS` escribiendo dos comandos y registrándolos, sin tocar el `Planificador`. Lanzar una tarea a mano desde la pantalla de estado del sistema (CU-56) sería llamar a `ejecutar(tipo)` con el mismo comando.

**Integración:** `area10_2_planificador` añade `Planificador.registrar()` y una nota con los roles. Las tareas concretas se dibujan en `../sources/pd08_command_clases.puml`.

## 3. Patrones considerados y descartados

| Patrón | Dónde se planteó | Por qué no se aplica |
|---|---|---|
| Strategy | Formatos de exportación, cálculo del prorrateo o canal de envío | En la Entrega 2 se anunció para las exportaciones, pero no hay un problema real que lo justifique. La exportación es secundaria y no se ha pedido elegir entre algoritmos intercambiables. El prorrateo tiene una sola regla (RB-02). Y el canal de envío ya lo resuelve el Adapter (PD-03), porque lo que varía es el proveedor, no el algoritmo |
| Singleton | `PublicadorEventos`, `Planificador`, `ConfiguracionGlobal` | Hay una sola instancia de cada uno, pero se crea al arrancar y se pasa a quien la usa. Un Singleton dificultaría las pruebas y no aporta nada |
| Template Method | Pasos comunes de la creación de facturas | Ya forma parte del Factory Method (PD-01): `generar()` es el método plantilla que llama al método fábrica |

## 4. Evolución del diseño

| Artefacto anterior | Cambio | Motivo / patrón | Versión o enlace actualizado |
|---|---|---|---|
| `area7_2_patrones_notificaciones` | `PublicadorEventos`, `EventoDominio`, `TipoEvento`, `ManejadorCambiosRol`; nueva firma de `alOcurrirEvento()` | PD-06 | `../entrega2_updated/entrega2/diagramas/clases/area07/` |
| `cu22_proponer_excepcion_prorrateo`, `cu23_1`, `cu23_2` | `alOcurrirEvento(evento : EventoDominio)` | PD-06 | `../entrega2_updated/entrega2/diagramas/secuencias/` |
| `area3_2`, `area5_2`, `area6_2` | Notas: qué servicios implementan `EscuchadorEventosDominio` | PD-06 | `../entrega2_updated/entrega2/diagramas/clases/` |
| `area3_1_modelo_facturacion` | `Factura.estado()` y la dependencia con `EstadoFactura` | PD-07 | `../entrega2_updated/entrega2/diagramas/clases/area03/` |
| — | Nuevo diagrama `area3_3_patron_state` | PD-07 | `../entrega2_updated/entrega2/diagramas/clases/area03/` |
| `area10_2_planificador` | `Planificador.registrar()`; nota con los roles del Command | PD-08 | `../entrega2_updated/entrega2/diagramas/clases/area10/` |
| `area6_2_adapter_servicio` | Interfaz `EjecutorDevoluciones` | PD-02 (decisión Q-12) | `../entrega2_updated/entrega2/diagramas/clases/area06/` |
| `area5_2_servicios_adapter` | `AdaptadorSendGrid` | PD-03 (decisión Q-05) | `../entrega2_updated/entrega2/diagramas/clases/area05/` |
| `area9_2_patron_proxy_permisos` | Operaciones protegidas nuevas | PD-04 (decisiones Q-10, Q-13) | `../entrega2_updated/entrega2/diagramas/clases/area09/` |
| `documentacion/diagrama_clases.md` y `diagramas_secuencia.md` | Apartado de patrones, tabla de eventos y significado de la flecha verde | PD-06, PD-07, PD-08 | `../entrega2_updated/entrega2/documentacion/` |

La comprobación automática de contratos (`revision_contratos.py`, en el repositorio del grupo: `Entrega2_GrupoBebes/entrega2/trabajo_interno/`), ejecutada sobre los diagramas actualizados, revisa 218 mensajes de 22 secuencias y no encuentra discrepancias.
