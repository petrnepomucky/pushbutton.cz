// pushbutton.cz — vyhledávání s vlastní AI (odpovědi podložené zdroji z webu)
(function () {
  'use strict';
  const S = window.Sablona;
  const $ = (s) => document.querySelector(s);
  const $$ = (s) => [...document.querySelectorAll(s)];
  const esc = S.esc;

  // ───────── úložiště ─────────
  const LS = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
    del(k) { try { localStorage.removeItem(k); } catch {} },
  };
  const SS = {
    get(k) { try { return sessionStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { sessionStorage.setItem(k, v); } catch {} },
    del(k) { try { sessionStorage.removeItem(k); } catch {} },
  };
  // IndexedDB pro větší soubory (logo, podklady k brandingu)
  const DB = (() => {
    let db;
    const otevri = () => db || (db = new Promise((ok, ko) => {
      const r = indexedDB.open('pushbutton', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('soubory', { keyPath: 'id' });
      r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
    }));
    const tx = async (rezim, fn) => { const d = await otevri(); return new Promise((ok, ko) => { const t = d.transaction('soubory', rezim); const v = fn(t.objectStore('soubory')); t.oncomplete = () => ok(v && v.result); t.onerror = () => ko(t.error); }); };
    return {
      vse: () => tx('readonly', (s) => s.getAll()).catch(() => []),
      uloz: (o) => tx('readwrite', (s) => s.put(o)),
      smaz: (id) => tx('readwrite', (s) => s.delete(id)),
      vymaz: () => tx('readwrite', (s) => s.clear()),
    };
  })();

  const AGENTI = {
    obecny: { nazev: 'Obecný asistent', jmeno: 'Pushbutton', ton: 'vecny', role: 'Jsi chytrý a přesný asistent vyhledávače. Odpovídáš srozumitelně, k věci a ověřuješ fakta ve zdrojích.' },
    technik: { nazev: 'Technik správy nemovitostí', jmeno: 'Pushbutton Technik', ton: 'technicky', role: 'Jsi zkušený technik správy nemovitostí v Česku. Rozumíš stavebním konstrukcím, TZB, elektroinstalacím, revizím, BOZP, ČSN normám, stavebnímu zákonu a zadávání veřejných zakázek (ZZVZ). Uváděj konkrétní normy, paragrafy a postupy. Upozorni na povinné revize a lhůty.' },
    reserse: { nazev: 'Rešeršér', jmeno: 'Pushbutton Rešerše', ton: 'formalni', role: 'Jsi pečlivý rešeršér. Porovnáváš více nezávislých zdrojů, upozorňuješ na rozpory mezi nimi a odlišuješ fakta od názorů. U čísel a dat vždy uveď zdroj a jeho datum.' },
    znacka: { nazev: 'Copywriter značky', jmeno: 'Pushbutton Copy', ton: 'pratelsky', role: 'Jsi copywriter, který píše texty přesně podle přiložených podkladů ke značce (tón, slovník, claim, barvy). Fakta o světě ověřuješ na webu, styl bereš z brandingu.' },
  };
  const TONY = { vecny: 'věcný a stručný', pratelsky: 'přátelský a srozumitelný', formalni: 'formální a profesionální', technicky: 'odborný, technický, s přesnou terminologií' };

  const VYCHOZI = {
    model: 'claude-sonnet-5-5', web: true, maxHledani: 5, cz: true, povolene: '', blokovane: '', delka: 'standard', jazyk: 'cs', tabulky: 'text',
    agent: { jmeno: AGENTI.obecny.jmeno, role: AGENTI.obecny.role, ton: 'vecny', oMne: '', zdroje: true },
    brand: { nazev: 'pushbutton', podtitul: 'Vyhledávání s vlastní AI · odpovědi podložené zdroji', barva: '#f2c12e', popis: '' },
    odkazy: [{ n: 'Vyhledávání', u: '/' }, { n: 'AI pracoviště', u: 'https://ai.pushbutton.cz' }],
    historie: [],
  };
  const nacti = () => { const n = LS.get('pb_web', {}); return { ...VYCHOZI, ...n, agent: { ...VYCHOZI.agent, ...(n.agent || {}) }, brand: { ...VYCHOZI.brand, ...(n.brand || {}) }, odkazy: n.odkazy || VYCHOZI.odkazy, historie: n.historie || [] }; };
  let N = nacti();
  const ulozN = () => LS.set('pb_web', N);
  let heslo = SS.get('pb_heslo') || LS.get('pb_heslo', null);
  let soubory = [];   // podklady k brandingu z IndexedDB
  let logo = null;    // data URL vlastního loga

  let toastCas;
  function toast(t) {
    let el = $('.toast'); if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = t; el.classList.remove('skryt'); clearTimeout(toastCas); toastCas = setTimeout(() => el.classList.add('skryt'), 3000);
  }

  // ───────── vzhled: logo, barva, lišta ─────────
  function ztmav(hex, k = 0.78) {
    const m = hex.replace('#', '').match(/.{2}/g); if (!m) return hex;
    return '#' + m.map((x) => Math.round(parseInt(x, 16) * k).toString(16).padStart(2, '0')).join('');
  }
  function slovniZnacka(nazev) {
    const t = nazev || 'pushbutton';
    const i = t.toLowerCase().lastIndexOf('o');
    if (i < 0) return `<span class="slovo">${esc(t)}</span>`;
    return `<span class="slovo">${esc(t.slice(0, i))}<span class="tlak"></span>${esc(t.slice(i + 1))}</span>`;
  }
  function vykresliZnacku() {
    const html = logo ? `<img src="${logo}" alt="${esc(N.brand.nazev)}">` : slovniZnacka(N.brand.nazev);
    ['#logoVelke', '#logoMale', '#logoHeslo'].forEach((s) => { $(s).innerHTML = html; });
    $('#podtitul').textContent = N.brand.podtitul || '';
    document.title = N.brand.nazev || 'pushbutton';
    document.documentElement.style.setProperty('--akcent', N.brand.barva);
    document.documentElement.style.setProperty('--akcent2', ztmav(N.brand.barva));
    $('#paticka2').textContent = `${N.brand.nazev} · AI odpovědi mohou obsahovat chyby, ověřte si je ve zdrojích`;
  }
  function vykresliListu() {
    const zde = location.origin + location.pathname;
    $('#odkazy').innerHTML = N.odkazy.filter((o) => o.n && o.u).map((o) => {
      let akt = false;
      try { const u = new URL(o.u, location.href); akt = u.origin + u.pathname === zde; } catch {}
      const ext = /^https?:/i.test(o.u) && !o.u.includes(location.host);
      return `<a href="${esc(o.u)}"${akt ? ' class="aktivni"' : ''}${ext ? ' target="_blank" rel="noopener"' : ''}>${esc(o.n)}</a>`;
    }).join('');
  }
  function vykresliUcet() {
    const b = $('#btnUcet');
    if (heslo) { b.className = 'avatar'; b.textContent = (N.brand.nazev || 'p')[0].toUpperCase(); b.title = 'Přihlášeno – nastavení účtu'; }
    else { b.className = 'avatar ne'; b.textContent = 'Přihlásit'; b.title = ''; }
  }
  function vykresliWebStitky() {
    $$('[data-web]').forEach((b) => { b.classList.toggle('zap', N.web); b.title = N.web ? 'Hledání na webu je zapnuté (odpovědi se zdroji)' : 'Hledání na webu je vypnuté'; });
    const model = { 'claude-haiku-5-5': 'Rychlý', 'claude-sonnet-5-5': 'Standard', 'claude-opus-5-5': 'Přesný' }[N.model];
    const poslat = soubory.filter((s) => s.poslat).length;
    $('#infoUvod').innerHTML = `Agent <b>${esc(N.agent.jmeno || 'AI')}</b> · model ${model} · ${N.web ? 'hledá na webu a uvádí zdroje' : 'bez hledání na webu'}${poslat ? ` · ${poslat} ${poslat === 1 ? 'podklad' : 'podklady'} ke značce` : ''} · <a href="#" id="odkazNastaveni">Nastavení</a>`;
    $('#odkazNastaveni').onclick = (e) => { e.preventDefault(); otevriNastaveni(); };
  }

  // ───────── přihlášení ─────────
  let poPrihlaseni = null;
  function chciHeslo(pak) {
    poPrihlaseni = pak || null;
    $('#clonaHeslo').classList.remove('skryt'); $('#hlaseniHeslo').textContent = '';
    setTimeout(() => $('#heslo').focus(), 30);
  }
  $('#formHeslo').addEventListener('submit', async (e) => {
    e.preventDefault();
    const h = $('#heslo').value; if (!h) return;
    $('#hlaseniHeslo').textContent = 'Ověřuji…';
    try {
      const r = await fetch('/api/prihlaseni', { method: 'POST', headers: { 'x-heslo': h } });
      if (!r.ok) { let m = 'Přihlášení selhalo.'; try { m = (await r.json()).chyba || m; } catch {} throw new Error(m); }
      heslo = h; SS.set('pb_heslo', h); if ($('#pamatovat').checked) LS.set('pb_heslo', h); else LS.del('pb_heslo');
      $('#heslo').value = ''; $('#clonaHeslo').classList.add('skryt'); vykresliUcet();
      const f = poPrihlaseni; poPrihlaseni = null; if (f) f();
    } catch (err) { $('#hlaseniHeslo').textContent = err.message; }
  });
  $('#btnZrusitHeslo').addEventListener('click', () => { $('#clonaHeslo').classList.add('skryt'); poPrihlaseni = null; });
  function odhlasit() { heslo = null; SS.del('pb_heslo'); LS.del('pb_heslo'); vykresliUcet(); }
  $('#btnUcet').addEventListener('click', () => { if (heslo) otevriNastaveni('ucet'); else chciHeslo(); });

  // ───────── vyhledávací pole ─────────
  function autoVyska(t) { t.style.height = '38px'; t.style.height = Math.min(t.scrollHeight, 180) + 'px'; }
  ['#dotazUvod', '#dotazVysl'].forEach((s) => {
    const t = $(s);
    t.addEventListener('input', () => { autoVyska(t); const x = t.parentElement.querySelector('[data-smaz]'); if (x && s === '#dotazUvod') x.classList.toggle('skryt', !t.value); });
    t.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); hledat(t.value, { web: N.web }); } });
  });
  $$('[data-smaz]').forEach((b) => b.addEventListener('click', () => { const t = $('#' + b.dataset.smaz); t.value = ''; autoVyska(t); t.focus(); if (b.dataset.smaz === 'dotazUvod') b.classList.add('skryt'); }));
  $$('[data-web]').forEach((b) => b.addEventListener('click', () => { N.web = !N.web; ulozN(); vykresliWebStitky(); toast(N.web ? 'Hledání na webu zapnuto – odpovědi budou mít zdroje' : 'Hledání na webu vypnuto – odpovědi bez zdrojů'); }));
  $('#formUvod').addEventListener('submit', (e) => { e.preventDefault(); hledat($('#dotazUvod').value, { web: N.web }); });
  $('#formVysl').addEventListener('submit', (e) => { e.preventDefault(); hledat($('#dotazVysl').value, { web: N.web }); });
  $('#btnHledat').addEventListener('click', () => hledat($('#dotazUvod').value, { web: N.web }));
  $('#btnRovnou').addEventListener('click', () => hledat($('#dotazUvod').value, { web: false, rovnou: true }));
  $('#logoMale').addEventListener('click', () => { if (rizeni) rizeni.abort(); history.pushState({}, '', location.pathname); ukazUvod(); });

  function ukazUvod() {
    $('#vysledky').classList.add('skryt'); $('#uvod').classList.remove('skryt'); $('#paticka').classList.remove('skryt');
    $('#prubeh').classList.add('skryt'); document.title = N.brand.nazev || 'pushbutton';
    setTimeout(() => $('#dotazUvod').focus(), 20);
  }
  window.addEventListener('popstate', () => { const q = new URLSearchParams(location.search).get('q'); if (q) hledat(q, { web: N.web, bezHistorie: true }); else ukazUvod(); });

  // ───────── dotaz na AI ─────────
  function systemovyPokyn(web) {
    const a = N.agent;
    const delka = { strucna: 'Odpověď drž krátkou: shrnutí a nejvýš 2 krátké sekce.', standard: 'Odpověď přiměřeně dlouhá: shrnutí a 2–5 sekcí.', podrobna: 'Odpověď podrobná a vyčerpávající: shrnutí a tolik sekcí, kolik téma potřebuje, s konkrétními detaily, čísly a postupy.' }[N.delka];
    const jazyk = { cs: 'Odpovídej česky.', en: 'Answer in English.', dotaz: 'Odpovídej ve stejném jazyce, v jakém je dotaz.' }[N.jazyk];
    const poslane = soubory.filter((s) => s.poslat);
    return [
      `Jsi ${a.jmeno || 'AI asistent'}, AI asistent vyhledávače ${N.brand.nazev || 'pushbutton'}. Dnes je ${S.datumCz()}.`,
      a.role || '',
      `Tón odpovědí: ${TONY[a.ton] || TONY.vecny}.`,
      a.oMne ? `Kontext o uživateli: ${a.oMne}` : '',
      N.brand.popis ? `Podklady ke značce (použij, když uživatel chce texty, grafiku nebo komunikaci za značku): ${N.brand.popis}` : '',
      poslane.length ? `K dotazu jsou přiložené soubory k brandingu (${poslane.map((s) => s.nazev).join(', ')}). Jsou to podklady ke značce, ne předmět dotazu – drž se jich, když jde o styl, tón, barvy nebo texty značky.` : '',
      jazyk,
      'Formát: piš v Markdownu. Začni shrnutím (2–4 věty) bez nadpisu, které rovnou odpoví na dotaz. Pak rozděl odpověď do sekcí s nadpisy „## Název sekce“ – každá sekce se zobrazí jako samostatný výsledek vyhledávání, proto ať má výstižný nadpis.',
      'Vracej VÝHRADNĚ text a tabulky: odstavce, odrážky, číslované seznamy, tučné zvýraznění a tabulky v Markdownu (| sloupec | sloupec |, s řádkem oddělovače). Nikdy nepiš programový kód, bloky kódu (```), HTML, vzorce LaTeX, obrázky, grafy, diagramy ani emoji. Data, která by šla do grafu nebo souboru, dej do tabulky. Buňky tabulek drž krátké, bez odrážek a zalomení řádků, čísla bez jednotek v buňce (jednotku dej do záhlaví sloupce).',
      delka,
      web
        ? `${N.cz ? 'Uživatel je z Česka: hledej primárně česky a upřednostni české zdroje, české předpisy (ČSN, zákony, vyhlášky) a české ceny; zahraniční zdroje použij, když české nestačí. ' : ''}Před odpovědí vyhledej informace na webu (hledej česky i anglicky, upřednostni oficiální, odborné a aktuální zdroje). Každé konkrétní tvrzení, číslo, datum a předpis podlož zdrojem z výsledků hledání. ${a.zdroje ? 'Citace drž u jednotlivých tvrzení, ne souhrnně na konci.' : ''} Když se zdroje rozcházejí, uveď to. Nevymýšlej odkazy.`
        : 'Hledání na webu je vypnuté. Odpovídej z vlastních znalostí; u údajů, které se mohly změnit (ceny, předpisy, osoby ve funkcích), upozorni, že je třeba je ověřit.',
      'Úplně na konec přidej samostatný řádek přesně v tomto tvaru: SOUVISEJICI: dotaz 1 | dotaz 2 | dotaz 3 | dotaz 4 – navazující dotazy, které by uživatele mohly zajímat.',
    ].filter(Boolean).join('\n');
  }

  let rizeni = null;
  let V = null; // aktuální výsledek

  async function hledat(dotaz, o = {}) {
    dotaz = String(dotaz || '').trim();
    if (!dotaz) { $('#dotazUvod').focus(); return; }
    if (!heslo) return chciHeslo(() => hledat(dotaz, o));
    if (rizeni) rizeni.abort();

    if (!o.bezHistorie) {
      const u = new URL(location.href); u.searchParams.set('q', dotaz);
      history.pushState({ q: dotaz }, '', u.pathname + u.search);
      N.historie = [dotaz, ...N.historie.filter((h) => h !== dotaz)].slice(0, 20); ulozN();
    }
    $('#uvod').classList.add('skryt'); $('#paticka').classList.add('skryt'); $('#vysledky').classList.remove('skryt');
    $('#dotazVysl').value = dotaz; autoVyska($('#dotazVysl')); $('#dotazUvod').value = '';
    document.title = `${dotaz} – ${N.brand.nazev || 'pushbutton'}`;
    window.scrollTo(0, 0);

    V = { dotaz, web: !!o.web, model: N.model, text: '', hledani: [], webVysledky: [], zdroje: new Map(), bloky: [], bezi: true, start: performance.now(), usage: { vstup: 0, vystup: 0 }, tab: 'vse', rozbaleno: false };
    $$('#zalozky button').forEach((b) => b.classList.toggle('zap', b.dataset.tab === 'vse'));
    $('#prubeh').classList.remove('skryt');
    vykresliVysledky();

    const poslane = soubory.filter((s) => s.poslat && s.blok);
    const obsah = [...poslane.map((s) => s.blok), { type: 'text', text: dotaz }];
    const zpravy = [{ role: 'user', content: obsah }];
    const maxTok = { strucna: 2000, standard: 5000, podrobna: 10000 }[N.delka] || 5000;
    rizeni = new AbortController();
    const muj = V;
    try {
      for (let kolo = 0; kolo < 4; kolo++) {
        const telo = { model: N.model, system: systemovyPokyn(muj.web), messages: zpravy, max_tokens: maxTok };
        if (muj.web) telo.web = { max_uses: N.maxHledani, cz: N.cz, allowed_domains: rozdel(N.povolene), blocked_domains: rozdel(N.blokovane) };
        const r = await fetch('/api/zprava', { method: 'POST', signal: rizeni.signal, headers: { 'content-type': 'application/json', 'x-heslo': heslo }, body: JSON.stringify(telo) });
        if (!r.ok) {
          let m = `Chyba serveru (${r.status}).`; try { m = (await r.json()).chyba || m; } catch {}
          if (r.status === 401) { odhlasit(); muj.bezi = false; vykresliVysledky(); return chciHeslo(() => hledat(dotaz, { ...o, bezHistorie: true })); }
          throw new Error(m);
        }
        const stop = await cistStream(r, muj);
        if (stop !== 'pause_turn') break;
        // dlouhé hledání: API kolo přerušilo – pokračujeme se vším, co už vzniklo
        zpravy.splice(1, 1, { role: 'assistant', content: muj.bloky.map(cistyBlok) });
      }
    } catch (e) {
      if (e.name !== 'AbortError') muj.chyba = e.message || 'Spojení selhalo.';
    }
    muj.bezi = false; muj.cas = (performance.now() - muj.start) / 1000;
    if (V === muj) { rizeni = null; $('#prubeh').classList.add('skryt'); vykresliVysledky(); }
  }
  const rozdel = (s) => String(s || '').split(/[,\s;]+/).map((x) => x.trim()).filter(Boolean);
  const cistyBlok = (b) => {
    if (b.type === 'text') return b.citations?.length ? { type: 'text', text: b.text, citations: b.citations } : { type: 'text', text: b.text };
    const { _json, ...zbytek } = b; return zbytek;
  };

  async function cistStream(r, v) {
    const ctec = r.body.getReader(), dec = new TextDecoder();
    let buf = '', stop = null;
    const zpracuj = (d) => {
      if (d.type === 'message_start') v.usage.vstup += d.message?.usage?.input_tokens || 0;
      else if (d.type === 'content_block_start') {
        const b = JSON.parse(JSON.stringify(d.content_block || {}));
        if (b.type === 'text') { b.text = b.text || ''; b.citations = []; b._od = v.text.length; }
        if (b.type === 'server_tool_use') b._json = '';
        v.bloky[d.index] = b;
        if (b.type === 'web_search_tool_result') {
          if (Array.isArray(b.content)) for (const w of b.content) if (w.url && !v.webVysledky.some((x) => x.url === w.url)) v.webVysledky.push({ url: w.url, title: w.title, page_age: w.page_age });
          else if (b.content?.error_code) v.hledaniChyba = b.content.error_code;
        }
      } else if (d.type === 'content_block_delta') {
        const b = v.bloky[d.index]; if (!b) return;
        if (d.delta.type === 'text_delta') { b.text += d.delta.text; v.text += d.delta.text; }
        else if (d.delta.type === 'citations_delta') b.citations.push(d.delta.citation);
        else if (d.delta.type === 'input_json_delta') b._json += d.delta.partial_json || '';
      } else if (d.type === 'content_block_stop') {
        const b = v.bloky[d.index]; if (!b) return;
        if (b.type === 'server_tool_use') { try { b.input = JSON.parse(b._json || '{}'); } catch { b.input = {}; } if (b.input.query) v.hledani.push(b.input.query); delete b._json; }
        if (b.type === 'text' && b.citations.length) {
          // značky citací ⁅n⁆ vložíme na konec citovaného úseku textu
          const cisla = [];
          for (const c of b.citations) {
            if (!c.url) continue;
            let z = v.zdroje.get(c.url);
            if (!z) { z = { n: v.zdroje.size + 1, url: c.url, title: c.title || c.url, citace: [] }; v.zdroje.set(c.url, z); }
            if (c.cited_text && !z.citace.includes(c.cited_text)) z.citace.push(c.cited_text);
            if (!cisla.includes(z.n)) cisla.push(z.n);
          }
          if (cisla.length) {
            const m = v.text.match(/\s*$/); const k = v.text.length - m[0].length;
            v.text = v.text.slice(0, k) + `⁅${cisla.join(',')}⁆` + v.text.slice(k);
          }
        }
      } else if (d.type === 'message_delta') { v.usage.vystup += d.usage?.output_tokens || 0; stop = d.delta?.stop_reason || stop; }
      else if (d.type === 'error') throw new Error(d.error?.message || 'Chyba při generování odpovědi.');
      prekresli();
    };
    for (;;) {
      const { done, value } = await ctec.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      let k;
      while ((k = buf.indexOf('\n\n')) >= 0) {
        const ud = buf.slice(0, k); buf = buf.slice(k + 2);
        for (const l of ud.split('\n')) if (l.startsWith('data:')) { let d; try { d = JSON.parse(l.slice(5)); } catch { continue; } zpracuj(d); }
      }
    }
    return stop;
  }

  let ramec = 0;
  const prekresli = () => { if (!ramec) ramec = requestAnimationFrame(() => { ramec = 0; vykresliVysledky(); }); };

  // ───────── vykreslení výsledků ─────────
  const domena = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return u; } };
  const drobecky = (u) => { try { const x = new URL(u); const c = x.pathname.split('/').filter(Boolean).slice(0, 3).map((p) => decodeURIComponent(p).slice(0, 28)); return `${x.protocol}//${x.hostname}${c.length ? ' › ' + c.join(' › ') : ''}`; } catch { return u; } };
  const fav = (u) => `<div class="fav">${esc(domena(u)[0] || '?')}</div>`;

  function rozeberOdpoved(text) {
    let t = text.replace(/\r/g, '');
    let souvisejici = [];
    const m = t.match(/\n?\s*SOUVISEJICI:\s*(.*)\s*$/i);
    if (m) { souvisejici = m[1].split('|').map((x) => x.replace(/⁅[\d,]+⁆/g, '').trim()).filter(Boolean).slice(0, 6); t = t.slice(0, m.index); }
    else t = t.replace(/\n?\s*SOUVISE[^\n]*$/i, ''); // rozepsaný řádek během streamu
    const B = S.parseMd(t);
    const uvod = [], sekce = [];
    for (const b of B) {
      if (b.t === 'h' && b.lvl <= 2) sekce.push({ nadpis: b.text, bloky: [] });
      else if (sekce.length) sekce[sekce.length - 1].bloky.push(b);
      else uvod.push(b);
    }
    return { uvod, sekce, souvisejici, md: t.replace(/⁅[\d,]+⁆/g, '').trim() };
  }
  function citaceHtml(html) {
    return html.replace(/⁅([\d,]+)⁆/g, (_, c) => '<sup>' + c.split(',').map((n) => {
      const z = [...V.zdroje.values()].find((x) => x.n === +n);
      return z ? `<a href="${esc(z.url)}" target="_blank" rel="noopener" title="${esc(z.title)}">${n}</a>` : '';
    }).join('') + '</sup>');
  }
  // Vykreslení bloků: jen text a tabulky (tabulka jako text, nebo jako CSV) – kód se zobrazí jako obyčejný text
  const cistaBunka = (t) => S.prostyText(String(t ?? '').replace(/⁅[\d,]+⁆/g, '')).trim();
  function naCsv(rows) {
    const n = Math.max(...rows.map((r) => r.length));
    return rows.map((r) => Array.from({ length: n }, (_, i) => { const c = cistaBunka(r[i]); return /[;"\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(';')).join('\r\n');
  }
  let tabulkyCsv = [];
  function blokyHtml(bloky) {
    let h = '', davka = [];
    const vyprazdni = () => { if (davka.length) { h += citaceHtml(S.htmlBloky(davka)); davka = []; } };
    for (const b of bloky) {
      if (b.t === 'code') { davka.push({ t: 'p', text: b.text }); continue; }
      if (b.t !== 'table') { davka.push(b); continue; }
      vyprazdni();
      const id = tabulkyCsv.push(naCsv(b.rows)) - 1;
      const nastroje = `<div class="tab-nastroje"><button data-csv-stahni="${id}">⬇ Stáhnout CSV</button><button data-csv-kopie="${id}">⧉ Kopírovat ${N.tabulky === 'csv' ? 'CSV' : 'tabulku'}</button></div>`;
      h += N.tabulky === 'csv' ? `<pre class="csv">${esc(tabulkyCsv[id])}</pre>${nastroje}` : citaceHtml(S.htmlBloky([b])) + nastroje;
    }
    vyprazdni();
    return h;
  }
  const cislaV = (bloky) => { const s = new Set(); JSON.stringify(bloky).replace(/⁅([\d,]+)⁆/g, (_, c) => c.split(',').forEach((n) => s.add(+n))); return [...s]; };
  const zdrojDleCisla = (n) => [...V.zdroje.values()].find((x) => x.n === n);

  function vykresliVysledky() {
    const v = V; if (!v) return;
    const R = rozeberOdpoved(v.text);
    const hl = $('#hlavniSloupec');
    tabulkyCsv = [];
    const pocet = v.zdroje.size || v.webVysledky.length;
    const cas = ((v.cas ?? (performance.now() - v.start) / 1000)).toFixed(1).replace('.', ',');
    let h = `<div class="statistika">${v.web ? `${pocet ? `Přibližně ${pocet} ${pocet === 1 ? 'zdroj' : pocet < 5 ? 'zdroje' : 'zdrojů'}` : 'Hledám zdroje'}` : 'Odpověď bez hledání na webu'} (${cas} s)${v.hledani.length ? ` · ${v.hledani.length}× hledáno` : ''}</div>`;
    if (v.chyba) h += `<div class="chyba">✕ ${esc(v.chyba)}</div>`;
    if (v.hledaniChyba) h += `<div class="chyba">Hledání na webu hlásí: ${esc({ max_uses_exceeded: 'vyčerpán limit hledání', too_many_requests: 'příliš mnoho požadavků, zkuste to za chvíli', invalid_input: 'neplatný dotaz', query_too_long: 'dotaz je příliš dlouhý', unavailable: 'služba je dočasně nedostupná' }[v.hledaniChyba] || v.hledaniChyba)}</div>`;

    const hledamHtml = v.bezi && v.hledani.length ? `<div class="hledam">${v.hledani.slice(-3).map((q) => `<div>Hledám: „${esc(q)}“</div>`).join('')}</div>` : (v.bezi && !v.text ? `<div class="hledam"><div>${v.web ? 'Vyhledávám a čtu zdroje…' : 'Přemýšlím…'}</div></div>` : '');

    if (v.tab === 'web') {
      const seznam = v.webVysledky.length ? v.webVysledky : [...v.zdroje.values()];
      h += seznam.length ? seznam.map((w) => {
        const z = v.zdroje.get(w.url);
        return `<div class="vysl"><div class="zdroj">${fav(w.url)}<div><div class="web">${esc(domena(w.url))}</div><div class="url">${esc(drobecky(w.url))}</div></div></div><h3><a href="${esc(w.url)}" target="_blank" rel="noopener">${esc(w.title || w.url)}</a></h3><div class="uryvek">${w.page_age ? `<span class="datum">${esc(w.page_age)} — </span>` : ''}${z ? esc(z.citace.slice(0, 2).join(' … ').slice(0, 320)) + (z ? ` <b>[${z.n}]</b>` : '') : '<i>Nalezeno při hledání, v odpovědi necitováno.</i>'}</div></div>`;
      }).join('') : `<div class="statistika">${v.web ? (v.bezi ? 'Zdroje se načítají…' : 'Žádné webové zdroje.') : 'Hledání na webu bylo vypnuté. Zapněte „Web“ ve vyhledávacím poli.'}</div>`;
    } else {
      // AI přehled = shrnutí (vše v záložce „AI odpověď“)
      const celeOdpoved = v.tab === 'odpoved';
      const prehledBloky = celeOdpoved ? S.parseMd(R.md === '' ? '' : v.text.replace(/\n?\s*SOUVISEJICI:.*$/is, '')) : R.uvod;
      const dlouhy = !celeOdpoved && !v.rozbaleno && !v.bezi && JSON.stringify(R.uvod).length > 1400;
      if (!(v.chyba && !v.text && !v.bezi)) h += `<div class="prehled"><div class="hl"><span class="hvezda">✦</span>AI přehled<small>${esc(N.agent.jmeno || '')}</small></div>${hledamHtml}
        <div class="text${dlouhy ? ' zkraceny' : ''}${v.bezi && (celeOdpoved || !R.sekce.length) ? ' kurzor' : ''}">${blokyHtml(prehledBloky)}</div>
        ${dlouhy ? '<div class="vice"><button id="btnVice">Zobrazit více ⌄</button></div>' : ''}
        ${!v.bezi && v.text ? `<div class="akce"><button id="btnKopie">⧉ Kopírovat odpověď</button><button id="btnZnovu">↻ Znovu</button><button id="btnPodrobne">＋ Podrobněji</button></div>` : ''}</div>`;
      if (!celeOdpoved) {
        h += R.sekce.map((s, i) => {
          const cisla = cislaV(s.bloky); const prvni = cisla.length ? zdrojDleCisla(cisla[0]) : null;
          const posledni = v.bezi && i === R.sekce.length - 1;
          const hlava = prvni
            ? `<div class="zdroj">${fav(prvni.url)}<div><div class="web">${esc(domena(prvni.url))}${cisla.length > 1 ? ` a ${cisla.length - 1} ${cisla.length - 1 === 1 ? 'další zdroj' : 'další zdroje'}` : ''}</div><div class="url">${esc(drobecky(prvni.url))}</div></div></div>`
            : `<div class="zdroj"><div class="fav ai">✦</div><div><div class="web">${esc(N.brand.nazev || 'pushbutton')} · AI odpověď</div><div class="url">${v.web ? 'bez přímé citace' : 'z vlastních znalostí AI'}</div></div></div>`;
          const nadpis = prvni ? `<a href="${esc(prvni.url)}" target="_blank" rel="noopener">${esc(S.prostyText(s.nadpis))}</a>` : esc(S.prostyText(s.nadpis));
          const zdrojeRadek = cisla.length ? `<div class="uryvek" style="margin-top:4px; font-size:13px">Zdroje: ${cisla.map((n) => { const z = zdrojDleCisla(n); return z ? `<a href="${esc(z.url)}" target="_blank" rel="noopener">[${n}] ${esc(domena(z.url))}</a>` : ''; }).join(' · ')}</div>` : '';
          return `<div class="vysl">${hlava}<h3>${nadpis}</h3><div class="uryvek${posledni ? ' kurzor' : ''}">${blokyHtml(s.bloky)}</div>${zdrojeRadek}</div>`;
        }).join('');
      }
      if (R.souvisejici.length && !v.bezi) {
        h += `<h2 class="nadpis-sekce">Související hledání</h2><div class="souvisejici">${R.souvisejici.map((q) => `<button data-q="${esc(q)}"><svg viewBox="0 0 24 24" fill="currentColor"><path d="M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z"/></svg>${esc(q)}</button>`).join('')}</div>`;
      }
    }
    hl.innerHTML = h;

    // boční panel
    const zdroje = [...v.zdroje.values()];
    const model = { 'claude-haiku-5-5': 'Rychlý (Haiku)', 'claude-sonnet-5-5': 'Standard (Sonnet)', 'claude-opus-5-5': 'Přesný (Opus)' }[v.model] || v.model;
    $('#bok').innerHTML = (zdroje.length ? `<div class="karta-bok"><h4>Zdroje odpovědi</h4><div class="zdroje-mini">${zdroje.map((z) => `<a href="${esc(z.url)}" target="_blank" rel="noopener"><div class="fav">${esc(domena(z.url)[0])}</div><span><b>[${z.n}]</b> ${esc(z.title)}</span></a>`).join('')}</div></div>` : '')
      + `<div class="karta-bok"><h4>O této odpovědi</h4>
        <div class="radek">Agent<b>${esc(N.agent.jmeno || '—')}</b></div>
        <div class="radek">Model<b>${esc(model)}</b></div>
        <div class="radek">Hledání na webu<b>${v.web ? (v.hledani.length ? v.hledani.length + '× · ' + esc(v.hledani.join(' · ')).slice(0, 160) : 'zapnuto') : 'vypnuto'}</b></div>
        <div class="radek">Tokeny<b>${v.usage.vstup} → ${v.usage.vystup}</b></div>
        ${soubory.some((s) => s.poslat) ? `<div class="radek">Podklady ke značce<b>${soubory.filter((s) => s.poslat).length}</b></div>` : ''}
      </div>`;

    // obsluha
    $$('#hlavniSloupec [data-csv-stahni]').forEach((b) => b.addEventListener('click', () => {
      const blob = new Blob(['\ufeff' + tabulkyCsv[+b.dataset.csvStahni]], { type: 'text/csv;charset=utf-8' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = (v.dotaz.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\w-]+/g, '_').slice(0, 50) || 'tabulka') + '.csv';
      a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
    }));
    $$('#hlavniSloupec [data-csv-kopie]').forEach((b) => b.addEventListener('click', async () => {
      const csv = tabulkyCsv[+b.dataset.csvKopie];
      const text = N.tabulky === 'csv' ? csv : csv.split('\r\n').map((r) => r.replace(/;/g, '\t')).join('\n');
      try { await navigator.clipboard.writeText(text); toast(N.tabulky === 'csv' ? 'CSV zkopírováno' : 'Tabulka zkopírována – vložte ji do Excelu'); } catch { toast('Kopírování se nepodařilo'); }
    }));
    $$('#hlavniSloupec [data-q]').forEach((b) => b.addEventListener('click', () => hledat(b.dataset.q, { web: N.web })));
    const vice = $('#btnVice'); if (vice) vice.onclick = () => { v.rozbaleno = true; vykresliVysledky(); };
    const kop = $('#btnKopie'); if (kop) kop.onclick = async () => {
      const zdr = zdroje.map((z) => `[${z.n}] ${z.title} – ${z.url}`).join('\n');
      const text = v.text.replace(/\n?\s*SOUVISEJICI:.*$/is, '').replace(/⁅([\d,]+)⁆/g, (_, c) => ' [' + c.split(',').join('][') + ']').trim() + (zdr ? '\n\nZdroje:\n' + zdr : '');
      try { await navigator.clipboard.writeText(text); toast('Odpověď se zdroji zkopírována'); } catch { toast('Kopírování se nepodařilo'); }
    };
    const zn = $('#btnZnovu'); if (zn) zn.onclick = () => hledat(v.dotaz, { web: v.web, bezHistorie: true });
    const pd = $('#btnPodrobne'); if (pd) pd.onclick = () => hledat(v.dotaz + ' – vysvětli podrobněji', { web: v.web });
  }
  $$('#zalozky button').forEach((b) => b.addEventListener('click', () => {
    if (!V) return; V.tab = b.dataset.tab;
    $$('#zalozky button').forEach((x) => x.classList.toggle('zap', x === b)); vykresliVysledky();
  }));

  // ───────── soubory k brandingu ─────────
  const pripona = (n) => (n.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
  const velikost = (b) => b > 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' kB';
  const dataUrl = (f) => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(new Error('Soubor nelze přečíst.')); r.readAsDataURL(f); });
  async function zmensiObrazek(f, max = 1600, typ = 'image/jpeg') {
    const url = URL.createObjectURL(f);
    try {
      const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Obrázek nelze otevřít.')); i.src = url; });
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d'); if (typ === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
      g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL(typ, 0.86);
    } finally { URL.revokeObjectURL(url); }
  }
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  async function docxText(buf) {
    const zip = await S.rozbalZip(buf); const xml = await zip.text('word/document.xml');
    if (!xml) throw new Error('Soubor není dokument Word.');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    return [...doc.getElementsByTagNameNS(W, 'p')].map((p) => [...p.getElementsByTagNameNS(W, 't')].map((t) => t.textContent).join('')).join('\n').replace(/\n{3,}/g, '\n\n').trim();
  }
  async function pripravSoubor(f) {
    const p = pripona(f.name), id = 'b_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
    const zaklad = { id, druh: 'brand', nazev: f.name, velikost: f.size, poslat: true };
    if (p === 'pdf' || f.type === 'application/pdf') {
      if (f.size > 20 * 1048576) throw new Error('PDF je větší než 20 MB.');
      const d = await dataUrl(f); return { ...zaklad, typ: 'PDF', blok: { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: d.split(',')[1] }, title: f.name } };
    }
    if (f.type.startsWith('image/')) {
      const d = await zmensiObrazek(f, 1600, f.type === 'image/png' ? 'image/png' : 'image/jpeg');
      const mt = d.slice(5, d.indexOf(';'));
      return { ...zaklad, typ: 'IMG', nahled: d, velikost: Math.round(d.length * 0.75), blok: { type: 'image', source: { type: 'base64', media_type: mt, data: d.split(',')[1] } } };
    }
    let text;
    if (p === 'docx') text = await docxText(await f.arrayBuffer());
    else if (['txt', 'md', 'csv', 'json'].includes(p) || f.type.startsWith('text/')) text = await f.text();
    else throw new Error(`Typ .${p || '?'} neumím – použijte PDF, obrázek, Word nebo text.`);
    if (!text.trim()) throw new Error('Soubor neobsahuje text.');
    return { ...zaklad, typ: p.toUpperCase().slice(0, 4), blok: { type: 'document', source: { type: 'text', media_type: 'text/plain', data: text.slice(0, 300000) }, title: f.name } };
  }
  async function pridejBrand(files) {
    for (const f of files) {
      try { const s = await pripravSoubor(f); await DB.uloz(s); soubory.push(s); }
      catch (e) { toast(`${f.name}: ${e.message}`); }
    }
    vykresliBrandSoubory(); vykresliWebStitky();
  }
  function vykresliBrandSoubory() {
    const el = $('#seznamBrand');
    el.innerHTML = soubory.map((s) => `<div class="soubor" data-id="${s.id}"><div class="typ">${s.nahled ? `<img src="${s.nahled}" alt="">` : esc(s.typ)}</div><div class="jm"><b title="${esc(s.nazev)}">${esc(s.nazev)}</b><small>${velikost(s.velikost)}</small></div><label><input type="checkbox" data-poslat ${s.poslat ? 'checked' : ''}> Posílat AI</label><button class="smaz" title="Odebrat" aria-label="Odebrat">×</button></div>`).join('')
      || '<small style="margin:0">Zatím žádné soubory.</small>';
    el.querySelectorAll('.soubor').forEach((r) => {
      const s = soubory.find((x) => x.id === r.dataset.id);
      r.querySelector('[data-poslat]').onchange = async (e) => { s.poslat = e.target.checked; await DB.uloz(s); vykresliWebStitky(); };
      r.querySelector('.smaz').onclick = async () => { await DB.smaz(s.id); soubory = soubory.filter((x) => x !== s); vykresliBrandSoubory(); vykresliWebStitky(); };
    });
  }
  const up = $('#uploadBrand');
  up.addEventListener('click', () => $('#souborBrand').click());
  up.addEventListener('keydown', (e) => { if (e.key === 'Enter') $('#souborBrand').click(); });
  up.addEventListener('dragover', (e) => { e.preventDefault(); up.classList.add('nad'); });
  up.addEventListener('dragleave', () => up.classList.remove('nad'));
  up.addEventListener('drop', (e) => { e.preventDefault(); up.classList.remove('nad'); pridejBrand([...e.dataTransfer.files]); });
  $('#souborBrand').addEventListener('change', (e) => { pridejBrand([...e.target.files]); e.target.value = ''; });

  // logo
  function vykresliLogoNahled() { $('#bLogoNahled').innerHTML = logo ? `<img src="${logo}" alt="">` : `<div class="logo" style="transform:scale(.38)">${slovniZnacka($('#bNazev').value || N.brand.nazev)}</div>`; }
  $('#btnLogo').addEventListener('click', () => $('#souborLogo').click());
  $('#souborLogo').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      logo = f.type === 'image/svg+xml' ? await dataUrl(f) : await zmensiObrazek(f, 800, 'image/png');
      await DB.uloz({ id: 'logo', druh: 'logo', data: logo }); vykresliLogoNahled(); vykresliZnacku();
    } catch (err) { toast(err.message); }
  });
  $('#btnLogoSmaz').addEventListener('click', async () => { logo = null; await DB.smaz('logo'); vykresliLogoNahled(); vykresliZnacku(); });

  // ───────── nastavení ─────────
  function prepniSekci(id) {
    $$('#nastaveniMenu button').forEach((b) => b.classList.toggle('zap', b.dataset.sekce === id));
    $$('.okno .sekce').forEach((s) => s.classList.toggle('skryt', s.dataset.sekce !== id));
  }
  $$('#nastaveniMenu button').forEach((b) => b.addEventListener('click', () => prepniSekci(b.dataset.sekce)));
  const radio = (jmeno, hodnota) => { const r = document.querySelector(`input[name="${jmeno}"][value="${hodnota}"]`); if (r) r.checked = true; };
  const radioHodnota = (jmeno) => document.querySelector(`input[name="${jmeno}"]:checked`)?.value;
  let odkazyEdit = [];

  $('#predvolbyAgent').innerHTML = Object.entries(AGENTI).map(([k, a]) => `<button data-agent="${k}">${esc(a.nazev)}</button>`).join('');
  $$('[data-agent]').forEach((b) => b.addEventListener('click', () => { const a = AGENTI[b.dataset.agent]; $('#aJmeno').value = a.jmeno; $('#aRole').value = a.role; radio('ton', a.ton); }));

  function vykresliOdkazyEdit() {
    $('#editOdkazy').innerHTML = odkazyEdit.map((o, i) => `<div class="radek"><input type="text" data-i="${i}" data-k="n" value="${esc(o.n)}" placeholder="Název"><input type="text" data-i="${i}" data-k="u" value="${esc(o.u)}" placeholder="https://…"><button data-nahoru="${i}" title="Výš">↑</button><button data-dolu="${i}" title="Níž">↓</button><button data-pryc="${i}" title="Odebrat">×</button></div>`).join('');
    $$('#editOdkazy input').forEach((inp) => inp.addEventListener('input', () => { odkazyEdit[+inp.dataset.i][inp.dataset.k] = inp.value; }));
    $$('[data-nahoru]').forEach((b) => b.onclick = () => { const i = +b.dataset.nahoru; if (i > 0) { [odkazyEdit[i - 1], odkazyEdit[i]] = [odkazyEdit[i], odkazyEdit[i - 1]]; vykresliOdkazyEdit(); } });
    $$('[data-dolu]').forEach((b) => b.onclick = () => { const i = +b.dataset.dolu; if (i < odkazyEdit.length - 1) { [odkazyEdit[i + 1], odkazyEdit[i]] = [odkazyEdit[i], odkazyEdit[i + 1]]; vykresliOdkazyEdit(); } });
    $$('[data-pryc]').forEach((b) => b.onclick = () => { odkazyEdit.splice(+b.dataset.pryc, 1); vykresliOdkazyEdit(); });
  }
  $('#btnPridatOdkaz').addEventListener('click', () => { odkazyEdit.push({ n: '', u: 'https://' }); vykresliOdkazyEdit(); });

  function otevriNastaveni(sekce = 'hledani') {
    radio('model', N.model); $('#nWeb').checked = N.web; $('#nMaxHledani').value = N.maxHledani; $('#nMaxHledaniHodnota').textContent = N.maxHledani;
    $('#nCz').checked = N.cz; $('#nPovolene').value = N.povolene; $('#nBlokovane').value = N.blokovane; radio('delka', N.delka); radio('jazyk', N.jazyk); radio('tabulky', N.tabulky);
    $('#aJmeno').value = N.agent.jmeno; $('#aRole').value = N.agent.role; radio('ton', N.agent.ton); $('#aOMne').value = N.agent.oMne; $('#aZdroje').checked = N.agent.zdroje;
    $('#bNazev').value = N.brand.nazev; $('#bPodtitul').value = N.brand.podtitul; $('#bBarva').value = N.brand.barva; $('#bPopis').value = N.brand.popis;
    odkazyEdit = N.odkazy.map((o) => ({ ...o })); vykresliOdkazyEdit();
    vykresliBrandSoubory(); vykresliLogoNahled();
    $('#stavPrihlaseni').textContent = heslo ? '✓ Přihlášeno – AI je k dispozici.' : 'Nepřihlášeno.';
    prepniSekci(sekce);
    $('#clonaNastaveni').classList.remove('skryt');
  }
  $('#nMaxHledani').addEventListener('input', (e) => { $('#nMaxHledaniHodnota').textContent = e.target.value; });
  $('#bNazev').addEventListener('input', vykresliLogoNahled);
  $('#btnBarvaVychozi').addEventListener('click', () => { $('#bBarva').value = '#f2c12e'; });
  $('#btnNastaveni').addEventListener('click', () => otevriNastaveni());
  const zavriNastaveni = () => $('#clonaNastaveni').classList.add('skryt');
  $('#btnZavritNastaveni').addEventListener('click', zavriNastaveni);
  $('#clonaNastaveni').addEventListener('click', (e) => { if (e.target.id === 'clonaNastaveni') zavriNastaveni(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { zavriNastaveni(); $('#clonaHeslo').classList.add('skryt'); } });
  $('#btnUlozitNastaveni').addEventListener('click', () => {
    N.model = radioHodnota('model') || N.model; N.web = $('#nWeb').checked; N.maxHledani = +$('#nMaxHledani').value; N.cz = $('#nCz').checked;
    N.povolene = $('#nPovolene').value.trim(); N.blokovane = $('#nBlokovane').value.trim(); N.delka = radioHodnota('delka') || N.delka; N.jazyk = radioHodnota('jazyk') || N.jazyk; N.tabulky = radioHodnota('tabulky') || N.tabulky;
    N.agent = { jmeno: $('#aJmeno').value.trim(), role: $('#aRole').value.trim(), ton: radioHodnota('ton') || 'vecny', oMne: $('#aOMne').value.trim(), zdroje: $('#aZdroje').checked };
    N.brand = { nazev: $('#bNazev').value.trim() || 'pushbutton', podtitul: $('#bPodtitul').value.trim(), barva: $('#bBarva').value, popis: $('#bPopis').value.trim() };
    N.odkazy = odkazyEdit.filter((o) => o.n.trim() && o.u.trim() && o.u.trim() !== 'https://').map((o) => ({ n: o.n.trim(), u: o.u.trim() }));
    ulozN(); vykresliZnacku(); vykresliListu(); vykresliWebStitky(); vykresliUcet(); if (V) vykresliVysledky(); zavriNastaveni(); toast('Nastavení uloženo');
  });
  $('#btnOdhlasit').addEventListener('click', () => { odhlasit(); $('#stavPrihlaseni').textContent = 'Nepřihlášeno.'; toast('Odhlášeno'); });
  $('#btnSmazHistorii').addEventListener('click', () => { N.historie = []; ulozN(); toast('Historie smazána'); });
  $('#btnExport').addEventListener('click', async () => {
    const vse = await DB.vse();
    const blob = new Blob([JSON.stringify({ verze: 1, nastaveni: N, soubory: vse }, null, 1)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `pushbutton-nastaveni-${new Date().toISOString().slice(0, 10)}.json`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 3000);
  });
  $('#btnImport').addEventListener('click', () => $('#souborImport').click());
  $('#souborImport').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const d = JSON.parse(await f.text()); if (!d.nastaveni) throw new Error('Soubor není záloha pushbutton.');
      LS.set('pb_web', d.nastaveni); N = nacti();
      if (Array.isArray(d.soubory)) { await DB.vymaz(); for (const s of d.soubory) await DB.uloz(s); }
      await nactiSoubory(); zavriNastaveni(); vykresliVse(); toast('Nastavení obnoveno ze zálohy');
    } catch (err) { toast(err.message); }
  });

  // ───────── start ─────────
  async function nactiSoubory() {
    const vse = await DB.vse();
    soubory = vse.filter((s) => s.druh === 'brand');
    logo = vse.find((s) => s.id === 'logo')?.data || null;
  }
  function vykresliVse() { vykresliZnacku(); vykresliListu(); vykresliUcet(); vykresliWebStitky(); }
  vykresliVse();
  nactiSoubory().then(() => {
    vykresliVse();
    const q = new URLSearchParams(location.search).get('q');
    if (q) hledat(q, { web: N.web, bezHistorie: true });
  });
})();
