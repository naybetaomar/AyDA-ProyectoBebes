import Fastify from 'fastify';
import cors from '@fastify/cors';
import pg from 'pg';
import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import PDFDocument from 'pdfkit';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const fastify = Fastify({ logger: true });
await fastify.register(cors, { origin: true });
const root = path.dirname(fileURLToPath(import.meta.url));

async function initializeDatabase() {
  await pool.query(await fs.readFile(path.join(root, 'script.sql'), 'utf8'));
  await pool.query('ALTER TABLE factura ADD COLUMN IF NOT EXISTS ruta_pdf TEXT');
  await pool.query('ALTER TABLE factura ADD COLUMN IF NOT EXISTS hash_pdf VARCHAR(64)');
  await pool.query('ALTER TABLE factura ADD COLUMN IF NOT EXISTS factura_rectifica_id INTEGER REFERENCES factura(id)');
  await pool.query('ALTER TABLE factura ADD COLUMN IF NOT EXISTS en_disputa BOOLEAN NOT NULL DEFAULT false');
  await pool.query('ALTER TABLE factura ADD COLUMN IF NOT EXISTS motivo_disputa TEXT');
  await pool.query('ALTER TABLE factura ADD COLUMN IF NOT EXISTS fecha_revision_disputa DATE');
  await pool.query('ALTER TABLE factura ADD COLUMN IF NOT EXISTS periodo_recurrencia VARCHAR(7)');
  await pool.query('ALTER TABLE factura ADD COLUMN IF NOT EXISTS fecha_emision_programada DATE');
  await pool.query(`CREATE TABLE IF NOT EXISTS pausa (
    id SERIAL PRIMARY KEY,relacion_id INTEGER NOT NULL REFERENCES relacion_comercial(id),motivo TEXT NOT NULL,
    fecha_inicio DATE NOT NULL,fecha_prevista_reactivacion DATE,reactivacion_confirmada BOOLEAN NOT NULL DEFAULT false,
    activa BOOLEAN NOT NULL DEFAULT true,creada_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
  )`)
  await pool.query(`CREATE TABLE IF NOT EXISTS conciliacion (
    id SERIAL PRIMARY KEY,movimiento_id INTEGER NOT NULL REFERENCES movimiento_cobro(id),
    factura_id INTEGER NOT NULL REFERENCES factura(id),importe_aplicado NUMERIC(14,2) NOT NULL,
    fecha TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,deshecha BOOLEAN NOT NULL DEFAULT false,
    fecha_deshecho TIMESTAMPTZ,motivo_deshecho TEXT,realizada_por INTEGER REFERENCES usuario(id)
  )`);
  await pool.query(`CREATE TABLE IF NOT EXISTS serie_facturacion (
    id SERIAL PRIMARY KEY,prefijo VARCHAR(20) NOT NULL,tipo VARCHAR(30) NOT NULL DEFAULT 'ordinaria',
    siguiente_numero BIGINT NOT NULL DEFAULT 1,activa BOOLEAN NOT NULL DEFAULT true,UNIQUE(tipo)
  )`);
  await pool.query(`INSERT INTO serie_facturacion(prefijo,tipo,siguiente_numero,activa)
    VALUES ('TB','ordinaria',1001,true) ON CONFLICT(tipo) DO NOTHING`);
  await pool.query(`CREATE TABLE IF NOT EXISTS configuracion_recurrente (
    id SERIAL PRIMARY KEY,
    relacion_id INTEGER NOT NULL REFERENCES relacion_comercial(id) ON DELETE CASCADE,
    importe_mensual NUMERIC(14,2),
    excepcion_sin_prorrateo BOOLEAN NOT NULL DEFAULT false,
    activa BOOLEAN NOT NULL DEFAULT false,
    fecha_activacion DATE,
    creada_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
    UNIQUE (relacion_id)
  )`);
}

async function audit(userId, action, entity, before = null, after = null) {
  await pool.query(`INSERT INTO registro_auditoria (usuario_id, accion, entidad_afectada, valor_anterior, valor_nuevo)
    VALUES ($1,$2,$3,$4,$5)`, [userId || null, action, entity, before ? JSON.stringify(before) : null, after ? JSON.stringify(after) : null]);
}

async function createImmutableInvoicePdf(invoiceId) {
  const result=await pool.query(`SELECT f.*,c.razon_social,c.identificador_fiscal,c.direccion,c.pais
    FROM factura f JOIN cliente c ON c.id=f.cliente_id WHERE f.id=$1`,[invoiceId]);
  if(!result.rows.length) throw {statusCode:404,message:'Factura no encontrada'};
  const invoice=result.rows[0];
  if(invoice.estado_documental!=='emitida'||!invoice.numero_factura) {
    throw {statusCode:409,message:'Solo se puede generar el PDF de una factura emitida'};
  }
  if(invoice.ruta_pdf&&invoice.hash_pdf) {
    try {
      await fs.access(invoice.ruta_pdf);
      const persisted=await fs.readFile(invoice.ruta_pdf);
      const actualHash=crypto.createHash('sha256').update(persisted).digest('hex');
      if(actualHash===invoice.hash_pdf) return invoice;
      throw {statusCode:409,message:'El archivo almacenado difiere de la versión emitida y no puede regenerarse ni descargarse'};
    } catch (_error) { /* Regenerate only if the persisted file disappeared or changed. */ }
  }

  const lines=await pool.query('SELECT * FROM linea_factura WHERE factura_id=$1 ORDER BY id',[invoiceId]);
  const pdfBuffer=await new Promise((resolve,reject)=>{
    const chunks=[];
    const doc=new PDFDocument({margin:50,info:{Title:`Factura ${invoice.numero_factura}`,Author:'Turbine Billing',CreationDate:new Date('2026-01-01T00:00:00Z'),ModDate:new Date('2026-01-01T00:00:00Z')}});
    doc.on('data',(chunk)=>chunks.push(chunk));
    doc.on('end',()=>resolve(Buffer.concat(chunks)));
    doc.on('error',reject);

    doc.fontSize(22).text('TURBINE BILLING',{align:'right'});
    doc.moveDown();
    doc.fontSize(16).text(`Factura ${invoice.numero_factura}`);
    doc.moveDown();
    doc.fontSize(10);
    doc.text(`Cliente: ${invoice.razon_social}`);
    doc.text(`NIF: ${invoice.identificador_fiscal}`);
    doc.text(`Dirección: ${invoice.direccion||'No registrada'}`);
    doc.text(`País: ${invoice.pais||'-'}`);
    doc.text(`Fecha de emisión: ${invoice.fecha_emision?new Date(invoice.fecha_emision).toLocaleDateString('es-ES'):'-'}`);
    doc.text(`Fecha de vencimiento: ${invoice.fecha_vencimiento?new Date(invoice.fecha_vencimiento).toLocaleDateString('es-ES'):'-'}`);
    doc.moveDown();

    doc.fontSize(11).text('Concepto',50);
    doc.moveDown(0.3);
    for(const line of lines.rows){
      doc.fontSize(9);
      doc.text(`${line.concepto}  |  Cantidad: ${Number(line.cantidad).toFixed(2)}  |  Importe: ${Number(line.importe).toFixed(2)} ${invoice.moneda}`);
      doc.moveDown(0.2);
    }

    doc.moveDown();
    doc.fontSize(10).text(`Base imponible: ${Number(invoice.base_imponible).toFixed(2)} ${invoice.moneda}`,{align:'right'});
    doc.text(`IVA: ${Number(invoice.impuestos).toFixed(2)} ${invoice.moneda}`,{align:'right'});
    doc.moveDown(0.5);
    doc.fontSize(14).text(`TOTAL: ${Number(invoice.total).toFixed(2)} ${invoice.moneda}`,{align:'right'});
    doc.end();
  });

  const pdfDirectory=process.env.PDF_DIR||'/app/pdfs';
  await fs.mkdir(pdfDirectory,{recursive:true});
  const filename=`${invoice.numero_factura}.pdf`;
  const filePath=path.join(pdfDirectory,filename);
  await fs.writeFile(filePath,pdfBuffer,{flag:'w'});
  const hash=crypto.createHash('sha256').update(pdfBuffer).digest('hex');
  await pool.query('UPDATE factura SET ruta_pdf=$1,hash_pdf=$2 WHERE id=$3',[filePath,hash,invoiceId]);
  return {...invoice,ruta_pdf:filePath,hash_pdf:hash};
}

const role = (request) => String(request.headers['x-user-role'] || 'superadministrador').toLowerCase();
const userId = (request) => Number(request.headers['x-user-id'] || 1);

function requireRole(request, allowed) {
  if (!allowed.includes(role(request))) {
    throw { statusCode: 403, message: 'Tu rol no permite realizar esta acción' };
  }
}

async function requireAssignedClient(request, clientId) {
  if (role(request) !== 'operativo') return;
  const assigned = await pool.query(`SELECT 1
    FROM asignacion_cliente ac
    WHERE ac.cliente_id=$2
      AND (
        ac.usuario_id=$1
        OR EXISTS (
          SELECT 1 FROM delegacion d
          JOIN asignacion_cliente origin_ac ON origin_ac.usuario_id=d.usuario_origen_id
          WHERE d.usuario_suplente_id=$1
            AND d.desde <= CURRENT_TIMESTAMP
            AND d.hasta >= CURRENT_TIMESTAMP
            AND origin_ac.cliente_id=$2
        )
      )
      AND (ac.hasta IS NULL OR ac.hasta >= CURRENT_TIMESTAMP)`, [userId(request), clientId]);
  if (!assigned.rows.length) throw { statusCode: 403, message: 'Este cliente no pertenece a tu cartera asignada' };
}

async function requireInvoiceAccess(request, invoiceId) {
  if (role(request) !== 'operativo') return;
  const result = await pool.query(`SELECT f.cliente_id FROM factura f
    WHERE f.id=$1 AND (
      EXISTS (
        SELECT 1 FROM asignacion_cliente ac
        WHERE ac.cliente_id=f.cliente_id AND ac.usuario_id=$2
      )
      OR EXISTS (
        SELECT 1 FROM delegacion d
        JOIN asignacion_cliente origin_ac ON origin_ac.usuario_id=d.usuario_origen_id
        WHERE d.usuario_suplente_id=$2
          AND d.desde <= CURRENT_TIMESTAMP
          AND d.hasta >= CURRENT_TIMESTAMP
          AND origin_ac.cliente_id=f.cliente_id
      )
    )`, [invoiceId, userId(request)]);
  if (!result.rows.length) throw { statusCode: 403, message: 'Esta factura no pertenece a tu cartera asignada' };
}

fastify.setErrorHandler((error, request, reply) => {
  fastify.log.error({err:error,url:request.url,method:request.method},'Turbine Billing request failed');
  reply.status(error.statusCode || 500).send({ error: error.message || 'Error interno del sistema' });
});

fastify.get('/api/health', async () => ({ ok: true, service: 'turbine-billing' }));

fastify.get('/api/incidents',async(request)=>{
  const result=await pool.query(`SELECT i.*,c.razon_social,f.numero_factura,u.nombre responsable_nombre
    FROM incidencia i
    LEFT JOIN cliente c ON c.id=i.cliente_id
    LEFT JOIN factura f ON f.id=i.factura_id
    LEFT JOIN usuario u ON u.id=i.responsable_id
    ORDER BY i.fecha DESC`);
  if(role(request)==='operativo') {
    return (await pool.query(`SELECT i.*,c.razon_social,f.numero_factura,u.nombre responsable_nombre
      FROM incidencia i
      LEFT JOIN cliente c ON c.id=i.cliente_id
      LEFT JOIN factura f ON f.id=i.factura_id
      LEFT JOIN usuario u ON u.id=i.responsable_id
      WHERE i.responsable_id=$1 OR i.factura_id IN (
        SELECT f.id FROM factura f JOIN asignacion_cliente ac ON ac.cliente_id=f.cliente_id
        WHERE ac.usuario_id=$1
      )
      ORDER BY i.fecha DESC`,[userId(request)])).rows;
  }
  return result.rows;
});

fastify.post('/api/incidents',async(request)=>{
  const type=String(request.body?.type||'facturacion');
  const description=String(request.body?.description||'').trim();
  if(!description) throw {statusCode:422,message:'La descripción de la incidencia es obligatoria'};
  const clientId=request.body?.cliente_id?Number(request.body.cliente_id):null;
  const invoiceId=request.body?.factura_id?Number(request.body.factura_id):null;
  if(clientId) await requireAssignedClient(request,clientId);
  if(invoiceId) await requireInvoiceAccess(request,invoiceId);
  const result=await pool.query(`INSERT INTO incidencia(cliente_id,factura_id,tipo,descripcion,responsable_id)
    VALUES ($1,$2,$3,$4,$5) RETURNING *`,[clientId,invoiceId,type,description,userId(request)]);
  await audit(userId(request),'CREAR_INCIDENCIA','incidencia',null,result.rows[0]);
  return result.rows[0];
});

fastify.post('/api/incidents/:id/close',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const id=Number(request.params.id);
  const result=await pool.query(`UPDATE incidencia SET estado='cerrada',fecha_cierre=CURRENT_TIMESTAMP WHERE id=$1 RETURNING *`,[id]);
  if(!result.rows.length) throw {statusCode:404,message:'Incidencia no encontrada'};
  await audit(userId(request),'CERRAR_INCIDENCIA','incidencia',null,result.rows[0]);
  return result.rows[0];
});

fastify.get('/api/comments',async(request)=>{
  if(request.query?.cliente_id) await requireAssignedClient(request,Number(request.query.cliente_id));
  if(request.query?.factura_id) await requireInvoiceAccess(request,Number(request.query.factura_id));
  if(request.query?.incidencia_id){
    const incident=await pool.query('SELECT cliente_id,factura_id FROM incidencia WHERE id=$1',[Number(request.query.incidencia_id)]);
    if(!incident.rows.length) throw {statusCode:404,message:'Incidencia no encontrada'};
    if(incident.rows[0].cliente_id) await requireAssignedClient(request,incident.rows[0].cliente_id);
    if(incident.rows[0].factura_id) await requireInvoiceAccess(request,incident.rows[0].factura_id);
  }
  const where=[];const params=[];
  if(request.query?.factura_id){params.push(Number(request.query.factura_id));where.push(`factura_id=$${params.length}`)}
  if(request.query?.cliente_id){params.push(Number(request.query.cliente_id));where.push(`cliente_id=$${params.length}`)}
  let sql=`SELECT co.*,u.nombre autor_nombre FROM comentario co LEFT JOIN usuario u ON u.id=co.autor_id`;
  if(where.length) sql+=` WHERE ${where.join(' AND ')}`;
  if(role(request)==='operativo') sql+=`${where.length?' AND':' WHERE'} co.restringido=false`;
  sql+=' ORDER BY co.fecha DESC';
  return (await pool.query(sql,params)).rows;
});

fastify.post('/api/comments',async(request)=>{
  const text=String(request.body?.text||'').trim();
  if(!text) throw {statusCode:422,message:'El comentario no puede estar vacío'};
  if(request.body?.cliente_id) await requireAssignedClient(request,Number(request.body.cliente_id));
  if(request.body?.factura_id) await requireInvoiceAccess(request,Number(request.body.factura_id));
  if(request.body?.incidencia_id){
    const incident=await pool.query('SELECT cliente_id,factura_id FROM incidencia WHERE id=$1',[Number(request.body.incidencia_id)]);
    if(!incident.rows.length) throw {statusCode:404,message:'Incidencia no encontrada'};
    if(incident.rows[0].cliente_id) await requireAssignedClient(request,incident.rows[0].cliente_id);
    if(incident.rows[0].factura_id) await requireInvoiceAccess(request,incident.rows[0].factura_id);
  }
  const result=await pool.query(`INSERT INTO comentario(cliente_id,factura_id,incidencia_id,autor_id,texto,restringido)
    VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,[request.body?.cliente_id||null,request.body?.factura_id||null,request.body?.incidencia_id||null,userId(request),text,Boolean(request.body?.restricted)&&role(request)!=='operativo']);
  await audit(userId(request),'CREAR_COMENTARIO','comentario',null,result.rows[0]);
  return result.rows[0];
});

async function nextInvoiceNumber() {
  const series=await pool.query("SELECT * FROM serie_facturacion WHERE tipo='ordinaria' AND activa=true LIMIT 1");
  if(!series.rows.length) throw {statusCode:409,message:'No hay una serie ordinaria activa'};
  const row=series.rows[0];
  const number=Number(row.siguiente_numero);
  await pool.query('UPDATE serie_facturacion SET siguiente_numero=siguiente_numero+1 WHERE id=$1',[row.id]);
  return `${row.prefijo}-${new Date().getFullYear()}-${String(number).padStart(5,'0')}`;
}

fastify.get('/api/clients/:id/suspension',async(request)=>{
  const id=Number(request.params.id);
  await requireAssignedClient(request,id);
  const relation=await pool.query("SELECT * FROM relacion_comercial WHERE cliente_id=$1 AND estado='activo' ORDER BY creado_en DESC LIMIT 1",[id]);
  if(!relation.rows.length) return {estado:'sin_relacion',pausa:null};
  const pause=await pool.query('SELECT * FROM pausa WHERE relacion_id=$1 AND activa=true ORDER BY creada_en DESC LIMIT 1',[relation.rows[0].id]);
  return {estado:pause.rows.length?'pausada':relation.rows[0].estado,pausa:pause.rows[0]||null};
});

fastify.post('/api/clients/:id/pause',async(request)=>{
  const id=Number(request.params.id);
  await requireAssignedClient(request,id);
  const reason=String(request.body?.reason||'').trim();
  const start=String(request.body?.start||new Date().toISOString().slice(0,10));
  const expected=String(request.body?.expected||'').trim();
  if(!reason) throw {statusCode:422,message:'El motivo de la pausa es obligatorio'};
  const relation=await pool.query("SELECT * FROM relacion_comercial WHERE cliente_id=$1 AND estado='activo' ORDER BY creada_en DESC LIMIT 1",[id]);
  if(!relation.rows.length) throw {statusCode:404,message:'Relación comercial no encontrada'};
  await pool.query(`INSERT INTO pausa(relacion_id,motivo,fecha_inicio,fecha_prevista_reactivacion)
    VALUES ($1,$2,$3,$4)`,[relation.rows[0].id,reason,start,expected||null]);
  await pool.query("UPDATE configuracion_recurrente SET activa=false WHERE relacion_id=$1",[relation.rows[0].id]);
  await pool.query("UPDATE cliente SET estado_cliente='pausado' WHERE id=$1",[id]);
  await audit(userId(request),'PAUSAR_SUSCRIPCION','cliente',null,{cliente_id:id,reason,start,expected});
  return {ok:true};
});

fastify.post('/api/clients/:id/reactivate',async(request)=>{
  const id=Number(request.params.id);
  await requireAssignedClient(request,id);
  const relation=await pool.query("SELECT * FROM relacion_comercial WHERE cliente_id=$1 AND estado='activo' ORDER BY creada_en DESC LIMIT 1",[id]);
  if(!relation.rows.length) throw {statusCode:404,message:'Relación comercial no encontrada'};
  await pool.query(`UPDATE pausa SET activa=false,reactivacion_confirmada=true WHERE relacion_id=$1 AND activa=true`,[relation.rows[0].id]);
  await pool.query("UPDATE configuracion_recurrente SET activa=true WHERE relacion_id=$1",[relation.rows[0].id]);
  await pool.query("UPDATE cliente SET estado_cliente='activo' WHERE id=$1",[id]);
  await audit(userId(request),'REACTIVAR_SUSCRIPCION','cliente',null,{cliente_id:id});
  return {ok:true};
});

fastify.post('/api/clients/:id/cancel',async(request)=>{
  const id=Number(request.params.id);
  await requireAssignedClient(request,id);
  const reason=String(request.body?.reason||'').trim();
  if(!reason) throw {statusCode:422,message:'El motivo de la baja es obligatorio'};
  const relation=await pool.query("SELECT * FROM relacion_comercial WHERE cliente_id=$1 AND estado='activo' ORDER BY creada_en DESC LIMIT 1",[id]);
  if(!relation.rows.length) throw {statusCode:404,message:'Relación comercial no encontrada'};
  await pool.query(`UPDATE relacion_comercial SET estado='baja_solicitada',fecha_fin=CURRENT_DATE,motivo=$1,modificado_en=CURRENT_TIMESTAMP WHERE id=$2`,[reason,relation.rows[0].id]);
  await pool.query("UPDATE configuracion_recurrente SET activa=false WHERE relacion_id=$1",[relation.rows[0].id]);
  await pool.query("UPDATE cliente SET estado_cliente='baja_solicitada' WHERE id=$1",[id]);
  await audit(userId(request),'SOLICITAR_BAJA_CLIENTE','cliente',null,{cliente_id:id,reason});
  return {ok:true};
});

async function generateRecurringInvoices(period) {
  const configs=await pool.query(`SELECT c.*,r.cliente_id,r.fecha_inicio,r.tarifa_mensual,r.condiciones_pago
    FROM configuracion_recurrente c JOIN relacion_comercial r ON r.id=c.relacion_id
    WHERE c.activa=true AND r.estado='activo' AND r.fecha_inicio<=CURRENT_DATE`);
  let created=0;
  let skipped=0;
  for(const config of configs.rows){
    const period=period||new Date().toISOString().slice(0,7);
    const duplicate=await pool.query(`SELECT id FROM factura
      WHERE cliente_id=$1 AND tipo='recurrente' AND periodo_recurrencia=$2`,[config.cliente_id,period]);
    if(duplicate.rows.length){skipped++;continue}
    const start=new Date(config.fecha_inicio+'T00:00:00Z');
    const periodDate=new Date(period+'-01T00:00:00Z');
    const sameMonth=start.getUTCFullYear()===periodDate.getUTCFullYear()&&start.getUTCMonth()===periodDate.getUTCMonth();
    if(sameMonth&&config.excepcion_sin_prorrateo){skipped++;continue}

    const monthly=Number(config.importe_mensual||config.tarifa_mensual||0);
    let base=monthly;
    let prorrated=false;
    if(sameMonth&&start.getUTCDate()>1){
      const daysInMonth=new Date(Date.UTC(periodDate.getUTCFullYear(),periodDate.getUTCMonth()+1,0)).getUTCDate();
      base=Math.round((monthly*(daysInMonth-start.getUTCDate()+1)/daysInMonth)*100)/100;
      prorrated=true;
    }
    const tax=Number((base*.21).toFixed(2));
    const total=Number((base+tax).toFixed(2));
    const client=await pool.query('SELECT moneda FROM cliente WHERE id=$1',[config.cliente_id]);

    const invoice=await pool.query(`INSERT INTO factura(cliente_id,tipo,periodo_recurrencia,estado_documental,estado_cobro,estado_envio,moneda,base_imponible,impuestos,total,modificacion_manual,motivo,fecha_vencimiento)
      VALUES ($1,'recurrente',$2,'borrador','pendiente','pendiente',$3,$4,$5,$6,false,$7,CURRENT_DATE+INTERVAL '30 days') RETURNING id`,[config.cliente_id,period,client.rows[0]?.moneda||'EUR',base,tax,total,prorrated?'Cuota recurrente prorrateada':'Cuota recurrente mensual']);
    await pool.query(`INSERT INTO linea_factura(factura_id,concepto,cantidad,precio_unitario,descuento,porcentaje_impuesto,importe)
      VALUES ($1,$2,1,$3,0,21,$3)`,[invoice.rows[0].id,prorrated?'Mensualidad prorrateada':'Mensualidad recurrente',base]);

    const number=await nextInvoiceNumber();
    await pool.query(`UPDATE factura SET estado_documental='emitida',numero_factura=$1,fecha_emision=CURRENT_DATE WHERE id=$2`,[number,invoice.rows[0].id]);
    await createImmutableInvoicePdf(invoice.rows[0].id);
    created++;
  }
  return {created,skipped,period};
}

fastify.get('/api/clients/:id/recurring',async(request)=>{
  const id=Number(request.params.id);
  await requireAssignedClient(request,id);
  const relation=await pool.query("SELECT * FROM relacion_comercial WHERE cliente_id=$1 AND estado='activo' ORDER BY creado_en DESC LIMIT 1",[id]);
  if(!relation.rows.length) return {activa:false,relacion:null,configuracion:null};
  const config=await pool.query('SELECT * FROM configuracion_recurrente WHERE relacion_id=$1',[relation.rows[0].id]);
  const nextStart=new Date(relation.rows[0].fecha_inicio+'T00:00:00Z');
  const daysInMonth=new Date(Date.UTC(nextStart.getUTCFullYear(),nextStart.getUTCMonth()+1,0)).getUTCDate();
  const monthly=Number(config.rows[0]?.importe_mensual||relation.rows[0].tarifa_mensual||0);
  const prorrateado=nextStart.getUTCDate()>1&&!config.rows[0]?.excepcion_sin_prorrateo;
  const preview=prorrateado?Math.round(monthly*(daysInMonth-nextStart.getUTCDate()+1)/daysInMonth*100)/100:monthly;
  return {activa:config.rows[0]?.activa||false,relacion:relation.rows[0],configuracion:config.rows[0]||null,preview:{base:preview,tax:Number((preview*.21).toFixed(2)),total:Number((preview*1.21).toFixed(2)),prorrateado}};
});

fastify.put('/api/clients/:id/recurring',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const id=Number(request.params.id);
  await requireAssignedClient(request,id);
  const relation=await pool.query("SELECT * FROM relacion_comercial WHERE cliente_id=$1 AND estado='activo' ORDER BY creado_en DESC LIMIT 1",[id]);
  if(!relation.rows.length) throw {statusCode:409,message:'El cliente no tiene relación comercial activa'};
  const b=request.body||{};
  const amount=Number(b.importe_mensual);
  if(!Number.isFinite(amount)||amount<0) throw {statusCode:422,message:'Importe mensual no válido'};
  const result=await pool.query(`INSERT INTO configuracion_recurrente(relacion_id,importe_mensual,excepcion_sin_prorrateo,activa,fecha_activacion)
    VALUES ($1,$2,$3,$4,CURRENT_DATE)
    ON CONFLICT (relacion_id) DO UPDATE SET importe_mensual=EXCLUDED.importe_mensual,
      excepcion_sin_prorrateo=EXCLUDED.excepcion_sin_prorrateo,activa=EXCLUDED.activa,
      fecha_activacion=CASE WHEN configuracion_recurrente.activa=false AND EXCLUDED.activa=true THEN CURRENT_DATE ELSE configuracion_recurrente.fecha_activacion END
    RETURNING *`,[relation.rows[0].id,amount,b.excepcion_sin_prorrateo===true,b.activa===true]);
  await audit(userId(request),'CONFIGURAR_FACTURACION_RECURRENTE','configuracion_recurrente',null,result.rows[0]);
  return result.rows[0];
});

fastify.get('/api/reminders',async(request)=>{
  requireRole(request,['superadministrador','administrador']);
  const result=await pool.query('SELECT * FROM regla_recordatorio ORDER BY id DESC LIMIT 1');
  return result.rows[0]||{dias_tras_vencimiento:7,cadencia_dias:7,activa:false,plantilla_asunto:'Recordatorio de factura',plantilla_cuerpo:'Factura {numero_factura}: importe {importe}, vencimiento {fecha_vencimiento}'};
});

fastify.put('/api/reminders',async(request)=>{
  requireRole(request,['superadministrador']);
  const dias=Number(request.body?.dias_tras_vencimiento||7);
  const cadencia=Number(request.body?.cadencia_dias||7);
  if(dias<0||cadencia<1) throw {statusCode:422,message:'Valores de recordatorio no válidos'};
  await pool.query('TRUNCATE TABLE regla_recordatorio RESTART IDENTITY');
  const result=await pool.query(`INSERT INTO regla_recordatorio(dias_tras_vencimiento,cadencia_dias,activa,plantilla_asunto,plantilla_cuerpo)
    VALUES ($1,$2,$3,$4,$5) RETURNING *`,[dias,cadencia,request.body?.activa===true,String(request.body?.plantilla_asunto||'Recordatorio de factura'),String(request.body?.plantilla_cuerpo||'Factura {numero_factura}: importe {importe}, vencimiento {fecha_vencimiento}')]);
  await audit(userId(request),'ACTUALIZAR_RECORDATORIOS','regla_recordatorio',null,result.rows[0]);
  return result.rows[0];
});

fastify.post('/api/planner/:task/run',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const task=String(request.params.task);
  const allowed=['generacion_recurrente','recordatorios','backup','restaurar_backup','acciones_masivas','anonimizacion_demo','caducidad_delegaciones','campana_anual','revision_vencimientos','emisiones_programadas'];
  if(!allowed.includes(task)) throw {statusCode:404,message:'Tarea del Planificador no encontrada'};
  if(['backup','restaurar_backup'].includes(task)) requireRole(request,['superadministrador']);

  const started=await pool.query(`INSERT INTO ejecucion_proceso(tipo,estado,mensaje,fecha)
    VALUES ($1,'completada',$2,CURRENT_TIMESTAMP) RETURNING *`,[task,'Ejecución manual simulada completada']);

  if(task==='generacion_recurrente'){
    const generation=await generateRecurringInvoices(new Date().toISOString().slice(0,7));
    await pool.query(`UPDATE ejecucion_proceso SET mensaje=$1 WHERE id=$2`,[
      `Facturación recurrente: ${generation.created} creadas, ${generation.skipped} omitidas por duplicado o excepción`,started.rows[0].id
    ]);
  }
  if(task==='emisiones_programadas'){
    const scheduled=await pool.query(`SELECT id FROM factura
      WHERE estado_documental='borrador'
        AND fecha_emision_programada IS NOT NULL
        AND fecha_emision_programada<=CURRENT_DATE`);
    for(const invoice of scheduled.rows){
      const number=await nextInvoiceNumber();
      await pool.query(`UPDATE factura SET estado_documental='emitida',estado_cobro='pendiente',estado_envio='pendiente',numero_factura=$1,
        fecha_emision=CURRENT_DATE,fecha_vencimiento=CURRENT_DATE+INTERVAL '30 days',fecha_emision_programada=NULL WHERE id=$2`,[number,invoice.id]);
      try { await createImmutableInvoicePdf(invoice.id); } catch (pdfError) { fastify.log.error({err:pdfError,invoiceId:invoice.id},'Scheduled invoice PDF generation deferred'); }
    }
  }
  if(task==='revision_vencimientos'||task==='recordatorios'){
    await pool.query(`UPDATE factura SET estado_cobro='vencida'
      WHERE estado_documental='emitida' AND estado_cobro='pendiente'
        AND fecha_vencimiento < CURRENT_DATE`);
  }
  if(task==='recordatorios'){
    const rule=await pool.query('SELECT * FROM regla_recordatorio WHERE activa=true ORDER BY id DESC LIMIT 1');
    if(rule.rows.length){
      await pool.query("UPDATE factura SET estado_envio='recordatorio_pendiente' WHERE estado_documental='emitida' AND estado_cobro='vencida' AND en_disputa=false");
    }
  }
  if(task==='caducidad_delegaciones'){
    await pool.query('DELETE FROM delegacion WHERE hasta < CURRENT_TIMESTAMP');
  }
  if(task==='backup'){
    const pdfCount=await pool.query("SELECT COUNT(*)::int FROM factura WHERE ruta_pdf IS NOT NULL");
    await pool.query(`UPDATE ejecucion_proceso SET mensaje=$1 WHERE id=$2`,[
      `Backup simulado: ${pdfCount.rows[0].count} PDF conservados`,started.rows[0].id
    ]);
  }
  if(task==='acciones_masivas'){
    const count=Math.max(0,Number(request.body?.count)||0);
    const action=String(request.body?.action||'revisar clientes').slice(0,80);
    await pool.query('UPDATE ejecucion_proceso SET mensaje=$1 WHERE id=$2',[
      `Simulación masiva: ${action} sobre ${count} registros; sin cambios aplicados`,started.rows[0].id
    ]);
  }
  if(task==='anonimizacion_demo'){
    const clientId=Number(request.body?.cliente_id)||0;
    const result=await pool.query('SELECT razon_social FROM cliente WHERE id=$1',[clientId]);
    if(!result.rows.length) throw {statusCode:404,message:'Cliente no encontrado'};
    await pool.query('UPDATE ejecucion_proceso SET mensaje=$1 WHERE id=$2',[
      `Simulación de anonimización revisada para ${result.rows[0].razon_social}; no se modificaron datos`,started.rows[0].id
    ]);
    await audit(userId(request),'SIMULAR_ANONIMIZACION','cliente',null,{cliente_id:clientId,simulada:true});
  }
  if(task==='restaurar_backup'){
    await pool.query('UPDATE ejecucion_proceso SET mensaje=$1 WHERE id=$2',[
      'Restauración simulada completada; no se modificaron datos',started.rows[0].id
    ]);
  }
  await audit(userId(request),'EJECUTAR_TAREA_PLANIFICADOR','ejecucion_proceso',null,{task,simulada:true});
  const process=await pool.query('SELECT * FROM ejecucion_proceso ORDER BY fecha DESC LIMIT 20');
  return {ok:true,task,procesos:process.rows};
});

fastify.get('/api/planner',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const process=await pool.query('SELECT * FROM ejecucion_proceso ORDER BY fecha DESC LIMIT 20');
  const pendingEmails=await pool.query("SELECT COUNT(*)::int FROM factura WHERE estado_documental='emitida' AND estado_envio='pendiente'");
  const failedPdf=await pool.query("SELECT COUNT(*)::int FROM factura WHERE estado_documental='emitida' AND (ruta_pdf IS NULL OR hash_pdf IS NULL)");
  return {procesos:process.rows,emails_pendientes:pendingEmails.rows[0].count,pdfs_sin_generar:failedPdf.rows[0].count};
});

fastify.get('/api/dashboard', async (request) => {
  requireRole(request,['operativo','administrador','superadministrador']);
  const params = [];
  let scope = '';
  if (role(request) === 'operativo') {
    scope = ` WHERE f.cliente_id IN (SELECT cliente_id FROM asignacion_cliente WHERE usuario_id=$1)`;
    params.push(userId(request));
  }
  const kpis = await pool.query(`SELECT
    COALESCE(SUM(f.total) FILTER (WHERE f.estado_documental='emitida'),0)::numeric AS facturado,
    COALESCE(SUM(f.total) FILTER (WHERE f.estado_cobro='pagada'),0)::numeric AS cobrado,
    COALESCE(SUM(f.total) FILTER (WHERE f.estado_cobro IN ('pendiente','vencida','parcialmente_conciliada')),0)::numeric AS pendiente,
    COALESCE(SUM(f.total) FILTER (WHERE f.estado_cobro='vencida'),0)::numeric AS vencido
    FROM factura f${scope}`, params);
  const config = await pool.query("SELECT valor FROM configuracion_global WHERE clave='umbral_aprobacion'");
  const process = await pool.query('SELECT * FROM ejecucion_proceso ORDER BY fecha DESC LIMIT 20');
  return { kpis: kpis.rows[0], umbral: config.rows[0]?.valor || '5000', procesos: process.rows };
});

fastify.get('/api/efficiency',async(request)=>{
  requireRole(request,['superadministrador']);
  const [processes,invoices,incidents]=await Promise.all([
    pool.query(`SELECT COUNT(*)::int total,COUNT(*) FILTER(WHERE estado='fallido')::int fallidas,
      COUNT(*) FILTER(WHERE estado='completada')::int completadas FROM ejecucion_proceso`),
    pool.query(`SELECT COUNT(*)::int emitidas,COUNT(*) FILTER(WHERE estado_envio='fallido')::int envios_fallidos,
      COALESCE(SUM(total) FILTER(WHERE estado_cobro='vencida'),0)::numeric deuda_vencida FROM factura WHERE estado_documental='emitida'`),
    pool.query("SELECT COUNT(*)::int abiertas FROM incidencia WHERE estado='abierta'")
  ]);
  return {processes:processes.rows[0],invoices:invoices.rows[0],incidents:incidents.rows[0]};
});

fastify.put('/api/invoices/:id/category',async(request)=>{
  const id=Number(request.params.id);await requireInvoiceAccess(request,id);
  const project=String(request.body?.project||'').trim().slice(0,120)||null;
  const businessLine=String(request.body?.businessLine||'').trim().slice(0,120)||null;
  const result=await pool.query(`INSERT INTO factura_categoria(factura_id,proyecto,linea_negocio) VALUES ($1,$2,$3)
    ON CONFLICT(factura_id) DO UPDATE SET proyecto=EXCLUDED.proyecto,linea_negocio=EXCLUDED.linea_negocio RETURNING *`,[id,project,businessLine]);
  await audit(userId(request),'CLASIFICAR_FACTURA','factura_categoria',null,result.rows[0]);
  return result.rows[0];
});

fastify.get('/api/clients', async (request) => {
  const params = [];
  let sql = `SELECT c.*, co.nombre contacto_nombre, co.email contacto_email,
    COALESCE(SUM(f.total) FILTER (WHERE f.estado_cobro IN ('pendiente','vencida','parcialmente_conciliada')),0)::numeric saldo_pendiente
    FROM cliente c LEFT JOIN contacto co ON co.cliente_id=c.id AND co.es_facturacion=true
    LEFT JOIN factura f ON f.cliente_id=c.id`;
  if (role(request) === 'operativo') {
    sql += ' WHERE c.id IN (SELECT cliente_id FROM asignacion_cliente WHERE usuario_id=$1)';
    params.push(userId(request));
  }
  sql += ' GROUP BY c.id,co.nombre,co.email ORDER BY c.razon_social';
  return (await pool.query(sql, params)).rows;
});

fastify.post('/api/clients', async (request) => {
  const b = request.body;
  if (!b.razon_social || !b.identificador_fiscal) throw { statusCode: 422, message: 'Razón social e identificación fiscal son obligatorios' };
  const duplicate = await pool.query('SELECT id FROM cliente WHERE identificador_fiscal=$1 OR razon_social ILIKE $2', [b.identificador_fiscal, b.razon_social]);
  if (duplicate.rows.length) throw { statusCode: 409, message: 'Ya existe un cliente con esos datos' };
  const result = await pool.query(`INSERT INTO cliente (razon_social,identificador_fiscal,pais,moneda,direccion,estado_cliente,datos_pendientes)
    VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *`, [b.razon_social,b.identificador_fiscal,b.pais||'ES',b.moneda||'EUR',b.direccion||'',b.estado||'activo',b.datos_pendientes||null]);
  await pool.query('INSERT INTO asignacion_cliente(usuario_id,cliente_id) VALUES ($1,$2) ON CONFLICT DO NOTHING', [userId(request),result.rows[0].id]);
  if (b.contacto_email) await pool.query(`INSERT INTO contacto(cliente_id,nombre,email,telefono,canal_preferido,es_facturacion)
    VALUES ($1,$2,$3,$4,'email',true)`, [result.rows[0].id,b.contacto_nombre||b.razon_social,b.contacto_email,b.telefono||null]);
  await audit(userId(request),'CREAR_CLIENTE','cliente',null,result.rows[0]);
  return result.rows[0];
});

fastify.get('/api/clients/:id/contacts',async(request)=>{
  const id=Number(request.params.id);
  await requireAssignedClient(request,id);
  return (await pool.query(`SELECT id,nombre,email,telefono,idioma,canal_preferido,es_facturacion,consentimiento_whatsapp
    FROM contacto WHERE cliente_id=$1 ORDER BY es_facturacion DESC,nombre`,[id])).rows;
});

fastify.post('/api/clients/:id/contacts',async(request)=>{
  const id=Number(request.params.id);
  await requireAssignedClient(request,id);
  const b=request.body||{};
  const name=String(b.name||b.nombre||'').trim();
  const email=String(b.email||'').trim();
  const phone=String(b.phone||b.telefono||'').trim();
  const channel=String(b.channel||b.canal_preferido||'email').toLowerCase();
  if(!name) throw {statusCode:422,message:'El nombre del contacto es obligatorio'};
  if(!email&&!phone) throw {statusCode:422,message:'Añada al menos email o teléfono'};
  if(channel==='whatsapp'&&(!phone||b.consentimiento_whatsapp!==true)) throw {statusCode:422,message:'WhatsApp requiere teléfono y consentimiento'};
  if(b.es_facturacion===true) await pool.query('UPDATE contacto SET es_facturacion=false WHERE cliente_id=$1',[id]);
  const result=await pool.query(`INSERT INTO contacto(cliente_id,nombre,email,telefono,idioma,canal_preferido,es_facturacion,consentimiento_whatsapp)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[id,name,email||null,phone||null,String(b.language||b.idioma||'es'),channel,b.es_facturacion===true,channel==='whatsapp'&&b.consentimiento_whatsapp===true]);
  await audit(userId(request),'CREAR_CONTACTO','contacto',null,result.rows[0]);
  return result.rows[0];
});

fastify.put('/api/contacts/:id',async(request)=>{
  const id=Number(request.params.id);
  const existing=await pool.query('SELECT * FROM contacto WHERE id=$1',[id]);
  if(!existing.rows.length) throw {statusCode:404,message:'Contacto no encontrado'};
  await requireAssignedClient(request,existing.rows[0].cliente_id);
  const b=request.body||{};
  const name=String(b.name||b.nombre||existing.rows[0].nombre).trim();
  const email=String(b.email||existing.rows[0].email||'').trim();
  const phone=String(b.phone||b.telefono||existing.rows[0].telefono||'').trim();
  const channel=String(b.channel||b.canal_preferido||existing.rows[0].canal_preferido||'email').toLowerCase();
  if(channel==='whatsapp'&&(!phone||b.consentimiento_whatsapp!==true)) throw {statusCode:422,message:'WhatsApp requiere teléfono y consentimiento'};
  if(b.es_facturacion===true) await pool.query('UPDATE contacto SET es_facturacion=false WHERE cliente_id=$1',[existing.rows[0].cliente_id]);
  const result=await pool.query(`UPDATE contacto SET nombre=$1,email=$2,telefono=$3,idioma=$4,canal_preferido=$5,es_facturacion=$6,consentimiento_whatsapp=$7 WHERE id=$8 RETURNING *`,[name,email||null,phone||null,String(b.language||b.idioma||existing.rows[0].idioma||'es'),channel,b.es_facturacion===true||existing.rows[0].es_facturacion,channel==='whatsapp'&&b.consentimiento_whatsapp===true,id]);
  await audit(userId(request),'ACTUALIZAR_CONTACTO','contacto',existing.rows[0],result.rows[0]);
  return result.rows[0];
});

fastify.get('/api/clients/:id/commercial',async(request)=>{
  const id=Number(request.params.id);
  await requireAssignedClient(request,id);
  const result=await pool.query(`SELECT r.*,u.nombre responsable_nombre
    FROM relacion_comercial r LEFT JOIN usuario u ON u.id=r.responsable_id
    WHERE r.cliente_id=$1 ORDER BY r.creado_en DESC`,[id]);
  return result.rows;
});

fastify.post('/api/clients/:id/commercial',async(request)=>{
  const id=Number(request.params.id);
  await requireAssignedClient(request,id);
  const b=request.body||{};
  const fechaInicio=String(b.fecha_inicio||'').trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(fechaInicio)) throw {statusCode:422,message:'Indique una fecha de inicio válida'};
  const plan=String(b.plan||'Estándar').trim();
  const tarifa=Number(b.tarifa_mensual||0);
  if(!plan||tarifa<0) throw {statusCode:422,message:'Plan o tarifa no válida'};
  const responsable=Number(b.responsable_id||userId(request));
  const responsible=await pool.query('SELECT id FROM usuario WHERE id=$1 AND activo=true',[responsable]);
  if(!responsible.rows.length) throw {statusCode:422,message:'Responsable no válido'};

  await pool.query("UPDATE relacion_comercial SET estado='histórica',fecha_fin=$1,modificado_en=CURRENT_TIMESTAMP WHERE cliente_id=$2 AND estado='activo'",[fechaInicio,id]);
  const start=new Date(fechaInicio+'T00:00:00Z');
  const today=new Date();
  const pending=start>today;
  const result=await pool.query(`INSERT INTO relacion_comercial(cliente_id,fecha_inicio,plan,tarifa_mensual,condiciones_pago,responsable_id,estado,motivo)
    VALUES ($1,$2,$3,$4,$5,$6,'activo',$7) RETURNING *`,[id,fechaInicio,plan,tarifa,String(b.condiciones_pago||'30 días'),responsable,String(b.motivo||'Relación comercial creada o modificada')]);
  await pool.query(`UPDATE cliente SET estado_cliente=$1 WHERE id=$2`,[pending?'pendiente_activacion':'activo',id]);
  await audit(userId(request),'ACTUALIZAR_RELACION_COMERCIAL','relacion_comercial',null,result.rows[0]);
  return {...result.rows[0],prorrateo_recomendado:new Date(fechaInicio+'T00:00:00Z').getUTCDate()!==1};
});

fastify.get('/api/users', async (request) => {
  requireRole(request,['administrador','superadministrador']);
  return (await pool.query(`SELECT id,nombre,email,rol,activo
    FROM usuario ORDER BY nombre`)).rows;
});

fastify.post('/api/users',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const name=String(request.body?.name||request.body?.nombre||'').trim();
  const email=String(request.body?.email||'').trim().toLowerCase();
  const newRole=String(request.body?.role||request.body?.rol||'operativo').toLowerCase();
  if(!name||!email) throw {statusCode:422,message:'Nombre y correo son obligatorios'};
  if(!['operativo','administrador','superadministrador'].includes(newRole)) throw {statusCode:422,message:'Rol no válido'};
  if(newRole==='superadministrador') throw {statusCode:403,message:'Solo existe una cuenta Superadministradora protegida en esta demostración'};
  const duplicate=await pool.query('SELECT id FROM usuario WHERE email=$1',[email]);
  if(duplicate.rows.length) throw {statusCode:409,message:'Ya existe un usuario con ese correo'};
  const created=await pool.query(`INSERT INTO usuario(nombre,email,rol,activo)
    VALUES ($1,$2,$3,true) RETURNING id,nombre,email,rol,activo`,[name,email,newRole]);
  await audit(userId(request),'CREAR_USUARIO','usuario',null,created.rows[0]);
  return created.rows[0];
});

fastify.put('/api/users/:id/role',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const id=Number(request.params.id);
  const newRole=String(request.body?.role||request.body?.rol||'').toLowerCase();
  if(!['operativo','administrador','superadministrador'].includes(newRole)) throw {statusCode:422,message:'Rol no válido'};
  if(id===1) throw {statusCode:403,message:'La cuenta Superadministradora principal está protegida'};
  if(newRole==='superadministrador') throw {statusCode:403,message:'Solo existe una cuenta Superadministradora protegida'};
  if(id===userId(request)) throw {statusCode:403,message:'No puedes cambiar tu propio rol'};
  const target=await pool.query('SELECT * FROM usuario WHERE id=$1',[id]);
  if(!target.rows.length) throw {statusCode:404,message:'Usuario no encontrado'};
  if(!target.rows[0].activo) throw {statusCode:409,message:'No se puede cambiar el rol de un usuario desactivado'};
  if(id===1) throw {statusCode:403,message:'La cuenta Superadministradora principal está protegida'};
  if(role(request)==='administrador'){
    if(target.rows[0].rol==='superadministrador') throw {statusCode:403,message:'Un Administrador no puede modificar a un Superadministrador'};
    if(newRole==='superadministrador') throw {statusCode:403,message:'Un Administrador no puede asignar el rol Superadministrador'};
  }
  await pool.query('UPDATE usuario SET rol=$1 WHERE id=$2',[newRole,id]);
  await audit(userId(request),'CAMBIAR_ROL_USUARIO','usuario',{rol:target.rows[0].rol},{rol:newRole,usuario_id:id});
  return {...target.rows[0],rol:newRole};
});

fastify.post('/api/users/:id/deactivate',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const id=Number(request.params.id);
  if(id===1) throw {statusCode:403,message:'La cuenta Superadministradora principal no puede desactivarse'};
  if(id===userId(request)) throw {statusCode:403,message:'No puedes desactivar tu propia cuenta'};
  const target=await pool.query('SELECT * FROM usuario WHERE id=$1',[id]);
  if(!target.rows.length) throw {statusCode:404,message:'Usuario no encontrado'};
  if(role(request)==='administrador'&&target.rows[0].rol==='superadministrador') throw {statusCode:403,message:'Un Administrador no puede desactivar a un Superadministrador'};
  if(target.rows[0].rol==='superadministrador'&&target.rows[0].activo){
    const activeSuper=await pool.query("SELECT COUNT(*)::int AS count FROM usuario WHERE activo=true AND rol='superadministrador'");
    if(activeSuper.rows[0].count<=1) throw {statusCode:409,message:'No puedes desactivar al último Superadministrador activo'};
  }
  await pool.query('UPDATE usuario SET activo=false WHERE id=$1',[id]);
  await pool.query('UPDATE asignacion_cliente SET hasta=CURRENT_TIMESTAMP WHERE usuario_id=$1 AND (hasta IS NULL OR hasta>=CURRENT_TIMESTAMP)',[id]);
  await audit(userId(request),'DESACTIVAR_USUARIO','usuario',{activo:true},{activo:false,usuario_id:id});
  return {...target.rows[0],activo:false};
});

fastify.get('/api/assignments', async (request) => {
  const result = await pool.query(`SELECT ac.usuario_id,ac.cliente_id,u.nombre usuario_nombre,c.razon_social
    FROM asignacion_cliente ac
    JOIN usuario u ON u.id=ac.usuario_id
    JOIN cliente c ON c.id=ac.cliente_id
    WHERE ac.hasta IS NULL OR ac.hasta >= CURRENT_TIMESTAMP
    ORDER BY c.razon_social,u.nombre`);
  return result.rows;
});

fastify.put('/api/clients/:id/assignment', async (request) => {
  const clientId=Number(request.params.id);
  const userIdToAssign=Number(request.body?.usuario_id);
  if (!userIdToAssign) throw { statusCode:422,message:'Seleccione un usuario operativo' };
  const user=await pool.query("SELECT id FROM usuario WHERE id=$1 AND rol='operativo' AND activo=true",[userIdToAssign]);
  if (!user.rows.length) throw { statusCode:422,message:'El usuario seleccionado no es operativo' };
  const client=await pool.query('SELECT id FROM cliente WHERE id=$1',[clientId]);
  if (!client.rows.length) throw { statusCode:404,message:'Cliente no encontrado' };
  await pool.query(`INSERT INTO asignacion_cliente(usuario_id,cliente_id)
    VALUES ($1,$2) ON CONFLICT (usuario_id,cliente_id)
    DO UPDATE SET hasta=NULL,desde=CURRENT_TIMESTAMP`,[userIdToAssign,clientId]);
  await audit(userId(request),'ASIGNAR_CLIENTE','asignacion_cliente',null,{cliente_id:clientId,usuario_id:userIdToAssign});
  return {ok:true};
});

fastify.delete('/api/clients/:id/assignment/:usuarioId', async (request) => {
  const clientId=Number(request.params.id);
  const operativeId=Number(request.params.usuarioId);
  await pool.query('DELETE FROM asignacion_cliente WHERE usuario_id=$1 AND cliente_id=$2',[operativeId,clientId]);
  await audit(userId(request),'DESASIGNAR_CLIENTE','asignacion_cliente',{usuario_id:operativeId,cliente_id:clientId},null);
  return {ok:true};
});

fastify.get('/api/delegations', async (request) => {
  return (await pool.query(`SELECT d.*,uo.nombre usuario_origen,us.nombre usuario_suplente
    FROM delegacion d
    JOIN usuario uo ON uo.id=d.usuario_origen_id
    JOIN usuario us ON us.id=d.usuario_suplente_id
    WHERE d.hasta >= CURRENT_TIMESTAMP
    ORDER BY d.hasta DESC`)).rows;
});

fastify.post('/api/delegations', async (request) => {
  const origin=Number(request.body?.usuario_origen_id);
  const substitute=Number(request.body?.usuario_suplente_id);
  const until=request.body?.hasta;
  if (!origin || !substitute) throw { statusCode:422,message:'Seleccione origen y suplente' };
  if (origin===substitute) throw { statusCode:422,message:'El suplente debe ser diferente del usuario origen' };
  if (!until || Number.isNaN(Date.parse(until)) || new Date(until)<=new Date()) throw { statusCode:422,message:'La caducidad debe ser una fecha futura' };
  await pool.query(`INSERT INTO delegacion(usuario_origen_id,usuario_suplente_id,hasta,motivo)
    VALUES ($1,$2,$3,$4)`,[origin,substitute,until,String(request.body?.motivo||'Vacaciones o cobertura temporal')]);
  await audit(userId(request),'CREAR_DELEGACION','delegacion',null,{usuario_origen_id:origin,usuario_suplente_id:substitute,hasta:until});
  return {ok:true};
});

fastify.get('/api/invoices', async (request) => {
  const params = [];
  let scope = '';
  if (role(request) === 'operativo') {
    scope = ` WHERE f.cliente_id IN (SELECT cliente_id FROM asignacion_cliente WHERE usuario_id=$1)`;
    params.push(userId(request));
  }
  return (await pool.query(`SELECT f.*,c.razon_social,c.identificador_fiscal,fc.proyecto,fc.linea_negocio,
    COALESCE((SELECT json_agg(l.* ORDER BY l.id) FROM linea_factura l WHERE l.factura_id=f.id),'[]') lineas
    FROM factura f JOIN cliente c ON c.id=f.cliente_id LEFT JOIN factura_categoria fc ON fc.factura_id=f.id${scope} ORDER BY f.id DESC`, params)).rows;
});

fastify.post('/api/invoices', async (request) => {
  const b = request.body;
  const lines = Array.isArray(b.lines) ? b.lines : [];
  if (!b.cliente_id || !lines.length) throw { statusCode: 422, message: 'Seleccione cliente y añada al menos una línea' };
  const client = await pool.query('SELECT * FROM cliente WHERE id=$1',[b.cliente_id]);
  if (!client.rows.length) throw { statusCode: 422, message: 'Cliente no encontrado' };
  await requireAssignedClient(request, b.cliente_id);
  const relationship=await pool.query("SELECT fecha_inicio FROM relacion_comercial WHERE cliente_id=$1 AND estado='activo' ORDER BY creado_en DESC LIMIT 1",[b.cliente_id]);
  if(relationship.rows.length&&new Date(relationship.rows[0].fecha_inicio+'T00:00:00Z')>new Date()) throw {statusCode:409,message:'No se pueden crear facturas antes de la fecha de inicio de la relación'};
  const base = lines.reduce((sum,l)=>sum+Number(l.quantity||1)*Number(l.unit_price||0),0);
  const discount = Math.min(Math.max(Number(b.discount||0),0),100);
  const taxable = base*(1-discount/100);
  const tax = lines.reduce((sum,l)=>sum+Number(l.quantity||1)*Number(l.unit_price||0)*Number(l.tax_rate||21)/100,0)*(1-discount/100);
  const total = taxable+tax;
  const threshold = await pool.query("SELECT valor FROM configuracion_global WHERE clave='umbral_aprobacion'");
  const needsApproval = Boolean(b.modify_manually)||total>Number(threshold.rows[0]?.valor||5000);
  const invoice = await pool.query(`INSERT INTO factura(cliente_id,estado_documental,moneda,base_imponible,impuestos,total,modificacion_manual,motivo)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[b.cliente_id,needsApproval?'pendiente_aprobacion':'borrador',client.rows[0].moneda,taxable,tax,total,Boolean(b.modify_manually),b.reason||null]);
  for (const l of lines) {
    await pool.query(`INSERT INTO linea_factura(factura_id,concepto,cantidad,precio_unitario,descuento,porcentaje_impuesto,importe)
      VALUES ($1,$2,$3,$4,$5,$6,$7)`,[invoice.rows[0].id,l.description||'Concepto',Number(l.quantity||1),Number(l.unit_price||0),discount,Number(l.tax_rate||21),Number(l.quantity||1)*Number(l.unit_price||0)*(1-discount/100)]);
  }
  if (needsApproval) await pool.query(`INSERT INTO solicitud_excepcion(factura_id,solicitante_id,tipo,importe,estado,motivo)
    VALUES ($1,$2,'factura_manual',$3,'pendiente',$4)`,[invoice.rows[0].id,userId(request),total,b.reason||'Factura sometida a revisión']);
  await audit(userId(request),'CREAR_FACTURA','factura',null,invoice.rows[0]);
  return invoice.rows[0];
});

fastify.put('/api/invoices/:id/schedule',async(request)=>{
  const id=Number(request.params.id);
  await requireInvoiceAccess(request,id);
  const date=String(request.body?.fecha||'').trim();
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)||new Date(date+'T00:00:00Z')<=new Date()) throw {statusCode:422,message:'Indique una fecha futura válida'};
  const invoice=await pool.query('SELECT * FROM factura WHERE id=$1',[id]);
  if(!invoice.rows.length) throw {statusCode:404,message:'Factura no encontrada'};
  if(invoice.rows[0].estado_documental==='emitida') throw {statusCode:409,message:'Una factura emitida no puede reprogramarse'};
  await pool.query('UPDATE factura SET fecha_emision_programada=$1 WHERE id=$2',[date,id]);
  await audit(userId(request),'PROGRAMAR_EMISION_FACTURA','factura',invoice.rows[0],{fecha_emision_programada:date});
  return {ok:true,fecha_emision_programada:date};
});

fastify.delete('/api/invoices/:id/schedule',async(request)=>{
  const id=Number(request.params.id);
  await requireInvoiceAccess(request,id);
  await pool.query('UPDATE factura SET fecha_emision_programada=NULL WHERE id=$1',[id]);
  await audit(userId(request),'CANCELAR_PROGRAMACION_FACTURA','factura',null,{factura_id:id});
  return {ok:true};
});

fastify.post('/api/invoices/:id/emit', async (request) => {
  const id=Number(request.params.id);
  await requireInvoiceAccess(request, id);
  const before=await pool.query('SELECT * FROM factura WHERE id=$1',[id]);
  if (!before.rows.length) throw {statusCode:404,message:'Factura no encontrada'};
  if (before.rows[0].estado_documental==='pendiente_aprobacion') throw {statusCode:409,message:'La factura está pendiente de aprobación'};
  if (before.rows[0].estado_documental==='emitida') {
    try { await createImmutableInvoicePdf(id); } catch (pdfError) { fastify.log.error({err:pdfError,invoiceId:id},'PDF regeneration deferred'); }
    return before.rows[0];
  }
  const client=await pool.query('SELECT * FROM cliente WHERE id=$1',[before.rows[0].cliente_id]);
  const relationship=await pool.query("SELECT fecha_inicio FROM relacion_comercial WHERE cliente_id=$1 AND estado='activo' ORDER BY creado_en DESC LIMIT 1",[before.rows[0].cliente_id]);
  if(relationship.rows.length&&new Date(relationship.rows[0].fecha_inicio+'T00:00:00Z')>new Date()) throw {statusCode:409,message:'No se puede emitir antes de la fecha de inicio de la relación'};
  if (!client.rows[0].identificador_fiscal) throw {statusCode:422,message:'Faltan datos fiscales imprescindibles del cliente'};
  const number=await nextInvoiceNumber();
  const result=await pool.query(`UPDATE factura SET estado_documental='emitida',estado_cobro='pendiente',estado_envio='pendiente',numero_factura=$1,
    fecha_emision=CURRENT_DATE,fecha_vencimiento=CURRENT_DATE+INTERVAL '30 days' WHERE id=$2 RETURNING *`,[number,id]);
  await pool.query("INSERT INTO historial_estado_factura(factura_id,tipo_estado,estado_nuevo,usuario_id) VALUES ($1,'documental','emitida',$2)",[id,userId(request)]);
  try { await createImmutableInvoicePdf(id); } catch (pdfError) { fastify.log.error({err:pdfError,invoiceId:id},'PDF generation deferred'); }
  await audit(userId(request),'EMITIR_FACTURA','factura',before.rows[0],result.rows[0]);
  return result.rows[0];
});

fastify.delete('/api/invoices/:id', async (request) => {
  const id=Number(request.params.id);
  await requireInvoiceAccess(request, id);
  const invoice=await pool.query('SELECT * FROM factura WHERE id=$1',[id]);
  if (!invoice.rows.length) throw {statusCode:404,message:'Factura no encontrada'};
  if (invoice.rows[0].estado_documental==='emitida'||invoice.rows[0].estado_documental==='rectificada') {
    throw {statusCode:409,message:'Una factura emitida no puede borrarse'};
  }
  await pool.query('DELETE FROM linea_factura WHERE factura_id=$1',[id]);
  await pool.query('DELETE FROM solicitud_excepcion WHERE factura_id=$1',[id]);
  await pool.query('DELETE FROM factura WHERE id=$1',[id]);
  await audit(userId(request),'BORRAR_BORRADOR','factura',invoice.rows[0],null);
  return {ok:true};
});

fastify.get('/api/invoices/:id/pdf', async (request,reply) => {
  const id=Number(request.params.id);
  await requireInvoiceAccess(request, id);
  const result=await pool.query(`SELECT f.*,c.razon_social,c.identificador_fiscal,c.direccion FROM factura f JOIN cliente c ON c.id=f.cliente_id WHERE f.id=$1`,[id]);
  if(!result.rows.length) throw {statusCode:404,message:'Factura no encontrada'};
  const invoice=result.rows[0];
  if(invoice.estado_documental!=='emitida') throw {statusCode:409,message:'Solo se puede descargar una factura emitida'};
  const immutable=await createImmutableInvoicePdf(id);
  const pdfBuffer=await fs.readFile(immutable.ruta_pdf);
  const actualHash=crypto.createHash('sha256').update(pdfBuffer).digest('hex');
  if(actualHash!==immutable.hash_pdf) {
    await audit(userId(request),'RECHAZAR_PDF_MODIFICADO','factura',null,{factura_id:id,hash_esperado:immutable.hash_pdf,hash_recibido:actualHash});
    throw {statusCode:409,message:'El archivo almacenado difiere de la versión emitida y no puede descargarlo'};
  }
  reply.header('Content-Type','application/pdf');
  reply.header('Content-Disposition',`attachment; filename="${invoice.numero_factura}.pdf"`);
  reply.header('X-Invoice-SHA256',immutable.hash_pdf);
  await audit(userId(request),'DESCARGAR_PDF','factura',null,{factura_id:id,hash_pdf:immutable.hash_pdf});
  return reply.send(pdfBuffer);
});

fastify.post('/api/invoices/:id/send',async(request)=>{
  const id=Number(request.params.id);
  await requireInvoiceAccess(request, id);
  await pool.query("UPDATE factura SET estado_envio='enviado',ultima_fecha_envio=CURRENT_TIMESTAMP WHERE id=$1",[id]);
  await pool.query("INSERT INTO mensaje(factura_id,canal,estado_entrega) VALUES ($1,'email','enviado')",[id]);
  await audit(userId(request),'SIMULAR_ENVIO','factura',null,{factura_id:id});
  return {ok:true,estado:'enviado'};
});

fastify.post('/api/invoices/:id/pay',async(request)=>{
  const id=Number(request.params.id);
  await requireInvoiceAccess(request, id);
  const key=String(request.headers['idempotency-key']||request.body?.idempotency_key||`pay-${id}-${Date.now()}`);
  const duplicate=await pool.query('SELECT id FROM movimiento_cobro WHERE id_externo=$1',[key]);
  if(duplicate.rows.length) return {ok:true,duplicate:true};
  const invoice=await pool.query('SELECT * FROM factura WHERE id=$1',[id]);
  if(!invoice.rows.length) throw {statusCode:404,message:'Factura no encontrada'};
  if(invoice.rows[0].estado_documental!=='emitida') throw {statusCode:409,message:'Solo se puede cobrar una factura emitida'};
  const requested=Number(request.body?.amount);
  const amount=requested>0?requested:Number(invoice.rows[0].total);
  const total=Number(invoice.rows[0].total);
  if(amount>total) {
    await pool.query("INSERT INTO movimiento_cobro(origen,id_externo,importe,moneda,estado) VALUES ('stripe',$1,$2,$3,'revision')",[key,amount,invoice.rows[0].moneda]);
    await pool.query("UPDATE factura SET estado_cobro='cobro_excesivo' WHERE id=$1",[id]);
    await audit(userId(request),'REGISTRAR_COBRO_EXCESIVO','factura',null,{factura_id:id,amount,idempotencyKey:key});
    return {ok:true,duplicate:false,estado:'cobro_excesivo',amount};
  }
  if(amount<total) {
    await pool.query("INSERT INTO movimiento_cobro(origen,id_externo,importe,moneda,estado) VALUES ('stripe',$1,$2,$3,'aplicado')",[key,amount,invoice.rows[0].moneda]);
    await pool.query("UPDATE factura SET estado_cobro='parcialmente_conciliada' WHERE id=$1",[id]);
    await audit(userId(request),'REGISTRAR_COBRO_PARCIAL','factura',null,{factura_id:id,amount,idempotencyKey:key});
    return {ok:true,duplicate:false,estado:'parcialmente_conciliada',amount};
  }
  await pool.query("INSERT INTO movimiento_cobro(origen,id_externo,importe,moneda,estado) VALUES ('stripe',$1,$2,$3,'aplicado')",[key,amount,invoice.rows[0].moneda]);
  await pool.query("UPDATE factura SET estado_cobro='pagada' WHERE id=$1",[id]);
  await audit(userId(request),'REGISTRAR_COBRO','factura',null,{factura_id:id,idempotencyKey:key});
  return {ok:true,duplicate:false,estado:'pagada',amount};
});

fastify.post('/api/invoices/:id/dispute',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const id=Number(request.params.id);
  const invoice=await pool.query("SELECT * FROM factura WHERE id=$1 AND estado_documental='emitida'",[id]);
  if(!invoice.rows.length) throw {statusCode:404,message:'Factura emitida no encontrada'};
  const reason=String(request.body?.reason||'').trim();
  if(!reason) throw {statusCode:422,message:'El motivo de la disputa es obligatorio'};
  const reviewDate=request.body?.review_date||null;
  await pool.query(`UPDATE factura SET en_disputa=true,motivo_disputa=$1,fecha_revision_disputa=$2 WHERE id=$3`,[reason,reviewDate,id]);
  await audit(userId(request),'MARCAR_FACTURA_EN_DISPUTA','factura',invoice.rows[0],{en_disputa:true,motivo:reason,fecha_revision:reviewDate});
  return {ok:true,en_disputa:true};
});

fastify.post('/api/invoices/:id/resolve-dispute',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const id=Number(request.params.id);
  const invoice=await pool.query('SELECT * FROM factura WHERE id=$1',[id]);
  if(!invoice.rows.length) throw {statusCode:404,message:'Factura no encontrada'};
  await pool.query(`UPDATE factura SET en_disputa=false,motivo_disputa=NULL,fecha_revision_disputa=NULL WHERE id=$1`,[id]);
  await audit(userId(request),'RESOLVER_DISPUTA_FACTURA','factura',invoice.rows[0],{en_disputa:false});
  return {ok:true,en_disputa:false};
});

fastify.post('/api/invoices/:id/write-off',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const id=Number(request.params.id);
  const invoice=await pool.query("SELECT * FROM factura WHERE id=$1 AND estado_documental='emitida'",[id]);
  if(!invoice.rows.length) throw {statusCode:404,message:'Factura emitida no encontrada'};
  const type=String(request.body?.type||'');
  const reason=String(request.body?.reason||'').trim();
  if(!['anulada','incobrable'].includes(type)) throw {statusCode:422,message:'Tipo de baja no válido'};
  if(!reason) throw {statusCode:422,message:'El motivo de la baja contable es obligatorio'};
  await pool.query(`INSERT INTO solicitud_excepcion(factura_id,solicitante_id,tipo,importe,estado,motivo)
    VALUES ($1,$2,$3,$4,'pendiente',$5)`,[id,userId(request),'baja_contable',invoice.rows[0].total,`${type}: ${reason}`]);
  await audit(userId(request),'SOLICITAR_BAJA_CONTABLE','factura',invoice.rows[0],{type,reason});
  return {ok:true,pending:true};
});

fastify.post('/api/invoices/:id/rectify',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const id=Number(request.params.id);
  const original=await pool.query('SELECT * FROM factura WHERE id=$1',[id]);
  if(!original.rows.length) throw {statusCode:404,message:'Factura no encontrada'};
  if(original.rows[0].estado_documental!=='emitida') throw {statusCode:409,message:'Solo se puede rectificar una factura emitida'};
  const amount=Number(request.body?.amount);
  const reason=String(request.body?.reason||'').trim();
  if(!(amount<0)) throw {statusCode:422,message:'La rectificativa debe tener un importe negativo'};
  if(!reason) throw {statusCode:422,message:'El motivo de rectificación es obligatorio'};
  const threshold=await pool.query("SELECT valor FROM configuracion_global WHERE clave='umbral_aprobacion'");
  const needsApproval=Math.abs(amount)>Number(threshold.rows[0]?.valor||5000);
  const rectification=await pool.query(`INSERT INTO factura(cliente_id,numero_factura,tipo,estado_documental,estado_cobro,estado_envio,moneda,base_imponible,impuestos,total,factura_rectifica_id,motivo)
    VALUES ($1,NULL,'rectificativa',$2,NULL,'pendiente',$3,$4,$5,$6,$7,$8) RETURNING *`,[
      original.rows[0].cliente_id,needsApproval?'pendiente_aprobacion':'borrador',original.rows[0].moneda,
      amount,0,amount,id,reason
    ]);
  await pool.query(`INSERT INTO linea_factura(factura_id,concepto,cantidad,precio_unitario,descuento,porcentaje_impuesto,importe)
    VALUES ($1,$2,1,$3,0,0,$3)`,[rectification.rows[0].id,'Rectificación',amount]);
  if(needsApproval) await pool.query(`INSERT INTO solicitud_excepcion(factura_id,solicitante_id,tipo,importe,estado,motivo)
    VALUES ($1,$2,'rectificativa',$3,'pendiente',$4)`,[rectification.rows[0].id,userId(request),Math.abs(amount),reason]);
  await audit(userId(request),'CREAR_RECTIFICATIVA','factura',original.rows[0],rectification.rows[0]);
  return rectification.rows[0];
});

fastify.get('/api/balance/:invoiceId',async(request)=>{
  const id=Number(request.params.invoiceId);
  await requireInvoiceAccess(request,id);
  const invoice=await pool.query('SELECT * FROM factura WHERE id=$1',[id]);
  if(!invoice.rows.length) throw {statusCode:404,message:'Factura no encontrada'};
  const reconciled=await pool.query(`SELECT COALESCE(SUM(c.importe_aplicado),0)::numeric AS aplicado
    FROM conciliacion c WHERE c.factura_id=$1 AND c.deshecha=false`,[id]);
  const movements=await pool.query(`SELECT mc.*,c.importe_aplicado,c.deshecha,c.fecha conciliado_en
    FROM movimiento_cobro mc LEFT JOIN conciliacion c ON c.movimiento_id=mc.id AND c.factura_id=$1
    WHERE c.id IS NOT NULL ORDER BY mc.fecha DESC`,[id]);
  const applied=Number(reconciled.rows[0].applied||0);
  const total=Number(invoice.rows[0].total||0);
  return {factura:invoice.rows[0],total,cobrado:applied,pendiente:Math.max(total-applied,0),movimientos:movements.rows};
});

fastify.get('/api/reconciliation',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  return (await pool.query(`SELECT mc.*,c.id conciliacion_id,c.factura_id,c.importe_aplicado,c.deshecha,
    f.numero_factura,cl.razon_social
    FROM movimiento_cobro mc
    LEFT JOIN conciliacion c ON c.movimiento_id=mc.id AND c.deshecha=false
    LEFT JOIN factura f ON f.id=c.factura_id
    LEFT JOIN cliente cl ON cl.id=f.cliente_id
    ORDER BY mc.fecha DESC`)).rows;
});

fastify.post('/api/reconciliation/:movementId/apply',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const movementId=Number(request.params.movementId);
  const invoiceId=Number(request.body?.factura_id);
  const amount=Number(request.body?.importe);
  if(!invoiceId||amount<=0) throw {statusCode:422,message:'Factura e importe son obligatorios'};
  const duplicate=await pool.query(`SELECT id FROM conciliacion WHERE movimiento_id=$1 AND factura_id=$2 AND deshecha=false`,[movementId,invoiceId]);
  if(duplicate.rows.length) return {ok:true,duplicate:true};
  const movement=await pool.query('SELECT * FROM movimiento_cobro WHERE id=$1',[movementId]);
  const invoice=await pool.query('SELECT * FROM factura WHERE id=$1',[invoiceId]);
  if(!movement.rows.length||!invoice.rows.length) throw {statusCode:404,message:'Movimiento o factura no encontrada'};
  if(amount>Number(movement.rows[0].importe)) throw {statusCode:422,message:'El importe aplicado excede el movimiento'};
  await pool.query(`INSERT INTO conciliacion(movimiento_id,factura_id,importe_aplicado,realizada_por)
    VALUES ($1,$2,$3,$4)`,[movementId,invoiceId,amount,userId(request)]);
  const reconciled=await pool.query(`SELECT COALESCE(SUM(importe_aplicado),0)::numeric aplicado FROM conciliacion
    WHERE factura_id=$1 AND deshecha=false`,[invoiceId]);
  const applied=Number(reconciled.rows[0].applied);
  const status=applied>=Number(invoice.rows[0].total)?'pagada':'parcialmente_conciliada';
  await pool.query('UPDATE factura SET estado_cobro=$1 WHERE id=$2',[status,invoiceId]);
  await audit(userId(request),'CONCILIAR_COBRO','conciliacion',null,{movementId,invoiceId,amount,status});
  return {ok:true,duplicate:false,status};
});

fastify.post('/api/reconciliation/:conciliationId/undo',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const id=Number(request.params.conciliationId);
  const reason=String(request.body?.reason||'').trim();
  if(!reason) throw {statusCode:422,message:'El motivo de deshacer es obligatorio'};
  const result=await pool.query('SELECT * FROM conciliacion WHERE id=$1',[id]);
  if(!result.rows.length) throw {statusCode:404,message:'Conciliación no encontrada'};
  await pool.query(`UPDATE conciliacion SET deshecha=true,fecha_deshecho=CURRENT_TIMESTAMP,motivo_deshecho=$1 WHERE id=$2`,[reason,id]);
  await pool.query("UPDATE factura SET estado_cobro='pendiente' WHERE id=$1",[result.rows[0].factura_id]);
  await audit(userId(request),'DESHACER_CONCILIACION','conciliacion',result.rows[0],{deshecha:true,reason});
  return {ok:true};
});

fastify.get('/api/my-requests',async(request)=>{
  const result=await pool.query(`SELECT s.*,f.numero_factura,f.total,c.razon_social
    FROM solicitud_excepcion s
    LEFT JOIN factura f ON f.id=s.factura_id
    LEFT JOIN cliente c ON c.id=f.cliente_id
    WHERE s.solicitante_id=$1
    ORDER BY s.fecha DESC`,[userId(request)]);
  return result.rows;
});

fastify.get('/api/messages',async(request)=>{
  const params=[];
  let sql=`SELECT m.*,f.numero_factura,c.razon_social,co.nombre contacto_nombre,co.email contacto_email,
    co.canal_preferido
    FROM mensaje m
    JOIN factura f ON f.id=m.factura_id
    JOIN cliente c ON c.id=f.cliente_id
    LEFT JOIN contacto co ON co.cliente_id=c.id AND co.es_facturacion=true`;
  if(role(request)==='operativo'){
    sql+=` WHERE f.cliente_id IN (SELECT cliente_id FROM asignacion_cliente WHERE usuario_id=$1)`;
    params.push(userId(request));
  }
  sql+=' ORDER BY m.fecha DESC';
  return (await pool.query(sql,params)).rows;
});

fastify.get('/api/invoices/:id/messages',async(request)=>{
  const id=Number(request.params.id);
  await requireInvoiceAccess(request,id);
  return (await pool.query(`SELECT * FROM mensaje WHERE factura_id=$1 ORDER BY fecha DESC`,[id])).rows;
});

fastify.get('/api/approvals',async(request)=> {
  return (await pool.query(`SELECT s.*,f.numero_factura,f.total,c.razon_social
  FROM solicitud_excepcion s LEFT JOIN factura f ON f.id=s.factura_id LEFT JOIN cliente c ON c.id=f.cliente_id
  WHERE s.estado='pendiente' ORDER BY s.fecha DESC`)).rows;
});

fastify.post('/api/approvals/:id/:decision',async(request)=>{
  const id=Number(request.params.id),decision=request.params.decision;
  const comment=String(request.body?.comment||'').trim();
  if(decision==='rechazar'&&!comment) throw {statusCode:422,message:'El comentario es obligatorio al rechazar'};
  const result=await pool.query(`SELECT s.*,f.* FROM solicitud_excepcion s LEFT JOIN factura f ON f.id=s.factura_id WHERE s.id=$1`,[id]);
  if(!result.rows.length) throw {statusCode:404,message:'Solicitud no encontrada'};
  const row=result.rows[0];
  if(Number(row.solicitante_id)===userId(request)) throw {statusCode:409,message:'No puedes aprobar tu propia solicitud'};
  if(decision==='aprobar'&&role(request)!=='superadministrador'){
    const threshold=await pool.query("SELECT valor FROM configuracion_global WHERE clave='umbral_aprobacion'");
    if(Number(row.importe)>Number(threshold.rows[0]?.valor||5000)) throw {statusCode:403,message:'Esta solicitud requiere un Superadministrador'};
  }
  await pool.query(`UPDATE solicitud_excepcion SET estado=$1,aprobador_id=$2,comentario_aprobador=$3,fecha_resolucion=CURRENT_TIMESTAMP WHERE id=$4`,[decision==='aprobar'?'aprobada':'rechazada',userId(request),comment,id]);
  if(decision==='rechazar'&&row.factura_id) await pool.query("UPDATE factura SET estado_documental='borrador' WHERE id=$1",[row.factura_id]);
  if(decision==='aprobar'&&row.factura_id){
    const threshold=await pool.query("SELECT valor FROM configuracion_global WHERE clave='umbral_aprobacion'");
    if(Number(row.importe)>Number(threshold.rows[0]?.valor||5000)&&role(request)!=='superadministrador') throw {statusCode:403,message:'Requiere autorización de Superadministrador'};
    const number=await nextInvoiceNumber();
    await pool.query(`UPDATE factura SET estado_documental='emitida',estado_cobro='pendiente',estado_envio='pendiente',numero_factura=$1,
      fecha_emision=CURRENT_DATE,fecha_vencimiento=CURRENT_DATE+INTERVAL '30 days' WHERE id=$2`,[number,row.factura_id]);
    try { await createImmutableInvoicePdf(row.factura_id); } catch (pdfError) { fastify.log.error({err:pdfError,invoiceId:row.factura_id},'Approved invoice PDF generation deferred'); }
  }
  await audit(userId(request),decision==='aprobar'?'APROBAR_SOLICITUD':'RECHAZAR_SOLICITUD','solicitud_excepcion',null,{id,comment});
  return {ok:true,decision};
});

fastify.get('/api/accounting-periods',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  return (await pool.query(`SELECT p.*,u.nombre cerrado_por_nombre
    FROM periodo_contable p LEFT JOIN usuario u ON u.id=p.cerrado_por
    ORDER BY p.inicio DESC`)).rows;
});

fastify.post('/api/accounting-periods/:year/:month/close',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const year=Number(request.params.year);const month=Number(request.params.month);
  if(month<1||month>12) throw {statusCode:422,message:'Mes no válido'};
  const start=`${year}-${String(month).padStart(2,'0')}-01`;
  const end=new Date(Date.UTC(year,month,0)).toISOString().slice(0,10);
  const existing=await pool.query('SELECT * FROM periodo_contable WHERE tipo=$1 AND inicio=$2 AND fin=$3',['mensual',start,end]);
  if(existing.rows.length&&existing.rows[0].estado==='cerrado') throw {statusCode:409,message:'El periodo ya está cerrado'};
  const period=existing.rows.length?existing.rows[0]:((await pool.query(`INSERT INTO periodo_contable(tipo,inicio,fin,estado,cerrado_por,cerrado_en)
    VALUES ('mensual',$1,$2,'cerrado',$3,CURRENT_TIMESTAMP) RETURNING *`,[start,end,userId(request)])).rows[0]);
  await pool.query("UPDATE factura SET estado_documental=estado_documental WHERE fecha_emision BETWEEN $1 AND $2",[start,end]);
  await audit(userId(request),'CERRAR_PERIODO_CONTABLE','periodo_contable',null,{periodo_id:period.id,mes:month,year});
  return period;
});

fastify.post('/api/accounting-periods/:id/reopen',async(request)=>{
  requireRole(request,['superadministrador']);
  const reason=String(request.body?.reason||'').trim();
  if(!reason) throw {statusCode:422,message:'El motivo de reapertura es obligatorio'};
  const id=Number(request.params.id);
  const period=await pool.query('SELECT * FROM periodo_contable WHERE id=$1',[id]);
  if(!period.rows.length) throw {statusCode:404,message:'Periodo no encontrado'};
  await pool.query(`UPDATE periodo_contable SET estado='abierto',motivo_reapertura=$1 WHERE id=$2`,[reason,id]);
  await audit(userId(request),'REABRIR_PERIODO_CONTABLE','periodo_contable',period.rows[0],{reason});
  return {ok:true};
});

fastify.get('/api/annual-reviews',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const year=Number(request.query?.year)||new Date().getFullYear();
  return (await pool.query(`SELECT c.id cliente_id,c.razon_social,r.plan,r.tarifa_mensual,
      rv.id revision_id,rv.plan_nuevo,rv.tarifa_nueva,rv.decision,rv.fecha
    FROM cliente c
    LEFT JOIN LATERAL (SELECT * FROM relacion_comercial WHERE cliente_id=c.id ORDER BY fecha_inicio DESC,id DESC LIMIT 1) r ON true
    LEFT JOIN revision_anual_plan rv ON rv.cliente_id=c.id AND rv.anio=$1
    ORDER BY c.razon_social`,[year])).rows;
});

fastify.post('/api/clients/:id/annual-review',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const clientId=Number(request.params.id),year=Number(request.body?.year)||new Date().getFullYear();
  const decision=String(request.body?.decision||'').trim();
  const plan=String(request.body?.plan||'').trim();
  const tariff=Number(request.body?.tariff);
  if(!decision||!plan||!Number.isFinite(tariff)||tariff<0) throw {statusCode:422,message:'Complete la decisión, el plan y una tarifa válida'};
  const current=await pool.query('SELECT * FROM relacion_comercial WHERE cliente_id=$1 ORDER BY fecha_inicio DESC,id DESC LIMIT 1',[clientId]);
  if(!current.rows.length) throw {statusCode:409,message:'El cliente no tiene relación comercial para revisar'};
  const priorReview=await pool.query('SELECT id FROM revision_anual_plan WHERE cliente_id=$1 AND anio=$2',[clientId,year]);
  if(priorReview.rows.length) throw {statusCode:409,message:'La revisión anual de este cliente ya está registrada'};
  const previous=current.rows[0];
  const saved=await pool.query(`INSERT INTO revision_anual_plan(cliente_id,anio,plan_anterior,plan_nuevo,tarifa_anterior,tarifa_nueva,decision,usuario_id)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`,[clientId,year,previous.plan,plan,previous.tarifa_mensual,tariff,decision,userId(request)]);
  if(request.body?.apply===true){
    await pool.query('UPDATE relacion_comercial SET plan=$1,tarifa_mensual=$2,modificado_en=CURRENT_TIMESTAMP WHERE id=$3',[plan,tariff,previous.id]);
    await pool.query('UPDATE configuracion_recurrente SET importe_mensual=$1 WHERE relacion_id=$2 AND activa=true',[tariff,previous.id]);
  }
  await audit(userId(request),'REVISION_ANUAL_PLAN','revision_anual_plan',previous,saved.rows[0]);
  return saved.rows[0];
});

fastify.get('/api/tags',async(request)=>{
  const clientId=Number(request.query?.client_id)||0;
  if(!clientId) return (await pool.query('SELECT * FROM etiqueta ORDER BY nombre')).rows;
  await requireAssignedClient(request,clientId);
  return (await pool.query(`SELECT e.*,(ce.cliente_id IS NOT NULL) asignada
    FROM etiqueta e LEFT JOIN cliente_etiqueta ce ON ce.etiqueta_id=e.id AND ce.cliente_id=$1 ORDER BY e.nombre`,[clientId])).rows;
});

fastify.post('/api/tags',async(request)=>{
  const name=String(request.body?.name||'').trim();
  const color=/^#[0-9a-f]{6}$/i.test(String(request.body?.color||''))?String(request.body.color):'#54756a';
  if(!name) throw {statusCode:422,message:'El nombre de la etiqueta es obligatorio'};
  const result=await pool.query('INSERT INTO etiqueta(nombre,color) VALUES ($1,$2) ON CONFLICT(nombre) DO UPDATE SET color=EXCLUDED.color RETURNING *',[name,color]);
  await audit(userId(request),'CREAR_ETIQUETA','etiqueta',null,result.rows[0]);
  return result.rows[0];
});

fastify.put('/api/clients/:id/tags',async(request)=>{
  const clientId=Number(request.params.id);await requireAssignedClient(request,clientId);
  const ids=Array.isArray(request.body?.tagIds)?request.body.tagIds.map(Number).filter(Number.isInteger):[];
  await pool.query('DELETE FROM cliente_etiqueta WHERE cliente_id=$1',[clientId]);
  for(const tagId of ids) await pool.query('INSERT INTO cliente_etiqueta(cliente_id,etiqueta_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[clientId,tagId]);
  await audit(userId(request),'ACTUALIZAR_ETIQUETAS_CLIENTE','cliente',null,{cliente_id:clientId,tag_ids:ids});
  return {ok:true,tagIds:ids};
});

fastify.get('/api/goals',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const [goals,totals]=await Promise.all([
    pool.query('SELECT * FROM objetivo_facturacion ORDER BY periodo DESC'),
    pool.query(`SELECT COALESCE(SUM(total) FILTER(WHERE estado_documental='emitida'),0)::numeric facturado,
      COALESCE(SUM(total) FILTER(WHERE estado_cobro='pagada'),0)::numeric cobrado FROM factura`)
  ]);
  return {goals:goals.rows,totals:totals.rows[0]};
});

fastify.put('/api/goals',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const periodType=request.body?.type==='anual'?'anual':'mensual';
  const period=String(request.body?.period||'');
  const billed=Number(request.body?.billed),collected=Number(request.body?.collected);
  if(!/^\d{4}(-\d{2})?$/.test(period)||!Number.isFinite(billed)||billed<0||!Number.isFinite(collected)||collected<0) throw {statusCode:422,message:'Periodo u objetivos no válidos'};
  const result=await pool.query(`INSERT INTO objetivo_facturacion(tipo_periodo,periodo,importe_objetivo_facturado,importe_objetivo_cobrado,actualizado_por)
    VALUES ($1,$2,$3,$4,$5) ON CONFLICT(tipo_periodo,periodo) DO UPDATE SET importe_objetivo_facturado=EXCLUDED.importe_objetivo_facturado,
    importe_objetivo_cobrado=EXCLUDED.importe_objetivo_cobrado,actualizado_por=EXCLUDED.actualizado_por,actualizado_en=CURRENT_TIMESTAMP RETURNING *`,[periodType,period,billed,collected,userId(request)]);
  await audit(userId(request),'ACTUALIZAR_OBJETIVO_FACTURACION','objetivo_facturacion',null,result.rows[0]);
  return result.rows[0];
});

fastify.get('/api/reports',async(request)=>{
  requireRole(request,['operativo','administrador','superadministrador']);
  const from=String(request.query?.from||'2000-01-01'),to=String(request.query?.to||'2999-12-31');
  const params=[from,to];let scope='';
  if(role(request)==='operativo'){scope=' AND f.cliente_id IN (SELECT cliente_id FROM asignacion_cliente WHERE usuario_id=$3)';params.push(userId(request));}
  const result=await pool.query(`SELECT f.id,f.numero_factura,f.fecha_emision,f.fecha_vencimiento,f.estado_documental,f.estado_cobro,
    f.total,f.moneda,c.razon_social FROM factura f JOIN cliente c ON c.id=f.cliente_id
    WHERE COALESCE(f.fecha_emision,f.creado_en::date) BETWEEN $1 AND $2${scope} ORDER BY COALESCE(f.fecha_emision,f.creado_en::date) DESC`,params);
  const rows=result.rows;
  return {rows,summary:{facturado:rows.filter(r=>r.estado_documental==='emitida').reduce((n,r)=>n+Number(r.total),0),cobrado:rows.filter(r=>r.estado_cobro==='pagada').reduce((n,r)=>n+Number(r.total),0),fallidas:rows.filter(r=>r.estado_documental==='fallida'||r.estado_envio==='fallido').length}};
});

fastify.get('/api/reports/export.csv',async(request,reply)=>{
  const report=await fastify.inject({method:'GET',url:`/api/reports?from=${encodeURIComponent(String(request.query?.from||''))}&to=${encodeURIComponent(String(request.query?.to||''))}`,headers:request.headers});
  const rows=JSON.parse(report.body).rows;
  const escape=(value)=>`"${String(value??'').replaceAll('"','""')}"`;
  const csv=['fecha;factura;cliente;estado_documental;estado_cobro;total;moneda',...rows.map(r=>[r.fecha_emision,r.numero_factura,r.razon_social,r.estado_documental,r.estado_cobro,r.total,r.moneda].map(escape).join(';'))].join('\n');
  await audit(userId(request),'EXPORTAR_INFORME_CSV','informe',{from:request.query?.from||null,to:request.query?.to||null},{registros:rows.length});
  reply.header('content-type','text/csv; charset=utf-8').header('content-disposition','attachment; filename="informe-turbine.csv"').send(`\uFEFF${csv}`);
});

fastify.get('/api/reports/export.pdf',async(request,reply)=>{
  const report=await fastify.inject({method:'GET',url:`/api/reports?from=${encodeURIComponent(String(request.query?.from||''))}&to=${encodeURIComponent(String(request.query?.to||''))}`,headers:request.headers});
  const {rows,summary}=JSON.parse(report.body);
  const buffer=await new Promise((resolve,reject)=>{
    const chunks=[];const doc=new PDFDocument({margin:42});
    doc.on('data',chunk=>chunks.push(chunk));doc.on('end',()=>resolve(Buffer.concat(chunks)));doc.on('error',reject);
    doc.fontSize(18).text('Informe de facturación y cobros');doc.moveDown();
    doc.fontSize(10).text(`Periodo: ${request.query?.from||'Inicio'} a ${request.query?.to||'Hoy'}`);
    doc.text(`Facturado: ${summary.facturado} · Cobrado: ${summary.cobrado} · Envíos fallidos: ${summary.fallidas}`);doc.moveDown();
    for(const row of rows) doc.fontSize(8).text(`${row.fecha_emision||'-'} | ${row.numero_factura||'Borrador'} | ${row.razon_social} | ${row.estado_cobro||row.estado_documental} | ${row.total} ${row.moneda}`);
    doc.end();
  });
  await audit(userId(request),'EXPORTAR_INFORME_PDF','informe',{from:request.query?.from||null,to:request.query?.to||null},{registros:rows.length});
  reply.header('content-type','application/pdf').header('content-disposition','attachment; filename="informe-turbine.pdf"').send(buffer);
});

fastify.get('/api/accounting-packages',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  return (await pool.query(`SELECT p.*,u.nombre creado_por_nombre FROM paquete_contable p LEFT JOIN usuario u ON u.id=p.creado_por ORDER BY creado_en DESC LIMIT 20`)).rows;
});

fastify.post('/api/accounting-packages',async(request)=>{
  requireRole(request,['administrador','superadministrador']);
  const from=String(request.body?.from||''),to=String(request.body?.to||'');
  if(!/^\d{4}-\d{2}-\d{2}$/.test(from)||!/^\d{4}-\d{2}-\d{2}$/.test(to)||from>to) throw {statusCode:422,message:'Rango contable no válido'};
  const snapshot=await pool.query(`SELECT COUNT(*)::int cantidad,COALESCE(SUM(total),0)::numeric total FROM factura WHERE estado_documental='emitida' AND fecha_emision BETWEEN $1 AND $2`,[from,to]);
  const existing=await pool.query('SELECT COALESCE(MAX(version),0)::int version FROM paquete_contable WHERE periodo_inicio=$1 AND periodo_fin=$2',[from,to]);
  const result=await pool.query(`INSERT INTO paquete_contable(periodo_inicio,periodo_fin,version,creado_por,numero_facturas,total_facturado)
    VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,[from,to,existing.rows[0].version+1,userId(request),snapshot.rows[0].cantidad,snapshot.rows[0].total]);
  await audit(userId(request),'GENERAR_PAQUETE_CONTABLE','paquete_contable',null,result.rows[0]);
  return result.rows[0];
});

fastify.get('/api/accounting-packages/:id.csv',async(request,reply)=>{
  requireRole(request,['administrador','superadministrador']);
  const packageResult=await pool.query('SELECT * FROM paquete_contable WHERE id=$1',[Number(request.params.id)]);
  if(!packageResult.rows.length) throw {statusCode:404,message:'Paquete contable no encontrado'};
  const p=packageResult.rows[0];
  const rows=(await pool.query(`SELECT f.numero_factura,f.fecha_emision,f.fecha_vencimiento,c.razon_social,c.identificador_fiscal,f.base_imponible,f.impuestos,f.total,f.moneda,f.ruta_pdf
    FROM factura f JOIN cliente c ON c.id=f.cliente_id WHERE f.estado_documental='emitida' AND f.fecha_emision BETWEEN $1 AND $2 ORDER BY f.fecha_emision,f.numero_factura`,[p.periodo_inicio,p.periodo_fin])).rows;
  const escape=(value)=>`"${String(value??'').replaceAll('"','""')}"`;
  const csv=[`paquete;${p.id};version;${p.version};desde;${p.periodo_inicio};hasta;${p.periodo_fin};facturas;${p.numero_facturas};total;${p.total_facturado}`,'factura;emision;vencimiento;cliente;identificacion;base;impuestos;total;moneda;pdf',...rows.map(r=>[r.numero_factura,r.fecha_emision,r.fecha_vencimiento,r.razon_social,r.identificador_fiscal,r.base_imponible,r.impuestos,r.total,r.moneda,r.ruta_pdf].map(escape).join(';'))].join('\n');
  await audit(userId(request),'DESCARGAR_PAQUETE_CONTABLE','paquete_contable',null,{paquete_id:p.id,version:p.version});
  reply.header('content-type','text/csv; charset=utf-8').header('content-disposition',`attachment; filename="paquete-contable-${p.id}-v${p.version}.csv"`).send(`\uFEFF${csv}`);
});

fastify.get('/api/alert-config',async(request)=>{
  requireRole(request,['superadministrador']);
  const keys=['alerta_dias_vencido','alerta_limite_deuda','alerta_envios_fallidos','alerta_revision_dias'];
  return (await pool.query('SELECT clave,valor FROM configuracion_global WHERE clave=ANY($1)',[keys])).rows;
});

fastify.put('/api/alert-config',async(request)=>{
  requireRole(request,['superadministrador']);
  const values={alerta_dias_vencido:request.body?.overdueDays,alerta_limite_deuda:request.body?.debtLimit,alerta_envios_fallidos:request.body?.failedSends,alerta_revision_dias:request.body?.reviewDays};
  for(const [key,value] of Object.entries(values)){
    const number=Number(value);if(!Number.isFinite(number)||number<1) throw {statusCode:422,message:'Los umbrales deben ser mayores que cero'};
    await pool.query(`INSERT INTO configuracion_global(clave,valor) VALUES ($1,$2) ON CONFLICT(clave) DO UPDATE SET valor=EXCLUDED.valor,actualizado_en=CURRENT_TIMESTAMP`,[key,String(number)]);
  }
  await audit(userId(request),'ACTUALIZAR_ALERTAS','configuracion_global',null,values);
  return {ok:true};
});

fastify.get('/api/workboard',async(request)=>{
  const configured=await pool.query("SELECT clave,valor FROM configuracion_global WHERE clave LIKE 'alerta_%'");
  const settings=Object.fromEntries(configured.rows.map(row=>[row.clave,Number(row.valor)]));
  const params=[];let scope='';
  if(role(request)==='operativo'){scope=' AND f.cliente_id IN (SELECT cliente_id FROM asignacion_cliente WHERE usuario_id=$1)';params.push(userId(request));}
  const [late,failed,incidents,approvals]=await Promise.all([
    pool.query(`SELECT f.id,f.numero_factura,f.fecha_vencimiento,f.total,c.razon_social FROM factura f JOIN cliente c ON c.id=f.cliente_id WHERE f.estado_documental='emitida' AND f.estado_cobro IN ('pendiente','vencida') AND f.fecha_vencimiento<CURRENT_DATE-($${params.length+1}::int)${scope} ORDER BY f.fecha_vencimiento`,[...params,settings.alerta_dias_vencido||30]),
    pool.query(`SELECT f.id,f.numero_factura,c.razon_social,COUNT(m.id)::int fallos FROM factura f JOIN cliente c ON c.id=f.cliente_id
      JOIN mensaje m ON m.factura_id=f.id WHERE m.estado_entrega='fallido'${scope} GROUP BY f.id,c.razon_social HAVING COUNT(m.id)>=$${params.length+1} ORDER BY fallos DESC`,[...params,settings.alerta_envios_fallidos||3]),
    pool.query(`SELECT id,tipo,descripcion,estado,fecha FROM incidencia i WHERE estado='abierta'
      ${role(request)==='operativo'?'AND (responsable_id=$1 OR cliente_id IN (SELECT cliente_id FROM asignacion_cliente WHERE usuario_id=$1))':''} ORDER BY fecha`,role(request)==='operativo'?[userId(request)]:[]),
    pool.query(`SELECT id,tipo,importe,motivo,fecha FROM solicitud_excepcion WHERE estado='pendiente'
      ${role(request)==='operativo'?'AND solicitante_id=$1':''} ORDER BY fecha`,role(request)==='operativo'?[userId(request)]:[])
  ]);
  const debtParams=[settings.alerta_limite_deuda||10000];
  const debtScope=role(request)==='operativo'?'AND c.id IN (SELECT cliente_id FROM asignacion_cliente WHERE usuario_id=$2)':'';
  if(role(request)==='operativo') debtParams.push(userId(request));
  const debt=await pool.query(`SELECT c.id,c.razon_social,SUM(f.total)::numeric deuda FROM cliente c JOIN factura f ON f.cliente_id=c.id WHERE f.estado_cobro IN ('pendiente','vencida','parcialmente_conciliada') ${debtScope} GROUP BY c.id HAVING SUM(f.total)>$1 ORDER BY deuda DESC`,debtParams);
  const stale=await pool.query(`SELECT id,tipo,importe,motivo,fecha FROM solicitud_excepcion WHERE estado='pendiente' AND fecha<CURRENT_TIMESTAMP-($1::int * INTERVAL '1 day')
    ${role(request)==='operativo'?'AND solicitante_id=$2':''} ORDER BY fecha`,role(request)==='operativo'?[settings.alerta_revision_dias||7,userId(request)]:[settings.alerta_revision_dias||7]);
  return {alerts:{overdue:late.rows,failed:failed.rows,debt:debt.rows,incidents:incidents.rows,approvals:approvals.rows,stale:stale.rows},settings};
});

fastify.get('/api/search',async(request)=>{
  const term=String(request.query?.q||'').trim();
  if(!term) return {clientes:[],facturas:[]};
  const pattern=`%${term}%`;
  const params=[pattern,pattern];
  let clientsSql=`SELECT id,razon_social,identificador_fiscal,pais,estado_cliente FROM cliente
    WHERE razon_social ILIKE $1 OR identificador_fiscal ILIKE $2`;
  if(role(request)==='operativo'){
    clientsSql+=` AND id IN (SELECT cliente_id FROM asignacion_cliente WHERE usuario_id=$3)`;params.push(userId(request));
  }
  const clients=await pool.query(clientsSql,params);
  let invoicesSql=`SELECT f.id,f.numero_factura,f.estado_documental,f.estado_cobro,f.total,c.razon_social
    FROM factura f JOIN cliente c ON c.id=f.cliente_id
    WHERE f.numero_factura ILIKE $1 OR c.razon_social ILIKE $2 OR c.identificador_fiscal ILIKE $2`;
  const invoiceParams=[pattern,pattern];
  if(role(request)==='operativo'){
    invoicesSql+=` AND f.cliente_id IN (SELECT cliente_id FROM asignacion_cliente WHERE usuario_id=$3)`;invoiceParams.push(userId(request));
  }
  invoicesSql+=' ORDER BY f.id DESC LIMIT 50';
  const invoices=await pool.query(invoicesSql,invoiceParams);
  return {clientes:clients.rows,facturas:invoices.rows};
});

fastify.get('/api/series',async(request)=>{
  requireRole(request,['superadministrador']);
  requireRole(request,['superadministrador']);
  return (await pool.query('SELECT * FROM serie_facturacion ORDER BY tipo')).rows;
});

fastify.put('/api/series/:id',async(request)=>{
  requireRole(request,['superadministrador']);
  const id=Number(request.params.id);
  const prefix=String(request.body?.prefijo||'').trim().toUpperCase();
  const next=Number(request.body?.siguiente_numero);
  if(!prefix||prefix.length>20) throw {statusCode:422,message:'Prefijo no válido'};
  if(!Number.isInteger(next)||next<1) throw {statusCode:422,message:'El siguiente número debe ser entero positivo'};
  const conflict=await pool.query("SELECT id FROM factura WHERE numero_factura LIKE $1 LIMIT 1",[`${prefix}-%`]);
  if(conflict.rows.length) throw {statusCode:409,message:'El prefijo entra en conflicto con facturas ya emitidas'};
  const result=await pool.query('UPDATE serie_facturacion SET prefijo=$1,siguiente_numero=$2,activa=$3 WHERE id=$4 RETURNING *',[prefix,next,request.body?.activa!==false,id]);
  if(!result.rows.length) throw {statusCode:404,message:'Serie no encontrada'};
  await audit(userId(request),'ACTUALIZAR_SERIE_FACTURACION','serie_facturacion',null,result.rows[0]);
  return result.rows[0];
});

fastify.get('/api/config',async(request)=> {
  requireRole(request,['superadministrador']);
  return (await pool.query('SELECT clave,valor,actualizado_en FROM configuracion_global ORDER BY clave')).rows;
});
fastify.put('/api/config/:key',async(request)=>{
  requireRole(request,['superadministrador']);
  const key=String(request.params.key),value=String(request.body?.value||'').trim();
  if(!value) throw {statusCode:422,message:'El valor no puede estar vacío'};
  if(key==='umbral_aprobacion'&&(!/^\d+(\.\d+)?$/.test(value)||Number(value)<0)) throw {statusCode:422,message:'El umbral debe ser un importe válido'};
  await pool.query('UPDATE configuracion_global SET valor=$1,actualizado_en=CURRENT_TIMESTAMP WHERE clave=$2',[value,key]);
  await audit(userId(request),'ACTUALIZAR_CONFIGURACION','configuracion_global',null,{key,value});
  return {clave:key,valor:value};
});
fastify.get('/api/audit',async(request)=> {
  requireRole(request,['superadministrador']);
  const query=String(request.query?.q||'').trim();
  const action=String(request.query?.action||'').trim();
  const entity=String(request.query?.entity||'').trim();
  const user=String(request.query?.user||'').trim();
  const from=String(request.query?.from||'').trim();
  const to=String(request.query?.to||'').trim();
  const params=[];
  const clauses=[];
  if(query){params.push(`%${query}%`);clauses.push(`(ra.entidad_afectada ILIKE $${params.length} OR ra.accion ILIKE $${params.length} OR u.nombre ILIKE $${params.length})`)}
  if(action){params.push(action);clauses.push(`ra.accion=$${params.length}`)}
  if(entity){params.push(`%${entity}%`);clauses.push(`ra.entidad_afectada ILIKE $${params.length}`)}
  if(user){params.push(`%${user}%`);clauses.push(`(u.nombre ILIKE $${params.length} OR CAST(ra.usuario_id AS TEXT) ILIKE $${params.length})`)}
  if(from){params.push(from);clauses.push(`ra.fecha >= $${params.length}::date`)}
  if(to){params.push(to);clauses.push(`ra.fecha < ($${params.length}::date + INTERVAL '1 day')`)}
  const where=clauses.length?`WHERE ${clauses.join(' AND ')}`:'';
  params.push(200);
  return (await pool.query(`SELECT ra.*,u.nombre usuario_nombre FROM registro_auditoria ra
    LEFT JOIN usuario u ON u.id=ra.usuario_id ${where}
    ORDER BY ra.fecha DESC LIMIT $${params.length}`,params)).rows;
});

fastify.get('/api/audit/export.csv',async(request,reply)=>{
  requireRole(request,['superadministrador']);
  const filters={
    q:String(request.query?.q||'').trim(),
    action:String(request.query?.action||'').trim(),
    entity:String(request.query?.entity||'').trim(),
    user:String(request.query?.user||'').trim(),
    from:String(request.query?.from||'').trim(),
    to:String(request.query?.to||'').trim()
  };
  const params=[];
  const clauses=[];
  if(filters.q){params.push(`%${filters.q}%`);clauses.push(`(ra.entidad_afectada ILIKE $${params.length} OR ra.accion ILIKE $${params.length} OR u.nombre ILIKE $${params.length})`)}
  if(filters.action){params.push(filters.action);clauses.push(`ra.accion=$${params.length}`)}
  if(filters.entity){params.push(`%${filters.entity}%`);clauses.push(`ra.entidad_afectada ILIKE $${params.length}`)}
  if(filters.user){params.push(`%${filters.user}%`);clauses.push(`(u.nombre ILIKE $${params.length} OR CAST(ra.usuario_id AS TEXT) ILIKE $${params.length})`)}
  if(filters.from){params.push(filters.from);clauses.push(`ra.fecha >= $${params.length}::date`)}
  if(filters.to){params.push(filters.to);clauses.push(`ra.fecha < ($${params.length}::date + INTERVAL '1 day')`)}
  const where=clauses.length?`WHERE ${clauses.join(' AND ')}`:'';
  params.push(5000);
  const rows=(await pool.query(`SELECT ra.fecha,u.nombre usuario_nombre,ra.accion,ra.entidad_afectada,ra.valor_anterior,ra.valor_nuevo
    FROM registro_auditoria ra LEFT JOIN usuario u ON u.id=ra.usuario_id ${where}
    ORDER BY ra.fecha DESC LIMIT $${params.length}`,params)).rows;
  const escape=(value)=>`"${String(value??'').replaceAll('"','""')}"`;
  const csv=['fecha;usuario;accion;entidad;valor_anterior;valor_nuevo',...rows.map(r=>[
    r.fecha,r.usuario_nombre||'Sistema',r.accion,r.entidad_afectada,r.valor_anterior||'',r.valor_nuevo||''
  ].map(escape).join(';'))].join('\r\n');
  await audit(userId(request),'EXPORTAR_AUDITORIA_CSV','registro_auditoria',null,{filas:rows.length,criterios:filters});
  reply.header('Content-Type','text/csv; charset=utf-8');
  reply.header('Content-Disposition','attachment; filename="auditoria.csv"');
  return reply.send(csv);
});

fastify.get('/api/demo/emulation-csv',async(request,reply)=>{
  const csvPath=path.join(root,'..','_assets','demo-emulation.csv');
  try {
    const csv=await fs.readFile(csvPath);
    reply.header('Content-Type','text/csv; charset=utf-8');
    reply.header('Content-Disposition','attachment; filename="demo-emulation.csv"');
    return reply.send(csv);
  } catch (_error) { throw {statusCode:404,message:'No se encontró el CSV de demostración'}; }
});

fastify.get('/api/demo/csv-preview',async()=>{
  const csvPath=path.join(root,'..','_assets','demo-emulation.csv');
  const csv=await fs.readFile(csvPath,'utf8');
  const lines=csv.split(/\r?\n/).filter(Boolean);
  const headers=lines[0].split(';').map(v=>v.trim());
  const rows=lines.slice(1,11).map(line=>{
    const values=line.split(';');
    return Object.fromEntries(headers.map((header,index)=>[header,(values[index]||'').trim()]));
  });
  return {headers,rows,total:lines.length-1};
});

fastify.post('/api/demo/import-csv',async(request)=>{
  const csvPath=path.join(root,'..','_assets','demo-emulation.csv');
  let csv;
  try { csv=await fs.readFile(csvPath,'utf8'); }
  catch (error) { throw {statusCode:404,message:'No se encontró el CSV de demostración'}; }
  const lines=csv.split(/\r?\n/).filter(Boolean);
  if(lines.length<2) throw {statusCode:422,message:'El CSV no contiene filas'};
  const headers=lines[0].split(';').map(v=>v.trim());
  const rows=lines.slice(1).map(line=>{
    const values=line.split(';');
    return Object.fromEntries(headers.map((header,index)=>[header,(values[index]||'').trim()]));
  });

  let created=0;
  let duplicated=0;
  let invalid=0;
  let invoicesCreated=0;

  for(const row of rows){
    if(!row.razon_social||!row.identificador_fiscal||!row.pais||!row.moneda){invalid++;continue}
    const duplicate=await pool.query('SELECT id FROM cliente WHERE identificador_fiscal=$1',[row.identificador_fiscal]);
    if(duplicate.rows.length){duplicated++;continue}

    const client=await pool.query(`INSERT INTO cliente(razon_social,identificador_fiscal,pais,moneda,direccion,estado_cliente,datos_pendientes)
      VALUES ($1,$2,$3,$4,$5,$6,NULL) RETURNING id`,[row.razon_social,row.identificador_fiscal,row.pais,row.moneda,row.direccion||'',row.estado_cliente||'activo']);
    await pool.query(`INSERT INTO contacto(cliente_id,nombre,email,telefono,idioma,canal_preferido,es_facturacion,consentimiento_whatsapp)
      VALUES ($1,$2,$3,$4,$5,'email',true,true)`,[client.rows[0].id,row.contacto_nombre||row.razon_social,row.email||null,row.telefono||null,row.pais==='ES'? 'es':'en']);

    const assigned=Number(row.asignado_a);
    if([3,4,5].includes(assigned)){
      await pool.query('INSERT INTO asignacion_cliente(usuario_id,cliente_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[assigned,client.rows[0].id]);
    }
    created++;

    const scenario=row.escenario||'pendiente';
    if(!['pagada','vencida','parcial','pendiente','borrador','pendiente_aprobacion','cobro_excesivo'].includes(scenario))continue;
    if(scenario==='borrador'){
      const base=Number(row.importe||1000);
      const invoice=await pool.query(`INSERT INTO factura(cliente_id,tipo,estado_documental,moneda,base_imponible,impuestos,total,modificacion_manual,motivo)
        VALUES ($1,'puntual','borrador',$2,$3,$4,$5,false,$6) RETURNING id`,[client.rows[0].id,row.moneda,base,base*.21,base*1.21,'Importado desde CSV']);
      await pool.query(`INSERT INTO linea_factura(factura_id,concepto,cantidad,precio_unitario,descuento,porcentaje_impuesto,importe)
        VALUES ($1,'Concepto importado',1,$2,0,21,$2)`,[invoice.rows[0].id,base]);
      invoicesCreated++;
      continue;
    }

    if(scenario==='pendiente_aprobacion'){
      const base=Number(row.importe||6200);
      const invoice=await pool.query(`INSERT INTO factura(cliente_id,tipo,estado_documental,moneda,base_imponible,impuestos,total,modificacion_manual,motivo)
        VALUES ($1,'puntual','pendiente_aprobacion',$2,$3,$4,$5,true,$6) RETURNING id`,[client.rows[0].id,row.moneda,base,base*.21,base*1.21,'Importación CSV: excepción comercial']);
      await pool.query(`INSERT INTO linea_factura(factura_id,concepto,cantidad,precio_unitario,descuento,porcentaje_impuesto,importe)
        VALUES ($1,'Concepto sujeto a aprobación',1,$2,0,21,$2)`,[invoice.rows[0].id,base]);
      await pool.query(`INSERT INTO solicitud_excepcion(factura_id,solicitante_id,tipo,importe,estado,motivo)
        VALUES ($1,3,'importe_csv',$2,'pendiente','Solicitud creada desde el CSV de demostración')`,[invoice.rows[0].id,base*1.21]);
      invoicesCreated++;
      continue;
    }

    const base=Number(row.importe||1000);
    const tax=Number((base*.21).toFixed(2));
    const total=Number((base+tax).toFixed(2));
    const collection=scenario==='pagada'?'pagada':scenario==='vencida'?'vencida':scenario==='parcial'?'parcialmente_conciliada':scenario==='cobro_excesivo'?'cobro_excesivo':'pendiente';
    const number=`TB-DEMO-${String(created).padStart(4,'0')}`;
    const invoice=await pool.query(`INSERT INTO factura(cliente_id,numero_factura,tipo,estado_documental,estado_cobro,estado_envio,moneda,base_imponible,impuestos,total,modificacion_manual,fecha_emision,fecha_vencimiento)
      VALUES ($1,$2,'puntual','emitida',$3,'enviado',$4,$5,$6,$7,false,CURRENT_DATE-30,CURRENT_DATE+(CASE WHEN $8='vencida' THEN -15 ELSE 30 END)) RETURNING id`,[client.rows[0].id,number,collection,row.moneda,base,tax,total,collection]);
    await pool.query(`INSERT INTO linea_factura(factura_id,concepto,cantidad,precio_unitario,descuento,porcentaje_impuesto,importe)
      VALUES ($1,'Concepto importado',1,$2,0,21,$2)`,[invoice.rows[0].id,base]);
    if(scenario==='pagada'){
      await pool.query("INSERT INTO movimiento_cobro(origen,id_externo,importe,moneda,estado) VALUES ('stripe',$1,$2,$3,'aplicado')",[`csv-${client.rows[0].id}`,total,row.moneda]);
    } else if(scenario==='parcial'){
      await pool.query("INSERT INTO movimiento_cobro(origen,id_externo,importe,moneda,estado) VALUES ('stripe',$1,$2,$3,'aplicado')",[`csv-${client.rows[0].id}`,Number((total*.5).toFixed(2)),row.moneda]);
    } else if(scenario==='cobro_excesivo'){
      await pool.query("INSERT INTO movimiento_cobro(origen,id_externo,importe,moneda,estado) VALUES ('stripe',$1,$2,$3,'revision')",[`csv-${client.rows[0].id}`,Number((total*1.2).toFixed(2)),row.moneda]);
    }
    try { await createImmutableInvoicePdf(invoice.rows[0].id); } catch (pdfError) { fastify.log.error({err:pdfError,invoiceId:invoice.rows[0].id},'CSV demo PDF generation deferred'); }
    invoicesCreated++;
  }

  await pool.query(`INSERT INTO ejecucion_proceso(tipo,estado,mensaje)
    VALUES ('carga_demo','completada',$1)`,[`CSV importado: ${created} clientes, ${invoicesCreated} facturas, ${duplicated} duplicados, ${invalid} inválidos`]);
  await audit(userId(request),'IMPORTAR_CSV_DEMO','cliente',null,{created,duplicated,invalid,invoicesCreated});
  return {ok:true,created,duplicated,invalid,invoicesCreated};
});

fastify.post('/api/demo/reset',async(request)=>{
  await fs.rm(process.env.PDF_DIR||'/app/pdfs',{recursive:true,force:true});
  const transaction=await pool.connect();
  try {
    await transaction.query('BEGIN');
    await transaction.query(`TRUNCATE TABLE registro_auditoria,movimiento_cobro,mensaje,
      solicitud_excepcion,linea_factura,factura,historial_estado_factura,
      asignacion_cliente,delegacion,contacto,cliente,usuario,ejecucion_proceso
      RESTART IDENTITY CASCADE`);
  await transaction.query(`INSERT INTO usuario(id,nombre,email,rol) VALUES
    (1,'Ana Ruiz','ana@turbine.local','superadministrador'),
    (2,'Carlos Vega','carlos@turbine.local','administrador'),
    (3,'Laura Martín','laura@turbine.local','operativo'),
    (4,'Miguel Santos','miguel@turbine.local','operativo'),
    (5,'Elena Torres','elena@turbine.local','operativo')`);
  await transaction.query("SELECT setval(pg_get_serial_sequence('usuario','id'),5,true)");

  const clients = [
    ['Atlántica Energía SL','B12345678','ES','EUR','Av. del Puerto 14, Valencia','Ana de facturación','ana@atlantica.example'],
    ['Norte Labs GmbH','DE123456789','DE','EUR','Berlinstraße 22, Berlín','Marta Weber','billing@nortelabs.example'],
    ['Iberia Industrial SA','A87654321','ES','EUR','Parque Tecnológico 8, Sevilla','Javier Soto','facturas@iberia.example'],
    ['Blue Horizon Ltd','GB987654321','GB','GBP','Kingston Road 4, Londres','Emma Lewis','accounts@bluehorizon.example']
  ];
  for (const [name,nif,pais,moneda,direccion,contactName,email] of clients) {
    const client = await transaction.query(`INSERT INTO cliente(razon_social,identificador_fiscal,pais,moneda,direccion,estado_cliente)
      VALUES ($1,$2,$3,$4,$5,'activo') RETURNING id`,[name,nif,pais,moneda,direccion]);
    await transaction.query(`INSERT INTO contacto(cliente_id,nombre,email,telefono,canal_preferido,es_facturacion,consentimiento_whatsapp)
      VALUES ($1,$2,$3,$4,'email',true,true)`,[client.rows[0].id,contactName,email,pais==='ES'?'+34 600 123 456':'+44 20 7946 0958']);
  }
  await transaction.query(`INSERT INTO asignacion_cliente(usuario_id,cliente_id) VALUES (3,1),(3,3)
    ON CONFLICT DO NOTHING`);

  const invoices = [
    [1,'TB-2026-00001','emitida','pagada',1500,315,1815],
    [1,'TB-2026-00002','emitida','vencida',2800,588,3388],
    [2,'TB-2026-00003','emitida','pendiente',4200,882,5082],
    [3,'TB-2026-00004','emitida','pagada',975,204.75,1179.75],
    [4,'TB-2026-00005','emitida','pendiente',3600,756,4356]
  ];
  for (const [clienteId,number,state,collection,base,tax,total] of invoices) {
    const invoice = await transaction.query(`INSERT INTO factura(cliente_id,numero_factura,tipo,estado_documental,estado_cobro,estado_envio,moneda,base_imponible,impuestos,total,fecha_emision,fecha_vencimiento)
      VALUES ($1,$2,'puntual',$3,$4,'enviado','EUR',$5,$6,$7,CURRENT_DATE-30,CURRENT_DATE+30) RETURNING id`,[clienteId,number,state,collection,base,tax,total]);
    await transaction.query(`INSERT INTO linea_factura(factura_id,concepto,cantidad,precio_unitario,descuento,porcentaje_impuesto,importe)
      VALUES ($1,'Servicios profesionales',1,$2,0,21,$2)`,[invoice.rows[0].id,base]);
  }
  await transaction.query(`INSERT INTO solicitud_excepcion(solicitante_id,tipo,importe,estado,motivo)
    VALUES (3,'descuento_manual',6200,'pendiente','Solicitud de descuento excepcional sobre contratación anual')`);
  await transaction.query("UPDATE configuracion_global SET valor='5000',actualizado_en=CURRENT_TIMESTAMP WHERE clave='umbral_aprobacion'");
  await transaction.query("UPDATE configuracion_global SET valor='1005',actualizado_en=CURRENT_TIMESTAMP WHERE clave='siguiente_numero'");
  await transaction.query("INSERT INTO ejecucion_proceso(tipo,estado,mensaje) VALUES ('generacion_recurrente','completada','Última generación mensual completada'),('backup','completada','Backup de demostración registrado'),('carga_demo','completada','Datos ficticios de demostración cargados')");
  await transaction.query(`INSERT INTO registro_auditoria(usuario_id,entidad_afectada,accion,valor_nuevo)
    VALUES ($1,'sistema','CARGAR_DATOS_DEMO',$2)`,[userId(request),JSON.stringify({reset:true})]);
  await transaction.query('COMMIT');
  return {ok:true,message:'Datos demo cargados'};
  } catch (error) {
    await transaction.query('ROLLBACK');
    throw error;
  } finally {
    transaction.release();
  }
});

await initializeDatabase();
await fastify.listen({host:'0.0.0.0',port:Number(process.env.PORT||3003)});
