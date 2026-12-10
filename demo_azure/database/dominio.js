// Reglas de negocio compartidas por la API (index.js) y los datos de demostración (seed.js).
// Todo se escribe sobre el script físico actualizado en la Entrega 3 (script.sql, con las decisiones del cliente):
// enumerados en MAYÚSCULAS, fechas TIMESTAMP en UTC y las restricciones/triggers del script
// (factura emitida inalterable, auditoría inalterable, un responsable por cliente, etc.).
import fs from 'node:fs/promises';
import path from 'node:path';
import { canalCorreo, rellenarPlantilla } from './correo.js';
import crypto from 'node:crypto';
import pg from 'pg';
import PDFDocument from 'pdfkit';

// TIMESTAMP (sin zona) se guarda en UTC: se lee como UTC. DATE se devuelve tal cual (AAAA-MM-DD).
pg.types.setTypeParser(1114, (valor) => new Date(`${valor.replace(' ', 'T')}Z`));
pg.types.setTypeParser(1082, (valor) => valor);

export const AHORA = "(now() AT TIME ZONE 'UTC')";
export const HOY = "((now() AT TIME ZONE 'UTC')::date)";

export class ErrorNegocio extends Error {
  constructor(statusCode, message) { super(message); this.statusCode = statusCode; }
}
const fallo = (statusCode, message) => new ErrorNegocio(statusCode, message);

// ---------------------------------------------------------------- importes en céntimos
const aCentimos = (valor) => Math.round(Number(valor || 0) * 100);
const aImporte = (centimos) => (centimos / 100).toFixed(2);

// Saldo pendiente de una factura (alias f): total − cobros conciliados vigentes
// + rectificativas emitidas (importe negativo) − importe dado de baja.
export const SALDO_SQL = (f = 'f') => `(${f}.total
  - COALESCE((SELECT SUM(cs.importe_aplicado) FROM conciliacion cs WHERE cs.factura_id=${f}.id AND cs.fecha_deshecho IS NULL),0)
  + COALESCE((SELECT SUM(rs.total) FROM factura rs WHERE rs.factura_rectificada_id=${f}.id AND rs.estado_documental IN ('EMITIDA','RECTIFICADA')),0)
  - COALESCE((SELECT bs.importe_dado_de_baja FROM baja_contable bs WHERE bs.factura_id=${f}.id),0))`;

export const ESTADOS_COBRO_ABIERTOS = "('PENDIENTE','VENCIDA','PARCIALMENTE_CONCILIADA')";

// Cartera de un operativo: clientes con asignación vigente propia o delegada (delegación vigente).
export const CARTERA_SQL = (param) => `(SELECT ac.cliente_id FROM asignacion_cliente ac
    WHERE ac.desde <= ${HOY} AND (ac.hasta IS NULL OR ac.hasta > ${HOY})
      AND (ac.usuario_id=${param} OR ac.usuario_id IN (
        SELECT d.origen_id FROM delegacion d WHERE d.suplente_id=${param} AND d.desde <= ${HOY} AND d.caducidad >= ${HOY})))`;

// ---------------------------------------------------------------- transacciones
export async function enTransaccion(pool, trabajo) {
  const db = await pool.connect();
  try {
    await db.query('BEGIN');
    const resultado = await trabajo(db);
    await db.query('COMMIT');
    return resultado;
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
  }
}

// ---------------------------------------------------------------- configuración (área 10)
// configuracion_global agrupa entradas; cada entrada_configuracion tiene vigencia sin solapes.
export async function leerConfiguracion(db, clave, porDefecto = null) {
  const r = await db.query(`SELECT valor FROM entrada_configuracion
    WHERE clave=$1 AND fecha_vigencia_desde <= ${HOY} AND (fecha_vigencia_hasta IS NULL OR fecha_vigencia_hasta > ${HOY})
    ORDER BY fecha_vigencia_desde DESC LIMIT 1`, [clave]);
  return r.rows[0]?.valor ?? porDefecto;
}

export async function guardarConfiguracion(db, clave, valor, usuarioId) {
  const actual = await db.query(`SELECT * FROM entrada_configuracion
    WHERE clave=$1 AND fecha_vigencia_desde <= ${HOY} AND (fecha_vigencia_hasta IS NULL OR fecha_vigencia_hasta > ${HOY})
    ORDER BY fecha_vigencia_desde DESC LIMIT 1`, [clave]);
  const entrada = actual.rows[0];
  if (!entrada) throw fallo(404, `La clave de configuración ${clave} no existe`);
  const hoy = (await db.query(`SELECT ${HOY}::text AS hoy`)).rows[0].hoy;
  if (entrada.fecha_vigencia_desde === hoy) {
    // La entrada empezó hoy: se corrige en el mismo tramo de vigencia.
    await db.query(`UPDATE entrada_configuracion SET valor=$1, validada=true, modificado_por=$2, modificado_en=${AHORA} WHERE id=$3`,
      [String(valor), usuarioId || null, entrada.id]);
  } else {
    // Se cierra la vigencia actual y se abre una nueva desde hoy (historial de valores).
    await db.query(`UPDATE entrada_configuracion SET fecha_vigencia_hasta=${HOY}, modificado_por=$1, modificado_en=${AHORA} WHERE id=$2`,
      [usuarioId || null, entrada.id]);
    await db.query(`INSERT INTO entrada_configuracion(configuracion_global_id,clave,valor,tipo_dato,descripcion,validada,fecha_vigencia_desde,creado_por)
      VALUES ($1,$2,$3,$4,$5,true,${HOY},$6)`,
    [entrada.configuracion_global_id, clave, String(valor), entrada.tipo_dato, entrada.descripcion, usuarioId || null]);
  }
}

// ---------------------------------------------------------------- historial de estados
export async function registrarHistorial(db, facturaId, tipo, anterior, nuevo, usuarioId, motivo = null) {
  if (anterior === nuevo) return;
  await db.query(`INSERT INTO historial_estado_factura(factura_id,tipo_estado,estado_anterior,estado_nuevo,fecha,motivo,realizado_por_id)
    VALUES ($1,$2,$3,$4,${AHORA},$5,$6)`, [facturaId, tipo, anterior, nuevo, motivo, usuarioId || null]);
}

// ---------------------------------------------------------------- borradores
async function impuestoPara(db, porcentaje, pais) {
  const r = await db.query('SELECT id FROM impuesto WHERE porcentaje=$1 ORDER BY (pais=$2) DESC, id LIMIT 1', [porcentaje, pais]);
  if (!r.rows.length) throw fallo(422, `No hay un impuesto configurado del ${porcentaje} %`);
  return r.rows[0].id;
}

// Crea una factura en BORRADOR con sus líneas. Las líneas solo se pueden escribir en borrador (trigger),
// por eso el paso a PENDIENTE_APROBACION se hace después.
export async function crearBorrador(db, datos) {
  const { clienteId, lineas, usuarioId, tipo = 'PUNTUAL', motivo = null, descuento = 0,
    modificacionManual = false, facturaRectificadaId = null, recurrente = null, migrada = false } = datos;
  const cliente = (await db.query('SELECT * FROM cliente WHERE id=$1', [clienteId])).rows[0];
  if (!cliente) throw fallo(422, 'Cliente no encontrado');
  const entidad = (await db.query('SELECT id FROM entidad_emisora ORDER BY id LIMIT 1')).rows[0];
  if (!entidad) throw fallo(409, 'No hay ninguna entidad emisora configurada');
  const plazo = Number(await leerConfiguracion(db, 'plazo_pago_dias', '30'));

  let base = 0, cuota = 0;
  const preparadas = [];
  for (const linea of lineas) {
    const cantidad = Number(linea.cantidad ?? 1);
    const precio = Number(linea.precio ?? 0);
    const porcentaje = Number(linea.porcentaje ?? 21);
    if (!(cantidad > 0)) throw fallo(422, 'La cantidad de cada línea debe ser mayor que cero');
    const baseLinea = Math.round(cantidad * aCentimos(precio) * (1 - descuento / 100));
    const cuotaLinea = Math.round(baseLinea * porcentaje / 100);
    base += baseLinea; cuota += cuotaLinea;
    preparadas.push({ concepto: String(linea.concepto || 'Concepto').slice(0, 255), cantidad, precio, porcentaje,
      impuestoId: await impuestoPara(db, porcentaje, cliente.pais) });
  }

  const factura = (await db.query(`INSERT INTO factura(tipo,estado_documental,modificacion_manual,moneda,base_imponible,impuestos,total,
      fecha_vencimiento,migrada,periodo_inicio,periodo_fin,prorrateada,motivo,cliente_id,entidad_emisora_id,
      configuracion_recurrente_id,factura_rectificada_id,creado_por)
    VALUES ($1,'BORRADOR',$2,$3,$4,$5,$6,${HOY}+$7::int,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17) RETURNING *`,
  [tipo, modificacionManual, cliente.moneda, aImporte(base), aImporte(cuota), aImporte(base + cuota), plazo, migrada,
    recurrente?.periodoInicio || null, recurrente?.periodoFin || null, recurrente ? Boolean(recurrente.prorrateada) : null,
    tipo === 'RECTIFICATIVA' ? motivo : null, // ck_factura_rectificativa: el motivo solo existe en rectificativas
    clienteId, entidad.id, recurrente?.configuracionId || null, facturaRectificadaId, usuarioId || null])).rows[0];

  for (const linea of preparadas) {
    await db.query(`INSERT INTO linea_factura(factura_id,impuesto_id,concepto,cantidad,precio_unitario,descuento,porcentaje_impuesto,creado_por)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
    [factura.id, linea.impuestoId, linea.concepto, linea.cantidad, linea.precio, descuento, linea.porcentaje, usuarioId || null]);
  }
  await registrarHistorial(db, factura.id, 'DOCUMENTAL', null, 'BORRADOR', usuarioId, motivo);
  return factura;
}

// Pasa un borrador a PENDIENTE_APROBACION y crea la solicitud de excepción (área 4).
export async function solicitarAprobacion(db, factura, tipo, motivo, usuarioId) {
  await db.query(`UPDATE factura SET estado_documental='PENDIENTE_APROBACION', modificado_por=$1, modificado_en=${AHORA} WHERE id=$2`,
    [usuarioId || null, factura.id]);
  await registrarHistorial(db, factura.id, 'DOCUMENTAL', 'BORRADOR', 'PENDIENTE_APROBACION', usuarioId, motivo);
  return (await db.query(`INSERT INTO solicitud_excepcion(tipo,importe,motivo,estado,fecha,factura_id,solicitante_id)
    VALUES ($1,$2,$3,'PENDIENTE',${AHORA},$4,$5) RETURNING *`,
  [tipo, Math.abs(Number(factura.total)), tipo === 'FACTURA_SOBRE_UMBRAL' ? (motivo || null) : (motivo || 'Revisión solicitada'), factura.id, usuarioId])).rows[0];
}

// ---------------------------------------------------------------- PDF inmutable
const fechaES = (valor) => valor ? new Date(`${String(valor).slice(0, 10)}T00:00:00Z`).toLocaleDateString('es-ES', { timeZone: 'UTC' }) : '-';

export async function construirPdf(db, facturaId, datosEmision) {
  const f = (await db.query(`SELECT f.*,c.razon_social,c.identificador_fiscal,c.direccion,c.pais,
      e.razon_social AS emisor, e.datos_fiscales AS emisor_datos, r.numero_factura AS rectifica_numero
    FROM factura f JOIN cliente c ON c.id=f.cliente_id JOIN entidad_emisora e ON e.id=f.entidad_emisora_id
    LEFT JOIN factura r ON r.id=f.factura_rectificada_id WHERE f.id=$1`, [facturaId])).rows[0];
  const factura = { ...f, ...datosEmision };
  const lineas = (await db.query('SELECT * FROM linea_factura WHERE factura_id=$1 ORDER BY id', [facturaId])).rows;
  return await new Promise((resolve, reject) => {
    const partes = [];
    const fijo = new Date('2026-01-01T00:00:00Z'); // metadatos fijos: el mismo contenido produce el mismo hash
    const doc = new PDFDocument({ margin: 50, info: { Title: `Factura ${factura.numero_factura}`, Author: 'Turbine Billing (demo)', CreationDate: fijo, ModDate: fijo } });
    doc.on('data', (parte) => partes.push(parte));
    doc.on('end', () => resolve(Buffer.concat(partes)));
    doc.on('error', reject);
    doc.fontSize(20).text(factura.emisor, { align: 'right' });
    doc.fontSize(8).text(factura.emisor_datos, { align: 'right' });
    doc.moveDown();
    doc.fontSize(16).text(`${factura.tipo === 'RECTIFICATIVA' ? 'Factura rectificativa' : 'Factura'} ${factura.numero_factura}`);
    if (factura.rectifica_numero) doc.fontSize(10).text(`Rectifica la factura ${factura.rectifica_numero}. Motivo: ${factura.motivo}`);
    doc.moveDown();
    doc.fontSize(10);
    doc.text(`Cliente: ${factura.razon_social}`);
    doc.text(`Identificación fiscal: ${factura.identificador_fiscal}`);
    doc.text(`Dirección: ${factura.direccion || 'No registrada'}`);
    doc.text(`País: ${factura.pais || '-'}`);
    doc.text(`Fecha de emisión: ${fechaES(factura.fecha_emision)}`);
    doc.text(`Fecha de vencimiento: ${fechaES(factura.fecha_vencimiento)}`);
    doc.moveDown();
    doc.fontSize(11).text('Concepto', 50);
    doc.moveDown(0.3);
    for (const l of lineas) {
      const importe = Number(l.cantidad) * Number(l.precio_unitario) * (1 - Number(l.descuento) / 100);
      doc.fontSize(9).text(`${l.concepto}  |  Cantidad: ${Number(l.cantidad).toFixed(2)}  |  Precio: ${Number(l.precio_unitario).toFixed(2)}  |  Impuesto: ${Number(l.porcentaje_impuesto).toFixed(2)} %  |  Importe: ${importe.toFixed(2)} ${factura.moneda}`);
      doc.moveDown(0.2);
    }
    doc.moveDown();
    doc.fontSize(10).text(`Base imponible: ${Number(factura.base_imponible).toFixed(2)} ${factura.moneda}`, { align: 'right' });
    doc.text(`Impuestos: ${Number(factura.impuestos).toFixed(2)} ${factura.moneda}`, { align: 'right' });
    doc.moveDown(0.5);
    doc.fontSize(14).text(`TOTAL: ${Number(factura.total).toFixed(2)} ${factura.moneda}`, { align: 'right' });
    doc.moveDown(2);
    doc.fontSize(7).text('Documento generado por una demostración académica (Grupo Bebés, ADA 2026-27). Emisor y datos ficticios.', { align: 'center' });
    doc.end();
  });
}

const directorioPdf = () => process.env.PDF_DIR || '/app/pdfs';
export const sha256 = (buffer) => crypto.createHash('sha256').update(buffer).digest('hex');

// ---------------------------------------------------------------- emisión (área 3)
// Todo lo que fija la emisión (número, serie, periodo, fechas, PDF y su hash) se escribe en un único UPDATE,
// porque desde ese momento el trigger del script impide modificar la factura.
export async function emitirFactura(db, facturaId, usuarioId, { fechaEmision = null, motivo = null } = {}) {
  const f = (await db.query('SELECT * FROM factura WHERE id=$1 FOR UPDATE', [facturaId])).rows[0];
  if (!f) throw fallo(404, 'Factura no encontrada');
  if (!['BORRADOR', 'PENDIENTE_APROBACION'].includes(f.estado_documental)) throw fallo(409, 'La factura ya está emitida');
  const cliente = (await db.query('SELECT * FROM cliente WHERE id=$1', [f.cliente_id])).rows[0];
  if (!cliente.identificador_fiscal || !cliente.direccion) throw fallo(422, 'Faltan datos fiscales imprescindibles del cliente');

  const fecha = fechaEmision || (await db.query(`SELECT ${HOY}::text AS hoy`)).rows[0].hoy;
  const tipoSerie = f.tipo === 'RECTIFICATIVA' ? 'RECTIFICATIVA' : 'ORDINARIA';
  const serie = (await db.query(`SELECT * FROM serie_facturacion WHERE entidad_emisora_id=$1 AND tipo=$2 ORDER BY id LIMIT 1 FOR UPDATE`,
    [f.entidad_emisora_id, tipoSerie])).rows[0];
  if (!serie) throw fallo(409, `No hay una serie ${tipoSerie.toLowerCase()} configurada`);
  const numero = `${serie.prefijo}-${fecha.slice(0, 4)}-${String(serie.siguiente_numero).padStart(5, '0')}`;

  // Periodo contable mensual de la fecha de emisión: se crea abierto si no existe; si está cerrado no se emite.
  let periodo = (await db.query(`SELECT * FROM periodo_contable WHERE tipo='MES' AND $1::date BETWEEN inicio AND fin`, [fecha])).rows[0];
  if (!periodo) {
    periodo = (await db.query(`INSERT INTO periodo_contable(tipo,inicio,fin,estado,creado_por)
      VALUES ('MES', date_trunc('month',$1::date)::date, (date_trunc('month',$1::date)+INTERVAL '1 month -1 day')::date, 'ABIERTO', $2) RETURNING *`,
    [fecha, usuarioId || null])).rows[0];
  }
  if (periodo.estado === 'CERRADO') throw fallo(409, `El periodo contable ${periodo.inicio.slice(0, 7)} está cerrado: no se pueden emitir facturas con esa fecha`);

  const plazo = Number(await leerConfiguracion(db, 'plazo_pago_dias', '30'));
  const vencimiento = (await db.query('SELECT ($1::date + $2::int)::text AS v', [fecha, plazo])).rows[0].v;
  const pdf = await construirPdf(db, facturaId, { numero_factura: numero, fecha_emision: fecha, fecha_vencimiento: vencimiento });
  await fs.mkdir(directorioPdf(), { recursive: true });
  const ruta = path.join(directorioPdf(), `${numero}.pdf`);
  await fs.writeFile(ruta, pdf);

  const sinCobro = f.tipo === 'RECTIFICATIVA' && Number(f.total) < 0;
  const emitida = (await db.query(`UPDATE factura SET estado_documental='EMITIDA', numero_factura=$1, serie_facturacion_id=$2,
      periodo_contable_id=$3, fecha_emision=$4, fecha_vencimiento=$5, estado_cobro=$6, estado_envio='SIN_ENVIAR',
      fecha_emision_programada=NULL, ruta_pdf=$7, hash_pdf=$8, modificado_por=$9, modificado_en=${AHORA}
    WHERE id=$10 RETURNING *`,
  [numero, serie.id, periodo.id, fecha, vencimiento, sinCobro ? null : 'PENDIENTE', ruta, sha256(pdf), usuarioId || null, facturaId])).rows[0];
  await db.query(`UPDATE serie_facturacion SET siguiente_numero=siguiente_numero+1, modificado_por=$1, modificado_en=${AHORA} WHERE id=$2`,
    [usuarioId || null, serie.id]);
  await registrarHistorial(db, facturaId, 'DOCUMENTAL', f.estado_documental, 'EMITIDA', usuarioId, motivo);
  if (!sinCobro) await registrarHistorial(db, facturaId, 'COBRO', null, 'PENDIENTE', usuarioId);
  await registrarHistorial(db, facturaId, 'ENVIO', null, 'SIN_ENVIAR', usuarioId);

  if (f.factura_rectificada_id) {
    // EMITIDA -> RECTIFICADA es la única transición que el trigger permite en una factura emitida.
    const original = (await db.query(`UPDATE factura SET estado_documental='RECTIFICADA', modificado_por=$1, modificado_en=${AHORA}
      WHERE id=$2 AND estado_documental='EMITIDA' RETURNING id`, [usuarioId || null, f.factura_rectificada_id])).rows[0];
    if (original) await registrarHistorial(db, original.id, 'DOCUMENTAL', 'EMITIDA', 'RECTIFICADA', usuarioId, `Rectificada por ${numero}`);
    await recalcularCobro(db, f.factura_rectificada_id, usuarioId);
  }
  return emitida;
}

// Comprueba (y si falta, recrea) el PDF guardado: debe coincidir con el hash fijado en la emisión.
export async function pdfVerificado(db, factura) {
  if (!factura.ruta_pdf || !factura.hash_pdf) throw fallo(409, 'La factura no tiene PDF registrado');
  let buffer = null;
  try { buffer = await fs.readFile(factura.ruta_pdf); } catch { /* se intenta recrear */ }
  if (!buffer) {
    buffer = await construirPdf(db, factura.id, {});
    if (sha256(buffer) !== factura.hash_pdf) throw fallo(409, 'El PDF emitido no está disponible y no puede reproducirse con el mismo contenido');
    await fs.mkdir(path.dirname(factura.ruta_pdf), { recursive: true });
    await fs.writeFile(factura.ruta_pdf, buffer);
  }
  return { buffer, hashCalculado: sha256(buffer) };
}

// ---------------------------------------------------------------- cobros (área 6)
// Recalcula estado_cobro a partir del saldo (no toca facturas anuladas/incobrables ni rectificativas negativas).
export async function recalcularCobro(db, facturaId, usuarioId, motivo = null) {
  const f = (await db.query(`SELECT f.id,f.estado_cobro,f.fecha_vencimiento < ${HOY} AS vencida, ${SALDO_SQL('f')} AS saldo,
      COALESCE((SELECT SUM(importe_aplicado) FROM conciliacion WHERE factura_id=f.id AND fecha_deshecho IS NULL),0) AS aplicado
    FROM factura f WHERE f.id=$1`, [facturaId])).rows[0];
  if (!f || !f.estado_cobro || ['ANULADA', 'INCOBRABLE'].includes(f.estado_cobro)) return f?.estado_cobro || null;
  const saldo = Number(f.saldo), aplicado = Number(f.aplicado);
  const nuevo = saldo <= 0 ? 'PAGADA' : aplicado > 0 ? 'PARCIALMENTE_CONCILIADA' : f.vencida ? 'VENCIDA' : 'PENDIENTE';
  if (nuevo !== f.estado_cobro) {
    await db.query(`UPDATE factura SET estado_cobro=$1, modificado_por=$2, modificado_en=${AHORA} WHERE id=$3`, [nuevo, usuarioId || null, facturaId]);
    await registrarHistorial(db, facturaId, 'COBRO', f.estado_cobro, nuevo, usuarioId, motivo);
  }
  return nuevo;
}

// Registra un movimiento de cobro y lo concilia con la factura. Idempotente por (origen, id_externo).
// Si el importe supera el saldo, solo se aplica el saldo y el resto queda sin aplicar (cobro excesivo, A-28).
export async function registrarCobro(db, facturaId, { importe, idExterno, usuarioId, origen = 'PASARELA', fecha = null, referencia = null, cuentaOrigen = null }) {
  // Primero se bloquea la factura y DESPUÉS se calcula el saldo: si el saldo se calculara en la misma consulta del bloqueo,
  // un pago que estuviera esperando usaría una foto anterior a los pagos que acaban de entrar (lo detectaron las pruebas de concurrencia).
  if (!(await db.query('SELECT id FROM factura WHERE id=$1 FOR UPDATE', [facturaId])).rows.length) throw fallo(404, 'Factura no encontrada');
  const repetido = (await db.query('SELECT id FROM movimiento_cobro WHERE origen=$1 AND id_externo=$2', [origen, idExterno])).rows[0];
  if (repetido) return { duplicado: true, movimientoId: repetido.id };
  const f = (await db.query(`SELECT f.*, ${SALDO_SQL('f')} AS saldo FROM factura f WHERE f.id=$1`, [facturaId])).rows[0];
  if (!['EMITIDA', 'RECTIFICADA'].includes(f.estado_documental) || !f.estado_cobro) throw fallo(409, 'Solo se puede cobrar una factura emitida');
  if (['ANULADA', 'INCOBRABLE'].includes(f.estado_cobro)) throw fallo(409, 'La factura está dada de baja contablemente');
  const recibido = aCentimos(importe > 0 ? importe : f.saldo);
  if (!(recibido > 0)) throw fallo(409, 'La factura no tiene saldo pendiente');
  const saldo = Math.max(aCentimos(f.saldo), 0);
  const aplicado = Math.min(recibido, saldo);
  const exceso = recibido - aplicado;

  // Medio de pago del que viene el dinero (Q-12, RB-40): a él se devolvería lo cobrado de más.
  // Proveedores simulados: el cargo de la pasarela o una cuenta ficticia del ordenante.
  const cuenta = cuentaOrigen || (origen === 'PASARELA' ? `ch_demo_${idExterno}` : `ES00 0000 DEMO ${String(idExterno).slice(-8)}`);
  const movimiento = (await db.query(`INSERT INTO movimiento_cobro(origen,id_externo,cuenta_origen,referencia,importe,moneda,fecha_movimiento,
      datos_confirmacion,en_revision,motivo_revision,creado_por)
    VALUES ($1,$2,$3,$4,$5,$6,COALESCE($7::timestamp,${AHORA}),$8,$9,$10,$11) RETURNING *`,
  [origen, idExterno, cuenta, referencia || f.numero_factura, aImporte(recibido), f.moneda, fecha,
    JSON.stringify({ simulado: true, factura: f.numero_factura }), exceso > 0,
    exceso > 0 ? `Cobro superior al saldo: ${aImporte(exceso)} ${f.moneda} sin aplicar (A-28)` : null, usuarioId || null])).rows[0];
  if (aplicado > 0) {
    await db.query(`INSERT INTO conciliacion(movimiento_cobro_id,factura_id,importe_aplicado,fecha,realizado_por_id,creado_por)
      VALUES ($1,$2,$3,${AHORA},$4,$4)`, [movimiento.id, facturaId, aImporte(aplicado), usuarioId || null]);
  }
  if (exceso > 0 && !f.cobro_excesivo) {
    await db.query(`UPDATE factura SET cobro_excesivo=true, modificado_por=$1, modificado_en=${AHORA} WHERE id=$2`, [usuarioId || null, facturaId]);
  }
  const estado = await recalcularCobro(db, facturaId, usuarioId, `Movimiento ${origen} ${idExterno}`);
  return { duplicado: false, movimientoId: movimiento.id, estado, aplicado: Number(aImporte(aplicado)), exceso: Number(aImporte(exceso)) };
}

// Lo que queda sin aplicar de un movimiento: importe − conciliaciones vigentes − devoluciones no fallidas.
export const SIN_APLICAR_SQL = (alias) => `${alias}.importe
  - COALESCE((SELECT SUM(x.importe_aplicado) FROM conciliacion x WHERE x.movimiento_cobro_id=${alias}.id AND x.fecha_deshecho IS NULL),0)
  - COALESCE((SELECT SUM(d.importe) FROM devolucion d WHERE d.movimiento_cobro_id=${alias}.id AND d.estado <> 'FALLIDA'),0)`;

// Devuelve lo cobrado de más (CU-35 FA-3, Q-12, RB-40). Siempre por el mismo medio de pago y a la misma cuenta del
// movimiento: la devolución no guarda cuenta propia. El proveedor está simulado: con simularFallo la devolución queda
// FALLIDA (el importe vuelve a estar sin aplicar) y se avisa a los administradores.
export async function devolverExcedente(db, movimientoId, { importe, motivo, usuarioId, simularFallo = false }) {
  const m = (await db.query('SELECT * FROM movimiento_cobro WHERE id=$1 FOR UPDATE', [movimientoId])).rows[0];
  if (!m) throw fallo(404, 'Movimiento no encontrado');
  if (!String(motivo || '').trim()) throw fallo(422, 'El motivo de la devolución es obligatorio');
  const libre = aCentimos((await db.query(`SELECT ${SIN_APLICAR_SQL('mc')} AS libre FROM movimiento_cobro mc WHERE mc.id=$1`, [movimientoId])).rows[0].libre);
  const pedido = importe > 0 ? aCentimos(importe) : libre;
  if (!(pedido > 0)) throw fallo(409, 'El movimiento no tiene importe sin aplicar que devolver');
  if (pedido > libre) throw fallo(422, 'La devolución supera lo que queda sin aplicar del cobro');
  const d = (await db.query(`INSERT INTO devolucion(movimiento_cobro_id,importe,moneda,motivo,creado_por)
    VALUES ($1,$2,$3,$4,$5) RETURNING *`, [m.id, aImporte(pedido), m.moneda, String(motivo).trim(), usuarioId || null])).rows[0];
  let estado;
  if (simularFallo) {
    estado = 'FALLIDA';
    await db.query(`UPDATE devolucion SET estado='FALLIDA', motivo_fallo=$1, modificado_por=$2, modificado_en=${AHORA} WHERE id=$3`,
      ['El proveedor rechazó la devolución (simulado)', usuarioId || null, d.id]);
    await db.query(`INSERT INTO notificacion(tipo,prioridad,titulo,mensaje,usuario_destino_id,creado_por)
      VALUES ('REVISION_PENDIENTE','ALTA','Devolución fallida',$1,NULL,$2)`,
    [`No se pudo devolver ${aImporte(pedido)} ${m.moneda} del movimiento ${m.id_externo}. El importe vuelve a estar sin aplicar.`, usuarioId || null]);
  } else {
    estado = 'EJECUTADA';
    const idExterno = `${m.origen === 'PASARELA' ? 're' : 'tr'}_demo_${d.id}`;
    await db.query(`UPDATE devolucion SET estado='EJECUTADA', id_externo=$1, fecha_ejecucion=${AHORA}, modificado_por=$2, modificado_en=${AHORA} WHERE id=$3`,
      [idExterno, usuarioId || null, d.id]);
    if (m.en_revision && pedido >= libre) {
      await db.query(`UPDATE movimiento_cobro SET en_revision=false, motivo_revision=NULL, modificado_por=$1, modificado_en=${AHORA} WHERE id=$2`, [usuarioId || null, m.id]);
    }
  }
  return { devolucionId: d.id, estado, importe: Number(aImporte(pedido)), origen: m.origen, cuentaDestino: m.cuenta_origen };
}

// ---------------------------------------------------------------- relación comercial (área 2)
export async function relacionVigente(db, clienteId) {
  return (await db.query(`SELECT * FROM relacion_comercial WHERE cliente_id=$1 AND fecha_baja IS NULL ORDER BY fecha_inicio DESC LIMIT 1`, [clienteId])).rows[0] || null;
}

// Estado del cliente: el script no lo guarda (se deriva de la relación comercial y sus pausas).
export const ESTADO_CLIENTE_SQL = (c = 'c') => `(SELECT CASE
    WHEN r.id IS NULL THEN 'SIN_RELACION'
    WHEN r.fecha_baja IS NOT NULL THEN CASE WHEN r.fecha_baja >= ${HOY} THEN 'BAJA_SOLICITADA' ELSE 'BAJA_EFECTIVA' END
    WHEN EXISTS (SELECT 1 FROM pausa p WHERE p.relacion_comercial_id=r.id AND p.fecha_reactivacion IS NULL) THEN 'PAUSADO'
    WHEN r.fecha_inicio > ${HOY} THEN 'PENDIENTE_ACTIVACION'
    ELSE 'ACTIVO' END
  FROM (SELECT NULL::bigint AS id) dummy
  LEFT JOIN LATERAL (SELECT * FROM relacion_comercial rr WHERE rr.cliente_id=${c}.id
    ORDER BY (rr.fecha_baja IS NULL) DESC, rr.fecha_inicio DESC LIMIT 1) r ON true)`;

export const ETIQUETA_RANGO_SQL = (rt = 'rt') => `(CASE WHEN ${rt}.facturacion_hasta IS NULL
    THEN 'Facturación desde ' || replace(to_char(${rt}.facturacion_desde,'FM999,999,990'),',','.') || ' €'
    ELSE 'Facturación ' || replace(to_char(${rt}.facturacion_desde,'FM999,999,990'),',','.') || ' – ' || replace(to_char(${rt}.facturacion_hasta,'FM999,999,990'),',','.') || ' €' END)`;

// Importe mensual vigente de una configuración recurrente: último tramo con desde <= fecha.
export async function importeRecurrente(db, configuracionId, fecha) {
  const r = await db.query(`SELECT importe FROM tramo_importe WHERE configuracion_recurrente_id=$1 AND desde <= $2::date
    ORDER BY desde DESC LIMIT 1`, [configuracionId, fecha]);
  return r.rows[0] ? Number(r.rows[0].importe) : null;
}

// Genera las facturas recurrentes de un mes (AAAA-MM) y las emite. uq_factura_mes impide duplicados.
export async function generarRecurrentes(db, periodo, usuarioId) {
  const inicioMes = `${periodo}-01`;
  const finMes = (await db.query(`SELECT (date_trunc('month',$1::date)+INTERVAL '1 month -1 day')::date::text AS fin`, [inicioMes])).rows[0].fin;
  const configuraciones = (await db.query(`SELECT cr.*, r.cliente_id, r.fecha_inicio AS relacion_inicio, rt.precio_mensual
    FROM configuracion_recurrente cr
    JOIN relacion_comercial r ON r.id=cr.relacion_comercial_id
    JOIN rango_tarifa rt ON rt.id=r.rango_tarifa_id
    WHERE cr.fecha_activacion <= $2::date AND (cr.fecha_fin IS NULL OR cr.fecha_fin >= $1::date)
      AND (r.fecha_baja IS NULL OR r.fecha_baja > $1::date) AND r.fecha_inicio <= $2::date
      AND NOT EXISTS (SELECT 1 FROM periodo_pausa pp WHERE pp.configuracion_recurrente_id=cr.id
        AND pp.desde <= $1::date AND (pp.hasta IS NULL OR pp.hasta > $2::date))
      AND NOT EXISTS (SELECT 1 FROM factura f WHERE f.configuracion_recurrente_id=cr.id AND f.periodo_inicio >= $1::date AND f.periodo_inicio <= $2::date)`,
  [inicioMes, finMes])).rows;
  let creadas = 0, omitidas = 0, fallos = 0;
  const detalles = [];
  for (const cr of configuraciones) {
    const inicio = cr.relacion_inicio > inicioMes ? cr.relacion_inicio : inicioMes;
    const prorratear = inicio !== inicioMes;
    if (prorratear && cr.excepcion_sin_prorrateo) { omitidas++; continue; }
    const mensual = (await importeRecurrente(db, cr.id, finMes)) ?? Number(cr.precio_mensual);
    const diasMes = Number(finMes.slice(8, 10));
    const dias = diasMes - Number(inicio.slice(8, 10)) + 1;
    const importe = prorratear ? Math.round(mensual * dias / diasMes * 100) / 100 : mensual;
    try {
      await db.query('SAVEPOINT recurrente');
      const borrador = await crearBorrador(db, {
        clienteId: cr.cliente_id, usuarioId, tipo: 'RECURRENTE',
        lineas: [{ concepto: prorratear ? `Mensualidad ${periodo} prorrateada (${dias}/${diasMes} días)` : `Mensualidad ${periodo}`, cantidad: 1, precio: importe, porcentaje: 21 }],
        recurrente: { configuracionId: cr.id, periodoInicio: inicio, periodoFin: finMes, prorrateada: prorratear }
      });
      await emitirFactura(db, borrador.id, usuarioId);
      await db.query('RELEASE SAVEPOINT recurrente');
      creadas++;
    } catch (error) {
      await db.query('ROLLBACK TO SAVEPOINT recurrente');
      fallos++;
      detalles.push({ entidad: `configuracion_recurrente ${cr.id}`, motivo: error.message });
    }
  }
  return { creadas, omitidas, fallos, detalles, periodo };
}

// ---------------------------------------------------------------- mensajes (área 5)
export async function enviarFactura(db, facturaId, usuarioId, { tipo = 'FACTURA', fallo: simularFallo = false } = {}) {
  const f = (await db.query('SELECT * FROM factura WHERE id=$1', [facturaId])).rows[0];
  if (!f) throw fallo(404, 'Factura no encontrada');
  if (!['EMITIDA', 'RECTIFICADA'].includes(f.estado_documental)) throw fallo(409, 'Solo se puede enviar una factura emitida');
  const contacto = (await db.query('SELECT * FROM contacto WHERE cliente_id=$1 AND es_contacto_facturacion ORDER BY id LIMIT 1', [f.cliente_id])).rows[0];
  if (!contacto) throw fallo(422, 'El cliente no tiene contacto de facturación');
  const plantilla = (await db.query(`SELECT * FROM plantilla_comunicacion WHERE tipo=$1 AND activa ORDER BY (idioma=$2) DESC, (idioma='es') DESC LIMIT 1`,
    [tipo, contacto.idioma])).rows[0];
  if (!plantilla) throw fallo(409, 'No hay plantilla de comunicación activa');
  const canal = contacto.canal_preferido === 'WHATSAPP' && (await db.query(`SELECT 1 FROM consentimiento_canal WHERE contacto_id=$1 AND canal='WHATSAPP' AND otorgado`, [contacto.id])).rows.length ? 'WHATSAPP' : 'EMAIL';

  // Envío por el canal (PD-03): el correo sale por SendGrid si está configurado (Q-05); WhatsApp se simula.
  let resultado;
  if (simularFallo) resultado = { ok: false, real: false, motivo: 'Buzón no disponible (simulado)' };
  else if (canal === 'EMAIL' && contacto.email) {
    const valores = {
      numero_factura: f.numero_factura, contacto: contacto.nombre,
      importe: `${Number(f.total).toFixed(2)} ${f.moneda}`,
      fecha_vencimiento: f.fecha_vencimiento ? new Date(f.fecha_vencimiento).toISOString().slice(0, 10) : '-'
    };
    let adjunto = null;
    if (tipo === 'FACTURA') {
      try { adjunto = { nombre: `${f.numero_factura}.pdf`, contenido: (await pdfVerificado(db, f)).buffer }; } catch { /* se envía sin adjunto */ }
    }
    resultado = await canalCorreo().enviar({ para: contacto.email, nombre: contacto.nombre,
      asunto: rellenarPlantilla(plantilla.asunto, valores), texto: rellenarPlantilla(plantilla.cuerpo, valores), adjunto });
  } else resultado = { ok: true, real: false, nota: canal === 'WHATSAPP' ? 'WhatsApp simulado' : 'Contacto sin correo: envío simulado' };

  const mensaje = (await db.query(`INSERT INTO mensaje(factura_id,contacto_id,plantilla_comunicacion_id,canal,estado_entrega,intentos,fecha_envio,motivo_fallo,creado_por)
    VALUES ($1,$2,$3,$4,$5,1,${AHORA},$6,$7) RETURNING *`,
  [facturaId, contacto.id, plantilla.id, canal, resultado.ok ? 'ENVIADO' : 'FALLIDO', resultado.ok ? null : resultado.motivo, usuarioId || null])).rows[0];
  if (tipo === 'FACTURA') {
    const envio = resultado.ok ? 'ENVIADA' : 'FALLO_ENVIO';
    if (f.estado_envio !== envio) {
      await db.query(`UPDATE factura SET estado_envio=$1, modificado_por=$2, modificado_en=${AHORA} WHERE id=$3`, [envio, usuarioId || null, facturaId]);
      await registrarHistorial(db, facturaId, 'ENVIO', f.estado_envio, envio, usuarioId);
    }
    // CU-28: un envío fallido abre una incidencia para el responsable del cliente y avisa.
    if (!resultado.ok) {
      const responsable = (await db.query(`SELECT usuario_id FROM asignacion_cliente WHERE cliente_id=$1 AND (hasta IS NULL OR hasta > ${HOY}) LIMIT 1`, [f.cliente_id])).rows[0];
      await db.query(`INSERT INTO incidencia(tipo,prioridad,descripcion,cliente_id,factura_id,responsable_id,creado_por) VALUES ('ENVIO','ALTA',$1,$2,$3,$4,$5)`,
        [`No se pudo enviar la factura ${f.numero_factura}: ${resultado.motivo}`.slice(0, 1000), f.cliente_id, facturaId, responsable?.usuario_id || null, usuarioId || null]);
      await db.query(`INSERT INTO notificacion(tipo,prioridad,titulo,mensaje,usuario_destino_id,cliente_id,factura_id,creado_por)
        VALUES ('ALERTA_INCIDENCIA_ENVIO','ALTA','Envío fallido',$1,$2,$3,$4,$5)`,
      [`La factura ${f.numero_factura} no se pudo enviar: ${resultado.motivo}`, responsable?.usuario_id || null, f.cliente_id, facturaId, usuarioId || null]);
    }
  }
  return { ...mensaje, real: resultado.real, nota: resultado.nota || null, motivo: resultado.motivo || null, id_externo: resultado.idExterno || null, destino: resultado.destino || null };
}

// ---------------------------------------------------------------- asignaciones (área 9)
// Un único responsable por cliente en cada momento (EXCLUDE del script). Cerrar una asignación que empezó hoy
// dejaría un rango vacío (hasta > desde), así que en ese caso se elimina.
export async function cerrarAsignacion(db, asignacionId) {
  const a = (await db.query(`SELECT id, desde >= ${HOY} AS de_hoy FROM asignacion_cliente WHERE id=$1`, [asignacionId])).rows[0];
  if (!a) return;
  if (a.de_hoy) await db.query('DELETE FROM asignacion_cliente WHERE id=$1', [asignacionId]);
  else await db.query(`UPDATE asignacion_cliente SET hasta=${HOY}, modificado_en=${AHORA} WHERE id=$1`, [asignacionId]);
}

export async function asignarCliente(db, clienteId, usuarioId, realizadoPor) {
  const vigentes = (await db.query(`SELECT * FROM asignacion_cliente WHERE cliente_id=$1 AND (hasta IS NULL OR hasta > ${HOY})`, [clienteId])).rows;
  if (vigentes.some((a) => Number(a.usuario_id) === Number(usuarioId))) return;
  for (const a of vigentes) await cerrarAsignacion(db, a.id);
  await db.query(`INSERT INTO asignacion_cliente(usuario_id,cliente_id,desde,creado_por) VALUES ($1,$2,${HOY},$3)`, [usuarioId, clienteId, realizadoPor || null]);
}

// ---------------------------------------------------------------- cambio de rol, cesión y reasignación (área 9; Q-10, Q-11, Q-13)
const TAREAS_ABIERTAS = "('PENDIENTE','EN_PROCESO')";
const INCIDENCIAS_ABIERTAS = "('ABIERTA','EN_PROCESO')";

// Lo que un usuario tiene a su nombre sin cerrar (RB-42): tareas, incidencias y clientes asignados.
export const PENDIENTES_USUARIO_SQL = (u = 'u') => `
  (SELECT count(*) FROM tarea t WHERE t.responsable_id=${u}.id AND t.estado IN ${TAREAS_ABIERTAS})::int AS tareas_abiertas,
  (SELECT count(*) FROM incidencia i WHERE i.responsable_id=${u}.id AND i.estado IN ${INCIDENCIAS_ABIERTAS})::int AS incidencias_abiertas,
  (SELECT count(*) FROM asignacion_cliente ac WHERE ac.usuario_id=${u}.id AND (ac.hasta IS NULL OR ac.hasta > ${HOY}))::int AS clientes_asignados`;

export async function pendientesDeUsuario(db, usuarioId) {
  return (await db.query(`SELECT ${PENDIENTES_USUARIO_SQL('u')} FROM usuario u WHERE u.id=$1`, [usuarioId])).rows[0];
}

// RB-42: no cambia de rol con tareas o incidencias abiertas, ni sube de Usuario operativo con clientes.
export async function comprobarCambioRol(db, usuario, nuevoRol) {
  const p = await pendientesDeUsuario(db, usuario.id);
  const falta = [];
  if (p.tareas_abiertas) falta.push(`${p.tareas_abiertas} tarea(s) abierta(s)`);
  if (p.incidencias_abiertas) falta.push(`${p.incidencias_abiertas} incidencia(s) abierta(s)`);
  if (usuario.rol === 'OPERATIVO' && nuevoRol !== 'OPERATIVO' && p.clientes_asignados) falta.push(`${p.clientes_asignados} cliente(s) asignado(s)`);
  if (falta.length) throw fallo(409, `${usuario.nombre} tiene ${falta.join(', ')}: ciérralas o reasígnalas antes de cambiar su rol (RB-42)`);
}

export const DESTINOS_CESION = ['USUARIO_OPERATIVO', 'ADMINISTRADOR', 'DEJAR_APLICACION'];

// CU-49 FA-2: el Superadministrador cede su rol a un Administrador y elige qué hace él después.
// Todo en la misma transacción; al final se comprueba que queda exactamente uno (RB-39).
export async function cederSuperadministracion(db, superId, nuevoId, destino) {
  if (!DESTINOS_CESION.includes(destino)) throw fallo(422, 'Elige qué haces tras la cesión: Usuario operativo, Administrador o dejar la aplicación');
  if (Number(superId) === Number(nuevoId)) throw fallo(422, 'Elige a otro usuario');
  const filas = (await db.query('SELECT id,nombre,rol,activo FROM usuario WHERE id = ANY($1::bigint[]) ORDER BY id FOR UPDATE', [[superId, nuevoId]])).rows;
  const yo = filas.find((u) => Number(u.id) === Number(superId)), nuevo = filas.find((u) => Number(u.id) === Number(nuevoId));
  if (!yo || yo.rol !== 'SUPERADMINISTRADOR' || !yo.activo) throw fallo(403, 'Solo el Superadministrador puede ceder su rol');
  if (!nuevo) throw fallo(404, 'Usuario no encontrado');
  if (nuevo.rol !== 'ADMINISTRADOR' || !nuevo.activo) throw fallo(422, 'El rol solo se cede a un Administrador activo');
  await comprobarCambioRol(db, nuevo, 'SUPERADMINISTRADOR');
  await comprobarCambioRol(db, yo, destino === 'USUARIO_OPERATIVO' ? 'OPERATIVO' : 'ADMINISTRADOR');
  await db.query(`UPDATE usuario SET rol='SUPERADMINISTRADOR', modificado_por=$1, modificado_en=${AHORA} WHERE id=$2`, [superId, nuevoId]);
  if (destino === 'DEJAR_APLICACION') {
    // La cuenta se desactiva, no se borra; queda como Administrador desactivado y sin sesiones abiertas.
    await db.query(`UPDATE usuario SET rol='ADMINISTRADOR', activo=false, modificado_por=$1, modificado_en=${AHORA} WHERE id=$1`, [superId]);
    await db.query(`UPDATE sesion SET cerrada_en=${AHORA} WHERE usuario_id=$1 AND cerrada_en IS NULL`, [superId]);
  } else {
    await db.query(`UPDATE usuario SET rol=$2, modificado_por=$1, modificado_en=${AHORA} WHERE id=$1`, [superId, destino === 'USUARIO_OPERATIVO' ? 'OPERATIVO' : 'ADMINISTRADOR']);
  }
  await db.query('SET CONSTRAINTS ex_un_superadministrador IMMEDIATE');
  await db.query(`INSERT INTO notificacion(tipo,prioridad,titulo,mensaje,usuario_destino_id,creado_por)
    VALUES ('SOLICITUD_RESUELTA','ALTA','Ahora eres el Superadministrador',$1,$2,$3)`,
  [`${yo.nombre} te ha cedido el rol de Superadministrador.`, nuevoId, superId]);
  return { anterior: { id: Number(yo.id), nombre: yo.nombre }, nuevo: { id: Number(nuevo.id), nombre: nuevo.nombre }, destino };
}

// Clientes que ahora tiene asignados un usuario (para pedir que pase toda su cartera a otro).
export async function clientesDe(db, usuarioId) {
  return (await db.query(`SELECT cliente_id FROM asignacion_cliente WHERE usuario_id=$1 AND (hasta IS NULL OR hasta > ${HOY}) ORDER BY cliente_id`, [usuarioId])).rows.map((r) => Number(r.cliente_id));
}

// Pasa los clientes al nuevo responsable, con sus tareas e incidencias abiertas, y avisa de a quién pasan (RB-42).
async function aplicarReasignacion(db, clientes, nuevoId, realizadoPor) {
  const anteriores = (await db.query(`SELECT ac.usuario_id, u.nombre, count(*)::int AS n FROM asignacion_cliente ac JOIN usuario u ON u.id=ac.usuario_id
    WHERE ac.cliente_id = ANY($1::bigint[]) AND (ac.hasta IS NULL OR ac.hasta > ${HOY}) AND ac.usuario_id<>$2 GROUP BY ac.usuario_id, u.nombre`, [clientes, nuevoId])).rows;
  for (const c of clientes) await asignarCliente(db, c, nuevoId, realizadoPor);
  await db.query(`UPDATE tarea SET responsable_id=$1, modificado_por=$2, modificado_en=${AHORA}
    WHERE cliente_id = ANY($3::bigint[]) AND estado IN ${TAREAS_ABIERTAS} AND responsable_id IS DISTINCT FROM $1`, [nuevoId, realizadoPor, clientes]);
  await db.query(`UPDATE incidencia SET responsable_id=$1, modificado_por=$2, modificado_en=${AHORA}
    WHERE cliente_id = ANY($3::bigint[]) AND estado IN ${INCIDENCIAS_ABIERTAS} AND responsable_id IS NOT NULL AND responsable_id<>$1`, [nuevoId, realizadoPor, clientes]);
  const nuevo = (await db.query('SELECT nombre FROM usuario WHERE id=$1', [nuevoId])).rows[0];
  await db.query(`INSERT INTO notificacion(tipo,prioridad,titulo,mensaje,usuario_destino_id,creado_por)
    VALUES ('TAREA_ASIGNADA','MEDIA','Clientes reasignados',$1,$2,$3)`,
  [`Te han asignado ${clientes.length} cliente(s), con sus tareas e incidencias abiertas.`, nuevoId, realizadoPor]);
  for (const a of anteriores) {
    await db.query(`INSERT INTO notificacion(tipo,prioridad,titulo,mensaje,usuario_destino_id,creado_por)
      VALUES ('SOLICITUD_RESUELTA','MEDIA','Tus clientes cambian de responsable',$1,$2,$3)`,
    [`${a.n} de tus clientes pasan a ${nuevo.nombre}.`, a.usuario_id, realizadoPor]);
  }
}

// CU-50 FA-1 (Q-10, RB-41): un Administrador pide reasignar clientes que ya tienen responsable; la aprueba otro.
// Lo que pide el Superadministrador no necesita aprobación (Q-11): se aplica directamente y queda en la auditoría.
export async function solicitarReasignacion(db, { solicitanteId, clientes, nuevoResponsableId, motivo }) {
  const ids = [...new Set((clientes || []).map(Number).filter((n) => n > 0))];
  if (!ids.length) throw fallo(422, 'No hay clientes que reasignar');
  if (!String(motivo || '').trim()) throw fallo(422, 'Indica el motivo de la reasignación');
  const solicitante = (await db.query('SELECT id,rol FROM usuario WHERE id=$1', [solicitanteId])).rows[0];
  if (!solicitante || !['ADMINISTRADOR', 'SUPERADMINISTRADOR'].includes(solicitante.rol)) throw fallo(403, 'Solo un Administrador puede pedir una reasignación');
  if (!(await db.query("SELECT 1 FROM usuario WHERE id=$1 AND rol='OPERATIVO' AND activo", [nuevoResponsableId])).rows.length) {
    throw fallo(422, 'El nuevo responsable debe ser un Usuario operativo activo');
  }
  if ((await db.query('SELECT count(*)::int AS n FROM cliente WHERE id = ANY($1::bigint[])', [ids])).rows[0].n !== ids.length) throw fallo(404, 'Cliente no encontrado');
  // Una sola petición pendiente por cliente.
  const ocupados = (await db.query(`SELECT DISTINCT c.razon_social FROM peticion_reasignacion_cliente pc
    JOIN peticion_reasignacion p ON p.id=pc.peticion_reasignacion_id JOIN cliente c ON c.id=pc.cliente_id
    WHERE p.estado='PENDIENTE' AND pc.cliente_id = ANY($1::bigint[])`, [ids])).rows;
  if (ocupados.length) throw fallo(409, `Ya hay una reasignación pendiente para ${ocupados.map((o) => o.razon_social).join(', ')}`);
  if (solicitante.rol === 'SUPERADMINISTRADOR') {
    await aplicarReasignacion(db, ids, nuevoResponsableId, solicitanteId);
    return { estado: 'APLICADA', clientes: ids.length };
  }
  const p = (await db.query(`INSERT INTO peticion_reasignacion(solicitante_id,nuevo_responsable_id,motivo,creado_por)
    VALUES ($1,$2,$3,$1) RETURNING id`, [solicitanteId, nuevoResponsableId, String(motivo).trim()])).rows[0];
  for (const c of ids) await db.query('INSERT INTO peticion_reasignacion_cliente(peticion_reasignacion_id,cliente_id) VALUES ($1,$2)', [p.id, c]);
  await db.query(`INSERT INTO notificacion(tipo,prioridad,titulo,mensaje,usuario_destino_id,creado_por)
    VALUES ('REVISION_PENDIENTE','MEDIA','Reasignación pendiente de aprobación',$1,NULL,$2)`,
  [`Hay una petición para reasignar ${ids.length} cliente(s). La aprueba otro Administrador o el Superadministrador.`, solicitanteId]);
  return { estado: 'PENDIENTE', peticionId: Number(p.id), clientes: ids.length };
}

export async function resolverReasignacion(db, peticionId, { aprobadorId, aprobar, comentario }) {
  const p = (await db.query('SELECT * FROM peticion_reasignacion WHERE id=$1 FOR UPDATE', [peticionId])).rows[0];
  if (!p) throw fallo(404, 'Petición no encontrada');
  if (p.estado !== 'PENDIENTE') throw fallo(409, 'La petición ya está resuelta');
  if (Number(p.solicitante_id) === Number(aprobadorId)) throw fallo(403, 'Quien pide la reasignación no puede aprobarla (RB-41)');
  const texto = String(comentario || '').trim() || null;
  if (!aprobar && !texto) throw fallo(422, 'El comentario es obligatorio al rechazar');
  const clientes = (await db.query('SELECT cliente_id FROM peticion_reasignacion_cliente WHERE peticion_reasignacion_id=$1', [p.id])).rows.map((r) => Number(r.cliente_id));
  if (aprobar) {
    if (!(await db.query("SELECT 1 FROM usuario WHERE id=$1 AND rol='OPERATIVO' AND activo", [p.nuevo_responsable_id])).rows.length) {
      throw fallo(409, 'El nuevo responsable ya no es un Usuario operativo activo: rechaza la petición');
    }
    await aplicarReasignacion(db, clientes, Number(p.nuevo_responsable_id), aprobadorId);
  }
  const estado = aprobar ? 'APROBADA' : 'RECHAZADA';
  await db.query(`UPDATE peticion_reasignacion SET estado=$1, aprobador_id=$2, comentario_aprobador=$3, fecha_resolucion=${AHORA},
    modificado_por=$2, modificado_en=${AHORA} WHERE id=$4`, [estado, aprobadorId, texto, p.id]);
  await db.query(`INSERT INTO notificacion(tipo,prioridad,titulo,mensaje,usuario_destino_id,creado_por)
    VALUES ('SOLICITUD_RESUELTA','MEDIA',$1,$2,$3,$4)`,
  [`Reasignación ${aprobar ? 'aprobada' : 'rechazada'}`, `Tu petición de reasignar ${clientes.length} cliente(s) ha sido ${aprobar ? 'aprobada' : 'rechazada'}${texto ? `: ${texto}` : '.'}`, p.solicitante_id, aprobadorId]);
  return { estado, clientes: clientes.length };
}

// ---------------------------------------------------------------- paquete contable (área 8)
// Un paquete por periodo contable y versión; el fichero queda en disco con su hash (ruta_zip, hash_fichero).
export async function generarPaquete(db, periodoId, usuarioId) {
  const periodo = (await db.query('SELECT * FROM periodo_contable WHERE id=$1', [periodoId])).rows[0];
  if (!periodo) throw fallo(404, 'Periodo contable no encontrado');
  const filas = (await db.query(`SELECT f.numero_factura,f.tipo,f.fecha_emision,f.fecha_vencimiento,c.razon_social,c.identificador_fiscal,
      f.base_imponible,f.impuestos,f.total,f.moneda,f.estado_cobro,f.hash_pdf
    FROM factura f JOIN cliente c ON c.id=f.cliente_id
    WHERE f.periodo_contable_id=$1 AND f.estado_documental IN ('EMITIDA','RECTIFICADA') ORDER BY f.fecha_emision,f.numero_factura`, [periodoId])).rows;
  const version = Number((await db.query('SELECT COALESCE(MAX(version),0)+1 AS v FROM paquete_contable WHERE periodo_contable_id=$1', [periodoId])).rows[0].v);
  const escapar = (valor) => `"${String(valor ?? '').replaceAll('"', '""')}"`;
  const total = filas.reduce((suma, fila) => suma + aCentimos(fila.total), 0);
  const csv = [
    `periodo;${periodo.inicio};${periodo.fin};version;${version};facturas;${filas.length};total;${aImporte(total)}`,
    'factura;tipo;emision;vencimiento;cliente;identificacion;base;impuestos;total;moneda;estado_cobro;hash_pdf',
    ...filas.map((f) => [f.numero_factura, f.tipo, f.fecha_emision, f.fecha_vencimiento, f.razon_social, f.identificador_fiscal,
      f.base_imponible, f.impuestos, f.total, f.moneda, f.estado_cobro, f.hash_pdf].map(escapar).join(';'))
  ].join('\r\n');
  const buffer = Buffer.from(`﻿${csv}`, 'utf8');
  const carpeta = path.join(directorioPdf(), 'paquetes');
  await fs.mkdir(carpeta, { recursive: true });
  const ruta = path.join(carpeta, `paquete-${periodo.inicio.slice(0, 7)}-v${version}.csv`);
  await fs.writeFile(ruta, buffer);
  return (await db.query(`INSERT INTO paquete_contable(version,fecha_generacion,ruta_zip,hash_fichero,periodo_contable_id,generado_por_id,creado_por)
    VALUES ($1,${AHORA},$2,$3,$4,$5,$5) RETURNING *`, [version, ruta, sha256(buffer), periodoId, usuarioId])).rows[0];
}
