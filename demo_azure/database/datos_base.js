// Datos mínimos para que la aplicación funcione sobre el script de la E2 recién creado:
// usuarios de demostración, entidad emisora FICTICIA, series, impuestos, rangos de tarifa,
// plantillas, regla de recordatorio, configuración y tareas del Planificador.
// No hay datos reales de ninguna empresa.
import { hashCredencial, CLAVE_DEMO } from './seguridad.js';
import { AHORA } from './dominio.js';

export const USUARIOS_DEMO = [
  [1, 'Ana Ruiz', 'ana@turbine.local', 'SUPERADMINISTRADOR'],
  [2, 'Carlos Vega', 'carlos@turbine.local', 'ADMINISTRADOR'],
  [3, 'Laura Martín', 'laura@turbine.local', 'OPERATIVO'],
  [4, 'Miguel Santos', 'miguel@turbine.local', 'OPERATIVO'],
  [5, 'Elena Torres', 'elena@turbine.local', 'OPERATIVO']
];

const TAREAS = [
  ['FACTURACION_RECURRENTE', '0 6 1 * *'], ['RECORDATORIOS', '0 9 * * *'], ['CAMPANIA_ANUAL', '0 7 1 12 *'],
  ['AVISO_REACTIVACION_PAUSAS', '0 8 * * *'], ['CADUCIDAD_DELEGACIONES', '0 0 * * *'], ['COPIA_SEGURIDAD', '0 3 * * *'],
  ['CONCILIACION', '*/30 * * * *'], ['INFORMES_PROGRAMADOS', '0 7 * * 1'], ['ACTUALIZACION_VENCIMIENTOS', '0 1 * * *'],
  ['BORRADO_EXPORTACIONES_CADUCADAS', '0 2 * * *'], ['CARGA_DATOS_DEMO', '0 0 1 1 *']
];

export async function cargarDatosBase(db) {
  const credencial = await hashCredencial(CLAVE_DEMO);
  for (const [id, nombre, email, rol] of USUARIOS_DEMO) {
    await db.query('INSERT INTO usuario(id,nombre,email,rol,credencial_hash) VALUES ($1,$2,$3,$4,$5)', [id, nombre, email, rol, credencial]);
  }
  await db.query("SELECT setval(pg_get_serial_sequence('usuario','id'), (SELECT MAX(id) FROM usuario))");

  const entidad = (await db.query(`INSERT INTO entidad_emisora(razon_social,datos_fiscales,creado_por)
    VALUES ('Turbine Demo Services, S.L. (ficticia)','NIF B00000000 · Calle Ejemplo 1, 28000 Madrid (España) · Empresa ficticia para la demostración',1)
    RETURNING id`)).rows[0].id;
  await db.query(`INSERT INTO serie_facturacion(entidad_emisora_id,prefijo,tipo,siguiente_numero,creado_por) VALUES
    ($1,'TB','ORDINARIA',1001,1), ($1,'TR','RECTIFICATIVA',1,1)`, [entidad]);

  await db.query(`INSERT INTO impuesto(nombre,porcentaje,pais,creado_por) VALUES
    ('IVA general',21,'ES',1), ('IVA reducido',10,'ES',1), ('IVA superreducido',4,'ES',1), ('Exento',0,'ES',1)`);
  const iva = (await db.query("SELECT id FROM impuesto WHERE porcentaje=21")).rows[0].id;
  await db.query(`INSERT INTO concepto_catalogo(descripcion,precio_por_defecto,impuesto_id,creado_por) VALUES
    ('Licencia Turbine (mensual)',250,$1,1), ('Consultoría (hora)',75,$1,1), ('Formación (sesión)',400,$1,1)`, [iva]);

  // Plan comercial = rango de facturación del cliente (área 2).
  await db.query(`INSERT INTO rango_tarifa(facturacion_desde,facturacion_hasta,precio_mensual,creado_por) VALUES
    (0,50000,250,1), (50000,250000,490,1), (250000,NULL,990,1)`);

  await db.query(`INSERT INTO categoria_factura(nombre,creado_por) VALUES ('Plataforma',1), ('Analítica',1), ('Consultoría',1), ('Formación',1)`);

  const plantillas = [
    ['FACTURA', 'es', 'Factura {numero_factura}', 'Hola {contacto}: adjuntamos la factura {numero_factura} por {importe}, con vencimiento el {fecha_vencimiento}.'],
    ['FACTURA', 'en', 'Invoice {numero_factura}', 'Hello {contacto}: please find attached invoice {numero_factura} for {importe}, due on {fecha_vencimiento}.'],
    ['RECORDATORIO', 'es', 'Recordatorio de factura {numero_factura}', 'Hola {contacto}: la factura {numero_factura} por {importe} venció el {fecha_vencimiento}.'],
    ['RECORDATORIO', 'en', 'Reminder: invoice {numero_factura}', 'Hello {contacto}: invoice {numero_factura} for {importe} was due on {fecha_vencimiento}.']
  ];
  for (const [tipo, idioma, asunto, cuerpo] of plantillas) {
    const id = (await db.query(`INSERT INTO plantilla_comunicacion(tipo,idioma,asunto,cuerpo,creado_por) VALUES ($1,$2,$3,$4,1) RETURNING id`,
      [tipo, idioma, asunto, cuerpo])).rows[0].id;
    for (const variable of ['numero_factura', 'contacto', 'importe', 'fecha_vencimiento']) {
      await db.query('INSERT INTO variable_plantilla(plantilla_comunicacion_id,nombre,creado_por) VALUES ($1,$2,1)', [id, variable]);
    }
  }
  await db.query(`INSERT INTO regla_recordatorio(plantilla_comunicacion_id,cadencia,dias_tras_vencimiento,activa,creado_por)
    SELECT id,7,7,true,1 FROM plantilla_comunicacion WHERE tipo='RECORDATORIO' AND idioma='es'`);

  const grupos = [
    ['Facturación', 'Parámetros de emisión y aprobación', [
      ['umbral_aprobacion', '5000', 'MONEDA', 'Importe a partir del cual una factura requiere aprobación'],
      ['plazo_pago_dias', '30', 'ENTERO', 'Días entre emisión y vencimiento'],
      ['moneda_base', 'EUR', 'TEXTO', 'Moneda de los informes']]],
    ['Alertas', 'Umbrales del tablero de trabajo', [
      ['alerta_dias_vencido', '30', 'ENTERO', 'Días de retraso para alertar de una factura vencida'],
      ['alerta_limite_deuda', '10000', 'MONEDA', 'Deuda pendiente que dispara la alerta de cliente'],
      ['alerta_envios_fallidos', '3', 'ENTERO', 'Envíos fallidos que disparan la alerta'],
      ['alerta_revision_dias', '7', 'ENTERO', 'Días sin atender una solicitud de aprobación']]]
  ];
  for (const [nombre, descripcion, entradas] of grupos) {
    const grupo = (await db.query('INSERT INTO configuracion_global(nombre,descripcion,creado_por) VALUES ($1,$2,1) RETURNING id', [nombre, descripcion])).rows[0].id;
    for (const [clave, valor, tipo, texto] of entradas) {
      await db.query(`INSERT INTO entrada_configuracion(configuracion_global_id,clave,valor,tipo_dato,descripcion,validada,fecha_vigencia_desde,creado_por)
        VALUES ($1,$2,$3,$4,$5,true,'2026-01-01',1)`, [grupo, clave, valor, tipo, texto]);
    }
  }

  for (const [tipo, cron] of TAREAS) {
    await db.query('INSERT INTO tarea_programada(tipo,cron,activa,creado_por) VALUES ($1,$2,true,1)', [tipo, cron]);
  }
  await db.query(`INSERT INTO registro_auditoria(fecha,usuario_id,entidad_afectada,accion,valor_nuevo)
    VALUES (${AHORA},NULL,'sistema','CARGAR_DATOS_BASE',$1)`, [JSON.stringify({ usuarios: USUARIOS_DEMO.length })]);
}
