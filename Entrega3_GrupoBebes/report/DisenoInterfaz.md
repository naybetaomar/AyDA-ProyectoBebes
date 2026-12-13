# Diseño de la interfaz gráfica
**Equipo:** Bebés · **Versión:** borrador 0.2 (10/12/2026)

> **Estado del borrador.** Todos los apartados tienen contenido. Las fichas del apartado 4 describen el comportamiento acordado con el cliente el 09/12 y los bocetos de Figma lo recogen (13/12/2026): las mejoras pendientes se incorporaron en todas las pantallas, en escritorio y en móvil. La única excepción es el historial del cliente en UI-04 (FR-57), que se añadió a la ficha después, al repasar el manual contra la demo, y está marcado como pendiente en el boceto. Los valores que se ven en los bocetos salen de los datos de la demo; el porcentaje máximo de descuento (20 %) y el tiempo entre reintentos (30 min) son valores de ejemplo configurables, porque Q-01 y Q-03 no fijan una cifra.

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

Los bocetos están en `../prototipos/boceto_figma/` (SVG) y `../prototipos/boceto_html/` (HTML), con un archivo de escritorio y otro de móvil por pantalla (UI-17, UI-18 y UI-19 solo en SVG). Las capturas de la demo de partida están en `../prototipos/capturas_demo/`.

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
| UI-17 | Devolver excedente (ventana en UI-13) | Administrador | CU-35 FA-3 (RB-40) | Devolver lo cobrado de más por el mismo medio de pago | `17_devolver_excedente` |
| UI-18 | Ceder superadministración (formulario en UI-10) | Superadministrador | CU-49 FA-2 (RB-39, RB-42) | Elegir al sustituto y qué hace él después | `18_ceder_superadministracion`, `18b_ceder_confirmacion` |
| UI-19 | Solicitar reasignación (ventana en UI-04, UI-03 o UI-10) | Administrador | CU-50 FA-1 (RB-41) | Pedir que uno o varios clientes pasen a otro usuario; se resuelve en UI-11 | `19_solicitar_reasignacion` |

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

Una ficha por pantalla del catálogo. Los bocetos son los actuales de Figma (escritorio; la versión móvil tiene el mismo nombre con `_movil`) y recogen las decisiones del cliente del 09/12; el apartado 7 resume los cambios que se hicieron para ello. Comportamiento común a todas las pantallas:

- **Permisos:** el menú y los botones solo aparecen a quien puede usarlos; aun así, el servidor vuelve a comprobarlo (PD-04). Una acción denegada muestra «Tu rol no permite realizar esta acción» y no cambia nada.
- **Mensajes:** los errores de validación aparecen junto al campo y la pantalla no cambia; el resultado de una acción, en un aviso breve en la esquina inferior derecha.
- **Sesión caducada** (30 minutos sin actividad, A-06): cualquier acción lleva a UI-01 con el aviso «La sesión ha caducado».

### UI-01 — Inicio de sesión
- Actor(es): todos (usuarios con cuenta; no hay autorregistro).
- Requisitos y casos de uso: CU-48 (FA-1, FE-1 a FE-4); FR-36, FR-38, NFR-49, A-06, A-07, A-18.
- Acceso: al abrir la aplicación sin sesión, al cerrar sesión o al caducar la sesión.
- Objetivo: entrar con correo y contraseña, o recuperar la contraseña.

**Boceto:** ![Inicio de sesión](../prototipos/boceto_figma/01_inicio_sesion.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Correo | Correo corporativo | — | Obligatorio; formato de correo |
| Contraseña | Contraseña (oculta) | — | Obligatoria |
| Entrar | — | Autentica y abre UI-02 | Mensaje de error bajo el formulario |
| ¿Olvidaste la contraseña? | Correo | Envía un enlace de recuperación válido 24 horas | «Si el correo existe, recibirás un enlace» (no revela si existe) |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Se abre la sesión | UI-02 |
| Credenciales incorrectas | «Correo o contraseña incorrectos», sin indicar cuál falla | UI-01 |
| 5.º fallo o cuenta bloqueada | «Cuenta bloqueada hasta las HH:MM» (15 minutos) | UI-01; esperar o recuperar la contraseña |
| Usuario desactivado | «Tu cuenta está desactivada» | UI-01; contactar con un Administrador |
| Enlace de recuperación caducado | «El enlace ha caducado; solicita otro» | UI-01 |

### UI-02 — Panel principal
- Actor(es): todos; el contenido depende del rol (un Usuario operativo solo ve lo de su cartera, RB-15).
- Requisitos y casos de uso: CU-37, CU-42, CU-45, CU-39; FR-28, FR-31.
- Acceso: tras iniciar sesión, o desde «Dashboard» en el menú.
- Objetivo: ver lo pendiente y las cifras del mes, e ir directamente a lo que hay que atender.

**Boceto:** ![Panel principal](../prototipos/boceto_figma/02_dashboard_escritorio.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Buscador (cabecera) | Texto: cliente, NIF o número de factura | Muestra coincidencias; abre UI-04 o UI-08 | «Sin resultados» |
| Búsquedas guardadas | Filtros guardados por el usuario | Aplica el filtro en UI-03 o UI-06 | — |
| Bandeja de trabajo | Tareas, avisos y alertas, por prioridad | Abre el elemento (UI-08, UI-11, UI-04); marcar como leído o resuelto | Contador de pendientes; desaparece al resolverse |
| Indicadores del mes | Facturado, cobrado, pendiente, vencido | — | Cada cifra indica de dónde sale |
| Objetivos | Objetivo mensual y avance de lo facturado y lo cobrado | «Cambiar objetivos» despliega el formulario | Barra de progreso con el porcentaje en texto |
| Últimas facturas | Fecha, número, cliente, estado, total | Abre UI-08 | Estado como etiqueta con texto |
| Exportar | — | Descarga las cifras en CSV o PDF | Aviso al terminar la descarga |
| Paneles secundarios plegables | Informes de facturación y cobro, paquetes contables y eficiencia operativa | Empiezan plegados; la cabecera resume el dato principal y se despliegan al pulsarla | Las herramientas de demostración no están aquí, sino en UI-14 |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Panel con los datos actualizados | — |
| Sin pendientes | «No tienes nada pendiente» en la bandeja | — |
| El elemento ya lo resolvió otro usuario | Aviso y la bandeja se actualiza | UI-02 |

### UI-03 — Clientes
- Actor(es): Administrador, Superadministrador.
- Requisitos y casos de uso: CU-02, CU-39, CU-01, CU-07, CU-50; FR-01.
- Acceso: menú «Clientes» (para un Usuario operativo abre UI-16).
- Objetivo: localizar cualquier cliente, crear uno y gestionar delegaciones y reasignaciones.

**Boceto:** ![Clientes](../prototipos/boceto_figma/03_clientes.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Grupos por situación | Con deuda · Al corriente · Pausados · Pendientes de activación (incluye los que aún no tienen relación comercial) · De baja. Un cliente con saldo pendiente va siempre a «Con deuda», aunque esté pausado o de baja | Plegar / desplegar; «Con deuda» empieza abierto; «Ver más» dentro de cada grupo | Cada cabecera muestra el total real del grupo |
| Tabla de clientes (dentro de cada grupo) | Empresa (país y moneda), NIF, contacto, estado, saldo pendiente | Pulsar una fila abre UI-04 | Estado como etiqueta con texto |
| Filtros | Estado, país, responsable, con saldo | Filtra la tabla; los filtros activos se ven como etiquetas que se pueden quitar | — |
| Nuevo cliente | País, NIF, moneda, razón social, dirección, contacto | Abre el formulario de alta (CU-01) | Errores por campo; aviso de posible duplicado (A-10); resumen de lo que falta para facturar |
| Selección de filas + Reasignar | Clientes elegidos | Abre UI-19 | — |
| Delegaciones | Titular, suplente, fecha de fin | Crea la delegación (CU-50) | La fecha de fin es obligatoria y no puede ser pasada |
| Anterior / Siguiente | — | Paginación | — |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito (alta) | «Cliente registrado» | UI-04 del cliente nuevo |
| Posible duplicado | Muestra el cliente parecido y ofrece abrirlo | UI-04 del existente o seguir con el alta |
| Datos no válidos | Error junto al campo | Formulario abierto |
| Cancelación | Cierra el formulario sin guardar | UI-03 |

### UI-04 — Ficha del cliente
- Actor(es): Usuario operativo (solo clientes de su cartera o delegados), Administrador, Superadministrador.
- Requisitos y casos de uso: CU-02, CU-03, CU-08, CU-11, CU-12, CU-13, CU-41, CU-50; FR-01, FR-15, FR-16, FR-57, RB-15.
- Acceso: desde UI-03, UI-16, el buscador o la miga de pan de UI-08.
- Objetivo: ver todo lo del cliente y actuar sobre él.

**Boceto:** ![Ficha del cliente](../prototipos/boceto_figma/04_ficha_cliente.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Datos de facturación | Razón social, NIF, país, moneda, dirección | Editar | Errores por campo |
| Contactos | Nombre, correo, teléfono, idioma, canal, consentimientos, contacto de facturación | Nuevo / editar / eliminar (CU-03) | No se puede eliminar el único contacto de facturación |
| Relación comercial | Plan, fecha de inicio, condiciones, responsable, estado (activo, pausado, pendiente de activación) | «Gestionar relación» abre UI-05 | — |
| Facturas del cliente | Número, emisión, estado, total; saldo pendiente | Abre UI-08; «Nueva factura» abre UI-07 con el cliente elegido | — |
| Acciones | Pausar / reactivar, etiquetas, comentarios, asignación | Asignar (sin responsable) o abrir UI-19 (con responsable) | Solo Administrador para la asignación |
| Zona de riesgo · Solicitar baja | Motivo y fecha | Pide **confirmación** y da de baja (CU-12) | El boceto dice «La baja pide confirmación» |
| Índice de secciones | Datos, contactos, relación, facturas, acciones | Salta a la sección | — |
| Historial **(pendiente en el boceto)** | Cambios, facturas, cobros, comunicaciones e incidencias del cliente, del más reciente al más antiguo, con fecha y autor | Filtrar por tipo; volver a la ficha | Solo Administrador y Superadministrador (FR-57, CU-02 FA-1) |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Cambios guardados con aviso | UI-04 |
| Cliente fuera de la cartera | «Este cliente no pertenece a tu cartera asignada» | UI-16 |
| Conflicto de edición (otro usuario lo cambió) | Aviso y se recargan los datos | UI-04 |
| Cancelación de la baja | No cambia nada | UI-04 |

### UI-05 — Relación comercial (ventana)
- Actor(es): quien tenga acceso al cliente; la facturación recurrente, solo Administrador.
- Requisitos y casos de uso: CU-10, CU-11, CU-17; FR-03, FR-07, RB-02, A-01.
- Acceso: «Gestionar relación» en UI-04.
- Objetivo: crear o modificar el plan, la fecha de inicio, las condiciones y la recurrencia.

**Boceto:** ![Relación comercial](../prototipos/boceto_figma/05_relacion_comercial.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Fecha de inicio | Fecha | — | Obligatoria. Si es futura: «el cliente quedará pendiente de activación». Si no es día 1: «la primera factura se prorrateará» |
| Plan (rango de facturación) | Rango y precio mensual | — | Obligatorio |
| Condiciones de pago | Días de vencimiento | — | Número positivo |
| Facturación recurrente (Administrador) | Importe mensual; activa; excepción sin prorrateo | Muestra la vista previa de la primera factura | La excepción al prorrateo se envía a aprobación |
| Guardar relación / Cancelar | — | Guarda y vuelve a UI-04 / vuelve sin cambios | — |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | «Relación guardada» | UI-04 |
| Datos no válidos | Error junto al campo | UI-05 |
| Relación sin aprobar (recurrencia) | «La relación aún no está aprobada» | UI-05 |
| Cancelación | Sin cambios | UI-04 |

### UI-06 — Facturas
- Actor(es): Usuario operativo (su cartera), Administrador, Superadministrador.
- Requisitos y casos de uso: CU-33, CU-39, CU-43, CU-16; RB-15.
- Acceso: menú «Facturas».
- Objetivo: localizar facturas por estado y abrirlas.

**Boceto:** ![Facturas](../prototipos/boceto_figma/06_facturas.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| «Todas» y desplegables «Documento» y «Cobro» | Estado documental y estado de cobro | Filtro rápido | Contador total |
| Grupos por estado | Borradores · **Pendientes** · Cobro parcial · Vencidas · En disputa · Pagadas · Cerradas sin cobro (baja contable o rectificada a cero) | Plegar / desplegar; «Pendientes» empieza abierto; «Ver más» dentro de cada grupo en lugar de una paginación general | Cada cabecera muestra el **total real** del grupo, no el de la página. Punto de color y nombre del grupo. Pendiente en el boceto: los grupos «En disputa» y «Cerradas sin cobro», el total real, «Ver más» y «Pendientes» abierto |
| Filtros adicionales | Cliente, fechas, importe, estado de envío, responsable | Filtra; etiquetas que se pueden quitar | — |
| Tabla de cada grupo | Número, cliente, emisión, estado documental, estado de cobro, total; aviso «cobro excesivo» | Abre UI-08 | Cada estado en su columna (en el boceto, «En aprobación» aparece en la columna de cobro: hay que corregirlo) |
| Nueva factura | — | Abre UI-07 | — |
| Exportar | Filtro actual | Descarga CSV o PDF | Aviso al terminar |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Lista filtrada y agrupada | — |
| Grupo vacío | El grupo aparece con «0» y no se puede desplegar | UI-06 |
| Sin resultados | «No hay facturas con estos filtros» y botón para quitarlos | UI-06 |

### UI-07 — Nueva factura (panel lateral)
- Actor(es): quien tenga acceso al cliente.
- Requisitos y casos de uso: CU-15, CU-16, CU-22; FR-04, FR-11, FR-14, RB-04, RB-25.
- Acceso: «Nueva factura» en UI-06 o UI-04.
- Objetivo: crear un borrador con sus líneas y saber antes de crearlo si necesitará aprobación.

**Boceto:** ![Nueva factura](../prototipos/boceto_figma/07_factura_nueva.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Cliente | Cliente (solo los de su cartera, para un Usuario operativo) | — | Obligatorio; bloquea si faltan datos fiscales |
| Líneas | Concepto, cantidad, precio, IVA, descuento | Añadir / quitar líneas; total calculado al momento | Cantidad y precio positivos; impuesto configurado |
| Aviso de aprobación | Umbral vigente | Aparece si el total supera el **importe máximo** o el descuento supera el **porcentaje máximo** (Q-01) | En el boceto, con los valores de ejemplo: 5.000,00 € y 20 % |
| Modificación manual / Motivo | Texto | La factura pasará a revisión | El motivo es obligatorio si hay excepción |
| Crear borrador / Cancelar | — | Guarda el borrador (autoguardado durante la edición) / cierra | — |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | «Borrador creado» | UI-06 (borrador en la lista) |
| Supera el umbral o lleva excepción | «Queda pendiente de aprobación» | UI-06; la solicitud aparece en UI-11 |
| Faltan datos fiscales | «Completa los datos fiscales del cliente» | Enlace a UI-04 |
| Doble clic | Se crea un solo borrador | UI-06 |
| Cancelación | Cierra sin guardar | Pantalla de origen |

### UI-08 — Detalle de factura y acciones
- Actor(es): quien tenga acceso al cliente; rectificar, disputa y baja contable, solo Administrador o Superadministrador.
- Requisitos y casos de uso: CU-27, CU-19, CU-31, CU-33, CU-36, CU-41, CU-51; FR-20, FR-23, FR-24, FR-52, RB-11.
- Acceso: desde UI-06, UI-02, UI-04, UI-11 o UI-13.
- Objetivo: consultar una factura y actuar sobre ella según su estado.

**Boceto:** ![Detalle de factura](../prototipos/boceto_figma/08_factura_detalle.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Resumen | Número, cliente, fechas, líneas, totales, estados documental, de cobro y de envío | — | Etiquetas con texto |
| Emitir (borrador) | — | Pide confirmación indicando que **no se podrá modificar** | Errores si faltan datos |
| Descargar PDF | — | Descarga el PDF emitido | Aviso si el PDF no supera la verificación de su hash |
| Enviar | — | Envía por el canal y en el idioma del contacto (CU-27) | «Enviada» o «No se pudo enviar: motivo» |
| Ver saldo | Total, cobrado, rectificativas, pendiente | — | Cada cifra con su origen |
| Más acciones ▾ | Rectificar (motivo), marcar en disputa, baja contable (motivo) | Según el estado de la factura (PD-07) | Las acciones no permitidas en el estado no aparecen |
| Comentarios | Texto; restringido | Añadir comentario (CU-41) | Autor y fecha |
| Índice de secciones | Resumen, líneas, envíos, cobros, comentarios | Salta a la sección | — |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Aviso con el resultado; los estados se actualizan | UI-08 |
| Acción no permitida en su estado | «No se puede … una factura en estado …» | UI-08 |
| Fallo de envío | Estado «fallo de envío»; se abre una incidencia | UI-12 para reintentar |
| Rectificativa sobre el umbral | Pasa a aprobación | UI-11 |
| Cancelación de una confirmación | Sin cambios | UI-08 |

### UI-09 — Incidencias
- Actor(es): Usuario operativo (su cartera), Administrador, Superadministrador.
- Requisitos y casos de uso: CU-40, CU-41, CU-28; FR-94.
- Acceso: menú «Incidencias», la bandeja de UI-02 o una factura con fallo de envío.
- Objetivo: seguir y cerrar las incidencias de facturación, cobro y envío.

**Boceto:** ![Incidencias](../prototipos/boceto_figma/09_incidencias.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Tabla | Tipo, descripción, cliente/factura, responsable, estado, envío | Abre el cliente o la factura | Estado con texto |
| Nueva incidencia | Tipo, prioridad, descripción, cliente, factura | Crea la incidencia | Descripción obligatoria |
| Comentarios | Texto; restringido | Añadir comentario | Autor y fecha |
| Pausar recordatorios (Administrador o Superadministrador) | — | Pausa los recordatorios de las facturas afectadas mientras está abierta | Solo para esos roles (RB-22) |
| Cerrar | — | Cierra la incidencia | Pide confirmación |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | «Incidencia creada» / «cerrada» | UI-09 |
| Datos no válidos | Error junto al campo | Formulario abierto |
| Cancelación | Sin cambios | UI-09 |

### UI-10 — Usuarios
- Actor(es): Administrador, Superadministrador.
- Requisitos y casos de uso: CU-49 (FA-1, FA-2, FE-1 a FE-4), CU-50 FA-1; FR-37, FR-110, RB-38, RB-39, RB-42.
- Acceso: menú «Usuarios».
- Objetivo: invitar, cambiar el rol y desactivar usuarios.

**Boceto:** ![Usuarios](../prototipos/boceto_figma/10_usuarios.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Tabla | Usuario, correo, rol, estado | — | Estado con texto |
| Columna «A su nombre» | Clientes, tareas e incidencias abiertas | — | Avisa antes de intentar cambiar el rol |
| Nuevo usuario | Nombre, correo, rol (Usuario operativo o Administrador) | Envía la invitación | Correo único; no se puede crear un Superadministrador |
| Cambiar rol | Nuevo rol | Cambia el rol | Bloqueado si tiene pendientes (RB-42), si es uno mismo o si es el Superadministrador |
| Reasignar cartera | — | Abre UI-19 con todos sus clientes | Solo si tiene clientes |
| Desactivar | — | Pide confirmación y bloquea el acceso | El Superadministrador no se desactiva |
| Ceder mi rol (fila propia del Superadministrador) | — | Abre UI-18 | — |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | «Rol actualizado» / «Usuario creado» / «Usuario desactivado» | UI-10 |
| Pendientes sin cerrar | «X tiene N tareas, N incidencias, N clientes: ciérralas o reasígnalas antes» | UI-10; Reasignar cartera (UI-19) |
| Correo repetido | «Ya existe un usuario con ese correo» | Formulario abierto |
| Cancelación | Sin cambios | UI-10 |

### UI-11 — Aprobaciones
- Actor(es): Administrador, Superadministrador.
- Requisitos y casos de uso: CU-23, CU-24, CU-50 FA-1; FR-11, FR-74, RB-04, RB-41.
- Acceso: menú «Aprobaciones» o la bandeja de UI-02.
- Objetivo: resolver lo pendiente y consultar las solicitudes propias.

**Boceto:** ![Aprobaciones](../prototipos/boceto_figma/11_aprobaciones.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Solicitudes pendientes | Tipo, cliente, importe, umbral, motivo, solicitante | Aprobar / Rechazar; ver factura (UI-08) | Rechazar exige comentario |
| Selección + Aprobar seleccionadas | Varias solicitudes | Aprueba en lote | Excluye las propias |
| Reasignaciones | Clientes, de quién a quién, motivo, solicitante | Aprobar / Rechazar | Quien la pidió ve «Esperando a otro Administrador» en lugar de los botones |
| Mis solicitudes | Tipo, importe, estado, comentario del aprobador | Reenviar una rechazada | — |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | «Solicitud aprobada / rechazada»; se avisa al solicitante | UI-11 |
| Propia solicitud | No aparecen los botones (salvo el Superadministrador, Q-11) | — |
| Ya resuelta por otro | «La solicitud ya está resuelta» | UI-11 actualizada |
| Rechazo sin comentario | «El comentario es obligatorio al rechazar» | UI-11 |

### UI-12 — Mensajes
- Actor(es): Usuario operativo (su cartera), Administrador, Superadministrador.
- Requisitos y casos de uso: CU-32, CU-28; FR-21, RB-43.
- Acceso: menú «Mensajes» o desde una factura con fallo de envío.
- Objetivo: comprobar la entrega de cada envío y reintentar los fallidos.

**Boceto:** ![Mensajes](../prototipos/boceto_figma/12_mensajes.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Tabla | Factura, cliente, canal, destinatario, estado, fecha | Abre UI-08 | Estado con texto; motivo del fallo |
| Reintento automático | «Reintento 2 de 3 · próximo a las HH:MM» | — | Al agotarse, alerta en UI-02 |
| Reintentar | — | Reenvía la misma factura, sin numeración nueva | «Reenviada» o nuevo motivo |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | El estado pasa a «enviado» | UI-12 |
| Vuelve a fallar | Motivo actualizado y la incidencia sigue abierta | Corregir el contacto en UI-04 |

### UI-13 — Cobros
- Actor(es): Administrador, Superadministrador.
- Requisitos y casos de uso: CU-35 (FA-1, FA-2, FA-3), CU-34, CU-33; FR-26, FR-27, RB-40, A-28.
- Acceso: menú «Cobros».
- Objetivo: conciliar los movimientos con sus facturas y tratar lo cobrado de más.

**Boceto:** ![Cobros](../prototipos/boceto_figma/13_cobros.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Tabla de movimientos | Movimiento, origen (pasarela o banco), importe, factura, cliente, estado | Ver factura (UI-08) | Estado con texto |
| Conciliar | Factura | Asocia el movimiento | Solo se aplica hasta el saldo; el resto queda sin aplicar |
| Deshacer | — | Deshace la conciliación | Pide confirmación |
| Importe sin aplicar | Lo que sobra del cobro | — | Señalado como «cobro excesivo» |
| Devolver | — | Abre UI-17 | Solo si hay importe sin aplicar |
| Devoluciones del movimiento | Importe, estado, referencia | — | «Devuelto … · referencia» o «Devolución fallida» |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | «Cobro conciliado» / «Conciliación deshecha» | UI-13 |
| Referencia ambigua | Aviso para elegir la factura a mano | UI-13 |
| Cancelación | Sin cambios | UI-13 |

### UI-14 — Configuración
- Actor(es): Superadministrador.
- Requisitos y casos de uso: CU-54 (FA-1), CU-21, CU-25, CU-26, CU-52, CU-55; FR-103, RB-46, Q-01.
- Acceso: menú «Configuración».
- Objetivo: cambiar los parámetros globales, cerrar periodos y consultar la auditoría.

**Boceto:** ![Configuración](../prototipos/boceto_figma/14_configuracion.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Aprobaciones | Umbral: importe máximo y porcentaje máximo de descuento | — | Valores positivos; se pide aprobación al superar cualquiera de los dos. Los valores del boceto (5.000,00 € y 20 %) son de ejemplo y configurables: Q-01 no fija una cifra |
| Numeración de facturas | Prefijo, próximo número, serie activa | — | Vista previa de la siguiente factura |
| Alertas | Días hasta vencida, deuda máxima, fallos de envío antes de avisar, días sin atender | — | Números positivos |
| Reintentos y conservación | Reintentos automáticos de envío y tiempo entre reintentos (RB-43); plazos de conservación de facturas y documentos, y de mensajes y auditoría (RB-45) | — | Conservación: 6 años (Q-06). El número de reintentos (3) y el tiempo entre ellos (30 min) del boceto son valores de ejemplo configurables: Q-03 no fija una cifra |
| Guardar cambios | — | Aplica desde ese momento, sin afectar a lo anterior (RB-46) | «Configuración guardada»; queda el historial |
| Periodos contables | Mes | Cerrar / reabrir con motivo | Reabrir pide motivo y queda auditado |
| Auditoría | Usuario, fecha, tipo, objeto | Filtrar, ver detalle, exportar CSV | Solo lectura |
| Herramientas de demostración | — | Lanzan tareas programadas a mano | Solo en la demo |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | «Configuración guardada» | UI-14 |
| Valor no válido | Error junto al campo | UI-14 |

### UI-15 — Cambiar de cuenta (ventana)
- Actor(es): todos.
- Requisitos y casos de uso: CU-48.
- Acceso: el nombre del usuario en la cabecera.
- Objetivo: cambiar de usuario volviendo a autenticarse, o cerrar la sesión.

**Boceto:** ![Cambiar de cuenta](../prototipos/boceto_figma/15_cambiar_cuenta.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Lista de cuentas | Nombre y rol | Elegir una | — |
| Contraseña de la cuenta elegida | Contraseña | Entrar | Mismas reglas que UI-01 |
| Cerrar sesión | — | Cierra la sesión actual | — |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Entra con la nueva cuenta y cierra la anterior en el servidor | UI-02 |
| Contraseña incorrecta | Error; sigue con la sesión actual | UI-15 |
| Cancelación | Sin cambios | Pantalla de origen |

### UI-16 — Mi cartera
- Actor(es): Usuario operativo.
- Requisitos y casos de uso: CU-02, CU-39, CU-01; RB-15.
- Acceso: menú «Clientes» con el rol de Usuario operativo.
- Objetivo: ver y abrir solo los clientes asignados o delegados.

**Boceto:** ![Mi cartera](../prototipos/boceto_figma/16_clientes_operativo.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Grupos por situación, los mismos que en UI-03 | Con deuda · Al corriente · Pausados · Pendientes de activación (incluye los que aún no tienen relación comercial) · De baja. Un cliente con saldo pendiente va siempre a «Con deuda», aunque esté pausado o de baja | Plegar / desplegar; «Con deuda» empieza abierto; «Ver más» dentro de cada grupo | Cada cabecera muestra el total real del grupo |
| Tabla (dentro de cada grupo) | Empresa, NIF, contacto, estado, saldo pendiente; los delegados, señalados | Abre UI-04 | — |
| Nuevo cliente | Igual que en UI-03 | Alta (CU-01); queda asignado a él | Igual que en UI-03 |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | Lista de su cartera | — |
| Cartera vacía | «Aún no tienes clientes asignados» | Contactar con un Administrador |

### UI-17 — Devolver excedente (ventana en UI-13)
- Actor(es): Administrador, Superadministrador.
- Requisitos y casos de uso: CU-35 FA-3; RB-40, Q-12.
- Acceso: «Devolver» en un movimiento de UI-13 con importe sin aplicar.
- Objetivo: devolver lo cobrado de más por el mismo medio y a la misma cuenta.

**Boceto:** ![Devolver excedente](../prototipos/boceto_figma/17_devolver_excedente.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Texto informativo | Medio y cuenta de origen (pasarela o transferencia) | — | No se puede elegir otra cuenta |
| Resumen | Importe del cobro, lo aplicado a la factura y lo que queda sin aplicar | — | — |
| Importe | Por defecto, todo lo sin aplicar | — | Mayor que cero y no más de lo sin aplicar |
| Motivo | Texto | — | Obligatorio |
| Devolver / Cancelar | — | Ejecuta la devolución con el proveedor / cierra | — |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito | «Devolución ejecutada»; la fila muestra lo devuelto y su referencia | UI-13 |
| El proveedor la rechaza | «La devolución ha fallado: el importe sigue sin aplicar»; alerta a los Administradores | UI-13; reintentar |
| Importe o motivo no válidos | Error junto al campo | UI-17 |
| Cancelación | Sin cambios | UI-13 |

### UI-18 — Ceder superadministración (formulario en UI-10)
- Actor(es): Superadministrador.
- Requisitos y casos de uso: CU-49 FA-2, FE-4; RB-39, RB-42, Q-11, Q-13.
- Acceso: «Ceder mi rol» en la fila propia de UI-10.
- Objetivo: elegir quién le sustituye y qué hace él después.

**Boceto:** ![Ceder superadministración](../prototipos/boceto_figma/18_ceder_superadministracion.svg)

![Confirmación de la cesión](../prototipos/boceto_figma/18b_ceder_confirmacion.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Sustituto | Administradores activos | — | Obligatorio; solo Administradores |
| Qué haces después | Quedarme como Administrador / pasar a Usuario operativo / dejar la aplicación | — | Obligatorio |
| Ceder rol | — | Pide una segunda confirmación con el resumen | — |
| Cancelar | — | Cierra | — |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito (sigue en la aplicación) | «Rol cedido a …»; el menú se ajusta al nuevo rol | UI-02 |
| Éxito (deja la aplicación) | «Has cedido el rol y tu cuenta se ha desactivado» | UI-01 |
| Pendientes sin cerrar | Indica de quién y qué falta | UI-10 |
| Cancelación | Sin cambios | UI-10 |

### UI-19 — Solicitar reasignación (ventana en UI-04, UI-03 o UI-10)
- Actor(es): Administrador, Superadministrador.
- Requisitos y casos de uso: CU-50 FA-1; FR-40, RB-41, RB-42, Q-10.
- Acceso: «Gestionar asignación» en UI-04 (si ya tiene responsable), la selección de UI-03 o «Reasignar cartera» en UI-10.
- Objetivo: pedir que uno o varios clientes pasen a otro Usuario operativo.

**Boceto:** ![Solicitar reasignación](../prototipos/boceto_figma/19_solicitar_reasignacion.svg)

| Elemento de interfaz | Datos mostrados/introducidos | Acción o comportamiento | Validación / feedback |
|---|---|---|---|
| Clientes | Los elegidos o toda la cartera del usuario | — | Ninguno con otra reasignación pendiente |
| Nuevo responsable | Usuarios operativos activos | — | Obligatorio; distinto del actual |
| Motivo | Texto | — | Obligatorio |
| Pedir aprobación / Reasignar | — | Un Administrador crea la petición; el Superadministrador la aplica directamente (Q-11) | Texto explicativo según el rol |
| Cancelar | — | Cierra | — |

| Situación | Respuesta de la interfaz | Destino o recuperación |
|---|---|---|
| Éxito (Administrador) | «Reasignación enviada a aprobación» | Pantalla de origen; la petición aparece en UI-11 |
| Éxito (Superadministrador) | «Clientes reasignados»; se avisa al nuevo y al anterior responsable | Pantalla de origen |
| Ya hay una petición pendiente | «Ya hay una reasignación pendiente para …» | UI-19 |
| Cancelación | Sin cambios | Pantalla de origen |

## 5. Decisiones de usabilidad y accesibilidad

| Principio | Decisión concreta | Pantalla(s) |
|---|---|---|
| Consistencia y estándares | Mismo menú lateral, cabecera (búsqueda, búsquedas guardadas, usuario) y estilo de tablas y botones en todas las pantallas. Las ventanas siempre tienen la acción principal a la derecha y «Cancelar» al lado. Los estados se muestran siempre como etiqueta de color **con texto** | Todas |
| Consistencia y estándares | Un mismo vocabulario en toda la interfaz, el de los requisitos: «borrador», «emitida», «pendiente de aprobación», «cobro excesivo», «en disputa» | Todas |
| Visibilidad del estado y feedback | Bandeja de trabajo con lo pendiente por prioridad; contadores en el menú (Incidencias, Aprobaciones); estado de las tareas programadas en el pie del panel; aviso breve tras cada acción con su resultado | UI-02, menú, todas |
| Visibilidad del estado y feedback | Cada cifra de saldo dice de dónde sale; cada factura muestra a la vez su estado documental, de cobro y de envío; el reintento automático muestra en qué intento va | UI-02, UI-08, UI-12 |
| Visibilidad del estado y feedback | Quien pide una reasignación o una aprobación ve que está «esperando a otro Administrador» en lugar de unos botones que no puede usar | UI-11 |
| Prevención de errores | El formulario de factura avisa del umbral (importe y descuento) antes de crearla; emitir pide confirmación y explica que no se podrá modificar | UI-07, UI-08 |
| Prevención de errores | Las acciones delicadas están separadas («Zona de riesgo», «Más acciones») y piden confirmación; ceder el rol pide una segunda confirmación con el resumen; cambiar de cuenta pide la contraseña | UI-04, UI-08, UI-18, UI-15 |
| Prevención de errores | Las opciones imposibles no se ofrecen: la devolución no deja elegir otra cuenta, las acciones no permitidas en el estado de la factura no aparecen y el menú solo muestra lo que el rol puede usar | UI-17, UI-08, menú |
| Prevención de errores | Los bloqueos explican qué falta: un cambio de rol bloqueado dice cuántas tareas, incidencias y clientes tiene la persona y ofrece reasignar su cartera | UI-10, UI-19 |
| Eficiencia y simplicidad | Facturas agrupadas por estado en grupos plegables, con el grupo que hay que atender («Pendientes») abierto y el total real de cada grupo; secciones plegables en la ficha del cliente en el móvil; filtros como etiquetas que se quitan con un clic; aprobación por lotes; búsquedas guardadas | UI-06, UI-03, UI-11, cabecera |
| Eficiencia y simplicidad | Valores por defecto en las altas frecuentes (país, moneda, condiciones) y en la devolución (todo lo sin aplicar); el borrador se guarda solo | UI-03, UI-17, UI-07 |
| Eficiencia y simplicidad | Índice de secciones en las pantallas largas para saltar directamente | UI-04, UI-08, UI-02 (móvil) |
| Accesibilidad | El estado nunca se indica solo con color; todos los campos tienen etiqueta visible; los errores se escriben con texto junto al campo | Todas |
| Accesibilidad | Versión móvil de cada pantalla con barra inferior y objetivos táctiles grandes; las tablas pasan a tarjetas con la etiqueta de cada dato | Todas |

## 6. Coherencia con el diseño del sistema

| Caso de uso | Pantalla y acción | Componente / operación del diseño | Requisito |
|---|---|---|---|
| CU-48 | UI-01 / Entrar | `ServicioAcceso.autenticar()`; bloqueo con `Usuario.registrarIntentoFallido()` | FR-36, FR-38, A-07 |
| CU-48 | Cualquier pantalla / sesión caducada | `ServicioAcceso.validarSesion()` | A-06 |
| CU-48 FA-1 | UI-01 / ¿Olvidaste la contraseña? | `ServicioAcceso.solicitarRecuperacion()` y `restablecerCredencial()`; crea un `TokenRecuperacion` | FR-81, NFR-49, A-18 |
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
| Falta el enlace para recuperar la contraseña (CU-48 FA-1) | Añadir «¿Olvidaste la contraseña?» | UI-01 |
| No se ve lo que cada usuario tiene a su nombre antes de cambiarle el rol | Columna «A su nombre» y botón «Reasignar cartera» | UI-10 |
| La reasignación solo se puede pedir desde la ficha | Selección de filas y «Reasignar» en Clientes | UI-03 |
| Cobros no muestra lo que queda sin aplicar ni las devoluciones | Importe sin aplicar, botón «Devolver» y devoluciones de cada movimiento | UI-13 |

**Bocetos de UI-17, UI-18 y UI-19 (13/12/2026).** Recogen las tres ventanas nuevas. Al revisarlos se corrigieron tres cosas antes de darlos por buenos: los botones de opción se habían exportado como texto; en UI-19 la identidad de arriba era la Superadministradora, que no pide aprobación, y pasó a ser un Administrador; y el texto junto al botón decía que solo aprueba el Superadministrador, cuando según RB-41 la aprueba otro Administrador o el Superadministrador. La demo se ajustó a estos bocetos. El mismo día se incorporó la versión definitiva de UI-03 y de UI-10 a UI-13: Clientes ya tiene los grupos por situación, Aprobaciones tiene el apartado de reasignaciones y Cobros muestra el importe sin aplicar y el botón «Devolver», así que se quitaron esas marcas. El contador de Aprobaciones del menú pasó a 3 en todas las pantallas, porque ahora incluye la reasignación pendiente. Para que todo el catálogo tenga el mismo estilo, las demás pantallas (UI-01, UI-02, UI-04 a UI-09 y UI-14 a UI-16) pasaron también a la versión 2, con el contador igualado; lo que aún les falta sigue marcado como «pendiente en el boceto».

**Bocetos con las mejoras (13/12/2026).** Esa misma tarde el grupo incorporó a los bocetos todos los cambios de la tabla anterior que faltaban, en escritorio y en móvil: filtros como etiquetas y selección con «Reasignar» en Clientes (UI-03), filtros como etiquetas en Facturas (UI-06), índice de secciones en las fichas de cliente y de factura (UI-04 y UI-08), aviso con los dos límites (UI-07), columna «A su nombre» y «Reasignar cartera» (UI-10), reintento automático (UI-12), devoluciones del movimiento (UI-13), porcentaje máximo de descuento con reintentos y conservación (UI-14) y grupos por situación en Mi cartera (UI-16). Facturas dejó también la paginación general: cada grupo carga más filas por su cuenta. Al revisarlos se completaron los valores provisionales con los datos de la demo (10 clientes de Elena y de Miguel, la referencia `re_demo_1` de la devolución, la hora del siguiente reintento y los 6 años de conservación de Q-06) y se corrigió el texto de la zona de riesgo de UI-04, que decía que la baja requiere aprobación, a «La baja pide confirmación» (CU-12). El porcentaje máximo de descuento (20 %) y el tiempo entre reintentos (30 min) **no los fija ningún documento**: son valores de ejemplo, configurables desde UI-14, porque Q-01 y Q-03 no dan una cifra.

**Historial del cliente (13/12/2026, noche).** Al repasar el manual contra la demo se vio que UI-04 no tenía ningún elemento para FR-57 (CU-02 FA-1), aunque la ficha lo citaba entre sus requisitos. Se añadió el elemento «Historial» a la ficha (solo para administración) y a la demo; el boceto de UI-04 aún no lo muestra.

**Revisión informal con personas ajenas al proyecto.** Se enseñaron los bocetos a varias personas ajenas al proyecto. Señalaron que el listado de facturas sobrecarga visualmente porque muestra todas a la vez, y sugirieron poder plegarlas y filtrarlas, además de un índice para saltar entre secciones. Decisiones del equipo:

- **Agrupar las facturas en grupos plegables** (decisión revisada el 12/12/2026 sobre la versión 2 de los bocetos). Se agrupan **por estado**, no por mes, porque así lo que hay que atender queda a la vista. Los grupos son Borradores, Pendientes, Cobro parcial, Vencidas, En disputa, Pagadas y Cerradas sin cobro. Las facturas en disputa van aparte porque tienen los recordatorios parados y necesitan resolverse. Las de baja contable o rectificadas a cero ya no se cobran. «Pendientes» empieza abierto. Cada cabecera muestra el total real del grupo y cada grupo carga más filas por su cuenta, sin paginación general. Clientes (UI-03) y Mi cartera (UI-16) siguen el mismo criterio, agrupando por situación: Con deuda (abierto), Al corriente, Pausados, Pendientes de activación y De baja. Un cliente con deuda va siempre a «Con deuda», porque es lo que hay que reclamar.
- **Filtros:** las pestañas se sustituyen por «Todas» y dos desplegables, «Documento» y «Cobro». Un botón «Filtros» añade cliente, fechas, importe, estado de envío y responsable, y los filtros activos se muestran como etiquetas que se pueden quitar.
- **Ficha del cliente en el móvil con secciones plegables** (datos de facturación, relación comercial, facturas y acciones). La pantalla pasa de unos 1.650 a unos 1.000 px de alto. «Solicitar baja» sigue visible al final, porque es una acción que se usa, y pide confirmación (CU-12).
- **Índice de secciones en las pantallas largas:** la ficha del cliente, el detalle de la factura y el panel en el móvil. En los listados no hace falta: las pestañas ya cumplen esa función.
- **Configuración con pliegues** (13/12/2026), con el mismo criterio que el panel principal: los parámetros generales quedan abiertos y el cierre mensual, la auditoría y las herramientas de demostración, plegados, cada uno con un resumen en el título (por ejemplo, el número de registros de auditoría). Son los mismos subapartados del boceto, en una sola página.

**Revisión interna del documento (10/12/2026).** Se retiró de la tabla anterior una supuesta errata: el importe en libras (£) de la factura TB-2026-01016 es correcto, porque es de un cliente del Reino Unido que factura en GBP (BR-12). También se corrigió el modelo de navegación: las opciones de Clientes, Aprobaciones, Cobros y Usuarios son para el Administrador **o** el Superadministrador; UI-19 se abre desde UI-04, UI-03 y UI-10, y UI-17 y UI-19 tienen ya sus salidas de éxito, error y cancelación.

**Pruebas informales de la demo.** El grupo y varias personas ajenas a la asignatura, sin conocimientos de informática, recorrieron a mano las funciones básicas de la demo, que sigue el estilo de estos bocetos.

No se ha hecho una evaluación heurística formal ni pruebas de usabilidad con tareas y medidas.
