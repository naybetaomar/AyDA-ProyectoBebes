"""Genera informe-final/entrega2.pdf a partir de informe-final/entrega2.md.

Uso: python3 build_informe.py <carpeta informe-final> <mapa_paginas.json>
Necesita pandoc, Playwright (Python), pypdf, reportlab, Pillow y Chrome (variable CHROME).
Cada figura va sola en una página apaisada (A4 o A3) o dentro del texto (retrato),
como en la versión del 27/11.
"""
import json, os, re, subprocess, sys, html
from PIL import Image

DIR = os.path.abspath(sys.argv[1])
MAPA = json.load(open(sys.argv[2], encoding='utf-8'))  # ruta de imagen -> 'a3' | 'a4l' | 'retrato'

md = open(os.path.join(DIR, 'entrega2.md'), encoding='utf-8').read().replace('\r\n', '\n')
portada_md, cuerpo_md = md.split('\n# 1. ', 1)
cuerpo_md = '# 1. ' + cuerpo_md

def pandoc(texto):
    return subprocess.run(['pandoc', '-f', 'gfm', '-t', 'html', '--wrap=none'], input=texto,
                          capture_output=True, text=True, check=True).stdout

def clase_de(src):
    if src in MAPA:
        return MAPA[src]
    w, h = Image.open(os.path.normpath(os.path.join(DIR, src))).size
    if w / h < 1.8 and w <= 1700:
        return 'retrato'
    return 'a3' if w > 2600 else 'a4l'

def figuras(htm):
    def rep(m):
        src, alt = html.unescape(m.group(1)), html.unescape(m.group(2))
        if not alt.startswith('Figura'):
            return f'<figure class="inline"><img src="{m.group(1)}" alt="{m.group(2)}"></figure>'
        c = clase_de(src)
        return (f'<figure class="fig {c}"><img src="{m.group(1)}" alt="{m.group(2)}">'
                f'<figcaption>{m.group(2)}</figcaption></figure>')
    return re.sub(r'<p><img src="([^"]+)" alt="([^"]*)"\s*/?></p>', rep, htm)

portada = pandoc(portada_md)
cuerpo = figuras(pandoc(cuerpo_md))
cuerpo = re.sub(r'<td>(EC-\d+)</td>', r'<td><span class="nw">\1</span></td>', cuerpo)

# Índice: capítulos (h1) y apartados (h2)
indice, cap = [], None
for nivel, texto in re.findall(r'<h([12])[^>]*>(.*?)</h\1>', cuerpo):
    if nivel == '1':
        indice.append(f'<div class="toc1">{texto}</div>')
    else:
        indice.append(f'<div class="toc2">{texto}</div>')

css = '''
@page { size: A4 portrait; margin: 18mm 17mm 20mm 17mm; }
body { font-family: "DejaVu Sans", sans-serif; font-size: 9.6pt; line-height: 1.5; color: #222; }
h1 { color: #a3003a; font-size: 20pt; border-bottom: 2px solid #a3003a; padding-bottom: 4pt;
     break-before: page; margin-top: 0; }
h2 { font-size: 14pt; color: #333; margin-top: 18pt; break-after: avoid; }
h3 { font-size: 11pt; color: #333; break-after: avoid; }
p, li { orphans: 3; widows: 3; }
code { font-family: "DejaVu Sans Mono", monospace; font-size: 8.2pt; background: #f2f2f2;
       padding: 0 2px; border-radius: 2px; }
pre { background: #f6f6f6; padding: 6pt; font-size: 8pt; white-space: pre-wrap; break-inside: avoid; }
pre code { background: none; }
td code { overflow-wrap: anywhere; }
.nw { white-space: nowrap; }
table { border-collapse: collapse; width: 100%; margin: 8pt 0; font-size: 8.4pt; }
th { background: #f5e4ea; text-align: left; }
th, td { border: 1px solid #bbb; padding: 3pt 4pt; vertical-align: top; }
tr { break-inside: avoid; }
a { color: #a3003a; }
figure { margin: 0; text-align: center; }
figure img { max-width: 100%; }
figcaption { font-style: italic; color: #666; font-size: 9pt; margin-top: 6pt; }
figure.retrato { margin: 10pt 0; break-inside: avoid; }
figure.retrato img { max-height: 200mm; }
figure.a4l { height: 176mm; display: flex; flex-direction: column;
             justify-content: center; align-items: center; }
figure.a4l img { max-height: 165mm; max-width: 273mm; object-fit: contain; }
figure.a3 { height: 264mm; display: flex; flex-direction: column;
            justify-content: center; align-items: center; }
figure.a3 img { max-height: 252mm; max-width: 396mm; object-fit: contain; }
figure.inline img { max-height: 120mm; }
.portada { height: 255mm; display: flex; flex-direction: column; justify-content: center; text-align: center; }
.portada h1 { border: none; break-before: auto; font-size: 24pt; }
.portada table { width: 55%; margin: 10pt auto; font-size: 9.6pt; }
.portada td, .portada th { text-align: left; }
.indice { break-before: page; columns: 2; column-gap: 12mm; font-size: 9.4pt; }
.toc1 { font-weight: bold; margin-top: 7pt; break-after: avoid; }
.toc2 { margin-left: 10pt; }
'''

cabecera = (f'<!DOCTYPE html><html lang="es"><head><meta charset="utf-8"><title>Entrega 2 · Diseño del sistema</title>'
            f'<base href="file://{DIR}/"><style>{css}</style></head><body>')
# Se divide en trozos: texto en A4 vertical y cada figura apaisada en su propio PDF del tamaño de su página.
# (Chrome encoge el contenido de las páginas con nombre de otro tamaño, así que no se usan @page con nombre.)
trozos, actual = [], f'<section class="portada">{portada}</section><section class="indice">{"".join(indice)}</section>'
for parte in re.split(r'(<figure class="fig (?:a3|a4l)">.*?</figure>)', cuerpo, flags=re.S):
    m = re.match(r'<figure class="fig (a3|a4l)">', parte)
    if m:
        if actual.strip(): trozos.append(('retrato', actual))
        trozos.append((m.group(1), parte)); actual = ''
    else:
        actual += parte
if actual.strip(): trozos.append(('retrato', actual))

TAM = {'retrato': ('210mm', '297mm', '18mm 17mm 20mm 17mm'), 'a4l': ('297mm', '210mm', '12mm 12mm 16mm 12mm'),
       'a3': ('420mm', '297mm', '12mm 12mm 16mm 12mm')}
from playwright.sync_api import sync_playwright
from pypdf import PdfReader, PdfWriter
from reportlab.pdfgen import canvas
import io
escritor = PdfWriter()
with sync_playwright() as p:
    b = p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--allow-file-access-from-files'])
    pg = b.new_page()
    for n, (tipo, contenido) in enumerate(trozos):
        w, h, mg = TAM[tipo]
        extra = f'@page {{ size: {w} {h}; margin: {mg}; }}'
        if tipo != 'retrato':
            extra += 'figure.a4l, figure.a3 { page: auto; } h1 { break-before: auto; }'
        texto = contenido
        if tipo == 'retrato' and n > 0 and not texto.lstrip().startswith('<h1'):
            extra += 'body > :first-child { margin-top: 0; }'
        html_trozo = cabecera.replace('</style>', extra + '</style>') + texto + '</body></html>'
        ruta = f'/tmp/informe_trozo_{n:03d}.html'
        open(ruta, 'w', encoding='utf-8').write(html_trozo)
        pg.goto('file://' + ruta, wait_until='load')
        datos = pg.pdf(prefer_css_page_size=True, print_background=True)
        for pagina in PdfReader(io.BytesIO(datos)).pages:
            escritor.add_page(pagina)
    b.close()
# Números de página centrados abajo, como en la versión anterior
for i, pagina in enumerate(escritor.pages, 1):
    ancho, alto = float(pagina.mediabox.width), float(pagina.mediabox.height)
    buf = io.BytesIO(); c = canvas.Canvas(buf, pagesize=(ancho, alto))
    c.setFont('Times-Roman', 7); c.setFillGray(0.53); c.drawCentredString(ancho / 2, 18, str(i)); c.save()
    pagina.merge_page(PdfReader(io.BytesIO(buf.getvalue())).pages[0])
for pagina in escritor.pages:
    pagina.compress_content_streams()
escritor.compress_identical_objects(remove_duplicates=True, remove_unreferenced=True)
escritor.add_metadata({'/Title': 'Entrega 2 · Diseño del sistema'})
with open(os.path.join(DIR, 'entrega2.pdf'), 'wb') as f:
    escritor.write(f)
print('ok', len(escritor.pages), 'páginas', len(trozos), 'trozos')
