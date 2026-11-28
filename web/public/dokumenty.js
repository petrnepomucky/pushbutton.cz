// pushbutton – dokumenty: Word podle vzorové technické zprávy, revize Wordu se sledovanými změnami a komentáři,
// Excel rozpočty se vzorci. Bez externích knihoven (ZIP a parser z sablona.js).
(function (G) {
  'use strict';
  const S = G.Sablona;
  const esc = S.esc;
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const enc = new TextEncoder(), dec = new TextDecoder();
  const MESICE = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];
  const velke = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);
  const iso = (t) => new Date(t).toISOString().replace(/\.\d+Z$/, 'Z');
  const b64NaBuf = (b) => { const s = atob(b); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };

  // ───────── realistický čas úprav (podle vzoru ~20 slov za minutu) ─────────
  function casUprav(slov) {
    const min = Math.round((slov / 20) * (0.85 + Math.random() * 0.3));
    return Math.max(12, Math.min(min, 600));
  }
  const pocetSlov = (t) => (String(t).match(/[\p{L}\p{N}]+/gu) || []).length;

  // Nastaví autora a časy v docProps (core.xml, app.xml)
  function upravMetadata(soubory, autor, minuty, slov, titul) {
    const ted = Date.now(), zacatek = ted - minuty * 60000;
    const core = soubory.find((f) => f.nazev === 'docProps/core.xml');
    const coreXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:dcmitype="http://purl.org/dc/dcmitype/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(titul || '')}</dc:title><dc:creator>${esc(autor)}</dc:creator><cp:lastModifiedBy>${esc(autor)}</cp:lastModifiedBy><cp:revision>${Math.max(2, Math.round(minuty / 6))}</cp:revision><dcterms:created xsi:type="dcterms:W3CDTF">${iso(zacatek)}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${iso(ted)}</dcterms:modified></cp:coreProperties>`;
    if (core) core.data = enc.encode(coreXml); else soubory.push({ nazev: 'docProps/core.xml', data: enc.encode(coreXml) });
    const app = soubory.find((f) => f.nazev === 'docProps/app.xml');
    if (app) {
      let x = dec.decode(app.data);
      const nastav = (tag, v) => { x = new RegExp(`<${tag}>`).test(x) ? x.replace(new RegExp(`<${tag}>[^<]*</${tag}>`), `<${tag}>${v}</${tag}>`) : x.replace('</Properties>', `<${tag}>${v}</${tag}></Properties>`); };
      nastav('TotalTime', minuty);
      if (slov) { nastav('Words', slov); nastav('Pages', Math.max(1, Math.ceil(slov / 320))); nastav('Characters', slov * 6); }
      nastav('Company', 'Pražské služby a.s.');
      app.data = enc.encode(x);
    }
    return { zacatek, ted };
  }

  // Doplní core/app do [Content_Types] a _rels, pokud v balíčku chybí
  function zajistiDocProps(soubory) {
    const ct = soubory.find((f) => f.nazev === '[Content_Types].xml');
    let x = dec.decode(ct.data);
    if (!x.includes('/docProps/core.xml')) x = x.replace('</Types>', '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>');
    ct.data = enc.encode(x);
    const rels = soubory.find((f) => f.nazev === '_rels/.rels');
    if (rels) { let r = dec.decode(rels.data); if (!r.includes('core-properties')) { r = r.replace('</Relationships>', '<Relationship Id="rIdCore" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>'); rels.data = enc.encode(r); } }
  }

  async function nactiBalicek(buf) {
    const zip = await S.rozbalZip(buf);
    const soubory = [];
    for (const n of zip.poradi) soubory.push({ nazev: n, data: await zip.cti(n) });
    return soubory;
  }
  const text = (soubory, n) => { const f = soubory.find((x) => x.nazev === n); return f ? dec.decode(f.data) : null; };
  const nastavText = (soubory, n, t) => { const f = soubory.find((x) => x.nazev === n); if (f) f.data = enc.encode(t); else soubory.push({ nazev: n, data: enc.encode(t) }); };

  // ───────── 1) Word podle vzorové technické zprávy ─────────
  const RPR = (o = {}) => `<w:rPr>${o.b ? '<w:b/><w:bCs/>' : ''}${o.i ? '<w:i/><w:iCs/>' : ''}${o.color ? `<w:color w:val="${o.color}"/>` : ''}<w:sz w:val="${o.sz || 18}"/><w:szCs w:val="${o.sz || 18}"/></w:rPr>`;
  function runy(s, o = {}) {
    return S.inline(s).map((r) => String(r.t).split('\n').map((cast, j) => (j ? `<w:r>${RPR(o)}<w:br/></w:r>` : '') + (cast ? `<w:r>${RPR({ ...o, b: o.b || r.b, i: o.i || r.i })}<w:t xml:space="preserve">${esc(cast)}</w:t></w:r>` : '')).join('')).join('');
  }
  const pPrRPR = '<w:rPr><w:sz w:val="18"/><w:szCs w:val="18"/></w:rPr>';
  const odstavec = (s) => `<w:p><w:pPr><w:spacing w:after="100"/>${pPrRPR}</w:pPr>${runy(s, { color: '000000' })}</w:p>`;
  const prazdny = () => `<w:p><w:pPr>${pPrRPR}</w:pPr></w:p>`;
  const jeCislo = (t) => /\d/.test(t) && /^[-–+]?\s*[\d\s.,]+\s*(Kč|%|m²|m2|m³|m3|ks|m|kg|t|h|hod\.?|bm|kpl)?\s*$/i.test(S.prostyText(t).trim());

  function tabulkaVzor(rows, zar) {
    const n = Math.max(...rows.map((r) => r.length));
    const vahy = Array.from({ length: n }, (_, c) => Math.min(40, Math.max(7, ...rows.map((r, i) => S.prostyText(r[c] ?? '').length * (i ? 1 : 0.7)))));
    const suma = vahy.reduce((a, b) => a + b, 0);
    const sirky = vahy.map((v) => Math.max(500, Math.floor((9634 * v) / suma)));
    const okraje = ['top', 'left', 'bottom', 'right'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="AAAAAA"/>`).join('');
    const tblB = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="single" w:sz="4" w:space="0" w:color="auto"/>`).join('');
    let x = `<w:tbl><w:tblPr><w:tblW w:w="9634" w:type="dxa"/><w:tblBorders>${tblB}</w:tblBorders><w:tblLayout w:type="fixed"/><w:tblCellMar><w:left w:w="10" w:type="dxa"/><w:right w:w="10" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="0000" w:firstRow="0" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="0"/></w:tblPr><w:tblGrid>${sirky.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
    rows.forEach((r, ri) => {
      const hl = ri === 0;
      x += `<w:tr>${hl ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}`;
      for (let c = 0; c < n; c++) {
        const t = r[c] ?? '';
        const fill = hl ? '1E6B3F' : ri % 2 === 0 ? 'EAF1E2' : 'FFFFFF';
        const jc = zar[c] === 'r' || (!hl && jeCislo(t)) ? '<w:jc w:val="right"/>' : zar[c] === 'c' ? '<w:jc w:val="center"/>' : '';
        x += `<w:tc><w:tcPr><w:tcW w:w="${sirky[c]}" w:type="dxa"/><w:tcBorders>${okraje}</w:tcBorders><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/><w:tcMar><w:top w:w="80" w:type="dxa"/><w:left w:w="120" w:type="dxa"/><w:bottom w:w="80" w:type="dxa"/><w:right w:w="120" w:type="dxa"/></w:tcMar><w:vAlign w:val="center"/></w:tcPr><w:p><w:pPr>${jc}${pPrRPR}</w:pPr>${runy(t, hl ? { b: 1, color: 'FFFFFF' } : { color: '000000' })}</w:p></w:tc>`;
      }
      x += '</w:tr>';
    });
    return x + '</w:tbl>';
  }

  function teloVzor(bloky, styly) {
    let x = '', pred = null;
    for (const b of bloky) {
      if (b.t === 'h') {
        if (pred && pred !== 'h') x += prazdny();
        const u = b.uroven || 1;
        if (u === 1) x += `<w:p><w:pPr><w:pStyle w:val="${styly[1]}"/><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="296242"/></w:pBdr><w:rPr><w:sz w:val="36"/><w:szCs w:val="36"/></w:rPr></w:pPr>${runy(b.text, { sz: 36 })}</w:p>`;
        else x += `<w:p><w:pPr><w:pStyle w:val="${styly[Math.min(u, 3)] || styly[2]}"/><w:rPr><w:sz w:val="28"/><w:szCs w:val="28"/></w:rPr></w:pPr>${runy(b.text, { sz: u === 2 ? 28 : 22 })}</w:p>`;
      } else if (b.t === 'p') x += odstavec(b.text);
      else if (b.t === 'list') {
        for (const it of b.items) {
          const t = b.ol && it.cislo ? `${it.cislo} ${it.text}` : it.text;
          x += styly.seznam
            ? `<w:p><w:pPr><w:pStyle w:val="${styly.seznam}"/><w:numPr><w:ilvl w:val="${Math.min(it.lvl, 1)}"/><w:numId w:val="${styly.numId}"/></w:numPr><w:spacing w:after="80"/><w:contextualSpacing w:val="0"/>${pPrRPR}</w:pPr>${runy(t)}</w:p>`
            : `<w:p><w:pPr><w:spacing w:after="80"/><w:ind w:left="${360 + it.lvl * 360}" w:hanging="240"/>${pPrRPR}</w:pPr>${runy('• ' + t)}</w:p>`;
        }
      } else if (b.t === 'table') { x += tabulkaVzor(b.rows, b.zar); x += prazdny(); }
      else if (b.t === 'quote') x += `<w:p><w:pPr><w:spacing w:after="100"/><w:ind w:left="360"/>${pPrRPR}</w:pPr>${runy(b.text, { i: 1, color: '444444' })}</w:p>`;
      else if (b.t === 'code') x += b.text.split('\n').map((l) => odstavec(l)).join('');
      else if (b.t === 'hr') x += prazdny();
      pred = b.t;
    }
    return x;
  }

  // d = { druh, nazev, podtitul, lokalita, jmeno, funkce, firma, bloky, textCely }
  async function docxZeVzoru(d, vzorBase64) {
    const soubory = await nactiBalicek(b64NaBuf(vzorBase64));
    let doc = text(soubory, 'word/document.xml');
    const styly = text(soubory, 'word/styles.xml') || '';
    const najdiStyl = (jmeno) => { for (const m of styly.matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)) { const j = (m[2].match(/<w:name w:val="([^"]+)"/) || [])[1]; if (j && j.toLowerCase() === jmeno) return m[1]; } return null; };
    const st = { 1: najdiStyl('heading 1') || 'Heading1', 2: najdiStyl('heading 2') || 'Heading2', 3: najdiStyl('heading 3') || najdiStyl('heading 2') || 'Heading3', seznam: najdiStyl('list paragraph') };
    const num = doc.match(/<w:numPr><w:ilvl w:val="0"\/><w:numId w:val="(\d+)"\/><\/w:numPr>/);
    st.numId = num ? num[1] : null; if (!st.numId) st.seznam = null;

    const ted = new Date();
    const mesic = `${MESICE[ted.getMonth()]} ${ted.getFullYear()}`;
    const druh = (d.druh || 'Technická zpráva').toUpperCase();
    const titul = `<w:p><w:pPr><w:spacing w:before="400" w:after="120"/><w:jc w:val="center"/>${pPrRPR}</w:pPr>${runy(druh, { b: 1, color: '1E6B3F', sz: 36 })}</w:p>`
      + (d.podtitul ? `<w:p><w:pPr><w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="E47723"/></w:pBdr><w:spacing w:after="80"/><w:jc w:val="center"/>${pPrRPR}</w:pPr>${runy(d.podtitul, { b: 1, color: 'E47723', sz: 24 })}</w:p>` : '')
      + `<w:p><w:pPr>${d.podtitul ? '' : '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="4" w:color="E47723"/></w:pBdr>'}<w:spacing w:before="120" w:after="400"/><w:jc w:val="center"/>${pPrRPR}</w:pPr>${runy(d.nazev || '', { color: '444444' })}</w:p>`;
    const podpis = `${prazdny()}<w:p><w:pPr><w:tabs><w:tab w:val="right" w:pos="9638"/></w:tabs><w:spacing w:before="600"/>${pPrRPR}</w:pPr>${runy(`Zpracoval: ${d.jmeno}${d.funkce ? ', ' + d.funkce.toLowerCase() : ''}${d.firma ? ', ' + d.firma : ''}`, { color: '444444', sz: 16 })}<w:r>${RPR()}<w:tab/></w:r>${runy(mesic, { color: '444444', sz: 16 })}</w:p>`;
    const telo = titul + teloVzor(d.bloky, st) + podpis;

    const zac = doc.indexOf('<w:body>') + 8;
    const sect = doc.lastIndexOf('<w:sectPr');
    const konec = doc.lastIndexOf('</w:body>');
    doc = doc.slice(0, zac) + telo + (sect > zac && sect < konec ? doc.slice(sect, konec) : '') + doc.slice(konec);
    nastavText(soubory, 'word/document.xml', doc);

    // záhlaví a zápatí: název akce a měsíc
    for (const f of soubory.filter((x) => /^word\/(header|footer)\d*\.xml$/.test(x.nazev))) {
      let x = dec.decode(f.data);
      x = x.replace(/(<w:t[^>]*>)Podklad pro výběrové řízení – [^<]*(<\/w:t>)/, (_, a, b) => a + esc(`${d.podtitul || velke((d.druh || 'Technická zpráva').toLowerCase())} – ${d.kratkyNazev || d.nazev || ''}`) + b);
      x = x.replace(/(<w:t[^>]*>)(Leden|Únor|Březen|Duben|Květen|Červen|Červenec|Srpen|Září|Říjen|Listopad|Prosinec)(<\/w:t>)/, (_, a, m, b) => a + velke(MESICE[ted.getMonth()]) + b);
      x = x.replace(/(<w:t[^>]*>)( ?)20\d\d(<\/w:t>)/, (_, a, mez, b) => a + mez + ted.getFullYear() + b);
      f.data = enc.encode(x);
    }
    const slov = pocetSlov(d.textCely || '');
    zajistiDocProps(soubory);
    upravMetadata(soubory, d.jmeno, casUprav(slov), slov, d.nazev);
    return S.zabalZip(soubory);
  }

  // ───────── 2) Revize existujícího Wordu: sledované změny a komentáře ─────────
  // zmeny: [{ puvodni, novy, komentar }]  (novy prázdný = smazat, puvodni prázdný → jen komentář nelze)
  // komentare: [{ text, komentar }]
  async function revizeDocx(base64, zmeny, komentare, autor) {
    const soubory = await nactiBalicek(b64NaBuf(base64));
    const xml = text(soubory, 'word/document.xml');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const el = (n) => doc.createElementNS(W, 'w:' + n);
    const at = (e, n, v) => e.setAttributeNS(W, 'w:' + n, String(v));
    const inicialy = autor.split(/\s+/).map((s) => s[0] || '').join('').toUpperCase();

    // časy úprav – rozložené realisticky za sebou
    const pocet = zmeny.length + komentare.length;
    const minuty = Math.max(8, Math.round(pocet * (1.5 + Math.random() * 2) + 5));
    let cas = Date.now() - minuty * 60000;
    const dalsiCas = () => { cas += (40 + Math.random() * 200) * 1000; return iso(Math.min(cas, Date.now())); };

    let maxId = 0;
    doc.querySelectorAll('*').forEach((e) => { const v = e.getAttributeNS(W, 'id'); if (v && /^\d+$/.test(v)) maxId = Math.max(maxId, +v); });
    const noveId = () => ++maxId;

    // komentáře – existující část comments.xml?
    let komXml = text(soubory, 'word/comments.xml');
    const komDoc = new DOMParser().parseFromString(komXml || `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:comments xmlns:w="${W}"></w:comments>`, 'application/xml');
    let maxKom = -1;
    komDoc.documentElement.childNodes.forEach((c) => { const v = c.getAttributeNS && c.getAttributeNS(W, 'id'); if (v) maxKom = Math.max(maxKom, +v); });
    let pridanoKom = 0;

    // rozdělí běhy odstavce tak, aby každý měl nejvýš jeden textový prvek
    function normalizujBehy(p) {
      for (const r of [...p.getElementsByTagNameNS(W, 'r')]) {
        if (r.parentNode !== p) continue;
        const deti = [...r.childNodes].filter((c) => c.nodeType === 1 && c.localName !== 'rPr');
        if (deti.length <= 1) continue;
        const rPr = [...r.childNodes].find((c) => c.localName === 'rPr');
        for (const c of deti) { const nr = el('r'); if (rPr) nr.appendChild(rPr.cloneNode(true)); nr.appendChild(c); p.insertBefore(nr, r); }
        p.removeChild(r);
      }
    }
    const textBehu = (r) => { const c = [...r.childNodes].find((x) => x.nodeType === 1 && x.localName !== 'rPr'); if (!c) return ''; return c.localName === 't' ? c.textContent : c.localName === 'tab' ? '\t' : ''; };
    function behy(p) { return [...p.childNodes].filter((c) => c.nodeType === 1 && c.localName === 'r'); }
    function rozdelBeh(r, k) { // rozdělí běh na pozici k (uvnitř textu)
      const t = [...r.childNodes].find((x) => x.localName === 't'); if (!t) return;
      const s = t.textContent; if (k <= 0 || k >= s.length) return;
      const r2 = r.cloneNode(true);
      t.textContent = s.slice(0, k); t.setAttribute('xml:space', 'preserve');
      const t2 = [...r2.childNodes].find((x) => x.localName === 't'); t2.textContent = s.slice(k); t2.setAttribute('xml:space', 'preserve');
      r.parentNode.insertBefore(r2, r.nextSibling);
    }
    // vrátí běhy pokrývající přesně úsek [od, do) textu odstavce
    function vyberBehy(p, od, doo) {
      for (const hranice of [od, doo]) {
        let poz = 0;
        for (const r of behy(p)) { const l = textBehu(r).length; if (hranice > poz && hranice < poz + l) { rozdelBeh(r, hranice - poz); break; } poz += l; }
      }
      let poz = 0; const out = [];
      for (const r of behy(p)) { const l = textBehu(r).length; if (poz >= od && poz + l <= doo && l) out.push(r); poz += l; }
      return out;
    }
    function najdi(hledany) {
      const h = String(hledany || '').trim(); if (!h) return null;
      const re = new RegExp(h.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'));
      for (const p of doc.getElementsByTagNameNS(W, 'p')) {
        const t = [...p.childNodes].filter((c) => c.localName === 'r').map(textBehu).join('');
        const m = t.match(re);
        if (!m) continue;
        normalizujBehy(p);
        return { p, od: m.index, doo: m.index + m[0].length };
      }
      return null;
    }
    function pridejKomentar(p, prvni, posledni, textKom) {
      const id = ++maxKom;
      const s = el('commentRangeStart'); at(s, 'id', id); p.insertBefore(s, prvni);
      const e = el('commentRangeEnd'); at(e, 'id', id); p.insertBefore(e, posledni.nextSibling);
      const rr = el('r');
      const ref = el('commentReference'); at(ref, 'id', id); rr.appendChild(ref); p.insertBefore(rr, e.nextSibling);
      const k = komDoc.createElementNS(W, 'w:comment');
      k.setAttributeNS(W, 'w:id', String(id)); k.setAttributeNS(W, 'w:author', autor); k.setAttributeNS(W, 'w:date', dalsiCas()); k.setAttributeNS(W, 'w:initials', inicialy);
      String(textKom).split('\n').forEach((radek) => {
        const kp = komDoc.createElementNS(W, 'w:p'); const kr = komDoc.createElementNS(W, 'w:r'); const kt = komDoc.createElementNS(W, 'w:t');
        kt.setAttribute('xml:space', 'preserve'); kt.textContent = radek; kr.appendChild(kt); kp.appendChild(kr); k.appendChild(kp);
      });
      komDoc.documentElement.appendChild(k); pridanoKom++;
    }

    const vysledek = { provedeno: 0, nenalezeno: [] };
    for (const z of zmeny) {
      const f = najdi(z.puvodni || '');
      if (!f) { vysledek.nenalezeno.push(z.puvodni); continue; }
      const vybrane = vyberBehy(f.p, f.od, f.doo);
      if (!vybrane.length) { vysledek.nenalezeno.push(z.puvodni); continue; }
      const datum = dalsiCas();
      const del = el('del'); at(del, 'id', noveId()); at(del, 'author', autor); at(del, 'date', datum);
      f.p.insertBefore(del, vybrane[0]);
      for (const r of vybrane) {
        for (const t of [...r.childNodes].filter((x) => x.localName === 't')) { const dt = el('delText'); dt.setAttribute('xml:space', 'preserve'); dt.textContent = t.textContent; r.replaceChild(dt, t); }
        del.appendChild(r);
      }
      let posledni = del;
      if (z.novy) {
        const ins = el('ins'); at(ins, 'id', noveId()); at(ins, 'author', autor); at(ins, 'date', datum);
        const r = el('r'); const rPr = [...vybrane[0].childNodes].find((x) => x.localName === 'rPr'); if (rPr) r.appendChild(rPr.cloneNode(true));
        const t = el('t'); t.setAttribute('xml:space', 'preserve'); t.textContent = z.novy; r.appendChild(t); ins.appendChild(r);
        f.p.insertBefore(ins, del.nextSibling); posledni = ins;
      }
      if (z.komentar) pridejKomentar(f.p, del, posledni, z.komentar);
      vysledek.provedeno++;
    }
    for (const k of komentare) {
      const f = najdi(k.text || '');
      if (!f) { vysledek.nenalezeno.push(k.text); continue; }
      const vybrane = vyberBehy(f.p, f.od, f.doo);
      if (!vybrane.length) { vysledek.nenalezeno.push(k.text); continue; }
      pridejKomentar(f.p, vybrane[0], vybrane[vybrane.length - 1], k.komentar);
      vysledek.provedeno++;
    }

    nastavText(soubory, 'word/document.xml', new XMLSerializer().serializeToString(doc));
    if (pridanoKom) {
      nastavText(soubory, 'word/comments.xml', new XMLSerializer().serializeToString(komDoc));
      if (!komXml) {
        const ct = soubory.find((f) => f.nazev === '[Content_Types].xml');
        ct.data = enc.encode(dec.decode(ct.data).replace('</Types>', '<Override PartName="/word/comments.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.comments+xml"/></Types>'));
        const rel = soubory.find((f) => f.nazev === 'word/_rels/document.xml.rels');
        rel.data = enc.encode(dec.decode(rel.data).replace('</Relationships>', '<Relationship Id="rIdKomentare1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/comments" Target="comments.xml"/></Relationships>'));
      }
    }
    // zachovat původní datum vytvoření, změnit autora poslední úpravy, přičíst čas úprav
    const core = text(soubory, 'docProps/core.xml');
    if (core) {
      let c = core.replace(/<cp:lastModifiedBy>[^<]*<\/cp:lastModifiedBy>/, `<cp:lastModifiedBy>${esc(autor)}</cp:lastModifiedBy>`).replace(/(<dcterms:modified[^>]*>)[^<]*(<\/dcterms:modified>)/, `$1${iso(Date.now())}$2`);
      c = c.replace(/<cp:revision>(\d+)<\/cp:revision>/, (_, n) => `<cp:revision>${+n + Math.max(1, Math.round(minuty / 8))}</cp:revision>`);
      if (!/lastModifiedBy/.test(c)) c = c.replace('</cp:coreProperties>', `<cp:lastModifiedBy>${esc(autor)}</cp:lastModifiedBy></cp:coreProperties>`);
      nastavText(soubory, 'docProps/core.xml', c);
    }
    const app = text(soubory, 'docProps/app.xml');
    if (app && /<TotalTime>\d+<\/TotalTime>/.test(app)) nastavText(soubory, 'docProps/app.xml', app.replace(/<TotalTime>(\d+)<\/TotalTime>/, (_, n) => `<TotalTime>${+n + minuty}</TotalTime>`));
    return { blob: S.zabalZip(soubory), ...vysledek };
  }

  // ───────── 3) Excel rozpočet se vzorci (styl slepého rozpočtu PS) ─────────
  const sloupec = (i) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
  const cislo = (t) => { const s = S.prostyText(String(t ?? '')).replace(/\s| /g, '').replace(/Kč|%|ks|m2|m²|m3|m³|hod\.?|kpl/gi, '').replace(',', '.'); return s !== '' && !isNaN(+s) ? +s : null; };
  const xs = (s) => esc(String(s ?? ''));

  // tabulky: [{ nadpis, rows }] ; volby: { nazev, slepy, jmeno }
  function xlsxRozpocet(tabulky, volby = {}) {
    // styly: 0 normal, 1 titul, 2 podtitul, 3 hlavička, 4 text, 5 číslo, 6 měna, 7 vstup (žlutá měna), 8 mezisoučet text, 9 mezisoučet měna, 10 oddíl, 11 celkem text, 12 celkem měna, 13 pozn, 14 dph text, 15 dph měna
    const styles = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><numFmts count="2"><numFmt numFmtId="164" formatCode="#,##0.00\\ &quot;Kč&quot;"/><numFmt numFmtId="165" formatCode="#,##0.##"/></numFmts>
<fonts count="5"><font><sz val="10"/><name val="Arial"/></font><font><b/><sz val="14"/><color rgb="FF1E6B3F"/><name val="Arial"/></font><font><b/><sz val="10"/><color rgb="FFFFFFFF"/><name val="Arial"/></font><font><b/><sz val="10"/><name val="Arial"/></font><font><i/><sz val="9"/><color rgb="FF595959"/><name val="Arial"/></font></fonts>
<fills count="7"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill><fill><patternFill patternType="solid"><fgColor rgb="FF1E6B3F"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFFFF9EF"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFEAF1E2"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFE47723"/></patternFill></fill><fill><patternFill patternType="solid"><fgColor rgb="FFF2F2F2"/></patternFill></fill></fills>
<borders count="2"><border><left/><right/><top/><bottom/><diagonal/></border><border><left style="thin"><color rgb="FFAAAAAA"/></left><right style="thin"><color rgb="FFAAAAAA"/></right><top style="thin"><color rgb="FFAAAAAA"/></top><bottom style="thin"><color rgb="FFAAAAAA"/></bottom><diagonal/></border></borders>
<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>
<cellXfs count="16">
<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>
<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="center"/></xf>
<xf numFmtId="0" fontId="0" fillId="0" borderId="1" xfId="0" applyBorder="1" applyAlignment="1"><alignment wrapText="1" vertical="top"/></xf>
<xf numFmtId="165" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="164" fontId="0" fillId="0" borderId="1" xfId="0" applyNumberFormat="1" applyBorder="1"/>
<xf numFmtId="164" fontId="0" fillId="3" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1" applyProtection="1"><protection locked="0"/></xf>
<xf numFmtId="0" fontId="3" fillId="4" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="3" fillId="4" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="3" fillId="0" borderId="0" xfId="0" applyFont="1"/>
<xf numFmtId="0" fontId="2" fillId="5" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="2" fillId="5" borderId="1" xfId="0" applyNumberFormat="1" applyFont="1" applyFill="1" applyBorder="1"/>
<xf numFmtId="0" fontId="4" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment wrapText="1"/></xf>
<xf numFmtId="0" fontId="0" fillId="6" borderId="1" xfId="0" applyFill="1" applyBorder="1"/>
<xf numFmtId="164" fontId="0" fillId="6" borderId="1" xfId="0" applyNumberFormat="1" applyFill="1" applyBorder="1"/>
</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`;

    const radky = []; const merge = [];
    let r = 1;
    const bunka = (c, v, s, typ) => {
      const ref = sloupec(c) + r;
      if (v == null || v === '') return `<c r="${ref}" s="${s}"/>`;
      if (typ === 'f') return `<c r="${ref}" s="${s}"><f>${xs(v)}</f></c>`;
      if (typeof v === 'number') return `<c r="${ref}" s="${s}"><v>${v}</v></c>`;
      return `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${xs(v)}</t></is></c>`;
    };
    const radek = (bunky, vyska) => { radky.push(`<row r="${r}"${vyska ? ` ht="${vyska}" customHeight="1"` : ''}>${bunky.join('')}</row>`); r++; };

    radek([bunka(0, `${volby.firma || 'PRAŽSKÉ SLUŽBY a.s.'} – ${volby.slepy ? 'Slepý rozpočet' : 'Rozpočet'}`, 1)], 22); merge.push(`A1:F1`);
    radek([bunka(0, volby.nazev || '', 2)]); merge.push('A2:F2');
    if (volby.slepy) { radek([bunka(0, 'Vyplňte pouze žlutě podbarvené buňky „Jedn. cena bez DPH (Kč)“. Ceny uvádějte v Kč bez DPH, konečné včetně všech nákladů.', 13)], 26); merge.push(`A${r - 1}:F${r - 1}`); }
    r++;

    const mezisoucty = [];
    const hlavicka = ['P.č.', 'Popis položky', 'MJ', 'Množství', 'Jedn. cena bez DPH (Kč)', 'Cena celkem bez DPH (Kč)'];
    tabulky.forEach((tab, ti) => {
      const h = tab.rows[0].map((x) => S.prostyText(x).toLowerCase());
      const ix = (re) => h.findIndex((x) => re.test(x));
      const iPc = ix(/^(p\.?\s*č|poř|č\.?$|#)/), iMj = ix(/^mj|jednotk(a|y)$|^m\.?j/), iMn = ix(/množ|počet|qty/);
      let iJc = ix(/jedn.*cen|cena.*jedn|j\.\s*c/), iCelk = h.length - 1 - [...h].reverse().findIndex((x) => /celkem|cena za|cena bez|cena$/.test(x));
      if (iCelk >= h.length || iCelk === iJc) iCelk = -1;
      let iPopis = ix(/popis|položka|název|výkon|práce|činnost|díl/); if (iPopis < 0) iPopis = [0, 1, 2, 3].find((i) => i !== iPc && i !== iMj && i !== iMn && i !== iJc && i < h.length) ?? 0;
      const oddil = String.fromCharCode(65 + ti);
      radek([bunka(0, tab.nadpis ? S.prostyText(tab.nadpis) : `${oddil}) Oddíl ${oddil}`, 10)]); merge.push(`A${r - 1}:F${r - 1}`);
      radek(hlavicka.map((t, c) => bunka(c, t, 3)), 28);
      const prvni = r; let poradi = 0;
      for (const row of tab.rows.slice(1)) {
        const popis = S.prostyText(row[iPopis] ?? '');
        const mezisouc = /mezisou|celkem|součet|rekapitul|dph/i.test(row.map((x) => S.prostyText(x)).join(' ')) && !cislo(row[iMn]);
        if (!popis.trim() || mezisouc) continue;
        poradi++;
        const mn = iMn >= 0 ? cislo(row[iMn]) : 1;
        const jc = volby.slepy ? null : (iJc >= 0 ? cislo(row[iJc]) : (iCelk >= 0 && mn ? (cislo(row[iCelk]) ?? 0) / mn : null));
        radek([
          bunka(0, iPc >= 0 && S.prostyText(row[iPc]).trim() ? S.prostyText(row[iPc]).trim() : `${oddil}${poradi}`, 4),
          bunka(1, popis, 4), bunka(2, iMj >= 0 ? S.prostyText(row[iMj]) : '', 4),
          bunka(3, mn ?? 1, 5),
          bunka(4, jc, volby.slepy ? 7 : 6),
          bunka(5, `IFERROR(D${r}*E${r},0)`, 6, 'f'),
        ]);
      }
      const posl = r - 1;
      radek([bunka(0, '', 8), bunka(1, `Mezisoučet ${oddil}${tab.nadpis ? ' – ' + S.prostyText(tab.nadpis).replace(/^[A-Z]\)\s*/, '').slice(0, 60) : ''}`, 8), bunka(2, '', 8), bunka(3, '', 8), bunka(4, '', 8), bunka(5, posl >= prvni ? `SUM(F${prvni}:F${posl})` : '0', 9, 'f')]);
      mezisoucty.push({ ref: `F${r - 1}`, nazev: tab.nadpis ? S.prostyText(tab.nadpis) : `Oddíl ${oddil}` });
      r++;
    });
    // rekapitulace
    radek([bunka(0, 'Rekapitulace', 10)]); merge.push(`A${r - 1}:F${r - 1}`);
    const rekap1 = r;
    mezisoucty.forEach((m, i) => { radek([bunka(0, String(i + 1), 4), bunka(1, m.nazev, 4), bunka(2, '', 4), bunka(3, '', 4), bunka(4, '', 4), bunka(5, m.ref, 6, 'f')]); });
    const bez = r;
    radek([bunka(0, '', 8), bunka(1, 'Celkem bez DPH', 8), bunka(2, '', 8), bunka(3, '', 8), bunka(4, '', 8), bunka(5, `SUM(F${rekap1}:F${bez - 1})`, 9, 'f')]);
    radek([bunka(0, '', 14), bunka(1, 'DPH 21 %', 14), bunka(2, '', 14), bunka(3, '', 14), bunka(4, '', 14), bunka(5, `ROUND(F${bez}*0.21,2)`, 15, 'f')]);
    radek([bunka(0, '', 11), bunka(1, 'Celkem vč. DPH', 11), bunka(2, '', 11), bunka(3, '', 11), bunka(4, '', 11), bunka(5, `F${bez}+F${bez + 1}`, 12, 'f')]);
    r++;
    if (volby.slepy) {
      radek([bunka(0, 'Uchazeč (obchodní firma):', 10)]); merge.push(`A${r - 1}:B${r - 1}`);
      radek([bunka(0, 'Datum a podpis oprávněné osoby:', 10)]); merge.push(`A${r - 1}:B${r - 1}`);
      r++;
    }
    radek([bunka(0, `Zpracoval: ${volby.jmeno || ''}${volby.funkce ? ', ' + volby.funkce : ''} · ${S.mesicRok()}`, 13)]); merge.push(`A${r - 1}:F${r - 1}`);

    const sheet = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheetPr><pageSetUpPr fitToPage="1"/></sheetPr><sheetViews><sheetView workbookViewId="0" showGridLines="0"/></sheetViews><sheetFormatPr defaultRowHeight="14"/><cols><col min="1" max="1" width="7" customWidth="1"/><col min="2" max="2" width="58" customWidth="1"/><col min="3" max="3" width="9" customWidth="1"/><col min="4" max="4" width="11" customWidth="1"/><col min="5" max="5" width="18" customWidth="1"/><col min="6" max="6" width="20" customWidth="1"/></cols><sheetData>${radky.join('')}</sheetData><mergeCells count="${merge.length}">${merge.map((m) => `<mergeCell ref="${m}"/>`).join('')}</mergeCells><pageMargins left="0.6" right="0.5" top="0.6" bottom="0.6" header="0.3" footer="0.3"/><pageSetup paperSize="9" orientation="portrait" fitToWidth="1" fitToHeight="0"/></worksheet>`;

    const ted = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    const blob = S.zabalZip([
      { nazev: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
      { nazev: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
      { nazev: 'xl/workbook.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${volby.slepy ? 'Slepý rozpočet' : 'Rozpočet'}" sheetId="1" r:id="rId1"/></sheets><calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>` },
      { nazev: 'xl/_rels/workbook.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>` },
      { nazev: 'xl/worksheets/sheet1.xml', data: sheet },
      { nazev: 'xl/styles.xml', data: styles },
      { nazev: 'docProps/core.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${xs(volby.nazev)}</dc:title><dc:creator>${xs(volby.jmeno)}</dc:creator><cp:lastModifiedBy>${xs(volby.jmeno)}</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${iso(Date.now() - casUprav(tabulky.reduce((a, t) => a + t.rows.length * 12, 0)) * 60000)}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${ted}</dcterms:modified></cp:coreProperties>` },
    ]);
    return new Blob([blob], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  // Najde v Markdownu tabulky rozpočtu a nadpisy nad nimi
  function tabulkyZMd(md) {
    const B = S.parseMd(md); const out = []; let nadpis = '';
    for (const b of B) {
      if (b.t === 'h') nadpis = b.text;
      else if (b.t === 'p' && /^\*\*.*\*\*$/.test(b.text.trim())) nadpis = b.text;
      else if (b.t === 'table') { out.push({ nadpis, rows: b.rows }); nadpis = ''; }
    }
    return out;
  }
  const jeRozpocet = (rows) => { const h = rows[0].map((x) => S.prostyText(x).toLowerCase()).join(' '); return /množ|počet/.test(h) && /cen|kč|celkem/.test(h); };

  // Extrakce textu z DOCX (pro vzor i revizi)
  async function textDocx(base64) {
    const soubory = await nactiBalicek(b64NaBuf(base64));
    const doc = new DOMParser().parseFromString(text(soubory, 'word/document.xml'), 'application/xml');
    const out = [];
    const pt = (p) => [...p.getElementsByTagNameNS(W, '*')].map((e) => (e.localName === 't' ? e.textContent : e.localName === 'tab' ? '\t' : '')).join('');
    const styl = (p) => p.getElementsByTagNameNS(W, 'pStyle')[0]?.getAttributeNS(W, 'val') || '';
    const projdi = (el) => { for (const c of el.children) { if (c.localName === 'p') { const t = pt(c); if (!t.trim()) continue; const s = styl(c); out.push((/1$/.test(s) && /nadpis|heading/i.test(s) ? '## ' : /2$/.test(s) && /nadpis|heading/i.test(s) ? '### ' : /seznam|list/i.test(s) ? '- ' : '') + t); } else if (c.localName === 'tbl') { for (const tr of c.getElementsByTagNameNS(W, 'tr')) out.push('| ' + [...tr.getElementsByTagNameNS(W, 'tc')].map((tc) => [...tc.getElementsByTagNameNS(W, 'p')].map(pt).join(' ')).join(' | ') + ' |'); } else projdi(c); } };
    projdi(doc.getElementsByTagNameNS(W, 'body')[0]);
    return out.join('\n');
  }

  G.Dokumenty = { docxZeVzoru, revizeDocx, xlsxRozpocet, tabulkyZMd, jeRozpocet, textDocx, b64NaBuf };
})(typeof window !== 'undefined' ? window : globalThis);
