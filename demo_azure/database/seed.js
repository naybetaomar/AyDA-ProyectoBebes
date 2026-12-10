// Datos de demostración sobre el script de la E2. Todo pasa por las mismas reglas que la API
// (dominio.js): las facturas se emiten con serie, periodo contable y PDF; los cobros se concilian; etc.
// Uso: `npm run seed` (make seed). La API también lo usa al restablecer la demo.
import pg from 'pg';
import { pathToFileURL } from 'node:url';
import {
  AHORA, HOY, crearBorrador, emitirFactura, registrarCobro, solicitarAprobacion, enviarFactura,
  asignarCliente, generarRecurrentes, generarPaquete, recalcularCobro, solicitarReasignacion
} from './dominio.js';
import { cargarDatosBase } from './datos_base.js';
import { conCorreoSimulado } from './correo.js';

const sectores = ['Energía', 'Tecnología', 'Industrial', 'Logística', 'Servicios', 'Medios', 'Construcción', 'Salud'];
const paises = [['ES', 'EUR', 'España'], ['PT', 'EUR', 'Portugal'], ['FR', 'EUR', 'Francia'], ['DE', 'EUR', 'Alemania'], ['GB', 'GBP', 'Reino Unido']];

const desplazar = (dias) => { const d = new Date(); d.setUTCDate(d.getUTCDate() + dias); return d.toISOString().slice(0, 10); };

// Alta de un cliente con su contacto de facturación, consentimientos, asignación y relación comercial.
export async function crearClienteDemo(db, c) {
  const cliente = (await db.query(`INSERT INTO cliente(razon_social,identificador_fiscal,pais,moneda,direccion,creado_por)
    VALUES ($1,$2,$3,$4,$5,1) RETURNING *`, [c.razonSocial, c.nif, c.pais, c.moneda, c.direccion])).rows[0];
  const contacto = (await db.query(`INSERT INTO contacto(cliente_id,nombre,email,telefono,idioma,canal_preferido,es_contacto_facturacion,creado_por)
    VALUES ($1,$2,$3,$4,$5,'EMAIL',true,1) RETURNING id`,
  [cliente.id, c.contacto, c.email || '', c.telefono || '', c.pais === 'ES' ? 'es' : 'en'])).rows[0];
  await db.query(`INSERT INTO consentimiento_canal(contacto_id,canal,otorgado,fecha,creado_por) VALUES
    ($1,'EMAIL',true,${AHORA},1), ($1,'WHATSAPP',$2,${AHORA},1)`, [contacto.id, Boolean(c.telefono)]);
  if (c.asignadoA) await asignarCliente(db, cliente.id, c.asignadoA, 1);
  const relacion = (await db.query(`INSERT INTO relacion_comercial(cliente_id,rango_tarifa_id,fecha_inicio,condiciones_pago,creado_por)
    VALUES ($1,(SELECT id FROM rango_tarifa ORDER BY facturacion_desde OFFSET $2 LIMIT 1),$3,'Transferencia a 30 días',1) RETURNING id`,
  [cliente.id, c.rango || 0, c.inicio || desplazar(-180)])).rows[0];
  return { ...cliente, relacionId: relacion.id, contactoId: contacto.id };
}

// Factura de ejemplo ya emitida (fecha pasada) en el estado de cobro pedido.
export async function crearFacturaDemo(db, cliente, { importe, escenario, emitidaHaceDias = 30, solicitante = 3, clave }) {
  const borrador = await crearBorrador(db, {
    clienteId: cliente.id, usuarioId: solicitante, motivo: null,
    lineas: [{ concepto: 'Servicios Turbine', cantidad: 1, precio: importe, porcentaje: 21 }]
  });
  if (escenario === 'borrador') return borrador;
  if (escenario === 'pendiente_aprobacion') {
    await solicitarAprobacion(db, borrador, 'FACTURA_SOBRE_UMBRAL', 'Importe por encima del umbral de aprobación', solicitante);
    return borrador;
  }
  const emitida = await emitirFactura(db, borrador.id, 2, { fechaEmision: desplazar(-emitidaHaceDias) });
  const total = Number(emitida.total);
  if (escenario === 'pagada') await registrarCobro(db, emitida.id, { importe: total, idExterno: `${clave}-pago`, usuarioId: 2 });
  if (escenario === 'parcial') await registrarCobro(db, emitida.id, { importe: Math.round(total * 50) / 100, idExterno: `${clave}-parcial`, usuarioId: 2 });
  if (escenario === 'cobro_excesivo') await registrarCobro(db, emitida.id, { importe: Math.round(total * 120) / 100, idExterno: `${clave}-exceso`, usuarioId: 2 });
  await recalcularCobro(db, emitida.id, 2); // pasa a VENCIDA si su vencimiento ya pasó
  return emitida;
}

// Los datos de demostración nunca envían correos reales, aunque SendGrid esté configurado.
export async function cargarDatosDemo(db) {
  return conCorreoSimulado(() => cargarDatosDemoSinCorreo(db));
}

async function cargarDatosDemoSinCorreo(db) {
  const anio = Number(desplazar(0).slice(0, 4));
  const clientes = [];
  for (let i = 1; i <= 50; i++) {
    const [pais, moneda, nombrePais] = paises[(i - 1) % paises.length];
    clientes.push(await crearClienteDemo(db, {
      razonSocial: `Demo ${sectores[(i - 1) % sectores.length]} ${String(i).padStart(2, '0')} SL`,
      nif: `${pais}DEMO${String(i).padStart(3, '0')}`, pais, moneda, direccion: `Calle Demo ${i}, ${nombrePais}`,
      contacto: `Contacto ${i}`, email: `facturas${String(i).padStart(2, '0')}@demo.example`,
      telefono: pais === 'ES' ? `+34 600 ${String(i).padStart(3, '0')} 000` : '+44 20 7946 0958',
      asignadoA: i % 5 === 0 ? 5 : i % 4 === 0 ? 4 : 3, rango: i % 2 ? 1 : 0
    }));
  }

  // Facturación recurrente para los 12 primeros clientes (el 3 queda en pausa).
  for (const cliente of clientes.slice(0, 12)) {
    const config = (await db.query(`INSERT INTO configuracion_recurrente(relacion_comercial_id,fecha_activacion,creado_por)
      VALUES ($1,$2,1) RETURNING id`, [cliente.relacionId, desplazar(-150)])).rows[0];
    await db.query(`INSERT INTO tramo_importe(configuracion_recurrente_id,desde,importe,creado_por)
      SELECT $1,$2,rt.precio_mensual,1 FROM relacion_comercial r JOIN rango_tarifa rt ON rt.id=r.rango_tarifa_id WHERE r.id=$3`,
    [config.id, desplazar(-150), cliente.relacionId]);
    cliente.configuracionId = config.id;
  }
  const pausado = clientes[2];
  await db.query(`INSERT INTO pausa(relacion_comercial_id,motivo,fecha_inicio,fecha_prevista_reactivacion,creado_por)
    VALUES ($1,'Pausa de demostración',${HOY}-7,${HOY}+7,2)`, [pausado.relacionId]);
  await db.query(`INSERT INTO periodo_pausa(configuracion_recurrente_id,desde,creado_por) VALUES ($1,${HOY}-7,2)`, [pausado.configuracionId]);

  // Facturas puntuales en distintos estados, emitidas en orden cronológico (la numeración de la serie es correlativa),
  // y después las recurrentes del mes anterior, emitidas hoy.
  const mesAnterior = desplazar(-new Date().getUTCDate()).slice(0, 7);
  const muestras = [
    [1, 250, 'vencida', 70], [0, 490, 'pagada', 20], [8, 300, 'cobro_excesivo', 15], [4, 250, 'disputa', 12],
    [5, 980, 'parcial', 10], [3, 490, 'pendiente', 5], [6, 490, 'borrador'], [7, 6200, 'pendiente_aprobacion']
  ];
  const facturas = {};
  for (const [indice, importe, escenario, dias] of muestras) {
    facturas[escenario] = await crearFacturaDemo(db, clientes[indice], {
      importe, escenario: escenario === 'disputa' || escenario === 'vencida' ? 'pendiente' : escenario,
      emitidaHaceDias: dias, clave: `seed-${escenario}`, solicitante: 3
    });
  }
  const recurrentes = await generarRecurrentes(db, mesAnterior, 2);
  await db.query(`INSERT INTO ejecucion_proceso(tipo,fecha_inicio,fecha_fin,procesados,fallos,estado)
    VALUES ('FACTURACION_RECURRENTE',${AHORA},${AHORA},$1,$2,$3)`, [recurrentes.creadas, recurrentes.fallos, recurrentes.fallos ? 'COMPLETADA_CON_FALLOS' : 'COMPLETADA']);
  await db.query(`UPDATE factura SET en_disputa=true, motivo_disputa='El cliente discute el número de licencias', fecha_revision_disputa=${HOY}+7 WHERE id=$1`,
    [facturas.disputa.id]);
  await db.query(`INSERT INTO solicitud_excepcion(tipo,importe,motivo,estado,fecha,factura_id,solicitante_id)
    VALUES ('DESCUENTO',50,'Descuento por renovación anticipada',$1::varchar,${AHORA},$2,3)`, ['PENDIENTE', facturas.borrador.id]);

  for (const [escenario, factura] of Object.entries(facturas)) {
    if (['borrador', 'pendiente_aprobacion'].includes(escenario)) continue;
    await enviarFactura(db, factura.id, 2, { fallo: escenario === 'vencida' });
  }

  const delegacion = await db.query(`INSERT INTO delegacion(origen_id,suplente_id,desde,caducidad,creado_por) VALUES (3,4,${HOY},${HOY}+30,2) RETURNING id`);
  const incidencia = (await db.query(`INSERT INTO incidencia(tipo,estado,prioridad,descripcion,cliente_id,factura_id,responsable_id,creado_por)
    VALUES ('ENVIO','ABIERTA','MEDIA','Revisar la dirección de correo de facturación: el último envío falló',$1,$2,3,3) RETURNING id`,
  [clientes[1].id, facturas.vencida.id])).rows[0];
  await db.query(`INSERT INTO comentario(texto,autor_id,incidencia_id,creado_por) VALUES ('Confirmar con el cliente el nuevo correo de facturación.',2,$1,2)`, [incidencia.id]);
  await db.query(`INSERT INTO comentario(texto,restringido,autor_id,cliente_id,creado_por) VALUES ('Cliente estratégico: revisar condiciones en la renovación.',true,2,$1,2)`, [clientes[0].id]);

  // Campaña anual: revisión pendiente del primer cliente (rango actual como anterior).
  await db.query(`INSERT INTO revision_anual_plan(relacion_comercial_id,anio,rango_anterior_id,creado_por)
    SELECT id,$2,rango_tarifa_id,2 FROM relacion_comercial WHERE id=$1`, [clientes[0].relacionId, anio]);

  const etiquetas = [];
  for (const nombre of ['Prioridad', 'Renovación', 'Europa']) {
    etiquetas.push((await db.query('INSERT INTO etiqueta(nombre,creado_por) VALUES ($1,2) RETURNING id', [nombre])).rows[0].id);
  }
  for (let i = 0; i < etiquetas.length; i++) {
    await db.query('INSERT INTO cliente_etiqueta(cliente_id,etiqueta_id,creado_por) VALUES ($1,$2,2)', [clientes[i].id, etiquetas[i]]);
  }
  await db.query(`INSERT INTO factura_categoria(factura_id,categoria_factura_id,creado_por)
    SELECT $1, id, 2 FROM categoria_factura WHERE nombre='Plataforma'`, [facturas.pagada.id]);

  const mes = Number(desplazar(0).slice(5, 7));
  await db.query(`INSERT INTO objetivo_facturacion(tipo_periodo,anio,mes,importe_objetivo_facturado,importe_objetivo_cobrado,creado_por)
    VALUES ('MENSUAL',$1,$2,25000,20000,2), ('ANUAL',$1,NULL,300000,250000,2)`, [anio, mes]);

  const periodoAnterior = (await db.query(`SELECT id FROM periodo_contable WHERE tipo='MES' AND $1::date BETWEEN inicio AND fin`, [`${mesAnterior}-01`])).rows[0];
  if (periodoAnterior) await generarPaquete(db, periodoAnterior.id, 2);

  // Una reasignación pendiente (CU-50 FA-1, RB-41): Carlos pide pasar un cliente de Elena a Miguel; la aprueba Ana.
  await solicitarReasignacion(db, { solicitanteId: 2, clientes: [clientes[4].id], nuevoResponsableId: 4, motivo: 'Elena reduce su cartera este trimestre' });

  const copia = (await db.query(`INSERT INTO copia_seguridad(fecha,estado,creado_por) VALUES (${AHORA},'CORRECTA',1) RETURNING id`)).rows[0];
  await db.query(`INSERT INTO ejecucion_proceso(tipo,fecha_inicio,fecha_fin,procesados,estado) VALUES
    ('COPIA_SEGURIDAD',${AHORA},${AHORA},1,'COMPLETADA'),
    ('CARGA_DATOS_DEMO',${AHORA},${AHORA},$1,'COMPLETADA')`, [clientes.length]);
  await db.query(`INSERT INTO registro_auditoria(fecha,usuario_id,entidad_afectada,accion,valor_nuevo)
    VALUES (${AHORA},1,'sistema','CARGAR_DATOS_DEMO',$1)`, [JSON.stringify({ clientes: clientes.length, copia: copia.id, delegacion: delegacion.rows[0].id })]);
  return { clientes: clientes.length };
}

// Ejecución directa: `node database/seed.js`
if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  const db = await pool.connect();
  try {
    if ((await db.query("SELECT to_regclass('public.entidad_emisora') AS t")).rows[0].t === null) {
      throw new Error('La base de datos no tiene el esquema de la E2: arranca primero la API (make up)');
    }
    if ((await db.query("SELECT 1 FROM cliente WHERE identificador_fiscal='ESDEMO001'")).rows.length) {
      console.log('Los datos de demostración ya están cargados (usa "Restablecer datos" en la aplicación para empezar de cero).');
    } else {
      await db.query('BEGIN');
      if (!(await db.query('SELECT 1 FROM usuario LIMIT 1')).rows.length) await cargarDatosBase(db);
      const resultado = await cargarDatosDemo(db);
      await db.query('COMMIT');
      console.log(`Seed completado: ${resultado.clientes} clientes de demostración.`);
    }
  } catch (error) {
    await db.query('ROLLBACK').catch(() => {});
    console.error(error);
    process.exitCode = 1;
  } finally {
    db.release();
    await pool.end();
  }
}
