CREATE TABLE IF NOT EXISTS usuario (
  id SERIAL PRIMARY KEY,
  nombre VARCHAR(150) NOT NULL,
  email VARCHAR(200) UNIQUE NOT NULL,
  rol VARCHAR(30) NOT NULL CHECK (rol IN ('operativo','administrador','superadministrador')),
  activo BOOLEAN NOT NULL DEFAULT true,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS cliente (
  id SERIAL PRIMARY KEY,
  razon_social VARCHAR(250) NOT NULL,
  identificador_fiscal VARCHAR(100) NOT NULL,
  pais VARCHAR(20) NOT NULL DEFAULT 'ES',
  moneda VARCHAR(10) NOT NULL DEFAULT 'EUR',
  direccion TEXT,
  estado_cliente VARCHAR(30) NOT NULL DEFAULT 'activo',
  datos_pendientes TEXT,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS asignacion_cliente (
  usuario_id INTEGER NOT NULL REFERENCES usuario(id),
  cliente_id INTEGER NOT NULL REFERENCES cliente(id),
  desde TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  hasta TIMESTAMPTZ,
  PRIMARY KEY (usuario_id, cliente_id)
);

CREATE TABLE IF NOT EXISTS relacion_comercial (
  id SERIAL PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES cliente(id) ON DELETE CASCADE,
  fecha_inicio DATE NOT NULL,
  plan VARCHAR(100) NOT NULL DEFAULT 'Estándar',
  tarifa_mensual NUMERIC(14,2) NOT NULL DEFAULT 0,
  condiciones_pago VARCHAR(150) NOT NULL DEFAULT '30 días',
  responsable_id INTEGER REFERENCES usuario(id),
  estado VARCHAR(20) NOT NULL DEFAULT 'activo',
  fecha_fin DATE,
  motivo TEXT,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  modificado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS serie_facturacion (
  id SERIAL PRIMARY KEY,
  prefijo VARCHAR(20) NOT NULL,
  tipo VARCHAR(30) NOT NULL DEFAULT 'ordinaria',
  siguiente_numero BIGINT NOT NULL DEFAULT 1,
  activa BOOLEAN NOT NULL DEFAULT true,
  UNIQUE (tipo)
);

CREATE TABLE IF NOT EXISTS configuracion_recurrente (
  id SERIAL PRIMARY KEY,
  relacion_id INTEGER NOT NULL REFERENCES relacion_comercial(id) ON DELETE CASCADE,
  importe_mensual NUMERIC(14,2),
  excepcion_sin_prorrateo BOOLEAN NOT NULL DEFAULT false,
  activa BOOLEAN NOT NULL DEFAULT false,
  fecha_activacion DATE,
  creada_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (relacion_id)
);

CREATE TABLE IF NOT EXISTS pausa (
  id SERIAL PRIMARY KEY,
  relacion_id INTEGER NOT NULL REFERENCES relacion_comercial(id),
  motivo TEXT NOT NULL,
  fecha_inicio DATE NOT NULL,
  fecha_prevista_reactivacion DATE,
  reactivacion_confirmada BOOLEAN NOT NULL DEFAULT false,
  activa BOOLEAN NOT NULL DEFAULT true,
  creada_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS delegacion (
  id SERIAL PRIMARY KEY,
  usuario_origen_id INTEGER NOT NULL REFERENCES usuario(id),
  usuario_suplente_id INTEGER NOT NULL REFERENCES usuario(id),
  desde TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  hasta TIMESTAMPTZ NOT NULL,
  motivo TEXT
);

CREATE TABLE IF NOT EXISTS contacto (
  id SERIAL PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES cliente(id) ON DELETE CASCADE,
  nombre VARCHAR(150) NOT NULL,
  email VARCHAR(200),
  telefono VARCHAR(50),
  idioma VARCHAR(10) DEFAULT 'es',
  canal_preferido VARCHAR(20) DEFAULT 'email',
  es_facturacion BOOLEAN DEFAULT false,
  consentimiento_whatsapp BOOLEAN DEFAULT false
);

CREATE TABLE IF NOT EXISTS factura (
  id SERIAL PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES cliente(id),
  numero_factura VARCHAR(50) UNIQUE,
  tipo VARCHAR(20) NOT NULL DEFAULT 'puntual',
  periodo_recurrencia VARCHAR(7),
  estado_documental VARCHAR(30) NOT NULL DEFAULT 'borrador',
  estado_cobro VARCHAR(30),
  estado_envio VARCHAR(30),
  en_disputa BOOLEAN NOT NULL DEFAULT false,
  motivo_disputa TEXT,
  fecha_revision_disputa DATE,
  factura_rectifica_id INTEGER REFERENCES factura(id),
  moneda VARCHAR(10) NOT NULL DEFAULT 'EUR',
  base_imponible NUMERIC(14,2) NOT NULL DEFAULT 0,
  impuestos NUMERIC(14,2) NOT NULL DEFAULT 0,
  total NUMERIC(14,2) NOT NULL DEFAULT 0,
  modificacion_manual BOOLEAN NOT NULL DEFAULT false,
  motivo TEXT,
  fecha_emision DATE,
  fecha_emision_programada DATE,
  fecha_vencimiento DATE,
  ultima_fecha_envio TIMESTAMPTZ,
  ruta_pdf TEXT,
  hash_pdf VARCHAR(64),
  migrada BOOLEAN NOT NULL DEFAULT false,
  creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS linea_factura (
  id SERIAL PRIMARY KEY,
  factura_id INTEGER NOT NULL REFERENCES factura(id) ON DELETE CASCADE,
  concepto VARCHAR(250) NOT NULL,
  cantidad NUMERIC(12,2) NOT NULL DEFAULT 1,
  precio_unitario NUMERIC(14,2) NOT NULL,
  descuento NUMERIC(5,2) NOT NULL DEFAULT 0,
  porcentaje_impuesto NUMERIC(5,2) NOT NULL DEFAULT 21,
  importe NUMERIC(14,2) NOT NULL
);

CREATE TABLE IF NOT EXISTS solicitud_excepcion (
  id SERIAL PRIMARY KEY,
  factura_id INTEGER REFERENCES factura(id),
  solicitante_id INTEGER REFERENCES usuario(id),
  aprobador_id INTEGER REFERENCES usuario(id),
  tipo VARCHAR(50) NOT NULL,
  importe NUMERIC(14,2) NOT NULL,
  estado VARCHAR(20) NOT NULL DEFAULT 'pendiente',
  motivo TEXT,
  comentario_aprobador TEXT,
  fecha TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fecha_resolucion TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS movimiento_cobro (
  id SERIAL PRIMARY KEY,
  origen VARCHAR(30) NOT NULL,
  id_externo VARCHAR(200) NOT NULL,
  importe NUMERIC(14,2) NOT NULL,
  moneda VARCHAR(10) NOT NULL DEFAULT 'EUR',
  estado VARCHAR(30) NOT NULL,
  fecha TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (origen, id_externo)
);

CREATE TABLE IF NOT EXISTS conciliacion (
  id SERIAL PRIMARY KEY,
  movimiento_id INTEGER NOT NULL REFERENCES movimiento_cobro(id),
  factura_id INTEGER NOT NULL REFERENCES factura(id),
  importe_aplicado NUMERIC(14,2) NOT NULL,
  fecha TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deshecha BOOLEAN NOT NULL DEFAULT false,
  fecha_deshecho TIMESTAMPTZ,
  motivo_deshecho TEXT,
  realizada_por INTEGER REFERENCES usuario(id)
);

CREATE TABLE IF NOT EXISTS regla_recordatorio (
  id SERIAL PRIMARY KEY,
  dias_tras_vencimiento INTEGER NOT NULL DEFAULT 7,
  cadencia_dias INTEGER NOT NULL DEFAULT 7,
  activa BOOLEAN NOT NULL DEFAULT true,
  plantilla_asunto TEXT,
  plantilla_cuerpo TEXT
);

CREATE TABLE IF NOT EXISTS mensaje (
  id SERIAL PRIMARY KEY,
  factura_id INTEGER NOT NULL REFERENCES factura(id),
  canal VARCHAR(20) NOT NULL,
  estado_entrega VARCHAR(30) NOT NULL,
  fecha TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS configuracion_global (
  clave VARCHAR(100) PRIMARY KEY,
  valor TEXT NOT NULL,
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS registro_auditoria (
  id SERIAL PRIMARY KEY,
  usuario_id INTEGER REFERENCES usuario(id),
  fecha TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  entidad_afectada VARCHAR(100) NOT NULL,
  accion VARCHAR(100) NOT NULL,
  valor_anterior JSONB,
  valor_nuevo JSONB
);

CREATE TABLE IF NOT EXISTS incidencia (
  id SERIAL PRIMARY KEY,
  cliente_id INTEGER REFERENCES cliente(id),
  factura_id INTEGER REFERENCES factura(id),
  tipo VARCHAR(50) NOT NULL,
  descripcion TEXT NOT NULL,
  estado VARCHAR(20) NOT NULL DEFAULT 'abierta',
  responsable_id INTEGER REFERENCES usuario(id),
  fecha TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  fecha_cierre TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS comentario (
  id SERIAL PRIMARY KEY,
  cliente_id INTEGER REFERENCES cliente(id),
  factura_id INTEGER REFERENCES factura(id),
  incidencia_id INTEGER REFERENCES incidencia(id),
  autor_id INTEGER REFERENCES usuario(id),
  texto TEXT NOT NULL,
  restringido BOOLEAN NOT NULL DEFAULT false,
  fecha TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS periodo_contable (
  id SERIAL PRIMARY KEY,
  tipo VARCHAR(20) NOT NULL,
  inicio DATE NOT NULL,
  fin DATE NOT NULL,
  estado VARCHAR(20) NOT NULL DEFAULT 'abierto',
  cerrado_por INTEGER REFERENCES usuario(id),
  cerrado_en TIMESTAMPTZ,
  motivo_reapertura TEXT,
  UNIQUE (tipo,inicio,fin)
);

CREATE TABLE IF NOT EXISTS ejecucion_proceso (
  id SERIAL PRIMARY KEY,
  tipo VARCHAR(100) NOT NULL,
  estado VARCHAR(30) NOT NULL,
  mensaje TEXT,
  fecha TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE IF NOT EXISTS historial_estado_factura (
  id SERIAL PRIMARY KEY,
  factura_id INTEGER NOT NULL REFERENCES factura(id),
  tipo_estado VARCHAR(30) NOT NULL,
  estado_anterior VARCHAR(30),
  estado_nuevo VARCHAR(30) NOT NULL,
  usuario_id INTEGER REFERENCES usuario(id),
  fecha TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  motivo TEXT
);

CREATE TABLE IF NOT EXISTS revision_anual_plan (
  id SERIAL PRIMARY KEY,
  cliente_id INTEGER NOT NULL REFERENCES cliente(id),
  anio INTEGER NOT NULL,
  plan_anterior VARCHAR(100) NOT NULL,
  plan_nuevo VARCHAR(100) NOT NULL,
  tarifa_anterior NUMERIC(14,2) NOT NULL,
  tarifa_nueva NUMERIC(14,2) NOT NULL,
  decision TEXT NOT NULL,
  usuario_id INTEGER REFERENCES usuario(id),
  fecha TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(cliente_id,anio)
);

CREATE TABLE IF NOT EXISTS etiqueta (
  id SERIAL PRIMARY KEY,
  nombre VARCHAR(80) NOT NULL UNIQUE,
  color VARCHAR(7) NOT NULL DEFAULT '#54756a'
);

CREATE TABLE IF NOT EXISTS cliente_etiqueta (
  cliente_id INTEGER NOT NULL REFERENCES cliente(id) ON DELETE CASCADE,
  etiqueta_id INTEGER NOT NULL REFERENCES etiqueta(id) ON DELETE CASCADE,
  PRIMARY KEY(cliente_id,etiqueta_id)
);

CREATE TABLE IF NOT EXISTS factura_categoria (
  factura_id INTEGER PRIMARY KEY REFERENCES factura(id) ON DELETE CASCADE,
  proyecto VARCHAR(120),
  linea_negocio VARCHAR(120)
);

CREATE TABLE IF NOT EXISTS objetivo_facturacion (
  id SERIAL PRIMARY KEY,
  tipo_periodo VARCHAR(10) NOT NULL CHECK(tipo_periodo IN ('mensual','anual')),
  periodo VARCHAR(7) NOT NULL,
  importe_objetivo_facturado NUMERIC(14,2) NOT NULL DEFAULT 0,
  importe_objetivo_cobrado NUMERIC(14,2) NOT NULL DEFAULT 0,
  actualizado_por INTEGER REFERENCES usuario(id),
  actualizado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(tipo_periodo,periodo)
);

CREATE TABLE IF NOT EXISTS paquete_contable (
  id SERIAL PRIMARY KEY,
  periodo_inicio DATE NOT NULL,
  periodo_fin DATE NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  creado_por INTEGER REFERENCES usuario(id),
  creado_en TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  numero_facturas INTEGER NOT NULL DEFAULT 0,
  total_facturado NUMERIC(14,2) NOT NULL DEFAULT 0
);

INSERT INTO configuracion_global (clave, valor) VALUES
  ('umbral_aprobacion', '5000'),
  ('plazo_pago_dias', '30'),
  ('moneda_base', 'EUR'),
  ('siguiente_numero', '1000'),
  ('alerta_dias_vencido', '30'),
  ('alerta_limite_deuda', '10000'),
  ('alerta_envios_fallidos', '3'),
  ('alerta_revision_dias', '7')
ON CONFLICT (clave) DO NOTHING;

INSERT INTO usuario (id, nombre, email, rol) VALUES
  (1, 'Ana Ruiz', 'ana@turbine.local', 'superadministrador'),
  (2, 'Carlos Vega', 'carlos@turbine.local', 'administrador'),
  (3, 'Laura Martín', 'laura@turbine.local', 'operativo'),
  (4, 'Miguel Santos', 'miguel@turbine.local', 'operativo'),
  (5, 'Elena Torres', 'elena@turbine.local', 'operativo')
ON CONFLICT (id) DO NOTHING;

SELECT setval(pg_get_serial_sequence('usuario','id'), GREATEST((SELECT MAX(id) FROM usuario), 1), true);
