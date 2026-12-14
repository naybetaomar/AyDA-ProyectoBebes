type JsonRecord = Record<string, any>;

const demoUsers: Record<number,{ name:string; role:string; email:string }> = {
  1:{ name:'Ana Ruiz', role:'superadministrador', email:'ana@turbine.local' },
  2:{ name:'Carlos Vega', role:'administrador', email:'carlos@turbine.local' },
  3:{ name:'Laura Martín', role:'operativo', email:'laura@turbine.local' },
  4:{ name:'Miguel Santos', role:'operativo', email:'miguel@turbine.local' },
  5:{ name:'Elena Torres', role:'operativo', email:'elena@turbine.local' }
};

let activeUserId=1;
// El servidor indica en /api/health si el correo sale de verdad por SendGrid (Q-05) o se simula.
let correoReal=false;

// Sesión real: el servidor (ProxyPermisos) decide el rol a partir de este token.
// El navegador ya no envía su rol ni su identificador.
const SESSION_KEY='turbineSession';
let sessionToken='';
try{sessionToken=sessionStorage.getItem(SESSION_KEY)||''}catch(_e){sessionToken=''}
function storeToken(token:string){sessionToken=token;try{token?sessionStorage.setItem(SESSION_KEY,token):sessionStorage.removeItem(SESSION_KEY)}catch(_e){/* almacenamiento no disponible */}}

const headers = (): Record<string,string> => {
  const result: Record<string,string> = { 'Content-Type':'application/json' };
  if (sessionToken) result.Authorization = `Bearer ${sessionToken}`;
  return result;
};

// Seguridad (XSS): la interfaz construye mucho HTML con plantillas de texto, así que todo texto que llega de la API
// se escapa aquí, en un único punto, antes de usarse. Un cliente llamado <img onerror=...> se ve como texto y no se ejecuta.
const ENTIDADES: Record<string,string> = { '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;' };
// eslint-disable-next-line @typescript-eslint/no-explicit-any
function escaparHtml(valor: unknown): any {
  if (typeof valor === 'string') return valor.replace(/[&<>"']/g, c => ENTIDADES[c]);
  if (Array.isArray(valor)) return valor.map(escaparHtml);
  if (valor && typeof valor === 'object') return Object.fromEntries(Object.entries(valor as Record<string,unknown>).map(([k,v]) => [k, escaparHtml(v)]));
  return valor;
}
// Para los pocos sitios que usan textContent (no interpretan HTML): se deshace el escape para no ver &amp; en pantalla.
// Cabecera: avatar, nombre y rol en dos líneas (bocetos v2).
const ROL_ETIQUETA:Record<string,string>={superadministrador:'Superadministrador',administrador:'Administrador',operativo:'Usuario operativo'};
function renderIdentity(button:HTMLButtonElement,name:string|null,role:string){
  const esc=(v:string)=>v.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] as string));
  if(!name){button.innerHTML='<span class="account-avatar">?</span><span><strong>Iniciar sesión</strong><small>Demostración</small></span>';return}
  button.innerHTML=`<span class="account-avatar">${esc(name.charAt(0).toUpperCase())}</span><span><strong>${esc(name)}</strong><small>${esc(ROL_ETIQUETA[role.toLowerCase()]||role)}</small></span>`;
}

function textoPlano(valor: unknown): string {
  const t = document.createElement('textarea'); t.innerHTML = String(valor ?? ''); return t.value;
}

async function api(path: string, options: RequestInit = {}) {
  const response = await fetch(path, { ...options, headers: { ...headers(), ...(options.headers || {}) } });
  if (response.status === 401 && !path.startsWith('/api/auth/login')) {
    storeToken('');
    showLoginModal('Tu sesión ha caducado o no se ha iniciado. Vuelve a entrar.');
  }
  if (!response.ok) {
    const body = await response.json().catch(() => ({ error: 'Error de comunicación' })) as JsonRecord;
    throw new Error(body.error || 'Error de comunicación');
  }
  return response.headers.get('content-type')?.includes('json') ? escaparHtml(await response.json()) : response;
}

// Abre o descarga un recurso de la API enviando la sesión (PDF en pestaña nueva, CSV como descarga).
async function openAuthenticated(url: string) {
  const isPdf = /\/pdf(\?|$)|\.pdf(\?|$)/.test(url);
  const target = isPdf ? window.open('', '_blank') : null;
  try {
    const response = await fetch(url, { headers: headers() });
    if (response.status === 401) { target?.close(); storeToken(''); showLoginModal('Tu sesión ha caducado. Vuelve a entrar.'); return; }
    if (!response.ok) {
      const body = await response.json().catch(() => ({ error: 'No se pudo descargar el archivo' })) as JsonRecord;
      target?.close(); toast(body.error || 'No se pudo descargar el archivo'); return;
    }
    const blob = await response.blob();
    const blobUrl = URL.createObjectURL(blob);
    if (target) { target.location.href = blobUrl; }
    else {
      const disposition = response.headers.get('content-disposition') || '';
      const name = /filename="?([^";]+)"?/.exec(disposition)?.[1] || url.split('/').pop()?.split('?')[0] || 'descarga';
      const link = document.createElement('a'); link.href = blobUrl; link.download = name; document.body.append(link); link.click(); link.remove();
    }
    setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
  } catch (_error) { target?.close(); toast('No se pudo descargar el archivo'); }
}
document.addEventListener('click', event => {
  const link = (event.target as HTMLElement)?.closest?.('a[href^="/api/"]') as HTMLAnchorElement | null;
  if (!link) return;
  event.preventDefault();
  openAuthenticated(link.getAttribute('href') || '');
});

function toast(message: string) {
  const element = document.querySelector('#toast') as HTMLElement;
  element.textContent = message;
  element.classList.add('show');
  window.setTimeout(() => element.classList.remove('show'), 2600);
}

type DialogOption={value:string;label:string;desc?:string;chip?:string};
type DialogField={name:string;label:string;type?:'text'|'number'|'date'|'select'|'textarea'|'radio';value?:string;required?:boolean;min?:string;step?:string;placeholder?:string;hint?:string;options?:DialogOption[]};
// Texto con partes en negrita, sin innerHTML (los nombres vienen de la base de datos).
type Segment=string|{b:string};
// Opciones de las ventanas con el formato de los bocetos v2 (UI-17, UI-18, UI-19).
type DialogOptions={eyebrow?:string;info?:Segment[];summary?:Array<{label:string;value:string;extra?:string}>;footnote?:string;cancelLabel?:string;layout?:'sheet'|'full'};

function appendSegments(element:HTMLElement,segments:Segment[]){for(const part of segments){if(typeof part==='string')element.append(document.createTextNode(part));else{const strong=document.createElement('strong');strong.textContent=part.b;element.append(strong)}}}

function dialogHeading(title:string,eyebrow?:string):{heading:HTMLElement;close:HTMLButtonElement}{
  const heading=document.createElement('div');heading.className='modal-head';
  const titles=document.createElement('div');titles.className='head-titles';
  if(eyebrow){const kicker=document.createElement('p');kicker.className='eyebrow';kicker.textContent=eyebrow;titles.append(kicker)}
  const titleElement=document.createElement('h2');titleElement.textContent=title;titles.append(titleElement);
  const close=document.createElement('button');close.type='button';close.className='icon-btn';close.setAttribute('aria-label','Cerrar');close.textContent='×';
  heading.append(titles,close);return {heading,close};
}

function showFormDialog(title:string,fields:DialogField[],submitLabel='Continuar',description='',options:DialogOptions={}):Promise<Record<string,string>|null>{
  const modal=document.querySelector('#modal') as HTMLElement;
  modal.replaceChildren();modal.hidden=false;
  if(options.layout)modal.dataset.layout=options.layout;else delete modal.dataset.layout;
  const card=document.createElement('section');card.className='modal-card';card.setAttribute('role','dialog');card.setAttribute('aria-modal','true');
  if(Object.keys(options).length)card.classList.add('dialog-v2');
  const {heading,close}=dialogHeading(title,options.eyebrow);card.append(heading);
  if(description){const help=document.createElement('p');help.className='muted dialog-description';help.textContent=description;card.append(help)}
  const form=document.createElement('form');form.className='form-grid dialog-fields';
  if(options.info){const info=document.createElement('div');info.className='dialog-info';appendSegments(info,options.info);form.append(info)}
  if(options.summary){const summary=document.createElement('div');summary.className='dialog-summary';for(const item of options.summary){const cell=document.createElement('div');const label=document.createElement('span');label.textContent=item.label;if(item.extra){const extra=document.createElement('span');extra.className='summary-extra';extra.textContent=` ${item.extra}`;label.append(extra)}const value=document.createElement('strong');value.textContent=item.value;cell.append(label,value);summary.append(cell)}form.append(summary)}
  const controls:Record<string,HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement>={};
  const choiceGroups:Record<string,HTMLFieldSetElement>={};
  for(const field of fields){
    if(field.type==='radio'){
      const group=document.createElement('fieldset');group.className='dialog-choices';
      const legend=document.createElement('legend');legend.textContent=field.label;group.append(legend);
      (field.options||[]).forEach((optionData,index)=>{
        const choice=document.createElement('label');choice.className='choice-card';
        const input=document.createElement('input');input.type='radio';input.name=field.name;input.value=optionData.value;input.checked=field.value?field.value===optionData.value:index===0;
        const text=document.createElement('span');text.className='choice-text';
        const name=document.createElement('strong');name.textContent=optionData.label;text.append(name);
        if(optionData.chip){const chip=document.createElement('span');chip.className='chip';chip.textContent=optionData.chip;text.append(chip)}
        if(optionData.desc){const desc=document.createElement('small');desc.textContent=optionData.desc;text.append(desc)}
        choice.append(input,text);group.append(choice);
      });
      if(field.hint){const hint=document.createElement('small');hint.className='field-hint';hint.textContent=field.hint;group.append(hint)}
      choiceGroups[field.name]=group;form.append(group);continue;
    }
    const label=document.createElement('label');label.textContent=field.label;
    if(field.required&&field.type==='textarea'&&Object.keys(options).length){const mark=document.createElement('span');mark.className='req';mark.setAttribute('aria-hidden','true');mark.textContent='*';label.append(mark)}
    let control:HTMLInputElement|HTMLSelectElement|HTMLTextAreaElement;
    if(field.type==='select'){
      const select=document.createElement('select');
      for(const optionData of field.options||[]){const option=document.createElement('option');option.value=optionData.value;option.textContent=optionData.label;select.append(option)}
      control=select;
    }else if(field.type==='textarea'){
      const area=document.createElement('textarea');area.rows=3;if(field.placeholder)area.placeholder=field.placeholder;if(field.value)area.value=field.value;control=area;
    }else{
      const input=document.createElement('input');input.type=field.type==='date'?'text':field.type||'text';input.value=field.value||'';if(field.min)input.min=field.min;if(field.step)input.step=field.step;if(field.type==='date'){input.placeholder=field.placeholder||'AAAA-MM-DD';input.inputMode='numeric';input.pattern='\\d{4}-\\d{2}-\\d{2}';input.title='Use el formato AAAA-MM-DD'}else if(field.placeholder)input.placeholder=field.placeholder;control=input;
    }
    control.name=field.name;control.required=Boolean(field.required);if(field.value&&control instanceof HTMLSelectElement)control.value=field.value;
    controls[field.name]=control;label.append(control);
    if(field.hint){const hint=document.createElement('small');hint.className='field-hint';hint.textContent=field.hint;label.append(hint)}
    form.append(label);
  }
  const actions=document.createElement('div');actions.className='form-actions dialog-actions';
  if(options.footnote){const note=document.createElement('p');note.className='dialog-footnote';note.textContent=options.footnote;actions.append(note)}
  const cancel=document.createElement('button');cancel.type='button';cancel.className='secondary';cancel.textContent=options.cancelLabel||'Cancelar';
  const submit=document.createElement('button');submit.type='submit';submit.textContent=submitLabel;actions.append(cancel,submit);form.append(actions);card.append(form);modal.append(card);
  return new Promise(resolve=>{
    let settled=false;
    let backdropHandler:(event:MouseEvent)=>void;
    const finish=(value:Record<string,string>|null)=>{if(settled)return;settled=true;modal.removeEventListener('click',backdropHandler);modal.hidden=true;delete modal.dataset.layout;resolve(value)};
    close.addEventListener('click',()=>finish(null));cancel.addEventListener('click',()=>finish(null));
    backdropHandler=event=>{if(event.target===modal)finish(null)};
    modal.addEventListener('click',backdropHandler);
    form.addEventListener('submit',event=>{event.preventDefault();for(const field of fields.filter(item=>item.type==='date')){const value=controls[field.name].value;if(value&&!/^\d{4}-\d{2}-\d{2}$/.test(value)){controls[field.name].setCustomValidity('Use el formato AAAA-MM-DD');controls[field.name].reportValidity();return}controls[field.name].setCustomValidity('');if(value){const [year,month,day]=value.split('-').map(Number);const date=new Date(Date.UTC(year,month-1,day));if(date.getUTCFullYear()!==year||date.getUTCMonth()!==month-1||date.getUTCDate()!==day){controls[field.name].setCustomValidity('Introduzca una fecha válida');controls[field.name].reportValidity();return}}}const values:Record<string,string>={};for(const [name,control] of Object.entries(controls))values[name]=control.value;for(const [name,group] of Object.entries(choiceGroups))values[name]=(group.querySelector('input:checked') as HTMLInputElement|null)?.value||'';finish(values)});
    (form.querySelector('input:checked,select,input,textarea') as HTMLElement|null)?.focus();
  });
}

// message: texto simple o líneas con partes en negrita (UI-18b).
function showConfirmDialog(title:string,message:string|Segment[][],confirmLabel='Confirmar',danger=false,options:{note?:string;cancelLabel?:string}={}):Promise<boolean>{
  const modal=document.querySelector('#modal') as HTMLElement;
  modal.replaceChildren();modal.hidden=false;delete modal.dataset.layout;
  const card=document.createElement('section');card.className='modal-card confirm-dialog';card.setAttribute('role','alertdialog');card.setAttribute('aria-modal','true');
  const {heading,close}=dialogHeading(title);
  const body=document.createElement('div');
  if(typeof message==='string'){const text=document.createElement('p');text.textContent=message;body.append(text)}
  else for(const line of message){const text=document.createElement('p');text.className='confirm-line';appendSegments(text,line);body.append(text)}
  if(options.note){const note=document.createElement('p');note.className='confirm-note';note.textContent=options.note;body.append(note)}
  const actions=document.createElement('div');actions.className='form-actions dialog-actions';
  const cancel=document.createElement('button');cancel.type='button';cancel.className='secondary';cancel.textContent=options.cancelLabel||'Cancelar';
  const confirm=document.createElement('button');confirm.type='button';confirm.textContent=confirmLabel;if(danger)confirm.className='danger';actions.append(cancel,confirm);card.append(heading,body,actions);modal.append(card);
  return new Promise(resolve=>{let settled=false;let backdropHandler:(event:MouseEvent)=>void;const finish=(value:boolean)=>{if(settled)return;settled=true;modal.removeEventListener('click',backdropHandler);modal.hidden=true;resolve(value)};close.addEventListener('click',()=>finish(false));cancel.addEventListener('click',()=>finish(false));confirm.addEventListener('click',()=>finish(true));backdropHandler=event=>{if(event.target===modal)finish(false)};modal.addEventListener('click',backdropHandler);confirm.focus()});
}

function money(value: any, currency = 'EUR') {
  return new Intl.NumberFormat('es-ES', { style: 'currency', currency }).format(Number(value || 0));
}

function statusTone(value: unknown): string {
  const status=String(value||'').toLowerCase();
  // Colores de los bocetos v2: «pendiente» en ámbar, «en aprobación» en violeta y solo lo que falla o vence en rojo.
  if(['pendiente_aprobacion','en_aprobacion','disputa'].some(term=>status.includes(term))) return 'status-review';
  if(['vencida','rechazada','fallido','fallida','fallo_envio','cobro_excesivo','incobrable','baja_solicitada','baja_efectiva','desactivado','inactivo'].some(term=>status.includes(term))) return 'status-danger';
  if(['pendiente','parcial','revision','pausado','pausada'].some(term=>status.includes(term))) return 'status-warning';
  if(['pagada','aprobada','emitida','completada','activo','cerrada','enviado','enviada','conciliado','ejecutada'].some(term=>status.includes(term))) return 'status-good';
  return '';
}

async function loadDashboard() {
  const role=(document.querySelector('#roleSelect') as HTMLSelectElement)?.value;
  const [data,workboard,report,notices]=await Promise.all([api('/api/dashboard'),api('/api/workboard'),api('/api/reports'),api('/api/notifications').catch(()=>[])]) as [JsonRecord,JsonRecord,JsonRecord,JsonRecord[]];
  const kpis = data.kpis;
  const recurring=data.procesos?.find((process:JsonRecord)=>process.tipo==='facturacion_recurrente');
  const backup=data.procesos?.find((process:JsonRecord)=>process.tipo==='copia_seguridad'||process.tipo==='carga_datos_demo');
  const recentProcesses=(data.procesos||[]).slice(0,8);
  const today=new Date();
  const monthStart=new Date(today.getFullYear(),today.getMonth(),1).toISOString().slice(0,10);
  const todayValue=today.toISOString().slice(0,10);
  const goals=role==='operativo'?{goals:[],totals:{}}:await api('/api/goals') as JsonRecord;
  const efficiency=role==='superadministrador'?await api('/api/efficiency') as JsonRecord:null;
  const packages=role==='operativo'?[]:await api('/api/accounting-packages') as JsonRecord[];
  const alertCount=Object.values(workboard.alerts||{}).reduce((sum:number,items:any)=>sum+(Array.isArray(items)?items.length:0),0);
  const goal=goals.goals?.find((item:JsonRecord)=>item.tipo_periodo==='mensual'&&item.periodo===todayValue.slice(0,7));
  document.querySelector('#dashboard')!.innerHTML = `
    <div class="kpi-grid">
      <article class="kpi"><span>Facturado</span><strong>${money(kpis.facturado)}</strong></article>
      <article class="kpi"><span>Cobrado</span><strong>${money(kpis.cobrado)}</strong></article>
      <article class="kpi"><span>Pendiente</span><strong>${money(kpis.pendiente)}</strong></article>
      <article class="kpi ${Number(kpis.vencido)>0?'warning':''}"><span>Vencido</span><strong class="${Number(kpis.vencido)>0?'text-danger':''}">${money(kpis.vencido)}</strong></article>
    </div>
    <div class="panel-grid">
      <article class="panel"><div class="panel-head"><div><p class="eyebrow">Trabajo diario · ${alertCount} pendientes</p><h2>Bandeja de trabajo</h2></div></div>
        <div class="workboard-list">${Object.entries(workboard.alerts||{}).map(([kind,items]:[string,any])=>items.map((item:JsonRecord)=>`<div><span><strong>${kind==='overdue'?'Factura vencida':kind==='failed'?'Fallo de envío':kind==='debt'?'Deuda sobre umbral':kind==='incidents'?'Incidencia abierta':kind==='stale'?'Revisión atrasada':'Solicitud pendiente'}</strong><small>${item.razon_social||item.numero_factura||item.descripcion||item.motivo||'Revisión requerida'}${item.numero_factura?' · '+item.numero_factura:''}</small></span><span class="status ${kind==='overdue'||kind==='failed'||kind==='debt'||kind==='stale'?'status-danger':kind==='incidents'?'status-warning':'status-review'}">${kind==='overdue'?'Vencida':kind==='failed'?'Error':kind==='debt'?'Umbral':kind==='incidents'?'Incidencia':kind==='stale'?'Atrasada':'Aprobación'}</span>${kind==='overdue'||kind==='failed'?`<button class="icon-action" data-open-invoice="${item.id}">Abrir</button>`:kind==='debt'?`<button class="icon-action" data-open-client="${item.id}">Abrir</button>`:`<button class="icon-action" data-work-tab="${kind==='incidents'?'incidents':'approvals'}">Abrir</button>`}</div>`).join('')).join('')||'<p class="muted">Sin tareas pendientes.</p>'}</div>
      </article>
      <article class="panel"><div class="panel-head"><div><p class="eyebrow">Avisos · ${notices.filter(n=>n.estado==='nueva').length} sin leer</p><h2>Avisos</h2></div></div>
        <div class="notice-list">${notices.map(n=>`<div class="notice${n.estado==='nueva'?' unread':''}"><div><strong>${n.titulo}</strong><p>${n.mensaje}</p><small>${new Date(n.fecha).toLocaleString('es-ES',{dateStyle:'short',timeStyle:'short'})}${n.prioridad==='alta'?' · <span class="text-danger">Prioridad alta</span>':''}</small></div><div class="notice-actions">${n.factura_id?`<button class="icon-action" data-open-invoice="${n.factura_id}">Abrir</button>`:n.cliente_id?`<button class="icon-action" data-open-client="${n.cliente_id}">Abrir</button>`:''}${n.estado==='nueva'?`<button class="link-button" data-notice="${n.id}:read">Marcar leído</button>`:''}<button class="link-button" data-notice="${n.id}:resolve">Resuelto</button></div></div>`).join('')||'<p class="muted">No tienes avisos.</p>'}</div>
      </article>
      <details class="panel fold-panel"><summary><span><p class="eyebrow">Informes · ${report.rows.length} facturas</p><h2>Facturación y cobros</h2><small>Facturado ${money(report.summary.facturado)} · Cobrado ${money(report.summary.cobrado)}</small></span></summary><div class="section-actions fold-actions"><button id="exportReport" class="secondary">Exportar CSV</button><button id="exportReportPdf" class="secondary">PDF</button></div>
        <form id="reportFilter" class="form-grid"><label>Desde<input id="reportFrom" type="date" value="${monthStart}"></label><label>Hasta<input id="reportTo" type="date" value="${todayValue}"></label><div class="form-actions"><button type="submit">Aplicar filtros</button></div></form>
        <p class="muted">Total facturado ${money(report.summary.facturado)} · Cobrado ${money(report.summary.cobrado)} · Incidencias de envío ${report.summary.fallidas}</p>
        <div class="table-wrap"><table class="mobile-table"><thead><tr><th>Fecha</th><th>Factura</th><th>Cliente</th><th>Estado</th><th>Total</th></tr></thead><tbody id="reportRows">${report.rows.slice(0,20).map((row:JsonRecord)=>`<tr><td data-label="Fecha">${row.fecha_emision||'-'}</td><td data-label="Factura">${row.numero_factura||'Borrador'}</td><td data-label="Cliente">${row.razon_social}</td><td data-label="Estado">${row.estado_cobro||row.estado_documental}</td><td data-label="Total">${money(row.total,row.moneda)}</td></tr>`).join('')||'<tr><td colspan="5">No hay datos para el periodo.</td></tr>'}</tbody></table></div>
      </details>
      ${role!=='operativo'?`<article class="panel"><div class="panel-head"><div><p class="eyebrow">Objetivos del mes</p><h2>Facturación y cobro</h2></div></div>${[['Facturado',goals.totals.facturado,goal?.importe_objetivo_facturado],['Cobrado',goals.totals.cobrado,goal?.importe_objetivo_cobrado]].map(([label,value,target])=>{const pct=Number(target)>0?Math.min(100,Math.round(Number(value)/Number(target)*100)):0;return `<div class="goal-row"><div><span>${label}</span><span><strong>${pct} %</strong> de ${money(target)}</span></div><div class="goal-bar" role="progressbar" aria-label="${label}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct}"><span style="width:${pct}%"></span></div></div>`}).join('')}<details class="goal-edit"><summary>Cambiar objetivos</summary><form id="goalForm" class="form-grid"><label>Objetivo facturado<input name="billed" type="number" min="0" step="0.01" value="${goal?.importe_objetivo_facturado||0}" required></label><label>Objetivo cobrado<input name="collected" type="number" min="0" step="0.01" value="${goal?.importe_objetivo_cobrado||0}" required></label><div class="form-actions"><button type="submit">Guardar objetivos</button></div></form></details></article>
      <details class="panel fold-panel"><summary><span><p class="eyebrow">Gestoría</p><h2>Paquetes contables</h2><small>${packages.length} paquete${packages.length===1?'':'s'} generado${packages.length===1?'':'s'}</small></span></summary><form id="packageForm" class="form-grid"><label>Desde<input name="from" type="date" value="${monthStart}" required></label><label>Hasta<input name="to" type="date" value="${todayValue}" required></label><div class="form-actions"><button type="submit">Generar CSV del periodo</button></div></form><div class="assignment-list">${packages.map((item:JsonRecord)=>`<div><span>${item.periodo_inicio} a ${item.periodo_fin}<small>Versión ${item.version} · ${item.numero_facturas} facturas · ${money(item.total_facturado)}</small></span><a class="button-link" href="/api/accounting-packages/${item.id}.csv">Descargar CSV</a></div>`).join('')||'<p class="muted">Todavía no hay paquetes.</p>'}</div></details>`:''}
      ${efficiency?`<details class="panel fold-panel"><summary><span><p class="eyebrow">Superadministración</p><h2>Eficiencia operativa</h2><small>${efficiency.processes.fallidas} tareas fallidas · ${efficiency.incidents.abiertas} incidencias abiertas</small></span></summary><div class="task-list"><div><span>Tareas completadas / total</span><strong>${efficiency.processes.completadas} / ${efficiency.processes.total}</strong></div><div><span>Tareas fallidas</span><strong>${efficiency.processes.fallidas}</strong></div><div><span>Facturas emitidas</span><strong>${efficiency.invoices.emitidas}</strong></div><div><span>Envíos fallidos</span><strong>${efficiency.invoices.envios_fallidos}</strong></div><div><span>Deuda vencida</span><strong>${money(efficiency.invoices.deuda_vencida)}</strong></div><div><span>Incidencias abiertas</span><strong>${efficiency.incidents.abiertas}</strong></div></div></details>`:''}
    </div>`;
  document.querySelectorAll('[data-work-tab]').forEach(button=>button.addEventListener('click',()=>activateTab(button.getAttribute('data-work-tab')||'dashboard')));
  document.querySelectorAll('#dashboard [data-open-invoice]').forEach(button=>button.addEventListener('click',()=>openInvoiceById(String(button.getAttribute('data-open-invoice')))));
  document.querySelectorAll('#dashboard [data-open-client]').forEach(button=>button.addEventListener('click',()=>openClientById(String(button.getAttribute('data-open-client')))));
  document.querySelectorAll('[data-notice]').forEach(button=>button.addEventListener('click',async()=>{
    const [id,action]=String(button.getAttribute('data-notice')).split(':');
    try{await api(`/api/notifications/${id}/${action}`,{method:'POST',body:'{}'});await loadDashboard()}catch(error){toast((error as Error).message)}
  }));
  document.querySelector('#reportFilter')?.addEventListener('submit',async event=>{event.preventDefault();try{const from=(document.querySelector('#reportFrom') as HTMLInputElement).value,to=(document.querySelector('#reportTo') as HTMLInputElement).value;const filtered=await api(`/api/reports?from=${from}&to=${to}`) as JsonRecord;const tbody=document.querySelector('#reportRows');if(tbody)tbody.innerHTML=filtered.rows.map((row:JsonRecord)=>`<tr><td data-label="Fecha">${row.fecha_emision||'-'}</td><td data-label="Factura">${row.numero_factura||'Borrador'}</td><td data-label="Cliente">${row.razon_social}</td><td data-label="Estado">${row.estado_cobro||row.estado_documental}</td><td data-label="Total">${money(row.total,row.moneda)}</td></tr>`).join('')||'<tr><td colspan="5">No hay datos para el periodo.</td></tr>';toast(`Informe: ${filtered.rows.length} facturas`)}catch(error){toast((error as Error).message)}});
  document.querySelector('#exportReport')?.addEventListener('click',()=>{const from=(document.querySelector('#reportFrom') as HTMLInputElement).value,to=(document.querySelector('#reportTo') as HTMLInputElement).value;openAuthenticated(`/api/reports/export.csv?from=${from}&to=${to}`)});
  document.querySelector('#exportReportPdf')?.addEventListener('click',()=>{const from=(document.querySelector('#reportFrom') as HTMLInputElement).value,to=(document.querySelector('#reportTo') as HTMLInputElement).value;openAuthenticated(`/api/reports/export.pdf?from=${from}&to=${to}`)});
  document.querySelector('#goalForm')?.addEventListener('submit',async event=>{event.preventDefault();const form=new FormData(event.target as HTMLFormElement);try{await api('/api/goals',{method:'PUT',body:JSON.stringify({type:'mensual',period:todayValue.slice(0,7),billed:Number(form.get('billed')),collected:Number(form.get('collected'))})});toast('Objetivos guardados');await loadDashboard()}catch(error){toast((error as Error).message)}});
  document.querySelector('#packageForm')?.addEventListener('submit',async event=>{event.preventDefault();const form=new FormData(event.target as HTMLFormElement);try{const item=await api('/api/accounting-packages',{method:'POST',body:JSON.stringify({from:form.get('from'),to:form.get('to')})}) as JsonRecord;toast(`Paquete CSV v${item.version} generado`);openAuthenticated(`/api/accounting-packages/${item.id}.csv`);await loadDashboard()}catch(error){toast((error as Error).message)}});
}

const CLIENT_GROUPS=[
  {id:'deuda',label:'Con deuda',color:'#c62828'},{id:'corriente',label:'Al corriente',color:'#1f8a4c'},
  {id:'pausados',label:'Pausados',color:'#d98a00'},{id:'activacion',label:'Pendientes de activación',color:'#2f7de1'},
  {id:'baja',label:'De baja',color:'#5b6b82'}
];
const clientGroupsOpen=new Set<string>(['deuda']);
const clientGroupLimit:Record<string,number>={};

// Favoritos y consultados recientemente (FR-71, CU-02): se guardan en este navegador para cada usuario, como las búsquedas guardadas.
const clientPrefKey=(kind:'favoritos'|'recientes')=>`turbineClientes${kind==='favoritos'?'Favoritos':'Recientes'}:${activeUserId}`;
function readClientPref(kind:'favoritos'|'recientes'):string[]{try{return JSON.parse(localStorage.getItem(clientPrefKey(kind))||'[]') as string[]}catch{return []}}
function writeClientPref(kind:'favoritos'|'recientes',ids:string[]){try{localStorage.setItem(clientPrefKey(kind),JSON.stringify(ids))}catch{}}

async function loadClients() {
  const role=(document.querySelector('#roleSelect') as HTMLSelectElement)?.value;
  const requests=[api('/api/clients') as Promise<JsonRecord[]>];
  if(role==='administrador'||role==='superadministrador') {
    requests.push(api('/api/users') as Promise<JsonRecord[]>,api('/api/assignments') as Promise<JsonRecord[]>,api('/api/delegations') as Promise<JsonRecord[]>);
  }
  const results=await Promise.all(requests);
  const clients=results[0];
  const users=(results[1]||[]) as JsonRecord[];
  const assignments=(results[2]||[]) as JsonRecord[];
  const delegations=(results[3]||[]) as JsonRecord[];
  // Clientes agrupados por situación en grupos plegables (12/12/2026): primero los que tienen deuda, que es lo que hay que atender.
  const clientRow=(c:JsonRecord)=>`<tr data-client-id="${c.id}" class="clickable-row"><td data-label="Empresa"><strong>${c.razon_social}</strong><small>${c.pais} · ${c.moneda}</small></td><td data-label="NIF">${c.identificador_fiscal}</td><td data-label="Contacto">${c.contacto_nombre||'Sin contacto'}<small>${c.contacto_email||''}</small></td><td data-label="Estado"><span class="status ${statusTone(c.estado_cliente)}">${c.estado_cliente}</span></td><td data-label="Saldo pendiente" class="${Number(c.saldo_pendiente)>0?'text-danger':''}">${money(c.saldo_pendiente,c.moneda)}</td></tr>`;
  const clientGroupOf=(c:JsonRecord)=>{
    if(Number(c.saldo_pendiente)>0) return 'deuda';
    const estado=String(c.estado_cliente||'');
    if(estado.startsWith('baja')) return 'baja';
    if(estado==='pausado') return 'pausados';
    if(estado==='pendiente_activacion'||estado==='sin_relacion') return 'activacion';
    return 'corriente';
  };
  const clientGroupsHtml=CLIENT_GROUPS.map(g=>{
    const items=clients.filter(c=>clientGroupOf(c)===g.id), open=clientGroupsOpen.has(g.id)&&items.length>0, shown=clientGroupLimit[g.id]||10;
    return `<section class="invoice-group${open?' open':''}"><button type="button" class="invoice-group-head" data-toggle-cgroup="${g.id}" aria-expanded="${open}" ${items.length?'':'disabled'}><span class="group-dot" style="background:${g.color}"></span><strong>${g.label}</strong><span class="group-count">${items.length}</span><span class="group-chevron" aria-hidden="true">${open?'▴':'▾'}</span></button>
      ${open?`<div class="table-wrap"><table class="mobile-table"><thead><tr><th>Empresa</th><th>NIF</th><th>Contacto</th><th>Estado</th><th>Saldo pendiente</th></tr></thead><tbody>${items.slice(0,shown).map(clientRow).join('')}</tbody></table></div>${items.length>shown?`<button type="button" class="link-button" data-more-cgroup="${g.id}">Ver más (${items.length-shown} más)</button>`:''}`:''}</section>`;
  }).join('');
  document.querySelector('#clients')!.innerHTML = `
    <div class="section-head"><div><p class="eyebrow">${role==='operativo'?'Clientes':'Cartera'}</p><h2>${role==='operativo'?'Mi cartera':'Clientes'}</h2></div><div class="section-actions">${role==='administrador'||role==='superadministrador'?'<button class="secondary" id="manageDelegations">Delegaciones</button>':''}<button id="newClient">Nuevo cliente</button></div></div>
    ${role==='operativo'&&clients.length?`<p class="scope-note">Ves solo ${clients.length===1?'<strong>el cliente asignado o delegado a ti</strong>':`los <strong>${clients.length} clientes asignados o delegados a ti</strong>`}. Para ver otros, pide una delegación a un administrador.</p>`:''}
    ${(()=>{const byId=new Map(clients.map(c=>[String(c.id),c]));const favs=readClientPref('favoritos').filter(id=>byId.has(id));const recent=readClientPref('recientes').filter(id=>byId.has(id)&&!favs.includes(id));
      const chip=(id:string,fav:boolean)=>`<button type="button" class="chip-button" data-client-id="${id}">${fav?'★ ':''}${byId.get(id)!.razon_social}</button>`;
      return favs.length||recent.length?`<div class="panel quick-clients">${favs.length?`<div><p class="eyebrow">Favoritos</p><div class="quick-list">${favs.map(id=>chip(id,true)).join('')}</div></div>`:''}${recent.length?`<div><p class="eyebrow">Consultados recientemente</p><div class="quick-list">${recent.map(id=>chip(id,false)).join('')}</div></div>`:''}</div>`:''})()}
    <div class="panel invoice-groups"><div class="panel-head"><h2>Clientes por situación</h2><small>${clients.length} clientes</small></div>${clients.length?clientGroupsHtml:'<div class="empty">Aún no tienes clientes asignados.</div>'}</div>`;
  document.querySelectorAll('[data-toggle-cgroup]').forEach(el=>el.addEventListener('click',()=>{const id=String(el.getAttribute('data-toggle-cgroup'));if(clientGroupsOpen.has(id))clientGroupsOpen.delete(id);else clientGroupsOpen.add(id);loadClients()}));
  document.querySelectorAll('[data-more-cgroup]').forEach(el=>el.addEventListener('click',()=>{const id=String(el.getAttribute('data-more-cgroup'));clientGroupLimit[id]=(clientGroupLimit[id]||10)+10;loadClients()}));
  document.querySelector('#newClient')?.addEventListener('click', showClientModal);
  document.querySelector('#manageDelegations')?.addEventListener('click',()=>showDelegationModal(users,delegations));
  document.querySelectorAll('[data-client-id]').forEach(row=>row.addEventListener('click',()=>{
    const client=clients.find(c=>String(c.id)===(row as HTMLElement).dataset.clientId);
    if(client) showClientDetail(client,users,assignments);
  }));
}

async function showClientDetail(client:JsonRecord,users:JsonRecord[]=[],assignments:JsonRecord[]=[]) {
  const role=(document.querySelector('#roleSelect') as HTMLSelectElement)?.value;
  const assigned=assignments.filter(a=>String(a.cliente_id)==String(client.id));
  const estadoCli=String(client.estado_cliente||'').toLowerCase();
  let commercial:JsonRecord[]=[];
  try{commercial=await api(`/api/clients/${client.id}/commercial`) as JsonRecord[];}catch(error){toast((error as Error).message)}
  let contacts:JsonRecord[]=[];
  try{contacts=await api(`/api/clients/${client.id}/contacts`) as JsonRecord[];}catch(error){toast((error as Error).message)}
  let clientInvoices:JsonRecord[]=[];
  try{clientInvoices=(await api('/api/invoices') as JsonRecord[]).filter(i=>String(i.cliente_id)===String(client.id));}catch(error){toast((error as Error).message)}
  const isAdmin=role==='administrador'||role==='superadministrador';
  writeClientPref('recientes',[String(client.id),...readClientPref('recientes').filter(id=>id!==String(client.id))].slice(0,5));
  const isFav=readClientPref('favoritos').includes(String(client.id));
  // UI-04 con la estructura del boceto (14/12/2026): cabecera, tarjetas a la izquierda y saldo, acciones y zona de riesgo a la derecha.
  const ESTADOS_CLIENTE:Record<string,string>={activo:'Activo',pausado:'Pausado',pendiente_activacion:'Pendiente de activación',baja_solicitada:'Baja solicitada',baja_efectiva:'De baja',sin_relacion:'Sin relación comercial'};
  const rel=commercial[0];
  const responsable=rel?.responsable_nombre||assigned.map(a=>a.usuario_nombre).join(', ')||'';
  const pendientes=clientInvoices.filter(i=>i.estado_documental==='emitida'&&['pendiente','vencida','parcialmente_conciliada'].includes(String(i.estado_cobro))).length;
  const saldo=Number(client.saldo_pendiente)||0;
  const canManage=role==='administrador'||role==='superadministrador'||role==='operativo';
  const accion=(act:string,id:string,titulo:string,desc:string,extra='')=>`<button type="button" class="action-row" data-act="${act}" id="${id}"${extra}><span><strong>${titulo}</strong><small>${desc}</small></span><span class="action-chevron" aria-hidden="true">›</span></button>`;
  const suscripcion=estadoCli==='pausado'
    ?accion('reactivate','reactivateSubscription','Reactivar suscripción','Vuelve a generar las facturas recurrentes')
    :accion('pause','pauseSubscription','Pausar suscripción',estadoCli==='activo'?'Deja de generar facturas recurrentes':'Solo se puede pausar una suscripción activa',estadoCli==='activo'?'':' disabled');
  const bajaBloqueada=estadoCli.startsWith('baja')||estadoCli==='sin_relacion';
  const invoiceTable=clientInvoices.slice(0,6).map(i=>{const estado=i.estado_documental==='emitida'?i.estado_cobro:i.estado_documental;return `<tr data-client-invoice="${i.id}" class="clickable-row"><td><strong>${i.numero_factura||'Borrador'}</strong></td><td>${i.fecha_emision?new Date(i.fecha_emision).toLocaleDateString('es-ES'):'—'}</td><td><span class="status ${statusTone(estado)}">${String(estado).replace(/_/g,' ')}</span></td><td class="num">${money(i.total,i.moneda)}</td></tr>`}).join('');
  const contactRows=contacts.map(c=>`<tr><td><strong>${c.nombre}</strong></td><td>${[c.email,c.telefono].filter(Boolean).join(' · ')||'—'}</td><td>${c.es_facturacion?'<span class="status status-info">Facturación</span>':'<span class="muted">Contacto</span>'}</td></tr>`).join('');
  const modal=document.querySelector('#modal') as HTMLElement;
  modal.hidden=false;delete modal.dataset.layout;
  modal.innerHTML=`<div class="modal-card client-sheet">
    <p class="sheet-crumb"><button type="button" class="link-button" data-close><span class="crumb-back" aria-hidden="true">← </span>Clientes</button><span class="crumb-rest"> / ${client.razon_social}</span><strong class="crumb-title">${client.razon_social}</strong></p>
    <header class="sheet-head"><div class="sheet-title"><h2><span class="sheet-name">${client.razon_social}</span> <span class="status ${statusTone(estadoCli)}">${ESTADOS_CLIENTE[estadoCli]||estadoCli||'—'}</span></h2><p>${client.identificador_fiscal} · ${client.pais} · ${client.moneda}${responsable?` · Responsable: ${responsable}`:''}</p></div>
      <div class="sheet-head-actions"><button type="button" class="fav-toggle${isFav?' on':''}" id="toggleFavorite" aria-pressed="${isFav}" title="${isFav?'Quitar de favoritos':'Marcar como favorito'}">${isFav?'★ Favorito':'☆ Favorito'}</button><button type="button" class="secondary" id="clientNewInvoice">+ Nueva factura</button>${canManage?'<button type="button" data-act="commercial" id="manageCommercial">Gestionar relación</button>':''}<button type="button" class="icon-btn" data-close aria-label="Cerrar">×</button></div></header>
    <div class="sheet-grid"><div class="sheet-main">
      <section class="sheet-card sc-datos fold is-folded"><div class="sheet-card-head"><h3>Datos de facturación</h3><span class="fold-chevron" aria-hidden="true">⌄</span></div><dl class="sheet-fields"><div><dt>Identificación fiscal</dt><dd>${client.identificador_fiscal}</dd></div><div><dt>País / moneda</dt><dd>${client.pais} · ${client.moneda}</dd></div><div><dt>Dirección</dt><dd>${client.direccion||'No registrada'}</dd></div><div><dt>Contacto de facturación</dt><dd>${client.contacto_nombre||'Sin contacto'}${client.contacto_email?` · ${client.contacto_email}`:''}</dd></div></dl></section>
      <section class="sheet-card sc-contactos fold is-folded"><div class="sheet-card-head"><h3>Contactos <small>${contacts.length}</small></h3><span class="head-tools"><button type="button" class="link-button" data-act="contacts">Gestionar</button><span class="fold-chevron" aria-hidden="true">⌄</span></span></div>${contacts.length?`<div class="table-wrap"><table class="sheet-table"><thead><tr><th>Nombre</th><th>Correo / teléfono</th><th>Uso</th></tr></thead><tbody>${contactRows}</tbody></table></div>`:'<p class="muted">Sin contactos registrados.</p>'}</section>
      <section class="sheet-card sc-relacion fold is-folded"><div class="sheet-card-head"><h3>Relación comercial</h3><span class="head-tools">${canManage?'<button type="button" class="link-button" data-act="commercial">Gestionar</button>':''}<span class="fold-chevron" aria-hidden="true">⌄</span></span></div>${rel?`<dl class="sheet-fields"><div><dt>Plan</dt><dd>${rel.plan}</dd></div><div><dt>Cuota</dt><dd>${money(rel.tarifa_mensual,client.moneda)}/mes</dd></div><div><dt>Inicio</dt><dd>${new Date(rel.fecha_inicio).toLocaleDateString('es-ES')}</dd></div><div><dt>Condiciones de pago</dt><dd>${rel.condiciones_pago||'—'}</dd></div></dl>`:'<p class="muted">El cliente aún no tiene relación comercial.</p>'}</section>
      <section class="sheet-card sc-facturas fold"><div class="sheet-card-head"><h3>Facturas del cliente <small>${clientInvoices.length}</small></h3><span class="head-tools">${clientInvoices.length?'<button type="button" class="link-button" id="clientAllInvoices">Ver todas</button>':''}<span class="fold-chevron" aria-hidden="true">⌄</span></span></div>${clientInvoices.length?`<div class="table-wrap"><table class="sheet-table"><thead><tr><th>Factura</th><th>Emisión</th><th>Estado</th><th class="num">Total</th></tr></thead><tbody>${invoiceTable}</tbody></table></div>`:'<p class="muted">Este cliente aún no tiene facturas.</p>'}</section>
    </div><div class="sheet-side">
      <section class="sheet-card sc-saldo${saldo>0?' debt':''}"><div class="sheet-card-head"><span>Saldo pendiente</span>${saldo>0?'<span class="status status-warning">Pendiente</span>':'<span class="status status-good">Al corriente</span>'}</div><strong class="sheet-balance">${money(saldo,client.moneda)}</strong><small>${pendientes?`${pendientes} ${pendientes===1?'factura pendiente':'facturas pendientes'} de cobro`:'Sin facturas pendientes de cobro'}</small></section>
      <div class="sheet-mobile-actions">${canManage?'<button type="button" data-proxy="manageCommercial">Gestionar relación</button>':''}<button type="button" class="secondary" data-proxy="clientNewInvoice">Nueva factura</button></div>
      <section class="sheet-card sc-acciones fold is-folded"><div class="sheet-card-head"><h3>Acciones</h3><span class="fold-chevron" aria-hidden="true">⌄</span></div><div class="action-list">
        ${isAdmin?accion('assign','assignClient','Gestionar asignación',responsable?`Responsable: ${responsable} · pedir reasignación`:'Sin responsable · asignar'):''}
        ${accion('contacts','manageContacts','Gestionar contactos','Personas de facturación y avisos')}
        ${accion('incident','clientNewIncident','Nueva incidencia','Registrar un problema del cliente')}
        ${isAdmin?accion('history','clientHistory','Historial','Cambios, facturas, cobros y comunicaciones'):''}
        ${accion('tags','manageTags','Etiquetas','Clasificar el cliente')}
        ${accion('comments','clientComments','Comentarios','Anotar el cliente')}
        ${isAdmin?accion('review','annualReview','Revisión anual','Revisar plan y condiciones'):''}
        ${suscripcion}
      </div></section>
      <section class="sheet-card sc-riesgo"><h3>Zona de riesgo</h3><p>${bajaBloqueada?(estadoCli.startsWith('baja')?'La baja ya está solicitada.':'El cliente no tiene relación comercial.'):'La baja pide confirmación.'}</p><div class="risk-actions"><button type="button" class="danger secondary" id="cancelClient"${bajaBloqueada?' disabled':''}>Solicitar baja</button>${isAdmin?'<button type="button" class="danger secondary" id="anonymizeClient">Simular anonimización</button>':''}</div></section>
    </div></div></div>`;
  // Los enlaces «Gestionar» de las tarjetas hacen lo mismo que la acción correspondiente.
  // En el móvil las tarjetas se pliegan (boceto 04 móvil): se abre o cierra pulsando su cabecera; «Facturas» empieza abierta.
  modal.querySelectorAll<HTMLElement>('.sheet-card.fold > .sheet-card-head').forEach(head=>head.addEventListener('click',event=>{if((event.target as HTMLElement).closest('button')||!window.matchMedia('(max-width:760px)').matches)return;head.parentElement?.classList.toggle('is-folded')}));
  modal.querySelectorAll<HTMLElement>('[data-proxy]').forEach(el=>el.addEventListener('click',()=>(document.getElementById(String(el.dataset.proxy)) as HTMLElement|null)?.click()));
  modal.querySelectorAll<HTMLElement>('.sheet-card-head [data-act]').forEach(el=>el.addEventListener('click',()=>(modal.querySelector(`.action-row[data-act="${el.dataset.act}"]`) as HTMLElement|null||document.querySelector('#manageCommercial') as HTMLElement)?.click()));
  modal.querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',()=>modal.hidden=true));
  document.querySelector('#assignClient')?.addEventListener('click',()=>showAssignmentModal(client,users,assignments));
  document.querySelector('#manageContacts')?.addEventListener('click',()=>showContactsModal(client,contacts));
  document.querySelector('#manageTags')?.addEventListener('click',()=>showTagsModal(client));
  document.querySelector('#clientComments')?.addEventListener('click',()=>showCommentsModal({cliente_id:client.id,razon_social:client.razon_social}));
  document.querySelector('#annualReview')?.addEventListener('click',()=>showAnnualReviewModal(client,commercial[0]||{}));
  document.querySelector('#anonymizeClient')?.addEventListener('click',()=>showAnonymizationModal(client,contacts));
  document.querySelector('#manageCommercial')?.addEventListener('click',()=>showCommercialModal(client,commercial));
  document.querySelector('#toggleFavorite')?.addEventListener('click',async()=>{const id=String(client.id);const favs=readClientPref('favoritos');writeClientPref('favoritos',favs.includes(id)?favs.filter(x=>x!==id):[id,...favs]);toast(favs.includes(id)?'Quitado de favoritos':'Añadido a favoritos');await loadClients();await showClientDetail(client,users,assignments)});
  modal.querySelectorAll('[data-client-invoice]').forEach(el=>el.addEventListener('click',()=>openInvoiceById(String(el.getAttribute('data-client-invoice')))));
  document.querySelector('#clientAllInvoices')?.addEventListener('click',async()=>{modal.hidden=true;await activateTab('invoices')});
  document.querySelector('#clientNewInvoice')?.addEventListener('click',async()=>{try{const clients=await api('/api/clients') as JsonRecord[];showInvoiceModal(clients,client.id)}catch(error){toast((error as Error).message)}});
  document.querySelector('#clientNewIncident')?.addEventListener('click',()=>showIncidentModal({cliente_id:client.id}));
  document.querySelector('#clientHistory')?.addEventListener('click',()=>showClientHistory(client,users,assignments));
  document.querySelector('#pauseSubscription')?.addEventListener('click',async()=>{const values=await showFormDialog('Pausar suscripción',[{name:'reason',label:'Motivo',type:'textarea',value:'Vacaciones comerciales',required:true},{name:'expected',label:'Fecha prevista de reactivación',type:'date'}],'Pausar');if(!values)return;try{await api(`/api/clients/${client.id}/pause`,{method:'POST',body:JSON.stringify({reason:values.reason.trim(),start:new Date().toISOString().slice(0,10),expected:values.expected||null})});toast('Suscripción pausada');await loadClients()}catch(error){toast((error as Error).message)}});
  document.querySelector('#reactivateSubscription')?.addEventListener('click',async()=>{try{await api(`/api/clients/${client.id}/reactivate`,{method:'POST',body:'{}'});toast('Suscripción reactivada');await loadClients()}catch(error){toast((error as Error).message)}});
  document.querySelector('#cancelClient')?.addEventListener('click',async()=>{const hoy=new Date().toISOString().slice(0,10);const values=await showFormDialog('Solicitar baja',[{name:'reason',label:'Motivo de la baja',type:'textarea',value:'Fin de relación comercial',required:true},{name:'date',label:'Fecha de la baja',type:'date',value:hoy,required:true,hint:'Hoy o una fecha futura. Hasta esa fecha el cliente sigue activo.'}],'Continuar');if(!values?.reason.trim())return;const fechaBaja=values.date&&values.date>hoy?values.date:hoy;if(!await showConfirmDialog('Confirmar baja',`${fechaBaja===hoy?'La baja será efectiva hoy':`La baja será efectiva el ${new Date(fechaBaja).toLocaleDateString('es-ES')}`}. Se detendrán las facturas recurrentes y se seguirán reclamando las deudas pendientes.`,'Solicitar baja',true))return;try{await api(`/api/clients/${client.id}/cancel`,{method:'POST',body:JSON.stringify({reason:values.reason.trim(),date:fechaBaja})});toast('Baja solicitada');await loadClients()}catch(error){toast((error as Error).message)}});
}

// Historial del cliente (CU-02 FA-1, FR-57): solo administración. Cambios, facturas, cobros y comunicaciones en orden cronológico.
async function showClientHistory(client:JsonRecord,users:JsonRecord[]=[],assignments:JsonRecord[]=[]) {
  let rows:JsonRecord[]=[];
  try{rows=await api(`/api/clients/${client.id}/history`) as JsonRecord[]}catch(error){toast((error as Error).message);return}
  const TIPOS:Record<string,string>={cambio:'Cambios',factura:'Facturas',cobro:'Cobros',comunicacion:'Comunicaciones',incidencia:'Incidencias'};
  const modal=document.querySelector('#modal') as HTMLElement;modal.hidden=false;
  const render=(filtro:string)=>{
    const visibles=rows.filter(r=>!filtro||r.tipo===filtro);
    const fecha=(r:JsonRecord)=>r.solo_fecha?new Date(r.fecha).toLocaleDateString('es-ES'):new Date(r.fecha).toLocaleString('es-ES',{dateStyle:'short',timeStyle:'short'});
    (modal.querySelector('#historyList') as HTMLElement).innerHTML=visibles.length?visibles.map(r=>`<li class="history-item"><span class="history-type history-${r.tipo}">${TIPOS[String(r.tipo)]||r.tipo}</span><div><p>${r.texto}</p><small>${fecha(r)}${r.usuario?` · ${r.usuario}`:''}</small></div></li>`).join(''):'<li class="muted">No hay movimientos de este tipo.</li>';
  };
  modal.innerHTML=`<div class="modal-card"><div class="modal-head"><div><p class="eyebrow">Historial del cliente</p><h2>${client.razon_social}</h2></div><button class="icon-btn" data-close>×</button></div>
    <div class="history-filter" role="group" aria-label="Filtrar el historial"><button type="button" class="chip-button active" data-history-filter="">Todo <small>${rows.length}</small></button>${Object.entries(TIPOS).map(([k,v])=>`<button type="button" class="chip-button" data-history-filter="${k}">${v} <small>${rows.filter(r=>r.tipo===k).length}</small></button>`).join('')}</div>
    <ol class="history-list" id="historyList"></ol>
    <div class="form-actions"><button type="button" class="secondary" id="historyBack">Volver a la ficha</button></div></div>`;
  render('');
  modal.querySelectorAll('[data-history-filter]').forEach(el=>el.addEventListener('click',()=>{modal.querySelectorAll('[data-history-filter]').forEach(b=>b.classList.toggle('active',b===el));render(String(el.getAttribute('data-history-filter')))}));
  modal.querySelector('[data-close]')?.addEventListener('click',()=>modal.hidden=true);
  modal.querySelector('#historyBack')?.addEventListener('click',()=>showClientDetail(client,users,assignments));
}

async function showTagsModal(client:JsonRecord) {
  const tags=await api(`/api/tags?client_id=${client.id}`) as JsonRecord[];
  const modal=document.querySelector('#modal') as HTMLElement;modal.hidden=false;
  modal.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>Etiquetas · ${client.razon_social}</h2><button class="icon-btn" data-close>×</button></div><form id="tagsForm"><div class="tag-list">${tags.map(tag=>`<label class="tag-option"><input type="checkbox" value="${tag.id}" ${tag.asignada?'checked':''}><span style="--tag-color:${tag.color}">${tag.nombre}</span></label>`).join('')||'<p class="muted">Aún no hay etiquetas.</p>'}</div><div class="form-actions"><button type="submit">Guardar etiquetas</button></div></form><form id="newTagForm" class="form-grid"><label>Crear etiqueta<input name="name" required maxlength="80"></label><label>Color<input name="color" type="color" value="#54756a"></label><div class="form-actions"><button class="secondary" type="submit">Añadir</button></div></form></div>`;
  modal.querySelector('[data-close]')?.addEventListener('click',()=>modal.hidden=true);
  modal.querySelector('#tagsForm')?.addEventListener('submit',async event=>{event.preventDefault();const tagIds=Array.from(modal.querySelectorAll<HTMLInputElement>('#tagsForm input[type=checkbox]:checked')).map(input=>Number(input.value));try{await api(`/api/clients/${client.id}/tags`,{method:'PUT',body:JSON.stringify({tagIds})});toast('Etiquetas actualizadas');modal.hidden=true}catch(error){toast((error as Error).message)}});
  modal.querySelector('#newTagForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);try{await api('/api/tags',{method:'POST',body:JSON.stringify({name:data.get('name'),color:data.get('color')})});await showTagsModal(client)}catch(error){toast((error as Error).message)}});
}

async function showCommentsModal(target:JsonRecord) {
  const params=target.cliente_id?`cliente_id=${target.cliente_id}`:target.factura_id?`factura_id=${target.factura_id}`:`incidencia_id=${target.incidencia_id}`;
  const comments=await api(`/api/comments?${params}`) as JsonRecord[];
  const role=(document.querySelector('#roleSelect') as HTMLSelectElement)?.value;
  const modal=document.querySelector('#modal') as HTMLElement;modal.hidden=false;
  modal.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>Comentarios internos · ${target.razon_social||target.numero_factura||'Incidencia'}</h2><button class="icon-btn" data-close>×</button></div><div class="assignment-list">${comments.map(item=>`<div><span>${item.texto}<small>${item.autor_nombre||'Usuario'} · ${new Date(item.fecha).toLocaleString('es-ES')}${item.restringido?' · Restringido':''}</small></span></div>`).join('')||'<p class="muted">Sin comentarios.</p>'}</div><form id="commentForm" class="form-grid"><label class="span-2">Nuevo comentario<textarea name="text" rows="3" required></textarea></label>${role==='administrador'||role==='superadministrador'?'<label><span>Restringido a administración</span><input name="restricted" type="checkbox"></label>':''}<div class="form-actions span-2"><button type="submit">Añadir comentario</button></div></form></div>`;
  modal.querySelector('[data-close]')?.addEventListener('click',()=>modal.hidden=true);
  modal.querySelector('#commentForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);try{await api('/api/comments',{method:'POST',body:JSON.stringify({cliente_id:target.cliente_id||null,factura_id:target.factura_id||null,incidencia_id:target.incidencia_id||null,text:data.get('text'),restricted:data.get('restricted')==='on'})});await showCommentsModal(target)}catch(error){toast((error as Error).message)}});
}

async function showAnnualReviewModal(client:JsonRecord,commercial:JsonRecord) {
  let ranges:JsonRecord[]=[];
  try{ranges=await api('/api/tariff-ranges') as JsonRecord[];}catch(error){toast((error as Error).message)}
  const modal=document.querySelector('#modal') as HTMLElement;modal.hidden=false;
  modal.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>Revisión anual · ${client.razon_social}</h2><button class="icon-btn" data-close>×</button></div><form id="annualReviewForm" class="form-grid"><p class="span-2 muted">Plan actual: ${commercial.plan||'sin relación'} · ${Number(commercial.tarifa_mensual||0).toFixed(2)} €/mes</p><label class="span-2">Plan propuesto<select name="rango_tarifa_id" required>${ranges.map(r=>`<option value="${r.id}" ${String(r.id)===String(commercial.rango_tarifa_id)?'selected':''}>${r.nombre} · ${Number(r.precio_mensual).toFixed(2)} €/mes</option>`).join('')}</select></label><label class="span-2">Decisión y motivo<textarea name="decision" rows="3" required placeholder="Mantener plan, cambiar tarifa, actualizar alcance..."></textarea></label><label class="span-2"><span>Aplicar cambios a la relación comercial</span><input name="apply" type="checkbox"></label><div class="form-actions span-2"><button type="submit">Registrar revisión</button></div></form></div>`;
  modal.querySelector('[data-close]')?.addEventListener('click',()=>modal.hidden=true);
  modal.querySelector('#annualReviewForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);try{await api(`/api/clients/${client.id}/annual-review`,{method:'POST',body:JSON.stringify({year:new Date().getFullYear(),rango_tarifa_id:Number(data.get('rango_tarifa_id')),decision:data.get('decision'),apply:data.get('apply')==='on'})});modal.hidden=true;toast('Revisión anual registrada');await loadClients()}catch(error){toast((error as Error).message)}});
}

function showAnonymizationModal(client:JsonRecord,contacts:JsonRecord[]) {
  const modal=document.querySelector('#modal') as HTMLElement;modal.hidden=false;
  modal.innerHTML=`<div class="modal-card"><div class="modal-head"><p class="eyebrow">Simulación · sin cambios en datos</p><button class="icon-btn" data-close>×</button></div><h2>Anonimización de datos personales</h2><p>Cliente: ${client.razon_social}. La simulación anonimizaría los datos de contacto permitidos y conservaría la información fiscal y contable obligatoria.</p><div class="assignment-list">${contacts.map(contact=>`<div><span>${contact.nombre}<small>${contact.email||'Sin email'} · ${contact.telefono||'Sin teléfono'}</small></span><span class="status status-warning">Vista previa</span></div>`).join('')||'<p class="muted">No hay contactos asociados.</p>'}</div><label class="confirm-check"><input id="anonymizeConfirm" type="checkbox">Confirmo que solo quiero ejecutar una simulación</label><div class="form-actions"><button id="runAnonymization" class="danger" disabled>Simular anonimización</button></div></div>`;
  modal.querySelector('[data-close]')?.addEventListener('click',()=>modal.hidden=true);
  const checkbox=modal.querySelector('#anonymizeConfirm') as HTMLInputElement;
  const button=modal.querySelector('#runAnonymization') as HTMLButtonElement;
  checkbox.addEventListener('change',()=>button.disabled=!checkbox.checked);
  button.addEventListener('click',async()=>{try{const result=await api('/api/planner/anonimizacion_demo/run',{method:'POST',body:JSON.stringify({cliente_id:client.id})}) as JsonRecord;modal.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>Simulación completada</h2><button class="icon-btn" data-close>×</button></div><p>${result.procesos?.[0]?.mensaje||'No se modificaron datos.'}</p><p class="muted">La ejecución quedó registrada en el planificador y la auditoría.</p></div>`;modal.querySelector('[data-close]')?.addEventListener('click',()=>modal.hidden=true)}catch(error){toast((error as Error).message)}});
}

async function showCommercialModal(client:JsonRecord,commercial:JsonRecord[]) {
  const current=commercial[0]||{};
  const role=(document.querySelector('#roleSelect') as HTMLSelectElement)?.value;
  let recurring:JsonRecord={};
  let preview:JsonRecord={};
  try{const data=await api(`/api/clients/${client.id}/recurring`) as JsonRecord;recurring=data.configuracion||{};preview=data.preview||{};}catch(_error){/* The recurring configuration is optional. */}
  let ranges:JsonRecord[]=[];
  try{ranges=await api('/api/tariff-ranges') as JsonRecord[];}catch(error){toast((error as Error).message)}
  const modal=document.querySelector('#modal') as HTMLElement;
  modal.hidden=false;
  modal.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>Relación comercial · ${client.razon_social}</h2><button class="icon-btn" data-close>×</button></div>
    <form id="commercialForm" class="form-grid"><label>Fecha de inicio<input name="fecha_inicio" type="date" value="${current.fecha_inicio||new Date().toISOString().slice(0,10)}" required></label><label>Plan (rango de facturación)<select name="rango_tarifa_id" required>${ranges.map(r=>`<option value="${r.id}" ${String(r.id)===String(current.rango_tarifa_id)?'selected':''}>${r.nombre} · ${Number(r.precio_mensual).toFixed(2)} €/mes</option>`).join('')}</select></label>
    <label>Condiciones de pago<input name="condiciones_pago" value="${current.condiciones_pago||'Transferencia a 30 días'}"></label>
    <p class="span-2 muted">Responsable: ${current.responsable_nombre||'sin asignar'} (se gestiona en «Gestionar asignación»). Si cambia la fecha de inicio, la relación vigente se cierra y se abre una nueva.</p>
    <div class="form-actions span-2"><button type="submit">Guardar relación</button></div></form>
    ${role==='administrador'||role==='superadministrador'?`<form id="recurringForm" class="form-grid"><label class="span-2">Importe mensual (€)<input name="importe_mensual" type="number" min="0" step="0.01" value="${recurring.importe_mensual||current.tarifa_mensual||0}" required></label><label><span>Facturación activa</span><input name="activa" type="checkbox" ${recurring.activa?'checked':''}></label><label><span>Excepción sin prorrateo</span><input name="excepcion" type="checkbox" ${recurring.excepcion_sin_prorrateo?'checked':''}></label><p class="span-2 muted">Vista previa: ${preview.prorrateado?'prorrateada':'mensual'} · ${Number(preview.total||recurring.importe_mensual||0).toFixed(2)} EUR</p><div class="form-actions span-2"><button type="submit">Guardar recurrencia</button></div></form>`:''}</div>`;
  modal.querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',()=>modal.hidden=true));
  modal.querySelector('#commercialForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);try{const result=await api(`/api/clients/${client.id}/commercial`,{method:'POST',body:JSON.stringify({fecha_inicio:data.get('fecha_inicio'),rango_tarifa_id:Number(data.get('rango_tarifa_id')),condiciones_pago:data.get('condiciones_pago')})});modal.hidden=true;toast(result.prorrateo_recomendado?'Relación guardada: se recomienda prorrateo':'Relación guardada');await loadClients()}catch(error){toast((error as Error).message)}});
  modal.querySelector('#recurringForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);try{await api(`/api/clients/${client.id}/recurring`,{method:'PUT',body:JSON.stringify({importe_mensual:Number(data.get('importe_mensual')),activa:data.get('activa')==='on',excepcion_sin_prorrateo:data.get('excepcion')==='on'})});modal.hidden=true;toast('Facturación recurrente configurada');await loadClients()}catch(error){toast((error as Error).message)}});
}

// CU-03: un cliente puede tener varios contactos; uno es el de facturación (RB-27).
async function showContactsModal(client:JsonRecord,contacts?:JsonRecord[]) {
  if(!contacts){try{contacts=await api(`/api/clients/${client.id}/contacts`) as JsonRecord[]}catch(error){toast((error as Error).message);return}}
  const list=contacts;
  const modal=document.querySelector('#modal') as HTMLElement;
  modal.hidden=false;
  modal.innerHTML=`<div class="modal-card wide"><div class="modal-head"><h2>Contactos · ${client.razon_social}</h2><button class="icon-btn" data-close>×</button></div>
    <p class="muted">Puedes tener varios contactos. Las facturas y los recordatorios van al <strong>contacto de facturación</strong>; para cambiarlo, edita otro contacto y márcalo como de facturación.</p>
    ${list.length?`<div class="assignment-list contact-list">${list.map(c=>`<div><span><strong>${c.nombre}${c.es_facturacion?' <span class="status paid">Facturación</span>':''}</strong><small>${[c.email,c.telefono].filter(Boolean).join(' · ')} · ${String(c.canal_preferido||'email').toLowerCase()==='whatsapp'?'WhatsApp':'Email'} · ${String(c.idioma||'es').toUpperCase()}</small></span><span class="contact-actions"><button class="secondary" data-edit-contact="${c.id}">Editar</button><button class="secondary danger" data-delete-contact="${c.id}"${c.es_facturacion?' disabled title="Es el contacto de facturación: marca antes otro (RB-27)"':''}>Eliminar</button></span></div>`).join('')}</div>`:'<p class="muted">No hay contactos registrados.</p>'}
    <div class="form-actions"><button type="button" class="secondary" id="backToClient">Volver a la ficha</button><button id="newContact">Nuevo contacto</button></div></div>`;
  modal.querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',()=>modal.hidden=true));
  modal.querySelector('#backToClient')?.addEventListener('click',()=>openClientById(String(client.id)));
  modal.querySelector('#newContact')?.addEventListener('click',()=>showContactForm(client,null));
  modal.querySelectorAll('[data-edit-contact]').forEach(button=>button.addEventListener('click',()=>{
    const contact=list.find(c=>String(c.id)===(button as HTMLElement).dataset.editContact);
    if(contact) showContactForm(client,contact);
  }));
  modal.querySelectorAll<HTMLButtonElement>('[data-delete-contact]').forEach(button=>button.addEventListener('click',async()=>{
    const contact=list.find(c=>String(c.id)===button.dataset.deleteContact);
    if(!contact) return;
    if(!await showConfirmDialog('¿Eliminar el contacto?',[[{b:textoPlano(contact.nombre)},' dejará de ser contacto de ',{b:textoPlano(client.razon_social)},'.']],'Eliminar',true,{cancelLabel:'Volver'})){showContactsModal(client,list);return}
    try{await api(`/api/contacts/${contact.id}`,{method:'DELETE',body:'{}'});toast('Contacto eliminado');await loadClients()}catch(error){toast((error as Error).message)}
    showContactsModal(client);
  }));
}

function showContactForm(client:JsonRecord,contact:JsonRecord|null) {
  const modal=document.querySelector('#modal') as HTMLElement;
  modal.hidden=false;
  modal.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>${contact?'Editar contacto':'Nuevo contacto'}</h2><button class="icon-btn" data-close>×</button></div>
    <form id="contactForm" class="form-grid"><label>Nombre<input name="name" value="${contact?.nombre||''}" required></label><label>Correo<input name="email" type="email" value="${contact?.email||''}"></label>
    <label>Teléfono<input name="phone" value="${contact?.telefono||''}"></label><label>Idioma<select name="language"><option value="es" ${contact?.idioma==='es'?'selected':''}>Español</option><option value="en" ${contact?.idioma==='en'?'selected':''}>English</option></select></label>
    <label>Canal<select name="channel"><option value="email" ${contact?.canal_preferido==='email'?'selected':''}>Email</option><option value="whatsapp" ${contact?.canal_preferido==='whatsapp'?'selected':''}>WhatsApp</option></select></label><label${contact?.es_facturacion?' title="Para cambiarlo, marca otro contacto como de facturación (RB-27)"':''}><span>Contacto de facturación</span><input name="billing" type="checkbox" ${contact?.es_facturacion?'checked disabled':''}></label>
    <label class="span-2"><span>Consentimiento WhatsApp</span><input name="consent" type="checkbox" ${contact?.consentimiento_whatsapp?'checked':''}></label>
    <div class="form-actions span-2"><button type="button" class="secondary" data-back>Volver</button><button type="submit">Guardar contacto</button></div></form></div>`;
  modal.querySelector('[data-back]')?.addEventListener('click',()=>showContactsModal(client));
  modal.querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',()=>modal.hidden=true));
  modal.querySelector('#contactForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);const body={name:data.get('name'),email:data.get('email'),phone:data.get('phone'),language:data.get('language'),channel:data.get('channel'),es_facturacion:data.get('billing')==='on',consentimiento_whatsapp:data.get('consent')==='on'};try{await api(contact?`/api/contacts/${contact.id}`:`/api/clients/${client.id}/contacts`,{method:contact?'PUT':'POST',body:JSON.stringify(body)});toast('Contacto guardado');await loadClients();showContactsModal(client)}catch(error){toast((error as Error).message)}});
}

const currentRole=()=>(document.querySelector('#roleSelect') as HTMLSelectElement)?.value||'';

function showAssignmentModal(client:JsonRecord,users:JsonRecord[],assignments:JsonRecord[]) {
  const operatives=users.filter(user=>user.rol==='operativo'&&user.activo);
  const assigned=assignments.filter(a=>String(a.cliente_id)==String(client.id));
  const superadmin=currentRole()==='superadministrador';
  const modal=document.querySelector('#modal') as HTMLElement;
  // Sin responsable se asigna directamente; con responsable se abre UI-19 (Solicitar reasignación).
  modal.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>Asignación · ${client.razon_social}</h2><button class="icon-btn" data-close>×</button></div>
    ${assigned.length?`<div class="assignment-list"><p class="eyebrow">Responsable actual</p>${assigned.map(a=>`<div><span>${a.usuario_nombre}</span><button class="secondary" data-unassign="${a.usuario_id}">Desasignar</button></div>`).join('')}</div>
    <div class="form-actions"><button id="openReassign">${superadmin?'Reasignar':'Solicitar reasignación'}</button></div>`
    :`<form id="assignmentForm" class="form-grid"><label class="span-2">Usuario operativo<select name="usuario_id">${operatives.map(u=>`<option value="${u.id}">${u.nombre}</option>`).join('')}</select></label>
    <div class="form-actions span-2"><button type="submit">Asignar</button></div></form>`}</div>`;
  modal.hidden=false;
  modal.querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',()=>modal.hidden=true));
  modal.querySelector('#openReassign')?.addEventListener('click',()=>showReassignDialog(users,assigned.length===1?{id:Number(assigned[0].usuario_id),nombre:String(assigned[0].usuario_nombre)}:null,client,'Clientes'));
  modal.querySelector('#assignmentForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);try{await api(`/api/clients/${client.id}/assignment`,{method:'PUT',body:JSON.stringify({usuario_id:Number(data.get('usuario_id')),motivo:''})});toast('Cliente asignado');modal.hidden=true;await loadClients()}catch(error){toast((error as Error).message)}});
  modal.querySelectorAll('[data-unassign]').forEach(button=>button.addEventListener('click',async()=>{try{await api(`/api/clients/${client.id}/assignment/${button.getAttribute('data-unassign')}`,{method:'DELETE'});toast('Asignación eliminada');modal.hidden=true;await loadClients()}catch(error){toast((error as Error).message)}}));
}

// UI-19 (CU-50 FA-1; Q-10, Q-11, RB-41): pedir que un cliente o toda una cartera pase a otro Usuario operativo.
// Un Administrador la deja pendiente de aprobación; el Superadministrador la aplica directamente.
async function showReassignDialog(users:JsonRecord[],from:{id:number;nombre:string}|null,client:JsonRecord|null,eyebrow:string){
  const superadmin=currentRole()==='superadministrador';
  const count=Number(users.find(u=>from&&Number(u.id)===from.id)?.clientes_asignados||0);
  const targets=users.filter(u=>u.rol==='operativo'&&u.activo&&Number(u.id)!==from?.id);
  if(!targets.length){toast('No hay otro Usuario operativo activo al que pasar los clientes');return}
  const scope:DialogOption[]=[];
  if(client)scope.push({value:'elegidos',label:'Los elegidos',chip:String(client.razon_social)});
  if(from&&count)scope.push({value:'cartera',label:`Toda la cartera de ${from.nombre}`,desc:`${count} cliente${count===1?'':'s'}`});
  if(!scope.length){toast('No hay clientes que reasignar');return}
  const values=await showFormDialog(superadmin?'Reasignar clientes':'Solicitar reasignación',[
    {name:'scope',label:'Clientes',type:'radio',options:scope},
    {name:'to',label:'Nuevo responsable',type:'select',options:targets.map(u=>({value:String(u.id),label:`${u.nombre} · Usuario operativo`})),hint:'Solo aparecen los Usuarios operativos activos.'},
    {name:'reason',label:'Motivo',type:'textarea',placeholder:'Explica por qué se reasigna',required:true}
  ],superadmin?'Reasignar':'Pedir aprobación','',{eyebrow,footnote:superadmin?'Como Superadministrador, se aplica directamente':'La aprueba otro Administrador o el Superadministrador',layout:'full'});
  if(!values?.reason.trim())return;
  try{
    const r=(values.scope==='cartera'&&from
      ?await api('/api/reassignments',{method:'POST',body:JSON.stringify({desde_usuario_id:from.id,nuevo_responsable_id:Number(values.to),motivo:values.reason.trim()})})
      :await api(`/api/clients/${client!.id}/assignment`,{method:'PUT',body:JSON.stringify({usuario_id:Number(values.to),motivo:values.reason.trim()})})) as JsonRecord;
    toast(r.pendiente?'Reasignación enviada a aprobación':'Clientes reasignados');await refreshAll();
  }catch(error){toast((error as Error).message)}
}

function showDelegationModal(users:JsonRecord[],delegations:JsonRecord[]) {
  const modal=document.querySelector('#modal') as HTMLElement;
  modal.hidden=false;
  modal.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>Delegaciones temporales</h2><button class="icon-btn" data-close>×</button></div>
    <form id="delegationForm" class="form-grid"><label>Usuario origen<select name="usuario_origen_id">${users.map(u=>`<option value="${u.id}">${u.nombre}</option>`).join('')}</select></label><label>Usuario suplente<select name="usuario_suplente_id">${users.filter(u=>u.rol==='operativo'||u.rol==='administrador').map(u=>`<option value="${u.id}">${u.nombre}</option>`).join('')}</select></label>
    <label class="span-2">Caducidad (incluida)<input name="hasta" type="date" required></label><label class="span-2">Motivo<input name="motivo" value="Vacaciones o cobertura temporal"></label><div class="form-actions span-2"><button type="submit">Crear delegación</button></div></form>
    ${delegations.length?`<div class="assignment-list"><p class="eyebrow">Vigentes</p>${delegations.map(d=>`<div><span>${d.usuario_origen} → ${d.usuario_suplente}<small>hasta el ${new Date(d.hasta).toLocaleDateString('es-ES')}</small></span></div>`).join('')}</div>`:''}</div>`;
  modal.querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',()=>modal.hidden=true));
  modal.querySelector('#delegationForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);try{await api('/api/delegations',{method:'POST',body:JSON.stringify({usuario_origen_id:Number(data.get('usuario_origen_id')),usuario_suplente_id:Number(data.get('usuario_suplente_id')),hasta:String(data.get('hasta')),motivo:data.get('motivo')})});toast('Delegación creada');modal.hidden=true;await loadClients()}catch(error){toast((error as Error).message)}});
}

function showClientModal() {
  const modal=document.querySelector('#modal') as HTMLElement;
  modal.hidden=false;
  modal.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>Nuevo cliente</h2><button class="icon-btn" data-close>×</button></div>
    <form id="clientForm" class="form-grid">
      <label>Razón social<input name="razon_social" required></label><label>Identificación fiscal<input name="identificador_fiscal" required></label>
      <label>País<input name="pais" value="ES"></label><label>Moneda<select name="moneda"><option>EUR</option><option>USD</option><option>GBP</option></select></label>
      <label class="span-2">Dirección<input name="direccion"></label><label>Contacto<input name="contacto_nombre"></label><label>Email de facturación<input name="contacto_email" type="email"></label>
      <div class="form-actions span-2"><button type="button" class="secondary" data-close>Cancelar</button><button type="submit">Guardar cliente</button></div>
    </form></div>`;
  modal.querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',()=>modal.hidden=true));
  modal.querySelector('#clientForm')?.addEventListener('submit',async event=>{
    event.preventDefault(); const form=event.target as HTMLFormElement; const data=new FormData(form); const body={razon_social:data.get('razon_social'),identificador_fiscal:data.get('identificador_fiscal'),pais:data.get('pais'),moneda:data.get('moneda'),direccion:data.get('direccion'),contacto_nombre:data.get('contacto_nombre'),contacto_email:data.get('contacto_email')};
    try{const created=await api('/api/clients',{method:'POST',body:JSON.stringify(body)}) as JsonRecord;modal.hidden=true;await loadClients();
      // Resumen de lo que falta para poder facturarle (manual 4.2): dirección, contacto de facturación y relación comercial.
      const faltan=[...(String(body.direccion||'').trim()?[]:['la dirección fiscal']),...(String(body.contacto_email||'').trim()?[]:['un contacto de facturación']),'la relación comercial (plan y fecha de inicio)'];
      if(await showConfirmDialog('Cliente registrado',[[{b:String(body.razon_social||'')},' ya está dado de alta. Para poder facturarle falta: ',faltan.join(', ').replace(/, ([^,]*)$/,' y $1'),'.']],'Completar en la ficha',false,{cancelLabel:'Más tarde'}))await openClientById(String(created.id));
    }catch(error){toast((error as Error).message)}
  });
}

const INVOICE_GROUPS=[
  {id:'borradores',label:'Borradores',color:'#8a94a6'},{id:'pendientes',label:'Pendientes',color:'#d98a00'},
  {id:'parcial',label:'Cobro parcial',color:'#2f7de1'},{id:'vencidas',label:'Vencidas',color:'#c62828'},
  {id:'disputa',label:'En disputa',color:'#7b3fc4'},{id:'pagadas',label:'Pagadas',color:'#1f8a4c'},
  {id:'cerradas',label:'Cerradas sin cobro',color:'#5b6b82'}
];
const invoiceGroupsOpen=new Set<string>(['pendientes']);
const invoiceGroupLimit:Record<string,number>={};
const invoiceFilters={documento:'',cobro:''};

async function loadInvoices() {
  const [invoices,clients] = await Promise.all([api('/api/invoices'),api('/api/clients')]) as [JsonRecord[],JsonRecord[]];
  // Facturas agrupadas por estado en grupos plegables (bocetos v2, 12/12/2026): cada grupo muestra su total real,
  // carga más filas por su cuenta y «Pendientes» empieza abierto.
  const rowHtml=(i:JsonRecord)=>{
      const actions=`<button class="icon-action" data-invoice-actions="${i.id}">Acciones</button>`;
      const collectionClass=i.estado_cobro==='vencida'||i.estado_cobro==='pendiente'||i.estado_documental==='pendiente_aprobacion'?'pending':'';
      return `<tr><td data-label="Número"><strong>${i.numero_factura||'Sin emitir'}</strong>${i.categoria?`<small>${i.categoria}</small>`:''}</td><td data-label="Cliente">${i.razon_social}</td><td data-label="Emisión">${i.fecha_emision?new Date(i.fecha_emision).toLocaleDateString('es-ES'):'-'}</td><td data-label="Estado documental"><span class="status ${statusTone(i.estado_documental)}">${i.estado_documental}</span></td><td data-label="Cobro"><span class="status ${statusTone(i.estado_cobro)}">${i.estado_cobro||'-'}</span>${i.cobro_excesivo?'<span class="status status-danger">cobro excesivo</span>':''}${i.en_disputa?'<span class="status status-review">en disputa</span>':''}</td><td data-label="Total" class="right">${money(i.total,i.moneda)}</td><td data-label="Acciones" class="actions">${actions}</td></tr>`;
  };
  const groupOf=(i:JsonRecord)=>{
    const doc=String(i.estado_documental||''), cobro=String(i.estado_cobro||'');
    if(doc==='borrador'||doc==='pendiente_aprobacion') return 'borradores';
    if(cobro==='anulada'||cobro==='incobrable') return 'cerradas';
    if(i.en_disputa) return 'disputa';
    if(cobro==='vencida') return 'vencidas';
    if(cobro==='parcialmente_conciliada') return 'parcial';
    if(cobro==='pagada') return 'pagadas';
    return 'pendientes';
  };
  const docFilter=invoiceFilters.documento, cobroFilter=invoiceFilters.cobro;
  const visible=invoices.filter(i=>(!docFilter||i.estado_documental===docFilter)&&(!cobroFilter||i.estado_cobro===cobroFilter));
  const groupsHtml=INVOICE_GROUPS.map(g=>{
    const items=visible.filter(i=>groupOf(i)===g.id), open=invoiceGroupsOpen.has(g.id)&&items.length>0, shown=invoiceGroupLimit[g.id]||10;
    return `<section class="invoice-group${open?' open':''}" data-group="${g.id}">
      <button type="button" class="invoice-group-head" data-toggle-group="${g.id}" aria-expanded="${open}" ${items.length?'':'disabled'}><span class="group-dot" style="background:${g.color}"></span><strong>${g.label}</strong><span class="group-count">${items.length}</span><span class="group-chevron" aria-hidden="true">${open?'▴':'▾'}</span></button>
      ${open?`<div class="table-wrap"><table class="mobile-table"><thead><tr><th>Número</th><th>Cliente</th><th>Emisión</th><th>Documento</th><th>Cobro</th><th class="right">Total</th><th>Acciones</th></tr></thead><tbody>${items.slice(0,shown).map(rowHtml).join('')}</tbody></table></div>${items.length>shown?`<button type="button" class="link-button" data-more-group="${g.id}">Ver más (${items.length-shown} más)</button>`:''}`:''}
    </section>`;
  }).join('');
  const option=(value:string,label:string,current:string)=>`<option value="${value}"${value===current?' selected':''}>${label}</option>`;
  document.querySelector('#invoices')!.innerHTML=`
    <div class="section-head"><div><p class="eyebrow">Facturación</p><h2>Facturas</h2></div><button id="newInvoice">Nueva factura</button></div>
    <div class="invoice-filters"><button type="button" class="filter-pill${!docFilter&&!cobroFilter?' active':''}" id="invoiceFilterAll">Todas <span class="group-count">${invoices.length}</span></button>
      <label>Documento <select id="invoiceFilterDoc">${option('','Todos',docFilter)}${option('borrador','Borrador',docFilter)}${option('pendiente_aprobacion','En aprobación',docFilter)}${option('emitida','Emitida',docFilter)}${option('rectificada','Rectificada',docFilter)}</select></label>
      <label>Cobro <select id="invoiceFilterCobro">${option('','Todos',cobroFilter)}${option('pendiente','Pendiente',cobroFilter)}${option('parcialmente_conciliada','Cobro parcial',cobroFilter)}${option('vencida','Vencida',cobroFilter)}${option('pagada','Pagada',cobroFilter)}${option('anulada','Anulada',cobroFilter)}${option('incobrable','Incobrable',cobroFilter)}</select></label></div>
    <div class="panel invoice-groups"><div class="panel-head"><h2>Facturas por estado</h2><small>${visible.length} de ${invoices.length} facturas</small></div>${visible.length?groupsHtml:'<div class="empty">No hay facturas con estos filtros. <button type="button" class="link-button" id="invoiceFilterClear">Quitar filtros</button></div>'}</div>`;
  document.querySelectorAll('[data-toggle-group]').forEach(el=>el.addEventListener('click',()=>{const id=String(el.getAttribute('data-toggle-group'));if(invoiceGroupsOpen.has(id))invoiceGroupsOpen.delete(id);else invoiceGroupsOpen.add(id);loadInvoices()}));
  document.querySelectorAll('[data-more-group]').forEach(el=>el.addEventListener('click',()=>{const id=String(el.getAttribute('data-more-group'));invoiceGroupLimit[id]=(invoiceGroupLimit[id]||10)+10;loadInvoices()}));
  const refilter=()=>{invoiceFilters.documento=(document.querySelector('#invoiceFilterDoc') as HTMLSelectElement).value;invoiceFilters.cobro=(document.querySelector('#invoiceFilterCobro') as HTMLSelectElement).value;loadInvoices()};
  document.querySelector('#invoiceFilterDoc')?.addEventListener('change',refilter);
  document.querySelector('#invoiceFilterCobro')?.addEventListener('change',refilter);
  const clear=()=>{invoiceFilters.documento='';invoiceFilters.cobro='';loadInvoices()};
  document.querySelector('#invoiceFilterAll')?.addEventListener('click',clear);
  document.querySelector('#invoiceFilterClear')?.addEventListener('click',clear);
  document.querySelector('#newInvoice')?.addEventListener('click',()=>showInvoiceModal(clients));
  document.querySelectorAll('[data-invoice-actions]').forEach(el=>el.addEventListener('click',()=>{
    const invoice=invoices.find(i=>String(i.id)===el.getAttribute('data-invoice-actions'));
    if(invoice) showInvoiceActions(invoice,clients);
  }));
  document.querySelectorAll('[data-emit]').forEach(el=>el.addEventListener('click',async()=>{if(!await showConfirmDialog('Emitir factura','Una factura emitida no se puede modificar: recibe su número y su PDF definitivo, y para corregirla habrá que emitir una rectificativa. ¿Emitir ahora?','Emitir'))return;try{await api(`/api/invoices/${el.getAttribute('data-emit')}/emit`,{method:'POST'});toast('Factura emitida');await loadInvoices();await refreshAll()}catch(e){toast((e as Error).message)}}));
  document.querySelectorAll('[data-schedule]').forEach(el=>el.addEventListener('click',async()=>{
    const row=invoices.find(i=>String(i.id)===(el as HTMLElement).dataset.schedule);
    if(row?.fecha_emision_programada&&await showConfirmDialog('Cancelar programación','¿Cancelar la fecha de emisión programada?','Cancelar programación',true)){
      try{await api(`/api/invoices/${el.getAttribute('data-schedule')}/schedule`,{method:'DELETE'});toast('Programación cancelada');await loadInvoices();await refreshAll()}catch(error){toast((error as Error).message)}
      return;
    }
    const values=await showFormDialog('Programar emisión',[{name:'date',label:'Fecha de emisión',type:'date',value:'2026-12-31',required:true}],'Programar');
    if(!values)return;
    try{await api(`/api/invoices/${el.getAttribute('data-schedule')}/schedule`,{method:'PUT',body:JSON.stringify({fecha:values.date})});toast('Emisión programada');await loadInvoices()}catch(error){toast((error as Error).message)}
  }));
  document.querySelectorAll('[data-delete]').forEach(el=>el.addEventListener('click',async()=>{if(!await showConfirmDialog('Eliminar borrador','Esta acción no se puede deshacer. ¿Eliminar el borrador?','Eliminar',true))return;try{await api(`/api/invoices/${el.getAttribute('data-delete')}`,{method:'DELETE'});toast('Borrador eliminado');await loadInvoices();await refreshAll()}catch(e){toast((e as Error).message)}}));
  document.querySelectorAll('[data-rectify]').forEach(el=>el.addEventListener('click',async()=>{
    const values=await showFormDialog('Emitir rectificativa',[{name:'amount',label:'Importe negativo',type:'number',step:'0.01',value:'-100',required:true},{name:'reason',label:'Motivo',type:'textarea',value:'Corrección comercial',required:true}],'Crear rectificativa');if(!values)return;
    const amount=Number(values.amount);if(amount>=0){toast('El importe de la rectificativa debe ser negativo');return}
    try{await api(`/api/invoices/${el.getAttribute('data-rectify')}/rectify`,{method:'POST',body:JSON.stringify({amount,reason:values.reason.trim()})});toast('Rectificativa creada');await refreshAll()}catch(e){toast((e as Error).message)}
  }));
  document.querySelectorAll('[data-dispute]').forEach(el=>el.addEventListener('click',async()=>{
    const id=el.getAttribute('data-dispute');
    const row=invoices.find(i=>String(i.id)==id);
    if(row?.en_disputa){try{await api(`/api/invoices/${id}/resolve-dispute`,{method:'POST',body:'{}'});toast('Disputa resuelta');await refreshAll()}catch(error){toast((error as Error).message)}return}
    const values=await showFormDialog('Marcar factura en disputa',[{name:'reason',label:'Motivo',type:'textarea',value:'Disconformidad comercial',required:true},{name:'review',label:'Fecha de revisión',type:'date',value:'2026-12-15'}],'Marcar en disputa');if(!values?.reason.trim())return;
    try{await api(`/api/invoices/${id}/dispute`,{method:'POST',body:JSON.stringify({reason:values.reason.trim(),review_date:values.review||null})});toast('Factura marcada en disputa');await refreshAll()}catch(error){toast((error as Error).message)}
  }));
  document.querySelectorAll('[data-writeoff]').forEach(el=>el.addEventListener('click',async()=>{
    const values=await showFormDialog('Solicitar baja contable',[{name:'type',label:'Tipo de baja',type:'select',value:'incobrable',options:[{value:'anulada',label:'Anulada'},{value:'incobrable',label:'Incobrable'}]},{name:'reason',label:'Motivo obligatorio',type:'textarea',value:'Gestión administrativa de deuda',required:true}],'Enviar a aprobación');if(!values?.reason.trim())return;
    try{await api(`/api/invoices/${el.getAttribute('data-writeoff')}/write-off`,{method:'POST',body:JSON.stringify({type:values.type,reason:values.reason.trim()})});toast('Baja contable enviada a aprobación');await refreshAll()}catch(error){toast((error as Error).message)}
  }));
  document.querySelectorAll('[data-balance]').forEach(el=>el.addEventListener('click',async()=>{
    try{
      const balance=await api(`/api/balance/${el.getAttribute('data-balance')}`) as JsonRecord;
      const modal=document.querySelector('#modal') as HTMLElement;modal.hidden=false;
      modal.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>Saldo de factura ${balance.factura.numero_factura}</h2><button class="icon-btn" data-close>×</button></div><dl class="detail-list"><div><dt>Total</dt><dd>${money(balance.total,balance.factura.moneda)}</dd></div><div><dt>Cobrado</dt><dd>${money(balance.cobrado,balance.factura.moneda)}</dd></div><div><dt>Pendiente</dt><dd>${money(balance.pendiente,balance.factura.moneda)}</dd></div></dl>${balance.movimientos.length?`<div class="assignment-list"><p class="eyebrow">Movimientos</p>${balance.movimientos.map((m:JsonRecord)=>`<div><span>${m.id_externo||m.id}<small>${money(m.importe,m.moneda)} · ${m.estado}</small></span></div>`).join('')}</div>`:'<p class="muted">Sin movimientos conciliados.</p>'}</div>`;
      modal.querySelectorAll('[data-close]').forEach(close=>close.addEventListener('click',()=>modal.hidden=true));
    }catch(error){toast((error as Error).message)}
  }));

  document.querySelectorAll('[data-pdf]').forEach(el=>el.addEventListener('click',()=>openAuthenticated(`/api/invoices/${el.getAttribute('data-pdf')}/pdf`)));
  document.querySelectorAll('[data-send]').forEach(el=>el.addEventListener('click',async()=>{await api(`/api/invoices/${el.getAttribute('data-send')}/send`,{method:'POST'});toast('Envío simulado');await loadInvoices()}));
  document.querySelectorAll('[data-pay]').forEach(el=>el.addEventListener('click',async()=>{
    const invoice=invoices.find(i=>String(i.id)===(el as HTMLElement).dataset.pay);
    const values=await showFormDialog('Registrar cobro',[{name:'amount',label:`Importe cobrado · vacío = total ${Number(invoice?.total||0).toFixed(2)} €`,type:'number',min:'0.01',step:'0.01'}],'Registrar cobro');
    if(!values)return;
    const amount=values.amount.trim()?Number(values.amount):Number(invoice?.total||0);
    if(!Number.isFinite(amount)||amount<=0){toast('Introduzca un importe válido');return}
    const key=`demo-${Date.now()}-${el.getAttribute('data-pay')}`;
    try{const result=await api(`/api/invoices/${el.getAttribute('data-pay')}/pay`,{method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify({idempotency_key:key,amount})});toast(result.estado==='cobro_excesivo'?'Cobro excesivo enviado a revisión':result.estado==='parcialmente_conciliada'?'Cobro parcial registrado':'Cobro registrado');await refreshAll()}catch(e){toast((e as Error).message)}
  }));
}

function showInvoiceActions(invoice:JsonRecord,clients:JsonRecord[]) {
  const role=(document.querySelector('#roleSelect') as HTMLSelectElement)?.value;
  const emitted=invoice.estado_documental==='emitida';
  const modal=document.querySelector('#modal') as HTMLElement;
  modal.hidden=false;
  modal.innerHTML=`<div class="modal-card"><div class="modal-head"><div><p class="eyebrow">Factura</p><h2>${invoice.numero_factura||'Borrador'}</h2></div><button class="icon-btn" data-close>×</button></div>
    <div class="invoice-actions-grid">
      ${emitted?`<button data-action="balance">Ver saldo</button><button data-action="pdf">Descargar PDF</button><button data-action="send">${correoReal?'Enviar por correo':'Simular envío'}</button><button data-action="pay">Registrar cobro</button>${['pendiente','vencida','parcialmente_conciliada'].includes(String(invoice.estado_cobro))&&!invoice.en_disputa?'<button class="secondary" data-action="remind">Enviar recordatorio</button>':''}`:'<button data-action="emit">Emitir</button><button data-action="schedule">Programar emisión</button><button class="danger" data-action="delete">Eliminar borrador</button>'}
      ${emitted&&(role==='administrador'||role==='superadministrador')?`<button class="secondary" data-action="rectify">Rectificar</button><button class="secondary" data-action="dispute">${invoice.en_disputa?'Levantar disputa':'Marcar en disputa'}</button><button class="danger secondary" data-action="writeoff">Baja contable</button>`:''}
      <button class="secondary" data-action="category">Clasificar</button><button class="secondary" data-action="comments">Comentarios</button><button class="secondary" data-action="incident">Nueva incidencia</button>
    </div></div>`;
  modal.querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',()=>modal.hidden=true));
  modal.querySelectorAll('[data-action]').forEach(el=>el.addEventListener('click',async()=>{
    const action=el.getAttribute('data-action');
    if(action==='comments'){showCommentsModal({factura_id:invoice.id,numero_factura:invoice.numero_factura||'Borrador'});return}
    if(action==='incident'){showIncidentModal({cliente_id:invoice.cliente_id,factura_id:invoice.id});return}
    if(action==='remind'){try{const r=await api(`/api/invoices/${invoice.id}/remind`,{method:'POST'}) as JsonRecord;toast(!r.ok?`No se pudo enviar el recordatorio: ${r.motivo||'error del proveedor'}`:r.real?`Recordatorio enviado a ${r.destino||'la dirección de pruebas'}`:'Recordatorio enviado (simulado)');modal.hidden=true;await refreshAll()}catch(error){toast((error as Error).message)}return}
    if(action==='category'){showInvoiceCategoryModal(invoice);return}
    if(action==='balance'){try{const balance=await api(`/api/balance/${invoice.id}`) as JsonRecord;modal.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>Saldo ${balance.factura.numero_factura}</h2><button class="icon-btn" data-close>×</button></div><dl class="detail-list"><div><dt>Total</dt><dd>${money(balance.total,balance.factura.moneda)}</dd></div><div><dt>Cobrado</dt><dd>${money(balance.cobrado,balance.factura.moneda)}</dd></div><div><dt>Pendiente</dt><dd>${money(balance.pendiente,balance.factura.moneda)}</dd></div></dl></div>`;modal.querySelectorAll('[data-close]').forEach(close=>close.addEventListener('click',()=>modal.hidden=true));}catch(error){toast((error as Error).message)}}
    if(action==='pdf')openAuthenticated(`/api/invoices/${invoice.id}/pdf`);
    if(action==='send'){try{const r=await api(`/api/invoices/${invoice.id}/send`,{method:'POST'}) as JsonRecord;toast(!r.ok?`No se pudo enviar: ${r.motivo||'error del proveedor'}. Se ha abierto una incidencia`:r.real?`Factura enviada por correo a ${r.destino||'la dirección de pruebas'}`:'Envío simulado');modal.hidden=true;await refreshAll()}catch(error){toast((error as Error).message)}}
    if(action==='pay'){const values=await showFormDialog('Registrar cobro',[{name:'amount',label:`Importe · vacío = total ${Number(invoice.total||0).toFixed(2)} €`,type:'number',min:'0.01',step:'0.01'}],'Registrar cobro');if(!values)return;const amount=values.amount.trim()?Number(values.amount):Number(invoice.total||0);if(!Number.isFinite(amount)||amount<=0){toast('Importe no válido');return}const key=`demo-${Date.now()}-${invoice.id}`;try{await api(`/api/invoices/${invoice.id}/pay`,{method:'POST',headers:{'Idempotency-Key':key},body:JSON.stringify({idempotency_key:key,amount})});toast('Cobro registrado');modal.hidden=true;await refreshAll()}catch(error){toast((error as Error).message)}}
    if(action==='emit'){if(!await showConfirmDialog('Emitir factura','Una factura emitida no se puede modificar: recibe su número y su PDF definitivo, y para corregirla habrá que emitir una rectificativa. ¿Emitir ahora?','Emitir'))return;try{await api(`/api/invoices/${invoice.id}/emit`,{method:'POST'});toast('Factura emitida');modal.hidden=true;await refreshAll()}catch(error){toast((error as Error).message)}}
    if(action==='schedule'){const values=await showFormDialog('Programar emisión',[{name:'date',label:'Fecha de emisión',type:'date',value:'2026-12-31',required:true}],'Programar');if(!values)return;try{await api(`/api/invoices/${invoice.id}/schedule`,{method:'PUT',body:JSON.stringify({fecha:values.date})});toast('Emisión programada');modal.hidden=true;await refreshAll()}catch(error){toast((error as Error).message)}}
    if(action==='delete'){if(!await showConfirmDialog('Eliminar borrador','Esta acción no se puede deshacer. ¿Eliminar el borrador?','Eliminar',true))return;try{await api(`/api/invoices/${invoice.id}`,{method:'DELETE'});toast('Borrador eliminado');modal.hidden=true;await refreshAll()}catch(error){toast((error as Error).message)}}
    if(action==='rectify'){const values=await showFormDialog('Emitir rectificativa',[{name:'amount',label:'Importe negativo',type:'number',step:'0.01',value:'-100',required:true},{name:'reason',label:'Motivo obligatorio',type:'textarea',value:'Corrección comercial',required:true}],'Crear rectificativa');if(!values)return;const amount=Number(values.amount);if(amount>=0){toast('El importe de la rectificativa debe ser negativo');return}try{await api(`/api/invoices/${invoice.id}/rectify`,{method:'POST',body:JSON.stringify({amount,reason:values.reason.trim()})});toast('Rectificativa creada');modal.hidden=true;await refreshAll()}catch(error){toast((error as Error).message)}}
    if(action==='dispute'){if(invoice.en_disputa){if(!await showConfirmDialog('Resolver disputa','¿Marcar como resuelta esta disputa?','Resolver'))return;try{await api(`/api/invoices/${invoice.id}/resolve-dispute`,{method:'POST',body:'{}'});toast('Disputa resuelta');modal.hidden=true;await refreshAll()}catch(error){toast((error as Error).message)}}else{const values=await showFormDialog('Marcar factura en disputa',[{name:'reason',label:'Motivo',type:'textarea',value:'Disconformidad comercial',required:true},{name:'review',label:'Fecha de revisión',type:'date',value:'2026-12-15'}],'Marcar en disputa');if(!values?.reason.trim())return;try{await api(`/api/invoices/${invoice.id}/dispute`,{method:'POST',body:JSON.stringify({reason:values.reason.trim(),review_date:values.review||null})});toast('Factura en disputa');modal.hidden=true;await refreshAll()}catch(error){toast((error as Error).message)}}}
    if(action==='writeoff'){const values=await showFormDialog('Solicitar baja contable',[{name:'type',label:'Tipo de baja',type:'select',value:'incobrable',options:[{value:'anulada',label:'Anulada'},{value:'incobrable',label:'Incobrable'}]},{name:'reason',label:'Motivo obligatorio',type:'textarea',value:'Gestión administrativa',required:true}],'Enviar a aprobación');if(!values?.reason.trim())return;try{await api(`/api/invoices/${invoice.id}/write-off`,{method:'POST',body:JSON.stringify({type:values.type,reason:values.reason.trim()})});toast('Baja enviada a aprobación');modal.hidden=true;await refreshAll()}catch(error){toast((error as Error).message)}}
  }));
}

function showInvoiceCategoryModal(invoice:JsonRecord) {
  const modal=document.querySelector('#modal') as HTMLElement;modal.hidden=false;
  modal.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>Clasificar factura ${invoice.numero_factura||'borrador'}</h2><button class="icon-btn" data-close>×</button></div><form id="invoiceCategoryForm" class="form-grid"><label class="span-2">Categoría<input name="category" maxlength="100" list="invoiceCategories" value="${invoice.categoria||''}" placeholder="Plataforma, Analítica, Consultoría..."></label><datalist id="invoiceCategories"></datalist><div class="form-actions span-2"><button type="submit">Guardar clasificación</button></div></form></div>`;
  modal.querySelector('[data-close]')?.addEventListener('click',()=>modal.hidden=true);
  api('/api/invoice-categories').then(list=>{const options=modal.querySelector('#invoiceCategories');if(options)options.innerHTML=(list as JsonRecord[]).map(c=>`<option value="${c.nombre}"></option>`).join('')}).catch(()=>{});
  modal.querySelector('#invoiceCategoryForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);try{await api(`/api/invoices/${invoice.id}/category`,{method:'PUT',body:JSON.stringify({category:data.get('category')})});modal.hidden=true;toast('Factura clasificada');await loadInvoices()}catch(error){toast((error as Error).message)}});
}

function showInvoiceModal(clients: JsonRecord[], presetClientId?: unknown) {
  const modal=document.querySelector('#modal') as HTMLElement; modal.hidden=false;
  modal.innerHTML=`<div class="modal-card wide"><div class="modal-head"><h2>Nueva factura</h2><button class="icon-btn" data-close>×</button></div>
    <form id="invoiceForm" class="form-grid"><label class="span-2">Cliente<select name="cliente_id">${clients.map(c=>`<option value="${c.id}"${String(c.id)===String(presetClientId??'')?' selected':''}>${c.razon_social}</option>`).join('')}</select></label>
    <label>Concepto<input name="description" required value="Servicios profesionales"></label><label>Cantidad<input name="quantity" type="number" min="1" value="1"></label>
    <label>Precio unitario<input name="unit_price" type="number" min="0" step="0.01" required value="1000"></label><label>IVA<select name="tax_rate"><option value="21">21%</option><option value="10">10%</option><option value="0">0%</option></select></label>
    <label>Descuento %<input name="discount" type="number" min="0" max="100" value="0"></label><label><span>Modificación manual</span><input name="modify_manually" type="checkbox"></label>
    <label class="span-2">Motivo / excepción<textarea name="reason" rows="3" placeholder="Indique el motivo si requiere revisión"></textarea></label>
    <p class="draft-note span-2" id="draftNote" hidden></p>
    <div class="form-actions span-2"><button type="button" class="secondary" data-close>Cancelar</button><button type="submit">Crear borrador</button></div></form></div>`;
  modal.querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',()=>modal.hidden=true));
  // Autoguardado (manual, apartado 2): lo que se escribe se guarda en este navegador y se recupera al volver a abrir «Nueva factura».
  const draftKey=`turbineBorradorFactura:${activeUserId}`;
  const invoiceForm=modal.querySelector('#invoiceForm') as HTMLFormElement;
  try{
    const saved=JSON.parse(localStorage.getItem(draftKey)||'null') as Record<string,string>|null;
    if(saved&&(presetClientId===undefined||String(saved.cliente_id)===String(presetClientId))){
      Object.entries(saved).forEach(([name,value])=>{const field=invoiceForm.elements.namedItem(name) as HTMLInputElement|null;if(!field)return;if(field.type==='checkbox')field.checked=value==='on';else field.value=value});
      const note=modal.querySelector('#draftNote') as HTMLElement;note.hidden=false;
      note.innerHTML='Se ha recuperado lo que estabas escribiendo. <button type="button" class="link-button" id="discardDraft">Descartar</button>';
      note.querySelector('#discardDraft')?.addEventListener('click',()=>{try{localStorage.removeItem(draftKey)}catch{}showInvoiceModal(clients,presetClientId)});
    }
  }catch{}
  invoiceForm.addEventListener('input',()=>{const values:Record<string,string>={};new FormData(invoiceForm).forEach((v,k)=>{values[k]=String(v)});try{localStorage.setItem(draftKey,JSON.stringify(values))}catch{}});
  modal.querySelector('#invoiceForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);const body={cliente_id:Number(data.get('cliente_id')),discount:Number(data.get('discount')),modify_manually:data.get('modify_manually')==='on',reason:data.get('reason'),lines:[{description:data.get('description'),quantity:Number(data.get('quantity')),unit_price:Number(data.get('unit_price')),tax_rate:Number(data.get('tax_rate'))}]};try{const created=await api('/api/invoices',{method:'POST',body:JSON.stringify(body)}) as JsonRecord;try{localStorage.removeItem(draftKey)}catch{}modal.hidden=true;await loadInvoices();
    const atipico=created.aviso_atipico as JsonRecord|null;
    if(atipico)await showConfirmDialog('Importe atípico',[['El total (',{b:money(created.total,created.moneda)},') es muy distinto de lo habitual en este cliente: la media de sus últimas ',String(atipico.facturas),' facturas es ',{b:money(atipico.media,created.moneda)},'.'],['Revísalo antes de emitir. Es solo un aviso: puedes emitirla igualmente.']],'Entendido',false,{cancelLabel:'Cerrar'});
    else toast('Factura creada');}catch(e){toast((e as Error).message)}});
}

async function loadIncidents() {
  const incidents=await api('/api/incidents') as JsonRecord[];
  const role=(document.querySelector('#roleSelect') as HTMLSelectElement)?.value;
  document.querySelector('#incidents')!.innerHTML=`<div class="section-head"><div><p class="eyebrow">Seguimiento interno</p><h2>Incidencias</h2></div><button id="newIncident">Nueva incidencia</button></div>
    ${incidents.length?`<div class="table-wrap"><table class="mobile-table"><thead><tr><th>Tipo</th><th>Descripción</th><th>Cliente / factura</th><th>Estado</th><th>Responsable</th><th>Acciones</th></tr></thead><tbody>${incidents.map(i=>`<tr><td data-label="Tipo">${i.tipo}</td><td data-label="Descripción">${i.descripcion}</td><td data-label="Cliente / factura">${i.razon_social||'-'}<small>${i.numero_factura||''}</small></td><td data-label="Estado"><span class="status ${statusTone(i.estado)}">${i.estado}</span></td><td data-label="Responsable">${i.responsable_nombre||'Sistema'}</td><td data-label="Acciones" class="actions"><button class="icon-action" data-comment-incident="${i.id}" data-description="${i.descripcion}">Comentarios</button>${(role==='administrador'||role==='superadministrador')&&i.estado==='abierta'?`<button class="icon-action danger" data-close-incident="${i.id}">Cerrar</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No hay incidencias registradas.</div>'}`;
  document.querySelector('#newIncident')?.addEventListener('click',()=>showIncidentModal());
  document.querySelectorAll('[data-comment-incident]').forEach(button=>button.addEventListener('click',()=>showCommentsModal({incidencia_id:button.getAttribute('data-comment-incident'),descripcion:button.getAttribute('data-description')})));
  document.querySelectorAll('[data-close-incident]').forEach(el=>el.addEventListener('click',async()=>{try{await api(`/api/incidents/${el.getAttribute('data-close-incident')}/close`,{method:'POST',body:'{}'});toast('Incidencia cerrada');await loadIncidents()}catch(error){toast((error as Error).message)}}));
}

async function showIncidentModal(preset:{cliente_id?:unknown,factura_id?:unknown}={}) {
  const [clients,invoices]=await Promise.all([api('/api/clients'),api('/api/invoices')]) as [JsonRecord[],JsonRecord[]];
  const modal=document.querySelector('#modal') as HTMLElement;
  modal.hidden=false;
  modal.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>Nueva incidencia</h2><button class="icon-btn" data-close>×</button></div><form id="incidentForm" class="form-grid"><label class="span-2">Tipo<select name="type"><option value="facturacion">Facturación</option><option value="envio">Envío</option><option value="cobro">Cobro</option></select></label><label>Cliente<select name="client"><option value="">Sin cliente</option>${clients.map(client=>`<option value="${client.id}"${String(client.id)===String(preset.cliente_id??'')?' selected':''}>${client.razon_social}</option>`).join('')}</select></label><label>Factura<select name="invoice"><option value="">Sin factura</option>${invoices.map(invoice=>`<option value="${invoice.id}"${String(invoice.id)===String(preset.factura_id??'')?' selected':''}>${invoice.numero_factura||'Borrador'} · ${invoice.razon_social}</option>`).join('')}</select></label><label class="span-2">Descripción<textarea name="description" rows="4" required></textarea></label><div class="form-actions span-2"><button type="submit">Crear incidencia</button></div></form></div>`;
  modal.querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',()=>modal.hidden=true));
  modal.querySelector('#incidentForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);try{await api('/api/incidents',{method:'POST',body:JSON.stringify({type:data.get('type'),description:data.get('description'),cliente_id:data.get('client')||null,factura_id:data.get('invoice')||null})});modal.hidden=true;toast('Incidencia creada');await loadIncidents()}catch(error){toast((error as Error).message)}});
}

async function loadUsers() {
  const users=await api('/api/users') as JsonRecord[];
  const role=(document.querySelector('#roleSelect') as HTMLSelectElement)?.value;
  document.querySelector('#users')!.innerHTML=`<div class="section-head"><div><p class="eyebrow">Control de acceso</p><h2>Usuarios internos</h2></div><button id="newUser">Nuevo usuario</button></div>
    <div class="table-wrap"><table class="mobile-table"><thead><tr><th>Usuario</th><th>Correo</th><th>Rol</th><th>Estado</th><th>A su nombre</th><th>Acciones</th></tr></thead><tbody>${users.map(u=>{const me=String(u.id)===String(activeUserId), superadmin=u.rol==='superadministrador';
      const pend=[u.clientes_asignados?`${u.clientes_asignados} cliente${u.clientes_asignados===1?'':'s'}`:'',u.tareas_abiertas?`${u.tareas_abiertas} tarea${u.tareas_abiertas===1?'':'s'}`:'',u.incidencias_abiertas?`${u.incidencias_abiertas} incidencia${u.incidencias_abiertas===1?'':'s'}`:''].filter(Boolean).join(' · ');
      const actions=!u.activo?'-':superadmin?(me?'<button class="icon-action" id="cedeSuperadmin">Ceder mi rol</button>':'-'):me?'-':`<button class="icon-action" data-role-user="${u.id}" data-current-role="${u.rol}">Cambiar rol</button>${u.clientes_asignados?`<button class="icon-action" data-move-portfolio="${u.id}" data-user-name="${u.nombre}">Reasignar cartera</button>`:''}<button class="icon-action danger" data-deactivate-user="${u.id}">Desactivar</button>`;
      return `<tr><td data-label="Usuario"><strong>${u.nombre}</strong></td><td data-label="Correo">${u.email}</td><td data-label="Rol"><span class="status">${u.rol}</span></td><td data-label="Estado"><span class="status ${statusTone(u.activo?'activo':'desactivado')}">${u.activo?'Activo':'Desactivado'}</span></td><td data-label="A su nombre">${u.activo&&pend?pend:'-'}</td><td data-label="Acciones" class="actions">${actions}</td></tr>`}).join('')}</tbody></table></div>`;
  document.querySelector('#newUser')?.addEventListener('click',()=>showNewUserModal(role));
  document.querySelectorAll('[data-role-user]').forEach(button=>button.addEventListener('click',()=>showRoleModal(Number(button.getAttribute('data-role-user')),String(button.getAttribute('data-current-role')),role)));
  document.querySelector('#cedeSuperadmin')?.addEventListener('click',()=>showCedeModal(users));
  document.querySelectorAll('[data-move-portfolio]').forEach(button=>button.addEventListener('click',()=>showReassignDialog(users,{id:Number(button.getAttribute('data-move-portfolio')),nombre:String(button.getAttribute('data-user-name'))},null,'Usuarios')));
  document.querySelectorAll('[data-deactivate-user]').forEach(button=>button.addEventListener('click',async()=>{if(!await showConfirmDialog('Desactivar usuario','El usuario perderá acceso, pero se conservará su historial. ¿Continuar?','Desactivar',true))return;try{await api(`/api/users/${button.getAttribute('data-deactivate-user')}/deactivate`,{method:'POST',body:'{}'});toast('Usuario desactivado');await loadUsers()}catch(error){toast((error as Error).message)}}));
}

// CU-49 FA-2: el Superadministrador cede su rol a un Administrador y elige qué hace después (Q-13, RB-42).
async function showCedeModal(users:JsonRecord[]) {
  const admins=users.filter(u=>u.rol==='administrador'&&u.activo);
  if(!admins.length){toast('No hay ningún Administrador activo al que ceder el rol');return}
  const destinos:DialogOption[]=[{value:'administrador',label:'Quedarme como Administrador',desc:'Sigues en la aplicación con permisos de administración.'},{value:'usuario_operativo',label:'Pasar a Usuario operativo',desc:'Solo verás tu cartera de clientes.'},{value:'dejar_aplicacion',label:'Dejar la aplicación',desc:'Tu cuenta quedará desactivada.'}];
  const values=await showFormDialog('Ceder superadministración',[
    {name:'to',label:'Sustituto',type:'select',options:admins.map(u=>({value:String(u.id),label:`${u.nombre} · Administrador`})),hint:'Solo aparecen los Administradores activos.'},
    {name:'destino',label:'Qué haces después',type:'radio',options:destinos}
  ],'Ceder rol','Elige quién te sustituye y qué rol tendrás tú después.',{eyebrow:'Usuarios',layout:'full'});
  if(!values)return;
  const target=admins.find(u=>String(u.id)===values.to), nombre=String(target?.nombre||'');
  const despues:Segment[]=values.destino==='dejar_aplicacion'?['Tu cuenta se ',{b:'desactivará'},'.']:['Tú pasarás a ser ',{b:values.destino==='administrador'?'Administrador':'Usuario operativo'},'.'];
  // Segunda confirmación con el resumen (UI-18b, RB-39: siempre hay un único Superadministrador).
  if(!await showConfirmDialog('¿Ceder la superadministración?',[[{b:nombre},' pasará a ser Superadministrador.'],despues],'Confirmar y ceder',false,{cancelLabel:'Volver',note:`Para recuperar el rol, ${nombre.split(' ')[0]} tendría que cedértelo.`}))return;
  try{
    await api('/api/users/cede-superadmin',{method:'POST',body:JSON.stringify({nuevo_superadministrador_id:Number(values.to),destino:values.destino})});
    if(values.destino==='dejar_aplicacion'){storeToken('');showLoginModal('Has cedido el rol y tu cuenta se ha desactivado.');return}
    const me=await api('/api/auth/me') as JsonRecord;applySession(me.usuario);updateRoleNavigation();toast(`Rol cedido a ${nombre}`);await refreshAll();
  }catch(error){toast((error as Error).message)}
}

function showNewUserModal(role:string) {
  const modal=document.querySelector('#modal') as HTMLElement;
  modal.hidden=false;
  modal.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>Nuevo usuario</h2><button class="icon-btn" data-close>×</button></div><form id="newUserForm" class="form-grid"><label class="span-2">Nombre<input name="name" required></label><label class="span-2">Correo<input name="email" type="email" required></label><label class="span-2">Rol<select name="role"><option value="operativo">Operativo</option><option value="administrador">Administrador</option>${''}</select></label><div class="form-actions span-2"><button type="submit">Crear usuario</button></div></form></div>`;
  modal.querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',()=>modal.hidden=true));
  modal.querySelector('#newUserForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);try{await api('/api/users',{method:'POST',body:JSON.stringify({name:data.get('name'),email:data.get('email'),role:data.get('role')})});modal.hidden=true;toast('Usuario creado');await loadUsers()}catch(error){toast((error as Error).message)}});
}

function showRoleModal(userId:number,currentRole:string,role:string) {
  const modal=document.querySelector('#modal') as HTMLElement;
  modal.hidden=false;
  modal.innerHTML=`<div class="modal-card"><div class="modal-head"><h2>Cambiar rol</h2><button class="icon-btn" data-close>×</button></div><form id="roleForm" class="form-grid"><label class="span-2">Nuevo rol<select name="role"><option value="operativo" ${currentRole==='operativo'?'selected':''}>Operativo</option><option value="administrador" ${currentRole==='administrador'?'selected':''}>Administrador</option></select></label><div class="form-actions span-2"><button type="submit">Guardar rol</button></div></form></div>`;
  modal.querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',()=>modal.hidden=true));
  modal.querySelector('#roleForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);try{await api(`/api/users/${userId}/role`,{method:'PUT',body:JSON.stringify({role:data.get('role')})});modal.hidden=true;toast('Rol actualizado');await loadUsers()}catch(error){toast((error as Error).message)}});
}

// CU-50 FA-1 (Q-10, RB-41): peticiones de reasignación de clientes. Quien la pide no puede aprobarla.
function reassignmentsPanel(items:JsonRecord[]):string{
  const pending=items.filter(p=>p.estado==='pendiente'), done=items.filter(p=>p.estado!=='pendiente');
  const clientsOf=(p:JsonRecord)=>(Array.isArray(p.clientes)?p.clientes:[]) as JsonRecord[];
  const fromOf=(p:JsonRecord)=>[...new Set(clientsOf(p).map(c=>c.responsable||'sin responsable'))].join(', ');
  return `<div class="panel"><div class="panel-head"><div><p class="eyebrow">Asignación de clientes</p><h2>Reasignaciones</h2></div></div>
    ${pending.length?`<div class="approval-list">${pending.map(p=>{const cl=clientsOf(p);return `<article class="approval approval-pending"><div><p class="eyebrow">Reasignación · pedida por ${p.solicitante}</p><h3>De ${fromOf(p)} a ${p.nuevo_responsable}</h3><p>${p.motivo}</p><small>${cl.slice(0,6).map(c=>c.razon_social).join(', ')}${cl.length>6?` y ${cl.length-6} más`:''}</small></div><strong>${cl.length} cliente${cl.length===1?'':'s'}</strong><div class="approval-actions">${String(p.solicitante_id)===String(activeUserId)?'<p class="muted">Esperando a otro Administrador o al Superadministrador.</p>':`<textarea data-reassign-comment="${p.id}" placeholder="Comentario obligatorio al rechazar"></textarea><button class="danger secondary" data-reassign-reject="${p.id}">Rechazar</button><button data-reassign-approve="${p.id}">Aprobar</button>`}</div></article>`}).join('')}</div>`:'<div class="empty">No hay reasignaciones pendientes.</div>'}
    ${done.length?`<div class="table-wrap"><table class="mobile-table"><thead><tr><th>Clientes</th><th>Nuevo responsable</th><th>Pedida por</th><th>Resuelta por</th><th>Estado</th><th>Comentario</th></tr></thead><tbody>${done.map(p=>`<tr><td data-label="Clientes">${clientsOf(p).length}</td><td data-label="Nuevo responsable">${p.nuevo_responsable}</td><td data-label="Pedida por">${p.solicitante}</td><td data-label="Resuelta por">${p.aprobador||'-'}</td><td data-label="Estado"><span class="status ${statusTone(p.estado)}">${p.estado}</span></td><td data-label="Comentario">${p.comentario_aprobador||'-'}</td></tr>`).join('')}</tbody></table></div>`:''}</div>`;
}

async function loadApprovals() {
  const role=(document.querySelector('#roleSelect') as HTMLSelectElement)?.value;
  const [data,requests,reassignments]=await Promise.all([api('/api/approvals') as Promise<JsonRecord[]>,api('/api/my-requests') as Promise<JsonRecord[]>,api('/api/reassignments') as Promise<JsonRecord[]>]);
  const pending=role==='operativo'||role==='administrador'||role==='superadministrador'?data:[];
  document.querySelector('#approvals')!.innerHTML=`<div class="section-head"><div><p class="eyebrow">Revisión económica</p><h2>Aprobaciones pendientes</h2></div></div>
    ${pending.length?`<div class="approval-list">${pending.map(s=>`<article class="approval approval-pending"><div><p class="eyebrow">${s.tipo}</p><h3>${s.razon_social||'Solicitud extraordinaria'}</h3><p>${s.motivo||'Sin motivo detallado'}</p></div><strong>${money(s.importe)}</strong><div class="approval-actions"><textarea data-comment="${s.id}" placeholder="Comentario obligatorio al rechazar"></textarea><button class="danger secondary" data-reject="${s.id}">Rechazar</button><button data-approve="${s.id}">Aprobar</button></div></article>`).join('')}</div>`:'<div class="empty">No hay solicitudes pendientes.</div>'}
    ${reassignmentsPanel(reassignments)}
    <div class="panel"><div class="panel-head"><div><p class="eyebrow">Mis solicitudes</p><h2>Histórico económico</h2></div></div>${requests.length?`<div class="table-wrap"><table class="mobile-table"><thead><tr><th>Factura</th><th>Tipo</th><th>Importe</th><th>Estado</th><th>Comentario</th></tr></thead><tbody>${requests.map(r=>`<tr><td data-label="Factura">${r.numero_factura||'-'}</td><td data-label="Tipo">${r.tipo}</td><td data-label="Importe">${money(r.importe)}</td><td data-label="Estado"><span class="status ${statusTone(r.estado)}">${r.estado}</span></td><td data-label="Comentario">${r.comentario_aprobador||'-'}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No has realizado solicitudes económicas.</div>'}</div>`;
  document.querySelectorAll('[data-approve],[data-reject]').forEach(el=>el.addEventListener('click',async()=>{const approve=el.hasAttribute('data-approve');const id=approve?el.getAttribute('data-approve'):el.getAttribute('data-reject');const comment=(document.querySelector(`[data-comment="${id}"]`) as HTMLTextAreaElement)?.value||'';try{await api(`/api/approvals/${id}/${approve?'aprobar':'rechazar'}`,{method:'POST',body:JSON.stringify({comment})});toast(approve?'Solicitud aprobada':'Solicitud rechazada');await refreshAll()}catch(e){toast((e as Error).message)}}));
  document.querySelectorAll('[data-reassign-approve],[data-reassign-reject]').forEach(el=>el.addEventListener('click',async()=>{const approve=el.hasAttribute('data-reassign-approve');const id=el.getAttribute(approve?'data-reassign-approve':'data-reassign-reject');const comment=(document.querySelector(`[data-reassign-comment="${id}"]`) as HTMLTextAreaElement)?.value||'';try{await api(`/api/reassignments/${id}/${approve?'aprobar':'rechazar'}`,{method:'POST',body:JSON.stringify({comment})});toast(approve?'Reasignación aprobada':'Reasignación rechazada');await refreshAll()}catch(e){toast((e as Error).message)}}));
}

async function loadReconciliation() {
  const [movements,invoices]=await Promise.all([api('/api/reconciliation'),api('/api/invoices')]) as [JsonRecord[],JsonRecord[]];
  document.querySelector('#reconciliation')!.innerHTML=`<div class="section-head"><div><p class="eyebrow">Pasarela y banco</p><h2>Cobros por conciliar</h2></div></div>
    ${movements.length?`<div class="table-wrap"><table class="mobile-table"><thead><tr><th>Movimiento</th><th>Origen</th><th>Importe</th><th>Factura</th><th>Cliente</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>${movements.map((m,index)=>`<tr><td data-label="Movimiento"><strong>${String(m.origen).toUpperCase()==='BANCO'?'Transferencia bancaria':'Cobro por pasarela'}</strong><small>Ref. ${m.id_externo||m.id}</small></td><td data-label="Origen">${m.origen}</td><td data-label="Importe">${money(m.importe,m.moneda)}${Number(m.sin_aplicar)>0?`<small>${money(m.sin_aplicar,m.moneda)} sin aplicar</small>`:''}</td><td data-label="Factura">${m.numero_factura||'-'}</td><td data-label="Cliente">${m.razon_social||'-'}</td><td data-label="Estado"><span class="status ${statusTone(m.deshecha?'deshecha':m.conciliacion_id?'conciliado':m.estado)}">${m.deshecha?'deshecha':m.conciliacion_id?'conciliado':m.estado}</span>${(Array.isArray(m.devoluciones)?m.devoluciones:[]).map((d:JsonRecord)=>`<small>${String(d.estado).toLowerCase()==='ejecutada'?`Devuelto ${money(d.importe,m.moneda)} · ${d.id_externo}`:String(d.estado).toLowerCase()==='fallida'?`Devolución fallida (${money(d.importe,m.moneda)})`:`Devolución pendiente (${money(d.importe,m.moneda)})`}</small>`).join('')}</td><td data-label="Acciones" class="actions">${!m.deshecha&&!m.conciliacion_id?`<button class="icon-action" data-apply-movement="${m.id}">Conciliar</button>`:''}${m.conciliacion_id&&!m.deshecha?`<button class="icon-action danger" data-undo-conciliation="${m.conciliacion_id}">Deshacer</button>`:''}${Number(m.sin_aplicar)>0&&movements.findIndex(x=>x.id===m.id)===index?`<button class="icon-action" data-refund-movement="${m.id}" data-refund-index="${index}">Devolver</button>`:''}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No hay movimientos de cobro.</div>'}`;
  document.querySelectorAll('[data-apply-movement]').forEach(el=>el.addEventListener('click',async()=>{
    const values=await showFormDialog('Conciliar cobro',[{name:'invoice',label:'Factura',type:'select',required:true,options:invoices.map(invoice=>({value:String(invoice.id),label:`${invoice.numero_factura||'Borrador'} · ${invoice.razon_social}`}))},{name:'amount',label:'Importe a aplicar',type:'number',min:'0.01',step:'0.01',required:true}],'Conciliar');if(!values)return;
    try{await api(`/api/reconciliation/${el.getAttribute('data-apply-movement')}/apply`,{method:'POST',body:JSON.stringify({factura_id:Number(values.invoice),importe:Number(values.amount)})});toast('Cobro conciliado');await refreshAll()}catch(error){toast((error as Error).message)}
  }));
  // UI-17 (CU-35 FA-3; RB-40, Q-12): devolver lo cobrado de más por el mismo medio y a la misma cuenta.
  document.querySelectorAll('[data-refund-movement]').forEach(el=>el.addEventListener('click',async()=>{
    const m=movements[Number(el.getAttribute('data-refund-index'))];if(!m)return;
    const sinAplicar=Number(m.sin_aplicar), aplicado=Number(m.importe)-sinAplicar;
    const values=await showFormDialog('Devolver excedente',[
      {name:'amount',label:'Importe a devolver',type:'number',min:'0.01',step:'0.01',value:sinAplicar.toFixed(2),required:true,hint:'Por defecto, todo lo que no se ha aplicado a la factura.'},
      {name:'reason',label:'Motivo',type:'textarea',placeholder:'Explica por qué se devuelve el importe',required:true},
      {name:'fail',label:'Respuesta del proveedor (simulación de la demo)',type:'select',options:[{value:'no',label:'Aceptada'},{value:'si',label:'Rechazada (para probar el fallo)'}]}
    ],'Devolver','',{eyebrow:'Cobros',layout:'sheet',
      info:['Se devolverá por ',{b:m.origen==='BANCO'?'transferencia bancaria':'pasarela de pago'},` a la misma cuenta desde la que pagó ${m.razon_social||'el cliente'}. No se puede elegir otra cuenta.`],
      summary:[{label:'Cobro',value:money(m.importe,m.moneda)},{label:'Factura',extra:m.numero_factura?String(m.numero_factura):'',value:money(aplicado,m.moneda)},{label:'Sin aplicar',value:money(sinAplicar,m.moneda)}]});
    if(!values?.reason.trim())return;
    try{const r=await api(`/api/reconciliation/${el.getAttribute('data-refund-movement')}/refund`,{method:'POST',body:JSON.stringify({importe:Number(values.amount),motivo:values.reason.trim(),simular_fallo:values.fail==='si'})}) as JsonRecord;toast(r.estado==='ejecutada'?'Devolución ejecutada':'El proveedor rechazó la devolución: el importe sigue sin aplicar');await refreshAll()}catch(error){toast((error as Error).message)}
  }));
  document.querySelectorAll('[data-undo-conciliation]').forEach(el=>el.addEventListener('click',async()=>{
    const values=await showFormDialog('Deshacer conciliación',[{name:'reason',label:'Motivo obligatorio',type:'textarea',value:'Corrección administrativa',required:true}],'Deshacer');
    if(!values?.reason.trim())return;
    try{await api(`/api/reconciliation/${el.getAttribute('data-undo-conciliation')}/undo`,{method:'POST',body:JSON.stringify({reason:values.reason.trim()})});toast('Conciliación deshecha');await refreshAll()}catch(error){toast((error as Error).message)}
  }));
}

async function loadMessages() {
  const messages=await api('/api/messages') as JsonRecord[];
  document.querySelector('#messages')!.innerHTML=`<div class="section-head"><div><p class="eyebrow">Envíos y comunicaciones</p><h2>Estado de entrega</h2></div></div>
    ${messages.length?`<div class="table-wrap"><table class="mobile-table"><thead><tr><th>Factura</th><th>Cliente</th><th>Canal</th><th>Destinatario</th><th>Estado</th><th>Fecha</th></tr></thead><tbody>${messages.map(m=>`<tr><td data-label="Factura">${m.numero_factura||'-'}</td><td data-label="Cliente">${m.razon_social||'-'}</td><td data-label="Canal">${m.canal||m.canal_preferido||'email'}</td><td data-label="Destinatario">${m.contacto_nombre||m.contacto_email||'-'}</td><td data-label="Estado"><span class="status ${statusTone(m.estado_entrega)}">${m.estado_entrega}</span></td><td data-label="Fecha">${new Date(m.fecha).toLocaleString('es-ES')}</td></tr>`).join('')}</tbody></table></div>`:'<div class="empty">No hay envíos registrados.</div>'}`;
}

// Herramientas de demostración (Planificador y datos ficticios): en Configuración, como en los bocetos v2,
// para que el Dashboard quede para el trabajo diario.
// Configuración con pliegues (13/12/2026): los parámetros generales abiertos y el resto plegado.
// Se recuerda qué está abierto para que no se cierre al guardar y volver a pintar la página.
const configFoldsOpen=new Set<string>(['global','alertas']);
function bindConfigFolds(){
  document.querySelectorAll<HTMLDetailsElement>('#config details[data-fold]').forEach(fold=>{
    const key=fold.dataset.fold||'';fold.open=configFoldsOpen.has(key);
    fold.addEventListener('toggle',()=>{if(fold.open)configFoldsOpen.add(key);else configFoldsOpen.delete(key)});
  });
}

async function renderDemoTools() {
  const slot=document.querySelector('#demoToolsSlot'); if(!slot) return;
  const role=(document.querySelector('#roleSelect') as HTMLSelectElement)?.value;
  const data=await api('/api/dashboard') as JsonRecord;
  const recurring=data.procesos?.find((process:JsonRecord)=>process.tipo==='facturacion_recurrente');
  const backup=data.procesos?.find((process:JsonRecord)=>process.tipo==='copia_seguridad'||process.tipo==='carga_datos_demo');
  const recentProcesses=(data.procesos||[]).slice(0,8);
  slot.innerHTML=`<details class="panel fold-panel demo-fold" data-fold="demo"><summary><span><p class="eyebrow">Solo superadministración</p><h2>Herramientas de demostración</h2><small>Planificador y datos ficticios</small></span></summary>
    <div class="panel-grid">
      <article class="panel"><div class="panel-head"><div><p class="eyebrow">Planificador</p><h2>Estado de tareas</h2></div></div>
        <div class="task-list"><div><span>Última generación recurrente</span><strong>${recurring?new Date(recurring.fecha).toLocaleString('es-ES'):'Pendiente'}</strong></div><div><span>Último backup</span><strong>${backup?new Date(backup.fecha).toLocaleString('es-ES'):'Pendiente'}</strong></div></div><div class="planner-history">${recentProcesses.map((process:JsonRecord)=>`<div><span><strong>${process.tipo}</strong><small>${process.mensaje||''}</small></span><time>${new Date(process.fecha).toLocaleString('es-ES')}</time></div>`).join('')||'<p class="muted">Sin ejecuciones registradas.</p>'}</div>
        ${true?`<div class="planner-actions"><button class="secondary" data-planner="generacion_recurrente">Generar recurrentes</button><button class="secondary" data-planner="emisiones_programadas">Emitir programadas</button><button class="secondary" data-planner="recordatorios">Enviar recordatorios</button><button class="secondary" data-planner="acciones_masivas">Simular acción masiva</button><button class="secondary" data-planner="revision_vencimientos">Actualizar vencimientos</button><button class="secondary" data-planner="caducidad_delegaciones">Caducar delegaciones</button><button class="secondary" data-planner="campana_anual">Campaña anual</button>${role==='superadministrador'?'<button class="secondary" data-planner="backup">Simular backup</button><button class="danger secondary" data-planner="restaurar_backup">Simular restauración</button>':''}</div>`:''}
      </article>
      ${role!=='operativo'?`<article class="panel"><div class="panel-head"><div><p class="eyebrow">Demostración</p><h2>Datos ficticios</h2></div><div class="section-actions"><button class="secondary" id="downloadCsv">Descargar CSV</button><button id="importCsv">Importar CSV</button></div></div>
        <p class="muted">Carga 30 clientes con facturas pagadas, vencidas, parciales, borradores y pendientes de aprobación.</p>
        <button class="secondary" id="resetDemo">Restaurar datos base</button></article>`:''}
    </div></details>`;
  bindConfigFolds();
  document.querySelectorAll('[data-planner]').forEach(button=>button.addEventListener('click',async()=>{
    const task=button.getAttribute('data-planner');
    let body:JsonRecord={};
    if(task==='acciones_masivas'){
      const values=await showFormDialog('Simular acción masiva',[{name:'action',label:'Acción',value:'Revisar clientes y facturas',required:true},{name:'count',label:'Número de registros',type:'number',value:'25',min:'1',required:true}],'Registrar simulación');
      if(!values)return;const count=Number(values.count);if(!Number.isInteger(count)||count<1){toast('Indique un número de registros válido');return}body={action:values.action.trim(),count};
    }
    try{const result=await api(`/api/planner/${task}/run`,{method:'POST',body:JSON.stringify(body)}) as JsonRecord;toast(result.procesos?.[0]?.mensaje||'Tarea del Planificador completada');await refreshAll()}catch(error){toast((error as Error).message)}
  }));
  const resetButton = document.querySelector('#resetDemo') as HTMLButtonElement | null;
  if (resetButton) resetButton.hidden = false;
  document.querySelector('#downloadCsv')?.addEventListener('click',()=>openAuthenticated('/api/demo/emulation-csv'));
  document.querySelector('#importCsv')?.addEventListener('click', async () => {
    try {
      const preview=await api('/api/demo/csv-preview') as JsonRecord;
      if(!await showConfirmDialog('Importar CSV demo',`Se cargarán ${preview.total} clientes ficticios. ¿Continuar?`,'Importar'))return;
      const result=await api('/api/demo/import-csv',{method:'POST',body:'{}'}) as JsonRecord;
      toast(`CSV: ${result.created} clientes, ${result.invoicesCreated} facturas, ${result.duplicated} duplicados`);
      await refreshAll();
    } catch(error){toast((error as Error).message)}
  });
  document.querySelector('#resetDemo')?.addEventListener('click', async () => {
    try { await api('/api/demo/reset',{method:'POST',body:'{}'}); storeToken(''); showLoginModal('Datos de demostración restaurados. Las sesiones se han cerrado: vuelve a iniciar sesión.'); }
    catch (error) { toast((error as Error).message); }
  });
}

async function loadConfig() {
  const [config,audit,series,periods,alertRows,reminder]=await Promise.all([api('/api/config'),api('/api/audit'),api('/api/series'),api('/api/accounting-periods'),api('/api/alert-config'),api('/api/reminders')]) as [JsonRecord[],JsonRecord[],JsonRecord[],JsonRecord[],JsonRecord[],JsonRecord];
  const alerts=Object.fromEntries(alertRows.map(row=>[row.clave,Number(row.valor)]));
  const current=new Date();
  const year=current.getFullYear();
  const month=current.getMonth()+1;
  const ordinary=series.find(s=>s.tipo==='ordinaria')||{id:0,prefijo:'TB',siguiente_numero:1001,activa:true};
  let visibleAudit=audit;
  const auditRows=(rows:JsonRecord[])=>rows.map((entry,index)=>`<tr><td data-label="Fecha">${new Date(entry.fecha).toLocaleString('es-ES')}</td><td data-label="Usuario">${entry.usuario_nombre||'Sistema'}</td><td data-label="Acción"><span class="status ${statusTone(entry.accion)}">${entry.accion}</span></td><td data-label="Entidad">${entry.entidad_afectada}</td><td data-label="Detalle"><button class="icon-action" data-audit-detail="${index}">Ver</button></td></tr>`).join('');
  document.querySelector('#config')!.innerHTML=`<div class="config-grid"><details class="panel fold-panel" data-fold="global"><summary><span><p class="eyebrow">Global</p><h2>Umbral y numeración</h2><small>Umbral de aprobación y serie de las facturas</small></span></summary>
    <form id="configForm" class="form-grid"><label class="span-2">Importe (€)<input name="value" type="number" value="${config.find(c=>c.clave==='umbral_aprobacion')?.valor||5000}" required></label><div class="form-actions span-2"><button type="submit">Guardar umbral</button></div></form>
    <form id="seriesForm" class="form-grid"><label>Prefijo<input name="prefijo" value="${ordinary.prefijo}" maxlength="20" required></label><label>Próximo número<input name="siguiente_numero" type="number" min="1" value="${ordinary.siguiente_numero}" required></label><label class="span-2"><span>Serie activa</span><input name="activa" type="checkbox" ${ordinary.activa?'checked':''}></label><div class="form-actions span-2"><button type="submit">Guardar serie</button></div></form></details>
    <details class="panel fold-panel" data-fold="alertas"><summary><span><p class="eyebrow">Alertas</p><h2>Umbrales operativos</h2><small>Cuándo avisar por vencimientos, deuda, envíos fallidos y revisiones</small></span></summary><form id="alertConfigForm" class="form-grid"><label>Días vencida<input name="overdueDays" type="number" min="1" value="${alerts.alerta_dias_vencido||30}" required></label><label>Deuda máxima (€)<input name="debtLimit" type="number" min="1" value="${alerts.alerta_limite_deuda||10000}" required></label><label>Fallos de envío<input name="failedSends" type="number" min="1" value="${alerts.alerta_envios_fallidos||3}" required></label><label>Revisión sin atender (días)<input name="reviewDays" type="number" min="1" value="${alerts.alerta_revision_dias||7}" required></label><div class="form-actions span-2"><button type="submit">Guardar umbrales</button></div></form></details>
    <details class="panel fold-panel" data-fold="recordatorios"><summary><span><p class="eyebrow">Comunicaciones</p><h2>Recordatorios de cobro</h2><small>${reminder.activa?`Activos · cada ${reminder.cadencia_dias} días desde ${reminder.dias_tras_vencimiento} días de vencida`:'Desactivados'}</small></span></summary><form id="reminderConfigForm" class="form-grid"><label class="span-2 check-row"><input name="activa" type="checkbox" ${reminder.activa?'checked':''}><span>Enviar recordatorios automáticos</span></label><label>Días tras el vencimiento<input name="dias" type="number" min="0" value="${reminder.dias_tras_vencimiento}" required></label><label>Cadencia (días entre recordatorios)<input name="cadencia" type="number" min="1" value="${reminder.cadencia_dias}" required></label><label class="span-2">Asunto de la plantilla<input name="asunto" maxlength="200" value="${reminder.plantilla_asunto||''}"></label><label class="span-2">Texto de la plantilla<textarea name="cuerpo" rows="5">${reminder.plantilla_cuerpo||''}</textarea></label><p class="muted span-2">Plantilla en español. No se envían a facturas pagadas, en disputa ni con los recordatorios pausados por una incidencia.</p><div class="form-actions span-2"><button type="submit">Guardar recordatorios</button></div></form></details>
    <details class="panel fold-panel" data-fold="cierre"><summary><span><p class="eyebrow">Contabilidad</p><h2>Cierre mensual</h2><small>Periodo actual ${String(month).padStart(2,'0')}/${year} · ${periods.filter((p:JsonRecord)=>p.estado==='cerrado').length} cerrado${periods.filter((p:JsonRecord)=>p.estado==='cerrado').length===1?'':'s'}</small></span></summary><div class="form-grid"><p class="span-2">Periodo: ${String(month).padStart(2,'0')}/${year}</p><div class="form-actions span-2"><button id="closePeriod" type="button">Cerrar periodo</button></div></div><div class="assignment-list">${periods.map((p:JsonRecord)=>`<div><span>${p.tipo} · ${p.inicio} a ${p.fin}<small>${p.estado}${p.motivo_reapertura?' · '+p.motivo_reapertura:''}</small></span>${p.estado==='cerrado'?`<button class="secondary" data-reopen-period="${p.id}">Reabrir</button>`:''}</div>`).join('')}</div></details>
    <details class="panel fold-panel audit-panel" data-fold="auditoria"><summary><span><p class="eyebrow">Trazabilidad</p><h2>Registro de auditoría</h2><small>${audit.length} registro${audit.length===1?'':'s'}</small></span></summary><div class="section-actions fold-actions"><button id="exportAudit" class="secondary">Exportar CSV</button></div>
    <form id="auditFilter" class="form-grid audit-filter"><label>Texto<input id="auditQuery" type="search" placeholder="Texto libre"></label><label>Usuario<input id="auditUser" type="search" placeholder="Nombre o ID"></label><label>Acción<input id="auditAction" type="text" placeholder="Ej. EMITIR_FACTURA"></label><label>Entidad<input id="auditEntity" type="search" placeholder="Ej. factura"></label><label>Desde<input id="auditFrom" type="date"></label><label>Hasta<input id="auditTo" type="date"></label><div class="form-actions span-2"><button type="submit">Filtrar auditoría</button></div></form>
    <div class="table-wrap"><table class="mobile-table"><thead><tr><th>Fecha</th><th>Usuario</th><th>Acción</th><th>Entidad</th><th>Detalle</th></tr></thead><tbody>${auditRows(visibleAudit)}</tbody></table></div></details></div>`;
  bindConfigFolds();
  const auditCriteria=()=>{
    const params=new URLSearchParams();
    const values:Record<string,string>={
      q:(document.querySelector('#auditQuery') as HTMLInputElement)?.value.trim()||'',
      user:(document.querySelector('#auditUser') as HTMLInputElement)?.value.trim()||'',
      action:(document.querySelector('#auditAction') as HTMLInputElement)?.value.trim()||'',
      entity:(document.querySelector('#auditEntity') as HTMLInputElement)?.value.trim()||'',
      from:(document.querySelector('#auditFrom') as HTMLInputElement)?.value||'',
      to:(document.querySelector('#auditTo') as HTMLInputElement)?.value||''
    };
    Object.entries(values).forEach(([key,value])=>{if(value)params.set(key,value)});
    return params;
  };
  document.querySelector('#exportAudit')?.addEventListener('click',()=>openAuthenticated(`/api/audit/export.csv?${auditCriteria().toString()}`));
  const bindAuditDetails=()=>document.querySelectorAll('[data-audit-detail]').forEach(button=>button.addEventListener('click',()=>{
    const entry=visibleAudit[Number(button.getAttribute('data-audit-detail'))];if(!entry)return;
    const modal=document.querySelector('#modal') as HTMLElement;modal.hidden=false;
    modal.innerHTML='<div class="modal-card"><div class="modal-head"><h2>Detalle de auditoría</h2><button class="icon-btn" data-close>×</button></div><dl class="detail-list"><div><dt>Fecha</dt><dd class="audit-meta-date"></dd></div><div><dt>Usuario</dt><dd class="audit-meta-user"></dd></div><div><dt>Acción</dt><dd class="audit-meta-action"></dd></div><div><dt>Entidad</dt><dd class="audit-meta-entity"></dd></div></dl><h3>Valor anterior</h3><pre class="audit-value audit-old"></pre><h3>Valor nuevo</h3><pre class="audit-value audit-new"></pre></div>';
    modal.querySelector('.audit-meta-date')!.textContent=new Date(entry.fecha).toLocaleString('es-ES');
    modal.querySelector('.audit-meta-user')!.textContent=entry.usuario_nombre||'Sistema';
    modal.querySelector('.audit-meta-action')!.textContent=entry.accion;
    modal.querySelector('.audit-meta-entity')!.textContent=entry.entidad_afectada;
    modal.querySelector('.audit-old')!.textContent=entry.valor_anterior?textoPlano(JSON.stringify(entry.valor_anterior,null,2)):'Sin valor anterior';
    modal.querySelector('.audit-new')!.textContent=entry.valor_nuevo?textoPlano(JSON.stringify(entry.valor_nuevo,null,2)):'Sin valor nuevo';
    modal.querySelector('[data-close]')?.addEventListener('click',()=>modal.hidden=true);
  }));
  bindAuditDetails();
  document.querySelector('#auditFilter')?.addEventListener('submit',async event=>{event.preventDefault();try{visibleAudit=await api(`/api/audit?${auditCriteria().toString()}`) as JsonRecord[];const tbody=document.querySelector('.audit-panel tbody');if(tbody)tbody.innerHTML=auditRows(visibleAudit)||'<tr><td colspan="5">Sin coincidencias</td></tr>';bindAuditDetails();toast('Auditoría filtrada')}catch(error){toast((error as Error).message)}});
  document.querySelector('#configForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);try{await api('/api/config/umbral_aprobacion',{method:'PUT',body:JSON.stringify({value:data.get('value')})});toast('Umbral actualizado');await loadConfig()}catch(e){toast((e as Error).message)}});
  document.querySelector('#reminderConfigForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);try{await api('/api/reminders',{method:'PUT',body:JSON.stringify({activa:data.get('activa')==='on',dias_tras_vencimiento:Number(data.get('dias')),cadencia_dias:Number(data.get('cadencia')),plantilla_asunto:String(data.get('asunto')||''),plantilla_cuerpo:String(data.get('cuerpo')||'')})});toast('Recordatorios guardados');await loadConfig()}catch(error){toast((error as Error).message)}});
  document.querySelector('#alertConfigForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);try{await api('/api/alert-config',{method:'PUT',body:JSON.stringify({overdueDays:Number(data.get('overdueDays')),debtLimit:Number(data.get('debtLimit')),failedSends:Number(data.get('failedSends')),reviewDays:Number(data.get('reviewDays'))})});toast('Umbrales de alerta guardados');await loadConfig()}catch(error){toast((error as Error).message)}});
  document.querySelector('#closePeriod')?.addEventListener('click',async()=>{try{await api(`/api/accounting-periods/${year}/${month}/close`,{method:'POST',body:'{}'});toast('Periodo cerrado');await loadConfig()}catch(error){toast((error as Error).message)}});
  document.querySelectorAll('[data-reopen-period]').forEach(button=>button.addEventListener('click',async()=>{const role=(document.querySelector('#roleSelect') as HTMLSelectElement)?.value;if(role!=='superadministrador'){toast('Solo Superadministrador puede reabrir');return}const values=await showFormDialog('Reabrir periodo',[{name:'reason',label:'Motivo obligatorio',type:'textarea',value:'Corrección contable',required:true}],'Reabrir', 'La acción quedará registrada en auditoría.');if(!values?.reason.trim())return;try{await api(`/api/accounting-periods/${button.getAttribute('data-reopen-period')}/reopen`,{method:'POST',body:JSON.stringify({reason:values.reason.trim()})});toast('Periodo reabierto');await loadConfig()}catch(error){toast((error as Error).message)}}));
  document.querySelector('#seriesForm')?.addEventListener('submit',async event=>{event.preventDefault();const data=new FormData(event.target as HTMLFormElement);if(!ordinary.id)return;try{await api(`/api/series/${ordinary.id}`,{method:'PUT',body:JSON.stringify({prefijo:data.get('prefijo'),siguiente_numero:Number(data.get('siguiente_numero')),activa:data.get('activa')==='on'})});toast('Serie actualizada');await loadConfig()}catch(e){toast((e as Error).message)}});
  // Las herramientas de demostración van antes de la auditoría, que es larga.
  const auditPanel=document.querySelector('#config .audit-panel');
  if(auditPanel) auditPanel.insertAdjacentHTML('beforebegin','<div id="demoToolsSlot" class="demo-tools"></div>');
  else document.querySelector('#config')!.insertAdjacentHTML('beforeend','<div id="demoToolsSlot" class="demo-tools"></div>');
  await renderDemoTools();
}

// Abrir desde la búsqueda: se cargan los datos completos, como si se abriera desde su pantalla.
async function openClientById(id:string){
  try{
    const role=(document.querySelector('#roleSelect') as HTMLSelectElement)?.value;
    const admin=role==='administrador'||role==='superadministrador';
    const [clients,users,assignments]=await Promise.all([api('/api/clients'),admin?api('/api/users'):Promise.resolve([]),admin?api('/api/assignments'):Promise.resolve([])]) as [JsonRecord[],JsonRecord[],JsonRecord[]];
    const client=clients.find(c=>String(c.id)===id);
    if(!client){toast('Este cliente no pertenece a tu cartera');return}
    await activateTab('clients');
    await showClientDetail(client,users,assignments);
  }catch(error){toast((error as Error).message)}
}
async function openInvoiceById(id:string){
  try{
    const [invoices,clients]=await Promise.all([api('/api/invoices'),api('/api/clients')]) as [JsonRecord[],JsonRecord[]];
    const invoice=invoices.find(i=>String(i.id)===id);
    if(!invoice){toast('No tienes acceso a esta factura');return}
    await activateTab('invoices');
    showInvoiceActions(invoice,clients);
  }catch(error){toast((error as Error).message)}
}

async function runGlobalSearch() {
  const term=(document.querySelector('#globalSearch') as HTMLInputElement)?.value.trim();
  if(!term)return;
  try{
    const result=await api(`/api/search?q=${encodeURIComponent(term)}`) as JsonRecord;
    const modal=document.querySelector('#modal') as HTMLElement;modal.hidden=false;
    // Cada resultado se puede abrir: el cliente abre su ficha y la factura sus acciones.
    modal.innerHTML=`<div class="modal-card search-results"><div class="modal-head"><div><p class="eyebrow">Búsqueda</p><h2>Resultados para «${term.replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] as string))}»</h2></div><button class="icon-btn" data-close>×</button></div>
      <p class="eyebrow">Clientes (${result.clientes.length})</p><div class="search-list">${result.clientes.length?result.clientes.map((c:JsonRecord)=>`<button type="button" class="search-item" data-open-client="${c.id}"><span><strong>${c.razon_social}</strong><small>${c.identificador_fiscal} · ${c.pais}</small></span><span class="status ${statusTone(c.estado_cliente)}">${c.estado_cliente}</span><span class="search-go" aria-hidden="true">›</span></button>`).join(''):'<p class="muted">Sin coincidencias.</p>'}</div>
      <p class="eyebrow">Facturas (${result.facturas.length})</p><div class="search-list">${result.facturas.length?result.facturas.map((f:JsonRecord)=>`<button type="button" class="search-item" data-open-invoice="${f.id}"><span><strong>${f.numero_factura||'Sin emitir'}</strong><small>${f.razon_social} · ${money(f.total)}</small></span><span class="status ${statusTone(f.estado_cobro||f.estado_documental)}">${f.estado_cobro||f.estado_documental}</span><span class="search-go" aria-hidden="true">›</span></button>`).join(''):'<p class="muted">Sin coincidencias.</p>'}</div></div>`;
    modal.querySelectorAll('[data-close]').forEach(close=>close.addEventListener('click',()=>modal.hidden=true));
    modal.querySelectorAll('[data-open-client]').forEach(el=>el.addEventListener('click',()=>openClientById(String(el.getAttribute('data-open-client')))));
    modal.querySelectorAll('[data-open-invoice]').forEach(el=>el.addEventListener('click',()=>openInvoiceById(String(el.getAttribute('data-open-invoice')))));
    (modal.querySelector('.search-item') as HTMLButtonElement|null)?.focus();
  }catch(error){toast((error as Error).message)}
}

document.querySelector('#searchButton')?.addEventListener('click',runGlobalSearch);
(document.querySelector('#globalSearch') as HTMLInputElement|null)?.addEventListener('keydown',(event:KeyboardEvent)=>{if(event.key==='Enter')runGlobalSearch()});
// Búsquedas guardadas: un solo botón con su menú, como en los bocetos v2.
const savedSearchMenu=document.querySelector('#savedSearchMenu') as HTMLElement|null;
const savedSearchToggle=document.querySelector('#savedSearchToggle') as HTMLButtonElement|null;
const readSavedSearches=()=>{try{return JSON.parse(localStorage.getItem('turbineSavedSearches')||'[]') as string[]}catch{return []}};
function renderSavedSearches(){
  const list=document.querySelector('#savedSearchList'); if(!list) return;
  const values=readSavedSearches();
  list.innerHTML=values.length?values.map((term,i)=>`<button type="button" class="saved-menu-item" data-saved-search="${i}">${textoPlano(term).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c] as string))}</button>`).join(''):'<p class="saved-menu-empty">Aún no hay búsquedas guardadas.</p>';
  list.querySelectorAll('[data-saved-search]').forEach(el=>el.addEventListener('click',()=>{const term=values[Number(el.getAttribute('data-saved-search'))];const input=document.querySelector('#globalSearch') as HTMLInputElement;input.value=term;closeSavedSearches();runGlobalSearch()}));
}
function closeSavedSearches(){if(savedSearchMenu)savedSearchMenu.hidden=true;savedSearchToggle?.setAttribute('aria-expanded','false')}
savedSearchToggle?.addEventListener('click',event=>{event.stopPropagation();if(!savedSearchMenu)return;const open=savedSearchMenu.hidden;renderSavedSearches();savedSearchMenu.hidden=!open;savedSearchToggle.setAttribute('aria-expanded',String(open))});
savedSearchMenu?.addEventListener('click',event=>event.stopPropagation());
document.addEventListener('click',closeSavedSearches);
document.querySelector('#saveSearchButton')?.addEventListener('click',()=>{const input=document.querySelector('#globalSearch') as HTMLInputElement;const term=input.value.trim();if(!term){toast('Escribe una búsqueda para guardarla');return}const values=readSavedSearches();if(!values.includes(term))values.push(term);try{localStorage.setItem('turbineSavedSearches',JSON.stringify(values))}catch{/* sin almacenamiento */}renderSavedSearches();toast('Búsqueda guardada en este navegador')});

// Barra inferior en el móvil: «Más» abre el resto de secciones que el rol puede usar y el cambio de cuenta.
const moreMenu=document.querySelector('#moreMenu') as HTMLElement|null;
const moreButton=document.querySelector('#moreButton') as HTMLButtonElement|null;
function closeMoreMenu(){if(moreMenu)moreMenu.hidden=true;moreButton?.setAttribute('aria-expanded','false')}
moreButton?.addEventListener('click',event=>{
  event.stopPropagation(); if(!moreMenu) return;
  if(!moreMenu.hidden){closeMoreMenu();return}
  const main=['dashboard','clients','invoices','incidents'];
  const items=Array.from(document.querySelectorAll('#tabs [data-tab]')).filter(b=>!(b as HTMLElement).hidden&&!main.includes(String(b.getAttribute('data-tab'))));
  moreMenu.innerHTML=items.map(b=>`<button type="button" data-more-tab="${b.getAttribute('data-tab')}">${b.textContent}</button>`).join('')+'<button type="button" data-more-account>Cambiar de cuenta</button>';
  moreMenu.querySelectorAll('[data-more-tab]').forEach(el=>el.addEventListener('click',()=>{closeMoreMenu();activateTab(String(el.getAttribute('data-more-tab')))}));
  moreMenu.querySelector('[data-more-account]')?.addEventListener('click',()=>{closeMoreMenu();(document.querySelector('#identityButton') as HTMLButtonElement|null)?.click()});
  moreMenu.hidden=false; moreButton.setAttribute('aria-expanded','true');
});
moreMenu?.addEventListener('click',event=>event.stopPropagation());
document.addEventListener('click',closeMoreMenu);

async function refreshAll(){
  const role=(document.querySelector('#roleSelect') as HTMLSelectElement)?.value;
  const loads=[loadClients(),loadInvoices(),loadIncidents()];
  if(role==='administrador'||role==='superadministrador') loads.push(loadUsers());
  loads.push(loadMessages());
  if(role==='administrador'||role==='superadministrador') loads.push(loadReconciliation());
  loads.push(loadDashboard());
  if(role==='administrador'||role==='superadministrador') loads.push(loadApprovals());
  if(role==='superadministrador') loads.push(loadConfig());
  await Promise.all(loads);
}

async function activateTab(name:string){
  document.querySelectorAll('.view').forEach(v=>v.classList.remove('active'));document.querySelector(`#${name}`)?.classList.add('active');
  document.querySelectorAll('[data-tab]').forEach(b=>b.classList.toggle('active',b.getAttribute('data-tab')===name));
  document.querySelector('#pageTitle')!.textContent={dashboard:'Dashboard',clients:'Clientes',invoices:'Facturas',incidents:'Incidencias',users:'Usuarios',approvals:'Aprobaciones',messages:'Mensajes',reconciliation:'Cobros',config:'Configuración'}[name]||name;
}

function updateRoleNavigation() {
  const role = (document.querySelector('#roleSelect') as HTMLSelectElement)?.value;
  document.querySelectorAll('[data-tab="users"],[data-tab="approvals"],[data-tab="reconciliation"],[data-tab="config"]').forEach(button => {
    const tab=button.getAttribute('data-tab');
    (button as HTMLElement).hidden = (role==='operativo'&&(tab==='dashboard'||tab==='users'||tab==='approvals'||tab==='reconciliation'||tab==='config')) || (role==='administrador'&&tab==='config');
  });
  const activeView=document.querySelector('.view.active')?.id;
  if(role==='operativo'&&(activeView==='approvals'||activeView==='reconciliation'||activeView==='config')) {
    activateTab('clients');
  } else if(role==='administrador'&&activeView==='config') {
    activateTab('dashboard');
  }
}

document.querySelectorAll('[data-tab]').forEach(button=>button.addEventListener('click',()=>activateTab(button.getAttribute('data-tab')||'dashboard')));
document.querySelector('#identityButton')?.addEventListener('click',()=>showIdentityModal());
document.querySelector('#sidebarLogin')?.addEventListener('click',()=>sessionToken?showIdentityModal():showLoginModal());
const identityButton=document.querySelector('#identityButton') as HTMLButtonElement|null;
if(identityButton) renderIdentity(identityButton,null,'');

// Aplica en la interfaz el usuario que devuelve el servidor tras validar la sesión.
function applySession(user: JsonRecord){
  document.body.classList.remove('no-session');
  activeUserId=Number(user.id);
  demoUsers[activeUserId]={ name:String(user.nombre), role:String(user.rol), email:String(user.email) };
  const roleSelect=document.querySelector('#roleSelect') as HTMLSelectElement;
  roleSelect.value=String(user.rol);
  const button=document.querySelector('#identityButton') as HTMLButtonElement;
  renderIdentity(button,textoPlano(user.nombre),String(user.rol));
  const sidebar=document.querySelector('#sidebarLogin strong');
  if(sidebar) sidebar.textContent=textoPlano(user.nombre);
  const sidebarSmall=document.querySelector('#sidebarLogin small');
  if(sidebarSmall) sidebarSmall.textContent='Cambiar de cuenta';
  const avatar=document.querySelector('#sidebarLogin .account-avatar');
  if(avatar) avatar.textContent=textoPlano(user.nombre).charAt(0);
  updateRoleNavigation();
  if(user.rol==='operativo') activateTab('clients');
}

async function login(email: string, password: string){
  const previous=sessionToken;
  const result=await api('/api/auth/login',{method:'POST',body:JSON.stringify({email,password})}) as JsonRecord;
  storeToken(String(result.token));
  // Al cambiar de cuenta se cierra en el servidor la sesión anterior (no queda abierta hasta caducar).
  if(previous&&previous!==sessionToken) fetch('/api/auth/logout',{method:'POST',headers:{'Content-Type':'application/json',Authorization:`Bearer ${previous}`},body:'{}'}).catch(()=>{});
  applySession(result.usuario);
  await refreshAll();
  return result.usuario as JsonRecord;
}

async function logout(){
  try{await api('/api/auth/logout',{method:'POST',body:'{}'})}catch(_e){/* la sesión ya no era válida */}
  storeToken('');
  showLoginModal();
}
function showLoginModal(message='',presetEmail=''){
  // Sin sesión no se muestra nada de la cuenta anterior.
  if(!sessionToken){
    document.body.classList.add('no-session');
    const button=document.querySelector('#identityButton') as HTMLButtonElement|null;
    if(button) renderIdentity(button,null,'');
    const sidebar=document.querySelector('#sidebarLogin strong'); if(sidebar) sidebar.textContent='Acceso';
    const sidebarSmall=document.querySelector('#sidebarLogin small'); if(sidebarSmall) sidebarSmall.textContent='Iniciar sesión';
  }
  const modal=document.querySelector('#modal') as HTMLElement;
  modal.hidden=false;
  const email=presetEmail||demoUsers[activeUserId]?.email||'ana@turbine.local';
  modal.innerHTML=`<div class="modal-card login-card">${sessionToken?'':'<img class="login-mascot" src="mascota.png" alt="Turbine Billing">'}<div class="modal-head"><div><p class="eyebrow">Acceso</p><h2>${presetEmail&&sessionToken?'Cambiar de cuenta':'Iniciar sesión'}</h2></div>${sessionToken?'<button class="icon-btn" data-close>×</button>':''}</div>
    <form id="loginForm" class="form-grid"><label class="span-2">Correo<input name="email" type="email" value="${email}" autocomplete="username" required></label><label class="span-2">Contraseña<input name="password" type="password" autocomplete="current-password" required></label>
    <p class="span-2 forgot-row"><button type="button" class="link-button" id="forgotLink">¿Olvidaste la contraseña?</button></p>
    <p class="span-2 login-error" role="alert" ${message?'':'hidden'}>${message}</p>
    <p class="span-2"><small>Demostración: cuentas de <em>@turbine.local</em> con la contraseña <strong>demo</strong>. La cuenta se bloquea 15 minutos tras 5 intentos fallidos.</small></p>
    <div class="form-actions span-2"><button type="submit">Entrar</button></div></form></div>`;
  modal.querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',()=>modal.hidden=true));
  (modal.querySelector('input[name="password"]') as HTMLInputElement|null)?.focus();
  modal.querySelector('#forgotLink')?.addEventListener('click',()=>showForgotModal(String((modal.querySelector('input[name="email"]') as HTMLInputElement).value||'').trim()));
  modal.querySelector('#loginForm')?.addEventListener('submit',async event=>{
    event.preventDefault();
    const data=new FormData(event.target as HTMLFormElement);
    const errorBox=modal.querySelector('.login-error') as HTMLElement;
    try{
      await login(String(data.get('email')).trim().toLowerCase(),String(data.get('password')));
      modal.hidden=true;
      toast('Sesión iniciada');
    }catch(error){
      errorBox.textContent=(error as Error).message;errorBox.hidden=false;
      (modal.querySelector('input[name="password"]') as HTMLInputElement).value='';
    }
  });
}

// UI-01 ¿Olvidaste la contraseña? (CU-48 FA-1): pide el correo y siempre responde lo mismo, exista o no la cuenta.
function showForgotModal(email=''){
  const modal=document.querySelector('#modal') as HTMLElement;
  modal.hidden=false;
  modal.innerHTML=`<div class="modal-card login-card"><div class="modal-head"><div><p class="eyebrow">Acceso</p><h2>Recuperar la contraseña</h2></div></div>
    <form id="forgotForm" class="form-grid"><p class="span-2 muted">Escribe el correo de tu cuenta y te enviaremos un enlace para elegir una contraseña nueva. El enlace caduca a las 24 horas.</p>
    <label class="span-2">Correo<input name="email" type="email" autocomplete="username" required></label>
    <p class="span-2 login-error" role="alert" hidden></p><p class="span-2 forgot-sent" role="status" hidden></p>
    <div class="form-actions span-2"><button type="button" class="secondary" data-back>Volver</button><button type="submit">Enviar enlace</button></div></form></div>`;
  const input=modal.querySelector('input[name="email"]') as HTMLInputElement;input.value=email;input.focus();
  modal.querySelector('[data-back]')?.addEventListener('click',()=>showLoginModal('',input.value.trim()));
  modal.querySelector('#forgotForm')?.addEventListener('submit',async event=>{
    event.preventDefault();
    const submit=modal.querySelector('button[type="submit"]') as HTMLButtonElement;const errorBox=modal.querySelector('.login-error') as HTMLElement;const sent=modal.querySelector('.forgot-sent') as HTMLElement;
    submit.disabled=true;errorBox.hidden=true;
    try{
      const result=await api('/api/auth/forgot',{method:'POST',body:JSON.stringify({email:input.value.trim().toLowerCase()})}) as JsonRecord;
      sent.textContent=textoPlano(result.mensaje);sent.hidden=false;submit.textContent='Enviar otro enlace';
    }catch(error){errorBox.textContent=(error as Error).message;errorBox.hidden=false}
    finally{submit.disabled=false}
  });
}

// Enlace del correo (#recuperar=…): pide la contraseña nueva. Al guardarla se vuelve al inicio de sesión (CU-48 FA-1, paso 3).
function showResetModal(token:string){
  const modal=document.querySelector('#modal') as HTMLElement;
  modal.hidden=false;
  modal.innerHTML=`<div class="modal-card login-card"><div class="modal-head"><div><p class="eyebrow">Acceso</p><h2>Nueva contraseña</h2></div>${sessionToken?'<button class="icon-btn" data-close aria-label="Cerrar">×</button>':''}</div>
    <form id="resetForm" class="form-grid"><p class="span-2 muted">Elige una contraseña de al menos 8 caracteres. Al guardarla se cerrarán las sesiones abiertas de tu cuenta.</p>
    <label class="span-2">Contraseña nueva<input name="password" type="password" autocomplete="new-password" minlength="8" required></label>
    <label class="span-2">Repite la contraseña<input name="repeat" type="password" autocomplete="new-password" minlength="8" required></label>
    <p class="span-2 login-error" role="alert" hidden></p>
    <div class="form-actions span-2"><button type="button" class="secondary" data-forgot>Pedir otro enlace</button><button type="submit">Guardar contraseña</button></div></form></div>`;
  (modal.querySelector('input[name="password"]') as HTMLInputElement).focus();
  modal.querySelector('[data-forgot]')?.addEventListener('click',()=>showForgotModal());
  modal.querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',()=>modal.hidden=true));
  modal.querySelector('#resetForm')?.addEventListener('submit',async event=>{
    event.preventDefault();
    const data=new FormData(event.target as HTMLFormElement);const errorBox=modal.querySelector('.login-error') as HTMLElement;
    const password=String(data.get('password'));
    if(password!==String(data.get('repeat'))){errorBox.textContent='Las dos contraseñas no coinciden';errorBox.hidden=false;return}
    try{
      const result=await api('/api/auth/reset',{method:'POST',body:JSON.stringify({token,password})}) as JsonRecord;
      storeToken('');
      showLoginModal('',textoPlano(result.email));
      const ok=document.querySelector('#modal .login-error') as HTMLElement|null;
      if(ok){ok.textContent='Contraseña cambiada. Ya puedes iniciar sesión con la nueva.';ok.classList.add('login-ok');ok.hidden=false}
    }catch(error){errorBox.textContent=(error as Error).message;errorBox.hidden=false}
  });
}

// UI-15 Cambiar de cuenta: lista de cuentas; al elegir una se pide su contraseña en la misma fila (boceto UI-15).
async function showIdentityModal(){
  const modal=document.querySelector('#modal') as HTMLElement;
  modal.hidden=false;modal.dataset.layout='sheet';
  const available=[1,2,3,4,5].map(id=>({id,...demoUsers[id]}));
  const current=(id:number)=>Boolean(sessionToken)&&activeUserId===id;
  modal.innerHTML=`<div class="modal-card account-card"><div class="modal-head"><div class="head-titles"><p class="eyebrow">Cuenta</p><h2>Cambiar de cuenta</h2></div><button class="icon-btn" data-close aria-label="Cerrar">×</button></div>
    <p class="muted account-help">Al entrar con otra cuenta se cierra la sesión actual.</p>
    <div class="account-list">${available.map(u=>`<div class="account-option${current(u.id)?' current':''}"><button type="button" class="account-row" data-user-id="${u.id}" ${current(u.id)?'disabled':''}><span class="acct-avatar">${u.name.charAt(0)}</span><span class="account-name"><strong>${u.name}</strong><small>${ROL_ETIQUETA[u.role]||u.role}</small></span>${current(u.id)?'<span class="status status-good">Sesión actual</span>':''}</button></div>`).join('')}</div>
    ${sessionToken?'<div class="account-logout"><button id="logoutButton" class="link-button danger-link" type="button">Cerrar sesión</button></div>':''}</div>`;
  const backdrop=(event:MouseEvent)=>{if(event.target===modal)close()};
  const close=()=>{modal.hidden=true;delete modal.dataset.layout;modal.removeEventListener('click',backdrop)};
  modal.addEventListener('click',backdrop);
  modal.querySelectorAll('[data-close]').forEach(el=>el.addEventListener('click',close));
  modal.querySelectorAll<HTMLButtonElement>('[data-user-id]').forEach(button=>button.addEventListener('click',()=>{
    const user=demoUsers[Number(button.getAttribute('data-user-id'))];const option=button.parentElement as HTMLElement;
    modal.querySelectorAll('.account-option.selected').forEach(other=>{other.classList.remove('selected');other.querySelector('.account-pass')?.remove()});
    option.classList.add('selected');
    const form=document.createElement('form');form.className='account-pass';
    const label=document.createElement('label');label.textContent=`Contraseña de ${user.name.split(' ')[0]}`;
    const input=document.createElement('input');input.type='password';input.required=true;input.autocomplete='current-password';label.append(input);
    const submit=document.createElement('button');submit.type='submit';submit.textContent='Entrar';
    const error=document.createElement('p');error.className='login-error';error.setAttribute('role','alert');error.hidden=true;
    form.append(label,submit,error);option.append(form);input.focus();
    form.addEventListener('submit',async event=>{event.preventDefault();try{await login(user.email,input.value);close();toast(`Sesión iniciada como ${user.name}`)}catch(err){error.textContent=(err as Error).message;error.hidden=false;input.value='';input.focus()}});
  }));
  modal.querySelector('#logoutButton')?.addEventListener('click',()=>{close();logout()});
}

// Demo pública: aviso fijo de que los datos son ficticios y se restablecen (lo indica el servidor en /api/health).
fetch('/api/health').then(r=>r.json()).then((health:JsonRecord)=>{
  correoReal=health.correo==='sendgrid';
  const demo=health.demo as JsonRecord|undefined;
  if(!demo?.publica||document.querySelector('.demo-banner'))return;
  const banner=document.createElement('div');banner.className='demo-banner';banner.setAttribute('role','note');
  banner.textContent=`Demostración académica con datos ficticios (Grupo Bebés · ADA 2026-27). Puedes probarlo todo: los datos vuelven al estado inicial cada día${demo.reinicioDiario?` a las ${demo.reinicioDiario} (hora de Madrid)`:''}. No introduzcas datos reales.`;
  document.body.prepend(banner);document.body.classList.add('has-demo-banner');
}).catch(()=>{/* sin aviso si el servidor no responde */});

// Al cargar: si hay una sesión guardada se valida con el servidor; si no, se pide el inicio de sesión.
// Enlace de recuperación: al cargar la página o si se pega en una pestaña que ya tenía la demo abierta.
function abrirEnlaceRecuperacion(){
  const recuperar=/^#recuperar=([0-9a-f]{64})$/.exec(location.hash);
  if(!recuperar) return false;
  // El token se quita de la barra de direcciones para que no quede en el historial ni se comparta sin querer.
  history.replaceState(null,'',location.pathname+location.search);
  showResetModal(recuperar[1]);
  return true;
}
window.addEventListener('hashchange',abrirEnlaceRecuperacion);
(async()=>{
  if(abrirEnlaceRecuperacion()) return;
  if(!sessionToken){showLoginModal();return}
  try{
    const result=await api('/api/auth/me') as JsonRecord;
    applySession(result.usuario);
    await refreshAll();
  }catch(error){ if(sessionToken) toast((error as Error).message) }
})();
