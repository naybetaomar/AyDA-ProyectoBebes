// API de la demostración de Turbine sobre el script físico actualizado en la Entrega 3 (script.sql, 67 tablas: el de la
// Entrega 2 más las decisiones del cliente; ver Entrega3_GrupoBebes/entrega2_updated).
// La base de datos guarda los enumerados en MAYÚSCULAS, como el script; la API los devuelve en minúsculas
// para la interfaz (ver el hook preSerialization) y los convierte a MAYÚSCULAS al recibirlos.
import Fastify from 'fastify';
import cors from '@fastify/cors';
import pg from 'pg';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';
import { ServicioAcceso, ControlAcceso, ProxyPermisos, hashCredencial, CLAVE_DEMO } from './seguridad.js';
import {
  AHORA, HOY, SALDO_SQL, ESTADOS_COBRO_ABIERTOS, CARTERA_SQL, ESTADO_CLIENTE_SQL, ETIQUETA_RANGO_SQL,
  enTransaccion, leerConfiguracion, guardarConfiguracion, registrarHistorial, crearBorrador, solicitarAprobacion,
  emitirFactura, pdfVerificado, registrarCobro, recalcularCobro, relacionVigente, importeRecurrente,
  generarRecurrentes, enviarFactura, cerrarAsignacion, asignarCliente, generarPaquete, sha256,
  SIN_APLICAR_SQL, devolverExcedente
  , PENDIENTES_USUARIO_SQL, comprobarCambioRol, cederSuperadministracion, clientesDe, solicitarReasignacion, resolverReasignacion
} from './dominio.js';
import { canalCorreo } from './correo.js';
import { cargarDatosBase } from './datos_base.js';
import { cargarDatosDemo, crearClienteDemo, crearFacturaDemo } from './seed.js';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const fastify = Fastify({ logger: true });
await fastify.register(cors, { origin: true });

// Seguridad (área 9 del diseño): todas las rutas /api pasan por el ProxyPermisos.
const servicioAcceso = new ServicioAcceso(pool, (...args) => audit(...args));
new ProxyPermisos(fastify, servicioAcceso, new ControlAcceso(), (...args) => audit(...args), canalCorreo).instalar();
const root = path.dirname(fileURLToPath(import.meta.url));

// ---------------------------------------------------------------- esquema
// Se crea con el script de la E2 tal cual. Si el volumen trae el esquema antiguo de la demo
// (sin las tablas de la E2), se descarta: solo contenía datos de demostración.
async function crearEsquema(db) {
  await db.query('DROP SCHEMA IF EXISTS public CASCADE');
  await db.query('CREATE SCHEMA public');
  await db.query(await fs.readFile(path.join(root, 'script.sql'), 'utf8'));
  await servicioAcceso.preparar(db);
  await cargarDatosBase(db);
}

async function initializeDatabase() {
  const estado = (await pool.query(`SELECT to_regclass('public.usuario') AS usuario, to_regclass('public.devolucion') AS e3`)).rows[0];
  if (estado.e3) return;
  // Un esquema anterior (sin la tabla devolucion) se sustituye por el script actualizado: los datos son de demostración.
  // Si ya había una demo, se vuelve a cargar con sus datos de demostración (no solo los datos base).
  if (estado.usuario) {
    fastify.log.warn('Esquema anterior de la demo detectado: se sustituye por el script actualizado (Entrega 3) con sus datos de demostración');
    await restablecerDemo(null);
    return;
  }
  await enTransaccion(pool, crearEsquema);
}

// ---------------------------------------------------------------- utilidades
async function audit(userId, action, entity, before = null, after = null, db = pool) {
  await db.query(`INSERT INTO registro_auditoria (fecha, usuario_id, accion, entidad_afectada, valor_anterior, valor_nuevo)
    VALUES (${AHORA},$1,$2,$3,$4,$5)`, [userId || null, action, entity, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null]);
}

// El rol y el usuario salen de la sesión validada por el ProxyPermisos (ContextoSeguridad).
const role = (request) => String(request.solicitante?.rol || '').toLowerCase();
const userId = (request) => Number(request.solicitante?.id || 0);
const mayus = (valor) => String(valor || '').trim().toUpperCase();
const esFecha = (valor) => /^\d{4}-\d{2}-\d{2}$/.test(String(valor || ''));

function requireRole(request, allowed) {
  if (!allowed.includes(role(request))) throw { statusCode: 403, message: 'Tu rol no permite realizar esta acción' };
}

async function requireAssignedClient(request, clientId) {
  if (role(request) !== 'operativo') return;
  const assigned = await pool.query(`SELECT 1 WHERE $2::bigint IN ${CARTERA_SQL('$1')}`, [userId(request), clientId]);
  if (!assigned.rows.length) throw { statusCode: 403, message: 'Este cliente no pertenece a tu cartera asignada' };
}

async function requireInvoiceAccess(request, invoiceId) {
  if (role(request) !== 'operativo') return;
  const result = await pool.query(`SELECT 1 FROM factura f WHERE f.id=$1 AND f.cliente_id IN ${CARTERA_SQL('$2')}`, [invoiceId, userId(request)]);
  if (!result.rows.length) throw { statusCode: 403, message: 'Esta factura no pertenece a tu cartera asignada' };
}

// Enumerados del script (MAYÚSCULAS) -> minúsculas para la interfaz. Solo se tocan estos campos
// y solo si el valor tiene forma de enumerado, para no alterar textos libres.
const CAMPOS_ENUM = new Set(['rol', 'estado_documental', 'estado_cobro', 'estado_envio', 'estado', 'tipo', 'canal_preferido', 'canal',
  'estado_entrega', 'tipo_periodo', 'origen', 'tipo_estado', 'estado_anterior', 'estado_nuevo', 'estado_cliente', 'prioridad', 'resultado', 'decision']);
function minusculas(valor) {
  if (Array.isArray(valor)) return valor.map(minusculas);
  if (valor && typeof valor === 'object' && !(valor instanceof Date) && !Buffer.isBuffer(valor)) {
    const copia = {};
    for (const [clave, dato] of Object.entries(valor)) {
      copia[clave] = CAMPOS_ENUM.has(clave) && typeof dato === 'string' && /^[A-Z][A-Z_]*$/.test(dato) ? dato.toLowerCase() : minusculas(dato);
    }
    return copia;
  }
  return valor;
}
fastify.addHook('preSerialization', async (_request, _reply, payload) => minusculas(payload));

fastify.setErrorHandler((error, request, reply) => {
  fastify.log.error({ err: error, url: request.url, method: request.method }, 'Turbine Billing request failed');
  // Las restricciones del script se traducen a un 409 con el mensaje de PostgreSQL (son reglas de negocio).
  if (error.code && /^(23|P0)/.test(error.code)) {
    return reply.status(409).send({ error: `La base de datos rechazó la operación: ${error.message}` });
  }
  // 22xxx: datos no válidos para la base de datos (texto demasiado largo, fecha imposible, número desbordado, carácter nulo…).
  if (error.code && /^22/.test(error.code)) {
    return reply.status(422).send({ error: `Dato no válido: ${error.message}` });
  }
  reply.status(error.statusCode || 500).send({ error: error.message || 'Error interno del sistema' });
});

fastify.get('/api/health', async () => ({
  ok: true, service: 'turbine-billing', esquema: 'E3',
  // La interfaz lo usa para mostrar el aviso de demostración pública.
  demo: { publica: process.env.DEMO_PUBLICA === '1', reinicioDiario: process.env.DEMO_REINICIO_DIARIO || null },
  correo: canalCorreo().real ? 'sendgrid' : 'simulado'
}));

// ---------------------------------------------------------------- incidencias y comentarios (área 7)
const INCIDENCIA_SQL = `SELECT i.*, i.fecha_apertura AS fecha, c.razon_social, f.numero_factura, u.nombre responsable_nombre
  FROM incidencia i JOIN cliente c ON c.id=i.cliente_id LEFT JOIN factura f ON f.id=i.factura_id LEFT JOIN usuario u ON u.id=i.responsable_id`;

fastify.get('/api/incidents', async (request) => {
  if (role(request) === 'operativo') {
    return (await pool.query(`${INCIDENCIA_SQL} WHERE i.responsable_id=$1 OR i.cliente_id IN ${CARTERA_SQL('$1')} ORDER BY i.fecha_apertura DESC`, [userId(request)])).rows;
  }
  return (await pool.query(`${INCIDENCIA_SQL} ORDER BY i.fecha_apertura DESC`)).rows;
});

fastify.post('/api/incidents', async (request) => {
  const type = mayus(request.body?.type || 'facturacion');
  if (!['FACTURACION', 'COBRO', 'ENVIO', 'REVISION'].includes(type)) throw { statusCode: 422, message: 'Tipo de incidencia no válido' };
  const priority = mayus(request.body?.priority || 'media');
  if (!['ALTA', 'MEDIA', 'BAJA'].includes(priority)) throw { statusCode: 422, message: 'Prioridad no válida' };
  const description = String(request.body?.description || '').trim();
  if (!description) throw { statusCode: 422, message: 'La descripción de la incidencia es obligatoria' };
  const invoiceId = request.body?.factura_id ? Number(request.body.factura_id) : null;
  let clientId = request.body?.cliente_id ? Number(request.body.cliente_id) : null;
  if (invoiceId) {
    await requireInvoiceAccess(request, invoiceId);
    const invoice = (await pool.query('SELECT cliente_id FROM factura WHERE id=$1', [invoiceId])).rows[0];
    if (!invoice) throw { statusCode: 404, message: 'Factura no encontrada' };
    if (clientId && clientId !== Number(invoice.cliente_id)) throw { statusCode: 422, message: 'La factura no pertenece a ese cliente' };
    clientId = Number(invoice.cliente_id);
  }
  if (!clientId) throw { statusCode: 422, message: 'Indique el cliente o la factura de la incidencia' };
  await requireAssignedClient(request, clientId);
  const result = await pool.query(`INSERT INTO incidencia(tipo,prioridad,descripcion,fecha_apertura,cliente_id,factura_id,responsable_id,creado_por)
    VALUES ($1,$2,$3,${AHORA},$4,$5,$6,$6) RETURNING *`, [type, priority, description, clientId, invoiceId, userId(request)]);
  await audit(userId(request), 'CREAR_INCIDENCIA', 'incidencia', null, result.rows[0]);
  return result.rows[0];
});

fastify.post('/api/incidents/:id/close', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const result = await pool.query(`UPDATE incidencia SET estado='RESUELTA', fecha_cierre=${AHORA}, modificado_por=$2, modificado_en=${AHORA}
    WHERE id=$1 AND estado IN ('ABIERTA','EN_PROCESO') RETURNING *`, [Number(request.params.id), userId(request)]);
  if (!result.rows.length) throw { statusCode: 404, message: 'Incidencia abierta no encontrada' };
  await audit(userId(request), 'CERRAR_INCIDENCIA', 'incidencia', null, result.rows[0]);
  return result.rows[0];
});

async function requireIncidentAccess(request, incidentId) {
  const incident = (await pool.query('SELECT cliente_id FROM incidencia WHERE id=$1', [incidentId])).rows[0];
  if (!incident) throw { statusCode: 404, message: 'Incidencia no encontrada' };
  await requireAssignedClient(request, incident.cliente_id);
}

fastify.get('/api/comments', async (request) => {
  const where = [], params = [];
  if (request.query?.cliente_id) { await requireAssignedClient(request, Number(request.query.cliente_id)); params.push(Number(request.query.cliente_id)); where.push(`co.cliente_id=$${params.length}`); }
  if (request.query?.factura_id) { await requireInvoiceAccess(request, Number(request.query.factura_id)); params.push(Number(request.query.factura_id)); where.push(`co.factura_id=$${params.length}`); }
  if (request.query?.incidencia_id) { await requireIncidentAccess(request, Number(request.query.incidencia_id)); params.push(Number(request.query.incidencia_id)); where.push(`co.incidencia_id=$${params.length}`); }
  if (role(request) === 'operativo') {
    where.push('co.restringido=false');
    if (!params.length) { params.push(userId(request)); where.push(`(co.autor_id=$1)`); }
  }
  return (await pool.query(`SELECT co.*, u.nombre autor_nombre FROM comentario co LEFT JOIN usuario u ON u.id=co.autor_id
    ${where.length ? `WHERE ${where.join(' AND ')}` : ''} ORDER BY co.fecha DESC`, params)).rows;
});

fastify.post('/api/comments', async (request) => {
  const text = String(request.body?.text || '').trim();
  if (!text) throw { statusCode: 422, message: 'El comentario no puede estar vacío' };
  // ck_comentario_destino: un comentario cuelga de un único elemento (incidencia, factura o cliente).
  const target = { cliente_id: null, factura_id: null, incidencia_id: null };
  if (request.body?.incidencia_id) { target.incidencia_id = Number(request.body.incidencia_id); await requireIncidentAccess(request, target.incidencia_id); }
  else if (request.body?.factura_id) { target.factura_id = Number(request.body.factura_id); await requireInvoiceAccess(request, target.factura_id); }
  else if (request.body?.cliente_id) { target.cliente_id = Number(request.body.cliente_id); await requireAssignedClient(request, target.cliente_id); }
  else throw { statusCode: 422, message: 'Indique a qué cliente, factura o incidencia pertenece el comentario' };
  const result = await pool.query(`INSERT INTO comentario(texto,restringido,fecha,autor_id,cliente_id,factura_id,incidencia_id,creado_por)
    VALUES ($1,$2,${AHORA},$3,$4,$5,$6,$3) RETURNING *`,
  [text, Boolean(request.body?.restricted) && role(request) !== 'operativo', userId(request), target.cliente_id, target.factura_id, target.incidencia_id]);
  await audit(userId(request), 'CREAR_COMENTARIO', 'comentario', null, result.rows[0]);
  return result.rows[0];
});

// ---------------------------------------------------------------- pausas y bajas (área 2)
async function relacionOError(clientId) {
  const relation = await relacionVigente(pool, clientId);
  if (!relation) throw { statusCode: 404, message: 'El cliente no tiene relación comercial vigente' };
  return relation;
}

fastify.get('/api/clients/:id/suspension', async (request) => {
  const id = Number(request.params.id);
  await requireAssignedClient(request, id);
  const relation = await relacionVigente(pool, id);
  if (!relation) return { estado: 'sin_relacion', pausa: null };
  const pause = (await pool.query('SELECT * FROM pausa WHERE relacion_comercial_id=$1 AND fecha_reactivacion IS NULL', [relation.id])).rows[0];
  return { estado: pause ? 'pausada' : 'activa', pausa: pause || null };
});

fastify.post('/api/clients/:id/pause', async (request) => {
  const id = Number(request.params.id);
  await requireAssignedClient(request, id);
  const reason = String(request.body?.reason || '').trim();
  if (!reason) throw { statusCode: 422, message: 'El motivo de la pausa es obligatorio' };
  const relation = await relacionOError(id);
  if ((await pool.query('SELECT 1 FROM pausa WHERE relacion_comercial_id=$1 AND fecha_reactivacion IS NULL', [relation.id])).rowCount) throw { statusCode: 409, message: 'La suscripción ya está pausada' };
  const start = esFecha(request.body?.start) ? request.body.start : null;
  const expected = esFecha(request.body?.expected) ? request.body.expected : null;
  await enTransaccion(pool, async (db) => {
    const pause = (await db.query(`INSERT INTO pausa(relacion_comercial_id,motivo,fecha_inicio,fecha_prevista_reactivacion,creado_por)
      VALUES ($1,$2,COALESCE($3::date,${HOY}),COALESCE($4::date,COALESCE($3::date,${HOY})+30),$5) RETURNING *`,
    [relation.id, reason, start, expected, userId(request)])).rows[0];
    const config = (await db.query('SELECT id FROM configuracion_recurrente WHERE relacion_comercial_id=$1', [relation.id])).rows[0];
    if (config) await db.query('INSERT INTO periodo_pausa(configuracion_recurrente_id,desde,creado_por) VALUES ($1,$2,$3)', [config.id, pause.fecha_inicio, userId(request)]);
    await audit(userId(request), 'PAUSAR_SUSCRIPCION', 'pausa', null, pause, db);
  });
  return { ok: true };
});

fastify.post('/api/clients/:id/reactivate', async (request) => {
  const id = Number(request.params.id);
  await requireAssignedClient(request, id);
  const relation = await relacionOError(id);
  await enTransaccion(pool, async (db) => {
    const pause = (await db.query(`SELECT *, fecha_inicio >= ${HOY} AS de_hoy FROM pausa WHERE relacion_comercial_id=$1 AND fecha_reactivacion IS NULL`, [relation.id])).rows[0];
    if (!pause) throw { statusCode: 409, message: 'La suscripción no está pausada' };
    const config = (await db.query('SELECT id FROM configuracion_recurrente WHERE relacion_comercial_id=$1', [relation.id])).rows[0];
    if (pause.de_hoy) {
      // Reactivar el mismo día en que empieza la pausa: la pausa no llega a tener efecto (el script exige fin > inicio).
      await db.query('DELETE FROM pausa WHERE id=$1', [pause.id]);
      if (config) await db.query('DELETE FROM periodo_pausa WHERE configuracion_recurrente_id=$1 AND hasta IS NULL AND desde=$2', [config.id, pause.fecha_inicio]);
    } else {
      await db.query(`UPDATE pausa SET fecha_reactivacion=${HOY}, modificado_por=$2, modificado_en=${AHORA} WHERE id=$1`, [pause.id, userId(request)]);
      if (config) await db.query(`UPDATE periodo_pausa SET hasta=${HOY}, modificado_por=$2, modificado_en=${AHORA} WHERE configuracion_recurrente_id=$1 AND hasta IS NULL`, [config.id, userId(request)]);
    }
    await audit(userId(request), 'REACTIVAR_SUSCRIPCION', 'pausa', pause, { cliente_id: id, anulada: pause.de_hoy }, db);
  });
  return { ok: true };
});

fastify.post('/api/clients/:id/cancel', async (request) => {
  const id = Number(request.params.id);
  await requireAssignedClient(request, id);
  const reason = String(request.body?.reason || '').trim();
  if (!reason) throw { statusCode: 422, message: 'El motivo de la baja es obligatorio' };
  // Fecha de la baja (CU-12): hoy o una fecha futura; nunca antes del inicio de la relación.
  const date = esFecha(request.body?.date) ? request.body.date : null;
  if (date && date < new Date().toISOString().slice(0, 10)) throw { statusCode: 422, message: 'La fecha de la baja no puede ser anterior a hoy' };
  const relation = await relacionOError(id);
  await enTransaccion(pool, async (db) => {
    const updated = (await db.query(`UPDATE relacion_comercial SET fecha_baja=GREATEST(COALESCE($4::date,${HOY}),${HOY},fecha_inicio), motivo_baja=$1, modificado_por=$2, modificado_en=${AHORA}
      WHERE id=$3 RETURNING *`, [reason, userId(request), relation.id, date])).rows[0];
    await db.query(`UPDATE configuracion_recurrente SET fecha_fin=GREATEST($1::date,fecha_activacion), modificado_por=$2, modificado_en=${AHORA}
      WHERE relacion_comercial_id=$3 AND fecha_fin IS NULL`, [updated.fecha_baja, userId(request), relation.id]);
    await db.query(`INSERT INTO tarea(tipo,prioridad,descripcion,origen,fecha_vencimiento,cliente_id,responsable_id,creado_por)
      VALUES ('REVISION_BAJA','MEDIA',$1,'Solicitud de baja',${HOY}+7,$2,2,$3)`, [`Revisar la baja solicitada: ${reason}`, id, userId(request)]);
    await audit(userId(request), 'SOLICITAR_BAJA_CLIENTE', 'relacion_comercial', relation, updated, db);
  });
  return { ok: true };
});

// ---------------------------------------------------------------- facturación recurrente (área 3)
fastify.get('/api/clients/:id/recurring', async (request) => {
  const id = Number(request.params.id);
  await requireAssignedClient(request, id);
  const relation = await relacionVigente(pool, id);
  if (!relation) return { activa: false, relacion: null, configuracion: null };
  const rango = (await pool.query('SELECT * FROM rango_tarifa WHERE id=$1', [relation.rango_tarifa_id])).rows[0];
  const config = (await pool.query(`SELECT cr.*, (cr.fecha_fin IS NULL OR cr.fecha_fin >= ${HOY})
      AND NOT EXISTS (SELECT 1 FROM periodo_pausa pp WHERE pp.configuracion_recurrente_id=cr.id AND pp.hasta IS NULL) AS activa
    FROM configuracion_recurrente cr WHERE cr.relacion_comercial_id=$1`, [relation.id])).rows[0];
  const hoy = new Date().toISOString().slice(0, 10);
  const monthly = (config && await importeRecurrente(pool, config.id, hoy)) ?? Number(rango.precio_mensual);
  const start = relation.fecha_inicio;
  const daysInMonth = new Date(Date.UTC(Number(start.slice(0, 4)), Number(start.slice(5, 7)), 0)).getUTCDate();
  const prorrateado = Number(start.slice(8, 10)) > 1 && !config?.excepcion_sin_prorrateo;
  const base = prorrateado ? Math.round(monthly * (daysInMonth - Number(start.slice(8, 10)) + 1) / daysInMonth * 100) / 100 : monthly;
  return {
    activa: Boolean(config?.activa), relacion: relation,
    configuracion: config ? { ...config, importe_mensual: monthly } : null,
    preview: { base, tax: Number((base * 0.21).toFixed(2)), total: Number((base * 1.21).toFixed(2)), prorrateado }
  };
});

fastify.put('/api/clients/:id/recurring', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const id = Number(request.params.id);
  const relation = await relacionVigente(pool, id);
  if (!relation) throw { statusCode: 409, message: 'El cliente no tiene relación comercial activa' };
  const b = request.body || {};
  const amount = Number(b.importe_mensual);
  if (!Number.isFinite(amount) || amount < 0) throw { statusCode: 422, message: 'Importe mensual no válido' };
  const saved = await enTransaccion(pool, async (db) => {
    let config = (await db.query('SELECT * FROM configuracion_recurrente WHERE relacion_comercial_id=$1', [relation.id])).rows[0];
    if (!config) {
      config = (await db.query(`INSERT INTO configuracion_recurrente(relacion_comercial_id,excepcion_sin_prorrateo,fecha_activacion,fecha_fin,creado_por)
        VALUES ($1,$2,GREATEST(${HOY},$3::date),CASE WHEN $4 THEN NULL ELSE GREATEST(${HOY},$3::date) END,$5) RETURNING *`,
      [relation.id, b.excepcion_sin_prorrateo === true, relation.fecha_inicio, b.activa === true, userId(request)])).rows[0];
    } else {
      config = (await db.query(`UPDATE configuracion_recurrente SET excepcion_sin_prorrateo=$1,
          fecha_fin=CASE WHEN $2 THEN NULL ELSE COALESCE(fecha_fin, GREATEST(${HOY},fecha_activacion)) END,
          modificado_por=$3, modificado_en=${AHORA} WHERE id=$4 RETURNING *`,
      [b.excepcion_sin_prorrateo === true, b.activa === true, userId(request), config.id])).rows[0];
    }
    // El importe se guarda como tramo con fecha de inicio (tramo_importe): no se pierde el historial.
    const current = await importeRecurrente(db, config.id, new Date().toISOString().slice(0, 10));
    if (current !== amount) {
      await db.query(`INSERT INTO tramo_importe(configuracion_recurrente_id,desde,importe,creado_por) VALUES ($1,GREATEST(${HOY},$2::date),$3,$4)
        ON CONFLICT (configuracion_recurrente_id,desde) DO UPDATE SET importe=EXCLUDED.importe`, [config.id, config.fecha_activacion, amount, userId(request)]);
    }
    await audit(userId(request), 'CONFIGURAR_FACTURACION_RECURRENTE', 'configuracion_recurrente', null, { ...config, importe_mensual: amount }, db);
    return { ...config, importe_mensual: amount, activa: config.fecha_fin === null };
  });
  return saved;
});

// ---------------------------------------------------------------- recordatorios (área 5)
fastify.get('/api/reminders', async (request) => {
  requireRole(request, ['superadministrador', 'administrador']);
  const rule = (await pool.query(`SELECT r.dias_tras_vencimiento, r.cadencia AS cadencia_dias, r.activa, p.asunto AS plantilla_asunto, p.cuerpo AS plantilla_cuerpo
    FROM regla_recordatorio r JOIN plantilla_comunicacion p ON p.id=r.plantilla_comunicacion_id ORDER BY r.id DESC LIMIT 1`)).rows[0];
  return rule || { dias_tras_vencimiento: 7, cadencia_dias: 7, activa: false, plantilla_asunto: '', plantilla_cuerpo: '' };
});

fastify.put('/api/reminders', async (request) => {
  requireRole(request, ['superadministrador']);
  const days = Number(request.body?.dias_tras_vencimiento ?? 7), cadence = Number(request.body?.cadencia_dias ?? 7);
  if (days < 0 || cadence < 1) throw { statusCode: 422, message: 'Valores de recordatorio no válidos' };
  return await enTransaccion(pool, async (db) => {
    const template = (await db.query(`SELECT id FROM plantilla_comunicacion WHERE tipo='RECORDATORIO' AND idioma='es' AND activa`)).rows[0];
    await db.query(`UPDATE plantilla_comunicacion SET asunto=COALESCE(NULLIF($1,''),asunto), cuerpo=COALESCE(NULLIF($2,''),cuerpo), modificado_por=$3, modificado_en=${AHORA} WHERE id=$4`,
      [String(request.body?.plantilla_asunto || ''), String(request.body?.plantilla_cuerpo || ''), userId(request), template.id]);
    const updated = await db.query(`UPDATE regla_recordatorio SET cadencia=$1, dias_tras_vencimiento=$2, activa=$3, modificado_por=$4, modificado_en=${AHORA}
      WHERE plantilla_comunicacion_id=$5 RETURNING *`, [cadence, days, request.body?.activa === true, userId(request), template.id]);
    if (!updated.rows.length) await db.query('INSERT INTO regla_recordatorio(plantilla_comunicacion_id,cadencia,dias_tras_vencimiento,activa,creado_por) VALUES ($1,$2,$3,$4,$5)',
      [template.id, cadence, days, request.body?.activa === true, userId(request)]);
    await audit(userId(request), 'ACTUALIZAR_RECORDATORIOS', 'regla_recordatorio', null, { days, cadence }, db);
    return { dias_tras_vencimiento: days, cadencia_dias: cadence, activa: request.body?.activa === true };
  });
});

// ---------------------------------------------------------------- Planificador (área 10)
const PROCESOS_SQL = `SELECT id, tipo, estado, fecha_inicio AS fecha, fecha_fin, procesados, fallos,
    COALESCE(causa, procesados || ' procesados · ' || fallos || ' con fallo') AS mensaje
  FROM ejecucion_proceso ORDER BY fecha_inicio DESC, id DESC LIMIT 20`;

// Cada tarea del demo se registra con su tipo de ejecucion_proceso del script.
const TAREAS = {
  generacion_recurrente: 'FACTURACION_RECURRENTE', recordatorios: 'RECORDATORIOS', backup: 'COPIA_SEGURIDAD',
  restaurar_backup: 'COPIA_SEGURIDAD', caducidad_delegaciones: 'CADUCIDAD_DELEGACIONES', campana_anual: 'CAMPANIA_ANUAL',
  revision_vencimientos: 'ACTUALIZACION_VENCIMIENTOS', emisiones_programadas: null, // el script no tiene un tipo de ejecución para esto: solo queda en auditoría
  acciones_masivas: null, anonimizacion_demo: null
};

async function marcarVencidas(db, usuario) {
  const due = (await db.query(`SELECT id FROM factura WHERE estado_documental IN ('EMITIDA','RECTIFICADA') AND estado_cobro='PENDIENTE' AND fecha_vencimiento < ${HOY}`)).rows;
  for (const invoice of due) await recalcularCobro(db, invoice.id, usuario, 'Revisión de vencimientos');
  return due.length;
}

fastify.post('/api/planner/:task/run', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const task = String(request.params.task);
  if (!(task in TAREAS)) throw { statusCode: 404, message: 'Tarea del Planificador no encontrada' };
  if (['backup', 'restaurar_backup'].includes(task)) requireRole(request, ['superadministrador']);
  const me = userId(request);

  const summary = await enTransaccion(pool, async (db) => {
    const execution = TAREAS[task] ? (await db.query(`INSERT INTO ejecucion_proceso(tipo,fecha_inicio,estado) VALUES ($1,${AHORA},'EN_CURSO') RETURNING id`, [TAREAS[task]])).rows[0] : null;
    let processed = 0, failures = 0, message = '', details = [];

    if (task === 'generacion_recurrente') {
      const r = await generarRecurrentes(db, new Date().toISOString().slice(0, 7), me);
      processed = r.creadas; failures = r.fallos; details = r.detalles;
      message = `Facturación recurrente ${r.periodo}: ${r.creadas} emitidas, ${r.omitidas} omitidas por excepción, ${r.fallos} con fallo`;
    }
    if (task === 'emisiones_programadas') {
      const scheduled = (await db.query(`SELECT id FROM factura WHERE estado_documental='BORRADOR' AND fecha_emision_programada <= ${HOY}`)).rows;
      for (const invoice of scheduled) {
        try { await db.query('SAVEPOINT programada'); await emitirFactura(db, invoice.id, me); await db.query('RELEASE SAVEPOINT programada'); processed++; }
        catch (error) { await db.query('ROLLBACK TO SAVEPOINT programada'); failures++; details.push({ entidad: `factura ${invoice.id}`, motivo: error.message }); }
      }
      message = `Emisiones programadas: ${processed} emitidas, ${failures} con fallo`;
    }
    if (task === 'revision_vencimientos' || task === 'recordatorios') {
      processed = await marcarVencidas(db, me);
      message = `${processed} facturas pasan a vencidas`;
    }
    if (task === 'recordatorios') {
      const rule = (await db.query('SELECT * FROM regla_recordatorio WHERE activa ORDER BY id DESC LIMIT 1')).rows[0];
      let sent = 0;
      if (rule) {
        // Vencidas hace al menos N días, sin disputa ni incidencia que pause recordatorios, y sin recordatorio en la cadencia.
        const due = (await db.query(`SELECT f.id FROM factura f WHERE f.estado_cobro IN ('VENCIDA','PARCIALMENTE_CONCILIADA') AND f.en_disputa=false
            AND f.fecha_vencimiento <= ${HOY} - $1::int
            AND NOT EXISTS (SELECT 1 FROM incidencia i WHERE i.factura_id=f.id AND i.pausa_recordatorios AND i.estado IN ('ABIERTA','EN_PROCESO'))
            AND NOT EXISTS (SELECT 1 FROM mensaje m JOIN plantilla_comunicacion p ON p.id=m.plantilla_comunicacion_id
              WHERE m.factura_id=f.id AND p.tipo='RECORDATORIO' AND m.fecha_envio > ${AHORA} - make_interval(days => $2))`, [rule.dias_tras_vencimiento, rule.cadencia])).rows;
        for (const invoice of due) {
          try { await db.query('SAVEPOINT recordatorio'); await enviarFactura(db, invoice.id, me, { tipo: 'RECORDATORIO' }); await db.query('RELEASE SAVEPOINT recordatorio'); sent++; }
          catch (error) { await db.query('ROLLBACK TO SAVEPOINT recordatorio'); failures++; details.push({ entidad: `factura ${invoice.id}`, motivo: error.message }); }
        }
      }
      processed += sent;
      message = rule ? `${message}; ${sent} recordatorios enviados` : `${message}; la regla de recordatorios está desactivada`;
    }
    if (task === 'caducidad_delegaciones') {
      // Las delegaciones caducadas se conservan como historial; solo dejan de aplicarse (caducidad < hoy).
      processed = Number((await db.query(`SELECT COUNT(*)::int n FROM delegacion WHERE caducidad < ${HOY}`)).rows[0].n);
      message = `${processed} delegaciones caducadas fuera de vigor`;
    }
    if (task === 'campana_anual') {
      const year = Number(new Date().toISOString().slice(0, 4));
      const created = await db.query(`INSERT INTO revision_anual_plan(relacion_comercial_id,anio,rango_anterior_id,creado_por)
        SELECT r.id,$1,r.rango_tarifa_id,$2 FROM relacion_comercial r WHERE r.fecha_baja IS NULL
        ON CONFLICT (relacion_comercial_id,anio) DO NOTHING RETURNING id`, [year, me]);
      processed = created.rowCount;
      message = `Campaña anual ${year}: ${processed} revisiones pendientes creadas`;
    }
    if (task === 'backup') {
      await db.query(`INSERT INTO copia_seguridad(fecha,estado,creado_por) VALUES (${AHORA},'CORRECTA',$1)`, [me]);
      const pdfCount = (await db.query('SELECT COUNT(*)::int n FROM factura WHERE ruta_pdf IS NOT NULL')).rows[0].n;
      processed = 1;
      message = `Copia de seguridad simulada: ${pdfCount} PDF incluidos`;
    }
    if (task === 'restaurar_backup') {
      const copy = (await db.query(`SELECT id FROM copia_seguridad WHERE estado='CORRECTA' ORDER BY fecha DESC LIMIT 1`)).rows[0];
      if (!copy) throw { statusCode: 409, message: 'No hay ninguna copia de seguridad correcta' };
      await db.query(`INSERT INTO restauracion_copia(copia_seguridad_id,usuario_id,fecha,resultado,creado_por) VALUES ($1,$2,${AHORA},'CORRECTA',$2)`, [copy.id, me]);
      processed = 1;
      message = 'Restauración simulada registrada; no se modificaron datos';
    }
    if (task === 'acciones_masivas') {
      const count = Math.max(0, Number(request.body?.count) || 0);
      const action = String(request.body?.action || 'revisar clientes').slice(0, 80);
      await db.query(`INSERT INTO tarea(tipo,prioridad,descripcion,origen,fecha_vencimiento,responsable_id,creado_por)
        VALUES ('ACCION_MASIVA','BAJA',$1,'Planificador',${HOY}+7,$2,$2)`, [`Simulación masiva: ${action} sobre ${count} registros`, me]);
      message = `Simulación masiva registrada como tarea: ${action} sobre ${count} registros; sin cambios aplicados`;
    }
    if (task === 'anonimizacion_demo') {
      const clientId = Number(request.body?.cliente_id) || 0;
      const client = (await db.query('SELECT razon_social FROM cliente WHERE id=$1', [clientId])).rows[0];
      if (!client) throw { statusCode: 404, message: 'Cliente no encontrado' };
      message = `Simulación de anonimización revisada para ${client.razon_social}; no se modificaron datos`;
      await audit(me, 'SIMULAR_ANONIMIZACION', 'cliente', null, { cliente_id: clientId, simulada: true }, db);
    }

    if (execution) {
      for (const detail of details) await db.query('INSERT INTO detalle_fallo(ejecucion_proceso_id,entidad_afectada,motivo) VALUES ($1,$2,$3)', [execution.id, detail.entidad, detail.motivo]);
      await db.query(`UPDATE ejecucion_proceso SET fecha_fin=${AHORA}, procesados=$1, fallos=$2, estado=$3 WHERE id=$4`,
        [processed, failures, failures ? 'COMPLETADA_CON_FALLOS' : 'COMPLETADA', execution.id]);
    }
    await audit(me, 'EJECUTAR_TAREA_PLANIFICADOR', 'ejecucion_proceso', null, { task, message }, db);
    return message;
  });
  const processes = (await pool.query(PROCESOS_SQL)).rows;
  return { ok: true, task, mensaje: summary, procesos: [{ tipo: task, estado: 'completada', mensaje: summary }, ...processes] };
});

fastify.get('/api/planner', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const processes = (await pool.query(PROCESOS_SQL)).rows;
  const pendingEmails = (await pool.query("SELECT COUNT(*)::int n FROM factura WHERE estado_documental='EMITIDA' AND estado_envio='SIN_ENVIAR'")).rows[0].n;
  const failedPdf = (await pool.query("SELECT COUNT(*)::int n FROM factura WHERE estado_documental='EMITIDA' AND (ruta_pdf IS NULL OR hash_pdf IS NULL)")).rows[0].n;
  return { procesos: processes, emails_pendientes: pendingEmails, pdfs_sin_generar: failedPdf };
});

// ---------------------------------------------------------------- panel e indicadores (área 8)
function alcance(request, campo, params) {
  if (role(request) !== 'operativo') return '';
  params.push(userId(request));
  return ` AND ${campo} IN ${CARTERA_SQL(`$${params.length}`)}`;
}

fastify.get('/api/dashboard', async (request) => {
  const params = [];
  const scope = alcance(request, 'f.cliente_id', params);
  const kpis = await pool.query(`SELECT
    COALESCE(SUM(f.total) FILTER (WHERE f.estado_documental IN ('EMITIDA','RECTIFICADA')),0)::numeric AS facturado,
    COALESCE(SUM((SELECT SUM(importe_aplicado) FROM conciliacion c WHERE c.factura_id=f.id AND c.fecha_deshecho IS NULL)),0)::numeric AS cobrado,
    COALESCE(SUM(${SALDO_SQL('f')}) FILTER (WHERE f.estado_cobro IN ${ESTADOS_COBRO_ABIERTOS}),0)::numeric AS pendiente,
    COALESCE(SUM(${SALDO_SQL('f')}) FILTER (WHERE f.estado_cobro='VENCIDA'),0)::numeric AS vencido
    FROM factura f WHERE true${scope}`, params);
  const threshold = await leerConfiguracion(pool, 'umbral_aprobacion', '5000');
  return { kpis: kpis.rows[0], umbral: threshold, procesos: (await pool.query(PROCESOS_SQL)).rows };
});

fastify.get('/api/efficiency', async (request) => {
  requireRole(request, ['superadministrador']);
  const [processes, invoices, incidents] = await Promise.all([
    pool.query(`SELECT COUNT(*)::int total, COUNT(*) FILTER (WHERE estado='FALLIDA')::int fallidas,
      COUNT(*) FILTER (WHERE estado IN ('COMPLETADA','COMPLETADA_CON_FALLOS'))::int completadas FROM ejecucion_proceso`),
    pool.query(`SELECT COUNT(*)::int emitidas, COUNT(*) FILTER (WHERE estado_envio='FALLO_ENVIO')::int envios_fallidos,
      COALESCE(SUM(${SALDO_SQL('f')}) FILTER (WHERE estado_cobro='VENCIDA'),0)::numeric deuda_vencida
      FROM factura f WHERE estado_documental IN ('EMITIDA','RECTIFICADA')`),
    pool.query("SELECT COUNT(*)::int abiertas FROM incidencia WHERE estado IN ('ABIERTA','EN_PROCESO')")
  ]);
  return { processes: processes.rows[0], invoices: invoices.rows[0], incidents: incidents.rows[0] };
});

// ---------------------------------------------------------------- clientes y contactos (área 1)
const CLIENTE_SQL = `SELECT c.*, ${ESTADO_CLIENTE_SQL('c')} AS estado_cliente, co.nombre contacto_nombre, co.email contacto_email,
    COALESCE((SELECT SUM(${SALDO_SQL('f')}) FROM factura f WHERE f.cliente_id=c.id AND f.estado_cobro IN ${ESTADOS_COBRO_ABIERTOS}),0)::numeric saldo_pendiente
  FROM cliente c LEFT JOIN contacto co ON co.cliente_id=c.id AND co.es_contacto_facturacion`;

fastify.get('/api/clients', async (request) => {
  const params = [];
  const scope = alcance(request, 'c.id', params);
  return (await pool.query(`${CLIENTE_SQL} WHERE true${scope} ORDER BY c.razon_social`, params)).rows;
});

fastify.post('/api/clients', async (request) => {
  const b = request.body || {};
  if (!b.razon_social || !b.identificador_fiscal) throw { statusCode: 422, message: 'Razón social e identificación fiscal son obligatorios' };
  const duplicate = await pool.query('SELECT id FROM cliente WHERE identificador_fiscal=$1 OR razon_social ILIKE $2', [b.identificador_fiscal, b.razon_social]);
  if (duplicate.rows.length) throw { statusCode: 409, message: 'Posible duplicado: ya existe un cliente con ese nombre o esa identificación fiscal' };
  const pais = mayus(b.pais || 'ES').slice(0, 2), moneda = mayus(b.moneda || 'EUR').slice(0, 3);
  return await enTransaccion(pool, async (db) => {
    const client = (await db.query(`INSERT INTO cliente(razon_social,identificador_fiscal,pais,moneda,direccion,datos_pendientes,creado_por)
      VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
    [b.razon_social, b.identificador_fiscal, pais, moneda, b.direccion || '', !b.direccion || Boolean(b.datos_pendientes), userId(request)])).rows[0];
    if (role(request) === 'operativo') await asignarCliente(db, client.id, userId(request), userId(request));
    if (b.contacto_email) {
      await db.query(`INSERT INTO contacto(cliente_id,nombre,email,telefono,idioma,canal_preferido,es_contacto_facturacion,creado_por)
        VALUES ($1,$2,$3,$4,$5,'EMAIL',true,$6)`, [client.id, b.contacto_nombre || b.razon_social, b.contacto_email, b.telefono || '', pais === 'ES' ? 'es' : 'en', userId(request)]);
    }
    await audit(userId(request), 'CREAR_CLIENTE', 'cliente', null, client, db);
    return client;
  });
});

const CONTACTO_SQL = `SELECT co.id, co.cliente_id, co.nombre, NULLIF(co.email,'') email, NULLIF(co.telefono,'') telefono, co.idioma, co.canal_preferido,
    co.es_contacto_facturacion AS es_facturacion,
    EXISTS (SELECT 1 FROM consentimiento_canal cc WHERE cc.contacto_id=co.id AND cc.canal='WHATSAPP' AND cc.otorgado) AS consentimiento_whatsapp
  FROM contacto co`;

fastify.get('/api/clients/:id/contacts', async (request) => {
  const id = Number(request.params.id);
  await requireAssignedClient(request, id);
  return (await pool.query(`${CONTACTO_SQL} WHERE co.cliente_id=$1 ORDER BY co.es_contacto_facturacion DESC, co.nombre`, [id])).rows;
});

async function guardarConsentimiento(db, contactId, channel, granted, by) {
  await db.query(`INSERT INTO consentimiento_canal(contacto_id,canal,otorgado,fecha,creado_por) VALUES ($1,$2,$3,${AHORA},$4)
    ON CONFLICT (contacto_id,canal) DO UPDATE SET otorgado=EXCLUDED.otorgado, fecha=EXCLUDED.fecha, modificado_por=$4, modificado_en=${AHORA}`,
  [contactId, channel, granted, by]);
}

function datosContacto(b, existing = {}) {
  const name = String(b.name || b.nombre || existing.nombre || '').trim();
  const email = String(b.email ?? existing.email ?? '').trim();
  const phone = String(b.phone || b.telefono || existing.telefono || '').trim();
  const channel = mayus(b.channel || b.canal_preferido || existing.canal_preferido || 'email');
  if (!name) throw { statusCode: 422, message: 'El nombre del contacto es obligatorio' };
  if (!email && !phone) throw { statusCode: 422, message: 'Añada al menos email o teléfono' };
  if (!['EMAIL', 'WHATSAPP'].includes(channel)) throw { statusCode: 422, message: 'Canal no válido' };
  if (channel === 'WHATSAPP' && (!phone || b.consentimiento_whatsapp !== true)) throw { statusCode: 422, message: 'WhatsApp requiere teléfono y consentimiento' };
  return { name, email, phone, channel, language: String(b.language || b.idioma || existing.idioma || 'es') };
}

fastify.post('/api/clients/:id/contacts', async (request) => {
  const id = Number(request.params.id);
  await requireAssignedClient(request, id);
  const b = request.body || {};
  const c = datosContacto(b);
  return await enTransaccion(pool, async (db) => {
    if (b.es_facturacion === true) await db.query('UPDATE contacto SET es_contacto_facturacion=false WHERE cliente_id=$1', [id]);
    const contact = (await db.query(`INSERT INTO contacto(cliente_id,nombre,email,telefono,idioma,canal_preferido,es_contacto_facturacion,creado_por)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING id`, [id, c.name, c.email, c.phone, c.language, c.channel, b.es_facturacion === true, userId(request)])).rows[0];
    if (c.email) await guardarConsentimiento(db, contact.id, 'EMAIL', true, userId(request));
    await guardarConsentimiento(db, contact.id, 'WHATSAPP', b.consentimiento_whatsapp === true && Boolean(c.phone), userId(request));
    const saved = (await db.query(`${CONTACTO_SQL} WHERE co.id=$1`, [contact.id])).rows[0];
    await audit(userId(request), 'CREAR_CONTACTO', 'contacto', null, saved, db);
    return saved;
  });
});

fastify.put('/api/contacts/:id', async (request) => {
  const id = Number(request.params.id);
  const existing = (await pool.query(`${CONTACTO_SQL} WHERE co.id=$1`, [id])).rows[0];
  if (!existing) throw { statusCode: 404, message: 'Contacto no encontrado' };
  await requireAssignedClient(request, existing.cliente_id);
  const b = request.body || {};
  const c = datosContacto(b, existing);
  return await enTransaccion(pool, async (db) => {
    const billing = b.es_facturacion === true || existing.es_facturacion;
    if (b.es_facturacion === true) await db.query('UPDATE contacto SET es_contacto_facturacion=false WHERE cliente_id=$1 AND id<>$2', [existing.cliente_id, id]);
    await db.query(`UPDATE contacto SET nombre=$1,email=$2,telefono=$3,idioma=$4,canal_preferido=$5,es_contacto_facturacion=$6,modificado_por=$7,modificado_en=${AHORA} WHERE id=$8`,
      [c.name, c.email, c.phone, c.language, c.channel, billing, userId(request), id]);
    await guardarConsentimiento(db, id, 'WHATSAPP', b.consentimiento_whatsapp === true && Boolean(c.phone), userId(request));
    const saved = (await db.query(`${CONTACTO_SQL} WHERE co.id=$1`, [id])).rows[0];
    await audit(userId(request), 'ACTUALIZAR_CONTACTO', 'contacto', existing, saved, db);
    return saved;
  });
});

// CU-03: eliminar un contacto. No se elimina el contacto de facturación (FE-1, RB-27): antes hay que marcar otro.
// Tampoco uno al que ya se le han enviado facturas o recordatorios: el mensaje lo referencia y se conserva
// para el historial (se puede editar o, si lo pide el cliente, anonimizar).
fastify.delete('/api/contacts/:id', async (request) => {
  const id = Number(request.params.id);
  const existing = (await pool.query(`${CONTACTO_SQL} WHERE co.id=$1`, [id])).rows[0];
  if (!existing) throw { statusCode: 404, message: 'Contacto no encontrado' };
  await requireAssignedClient(request, existing.cliente_id);
  if (existing.es_facturacion) throw { statusCode: 409, message: 'Es el contacto de facturación: marca antes otro contacto como de facturación (RB-27)' };
  return await enTransaccion(pool, async (db) => {
    await db.query('SELECT id FROM contacto WHERE id=$1 FOR UPDATE', [id]);
    const mensajes = (await db.query('SELECT count(*)::int n FROM mensaje WHERE contacto_id=$1', [id])).rows[0].n;
    if (mensajes > 0) throw { statusCode: 409, message: `No se puede eliminar: tiene ${mensajes} ${mensajes === 1 ? 'comunicación enviada' : 'comunicaciones enviadas'} y se conserva para el historial. Puedes editarlo.` };
    await db.query('DELETE FROM contacto WHERE id=$1', [id]);
    await audit(userId(request), 'ELIMINAR_CONTACTO', 'contacto', existing, { cliente_id: existing.cliente_id, nombre: existing.nombre, eliminado: true }, db);
    return { ok: true };
  });
});

// ---------------------------------------------------------------- relación comercial y rangos (área 2)
fastify.get('/api/tariff-ranges', async () => (await pool.query(`SELECT rt.id, rt.facturacion_desde, rt.facturacion_hasta, rt.precio_mensual,
    ${ETIQUETA_RANGO_SQL('rt')} AS nombre FROM rango_tarifa rt ORDER BY rt.facturacion_desde`)).rows);

// Historial del cliente (CU-02 FA-1, FR-57): cambios, facturas, cobros y comunicaciones en orden cronológico.
// Solo Administrador y Superadministrador (UR-59). Se construye con los datos que ya guarda cada área.
fastify.get('/api/clients/:id/history', async (request) => {
  const id = Number(request.params.id);
  await requireAssignedClient(request, id);
  if (!(await pool.query('SELECT 1 FROM cliente WHERE id=$1', [id])).rowCount) throw { statusCode: 404, message: 'Cliente no encontrado' };
  const audJson = `(CASE WHEN COALESCE(a.valor_nuevo, a.valor_anterior) LIKE '{%' THEN COALESCE(a.valor_nuevo, a.valor_anterior)::jsonb END)`;
  const rows = (await pool.query(`SELECT * FROM (
      SELECT c.creado_en AS fecha, false AS solo_fecha, 'cambio' AS tipo, 'Alta del cliente' AS texto, u.nombre AS usuario
        FROM cliente c LEFT JOIN usuario u ON u.id=c.creado_por WHERE c.id=$1
      UNION ALL SELECT r.fecha_inicio::timestamp, true, 'cambio', 'Inicio de la relación comercial', u.nombre
        FROM relacion_comercial r LEFT JOIN usuario u ON u.id=r.creado_por WHERE r.cliente_id=$1
      UNION ALL SELECT r.fecha_baja::timestamp, true, 'cambio', 'Baja de la relación comercial' || COALESCE(': ' || r.motivo_baja, ''), u.nombre
        FROM relacion_comercial r LEFT JOIN usuario u ON u.id=r.modificado_por WHERE r.cliente_id=$1 AND r.fecha_baja IS NOT NULL
      UNION ALL SELECT p.fecha_inicio::timestamp, true, 'cambio', 'Suscripción pausada: ' || p.motivo, u.nombre
        FROM pausa p JOIN relacion_comercial r ON r.id=p.relacion_comercial_id LEFT JOIN usuario u ON u.id=p.creado_por WHERE r.cliente_id=$1
      UNION ALL SELECT p.fecha_reactivacion::timestamp, true, 'cambio', 'Suscripción reactivada', u.nombre
        FROM pausa p JOIN relacion_comercial r ON r.id=p.relacion_comercial_id LEFT JOIN usuario u ON u.id=p.modificado_por
        WHERE r.cliente_id=$1 AND p.fecha_reactivacion IS NOT NULL
      UNION ALL SELECT ac.desde::timestamp, true, 'cambio', 'Asignado a ' || ua.nombre, u.nombre
        FROM asignacion_cliente ac JOIN usuario ua ON ua.id=ac.usuario_id LEFT JOIN usuario u ON u.id=ac.creado_por WHERE ac.cliente_id=$1
      UNION ALL SELECT ac.hasta::timestamp, true, 'cambio', 'Deja de estar asignado a ' || ua.nombre, u.nombre
        FROM asignacion_cliente ac JOIN usuario ua ON ua.id=ac.usuario_id LEFT JOIN usuario u ON u.id=ac.modificado_por
        WHERE ac.cliente_id=$1 AND ac.hasta IS NOT NULL
      UNION ALL SELECT a.fecha, false, 'cambio',
          CASE a.accion WHEN 'CREAR_CONTACTO' THEN 'Contacto añadido: ' WHEN 'ACTUALIZAR_CONTACTO' THEN 'Contacto modificado: ' WHEN 'ELIMINAR_CONTACTO' THEN 'Contacto eliminado: '
            WHEN 'ACTUALIZAR_RELACION_COMERCIAL' THEN 'Relación comercial modificada' WHEN 'ACTUALIZAR_ETIQUETAS_CLIENTE' THEN 'Etiquetas actualizadas'
            ELSE 'Anonimización simulada' END || COALESCE(${audJson}->>'nombre', ''), u.nombre
        FROM registro_auditoria a LEFT JOIN usuario u ON u.id=a.usuario_id
        WHERE a.accion IN ('CREAR_CONTACTO','ACTUALIZAR_CONTACTO','ELIMINAR_CONTACTO','ACTUALIZAR_RELACION_COMERCIAL','ACTUALIZAR_ETIQUETAS_CLIENTE','SIMULAR_ANONIMIZACION')
          AND ${audJson}->>'cliente_id' = $1::text
      UNION ALL SELECT f.creado_en, false, 'factura', 'Borrador de factura creado · ' || translate(to_char(f.total, 'FM999G999G990D00'), ',.', '.,') || ' ' || f.moneda, u.nombre
        FROM factura f LEFT JOIN usuario u ON u.id=f.creado_por WHERE f.cliente_id=$1
      UNION ALL SELECT f.fecha_emision::timestamp, true, 'factura', 'Factura ' || f.numero_factura || ' emitida · ' || translate(to_char(f.total, 'FM999G999G990D00'), ',.', '.,') || ' ' || f.moneda, NULL
        FROM factura f WHERE f.cliente_id=$1 AND f.fecha_emision IS NOT NULL
      UNION ALL SELECT co.fecha, false, 'cobro', 'Cobro de ' || translate(to_char(co.importe_aplicado, 'FM999G999G990D00'), ',.', '.,') || ' ' || f.moneda || ' aplicado a ' || COALESCE(f.numero_factura, 'un borrador'), u.nombre
        FROM conciliacion co JOIN factura f ON f.id=co.factura_id LEFT JOIN usuario u ON u.id=co.realizado_por_id WHERE f.cliente_id=$1
      UNION ALL SELECT co.fecha_deshecho, false, 'cobro', 'Conciliación deshecha en ' || COALESCE(f.numero_factura, 'un borrador'), u.nombre
        FROM conciliacion co JOIN factura f ON f.id=co.factura_id LEFT JOIN usuario u ON u.id=co.deshecho_por_id
        WHERE f.cliente_id=$1 AND co.fecha_deshecho IS NOT NULL
      UNION ALL SELECT d.fecha_solicitud, false, 'cobro', 'Devolución de ' || translate(to_char(d.importe, 'FM999G999G990D00'), ',.', '.,') || ' ' || d.moneda || ' · ' || lower(d.estado), u.nombre
        FROM devolucion d LEFT JOIN usuario u ON u.id=d.creado_por
        WHERE d.movimiento_cobro_id IN (SELECT co.movimiento_cobro_id FROM conciliacion co JOIN factura f ON f.id=co.factura_id WHERE f.cliente_id=$1)
      UNION ALL SELECT COALESCE(m.fecha_envio, m.creado_en), false, 'comunicacion',
          'Envío de ' || COALESCE(f.numero_factura, 'factura') || ' por ' || lower(m.canal) || ' · ' || lower(m.estado_entrega) || COALESCE(' (' || m.motivo_fallo || ')', ''), u.nombre
        FROM mensaje m JOIN factura f ON f.id=m.factura_id LEFT JOIN usuario u ON u.id=m.creado_por WHERE f.cliente_id=$1
      UNION ALL SELECT i.fecha_apertura, false, 'incidencia', 'Incidencia abierta (' || lower(i.tipo) || '): ' || left(i.descripcion, 120), u.nombre
        FROM incidencia i LEFT JOIN usuario u ON u.id=i.creado_por
        WHERE i.cliente_id=$1 OR i.factura_id IN (SELECT id FROM factura WHERE cliente_id=$1)
      UNION ALL SELECT i.fecha_cierre, false, 'incidencia', 'Incidencia cerrada (' || lower(i.tipo) || ')', u.nombre
        FROM incidencia i LEFT JOIN usuario u ON u.id=i.modificado_por
        WHERE i.fecha_cierre IS NOT NULL AND (i.cliente_id=$1 OR i.factura_id IN (SELECT id FROM factura WHERE cliente_id=$1))
    ) h WHERE h.fecha IS NOT NULL ORDER BY h.fecha DESC, h.solo_fecha LIMIT 300`, [id])).rows;
  return rows;
});

fastify.get('/api/clients/:id/commercial', async (request) => {
  const id = Number(request.params.id);
  await requireAssignedClient(request, id);
  return (await pool.query(`SELECT r.*, ${ETIQUETA_RANGO_SQL('rt')} AS plan, rt.precio_mensual AS tarifa_mensual,
      CASE WHEN r.fecha_baja IS NULL THEN 'ACTIVO' ELSE 'HISTORICA' END AS estado, r.motivo_baja AS motivo,
      ac.usuario_id AS responsable_id, u.nombre AS responsable_nombre
    FROM relacion_comercial r JOIN rango_tarifa rt ON rt.id=r.rango_tarifa_id
    LEFT JOIN asignacion_cliente ac ON ac.cliente_id=r.cliente_id AND ac.desde <= ${HOY} AND (ac.hasta IS NULL OR ac.hasta > ${HOY})
    LEFT JOIN usuario u ON u.id=ac.usuario_id
    WHERE r.cliente_id=$1 ORDER BY (r.fecha_baja IS NULL) DESC, r.fecha_inicio DESC`, [id])).rows;
});

fastify.post('/api/clients/:id/commercial', async (request) => {
  const id = Number(request.params.id);
  await requireAssignedClient(request, id);
  const b = request.body || {};
  const start = String(b.fecha_inicio || '').trim();
  if (!esFecha(start)) throw { statusCode: 422, message: 'Indique una fecha de inicio válida' };
  const range = (await pool.query('SELECT * FROM rango_tarifa WHERE id=$1', [Number(b.rango_tarifa_id)])).rows[0];
  if (!range) throw { statusCode: 422, message: 'Seleccione un plan (rango de tarifa) válido' };
  const terms = String(b.condiciones_pago || 'Transferencia a 30 días').trim().slice(0, 500);
  const saved = await enTransaccion(pool, async (db) => {
    const current = await relacionVigente(db, id);
    let relation;
    if (current && current.fecha_inicio === start) {
      // Misma fecha de inicio: se corrige la relación vigente.
      relation = (await db.query(`UPDATE relacion_comercial SET rango_tarifa_id=$1, condiciones_pago=$2, modificado_por=$3, modificado_en=${AHORA}
        WHERE id=$4 RETURNING *`, [range.id, terms, userId(request), current.id])).rows[0];
    } else {
      if (current) {
        if (start < current.fecha_inicio) throw { statusCode: 422, message: 'La nueva relación no puede empezar antes que la vigente' };
        // La relación anterior termina cuando empieza la nueva (sin solapes, ex_relacion_solape).
        await db.query(`UPDATE relacion_comercial SET fecha_baja=$1, motivo_baja='Sustituida por una nueva relación comercial', modificado_por=$2, modificado_en=${AHORA} WHERE id=$3`,
          [start, userId(request), current.id]);
        await db.query(`UPDATE configuracion_recurrente SET fecha_fin=GREATEST($1::date,fecha_activacion), modificado_por=$2, modificado_en=${AHORA}
          WHERE relacion_comercial_id=$3 AND fecha_fin IS NULL`, [start, userId(request), current.id]);
      }
      relation = (await db.query(`INSERT INTO relacion_comercial(cliente_id,rango_tarifa_id,fecha_inicio,condiciones_pago,creado_por)
        VALUES ($1,$2,$3,$4,$5) RETURNING *`, [id, range.id, start, terms, userId(request)])).rows[0];
    }
    await audit(userId(request), 'ACTUALIZAR_RELACION_COMERCIAL', 'relacion_comercial', current, relation, db);
    return relation;
  });
  return { ...saved, tarifa_mensual: range.precio_mensual, prorrateo_recomendado: start.slice(8, 10) !== '01' };
});

// ---------------------------------------------------------------- usuarios, asignaciones y delegaciones (área 9)
fastify.get('/api/users', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  return (await pool.query(`SELECT u.id,u.nombre,u.email,u.rol,u.activo,${PENDIENTES_USUARIO_SQL('u')} FROM usuario u ORDER BY u.nombre`)).rows;
});

fastify.post('/api/users', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const name = String(request.body?.name || request.body?.nombre || '').trim();
  const email = String(request.body?.email || '').trim().toLowerCase();
  const newRole = mayus(request.body?.role || request.body?.rol || 'operativo');
  if (!name || !email) throw { statusCode: 422, message: 'Nombre y correo son obligatorios' };
  if (!['OPERATIVO', 'ADMINISTRADOR', 'SUPERADMINISTRADOR'].includes(newRole)) throw { statusCode: 422, message: 'Rol no válido' };
  if (newRole === 'SUPERADMINISTRADOR') throw { statusCode: 403, message: 'Solo hay un Superadministrador: el rol se obtiene cuando él lo cede (RB-39, RB-42)' };
  if ((await pool.query('SELECT id FROM usuario WHERE lower(email)=$1', [email])).rows.length) throw { statusCode: 409, message: 'Ya existe un usuario con ese correo' };
  const created = (await pool.query(`INSERT INTO usuario(nombre,email,rol,activo,credencial_hash,creado_por)
    VALUES ($1,$2,$3,true,$4,$5) RETURNING id,nombre,email,rol,activo`, [name, email, newRole, await hashCredencial(CLAVE_DEMO), userId(request)])).rows[0];
  await audit(userId(request), 'CREAR_USUARIO', 'usuario', null, created);
  return created;
});

fastify.put('/api/users/:id/role', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const id = Number(request.params.id);
  const newRole = mayus(request.body?.role || request.body?.rol);
  if (!['OPERATIVO', 'ADMINISTRADOR', 'SUPERADMINISTRADOR'].includes(newRole)) throw { statusCode: 422, message: 'Rol no válido' };
  if (newRole === 'SUPERADMINISTRADOR') throw { statusCode: 403, message: 'Solo hay un Superadministrador: el rol se obtiene cuando él lo cede (RB-39, RB-42)' };
  if (id === userId(request)) throw { statusCode: 403, message: 'No puedes cambiar tu propio rol' };
  const target = (await pool.query('SELECT id,nombre,email,rol,activo FROM usuario WHERE id=$1', [id])).rows[0];
  if (!target) throw { statusCode: 404, message: 'Usuario no encontrado' };
  if (!target.activo) throw { statusCode: 409, message: 'No se puede cambiar el rol de un usuario desactivado' };
  if (target.rol === 'SUPERADMINISTRADOR') throw { statusCode: 403, message: 'El Superadministrador solo deja de serlo cediendo su rol (RB-39)' };
  if (target.rol === newRole) return target;
  await enTransaccion(pool, async (db) => {
    await comprobarCambioRol(db, target, newRole);  // RB-42
    await db.query(`UPDATE usuario SET rol=$1, modificado_por=$2, modificado_en=${AHORA} WHERE id=$3`, [newRole, userId(request), id]);
    await audit(userId(request), 'CAMBIAR_ROL_USUARIO', 'usuario', { rol: target.rol }, { rol: newRole, usuario_id: id }, db);
  });
  return { ...target, rol: newRole };
});

fastify.post('/api/users/:id/deactivate', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const id = Number(request.params.id);
  if (id === userId(request)) throw { statusCode: 403, message: 'No puedes desactivar tu propia cuenta' };
  const target = (await pool.query('SELECT id,nombre,email,rol,activo FROM usuario WHERE id=$1', [id])).rows[0];
  if (!target) throw { statusCode: 404, message: 'Usuario no encontrado' };
  if (target.rol === 'SUPERADMINISTRADOR') throw { statusCode: 403, message: 'El Superadministrador no se desactiva: puede ceder su rol y dejar la aplicación (RB-39, RB-42)' };
  await enTransaccion(pool, async (db) => {
    await db.query(`UPDATE usuario SET activo=false, modificado_por=$2, modificado_en=${AHORA} WHERE id=$1`, [id, userId(request)]);
    const open = (await db.query(`SELECT id FROM asignacion_cliente WHERE usuario_id=$1 AND (hasta IS NULL OR hasta > ${HOY})`, [id])).rows;
    for (const assignment of open) await cerrarAsignacion(db, assignment.id);
    await db.query(`UPDATE sesion SET cerrada_en=${AHORA} WHERE usuario_id=$1 AND cerrada_en IS NULL`, [id]);
    await audit(userId(request), 'DESACTIVAR_USUARIO', 'usuario', { activo: true }, { activo: false, usuario_id: id }, db);
  });
  return { ...target, activo: false };
});

// CU-49 FA-2: el Superadministrador cede su rol a un Administrador y elige su destino (Q-13, RB-42).
fastify.post('/api/users/cede-superadmin', async (request) => {
  requireRole(request, ['superadministrador']);
  const nuevoId = Number(request.body?.nuevo_superadministrador_id);
  const destino = mayus(request.body?.destino);
  if (!nuevoId) throw { statusCode: 422, message: 'Elige al Administrador que te sustituye' };
  return await enTransaccion(pool, async (db) => {
    const resultado = await cederSuperadministracion(db, userId(request), nuevoId, destino);
    await audit(userId(request), 'CEDER_SUPERADMINISTRACION', 'usuario', { superadministrador_id: userId(request) }, { superadministrador_id: nuevoId, destino }, db);
    return { ok: true, ...resultado, destino: destino.toLowerCase() };
  });
});

fastify.get('/api/assignments', async () => (await pool.query(`SELECT ac.id, ac.usuario_id, ac.cliente_id, ac.desde, u.nombre usuario_nombre, c.razon_social
    FROM asignacion_cliente ac JOIN usuario u ON u.id=ac.usuario_id JOIN cliente c ON c.id=ac.cliente_id
    WHERE ac.desde <= ${HOY} AND (ac.hasta IS NULL OR ac.hasta > ${HOY}) ORDER BY c.razon_social, u.nombre`)).rows);

fastify.put('/api/clients/:id/assignment', async (request) => {
  const clientId = Number(request.params.id);
  const operative = Number(request.body?.usuario_id);
  if (!operative) throw { statusCode: 422, message: 'Seleccione un usuario operativo' };
  if (!(await pool.query("SELECT id FROM usuario WHERE id=$1 AND rol='OPERATIVO' AND activo", [operative])).rows.length) throw { statusCode: 422, message: 'El usuario seleccionado no es operativo' };
  if (!(await pool.query('SELECT id FROM cliente WHERE id=$1', [clientId])).rows.length) throw { statusCode: 404, message: 'Cliente no encontrado' };
  // Un cliente tiene un único responsable (ex_asignacion_solape). Si ya lo tiene, pasarlo a otro es una
  // reasignación: la aprueba otro Administrador o el Superadministrador (CU-50 FA-1, Q-10, RB-41).
  return await enTransaccion(pool, async (db) => {
    const actual = (await db.query(`SELECT usuario_id FROM asignacion_cliente WHERE cliente_id=$1 AND (hasta IS NULL OR hasta > ${HOY})`, [clientId])).rows[0];
    if (actual && Number(actual.usuario_id) !== operative) {
      const resultado = await solicitarReasignacion(db, { solicitanteId: userId(request), clientes: [clientId], nuevoResponsableId: operative, motivo: request.body?.motivo });
      await audit(userId(request), resultado.estado === 'APLICADA' ? 'REASIGNAR_CLIENTES' : 'SOLICITAR_REASIGNACION', 'peticion_reasignacion', { usuario_id: Number(actual.usuario_id) }, { cliente_id: clientId, usuario_id: operative, ...resultado }, db);
      return { ok: true, pendiente: resultado.estado === 'PENDIENTE', ...resultado, estado: resultado.estado.toLowerCase() };
    }
    await asignarCliente(db, clientId, operative, userId(request));
    await audit(userId(request), 'ASIGNAR_CLIENTE', 'asignacion_cliente', null, { cliente_id: clientId, usuario_id: operative }, db);
    return { ok: true, pendiente: false };
  });
});

fastify.delete('/api/clients/:id/assignment/:usuarioId', async (request) => {
  const clientId = Number(request.params.id), operative = Number(request.params.usuarioId);
  await enTransaccion(pool, async (db) => {
    const open = (await db.query(`SELECT id FROM asignacion_cliente WHERE usuario_id=$1 AND cliente_id=$2 AND (hasta IS NULL OR hasta > ${HOY})`, [operative, clientId])).rows;
    for (const assignment of open) await cerrarAsignacion(db, assignment.id);
    await audit(userId(request), 'DESASIGNAR_CLIENTE', 'asignacion_cliente', { usuario_id: operative, cliente_id: clientId }, null, db);
  });
  return { ok: true };
});

// Peticiones de reasignación (CU-50 FA-1, Q-10, RB-41): las pendientes y las 20 últimas resueltas.
const PETICION_SQL = `SELECT p.id, p.estado, p.motivo, p.comentario_aprobador, p.fecha, p.fecha_resolucion,
    p.solicitante_id, us.nombre AS solicitante, p.nuevo_responsable_id, un.nombre AS nuevo_responsable, ua.nombre AS aprobador,
    (SELECT json_agg(json_build_object('id', c.id, 'razon_social', c.razon_social,
       'responsable', (SELECT u.nombre FROM asignacion_cliente ac JOIN usuario u ON u.id=ac.usuario_id
                        WHERE ac.cliente_id=c.id AND (ac.hasta IS NULL OR ac.hasta > ${HOY}) LIMIT 1)) ORDER BY c.razon_social)
       FROM peticion_reasignacion_cliente pc JOIN cliente c ON c.id=pc.cliente_id WHERE pc.peticion_reasignacion_id=p.id) AS clientes
  FROM peticion_reasignacion p JOIN usuario us ON us.id=p.solicitante_id JOIN usuario un ON un.id=p.nuevo_responsable_id
  LEFT JOIN usuario ua ON ua.id=p.aprobador_id`;
fastify.get('/api/reassignments', async () => (await pool.query(`SELECT * FROM ((${PETICION_SQL} WHERE p.estado='PENDIENTE')
  UNION ALL (${PETICION_SQL} WHERE p.estado<>'PENDIENTE' ORDER BY p.fecha_resolucion DESC LIMIT 20)) x ORDER BY (estado='PENDIENTE') DESC, fecha DESC`)).rows);

// Pasar a otro operativo varios clientes o toda la cartera de un usuario (por ejemplo, antes de que suba de rol, RB-42).
fastify.post('/api/reassignments', async (request) => {
  const desde = Number(request.body?.desde_usuario_id || 0);
  return await enTransaccion(pool, async (db) => {
    const clientes = desde ? await clientesDe(db, desde) : (Array.isArray(request.body?.clientes) ? request.body.clientes : []);
    if (desde && Number(request.body?.nuevo_responsable_id) === desde) throw { statusCode: 422, message: 'Elige a otro usuario' };
    const resultado = await solicitarReasignacion(db, { solicitanteId: userId(request), clientes, nuevoResponsableId: Number(request.body?.nuevo_responsable_id), motivo: request.body?.motivo });
    await audit(userId(request), resultado.estado === 'APLICADA' ? 'REASIGNAR_CLIENTES' : 'SOLICITAR_REASIGNACION', 'peticion_reasignacion', desde ? { usuario_id: desde } : null, { clientes, usuario_id: Number(request.body?.nuevo_responsable_id), ...resultado }, db);
    return { ok: true, pendiente: resultado.estado === 'PENDIENTE', ...resultado, estado: resultado.estado.toLowerCase() };
  });
});

fastify.post('/api/reassignments/:id/:decision', async (request) => {
  const decision = String(request.params.decision);
  if (!['aprobar', 'rechazar'].includes(decision)) throw { statusCode: 422, message: 'Decisión no válida' };
  return await enTransaccion(pool, async (db) => {
    const resultado = await resolverReasignacion(db, Number(request.params.id), { aprobadorId: userId(request), aprobar: decision === 'aprobar', comentario: request.body?.comment ?? request.body?.comentario });
    await audit(userId(request), decision === 'aprobar' ? 'APROBAR_REASIGNACION' : 'RECHAZAR_REASIGNACION', 'peticion_reasignacion', { estado: 'PENDIENTE' }, { peticion_id: Number(request.params.id), ...resultado }, db);
    return { ok: true, ...resultado, estado: resultado.estado.toLowerCase() };
  });
});

fastify.get('/api/delegations', async () => (await pool.query(`SELECT d.*, d.origen_id AS usuario_origen_id, d.suplente_id AS usuario_suplente_id,
    d.caducidad AS hasta, uo.nombre usuario_origen, us.nombre usuario_suplente
  FROM delegacion d JOIN usuario uo ON uo.id=d.origen_id JOIN usuario us ON us.id=d.suplente_id
  WHERE d.caducidad >= ${HOY} ORDER BY d.caducidad DESC`)).rows);

fastify.post('/api/delegations', async (request) => {
  const origin = Number(request.body?.usuario_origen_id), substitute = Number(request.body?.usuario_suplente_id);
  const until = String(request.body?.hasta || '').slice(0, 10);
  const from = esFecha(request.body?.desde) ? request.body.desde : null;
  if (!origin || !substitute) throw { statusCode: 422, message: 'Seleccione origen y suplente' };
  if (origin === substitute) throw { statusCode: 422, message: 'El suplente debe ser diferente del usuario origen' };
  if (!esFecha(until) || until < new Date().toISOString().slice(0, 10)) throw { statusCode: 422, message: 'La caducidad debe ser hoy o una fecha futura' };
  const created = (await pool.query(`INSERT INTO delegacion(origen_id,suplente_id,desde,caducidad,creado_por)
    VALUES ($1,$2,COALESCE($3::date,${HOY}),$4,$5) RETURNING *`, [origin, substitute, from, until, userId(request)])).rows[0];
  await audit(userId(request), 'CREAR_DELEGACION', 'delegacion', null, { ...created, motivo: String(request.body?.motivo || '') });
  return { ok: true };
});

// ---------------------------------------------------------------- facturas (área 3)
const FACTURA_SQL = `SELECT f.*, c.razon_social, c.identificador_fiscal, cf.nombre AS categoria, cf.nombre AS linea_negocio,
    ${SALDO_SQL('f')} AS saldo_pendiente, r.numero_factura AS rectifica_numero,
    COALESCE((SELECT json_agg(json_build_object('id',l.id,'concepto',l.concepto,'cantidad',l.cantidad,'precio_unitario',l.precio_unitario,
      'descuento',l.descuento,'porcentaje_impuesto',l.porcentaje_impuesto,
      'importe',round(l.cantidad*l.precio_unitario*(1-l.descuento/100),2)) ORDER BY l.id) FROM linea_factura l WHERE l.factura_id=f.id),'[]') lineas
  FROM factura f JOIN cliente c ON c.id=f.cliente_id
  LEFT JOIN factura_categoria fca ON fca.factura_id=f.id LEFT JOIN categoria_factura cf ON cf.id=fca.categoria_factura_id
  LEFT JOIN factura r ON r.id=f.factura_rectificada_id`;

fastify.get('/api/invoices', async (request) => {
  const params = [];
  const scope = alcance(request, 'f.cliente_id', params);
  return (await pool.query(`${FACTURA_SQL} WHERE true${scope} ORDER BY f.id DESC`, params)).rows;
});

fastify.get('/api/invoice-categories', async () => (await pool.query('SELECT id,nombre FROM categoria_factura ORDER BY nombre')).rows);

fastify.put('/api/invoices/:id/category', async (request) => {
  const id = Number(request.params.id);
  await requireInvoiceAccess(request, id);
  const name = String(request.body?.category || request.body?.businessLine || request.body?.project || '').trim().slice(0, 100);
  return await enTransaccion(pool, async (db) => {
    if (!name) {
      await db.query('DELETE FROM factura_categoria WHERE factura_id=$1', [id]);
      await audit(userId(request), 'CLASIFICAR_FACTURA', 'factura_categoria', null, { factura_id: id, categoria: null }, db);
      return { factura_id: id, categoria: null };
    }
    const category = (await db.query(`INSERT INTO categoria_factura(nombre,creado_por) VALUES ($1,$2)
      ON CONFLICT (nombre) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING id,nombre`, [name, userId(request)])).rows[0];
    await db.query(`INSERT INTO factura_categoria(factura_id,categoria_factura_id,creado_por) VALUES ($1,$2,$3)
      ON CONFLICT (factura_id) DO UPDATE SET categoria_factura_id=EXCLUDED.categoria_factura_id, modificado_por=$3, modificado_en=${AHORA}`, [id, category.id, userId(request)]);
    await audit(userId(request), 'CLASIFICAR_FACTURA', 'factura_categoria', null, { factura_id: id, categoria: category.nombre }, db);
    return { factura_id: id, categoria: category.nombre };
  });
});

fastify.post('/api/invoices', async (request) => {
  const b = request.body || {};
  const lines = Array.isArray(b.lines) ? b.lines : [];
  if (!b.cliente_id || !lines.length) throw { statusCode: 422, message: 'Seleccione cliente y añada al menos una línea' };
  await requireAssignedClient(request, Number(b.cliente_id));
  const relation = await relacionVigente(pool, Number(b.cliente_id));
  if (relation && relation.fecha_inicio > new Date().toISOString().slice(0, 10)) throw { statusCode: 409, message: 'No se pueden crear facturas antes de la fecha de inicio de la relación' };
  const discount = Math.min(Math.max(Number(b.discount || 0), 0), 100);
  const threshold = Number(await leerConfiguracion(pool, 'umbral_aprobacion', '5000'));
  const reason = String(b.reason || '').trim() || null;
  return await enTransaccion(pool, async (db) => {
    const invoice = await crearBorrador(db, {
      clienteId: Number(b.cliente_id), usuarioId: userId(request), descuento: discount, motivo: reason, modificacionManual: Boolean(b.modify_manually),
      lineas: lines.map((l) => ({ concepto: l.description, cantidad: Number(l.quantity || 1), precio: Number(l.unit_price || 0), porcentaje: Number(l.tax_rate ?? 21) }))
    });
    // Reglas de aprobación (área 4): importe sobre el umbral, modificación manual o descuento.
    const overThreshold = Number(invoice.total) > threshold;
    let request_ = null;
    if (overThreshold) request_ = await solicitarAprobacion(db, invoice, 'FACTURA_SOBRE_UMBRAL', reason, userId(request));
    else if (b.modify_manually) request_ = await solicitarAprobacion(db, invoice, 'CAMBIO_IMPORTE', reason || 'Modificación manual del importe', userId(request));
    else if (discount > 0) request_ = await solicitarAprobacion(db, invoice, 'DESCUENTO', reason || `Descuento del ${discount} %`, userId(request));
    const saved = (await db.query('SELECT * FROM factura WHERE id=$1', [invoice.id])).rows[0];
    await audit(userId(request), 'CREAR_FACTURA', 'factura', null, { ...saved, solicitud: request_?.tipo || null }, db);
    // Importe atípico (manual 4.6): con al menos 2 facturas emitidas del cliente, se avisa si el total es más del doble o menos de la mitad
    // de su media. Es solo un aviso: no impide emitir.
    const habitual = (await db.query(`SELECT AVG(total)::numeric media, COUNT(*)::int n FROM (SELECT total FROM factura
      WHERE cliente_id=$1 AND tipo<>'RECTIFICATIVA' AND estado_documental='EMITIDA' AND id<>$2 ORDER BY fecha_emision DESC LIMIT 12) x`, [saved.cliente_id, saved.id])).rows[0];
    const media = Number(habitual.media || 0);
    const atipico = habitual.n >= 2 && media > 0 && (Number(saved.total) > media * 2 || Number(saved.total) < media / 2);
    return { ...saved, aviso_atipico: atipico ? { media: media.toFixed(2), facturas: habitual.n } : null };
  });
});

fastify.put('/api/invoices/:id/schedule', async (request) => {
  const id = Number(request.params.id);
  await requireInvoiceAccess(request, id);
  const date = String(request.body?.fecha || '').trim();
  if (!esFecha(date) || date <= new Date().toISOString().slice(0, 10)) throw { statusCode: 422, message: 'Indique una fecha futura válida' };
  const invoice = (await pool.query('SELECT * FROM factura WHERE id=$1', [id])).rows[0];
  if (!invoice) throw { statusCode: 404, message: 'Factura no encontrada' };
  if (invoice.estado_documental !== 'BORRADOR') throw { statusCode: 409, message: 'Solo se puede programar la emisión de un borrador' };
  await pool.query(`UPDATE factura SET fecha_emision_programada=$1, modificado_por=$2, modificado_en=${AHORA} WHERE id=$3`, [date, userId(request), id]);
  await audit(userId(request), 'PROGRAMAR_EMISION_FACTURA', 'factura', { fecha_emision_programada: invoice.fecha_emision_programada }, { fecha_emision_programada: date });
  return { ok: true, fecha_emision_programada: date };
});

fastify.delete('/api/invoices/:id/schedule', async (request) => {
  const id = Number(request.params.id);
  await requireInvoiceAccess(request, id);
  const result = await pool.query(`UPDATE factura SET fecha_emision_programada=NULL, modificado_por=$2, modificado_en=${AHORA}
    WHERE id=$1 AND estado_documental='BORRADOR' RETURNING id`, [id, userId(request)]);
  if (!result.rows.length) throw { statusCode: 409, message: 'Solo se puede desprogramar un borrador' };
  await audit(userId(request), 'CANCELAR_PROGRAMACION_FACTURA', 'factura', null, { factura_id: id });
  return { ok: true };
});

fastify.post('/api/invoices/:id/emit', async (request) => {
  const id = Number(request.params.id);
  await requireInvoiceAccess(request, id);
  const before = (await pool.query('SELECT * FROM factura WHERE id=$1', [id])).rows[0];
  if (!before) throw { statusCode: 404, message: 'Factura no encontrada' };
  if (before.estado_documental === 'PENDIENTE_APROBACION') throw { statusCode: 409, message: 'La factura está pendiente de aprobación' };
  if (['EMITIDA', 'RECTIFICADA'].includes(before.estado_documental)) return before; // idempotente
  const relation = await relacionVigente(pool, before.cliente_id);
  if (relation && relation.fecha_inicio > new Date().toISOString().slice(0, 10)) throw { statusCode: 409, message: 'No se puede emitir antes de la fecha de inicio de la relación' };
  return await enTransaccion(pool, async (db) => {
    const issued = await emitirFactura(db, id, userId(request));
    await audit(userId(request), 'EMITIR_FACTURA', 'factura', { estado_documental: before.estado_documental }, issued, db);
    return issued;
  });
});

fastify.delete('/api/invoices/:id', async (request) => {
  const id = Number(request.params.id);
  await requireInvoiceAccess(request, id);
  const invoice = (await pool.query('SELECT * FROM factura WHERE id=$1', [id])).rows[0];
  if (!invoice) throw { statusCode: 404, message: 'Factura no encontrada' };
  // RB-11: solo se borran borradores (también lo impide el trigger tg_factura_solo_borra_borradores).
  if (invoice.estado_documental !== 'BORRADOR') throw { statusCode: 409, message: 'Solo se pueden borrar borradores; una factura pendiente de aprobación se resuelve en Aprobaciones' };
  await enTransaccion(pool, async (db) => {
    await db.query('DELETE FROM historial_estado_factura WHERE factura_id=$1', [id]);
    await db.query('DELETE FROM factura WHERE id=$1', [id]); // líneas, solicitudes y categoría caen en cascada
    await audit(userId(request), 'BORRAR_BORRADOR', 'factura', invoice, null, db);
  });
  return { ok: true };
});

fastify.get('/api/invoices/:id/pdf', async (request, reply) => {
  const id = Number(request.params.id);
  await requireInvoiceAccess(request, id);
  const invoice = (await pool.query('SELECT * FROM factura WHERE id=$1', [id])).rows[0];
  if (!invoice) throw { statusCode: 404, message: 'Factura no encontrada' };
  if (!['EMITIDA', 'RECTIFICADA'].includes(invoice.estado_documental)) throw { statusCode: 409, message: 'Solo se puede descargar una factura emitida' };
  const { buffer, hashCalculado } = await pdfVerificado(pool, invoice);
  if (hashCalculado !== invoice.hash_pdf) {
    await audit(userId(request), 'RECHAZAR_PDF_MODIFICADO', 'factura', null, { factura_id: id, hash_esperado: invoice.hash_pdf, hash_recibido: hashCalculado });
    throw { statusCode: 409, message: 'El archivo almacenado difiere de la versión emitida y no puede descargarse' };
  }
  reply.header('Content-Type', 'application/pdf');
  reply.header('Content-Disposition', `attachment; filename="${invoice.numero_factura}.pdf"`);
  reply.header('X-Invoice-SHA256', invoice.hash_pdf);
  await pool.query(`INSERT INTO documento(factura_id,nombre,formato,tamano,ruta,creado_por) SELECT $1,$2::varchar,'PDF',$3,$4::varchar,$5
    WHERE NOT EXISTS (SELECT 1 FROM documento WHERE factura_id=$1 AND ruta=$4::varchar)`, [id, `${invoice.numero_factura}.pdf`, buffer.length, invoice.ruta_pdf, userId(request)]);
  await pool.query(`INSERT INTO descarga_fichero(usuario_id,fecha,documento_id) SELECT $1,${AHORA},id FROM documento WHERE factura_id=$2 AND ruta=$3 LIMIT 1`,
    [userId(request), id, invoice.ruta_pdf]);
  await audit(userId(request), 'DESCARGAR_PDF', 'factura', null, { factura_id: id, hash_pdf: invoice.hash_pdf });
  return reply.send(buffer);
});

fastify.post('/api/invoices/:id/send', async (request) => {
  const id = Number(request.params.id);
  await requireInvoiceAccess(request, id);
  return await enTransaccion(pool, async (db) => {
    const message = await enviarFactura(db, id, userId(request));
    const enviado = message.estado_entrega === 'ENVIADO';
    await audit(userId(request), message.real ? (enviado ? 'ENVIAR_FACTURA' : 'ENVIO_FALLIDO') : 'SIMULAR_ENVIO', 'factura', null,
      { factura_id: id, mensaje_id: message.id, canal: message.canal, real: message.real, id_externo: message.id_externo, motivo: message.motivo, destino: message.destino }, db);
    return { ok: enviado, estado: enviado ? 'enviada' : 'fallo_envio', canal: message.canal, real: message.real, nota: message.nota, motivo: message.motivo, destino: message.destino };
  });
});

// Recordatorio manual de una factura (CU-29, manual 4.8): misma plantilla y canal que los automáticos.
fastify.post('/api/invoices/:id/remind', async (request) => {
  const id = Number(request.params.id);
  await requireInvoiceAccess(request, id);
  const f = (await pool.query(`SELECT f.*, EXISTS (SELECT 1 FROM incidencia i WHERE i.factura_id=f.id AND i.pausa_recordatorios AND i.estado IN ('ABIERTA','EN_PROCESO')) AS pausada
    FROM factura f WHERE f.id=$1`, [id])).rows[0];
  if (!f) throw { statusCode: 404, message: 'Factura no encontrada' };
  if (f.estado_documental !== 'EMITIDA' || !['PENDIENTE', 'PARCIALMENTE_CONCILIADA', 'VENCIDA'].includes(f.estado_cobro)) throw { statusCode: 409, message: 'Solo se recuerda una factura emitida con importe pendiente' };
  if (f.en_disputa || f.pausada) throw { statusCode: 409, message: 'La factura está en disputa o con los recordatorios pausados' };
  return await enTransaccion(pool, async (db) => {
    const message = await enviarFactura(db, id, userId(request), { tipo: 'RECORDATORIO' });
    const enviado = message.estado_entrega === 'ENVIADO';
    await audit(userId(request), 'ENVIAR_RECORDATORIO', 'factura', null, { factura_id: id, mensaje_id: message.id, canal: message.canal, real: message.real, destino: message.destino }, db);
    return { ok: enviado, real: message.real, motivo: message.motivo, destino: message.destino };
  });
});

fastify.post('/api/invoices/:id/pay', async (request) => {
  const id = Number(request.params.id);
  await requireInvoiceAccess(request, id);
  const key = String(request.headers['idempotency-key'] || request.body?.idempotency_key || `pay-${id}-${Date.now()}`).slice(0, 100);
  const cobrar = () => enTransaccion(pool, async (db) => {
    const payment = await registrarCobro(db, id, { importe: Number(request.body?.amount), idExterno: key, usuarioId: userId(request) });
    if (!payment.duplicado) {
      await audit(userId(request), payment.exceso > 0 ? 'REGISTRAR_COBRO_EXCESIVO' : 'REGISTRAR_COBRO', 'factura', null,
        { factura_id: id, aplicado: payment.aplicado, exceso: payment.exceso, idempotencyKey: key }, db);
    }
    return payment;
  });
  let result;
  try { result = await cobrar(); }
  catch (error) {
    // Dos peticiones con la misma clave a la vez: la segunda choca con uq_movimiento_externo -> es un duplicado.
    if (error.code === '23505' && /uq_movimiento_externo/.test(error.constraint || error.message)) result = { duplicado: true };
    else throw error;
  }
  if (result.duplicado) return { ok: true, duplicate: true };
  return { ok: true, duplicate: false, estado: result.exceso > 0 ? 'cobro_excesivo' : result.estado, estado_cobro: result.estado, amount: result.aplicado + result.exceso, aplicado: result.aplicado, exceso: result.exceso };
});

fastify.post('/api/invoices/:id/dispute', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const id = Number(request.params.id);
  const invoice = (await pool.query("SELECT * FROM factura WHERE id=$1 AND estado_documental IN ('EMITIDA','RECTIFICADA')", [id])).rows[0];
  if (!invoice) throw { statusCode: 404, message: 'Factura emitida no encontrada' };
  const reason = String(request.body?.reason || '').trim();
  if (!reason) throw { statusCode: 422, message: 'El motivo de la disputa es obligatorio' };
  const reviewDate = esFecha(request.body?.review_date) ? request.body.review_date : null;
  // ck_factura_disputa: una disputa necesita motivo y fecha de revisión (por defecto, en 15 días).
  const updated = (await pool.query(`UPDATE factura SET en_disputa=true, motivo_disputa=$1, fecha_revision_disputa=COALESCE($2::date,${HOY}+15),
    modificado_por=$3, modificado_en=${AHORA} WHERE id=$4 RETURNING fecha_revision_disputa`, [reason, reviewDate, userId(request), id])).rows[0];
  await audit(userId(request), 'MARCAR_FACTURA_EN_DISPUTA', 'factura', { en_disputa: invoice.en_disputa }, { en_disputa: true, motivo: reason, fecha_revision: updated.fecha_revision_disputa });
  return { ok: true, en_disputa: true };
});

fastify.post('/api/invoices/:id/resolve-dispute', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const id = Number(request.params.id);
  const invoice = (await pool.query('SELECT * FROM factura WHERE id=$1', [id])).rows[0];
  if (!invoice) throw { statusCode: 404, message: 'Factura no encontrada' };
  await pool.query(`UPDATE factura SET en_disputa=false, motivo_disputa=NULL, fecha_revision_disputa=NULL, modificado_por=$2, modificado_en=${AHORA} WHERE id=$1`, [id, userId(request)]);
  await audit(userId(request), 'RESOLVER_DISPUTA_FACTURA', 'factura', { en_disputa: invoice.en_disputa, motivo: invoice.motivo_disputa }, { en_disputa: false });
  return { ok: true, en_disputa: false };
});

fastify.post('/api/invoices/:id/write-off', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const id = Number(request.params.id);
  const invoice = (await pool.query(`SELECT f.*, ${SALDO_SQL('f')} AS saldo FROM factura f WHERE f.id=$1 AND f.estado_documental IN ('EMITIDA','RECTIFICADA')`, [id])).rows[0];
  if (!invoice) throw { statusCode: 404, message: 'Factura emitida no encontrada' };
  if (!(Number(invoice.saldo) > 0) || !['PENDIENTE', 'VENCIDA', 'PARCIALMENTE_CONCILIADA'].includes(invoice.estado_cobro)) throw { statusCode: 409, message: 'La factura no tiene saldo pendiente que dar de baja' };
  const type = mayus(request.body?.type);
  const reason = String(request.body?.reason || '').trim();
  if (!['ANULADA', 'INCOBRABLE'].includes(type)) throw { statusCode: 422, message: 'Tipo de baja no válido' };
  if (!reason) throw { statusCode: 422, message: 'El motivo de la baja contable es obligatorio' };
  if ((await pool.query("SELECT 1 FROM solicitud_excepcion WHERE factura_id=$1 AND tipo='BAJA_CONTABLE' AND estado='PENDIENTE'", [id])).rows.length) throw { statusCode: 409, message: 'Ya hay una baja contable pendiente para esta factura' };
  await pool.query(`INSERT INTO solicitud_excepcion(tipo,importe,motivo,estado,fecha,factura_id,solicitante_id)
    VALUES ('BAJA_CONTABLE',$1,$2,'PENDIENTE',${AHORA},$3,$4)`, [invoice.saldo, `${type}: ${reason}`, id, userId(request)]);
  await audit(userId(request), 'SOLICITAR_BAJA_CONTABLE', 'factura', null, { factura_id: id, type, reason });
  return { ok: true, pending: true };
});

fastify.post('/api/invoices/:id/rectify', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const id = Number(request.params.id);
  const original = (await pool.query('SELECT * FROM factura WHERE id=$1', [id])).rows[0];
  if (!original) throw { statusCode: 404, message: 'Factura no encontrada' };
  if (original.estado_documental !== 'EMITIDA' || original.tipo === 'RECTIFICATIVA') throw { statusCode: 409, message: 'Solo se puede rectificar una factura emitida' };
  const amount = Number(request.body?.amount);
  const reason = String(request.body?.reason || '').trim();
  if (!(amount < 0)) throw { statusCode: 422, message: 'La rectificativa debe tener un importe negativo' };
  if (Math.abs(amount) > Number(original.total)) throw { statusCode: 422, message: 'La rectificativa no puede superar el total de la factura original' };
  if (!reason) throw { statusCode: 422, message: 'El motivo de rectificación es obligatorio' };
  const threshold = Number(await leerConfiguracion(pool, 'umbral_aprobacion', '5000'));
  return await enTransaccion(pool, async (db) => {
    const draft = await crearBorrador(db, {
      clienteId: original.cliente_id, usuarioId: userId(request), tipo: 'RECTIFICATIVA', motivo: reason, facturaRectificadaId: id,
      lineas: [{ concepto: `Rectificación de ${original.numero_factura}`, cantidad: 1, precio: amount, porcentaje: 0 }]
    });
    if (Math.abs(amount) > threshold) await solicitarAprobacion(db, draft, 'CAMBIO_IMPORTE', reason, userId(request));
    const saved = (await db.query('SELECT * FROM factura WHERE id=$1', [draft.id])).rows[0];
    await audit(userId(request), 'CREAR_RECTIFICATIVA', 'factura', { id, numero_factura: original.numero_factura }, saved, db);
    return saved;
  });
});

// ---------------------------------------------------------------- cobros y conciliación (área 6)
fastify.get('/api/balance/:invoiceId', async (request) => {
  const id = Number(request.params.invoiceId);
  await requireInvoiceAccess(request, id);
  const invoice = (await pool.query(`SELECT f.*, ${SALDO_SQL('f')} AS saldo FROM factura f WHERE f.id=$1`, [id])).rows[0];
  if (!invoice) throw { statusCode: 404, message: 'Factura no encontrada' };
  const applied = Number((await pool.query('SELECT COALESCE(SUM(importe_aplicado),0) AS aplicado FROM conciliacion WHERE factura_id=$1 AND fecha_deshecho IS NULL', [id])).rows[0].aplicado);
  const movements = (await pool.query(`SELECT mc.*, mc.fecha_movimiento AS fecha, c.importe_aplicado, (c.fecha_deshecho IS NOT NULL) AS deshecha, c.fecha AS conciliado_en
    FROM conciliacion c JOIN movimiento_cobro mc ON mc.id=c.movimiento_cobro_id WHERE c.factura_id=$1 ORDER BY mc.fecha_movimiento DESC`, [id])).rows;
  return { factura: invoice, total: Number(invoice.total), cobrado: applied, pendiente: Math.max(Number(invoice.saldo), 0), movimientos: movements };
});

fastify.get('/api/reconciliation', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  return (await pool.query(`SELECT mc.*, mc.fecha_movimiento AS fecha, CASE WHEN mc.en_revision THEN 'REVISION' ELSE 'APLICADO' END AS estado,
      c.id conciliacion_id, c.factura_id, c.importe_aplicado, (c.fecha_deshecho IS NOT NULL) AS deshecha,
      ${SIN_APLICAR_SQL('mc')} AS sin_aplicar,
      COALESCE((SELECT json_agg(json_build_object('id', d.id, 'importe', d.importe, 'estado', d.estado, 'id_externo', d.id_externo,
        'motivo', d.motivo, 'motivo_fallo', d.motivo_fallo, 'fecha', COALESCE(d.fecha_ejecucion, d.fecha_solicitud)) ORDER BY d.id)
        FROM devolucion d WHERE d.movimiento_cobro_id=mc.id), '[]') AS devoluciones,
      f.numero_factura, cl.razon_social
    FROM movimiento_cobro mc
    LEFT JOIN conciliacion c ON c.movimiento_cobro_id=mc.id AND c.fecha_deshecho IS NULL
    LEFT JOIN factura f ON f.id=c.factura_id LEFT JOIN cliente cl ON cl.id=f.cliente_id
    ORDER BY mc.fecha_movimiento DESC, mc.id DESC`)).rows;
});

fastify.post('/api/reconciliation/:movementId/apply', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const movementId = Number(request.params.movementId), invoiceId = Number(request.body?.factura_id), amount = Number(request.body?.importe);
  if (!invoiceId || !(amount > 0)) throw { statusCode: 422, message: 'Factura e importe son obligatorios' };
  return await enTransaccion(pool, async (db) => {
    if ((await db.query('SELECT id FROM conciliacion WHERE movimiento_cobro_id=$1 AND factura_id=$2 AND fecha_deshecho IS NULL', [movementId, invoiceId])).rows.length) return { ok: true, duplicate: true };
    await db.query('SELECT id FROM movimiento_cobro WHERE id=$1 FOR UPDATE', [movementId]);
    await db.query('SELECT id FROM factura WHERE id=$1 FOR UPDATE', [invoiceId]);
    const movement = (await db.query(`SELECT mc.*, ${SIN_APLICAR_SQL('mc')} AS libre
      FROM movimiento_cobro mc WHERE mc.id=$1`, [movementId])).rows[0];
    const invoice = (await db.query(`SELECT f.*, ${SALDO_SQL('f')} AS saldo FROM factura f WHERE f.id=$1`, [invoiceId])).rows[0];
    if (!movement || !invoice) throw { statusCode: 404, message: 'Movimiento o factura no encontrada' };
    if (!invoice.estado_cobro || ['ANULADA', 'INCOBRABLE'].includes(invoice.estado_cobro)) throw { statusCode: 409, message: 'La factura no admite cobros' };
    if (amount > Number(movement.libre)) throw { statusCode: 422, message: 'El importe aplicado excede lo que queda sin aplicar del movimiento' };
    if (amount > Number(invoice.saldo)) throw { statusCode: 422, message: 'El importe aplicado excede el saldo pendiente de la factura' };
    await db.query(`INSERT INTO conciliacion(movimiento_cobro_id,factura_id,importe_aplicado,fecha,realizado_por_id,creado_por) VALUES ($1,$2,$3,${AHORA},$4,$4)`,
      [movementId, invoiceId, amount, userId(request)]);
    if (movement.en_revision && amount >= Number(movement.libre)) {
      await db.query(`UPDATE movimiento_cobro SET en_revision=false, motivo_revision=NULL, modificado_por=$2, modificado_en=${AHORA} WHERE id=$1`, [movementId, userId(request)]);
    }
    const status = await recalcularCobro(db, invoiceId, userId(request), 'Conciliación manual');
    await audit(userId(request), 'CONCILIAR_COBRO', 'conciliacion', null, { movementId, invoiceId, amount, status }, db);
    return { ok: true, duplicate: false, status: String(status).toLowerCase() };
  });
});

// Devolver lo cobrado de más (CU-35 FA-3, Q-12, RB-40): por el mismo medio y a la misma cuenta del movimiento.
fastify.post('/api/reconciliation/:movementId/refund', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const movementId = Number(request.params.movementId);
  const amount = request.body?.importe == null || request.body?.importe === '' ? null : Number(request.body.importe);
  if (amount !== null && !(amount > 0)) throw { statusCode: 422, message: 'El importe debe ser mayor que cero' };
  return await enTransaccion(pool, async (db) => {
    const resultado = await devolverExcedente(db, movementId, {
      importe: amount, motivo: request.body?.motivo, usuarioId: userId(request), simularFallo: request.body?.simular_fallo === true
    });
    await audit(userId(request), resultado.estado === 'EJECUTADA' ? 'DEVOLVER_EXCEDENTE' : 'DEVOLUCION_FALLIDA', 'devolucion', null,
      { movementId, ...resultado }, db);
    return { ok: resultado.estado === 'EJECUTADA', ...resultado, estado: resultado.estado.toLowerCase() };
  });
});

fastify.post('/api/reconciliation/:conciliationId/undo', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const id = Number(request.params.conciliationId);
  const reason = String(request.body?.reason || '').trim();
  if (!reason) throw { statusCode: 422, message: 'El motivo de deshacer es obligatorio' };
  return await enTransaccion(pool, async (db) => {
    const row = (await db.query('SELECT * FROM conciliacion WHERE id=$1 AND fecha_deshecho IS NULL', [id])).rows[0];
    if (!row) throw { statusCode: 404, message: 'Conciliación vigente no encontrada' };
    await db.query(`UPDATE conciliacion SET fecha_deshecho=${AHORA}, motivo_deshacer=$1, deshecho_por_id=$2, modificado_por=$2, modificado_en=${AHORA} WHERE id=$3`, [reason, userId(request), id]);
    await recalcularCobro(db, row.factura_id, userId(request), `Conciliación deshecha: ${reason}`);
    await audit(userId(request), 'DESHACER_CONCILIACION', 'conciliacion', row, { deshecha: true, reason }, db);
    return { ok: true };
  });
});

// ---------------------------------------------------------------- mensajes (área 5)
const MENSAJE_SQL = `SELECT m.*, COALESCE(m.fecha_envio, m.creado_en) AS fecha, p.tipo AS tipo_mensaje, f.numero_factura, c.razon_social,
    co.nombre contacto_nombre, NULLIF(co.email,'') contacto_email, co.canal_preferido
  FROM mensaje m JOIN factura f ON f.id=m.factura_id JOIN cliente c ON c.id=f.cliente_id
  JOIN contacto co ON co.id=m.contacto_id JOIN plantilla_comunicacion p ON p.id=m.plantilla_comunicacion_id`;

fastify.get('/api/messages', async (request) => {
  const params = [];
  const scope = alcance(request, 'f.cliente_id', params);
  return (await pool.query(`${MENSAJE_SQL} WHERE true${scope} ORDER BY COALESCE(m.fecha_envio, m.creado_en) DESC, m.id DESC`, params)).rows;
});

fastify.get('/api/invoices/:id/messages', async (request) => {
  const id = Number(request.params.id);
  await requireInvoiceAccess(request, id);
  return (await pool.query(`${MENSAJE_SQL} WHERE m.factura_id=$1 ORDER BY COALESCE(m.fecha_envio, m.creado_en) DESC`, [id])).rows;
});

// ---------------------------------------------------------------- solicitudes y aprobaciones (área 4)
const SOLICITUD_SQL = `SELECT s.*, f.numero_factura, f.total, c.razon_social, u.nombre solicitante_nombre
  FROM solicitud_excepcion s LEFT JOIN factura f ON f.id=s.factura_id LEFT JOIN cliente c ON c.id=f.cliente_id LEFT JOIN usuario u ON u.id=s.solicitante_id`;

fastify.get('/api/my-requests', async (request) => (await pool.query(`${SOLICITUD_SQL} WHERE s.solicitante_id=$1 ORDER BY s.fecha DESC`, [userId(request)])).rows);

fastify.get('/api/approvals', async () => (await pool.query(`${SOLICITUD_SQL} WHERE s.estado='PENDIENTE' ORDER BY s.fecha DESC`)).rows);

fastify.post('/api/approvals/:id/:decision', async (request) => {
  const id = Number(request.params.id), decision = request.params.decision;
  if (!['aprobar', 'rechazar'].includes(decision)) throw { statusCode: 404, message: 'Decisión no válida' };
  const comment = String(request.body?.comment || '').trim();
  if (decision === 'rechazar' && !comment) throw { statusCode: 422, message: 'El comentario es obligatorio al rechazar' };
  const me = userId(request);
  return await enTransaccion(pool, async (db) => {
    const row = (await db.query('SELECT * FROM solicitud_excepcion WHERE id=$1 FOR UPDATE', [id])).rows[0];
    if (!row) throw { statusCode: 404, message: 'Solicitud no encontrada' };
    if (row.estado !== 'PENDIENTE') throw { statusCode: 409, message: 'La solicitud ya está resuelta' };
    if (Number(row.solicitante_id) === me) throw { statusCode: 409, message: 'No puedes aprobar tu propia solicitud' }; // cuatro ojos (también en el script)
    const threshold = Number(await leerConfiguracion(db, 'umbral_aprobacion', '5000'));
    if (decision === 'aprobar' && role(request) !== 'superadministrador' && Number(row.importe) > threshold) throw { statusCode: 403, message: 'Esta solicitud requiere un Superadministrador' };
    await db.query(`UPDATE solicitud_excepcion SET estado=$1, aprobador_id=$2, comentario_aprobador=$3, fecha_resolucion=${AHORA}, modificado_por=$2, modificado_en=${AHORA} WHERE id=$4`,
      [decision === 'aprobar' ? 'APROBADA' : 'RECHAZADA', me, comment || null, id]);
    const invoice = row.factura_id ? (await db.query('SELECT * FROM factura WHERE id=$1', [row.factura_id])).rows[0] : null;
    if (invoice && invoice.estado_documental === 'PENDIENTE_APROBACION') {
      if (decision === 'rechazar') {
        await db.query(`UPDATE factura SET estado_documental='BORRADOR', modificado_por=$2, modificado_en=${AHORA} WHERE id=$1`, [invoice.id, me]);
        await registrarHistorial(db, invoice.id, 'DOCUMENTAL', 'PENDIENTE_APROBACION', 'BORRADOR', me, comment);
      } else {
        await emitirFactura(db, invoice.id, me, { motivo: `Aprobada (solicitud ${id})` });
      }
    }
    if (decision === 'aprobar' && row.tipo === 'BAJA_CONTABLE' && invoice) {
      const [kind, ...rest] = String(row.motivo || '').split(':');
      const type = ['ANULADA', 'INCOBRABLE'].includes(kind.trim()) ? kind.trim() : 'INCOBRABLE';
      const saldo = Number((await db.query(`SELECT ${SALDO_SQL('f')} AS s FROM factura f WHERE f.id=$1`, [invoice.id])).rows[0].s);
      if (saldo > 0) {
        await db.query(`INSERT INTO baja_contable(factura_id,solicitud_excepcion_id,tipo,importe_dado_de_baja,motivo,fecha,creado_por)
          VALUES ($1,$2,$3,$4,$5,${AHORA},$6)`, [invoice.id, id, type, saldo, rest.join(':').trim() || row.motivo, me]);
        await db.query(`UPDATE factura SET estado_cobro=$1, modificado_por=$2, modificado_en=${AHORA} WHERE id=$3`, [type, me, invoice.id]);
        await registrarHistorial(db, invoice.id, 'COBRO', invoice.estado_cobro, type, me, row.motivo);
      }
    }
    await db.query(`INSERT INTO notificacion(tipo,prioridad,titulo,mensaje,usuario_destino_id,factura_id,creado_por)
      VALUES ('SOLICITUD_RESUELTA','MEDIA',$1,$2,$3,$4,$5)`,
    [`Solicitud ${decision === 'aprobar' ? 'aprobada' : 'rechazada'}`, comment || `Tu solicitud de ${row.tipo.toLowerCase().replaceAll('_', ' ')} se ha resuelto`, row.solicitante_id, row.factura_id, me]);
    await audit(me, decision === 'aprobar' ? 'APROBAR_SOLICITUD' : 'RECHAZAR_SOLICITUD', 'solicitud_excepcion', null, { id, comment }, db);
    return { ok: true, decision };
  });
});

// ---------------------------------------------------------------- periodos contables y revisión anual (área 4 / 2)
fastify.get('/api/accounting-periods', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  return (await pool.query(`SELECT p.*, CASE WHEN p.estado='CERRADO' THEN u.nombre END AS cerrado_por_nombre,
      (SELECT rp.motivo FROM reapertura_periodo rp WHERE rp.periodo_contable_id=p.id ORDER BY rp.fecha DESC LIMIT 1) AS motivo_reapertura
    FROM periodo_contable p LEFT JOIN usuario u ON u.id=COALESCE(p.modificado_por,p.creado_por) ORDER BY p.inicio DESC`)).rows;
});

fastify.post('/api/accounting-periods/:year/:month/close', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const year = Number(request.params.year), month = Number(request.params.month);
  if (!(month >= 1 && month <= 12) || !(year > 2000)) throw { statusCode: 422, message: 'Mes no válido' };
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  return await enTransaccion(pool, async (db) => {
    let period = (await db.query(`SELECT * FROM periodo_contable WHERE tipo='MES' AND inicio=$1`, [start])).rows[0];
    if (period?.estado === 'CERRADO') throw { statusCode: 409, message: 'El periodo ya está cerrado' };
    if ((await db.query(`SELECT 1 FROM factura WHERE estado_documental IN ('BORRADOR','PENDIENTE_APROBACION') AND fecha_emision_programada BETWEEN $1::date AND (date_trunc('month',$1::date)+INTERVAL '1 month -1 day')::date`, [start])).rows.length) {
      throw { statusCode: 409, message: 'Hay emisiones programadas dentro del periodo: emítalas o reprográmelas antes de cerrar' };
    }
    period = period
      ? (await db.query(`UPDATE periodo_contable SET estado='CERRADO', modificado_por=$2, modificado_en=${AHORA} WHERE id=$1 RETURNING *`, [period.id, userId(request)])).rows[0]
      : (await db.query(`INSERT INTO periodo_contable(tipo,inicio,fin,estado,creado_por,modificado_por,modificado_en)
          VALUES ('MES',$1,(date_trunc('month',$1::date)+INTERVAL '1 month -1 day')::date,'CERRADO',$2,$2,${AHORA}) RETURNING *`, [start, userId(request)])).rows[0];
    await audit(userId(request), 'CERRAR_PERIODO_CONTABLE', 'periodo_contable', null, { periodo_id: period.id, mes: month, year }, db);
    return period;
  });
});

fastify.post('/api/accounting-periods/:id/reopen', async (request) => {
  requireRole(request, ['superadministrador']);
  const reason = String(request.body?.reason || '').trim();
  if (!reason) throw { statusCode: 422, message: 'El motivo de reapertura es obligatorio' };
  const id = Number(request.params.id);
  return await enTransaccion(pool, async (db) => {
    const period = (await db.query('SELECT * FROM periodo_contable WHERE id=$1', [id])).rows[0];
    if (!period) throw { statusCode: 404, message: 'Periodo no encontrado' };
    if (period.estado !== 'CERRADO') throw { statusCode: 409, message: 'El periodo no está cerrado' };
    await db.query(`INSERT INTO reapertura_periodo(periodo_contable_id,usuario_id,motivo,fecha,creado_por) VALUES ($1,$2,$3,${AHORA},$2)`, [id, userId(request), reason]);
    await db.query(`UPDATE periodo_contable SET estado='ABIERTO', modificado_por=$2, modificado_en=${AHORA} WHERE id=$1`, [id, userId(request)]);
    await audit(userId(request), 'REABRIR_PERIODO_CONTABLE', 'periodo_contable', period, { reason }, db);
    return { ok: true };
  });
});

fastify.get('/api/annual-reviews', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const year = Number(request.query?.year) || new Date().getUTCFullYear();
  return (await pool.query(`SELECT c.id cliente_id, c.razon_social, ${ETIQUETA_RANGO_SQL('ra')} AS plan, ra.precio_mensual AS tarifa_mensual,
      rv.id revision_id, ${ETIQUETA_RANGO_SQL('rp')} AS plan_nuevo, rp.precio_mensual AS tarifa_nueva, rv.estado AS decision,
      COALESCE(rv.fecha_resolucion, rv.creado_en) AS fecha, rv.facturacion_anual
    FROM cliente c JOIN relacion_comercial r ON r.cliente_id=c.id AND r.fecha_baja IS NULL
    JOIN rango_tarifa ra ON ra.id=r.rango_tarifa_id
    LEFT JOIN revision_anual_plan rv ON rv.relacion_comercial_id=r.id AND rv.anio=$1
    LEFT JOIN rango_tarifa rp ON rp.id=rv.rango_propuesto_id
    ORDER BY c.razon_social`, [year])).rows;
});

fastify.post('/api/clients/:id/annual-review', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const clientId = Number(request.params.id), year = Number(request.body?.year) || new Date().getUTCFullYear();
  const decision = String(request.body?.decision || '').trim();
  const proposed = (await pool.query('SELECT * FROM rango_tarifa WHERE id=$1', [Number(request.body?.rango_tarifa_id)])).rows[0];
  if (!decision || !proposed) throw { statusCode: 422, message: 'Indique el plan propuesto y la decisión' };
  const relation = await relacionVigente(pool, clientId);
  if (!relation) throw { statusCode: 409, message: 'El cliente no tiene relación comercial para revisar' };
  const me = userId(request), apply = request.body?.apply === true;
  return await enTransaccion(pool, async (db) => {
    const prior = (await db.query('SELECT * FROM revision_anual_plan WHERE relacion_comercial_id=$1 AND anio=$2', [relation.id, year])).rows[0];
    if (prior && prior.estado !== 'PENDIENTE') throw { statusCode: 409, message: 'La revisión anual de este cliente ya está resuelta' };
    // Dato de facturación del año: lo facturado al cliente en Turbine (fuente obligatoria junto al rango propuesto).
    const billed = (await db.query(`SELECT COALESCE(SUM(total),0) AS t FROM factura WHERE cliente_id=$1 AND estado_documental IN ('EMITIDA','RECTIFICADA')
      AND extract(year FROM fecha_emision)=$2`, [clientId, year])).rows[0].t;
    const values = [billed, 'Facturas emitidas en Turbine', proposed.id, apply ? 'APLICADA' : 'PLAN_MANTENIDO', me];
    const saved = prior
      ? (await db.query(`UPDATE revision_anual_plan SET facturacion_anual=$1, fuente_facturacion=$2, fecha_dato_facturacion=${HOY}, rango_propuesto_id=$3,
          estado=$4::varchar, fecha_efecto=CASE WHEN $4::varchar='APLICADA' THEN ${HOY} END, fecha_resolucion=${AHORA}, aprobado_por_id=$5, modificado_por=$5, modificado_en=${AHORA}
          WHERE id=$6 RETURNING *`, [...values, prior.id])).rows[0]
      : (await db.query(`INSERT INTO revision_anual_plan(relacion_comercial_id,anio,facturacion_anual,fuente_facturacion,fecha_dato_facturacion,rango_anterior_id,
          rango_propuesto_id,fecha_efecto,estado,fecha_resolucion,aprobado_por_id,creado_por)
          VALUES ($6,$7,$1,$2,${HOY},$8,$3,CASE WHEN $4::varchar='APLICADA' THEN ${HOY} END,$4::varchar,${AHORA},$5,$5) RETURNING *`,
      [...values, relation.id, year, relation.rango_tarifa_id])).rows[0];
    if (apply && Number(relation.rango_tarifa_id) !== Number(proposed.id)) {
      await db.query(`UPDATE relacion_comercial SET rango_tarifa_id=$1, modificado_por=$2, modificado_en=${AHORA} WHERE id=$3`, [proposed.id, me, relation.id]);
      const config = (await db.query('SELECT id FROM configuracion_recurrente WHERE relacion_comercial_id=$1', [relation.id])).rows[0];
      if (config) await db.query(`INSERT INTO tramo_importe(configuracion_recurrente_id,desde,importe,creado_por) VALUES ($1,${HOY},$2,$3)
        ON CONFLICT (configuracion_recurrente_id,desde) DO UPDATE SET importe=EXCLUDED.importe`, [config.id, proposed.precio_mensual, me]);
    }
    await audit(me, 'REVISION_ANUAL_PLAN', 'revision_anual_plan', { rango_tarifa_id: relation.rango_tarifa_id }, { ...saved, decision }, db);
    return saved;
  });
});

// ---------------------------------------------------------------- etiquetas y objetivos
fastify.get('/api/tags', async (request) => {
  const clientId = Number(request.query?.client_id) || 0;
  if (!clientId) return (await pool.query('SELECT * FROM etiqueta ORDER BY nombre')).rows;
  await requireAssignedClient(request, clientId);
  return (await pool.query(`SELECT e.*, (ce.cliente_id IS NOT NULL) asignada
    FROM etiqueta e LEFT JOIN cliente_etiqueta ce ON ce.etiqueta_id=e.id AND ce.cliente_id=$1 ORDER BY e.nombre`, [clientId])).rows;
});

fastify.post('/api/tags', async (request) => {
  const name = String(request.body?.name || '').trim().slice(0, 100);
  if (!name) throw { statusCode: 422, message: 'El nombre de la etiqueta es obligatorio' };
  const result = await pool.query(`INSERT INTO etiqueta(nombre,creado_por) VALUES ($1,$2) ON CONFLICT (nombre) DO UPDATE SET nombre=EXCLUDED.nombre RETURNING *`, [name, userId(request)]);
  await audit(userId(request), 'CREAR_ETIQUETA', 'etiqueta', null, result.rows[0]);
  return result.rows[0];
});

fastify.put('/api/clients/:id/tags', async (request) => {
  const clientId = Number(request.params.id);
  await requireAssignedClient(request, clientId);
  const ids = Array.isArray(request.body?.tagIds) ? request.body.tagIds.map(Number).filter(Number.isInteger) : [];
  await enTransaccion(pool, async (db) => {
    await db.query('DELETE FROM cliente_etiqueta WHERE cliente_id=$1', [clientId]);
    for (const tagId of ids) await db.query('INSERT INTO cliente_etiqueta(cliente_id,etiqueta_id,creado_por) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING', [clientId, tagId, userId(request)]);
    await audit(userId(request), 'ACTUALIZAR_ETIQUETAS_CLIENTE', 'cliente', null, { cliente_id: clientId, tag_ids: ids }, db);
  });
  return { ok: true, tagIds: ids };
});

fastify.get('/api/goals', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const [goals, totals] = await Promise.all([
    pool.query(`SELECT o.*, CASE WHEN o.mes IS NULL THEN o.anio::text ELSE o.anio || '-' || lpad(o.mes::text,2,'0') END AS periodo
      FROM objetivo_facturacion o ORDER BY o.anio DESC, o.mes DESC NULLS LAST`),
    pool.query(`SELECT COALESCE(SUM(total) FILTER (WHERE estado_documental IN ('EMITIDA','RECTIFICADA')),0)::numeric facturado,
      (SELECT COALESCE(SUM(importe_aplicado),0) FROM conciliacion WHERE fecha_deshecho IS NULL)::numeric cobrado FROM factura`)
  ]);
  return { goals: goals.rows, totals: totals.rows[0] };
});

fastify.put('/api/goals', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const type = request.body?.type === 'anual' ? 'ANUAL' : 'MENSUAL';
  const period = String(request.body?.period || '');
  const billed = Number(request.body?.billed), collected = Number(request.body?.collected);
  const valid = type === 'ANUAL' ? /^\d{4}$/.test(period) : /^\d{4}-\d{2}$/.test(period);
  if (!valid || !Number.isFinite(billed) || billed < 0 || !Number.isFinite(collected) || collected < 0) throw { statusCode: 422, message: 'Periodo u objetivos no válidos' };
  const result = await pool.query(`INSERT INTO objetivo_facturacion(tipo_periodo,anio,mes,importe_objetivo_facturado,importe_objetivo_cobrado,creado_por)
    VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT ON CONSTRAINT uq_objetivo_periodo DO UPDATE SET importe_objetivo_facturado=EXCLUDED.importe_objetivo_facturado,
    importe_objetivo_cobrado=EXCLUDED.importe_objetivo_cobrado, modificado_por=$6, modificado_en=${AHORA}
    RETURNING *, CASE WHEN mes IS NULL THEN anio::text ELSE anio || '-' || lpad(mes::text,2,'0') END AS periodo`,
  [type, Number(period.slice(0, 4)), type === 'ANUAL' ? null : Number(period.slice(5, 7)), billed, collected, userId(request)]);
  await audit(userId(request), 'ACTUALIZAR_OBJETIVO_FACTURACION', 'objetivo_facturacion', null, result.rows[0]);
  return result.rows[0];
});

// ---------------------------------------------------------------- informes y exportaciones (área 8)
async function informe(request) {
  const from = esFecha(request.query?.from) ? request.query.from : '2000-01-01';
  const to = esFecha(request.query?.to) ? request.query.to : '2999-12-31';
  const params = [from, to];
  const scope = alcance(request, 'f.cliente_id', params);
  const rows = (await pool.query(`SELECT f.id, f.numero_factura, f.tipo, f.fecha_emision, f.fecha_vencimiento, f.estado_documental, f.estado_cobro, f.estado_envio,
      f.total, f.moneda, c.razon_social FROM factura f JOIN cliente c ON c.id=f.cliente_id
    WHERE COALESCE(f.fecha_emision, f.creado_en::date) BETWEEN $1 AND $2${scope}
    ORDER BY COALESCE(f.fecha_emision, f.creado_en::date) DESC, f.id DESC`, params)).rows;
  const sum = (list) => Math.round(list.reduce((n, r) => n + Number(r.total) * 100, 0)) / 100;
  return {
    rows, summary: {
      facturado: sum(rows.filter((r) => ['EMITIDA', 'RECTIFICADA'].includes(r.estado_documental))),
      cobrado: sum(rows.filter((r) => r.estado_cobro === 'PAGADA')),
      fallidas: rows.filter((r) => r.estado_envio === 'FALLO_ENVIO').length
    }
  };
}

async function registrarExportacion(request, formato, criterios, ruta) {
  await pool.query(`INSERT INTO exportacion_masiva(criterios,formato,fecha_exportacion,ruta_fichero,fecha_caducidad,usuario_id)
    VALUES ($1,$2,${AHORA},$3,${AHORA}+INTERVAL '7 days',$4)`, [JSON.stringify(criterios), formato, ruta, userId(request)]);
}

fastify.get('/api/reports', async (request) => informe(request));

fastify.get('/api/reports/export.csv', async (request, reply) => {
  const { rows } = await informe(request);
  const escape = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const csv = ['fecha;factura;cliente;estado_documental;estado_cobro;total;moneda',
    ...rows.map((r) => [r.fecha_emision, r.numero_factura, r.razon_social, r.estado_documental, r.estado_cobro, r.total, r.moneda].map(escape).join(';'))].join('\n');
  const criteria = { from: request.query?.from || null, to: request.query?.to || null };
  await registrarExportacion(request, 'CSV', criteria, 'descarga-directa:informe-turbine.csv');
  await audit(userId(request), 'EXPORTAR_INFORME_CSV', 'informe', criteria, { registros: rows.length });
  reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="informe-turbine.csv"').send(`﻿${csv}`);
});

fastify.get('/api/reports/export.pdf', async (request, reply) => {
  const { rows, summary } = await informe(request);
  const buffer = await new Promise((resolve, reject) => {
    const chunks = []; const doc = new PDFDocument({ margin: 42 });
    doc.on('data', (chunk) => chunks.push(chunk)); doc.on('end', () => resolve(Buffer.concat(chunks))); doc.on('error', reject);
    doc.fontSize(18).text('Informe de facturación y cobros'); doc.moveDown();
    doc.fontSize(10).text(`Periodo: ${request.query?.from || 'Inicio'} a ${request.query?.to || 'Hoy'}`);
    doc.text(`Facturado: ${summary.facturado} · Cobrado: ${summary.cobrado} · Envíos fallidos: ${summary.fallidas}`); doc.moveDown();
    for (const row of rows) doc.fontSize(8).text(`${row.fecha_emision || '-'} | ${row.numero_factura || 'Borrador'} | ${row.razon_social} | ${(row.estado_cobro || row.estado_documental).toLowerCase()} | ${row.total} ${row.moneda}`);
    doc.end();
  });
  const criteria = { from: request.query?.from || null, to: request.query?.to || null };
  await registrarExportacion(request, 'PDF', criteria, 'descarga-directa:informe-turbine.pdf');
  await audit(userId(request), 'EXPORTAR_INFORME_PDF', 'informe', criteria, { registros: rows.length });
  reply.header('content-type', 'application/pdf').header('content-disposition', 'attachment; filename="informe-turbine.pdf"').send(buffer);
});

const PAQUETE_SQL = `SELECT p.*, p.fecha_generacion AS creado_en, per.inicio AS periodo_inicio, per.fin AS periodo_fin, u.nombre creado_por_nombre,
    (SELECT COUNT(*) FROM factura f WHERE f.periodo_contable_id=per.id AND f.estado_documental IN ('EMITIDA','RECTIFICADA'))::int AS numero_facturas,
    (SELECT COALESCE(SUM(f.total),0) FROM factura f WHERE f.periodo_contable_id=per.id AND f.estado_documental IN ('EMITIDA','RECTIFICADA'))::numeric AS total_facturado
  FROM paquete_contable p JOIN periodo_contable per ON per.id=p.periodo_contable_id LEFT JOIN usuario u ON u.id=p.generado_por_id`;

fastify.get('/api/accounting-packages', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  return (await pool.query(`${PAQUETE_SQL} ORDER BY p.fecha_generacion DESC LIMIT 20`)).rows;
});

fastify.post('/api/accounting-packages', async (request) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const from = String(request.body?.from || ''), to = String(request.body?.to || '');
  if (!esFecha(from) || !esFecha(to) || from > to) throw { statusCode: 422, message: 'Rango contable no válido' };
  if (from.slice(0, 7) !== to.slice(0, 7)) throw { statusCode: 422, message: 'El paquete contable se genera por periodo contable mensual: elija fechas del mismo mes' };
  return await enTransaccion(pool, async (db) => {
    let period = (await db.query(`SELECT * FROM periodo_contable WHERE tipo='MES' AND $1::date BETWEEN inicio AND fin`, [from])).rows[0];
    if (!period) period = (await db.query(`INSERT INTO periodo_contable(tipo,inicio,fin,creado_por) VALUES ('MES',date_trunc('month',$1::date)::date,
      (date_trunc('month',$1::date)+INTERVAL '1 month -1 day')::date,$2) RETURNING *`, [from, userId(request)])).rows[0];
    const created = await generarPaquete(db, period.id, userId(request));
    await audit(userId(request), 'GENERAR_PAQUETE_CONTABLE', 'paquete_contable', null, created, db);
    return (await db.query(`${PAQUETE_SQL} WHERE p.id=$1`, [created.id])).rows[0];
  });
});

fastify.get('/api/accounting-packages/:id.csv', async (request, reply) => {
  requireRole(request, ['administrador', 'superadministrador']);
  const p = (await pool.query(`${PAQUETE_SQL} WHERE p.id=$1`, [Number(request.params.id)])).rows[0];
  if (!p) throw { statusCode: 404, message: 'Paquete contable no encontrado' };
  let buffer;
  try { buffer = await fs.readFile(p.ruta_zip); } catch { throw { statusCode: 410, message: 'El fichero del paquete ya no está disponible' }; }
  if (sha256(buffer) !== p.hash_fichero) throw { statusCode: 409, message: 'El fichero del paquete no coincide con el generado' };
  await audit(userId(request), 'DESCARGAR_PAQUETE_CONTABLE', 'paquete_contable', null, { paquete_id: p.id, version: p.version });
  reply.header('content-type', 'text/csv; charset=utf-8').header('content-disposition', `attachment; filename="${path.basename(p.ruta_zip)}"`).send(buffer);
});

// ---------------------------------------------------------------- configuración (área 10)
const CLAVES_ALERTA = ['alerta_dias_vencido', 'alerta_limite_deuda', 'alerta_envios_fallidos', 'alerta_revision_dias'];
const ENTRADAS_VIGENTES = `SELECT e.clave, e.valor, e.tipo_dato, e.descripcion, e.fecha_vigencia_desde, COALESCE(e.modificado_en, e.creado_en) AS actualizado_en, g.nombre AS grupo
  FROM entrada_configuracion e JOIN configuracion_global g ON g.id=e.configuracion_global_id
  WHERE e.fecha_vigencia_desde <= ${HOY} AND (e.fecha_vigencia_hasta IS NULL OR e.fecha_vigencia_hasta > ${HOY})`;

fastify.get('/api/alert-config', async (request) => {
  requireRole(request, ['superadministrador']);
  return (await pool.query(`${ENTRADAS_VIGENTES} AND e.clave=ANY($1)`, [CLAVES_ALERTA])).rows;
});

fastify.put('/api/alert-config', async (request) => {
  requireRole(request, ['superadministrador']);
  const values = { alerta_dias_vencido: request.body?.overdueDays, alerta_limite_deuda: request.body?.debtLimit, alerta_envios_fallidos: request.body?.failedSends, alerta_revision_dias: request.body?.reviewDays };
  for (const value of Object.values(values)) if (!(Number(value) >= 1)) throw { statusCode: 422, message: 'Los umbrales deben ser mayores que cero' };
  await enTransaccion(pool, async (db) => {
    for (const [key, value] of Object.entries(values)) await guardarConfiguracion(db, key, Number(value), userId(request));
    await audit(userId(request), 'ACTUALIZAR_ALERTAS', 'entrada_configuracion', null, values, db);
  });
  return { ok: true };
});

fastify.get('/api/workboard', async (request) => {
  const configured = (await pool.query(`${ENTRADAS_VIGENTES} AND e.clave LIKE 'alerta_%'`)).rows;
  const settings = Object.fromEntries(configured.map((row) => [row.clave, Number(row.valor)]));
  const op = role(request) === 'operativo';
  const scoped = (campo, params) => alcance(request, campo, params);
  const p1 = [settings.alerta_dias_vencido || 30], p2 = [settings.alerta_envios_fallidos || 3], p3 = [settings.alerta_limite_deuda || 10000], p4 = [settings.alerta_revision_dias || 7];
  const [late, failed, incidents, approvals, debt, stale] = await Promise.all([
    pool.query(`SELECT f.id, f.numero_factura, f.fecha_vencimiento, f.total, c.razon_social FROM factura f JOIN cliente c ON c.id=f.cliente_id
      WHERE f.estado_cobro IN ${ESTADOS_COBRO_ABIERTOS} AND f.fecha_vencimiento < ${HOY} - $1::int${scoped('f.cliente_id', p1)} ORDER BY f.fecha_vencimiento`, p1),
    pool.query(`SELECT f.id, f.numero_factura, c.razon_social, COUNT(m.id)::int fallos FROM factura f JOIN cliente c ON c.id=f.cliente_id
      JOIN mensaje m ON m.factura_id=f.id WHERE m.estado_entrega='FALLIDO'${scoped('f.cliente_id', p2)} GROUP BY f.id, c.razon_social HAVING COUNT(m.id) >= $1 ORDER BY fallos DESC`, p2),
    pool.query(`SELECT id, tipo, prioridad, descripcion, estado, fecha_apertura AS fecha FROM incidencia WHERE estado IN ('ABIERTA','EN_PROCESO')
      ${op ? `AND (responsable_id=$1 OR cliente_id IN ${CARTERA_SQL('$1')})` : ''} ORDER BY fecha_apertura`, op ? [userId(request)] : []),
    pool.query(`SELECT id, tipo, importe, motivo, fecha FROM solicitud_excepcion WHERE estado='PENDIENTE' ${op ? 'AND solicitante_id=$1' : ''} ORDER BY fecha`, op ? [userId(request)] : []),
    pool.query(`SELECT c.id, c.razon_social, SUM(${SALDO_SQL('f')})::numeric deuda FROM cliente c JOIN factura f ON f.cliente_id=c.id
      WHERE f.estado_cobro IN ${ESTADOS_COBRO_ABIERTOS}${scoped('c.id', p3)} GROUP BY c.id HAVING SUM(${SALDO_SQL('f')}) > $1 ORDER BY deuda DESC`, p3),
    pool.query(`SELECT id, tipo, importe, motivo, fecha FROM solicitud_excepcion WHERE estado='PENDIENTE' AND fecha < ${AHORA} - make_interval(days => $1::int)
      ${op ? 'AND solicitante_id=$2' : ''} ORDER BY fecha`, op ? [...p4, userId(request)] : p4)
  ]);
  return { alerts: { overdue: late.rows, failed: failed.rows, debt: debt.rows, incidents: incidents.rows, approvals: approvals.rows, stale: stale.rows }, settings };
});

// Avisos del usuario (CU-37): los dirigidos a él y los generales. Se marcan como leídos o resueltos.
const AVISOS_DEL_USUARIO = `(n.usuario_destino_id=$1 OR n.usuario_destino_id IS NULL)`;
fastify.get('/api/notifications', async (request) => {
  return (await pool.query(`SELECT n.id, n.tipo, n.prioridad, n.estado, n.titulo, n.mensaje, n.fecha_creacion AS fecha, n.cliente_id, n.factura_id
    FROM notificacion n WHERE ${AVISOS_DEL_USUARIO} AND n.estado <> 'RESUELTA'
    ORDER BY (n.estado='NUEVA') DESC, CASE n.prioridad WHEN 'ALTA' THEN 0 WHEN 'MEDIA' THEN 1 ELSE 2 END, n.fecha_creacion DESC LIMIT 50`, [userId(request)])).rows;
});
fastify.post('/api/notifications/:id/:action', async (request) => {
  const action = String(request.params.action);
  if (!['read', 'resolve'].includes(action)) throw { statusCode: 404, message: 'Acción no válida' };
  const updated = await pool.query(`UPDATE notificacion n SET estado=$3::varchar,
      fecha_lectura=COALESCE(n.fecha_lectura, ${AHORA}), fecha_resolucion=CASE WHEN $3::varchar='RESUELTA' THEN ${AHORA} ELSE n.fecha_resolucion END
    WHERE n.id=$2 AND n.estado <> 'RESUELTA' AND ${AVISOS_DEL_USUARIO} RETURNING n.id, n.estado`, [userId(request), Number(request.params.id), action === 'read' ? 'LEIDA' : 'RESUELTA']);
  if (!updated.rowCount) throw { statusCode: 404, message: 'Aviso no encontrado' };
  return updated.rows[0];
});

fastify.get('/api/search', async (request) => {
  const term = String(request.query?.q || '').trim();
  if (!term) return { clientes: [], facturas: [] };
  const pattern = `%${term}%`;
  const p1 = [pattern], p2 = [pattern];
  const clients = await pool.query(`SELECT c.id, c.razon_social, c.identificador_fiscal, c.pais, ${ESTADO_CLIENTE_SQL('c')} AS estado_cliente FROM cliente c
    WHERE (c.razon_social ILIKE $1 OR c.identificador_fiscal ILIKE $1)${alcance(request, 'c.id', p1)} ORDER BY c.razon_social LIMIT 50`, p1);
  const invoices = await pool.query(`SELECT f.id, f.numero_factura, f.estado_documental, f.estado_cobro, f.total, c.razon_social
    FROM factura f JOIN cliente c ON c.id=f.cliente_id
    WHERE (f.numero_factura ILIKE $1 OR c.razon_social ILIKE $1 OR c.identificador_fiscal ILIKE $1)${alcance(request, 'f.cliente_id', p2)} ORDER BY f.id DESC LIMIT 50`, p2);
  return { clientes: clients.rows, facturas: invoices.rows };
});

fastify.get('/api/series', async (request) => {
  requireRole(request, ['superadministrador']);
  return (await pool.query(`SELECT s.*, true AS activa, e.razon_social AS entidad FROM serie_facturacion s JOIN entidad_emisora e ON e.id=s.entidad_emisora_id ORDER BY s.tipo`)).rows;
});

fastify.put('/api/series/:id', async (request) => {
  requireRole(request, ['superadministrador']);
  const id = Number(request.params.id);
  const prefix = String(request.body?.prefijo || '').trim().toUpperCase();
  const next = Number(request.body?.siguiente_numero);
  if (!prefix || prefix.length > 20) throw { statusCode: 422, message: 'Prefijo no válido' };
  if (!Number.isInteger(next) || next < 1) throw { statusCode: 422, message: 'El siguiente número debe ser entero positivo' };
  const series = (await pool.query('SELECT * FROM serie_facturacion WHERE id=$1', [id])).rows[0];
  if (!series) throw { statusCode: 404, message: 'Serie no encontrada' };
  if (prefix !== series.prefijo && (await pool.query('SELECT 1 FROM factura WHERE serie_facturacion_id=$1 LIMIT 1', [id])).rows.length) {
    throw { statusCode: 409, message: 'La serie ya tiene facturas emitidas: su prefijo no puede cambiar' };
  }
  // La numeración no puede retroceder por debajo de la última factura emitida en la serie.
  const used = (await pool.query(`SELECT COUNT(*)::int n FROM factura WHERE serie_facturacion_id=$1`, [id])).rows[0].n;
  if (used && next < Number(series.siguiente_numero)) throw { statusCode: 409, message: 'La numeración de una serie con facturas no puede retroceder' };
  const result = await pool.query(`UPDATE serie_facturacion SET prefijo=$1, siguiente_numero=$2, modificado_por=$3, modificado_en=${AHORA} WHERE id=$4 RETURNING *, true AS activa`,
    [prefix, next, userId(request), id]);
  await audit(userId(request), 'ACTUALIZAR_SERIE_FACTURACION', 'serie_facturacion', series, result.rows[0]);
  return result.rows[0];
});

fastify.get('/api/config', async (request) => {
  requireRole(request, ['superadministrador']);
  return (await pool.query(`${ENTRADAS_VIGENTES} ORDER BY g.nombre, e.clave`)).rows;
});

fastify.put('/api/config/:key', async (request) => {
  requireRole(request, ['superadministrador']);
  const key = String(request.params.key), value = String(request.body?.value || '').trim();
  if (!value) throw { statusCode: 422, message: 'El valor no puede estar vacío' };
  if (key === 'umbral_aprobacion' && (!/^\d+(\.\d+)?$/.test(value) || Number(value) < 0)) throw { statusCode: 422, message: 'El umbral debe ser un importe válido' };
  await enTransaccion(pool, async (db) => {
    const before = await leerConfiguracion(db, key);
    await guardarConfiguracion(db, key, value, userId(request));
    await audit(userId(request), 'ACTUALIZAR_CONFIGURACION', 'entrada_configuracion', { key, value: before }, { key, value }, db);
  });
  return { clave: key, valor: value };
});

// ---------------------------------------------------------------- auditoría (área 9)
function filtrosAuditoria(query) {
  const f = ['q', 'action', 'entity', 'user', 'from', 'to'].reduce((acc, k) => ({ ...acc, [k]: String(query?.[k] || '').trim() }), {});
  const params = [], clauses = [];
  if (f.q) { params.push(`%${f.q}%`); clauses.push(`(ra.entidad_afectada ILIKE $${params.length} OR ra.accion ILIKE $${params.length} OR u.nombre ILIKE $${params.length})`); }
  if (f.action) { params.push(f.action); clauses.push(`ra.accion=$${params.length}`); }
  if (f.entity) { params.push(`%${f.entity}%`); clauses.push(`ra.entidad_afectada ILIKE $${params.length}`); }
  if (f.user) { params.push(`%${f.user}%`); clauses.push(`(u.nombre ILIKE $${params.length} OR CAST(ra.usuario_id AS TEXT) ILIKE $${params.length})`); }
  if (esFecha(f.from)) { params.push(f.from); clauses.push(`ra.fecha >= $${params.length}::date`); }
  if (esFecha(f.to)) { params.push(f.to); clauses.push(`ra.fecha < ($${params.length}::date + INTERVAL '1 day')`); }
  return { filters: f, params, where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '' };
}
const jsonOTexto = (valor) => { if (valor == null) return null; try { return JSON.parse(valor); } catch { return valor; } };

fastify.get('/api/audit', async (request) => {
  requireRole(request, ['superadministrador']);
  const { params, where } = filtrosAuditoria(request.query);
  params.push(200);
  const rows = (await pool.query(`SELECT ra.*, u.nombre usuario_nombre FROM registro_auditoria ra LEFT JOIN usuario u ON u.id=ra.usuario_id ${where}
    ORDER BY ra.fecha DESC, ra.id DESC LIMIT $${params.length}`, params)).rows;
  return rows.map((r) => ({ ...r, valor_anterior: jsonOTexto(r.valor_anterior), valor_nuevo: jsonOTexto(r.valor_nuevo) }));
});

fastify.get('/api/audit/export.csv', async (request, reply) => {
  requireRole(request, ['superadministrador']);
  const { filters, params, where } = filtrosAuditoria(request.query);
  params.push(5000);
  const rows = (await pool.query(`SELECT ra.fecha, u.nombre usuario_nombre, ra.accion, ra.entidad_afectada, ra.valor_anterior, ra.valor_nuevo
    FROM registro_auditoria ra LEFT JOIN usuario u ON u.id=ra.usuario_id ${where} ORDER BY ra.fecha DESC, ra.id DESC LIMIT $${params.length}`, params)).rows;
  const escape = (value) => `"${String(value ?? '').replaceAll('"', '""')}"`;
  const csv = ['fecha;usuario;accion;entidad;valor_anterior;valor_nuevo', ...rows.map((r) => [
    r.fecha instanceof Date ? r.fecha.toISOString() : r.fecha, r.usuario_nombre || 'Sistema', r.accion, r.entidad_afectada, r.valor_anterior || '', r.valor_nuevo || ''
  ].map(escape).join(';'))].join('\r\n');
  await audit(userId(request), 'EXPORTAR_AUDITORIA_CSV', 'registro_auditoria', null, { filas: rows.length, criterios: filters });
  reply.header('Content-Type', 'text/csv; charset=utf-8');
  reply.header('Content-Disposition', 'attachment; filename="auditoria.csv"');
  return reply.send(csv);
});

// ---------------------------------------------------------------- herramientas de la demostración
const RUTA_CSV = path.join(root, '..', '_assets', 'demo-emulation.csv');
async function leerCsvDemo() {
  let csv;
  try { csv = await fs.readFile(RUTA_CSV, 'utf8'); } catch { throw { statusCode: 404, message: 'No se encontró el CSV de demostración' }; }
  const lines = csv.replace(/^﻿/, '').split(/\r?\n/).filter(Boolean);
  const headers = lines[0].split(';').map((v) => v.trim());
  const rows = lines.slice(1).map((line) => { const values = line.split(';'); return Object.fromEntries(headers.map((h, i) => [h, (values[i] || '').trim()])); });
  return { headers, rows };
}

fastify.get('/api/demo/emulation-csv', async (_request, reply) => {
  try {
    const csv = await fs.readFile(RUTA_CSV);
    reply.header('Content-Type', 'text/csv; charset=utf-8').header('Content-Disposition', 'attachment; filename="demo-emulation.csv"');
    return reply.send(csv);
  } catch { throw { statusCode: 404, message: 'No se encontró el CSV de demostración' }; }
});

fastify.get('/api/demo/csv-preview', async () => {
  const { headers, rows } = await leerCsvDemo();
  return { headers, rows: rows.slice(0, 10), total: rows.length };
});

fastify.post('/api/demo/import-csv', async (request) => {
  const { rows } = await leerCsvDemo();
  if (!rows.length) throw { statusCode: 422, message: 'El CSV no contiene filas' };
  const counters = { created: 0, duplicated: 0, invalid: 0, invoicesCreated: 0 };
  const scenarios = ['pagada', 'vencida', 'parcial', 'pendiente', 'borrador', 'pendiente_aprobacion', 'cobro_excesivo'];
  await enTransaccion(pool, async (db) => {
    const execution = (await db.query(`INSERT INTO ejecucion_proceso(tipo,fecha_inicio,estado) VALUES ('CARGA_DATOS_DEMO',${AHORA},'EN_CURSO') RETURNING id`)).rows[0];
    for (const row of rows) {
      if (!row.razon_social || !row.identificador_fiscal || !row.pais || !row.moneda) { counters.invalid++; continue; }
      if ((await db.query('SELECT id FROM cliente WHERE identificador_fiscal=$1', [row.identificador_fiscal])).rows.length) { counters.duplicated++; continue; }
      const assigned = Number(row.asignado_a);
      const client = await crearClienteDemo(db, {
        razonSocial: row.razon_social, nif: row.identificador_fiscal, pais: mayus(row.pais).slice(0, 2), moneda: mayus(row.moneda).slice(0, 3),
        direccion: row.direccion || 'Pendiente de completar', contacto: row.contacto_nombre || row.razon_social, email: row.email, telefono: row.telefono,
        asignadoA: [3, 4, 5].includes(assigned) ? assigned : null, inicio: new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10)
      });
      counters.created++;
      const scenario = scenarios.includes(row.escenario) ? row.escenario : 'pendiente';
      await crearFacturaDemo(db, client, {
        importe: Number(row.importe || 1000), escenario: scenario === 'vencida' ? 'pendiente' : scenario,
        emitidaHaceDias: scenario === 'vencida' ? 45 : 10, clave: `csv-${row.identificador_fiscal}`, solicitante: [3, 4, 5].includes(assigned) ? assigned : 3
      });
      counters.invoicesCreated++;
    }
    await db.query(`UPDATE ejecucion_proceso SET fecha_fin=${AHORA}, procesados=$1, fallos=$2, estado=$3 WHERE id=$4`,
      [counters.created, counters.invalid, counters.invalid ? 'COMPLETADA_CON_FALLOS' : 'COMPLETADA', execution.id]);
    await audit(userId(request), 'IMPORTAR_CSV_DEMO', 'cliente', null, counters, db);
  });
  return { ok: true, ...counters };
});

// Restablecer: el registro de auditoría es inalterable (trigger), así que no se vacían tablas:
// se recrea el esquema completo con el script de la E2 y se cargan de nuevo los datos de demostración.
async function restablecerDemo(who) {
  // Se vacía el contenido (la carpeta es un volumen de Docker y no puede borrarse). Si algo falla después,
  // los PDF se vuelven a generar idénticos al descargarlos (mismo contenido, mismo hash).
  const pdfDir = process.env.PDF_DIR || '/app/pdfs';
  for (const entry of await fs.readdir(pdfDir).catch(() => [])) await fs.rm(path.join(pdfDir, entry), { recursive: true, force: true });
  await enTransaccion(pool, async (db) => {
    await crearEsquema(db);
    await cargarDatosDemo(db);
    await audit(who, 'RESTABLECER_DATOS_DEMO', 'sistema', null, { reset: true, automatico: !who }, db);
  });
}

fastify.post('/api/demo/reset', async (request) => {
  await restablecerDemo(userId(request));
  return { ok: true, message: 'Datos demo cargados' };
});

// Demo pública: DEMO_REINICIO_DIARIO=HH:MM (hora de Madrid) restablece los datos una vez al día.
const REINICIO = /^\d{2}:\d{2}$/.test(process.env.DEMO_REINICIO_DIARIO || '') ? process.env.DEMO_REINICIO_DIARIO : null;
if (REINICIO) {
  let ultimoDia = null;
  const formato = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false });
  setInterval(async () => {
    const [dia, hora] = formato.format(new Date()).split(' ');
    if (hora !== REINICIO || ultimoDia === dia) return;
    ultimoDia = dia;
    try { await restablecerDemo(null); fastify.log.info('Datos de demostración restablecidos (reinicio diario)'); }
    catch (error) { fastify.log.error({ err: error }, 'Falló el reinicio diario de la demo'); }
  }, 30 * 1000).unref();
}

await initializeDatabase();
await servicioAcceso.preparar();
await fastify.listen({ host: '0.0.0.0', port: Number(process.env.PORT || 3003) });
