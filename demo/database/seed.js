import pg from 'pg';

const { Pool } = pg;
const pool = new Pool({ connectionString: process.env.DATABASE_URL });

const sectors = ['Energía', 'Tecnología', 'Industrial', 'Logística', 'Servicios', 'Medios', 'Construcción', 'Salud'];
const countries = [
  ['ES', 'EUR', 'España'],
  ['PT', 'EUR', 'Portugal'],
  ['FR', 'EUR', 'Francia'],
  ['DE', 'EUR', 'Alemania'],
  ['GB', 'GBP', 'Reino Unido']
];

async function seed() {
  const db = await pool.connect();
  const dateOffset = (days) => {
    const date = new Date();
    date.setUTCDate(date.getUTCDate() + days);
    return date.toISOString().slice(0, 10);
  };
  const today = dateOffset(0);
  const year = new Date().getUTCFullYear();
  const month = String(new Date().getUTCMonth() + 1).padStart(2, '0');
  const period = `${year}-${month}`;
  const monthStart = `${period}-01`;
  const monthEnd = new Date(Date.UTC(year, Number(month), 0)).toISOString().slice(0, 10);

  try {
    await db.query('BEGIN');
    await db.query(`INSERT INTO usuario(id,nombre,email,rol) VALUES
      (1,'Ana Ruiz','ana@turbine.local','superadministrador'),
      (2,'Carlos Vega','carlos@turbine.local','administrador'),
      (3,'Laura Martín','laura@turbine.local','operativo'),
      (4,'Miguel Santos','miguel@turbine.local','operativo'),
      (5,'Elena Torres','elena@turbine.local','operativo')
      ON CONFLICT (id) DO UPDATE SET nombre=EXCLUDED.nombre,email=EXCLUDED.email,rol=EXCLUDED.rol`);
    await db.query(`SELECT setval(pg_get_serial_sequence('usuario','id'),GREATEST((SELECT MAX(id) FROM usuario),1),true)`);

    let created = 0;
    let existing = 0;
    const clients = [];
    for (let index = 1; index <= 50; index++) {
      const country = countries[(index - 1) % countries.length];
      const sector = sectors[(index - 1) % sectors.length];
      const nif = `${country[0]}DEMO${String(index).padStart(3, '0')}`;
      const name = `Demo ${sector} ${String(index).padStart(2, '0')} SL`;
      const clientResult = await db.query('SELECT id FROM cliente WHERE identificador_fiscal=$1', [nif]);
      let clientId;
      if (clientResult.rows.length) {
        clientId = clientResult.rows[0].id;
        existing++;
      } else {
        const inserted = await db.query(`INSERT INTO cliente
          (razon_social,identificador_fiscal,pais,moneda,direccion,estado_cliente,datos_pendientes)
          VALUES ($1,$2,$3,$4,$5,'activo',NULL) RETURNING id`,
        [name,nif,country[0],country[1],`Calle Demo ${index}, ${country[2]}`]);
        clientId = inserted.rows[0].id;
        created++;
      }
      clients.push({ id: clientId, index, name, country });
      const contactEmail = `facturas${String(index).padStart(2, '0')}@demo.example`;
      await db.query(`INSERT INTO contacto
        (cliente_id,nombre,email,telefono,idioma,canal_preferido,es_facturacion,consentimiento_whatsapp)
        SELECT $1,$2,$3::varchar,$4,$5,'email',true,true
        WHERE NOT EXISTS (SELECT 1 FROM contacto WHERE cliente_id=$1 AND email=$3::varchar)`,
      [clientId,`Contacto ${index}`,contactEmail,
       country[0] === 'ES' ? `+34 600 ${String(index).padStart(3,'0')}` : '+44 20 7946 0958',
       country[0] === 'ES' ? 'es' : 'en']);

      const assignedUser = index % 4 === 0 ? 4 : 3;
      await db.query(`INSERT INTO asignacion_cliente(usuario_id,cliente_id)
        VALUES ($1,$2) ON CONFLICT DO NOTHING`, [assignedUser,clientId]);

      const relationResult = await db.query('SELECT id FROM relacion_comercial WHERE cliente_id=$1 ORDER BY id LIMIT 1',[clientId]);
      let relationId = relationResult.rows[0]?.id;
      if (!relationId) {
        const relation = await db.query(`INSERT INTO relacion_comercial
          (cliente_id,fecha_inicio,plan,tarifa_mensual,condiciones_pago,responsable_id,estado)
          VALUES ($1,$2,$3,$4,$5,$6,'activo') RETURNING id`,
        [clientId,dateOffset(-180),index % 2 ? 'Turbine Pro' : 'Turbine Básico',index % 2 ? 490 : 250,'30 días',assignedUser]);
        relationId = relation.rows[0].id;
      }
      if (index <= 12) {
        await db.query(`INSERT INTO configuracion_recurrente(relacion_id,importe_mensual,excepcion_sin_prorrateo,activa,fecha_activacion)
          VALUES ($1,$2,false,$3,$4) ON CONFLICT(relacion_id) DO NOTHING`,
        [relationId,index % 2 ? 490 : 250,index !== 3,dateOffset(-150)]);
      }
    }

    await db.query(`INSERT INTO serie_facturacion(prefijo,tipo,siguiente_numero,activa)
      VALUES ('TB','ordinaria',1001,true) ON CONFLICT(tipo) DO NOTHING`);
    await db.query(`INSERT INTO configuracion_global(clave,valor) VALUES
      ('umbral_aprobacion','5000'),('plazo_pago_dias','30'),('moneda_base','EUR'),('siguiente_numero','1000'),
      ('alerta_dias_vencido','30'),('alerta_limite_deuda','10000'),('alerta_envios_fallidos','3'),('alerta_revision_dias','7')
      ON CONFLICT(clave) DO NOTHING`);
    await db.query(`INSERT INTO regla_recordatorio(dias_tras_vencimiento,cadencia_dias,activa,plantilla_asunto,plantilla_cuerpo)
      SELECT 7,7,true,'Recordatorio de factura','Factura {numero_factura}: importe {importe}, vencimiento {fecha_vencimiento}'
      WHERE NOT EXISTS (SELECT 1 FROM regla_recordatorio)`);

    const invoiceSamples = [
      { client: 1, suffix: 'PAGADA', state: 'pagada', days: -20, amount: 490 },
      { client: 2, suffix: 'VENCIDA', state: 'vencida', days: -40, amount: 250 },
      { client: 3, suffix: 'PENDIENTE', state: 'pendiente', days: 15, amount: 490 },
      { client: 4, suffix: 'PARCIAL', state: 'parcialmente_conciliada', days: -10, amount: 980 },
      { client: 5, suffix: 'DISPUTA', state: 'pendiente', days: 10, amount: 250 },
      { client: 6, suffix: 'BORRADOR', state: null, days: 30, amount: 490 }
    ];
    const invoices = [];
    for (let index = 0; index < invoiceSamples.length; index++) {
      const sample = invoiceSamples[index];
      const client = clients[sample.client - 1];
      const number = sample.state ? `TB-DEMO-${year}-${String(index + 1).padStart(4,'0')}` : null;
      const reason = `Seed demo: ${sample.suffix}`;
      await db.query(`INSERT INTO factura(cliente_id,numero_factura,tipo,estado_documental,estado_cobro,estado_envio,en_disputa,
          moneda,base_imponible,impuestos,total,motivo,fecha_emision,fecha_vencimiento)
        SELECT $1,$2,'puntual',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13
        WHERE NOT EXISTS (SELECT 1 FROM factura WHERE motivo=$11)
        ON CONFLICT(numero_factura) DO NOTHING`,
      [client.id,number,sample.state ? 'emitida' : 'borrador',sample.state,'enviado',sample.suffix === 'DISPUTA',client.country[1],sample.amount,
        Number((sample.amount * 0.21).toFixed(2)),Number((sample.amount * 1.21).toFixed(2)),reason,
        sample.state ? dateOffset(sample.days - 30) : null,dateOffset(sample.days)]);
      const invoiceResult = await db.query('SELECT id FROM factura WHERE numero_factura IS NOT DISTINCT FROM $1 AND motivo=$2 ORDER BY id LIMIT 1',[number,reason]);
      if (!invoiceResult.rows.length) continue;
      const invoiceId = invoiceResult.rows[0].id;
      invoices.push({ id: invoiceId, sample, client, number });
      await db.query(`INSERT INTO linea_factura(factura_id,concepto,cantidad,precio_unitario,descuento,porcentaje_impuesto,importe)
        SELECT $1,$2::varchar,1,$3,0,21,$3 WHERE NOT EXISTS (SELECT 1 FROM linea_factura WHERE factura_id=$1)`,
      [invoiceId,`Servicio Turbine ${sample.suffix}`,sample.amount]);
      await db.query(`INSERT INTO factura_categoria(factura_id,proyecto,linea_negocio) VALUES ($1,$2,$3)
        ON CONFLICT(factura_id) DO UPDATE SET proyecto=EXCLUDED.proyecto,linea_negocio=EXCLUDED.linea_negocio`,
      [invoiceId,index % 2 ? 'Proyecto Atlas' : 'Proyecto Boreal',index % 2 ? 'Analítica' : 'Plataforma']);
      await db.query(`INSERT INTO historial_estado_factura(factura_id,tipo_estado,estado_anterior,estado_nuevo,usuario_id,motivo)
        SELECT $1,'documental',NULL,$2::varchar,2,'Registro inicial de ejemplo'
        WHERE NOT EXISTS (SELECT 1 FROM historial_estado_factura WHERE factura_id=$1 AND estado_nuevo=$2::varchar)`,
      [invoiceId,sample.state ? 'emitida' : 'borrador']);
    }

    const invoiceBySuffix = (suffix) => invoices.find(invoice => invoice.sample.suffix === suffix);
    const paidInvoice = invoiceBySuffix('PAGADA');
    const partialInvoice = invoiceBySuffix('PARCIAL');
    const disputedInvoice = invoiceBySuffix('DISPUTA');
    const draftInvoice = invoiceBySuffix('BORRADOR');

    const movementSeeds = [
      { external: 'seed-payment-full', invoice: paidInvoice, amount: 592.9, status: 'conciliado' },
      { external: 'seed-payment-partial', invoice: partialInvoice, amount: 300, status: 'pendiente' }
    ];
    for (const movementSeed of movementSeeds) {
      if (!movementSeed.invoice) continue;
      await db.query(`INSERT INTO movimiento_cobro(origen,id_externo,importe,moneda,estado)
        VALUES ('demo',$1,$2,$3,$4) ON CONFLICT(origen,id_externo) DO NOTHING`,
      [movementSeed.external,movementSeed.amount,movementSeed.invoice.client.country[1],movementSeed.status]);
      const movement = await db.query('SELECT id FROM movimiento_cobro WHERE origen=$1 AND id_externo=$2',['demo',movementSeed.external]);
      if (movementSeed.status === 'conciliado') {
        await db.query(`INSERT INTO conciliacion(movimiento_id,factura_id,importe_aplicado,realizada_por)
          SELECT $1,$2,$3,2 WHERE NOT EXISTS (SELECT 1 FROM conciliacion WHERE movimiento_id=$1 AND factura_id=$2)`,
        [movement.rows[0].id,movementSeed.invoice.id,movementSeed.amount]);
      }
    }

    for (const invoice of invoices.filter(item => item.sample.state)) {
      const messageState = invoice.sample.suffix === 'VENCIDA' ? 'fallido' : 'entregado';
      await db.query(`INSERT INTO mensaje(factura_id,canal,estado_entrega)
        SELECT $1,$2::varchar,$3::varchar WHERE NOT EXISTS (SELECT 1 FROM mensaje WHERE factura_id=$1 AND canal=$2::varchar AND estado_entrega=$3::varchar)`,
      [invoice.id,invoice.sample.suffix === 'DISPUTA' ? 'email' : 'email',messageState]);
    }

    const pausedClient = clients[2];
    const pausedRelation = await db.query('SELECT id FROM relacion_comercial WHERE cliente_id=$1 ORDER BY id LIMIT 1',[pausedClient.id]);
    await db.query(`INSERT INTO pausa(relacion_id,motivo,fecha_inicio,fecha_prevista_reactivacion,activa)
      SELECT $1,'Pausa de demostración',CURRENT_DATE-7,CURRENT_DATE+7,true
      WHERE NOT EXISTS (SELECT 1 FROM pausa WHERE relacion_id=$1 AND motivo='Pausa de demostración')`,[pausedRelation.rows[0].id]);
    await db.query("UPDATE cliente SET estado_cliente='pausado' WHERE id=$1 AND estado_cliente='activo'",[pausedClient.id]);
    const delegation = await db.query(`SELECT id FROM delegacion WHERE usuario_origen_id=3 AND usuario_suplente_id=4 AND motivo='Cobertura demo' LIMIT 1`);
    if (!delegation.rows.length) await db.query(`INSERT INTO delegacion(usuario_origen_id,usuario_suplente_id,desde,hasta,motivo)
      VALUES (3,4,CURRENT_TIMESTAMP,CURRENT_TIMESTAMP+INTERVAL '30 days','Cobertura demo')`);

    if (disputedInvoice) {
      await db.query(`UPDATE factura SET en_disputa=true,motivo_disputa='Revisión de demostración',fecha_revision_disputa=$1 WHERE id=$2`,[dateOffset(7),disputedInvoice.id]);
    }
    if (draftInvoice) {
      await db.query(`INSERT INTO solicitud_excepcion(factura_id,solicitante_id,tipo,importe,estado,motivo)
        SELECT $1,3,'descuento',50,'pendiente','Solicitud demo para revisión'
        WHERE NOT EXISTS (SELECT 1 FROM solicitud_excepcion WHERE factura_id=$1 AND motivo='Solicitud demo para revisión')`,[draftInvoice.id]);
    }

    const incidentResult = await db.query(`INSERT INTO incidencia(cliente_id,factura_id,tipo,descripcion,estado,responsable_id)
      SELECT $1,$2,'envio','Revisar dirección de correo de facturación','abierta',3
      WHERE NOT EXISTS (SELECT 1 FROM incidencia WHERE descripcion='Incidencia demo: revisar envío') RETURNING id`,
    [clients[1].id,invoiceBySuffix('VENCIDA')?.id||null]);
    const incidentId = incidentResult.rows[0]?.id || (await db.query("SELECT id FROM incidencia WHERE descripcion='Incidencia demo: revisar envío' LIMIT 1")).rows[0].id;
    await db.query(`UPDATE incidencia SET descripcion='Incidencia demo: revisar envío' WHERE id=$1`,[incidentId]);
    await db.query(`INSERT INTO comentario(cliente_id,factura_id,incidencia_id,autor_id,texto,restringido)
      SELECT $1,$2,$3,2,'Comentario interno de ejemplo: confirmar recepción del último recordatorio.',false
      WHERE NOT EXISTS (SELECT 1 FROM comentario WHERE texto='Comentario interno de ejemplo: confirmar recepción del último recordatorio.')`,
    [clients[1].id,invoiceBySuffix('VENCIDA')?.id||null,incidentId]);

    await db.query(`INSERT INTO periodo_contable(tipo,inicio,fin,estado,cerrado_por,cerrado_en)
      VALUES ('mensual',$1,$2,'abierto',NULL,NULL) ON CONFLICT(tipo,inicio,fin) DO NOTHING`,[monthStart,monthEnd]);
    await db.query(`INSERT INTO revision_anual_plan(cliente_id,anio,plan_anterior,plan_nuevo,tarifa_anterior,tarifa_nueva,decision,usuario_id)
      VALUES ($1,$2,'Turbine Básico','Turbine Pro',250,490,'Ampliación de equipo (demo)',2)
      ON CONFLICT(cliente_id,anio) DO NOTHING`,[clients[0].id,year]);

    const tagResults = [];
    for (const [name,color] of [['Prioridad','#b42318'],['Renovación','#1f6a46'],['Europa','#286a8a']]) {
      const result = await db.query(`INSERT INTO etiqueta(nombre,color) VALUES ($1,$2)
        ON CONFLICT(nombre) DO UPDATE SET color=EXCLUDED.color RETURNING id`,[name,color]);
      tagResults.push(result.rows[0].id);
    }
    for (let index = 0; index < tagResults.length; index++) {
      await db.query('INSERT INTO cliente_etiqueta(cliente_id,etiqueta_id) VALUES ($1,$2) ON CONFLICT DO NOTHING',[clients[index].id,tagResults[index]]);
    }

    await db.query(`INSERT INTO objetivo_facturacion(tipo_periodo,periodo,importe_objetivo_facturado,importe_objetivo_cobrado,actualizado_por)
      VALUES ('mensual',$1,25000,20000,2),('anual',$2,300000,250000,2)
      ON CONFLICT(tipo_periodo,periodo) DO NOTHING`,[period,String(year)]);
    await db.query(`INSERT INTO paquete_contable(periodo_inicio,periodo_fin,version,creado_por,numero_facturas,total_facturado)
      SELECT $1,$2,1,2,summary.numero_facturas,summary.total_facturado
      FROM (SELECT COUNT(*)::int numero_facturas,COALESCE(SUM(total),0)::numeric total_facturado FROM factura
        WHERE estado_documental='emitida' AND fecha_emision BETWEEN $1 AND $2) summary
      WHERE NOT EXISTS (SELECT 1 FROM paquete_contable WHERE periodo_inicio=$1 AND periodo_fin=$2)`,[monthStart,monthEnd]);

    const seedMessage = `Seed ampliado ${today}: ${created} clientes creados, ${existing} ya existían`;
    await db.query(`INSERT INTO ejecucion_proceso(tipo,estado,mensaje)
      SELECT 'carga_demo','completada',$1 WHERE NOT EXISTS (SELECT 1 FROM ejecucion_proceso WHERE mensaje=$1)`,[seedMessage]);
    await db.query(`INSERT INTO registro_auditoria(usuario_id,entidad_afectada,accion,valor_nuevo)
      SELECT 1,'base_demo','CARGAR_SEED_AMPLIADO',$1
      WHERE NOT EXISTS (SELECT 1 FROM registro_auditoria WHERE accion='CARGAR_SEED_AMPLIADO' AND valor_nuevo->>'fecha'=$2)`,
    [JSON.stringify({created,existing,fecha:today}),today]);

    const tables = [
      'usuario','cliente','asignacion_cliente','relacion_comercial','serie_facturacion','configuracion_recurrente','pausa','delegacion','contacto',
      'factura','linea_factura','solicitud_excepcion','movimiento_cobro','conciliacion','regla_recordatorio','mensaje','configuracion_global',
      'registro_auditoria','incidencia','comentario','periodo_contable','ejecucion_proceso','historial_estado_factura','revision_anual_plan',
      'etiqueta','cliente_etiqueta','factura_categoria','objetivo_facturacion','paquete_contable'
    ];
    const emptyTables = [];
    for (const table of tables) {
      const count = await db.query(`SELECT COUNT(*)::int AS total FROM ${table}`);
      if (count.rows[0].total === 0) emptyTables.push(table);
    }
    if (emptyTables.length) throw new Error(`El seed dejó tablas vacías: ${emptyTables.join(', ')}`);
    await db.query('COMMIT');
    console.log(`Seed completado: ${created} clientes creados, ${existing} existentes y ${tables.length} tablas con datos.`);
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  } finally {
    db.release();
    await pool.end();
  }
}

seed().catch((error) => {
  console.error(error);
  process.exit(1);
});
