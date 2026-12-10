# Cuestiones pendientes con el cliente

Lista para cerrar en la sesión de laboratorio. Recoge las cuestiones abiertas de la Entrega 1 actualizada (tabla de cuestiones) y de las conclusiones de la Entrega 2.

Para cada una: qué se pregunta, a qué afecta del diseño y qué opciones vemos. Rellenad **Decisión** y **Fuente** al cerrarla (defensa del póster, correo del cliente, decisión del equipo…).

## Ya cerradas

Resumen de la sesión del 09/12: se cierran Q-03, Q-04, Q-05, Q-07, Q-08 y Q-11; se cierran también Q-01, Q-06, Q-10 y la primera versión (CU-12 y CU-53 entran); se cierra también Q-13. Todas las cuestiones quedan cerradas.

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
- **Decisión:** solo afecta a lo nuevo (opción a). Un cambio del umbral **no se aplica a las facturas anteriores**. Además, el Superadministrador **no avisa** a nadie cuando cambia el umbral.
- **Fuente:** sesión de laboratorio (09/12/2026)

### Q-10 · Reasignar clientes

- **Pregunta:** ¿pasar los clientes de un usuario a otro necesita la aprobación de otro administrador?
- **Afecta a:** FR-40, CU-50; `ServicioUsuarios.reasignarCliente()`; si hace falta aprobación, pasaría por el área 4 (`ServicioAprobaciones`).
- **Opciones:**
  - a) No: la hace cualquier Administrador y queda en la auditoría.
  - b) Sí, siempre (cuatro ojos).
  - c) Solo en reasignaciones masivas o por encima de un número de clientes.
- **Decisión:** la reasignación la hace **el Administrador**, que lanza una petición de cambio para pasar los clientes de un usuario a otro. La petición **la aprueba otro Administrador** (o el Superadministrador) **y además queda registrada** en la auditoría. Pasa por el área 4 (`ServicioAprobaciones`) como una solicitud más.
- **Fuente:** sesión de laboratorio (09/12/2026)

### Q-13 · Cambio de rol de un usuario

- **Pregunta:** al cambiar el rol de un usuario, ¿qué pasa con sus clientes asignados y con las solicitudes de excepción que tenga pendientes de resolver?
- **Afecta a:** FR-110, FR-40, RB-15; CU-49 FA-1; `AsignacionCliente`, `SolicitudExcepcion`.
- **Casos:**
  - Usuario operativo que **sube** a Administrador: ya ve todos los clientes. ¿Se cierran sus asignaciones o se conservan como historial?
  - Administrador que **baja** a Usuario operativo: necesita cartera. ¿Se le asigna en el mismo momento, o el cambio no se permite hasta tenerla?
  - Solicitudes que tenía **para resolver** como aprobador: ¿se reasignan a otro aprobador o vuelven a la cola común?
- **Decisión:** si un Usuario operativo **con clientes asignados** asciende a Administrador, el ascenso **queda bloqueado hasta que no tenga clientes** (hay que reasignarlos antes). Caso del Superadministrador: **cede sus permisos a otro Administrador** y los pierde; un **formulario** decide qué hace él después: pasar a **Usuario operativo**, quedarse como **Administrador** o **dejar la aplicación** (su cuenta se desactiva, no se borra, por la auditoría). Si pasa a Usuario operativo, se le aplica la regla anterior al revés: necesita cartera asignada. **Antes de cambiar de rol, el usuario tiene que cerrar todo lo pendiente** (resolver las solicitudes que tiene asignadas), igual que el ascenso se bloquea mientras tenga clientes. Al hacer el cambio, el sistema **notifica que sus clientes pasan a otro usuario** (al nuevo responsable y a los Administradores, área 7); la reasignación sigue la regla de Q-10. *Caso excepcional (propuesta):* si no puede cerrarlas (por ejemplo, una baja repentina), sus solicitudes vuelven a la cola de aprobación para que las resuelva otro aprobador. Las solicitudes que él mismo hubiera **pedido** siguen pendientes y las resuelve otro.
- **Fuente:** sesión de laboratorio (09/12/2026)

### Primera versión · ¿CU-12 o CU-53 al núcleo?

- **Pregunta:** ¿la baja de un cliente (CU-12) o las copias de seguridad (CU-53) deben estar en lo imprescindible de la primera versión (apartado 1.4 de los requisitos)?
- **Afecta a:** el orden de trabajo y el alcance de la demo. Las copias (CU-53) además están ligadas a NFR-11 y al escenario de calidad EC-04.
- **Decisión:** **sí, las dos** entran en la primera versión. CU-12 (baja de cliente) porque la API (CU-58) ya pide bajas y los plazos de conservación (Q-06) dependen de ella; CU-53 (copias) porque sin copias no se cumple NFR-11 y es lo mínimo para un sistema con datos de facturación.
- **Fuente:** decisión del equipo (09/12/2026)

### Q-01 · Umbral de aprobación

- **Pregunta:** el criterio exacto de importe a partir del cual un descuento o una factura necesita aprobación del Superadministrador.
- **Afecta a:** RB-04, `ConfiguracionGlobal` («umbral»). Hoy es un parámetro configurable.
- **Opciones:** a) un importe fijo; b) un porcentaje sobre la tarifa; c) los dos (lo que se supere antes).
- **Decisión:** las dos condiciones, la que se supere antes (un importe fijo para el total de la factura y un porcentaje para los descuentos), ambas configurables. Es la forma habitual de las matrices de aprobación: el importe controla el riesgo absoluto y el porcentaje evita descuentos grandes en facturas pequeñas.
- **Fuente:** decisión del equipo (09/12/2026)

### Q-03 · Fallo en un envío masivo

- **Pregunta:** si falla el envío masivo de facturas de meses anteriores, ¿el sistema reintenta solo o registra una alerta crítica?
- **Afecta a:** CU-27/CU-28, FR-80; hoy: alerta por cada fallo e incidencia a los tres fallos seguidos (área 7).
- **Opciones:** a) se mantiene como está (alerta e incidencia, reintento manual); b) reintento automático limitado y luego alerta.
- **Decisión:** **reintenta solo y además registra cada fallo.** Reintentos automáticos limitados y espaciados con el mismo `Mensaje` (no se duplica la factura, EC-10); cada intento fallido queda registrado; si se agotan, alerta e incidencia como ahora.
- **Fuente:** sesión de laboratorio (09/12/2026)

### Q-04 · Permisos de un suplente

- **Pregunta:** ¿qué puede hacer un empleado sobre los clientes de un compañero ausente al que sustituye?
- **Afecta a:** `Delegacion` (área 9), proxy de permisos (RB-15).
- **Opciones:** a) lo mismo que el titular; b) solo consultar; c) todo salvo emitir o aprobar.
- **Decisión:** mientras dura la ausencia (la `Delegacion` tiene fecha de inicio y de fin), el suplente tiene **las mismas capacidades que el titular** sobre sus clientes. Lo que haga queda en la auditoría como hecho por el suplente en nombre del titular. Sigue valiendo que nadie aprueba lo que ha pedido él mismo.
- **Fuente:** sesión de laboratorio (09/12/2026)

### Q-05 · Datos de demostración y simulación

- **Pregunta:** qué quería decir el cliente con «datos ficticios para demos» y «observabilidad de emails y WhatsApp simulados».
- **Afecta a:** FR-91, CU-55; adaptadores simulados (A-03).
- **Lo que tenemos:** esquema de demostración separado y servicios de correo/WhatsApp simulados cuyos mensajes se pueden consultar. ¿Le basta así?
- **Decisión:** que el sistema **sea capaz de enviar correos de verdad**. Nos sugirieron **Twilio SendGrid** (Email API). Encaja como una implementación más de `AdaptadorCorreo` (patrón Adapter), sin cambiar el resto del diseño.
- **Fuente:** sesión de laboratorio (09/12/2026); precios consultados el 09/12/2026
- **A tener en cuenta:** SendGrid ya no tiene plan gratuito permanente: las cuentas nuevas tienen una prueba de 60 días con un máximo de 100 correos al día, y después hay que pagar (desde 19,95 $/mes). Para la demo y la defensa basta. Con WhatsApp se podría usar también Twilio.

### Q-06 · Plazos de conservación

- **Pregunta:** ¿qué plazos legales de conservación se aplican a cada tipo de dato (facturas, auditoría, datos personales…)?
- **Afecta a:** RB-17, RB-18, FR-99; anonimización (CU-09) y borrado de exportaciones.
- **Decisión:** aplicar lo que dicta la ley española (resumen abajo). En el diseño: facturas, cobros, contabilidad y auditoría, **6 años** (el plazo más largo de los que aplican); datos personales de un cliente que ya no hacen falta, **bloqueados** durante la prescripción de responsabilidades y después destruidos o anonimizados (CU-09). Cada plazo, como parámetro de `ConfiguracionGlobal`.
- **Fuente:** decisión del equipo (09/12/2026), con la búsqueda del mismo día
- **Lo que dice la normativa española** (a confirmar por el equipo; no es asesoramiento legal):
  - **Facturas y documentación con trascendencia fiscal:** al menos **4 años** (Ley General Tributaria, arts. 29.2.e y 66; Ley del IVA, art. 165), contados desde el fin del plazo para declarar el impuesto.
  - **Libros, correspondencia y justificantes del negocio:** **6 años** desde el último asiento (Código de Comercio, art. 30). Si un documento entra en los dos, manda el plazo más largo.
  - **Datos personales de los clientes:** solo el tiempo necesario para su finalidad (RGPD, art. 5.1.e). Cuando ya no hacen falta, se **bloquean** (no se usan, solo quedan a disposición de jueces y autoridades) durante el plazo de prescripción de las responsabilidades, y después se destruyen (LOPDGDD, art. 32).
- **Fuentes:** [Agencia Tributaria, obligación de conservar facturas](https://sede.agenciatributaria.gob.es/Sede/eu_es/iva/facturacion-registro/facturacion-iva/obligacion-conservar-facturas.html); [art. 32 LOPDGDD](https://www.conceptosjuridicos.com/articulos/ley-organica-de-proteccion-de-datos-articulo-32/).

### Q-08 · Políticas de automatización

- **Pregunta:** ¿qué son exactamente las «políticas de automatización» que configura el Superadministrador?
- **Afecta a:** UR-103; hoy se interpretan como la programación de las tareas automáticas (`TareaProgramada`) y las reglas de recordatorio.
- **Decisión:** sí, son la programación de las tareas automáticas y las reglas de recordatorio. No abarca nada más.
- **Fuente:** sesión de laboratorio (09/12/2026)

### Q-11 · Superadministrador único

- **Pregunta:** si el único Superadministrador propone una excepción que supera el umbral, nadie puede aprobársela (nadie aprueba lo suyo). ¿Qué se hace?
- **Afecta a:** RB-04, UR-15; `SolicitudExcepcion.aprobar()` y la restricción de cuatro ojos del script.
- **Opciones:** a) exigir siempre al menos dos Superadministradores activos; b) que la pueda aprobar un Administrador en ese caso; c) que quede pendiente hasta que haya otro.
- **Decisión:** **solo hay un Superadministrador** (requisito del cliente). Sus decisiones **no necesitan aprobación**: la regla de los cuatro ojos se aplica a los demás roles. Lo que haga queda en la auditoría. Si cede sus permisos (Q-13), el nuevo Superadministrador sigue siendo el único.
- **Fuente:** sesión de laboratorio (09/12/2026)
- **Impacto:** RB-04 y UR-15 (excepción para el Superadministrador); restricción de cuatro ojos del script; `SolicitudExcepcion` (una solicitud del Superadministrador queda aprobada al crearla); la prueba de la demo *una solicitud no la puede aprobar quien la pidió* sigue valiendo para los demás roles.

## Otras de diseño (equipo)

- **`GestorDocumentos`** aparece igual en los diagramas de las áreas 1 y 5. ¿Lo pasamos a un diagrama propio de infraestructura?
- **Escenarios de calidad solo diseñados** (EC-01, EC-04, EC-05, EC-09, EC-10, EC-11): ¿cuáles intentamos comprobar en la demo para la Entrega 3? Propuesta: EC-01 (recuperación tras una caída) y EC-09 (doble conciliación).
