# Cuestiones pendientes con el cliente

Lista para cerrar en la sesión de laboratorio. Recoge las cuestiones abiertas de la Entrega 1 actualizada (tabla de cuestiones) y de las conclusiones de la Entrega 2.

Para cada una: qué se pregunta, a qué afecta del diseño y qué opciones vemos. Rellenad **Decisión** y **Fuente** al cerrarla (defensa del póster, correo del cliente, decisión del equipo…).

## Ya cerradas

### Q-12 · Importe cobrado de más

- **Pregunta:** qué se hace con el importe sobrante de un cobro superior a lo facturado o de un abono mayor que lo pendiente.
- **Decisión:** se **devuelve** al cliente, **por el mismo medio de pago y a la misma cuenta** de la que vino. No queda como saldo a favor ni se compensa con otras facturas.
- **Motivo:** si el sistema guardara o redirigiera excedentes, podría usarse para blanquear dinero.
- **Fuente:** defensa del póster (04/12/2026).
- **Impacto pendiente de aplicar:**
  - Requisitos: cerrar Q-12, nueva regla (RB-40), reescribir A-27 y A-28.
  - Área 6: entidad y tabla `Devolucion` ligada al `MovimientoCobro` de origen (mismo origen y cuenta, no modificables); estado «excedente pendiente de devolver → devuelto».
  - Secuencias CU-19 (2) y CU-34: el excedente termina en «pendiente de devolver».
  - Demo: acción «devolver» y su prueba.

## Por cerrar

### Q-07 · Alcance de un cambio de configuración

- **Pregunta:** cuando se cambia un parámetro (umbral de aprobación, días de vencimiento…), ¿afecta solo a lo nuevo, también a lo ya pactado o a ambos?
- **Afecta a:** FR-103; `ConfiguracionGlobal` y `EntradaConfiguracion` (área 10), que ya guardan cada valor con su fecha de vigencia.
- **Opciones:**
  - a) Solo a facturas y condiciones nuevas (lo ya emitido o pactado conserva su valor). Es lo que el modelo con vigencias permite sin cambios.
  - b) También a lo que está en curso (por ejemplo, facturas pendientes de vencer).
  - c) Depende del parámetro: definir para cada uno si es «solo nuevo» o «inmediato».
- **Decisión:**
- **Fuente:**

### Q-10 · Reasignar clientes

- **Pregunta:** ¿pasar los clientes de un usuario a otro necesita la aprobación de otro administrador?
- **Afecta a:** FR-40, CU-50; `ServicioUsuarios.reasignarCliente()`; si hace falta aprobación, pasaría por el área 4 (`ServicioAprobaciones`).
- **Opciones:**
  - a) No: la hace cualquier Administrador y queda en la auditoría.
  - b) Sí, siempre (cuatro ojos).
  - c) Solo en reasignaciones masivas o por encima de un número de clientes.
- **Decisión:**
- **Fuente:**

### Q-13 · Cambio de rol de un usuario

- **Pregunta:** al cambiar el rol de un usuario, ¿qué pasa con sus clientes asignados y con las solicitudes de excepción que tenga pendientes de resolver?
- **Afecta a:** FR-110, FR-40, RB-15; CU-49 FA-1; `AsignacionCliente`, `SolicitudExcepcion`.
- **Casos:**
  - Usuario operativo que **sube** a Administrador: ya ve todos los clientes. ¿Se cierran sus asignaciones o se conservan como historial?
  - Administrador que **baja** a Usuario operativo: necesita cartera. ¿Se le asigna en el mismo momento, o el cambio no se permite hasta tenerla?
  - Solicitudes que tenía **para resolver** como aprobador: ¿se reasignan a otro aprobador o vuelven a la cola común?
- **Decisión:**
- **Fuente:**

### Primera versión · ¿CU-12 o CU-53 al núcleo?

- **Pregunta:** ¿la baja de un cliente (CU-12) o las copias de seguridad (CU-53) deben estar en lo imprescindible de la primera versión (apartado 1.4 de los requisitos)?
- **Afecta a:** el orden de trabajo y el alcance de la demo. Las copias (CU-53) además están ligadas a NFR-11 y al escenario de calidad EC-04.
- **Decisión:**
- **Fuente:**

### Q-01 · Umbral de aprobación

- **Pregunta:** el criterio exacto de importe a partir del cual un descuento o una factura necesita aprobación del Superadministrador.
- **Afecta a:** RB-04, `ConfiguracionGlobal` («umbral»). Hoy es un parámetro configurable.
- **Opciones:** a) un importe fijo; b) un porcentaje sobre la tarifa; c) los dos (lo que se supere antes).
- **Decisión:**
- **Fuente:**

### Q-03 · Fallo en un envío masivo

- **Pregunta:** si falla el envío masivo de facturas de meses anteriores, ¿el sistema reintenta solo o registra una alerta crítica?
- **Afecta a:** CU-27/CU-28, FR-80; hoy: alerta por cada fallo e incidencia a los tres fallos seguidos (área 7).
- **Opciones:** a) se mantiene como está (alerta e incidencia, reintento manual); b) reintento automático limitado y luego alerta.
- **Decisión:**
- **Fuente:**

### Q-04 · Permisos de un suplente

- **Pregunta:** ¿qué puede hacer un empleado sobre los clientes de un compañero ausente al que sustituye?
- **Afecta a:** `Delegacion` (área 9), proxy de permisos (RB-15).
- **Opciones:** a) lo mismo que el titular; b) solo consultar; c) todo salvo emitir o aprobar.
- **Decisión:**
- **Fuente:**

### Q-05 · Datos de demostración y simulación

- **Pregunta:** qué quería decir el cliente con «datos ficticios para demos» y «observabilidad de emails y WhatsApp simulados».
- **Afecta a:** FR-91, CU-55; adaptadores simulados (A-03).
- **Lo que tenemos:** esquema de demostración separado y servicios de correo/WhatsApp simulados cuyos mensajes se pueden consultar. ¿Le basta así?
- **Decisión:**
- **Fuente:**

### Q-06 · Plazos de conservación

- **Pregunta:** ¿qué plazos legales de conservación se aplican a cada tipo de dato (facturas, auditoría, datos personales…)?
- **Afecta a:** RB-17, RB-18, FR-99; anonimización (CU-09) y borrado de exportaciones.
- **Decisión:**
- **Fuente:**

### Q-08 · Políticas de automatización

- **Pregunta:** ¿qué son exactamente las «políticas de automatización» que configura el Superadministrador?
- **Afecta a:** UR-103; hoy se interpretan como la programación de las tareas automáticas (`TareaProgramada`) y las reglas de recordatorio.
- **Decisión:**
- **Fuente:**

### Q-11 · Superadministrador único

- **Pregunta:** si el único Superadministrador propone una excepción que supera el umbral, nadie puede aprobársela (nadie aprueba lo suyo). ¿Qué se hace?
- **Afecta a:** RB-04, UR-15; `SolicitudExcepcion.aprobar()` y la restricción de cuatro ojos del script.
- **Opciones:** a) exigir siempre al menos dos Superadministradores activos; b) que la pueda aprobar un Administrador en ese caso; c) que quede pendiente hasta que haya otro.
- **Decisión:**
- **Fuente:**

## Otras de diseño (equipo)

- **`GestorDocumentos`** aparece igual en los diagramas de las áreas 1 y 5. ¿Lo pasamos a un diagrama propio de infraestructura?
- **Escenarios de calidad solo diseñados** (EC-01, EC-04, EC-05, EC-09, EC-10, EC-11): ¿cuáles intentamos comprobar en la demo para la Entrega 3? Propuesta: EC-01 (recuperación tras una caída) y EC-09 (doble conciliación).
