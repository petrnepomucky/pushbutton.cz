// PushButtON — převod odpovědi z Markdownu do HTML a čtení příloh Word (.docx).
// Bez externích knihoven.
(function (G) {
  'use strict';

  const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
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


  // ───────────── čtení ZIP (přílohy .docx) ─────────────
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

  G.Sablona = { parseMd, inline, htmlBloky, htmlInline, rozbalZip, datumCz, esc, prostyText };
})(window);
