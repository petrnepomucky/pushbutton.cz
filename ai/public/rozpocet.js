// PushButtON – slepý rozpočet z odpovědi AI do Excelu (.xlsx se vzorci)
// Najde v Markdownu tabulku položek (sloupce MJ a Množství) a sestaví list podle šablony slepého rozpočtu:
// skryté okrajové sloupce A a J, hlavička, identifikace, pokyn pro uchazeče, oddíly, žluté buňky pro ceny uchazeče,
// Cena celkem = IFERROR(množství × jedn. cena; 0), rekapitulace bez DPH / DPH 21 % / vč. DPH, podpisový blok a podmínky nabídky.
// Pracovníci Pražských služeb dostanou barvy PS, ostatní neutrální vzhled.
(function (G) {
  const bezD = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const cisti = (s) => String(s || '').replace(/\*\*|__|`/g, '').replace(/<br\s*\/?>/gi, ' ').replace(/\\\|/g, '|').replace(/\s+/g, ' ').trim();
  const tucne = (s) => /^\s*(\*\*|__).+(\*\*|__)\s*$/.test(String(s || ''));
  const cislo = (s) => {
    const t = cisti(s).replace(/\s| /g, '').replace(/[^0-9,.\-]/g, '');
    if (!t) return null;
    const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
    return Number.isFinite(n) ? n : null;
  };
  const bunky = (l) => { let t = l.trim(); if (t.startsWith('|')) t = t.slice(1); if (t.endsWith('|') && !t.endsWith('\\|')) t = t.slice(0, -1); return t.split(/(?<!\\)\|/).map((x) => x.trim()); };

  const STANDARD_PODMINKY = [
    'Ceny jsou KONEČNÉ a zahrnují veškeré náklady potřebné k dokončení díla.',
    'Ceny zahrnují veškerý materiál, práci, dopravu, mechanizaci a pomocné materiály.',
    'Ceny zahrnují všechny technologické postupy, přípravné a dokončovací práce nutné pro realizaci.',
    'Ceny zahrnují veškeré pomocné konstrukce, lešení a ochranné prostředky.',
    'Dodavatel je povinen zahrnout do ceny vše, co je potřebné pro řádné provedení díla dle technické zprávy.',
    'Dodavatel nemůže požadovat dodatečnou úhradu za činnosti a materiály, které jsou technologicky nutné pro provedení specifikovaných prací, i když nejsou výslovně uvedeny v rozpočtu.',
  ];

  // ───────── rozbor Markdownu ─────────
  function najdi(md) {
    const radky = String(md || '').split('\n');
    const tabulky = [];
    let nadpis = '';
    for (let i = 0; i < radky.length; i++) {
      const l = radky[i];
      const h = l.match(/^\s*#{2,5}\s+(.+)$/) || l.match(/^\s*\*\*([^*]{3,120})\*\*\s*$/);
      if (h) { nadpis = cisti(h[1]); continue; }
      if (!/^\s*\|/.test(l) || !/^\s*\|?\s*:?-{2,}/.test(radky[i + 1] || '')) continue;
      const hlava = bunky(l).map((x) => bezD(cisti(x)));
      const t = { nadpis, hlava, radky: [] };
      i += 2;
      while (i < radky.length && /^\s*\|/.test(radky[i])) t.radky.push(bunky(radky[i++]));
      i--;
      tabulky.push(t);
      nadpis = '';
    }
    const sl = (h, ...re) => h.findIndex((x) => re.some((r) => r.test(x)));
    const polozky = [];
    let celkemOddilu = 0;
    for (const t of tabulky) {
      const h = t.hlava;
      const c = { mj: sl(h, /^m\.?\s*j\.?$|^mj$|jednotk[ay]$/), mn: sl(h, /mnozstv|vymer/), popis: sl(h, /popis|nazev|polozk|prace/), por: sl(h, /^por|^c\.?$|^cislo|^c\. pol|^pc|^#$/), kod: sl(h, /^kod/) };
      if (c.mj < 0 || c.mn < 0) continue;
      if (c.popis < 0) c.popis = [0, 1, 2].find((k) => k !== c.por && k !== c.kod && k !== c.mj && k !== c.mn) ?? 1;
      let maOddil = false;
      const zTabulky = [];
      for (const r of t.radky) {
        const popis = cisti(r[c.popis]), por = c.por >= 0 ? cisti(r[c.por]) : '', mj = cisti(r[c.mj]), mn = cislo(r[c.mn]);
        const vse = bezD(r.map(cisti).join(' '));
        if (!popis && !por) continue;
        if (/^(celkem|soucet|mezisoucet|rekapitulace|dph|cena celkem|celkova)/.test(bezD(popis || por)) && !mj) continue;
        const oddil = !mj && mn == null && (tucne(r[c.popis]) || tucne(r[c.por]) || /^[A-Z]\.?$/.test(por) || /^[A-Z]\.\s/.test(popis));
        if (oddil) { maOddil = true; zTabulky.push({ typ: 'oddil', text: [por, popis].filter(Boolean).join(' ').replace(/^([A-Z])\s+\1\.\s/, '$1. ') }); continue; }
        if (!mj && mn == null && !vse.trim()) continue;
        const kod = c.kod >= 0 ? cisti(r[c.kod]) : '';
        zTabulky.push({ typ: 'polozka', por, popis: kod ? `${kod} – ${popis}` : popis, mj, mn });
      }
      if (!zTabulky.some((x) => x.typ === 'polozka')) continue;
      if (!maOddil && t.nadpis && !/rozpo|vykaz|soupis/.test(bezD(t.nadpis))) { polozky.push({ typ: 'oddil', text: t.nadpis }); celkemOddilu++; }
      polozky.push(...zTabulky);
    }
    if (!polozky.some((x) => x.typ === 'polozka')) return null;

    // identifikace a podmínky z textu
    const titul = cisti((String(md).match(/^\s*#\s+(.+)$/m) || [])[1] || '');
    let misto = '';
    for (const t of tabulky) for (const r of t.radky) if (/^(misto plneni|misto|lokalita|adresa)/.test(bezD(cisti(r[0]))) && r[1]) { misto = misto || cisti(r[1]); }
    if (!misto) misto = cisti((String(md).match(/m[íi]sto pln[ěe]n[íi]\s*[:–-]\s*([^\n|]+)/i) || [])[1] || '');
    let akce = '';
    for (const t of tabulky) for (const r of t.radky) if (/^(nazev akce|akce|nazev zakazky|predmet)/.test(bezD(cisti(r[0]))) && r[1]) { akce = akce || cisti(r[1]); }
    const podminky = [];
    const ip = radky.findIndex((l) => /podm[íi]nky nab[íi]dky/i.test(l));
    if (ip >= 0) {
      for (let i = ip + 1; i < radky.length; i++) {
        const l = radky[i].trim();
        if (!l) { if (podminky.length) break; continue; }
        const m = l.match(/^(?:[-*•]|\d+[.)])\s+(.+)$/);
        if (!m) { if (podminky.length) break; continue; }
        podminky.push(cisti(m[1]));
      }
    }
    // vždy standardní podmínky; z odpovědi se přidají jen ty navíc (např. BOZP pro dané místo)
    const navic = podminky.filter((t) => !/cen[ay]?\b|dodatecn|zahrnout do ceny|zahrnuj/.test(bezD(t)));
    return { polozky, titul, akce: akce || titul.replace(/^(slep[ýy] rozpo[čc]et|technick[áa] zpr[áa]va)\s*[–:-]\s*/i, ''), misto, podminky: [...STANDARD_PODMINKY, ...navic] };
  }

  // ───────── zápis XLSX ─────────
  const xe = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '');
  const BARVY = {
    ps: { hlavni: '009645', akcent: 'F27D00', svetla: 'E6F4EC', titul: 'PRAŽSKÉ SLUŽBY a.s.' },
    neutralni: { hlavni: '3A3F45', akcent: 'B8860B', svetla: 'EEF0F2', titul: '' },
  };

  function styly(b) {
    const fonty = [
      '<font><sz val="10"/><name val="Arial"/><family val="2"/></font>',
      '<font><b/><sz val="16"/><color rgb="FFFFFFFF"/><name val="Arial"/><family val="2"/></font>',
      '<font><b/><sz val="11"/><color rgb="FFFFFFFF"/><name val="Arial"/><family val="2"/></font>',
      `<font><b/><sz val="10"/><color rgb="FF${b.hlavni}"/><name val="Arial"/><family val="2"/></font>`,
      '<font><sz val="10"/><color rgb="FF595959"/><name val="Arial"/><family val="2"/></font>',
      '<font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/><family val="2"/></font>',
      '<font><sz val="9"/><color rgb="FF1A1A1A"/><name val="Arial"/><family val="2"/></font>',
      '<font><b/><sz val="10"/><name val="Arial"/><family val="2"/></font>',
    ];
    const vypln = (c) => `<fill><patternFill patternType="solid"><fgColor rgb="FF${c}"/><bgColor indexed="64"/></patternFill></fill>`;
    const fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>', vypln(b.hlavni), vypln(b.akcent), vypln(b.svetla), vypln('F2F2F2'), vypln('FFFDE7'), vypln('FFE1C1'), vypln('FFF0D1')];
    const tenka = '<left style="thin"><color rgb="FFBFBFBF"/></left><right style="thin"><color rgb="FFBFBFBF"/></right><top style="thin"><color rgb="FFBFBFBF"/></top><bottom style="thin"><color rgb="FFBFBFBF"/></bottom><diagonal/>';
    const borders = ['<border><left/><right/><top/><bottom/><diagonal/></border>', `<border>${tenka}</border>`, '<border><left/><right/><top/><bottom style="thin"><color rgb="FF000000"/></bottom><diagonal/></border>'];
    // [font, fill, border, numFmt, zarovnání, odemčeno]
    const X = [
      [0, 0, 0, 0, ''],
      [1, 2, 0, 0, 'vertical="center" indent="1"'],
      [2, 3, 0, 0, 'vertical="center" indent="1"'],
      [3, 4, 1, 0, 'vertical="center" wrapText="1"'],
      [0, 0, 1, 0, 'vertical="center" wrapText="1"'],
      [4, 5, 0, 0, 'vertical="center" wrapText="1"'],
      [5, 2, 1, 0, 'horizontal="center" vertical="center" wrapText="1"'],
      [3, 4, 1, 0, 'vertical="center"'],
      [0, 0, 1, 0, 'vertical="top" wrapText="1"'],
      [0, 0, 1, 0, 'horizontal="center" vertical="top"'],
      [0, 0, 1, 164, 'horizontal="right" vertical="top"'],
      [0, 6, 1, 165, 'horizontal="right" vertical="top"', true],
      [0, 0, 1, 165, 'horizontal="right" vertical="top"'],
      [7, 4, 1, 0, 'horizontal="right" vertical="center"'],
      [7, 4, 1, 165, 'horizontal="right" vertical="center"'],
      [0, 5, 1, 0, 'horizontal="right" vertical="center"'],
      [0, 5, 1, 165, 'horizontal="right" vertical="center"'],
      [2, 3, 1, 0, 'horizontal="right" vertical="center"'],
      [2, 3, 1, 165, 'horizontal="right" vertical="center"'],
      [7, 0, 0, 0, 'vertical="bottom" wrapText="1"'],
      [0, 0, 2, 0, 'vertical="bottom"', true],
      [7, 7, 0, 0, 'vertical="center" wrapText="1" indent="1"'],
      [6, 8, 0, 0, 'vertical="top" wrapText="1" indent="1"'],
    ];
    const xf = X.map(([f, fi, bo, nf, al, odem]) => `<xf numFmtId="${nf}" fontId="${f}" fillId="${fi}" borderId="${bo}" xfId="0"${nf ? ' applyNumberFormat="1"' : ''} applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"${odem ? ' applyProtection="1"' : ''}>${al ? `<alignment ${al}/>` : ''}${odem ? '<protection locked="0"/>' : ''}</xf>`);
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.##"/><numFmt numFmtId="165" formatCode="#,##0.00"/></numFmts>
<fonts count="${fonty.length}">${fonty.join('')}</fonts><fills count="${fills.length}">${fills.join('')}</fills><borders count="${borders.length}">${borders.join('')}</borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${xf.length}">${xf.join('')}</cellXfs>
<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;
  }

  async function xlsx(m, o = {}) {
    const b = { ...(o.ps ? BARVY.ps : BARVY.neutralni) };
    const titul = o.ps ? b.titul : (o.firma || 'SLEPÝ ROZPOČET').toUpperCase();
    const radky = new Map(), vysky = new Map(), merge = [];
    let r = 0;
    const bunka = (sl, row, st, v) => {
      if (!radky.has(row)) radky.set(row, []);
      const ref = sl + row;
      let x = `<c r="${ref}" s="${st}"`;
      if (v == null || v === '') x += '/>';
      else if (typeof v === 'number') x += `><v>${v}</v></c>`;
      else if (typeof v === 'object' && v.f) x += `><f>${xe(v.f)}</f></c>`;
      else x += ` t="inlineStr"><is><t xml:space="preserve">${xe(v)}</t></is></c>`;
      radky.get(row).push([sl, x]);
    };
    const pres = (od, doo, row, st, v) => { const S = 'CDEFGH'; for (let i = S.indexOf(od); i <= S.indexOf(doo); i++) bunka(S[i], row, st, i === S.indexOf(od) ? v : null); if (od !== doo) merge.push(`${od}${row}:${doo}${row}`); };
    const vyska = (row, h) => vysky.set(row, h);
    const radkuTextu = (t, sirka) => Math.max(1, String(t || '').split('\n').reduce((s, l) => s + Math.ceil((l.length || 1) / sirka), 0));

    r = 3; pres('C', 'H', r, 1, titul); vyska(r, 28);
    r = 4; pres('C', 'H', r, 2, 'Slepý rozpočet pro veřejnou soutěž'); vyska(r, 20);
    r = 6;
    const ident = [['Název akce', m.akce || m.titul || o.nazev || ''], ['Místo plnění', m.misto], ['Zadavatel', o.ps ? 'Pražské služby, a.s., Pod Šancemi 444/1, 190 00 Praha 9, IČO 60194120' : o.firma], ['Zpracoval', [o.autor, o.funkce].filter(Boolean).join(', ')], ['Datum', o.datum]].filter(([, v]) => v);
    for (const [k, v] of ident) { bunka('C', r, 3, k); pres('D', 'H', r, 4, v); vyska(r, 15 * radkuTextu(v, 95) + 3); r++; }
    r++;
    const pokyn = 'Pokyn pro uchazeče: Vyplňte jednotkové ceny bez DPH do žlutě označených buněk. Ceny celkem a rekapitulace se dopočítají automaticky. Popis položek, měrné jednotky a množství neměňte.';
    pres('C', 'H', r, 5, pokyn); vyska(r, 30); r += 2;
    ['Poř.', 'Popis položky', 'MJ', 'Množství', 'Jednotková cena bez DPH (Kč)', 'Cena celkem bez DPH (Kč)'].forEach((t, i) => bunka('CDEFGH'[i], r, 6, t)); vyska(r, 30); r++;
    const prvni = r;
    let n = 0;
    for (const p of m.polozky) {
      if (p.typ === 'oddil') { pres('C', 'H', r, 7, p.text); vyska(r, 18); r++; continue; }
      n++;
      bunka('C', r, 9, p.por || String(n)); bunka('D', r, 8, p.popis); bunka('E', r, 9, p.mj); bunka('F', r, 10, p.mn ?? null);
      bunka('G', r, 11, null); bunka('H', r, 12, { f: `IFERROR(F${r}*G${r},0)` });
      vyska(r, 13 * radkuTextu(p.popis, 70) + 4); r++;
    }
    const posledni = r - 1;
    r++;
    const rBez = r; pres('C', 'G', r, 13, 'Celková cena bez DPH'); bunka('H', r, 14, { f: `SUM(H${prvni}:H${posledni})` }); vyska(r, 18); r++;
    const rDph = r; pres('C', 'G', r, 15, 'DPH 21 %'); bunka('H', r, 16, { f: `ROUND(H${rBez}*0.21,2)` }); vyska(r, 18); r++;
    pres('C', 'G', r, 17, 'Celková cena včetně DPH'); bunka('H', r, 18, { f: `H${rBez}+H${rDph}` }); vyska(r, 22); r += 3;
    pres('C', 'D', r, 19, 'Uchazeč (obchodní firma):'); pres('E', 'H', r, 20, null); vyska(r, 24); r += 2;
    pres('C', 'D', r, 19, 'Datum a podpis oprávněné osoby:'); pres('E', 'H', r, 20, null); vyska(r, 24); r += 3;
    pres('C', 'H', r, 21, 'PODMÍNKY NABÍDKY – DŮLEŽITÉ:'); vyska(r, 20); r++;
    m.podminky.forEach((t, i) => { const txt = `${i + 1}. ${t}`; pres('C', 'H', r, 22, txt); vyska(r, 12.5 * radkuTextu(txt, 115) + 5); r++; });
    const konec = r;

    const sloupce = [['A', 2, 1], ['B', 2], ['C', 11.85], ['D', 62], ['E', 9], ['F', 10], ['G', 16], ['H', 18], ['I', 2], ['J', 2, 1]];
    const cols = sloupce.map(([, w, skryt], i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"${skryt ? ' hidden="1"' : ''}/>`).join('');
    const rows = [...radky.keys()].sort((a, c) => a - c).map((rr) => `<row r="${rr}"${vysky.has(rr) ? ` ht="${vysky.get(rr)}" customHeight="1"` : ''}>${radky.get(rr).sort((a, c) => (a[0] < c[0] ? -1 : 1)).map((x) => x[1]).join('')}</row>`).join('');
    const list = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><dimension ref="A1:J${konec}"/>
<sheetViews><sheetView workbookViewId="0" showGridLines="0" zoomScale="100"><selection activeCell="G${prvni}" sqref="G${prvni}"/></sheetView></sheetViews>
<sheetFormatPr defaultRowHeight="13.2"/><cols>${cols}</cols><sheetData>${rows}</sheetData>
<sheetProtection sheet="1" objects="1" scenarios="1" formatColumns="0" formatRows="0"/>
<mergeCells count="${merge.length}">${merge.map((x) => `<mergeCell ref="${x}"/>`).join('')}</mergeCells>
<pageMargins left="0.4" right="0.4" top="0.5" bottom="0.6" header="0.3" footer="0.3"/>
<pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/>
<headerFooter><oddFooter>&amp;L&amp;8${xe(m.akce || m.titul || 'Slepý rozpočet')}&amp;R&amp;8Strana &amp;P / &amp;N</oddFooter></headerFooter></worksheet>`;
    const kniha = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><bookViews><workbookView/></bookViews><sheets><sheet name="List1" sheetId="1" r:id="rId1"/></sheets>
<definedNames><definedName name="_xlnm.Print_Area" localSheetId="0">List1!$B$2:$I$${konec}</definedName></definedNames><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>`;
    const ted = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    const soubory = {
      '[Content_Types].xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>
<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>
<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>`,
      '_rels/.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>`,
      'docProps/core.xml': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xe('Slepý rozpočet – ' + (m.akce || m.titul || ''))}</dc:title><dc:creator>${xe(o.autor || '')}</dc:creator><cp:lastModifiedBy>${xe(o.autor || '')}</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${ted}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${ted}</dcterms:modified></cp:coreProperties>`,
      'xl/workbook.xml': kniha,
      'xl/_rels/workbook.xml.rels': `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
      'xl/styles.xml': styly(b),
      'xl/worksheets/sheet1.xml': list,
    };
    const enc = new TextEncoder();
    const zip = await G.Dokumenty.zabalZip(Object.entries(soubory).map(([nazev, t]) => ({ nazev, data: enc.encode(t) })));
    return new Blob([zip], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  G.Rozpocet = { najdi, xlsx };
})(window);
