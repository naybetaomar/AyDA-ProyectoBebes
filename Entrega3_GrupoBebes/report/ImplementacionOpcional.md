# Implementación opcional con IA
**Equipo:** Bebés · **Versión:** 1.0 (14/12/2026)

Es una implementación de apoyo: **no sustituye** a los artefactos obligatorios de la Entrega 3 ni a los de entregas anteriores. Sirve para comprobar que el diseño se puede llevar a código y que sus reglas se sostienen.

## 1. Alcance

La implementación es la demo web **`demo_azure`**: una aplicación con interfaz, API y base de datos que funciona sobre el **script físico actualizado** (`Entrega3_GrupoBebes/entrega2_updated/`, 67 tablas, con las decisiones del cliente del 09/12). Aprovecha la estructura de contenedores de la demo inicial (`demo`), que se conserva como histórico y no se usa.

**Casos de uso del núcleo (29).** Los 29 tienen implementación; en 4 parte del flujo es simulada (detalle en el apartado 4):

| Área | Casos de uso |
|---|---|
| Clientes | CU-01, CU-02, CU-03, CU-09 (simulado) |
| Relación comercial | CU-10, CU-12, CU-14 (solo consulta y elección de rangos) |
| Facturación | CU-15, CU-16, CU-17, CU-19, CU-21 |
| Aprobaciones | CU-22, CU-23, CU-24 |
| Envío y recordatorios | CU-27, CU-28, CU-29, CU-30 (correo real con SendGrid, si se configura) |
| Cobros | CU-33, CU-34, CU-35 (pasarela y banco simulados) |
| Notificaciones | CU-37 |
| Usuarios y auditoría | CU-48, CU-49, CU-50, CU-52, CU-53 (copia simulada) |
| Configuración | CU-54 |

**Decisiones del cliente del 09/12 ya implementadas:** devolución de lo cobrado de más por el mismo medio y a la misma cuenta (Q-12, RB-40, CU-35 FA-3); reasignación de clientes con aprobación de otro Administrador (Q-10, RB-41, CU-50 FA-1); cambio de rol con lo pendiente cerrado y cesión del Superadministrador (Q-11, Q-13, RB-39, RB-42, CU-49 FA-1 y FA-2); cuatro ojos salvo el Superadministrador (RB-04).

**Además**, sin ser del núcleo: pausas y reactivación, revisión anual del plan, etiquetas, comentarios internos, disputas, incidencias, bajas contables, periodos contables con cierre y reapertura, paquete contable, informes y objetivos, búsqueda e importación de un CSV de ejemplo.

**Fuera del alcance:**
- Integraciones reales: WhatsApp, pasarela de pago, banco y copias de seguridad se **simulan** (se registran como si hubieran ocurrido). El correo puede salir de verdad por Twilio SendGrid (Q-05) si se configura la clave; si no, también se simula.
- API para sistemas externos (PD-05), calendario laboral, tipos de cambio e informes programados: las tablas existen, pero la demo no las usa.
- Reintento automático de envíos (RB-43) y plazos de conservación (RB-45).

## 2. Código e instrucciones de ejecución

- **Código:** carpeta [`demo_azure`](../../demo_azure) del repositorio (`https://github.com/naybetaomar/AyDA-ProyectoBebes`).
- **Demo publicada:** `https://turbine-bebes.spaincentral.cloudapp.azure.com`. Aviso de demostración visible y datos restablecidos cada noche.
- **Tecnología:** Node.js 22 con Fastify (API), PostgreSQL 17 (base de datos; el script de la Entrega 2 está escrito para PostgreSQL 16, y las pruebas pasan con las dos versiones), TypeScript sin framework (interfaz), pdfkit (PDF de las facturas), Nginx y Docker Compose. En Azure, Caddy delante para el HTTPS.

**Ejecutar en local** (Linux o WSL con Docker, Docker Compose, Node.js 22 y Make):

```bash
cd demo_azure
make build up       # construye y levanta los contenedores
make seed           # carga los datos de demostración
# web en http://localhost:8080
docker compose exec -T database npm test   # 105 pruebas
```

**Cuentas de prueba** (contraseña `demo`, datos ficticios): `ana@turbine.local` (Superadministradora), `carlos@turbine.local` (Administrador), `laura@`, `miguel@` y `elena@turbine.local` (Usuarios operativos).

**Publicar en Azure:** guía paso a paso en [`DESPLIEGUE_AZURE.md`](../../demo_azure/DESPLIEGUE_AZURE.md). Las contraseñas de la base de datos van en un `.env` del servidor que no se sube al repositorio; la clave SSH (`.pem`) tampoco se comparte.

## 3. Uso de herramientas de IA

| Parte | Herramienta | Qué se le pidió | Qué decidió y revisó el equipo |
|---|---|---|---|
| Demo inicial (`demo`) | Gemini (Google) | Base de la aplicación: contenedores, API, interfaz y datos de ejemplo. | Era un primer montaje de la demo con Docker, pero estaba incompleto y daba fallos. Se decidió descartarlo y aprovechar su base para `demo_azure`. |
| Paso al script de la E2 y despliegue (`demo_azure`) | Claude (Anthropic) | Reescribir la API sobre el script físico, inicio de sesión real con el proxy de permisos, despliegue en Azure y pruebas automáticas. | Se decidió hacerla independiente de `demo`, se revisó cada cambio, se hicieron los commits y el despliegue, y se comprobó la demo en el navegador. |
| Decisiones del cliente (E3) | Claude (Anthropic) | Llevar a la base de datos, la API, la interfaz y las pruebas la devolución, la reasignación con aprobación y la cesión. | Las respuestas del cliente las obtuvo el equipo en la defensa del póster y en la sesión del 09/12. El equipo fijó el criterio de que la demo siga lo que dice el diseño («tenemos que ser coherentes con lo que tenemos»). El diseño se actualizó primero (`entrega2_updated/`) y el código después. |
| Borradores | Claude (Anthropic) | Generar los primeros borradores a partir de los requisitos, los casos de uso, el diseño de la Entrega 2 y los bocetos. | El equipo revisó y editó cada documento, comprobó su contenido contra los bocetos, la demo y los modelos, y decidió qué se incluía y qué no. |

**Cómo controlamos lo que hacía la IA:**
- Las reglas de negocio no se inventan en el código: cada una sale de un requisito, un caso de uso o una respuesta del cliente (RB-xx, CU-xx, Q-xx), y el código lo indica en un comentario.
- Las reglas importantes también las comprueba la base de datos (triggers y restricciones del script). Así, un error en la API no deja datos incoherentes.
- Las pruebas automáticas, incluidas las de concurrencia y ataques, y su preparación encontraron 5 fallos reales del código generado, que se corrigieron (tabla en [`PRUEBAS.md`](../../demo_azure/PRUEBAS.md)).
- Nada se publica sin que un miembro del equipo lo revise: los commits y el despliegue los hace una persona.

## 4. Coherencia y validación

Evidencias: las **105 pruebas automáticas** de `demo_azure` (todas correctas en local y en el servidor de Azure el 14/12/2026, en varias ejecuciones seguidas; incluidas las de `casos.test.js`, que prueban todos los casos de cada operación y el alcance del Usuario operativo) y los recorridos en el navegador. Las pruebas son de cinco tipos: unitarias (58), de integración (10), de casos (9), de permisos (5) y «locas» (23), con concurrencia, ataques y entradas absurdas.

| Caso de uso | Evidencia de ejecución o prueba | Resultado | Limitaciones |
|---|---|---|---|
| CU-01 Registrar cliente | Integración «Clientes»; locas «textos enormes, emojis…» | Correcto | — |
| CU-02 Consultar cliente e historial | Integración «Clientes» (ficha e historial); permisos «un operativo no ve clientes… fuera de su cartera» | Correcto | Favoritos y recientes guardados en el navegador (ver apartado 5). |
| CU-03 Contactos y preferencias | Integración «Clientes». Casos: «Varios contactos por cliente y eliminar contactos (CU-03)» | Correcto | Eliminar contacto (FE-1, RB-27) añadido el 13/12. |
| CU-09 Privacidad de datos | Botón «Simular anonimización» (Planificador) | Simulado | No modifica datos; RB-45 no está implementada. |
| CU-10 Relación comercial | Integración «Clientes» (relación, pausas) | Correcto | Una pausa a mitad de mes no se prorratea (apartado 5). |
| CU-12 Dar de baja a un cliente | Integración «Usuarios, etiquetas, revisión anual, búsqueda, auditoría» (solicitud de baja) y «Lo que promete el manual» (baja con fecha) | Correcto | — |
| CU-14 Tarifas globales | Revisión anual con la lista de rangos | Parcial | Los rangos se consultan y se eligen; no se editan desde la interfaz. |
| CU-15 Emitir factura puntual | Unitarias «Emisión» (6); locas «20 emisiones simultáneas…» y «10 emisiones de la misma factura…» | Correcto | — |
| CU-16 Borradores | Unitarias «solo se borran borradores»; integración «Facturas» | Correcto | — |
| CU-17 Facturación recurrente | Unitarias «Facturación recurrente» (5) | Correcto | Excepción sin prorrateo marcada directamente (apartado 5). |
| CU-19 Rectificativa | Unitarias «una rectificativa va a la serie TR…»; integración «Aprobaciones, rectificativas y bajas» | Correcto | — |
| CU-21 Serie y numeración | Integración «Informes, objetivos, paquetes, configuración»; numeración correlativa sin huecos | Correcto | — |
| CU-22 Proponer excepción | Integración «Aprobaciones, rectificativas y bajas» | Correcto | — |
| CU-23 Resolver o autorizar | Unitarias «cuatro ojos» y «salvo el Superadministrador»; locas «aprobando y rechazando a la vez» | Correcto | — |
| CU-24 Mis solicitudes | Pantalla Aprobaciones («Mis solicitudes»); barrido de permisos | Correcto | Sin prueba propia: solo entra en el barrido de permisos y en el recorrido en el navegador. |
| CU-27 Enviar factura | Unitarias «Correo real con SendGrid» (6): destinatario, lista de permitidos, remitente, PDF adjunto, rechazos y límite diario | Correcto | Correo real solo con la clave configurada; llega directamente solo a las direcciones permitidas (el equipo) y el resto se desvía a la de pruebas. WhatsApp simulado. |
| CU-28 Fallo de envío | Unitarias «un envío fallido marca FALLO_ENVIO…» y rechazo de SendGrid: incidencia de envío y aviso | Correcto | Sin reintento automático (RB-43). |
| CU-29 Recordatorios automáticos | Integración «Planificador y periodos» y «Lo que promete el manual» (recordatorio manual) | Correcto | Se lanzan desde el Planificador o, uno a uno, desde la factura; salen por el mismo canal de correo (real si está configurado, hasta el límite diario). |
| CU-30 Recordatorios y plantillas | Barrido de permisos; recorrido en el navegador (Configuración → Recordatorios de cobro) | Correcto | Plantilla en español. |
| CU-33 Estado de cobro y saldo | Unitarias «Cobros» (7) | Correcto | — |
| CU-34 Cobro de la pasarela | Locas «25 pagos con la misma clave…» y «20 pagos distintos…» | Correcto | Pasarela simulada. |
| CU-35 Conciliar cobros | Unitarias «deshacer una conciliación»; «Devoluciones» (4); locas «10 devoluciones simultáneas…» | Correcto | Devolución simulada (identificador `re_demo_N`). |
| CU-37 Pantalla de trabajo y avisos | Integración «Informes, objetivos, paquetes, configuración» (panel y tareas), «Facturas» (mensajes) y «Lo que promete el manual» (avisos) | Correcto | — |
| CU-48 Acceder al sistema | Locas: sesión que caduca (A-06), bloqueo por fuerza bruta (A-07), tokens falsos. Casos: «Recuperar la contraseña (CU-48 FA-1)» | Correcto | Recuperación de la contraseña con enlace de 24 horas y un solo uso (FR-81, NFR-49, A-18), añadida el 13/12. |
| CU-49 Gestionar usuarios | Unitarias «Usuarios: cambio de rol, cesión…» (8); locas «5 cesiones simultáneas…» | Correcto | La invitación no envía correo. |
| CU-50 Asignar y delegar | Unitarias «Asignaciones» y reasignación; integración «Asignaciones y delegaciones»; locas «10 aprobaciones simultáneas…» | Correcto | — |
| CU-52 Auditoría | Unitarias «la auditoría no se modifica…»; permisos «los accesos denegados quedan en la auditoría» | Correcto | — |
| CU-53 Copias de seguridad | Planificador «Simular backup» | Simulado | Registra la copia; no copia datos. |
| CU-54 Configuración global | Unitarias «Configuración con vigencias» (3) | Correcto | — |

**Permisos.** Una prueba recorre **todas las rutas** de la API con los tres roles a partir de la matriz `OPERACIONES` del proxy de permisos (PD-04). Los roles no autorizados reciben 403 y queda en la auditoría; sin sesión, 401; ninguna consulta da error 500.

## 5. Desviaciones del diseño y limitaciones

**Respecto a los modelos:**

| Tema | En el diseño | En la demo | Motivo |
|---|---|---|---|
| Estructura del código | Clases por área (servicios, repositorios, patrones) | Funciones de dominio (`dominio.js`) y rutas de la API (`index.js`) | Es una demo; las reglas sí son las del diseño. |
| Patrones | PD-01 a PD-08 | Siguen la estructura del diseño PD-04 (proxy de permisos: `ServicioAcceso`, `ControlAcceso`, `ProxyPermisos`) y PD-03 para el correo (`correo.js`: `CanalCorreoSimulado` y `AdaptadorSendGrid` con la misma operación `enviar()`). El estado de la factura (PD-07) lo garantizan los triggers del script. Las tareas del Planificador (PD-08) son una tabla de nombres a funciones. | El resto de patrones aíslan integraciones que la demo simula. |
| Sesión | `sesion` no fija cómo se identifica | Columna añadida `sesion.token_hash` | Hace falta para localizar la sesión desde el navegador. Es la única ampliación del esquema. |
| Pausa a mitad de mes | Prorrateo por días de pausa | Un mes solo se omite si la pausa lo cubre entero | Simplificación. |
| Excepción sin prorrateo | Solicitud `EXCEPCION_PRORRATEO` | Se marca directamente en la configuración recurrente | Simplificación. |
| Paquete contable | ZIP (`ruta_zip`) | CSV con su hash | Basta para la demo. |
| Destinatario del correo | El contacto de facturación del cliente | Con SendGrid, solo reciben directamente las direcciones de `CORREO_DESTINOS_PERMITIDOS` (los correos del equipo); el resto se desvía a la dirección de pruebas (`CORREO_DESTINO_DEMO`) indicando a qué contacto iba | Los clientes de la demo son ficticios y la demo es pública: así no se puede usar para escribir a terceros. |
| Cesión con destino «dejar la aplicación» | La cuenta se desactiva | Además queda con rol Administrador | Así solo hay un Superadministrador registrado, activo o no. |

**Respecto a los bocetos de la interfaz.** El 12/12/2026 la demo se adaptó a la versión 2 de los bocetos de Figma: colores, logo, cabecera, menú lateral, colores de estado, facturas agrupadas por estado, barra inferior en el móvil y herramientas de demostración en Configuración. El 14/12/2026 la ficha del cliente (UI-04) pasó también a la estructura del boceto definitivo: cabecera con estado y responsable, tarjetas de datos, contactos, relación comercial y facturas, y a la derecha el saldo, la lista de acciones y la zona de riesgo. En el móvil sigue el boceto móvil: cabecera azul, saldo, «Gestionar relación» y «Nueva factura», y secciones plegables con «Facturas» abierta. Las diferencias que quedan son de estructura:

| Pantalla | En los bocetos | En la demo |
|---|---|---|
| UI-02 Panel principal | Bandeja, objetivos y tabla de «Últimas facturas» | Bandeja y objetivos; informes, paquetes contables y eficiencia operativa en paneles plegados; sin «Últimas facturas» |
| Barra inferior (móvil) | Inicio, Clientes, Facturas, Bandeja, Más | Inicio, Clientes, Facturas, Incidencias, Más (la bandeja ya está en Inicio) |
| UI-03 y UI-16 Clientes | Grupos por situación, botón «Filtros» con los filtros activos como etiquetas y, en UI-03, selección de varios clientes con «Reasignar» | Los mismos grupos, sin filtros ni selección múltiple: la reasignación se pide desde la ficha del cliente (UI-04) o desde Usuarios (UI-10) |
| UI-04 y UI-08 Fichas de cliente y de factura | Índice «Ir a» para saltar entre secciones | Sin índice: la ficha se recorre con el scroll |
| UI-06 Facturas | Desplegables de documento y cobro, y además «Filtros» (cliente, fechas, importe…) como etiquetas | Solo los desplegables de documento y cobro |
| UI-07 Nueva factura | Aviso con los dos límites de aprobación (importe y porcentaje de descuento) | Sin aviso previo: los límites se comprueban al crear la factura. La demo usa el umbral de importe y pide aprobación para cualquier descuento, porque no tiene porcentaje máximo |
| UI-09, UI-12, UI-13 | Pestañas (Abiertas / Cerradas, Todos / Fallidos, Por conciliar / Conciliados) | Una sola lista con el estado de cada fila |
| UI-10 Usuarios | «Desactivar» dentro del menú «···» de la fila | Botones visibles en la fila |
| UI-14 Configuración | Subapartados (General, Cierre mensual, Auditoría, Herramientas) | Las mismas secciones, plegables en una sola página: los parámetros generales abiertos y el resto plegado |
| UI-14 Configuración (parámetros) | Porcentaje máximo de descuento y apartado «Reintentos y conservación» | Solo el umbral de importe (cualquier descuento pide aprobación); los reintentos y los plazos de conservación no están implementados (RB-43 y RB-45, pendientes) |
| UI-12 Mensajes | Botón «Reintentar» en cada envío fallido y aviso del reintento automático («Reintento 2 de 3 · próximo a las…») | Sin botón: la factura se vuelve a enviar desde Facturas (Acciones → Enviar). Sin reintento automático (RB-43, pendiente) |
| UI-17 Devolver excedente | Sin opciones de prueba | Añade «Respuesta del proveedor (simulación de la demo)» para poder probar una devolución rechazada |

El 13/12/2026 se adaptaron también las ventanas de devolver excedente, ceder la superadministración y solicitar reasignación a sus bocetos (UI-17, UI-18 y UI-19), en escritorio y en móvil. Ese mismo día se ajustaron al boceto la ventana de cambiar de cuenta (UI-15: contraseña en la fila elegida y «Sesión actual») y la vista del Usuario operativo (UI-16: título «Mi cartera» y aviso de que solo ve sus clientes). Las imágenes del manual de usuario son capturas de esta versión de la demo. En sentido contrario, la demo ya incluye decisiones del cliente del 09/12 que los bocetos todavía no recogen, como el umbral por porcentaje: ver DisenoInterfaz, apartado 7.

**Respecto al manual de usuario.** El manual describe la aplicación tal como está diseñada. El 13/12/2026 se repasó apartado por apartado contra la demo y se implementó todo lo que faltaba:

| Apartado del manual | Qué se añadió a la demo |
|---|---|
| 2 Primer acceso | «¿Olvidaste la contraseña?» (CU-48 FA-1): enlace por correo que caduca a las 24 horas y sirve una vez; al usarlo se cierran las sesiones abiertas. En Azure el correo llega al buzón del equipo, como el resto de correos de la demo, porque las cuentas de `@turbine.local` son ficticias |
| 2 Primer acceso | Autoguardado de «Nueva factura»: lo escrito se guarda en el navegador y se recupera al volver a abrirla, con opción de descartarlo |
| 4.1 Trabajo pendiente | Cada elemento de la bandeja abre su factura o su cliente (las incidencias y aprobaciones abren su pantalla). Panel «Avisos» con las notificaciones del usuario, que se marcan como leídas o resueltas |
| 4.2 Alta de cliente | Al guardar, un resumen de lo que falta para poder facturar (dirección, contacto de facturación, relación comercial) con acceso a la ficha. El aviso de duplicado dice «Posible duplicado» |
| 4.3 Consultar un cliente | Facturas en la ficha, historial para administración (FR-57), favoritos y consultados recientemente (FR-71) |
| 4.4 Contactos | La ficha muestra todos los contactos, no solo el de facturación. «Eliminar» contacto: no se permite con el de facturación (RB-27) ni con uno al que ya se enviaron comunicaciones, que se conserva para el historial. Al guardar se vuelve a la lista de contactos |
| 4.6 Crear y emitir | Confirmación al emitir y aviso de importe atípico: con al menos 2 facturas emitidas del cliente, si el total es más del doble o menos de la mitad de su media. No impide emitir |
| 4.6 y 4.9 | «Nueva factura» y «Nueva incidencia» desde la ficha del cliente, y «Nueva incidencia» desde la factura |
| 4.8 Seguir el cobro | «Enviar recordatorio» en una factura emitida con importe pendiente; no se permite si está en disputa o con los recordatorios pausados |
| 4.11 Dar de baja | Fecha de la baja (hoy o futura; no se admite una pasada) |
| 4.18 Configuración | Apartado «Recordatorios de cobro»: activarlos, días tras el vencimiento, cadencia y plantilla |

Los favoritos, los consultados recientemente y el autoguardado se guardan en el navegador de cada usuario, como las búsquedas guardadas: el E-R no incluye `ClienteFavorito`, que era una entidad opcional (FR-71), y así no se amplía el esquema.

**Pendiente de implementar:** reintento automático de envíos (RB-43); plazos de conservación, bloqueo y anonimización (RB-45); edición de rangos de tarifa (CU-14); API para sistemas externos (PD-05).

**Limitaciones conocidas:**
- No se ha medido la carga sostenida.
- Las pruebas en el navegador (Playwright) se hicieron aparte y no están en el repositorio.
- En la demo pública, cualquier visitante puede cambiar datos, incluido ceder el rol de Ana. El reinicio diario lo deja todo como al principio.
