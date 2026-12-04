# Revisión de contratos entre áreas (feedback E2, punto 2):
#  A) operaciones que invocan las secuencias  vs  operaciones declaradas en los diagramas de clases
#  B) interfaces IServicioX (proxy)           vs  operaciones de ServicioX
#  C) operaciones que un área usa de otra («<<referencia área N>>» con cuerpo) vs las que declara el área dueña
#
# Uso (desde entrega2/):  python3 trabajo_interno/revision_contratos.py diagramas
# Escribe el número de clases y la lista de discrepancias; «0 hallazgos» = todo coincide.
import re, glob, json, sys, os
BASE = sys.argv[1] if len(sys.argv) > 1 else '.'
clases, padres, decl = {}, {}, []   # decl: (nombre, fichero, es_referencia, ops)

def params_de(texto):
    texto = texto.strip()
    if not texto: return []
    partes, nivel, actual = [], 0, ''
    for ch in texto:
        if ch in '([': nivel += 1
        if ch in ')]': nivel -= 1
        if ch == ',' and nivel == 0: partes.append(actual); actual = ''
        else: actual += ch
    partes.append(actual)
    res = []
    for p in partes:
        p = p.strip()
        m = re.match(r'([A-Za-zÁ-úñÑ_][\wÁ-úñÑ]*)\s*:\s*([\wÁ-úñÑ]+)', p)
        opcional = '[0..1]' in p or '[0..*]' in p
        if m: res.append((m.group(1), m.group(2), opcional))
        else:
            m = re.match(r'([A-Za-zÁ-úñÑ_][\wÁ-úñÑ]*)\s*=', p)
            res.append((m.group(1) if m else p, None, opcional))
    return res

DECL = re.compile(r'^\s*(?:abstract\s+class|class|interface|enum|abstract)\s+"?([\wÁ-úñÑ]+)"?([^\n{]*?)(\{(.*?)^\s*\})?\s*$', re.S | re.M)
for f in sorted(glob.glob(f'{BASE}/clases/**/*.puml', recursive=True)):
    txt = open(f, encoding='utf-8').read()
    rel = os.path.relpath(f, BASE)
    for m in DECL.finditer(txt):
        nombre, cabecera, cuerpo = m.group(1), m.group(2), m.group(4) or ''
        ops = {}
        for linea in cuerpo.splitlines():
            mm = re.match(r'\s*(?:\{[^}]*\}\s*)*[+\-#~]?\s*(?:\{[^}]*\}\s*)*([\wÁ-úñÑ]+)\s*\((.*)\)', linea)
            if mm: ops.setdefault(mm.group(1), []).append(params_de(mm.group(2)))
        es_ref = 'referencia' in cabecera
        decl.append((nombre, rel, es_ref, ops))
        destino = clases.setdefault(nombre, {})
        if not es_ref:
            for k, v in ops.items(): destino.setdefault(k, []).extend(v)
    for m in re.finditer(r'^\s*([\wÁ-úñÑ]+)\s*<\|[-.][a-z]*[-.]?\s*([\wÁ-úñÑ]+)', txt, re.M):
        padres.setdefault(m.group(2), set()).add(m.group(1))
    for m in re.finditer(r'^\s*([\wÁ-úñÑ]+)\s*[-.][a-z]*[-.]?\|>\s*([\wÁ-úñÑ]+)', txt, re.M):
        padres.setdefault(m.group(1), set()).add(m.group(2))

def ops_de(tipo, vistos=None):
    vistos = vistos if vistos is not None else set()
    if tipo in vistos: return {}
    vistos.add(tipo)
    res = {k: list(v) for k, v in clases.get(tipo, {}).items()}
    for p in padres.get(tipo, ()):
        for k, v in ops_de(p, vistos).items(): res.setdefault(k, []).extend(v)
    if tipo.startswith('Proxy') and tipo != 'ProxyPermisos':
        for k, v in ops_de('ProxyPermisos', vistos).items(): res.setdefault(k, []).extend(v)
        for k, v in ops_de('Servicio' + tipo[5:], vistos).items(): res.setdefault(k, []).extend(v)
    return res

def compatible(args, firma):
    # Mismo número de argumentos (los opcionales del final se pueden omitir) y, cuando la secuencia
    # indica el tipo del argumento, el mismo tipo que el parámetro (o un subtipo).
    if len(args) > len(firma) or any(not p[2] for p in firma[len(args):]): return False
    for (nom, tipo, _), (pn, pt, _) in zip(args, firma):
        if tipo and pt and tipo != pt and pt not in ancestros(tipo): return False
    return True

def ancestros(t, vistos=None):
    vistos = vistos if vistos is not None else set()
    for p in padres.get(t, ()):
        if p not in vistos: vistos.add(p); ancestros(p, vistos)
    return vistos

hall = []
revisados = 0; diagramas = 0
# A) secuencias
for f in sorted(glob.glob(f'{BASE}/secuencias/**/*.puml', recursive=True)):
    txt = open(f, encoding='utf-8').read(); rel = os.path.relpath(f, BASE)
    diagramas += 1
    alias = {}
    for m in re.finditer(r'^\s*(?:create\s+)?(?:participant|actor|boundary|control|entity|database|collections)\s+"([^"]+)"\s+as\s+(\w+)', txt, re.M):
        e = m.group(1).replace('__', '').strip(); t = e.split(':', 1)[1].strip() if ':' in e else e
        alias[m.group(2)] = re.sub(r'[^\wÁ-úñÑ].*$', '', t.strip())
    for n, linea in enumerate(txt.splitlines(), 1):
        m = re.match(r'\s*(\w+)\s*->\s*(\w+)\s*(?:\+\+|--|\*\*|!!)?\s*:\s*(.+)$', linea)
        if not m: continue
        tipo = alias.get(m.group(2))
        mm = re.match(r'\s*([\wÁ-úñÑ]+)\s*\((.*)\)\s*$', m.group(3))
        if not tipo or not mm or tipo in ('InterfazWeb',) or m.group(2) not in alias: continue
        op, args = mm.group(1), params_de(mm.group(2))
        revisados += 1
        if tipo.startswith('Proxy') and tipo not in clases and 'Servicio' + tipo[5:] in clases:
            clases[tipo] = {}   # un proxy por servicio (nota de area9_2): misma interfaz que su servicio
        if tipo not in clases:
            hall.append(dict(tipo='A', fichero=rel, linea=n, clase=tipo, op=op, problema='participante sin clase en los diagramas de clases')); continue
        disp = ops_de(tipo)
        if op not in disp:
            parecidas = sorted(k for k in disp if k.lower()[:5] == op.lower()[:5] or op.lower() in k.lower() or k.lower() in op.lower())
            hall.append(dict(tipo='A', fichero=rel, linea=n, clase=tipo, op=op, args=[f'{a}:{t}' if t else a for a, t, _ in args], problema='operación no declarada', parecidas=parecidas))
        elif not any(compatible(args, s) for s in disp[op]):
            hall.append(dict(tipo='A', fichero=rel, linea=n, clase=tipo, op=op, args=[f'{a}:{t}' if t else a for a, t, _ in args], problema='parámetros distintos', declarada=[[f'{p}:{t}' for p, t, _ in s] for s in disp[op]]))
# B) interfaces de servicio vs servicio
for nombre in clases:
    if nombre.startswith('IServicio'):
        serv = nombre[1:]
        for op, firmas in clases[nombre].items():
            real = ops_de(serv)
            if op not in real:
                hall.append(dict(tipo='B', clase=serv, op=op, problema=f'{nombre} declara {op} pero {serv} no la tiene', parecidas=sorted(k for k in real if k.lower()[:5] == op.lower()[:5])))
# C) referencias con cuerpo
for nombre, rel, es_ref, ops in decl:
    if es_ref and ops:
        real = ops_de(nombre)
        for op in ops:
            if op not in real:
                hall.append(dict(tipo='C', fichero=rel, clase=nombre, op=op, problema='usada como referencia pero no declarada en su área', parecidas=sorted(k for k in real if k.lower()[:5] == op.lower()[:5])))
from collections import Counter
print(diagramas, 'secuencias;', revisados, 'mensajes revisados;', len(clases), 'clases;', len(hall), 'hallazgos', dict(Counter(h['tipo'] for h in hall)))
for h in hall:
    print(h['tipo'], h.get('fichero', ''), h.get('linea', ''), f"{h['clase']}.{h['op']}", h.get('args', ''), '->', h['problema'], h.get('parecidas', '') or '', h.get('declarada', '') or '')
