// PushButtON — práce s dokumenty Office v prohlížeči (bez externích knihoven)
//  • čtení textu z .docx a .xlsx (přílohy, zdroje agentů, vzory)
//  • výstup do Wordu podle vzorového dokumentu: text z Markdownu se vloží do vzoru .docx,
//    takže zůstane jeho záhlaví, zápatí, okraje, písma a styly nadpisů.
// Potřebuje window.Sablona z markdown.js (parseMd, inline, rozbalZip).
(function (G) {
  'use strict';
  const S = G.Sablona;
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  const enc = new TextEncoder();

  // ───────── čtení ─────────
  const textOdstavce = (p) => [...p.getElementsByTagNameNS(W, '*')].map((el) => (el.localName === 't' ? el.textContent : el.localName === 'tab' ? '\t' : el.localName === 'br' || el.localName === 'cr' ? '\n' : '')).join('');
  function telaNaText(koren) {
    const out = [];
    const projdi = (el) => {
      for (const c of el.children) {
        if (c.localName === 'p') {
          const st = c.getElementsByTagNameNS(W, 'pStyle')[0]?.getAttributeNS(W, 'val') || '';
          const m = st.match(/(?:heading|nadpis)\s*(\d)/i) || (/^(title|n[áa]zev)$/i.test(st) ? [0, '1'] : null);
          const t = textOdstavce(c);
          out.push(m && t.trim() ? '#'.repeat(Math.min(+m[1] + (/(title|n[áa]zev)/i.test(st) ? 0 : 1), 4)) + ' ' + t : t);
        } else if (c.localName === 'tbl') {
          for (const tr of c.children) if (tr.localName === 'tr') out.push('| ' + [...tr.children].filter((x) => x.localName === 'tc').map((tc) => [...tc.getElementsByTagNameNS(W, 'p')].map(textOdstavce).join(' ').trim()).join(' | ') + ' |');
          out.push('');
        } else projdi(c);
      }
    };
    projdi(koren);
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  async function docxText(buf) {
    const zip = await S.rozbalZip(buf); const xml = await zip.text('word/document.xml');
    if (!xml) throw new Error('Soubor není dokument Word.');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    return telaNaText(doc.getElementsByTagNameNS(W, 'body')[0] || doc.documentElement);
  }
  async function xlsxText(buf) {
    const zip = await S.rozbalZip(buf); const P = new DOMParser();
    const sd = []; const ss = await zip.text('xl/sharedStrings.xml');
    if (ss) for (const si of P.parseFromString(ss, 'application/xml').getElementsByTagName('si')) sd.push([...si.getElementsByTagName('t')].map((t) => t.textContent).join(''));
    const wb = await zip.text('xl/workbook.xml');
    const jm = wb ? [...P.parseFromString(wb, 'application/xml').getElementsByTagName('sheet')].map((s) => s.getAttribute('name')) : [];
    const listy = zip.poradi.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
    const sl = (r) => { const m = (r || '').match(/^[A-Z]+/); let n = 0; if (m) for (const ch of m[0]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
    const out = [];
    for (let i = 0; i < listy.length; i++) {
      const d = P.parseFromString(await zip.text(listy[i]), 'application/xml'); out.push(`### List: ${jm[i] || 'List ' + (i + 1)}`);
      let c = 0;
      for (const row of d.getElementsByTagName('row')) {
        if (++c > 3000) { out.push('… (další řádky vynechány)'); break; }
        const h = [];
        for (const cel of row.getElementsByTagName('c')) { const t = cel.getAttribute('t'), v = cel.getElementsByTagName('v')[0]?.textContent ?? ''; const x = t === 's' ? sd[+v] ?? '' : t === 'inlineStr' ? [...cel.getElementsByTagName('t')].map((q) => q.textContent).join('') : v; const ix = sl(cel.getAttribute('r')); h[ix >= 0 ? ix : h.length] = String(x).replace(/[\r\n;]+/g, ' '); }
        if (h.some((x) => x)) out.push(Array.from(h, (x) => x ?? '').join(';'));
      }
      out.push('');
    }
    return out.join('\n');
  }

  // ───────── zápis ZIP ─────────
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  const crc32 = (u8) => { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  async function deflate(u8) {
    if (typeof CompressionStream === 'undefined') return null;
    try { return new Uint8Array(await new Response(new Blob([u8]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()); } catch { return null; }
  }
  async function zabalZip(soubory) { // [{ nazev, data: Uint8Array }]
    const casti = [], centralni = []; let pos = 0;
    const d = new Date(), cas = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), dat = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    for (const f of soubory) {
      const jm = enc.encode(f.nazev), crc = crc32(f.data);
      let data = f.data, metoda = 0;
      if (f.data.length > 64) { const z = await deflate(f.data); if (z && z.length < f.data.length) { data = z; metoda = 8; } }
      const h = new DataView(new ArrayBuffer(30));
      h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(6, 0x0800, true); h.setUint16(8, metoda, true);
      h.setUint16(10, cas, true); h.setUint16(12, dat, true); h.setUint32(14, crc, true); h.setUint32(18, data.length, true); h.setUint32(22, f.data.length, true);
      h.setUint16(26, jm.length, true); h.setUint16(28, 0, true);
      casti.push(new Uint8Array(h.buffer), jm, data);
      const c = new DataView(new ArrayBuffer(46));
      c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(8, 0x0800, true); c.setUint16(10, metoda, true);
      c.setUint16(12, cas, true); c.setUint16(14, dat, true); c.setUint32(16, crc, true); c.setUint32(20, data.length, true); c.setUint32(24, f.data.length, true);
      c.setUint16(28, jm.length, true); c.setUint32(42, pos, true);
      centralni.push(new Uint8Array(c.buffer), jm);
      pos += 30 + jm.length + data.length;
    }
    const velC = centralni.reduce((s, x) => s + x.length, 0);
    const e = new DataView(new ArrayBuffer(22));
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, soubory.length, true); e.setUint16(10, soubory.length, true); e.setUint32(12, velC, true); e.setUint32(16, pos, true);
    return new Blob([...casti, ...centralni, new Uint8Array(e.buffer)], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  // ───────── rozbor vzoru ─────────
  const ZNACKY = ['OBSAH', 'NAZEV', 'DATUM', 'AUTOR', 'FUNKCE', 'FIRMA'];
  function stylyVzoru(xml) {
    const st = { nadpis: {}, typy: {} };
    if (!xml) return st;
    const d = new DOMParser().parseFromString(xml, 'application/xml');
    for (const s of d.getElementsByTagNameNS(W, 'style')) {
      const id = s.getAttributeNS(W, 'styleId'), typ = s.getAttributeNS(W, 'type');
      const jm = (s.getElementsByTagNameNS(W, 'name')[0]?.getAttributeNS(W, 'val') || '').toLowerCase();
      if (!id) continue;
      if (typ === 'paragraph') {
        let m = jm.match(/^heading (\d)$/) || id.match(/^(?:Heading|Nadpis)(\d)$/i);
        if (m && !st.nadpis[m[1]]) st.nadpis[m[1]] = id;
        if ((jm === 'title' || /^(Title|Nzev|Název)$/i.test(id)) && !st.titul) st.titul = id;
        if ((jm === 'quote' || /^(Quote|Citace)$/i.test(id)) && !st.citace) st.citace = id;
        if ((jm === 'list paragraph' || /^(ListParagraph|Odstavecseseznamem)$/i.test(id)) && !st.seznam) st.seznam = id;
        if (s.getAttributeNS(W, 'default') === '1' || s.getAttributeNS(W, 'default') === 'true') st.normal = id;
      } else if (typ === 'table' && (jm === 'table grid' || /^(TableGrid|Mkatabulky)$/i.test(id)) && !st.tabulka) st.tabulka = id;
    }
    return st;
  }
  async function rozborVzoru(buf) {
    const zip = await S.rozbalZip(buf);
    const xml = await zip.text('word/document.xml');
    if (!xml) throw new Error('Soubor není dokument Word (.docx).');
    const d = new DOMParser().parseFromString(xml, 'application/xml');
    const body = d.getElementsByTagNameNS(W, 'body')[0];
    const text = telaNaText(body);
    let vse = text;
    for (const n of zip.poradi) if (/^word\/(header|footer)\d*\.xml$/.test(n)) vse += '\n' + telaNaText(new DOMParser().parseFromString(await zip.text(n), 'application/xml').documentElement);
    const znacky = ZNACKY.filter((z) => new RegExp('\\{\\{\\s*' + z + '\\s*\\}\\}', 'i').test(vse));
    const st = stylyVzoru(await zip.text('word/styles.xml'));
    return {
      text, znacky,
      zahlavi: zip.poradi.some((n) => /^word\/header\d*\.xml$/.test(n)), zapati: zip.poradi.some((n) => /^word\/footer\d*\.xml$/.test(n)),
      nadpisy: Object.keys(st.nadpis).length, titul: !!st.titul, tabulka: body.getElementsByTagNameNS(W, 'tbl').length > 0,
    };
  }

  // ───────── Markdown → WordprocessingML ─────────
  const xe = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '');
  // vl = { b, i, sz } – vlastnosti celého odstavce (např. nadpis bez stylu ve vzoru)
  function behy(text, vl = {}) {
    return S.inline(text).map((r) => {
      const b = r.b || vl.b, i = r.i || vl.i, sz = r.code ? 19 : vl.sz;
      const pr = (r.code ? '<w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/>' : '') + (b ? '<w:b/><w:bCs/>' : '') + (i ? '<w:i/><w:iCs/>' : '') + (sz ? `<w:sz w:val="${sz}"/><w:szCs w:val="${sz}"/>` : '');
      return String(r.t).split('\n').map((cast, k) => `<w:r>${pr ? `<w:rPr>${pr}</w:rPr>` : ''}${k ? '<w:br/>' : ''}<w:t xml:space="preserve">${xe(cast)}</w:t></w:r>`).join('');
    }).join('');
  }
  const odst = (obsah, ppr = '') => `<w:p>${ppr ? `<w:pPr>${ppr}</w:pPr>` : ''}${obsah}</w:p>`;
  const jeCislo = (t) => /^[-–+]?\s*[\d\s.,]+\s*(Kč|%|m²|m2|m³|m3|ks|m|kg|t|h|hod\.?|bm|kpl)?\s*$/i.test(S.prostyText(t).trim()) && /\d/.test(t);

  // Vlastnosti tabulky ze vzoru s šířkou 100 % (tblW musí být ve správném pořadí podle schématu)
  function sTblW(pr) {
    let x = pr.replace(/<w:tblW\b[^>]*\/>/, '');
    if (/<w:tblPr\b[^>]*\/>/.test(x)) return '<w:tblPr><w:tblW w:w="5000" w:type="pct"/></w:tblPr>';
    const m = x.match(/<w:(jc|tblCellSpacing|tblInd|tblBorders|shd|tblLayout|tblCellMar|tblLook|tblCaption|tblDescription)\b/);
    const kam = m ? x.indexOf(m[0]) : x.lastIndexOf('</w:tblPr>');
    return x.slice(0, kam) + '<w:tblW w:w="5000" w:type="pct"/>' + x.slice(kam);
  }
  function blokyNaXml(bloky, st, tblPr) {
    const pocetH1 = bloky.filter((b) => b.t === 'h' && b.lvl === 1).length;
    const posun = pocetH1 <= 1 ? 1 : 0; // jediný „#“ je název dokumentu, „##“ jsou pak nadpisy 1. úrovně
    const nadpis = (lvl) => {
      if (lvl === 1 && posun) return st.titul ? `<w:pStyle w:val="${st.titul}"/>` : st.nadpis[1] ? `<w:pStyle w:val="${st.nadpis[1]}"/>` : '';
      const u = Math.max(1, Math.min(lvl - posun, 6));
      const id = st.nadpis[u] || st.nadpis[Math.min(u, 3)] || st.nadpis[1];
      return id ? `<w:pStyle w:val="${id}"/><w:keepNext/>` : '<w:keepNext/><w:spacing w:before="240" w:after="80"/>';
    };
    return bloky.map((b) => {
      switch (b.t) {
        case 'h': {
          const ppr = nadpis(b.lvl);
          return odst(behy(b.text, /pStyle/.test(ppr) ? {} : { b: 1, sz: b.lvl === 1 ? 32 : b.lvl === 2 ? 28 : 24 }), ppr);
        }
        case 'p': return odst(behy(b.text));
        case 'list': {
          let n = 0;
          return b.items.map((it) => {
            n = it.cislo ? parseInt(it.cislo, 10) || n + 1 : n + 1;
            const zn = b.ol ? `${n}.` : it.lvl % 2 ? '–' : '•';
            const left = 360 + it.lvl * 360;
            return odst(`<w:r><w:t xml:space="preserve">${zn}</w:t></w:r><w:r><w:tab/></w:r>` + behy(it.text), `${st.seznam ? `<w:pStyle w:val="${st.seznam}"/>` : ''}<w:tabs><w:tab w:val="left" w:pos="${left}"/></w:tabs><w:spacing w:after="60"/><w:ind w:left="${left}" w:hanging="360"/><w:contextualSpacing/>`);
          }).join('');
        }
        case 'table': {
          const n = Math.max(...b.rows.map((r) => r.length));
          const sirka = Math.floor(5000 / n);
          const pr = tblPr ? sTblW(tblPr)
            : `<w:tblPr>${st.tabulka ? `<w:tblStyle w:val="${st.tabulka}"/>` : ''}<w:tblW w:w="5000" w:type="pct"/>${st.tabulka ? '' : '<w:tblBorders><w:top w:val="single" w:sz="4" w:color="A6A6A6"/><w:left w:val="single" w:sz="4" w:color="A6A6A6"/><w:bottom w:val="single" w:sz="4" w:color="A6A6A6"/><w:right w:val="single" w:sz="4" w:color="A6A6A6"/><w:insideH w:val="single" w:sz="4" w:color="A6A6A6"/><w:insideV w:val="single" w:sz="4" w:color="A6A6A6"/></w:tblBorders>'}<w:tblLayout w:type="autofit"/><w:tblCellMar><w:left w:w="85" w:type="dxa"/><w:right w:w="85" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="04A0" w:firstRow="1" w:lastRow="0" w:firstColumn="0" w:lastColumn="0" w:noHBand="0" w:noVBand="1"/></w:tblPr>`;
          const radky = b.rows.map((r, ri) => `<w:tr>${ri === 0 ? '<w:trPr><w:tblHeader/><w:cantSplit/></w:trPr>' : '<w:trPr><w:cantSplit/></w:trPr>'}${Array.from({ length: n }, (_, c) => {
            const t = r[c] ?? '';
            const jc = b.zar[c] === 'r' || (ri && jeCislo(t)) ? 'right' : b.zar[c] === 'c' ? 'center' : '';
            const stin = ri === 0 && !tblPr && !st.tabulka ? '<w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/>' : '';
            return `<w:tc><w:tcPr><w:tcW w:w="${sirka}" w:type="pct"/>${stin}</w:tcPr>${odst(behy(t, ri === 0 ? { b: 1 } : {}), `<w:spacing w:before="20" w:after="20"/>${jc ? `<w:jc w:val="${jc}"/>` : ''}`)}</w:tc>`;
          }).join('')}</w:tr>`).join('');
          return `<w:tbl>${pr}<w:tblGrid>${Array.from({ length: n }, () => `<w:gridCol w:w="${Math.floor(9000 / n)}"/>`).join('')}</w:tblGrid>${radky}</w:tbl>` + odst('', '<w:spacing w:after="0"/>');
        }
        case 'code': return b.text.split('\n').map((l) => odst(`<w:r><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="19"/></w:rPr><w:t xml:space="preserve">${xe(l)}</w:t></w:r>`, '<w:spacing w:after="0"/>')).join('');
        case 'quote': return odst(behy(b.text, st.citace ? {} : { i: 1 }), st.citace ? `<w:pStyle w:val="${st.citace}"/>` : '<w:pBdr><w:left w:val="single" w:sz="12" w:space="8" w:color="BFBFBF"/></w:pBdr><w:ind w:left="567"/>');
        case 'hr': return odst('', '<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="BFBFBF"/></w:pBdr>');
        default: return '';
      }
    }).join('');
  }

  // Nahrazení {{ZNACKA}} v odstavcích (značka může být ve Wordu rozdělená do více běhů)
  function nahradZnacky(doc, hodnoty) {
    for (const p of [...doc.getElementsByTagNameNS(W, 'p')]) {
      const tt = [...p.getElementsByTagNameNS(W, 't')];
      const cely = tt.map((t) => t.textContent).join('');
      if (!cely.includes('{{')) continue;
      let prazdna = false;
      let novy = cely.replace(/\{\{\s*([A-ZÁ-Ž]+)\s*\}\}/gi, (m, k) => { const h = hodnoty[k.toUpperCase()]; if (h == null) return m; if (!h) prazdna = true; return h; });
      // nevyplněné údaje (např. jméno autora) nenechají po sobě osiřelé čárky a oddělovače
      if (prazdna) novy = novy.replace(/([:,])\s*,(\s*,)*/g, '$1').replace(/[,:]\s*([·|–])/g, ' $1').replace(/^\s*[,·|–]\s*|\s*[,·|–]\s*$/g, '').replace(/ {2,}/g, ' ');
      if (novy === cely) continue;
      tt.forEach((t, i) => { t.textContent = i ? '' : novy; if (!i) t.setAttribute('xml:space', 'preserve'); });
    }
  }
  const serializuj = (doc) => {
    const s = new XMLSerializer().serializeToString(doc);
    return s.startsWith('<?xml') ? s : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' + s;
  };

  // Hlavní funkce: Markdown → .docx podle vzoru. meta = { nazev, autor, funkce, firma }
  async function docxZeVzoru(md, vzorBuf, meta = {}) {
    const zip = await S.rozbalZip(vzorBuf);
    const P = new DOMParser();
    const docXml = await zip.text('word/document.xml');
    if (!docXml) throw new Error('Vzor není dokument Word (.docx).');
    const doc = P.parseFromString(docXml, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('Vzor se nepodařilo přečíst.');
    const body = doc.getElementsByTagNameNS(W, 'body')[0];
    const st = stylyVzoru(await zip.text('word/styles.xml'));
    const prvniTab = body.getElementsByTagNameNS(W, 'tbl')[0];
    const tblPrEl = prvniTab && [...prvniTab.children].find((c) => c.localName === 'tblPr');
    const tblPr = tblPrEl ? new XMLSerializer().serializeToString(tblPrEl).replace(/\sxmlns:w="[^"]*"/, '') : '';

    let bloky = S.parseMd(md);
    // název dokumentu = první nadpis „#“
    const iTit = bloky.findIndex((b) => b.t === 'h');
    const titul = iTit >= 0 && bloky[iTit].lvl === 1 ? S.prostyText(bloky[iTit].text) : '';
    const nazev = meta.nazev || titul || 'Dokument';
    const hodnoty = { NAZEV: nazev, DATUM: S.datumCz(), AUTOR: meta.autor || '', FUNKCE: meta.funkce || '', FIRMA: meta.firma || '' };
    // Když má vzor vlastní místo pro název ({{NAZEV}}), první nadpis se do textu podruhé nedává
    const vseVzor = docXml.replace(/<[^>]+>/g, '');
    if (titul && /\{\{\s*NAZEV\s*\}\}/i.test(vseVzor)) bloky = bloky.filter((_, i) => i !== iTit);

    const frag = P.parseFromString(`<w:body xmlns:w="${W}">${blokyNaXml(bloky, st, tblPr)}</w:body>`, 'application/xml');
    if (frag.getElementsByTagName('parsererror').length) throw new Error('Text dokumentu se nepodařilo převést.');
    const nove = [...frag.documentElement.childNodes].map((n) => doc.importNode(n, true));

    const misto = [...body.getElementsByTagNameNS(W, 'p')].find((p) => /\{\{\s*OBSAH\s*\}\}/i.test(textOdstavce(p)));
    if (misto) {
      for (const n of nove) misto.parentNode.insertBefore(n, misto);
      misto.parentNode.removeChild(misto);
    } else {
      // vzor bez značky: tělo se nahradí, zůstane nastavení stránky (záhlaví, zápatí, okraje)
      const sekce = [...body.children].filter((c) => c.localName === 'sectPr').pop();
      for (const c of [...body.childNodes]) if (c !== sekce) body.removeChild(c);
      for (const n of nove) body.insertBefore(n, sekce || null);
    }
    nahradZnacky(doc, hodnoty);

    const vystup = new Map();
    vystup.set('word/document.xml', serializuj(doc));
    for (const n of zip.poradi) {
      if (/^word\/(header|footer)\d*\.xml$/.test(n)) {
        const x = await zip.text(n);
        if (x && x.includes('{{')) { const d = P.parseFromString(x, 'application/xml'); nahradZnacky(d, hodnoty); vystup.set(n, serializuj(d)); }
      }
    }
    // metadata: název, autor, čas vytvoření
    const core = await zip.text('docProps/core.xml');
    if (core) {
      const ted = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
      let c = core;
      const nastav = (tag, hod, attr = '') => {
        const re = new RegExp(`<${tag}(\\s[^>]*)?>[\\s\\S]*?</${tag}>|<${tag}(\\s[^>]*)?/>`);
        const el = `<${tag}${attr}>${xe(hod)}</${tag}>`;
        c = re.test(c) ? c.replace(re, el) : c.replace(/<\/cp:coreProperties>/, el + '</cp:coreProperties>');
      };
      nastav('dc:title', nazev);
      if (meta.autor) { nastav('dc:creator', meta.autor); nastav('cp:lastModifiedBy', meta.autor); }
      nastav('cp:revision', '1');
      if (c.includes('xmlns:dcterms') && c.includes('xmlns:xsi')) { nastav('dcterms:created', ted, ' xsi:type="dcterms:W3CDTF"'); nastav('dcterms:modified', ted, ' xsi:type="dcterms:W3CDTF"'); }
      vystup.set('docProps/core.xml', c);
    }
    // vzor uložený jako šablona Wordu (.dotx) → výstup musí být běžný dokument
    const ct = await zip.text('[Content_Types].xml');
    if (ct && ct.includes('wordprocessingml.template.main+xml')) vystup.set('[Content_Types].xml', ct.replace('wordprocessingml.template.main+xml', 'wordprocessingml.document.main+xml'));
    const soubory = [];
    for (const n of zip.poradi) soubory.push({ nazev: n, data: vystup.has(n) ? enc.encode(vystup.get(n)) : await zip.cti(n) });
    return zabalZip(soubory);
  }

  const nazevSouboru = (t) => (String(t || 'dokument').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 90) || 'dokument') + '.docx';
  const b64NaBuf = (b64) => { const s = atob(b64); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };

  G.Dokumenty = { docxText, xlsxText, rozborVzoru, docxZeVzoru, zabalZip, nazevSouboru, b64NaBuf };
})(window);
