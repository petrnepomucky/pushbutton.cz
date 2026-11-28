// AI pracoviště — převod odpovědi (Markdown) do firemní šablony: náhled HTML a dokument Word (.docx)
// Bez externích knihoven: vlastní čtení a zápis ZIP, generování WordprocessingML.
(function (G) {
  'use strict';

  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  const MESICE = ['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'];
  const mesicRok = (d = new Date()) => `${MESICE[d.getMonth()]} ${d.getFullYear()}`;
  const datumCz = (d = new Date()) => `${d.getDate()}. ${d.getMonth() + 1}. ${d.getFullYear()}`;

  // ───────────── Markdown → bloky ─────────────
  const RE_POL = /^(\s*)([-*+•]|\d+[.)])\s+(.*)$/;

  function bunky(l) {
    let s = l.trim();
    if (s.startsWith('|')) s = s.slice(1);
    if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
    return s.split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));
  }

  function parseMd(md) {
    const L = String(md || '').replace(/\r/g, '').split('\n');
    const B = [];
    let para = [];
    let i = 0;
    const flush = () => { if (para.length) { B.push({ t: 'p', text: para.join('\n') }); para = []; } };
    while (i < L.length) {
      const l = L[i];
      let m;
      if (/^\s*```/.test(l)) {
        flush(); const kod = []; i++;
        while (i < L.length && !/^\s*```/.test(L[i])) kod.push(L[i++]);
        i++; B.push({ t: 'code', text: kod.join('\n') }); continue;
      }
      if (!l.trim()) { flush(); i++; continue; }
      if ((m = l.match(/^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/))) { flush(); B.push({ t: 'h', lvl: m[1].length, text: m[2] }); i++; continue; }
      if (/^\s*(-\s*){3,}$|^\s*(\*\s*){3,}$|^\s*(_\s*){3,}$/.test(l)) { flush(); B.push({ t: 'hr' }); i++; continue; }
      if (/^\s*\|.*\|\s*$/.test(l) && i + 1 < L.length && /^\s*\|?\s*:?-{2,}/.test(L[i + 1])) {
        flush();
        const zar = bunky(L[i + 1]).map((c) => { c = c.trim(); return c.startsWith(':') && c.endsWith(':') ? 'c' : c.endsWith(':') ? 'r' : 'l'; });
        const rows = [bunky(l)]; i += 2;
        while (i < L.length && /^\s*\|/.test(L[i])) rows.push(bunky(L[i++]));
        B.push({ t: 'table', rows, zar }); continue;
      }
      if (RE_POL.test(l)) {
        flush(); const items = []; let ol = null;
        while (i < L.length && (m = L[i].match(RE_POL))) {
          const cislo = /\d/.test(m[2]) ? m[2] : null;
          if (ol === null) ol = !!cislo;
          items.push({ lvl: Math.min(3, Math.floor(m[1].replace(/\t/g, '  ').length / 2)), text: m[3], cislo });
          i++;
          while (i < L.length && L[i].trim() && /^\s{2,}\S/.test(L[i]) && !RE_POL.test(L[i])) { items[items.length - 1].text += ' ' + L[i].trim(); i++; }
        }
        B.push({ t: 'list', ol, items }); continue;
      }
      if ((m = l.match(/^\s*>\s?(.*)$/))) {
        flush(); const q = [m[1]]; i++;
        while (i < L.length && (m = L[i].match(/^\s*>\s?(.*)$/))) { q.push(m[1]); i++; }
        B.push({ t: 'quote', text: q.join('\n') }); continue;
      }
      para.push(l.trim()); i++;
    }
    flush();
    return B;
  }

  function inline(s) {
    const out = [];
    const re = /\*\*(.+?)\*\*|__(.+?)__|\*(?=\S)(.+?)(?<=\S)\*|`([^`]+)`/g;
    let last = 0, m;
    s = String(s ?? '');
    while ((m = re.exec(s))) {
      if (m.index > last) out.push({ t: s.slice(last, m.index) });
      if (m[1] != null || m[2] != null) out.push({ t: m[1] ?? m[2], b: 1 });
      else if (m[3] != null) out.push({ t: m[3], i: 1 });
      else out.push({ t: m[4], code: 1 });
      last = re.lastIndex;
    }
    if (last < s.length) out.push({ t: s.slice(last) });
    return out.map((r) => ({ ...r, t: r.t.replace(/\\([\\*_`|#])/g, '$1') }));
  }
  const prostyText = (s) => inline(s).map((r) => r.t).join('');

  // Rozdělí odpověď na název, bloky dokumentu a poznámky pro zpracovatele (ty do dokumentu nejdou)
  function dokument(md) {
    let B = parseMd(md);
    let poznamky = [];
    const k = B.findIndex((b) => b.t === 'h' && /pozn[aá]mky\s+pro\s+zpracovatele/i.test(b.text));
    if (k >= 0) { poznamky = B.slice(k + 1); B = B.slice(0, k); }
    let nazev = '';
    const h1 = B.findIndex((b) => b.t === 'h' && b.lvl === 1);
    if (h1 >= 0 && B.slice(0, h1).every((b) => b.t !== 'h')) { nazev = prostyText(B[h1].text); B.splice(h1, 1); }
    const urovne = B.filter((b) => b.t === 'h').map((b) => b.lvl);
    const min = urovne.length ? Math.min(...urovne) : 1;
    B.forEach((b) => { if (b.t === 'h') b.uroven = Math.min(3, b.lvl - min + 1); });
    while (B.length && B[B.length - 1].t === 'hr') B.pop();
    return { nazev, bloky: B, poznamky };
  }

  const jeCislo = (t) => /^[-–+]?\s*[\d\s.,]+\s*(Kč|%|m²|m2|m³|m3|ks|m|kg|t|h|hod\.?|bm|kpl|soubor)?\s*$/i.test(prostyText(t).trim()) && /\d/.test(t);

  // ───────────── HTML ─────────────
  function htmlInline(s) {
    return inline(s).map((r) => {
      let x = esc(r.t);
      if (r.code) x = `<code>${x}</code>`;
      if (r.b) x = `<strong>${x}</strong>`;
      if (r.i) x = `<em>${x}</em>`;
      return x;
    }).join('').replace(/\n/g, '<br>');
  }

  function htmlBloky(B) {
    return B.map((b) => {
      switch (b.t) {
        case 'h': { const n = Math.min(6, (b.uroven || b.lvl) + 1); return `<h${n}>${htmlInline(b.text)}</h${n}>`; }
        case 'p': return `<p>${htmlInline(b.text)}</p>`;
        case 'list': {
          const tag = b.ol ? 'ol' : 'ul';
          return `<${tag}>` + b.items.map((it) => `<li style="margin-left:${it.lvl * 1.3}em"${b.ol && it.cislo ? ` value="${parseInt(it.cislo, 10)}"` : ''}>${htmlInline(it.text)}</li>`).join('') + `</${tag}>`;
        }
        case 'table': {
          const n = Math.max(...b.rows.map((r) => r.length));
          return '<div class="tab-obal"><table>' + b.rows.map((r, ri) => '<tr>' + Array.from({ length: n }, (_, c) => {
            const t = r[c] ?? ''; const tag = ri === 0 ? 'th' : 'td';
            const al = b.zar[c] === 'r' || (ri && jeCislo(t)) ? ' class="vpravo"' : b.zar[c] === 'c' ? ' class="stred"' : '';
            return `<${tag}${al}>${htmlInline(t)}</${tag}>`;
          }).join('') + '</tr>').join('') + '</table></div>';
        }
        case 'code': return `<pre>${esc(b.text)}</pre>`;
        case 'quote': return `<blockquote>${htmlInline(b.text)}</blockquote>`;
        case 'hr': return '<hr>';
        default: return '';
      }
    }).join('');
  }

  function vetou(druh) { const s = String(druh || '').trim(); return s ? s[0].toUpperCase() + s.slice(1).toLowerCase() : ''; }

  // Náhled dokumentu v šabloně (d = { sablona, druh, nazev, lokalita, jmeno, funkce, firma, podpis, bloky })
  function nahledHtml(d) {
    const ps = d.sablona === 'ps';
    const druh = (d.druh || 'DOKUMENT').toUpperCase();
    const hlav = ps
      ? `<div class="pz-hlavicka"><div class="pz-zel"><b>PRAŽSKÉ SLUŽBY a.s.</b><span>${esc(vetou(druh))}${d.nazev ? ' – ' + esc(d.nazev) : ''}</span></div><div class="pz-or">${esc(d.lokalita || '').replace(/,\s*/, '<br>')}</div></div>`
      : `<div class="pz-hlavicka-n"><b>${esc(d.firma || '')}</b><span>${esc(datumCz())}</span></div>`;
    const titul = `<div class="pz-titul"><div class="pz-druh">${esc(druh)}</div>${d.nazev ? `<div class="pz-nazev">${esc(d.nazev)}</div>` : ''}${d.lokalita ? `<div class="pz-lok">${esc(d.lokalita)}</div>` : ''}</div>`;
    const podpis = d.podpis
      ? `<div class="pz-podpis"><div class="pz-p1"><small>Zpracoval:</small><b>${esc(d.jmeno)}</b><span>${esc(d.funkce)}</span><span class="sedy">${esc(mesicRok())}</span></div><div class="pz-p2"><small>Schválil / razítko:</small></div></div>`
      : '';
    const pata = ps
      ? `Pražské služby a.s. | Zpracoval: ${esc(d.jmeno)} | ${esc(mesicRok())}`
      : `${esc(d.firma || '')}${d.firma ? ' | ' : ''}Zpracoval: ${esc(d.jmeno)} | ${esc(mesicRok())}`;
    return `<div class="papir ${ps ? 'ps' : 'neutral'}">${hlav}<div class="pz-telo">${titul}<div class="pz-obsah">${htmlBloky(d.bloky)}</div>${podpis}</div><div class="pz-pata">${pata}</div></div>`;
  }

  // ───────────── ZIP ─────────────
  const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(u8) { let c = 0xffffffff; for (let i = 0; i < u8.length; i++) c = CRC[(c ^ u8[i]) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

  function zabalZip(soubory) {
    const enc = new TextEncoder();
    const casti = [], centr = [];
    let off = 0;
    for (const f of soubory) {
      const n = enc.encode(f.nazev);
      const d = typeof f.data === 'string' ? enc.encode(f.data) : f.data;
      const crc = crc32(d);
      const lh = new Uint8Array(30 + n.length); const v = new DataView(lh.buffer);
      v.setUint32(0, 0x04034b50, true); v.setUint16(4, 20, true); v.setUint16(6, 0x0800, true);
      v.setUint16(12, 0x21, true); v.setUint32(14, crc, true); v.setUint32(18, d.length, true); v.setUint32(22, d.length, true);
      v.setUint16(26, n.length, true); lh.set(n, 30);
      casti.push(lh, d);
      const ch = new Uint8Array(46 + n.length); const w = new DataView(ch.buffer);
      w.setUint32(0, 0x02014b50, true); w.setUint16(4, 20, true); w.setUint16(6, 20, true); w.setUint16(8, 0x0800, true);
      w.setUint16(14, 0x21, true); w.setUint32(16, crc, true); w.setUint32(20, d.length, true); w.setUint32(24, d.length, true);
      w.setUint16(28, n.length, true); w.setUint32(42, off, true); ch.set(n, 46);
      centr.push(ch);
      off += lh.length + d.length;
    }
    const csize = centr.reduce((a, c) => a + c.length, 0);
    const end = new Uint8Array(22); const e = new DataView(end.buffer);
    e.setUint32(0, 0x06054b50, true); e.setUint16(8, soubory.length, true); e.setUint16(10, soubory.length, true);
    e.setUint32(12, csize, true); e.setUint32(16, off, true);
    return new Blob([...casti, ...centr, end], { type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' });
  }

  async function rozbalZip(buf) {
    const u8 = new Uint8Array(buf), dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
    let e = u8.length - 22;
    while (e >= 0 && dv.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error('Soubor není platný dokument Office (ZIP).');
    const pocet = dv.getUint16(e + 10, true);
    let p = dv.getUint32(e + 16, true);
    const soubory = {}, poradi = [];
    const dec = new TextDecoder();
    for (let i = 0; i < pocet; i++) {
      if (dv.getUint32(p, true) !== 0x02014b50) break;
      const metoda = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
      const nlen = dv.getUint16(p + 28, true), xlen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
      const lho = dv.getUint32(p + 42, true);
      const nazev = dec.decode(u8.subarray(p + 46, p + 46 + nlen));
      p += 46 + nlen + xlen + clen;
      const start = lho + 30 + dv.getUint16(lho + 26, true) + dv.getUint16(lho + 28, true);
      soubory[nazev] = { metoda, data: u8.subarray(start, start + csize) };
      poradi.push(nazev);
    }
    return {
      poradi,
      async cti(n) {
        const f = soubory[n];
        if (!f) return null;
        if (f.metoda === 0) return f.data.slice();
        if (f.metoda === 8) {
          const s = new Blob([f.data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
          return new Uint8Array(await new Response(s).arrayBuffer());
        }
        throw new Error('Nepodporovaná komprese v souboru ' + n);
      },
      async text(n) { const d = await this.cti(n); return d ? dec.decode(d) : null; },
    };
  }

  // ───────────── WordprocessingML ─────────────
  const NS = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"';
  const SIRKA = 9638; // šířka textu A4 při okrajích 2 cm (dxa)

  function wRun(t, o = {}) {
    if (t === '' || t == null) return '';
    let rp = '';
    if (o.mono) rp += '<w:rFonts w:ascii="Courier New" w:hAnsi="Courier New" w:cs="Courier New"/>';
    if (o.b) rp += '<w:b/><w:bCs/>';
    if (o.i) rp += '<w:i/><w:iCs/>';
    if (o.caps) rp += '<w:caps/>';
    if (o.color) rp += `<w:color w:val="${o.color}"/>`;
    if (o.spacing) rp += `<w:spacing w:val="${o.spacing}"/>`;
    if (o.sz) rp += `<w:sz w:val="${o.sz}"/><w:szCs w:val="${o.sz}"/>`;
    return `<w:r>${rp ? `<w:rPr>${rp}</w:rPr>` : ''}<w:t xml:space="preserve">${esc(t)}</w:t></w:r>`;
  }

  function wInline(s, base = {}) {
    return inline(s).map((r) => r.t.split('\n').map((cast, j) =>
      (j ? '<w:r><w:br/></w:r>' : '') + wRun(cast, { ...base, b: base.b || r.b, i: base.i || r.i, mono: r.code })).join('')).join('');
  }

  function wP(runs, o = {}) {
    let pp = '';
    if (o.style) pp += `<w:pStyle w:val="${o.style}"/>`;
    if (o.keepNext) pp += '<w:keepNext/>';
    if (o.bdr) pp += `<w:pBdr>${o.bdr}</w:pBdr>`;
    if (o.shd) pp += `<w:shd w:val="clear" w:color="auto" w:fill="${o.shd}"/>`;
    if (o.tabs) pp += `<w:tabs>${o.tabs}</w:tabs>`;
    pp += `<w:spacing w:before="${o.before ?? 0}" w:after="${o.after ?? 120}"/>`;
    if (o.ind) pp += `<w:ind ${o.ind}/>`;
    if (o.jc) pp += `<w:jc w:val="${o.jc}"/>`;
    return `<w:p><w:pPr>${pp}</w:pPr>${runs || ''}</w:p>`;
  }

  const okraj = (strana, barva, sz = 4, space = 0) => `<w:${strana} w:val="single" w:sz="${sz}" w:space="${space}" w:color="${barva}"/>`;

  function wTabulka(rows, zar, T) {
    const n = Math.max(...rows.map((r) => r.length));
    // šířky sloupců podle délky obsahu (krátké sloupce typu „Poř.“ nebo „MJ“ zúží)
    const vahy = Array.from({ length: n }, (_, c) => Math.min(40, Math.max(4, ...rows.map((r) => prostyText(r[c] ?? '').length * (r === rows[0] ? 0.6 : 1)))));
    const soucet = vahy.reduce((a, b) => a + b, 0);
    const sirky = vahy.map((v) => Math.max(600, Math.floor((SIRKA * v) / soucet)));
    const brd = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => okraj(s, T.linky)).join('');
    let x = `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${brd}</w:tblBorders><w:tblCellMar><w:top w:w="40" w:type="dxa"/><w:left w:w="90" w:type="dxa"/><w:bottom w:w="40" w:type="dxa"/><w:right w:w="90" w:type="dxa"/></w:tblCellMar><w:tblLook w:val="04A0"/></w:tblPr><w:tblGrid>${sirky.map((w) => `<w:gridCol w:w="${w}"/>`).join('')}</w:tblGrid>`;
    rows.forEach((r, ri) => {
      const hl = ri === 0;
      x += `<w:tr>${hl ? '<w:trPr><w:tblHeader/></w:trPr>' : ''}`;
      for (let c = 0; c < n; c++) {
        const t = r[c] ?? '';
        const fill = hl ? T.thFill : (ri % 2 === 0 && T.zebra ? T.zebra : null);
        const jc = zar[c] === 'r' || (!hl && jeCislo(t)) ? 'right' : zar[c] === 'c' ? 'center' : 'left';
        x += `<w:tc><w:tcPr><w:tcW w:w="${sirky[c]}" w:type="dxa"/>${fill ? `<w:shd w:val="clear" w:color="auto" w:fill="${fill}"/>` : ''}<w:vAlign w:val="center"/></w:tcPr>${wP(wInline(t, hl ? { b: 1, color: T.thColor, sz: 18 } : { sz: 18, color: T.text }), { after: 0, jc })}</w:tc>`;
      }
      x += '</w:tr>';
    });
    return x + '</w:tbl>' + wP('', { after: 120 });
  }

  function wBloky(B, T) {
    return B.map((b) => {
      switch (b.t) {
        case 'h': {
          const u = b.uroven || Math.min(3, b.lvl);
          const st = T.st[u];
          const vel = { 1: 26, 2: 22, 3: 20 }[u];
          const barva = { 1: T.h1c, 2: T.h2c, 3: T.h3c }[u];
          return wP(wInline(b.text, { b: st && !T.prime ? 0 : 1, color: barva, sz: st && T.vlastni ? null : vel }), {
            style: st, keepNext: 1, before: u === 1 ? 280 : 200, after: u === 1 ? 120 : 80,
            bdr: u === 1 && T.h1b ? okraj('bottom', T.h1b, 4, 2) : '',
          });
        }
        case 'p': return wP(wInline(b.text, { color: T.text }), { after: 120 });
        case 'list': return b.items.map((it) => {
          const left = 360 + it.lvl * 360;
          return wP(wRun(b.ol ? (it.cislo || '•') : '•', { color: T.bullet, b: b.ol ? 1 : 0 }) + '<w:r><w:tab/></w:r>' + wInline(it.text, { color: T.text }),
            { tabs: `<w:tab w:val="left" w:pos="${left}"/>`, ind: `w:left="${left}" w:hanging="300"`, after: 60 });
        }).join('') + wP('', { after: 60 });
        case 'table': return wTabulka(b.rows, b.zar, T);
        case 'code': return b.text.split('\n').map((l) => wP(wRun(l || ' ', { mono: 1, sz: 18 }), { shd: 'F2F2F2', after: 0 })).join('') + wP('', { after: 60 });
        case 'quote': return wP(wInline(b.text, { i: 1, color: '555555' }), { ind: 'w:left="360"', bdr: okraj('left', T.akcent || 'A6A6A6', 12, 8) });
        case 'hr': return wP('', { bdr: okraj('bottom', 'BFBFBF', 4, 1) });
        default: return '';
      }
    }).join('');
  }

  const TEMATA = {
    ps: { text: '1A1A1A', h1c: '009645', h1b: '009645', h2c: '9A5200', h3c: '333333', thFill: '009645', thColor: 'FFFFFF', zebra: 'F2F8F4', linky: 'D9D9D9', bullet: 'F27D00', akcent: 'F27D00', st: { 1: 'Heading1', 2: 'Heading2', 3: 'Heading3' }, prime: 1 },
    neutral: { text: '1A1A1A', h1c: '1A1A1A', h1b: '7F7F7F', h2c: '404040', h3c: '404040', thFill: '404040', thColor: 'FFFFFF', zebra: 'F2F2F2', linky: 'BFBFBF', bullet: '404040', akcent: '7F7F7F', st: { 1: 'Heading1', 2: 'Heading2', 3: 'Heading3' }, prime: 1 },
  };

  function wTitul(d, ps) {
    const druh = (d.druh || 'DOKUMENT').toUpperCase();
    return wP(wRun(druh, { b: 1, sz: 40, color: '1A1A1A' }), { after: 40 })
      + (d.nazev ? wP(wRun(d.nazev, { b: 1, sz: 28, color: ps ? '009645' : '333333' }), { after: 20 }) : '')
      + (d.lokalita ? wP(wRun(d.lokalita, { sz: 22, color: '5A5A5A' }), { after: 0 }) : '')
      + wP('', { bdr: okraj('bottom', ps ? 'F27D00' : '999999', 12, 4), after: 240 });
  }

  function wPodpis(d, ps) {
    const bunka = (fill, obsah) => `<w:tc><w:tcPr><w:tcW w:w="4819" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/><w:tcMar><w:top w:w="120" w:type="dxa"/><w:left w:w="160" w:type="dxa"/><w:bottom w:w="120" w:type="dxa"/><w:right w:w="160" w:type="dxa"/></w:tcMar></w:tcPr>${obsah}</w:tc>`;
    const L = wP(wRun('Zpracoval:', { b: 1, sz: 16, color: '595959' }), { after: 40 })
      + wP(wRun(d.jmeno, { b: 1, sz: 20 }), { after: 0 })
      + wP(wRun(d.funkce, { sz: 18 }), { after: 0 })
      + wP(wRun(mesicRok(), { sz: 18, color: '595959' }), { after: 0 });
    const R = wP(wRun('Schválil / razítko:', { b: 1, sz: 16, color: '595959' }), { after: 0 });
    return wP('', { after: 240 })
      + `<w:tbl><w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>${okraj('insideV', 'FFFFFF', 24)}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="4819"/><w:gridCol w:w="4819"/></w:tblGrid><w:tr><w:trPr><w:cantSplit/><w:trHeight w:val="1300"/></w:trPr>${bunka(ps ? 'DCEEE4' : 'F2F2F2', L)}${bunka(ps ? 'FDE9D2' : 'F2F2F2', R)}</w:tr></w:tbl>`
      + wP('', { after: 0 });
  }

  function cisloStrany(o) {
    const rp = `<w:rPr><w:color w:val="${o.color}"/><w:sz w:val="${o.sz}"/><w:szCs w:val="${o.sz}"/>${o.b ? '<w:b/>' : ''}</w:rPr>`;
    return `<w:r>${rp}<w:fldChar w:fldCharType="begin"/></w:r><w:r>${rp}<w:instrText xml:space="preserve"> PAGE </w:instrText></w:r><w:r>${rp}<w:fldChar w:fldCharType="separate"/></w:r><w:r>${rp}<w:t>1</w:t></w:r><w:r>${rp}<w:fldChar w:fldCharType="end"/></w:r>`;
  }

  function wHlavicka(d, ps) {
    if (ps) {
      const druh = vetou(d.druh || 'Dokument');
      const lok = String(d.lokalita || '').split(/,\s*/);
      const tc = (w, fill, obsah) => `<w:tc><w:tcPr><w:tcW w:w="${w}" w:type="dxa"/><w:shd w:val="clear" w:color="auto" w:fill="${fill}"/><w:tcMar><w:top w:w="90" w:type="dxa"/><w:left w:w="160" w:type="dxa"/><w:bottom w:w="90" w:type="dxa"/><w:right w:w="160" w:type="dxa"/></w:tcMar><w:vAlign w:val="center"/></w:tcPr>${obsah}</w:tc>`;
      const vlevo = wP(wRun('PRAŽSKÉ SLUŽBY a.s.', { b: 1, sz: 24, color: 'FFFFFF' }), { after: 0 })
        + wP(wRun(`${druh}${d.nazev ? ' – ' + d.nazev : ''}`, { sz: 15, color: 'FFFFFF' }), { after: 0 });
      const vpravo = lok.map((r) => wP(wRun(r, { b: 1, sz: 18, color: 'FFFFFF' }), { after: 0, jc: 'right' })).join('') || wP('', { after: 0 });
      const zadne = ['top', 'left', 'bottom', 'right', 'insideH', 'insideV'].map((s) => `<w:${s} w:val="nil"/>`).join('');
      return `<w:hdr ${NS}><w:tbl><w:tblPr><w:tblW w:w="${SIRKA}" w:type="dxa"/><w:tblBorders>${zadne}</w:tblBorders><w:tblLayout w:type="fixed"/></w:tblPr><w:tblGrid><w:gridCol w:w="6500"/><w:gridCol w:w="${SIRKA - 6500}"/></w:tblGrid><w:tr><w:trPr><w:trHeight w:val="680"/></w:trPr>${tc(6500, '009848', vlevo)}${tc(SIRKA - 6500, 'F27D00', vpravo)}</w:tr></w:tbl>${wP('', { after: 0 })}</w:hdr>`;
    }
    return `<w:hdr ${NS}>${wP(wRun(d.firma || '', { b: 1, sz: 18, color: '333333' }) + '<w:r><w:tab/></w:r>' + wRun(datumCz(), { sz: 16, color: '7F7F7F' }), { tabs: `<w:tab w:val="right" w:pos="${SIRKA}"/>`, bdr: okraj('bottom', '999999', 4, 4), after: 0 })}</w:hdr>`;
  }

  function wPata(d, ps) {
    const o = { sz: 15, color: '595959' };
    const text = ps ? `Pražské služby a.s. | Zpracoval: ${d.jmeno} | ${mesicRok()} | strana ` : `${d.firma ? d.firma + ' | ' : ''}Zpracoval: ${d.jmeno} | ${mesicRok()} | strana `;
    return `<w:ftr ${NS}>${wP(wRun(text, o) + cisloStrany(o), { bdr: okraj('top', ps ? 'CCCCCC' : 'BFBFBF', 4, 4), jc: 'center', after: 0 })}</w:ftr>`;
  }

  const STYLY = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles ${NS}><w:docDefaults><w:rPrDefault><w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:eastAsia="Arial" w:cs="Arial"/><w:sz w:val="20"/><w:szCs w:val="20"/><w:lang w:val="cs-CZ"/></w:rPr></w:rPrDefault><w:pPrDefault><w:pPr><w:spacing w:after="120" w:line="264" w:lineRule="auto"/></w:pPr></w:pPrDefault></w:docDefaults>
<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>
<w:style w:type="paragraph" w:styleId="Heading1"><w:name w:val="heading 1"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="280" w:after="120"/><w:outlineLvl w:val="0"/></w:pPr><w:rPr><w:b/><w:sz w:val="26"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading2"><w:name w:val="heading 2"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="200" w:after="80"/><w:outlineLvl w:val="1"/></w:pPr><w:rPr><w:b/><w:sz w:val="22"/></w:rPr></w:style>
<w:style w:type="paragraph" w:styleId="Heading3"><w:name w:val="heading 3"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/><w:pPr><w:keepNext/><w:spacing w:before="160" w:after="60"/><w:outlineLvl w:val="2"/></w:pPr><w:rPr><w:b/><w:sz w:val="20"/></w:rPr></w:style>
<w:style w:type="table" w:default="1" w:styleId="TableNormal"><w:name w:val="Normal Table"/><w:uiPriority w:val="99"/><w:semiHidden/><w:tblPr><w:tblInd w:w="0" w:type="dxa"/><w:tblCellMar><w:top w:w="0" w:type="dxa"/><w:left w:w="108" w:type="dxa"/><w:bottom w:w="0" w:type="dxa"/><w:right w:w="108" w:type="dxa"/></w:tblCellMar></w:tblPr></w:style>
</w:styles>`;

  function coreXml(d) {
    const ted = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
    return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance"><dc:title>${esc(d.nazev || d.druh || '')}</dc:title><dc:creator>${esc(d.jmeno)}</dc:creator><cp:lastModifiedBy>${esc(d.jmeno)}</cp:lastModifiedBy><dcterms:created xsi:type="dcterms:W3CDTF">${ted}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${ted}</dcterms:modified></cp:coreProperties>`;
  }

  // Dokument z vestavěné šablony (Pražské služby nebo neutrální)
  function docxVestaveny(d) {
    const ps = d.sablona === 'ps';
    const T = TEMATA[ps ? 'ps' : 'neutral'];
    const telo = wTitul(d, ps) + wBloky(d.bloky, T) + (d.podpis ? wPodpis(d, ps) : '');
    const sect = `<w:sectPr><w:headerReference w:type="default" r:id="rIdH1"/><w:footerReference w:type="default" r:id="rIdF1"/><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1418" w:right="1134" w:bottom="1134" w:left="1134" w:header="510" w:footer="454" w:gutter="0"/></w:sectPr>`;
    const docXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<w:document ${NS}><w:body>${telo}${sect}</w:body></w:document>`;
    return zabalZip([
      { nazev: '[Content_Types].xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/><Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/><Override PartName="/word/header1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.header+xml"/><Override PartName="/word/footer1.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.footer+xml"/><Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/></Types>` },
      { nazev: '_rels/.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/></Relationships>` },
      { nazev: 'word/_rels/document.xml.rels', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rIdS" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/><Relationship Id="rIdH1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/header" Target="header1.xml"/><Relationship Id="rIdF1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/footer" Target="footer1.xml"/></Relationships>` },
      { nazev: 'word/document.xml', data: docXml },
      { nazev: 'word/styles.xml', data: STYLY },
      { nazev: 'word/header1.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` + wHlavicka(d, ps) },
      { nazev: 'word/footer1.xml', data: `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n` + wPata(d, ps) },
      { nazev: 'docProps/core.xml', data: coreXml(d) },
    ]);
  }

  // Sloučí zástupné značky {{…}} rozdělené Wordem do více běhů textu
  const slozZnacky = (xml) => xml.replace(/\{(?:<[^>]+>)*\{((?:[^{}<]|<[^>]+>)*?)\}(?:<[^>]+>)*\}/g, (_, vnitrek) => '{{' + vnitrek.replace(/<[^>]+>/g, '').trim() + '}}');

  // Dokument vložený do vlastní šablony .docx (zástupné značky {{OBSAH}}, {{NAZEV}} …)
  async function docxDoSablony(d, sablonaBuf) {
    const zip = await rozbalZip(sablonaBuf);
    const stylyXml = (await zip.text('word/styles.xml')) || '';
    const st = {};
    for (const m of stylyXml.matchAll(/<w:style\b[^>]*w:styleId="([^"]+)"[^>]*>([\s\S]*?)<\/w:style>/g)) {
      const jm = (m[2].match(/<w:name w:val="([^"]+)"/) || [])[1];
      const k = jm && { 'heading 1': 1, 'heading 2': 2, 'heading 3': 3 }[jm.toLowerCase()];
      if (k) st[k] = m[1];
    }
    const T = { text: null, h1c: null, h2c: null, h3c: null, h1b: null, thFill: 'D9D9D9', thColor: null, zebra: null, linky: 'A6A6A6', bullet: null, akcent: null, st, vlastni: 1 };
    const hodnoty = {
      NAZEV: d.nazev, DRUH: (d.druh || '').toUpperCase(), TYP: (d.druh || '').toUpperCase(), DATUM: datumCz(), MESIC: mesicRok(),
      ZPRACOVAL: d.jmeno, FUNKCE: d.funkce, FIRMA: d.firma, LOKALITA: d.lokalita,
    };
    const nahradZnacky = (xml) => slozZnacky(xml).replace(/\{\{([A-ZÁ-Ža-zá-ž_]+)\}\}/g, (cele, k) => {
      const v = hodnoty[k.toUpperCase()];
      return v == null ? cele : esc(v);
    });

    const ven = [];
    let mameObsah = false;
    for (const n of zip.poradi) {
      let data = await zip.cti(n);
      if (/^word\/(document|header\d*|footer\d*)\.xml$/.test(n)) {
        let xml = slozZnacky(new TextDecoder().decode(data));
        if (n === 'word/document.xml') {
          const maNazev = /\{\{NAZEV\}\}/i.test(xml);
          const telo = (maNazev ? '' : wP(wRun(d.nazev || d.druh || '', { b: 1, sz: 32 }), { after: 200 })) + wBloky(d.bloky, T) + (d.podpis ? wPodpis(d, false) : '');
          const re = /<w:p[ >](?:(?!<w:p[ >])[\s\S])*?\{\{OBSAH\}\}[\s\S]*?<\/w:p>/;
          if (re.test(xml)) xml = xml.replace(re, () => telo);
          else {
            const k = xml.lastIndexOf('<w:sectPr');
            const konec = xml.lastIndexOf('</w:body>');
            const kam = k > 0 && k < konec ? k : konec;
            xml = xml.slice(0, kam) + telo + xml.slice(kam);
          }
          mameObsah = true;
        }
        data = new TextEncoder().encode(nahradZnacky(xml));
      }
      ven.push({ nazev: n, data });
    }
    if (!mameObsah) throw new Error('Šablona neobsahuje word/document.xml – nejde o dokument Word.');
    return zabalZip(ven);
  }

  G.Sablona = { parseMd, inline, dokument, htmlBloky, htmlInline, nahledHtml, docxVestaveny, docxDoSablony, rozbalZip, zabalZip, mesicRok, datumCz, esc, prostyText };
})(typeof window !== 'undefined' ? window : globalThis);
