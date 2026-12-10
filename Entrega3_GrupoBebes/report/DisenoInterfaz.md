# Diseño de la interfaz gráfica
**Equipo:** Bebés · **Versión:** borrador 0.1 (10/12/2026)

> **Estado del borrador.** Ya están el contexto de uso, el catálogo de pantallas, el modelo de navegación, la coherencia con el diseño y la revisión. Las fichas de cada pantalla (apartado 4) y las decisiones de usabilidad (apartado 5) se completarán cuando los bocetos de Figma incorporen las decisiones del cliente del 09/12 (ver apartado 7).

## 1. Contexto de uso

Turbine es una aplicación web interna de facturación y cobro para una pequeña empresa de servicios. La usan cuatro tipos de actor:

| Actor | Objetivo principal | Lo que ve en la interfaz |
|---|---|---|
| Usuario operativo | Gestionar sus clientes asignados: facturar, enviar, seguir cobros e incidencias | Solo su cartera (RB-15). Menú reducido: Dashboard, Clientes («Mi cartera»), Facturas, Incidencias, Mensajes |
| Administrador | Supervisar todos los clientes, aprobar excepciones, conciliar cobros, gestionar usuarios | Todos los clientes y los menús de Aprobaciones, Cobros y Usuarios |
| Superadministrador (único, Q-11) | Además, configurar el sistema y aprobar lo que supera el umbral | Todo, incluida la Configuración |
| Sistemas externos, pasarela, planificador | No usan la interfaz: entran por la API (CU-57, CU-58), los webhooks (CU-34) o las tareas programadas | — (su efecto se ve en las pantallas: cobros registrados, mensajes, alertas) |

**Dispositivos y entorno.** Ordenador de oficina como uso principal (escritorio, 1440 × 900) y móvil para consultas y acciones rápidas (390 × 844). Cada pantalla tiene las dos versiones. En escritorio la navegación es un menú lateral fijo; en móvil, una barra inferior con Inicio, Clientes, Facturas, Bandeja y Más. La sesión caduca a los 30 minutos sin actividad (A-06).

**Fuentes:** especificación de requisitos y de casos de uso actualizadas (`../entrega2_updated/entrega1-actualizada/fuentes/`), matriz de permisos y diseño de la Entrega 2.

## 2. Catálogo de pantallas

Los bocetos están en `../prototipos/boceto_figma/` (SVG) y `../prototipos/boceto_html/` (HTML), con un archivo de escritorio y otro de móvil por pantalla. Las capturas de la demo de partida están en `../prototipos/capturas_demo/`.

| ID | Pantalla | Actor | Caso(s) de uso | Objetivo | Boceto |
|---|---|---|---|---|---|
| UI-01 | Inicio de sesión | Todos | CU-48 | Entrar con correo y contraseña; recuperar la contraseña | `01_inicio_sesion` |
| UI-02 | Panel principal | Todos (contenido según el rol) | CU-37, CU-42, CU-45, CU-39 | Ver de un vistazo lo pendiente (bandeja de trabajo), las cifras y los objetivos; buscar | `02_dashboard_escritorio`, `02_dashboard_movil` |
| UI-03 | Clientes | Administrador, Superadministrador | CU-02, CU-39, CU-01, CU-07, CU-50 | Listar y filtrar todos los clientes; crear uno; delegaciones | `03_clientes` |
| UI-04 | Ficha del cliente | Usuario operativo (su cartera), Administrador | CU-02, CU-03, CU-08, CU-11, CU-12, CU-13, CU-41, CU-50 | Ver datos, relación comercial, facturas y saldo; acciones sobre el cliente | `04_ficha_cliente` |
| UI-05 | Relación comercial (ventana) | Usuario operativo, Administrador | CU-10, CU-11, CU-17 | Crear o modificar plan, fecha de inicio, condiciones y recurrencia | `05_relacion_comercial` |
| UI-06 | Facturas | Usuario operativo, Administrador | CU-33, CU-39, CU-43, CU-16 | Listar facturas por estado; exportar | `06_facturas` |
| UI-07 | Nueva factura (panel lateral) | Usuario operativo, Administrador | CU-15, CU-16, CU-22 | Crear un borrador con sus líneas; ver si necesitará aprobación | `07_factura_nueva` |
| UI-08 | Detalle de factura y acciones | Usuario operativo, Administrador | CU-27, CU-19, CU-31, CU-33, CU-36, CU-41, CU-51 | Ver una factura; enviar, registrar cobro, rectificar, marcar en disputa, baja contable | `08_factura_detalle` |
| UI-09 | Incidencias | Usuario operativo, Administrador | CU-40, CU-41 | Seguir y cerrar incidencias de facturación y cobro | `09_incidencias` |
| UI-10 | Usuarios | Administrador, Superadministrador | CU-49 | Invitar, cambiar rol y desactivar usuarios | `10_usuarios` |
| UI-11 | Aprobaciones | Administrador, Superadministrador | CU-23, CU-24 | Aprobar o rechazar solicitudes pendientes; ver el histórico | `11_aprobaciones` |
| UI-12 | Mensajes | Usuario operativo, Administrador | CU-32, CU-28 | Ver el estado de entrega de cada envío; reintentar los fallidos | `12_mensajes` |
| UI-13 | Cobros | Administrador | CU-35, CU-34, CU-33 | Conciliar movimientos con facturas; deshacer conciliaciones | `13_cobros` |
| UI-14 | Configuración | Superadministrador | CU-54, CU-21, CU-25, CU-26, CU-52, CU-55 | Parámetros generales, cierre mensual, auditoría y herramientas de demostración | `14_configuracion` |
| UI-15 | Cambiar de cuenta (ventana) | Todos | CU-48 | Cambiar de usuario volviendo a autenticarse (útil en la demostración) | `15_cambiar_cuenta` |
| UI-16 | Mi cartera | Usuario operativo | CU-02, CU-39 (RB-15) | Ver solo los clientes asignados | `16_clientes_operativo` |
| UI-17 | Devolver excedente (ventana en UI-13) | Administrador | CU-35 FA-3 (RB-40) | Devolver lo cobrado de más por el mismo medio de pago | *Pendiente de boceto* |
| UI-18 | Ceder superadministración (formulario en UI-10) | Superadministrador | CU-49 FA-2 (RB-39, RB-42) | Elegir al sustituto y qué hace él después | *Pendiente de boceto* |
| UI-19 | Solicitar reasignación (ventana en UI-04 o UI-03) | Administrador | CU-50 FA-1 (RB-41) | Pedir que uno o varios clientes pasen a otro usuario; se resuelve en UI-11 | *Pendiente de boceto* |

Los casos de uso sin pantalla propia en esta versión son los de configuración avanzada (CU-14, CU-30, CU-38), informes (CU-43, CU-44, CU-46, CU-47), importaciones (CU-05, CU-06), privacidad (CU-09) y copias (CU-53, CU-59). Se acceden desde Configuración o desde las acciones de la ficha y quedan como trabajo siguiente.

## 3. Modelo de navegación

![Modelo de navegación](../diagrams/navegacion.png)

Fuente: `../sources/navegacion.puml`.

- **Navegación principal:** el menú lateral, siempre visible, lleva a cada pantalla de primer nivel. Las opciones dependen del rol: Clientes abre UI-03 para un Administrador y UI-16 para un Usuario operativo, y Aprobaciones, Cobros, Usuarios y Configuración no aparecen a quien no puede usarlas.
- **Atajos desde el panel:** la bandeja de trabajo de UI-02 abre directamente la factura o la aprobación pendiente.
- **Ventanas y paneles:** UI-05, UI-07, UI-15, UI-17, UI-18 y UI-19 se abren sobre la pantalla de origen. Cancelar vuelve a ella sin cambios.
- **Errores:** los errores de validación se muestran junto al campo y la pantalla no cambia. Una acción no permitida en el estado de la factura (por ejemplo, editar una emitida, PD-07) muestra un aviso. Un cambio de rol bloqueado explica qué falta por cerrar o reasignar (RB-42).
- **Salidas:** cerrar sesión, caducidad de la sesión o ceder la superadministración eligiendo «Dejar la aplicación» llevan a UI-01.

## 4. Especificación de pantallas

*Se completará con los bocetos definitivos.* Para cada pantalla habrá una ficha con el formato de la plantilla: actores, requisitos, acceso, objetivo, boceto, tabla de elementos (datos, acción, validación) y tabla de situaciones (éxito, error, cancelación).

## 5. Decisiones de usabilidad y accesibilidad

*Se completará con los bocetos definitivos.* Decisiones ya visibles en los bocetos:

| Principio | Decisión concreta | Pantalla(s) |
|---|---|---|
| Consistencia y estándares | Mismo menú lateral, cabecera (búsqueda, búsquedas guardadas, usuario) y estilo de tablas y botones en todas las pantallas; los estados, como etiquetas de color con texto | Todas |
| Visibilidad del estado y feedback | Bandeja de trabajo con lo pendiente; contadores en el menú (Incidencias, Aprobaciones); estado de las tareas programadas en el pie del panel | UI-02, menú |
| Prevención de errores | El formulario de factura avisa del umbral antes de crearla; acciones delicadas separadas en «Zona de riesgo»; cambiar de cuenta pide contraseña | UI-07, UI-04, UI-15 |
| Eficiencia y simplicidad | Pestañas por estado en los listados; aprobación por lotes; acciones agrupadas en «Más acciones» | UI-06, UI-11, UI-08 |
| Accesibilidad | El estado nunca se indica solo con color (siempre hay texto); versión móvil con objetivos táctiles grandes | Todas |

## 6. Coherencia con el diseño del sistema

| Caso de uso | Pantalla y acción | Componente / operación del diseño | Requisito |
|---|---|---|---|
| CU-48 | UI-01 / Entrar | `ServicioAcceso.autenticar()`; bloqueo con `Usuario.registrarIntentoFallido()` | FR-36, FR-38, A-07 |
| CU-48 | Cualquier pantalla / sesión caducada | `ServicioAcceso.validarSesion()` | A-06 |
| CU-37, CU-42 | UI-02 / cargar el panel | `ServicioNotificaciones.obtenerPantallaTrabajo()`; `ServicioInformes.generarDashboardFinanciero()` | FR-28, FR-31 |
| CU-01 | UI-03 / Nuevo cliente | `ServicioClientes.registrarCliente()` | FR-01 |
| CU-02 | UI-04 / abrir ficha | `ServicioClientes.consultarFicha()`; `ServicioCobros.consultarSaldo()` | FR-01, FR-57 |
| CU-10 | UI-05 / Guardar relación | `ServicioRelacionComercial.crearRelacion()` o `modificarRelacion()` | FR-03, FR-07 |
| CU-11 | UI-04 / Pausar suscripción | `ServicioRelacionComercial.pausar()` | FR-15 |
| CU-12 | UI-04 / Solicitar baja | `ServicioRelacionComercial.comprobarBaja()` y `darDeBaja()` | FR-16 |
| CU-15, CU-16 | UI-07 / Crear borrador | `ServicioFacturacion.emitirPuntual()`; `GeneradorPuntual.generar()` (PD-01) | FR-04, FR-14 |
| CU-22 | UI-07 / [supera el umbral] | `Factura.requiereAprobacion(UmbralAprobacion)`; `ServicioAprobaciones.solicitar()` | FR-11, RB-04, RB-25 |
| CU-23 | UI-11 / Aprobar o Rechazar | `ServicioAprobaciones.aprobar()` / `rechazar()`; evento «solicitud resuelta» (PD-06) | FR-11, FR-74 |
| CU-27 | UI-08 / Enviar | `ServicioEnvio.enviarFactura()`; `CanalEnvio.enviar()` (PD-03) | FR-20 |
| CU-28 | UI-12 / Reintentar | `ServicioEnvio.reintentarEnvio()`; automático con `reintentarEnviosFallidos()` | FR-21, RB-43 |
| CU-19 | UI-08 / Rectificar | `ServicioFacturacion.emitirRectificativa()`; `EstadoEmitida.marcarRectificada()` (PD-07) | FR-52, RB-11 |
| CU-31 | UI-08 / Marcar en disputa | `ServicioFacturacion.marcarEnDisputa()` | FR-23 |
| CU-36 | UI-08 / Baja contable | `ServicioCobros.solicitarBajaContable()` | FR-24 |
| CU-35 | UI-13 / Conciliar o Deshacer | `ServicioCobros.conciliarManualmente()` / `deshacerConciliacion()` | FR-26, FR-27 |
| CU-35 FA-3 | UI-17 / Devolver | `ServicioCobros.devolverExcedente()`; `EjecutorDevoluciones.devolver()` (PD-02) | RB-40 |
| CU-40 | UI-09 / Nueva o Cerrar incidencia | `ServicioNotificaciones.abrirIncidencia()` / `cerrarIncidencia()` | FR-94 |
| CU-49 | UI-10 / Cambiar rol | `ServicioUsuarios.cambiarRol()` (a través de `ProxyUsuarios`, PD-04) | FR-110, RB-38, RB-42 |
| CU-49 FA-2 | UI-18 / Ceder | `ServicioUsuarios.cederSuperadministracion()` | RB-39, RB-42 |
| CU-50 | UI-03 / Delegaciones | `ServicioUsuarios.delegarClientes()` | FR-41, RB-44 |
| CU-50 FA-1 | UI-19 / Enviar petición; UI-11 / resolver | `ServicioUsuarios.solicitarReasignacion()` / `resolverReasignacion()` | FR-40, RB-41 |
| CU-54 | UI-14 / Guardar cambios | `ConfiguracionGlobal.actualizarEntrada()` (vigente desde su fecha) | FR-103, RB-46 |

Todas las acciones pasan por el proxy de permisos del servicio (PD-04): la interfaz oculta lo que el rol no puede hacer, pero la comprobación real está en el proxy.

## 7. Revisión del diseño

**Revisión frente a las decisiones del cliente (09/12/2026).** Al contrastar los bocetos con los requisitos actualizados se detectaron estos cambios pendientes:

| Problema detectado | Cambio previsto | Pantalla |
|---|---|---|
| No se puede devolver lo cobrado de más (Q-12) | Acción «Devolver excedente» (UI-17) y vista de lo pendiente de devolver | UI-13 |
| El umbral solo tiene importe (Q-01) | Añadir el porcentaje máximo de descuento y los parámetros nuevos (reintentos, plazos de conservación, proveedor de correo); el aviso de la factura menciona los dos límites | UI-14, UI-07 |
| No existe la cesión del rol de Superadministrador (Q-13) | Formulario UI-18 desde la fila del Superadministrador | UI-10 |
| La reasignación de clientes no pide aprobación (Q-10) | Ventana UI-19 y peticiones de reasignación en Aprobaciones | UI-04, UI-11 |
| El cambio de rol no explica cuándo se bloquea (Q-13) | Mensaje con lo que falta por cerrar o reasignar | UI-10 |
| Los reintentos de envío solo son manuales (Q-03) | Mostrar el reintento automático («Reintento 2 de 3 · próximo a las…») | UI-12 |
| «La baja requiere aprobación» contradice CU-12, que solo pide confirmación | Cambiar el texto | UI-04 |
| Errata: un importe en libras (£) en lugar de euros | Corregir | UI-02, UI-06 |

**Revisión informal con personas ajenas al proyecto.** Se enseñaron los bocetos a varias personas ajenas al proyecto. Señalaron que el listado de facturas sobrecarga visualmente porque muestra todas a la vez, y sugirieron poder plegarlas y filtrarlas, además de un índice para saltar entre secciones. Decisiones del equipo:

- **Agrupar las facturas por mes de emisión en grupos plegables:** el mes actual abierto, los anteriores plegados y un grupo «Sin emitir» para borradores y pendientes de aprobación. Cada cabecera de grupo resume el número de facturas, el importe y las vencidas. Lo mismo para Clientes.
- **Filtros:** las pestañas por estado se mantienen como filtro rápido. Un botón «Filtros» añade cliente, fechas, importe, estado de envío, en disputa y responsable, y los filtros activos se muestran como etiquetas que se pueden quitar.
- **Índice de secciones en las pantallas largas:** la ficha del cliente, el detalle de la factura y el panel en el móvil. En los listados no hace falta: las pestañas ya cumplen esa función.

No se ha hecho una evaluación heurística formal ni pruebas con usuarios.
