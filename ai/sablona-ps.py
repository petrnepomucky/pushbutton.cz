import sys
from docx import Document
from docx.shared import Pt, RGBColor, Cm, Emu
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT
from docx.oxml.ns import qn
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls

ZEL, ZEL2, ORA, HNE, SVZ = '009645', '009848', 'F27D00', '9A5200', 'DCEEE4'
d = Document()
sec = d.sections[0]
sec.page_width, sec.page_height = Cm(21), Cm(29.7)
sec.left_margin = sec.right_margin = Cm(2.0); sec.top_margin = Cm(2.6); sec.bottom_margin = Cm(2.2)
sec.header_distance = Cm(0.8); sec.footer_distance = Cm(0.8)

def font(style, size=None, bold=None, color=None, name='Arial'):
    f = style.font; f.name = name
    rpr = style.element.get_or_add_rPr(); rf = rpr.find(qn('w:rFonts'))
    if rf is None: rf = OxmlElement('w:rFonts'); rpr.append(rf)
    for a in ('w:ascii', 'w:hAnsi', 'w:cs', 'w:eastAsia'): rf.set(qn(a), name)
    for a in ('w:asciiTheme', 'w:hAnsiTheme', 'w:cstheme', 'w:eastAsiaTheme'):
        if rf.get(qn(a)) is not None: del rf.attrib[qn(a)]
    if size: f.size = Pt(size)
    if bold is not None: f.bold = bold
    if color: f.color.rgb = RGBColor.from_string(color)

def border(ppr, side, color, sz=6, space=2):
    b = ppr.find(qn('w:pBdr'))
    if b is None: b = OxmlElement('w:pBdr'); ppr.append(b)
    e = OxmlElement(f'w:{side}'); e.set(qn('w:val'), 'single'); e.set(qn('w:sz'), str(sz)); e.set(qn('w:space'), str(space)); e.set(qn('w:color'), color); b.append(e)

st = d.styles
font(st['Normal'], 10.5); st['Normal'].paragraph_format.space_after = Pt(6); st['Normal'].paragraph_format.line_spacing = 1.15
t = st['Title']; font(t, 20, False, '1C1C1A'); t.paragraph_format.space_after = Pt(10); t.paragraph_format.space_before = Pt(0)
tp = t.element.get_or_add_pPr()
for old in tp.findall(qn('w:pBdr')): tp.remove(old)
border(tp, 'bottom', ORA, 12, 4)
h1 = st['Heading 1']; font(h1, 13, True, ZEL); h1.paragraph_format.space_before = Pt(14); h1.paragraph_format.space_after = Pt(6)
border(h1.element.get_or_add_pPr(), 'bottom', ZEL, 4, 2)
h2 = st['Heading 2']; font(h2, 11, True, HNE); h2.paragraph_format.space_before = Pt(10); h2.paragraph_format.space_after = Pt(4)
h3 = st['Heading 3']; font(h3, 10.5, True, '1C1C1A')
for s in (h1, h2, h3, t):
    rpr = s.element.get_or_add_rPr()
    for i in rpr.findall(qn('w:i')): rpr.remove(i)
font(st['List Paragraph'], 10.5)

# styl tabulky: jemné linky, zelený hlavičkový řádek
tg = st['Table Grid']
tg.element.append(parse_xml(f'''<w:tblPr {nsdecls("w")}><w:tblBorders>
 <w:top w:val="single" w:sz="4" w:color="E3E3E3"/><w:left w:val="single" w:sz="4" w:color="E3E3E3"/><w:bottom w:val="single" w:sz="4" w:color="E3E3E3"/>
 <w:right w:val="single" w:sz="4" w:color="E3E3E3"/><w:insideH w:val="single" w:sz="4" w:color="E3E3E3"/><w:insideV w:val="single" w:sz="4" w:color="E3E3E3"/></w:tblBorders></w:tblPr>'''))
tg.element.append(parse_xml(f'''<w:tblStylePr {nsdecls("w")} w:type="firstRow"><w:rPr><w:b/><w:color w:val="FFFFFF"/></w:rPr>
 <w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="{ZEL}"/></w:tcPr></w:tblStylePr>'''))

def shade(cell, fill):
    tcPr = cell._tc.get_or_add_tcPr(); s = OxmlElement('w:shd'); s.set(qn('w:val'), 'clear'); s.set(qn('w:color'), 'auto'); s.set(qn('w:fill'), fill); tcPr.append(s)
def run(p, text, size, bold=False, color='FFFFFF'):
    r = p.add_run(text); r.font.size = Pt(size); r.font.bold = bold; r.font.color.rgb = RGBColor.from_string(color); r.font.name = 'Arial'; return r
def no_borders(tbl):
    tblPr = tbl._tbl.tblPr
    tblPr.append(parse_xml(f'<w:tblBorders {nsdecls("w")}>' + ''.join(f'<w:{s} w:val="nil"/>' for s in ('top','left','bottom','right','insideH','insideV')) + '</w:tblBorders>'))

# záhlaví: zelená | zelená s názvem | oranžová s datem
hd = sec.header; hp = hd.paragraphs[0]
tbl = hd.add_table(1, 3, Cm(17)); no_borders(tbl); tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
tbl.autofit = False
for gc, w in zip(tbl._tbl.tblGrid.findall(qn('w:gridCol')), (Cm(2.2), Cm(10.8), Cm(4.0))): gc.set(qn('w:w'), str(int(w.twips)))
for c, w in zip(tbl.rows[0].cells, (Cm(2.2), Cm(10.8), Cm(4.0))): c.width = w
tbl._tbl.tblPr.append(parse_xml(f'<w:tblLayout {nsdecls("w")} w:type="fixed"/>'))
a, b, c = tbl.rows[0].cells
for cell, fill in ((a, ZEL2), (b, ZEL2), (c, ORA)): shade(cell, fill)
pa = a.paragraphs[0]; pa.alignment = WD_ALIGN_PARAGRAPH.CENTER; run(pa, 'PS', 18, True)
pb = b.paragraphs[0]; run(pb, 'PRAŽSKÉ SLUŽBY a.s.', 15, True)
pb2 = b.add_paragraph(); run(pb2, '{{NAZEV}}', 9)
pc = c.paragraphs[0]; pc.alignment = WD_ALIGN_PARAGRAPH.RIGHT; run(pc, 'NEPŘEKONATELNÝ SERVIS', 7.5, True)
pc2 = c.add_paragraph(); pc2.alignment = WD_ALIGN_PARAGRAPH.RIGHT; run(pc2, '{{DATUM}}', 8.5)
for cell in (a, b, c):
    for p in cell.paragraphs: p.paragraph_format.space_after = Pt(1); p.paragraph_format.space_before = Pt(2)
hd._element.remove(hp._element); hd._element.append(hp._element)  # prázdný odstavec za tabulkou
hp.paragraph_format.space_after = Pt(0)

# zápatí: zelená linka, vlevo název (vlastní buňka kvůli nahrazení {{NAZEV}}), vpravo číslo stránky v oranžovém poli
ft = sec.footer; fp0 = ft.paragraphs[0]
border(fp0._p.get_or_add_pPr(), 'bottom', ZEL2, 8, 1); fp0.paragraph_format.space_after = Pt(3)
ftb = ft.add_table(1, 2, Cm(17)); no_borders(ftb); ftb.autofit = False
for gc, w in zip(ftb._tbl.tblGrid.findall(qn('w:gridCol')), (Cm(15), Cm(2))): gc.set(qn('w:w'), str(int(w.twips)))
for c, w in zip(ftb.rows[0].cells, (Cm(15), Cm(2))): c.width = w
ftb._tbl.tblPr.append(parse_xml(f'<w:tblLayout {nsdecls("w")} w:type="fixed"/>'))
fl, fr = ftb.rows[0].cells
run(fl.paragraphs[0], 'PRAŽSKÉ SLUŽBY a.s. · {{NAZEV}}', 8, False, '5A5A5A')
fpn = fr.paragraphs[0]; fpn.alignment = WD_ALIGN_PARAGRAPH.RIGHT
def pole(p, instr):
    for typ, txt in (('begin', None), ('instr', instr), ('separate', None), ('t', '1'), ('end', None)):
        r = p.add_run(); r.font.size = Pt(8); r.font.bold = True; r.font.color.rgb = RGBColor(255, 255, 255); r.font.name = 'Arial'
        r._r.get_or_add_rPr().append(parse_xml(f'<w:shd {nsdecls("w")} w:val="clear" w:color="auto" w:fill="{ORA}"/>'))
        if typ in ('begin', 'separate', 'end'): e = OxmlElement('w:fldChar'); e.set(qn('w:fldCharType'), typ); r._r.append(e)
        elif typ == 'instr': e = OxmlElement('w:instrText'); e.set(qn('xml:space'), 'preserve'); e.text = f' {instr} '; r._r.append(e)
        else: r.text = txt
def mezera(p):
    r = p.add_run('\u00a0\u00a0'); r.font.size = Pt(8); r._r.get_or_add_rPr().append(parse_xml(f'<w:shd {nsdecls("w")} w:val="clear" w:color="auto" w:fill="{ORA}"/>'))
mezera(fpn); pole(fpn, 'PAGE'); mezera(fpn)
for cell in (fl, fr): cell.paragraphs[0].paragraph_format.space_after = Pt(0)

# tělo: místo pro obsah a podpisový blok
body0 = d.paragraphs[0] if d.paragraphs else d.add_paragraph()
body0.text = '{{OBSAH}}'
d.add_paragraph()
def shp(p, fill):
    p._p.get_or_add_pPr().append(parse_xml(f'<w:shd {nsdecls("w")} w:val="clear" w:color="auto" w:fill="{fill}"/>'))
    p.paragraph_format.space_after = Pt(0); p.paragraph_format.left_indent = Cm(0.2)
for txt, size, bold, color in (('Zpracoval:', 8.5, True, ZEL), ('{{AUTOR}}', 10, True, '1C1C1A'), ('{{FUNKCE}}', 9, False, '5A5A5A'), ('{{DATUM}}', 9, False, '5A5A5A')):
    p = d.add_paragraph(); run(p, txt, size, bold, color); shp(p, SVZ)
cp = d.core_properties; cp.author = 'Pražské služby, a.s.'; cp.title = 'Dokument'; cp.revision = 1
d.save(sys.argv[1])
