// Canal de correo (PD-03, Adapter: canales de envío). El resto de la demo solo llama a enviar();
// según la configuración, el correo se simula o sale de verdad por Twilio SendGrid (Q-05).
//
// Variables de entorno (en el .env del servidor; nunca en el repositorio):
//   SENDGRID_API_KEY       clave de la API (permiso «Mail Send»). Sin ella, el envío se simula.
//   CORREO_REMITENTE       remitente verificado en SendGrid (Single Sender Verification).
//   CORREO_DESTINO_DEMO    los correos van a esta dirección: los clientes de la demo son ficticios
//                          y la demo es pública, así que nadie puede usarla para escribir a terceros.
//   CORREO_DESTINOS_PERMITIDOS  lista separada por comas (por ejemplo, los correos del equipo). Si el contacto
//                          de facturación es uno de ellos, el correo le llega a él directamente.
//   CORREO_LIMITE_DIARIO   máximo de correos reales al día (por defecto 20; la prueba gratuita da 100).
//   SENDGRID_API_URL       por defecto https://api.sendgrid.com (cuentas con residencia de datos en la UE:
//                          https://api.eu.sendgrid.com).

export class CanalCorreoSimulado {
  constructor(motivo = 'Envío simulado: no hay clave de SendGrid configurada') { this.real = false; this.nota = motivo; }
  async enviar() { return { ok: true, real: false, nota: this.nota }; }
}

export class AdaptadorSendGrid {
  constructor({ apiKey, remitente, destinoDemo, permitidos = [], limiteDiario = 20, apiUrl = 'https://api.sendgrid.com', fetchImpl = globalThis.fetch, timeoutMs = 10000 }) {
    this.real = true;
    this.apiKey = apiKey; this.remitente = remitente; this.destinoDemo = destinoDemo;
    this.permitidos = new Set(permitidos.map((c) => String(c).trim().toLowerCase()).filter(Boolean));
    this.limiteDiario = limiteDiario; this.apiUrl = apiUrl.replace(/\/+$/, ''); this.fetch = fetchImpl; this.timeoutMs = timeoutMs;
    this.dia = ''; this.enviadosHoy = 0;
  }

  // { para, nombre, asunto, texto, adjunto: { nombre, contenido (Buffer) } } -> { ok, real, idExterno?, motivo? }
  async enviar({ para, nombre, asunto, texto, adjunto = null }) {
    const hoy = new Date().toISOString().slice(0, 10);
    if (hoy !== this.dia) { this.dia = hoy; this.enviadosHoy = 0; }
    if (this.enviadosHoy >= this.limiteDiario) {
      return { ok: true, real: false, nota: `Límite diario de ${this.limiteDiario} correos reales alcanzado: envío simulado` };
    }
    // Solo se escribe a direcciones de la lista; cualquier otra se desvía a la de pruebas.
    const directo = this.permitidos.has(String(para || '').trim().toLowerCase());
    const destino = directo ? String(para).trim() : this.destinoDemo;
    const pie = directo
      ? '— Demostración académica (Grupo Bebés, ADA 2026-27). Datos ficticios.'
      : `— Demostración académica (Grupo Bebés, ADA 2026-27). Destinatario real en la demo: ${nombre || ''} <${para}>. Datos ficticios.`;
    const cuerpo = {
      personalizations: [{ to: [{ email: destino, ...(directo && nombre ? { name: nombre } : {}) }] }],
      from: { email: this.remitente, name: 'Turbine Billing (demo)' },
      subject: `[Demo] ${asunto}`,
      content: [{ type: 'text/plain', value: `${texto}\n\n${pie}` }]
    };
    if (adjunto?.contenido) {
      cuerpo.attachments = [{ content: Buffer.from(adjunto.contenido).toString('base64'), filename: adjunto.nombre, type: 'application/pdf', disposition: 'attachment' }];
    }
    const control = new AbortController();
    const reloj = setTimeout(() => control.abort(), this.timeoutMs);
    try {
      const r = await this.fetch(`${this.apiUrl}/v3/mail/send`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(cuerpo),
        signal: control.signal
      });
      if (r.status === 202 || r.status === 200) {
        this.enviadosHoy++;
        return { ok: true, real: true, idExterno: r.headers?.get?.('x-message-id') || null, destino };
      }
      // El motivo se guarda en el mensaje y se ve en la incidencia: solo el código y el texto de SendGrid, nunca la clave.
      let detalle = '';
      try { detalle = ((await r.json())?.errors || []).map((e) => e.message).filter(Boolean).join('; '); } catch { /* sin cuerpo */ }
      return { ok: false, real: true, motivo: `SendGrid respondió ${r.status}${detalle ? `: ${detalle}` : ''}`.slice(0, 500) };
    } catch (error) {
      return { ok: false, real: true, motivo: error.name === 'AbortError' ? 'SendGrid no respondió a tiempo' : `No se pudo contactar con SendGrid: ${error.message}`.slice(0, 500) };
    } finally {
      clearTimeout(reloj);
    }
  }
}

// Elige el canal a partir del entorno. Si falta algún dato, se simula y se explica por qué.
export function crearCanalCorreo(env = process.env, fetchImpl = globalThis.fetch) {
  if (!env.SENDGRID_API_KEY) return new CanalCorreoSimulado();
  const faltan = ['CORREO_REMITENTE', 'CORREO_DESTINO_DEMO'].filter((k) => !env[k]);
  if (faltan.length) return new CanalCorreoSimulado(`Envío simulado: falta ${faltan.join(' y ')} en la configuración`);
  return new AdaptadorSendGrid({
    apiKey: env.SENDGRID_API_KEY, remitente: env.CORREO_REMITENTE, destinoDemo: env.CORREO_DESTINO_DEMO,
    permitidos: String(env.CORREO_DESTINOS_PERMITIDOS || '').split(','),
    limiteDiario: Number(env.CORREO_LIMITE_DIARIO) > 0 ? Number(env.CORREO_LIMITE_DIARIO) : 20,
    apiUrl: env.SENDGRID_API_URL || 'https://api.sendgrid.com', fetchImpl
  });
}

// Un solo canal por proceso (mantiene la cuenta diaria). Las pruebas pueden sustituirlo.
let canal = null;
export const canalCorreo = () => (canal ??= crearCanalCorreo());
export const usarCanalCorreo = (nuevo) => { canal = nuevo; };

// Los datos de demostración (carga inicial y reinicio diario) nunca envían correos reales.
export async function conCorreoSimulado(trabajo) {
  const previo = canal;
  canal = new CanalCorreoSimulado('Datos de demostración: envío simulado');
  try { return await trabajo(); } finally { canal = previo; }
}

// Sustituye {variable} en el asunto y el cuerpo de una plantilla (variable_plantilla).
export const rellenarPlantilla = (texto, valores) => String(texto).replace(/\{(\w+)\}/g, (m, k) => (k in valores ? String(valores[k]) : m));
