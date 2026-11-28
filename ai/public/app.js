// AI pracoviště — logika stránky
(function () {
  'use strict';
  const S = window.Sablona;
  const $ = (s) => document.querySelector(s);
  const esc = S.esc;

  // ───── úložiště (může selhat – soukromý režim apod.) ─────
  const uloz = (st) => ({
    get(k, d) { try { const v = st().getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { st().setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
    del(k) { try { st().removeItem(k); } catch {} },
  });
  const LS = uloz(() => localStorage), SS = uloz(() => sessionStorage);

  const VYCHOZI = { jmeno: 'Petr Nepomucký', funkce: 'Technik správy nemovitostí', firma: 'Pražské služby a.s.', lokalita: '', sablona: 'ps', podpis: true, model: 'claude-sonnet-5-5', typ: 'volna' };
  const nast = Object.assign({}, VYCHOZI, LS.get('pb_ai_nastaveni', {}));
  const ulozNastaveni = () => LS.set('pb_ai_nastaveni', nast);

  const PRESETY = {
    volna: { nazev: 'Volný dotaz', druh: 'Dokument', pokyn: 'Odpověz na zadání. Pokud je výstupem dokument, začni nadpisem první úrovně (# Název) a člen ho do sekcí ##.' },
    tz: { nazev: 'Technická zpráva', druh: 'Technická zpráva', pokyn: 'Vypracuj technickou zprávu. Struktura: # Název akce, pak číslované sekce ## 1. Identifikační údaje (tabulka: Objekt, Adresa, Investor, Zpracoval, Datum), ## 2. Předmět zprávy, ## 3. Popis stávajícího stavu, ## 4. Navržené řešení, ## 5. Rozsah prací (podsekce ### 5.1 …), ## 6. Technické požadavky a normy (ČSN), ## 7. BOZP, ## 8. Závěr. Údaje, které z podkladů nevyplývají, označ [doplnit] – nevymýšlej rozměry, množství ani adresy.' },
    rozpocet: { nazev: 'Rozpočet / výkaz', druh: 'Rozpočet', pokyn: 'Sestav položkový rozpočet nebo výkaz výměr: # Název akce, pak tabulka se sloupci Poř. | Popis položky | MJ | Množství | Jedn. cena bez DPH (Kč) | Celkem bez DPH (Kč), členěná do oddílů (A., B., C. … jako tučné řádky). Pod ní rekapitulace: Celkem bez DPH, DPH 21 %, Celkem s DPH. Výpočty dvakrát zkontroluj. Ceny jsou orientační – uveď to v závěru.' },
    shrnuti: { nazev: 'Shrnutí podkladů', druh: 'Shrnutí', pokyn: 'Shrň přiložené podklady: # Shrnutí – název podkladu, ## 1. Hlavní body, ## 2. Termíny, částky a smluvní strany (tabulka, pokud jsou), ## 3. Povinnosti a rizika, ## 4. Doporučené další kroky.' },
    posudek: { nazev: 'Kontrola smlouvy / nabídky', druh: 'Posouzení', pokyn: 'Posuď přiložený dokument (smlouvu, nabídku, podmínky): # Posouzení – název dokumentu, ## 1. Předmět a strany, ## 2. Zjištění (tabulka: Článek | Zjištění | Závažnost | Návrh úpravy), ## 3. Doporučení. Nejsi advokát – u právně sporných bodů doporuč ověření právníkem.' },
    dopis: { nazev: 'Dopis / e-mail', druh: 'Dopis', pokyn: 'Napiš dopis nebo e-mail: # Předmět sdělení, pak oslovení, věcný text v odstavcích a zdvořilé zakončení s podpisem (jméno, funkce, firma). Bez tabulek, pokud nejsou nutné.' },
    poptavka: { nazev: 'Poptávka / zadání', druh: 'Poptávka', pokyn: 'Připrav poptávku nebo zadání pro dodavatele: # Poptávka – předmět, ## 1. Předmět plnění, ## 2. Technická specifikace (tabulka položek s MJ a množstvím), ## 3. Termín a místo plnění, ## 4. Požadavky na nabídku, ## 5. Kontakt.' },
  };

  const MAX_TOKENU = 16000;
  const MAX_PRILOHY = 28 * 1024 * 1024;

  // ───── stav ─────
  let heslo = SS.get('pb_ai_heslo', null) || LS.get('pb_ai_heslo', null);
  let prilohy = [];      // čekající: { id, nazev, velikost, druh, blok, nahled, prace }
  let historie = [];     // zprávy pro API
  let zaznamy = [];      // zobrazení: { role, text, upraveny, prilohy, model, typ, usage, chyba, bezi }
  let vybrana = -1;
  let rizeni = null;     // AbortController
  let celkemTokenu = 0;

  // ───── grafika hlavičky ─────
  (function paprsky() {
    const g = $('#paprsky'); let h = '';
    for (let i = 0; i <= 36; i++) {
      const a = Math.PI * (i / 36), x = 600 - Math.cos(a) * 900, y = 120 - Math.sin(a) * 900;
      if (i % 2 === 0) {
        const a2 = Math.PI * ((i + 1) / 36), x2 = 600 - Math.cos(a2) * 900, y2 = 120 - Math.sin(a2) * 900;
        h += `<polygon points="600,120 ${x.toFixed(1)},${y.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)}"/>`;
      }
    }
    g.innerHTML = h;
    const r = $('#rysky'); let t = '';
    for (let i = 0; i <= 16; i++) {
      const a = Math.PI * (1 - i / 16), dl = i % 4 === 0 ? 10 : 5;
      const x1 = 75 + Math.cos(a) * 64, y1 = 86 - Math.sin(a) * 64, x2 = 75 + Math.cos(a) * (64 - dl), y2 = 86 - Math.sin(a) * (64 - dl);
      t += `<line x1="${x1.toFixed(1)}" y1="${y1.toFixed(1)}" x2="${x2.toFixed(1)}" y2="${y2.toFixed(1)}" stroke-width="${i % 4 === 0 ? 2.5 : 1.2}"/>`;
      if (i % 4 === 0) { const xt = 75 + Math.cos(a) * 46, yt = 86 - Math.sin(a) * 46 + 3.5; t += `<text x="${xt.toFixed(1)}" y="${yt.toFixed(1)}" text-anchor="middle" font-size="10" fill="#141414" stroke="none">${i}</text>`; }
    }
    r.innerHTML = t;
  })();

  function budik(vystup) {
    const pomer = Math.max(0, Math.min(1, (vystup || 0) / MAX_TOKENU));
    $('#rucicka').style.transform = `rotate(${(-90 + 180 * pomer).toFixed(1)}deg)`;
    $('#budikTitul').textContent = `Poslední odpověď: ${vystup || 0} tokenů · celkem v této práci: ${celkemTokenu}`;
  }
  (function () { const r = $('#rucicka'); r.removeAttribute('transform'); Object.assign(r.style, { transformBox: 'view-box', transformOrigin: '75px 86px', transition: 'transform .7s cubic-bezier(.3,1.5,.5,1)' }); })();

  let toastCas;
  function toast(t) {
    let el = $('.toast');
    if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = t; el.classList.remove('skryt');
    clearTimeout(toastCas); toastCas = setTimeout(() => el.classList.add('skryt'), 2600);
  }

  // ───── vstup ─────
  async function overHeslo(h) {
    const r = await fetch('/api/prihlaseni', { method: 'POST', headers: { 'x-heslo': h } });
    if (r.ok) return true;
    let m = `Přihlášení selhalo (${r.status}).`;
    try { m = (await r.json()).chyba || m; } catch {}
    throw new Error(m);
  }
  function zobrazVstup(hlaseni = '') {
    $('#clonaVstup').classList.remove('skryt');
    $('#hlaseniVstup').textContent = hlaseni;
    setTimeout(() => $('#heslo').focus(), 50);
  }
  $('#formVstup').addEventListener('submit', async (e) => {
    e.preventDefault();
    const h = $('#heslo').value;
    if (!h) return;
    $('#hlaseniVstup').textContent = 'Ověřuji…';
    try {
      await overHeslo(h);
      heslo = h;
      SS.set('pb_ai_heslo', h);
      if ($('#pamatovat').checked) LS.set('pb_ai_heslo', h); else LS.del('pb_ai_heslo');
      $('#clonaVstup').classList.add('skryt');
      $('#heslo').value = '';
      $('#vstup').focus();
    } catch (err) { $('#hlaseniVstup').textContent = err.message; }
  });
  function odhlasit(hlaseni) { heslo = null; SS.del('pb_ai_heslo'); LS.del('pb_ai_heslo'); zobrazVstup(hlaseni); }
  (async () => {
    if (!heslo) return zobrazVstup();
    try { await overHeslo(heslo); $('#clonaVstup').classList.add('skryt'); }
    catch (e) { odhlasit(e.message); }
  })();

  // ───── ovládací prvky pultu ─────
  const selTyp = $('#typ');
  selTyp.innerHTML = Object.entries(PRESETY).map(([k, p]) => `<option value="${k}">${esc(p.nazev)}</option>`).join('');
  selTyp.value = PRESETY[nast.typ] ? nast.typ : 'volna';
  selTyp.addEventListener('change', () => { nast.typ = selTyp.value; ulozNastaveni(); });

  function nastavModel(m) {
    nast.model = m; ulozNastaveni();
    document.querySelectorAll('#prepinacModel button').forEach((b) => b.classList.toggle('zap', b.dataset.model === m));
  }
  document.querySelectorAll('#prepinacModel button').forEach((b) => b.addEventListener('click', () => nastavModel(b.dataset.model)));
  nastavModel(nast.model);

  // ───── přílohy ─────
  const velikostTxt = (b) => b > 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' kB';
  const pripona = (n) => (n.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
  const TEXTOVE = ['txt', 'csv', 'md', 'json', 'xml', 'html', 'htm', 'eml', 'log', 'tsv'];
  const OBRAZKY = ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif', 'bmp'];

  const cistDataUrl = (f) => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(new Error('Soubor nelze přečíst.')); r.readAsDataURL(f); });

  async function obrazekNaJpeg(f) {
    const url = URL.createObjectURL(f);
    try {
      const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Tento obrázek prohlížeč neumí otevřít (u HEIC zkuste Safari nebo uložit jako JPG).')); i.src = url; });
      const max = 2000;
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL('image/jpeg', 0.85);
      return { data: data.split(',')[1], nahled: data };
    } finally { URL.revokeObjectURL(url); }
  }

  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  function textOdstavce(p) {
    let s = '';
    for (const el of p.getElementsByTagNameNS(W, '*')) {
      if (el.localName === 't') s += el.textContent;
      else if (el.localName === 'tab') s += '\t';
      else if (el.localName === 'br' || el.localName === 'cr') s += '\n';
    }
    return s;
  }
  async function docxNaText(buf) {
    const zip = await S.rozbalZip(buf);
    const xml = await zip.text('word/document.xml');
    if (!xml) throw new Error('V souboru chybí text dokumentu.');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const out = [];
    const projdi = (el) => {
      for (const c of el.children) {
        if (c.localName === 'p') out.push(textOdstavce(c));
        else if (c.localName === 'tbl') {
          for (const tr of c.children) if (tr.localName === 'tr') {
            const bunky = [...tr.children].filter((x) => x.localName === 'tc').map((tc) => [...tc.getElementsByTagNameNS(W, 'p')].map(textOdstavce).join(' ').trim());
            out.push('| ' + bunky.join(' | ') + ' |');
          }
          out.push('');
        } else projdi(c);
      }
    };
    projdi(doc.getElementsByTagNameNS(W, 'body')[0] || doc.documentElement);
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  async function xlsxNaText(buf) {
    const zip = await S.rozbalZip(buf);
    const P = new DOMParser();
    const sdilene = [];
    const ss = await zip.text('xl/sharedStrings.xml');
    if (ss) for (const si of P.parseFromString(ss, 'application/xml').getElementsByTagName('si')) sdilene.push([...si.getElementsByTagName('t')].map((t) => t.textContent).join(''));
    const wb = await zip.text('xl/workbook.xml');
    const jmena = wb ? [...P.parseFromString(wb, 'application/xml').getElementsByTagName('sheet')].map((s) => s.getAttribute('name')) : [];
    const listy = zip.poradi.filter((n) => /^xl\/worksheets\/sheet\d+\.xml$/.test(n)).sort((a, b) => parseInt(a.match(/\d+/)) - parseInt(b.match(/\d+/)));
    const out = [];
    const sloupec = (r) => { const m = (r || '').match(/^[A-Z]+/); let n = 0; if (m) for (const ch of m[0]) n = n * 26 + ch.charCodeAt(0) - 64; return n - 1; };
    for (let i = 0; i < listy.length; i++) {
      const doc = P.parseFromString(await zip.text(listy[i]), 'application/xml');
      out.push(`### List: ${jmena[i] || 'List ' + (i + 1)}`);
      let pocet = 0;
      for (const row of doc.getElementsByTagName('row')) {
        if (++pocet > 3000) { out.push('… (dalších řádků vynecháno)'); break; }
        const hod = [];
        for (const c of row.getElementsByTagName('c')) {
          const typ = c.getAttribute('t'); const v = c.getElementsByTagName('v')[0]?.textContent ?? '';
          let t = v;
          if (typ === 's') t = sdilene[+v] ?? '';
          else if (typ === 'inlineStr') t = [...c.getElementsByTagName('t')].map((x) => x.textContent).join('');
          const idx = sloupec(c.getAttribute('r'));
          hod[idx >= 0 ? idx : hod.length] = String(t).replace(/[\r\n;]+/g, ' ');
        }
        if (hod.some((x) => x)) out.push(Array.from(hod, (x) => x ?? '').join(';'));
      }
      out.push('');
    }
    return out.join('\n');
  }

  async function zpracujSoubor(f) {
    const p = pripona(f.name);
    const typ = f.type || '';
    if (p === 'pdf' || typ === 'application/pdf') {
      const d = await cistDataUrl(f);
      return { druh: 'PDF', blok: { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: d.split(',')[1] }, title: f.name } };
    }
    if (typ.startsWith('image/') || OBRAZKY.includes(p)) {
      const o = await obrazekNaJpeg(f);
      return { druh: 'FOTO', nahled: o.nahled, blok: { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: o.data } }, popis: f.name };
    }
    let text;
    if (p === 'docx') text = await docxNaText(await f.arrayBuffer());
    else if (p === 'xlsx') text = await xlsxNaText(await f.arrayBuffer());
    else if (TEXTOVE.includes(p) || typ.startsWith('text/')) text = await f.text();
    else if (p === 'doc' || p === 'xls') throw new Error('Starý formát .' + p + ' – uložte ho prosím jako .' + p + 'x.');
    else throw new Error('Tento typ souboru zatím neumím (' + (p || typ || 'neznámý') + ').');
    if (!text.trim()) throw new Error('Soubor neobsahuje žádný text.');
    if (text.length > 600000) text = text.slice(0, 600000) + '\n… (text zkrácen)';
    return { druh: p.toUpperCase().slice(0, 4), blok: { type: 'document', source: { type: 'text', media_type: 'text/plain', data: text }, title: f.name } };
  }

  async function pridejSoubory(seznam) {
    for (const f of seznam) {
      const pol = { id: Math.random().toString(36).slice(2), nazev: f.name || 'vložený obrázek.png', velikost: f.size, druh: pripona(f.name).toUpperCase() || '…', prace: true };
      prilohy.push(pol); vykresliPrilohy();
      try {
        Object.assign(pol, await zpracujSoubor(f));
        if (pol.blok.type === 'image') pol.velikost = Math.round(pol.blok.source.data.length * 0.75);
      } catch (e) {
        prilohy = prilohy.filter((x) => x !== pol);
        toast(e.message.length > 70 ? 'Soubor nelze přidat' : e.message);
        $('#stavPrace').textContent = `${pol.nazev}: ${e.message}`;
      }
      pol.prace = false; vykresliPrilohy();
    }
  }

  function vykresliPrilohy() {
    const z = $('#zasobnik');
    z.querySelectorAll('.karta').forEach((k) => k.remove());
    $('#napovedaZasobnik').classList.toggle('skryt', prilohy.length > 0);
    for (const p of prilohy) {
      const k = document.createElement('div');
      k.className = 'karta' + (p.prace ? ' prace' : '');
      k.innerHTML = `<div class="ik">${p.nahled ? `<img src="${p.nahled}" alt="">` : esc(p.druh)}</div><div class="jm"><b title="${esc(p.nazev)}">${esc(p.nazev)}</b><small>${p.prace ? 'zpracovávám…' : velikostTxt(p.velikost)}</small></div><button class="x" title="Odebrat" aria-label="Odebrat">×</button>`;
      k.addEventListener('click', (e) => e.stopPropagation());
      k.querySelector('.x').addEventListener('click', () => { prilohy = prilohy.filter((x) => x !== p); vykresliPrilohy(); });
      z.appendChild(k);
    }
    if (prilohy.length) {
      const sum = prilohy.reduce((a, p) => a + (p.velikost || 0), 0);
      $('#stavPrace').textContent = `V zásobníku: ${prilohy.length} ${prilohy.length === 1 ? 'soubor' : prilohy.length < 5 ? 'soubory' : 'souborů'} (${velikostTxt(sum)}).`;
    }
  }

  const zasobnik = $('#zasobnik');
  zasobnik.addEventListener('click', () => $('#soubor').click());
  zasobnik.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); $('#soubor').click(); } });
  $('#soubor').addEventListener('change', (e) => { pridejSoubory([...e.target.files]); e.target.value = ''; });
  ['dragenter', 'dragover'].forEach((t) => document.addEventListener(t, (e) => { if (e.dataTransfer?.types?.includes('Files')) { e.preventDefault(); zasobnik.classList.add('nad'); } }));
  ['dragleave', 'drop'].forEach((t) => document.addEventListener(t, (e) => { if (t === 'dragleave' && e.relatedTarget) return; zasobnik.classList.remove('nad'); }));
  document.addEventListener('drop', (e) => { if (e.dataTransfer?.files?.length) { e.preventDefault(); pridejSoubory([...e.dataTransfer.files]); } });
  document.addEventListener('paste', (e) => {
    const soubory = [...(e.clipboardData?.files || [])];
    if (soubory.length) { e.preventDefault(); pridejSoubory(soubory); }
  });

  // ───── konverzace ─────
  function systemovyPokyn(typ) {
    const p = PRESETY[typ] || PRESETY.volna;
    return [
      `Jsi odborný asistent na AI pracovišti pushbutton. Pracuješ pro: ${nast.jmeno}${nast.funkce ? ', ' + nast.funkce : ''}${nast.firma ? ', ' + nast.firma : ''}. Dnes je ${S.datumCz()}.`,
      'Odpovídej česky, věcně a přesně, bez úvodních frází („Jistě“, „Rád pomohu“) a bez emoji.',
      'Piš v Markdownu: nadpisy (#, ##, ###), odrážky, číslované seznamy, tabulky v Markdownu, tučné zvýraznění. Nepoužívej HTML.',
      'Výstup se vkládá přímo do firemní šablony dokumentu (záhlaví, zápatí a podpis doplní šablona sama), proto do textu nepiš komentáře o formátování. Dotazy, upozornění a chybějící údaje pro zpracovatele dej úplně na konec pod nadpis „## Poznámky pro zpracovatele“ – tato část se do dokumentu nevkládá.',
      'Vycházej z přiložených podkladů; co z nich nevyplývá, označ [doplnit] a nevymýšlej to.',
      'Druh výstupu: ' + p.nazev + '. ' + p.pokyn,
    ].join('\n');
  }

  function vykresliLog() {
    const pa = $('#paska');
    if (!zaznamy.length) {
      pa.innerHTML = `<div class="prazdno"><div class="ram"><b>Připraveno k provozu</b>
        <ol><li>Vložte podklady do zásobníku – PDF, Word, Excel, fotky.</li><li>Napište zadání, zvolte přesnost a druh výstupu.</li><li>Stiskněte žluté tlačítko. Odpověď vyjede vpravo ve firemní šabloně, připravená ke stažení do Wordu.</li></ol></div></div>`;
      return;
    }
    pa.innerHTML = zaznamy.map((z, i) => zaznamHtml(z, i)).join('');
    pa.querySelectorAll('[data-vybrat]').forEach((b) => b.addEventListener('click', () => vybrat(+b.dataset.vybrat)));
    pa.querySelectorAll('[data-kopie]').forEach((b) => b.addEventListener('click', () => kopirovat(zaznamy[+b.dataset.kopie].upraveny ?? zaznamy[+b.dataset.kopie].text)));
    pa.scrollTop = pa.scrollHeight;
  }
  function zaznamHtml(z, i) {
    if (z.role === 'user') {
      return `<div class="zaz ja"><div class="hlav">▶ Zadání</div>${z.prilohy?.length ? `<div class="prilohy-mini">${z.prilohy.map((n) => `<span>📎 ${esc(n)}</span>`).join('')}</div>` : ''}<div class="obsah">${esc(z.text || '(bez textu – jen podklady)')}</div></div>`;
    }
    const model = (z.model || '').replace('claude-', '').replace(/-5-5$/, '');
    const meta = [model, z.usage?.vystup ? `${z.usage.vstup ?? '?'} → ${z.usage.vystup} tok.` : '', z.stop === 'max_tokens' ? 'useknuto (limit délky)' : ''].filter(Boolean).join(' · ');
    const obsah = z.chyba && !z.text ? `<div class="chyba">✕ ${esc(z.chyba)}</div>` : `<div class="obsah${z.bezi ? ' kurzor' : ''}">${S.htmlBloky(S.parseMd(z.text))}</div>${z.chyba ? `<div class="chyba">✕ ${esc(z.chyba)}</div>` : ''}`;
    const akce = !z.bezi && z.text ? `<div class="akce"><button class="tl male zl" data-vybrat="${i}">▶ Do šablony</button><button class="tl male" data-kopie="${i}">⧉ Kopírovat</button></div>` : '';
    return `<div class="zaz ai${i === vybrana ? ' vybrana' : ''}" id="zaz${i}"><div class="hlav">◀ Odpověď <span class="meta">${esc(meta)}</span></div>${obsah}${akce}</div>`;
  }

  let ramec = 0;
  function obnovZaznam(i) {
    if (ramec) return;
    ramec = requestAnimationFrame(() => {
      ramec = 0;
      const el = document.getElementById('zaz' + i);
      const pa = $('#paska');
      const dole = pa.scrollHeight - pa.scrollTop - pa.clientHeight < 80;
      if (el) el.outerHTML = zaznamHtml(zaznamy[i], i); else vykresliLog();
      if (dole) pa.scrollTop = pa.scrollHeight;
      if (i === vybrana) vykresliNahled();
    });
  }

  async function cistStream(r, i) {
    const z = zaznamy[i];
    const ctec = r.body.getReader(), dec = new TextDecoder();
    let buf = '';
    for (;;) {
      const { done, value } = await ctec.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let k;
      while ((k = buf.indexOf('\n\n')) >= 0) {
        const udalost = buf.slice(0, k); buf = buf.slice(k + 2);
        for (const radek of udalost.split('\n')) {
          if (!radek.startsWith('data:')) continue;
          let d; try { d = JSON.parse(radek.slice(5)); } catch { continue; }
          if (d.type === 'content_block_delta' && d.delta?.type === 'text_delta') { z.text += d.delta.text; obnovZaznam(i); }
          else if (d.type === 'message_start') z.usage.vstup = d.message?.usage?.input_tokens;
          else if (d.type === 'message_delta') { z.usage.vystup = d.usage?.output_tokens; z.stop = d.delta?.stop_reason; }
          else if (d.type === 'error') throw new Error(d.error?.message || 'Chyba při generování odpovědi.');
        }
      }
    }
  }

  function nastavPraci(bezi) {
    const b = $('#btnOdeslat');
    b.classList.toggle('stop', bezi);
    b.innerHTML = bezi ? 'STOP<small>přerušit</small>' : 'ODESLAT';
    $('#stavPrace').textContent = bezi ? 'Pracuji… (odpověď se vypisuje průběžně)' : 'Připraveno.';
  }

  async function odeslat() {
    if (rizeni) { rizeni.abort(); return; }
    if (!heslo) return zobrazVstup();
    if (prilohy.some((p) => p.prace)) return toast('Počkejte, soubory se ještě zpracovávají');
    const text = $('#vstup').value.trim();
    if (!text && !prilohy.length) { $('#vstup').focus(); return toast('Napište zadání nebo vložte soubor'); }
    const velikost = JSON.stringify(historie).length + prilohy.reduce((a, p) => a + JSON.stringify(p.blok).length, 0);
    if (velikost > MAX_PRILOHY) return toast('Podklady jsou příliš velké (max. cca 28 MB) – začněte novou práci nebo ubírejte');

    const typ = selTyp.value;
    const odeslanePrilohy = prilohy;
    const obsah = odeslanePrilohy.map((p) => p.blok);
    obsah.push({ type: 'text', text: text || 'Zpracuj přiložené podklady podle zvoleného druhu výstupu.' });
    historie.push({ role: 'user', content: obsah });
    zaznamy.push({ role: 'user', text, prilohy: odeslanePrilohy.map((p) => p.nazev) });
    const i = zaznamy.push({ role: 'assistant', text: '', model: nast.model, typ, usage: {}, bezi: true }) - 1;
    prilohy = []; vykresliPrilohy(); $('#vstup').value = '';
    vykresliLog(); nastavPraci(true);
    $('#btnOdeslat').classList.add('stisk'); setTimeout(() => $('#btnOdeslat').classList.remove('stisk'), 140);

    rizeni = new AbortController();
    const z = zaznamy[i];
    try {
      const r = await fetch('/api/zprava', {
        method: 'POST', signal: rizeni.signal,
        headers: { 'content-type': 'application/json', 'x-heslo': heslo },
        body: JSON.stringify({ model: nast.model, system: systemovyPokyn(typ), messages: historie, max_tokens: MAX_TOKENU }),
      });
      if (!r.ok) {
        let m = `Chyba serveru (${r.status}).`;
        try { m = (await r.json()).chyba || m; } catch {}
        if (r.status === 401) odhlasit(m);
        throw new Error(m);
      }
      await cistStream(r, i);
    } catch (e) {
      z.chyba = e.name === 'AbortError' ? 'Přerušeno.' : (e.message || 'Spojení selhalo.');
    }
    z.bezi = false; rizeni = null; nastavPraci(false);
    if (z.text.trim()) {
      historie.push({ role: 'assistant', content: z.text });
      celkemTokenu += (z.usage.vstup || 0) + (z.usage.vystup || 0);
      budik(z.usage.vystup);
      vybrat(i, true);
    } else {
      // odpověď nepřišla – vrátíme zadání i přílohy zpět na pult
      historie.pop();
      zaznamy.splice(i - 1, 2);
      $('#vstup').value = text;
      prilohy = odeslanePrilohy.concat(prilohy); vykresliPrilohy();
      if (z.chyba) $('#stavPrace').textContent = z.chyba;
    }
    vykresliLog();
  }
  $('#btnOdeslat').addEventListener('click', odeslat);
  $('#vstup').addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); odeslat(); } });

  $('#btnNova').addEventListener('click', () => {
    if (rizeni) return toast('Nejdřív zastavte běžící odpověď');
    if (zaznamy.length && !confirm('Začít novou práci? Současná konverzace se smaže (stažené dokumenty zůstanou).')) return;
    historie = []; zaznamy = []; vybrana = -1; prilohy = []; vykresliPrilohy(); vykresliLog(); vykresliNahled();
    $('#stavPrace').textContent = 'Připraveno.';
  });

  // ───── výstup do šablony ─────
  const vSablona = $('#vSablona'), vDruh = $('#vDruh'), vNazev = $('#vNazev'), vLokalita = $('#vLokalita'), vPodpis = $('#vPodpis');
  vSablona.value = nast.sablona; vPodpis.checked = !!nast.podpis; vLokalita.value = nast.lokalita || '';
  let vlastniSablona = null; // { nazev, data: base64 }
  try { vlastniSablona = JSON.parse(localStorage.getItem('pb_ai_sablona') || 'null'); } catch {}

  function vybrat(i, auto) {
    const z = zaznamy[i];
    if (!z || z.role !== 'assistant' || !z.text) return;
    vybrana = i;
    const d = S.dokument(z.upraveny ?? z.text);
    vNazev.value = d.nazev || '';
    vDruh.value = (PRESETY[z.typ] || PRESETY.volna).druh;
    $('#editor').value = z.upraveny ?? z.text;
    ['#btnWord', '#btnTisk', '#btnUpravit', '#btnKopirovat'].forEach((s) => { $(s).disabled = false; });
    vykresliNahled();
    document.querySelectorAll('.zaz.ai').forEach((el) => el.classList.toggle('vybrana', el.id === 'zaz' + i));
    if (!auto && window.matchMedia('(max-width:1100px)').matches) $('#stul').scrollIntoView({ behavior: 'smooth' });
  }

  function dataDokumentu() {
    const z = zaznamy[vybrana];
    const d = S.dokument(z.upraveny ?? z.text);
    return {
      sablona: vSablona.value, druh: vDruh.value.trim() || 'Dokument', nazev: vNazev.value.trim(), lokalita: vLokalita.value.trim(),
      jmeno: nast.jmeno, funkce: nast.funkce, firma: nast.firma, podpis: vPodpis.checked, bloky: d.bloky, poznamky: d.poznamky,
    };
  }

  function vykresliNahled() {
    const stul = $('#stul');
    if (vybrana < 0 || !zaznamy[vybrana]) {
      stul.innerHTML = '<div class="nic">Zde vyjede hotový dokument<small>Odpověď se automaticky vloží do zvolené firemní šablony.</small></div>';
      ['#btnWord', '#btnTisk', '#btnUpravit', '#btnKopirovat'].forEach((s) => { $(s).disabled = true; });
      return;
    }
    const d = dataDokumentu();
    const pozn = d.poznamky.length ? `<div class="poznamky"><b>✎ Poznámky pro zpracovatele – do dokumentu se nevloží</b>${S.htmlBloky(d.poznamky)}</div>` : '';
    const vl = d.sablona === 'vlastni'
      ? `<div class="poznamky"><b>Vlastní šablona</b>${vlastniSablona ? `Text se vloží do šablony „${esc(vlastniSablona.nazev)}“. Náhled níže je bez její grafiky.` : 'Zatím není nahraná žádná šablona – nahrajte ji v Nastavení (⚙).'}</div>`
      : '';
    stul.innerHTML = vl + pozn + S.nahledHtml(d.sablona === 'vlastni' ? { ...d, sablona: 'neutral' } : d);
  }
  [vDruh, vNazev, vLokalita].forEach((el) => el.addEventListener('input', vykresliNahled));
  vSablona.addEventListener('change', () => { nast.sablona = vSablona.value; ulozNastaveni(); vykresliNahled(); });
  vPodpis.addEventListener('change', () => { nast.podpis = vPodpis.checked; ulozNastaveni(); vykresliNahled(); });
  vLokalita.addEventListener('change', () => { nast.lokalita = vLokalita.value.trim(); ulozNastaveni(); });

  $('#btnUpravit').addEventListener('click', () => {
    const ed = $('#editor');
    ed.classList.toggle('skryt');
    $('#btnUpravit').textContent = ed.classList.contains('skryt') ? '✎ Upravit text' : '✓ Hotovo';
    if (!ed.classList.contains('skryt')) ed.focus();
  });
  $('#editor').addEventListener('input', () => {
    if (vybrana < 0) return;
    zaznamy[vybrana].upraveny = $('#editor').value;
    const nazev = S.dokument($('#editor').value).nazev;
    if (nazev) vNazev.value = nazev;
    vykresliNahled();
  });

  async function kopirovat(t) {
    try { await navigator.clipboard.writeText(t); toast('Zkopírováno'); }
    catch { toast('Kopírování se nepodařilo'); }
  }
  $('#btnKopirovat').addEventListener('click', () => { const z = zaznamy[vybrana]; if (z) kopirovat(z.upraveny ?? z.text); });
  $('#btnTisk').addEventListener('click', () => window.print());

  const nazevSouboru = (d) => ((d.druh + (d.nazev ? '_' + d.nazev : '')).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 90) || 'dokument') + '.docx';
  const b64NaBuf = (b) => { const s = atob(b); const u = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i); return u.buffer; };

  $('#btnWord').addEventListener('click', async () => {
    if (vybrana < 0) return;
    const d = dataDokumentu();
    try {
      let blob;
      if (d.sablona === 'vlastni') {
        if (!vlastniSablona) { otevriNastaveni(); return toast('Nejdřív nahrajte vlastní šablonu'); }
        blob = await S.docxDoSablony(d, b64NaBuf(vlastniSablona.data));
      } else blob = S.docxVestaveny(d);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob); a.download = nazevSouboru(d);
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 4000);
      toast('Dokument Word stažen');
    } catch (e) { toast('Export selhal'); $('#stavPrace').textContent = 'Export do Wordu: ' + e.message; }
  });

  // ───── nastavení ─────
  function infoSablona() { $('#infoSablona').textContent = vlastniSablona ? `nahráno: ${vlastniSablona.nazev}` : 'není nahraná'; }
  function otevriNastaveni() {
    $('#nJmeno').value = nast.jmeno; $('#nFunkce').value = nast.funkce; $('#nFirma').value = nast.firma; $('#nLokalita').value = nast.lokalita || '';
    infoSablona();
    $('#clonaNastaveni').classList.remove('skryt');
  }
  $('#btnNastaveni').addEventListener('click', otevriNastaveni);
  $('#clonaNastaveni').addEventListener('click', (e) => { if (e.target.id === 'clonaNastaveni') $('#clonaNastaveni').classList.add('skryt'); });
  $('#btnUlozitNastaveni').addEventListener('click', () => {
    nast.jmeno = $('#nJmeno').value.trim(); nast.funkce = $('#nFunkce').value.trim(); nast.firma = $('#nFirma').value.trim(); nast.lokalita = $('#nLokalita').value.trim();
    if (!vLokalita.value) vLokalita.value = nast.lokalita;
    ulozNastaveni(); $('#clonaNastaveni').classList.add('skryt'); vykresliNahled(); toast('Nastavení uloženo');
  });
  $('#btnOdhlasit').addEventListener('click', () => { $('#clonaNastaveni').classList.add('skryt'); odhlasit(''); });
  $('#btnNahrajSablonu').addEventListener('click', () => $('#souborSablona').click());
  $('#souborSablona').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = '';
    if (!f) return;
    try {
      const buf = await f.arrayBuffer();
      const zip = await S.rozbalZip(buf);
      const xml = await zip.text('word/document.xml');
      if (!xml) throw new Error('Soubor není dokument Word.');
      const d = await cistDataUrl(f);
      vlastniSablona = { nazev: f.name, data: d.split(',')[1] };
      try { localStorage.setItem('pb_ai_sablona', JSON.stringify(vlastniSablona)); }
      catch { toast('Šablona je velká – použije se jen do zavření stránky'); }
      vSablona.value = 'vlastni'; nast.sablona = 'vlastni'; ulozNastaveni();
      infoSablona(); vykresliNahled();
      if (!/\{\{\s*OBSAH\s*\}\}/i.test(xml.replace(/<[^>]+>/g, ''))) toast('Šablona nemá značku {{OBSAH}} – text se přidá na konec');
      else toast('Šablona nahrána');
    } catch (err) { toast(err.message); }
  });
  $('#btnSmazSablonu').addEventListener('click', () => {
    vlastniSablona = null; try { localStorage.removeItem('pb_ai_sablona'); } catch {}
    if (vSablona.value === 'vlastni') { vSablona.value = 'ps'; nast.sablona = 'ps'; ulozNastaveni(); }
    infoSablona(); vykresliNahled();
  });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') $('#clonaNastaveni').classList.add('skryt'); });

  vykresliLog();
  budik(0);
})();
