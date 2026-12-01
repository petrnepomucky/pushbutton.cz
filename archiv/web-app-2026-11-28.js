// pushbutton.cz — AI chat s pamětí vyřešených úloh (vše uložené v prohlížeči)
(function () {
  'use strict';
  const S = window.Sablona;
  const Dk = window.Dokumenty;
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
  const DB = (() => {
    let db;
    const otevri = () => db || (db = new Promise((ok, ko) => {
      const r = indexedDB.open('pushbutton', 2);
      r.onupgradeneeded = () => {
        const d = r.result;
        if (!d.objectStoreNames.contains('soubory')) d.createObjectStore('soubory', { keyPath: 'id' });
        if (!d.objectStoreNames.contains('ulohy')) d.createObjectStore('ulohy', { keyPath: 'id' });
      };
      r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
    }));
    const tx = async (store, rezim, fn) => { const d = await otevri(); return new Promise((ok, ko) => { const t = d.transaction(store, rezim); const v = fn(t.objectStore(store)); t.oncomplete = () => ok(v && v.result); t.onerror = () => ko(t.error); }); };
    return {
      vse: (s) => tx(s, 'readonly', (o) => o.getAll()).catch(() => []),
      uloz: (s, x) => tx(s, 'readwrite', (o) => o.put(x)),
      smaz: (s, id) => tx(s, 'readwrite', (o) => o.delete(id)),
      vymaz: (s) => tx(s, 'readwrite', (o) => o.clear()),
    };
  })();

  // ───────── nastavení ─────────
  const AGENTI = {
    obecny: { nazev: 'Obecný asistent', jmeno: 'Pushbutton', ton: 'vecny', role: 'Jsi chytrý a přesný pracovní asistent. Odpovídáš srozumitelně a k věci, počítáš pečlivě a nevymýšlíš si údaje.' },
    technik: { nazev: 'Technik správy nemovitostí', jmeno: 'Pushbutton Technik', ton: 'technicky', role: 'Jsi zkušený technik správy nemovitostí v Česku. Rozumíš stavebním konstrukcím, TZB, elektroinstalacím, revizím, BOZP, ČSN normám, stavebnímu zákonu a zadávání veřejných zakázek (ZZVZ). Uváděj konkrétní normy, paragrafy a postupy a upozorni na povinné revize a lhůty.' },
    tz: { nazev: 'Technické zprávy', jmeno: 'Pushbutton TZ', ton: 'technicky', role: 'Jsi autor technických zpráv Petra Nepomuckého, technika správy nemovitostí Pražských služeb a.s. Píšeš technické zprávy (podklady pro výběrová řízení, plán oprav, servisní smlouvy) ve stylu a struktuře vzorového dokumentu. Struktura: „# Název akce“, hned pod ním jeden řádek kurzívou s účelem (např. *Podklad pro výběrové řízení*), pak číslované sekce „## 1.  Identifikační údaje“ (tabulka Údaj | Hodnota: Název akce, Zadavatel, IČ / DIČ, Zpracoval, Datum), „## 2.  Účel dokumentu“, popis stávajícího stavu / přehled zařízení, požadovaný rozsah plnění s podsekcemi „### 4.1  …“, dokumentace a reporting, cenové podmínky a platby, záruční podmínky, BOZP, klíčové smluvní podmínky a přílohy – podle povahy akce. Piš věcně a konkrétně (počty, lhůty, normy ČSN, smluvní pokuty v Kč), výčty jako odrážky, přehledy jako tabulky. Zpracovatel je vždy Petr Nepomucký. Údaje, které z podkladů nevyplývají, označ [doplnit] a nevymýšlej je. Rozpočet dávej jako tabulky po oddílech („### A) Název oddílu“ a pod ním tabulka P.č. | Popis položky | MJ | Množství | Jedn. cena bez DPH (Kč) | Cena celkem bez DPH (Kč)); u slepého rozpočtu nech ceny prázdné.' },
    rozpoctar: { nazev: 'Rozpočtář', jmeno: 'Pushbutton Rozpočty', ton: 'technicky', role: 'Jsi stavební rozpočtář. Sestavuješ položkové rozpočty a výkazy výměr v tabulkách (Poř. | Popis | MJ | Množství | Jedn. cena | Celkem), počítáš pečlivě, uvádíš ceny bez DPH a rekapitulaci s DPH 21 %. Ceny označ jako orientační.' },
    znacka: { nazev: 'Copywriter značky', jmeno: 'Pushbutton Copy', ton: 'pratelsky', role: 'Jsi copywriter, který píše texty přesně podle podkladů ke značce (tón, slovník, claim).' },
  };
  const TONY = { vecny: 'věcný a stručný', pratelsky: 'přátelský a srozumitelný', formalni: 'formální a profesionální', technicky: 'odborný, technický, s přesnou terminologií' };
  const MODELY = { 'claude-haiku-5-5': 'Rychlý', 'claude-sonnet-5-5': 'Standard', 'claude-opus-5-5': 'Přesný' };

  const VYCHOZI = {
    model: 'claude-sonnet-5-5', jenText: true, tabulky: 'text', delka: 'standard', sablona: 'ps', vzorPosilat: true, upraveno: 0,
    uzivatel: { jmeno: 'Petr Nepomucký', funkce: 'Technik správy nemovitostí', firma: 'Pražské služby a.s.' },
    pamet: { pouzivat: true, shrnovat: true, pocet: 3, trvale: '' },
    agent: { jmeno: AGENTI.obecny.jmeno, role: AGENTI.obecny.role, ton: 'vecny', oMne: '', preset: 'obecny' },
    brand: { nazev: 'pushbutton', podtitul: 'AI pomocník, který si pamatuje vyřešené úlohy', barva: '#f2c12e', popis: '' },
    odkazy: [{ n: 'Chat', u: '/' }, { n: 'AI pracoviště', u: 'https://ai.pushbutton.cz' }],
  };
  function nactiNastaveni() {
    const n = LS.get('pb_chat', null) || (() => { const st = LS.get('pb_web', {}); return { agent: st.agent, brand: st.brand && { ...st.brand, podtitul: VYCHOZI.brand.podtitul } }; })();
    return {
      ...VYCHOZI, ...n,
      uzivatel: { ...VYCHOZI.uzivatel, ...(n.uzivatel || {}) }, pamet: { ...VYCHOZI.pamet, ...(n.pamet || {}) },
      agent: { ...VYCHOZI.agent, ...(n.agent || {}) }, brand: { ...VYCHOZI.brand, ...(n.brand || {}) },
      odkazy: (n.odkazy || VYCHOZI.odkazy).map((o) => (o.u === '/' && o.n === 'Vyhledávání' ? { ...o, n: 'Chat' } : o)),
    };
  }
  let N = nactiNastaveni();
  const ulozN = (sync = true) => { if (sync) { N.upraveno = Date.now(); syncFronta('nastaveni', 'main', N); } LS.set('pb_chat', N); };

  let heslo = SS.get('pb_heslo') || LS.get('pb_heslo', null);
  let soubory = [];      // podklady k brandingu
  let vzory = {};        // { docx: {...}, xlsx: {...} } vzorové dokumenty
  let logo = null;
  let ulohy = [];        // všechny úlohy (konverzace)
  let aktivni = null;    // aktuální úloha
  let prilohy = [];      // čekající přílohy k další zprávě
  let rizeni = null;

  let toastCas;
  function toast(t) {
    let el = $('.toast'); if (!el) { el = document.createElement('div'); el.className = 'toast'; document.body.appendChild(el); }
    el.textContent = t; el.classList.remove('skryt'); clearTimeout(toastCas); toastCas = setTimeout(() => el.classList.add('skryt'), 3000);
  }
  const noveId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const datum = (t) => new Date(t).toLocaleDateString('cs-CZ', { day: 'numeric', month: 'numeric', year: 'numeric' });

  // ───────── vzhled ─────────
  function ztmav(hex, k = 0.78) { const m = hex.replace('#', '').match(/.{2}/g); return m ? '#' + m.map((x) => Math.round(parseInt(x, 16) * k).toString(16).padStart(2, '0')).join('') : hex; }
  function slovniZnacka(nazev) {
    const t = nazev || 'pushbutton'; const i = t.toLowerCase().lastIndexOf('o');
    return i < 0 ? `<span class="slovo">${esc(t)}</span>` : `<span class="slovo">${esc(t.slice(0, i))}<span class="tlak"></span>${esc(t.slice(i + 1))}</span>`;
  }
  const znackaHtml = () => (logo ? `<img src="${logo}" alt="${esc(N.brand.nazev)}">` : slovniZnacka(N.brand.nazev));
  function vykresliZnacku() {
    $('#logoHeslo').innerHTML = znackaHtml();
    document.documentElement.style.setProperty('--akcent', N.brand.barva);
    document.documentElement.style.setProperty('--akcent2', ztmav(N.brand.barva));
    document.title = (aktivni && aktivni.zpravy.length ? aktivni.nazev + ' – ' : '') + (N.brand.nazev || 'pushbutton');
  }
  function vykresliListu() {
    const zde = location.origin + location.pathname;
    $('#odkazy').innerHTML = N.odkazy.filter((o) => o.n && o.u).map((o) => {
      let akt = false; try { const u = new URL(o.u, location.href); akt = u.origin + u.pathname === zde; } catch {}
      const ext = /^https?:/i.test(o.u) && !o.u.includes(location.host);
      return `<a href="${esc(o.u)}"${akt ? ' class="aktivni"' : ''}${ext ? ' target="_blank" rel="noopener"' : ''}>${esc(o.n)}</a>`;
    }).join('');
  }
  function vykresliUcet() {
    const b = $('#btnUcet');
    if (heslo) { b.className = 'avatar'; b.textContent = (N.uzivatel.jmeno || N.brand.nazev || 'p')[0].toUpperCase(); b.title = 'Přihlášeno'; }
    else { b.className = 'avatar ne'; b.textContent = 'Přihlásit'; b.title = ''; }
  }
  function vykresliInfoVstup() {
    $('#vyberModel').value = N.model;
    const poslat = soubory.filter((s) => s.poslat).length;
    const vPameti = ulohy.filter((u) => u.shrnuti && u.vPameti !== false).length;
    $('#infoVstup').textContent = [N.pamet.pouzivat ? `paměť: ${vPameti} ${vPameti === 1 ? 'úloha' : vPameti >= 2 && vPameti <= 4 ? 'úlohy' : 'úloh'}` : 'paměť vypnutá', poslat ? `${poslat}× branding` : ''].filter(Boolean).join(' · ');
    $('#stavPameti').textContent = `V paměti ${vPameti} z ${ulohy.filter((u) => u.zpravy.length).length} úloh`;
  }

  // ───────── společná paměť: synchronizace s D1 přes /api/data ─────────
  let fronta = new Map(), syncCas = null, syncBezi = false, syncChyba = '';
  function zaServer(typ, obj) {
    if (typ !== 'ulohy') return obj;
    const u = JSON.parse(JSON.stringify(obj));
    for (const z of u.zpravy || []) {
      delete z.bezi;
      for (const p of z.prilohy || []) {
        if (p.blok && JSON.stringify(p.blok).length > 500000) { p.blok = null; p.jenLokalne = true; }
        if (p.nahled && p.nahled.length > 120000) delete p.nahled;
        if (p.puvodni && p.puvodni.length > 500000) { delete p.puvodni; p.jenLokalne = true; }
      }
    }
    if (JSON.stringify(u).length > 1800000) for (const z of u.zpravy) for (const p of z.prilohy || []) { p.blok = null; delete p.puvodni; delete p.nahled; p.jenLokalne = true; }
    return u;
  }
  function syncFronta(typ, id, obj, smazano) {
    fronta.set(typ + '|' + id, { typ, id, upraveno: (obj && obj.upraveno) || Date.now(), smazano: smazano ? 1 : 0, data: smazano ? null : JSON.stringify(zaServer(typ, obj)) });
    clearTimeout(syncCas); syncCas = setTimeout(syncOdeslat, 900);
  }
  async function syncOdeslat() {
    if (!heslo || !fronta.size) return;
    const davka = [...fronta.values()]; fronta = new Map();
    try {
      // po částech kvůli velikosti požadavku
      for (let i = 0; i < davka.length;) {
        const cast = []; let vel = 0;
        while (i < davka.length && (vel + (davka[i].data || '').length < 8000000 || !cast.length)) { vel += (davka[i].data || '').length; cast.push(davka[i++]); }
        const r = await fetch('/api/data', { method: 'POST', headers: { 'content-type': 'application/json', 'x-heslo': heslo }, body: JSON.stringify({ zaznamy: cast }) });
        if (!r.ok) { let m = `chyba ${r.status}`; try { m = (await r.json()).chyba || m; } catch {} throw new Error(m); }
      }
      syncChyba = ''; LS.set('pb_sync_posledni', Date.now());
    } catch (e) { syncChyba = e.message; for (const z of davka) if (!fronta.has(z.typ + '|' + z.id)) fronta.set(z.typ + '|' + z.id, z); setTimeout(syncOdeslat, 30000); }
    vykresliStavSync();
  }
  async function syncStahnout(uplne) {
    if (!heslo || syncBezi) return;
    syncBezi = true; vykresliStavSync();
    try {
      const od = uplne ? 0 : LS.get('pb_sync_od', 0);
      const r = await fetch('/api/data?od=' + od, { headers: { 'x-heslo': heslo } });
      if (!r.ok) { let m = `chyba ${r.status}`; try { m = (await r.json()).chyba || m; } catch {} throw new Error(m); }
      const d = await r.json();
      const naServeru = new Set();
      let zmena = false;
      for (const z of d.zaznamy) {
        naServeru.add(z.typ + '|' + z.id);
        if (z.typ === 'ulohy') {
          const mistni = ulohy.find((u) => u.id === z.id);
          if (z.smazano) { if (mistni) { ulohy = ulohy.filter((u) => u !== mistni); await DB.smaz('ulohy', z.id); if (aktivni === mistni && !rizeni) aktivni = null; zmena = true; } continue; }
          if (mistni && (mistni.upraveno || 0) >= z.upraveno) continue;
          if (mistni && rizeni && aktivni === mistni) continue;
          const u = JSON.parse(z.data);
          if (mistni) for (const zp of u.zpravy) for (const p of zp.prilohy || []) if (p.jenLokalne) { const lp = mistni.zpravy.flatMap((x) => x.prilohy || []).find((x) => x.nazev === p.nazev && x.blok); if (lp) Object.assign(p, { blok: lp.blok, puvodni: lp.puvodni, nahled: lp.nahled }); }
          if (mistni) Object.assign(mistni, u); else ulohy.push(u);
          await DB.uloz('ulohy', mistni || u); zmena = true;
        } else if (z.typ === 'soubory') {
          if (z.smazano) { await DB.smaz('soubory', z.id); zmena = true; continue; }
          const f = JSON.parse(z.data); await DB.uloz('soubory', f); zmena = true;
        } else if (z.typ === 'nastaveni' && !z.smazano) {
          const n = JSON.parse(z.data);
          if ((n.upraveno || 0) > (N.upraveno || 0)) { LS.set('pb_chat', n); N = nactiNastaveni(); zmena = true; }
        }
      }
      LS.set('pb_sync_od', d.ted - 5000);
      if (uplne) {
        // první synchronizace: nahrát na server, co tam ještě není
        for (const u of ulohy) if (!naServeru.has('ulohy|' + u.id) && u.zpravy.length) syncFronta('ulohy', u.id, u);
        for (const f of await DB.vse('soubory')) if (!naServeru.has('soubory|' + f.id)) syncFronta('soubory', f.id, { ...f, upraveno: f.upraveno || Date.now() });
        if (!naServeru.has('nastaveni|main') && N.upraveno) syncFronta('nastaveni', 'main', N);
        LS.set('pb_sync_uplna', true);
      }
      if (zmena) { await nactiData(); vykresliVse(); if (aktivni) aktivni = ulohy.find((u) => u.id === aktivni.id) || null; if (!rizeni) vykresliKonverzaci(); }
      syncChyba = '';
    } catch (e) { syncChyba = e.message; }
    syncBezi = false; vykresliStavSync();
  }
  function vykresliStavSync() {
    const t = syncChyba ? `⚠ synchronizace: ${syncChyba}` : syncBezi ? '↻ synchronizuji…' : heslo ? '☁ společná paměť' : '';
    $('#stavSync').textContent = t ? ' · ' + t : '';
    const det = $('#stavSyncDetail'); if (det) det.textContent = syncChyba ? 'Chyba: ' + syncChyba : `Naposledy: ${LS.get('pb_sync_posledni', 0) ? new Date(LS.get('pb_sync_posledni', 0)).toLocaleString('cs-CZ') : '—'}${fronta.size ? ` · čeká ${fronta.size}` : ''}`;
  }
  window.addEventListener('focus', () => syncStahnout(false));
  setInterval(() => { if (document.visibilityState === 'visible') syncStahnout(false); }, 60000);

  // ───────── přihlášení ─────────
  let poPrihlaseni = null;
  function chciHeslo(pak) { poPrihlaseni = pak || null; $('#clonaHeslo').classList.remove('skryt'); $('#hlaseniHeslo').textContent = ''; setTimeout(() => $('#heslo').focus(), 30); }
  $('#formHeslo').addEventListener('submit', async (e) => {
    e.preventDefault();
    const h = $('#heslo').value; if (!h) return;
    $('#hlaseniHeslo').textContent = 'Ověřuji…';
    try {
      const r = await fetch('/api/prihlaseni', { method: 'POST', headers: { 'x-heslo': h } });
      if (!r.ok) { let m = 'Přihlášení selhalo.'; try { m = (await r.json()).chyba || m; } catch {} throw new Error(m); }
      heslo = h; SS.set('pb_heslo', h); if ($('#pamatovat').checked) LS.set('pb_heslo', h); else LS.del('pb_heslo');
      $('#heslo').value = ''; $('#clonaHeslo').classList.add('skryt'); vykresliUcet();
      syncStahnout(!LS.get('pb_sync_uplna', false));
      const f = poPrihlaseni; poPrihlaseni = null; if (f) f();
    } catch (err) { $('#hlaseniHeslo').textContent = err.message; }
  });
  $('#btnZrusitHeslo').addEventListener('click', () => { $('#clonaHeslo').classList.add('skryt'); poPrihlaseni = null; });
  function odhlasit() { heslo = null; SS.del('pb_heslo'); LS.del('pb_heslo'); vykresliUcet(); }
  $('#btnUcet').addEventListener('click', () => { if (heslo) otevriNastaveni('ucet'); else chciHeslo(); });

  // ───────── seznam úloh (boční panel) ─────────
  function skupina(t) {
    const d = new Date(t), dnes = new Date(); dnes.setHours(0, 0, 0, 0);
    const rozdil = (dnes - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000;
    return rozdil <= 0 ? 'Dnes' : rozdil <= 1 ? 'Včera' : rozdil <= 7 ? 'Posledních 7 dní' : rozdil <= 31 ? 'Posledních 30 dní' : 'Starší';
  }
  function vykresliSeznam() {
    const q = $('#hledatUlohy').value.trim().toLowerCase();
    const bez = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
    const seznam = ulohy.filter((u) => u.zpravy.length).filter((u) => !q || bez(u.nazev + ' ' + (u.shrnuti || '') + ' ' + u.zpravy.map((z) => z.text).join(' ')).includes(bez(q)))
      .sort((a, b) => b.upraveno - a.upraveno);
    let h = '', posl = '';
    for (const u of seznam) {
      const s = skupina(u.upraveno);
      if (s !== posl) { h += `<h6>${s}</h6>`; posl = s; }
      h += `<div class="uloha${aktivni && aktivni.id === u.id ? ' zap' : ''}" data-id="${u.id}" title="${esc(u.nazev)}">${u.shrnuti && u.vPameti !== false ? '<i class="pamet" title="V paměti"></i>' : ''}<span>${esc(u.nazev)}</span><button class="menu" data-menu="${u.id}" aria-label="Možnosti">⋯</button></div>`;
    }
    $('#seznam').innerHTML = h || `<div class="prazdny">${q ? 'Nic nenalezeno.' : 'Zatím žádné úlohy.'}</div>`;
    $$('#seznam .uloha').forEach((el) => el.addEventListener('click', (e) => { if (e.target.closest('[data-menu]')) return; otevriUlohu(el.dataset.id); }));
    $$('#seznam [data-menu]').forEach((b) => b.addEventListener('click', (e) => { e.stopPropagation(); menuUlohy(b.dataset.menu, b); }));
    vykresliInfoVstup();
  }
  $('#hledatUlohy').addEventListener('input', vykresliSeznam);

  function menuUlohy(id, kotva) {
    zavriMenu();
    const u = ulohy.find((x) => x.id === id); if (!u) return;
    const m = document.createElement('div'); m.className = 'kontext';
    m.innerHTML = `<button data-a="prejmenovat">✎ Přejmenovat</button><button data-a="pamet">${u.vPameti === false ? '🧠 Zařadit do paměti' : '🚫 Vyřadit z paměti'}</button>${u.shrnuti ? '<button data-a="shrnuti">📝 Upravit shrnutí</button>' : ''}<button data-a="smazat" class="cervene">🗑 Smazat</button>`;
    document.body.appendChild(m);
    const r = kotva.getBoundingClientRect();
    m.style.left = Math.min(r.left, innerWidth - 200) + 'px'; m.style.top = Math.min(r.bottom + 4, innerHeight - 180) + 'px';
    m.addEventListener('click', async (e) => {
      const a = e.target.dataset.a; if (!a) return; zavriMenu();
      if (a === 'prejmenovat') { const n = prompt('Název úlohy:', u.nazev); if (n && n.trim()) { u.nazev = n.trim(); u.nazevRucne = true; await ulozUlohu(u); vykresliSeznam(); if (aktivni === u) vykresliZnacku(); } }
      if (a === 'pamet') { u.vPameti = u.vPameti === false; await ulozUlohu(u); vykresliSeznam(); toast(u.vPameti ? 'Úloha je v paměti' : 'Úloha vyřazena z paměti'); }
      if (a === 'shrnuti') otevriNastaveni('pamet', u.id);
      if (a === 'smazat') { if (!confirm(`Smazat úlohu „${u.nazev}“?`)) return; await DB.smaz('ulohy', u.id); syncFronta('ulohy', u.id, null, true); ulohy = ulohy.filter((x) => x !== u); if (aktivni === u) novaUloha(); vykresliSeznam(); }
    });
    setTimeout(() => document.addEventListener('click', zavriMenu, { once: true }), 0);
  }
  function zavriMenu() { $$('.kontext').forEach((m) => m.remove()); }

  const ulozUlohu = (u, bezSync) => { if (!bezSync) { u.upraveno = Math.max(u.upraveno || 0, Date.now()); syncFronta('ulohy', u.id, u); } return DB.uloz('ulohy', u).catch(() => toast('Úlohu se nepodařilo uložit (plné úložiště?)')); };

  function otevriUlohu(id) {
    const u = ulohy.find((x) => x.id === id); if (!u) return;
    if (rizeni) return toast('Nejdřív zastavte běžící odpověď');
    aktivni = u; prilohy = []; vykresliKarty();
    history.replaceState(null, '', '#u=' + u.id);
    document.body.classList.remove('bok-otevren');
    vykresliKonverzaci(true); vykresliSeznam(); vykresliZnacku();
  }
  function novaUloha() {
    if (rizeni) return toast('Nejdřív zastavte běžící odpověď');
    aktivni = null; history.replaceState(null, '', location.pathname);
    document.body.classList.remove('bok-otevren');
    vykresliKonverzaci(); vykresliSeznam(); vykresliZnacku();
    $('#dotaz').focus();
  }
  $('#btnNova').addEventListener('click', novaUloha);
  $('#btnBok').addEventListener('click', () => document.body.classList.toggle('bok-otevren'));
  $('#zastin').addEventListener('click', () => document.body.classList.remove('bok-otevren'));

  // ───────── paměť: hledání souvisejících úloh ─────────
  const STOP = new Set('ale ani aby jak jako jsem jsi jsou jeho jeji jejich kde kdy kter ktera ktere nebo pro proc proto pri pres tak tam ten tento tato tyto toho tom tim the and for with mam muj moje mit nam nas vas jste bych bude byl byla bylo jen jiz uz jeste take tedy pouze vsak potom pak muze muzes muzete prosim dekuji chci potrebuji udelej napis ktery jaky jaka jake co'.split(' '));
  const tokeny = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').split(/[^a-z0-9]+/).filter((t) => t.length >= 3 && !STOP.has(t)).map((t) => (t.length > 6 ? t.slice(0, 6) : t));
  const textUlohy = (u, max) => u.zpravy.map((z) => z.text).join(' ').slice(0, max);
  function souvisejici(dotaz, vyjma, pocet) {
    const docs = ulohy.filter((u) => u.id !== vyjma && u.vPameti !== false && u.zpravy.some((z) => z.role === 'assistant' && z.text));
    const q = [...new Set(tokeny(dotaz))];
    if (!docs.length || !q.length) return [];
    const df = new Map();
    const mn = docs.map((u) => { const t = new Set(tokeny(`${u.nazev} ${u.shrnuti || ''} ${textUlohy(u, 6000)}`)); t.forEach((x) => df.set(x, (df.get(x) || 0) + 1)); return t; });
    const n = docs.length, ted = Date.now();
    return docs.map((u, i) => {
      let s = 0, shod = 0;
      for (const t of q) if (mn[i].has(t)) { s += Math.log(1 + (n + 1) / df.get(t)); shod++; }
      if (ted - u.upraveno < 30 * 86400000) s *= 1.1;
      return { u, s, shod };
    }).filter((x) => x.shod >= Math.min(2, q.length)).sort((a, b) => b.s - a.s).slice(0, pocet).map((x) => x.u);
  }
  function popisUlohyDoPameti(u) {
    if (u.shrnuti) return u.shrnuti;
    const zad = u.zpravy.find((z) => z.role === 'user')?.text || '';
    const odp = [...u.zpravy].reverse().find((z) => z.role === 'assistant' && z.text)?.text || '';
    return `Zadání: ${zad.slice(0, 500)}\nOdpověď (výňatek): ${odp.slice(0, 1500)}`;
  }

  // ───────── volání API (stream) ─────────
  async function zavolej(telo, signal, priTextu) {
    const r = await fetch('/api/zprava', { method: 'POST', signal, headers: { 'content-type': 'application/json', 'x-heslo': heslo }, body: JSON.stringify(telo) });
    if (!r.ok) {
      let m = `Chyba serveru (${r.status}).`; try { m = (await r.json()).chyba || m; } catch {}
      const e = new Error(m); e.status = r.status; throw e;
    }
    const ctec = r.body.getReader(), dec = new TextDecoder();
    let buf = '', text = '', stop = null; const usage = { vstup: 0, vystup: 0 };
    for (;;) {
      const { done, value } = await ctec.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let k;
      while ((k = buf.indexOf('\n\n')) >= 0) {
        const ud = buf.slice(0, k); buf = buf.slice(k + 2);
        for (const l of ud.split('\n')) {
          if (!l.startsWith('data:')) continue;
          let d; try { d = JSON.parse(l.slice(5)); } catch { continue; }
          if (d.type === 'content_block_delta' && d.delta?.type === 'text_delta') { text += d.delta.text; if (priTextu) priTextu(text); }
          else if (d.type === 'message_start') usage.vstup = d.message?.usage?.input_tokens || 0;
          else if (d.type === 'message_delta') { usage.vystup = d.usage?.output_tokens || 0; stop = d.delta?.stop_reason; }
          else if (d.type === 'error') throw new Error(d.error?.message || 'Chyba při generování odpovědi.');
        }
      }
    }
    return { text, usage, stop };
  }

  const REVIZE_POKYN = 'REŽIM REVIZE WORDU: Uživatel přiložil dokument Word a chce ho upravit. Odpověz takto: nejdřív krátké shrnutí navržených úprav (2–5 vět). Pak PŘESNĚ JEDEN blok ```json s objektem {"zmeny":[{"puvodni":"…","novy":"…","komentar":"…"}],"komentare":[{"text":"…","komentar":"…"}]}. Pravidla: „puvodni“ a „text“ musí být DOSLOVNĚ zkopírované úseky z přiloženého dokumentu (stejná písmena, čísla i interpunkce), krátké (pár slov až jedna věta) a v dokumentu jednoznačné; každý úsek musí ležet v jednom odstavci nebo v jedné buňce tabulky. „novy“ je nové znění (prázdný řetězec = smazat). „komentar“ je volitelné zdůvodnění změny. „komentare“ jsou připomínky bez změny textu. Neměň formátování, jen text. Žádný jiný kód nepiš.';
  function systemovyPokyn(zPameti, revize) {
    const a = N.agent, poslane = soubory.filter((s) => s.poslat);
    const casti = [
      `Jsi ${a.jmeno || 'AI asistent'}, AI asistent na stránce ${N.brand.nazev || 'pushbutton'}. Dnes je ${S.datumCz()}.`,
      a.role,
      `Tón: ${TONY[a.ton] || TONY.vecny}. Odpovídej česky, pokud uživatel nepíše jinak. Bez úvodních frází typu „Jistě“.`,
      N.uzivatel.jmeno ? `Uživatel: ${N.uzivatel.jmeno}${N.uzivatel.funkce ? ', ' + N.uzivatel.funkce : ''}${N.uzivatel.firma ? ', ' + N.uzivatel.firma : ''}.` : '',
      a.oMne ? `Kontext o uživateli: ${a.oMne}` : '',
      N.brand.popis ? `Podklady ke značce (pro texty a komunikaci za značku): ${N.brand.popis}` : '',
      poslane.length ? `Ke zprávě jsou přiložené soubory k brandingu (${poslane.map((s) => s.nazev).join(', ')}) – jsou to podklady ke značce, ne předmět dotazu.` : '',
      N.jenText && !revize ? 'Odpovídej VÝHRADNĚ textem a tabulkami: odstavce, nadpisy (##), odrážky, číslované seznamy, tučné zvýraznění a tabulky v Markdownu. Nikdy nepiš programový kód, bloky kódu (```), HTML, LaTeX, obrázky, grafy ani diagramy. Data patří do tabulky; buňky drž krátké, bez zalomení řádků, jednotky dej do záhlaví sloupce.' : 'Piš v Markdownu.',
      { strucna: 'Odpovídej stručně.', standard: '', podrobna: 'Odpovídej podrobně a vyčerpávajícím způsobem.' }[N.delka] || '',
      N.pamet.trvale ? `Trvalé poznámky uživatele (vždy platí):\n${N.pamet.trvale}` : '',
      N.agent.preset === 'tz' && N.vzorPosilat && vzory.docx?.text ? `VZOROVÝ DOKUMENT „${vzory.docx.nazev}“ – ukázka stylu, struktury, číslování a míry detailu. Drž se jeho formy; obsah přebírej jen tam, kde se k nové akci hodí (obecné podmínky, BOZP, fakturace apod.):\n<vzor>\n${vzory.docx.text.slice(0, 16000)}\n</vzor>` : '',
      revize ? REVIZE_POKYN : '',
    ];
    if (zPameti.length) {
      let p = 'Z PAMĚTI – dřívější úlohy uživatele, které mohou souviset s aktuálním dotazem. Pokud souvisí, navaž na ně (čísla, rozhodnutí, postupy) a krátce zmiň, ze které úlohy čerpáš (podle názvu). Pokud nesouvisí, ignoruj je. Neuváděj je jako ověřená fakta o světě – jsou to poznámky z dřívější práce.\n';
      for (const u of zPameti) p += `\n### Úloha „${u.nazev}“ (${datum(u.upraveno)})\n${popisUlohyDoPameti(u).slice(0, 3500)}\n`;
      casti.push(p.slice(0, 16000));
    }
    return casti.filter(Boolean).join('\n\n');
  }

  function zpravyProApi(u) {
    const out = [];
    for (const z of u.zpravy) {
      if (z.role === 'user') out.push({ role: 'user', content: [...(z.prilohy || []).map((p) => p.blok).filter(Boolean), { type: 'text', text: z.text || 'Zpracuj přiložené podklady.' }] });
      else if (z.text) out.push({ role: 'assistant', content: z.text });
    }
    const brand = soubory.filter((s) => s.poslat && s.blok).map((s) => s.blok);
    if (brand.length && out.length) out[out.length - 1].content.unshift(...brand);
    return out;
  }

  // ───────── odeslání ─────────
  async function odeslat(textVstup) {
    if (rizeni) { rizeni.abort(); return; }
    const text = String(textVstup ?? $('#dotaz').value).trim();
    if (!text && !prilohy.length) { $('#dotaz').focus(); return; }
    if (prilohy.some((p) => p.prace)) return toast('Počkejte, soubory se ještě zpracovávají');
    if (!heslo) return chciHeslo(() => odeslat(text));

    if (!aktivni) {
      aktivni = { id: noveId(), nazev: (text || prilohy[0]?.nazev || 'Nová úloha').replace(/\s+/g, ' ').slice(0, 60), vytvoreno: Date.now(), upraveno: Date.now(), zpravy: [], shrnuti: '', vPameti: true };
      ulohy.push(aktivni); history.replaceState(null, '', '#u=' + aktivni.id);
    }
    const u = aktivni;
    const odeslane = prilohy.map(({ nazev, druh, blok, nahled, velikost, puvodni }) => ({ nazev, druh, blok, nahled, velikost, puvodni }));
    const revize = odeslane.some((p) => p.puvodni) && $('#revizeChk').checked;
    u.zpravy.push({ role: 'user', text, prilohy: odeslane, cas: Date.now() });
    const zPameti = N.pamet.pouzivat ? souvisejici(`${u.nazev} ${text}`, u.id, N.pamet.pocet) : [];
    const odp = { role: 'assistant', text: '', model: N.model, cas: Date.now(), zPameti: zPameti.map((x) => ({ id: x.id, nazev: x.nazev })), bezi: true, revize };
    u.zpravy.push(odp);
    u.upraveno = Date.now();
    prilohy = []; vykresliKarty(); $('#dotaz').value = ''; autoVyska();
    vykresliKonverzaci(true); vykresliSeznam(); vykresliZnacku();

    const telo = { model: N.model, system: systemovyPokyn(zPameti, revize), messages: zpravyProApi({ zpravy: u.zpravy.slice(0, -1) }), max_tokens: { strucna: 3000, standard: 8000, podrobna: 16000 }[N.delka] || 8000 };
    if (JSON.stringify(telo).length > 28 * 1048576) {
      u.zpravy.splice(-2, 2); $('#dotaz').value = text; vykresliKonverzaci();
      return toast('Přílohy v této úloze jsou dohromady příliš velké – založte novou úlohu');
    }
    rizeni = new AbortController(); nastavOdesilani(true);
    try {
      const v = await zavolej(telo, rizeni.signal, (t) => { odp.text = t; obnovPosledni(); });
      odp.usage = v.usage; odp.stop = v.stop;
    } catch (e) {
      if (e.status === 401) { odhlasit(); }
      odp.chyba = e.name === 'AbortError' ? (odp.text ? 'Přerušeno.' : '') : e.message;
    }
    odp.bezi = false; rizeni = null; nastavOdesilani(false);
    if (!odp.text) {
      u.zpravy.splice(-2, 2);
      if (!$('#dotaz').value) $('#dotaz').value = text;
      prilohy = odeslane.concat(prilohy); vykresliKarty(); autoVyska();
      if (odp.chyba) toast(odp.chyba);
      if (!u.zpravy.length) { ulohy = ulohy.filter((x) => x !== u); aktivni = null; history.replaceState(null, '', location.pathname); }
      else await ulozUlohu(u);
      vykresliKonverzaci(); vykresliSeznam();
      if (!heslo) chciHeslo();
      return;
    }
    u.upraveno = Date.now();
    await ulozUlohu(u);
    vykresliKonverzaci(); vykresliSeznam();
    if (N.pamet.shrnovat) shrnout(u);
  }

  // Shrnutí úlohy do paměti (model Haiku)
  async function shrnout(u) {
    if (!heslo) return;
    const prepis = u.zpravy.map((z) => `${z.role === 'user' ? 'UŽIVATEL' : 'AI'}: ${z.text}${z.prilohy?.length ? `\n[přílohy: ${z.prilohy.map((p) => p.nazev).join(', ')}]` : ''}`).join('\n\n');
    const zkr = prepis.length > 24000 ? prepis.slice(0, 8000) + '\n…\n' + prepis.slice(-16000) : prepis;
    try {
      const v = await zavolej({
        model: 'claude-haiku-5-5', max_tokens: 700,
        system: 'Jsi archivář pracovních úloh. Z přepisu konverzace vytvoř stručný záznam do paměti, aby se k úloze dalo později vrátit a navázat na ni. Piš česky, věcně, bez úvodu. Formát přesně:\nNÁZEV: krátký výstižný název úlohy (max 60 znaků)\nSHRNUTÍ:\n- Zadání: …\n- Řešení / výsledek: …\n- Klíčová data: konkrétní čísla, rozměry, ceny, normy, adresy, termíny, jména objektů\n- Rozhodnutí a otevřené body: …\nShrnutí max 12 řádků.',
        messages: [{ role: 'user', content: zkr }],
      });
      const m = v.text.match(/NÁZEV:\s*(.+)/i), s = v.text.match(/SHRNUTÍ:\s*([\s\S]+)/i);
      if (s) u.shrnuti = s[1].trim();
      else if (v.text.trim()) u.shrnuti = v.text.trim();
      if (m && !u.nazevRucne) u.nazev = m[1].trim().replace(/^["„]|["“]$/g, '').slice(0, 70);
      u.shrnutoPo = u.zpravy.length;
      await ulozUlohu(u); vykresliSeznam(); if (aktivni === u) vykresliZnacku();
    } catch { /* shrnutí je jen bonus – chyba nevadí */ }
  }

  // ───────── vykreslení konverzace ─────────
  const cistaBunka = (t) => S.prostyText(String(t ?? '')).trim();
  function naCsv(rows) {
    const n = Math.max(...rows.map((r) => r.length));
    return rows.map((r) => Array.from({ length: n }, (_, i) => { const c = cistaBunka(r[i]); return /[;"\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(';')).join('\r\n');
  }
  let tabulkyCsv = [];
  function blokyHtml(md) {
    let h = '', davka = [];
    const vyprazdni = () => { if (davka.length) { h += S.htmlBloky(davka); davka = []; } };
    for (const b of S.parseMd(md)) {
      if (b.t === 'code' && N.jenText) { davka.push({ t: 'p', text: b.text }); continue; }
      if (b.t !== 'table') { davka.push(b); continue; }
      vyprazdni();
      const id = tabulkyCsv.push(naCsv(b.rows)) - 1;
      const nastroje = `<div class="tab-nastroje"><button data-csv-stahni="${id}">⬇ Stáhnout CSV</button><button data-csv-kopie="${id}">⧉ Kopírovat ${N.tabulky === 'csv' ? 'CSV' : 'tabulku'}</button></div>`;
      h += (N.tabulky === 'csv' ? `<pre class="csv">${esc(tabulkyCsv[id])}</pre>` : S.htmlBloky([b])) + nastroje;
    }
    vyprazdni();
    return h;
  }

  function zpravaHtml(z, i, u) {
    if (z.role === 'user') {
      return `<div class="zprava ja">${z.prilohy?.length ? `<div class="prilohy">${z.prilohy.map((p) => `<span class="priloha">📎 ${esc(p.nazev)}</span>`).join('')}</div>` : ''}${z.text ? `<div class="bublina">${esc(z.text)}</div>` : ''}</div>`;
    }
    const posledni = i === u.zpravy.length - 1;
    const rv = rozeberRevizi(z.text);
    const rozp = !z.bezi && z.text && !rv ? Dk.tabulkyZMd(z.text).filter((t) => Dk.jeRozpocet(t.rows)).length : 0;
    const pamet = z.zPameti?.length ? `<div class="z-pameti">🧠 Čerpá z paměti: ${z.zPameti.map((p) => `<button data-otevri="${p.id}" title="Otevřít úlohu">${esc(ulohy.find((x) => x.id === p.id)?.nazev || p.nazev)}</button>`).join('')}</div>` : '';
    const telo = rv ? `<div class="text${z.bezi ? ' kurzor' : ''}">${blokyHtml(rv.souhrn)}</div>${revizeHtml(rv, z.bezi)}`
      : z.text ? `<div class="text${z.bezi ? ' kurzor' : ''}">${blokyHtml(z.text)}</div>` : (z.bezi ? '<div class="premysli">Přemýšlím…</div>' : '');
    const chyba = z.chyba ? `<div class="chyba">${esc(z.chyba)}</div>` : '';
    const meta = [MODELY[z.model] || '', z.usage ? `${z.usage.vstup} → ${z.usage.vystup} tok.` : '', z.stop === 'max_tokens' ? 'useknuto – napište „pokračuj“' : ''].filter(Boolean).join(' · ');
    const akce = !z.bezi && z.text ? `<div class="akce">${rv && rv.ok ? `<button class="hl" data-revize="${i}">⬇ Word se sledovanými změnami</button>` : ''}${rozp ? `<button class="hl" data-excel="${i}">⬇ Excel rozpočet</button><button data-slepy="${i}">⬇ Slepý rozpočet</button>` : ''}<button data-kopie="${i}">⧉ Kopírovat</button>${rv ? '' : `<button data-word="${i}">⬇ Word</button>`}${posledni ? `<button data-znovu="${i}">↻ Znovu</button>` : ''}<span class="meta">${esc(meta)}</span></div>` : '';
    return `<div class="zprava ai" id="zpr${i}"><div class="hlava"><span class="ikona"></span><b>${esc(N.agent.jmeno || 'AI')}</b></div>${pamet}${telo}${chyba}${akce}</div>`;
  }

  function uvodHtml() {
    const navrhy = ['Připrav technickou zprávu na opravu…', 'Sestav položkový rozpočet na…', 'Shrň přiložený dokument', 'Napiš e-mail dodavateli ohledně…', 'Navaž na moji poslední úlohu'];
    const vPameti = ulohy.filter((u) => u.shrnuti && u.vPameti !== false).length;
    return `<div class="uvod"><div class="logo">${znackaHtml()}</div><div class="podtitul">${esc(N.brand.podtitul || '')}</div>
      <div class="navrhy">${navrhy.map((n) => `<button data-navrh="${esc(n)}">${esc(n)}</button>`).join('')}</div>
      <div class="pamet-info">${N.pamet.pouzivat ? (vPameti ? `🧠 V paměti je ${vPameti} ${vPameti === 1 ? 'vyřešená úloha' : vPameti <= 4 ? 'vyřešené úlohy' : 'vyřešených úloh'} – AI si k novému zadání sama najde ty související.` : '🧠 Paměť je zapnutá – každá vyřešená úloha se uloží a AI z ní bude příště čerpat.') : 'Paměť je vypnutá (Nastavení → Paměť).'}</div></div>`;
  }

  function vykresliKonverzaci(dolu) {
    const k = $('#konverzace');
    tabulkyCsv = [];
    if (!aktivni || !aktivni.zpravy.length) {
      k.innerHTML = uvodHtml();
      $$('[data-navrh]').forEach((b) => b.addEventListener('click', () => {
        const t = b.dataset.navrh;
        if (t.startsWith('Navaž')) { const p = [...ulohy].filter((x) => x.zpravy.length).sort((a, c) => c.upraveno - a.upraveno)[0]; $('#dotaz').value = p ? `Navaž na úlohu „${p.nazev}“: ` : ''; }
        else $('#dotaz').value = t.replace(/…$/, ' ');
        autoVyska(); $('#dotaz').focus();
      }));
      return;
    }
    const u = aktivni;
    k.innerHTML = `<div class="sloupec">${u.zpravy.map((z, i) => zpravaHtml(z, i, u)).join('')}</div>`;
    navazObsluhu(k, u);
    if (dolu) k.scrollTop = k.scrollHeight;
  }
  let ramec = 0;
  function obnovPosledni() {
    if (ramec) return;
    ramec = requestAnimationFrame(() => {
      ramec = 0; if (!aktivni) return;
      const k = $('#konverzace'), i = aktivni.zpravy.length - 1, el = document.getElementById('zpr' + i);
      const dole = k.scrollHeight - k.scrollTop - k.clientHeight < 120;
      tabulkyCsv = [];
      if (el) { el.outerHTML = zpravaHtml(aktivni.zpravy[i], i, aktivni); navazObsluhu(k, aktivni); } else vykresliKonverzaci();
      if (dole) k.scrollTop = k.scrollHeight;
    });
  }
  function navazObsluhu(k, u) {
    k.querySelectorAll('[data-otevri]').forEach((b) => { b.onclick = () => otevriUlohu(b.dataset.otevri); });
    k.querySelectorAll('[data-kopie]').forEach((b) => { b.onclick = async () => { try { await navigator.clipboard.writeText(u.zpravy[+b.dataset.kopie].text); toast('Zkopírováno'); } catch { toast('Kopírování se nepodařilo'); } }; });
    k.querySelectorAll('[data-word]').forEach((b) => { b.onclick = () => doWordu(u, u.zpravy[+b.dataset.word]); });
    k.querySelectorAll('[data-revize]').forEach((b) => { b.onclick = () => wordRevize(u, +b.dataset.revize); });
    k.querySelectorAll('[data-excel]').forEach((b) => { b.onclick = () => doExcelu(u, u.zpravy[+b.dataset.excel], false); });
    k.querySelectorAll('[data-slepy]').forEach((b) => { b.onclick = () => doExcelu(u, u.zpravy[+b.dataset.slepy], true); });
    k.querySelectorAll('[data-znovu]').forEach((b) => { b.onclick = () => znovu(u); });
    k.querySelectorAll('[data-csv-stahni]').forEach((b) => { b.onclick = () => {
      const blob = new Blob(['﻿' + tabulkyCsv[+b.dataset.csvStahni]], { type: 'text/csv;charset=utf-8' });
      stahni(blob, nazevSouboru(u.nazev, 'csv'));
    }; });
    k.querySelectorAll('[data-csv-kopie]').forEach((b) => { b.onclick = async () => {
      const csv = tabulkyCsv[+b.dataset.csvKopie];
      const t = N.tabulky === 'csv' ? csv : csv.split('\r\n').map((r) => r.replace(/;/g, '\t')).join('\n');
      try { await navigator.clipboard.writeText(t); toast(N.tabulky === 'csv' ? 'CSV zkopírováno' : 'Tabulka zkopírována – vložte ji do Excelu'); } catch { toast('Kopírování se nepodařilo'); }
    }; });
  }
  const nazevSouboru = (n, pr) => (String(n || 'pushbutton').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_').replace(/_+/g, '_').replace(/^_|_$/g, '').slice(0, 60) || 'pushbutton') + '.' + pr;
  function stahni(blob, jm) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = jm; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
  async function doWordu(u, z) {
    const d = S.dokument(z.text);
    let podtitul = '';
    if (d.bloky[0]?.t === 'p' && /^\*[^*].*[^*]\*$/.test(d.bloky[0].text.trim())) podtitul = d.bloky.shift().text.trim().slice(1, -1);
    const nazev = d.nazev || u.nazev;
    try {
      let blob;
      if (N.sablona === 'vzor' && vzory.docx) {
        blob = await Dk.docxZeVzoru({ druh: 'Technická zpráva', nazev, kratkyNazev: nazev.length > 45 ? nazev.slice(0, 44) + '…' : nazev, podtitul, jmeno: N.uzivatel.jmeno || 'Petr Nepomucký', funkce: N.uzivatel.funkce, firma: N.uzivatel.firma, bloky: d.bloky, textCely: z.text }, vzory.docx.data);
      } else {
        if (N.sablona === 'vzor') toast('Vzor technické zprávy není nahraný – použita šablona PS');
        blob = S.docxVestaveny({ sablona: N.sablona === 'neutral' ? 'neutral' : 'ps', druh: 'Dokument', nazev, lokalita: '', jmeno: N.uzivatel.jmeno, funkce: N.uzivatel.funkce, firma: N.uzivatel.firma, podpis: false, bloky: d.bloky });
      }
      stahni(blob, nazevSouboru(nazev, 'docx')); toast('Dokument Word stažen');
    } catch (e) { toast('Export do Wordu selhal: ' + e.message); }
  }
  function doExcelu(u, z, slepy) {
    const tab = Dk.tabulkyZMd(z.text).filter((t) => Dk.jeRozpocet(t.rows));
    if (!tab.length) return toast('V odpovědi není tabulka rozpočtu');
    const nazev = S.dokument(z.text).nazev || u.nazev;
    const blob = Dk.xlsxRozpocet(tab, { nazev, slepy, jmeno: N.uzivatel.jmeno || 'Petr Nepomucký', funkce: N.uzivatel.funkce, firma: (N.uzivatel.firma || 'Pražské služby a.s.').toUpperCase().replace('A.S.', 'a.s.') });
    stahni(blob, (slepy ? 'Slepy_rozpocet_' : 'Rozpocet_') + nazevSouboru(nazev, 'xlsx')); toast(slepy ? 'Slepý rozpočet stažen' : 'Rozpočet se vzorci stažen');
  }
  // revize: JSON blok v odpovědi
  function rozeberRevizi(text) {
    const m = String(text || '').match(/```json\s*([\s\S]*?)(```|$)/);
    if (!m) return null;
    const souhrn = text.slice(0, m.index).trim() + '\n' + text.slice(m.index + m[0].length).trim();
    let data = null; try { data = JSON.parse(m[1]); } catch {}
    return { souhrn: souhrn.trim(), ok: !!data && (Array.isArray(data.zmeny) || Array.isArray(data.komentare)), zmeny: data?.zmeny || [], komentare: data?.komentare || [], rozepsano: !m[2] };
  }
  function revizeHtml(rv, bezi) {
    if (!rv.ok) return bezi ? '<div class="revize-box">Připravuji změny…</div>' : '<div class="chyba">Změny se nepodařilo načíst – zkuste „Znovu“.</div>';
    return `<div class="revize-box"><b>Návrh úprav: ${rv.zmeny.length} ${rv.zmeny.length === 1 ? 'změna' : rv.zmeny.length < 5 ? 'změny' : 'změn'}, ${rv.komentare.length} ${rv.komentare.length === 1 ? 'komentář' : rv.komentare.length < 5 ? 'komentáře' : 'komentářů'}</b><ol>${rv.zmeny.map((z) => `<li><del>${esc(z.puvodni)}</del> → ${z.novy ? `<ins>${esc(z.novy)}</ins>` : '<i>smazat</i>'}${z.komentar ? ` <span class="kom">– ${esc(z.komentar)}</span>` : ''}</li>`).join('')}${rv.komentare.map((k) => `<li>💬 „${esc(k.text)}“ <span class="kom">– ${esc(k.komentar)}</span></li>`).join('')}</ol></div>`;
  }
  async function wordRevize(u, i) {
    const rv = rozeberRevizi(u.zpravy[i].text); if (!rv?.ok) return;
    let zdroj = null;
    for (let k = i - 1; k >= 0 && !zdroj; k--) zdroj = (u.zpravy[k].prilohy || []).filter((p) => p.puvodni).pop() || null;
    if (!zdroj) return toast('Původní Word není v tomto zařízení k dispozici – přiložte ho znovu');
    try {
      const v = await Dk.revizeDocx(zdroj.puvodni, rv.zmeny, rv.komentare, N.uzivatel.jmeno || 'Petr Nepomucký');
      stahni(v.blob, zdroj.nazev.replace(/\.docx$/i, '') + ' - revize.docx');
      const tvar = (n) => (n === 1 ? 'úprava' : n >= 2 && n <= 4 ? 'úpravy' : 'úprav');
      toast(v.nenalezeno.length ? `Staženo – ${v.provedeno} ${tvar(v.provedeno)}, ${v.nenalezeno.length} se v textu nenašlo` : `Staženo – ${v.provedeno} ${tvar(v.provedeno)} se sledovanými změnami`);
    } catch (e) { toast('Revize selhala: ' + e.message); }
  }
  async function znovu(u) {
    if (rizeni) return;
    const i = u.zpravy.length - 1; if (u.zpravy[i]?.role !== 'assistant') return;
    const zad = u.zpravy[i - 1];
    u.zpravy.splice(i - 1, 2);
    prilohy = (zad.prilohy || []).map((p) => ({ ...p, id: noveId() }));
    await odeslat(zad.text);
  }

  function nastavOdesilani(bezi) {
    const b = $('#btnOdeslat');
    b.classList.toggle('stop', bezi);
    b.title = bezi ? 'Zastavit' : 'Odeslat (Enter)';
    b.innerHTML = bezi ? '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="7" y="7" width="10" height="10" rx="1.5"/></svg>' : '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M4 12l1.41 1.41L11 7.83V20h2V7.83l5.58 5.59L20 12l-8-8-8 8z"/></svg>';
  }

  // ───────── vstupní pole a přílohy ─────────
  const dotaz = $('#dotaz');
  function autoVyska() { dotaz.style.height = 'auto'; dotaz.style.height = Math.min(dotaz.scrollHeight, 220) + 'px'; }
  dotaz.addEventListener('input', autoVyska);
  const dotyk = matchMedia('(hover:none)').matches;
  dotaz.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && !dotyk && !e.isComposing) { e.preventDefault(); odeslat(); } });
  $('#formVstup').addEventListener('submit', (e) => { e.preventDefault(); odeslat(); });
  $('#vyberModel').addEventListener('change', (e) => { N.model = e.target.value; ulozN(); });
  $('#btnPriloha').addEventListener('click', () => $('#soubor').click());
  $('#soubor').addEventListener('change', (e) => { pridejPrilohy([...e.target.files]); e.target.value = ''; });
  document.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length && !$('#clonaNastaveni:not(.skryt)')) { e.preventDefault(); pridejPrilohy(f); } });
  const hlavni = $('#hlavni'); let pretah = null;
  hlavni.addEventListener('dragover', (e) => { if (!e.dataTransfer?.types?.includes('Files')) return; e.preventDefault(); if (!pretah) { pretah = document.createElement('div'); pretah.className = 'pretahni'; pretah.textContent = 'Pusťte soubory sem'; hlavni.appendChild(pretah); } });
  hlavni.addEventListener('dragleave', (e) => { if (!hlavni.contains(e.relatedTarget) && pretah) { pretah.remove(); pretah = null; } });
  hlavni.addEventListener('drop', (e) => { if (pretah) { pretah.remove(); pretah = null; } if (e.dataTransfer?.files?.length) { e.preventDefault(); pridejPrilohy([...e.dataTransfer.files]); } });

  const pripona = (n) => (n.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
  const velikost = (b) => b > 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' kB';
  const dataUrl = (f) => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(new Error('Soubor nelze přečíst.')); r.readAsDataURL(f); });
  async function zmensiObrazek(f, max = 1600, typ = 'image/jpeg') {
    const url = URL.createObjectURL(f);
    try {
      const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Obrázek nelze otevřít (HEIC uložte jako JPG).')); i.src = url; });
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d'); if (typ === 'image/jpeg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
      g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL(typ, 0.85);
    } finally { URL.revokeObjectURL(url); }
  }
  const W = 'http://schemas.openxmlformats.org/wordprocessingml/2006/main';
  async function docxText(buf) {
    const zip = await S.rozbalZip(buf); const xml = await zip.text('word/document.xml');
    if (!xml) throw new Error('Soubor není dokument Word.');
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    const out = [];
    const pt = (p) => [...p.getElementsByTagNameNS(W, '*')].map((el) => (el.localName === 't' ? el.textContent : el.localName === 'tab' ? '\t' : el.localName === 'br' ? '\n' : '')).join('');
    const projdi = (el) => { for (const c of el.children) { if (c.localName === 'p') out.push(pt(c)); else if (c.localName === 'tbl') { for (const tr of c.children) if (tr.localName === 'tr') out.push('| ' + [...tr.children].filter((x) => x.localName === 'tc').map((tc) => [...tc.getElementsByTagNameNS(W, 'p')].map(pt).join(' ').trim()).join(' | ') + ' |'); out.push(''); } else projdi(c); } };
    projdi(doc.getElementsByTagNameNS(W, 'body')[0] || doc.documentElement);
    return out.join('\n').replace(/\n{3,}/g, '\n\n').trim();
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
  async function zpracujSoubor(f) {
    const p = pripona(f.name), typ = f.type || '';
    if (p === 'pdf' || typ === 'application/pdf') {
      if (f.size > 25 * 1048576) throw new Error('PDF je větší než 25 MB.');
      const d = await dataUrl(f); return { druh: 'PDF', blok: { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: d.split(',')[1] }, title: f.name } };
    }
    if (typ.startsWith('image/') || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif'].includes(p)) {
      const d = await zmensiObrazek(f, 2000); return { druh: 'FOTO', nahled: d, velikost: Math.round(d.length * 0.75), blok: { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: d.split(',')[1] } } };
    }
    let text;
    let puvodni;
    if (p === 'docx') { const buf = await f.arrayBuffer(); text = await docxText(buf); puvodni = (await dataUrl(f)).split(',')[1]; }
    else if (p === 'xlsx') text = await xlsxText(await f.arrayBuffer());
    else if (['txt', 'csv', 'md', 'json', 'xml', 'html', 'htm', 'eml', 'log', 'tsv'].includes(p) || typ.startsWith('text/')) text = await f.text();
    else if (p === 'doc' || p === 'xls') throw new Error(`Starý formát .${p} – uložte ho jako .${p}x.`);
    else throw new Error(`Typ .${p || '?'} zatím neumím.`);
    if (!text.trim()) throw new Error('Soubor neobsahuje text.');
    return { druh: p.toUpperCase().slice(0, 4), puvodni, blok: { type: 'document', source: { type: 'text', media_type: 'text/plain', data: text.slice(0, 600000) }, title: f.name } };
  }
  async function pridejPrilohy(seznam) {
    for (const f of seznam) {
      const pol = { id: noveId(), nazev: f.name || 'obrázek.png', velikost: f.size, druh: pripona(f.name || '').toUpperCase() || '…', prace: true };
      prilohy.push(pol); vykresliKarty();
      try { Object.assign(pol, await zpracujSoubor(f)); }
      catch (e) { prilohy = prilohy.filter((x) => x !== pol); toast(`${pol.nazev}: ${e.message}`); }
      pol.prace = false; vykresliKarty();
    }
  }
  function vykresliKarty() {
    $('#karty').innerHTML = prilohy.map((p) => `<div class="karta${p.prace ? ' prace' : ''}" data-id="${p.id}"><div class="ik">${p.nahled ? `<img src="${p.nahled}" alt="">` : esc(p.druh)}</div><span title="${esc(p.nazev)}">${esc(p.nazev)} · ${p.prace ? 'zpracovávám…' : velikost(p.velikost || 0)}</span><button aria-label="Odebrat">×</button></div>`).join('');
    $('#revizeLbl').classList.toggle('skryt', !prilohy.some((p) => p.puvodni));
    $$('#karty .karta button').forEach((b) => { b.onclick = () => { prilohy = prilohy.filter((x) => x.id !== b.parentElement.dataset.id); vykresliKarty(); }; });
  }

  // ───────── branding: soubory a logo ─────────
  async function pridejBrand(files) {
    for (const f of files) {
      try {
        const s = await zpracujSoubor(f);
        const z = { id: 'b_' + noveId(), druh: 'brand', typ: s.druh, nazev: f.name, velikost: s.velikost || f.size, poslat: true, blok: s.blok, nahled: s.nahled };
        if (z.blok.type === 'document' && z.blok.source.type === 'text') z.blok.source.data = z.blok.source.data.slice(0, 300000);
        z.upraveno = Date.now(); await DB.uloz('soubory', z); syncFronta('soubory', z.id, z); soubory.push(z);
      } catch (e) { toast(`${f.name}: ${e.message}`); }
    }
    vykresliBrandSoubory(); vykresliInfoVstup();
  }
  function vykresliBrandSoubory() {
    const el = $('#seznamBrand');
    el.innerHTML = soubory.map((s) => `<div class="soubor" data-id="${s.id}"><div class="typ">${s.nahled ? `<img src="${s.nahled}" alt="">` : esc(s.typ)}</div><div class="jm"><b title="${esc(s.nazev)}">${esc(s.nazev)}</b><small>${velikost(s.velikost)}</small></div><label><input type="checkbox" data-poslat ${s.poslat ? 'checked' : ''}> Posílat AI</label><button class="smaz" aria-label="Odebrat">×</button></div>`).join('') || '<small style="margin:0">Zatím žádné soubory.</small>';
    el.querySelectorAll('.soubor').forEach((r) => {
      const s = soubory.find((x) => x.id === r.dataset.id);
      r.querySelector('[data-poslat]').onchange = async (e) => { s.poslat = e.target.checked; s.upraveno = Date.now(); await DB.uloz('soubory', s); syncFronta('soubory', s.id, s); vykresliInfoVstup(); };
      r.querySelector('.smaz').onclick = async () => { await DB.smaz('soubory', s.id); syncFronta('soubory', s.id, null, true); soubory = soubory.filter((x) => x !== s); vykresliBrandSoubory(); vykresliInfoVstup(); };
    });
  }
  const up = $('#uploadBrand');
  up.addEventListener('click', () => $('#souborBrand').click());
  up.addEventListener('dragover', (e) => { e.preventDefault(); up.classList.add('nad'); });
  up.addEventListener('dragleave', () => up.classList.remove('nad'));
  up.addEventListener('drop', (e) => { e.preventDefault(); e.stopPropagation(); up.classList.remove('nad'); pridejBrand([...e.dataTransfer.files]); });
  $('#souborBrand').addEventListener('change', (e) => { pridejBrand([...e.target.files]); e.target.value = ''; });
  function vykresliLogoNahled() { $('#bLogoNahled').innerHTML = logo ? `<img src="${logo}" alt="">` : `<div class="logo" style="transform:scale(.36)">${slovniZnacka($('#bNazev').value || N.brand.nazev)}</div>`; }
  $('#btnLogo').addEventListener('click', () => $('#souborLogo').click());
  $('#souborLogo').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try { logo = f.type === 'image/svg+xml' ? await dataUrl(f) : await zmensiObrazek(f, 800, 'image/png'); const lg = { id: 'logo', druh: 'logo', data: logo, upraveno: Date.now() }; await DB.uloz('soubory', lg); syncFronta('soubory', 'logo', lg); vykresliLogoNahled(); vykresliZnacku(); if (!aktivni) vykresliKonverzaci(); }
    catch (err) { toast(err.message); }
  });
  $('#btnLogoSmaz').addEventListener('click', async () => { logo = null; await DB.smaz('soubory', 'logo'); syncFronta('soubory', 'logo', null, true); vykresliLogoNahled(); vykresliZnacku(); if (!aktivni) vykresliKonverzaci(); });

  // ───────── nastavení ─────────
  function prepniSekci(id) {
    $$('#nastaveniMenu button').forEach((b) => b.classList.toggle('zap', b.dataset.sekce === id));
    $$('.okno .sekce').forEach((s) => s.classList.toggle('skryt', s.dataset.sekce !== id));
  }
  $$('#nastaveniMenu button').forEach((b) => b.addEventListener('click', () => prepniSekci(b.dataset.sekce)));
  const radio = (j, h) => { const r = document.querySelector(`input[name="${j}"][value="${h}"]`); if (r) r.checked = true; };
  const radioH = (j) => document.querySelector(`input[name="${j}"]:checked`)?.value;
  $('#predvolbyAgent').innerHTML = Object.entries(AGENTI).map(([k, a]) => `<button data-agent="${k}">${esc(a.nazev)}</button>`).join('');
  let presetEdit = 'obecny';
  $$('[data-agent]').forEach((b) => b.addEventListener('click', () => { const a = AGENTI[b.dataset.agent]; presetEdit = b.dataset.agent; $('#aJmeno').value = a.jmeno; $('#aRole').value = a.role; radio('ton', a.ton); if (presetEdit === 'tz' && vzory.docx) radio('sablona', 'vzor'); $$('[data-agent]').forEach((x) => x.style.fontWeight = x === b ? 'bold' : ''); }));
  function vykresliVzory() {
    $('#seznamVzoru').innerHTML = ['docx', 'xlsx'].map((k) => vzory[k] ? `<div class="soubor"><div class="typ">${k.toUpperCase()}</div><div class="jm"><b title="${esc(vzory[k].nazev)}">${esc(vzory[k].nazev)}</b><small>${velikost(vzory[k].velikost || 0)} · ${new Date(vzory[k].upraveno || 0).toLocaleDateString('cs-CZ')}</small></div><button class="smaz" data-smaz-vzor="${k}" aria-label="Odebrat">×</button></div>` : '').join('') || '<small style="margin:0">Zatím žádný vzor.</small>';
    $$('[data-smaz-vzor]').forEach((b) => { b.onclick = async () => { const k = b.dataset.smazVzor; await DB.smaz('soubory', 'vzor-' + k); syncFronta('soubory', 'vzor-' + k, null, true); vzory[k] = null; vykresliVzory(); }; });
  }
  async function nahrajVzor(f, k) {
    if (!f) return;
    try {
      const data = (await dataUrl(f)).split(',')[1];
      const z = { id: 'vzor-' + k, druh: 'vzor', typ: k.toUpperCase(), nazev: f.name, velikost: f.size, data, upraveno: Date.now() };
      if (k === 'docx') z.text = await Dk.textDocx(data);
      await DB.uloz('soubory', z); syncFronta('soubory', z.id, z); vzory[k] = z; vykresliVzory(); toast('Vzor uložen');
      if (k === 'docx') radio('sablona', 'vzor');
    } catch (e) { toast('Vzor nelze načíst: ' + e.message); }
  }
  $('#btnVzorDocx').addEventListener('click', () => $('#souborVzorDocx').click());
  $('#btnVzorXlsx').addEventListener('click', () => $('#souborVzorXlsx').click());
  $('#souborVzorDocx').addEventListener('change', (e) => { nahrajVzor(e.target.files[0], 'docx'); e.target.value = ''; });
  $('#souborVzorXlsx').addEventListener('change', (e) => { nahrajVzor(e.target.files[0], 'xlsx'); e.target.value = ''; });

  let odkazyEdit = [];
  function vykresliOdkazyEdit() {
    $('#editOdkazy').innerHTML = odkazyEdit.map((o, i) => `<div class="radek"><input type="text" data-i="${i}" data-k="n" value="${esc(o.n)}" placeholder="Název"><input type="text" data-i="${i}" data-k="u" value="${esc(o.u)}" placeholder="https://…"><button data-nahoru="${i}">↑</button><button data-dolu="${i}">↓</button><button data-pryc="${i}">×</button></div>`).join('');
    $$('#editOdkazy input').forEach((inp) => inp.addEventListener('input', () => { odkazyEdit[+inp.dataset.i][inp.dataset.k] = inp.value; }));
    $$('[data-nahoru]').forEach((b) => { b.onclick = () => { const i = +b.dataset.nahoru; if (i > 0) { [odkazyEdit[i - 1], odkazyEdit[i]] = [odkazyEdit[i], odkazyEdit[i - 1]]; vykresliOdkazyEdit(); } }; });
    $$('[data-dolu]').forEach((b) => { b.onclick = () => { const i = +b.dataset.dolu; if (i < odkazyEdit.length - 1) { [odkazyEdit[i + 1], odkazyEdit[i]] = [odkazyEdit[i], odkazyEdit[i + 1]]; vykresliOdkazyEdit(); } }; });
    $$('[data-pryc]').forEach((b) => { b.onclick = () => { odkazyEdit.splice(+b.dataset.pryc, 1); vykresliOdkazyEdit(); }; });
  }
  $('#btnPridatOdkaz').addEventListener('click', () => { odkazyEdit.push({ n: '', u: 'https://' }); vykresliOdkazyEdit(); });

  function vykresliPametEdit(zvyraznit) {
    const q = $('#hledatPamet').value.trim().toLowerCase();
    const sez = ulohy.filter((u) => u.zpravy.length).filter((u) => !q || (u.nazev + ' ' + (u.shrnuti || '')).toLowerCase().includes(q)).sort((a, b) => b.upraveno - a.upraveno);
    $('#seznamPamet').innerHTML = sez.map((u) => `<div class="pamet-polozka" data-id="${u.id}"><div class="h"><b title="${esc(u.nazev)}">${esc(u.nazev)}</b><small>${datum(u.upraveno)}</small><label><input type="checkbox" data-vpameti ${u.vPameti !== false ? 'checked' : ''}> v paměti</label></div><textarea data-shrnuti placeholder="${u.shrnuti ? '' : 'Zatím bez shrnutí – použije se výňatek z konverzace.'}">${esc(u.shrnuti || '')}</textarea><div style="display:flex; gap:6px; margin-top:4px"><button class="tl-male" data-preshrnout>↻ Shrnout znovu</button><button class="tl-male" data-otevrit>Otevřít</button></div></div>`).join('') || '<small>Zatím žádné úlohy.</small>';
    $$('#seznamPamet .pamet-polozka').forEach((el) => {
      const u = ulohy.find((x) => x.id === el.dataset.id);
      el.querySelector('[data-vpameti]').onchange = (e) => { u.vPameti = e.target.checked; ulozUlohu(u); vykresliSeznam(); };
      el.querySelector('[data-shrnuti]').onchange = (e) => { u.shrnuti = e.target.value.trim(); ulozUlohu(u); vykresliSeznam(); };
      el.querySelector('[data-preshrnout]').onclick = async (e) => { e.target.textContent = 'Shrnuji…'; await shrnout(u); vykresliPametEdit(); };
      el.querySelector('[data-otevrit]').onclick = () => { zavriNastaveni(); otevriUlohu(u.id); };
      if (zvyraznit === u.id) setTimeout(() => { el.scrollIntoView({ block: 'center' }); el.querySelector('textarea').focus(); }, 50);
    });
  }
  $('#hledatPamet').addEventListener('input', () => vykresliPametEdit());
  $('#pPocet').addEventListener('input', (e) => { $('#pPocetHodnota').textContent = e.target.value; });

  function otevriNastaveni(sekce = 'pamet', zvyraznit) {
    $('#pPouzivat').checked = N.pamet.pouzivat; $('#pShrnovat').checked = N.pamet.shrnovat; $('#pPocet').value = N.pamet.pocet; $('#pPocetHodnota').textContent = N.pamet.pocet; $('#pTrvale').value = N.pamet.trvale;
    radio('model', N.model); $('#oJenText').checked = N.jenText; radio('tabulky', N.tabulky); radio('delka', N.delka); radio('sablona', N.sablona);
    $('#oJmeno').value = N.uzivatel.jmeno; $('#oFunkce').value = N.uzivatel.funkce; $('#oFirma').value = N.uzivatel.firma;
    $('#aJmeno').value = N.agent.jmeno; $('#aRole').value = N.agent.role; radio('ton', N.agent.ton); $('#aOMne').value = N.agent.oMne;
    presetEdit = N.agent.preset || 'obecny'; $$('[data-agent]').forEach((x) => x.style.fontWeight = x.dataset.agent === presetEdit ? 'bold' : ''); $('#aVzorPosilat').checked = N.vzorPosilat; vykresliVzory();
    $('#bNazev').value = N.brand.nazev; $('#bPodtitul').value = N.brand.podtitul; $('#bBarva').value = N.brand.barva; $('#bPopis').value = N.brand.popis;
    odkazyEdit = N.odkazy.map((o) => ({ ...o })); vykresliOdkazyEdit();
    vykresliBrandSoubory(); vykresliLogoNahled(); $('#hledatPamet').value = ''; vykresliPametEdit(zvyraznit);
    $('#stavPrihlaseni').textContent = heslo ? '✓ Přihlášeno – AI je k dispozici.' : 'Nepřihlášeno.';
    prepniSekci(sekce); $('#clonaNastaveni').classList.remove('skryt');
  }
  $('#bNazev').addEventListener('input', vykresliLogoNahled);
  $('#btnBarvaVychozi').addEventListener('click', () => { $('#bBarva').value = '#f2c12e'; });
  $('#btnNastaveni').addEventListener('click', () => otevriNastaveni());
  $('#btnPamet').addEventListener('click', () => otevriNastaveni('pamet'));
  const zavriNastaveni = () => $('#clonaNastaveni').classList.add('skryt');
  $('#btnZavritNastaveni').addEventListener('click', zavriNastaveni);
  $('#clonaNastaveni').addEventListener('click', (e) => { if (e.target.id === 'clonaNastaveni') zavriNastaveni(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') { zavriNastaveni(); zavriMenu(); $('#clonaHeslo').classList.add('skryt'); } });
  $('#btnUlozitNastaveni').addEventListener('click', () => {
    N.pamet = { pouzivat: $('#pPouzivat').checked, shrnovat: $('#pShrnovat').checked, pocet: +$('#pPocet').value, trvale: $('#pTrvale').value.trim() };
    N.model = radioH('model') || N.model; N.jenText = $('#oJenText').checked; N.tabulky = radioH('tabulky') || N.tabulky; N.delka = radioH('delka') || N.delka; N.sablona = radioH('sablona') || N.sablona;
    N.uzivatel = { jmeno: $('#oJmeno').value.trim(), funkce: $('#oFunkce').value.trim(), firma: $('#oFirma').value.trim() };
    N.agent = { jmeno: $('#aJmeno').value.trim(), role: $('#aRole').value.trim(), ton: radioH('ton') || 'vecny', oMne: $('#aOMne').value.trim(), preset: presetEdit };
    N.vzorPosilat = $('#aVzorPosilat').checked;
    N.brand = { nazev: $('#bNazev').value.trim() || 'pushbutton', podtitul: $('#bPodtitul').value.trim(), barva: $('#bBarva').value, popis: $('#bPopis').value.trim() };
    N.odkazy = odkazyEdit.filter((o) => o.n.trim() && o.u.trim() && o.u.trim() !== 'https://').map((o) => ({ n: o.n.trim(), u: o.u.trim() }));
    ulozN(); vykresliVse(); vykresliKonverzaci(); zavriNastaveni(); toast('Nastavení uloženo');
  });
  $('#btnSyncNyni').addEventListener('click', async () => { await syncOdeslat(); await syncStahnout(true); toast(syncChyba ? 'Synchronizace selhala' : 'Synchronizováno'); });
  $('#btnOdhlasit').addEventListener('click', () => { odhlasit(); $('#stavPrihlaseni').textContent = 'Nepřihlášeno.'; toast('Odhlášeno'); });
  $('#btnSmazVse').addEventListener('click', async () => {
    if (!confirm('Opravdu smazat všechny úlohy včetně paměti? Doporučuji nejdřív stáhnout zálohu.')) return;
    for (const u of ulohy) syncFronta('ulohy', u.id, null, true);
    await DB.vymaz('ulohy'); ulohy = []; aktivni = null; history.replaceState(null, '', location.pathname); vykresliVse(); vykresliKonverzaci(); toast('Úlohy smazány');
  });
  $('#btnExport').addEventListener('click', async () => {
    const data = { verze: 2, nastaveni: N, soubory: await DB.vse('soubory'), ulohy: await DB.vse('ulohy') };
    stahni(new Blob([JSON.stringify(data)], { type: 'application/json' }), `pushbutton-zaloha-${new Date().toISOString().slice(0, 10)}.json`);
  });
  $('#btnImport').addEventListener('click', () => $('#souborImport').click());
  $('#souborImport').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const d = JSON.parse(await f.text()); if (!d.nastaveni) throw new Error('Soubor není záloha pushbutton.');
      LS.set('pb_chat', d.nastaveni); N = nactiNastaveni();
      if (Array.isArray(d.soubory)) { await DB.vymaz('soubory'); for (const s of d.soubory) await DB.uloz('soubory', s); }
      if (Array.isArray(d.ulohy)) { const ma = new Set(ulohy.map((u) => u.id)); for (const u of d.ulohy) if (!ma.has(u.id)) await DB.uloz('ulohy', u); }
      await nactiData(); zavriNastaveni(); vykresliVse(); vykresliKonverzaci(); toast('Záloha obnovena');
    } catch (err) { toast(err.message); }
  });

  // ───────── start ─────────
  async function nactiData() {
    const s = await DB.vse('soubory');
    soubory = s.filter((x) => x.druh === 'brand'); vzory = { docx: s.find((x) => x.id === 'vzor-docx') || null, xlsx: s.find((x) => x.id === 'vzor-xlsx') || null }; logo = s.find((x) => x.id === 'logo')?.data || null;
    ulohy = (await DB.vse('ulohy')).map((u) => ({ ...u, zpravy: (u.zpravy || []).map((z) => ({ ...z, bezi: false })) }));
  }
  function vykresliVse() { vykresliZnacku(); vykresliListu(); vykresliUcet(); vykresliSeznam(); }
  vykresliVse(); vykresliKonverzaci();
  nactiData().then(() => {
    const id = (location.hash.match(/u=([\w]+)/) || [])[1];
    if (id && ulohy.some((u) => u.id === id)) otevriUlohu(id);
    else { vykresliVse(); vykresliKonverzaci(); }
    if (navigator.storage?.persist) navigator.storage.persist().catch(() => {});
    if (heslo) syncStahnout(!LS.get('pb_sync_uplna', false));
  });
})();
