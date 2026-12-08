// PushButtON — AI chat na ai.pushbutton.cz (vytvořil PushButton)
// Chaty se ukládají v prohlížeči (IndexedDB) průběžně – i rozepsaný text, přílohy a rozpracovaná odpověď.
// Správci se mezi zařízeními synchronizují přes /api/data (Cloudflare D1); uživatelé s účtem mají chaty jen v prohlížeči.
(function () {
  'use strict';
  const S = window.Sablona;
  const esc = S.esc;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  // ───────── úložiště ─────────
  const pam = (st) => ({
    get(k, d) { try { const v = st().getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { st().setItem(k, JSON.stringify(v)); return true; } catch { return false; } },
    del(k) { try { st().removeItem(k); } catch {} },
  });
  const LS = pam(() => localStorage), SS = pam(() => sessionStorage);
  const DB = (() => {
    let db;
    const otevri = () => db || (db = new Promise((ok, ko) => {
      const r = indexedDB.open('pushbutton', 3);
      r.onupgradeneeded = () => {
        const d = r.result;
        for (const s of ['soubory', 'ulohy', 'stav']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s, { keyPath: 'id' });
      };
      r.onsuccess = () => ok(r.result); r.onerror = () => ko(r.error);
    }));
    const tx = async (store, rezim, fn) => { const d = await otevri(); return new Promise((ok, ko) => { const t = d.transaction(store, rezim); const v = fn(t.objectStore(store)); t.oncomplete = () => ok(v && v.result); t.onerror = () => ko(t.error); }); };
    return {
      vse: (s) => tx(s, 'readonly', (o) => o.getAll()).catch(() => []),
      get: (s, id) => tx(s, 'readonly', (o) => o.get(id)).catch(() => null),
      uloz: (s, x) => tx(s, 'readwrite', (o) => o.put(x)).catch(() => {}),
      smaz: (s, id) => tx(s, 'readwrite', (o) => o.delete(id)).catch(() => {}),
    };
  })();

  // ───────── nastavení ─────────
  const MODELY = { 'claude-haiku-5-5': 'Rychlý', 'claude-sonnet-5-5': 'Standard', 'claude-opus-5-5': 'Přesný' };
  const VYCHOZI = { model: 'claude-sonnet-5-5', jmeno: '', funkce: '', firma: '', web: false, premysleni: false, pokyny: '' };
  const N = Object.assign({}, VYCHOZI, LS.get('pb_nast', {}));
  // dřívější výchozí údaje z jiného projektu odstranit i z uloženého nastavení
  if (/^pra[žz]sk[ée] slu[žz]by/i.test(N.firma || '')) { N.firma = ''; if (/spr[áa]vy nemovitost/i.test(N.funkce || '')) N.funkce = ''; LS.set('pb_nast', N); }
  const ulozN = () => LS.set('pb_nast', N);

  let heslo = SS.get('pb_heslo', null) || LS.get('pb_heslo', null) || LS.get('pb_ai_heslo', null);
  if (typeof heslo !== 'string') heslo = null;
  // účet s kredity (pro ostatní uživatele; správce používá heslo)
  let token = LS.get('pb_token', null); if (typeof token !== 'string') token = null;
  let ucet = token ? LS.get('pb_ucet', null) : null;
  const prihlasen = () => !!heslo || (!!token && ucet?.stav === 'aktivni');
  // vlastní API klíč Anthropic (jen účty s kredity) – zůstává v tomto prohlížeči, server ho neukládá
  let vlastniKlic = LS.get('pb_vlastni_klic', '') || '';
  const sVlastnimKlicem = () => !heslo && !!token && !!vlastniKlic;
  const authHl = () => (heslo ? { 'x-heslo': heslo } : token ? { 'x-token': token } : {});
  let ulohy = [];
  let aktivni = null;
  // agenti (spravuje správce na /admin); vybrany = agent pro nový chat
  let agenti = LS.get('pb_agenti', []); if (!Array.isArray(agenti)) agenti = [];
  let vybranyAgent = LS.get('pb_agent', '') || '';
  const agentChatu = (u) => (u ? u.agent || '' : vybranyAgent);
  const agentPodle = (id) => (id ? agenti.find((a) => a.id === id) || null : null);

  // veřejné zakázky: výběr na úvodní obrazovce (klíče odpovídají src/legislativa.js)
  let vzVyber = LS.get('pb_vz', null); if (!vzVyber || typeof vzVyber !== 'object') vzVyber = { druh: 'stavba', rezim: '', dokument: '' };
  const ulozVz = () => LS.set('pb_vz', vzVyber);
  let prilohy = [];        // čekající přílohy (uložené i v IndexedDB, aby přežily přechod jinam)
  let bezi = null;         // { u, odp, ctrl }

  // ───────── ikony ─────────
  const I = (d, w = 18) => `<svg width="${w}" height="${w}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
  const IK = {
    plus: I('<path d="M12 5v14M5 12h14"/>'),
    clip: I('<path d="m21.4 11.1-9.2 9.2a6 6 0 0 1-8.5-8.5l9.2-9.2a4 4 0 0 1 5.7 5.7l-9.2 9.2a2 2 0 0 1-2.8-2.8l8.5-8.5"/>'),
    send: I('<path d="M12 19V5M5 12l7-7 7 7"/>'),
    stop: I('<rect x="7" y="7" width="10" height="10" rx="1.5" fill="currentColor" stroke="none"/>'),
    menu: I('<path d="M4 6h16M4 12h16M4 18h16"/>'),
    x: I('<path d="M18 6 6 18M6 6l12 12"/>'),
    copy: I('<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h8"/>', 16),
    ext: I('<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>', 16),
    edit: I('<path d="M4 20h4L19 9l-4-4L4 16z"/>', 16),
    trash: I('<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>', 16),
    left: I('<path d="m15 18-6-6 6-6"/>', 16),
    right: I('<path d="m9 18 6-6-6-6"/>', 16),
    down: I('<path d="m6 9 6 6 6-6"/>', 14),
    gear: I('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
    doc: I('<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M8 13h8M8 17h5"/>', 16),
    redo: I('<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/>', 16),
    mail: I('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>', 16),
    search: I('<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>', 16),
    globe: I('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>', 16),
    bulb: I('<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.6.4 1 1.1 1 1.8V16h5v-.3c0-.7.4-1.4 1-1.8A6 6 0 0 0 12 3z"/>', 16),
    star: I('<path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>', 16),
    starPlna: I('<path fill="currentColor" d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>', 16),
    check: I('<path d="m5 12 5 5 9-10"/>', 16),
    chev: I('<path d="m9 6 6 6-6 6"/>', 14),
  };
  const IV = (d) => I(d, 26);
  const VZ = {
    druhy: [
      ['stavba', 'Stavební práce', IV('<path d="M3 21h18M5 21V10l7-5 7 5v11"/><path d="M9 21v-6h6v6"/>')],
      ['dodavky', 'Dodávky', IV('<path d="M3 7l9-4 9 4-9 4z"/><path d="M3 7v10l9 4 9-4V7M12 11v10"/>')],
      ['sluzby', 'Služby', IV('<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3 17.8V21h3.2l6.3-6.3a4 4 0 0 0 5.2-5.4l-2.5 2.5-2.4-.6-.6-2.4z"/>')],
    ],
    rezimy: [['vzmr', 'Malého rozsahu'], ['podlimit', 'Podlimitní'], ['nadlimit', 'Nadlimitní'], ['', 'Zatím nevím']],
    dokumenty: [
      ['zd', 'Zadávací dokumentace', 'celé zadání zakázky', IV('<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M8 12h8M8 16h8"/>')],
      ['vyzva', 'Výzva k podání nabídek', 'VZMR, zjednodušené řízení', IV('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>')],
      ['ts', 'Technická specifikace', 'parametry, normy, rovnocennost', IV('<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M2 12h3M19 12h3M4.9 19.1 7 17M17 7l2.1-2.1"/>')],
      ['soupis', 'Soupis prací a výkaz výměr', 'položky k ocenění', IV('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9h18M3 14h18M9 4v16"/>')],
      ['phz', 'Předpokládaná hodnota', 'stanovení a režim zakázky', IV('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 7h8M8 11h2M12 11h2M16 11v6M8 15h2M12 15h2"/>')],
      ['kval', 'Kvalifikace', 'způsobilost, reference, prohlášení', IV('<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/><path d="m9 12 2 2 4-4"/>')],
      ['hodnoceni', 'Hodnoticí kritéria', 'cena, kvalita, váhy', IV('<path d="M12 3v18M5 7h14M5 7l-3 7a3 3 0 0 0 6 0zM19 7l-3 7a3 3 0 0 0 6 0z"/>')],
      ['smlouva', 'Návrh smlouvy', 'o dílo, kupní, o službách', IV('<path d="M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z"/><path d="M14 3v5h5M8 17c1.5-2 2.5-2 3.5 0s2 2 3.5-1"/>')],
      ['zprava', 'Zpráva o hodnocení', 'posouzení, výběr dodavatele', IV('<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>')],
      ['vysvetleni', 'Vysvětlení ZD', 'odpověď na dotaz dodavatele', IV('<path d="M21 12a8 8 0 0 1-11.8 7L3 21l2-6.2A8 8 0 1 1 21 12z"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6M12 16.5v.01"/>')],
      ['zruseni', 'Zrušení řízení', 'důvod a odůvodnění', IV('<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>')],
      ['namitky', 'Rozhodnutí o námitkách', 'vypořádání námitek', IV('<path d="M12 3v3M5 21h14M7 21l1-4h8l1 4M12 6l-6 3 2 5h8l2-5z"/>')],
    ],
  };
  const vzDok = (k) => VZ.dokumenty.find((d) => d[0] === k);
  const vzPopis = (v) => (v && vzDok(v.dokument) ? [vzDok(v.dokument)[1], (VZ.druhy.find((d) => d[0] === v.druh) || [])[1], (VZ.rezimy.find((r) => r[0] === v.rezim && r[0]) || [])[1]].filter(Boolean).join(' · ') : '');
  const znak = (pod) => `<span class="znak-tl" aria-hidden="true"></span><span class="znak-txt">PushButt<b>ON</b>${pod ? `<small>${pod}</small>` : ''}</span>`;

  // ───────── kostra stránky ─────────
  const skladatel = () => `
    <form class="skladatel" id="skladatel" autocomplete="off">
      <div class="karty" id="karty"></div>
      <textarea id="dotaz" rows="1" placeholder="Napište zprávu…"></textarea>
      <div class="sklad-lista">
        <button type="button" class="ikona" id="btnPriloha" title="Přidat dokumenty (PDF, Word, Excel, fotky, text)">${IK.clip}</button>
        <button type="button" class="prepinac" id="btnWeb" title="Hledání na webu – odpověď s aktuálními zdroji">${IK.globe}<span>Web</span></button>
        <button type="button" class="prepinac" id="btnPremysleni" title="Rozšířené přemýšlení – delší úvaha před odpovědí, vhodné na složitější úlohy">${IK.bulb}<span>Přemýšlení</span></button>
        <select id="agent" class="mini agent-vyber skryt" title="Agent pro nový chat"></select>
        <select id="model" class="mini" title="Model">${Object.entries(MODELY).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select>
        <span class="kredity skryt" id="kredity" title="1 kredit = 1 dotaz"></span>
        <span class="rozpis" id="rozpis"></span>
        <button type="submit" class="odeslat" id="btnOdeslat" title="Odeslat (Enter)">${IK.send}</button>
      </div>
      <input type="file" id="soubor" multiple hidden accept=".pdf,.docx,.xlsx,.txt,.csv,.md,.json,.xml,.html,.htm,.eml,image/*">
    </form>`;
  const seznamPanel = () => `
    <div class="hledani">${IK.search}<input id="hledat" type="search" placeholder="Hledat v chatech"></div>
    <nav class="seznam" id="seznam" aria-label="Chaty"></nav>`;

  function postavKostru() {
    const ucet = `<button class="ucet" id="btnUcet" title="Nastavení a účet">${IK.gear}<span>Nastavení</span></button>`;
    document.body.innerHTML = `
      <div class="app rezim-chat">
        <aside class="bok" id="bok">
          <div class="bok-hlava"><a class="znak" href="/">${znak()}</a><button class="ikona jen-mobil" id="btnZavritBok" title="Zavřít">${IK.x}</button></div>
          <button class="novy" id="btnNovy">${IK.plus}<span>Nový chat</span></button>
          ${seznamPanel()}
          <div class="bok-pata">
            ${ucet}
          </div>
        </aside>
        <div class="zaves" id="zaves"></div>
        <main class="hlavni" id="hlavni">
          <header class="lista">
            <button class="ikona jen-mobil" id="btnBok" title="Chaty">${IK.menu}</button>
            <h1 id="titul">Nový chat</h1>
            <span class="stav-agent" id="stavAgent"></span>
            <span class="stav-agent" id="stavVz"></span>
            <span class="stav" id="stavSync"></span>
          </header>
          <div class="zpravy" id="zpravy"><div class="sloupec" id="sloupec"></div></div>
          <div class="dole"><div class="sloupec">${skladatel()}<p class="drobne">Chaty se ukládají jen v tomto prohlížeči a na vašich datech se AI netrénuje (<a href="/ochrana-dat.html" target="_blank" rel="noopener">ochrana dat</a>). AI se může mýlit – důležité údaje si ověřte.</p></div></div>
        </main>
      </div>`;
    document.body.insertAdjacentHTML('beforeend', `
      <div class="clona skryt" id="clonaHeslo"><div class="okno male" id="oknoPrihl">
        <div class="znak velky">${znak()}</div>
        <form class="prihl-pohled" data-pohled="ucet" id="formUcet">
          <p>Přihlaste se ke svému účtu.</p>
          <input type="email" id="uEmail" autocomplete="username" placeholder="E-mail" required>
          <input type="password" id="uHeslo" autocomplete="current-password" placeholder="Heslo" required>
          <div class="hlaseni"></div>
          <button class="tl hlavni-tl plne" type="submit">Přihlásit</button>
          <p class="drobne">Nemáte účet? <button type="button" class="odkaz" data-na="registrace">Založit účet</button><br>Po schválení dostanete 5 kreditů na vyzkoušení.</p>
          <p class="drobne"><button type="button" class="odkaz" data-na="heslo">Přihlášení správce</button></p>
        </form>
        <form class="prihl-pohled skryt" data-pohled="registrace" id="formRegistrace">
          <p>Nový účet. Po schválení dostanete 5 kreditů – 1 kredit = 1 dotaz.</p>
          <p class="drobne">Na vašich dotazech a dokumentech se AI netrénuje a chaty zůstávají ve vašem prohlížeči. <a href="/ochrana-dat.html" target="_blank" rel="noopener">Jak chráníme data</a></p>
          <input id="rJmeno" autocomplete="name" placeholder="Jméno a příjmení" required>
          <input type="email" id="rEmail" autocomplete="email" placeholder="E-mail" required>
          <input type="password" id="rHeslo" autocomplete="new-password" placeholder="Heslo (aspoň 8 znaků)" minlength="8" required>
          <textarea id="rPoznamka" rows="2" maxlength="500" placeholder="K čemu ho chcete použít? (nepovinné)"></textarea>
          <div class="hlaseni"></div>
          <button class="tl hlavni-tl plne" type="submit">Založit účet</button>
          <p class="drobne"><button type="button" class="odkaz" data-na="ucet">Zpět na přihlášení</button></p>
        </form>
        <div class="prihl-pohled skryt" data-pohled="ceka">
          <p><b>Účet čeká na schválení.</b></p>
          <p>Jakmile ho správce schválí, můžete hned začít. Stránka to pozná sama, nemusíte nic obnovovat.</p>
          <div class="premyslim"><i class="bezi-tecka"></i> Čekám na schválení…</div>
          <p class="drobne"><button type="button" class="odkaz" id="btnCekaOdhlasit">Odhlásit</button></p>
        </div>
        <form class="prihl-pohled skryt" data-pohled="heslo" id="formHeslo">
          <p>Přihlášení správce heslem.</p>
          <input type="password" id="heslo" autocomplete="current-password" placeholder="Heslo">
          <label class="zatrz"><input type="checkbox" id="pamatovat" checked> Pamatovat na tomto zařízení</label>
          <div class="hlaseni" id="hlaseniHeslo"></div>
          <button class="tl hlavni-tl plne" type="submit">Přihlásit</button>
          <p class="drobne"><button type="button" class="odkaz" data-na="ucet">Přihlášení účtem</button></p>
        </form>
      </div></div>
      <div class="clona skryt" id="clonaNast"><div class="okno">
        <div class="okno-hlava"><h2>Nastavení</h2><button class="ikona" id="btnZavritNast">${IK.x}</button></div>
        <div class="mrizka">
          <label>Jméno<input id="nJmeno"></label>
          <label>Funkce<input id="nFunkce"></label>
          <label>Firma<input id="nFirma"></label>
        </div>
        <h3>Osobní pokyny</h3>
        <p class="drobne">Co má PushButtON vědět o vás a jak má odpovídat. Platí pro všechny chaty.</p>
        <textarea id="nPokyny" rows="4" placeholder="Např. Odpovídej stručně, výčty dávej do tabulek, u norem uváděj číslo ČSN."></textarea>
        <div id="sekceUcet" class="skryt"><h3>Účet</h3><p class="drobne" id="infoUcet"></p>
          <p class="drobne"><a href="/ochrana-dat.html" target="_blank" rel="noopener">Ochrana dat</a> – na vašich datech se AI netrénuje.</p>
          <div class="nakup" id="nakup"></div>
          <div class="vlastni-klic">
            <h4>Vlastní API klíč Anthropic</h4>
            <p class="drobne">Místo kreditů můžete platit dotazy přímo Anthropicu: na <a href="https://platform.claude.com" target="_blank" rel="noopener">platform.claude.com</a> si založte účet, dobijte kredit (Billing) a vytvořte API klíč. S vlastním klíčem se kredity neodečítají a je dostupný i model Přesný. Klíč zůstává jen v tomto prohlížeči a server ho nikam neukládá.</p>
            <div class="radek"><input type="password" id="nKlic" placeholder="sk-ant-…" autocomplete="off" spellcheck="false"><button class="tl hlavni-tl" id="btnKlicUlozit">Ověřit a uložit</button><button class="tl" id="btnKlicOdebrat">Odebrat</button></div>
            <p class="drobne" id="stavKlic"></p>
          </div></div>
        <div id="sekceAdmin" class="skryt"><h3>Agenti a dokumenty</h3><p class="drobne">Agenty, jejich zdroje informací a vzorové dokumenty pro výstup do Wordu nastavíte v administraci.</p><div class="radek"><a class="tl" href="/admin" target="_blank" rel="noopener">${IK.ext}<span>Otevřít administraci</span></a></div></div>
        <div id="sekceUcty" class="skryt"><h3>Účty</h3><div class="objednavky" id="seznamObjednavek"></div><p class="drobne" id="infoUcty"></p><div class="ucty" id="seznamUcty"></div></div>
        <h3>Chaty a záloha</h3>
        <p class="drobne" id="stavSyncDetail"></p>
        <div class="radek"><button class="tl" id="btnZaloha">Stáhnout zálohu</button><button class="tl" id="btnObnova">Obnovit ze zálohy</button><input type="file" id="souborZaloha" accept=".json" hidden></div>
        <div class="okno-pata"><button class="tl" id="btnOdhlasit">Odhlásit</button><button class="tl hlavni-tl" id="btnUlozitNast">Uložit</button></div>
      </div></div>
      <div class="menu-vzory skryt" id="menuVzory"></div>
      <div class="toast skryt" id="toast"></div>
      `);
  }
  postavKostru();

  // ───────── drobnosti ─────────
  let toastCas;
  function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.remove('skryt'); clearTimeout(toastCas); toastCas = setTimeout(() => el.classList.add('skryt'), 3000); }
  const noveId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const tvar = (n, a, b, c) => (n === 1 ? a : n >= 2 && n <= 4 ? b : c);
  const velikost = (b) => (b > 1048576 ? (b / 1048576).toFixed(1).replace('.', ',') + ' MB' : Math.max(1, Math.round(b / 1024)) + ' kB');
  function stahni(blob, jm) { const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = jm; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000); }
  const mdHtml = (t) => S.htmlBloky(S.parseMd(t));
  // v chatu mají bloky kódu tlačítko Kopírovat
  const mdChat = (t) => mdHtml(t).replace(/<pre>/g, `<div class="kod"><button type="button" class="kod-kop" data-akce="kod">${IK.copy}<span>Kopírovat</span></button><pre>`).replace(/<\/pre>/g, '</pre></div>');
  // Starší chaty (z dřívější stránky výstupů) můžou začínat značkou [[DOKUMENT]] / [[EMAIL]] / [[ODPOVED]] / [[DOTAZ]] – při zobrazení se odstraní
  const ZNACKY = { DOKUMENT: 'dokument', EMAIL: 'email', 'E-MAIL': 'email', ODPOVED: 'odpoved', 'ODPOVĚĎ': 'odpoved', DOTAZ: 'dotaz' };
  function rozeber(z) {
    const t = z.text || '';
    // Agent s vzory začíná dokument značkou [[DOKUMENT: název vzoru]] (může jí předcházet krátká poznámka)
    const d = t.match(/(^|\n)[ \t]*\[\[\s*DOKUMENT\s*:\s*([^\]\n]+?)\s*\]\][ \t]*\n?/i);
    if (d) return { typ: 'dokument', vzor: d[2], uvod: t.slice(0, d.index).trim(), telo: t.slice(d.index + d[0].length), prefix: '' };
    const m = t.match(/^\s*\[\[\s*([A-Za-zÁ-Žá-ž-]+)\s*\]\][ \t]*\n?/);
    let r;
    if (m && ZNACKY[m[1].toUpperCase()]) r = { typ: ZNACKY[m[1].toUpperCase()], telo: t.slice(m[0].length), prefix: m[0] };
    else if (z.bezi && /(^|\n)[ \t]*\[\[?[^\]\n]*$/.test(t)) { const k = t.lastIndexOf('['); r = { typ: null, telo: t.slice(0, t.lastIndexOf('\n', k) + 1), prefix: '' }; } // značka se teprve píše
    else r = { typ: 'odpoved', telo: t, prefix: '' };
    return r;
  }

  // ───────── přihlášení ─────────
  let poPrihlaseni = null;
  function prihlPohled(n) {
    $$('#oknoPrihl .prihl-pohled').forEach((el) => el.classList.toggle('skryt', el.dataset.pohled !== n));
    $$('#oknoPrihl .hlaseni').forEach((el) => { el.textContent = ''; });
    const prvni = $(`#oknoPrihl [data-pohled="${n}"] input`); if (prvni) setTimeout(() => prvni.focus(), 30);
    if (n === 'ceka') hlidejSchvaleni(); else clearInterval(cekaniCas);
  }
  function chciHeslo(pak) {
    if (pak) poPrihlaseni = pak;
    $('#clonaHeslo').classList.remove('skryt');
    prihlPohled(token && ucet?.stav === 'ceka' ? 'ceka' : LS.get('pb_spravce', false) ? 'heslo' : 'ucet');
  }
  function hotovoPrihlaseni() {
    $('#clonaHeslo').classList.add('skryt'); clearInterval(cekaniCas);
    vykresliKredity(); omezModely(); vykresliKonverzaci(); nactiAgenty();
    const f = poPrihlaseni; poPrihlaseni = null; if (f) f();
  }
  $('#oknoPrihl').addEventListener('click', (e) => { const b = e.target.closest('[data-na]'); if (b) prihlPohled(b.dataset.na); });

  // ───────── účet s kredity ─────────
  async function apiUcet(cesta, telo) {
    const r = await fetch('/api/ucet' + cesta, { method: telo ? 'POST' : 'GET', headers: { 'content-type': 'application/json', ...(token ? { 'x-token': token } : {}) }, body: telo ? JSON.stringify(telo) : undefined });
    let d = {}; try { d = await r.json(); } catch {}
    if (!r.ok) { const e = new Error(d.chyba || `Chyba serveru (${r.status}).`); e.status = r.status; throw e; }
    return d;
  }
  function nastavUcet(t, u) {
    token = t; ucet = u; LS.set('pb_token', t); LS.set('pb_ucet', u);
    heslo = null; SS.del('pb_heslo'); LS.del('pb_heslo'); LS.del('pb_ai_heslo'); LS.del('pb_spravce');
    poAktivaci(); vykresliKredity();
  }
  function poAktivaci() {
    if (ucet?.stav !== 'aktivni' || LS.get('pb_ucet_nast', '') === ucet.id) return;
    // v cizím prohlížeči nahradit výchozí údaje správce jménem z účtu a neutrální šablonou
    if (N.jmeno === VYCHOZI.jmeno) { N.jmeno = ucet.jmeno || ''; N.funkce = ''; N.firma = ''; }
    if (N.model === 'claude-opus-5-5' && !ucet.neomezeny) N.model = 'claude-sonnet-5-5';
    ulozN(); LS.set('pb_ucet_nast', ucet.id);
  }
  function omezModely() {
    const jenUcet = !heslo && !!token && !vlastniKlic && !ucet?.neomezeny, o = $('#model option[value="claude-opus-5-5"]');
    if (o) { o.disabled = jenUcet; o.textContent = MODELY['claude-opus-5-5'] + (jenUcet ? ' (jen správce)' : ''); }
    if (jenUcet && N.model === 'claude-opus-5-5') { N.model = 'claude-sonnet-5-5'; ulozN(); }
    $('#model').value = N.model;
  }
  function vykresliKredity() {
    const el = $('#kredity'); if (!el) return;
    const vid = !heslo && !!token && ucet?.stav === 'aktivni';
    el.classList.toggle('skryt', !vid);
    if (!vid) return;
    if (ucet.neomezeny) { el.textContent = 'bez omezení'; el.title = 'Účet bez kreditů a bez omezení'; el.classList.remove('malo'); return; }
    if (vlastniKlic) { el.textContent = 'vlastní klíč'; el.title = 'Dotazy platíte vlastním API klíčem Anthropic'; el.classList.remove('malo'); return; }
    el.title = '1 kredit = 1 dotaz';
    const n = Math.max(0, ucet.kredity | 0);
    el.textContent = `${n} ${tvar(n, 'kredit', 'kredity', 'kreditů')}`;
    el.classList.toggle('malo', n <= 1);
  }
  let cekaniCas = null;
  function hlidejSchvaleni() {
    clearInterval(cekaniCas);
    cekaniCas = setInterval(async () => {
      if (document.visibilityState !== 'visible' || !token) return;
      await nactiUcet();
      if (ucet?.stav === 'aktivni') { hotovoPrihlaseni(); toast(`Účet je schválený – máte ${ucet.kredity} ${tvar(ucet.kredity, 'kredit', 'kredity', 'kreditů')}`); }
    }, 5000);
  }
  async function nactiUcet() {
    try {
      const d = await apiUcet('');
      ucet = d.ucet; LS.set('pb_ucet', ucet); poAktivaci(); vykresliKredity();
      if (ucet.stav === 'zamitnuto' || ucet.stav === 'blokovano') { odhlasit(); chciHeslo(); toast('Účet není povolený.'); }
    } catch (e) { if (e.status === 401) { odhlasit(); chciHeslo(); } }
  }
  async function prihlasUcet(form, cesta, telo) {
    const h = form.querySelector('.hlaseni'); h.textContent = 'Chvilku…';
    try {
      const d = await apiUcet(cesta, telo);
      nastavUcet(d.token, d.ucet); h.textContent = ''; form.reset();
      if (d.ucet.stav === 'aktivni') { hotovoPrihlaseni(); toast(`Přihlášeno – ${d.ucet.kredity} ${tvar(d.ucet.kredity, 'kredit', 'kredity', 'kreditů')}`); }
      else prihlPohled('ceka');
    } catch (err) { h.textContent = err.message; }
  }
  $('#formUcet').addEventListener('submit', (e) => { e.preventDefault(); prihlasUcet(e.target, '/prihlaseni', { email: $('#uEmail').value, heslo: $('#uHeslo').value }); });
  $('#formRegistrace').addEventListener('submit', (e) => { e.preventDefault(); prihlasUcet(e.target, '/registrace', { jmeno: $('#rJmeno').value, email: $('#rEmail').value, heslo: $('#rHeslo').value, poznamka: $('#rPoznamka').value }); });
  $('#btnCekaOdhlasit').addEventListener('click', () => { odhlasit(); prihlPohled('ucet'); });
  $('#formHeslo').addEventListener('submit', async (e) => {
    e.preventDefault();
    const h = $('#heslo').value; if (!h) return;
    $('#hlaseniHeslo').textContent = 'Ověřuji…';
    try {
      const r = await fetch('/api/prihlaseni', { method: 'POST', headers: { 'x-heslo': h } });
      if (!r.ok) { let m = 'Přihlášení selhalo.'; try { m = (await r.json()).chyba || m; } catch {} throw new Error(m); }
      heslo = h; SS.set('pb_heslo', h); if ($('#pamatovat').checked) LS.set('pb_heslo', h); else LS.del('pb_heslo');
      token = null; ucet = null; LS.del('pb_token'); LS.del('pb_ucet'); LS.set('pb_spravce', true);
      $('#heslo').value = ''; hotovoPrihlaseni();
      await syncStahnout(!LS.get('pb_sync_uplna', false));
    } catch (err) { $('#hlaseniHeslo').textContent = err.message; }
  });
  function odhlasit() {
    heslo = null; SS.del('pb_heslo'); LS.del('pb_heslo'); LS.del('pb_ai_heslo');
    if (token) fetch('/api/ucet/odhlaseni', { method: 'POST', headers: { 'x-token': token } }).catch(() => {});
    token = null; ucet = null; LS.del('pb_token'); LS.del('pb_ucet'); clearInterval(cekaniCas);
    vlastniKlic = ''; LS.del('pb_vlastni_klic'); // na sdíleném počítači klíč po odhlášení nezůstane
    vykresliKredity();
  }

  // ───────── synchronizace (D1 přes /api/data) ─────────
  let fronta = new Map(), syncCas = null, syncBezi = false, syncChyba = '';
  function zaServer(u) {
    const k = JSON.parse(JSON.stringify(u));
    const vse = []; projdiZpravy(k.zpravy, (z) => vse.push(z));
    for (const z of vse) {
      delete z.bezi;
      for (const p of z.prilohy || []) {
        if (p.blok && JSON.stringify(p.blok).length > 500000) { p.blok = null; p.jenLokalne = true; }
        if (p.nahled && p.nahled.length > 120000) delete p.nahled;
        if (p.puvodni) { delete p.puvodni; }
      }
    }
    if (JSON.stringify(k).length > 1800000) for (const z of vse) for (const p of z.prilohy || []) { p.blok = null; delete p.nahled; p.jenLokalne = true; }
    return k;
  }
  function syncFronta(u, smazano) {
    fronta.set(u.id, { typ: 'ulohy', id: u.id, upraveno: u.upraveno || Date.now(), smazano: smazano ? 1 : 0, data: smazano ? null : JSON.stringify(zaServer(u)) });
    clearTimeout(syncCas); syncCas = setTimeout(syncOdeslat, 800);
  }
  async function syncOdeslat() {
    clearTimeout(syncCas);
    if (!heslo || !fronta.size) return;
    const davka = [...fronta.values()]; fronta = new Map();
    try {
      for (let i = 0; i < davka.length;) {
        const cast = []; let vel = 0;
        while (i < davka.length && (vel + (davka[i].data || '').length < 8000000 || !cast.length)) { vel += (davka[i].data || '').length; cast.push(davka[i++]); }
        const r = await fetch('/api/data', { method: 'POST', headers: { 'content-type': 'application/json', 'x-heslo': heslo }, body: JSON.stringify({ zaznamy: cast }) });
        if (!r.ok) { let m = `chyba ${r.status}`; try { m = (await r.json()).chyba || m; } catch {} throw new Error(m); }
      }
      syncChyba = ''; LS.set('pb_sync_posledni', Date.now());
    } catch (e) { syncChyba = e.message; for (const z of davka) if (!fronta.has(z.id)) fronta.set(z.id, z); syncCas = setTimeout(syncOdeslat, 30000); }
    vykresliStavSync();
  }
  async function syncStahnout(uplne) {
    if (!heslo || syncBezi) return;
    syncBezi = true; vykresliStavSync();
    try {
      const od = uplne ? 0 : LS.get('pb_sync_od', 0);
      const r = await fetch('/api/data?od=' + od, { headers: { 'x-heslo': heslo } });
      if (r.status === 401) { odhlasit(); throw new Error('Přihlášení vypršelo.'); }
      if (!r.ok) { let m = `chyba ${r.status}`; try { m = (await r.json()).chyba || m; } catch {} throw new Error(m); }
      const d = await r.json();
      const naServeru = new Set(); let zmena = false;
      for (const z of d.zaznamy) {
        if (z.typ !== 'ulohy') continue;
        naServeru.add(z.id);
        const mistni = ulohy.find((u) => u.id === z.id);
        if (bezi && bezi.u === mistni) continue;
        if (z.smazano) { if (mistni) { ulohy = ulohy.filter((u) => u !== mistni); await DB.smaz('ulohy', z.id); if (aktivni === mistni) aktivni = null; zmena = true; } continue; }
        if (mistni && (mistni.upraveno || 0) >= z.upraveno) continue;
        let u; try { u = JSON.parse(z.data); } catch { continue; }
        if (!u || !Array.isArray(u.zpravy)) continue;
        if (mistni) {
          const lok = mistni.zpravy.flatMap((x) => x.prilohy || []);
          for (const zp of u.zpravy) for (const p of zp.prilohy || []) if (p.jenLokalne) { const lp = lok.find((x) => x.nazev === p.nazev && x.blok); if (lp) Object.assign(p, { blok: lp.blok, nahled: lp.nahled, jenLokalne: false }); }
          Object.keys(mistni).forEach((k) => delete mistni[k]); Object.assign(mistni, u);
        } else ulohy.push(u);
        await DB.uloz('ulohy', mistni || u); zmena = true;
      }
      LS.set('pb_sync_od', d.ted - 5000);
      if (uplne) {
        for (const u of ulohy) if (!naServeru.has(u.id) && u.zpravy.length) syncFronta(u);
        LS.set('pb_sync_uplna', true);
      }
      syncChyba = '';
      if (zmena) {
        if (aktivni) aktivni = ulohy.find((u) => u.id === aktivni.id) || null;
        const ch = cilZHashe(); if (ch && (!aktivni || aktivni.id !== ch.id) && ulohy.some((u) => u.id === ch.id)) otevri(ch.id);
        else { vykresliSeznam(); vykresliKonverzaci(); }
      }
    } catch (e) { syncChyba = e.message; }
    syncBezi = false; vykresliStavSync();
  }
  function vykresliStavSync() {
    const el = $('#stavSync');
    el.textContent = syncChyba ? 'Offline' : syncBezi ? 'Synchronizuji…' : '';
    el.title = syncChyba ? 'Synchronizace: ' + syncChyba + ' – chaty zůstávají uložené v prohlížeči.' : '';
    el.classList.toggle('chyba', !!syncChyba);
    const det = $('#stavSyncDetail');
    if (det) det.textContent = `Chatů v prohlížeči: ${ulohy.filter((u) => u.zpravy.length).length}. ` + (syncChyba ? 'Synchronizace: ' + syncChyba : `Synchronizováno: ${LS.get('pb_sync_posledni', 0) ? new Date(LS.get('pb_sync_posledni', 0)).toLocaleString('cs-CZ') : '—'}`) + (fronta.size ? ` · čeká ${fronta.size}` : '');
  }
  window.addEventListener('focus', () => syncStahnout(false));
  setInterval(() => { if (document.visibilityState === 'visible') syncStahnout(false); }, 45000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { ulozKoncept(); syncOdeslat(); } });

  // ───────── ukládání ─────────
  async function ulozUlohu(u, sync = true) {
    if (!u.zpravy.length) return;
    await DB.uloz('ulohy', u);
    if (sync) syncFronta(u);
  }
  const KONCEPT = 'pb_koncept';
  let pripraveno = false; // koncept se neukládá, dokud se stránka nenačte (aby se nepřepsal prázdným polem)
  function ulozKoncept() {
    if (!pripraveno) return;
    const k = LS.get(KONCEPT, {}); const t = $('#dotaz').value; const id = aktivni ? aktivni.id : 'nova';
    if (t.trim()) k[id] = t; else delete k[id];
    LS.set(KONCEPT, k);
    LS.set('pb_posledni', aktivni ? aktivni.id : null);
  }
  function nactiKoncept() { const k = LS.get(KONCEPT, {}); $('#dotaz').value = k[aktivni ? aktivni.id : 'nova'] || ''; autoVyska(); }
  const ulozPrilohy = () => DB.uloz('stav', { id: 'prilohy', seznam: prilohy.filter((p) => !p.prace) });

  // ───────── seznam chatů ─────────
  function skupina(t) {
    const d = new Date(t), dnes = new Date(); dnes.setHours(0, 0, 0, 0);
    const r = (dnes - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86400000;
    return r <= 0 ? 'Dnes' : r === 1 ? 'Včera' : r < 7 ? 'Posledních 7 dní' : r < 31 ? 'Posledních 30 dní' : d.toLocaleDateString('cs-CZ', { month: 'long', year: 'numeric' });
  }
  const bezDiakr = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function vykresliSeznam() {
    const q = bezDiakr($('#hledat').value.trim());
    const sez = ulohy.filter((u) => u.zpravy.length).sort((a, b) => (b.oblibeny ? 1 : 0) - (a.oblibeny ? 1 : 0) || b.upraveno - a.upraveno)
      .filter((u) => !q || bezDiakr(u.nazev + ' ' + u.zpravy.map((z) => z.text).join(' ')).includes(q));
    let h = '', sk = '';
    for (const u of sez) {
      const g = u.oblibeny ? 'Oblíbené' : skupina(u.upraveno);
      if (g !== sk) { h += `<div class="skupina">${esc(g)}</div>`; sk = g; }
      h += `<div class="polozka${aktivni === u ? ' akt' : ''}" data-id="${u.id}" role="button" tabindex="0"><span class="pol-nazev">${esc(u.nazev || 'Chat')}</span>${bezi && bezi.u === u ? '<i class="bezi-tecka" title="Píše odpověď"></i>' : ''}<button class="ikona mala${u.oblibeny ? ' oblibeny' : ''}" data-akce="oblibeny" title="${u.oblibeny ? 'Odebrat z oblíbených' : 'Přidat do oblíbených'}">${u.oblibeny ? IK.starPlna : IK.star}</button><button class="ikona mala" data-akce="prejmenovat" title="Přejmenovat">${IK.edit}</button><button class="ikona mala" data-akce="smazat" title="Smazat">${IK.trash}</button></div>`;
    }
    $('#seznam').innerHTML = h || `<div class="prazdne-sez">${q ? 'Nic nenalezeno.' : 'Zatím žádné chaty.'}</div>`;
  }
  $('#hledat').addEventListener('input', vykresliSeznam);
  $('#seznam').addEventListener('click', async (e) => {
    const pol = e.target.closest('.polozka'); if (!pol) return;
    const u = ulohy.find((x) => x.id === pol.dataset.id); if (!u) return;
    const akce = e.target.closest('[data-akce]')?.dataset.akce;
    if (akce === 'oblibeny') {
      u.oblibeny = !u.oblibeny; u.upraveno = Math.max(u.upraveno, Date.now() - 1); await ulozUlohu(u); vykresliSeznam();
    } else if (akce === 'prejmenovat') {
      const n = prompt('Název chatu', u.nazev); if (n == null || !n.trim()) return;
      u.nazev = n.trim().slice(0, 80); u.nazevRucne = true; u.upraveno = Date.now(); await ulozUlohu(u); vykresliSeznam(); vykresliTitul();
    } else if (akce === 'smazat') {
      if (!confirm(`Smazat chat „${u.nazev}“? Smaže se i na ostatních zařízeních.`)) return;
      if (bezi && bezi.u === u) bezi.ctrl.abort();
      ulohy = ulohy.filter((x) => x !== u); await DB.smaz('ulohy', u.id); u.upraveno = Date.now(); syncFronta(u, true);
      const k = LS.get(KONCEPT, {}); delete k[u.id]; LS.set(KONCEPT, k);
      if (aktivni === u) novy(); else vykresliSeznam();
    } else { otevri(u.id); zavriPanely(); }
  });
  $('#seznam').addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.classList.contains('polozka')) e.target.click(); });

  function zavriPanely() {
    $('#bok')?.classList.remove('otevreny'); $('#zaves')?.classList.remove('vid');
  }
  function nastavHash() {
    const h = aktivni ? `#u=${aktivni.id}` : '';
    history.replaceState(null, '', location.pathname + h);
  }
  function cilZHashe() {
    const m = location.hash.match(/u=([\w-]+)/); if (!m) return null;
    return { id: m[1] };
  }
  function otevri(id) {
    ulozKoncept();
    aktivni = ulohy.find((u) => u.id === id) || null;
    upravujiZpravu = -1;
    nastavHash(); nactiKoncept();
    vykresliSeznam(); vykresliKonverzaci(true);
    LS.set('pb_posledni', aktivni ? aktivni.id : null);
  }
  function novy() {
    ulozKoncept();
    aktivni = null; upravujiZpravu = -1;
    nastavHash(); nactiKoncept(); vykresliSeznam(); vykresliKonverzaci();
    LS.set('pb_posledni', null);
    zavriPanely(); $('#dotaz').focus();
  }
  $('#btnNovy').addEventListener('click', novy);
  function vykresliTitul() {
    vykresliAgentVyber();
    $('#titul').textContent = aktivni ? aktivni.nazev || 'Chat' : 'Nový chat';
    document.title = (aktivni ? aktivni.nazev + ' – ' : '') + 'PushButtON';
  }

  // ───────── konverzace ─────────
  function prilohyHtml(z) {
    if (!z.prilohy?.length) return '';
    return `<div class="zp-prilohy">${z.prilohy.map((p) => `<span class="cip" title="${esc(p.nazev)}${p.jenLokalne && !p.blok ? ' – obsah je jen na zařízení, kde byl nahrán' : ''}">${p.nahled ? `<img src="${p.nahled}" alt="">` : `<b>${esc(p.druh || '')}</b>`}${esc(p.nazev)}</span>`).join('')}</div>`;
  }
  function premysleniHtml(z) {
    let h = '';
    if (z.premysleni) {
      const s = z.premysleniOd && z.premysleniDo ? Math.max(1, Math.round((z.premysleniDo - z.premysleniOd) / 1000)) : 0;
      const nadpis = z.bezi && !z.premysleniDo ? 'Přemýšlím…' : s ? `Přemýšlení ${s} s` : 'Přemýšlení';
      h += `<details class="premysleni"${z.bezi && !z.premysleniDo ? ' open' : ''}><summary>${IK.bulb}<span>${nadpis}</span>${IK.chev}</summary><div class="md">${mdHtml(z.premysleni)}</div></details>`;
    }
    const kroky = (z.hledani || []).map((x) => `<div class="hledani-krok${x.chyba ? ' chyba-krok' : ''}">${x.druh && x.druh !== 'web' ? IK.doc : IK.globe}<span>${krokText(x)}</span>${x.pocet ? `<small>${x.pocet} ${tvar(x.pocet, 'výsledek', 'výsledky', 'výsledků')}</small>` : ''}${x.chyba ? '<small>nepodařilo se</small>' : ''}</div>`);
    // agent s nástroji: po dokončení se kroky sbalí
    if (kroky.length > 4 && !z.bezi) h += `<details class="premysleni agent-kroky"><summary>${IK.doc}<span>Agent: ${kroky.length} ${tvar(kroky.length, 'krok', 'kroky', 'kroků')} (podklady, předpisy, web, výpočty)</span>${IK.chev}</summary>${kroky.join('')}</details>`;
    else h += kroky.join('');
    return h;
  }
  // Popis kroku agenta (web, archiv, předpisy, registry, Hlídač státu, výpočty)
  const NAZVY_KROKU = {
    hledej_v_podkladech: (v) => `Archiv: „${v.dotaz || ''}“`, cti_podklad: (v) => (v.zdroj ? 'Čtu podklad z archivu' : 'Procházím archiv podkladů'),
    predpis_hledej: (v) => `Předpisy: „${v.dotaz || ''}“`, predpis_ustanoveni: (v) => `Předpis ${v.predpis || ''}${v.paragraf && v.paragraf !== 'seznam' ? ' § ' + v.paragraf : ''}`,
    subjekt_ares: (v) => `ARES: ${v.ico || v.nazev || ''}`, misto_ruian: (v) => `Katastr a RÚIAN: ${v.adresa || ''}`,
    search_public_tenders: () => 'Hlídač státu: srovnatelné zakázky', get_public_tender_detail: () => 'Hlídač státu: detail zakázky',
    search_contracts: () => 'Hlídač státu: smlouvy', get_contract_detail: () => 'Hlídač státu: detail smlouvy', list_public_tender_cpv_groups: () => 'Hlídač státu: CPV skupiny',
    web_fetch: (v) => { try { const u = new URL(v.url); return `Čtu: ${u.hostname}${u.pathname.length > 1 ? u.pathname.slice(0, 40) : ''}`; } catch { return 'Čtu stránku'; } },
  };
  function krokText(x) {
    if (!x.druh || x.druh === 'web') return x.dotaz ? `Hledám: „${esc(x.dotaz)}“` : 'Hledám na webu…';
    if (x.druh === 'vypocet') return 'Počítám (Python)';
    const f = NAZVY_KROKU[x.nazev];
    return esc(f ? f(x.vstup || {}) : x.nazev || 'Pracuji…');
  }
  function zdrojeHtml(z) {
    if (!z.zdroje?.length || z.bezi) return '';
    const dom = (url) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return url; } };
    return `<details class="zdroje"><summary>${IK.globe}<span>Zdroje (${z.zdroje.length})</span>${IK.chev}</summary><ol>${z.zdroje.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener noreferrer">${esc(x.title)}</a><small>${esc(dom(x.url))}</small></li>`).join('')}</ol></details>`;
  }
  function zpravaHtml(u, z, i) {
    if (z.role === 'user') {
      if (upravujiZpravu === i) return `<div class="zp uziv" data-i="${i}">${prilohyHtml(z)}<form class="uprava" data-i="${i}"><textarea rows="3">${esc(z.text || '')}</textarea><div class="uprava-tl"><button type="button" class="tl" data-akce="zrusit-upravu" data-i="${i}">Zrušit</button><button type="submit" class="tl hlavni-tl">Odeslat</button></div></form></div>`;
      return `<div class="zp uziv" data-i="${i}">${prilohyHtml(z)}${z.text ? `<div class="bublina">${esc(z.text).replace(/\n/g, '<br>')}</div>` : ''}<div class="zp-akce uziv-akce">${verzeHtml(z, i)}${z.text ? `<button class="odkaz" data-akce="kopirovat" data-i="${i}" title="Kopírovat">${IK.copy}</button>` : ''}<button class="odkaz" data-akce="upravit" data-i="${i}" title="Upravit zprávu">${IK.edit}</button></div></div>`;
    }
    const chyba = z.chyba ? `<div class="zp-chyba">${esc(z.chyba)} <button class="odkaz" data-akce="znovu" data-i="${i}">${IK.redo} Zkusit znovu</button></div>` : '';
    const r = rozeber(z);
    if (z.bezi && !r.telo) return `<div class="zp ai" data-i="${i}">${premysleniHtml(z)}${z.premysleni || z.hledani ? '' : '<div class="premyslim"><i class="bezi-tecka"></i> Přemýšlím…</div>'}</div>`;
    const vzory = vzoryChatu(u);
    const akce = z.text && !z.bezi ? `<div class="zp-akce">
        ${verzeHtml(z, i)}
        <button class="odkaz" data-akce="kopirovat" data-i="${i}">${IK.copy} Kopírovat</button>
        ${vzory.length ? `<button class="odkaz" data-akce="word" data-i="${i}" title="Stáhnout jako Word ve vzorovém dokumentu">${IK.doc} Word</button>` : ''}
        ${maRozpocet(z) ? `<button class="odkaz" data-akce="excel" data-i="${i}" title="Slepý rozpočet do Excelu – se vzorci, žluté buňky pro ceny uchazeče">${IK.doc} Excel</button>` : ''}
        ${i === u.zpravy.length - 1 ? `<button class="odkaz" data-akce="znovu" data-i="${i}">${IK.redo} Znovu</button>` : ''}
        <span class="model">${esc(MODELY[z.model] || '')}</span></div>` : '';
    if (r.typ === 'dokument') {
      const vz = najdiVzor(u, r.vzor);
      const hlava = `<div class="dok-hlava">${IK.doc}<span><b>Dokument</b>${vz ? ` · vzor ${esc(vz.nazev)}` : ''}</span>${!z.bezi && maRozpocet(z) ? `<button class="tl" data-akce="excel" data-i="${i}">Rozpočet Excel</button>` : ''}${!z.bezi && vz ? `<button class="tl hlavni-tl" data-akce="word" data-i="${i}">Stáhnout Word</button>` : z.bezi ? '<small>píšu…</small>' : ''}</div>`;
      return `<div class="zp ai" data-i="${i}">${premysleniHtml(z)}${r.uvod ? `<div class="md">${mdChat(r.uvod)}</div>` : ''}<div class="dok">${hlava}<div class="md dok-telo">${mdChat(r.telo || '')}${z.bezi ? '<span class="kurzor"></span>' : ''}</div></div>${zdrojeHtml(z)}${chyba}${akce}</div>`;
    }
    return `<div class="zp ai${r.typ === 'dotaz' ? ' dotaz' : ''}" data-i="${i}">${premysleniHtml(z)}<div class="md">${mdChat(r.telo || '')}${z.bezi ? '<span class="kurzor"></span>' : ''}</div>${zdrojeHtml(z)}${chyba}${akce}</div>`;
  }
  function uvodHtml() {
    const a = agentPodle(vybranyAgent);
    if (a) {
      const navrhy = a.navrhy?.length ? a.navrhy : ['Co umíš?'];
      const info = [a.zdroju ? `${a.zdroju} ${tvar(a.zdroju, 'zdroj', 'zdroje', 'zdrojů')} informací` : '', a.vzory.length ? `${a.vzory.length} ${tvar(a.vzory.length, 'vzorový dokument', 'vzorové dokumenty', 'vzorových dokumentů')}` : '', !heslo && token && a.kredity > 1 ? `dotaz stojí ${a.kredity} kredity` : ''].filter(Boolean).join(' · ');
      return `<div class="uvod">${agentZnak(a, true)}<h2>${esc(a.nazev)}</h2><p>${esc(a.popis || 'Agent PushButtON.')}${info ? `<br><small>${esc(info)}</small>` : ''}</p>
      <div class="navrhy">${navrhy.map((t) => `<button class="navrh" data-text="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>`;
    }
    return `<div class="uvod"><h2>Dobrý den${N.jmeno && prihlasen() ? ', ' + esc(N.jmeno.split(' ')[0]) : ''}.</h2><p>Na co se chcete zeptat? Můžete přiložit PDF, Word, Excel i fotky.</p>
      <div class="navrhy">${['Shrň mi přiložený dokument', 'Pomoz mi napsat e-mail dodavateli', 'Vysvětli rozdíl mezi revizí a kontrolou'].map((t) => `<button class="navrh" data-text="${esc(t)}">${esc(t)}</button>`).join('')}</div></div>
      ${vzPanelHtml()}`;
  }
  function vzPanelHtml() {
    const v = vzVyber, d = vzDok(v.dokument);
    const dlazdice = VZ.dokumenty.map(([k, nazev, pod, ik]) => `<button class="vz-dok${v.dokument === k ? ' vybrano' : ''}" data-vz-dok="${k}" data-hledat="${esc(bezDiak(nazev + ' ' + pod))}" aria-pressed="${v.dokument === k}">${ik}<b>${esc(nazev)}</b><small>${esc(pod)}</small></button>`).join('');
    return `<section class="vz" aria-label="Veřejné zakázky">
      <div class="vz-hlava"><h3>Veřejné zakázky</h3><span>Dokument podle aktuálního znění zákona č. 134/2016 Sb. a prováděcích předpisů z e-Sbírky</span></div>
      <div class="vz-radek">
        <div class="vz-seg" role="group" aria-label="Druh zakázky">${VZ.druhy.map(([k, n, ik]) => `<button class="${v.druh === k ? 'vybrano' : ''}" data-vz-druh="${k}" aria-pressed="${v.druh === k}">${ik}<span>${n}</span></button>`).join('')}</div>
        <div class="vz-seg mala" role="group" aria-label="Režim zakázky">${VZ.rezimy.map(([k, n]) => `<button class="${v.rezim === k ? 'vybrano' : ''}" data-vz-rezim="${k}" aria-pressed="${v.rezim === k}"><span>${n}</span></button>`).join('')}</div>
      </div>
      <div class="vz-hledat">${IK.search}<input type="search" id="vzHledat" placeholder="Jaký dokument připravujete? Např. smlouva, kvalifikace, výkaz…"></div>
      <div class="vz-mrizka" id="vzMrizka">${dlazdice}</div>
      <p class="vz-prazdne skryt" id="vzPrazdne">Takový dokument zatím v nabídce není – napište, co potřebujete, rovnou do chatu.</p>
      ${d ? `<div class="vz-vybrano">${IK.check}<span><b>${esc(vzPopis(v))}</b> – popište zakázku níže (předmět, místo, termín, předpokládaná hodnota, zvláštní požadavky). Můžete přiložit projekt nebo rozpočet.</span><button class="ikona mala" data-vz-zrusit title="Zrušit výběr">${IK.x}</button></div>` : ''}
    </section>`;
  }
  const bezDiak = (t) => String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  function vzPlaceholder() {
    const d = !aktivni && vzDok(vzVyber.dokument);
    const ta = $('#dotaz'); if (!ta) return;
    ta.placeholder = d ? `${d[1]} – popište zakázku…` : 'Napište zprávu…';
    const st = $('#stavVz'); if (!st) return;
    const v = aktivni ? aktivni.vz : (vzDok(vzVyber.dokument) ? vzVyber : null);
    st.innerHTML = v ? `<span class="vz-stitek" title="Veřejná zakázka – předpisy z e-Sbírky">§</span><span>${esc(vzPopis(v))}</span>` : '';
  }
  function vykresliKonverzaci(dolu) {
    vykresliTitul();
    const el = $('#sloupec'), obal = $('#zpravy');
    const blizkoDna = obal.scrollHeight - obal.scrollTop - obal.clientHeight < 80;
    el.innerHTML = aktivni && aktivni.zpravy.length ? aktivni.zpravy.map((z, i) => zpravaHtml(aktivni, z, i)).join('') : uvodHtml();
    if (dolu || blizkoDna) obal.scrollTop = obal.scrollHeight;
    vzPlaceholder();
    nastavOdesilani();
  }
  let ramec = 0;
  function obnovPosledni(u) {
    if (aktivni !== u || ramec) return;
    ramec = requestAnimationFrame(() => {
      ramec = 0;
      const i = u.zpravy.length - 1, uzel = $(`#sloupec .zp[data-i="${i}"]`);
      if (!uzel) return vykresliKonverzaci(true);
      const obal = $('#zpravy'); const blizkoDna = obal.scrollHeight - obal.scrollTop - obal.clientHeight < 120;
      uzel.outerHTML = zpravaHtml(u, u.zpravy[i], i);
      if (blizkoDna) obal.scrollTop = obal.scrollHeight;
    });
  }
  $('#sloupec').addEventListener('click', async (e) => {
    const vzb = e.target.closest('[data-vz-dok],[data-vz-druh],[data-vz-rezim],[data-vz-zrusit]');
    if (vzb) {
      if (vzb.dataset.vzDok) vzVyber.dokument = vzVyber.dokument === vzb.dataset.vzDok ? '' : vzb.dataset.vzDok;
      else if (vzb.dataset.vzDruh) vzVyber.druh = vzb.dataset.vzDruh;
      else if (vzb.dataset.vzRezim !== undefined) vzVyber.rezim = vzb.dataset.vzRezim;
      else vzVyber.dokument = '';
      ulozVz(); vykresliKonverzaci();
      if (vzVyber.dokument && vzb.dataset.vzDok) $('#dotaz').focus();
      return;
    }
    const n = e.target.closest('.navrh'); if (n) { $('#dotaz').value = n.dataset.text; autoVyska(); $('#dotaz').focus(); return; }
    const b = e.target.closest('[data-akce]'); if (!b || !aktivni) return;
    if (b.dataset.akce === 'kod') { const t = b.parentElement.querySelector('pre')?.textContent || ''; return kopirujText(t); }
    const i = +b.dataset.i, z = aktivni.zpravy[i];
    if (b.dataset.akce === 'vetev') return prepniVetev(aktivni, i, +b.dataset.k);
    if (b.dataset.akce === 'upravit') {
      if (bezi) return toast('Počkejte na dokončení odpovědi');
      upravujiZpravu = i; vykresliKonverzaci();
      const ta = $(`.uprava[data-i="${i}"] textarea`); if (ta) { ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length); ta.style.height = Math.min(ta.scrollHeight + 2, 320) + 'px'; }
      return;
    }
    if (b.dataset.akce === 'zrusit-upravu') { upravujiZpravu = -1; return vykresliKonverzaci(); }
    if (b.dataset.akce === 'kopirovat' && z.role === 'user') return kopirujText(z.text || '');
    if (b.dataset.akce === 'kopirovat') { const t = rozeber(z).telo; kopirujText(t, mdHtml(t)); }
    else if (b.dataset.akce === 'znovu') znovu(aktivni);
    else if (b.dataset.akce === 'word') nabidniVzory(b, aktivni, z);
    else if (b.dataset.akce === 'excel') stahniRozpocet(aktivni, z);
  });
  $('#sloupec').addEventListener('input', (e) => {
    if (e.target.id !== 'vzHledat') return;
    const q = bezDiak(e.target.value).split(/\s+/).filter(Boolean);
    let n = 0;
    for (const b of document.querySelectorAll('#vzMrizka .vz-dok')) { const ok = q.every((w) => b.dataset.hledat.includes(w)); b.classList.toggle('skryt', !ok); if (ok) n++; }
    $('#vzPrazdne').classList.toggle('skryt', n > 0);
  });
  $('#sloupec').addEventListener('submit', (e) => {
    const f = e.target.closest('.uprava'); if (!f || !aktivni) return;
    e.preventDefault(); odeslatUpravu(aktivni, +f.dataset.i, f.querySelector('textarea').value);
  });
  $('#sloupec').addEventListener('keydown', (e) => {
    const f = e.target.closest?.('.uprava'); if (!f) return;
    if (e.key === 'Escape') { upravujiZpravu = -1; vykresliKonverzaci(); }
    else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !matchMedia('(pointer:coarse)').matches) { e.preventDefault(); f.requestSubmit(); }
  });
  async function kopirujText(text, html) {
    try {
      if (html && window.ClipboardItem) await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([html], { type: 'text/html' }), 'text/plain': new Blob([text], { type: 'text/plain' }) })]);
      else await navigator.clipboard.writeText(text);
      toast('Zkopírováno');
    } catch { try { await navigator.clipboard.writeText(text); toast('Zkopírováno'); } catch { toast('Kopírování se nepodařilo'); } }
  }

  // ───────── volání API ─────────
  async function zavolej(telo, signal, priTextu) {
    const r = await fetch('/api/zprava', { method: 'POST', signal, headers: { 'content-type': 'application/json', ...authHl() }, body: JSON.stringify(telo) });
    if (!r.ok) {
      let m = `Chyba serveru (${r.status}).`; try { m = (await r.json()).chyba || m; } catch {}
      if (r.status === 402 && ucet) { ucet.kredity = 0; LS.set('pb_ucet', ucet); vykresliKredity(); }
      if (r.status === 403 && token) nactiUcet();
      const e = new Error(m); e.status = r.status; throw e;
    }
    const kr = r.headers.get('x-kredity');
    if (kr != null && ucet) { ucet.kredity = +kr; LS.set('pb_ucet', ucet); vykresliKredity(); }
    const ctec = r.body.getReader(), dec = new TextDecoder();
    let buf = '', text = '', stop = null, poNastroji = false; const usage = { vstup: 0, vystup: 0 };
    const st = { premysleni: '', hledani: [], zdroje: [] }; const json = {}; // json: rozepsané vstupy nástrojů podle indexu bloku
    const zdroj = (url, title) => { if (url && !st.zdroje.some((x) => x.url === url)) st.zdroje.push({ url, title: title || url }); };
    for (;;) {
      const { done, value } = await ctec.read(); if (done) break;
      buf += dec.decode(value, { stream: true });
      let k;
      while ((k = buf.indexOf('\n\n')) >= 0) {
        const ud = buf.slice(0, k); buf = buf.slice(k + 2);
        for (const l of ud.split('\n')) {
          if (!l.startsWith('data:')) continue;
          let d; try { d = JSON.parse(l.slice(5)); } catch { continue; }
          if (d.type === 'content_block_delta' && d.delta?.type === 'text_delta') { text += d.delta.text; if (priTextu) priTextu(text, st); }
          else if (d.type === 'content_block_delta' && d.delta?.type === 'thinking_delta') { st.premysleni += d.delta.thinking || ''; if (priTextu) priTextu(text, st); }
          else if (d.type === 'content_block_delta' && d.delta?.type === 'input_json_delta') json[d.index] = (json[d.index] || '') + (d.delta.partial_json || '');
          else if (d.type === 'content_block_delta' && d.delta?.type === 'citations_delta') { zdroj(d.delta.citation?.url, d.delta.citation?.title); if (priTextu) priTextu(text, st); }
          else if (d.type === 'content_block_start' && ['server_tool_use', 'mcp_tool_use'].includes(d.content_block?.type)) {
            // agent může v jedné odpovědi volat mnoho nástrojů (a stream navazuje přes víc požadavků) – krok se páruje podle id
            const b = d.content_block, n = b.name || '';
            const druh = b.type === 'mcp_tool_use' ? 'nastroj' : n === 'web_search' ? 'web' : /code_execution/.test(n) ? 'vypocet' : 'nastroj';
            json[d.index] = ''; st.hledani.push({ druh, nazev: n, dotaz: '', i: d.index, id: b.id, otevreny: true }); poNastroji = true; if (priTextu) priTextu(text, st);
          }
          else if (d.type === 'content_block_start' && d.content_block?.type === 'text' && poNastroji) { if (text && !/\n\s*$/.test(text)) text += '\n\n'; poNastroji = false; }
          else if (d.type === 'content_block_start' && /_tool_result$/.test(d.content_block?.type || '')) {
            const b = d.content_block, h = st.hledani.find((x) => x.id === b.tool_use_id);
            if (h) { if (Array.isArray(b.content) && b.type === 'web_search_tool_result') h.pocet = b.content.length; if (b.is_error || /error/.test(b.content?.type || '')) h.chyba = true; }
            if (priTextu) priTextu(text, st);
          }
          else if (d.type === 'content_block_stop' && json[d.index] != null) { const h = st.hledani.find((x) => x.i === d.index && x.otevreny); if (h) { h.otevreny = false; try { const v = JSON.parse(json[d.index] || '{}'); h.dotaz = v.query || ''; h.vstup = v; } catch {} } delete json[d.index]; if (priTextu) priTextu(text, st); }
          else if (d.type === 'message_start') usage.vstup = d.message?.usage?.input_tokens || 0;
          else if (d.type === 'message_delta') { usage.vystup = d.usage?.output_tokens || 0; stop = d.delta?.stop_reason; }
          else if (d.type === 'error') throw new Error(d.error?.message || 'Chyba při generování odpovědi.');
        }
      }
    }
    return { text, usage, stop, ...st };
  }

  function systemovyPokyn() {
    const kdo = N.jmeno ? `Uživatel: ${N.jmeno}${N.funkce ? ', ' + N.funkce : ''}${N.firma ? ', ' + N.firma : ''}.` : '';
    const zaklad = [`Jsi PushButtON, pracovní AI asistent, kterého vytvořil PushButton. Dnes je ${S.datumCz()}.`, kdo, 'Odpovídej česky, pokud uživatel nepíše jinak. Věcně, přesně, bez úvodních frází typu „Jistě“. Údaje si nevymýšlej.',
      'Když neznáš jméno konkrétní osoby (kolegy, adresáta, dodavatele, vedoucího), nevymýšlej ho a nevkládej místo něj zástupnou značku – piš obecně bez jména (např. „kolega z provozu“, „odpovědný pracovník“, „vedení střediska“, oslovení „Dobrý den,“). Text tak bude rovnou použitelný a uživatel si ho případně upraví.',
      'Chybějící údaje: do textu nikdy nepiš pokyny ani zástupné značky typu [doplnit], „DOPLNIT“ nebo „upravte podle potřeby“. Místo toho vždy navrhni konkrétní, rozumnou hodnotu nebo formulaci (obvyklou pro daný typ dokumentu a situaci) a označ ji číslem poznámky horním indexem (¹, ², ³…). Poznámky uveď na konci textu pod vodorovnou čarou (---) v krátké sekci **Poznámky**: z čeho návrh vychází a co je dobré ověřit. Když chybí údaj tak zásadní, že bez něj nejde rozumně pokračovat (např. předmět nebo rozsah zakázky), napiš nejdřív, co můžeš, a na konci se zeptej – vždy se 2–3 konkrétními návrhy odpovědí, ze kterých si uživatel vybere.',
      jePS() ? 'Uživatel je pracovník Pražských služeb, a.s. Když tvoje odpověď obsahuje text dokumentu (zpráva, dopis, poptávka, záznam, technický nebo jiný úřední text), zeptej se na úplném konci jednou krátkou větou, zda ho chce rovnou ve Wordu v šabloně Pražských služeb. Když souhlasí, napiš dokument znovu celý a začni ho samostatným řádkem [[DOKUMENT: Pražské služby]]; do takového dokumentu už nedávej žádné otázky ani komentáře k uživateli, jen text dokumentu (včetně případných poznámek pod čarou). Název dokumentu napiš jako nadpis „#“. Údaje o zpracovateli a datum doplní šablona sama.' : '',
      webZapnuty() ? 'Máš k dispozici hledání na webu. Použij ho, když otázka vyžaduje aktuální nebo ověřitelné údaje (ceny, předpisy, kontakty, novinky); české zdroje upřednostni. Fakta z webu opírej o citace.' : '',
      N.pokyny ? `Osobní pokyny uživatele (dodržuj je, pokud neodporují zadání):\n${N.pokyny}` : ''];
    return [...zaklad, 'Formátuj Markdownem: krátké odstavce, nadpisy ##, odrážky, tučné zvýraznění a tabulky. Nepiš HTML. Programový kód jen když o něj uživatel výslovně žádá. Když uživatel chce e-mail, dopis nebo dokument, napiš rovnou celý text, který si může zkopírovat.'].filter(Boolean).join('\n\n');
  }


  function zpravyProApi(zpravy) {
    const out = [];
    for (const z of zpravy) {
      if (z.role === 'user') {
        const obsah = [];
        for (const p of z.prilohy || []) {
          if (p.blok) obsah.push(p.blok);
          else obsah.push({ type: 'text', text: `[Příloha „${p.nazev}“ není na tomto zařízení k dispozici.]` });
        }
        obsah.push({ type: 'text', text: z.text || 'Zpracuj přiložené podklady.' });
        const pred = out[out.length - 1];
        if (pred && pred.role === 'user') pred.content.push(...obsah); else out.push({ role: 'user', content: obsah });
      } else if (z.text && !z.chyba?.startsWith('Odpověď se nedokončila')) {
        const pred = out[out.length - 1];
        if (pred && pred.role === 'assistant') pred.content += '\n\n' + z.text; else out.push({ role: 'assistant', content: z.text });
      }
    }
    while (out.length && out[out.length - 1].role === 'assistant') out.pop();
    return out;
  }

  // ───────── odeslání ─────────
  async function odeslat() {
    if (bezi) { bezi.ctrl.abort(); return; }
    const text = $('#dotaz').value.trim();
    if (!text && !prilohy.length) { $('#dotaz').focus(); return; }
    if (prilohy.some((p) => p.prace)) return toast('Počkejte, soubory se ještě zpracovávají');
    if (!prihlasen()) return chciHeslo(odeslat);
    if (!aktivni) {
      const k = LS.get(KONCEPT, {}); delete k.nova; LS.set(KONCEPT, k);
      aktivni = { id: noveId(), nazev: (text || prilohy[0]?.nazev || 'Nový chat').replace(/\s+/g, ' ').slice(0, 60), vytvoreno: Date.now(), upraveno: Date.now(), zpravy: [] };
      if (vybranyAgent && agentPodle(vybranyAgent)) aktivni.agent = vybranyAgent;
      if (vzDok(vzVyber.dokument)) { aktivni.vz = { druh: vzVyber.druh, dokument: vzVyber.dokument, rezim: vzVyber.rezim }; vzVyber.dokument = ''; ulozVz(); }
      ulohy.push(aktivni);
    } else { const k = LS.get(KONCEPT, {}); delete k[aktivni.id]; LS.set(KONCEPT, k); }
    const u = aktivni;
    u.zpravy.push({ role: 'user', text, prilohy: prilohy.map(({ nazev, druh, blok, nahled, velikost: v }) => ({ nazev, druh, blok, nahled, velikost: v })), cas: Date.now() });
    prilohy = []; ulozPrilohy(); vykresliKarty(); $('#dotaz').value = ''; autoVyska();
    await generuj(u);
  }
  async function generuj(u, vetevNa = -1) {
    const ag = agentPodle(u.agent);
    const odp = { role: 'assistant', text: '', model: ag?.model || N.model, cas: Date.now(), bezi: true };
    if (vetevNa >= 0) novaVetev(u, vetevNa, odp); else u.zpravy.push(odp);
    u.upraveno = Date.now();
    nastavHash(); vykresliKonverzaci(true); vykresliSeznam();
    await ulozUlohu(u, false);
    const telo = { model: N.model, system: systemovyPokyn(), messages: zpravyProApi(u.zpravy.slice(0, -1)), max_tokens: N.premysleni ? 32000 : 16000, premysleni: !!N.premysleni };
    if (webZapnuty(u)) telo.web = { max_uses: 5 };
    if (u.agent) telo.agent = u.agent;
    if (u.vz) telo.vz = u.vz;
    if (sVlastnimKlicem()) telo.vlastniKlic = vlastniKlic;
    if (JSON.stringify(telo).length > 28 * 1048576) {
      u.zpravy.pop(); odp.bezi = false;
      toast('Přílohy v tomto chatu jsou dohromady větší než 28 MB – založte nový chat'); vykresliKonverzaci(); return;
    }
    const ctrl = new AbortController(); bezi = { u, odp, ctrl }; nastavOdesilani();
    let posledniUlozeni = Date.now();
    try {
      const v = await zavolej(telo, ctrl.signal, (t, st) => {
        if (st.premysleni && !odp.premysleniOd) odp.premysleniOd = Date.now();
        if (t && odp.premysleniOd && !odp.premysleniDo) odp.premysleniDo = Date.now();
        odp.text = t; odp.premysleni = st.premysleni || undefined;
        odp.hledani = st.hledani.length ? st.hledani.map(({ druh, nazev, dotaz, pocet, chyba, vstup }) => ({ druh, nazev, dotaz, pocet, chyba, vstup: vstup && { dotaz: vstup.dotaz, zdroj: vstup.zdroj, predpis: vstup.predpis, paragraf: vstup.paragraf, ico: vstup.ico, nazev: vstup.nazev, adresa: vstup.adresa, url: vstup.url } })) : undefined;
        odp.zdroje = st.zdroje.length ? st.zdroje.slice(0, 30) : undefined;
        obnovPosledni(u);
        if (Date.now() - posledniUlozeni > 1500) { posledniUlozeni = Date.now(); DB.uloz('ulohy', u); }
      });
      odp.usage = v.usage;
      if (v.stop === 'max_tokens') odp.chyba = 'Odpověď je zkrácená – dosáhla maximální délky. Napište „pokračuj“.';
      else if (v.stop === 'refusal') odp.chyba = 'Na tuto žádost PushButtON neodpoví. Zkuste ji formulovat jinak.';
      else if (v.stop === 'pause_turn') odp.chyba = 'Práce trvala příliš dlouho a byla přerušena. Napište „pokračuj“.';
      if (odp.premysleniOd && !odp.premysleniDo) odp.premysleniDo = Date.now();
    } catch (e) {
      if (e.status === 401) { odhlasit(); }
      if (e.status === 402) toast('Došly vám kredity – dokoupíte je v Nastavení');
      odp.chyba = e.name === 'AbortError' ? (odp.text ? 'Zastaveno.' : 'Zastaveno před odpovědí.') : e.message;
    }
    odp.bezi = false; bezi = null; u.upraveno = Date.now();
    if (!odp.text && !odp.chyba) odp.chyba = 'Prázdná odpověď.';
    await ulozUlohu(u);
    vykresliSeznam();
    if (aktivni === u) vykresliKonverzaci();
    nastavOdesilani();
    if (!prihlasen()) chciHeslo();
    if (odp.text && !u.nazevRucne && !u.pojmenovano) pojmenuj(u);
  }
  async function znovu(u) {
    if (bezi) return;
    if (!prihlasen()) return chciHeslo(() => znovu(u));
    const posl = u.zpravy[u.zpravy.length - 1];
    // Hotová odpověď se nezahodí – nová vznikne jako další verze (přepínač ‹ 2 / 2 ›)
    if (posl && posl.role === 'assistant' && posl.text && u.zpravy.length >= 2) return generuj(u, u.zpravy.length - 1);
    while (u.zpravy.length && u.zpravy[u.zpravy.length - 1].role === 'assistant') u.zpravy.pop();
    if (!u.zpravy.length) return;
    await generuj(u);
  }

  // ───────── verze (větve) konverzace ─────────
  // Zpráva v místě větvení drží vetve = [ocas0, ocas1, …] (každý ocas = zprávy od tohoto místa do konce) a vetev = index aktuální.
  const projdiZpravy = (zs, f) => { for (const z of zs || []) { if (!z) continue; f(z); for (const t of z.vetve || []) projdiZpravy(t, f); } };
  function ulozVetev(u, b) {
    const z = u.zpravy[b];
    z.vetve[z.vetev] = u.zpravy.slice(b).map((x, j) => (j ? x : { ...x, vetve: undefined, vetev: undefined }));
    return z.vetve;
  }
  function novaVetev(u, b, nova) {
    const z = u.zpravy[b];
    if (!z.vetve) { z.vetve = []; z.vetev = 0; }
    const V = ulozVetev(u, b);
    Object.assign(nova, { vetve: V, vetev: V.length }); V.push(null);
    u.zpravy = u.zpravy.slice(0, b).concat([nova]);
  }
  async function prepniVetev(u, b, k) {
    if (bezi) return toast('Počkejte na dokončení odpovědi');
    const z = u.zpravy[b]; if (!z?.vetve) return;
    const V = ulozVetev(u, b), t = V[k]; if (!t) return;
    u.zpravy = u.zpravy.slice(0, b).concat([Object.assign({}, t[0], { vetve: V, vetev: k })], t.slice(1));
    u.upraveno = Date.now(); await ulozUlohu(u); vykresliKonverzaci();
  }
  const verzeHtml = (z, i) => (z.vetve && z.vetve.length > 1 ? `<span class="verze-nav"><button class="ikona mala" data-akce="vetev" data-k="${z.vetev - 1}" data-i="${i}" ${z.vetev ? '' : 'disabled'} title="Předchozí verze">${IK.left}</button><span>${z.vetev + 1} / ${z.vetve.length}</span><button class="ikona mala" data-akce="vetev" data-k="${z.vetev + 1}" data-i="${i}" ${z.vetev < z.vetve.length - 1 ? '' : 'disabled'} title="Další verze">${IK.right}</button></span>` : '');
  let upravujiZpravu = -1;
  async function odeslatUpravu(u, i, text) {
    if (bezi) return;
    if (!prihlasen()) return chciHeslo(() => odeslatUpravu(u, i, text));
    const puv = u.zpravy[i];
    upravujiZpravu = -1;
    if (!text.trim() && !puv.prilohy?.length) return vykresliKonverzaci();
    novaVetev(u, i, { role: 'user', text: text.trim(), prilohy: puv.prilohy, cas: Date.now() });
    await generuj(u);
  }
  async function pojmenuj(u) {
    u.pojmenovano = true;
    const prvni = u.zpravy.find((z) => z.role === 'user'), odp = u.zpravy.find((z) => z.role === 'assistant' && z.text);
    try {
      const v = await zavolej({ ucel: 'nazev', model: 'claude-haiku-5-5', max_tokens: 40, system: 'Vymysli krátký český název chatu (2–6 slov) podle zadání. Odpověz jen názvem, bez uvozovek a tečky.', messages: [{ role: 'user', content: `Zadání: ${(prvni?.text || prvni?.prilohy?.map((p) => p.nazev).join(', ') || '').slice(0, 1500)}\n\nZačátek odpovědi: ${(odp ? rozeber(odp).telo : '').slice(0, 600)}` }] });
      const n = v.text.trim().replace(/^["„]|["“.]$/g, '').slice(0, 70);
      if (n && !u.nazevRucne) { u.nazev = n; await ulozUlohu(u); vykresliSeznam(); if (aktivni === u) vykresliTitul(); }
    } catch { /* název je jen bonus */ }
  }

  // ───────── agenti ─────────
  function webZapnuty(u) { const a = agentPodle(agentChatu(u === undefined ? aktivni : u)); return a?.web === 'zapnuto' ? true : a?.web === 'vypnuto' ? false : !!N.web; }
  function agentZnak(a, velky) {
    const t = a.ikona || (a.nazev || '?').trim().charAt(0).toUpperCase();
    return `<span class="agent-znak${velky ? ' velky' : ''}" style="--ag:${esc(a.barva || '#f2c12e')}">${esc(t)}</span>`;
  }
  async function nactiAgenty() {
    if (!prihlasen()) return;
    try {
      const r = await fetch('/api/agenti', { headers: authHl() });
      if (!r.ok) return;
      agenti = (await r.json()).agenti || []; LS.set('pb_agenti', agenti);
    } catch { return; }
    if (vybranyAgent && !agentPodle(vybranyAgent)) { vybranyAgent = ''; LS.set('pb_agent', ''); }
    vykresliKonverzaci();
  }
  function vykresliAgentVyber() {
    const sel = $('#agent'); if (!sel) return;
    const id = agentChatu(aktivni && aktivni.zpravy.length ? aktivni : null);
    const zname = agenti.filter((a) => a.aktivni !== false || a.id === id);
    sel.classList.toggle('skryt', !zname.length && !id);
    const neznamy = id && !agentPodle(id) ? `<option value="${esc(id)}">${esc(aktivni?.agentNazev || 'Smazaný agent')}</option>` : '';
    sel.innerHTML = `<option value="">PushButtON</option>${zname.map((a) => `<option value="${esc(a.id)}">${esc(a.nazev)}${a.aktivni === false ? ' (vypnutý)' : a.viditelnost === 'spravce' && heslo ? ' (jen správce)' : ''}</option>`).join('')}${neznamy}`;
    sel.value = id;
    const pevny = !!(aktivni && aktivni.zpravy.length);
    sel.disabled = pevny;
    sel.title = pevny ? 'Agent je pro tento chat pevně daný – pro jiného agenta založte nový chat' : 'Agent pro nový chat';
    const a = agentPodle(id);
    $('#stavAgent').innerHTML = a && pevny ? `${agentZnak(a)}<span>${esc(a.nazev)}</span>` : '';
    vykresliPrepinace();
  }
  $('#agent').addEventListener('change', (e) => {
    vybranyAgent = e.target.value; LS.set('pb_agent', vybranyAgent);
    if (aktivni && aktivni.zpravy.length) return;
    vykresliPrepinace(); vykresliKonverzaci(); $('#dotaz').focus();
  });
  // Vestavěná šablona Pražských služeb pro jejich pracovníky (e-mail @psas.cz nebo firma v nastavení)
  const VZOR_PS = { id: 'ps-vestaveny', nazev: 'Pražské služby', popis: 'Šablona v barvách PS se záhlavím a zápatím', url: '/sablona-ps.docx', upraveno: 1 };
  const jePS = () => /@psas\.cz$/i.test((!heslo && ucet?.email) || '') || /pra[žz]sk[ée]\s+slu[žz]by/i.test(N.firma || '');
  const vzoryChatu = (u) => [...(agentPodle(u?.agent)?.vzory || []), ...(jePS() ? [VZOR_PS] : [])];
  function najdiVzor(u, nazev) {
    const vz = vzoryChatu(u);
    if (!vz.length) return null;
    const n = bezDiakr(nazev || '').replace(/[„“"']/g, '').trim();
    return vz.find((v) => bezDiakr(v.nazev) === n) || vz.find((v) => n && (bezDiakr(v.nazev).includes(n) || n.includes(bezDiakr(v.nazev)))) || (vz.length === 1 ? vz[0] : null);
  }
  const vzoryCache = new Map();
  async function nactiVzor(v) {
    const c = vzoryCache.get(v.id);
    if (c && c.upraveno === v.upraveno) return c.buf;
    let buf, upraveno = v.upraveno;
    if (v.url) { const r = await fetch(v.url); if (!r.ok) throw new Error(`šablona nedostupná (${r.status})`); buf = await r.arrayBuffer(); }
    else {
      const r = await fetch('/api/vzor?id=' + encodeURIComponent(v.id), { headers: authHl() });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.chyba || `chyba ${r.status}`);
      buf = window.Dokumenty.b64NaBuf(d.data);
      upraveno = d.upraveno;
    }
    vzoryCache.set(v.id, { upraveno, buf });
    return buf;
  }
  // Slepý rozpočet z tabulky v odpovědi → .xlsx (barvy PS pro pracovníky Pražských služeb)
  const rozpocty = new Map(); // text odpovědi → rozbor (null = rozpočet není)
  function rozpocetZ(z) {
    if (!window.Rozpocet || !z?.text) return null;
    if (!rozpocty.has(z.text)) { let m = null; try { m = window.Rozpocet.najdi(rozeber(z).telo); } catch {} rozpocty.set(z.text, m); if (rozpocty.size > 200) rozpocty.delete(rozpocty.keys().next().value); }
    return rozpocty.get(z.text);
  }
  const maRozpocet = (z) => !!rozpocetZ(z);
  async function stahniRozpocet(u, z) {
    const m = rozpocetZ(z); if (!m) return toast('V odpovědi není tabulka rozpočtu (sloupce MJ a Množství)');
    try {
      const blob = await window.Rozpocet.xlsx(m, { ps: jePS(), firma: N.firma, autor: N.jmeno, funkce: N.funkce, nazev: u.nazev, datum: S.datumCz() });
      stahni(blob, window.Dokumenty.nazevSouboru(S.prostyText('Slepý rozpočet ' + (m.akce || m.titul || u.nazev || ''))).replace(/\.docx$/i, '.xlsx'));
      toast('Rozpočet stažen');
    } catch (e) { toast('Excel se nepodařilo vytvořit: ' + e.message); }
  }
  async function stahniWord(u, z, vz) {
    const r = rozeber(z);
    try {
      toast('Připravuji dokument…');
      const buf = await nactiVzor(vz);
      const blob = await window.Dokumenty.docxZeVzoru(r.telo, buf, { autor: N.jmeno, funkce: N.funkce, firma: N.firma });
      const titul = (r.telo.match(/^\s*#\s+(.+)$/m) || [])[1];
      stahni(blob, window.Dokumenty.nazevSouboru(S.prostyText(titul || u.nazev || vz.nazev)));
      toast('Dokument stažen');
    } catch (e) { toast('Dokument se nepodařilo vytvořit: ' + e.message); }
  }
  function nabidniVzory(btn, u, z) {
    const r = rozeber(z), vz = vzoryChatu(u);
    const zvoleny = r.typ === 'dokument' ? najdiVzor(u, r.vzor) : null;
    if (zvoleny || vz.length === 1) return stahniWord(u, z, zvoleny || vz[0]);
    const menu = $('#menuVzory');
    menu.innerHTML = `<div class="menu-titul">Vzor dokumentu</div>` + vz.map((v) => `<button type="button" data-vzor="${esc(v.id)}">${IK.doc}<span><b>${esc(v.nazev)}</b>${v.popis ? `<small>${esc(v.popis)}</small>` : ''}</span></button>`).join('');
    const ob = btn.getBoundingClientRect();
    menu.style.left = Math.min(ob.left, innerWidth - 300) + 'px'; menu.style.top = Math.min(ob.bottom + 4, innerHeight - 40 - vz.length * 52) + 'px';
    menu.classList.remove('skryt');
    menu.onclick = (e) => { const b = e.target.closest('[data-vzor]'); if (!b) return; menu.classList.add('skryt'); stahniWord(u, z, vz.find((v) => v.id === b.dataset.vzor)); };
  }
  document.addEventListener('click', (e) => { if (!e.target.closest('#menuVzory') && !e.target.closest('[data-akce="word"]')) $('#menuVzory').classList.add('skryt'); });

  // ───────── skladatel zprávy ─────────
  const dotaz = $('#dotaz');
  function autoVyska() { dotaz.style.height = 'auto'; dotaz.style.height = Math.min(dotaz.scrollHeight, 240) + 'px'; }
  let konceptCas;
  dotaz.addEventListener('input', () => { autoVyska(); clearTimeout(konceptCas); konceptCas = setTimeout(ulozKoncept, 300); nastavOdesilani(); });
  dotaz.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && (e.ctrlKey || e.metaKey || !matchMedia('(pointer:coarse)').matches)) { e.preventDefault(); odeslat(); }
  });
  $('#skladatel').addEventListener('submit', (e) => { e.preventDefault(); odeslat(); });
  function nastavOdesilani() {
    const b = $('#btnOdeslat');
    b.innerHTML = bezi ? IK.stop : IK.send;
    b.title = bezi ? 'Zastavit' : 'Odeslat (Enter)';
    b.classList.toggle('zastavit', !!bezi);
    b.disabled = !bezi && !dotaz.value.trim() && !prilohy.length;
    const r = $('#rozpis');
    const n = prilohy.length; r.textContent = n ? `${n} ${tvar(n, 'příloha', 'přílohy', 'příloh')}` : '';
  }
  function vykresliPrepinace() {
    for (const [id, k] of [['#btnWeb', 'web'], ['#btnPremysleni', 'premysleni']]) { const b = $(id); const zap = k === 'web' ? webZapnuty() : !!N[k]; b.classList.toggle('zapnuto', zap); b.setAttribute('aria-pressed', zap ? 'true' : 'false'); }
    const a = agentPodle(agentChatu(aktivni)), bw = $('#btnWeb');
    bw.disabled = !!(a && a.web); bw.title = a?.web ? `Hledání na webu u tohoto agenta nastavil správce (${a.web})` : 'Hledání na webu – odpověď s aktuálními zdroji';
    const m = $('#model'); m.disabled = !!a?.model; if (a?.model) m.value = a.model; else m.value = N.model;
  }
  $('#btnWeb').addEventListener('click', () => { N.web = !N.web; ulozN(); vykresliPrepinace(); toast(N.web ? 'Hledání na webu zapnuto' : 'Hledání na webu vypnuto'); });
  $('#btnPremysleni').addEventListener('click', () => { N.premysleni = !N.premysleni; ulozN(); vykresliPrepinace(); toast(N.premysleni ? 'Rozšířené přemýšlení zapnuto' : 'Rozšířené přemýšlení vypnuto'); });
  vykresliPrepinace();
  $('#model').value = N.model;
  $('#model').addEventListener('change', (e) => { N.model = e.target.value; ulozN(); });

  // přílohy
  $('#btnPriloha').addEventListener('click', () => $('#soubor').click());
  $('#soubor').addEventListener('change', (e) => { pridejPrilohy([...e.target.files]); e.target.value = ''; });
  dotaz.addEventListener('paste', (e) => { const f = [...(e.clipboardData?.files || [])]; if (f.length) { e.preventDefault(); pridejPrilohy(f); } });
  const cilPretazeni = $('#hlavni');
  let pretah = null;
  cilPretazeni.addEventListener('dragover', (e) => { if (!e.dataTransfer?.types?.includes('Files')) return; e.preventDefault(); if (!pretah) { pretah = document.createElement('div'); pretah.className = 'pretahni'; pretah.innerHTML = '<div>Pusťte soubory sem</div>'; cilPretazeni.appendChild(pretah); } });
  cilPretazeni.addEventListener('dragleave', (e) => { if (!cilPretazeni.contains(e.relatedTarget) && pretah) { pretah.remove(); pretah = null; } });
  cilPretazeni.addEventListener('drop', (e) => { if (pretah) { pretah.remove(); pretah = null; } if (e.dataTransfer?.files?.length) { e.preventDefault(); pridejPrilohy([...e.dataTransfer.files]); } });

  const pripona = (n) => (n.match(/\.([a-z0-9]+)$/i) || [])[1]?.toLowerCase() || '';
  const dataUrl = (f) => new Promise((ok, ko) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = () => ko(new Error('Soubor nelze přečíst.')); r.readAsDataURL(f); });
  async function zmensiObrazek(f, max = 2000) {
    const url = URL.createObjectURL(f);
    try {
      const img = await new Promise((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error('Obrázek nelze otevřít (HEIC uložte jako JPG).')); i.src = url; });
      const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas'); c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
      const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
      return c.toDataURL('image/jpeg', 0.85);
    } finally { URL.revokeObjectURL(url); }
  }
  async function nahled(dataU) { // malý náhled do karty
    const img = await new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = dataU; });
    const k = 96 / Math.max(img.naturalWidth, img.naturalHeight); const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return c.toDataURL('image/jpeg', 0.7);
  }
  const { docxText, xlsxText } = window.Dokumenty;
  async function zpracujSoubor(f) {
    const p = pripona(f.name || ''), typ = f.type || '';
    if (p === 'pdf' || typ === 'application/pdf') {
      if (f.size > 25 * 1048576) throw new Error('PDF je větší než 25 MB.');
      const d = await dataUrl(f); return { druh: 'PDF', blok: { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: d.split(',')[1] }, title: f.name } };
    }
    if (typ.startsWith('image/') || ['jpg', 'jpeg', 'png', 'gif', 'webp', 'heic', 'heif'].includes(p)) {
      const d = await zmensiObrazek(f); return { druh: 'FOTO', nahled: await nahled(d), velikost: Math.round(d.length * 0.75), blok: { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: d.split(',')[1] } } };
    }
    let text;
    if (p === 'docx') text = await docxText(await f.arrayBuffer());
    else if (p === 'xlsx') text = await xlsxText(await f.arrayBuffer());
    else if (['txt', 'csv', 'md', 'json', 'xml', 'html', 'htm', 'eml', 'log', 'tsv'].includes(p) || typ.startsWith('text/')) text = await f.text();
    else if (p === 'doc' || p === 'xls') throw new Error(`starý formát .${p} – uložte ho jako .${p}x.`);
    else throw new Error(`typ .${p || '?'} zatím neumím.`);
    if (!text.trim()) throw new Error('soubor neobsahuje text.');
    return { druh: p.toUpperCase().slice(0, 4), blok: { type: 'document', source: { type: 'text', media_type: 'text/plain', data: text.slice(0, 600000) }, title: f.name } };
  }
  async function pridejPrilohy(seznam) {
    for (const f of seznam) {
      const pol = { id: noveId(), nazev: f.name || 'obrázek.png', velikost: f.size, druh: pripona(f.name || '').toUpperCase() || '…', prace: true };
      prilohy.push(pol); vykresliKarty();
      try { Object.assign(pol, await zpracujSoubor(f)); }
      catch (e) { prilohy = prilohy.filter((x) => x !== pol); toast(`${pol.nazev}: ${e.message}`); }
      pol.prace = false; vykresliKarty(); ulozPrilohy();
    }
  }
  function vykresliKarty() {
    $('#karty').innerHTML = prilohy.map((p) => `<div class="karta${p.prace ? ' prace' : ''}" data-id="${p.id}"><span class="k-ik">${p.nahled ? `<img src="${p.nahled}" alt="">` : esc(p.druh)}</span><span class="k-txt"><b title="${esc(p.nazev)}">${esc(p.nazev)}</b><small>${p.prace ? 'zpracovávám…' : velikost(p.velikost || 0)}</small></span><button type="button" class="ikona mala" aria-label="Odebrat">${IK.x}</button></div>`).join('');
    $$('#karty .karta button').forEach((b) => { b.onclick = () => { prilohy = prilohy.filter((x) => x.id !== b.parentElement.dataset.id); vykresliKarty(); ulozPrilohy(); }; });
    nastavOdesilani();
  }

  // ───────── boční panel (mobil) ─────────
  $('#btnBok').addEventListener('click', () => { $('#bok').classList.add('otevreny'); $('#zaves').classList.add('vid'); });
  $('#btnZavritBok').addEventListener('click', zavriPanely);
  $('#zaves').addEventListener('click', zavriPanely);

  // ───────── nastavení ─────────
  function otevriNastaveni() {
    $('#nPokyny').value = N.pokyny || '';
    $('#nJmeno').value = N.jmeno; $('#nFunkce').value = N.funkce; $('#nFirma').value = N.firma;
    $('#btnOdhlasit').textContent = heslo || token ? 'Odhlásit' : 'Přihlásit';
    const jeUcet = !heslo && !!token && ucet;
    $('#sekceUcet').classList.toggle('skryt', !jeUcet);
    if (jeUcet) { $('#infoUcet').textContent = `${ucet.jmeno} · ${ucet.email} · ${ucet.kredity} ${tvar(ucet.kredity, 'kredit', 'kredity', 'kreditů')} (1 kredit = 1 dotaz). Chaty zůstávají jen v tomto prohlížeči.`; nactiUcet().then(() => { if (ucet) $('#infoUcet').textContent = `${ucet.jmeno} · ${ucet.email} · ${ucet.kredity} ${tvar(ucet.kredity, 'kredit', 'kredity', 'kreditů')} (1 kredit = 1 dotaz). Chaty zůstávají jen v tomto prohlížeči.`; }); }
    $('#sekceUcty').classList.toggle('skryt', !heslo);
    $('#sekceAdmin').classList.toggle('skryt', !heslo);
    if (heslo) { nactiUcty(); nactiObjednavky(); }
    if (jeUcet) { nactiNakup(); vykresliKlic(); }
    vykresliStavSync();
    $('#clonaNast').classList.remove('skryt');
  }
  $('#btnUcet').addEventListener('click', otevriNastaveni);
  $('#btnZavritNast').addEventListener('click', () => $('#clonaNast').classList.add('skryt'));
  $('#clonaNast').addEventListener('click', (e) => { if (e.target.id === 'clonaNast') $('#clonaNast').classList.add('skryt'); });
  $('#btnUlozitNast').addEventListener('click', () => {
    N.jmeno = $('#nJmeno').value.trim(); N.funkce = $('#nFunkce').value.trim(); N.firma = $('#nFirma').value.trim(); N.pokyny = $('#nPokyny').value.trim().slice(0, 4000);
    ulozN(); $('#clonaNast').classList.add('skryt'); toast('Nastavení uloženo'); vykresliKonverzaci();
  });
  $('#btnOdhlasit').addEventListener('click', () => { $('#clonaNast').classList.add('skryt'); if (heslo || token) { odhlasit(); omezModely(); toast('Odhlášeno'); } chciHeslo(); });

  // ───────── vlastní API klíč ─────────
  function vykresliKlic() {
    $('#nKlic').value = '';
    $('#nKlic').placeholder = vlastniKlic ? `uložen: ${vlastniKlic.slice(0, 10)}…${vlastniKlic.slice(-4)}` : 'sk-ant-…';
    $('#btnKlicOdebrat').classList.toggle('skryt', !vlastniKlic);
    $('#stavKlic').textContent = vlastniKlic ? 'Dotazy teď platíte vlastním klíčem – kredity se neodečítají.' : '';
  }
  $('#btnKlicUlozit').addEventListener('click', async () => {
    const k = $('#nKlic').value.trim();
    if (!/^sk-ant-[A-Za-z0-9_-]{20,300}$/.test(k)) { $('#stavKlic').textContent = 'Klíč musí začínat „sk-ant-“ – zkopírujte ho celý z platform.claude.com.'; return; }
    const b = $('#btnKlicUlozit'); b.disabled = true; $('#stavKlic').textContent = 'Ověřuji klíč u Anthropicu…';
    try {
      await apiUcet('/klic-test', { klic: k });
      vlastniKlic = k; LS.set('pb_vlastni_klic', k);
      vykresliKlic(); vykresliKredity(); omezModely(); toast('Vlastní API klíč uložen');
    } catch (e) { $('#stavKlic').textContent = e.message; }
    b.disabled = false;
  });
  $('#btnKlicOdebrat').addEventListener('click', () => {
    vlastniKlic = ''; LS.del('pb_vlastni_klic');
    vykresliKlic(); vykresliKredity(); omezModely(); toast('Vlastní klíč odebrán – dotazy se zase platí kredity');
  });

  // ───────── dokoupení kreditů (QR platba) ─────────
  const kc = (n) => Number(n).toLocaleString('cs-CZ', { maximumFractionDigits: 2 }) + ' Kč';
  let qrKnihovna = null;
  function nactiQr() {
    if (!qrKnihovna) qrKnihovna = new Promise((ok, chyba) => {
      const sc = document.createElement('script');
      sc.src = '/qrcode.js'; // qrcode-generator 1.4.4 (MIT, Kazuhiko Arase)
      sc.onload = () => ok(window.qrcode); sc.onerror = () => { qrKnihovna = null; chyba(new Error('QR kód se nepodařilo načíst')); };
      document.head.appendChild(sc);
    });
    return qrKnihovna;
  }
  async function qrSvg(text) {
    const q = (await nactiQr())(0, 'M'); q.addData(text); q.make();
    return q.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
  }
  let nakupData = null;
  async function nactiNakup() {
    const el = $('#nakup'); if (!el) return;
    if (!nakupData) el.innerHTML = '<p class="drobne">Načítám…</p>';
    try { nakupData = await apiUcet('/kredity'); vykresliNakup(); }
    catch (e) { el.innerHTML = `<p class="drobne">Nákup kreditů se nepodařilo načíst: ${esc(e.message)}</p>`; }
  }
  function vykresliNakup() {
    const el = $('#nakup'), d = nakupData; if (!el || !d) return;
    if (typeof d.kredity === 'number' && ucet) { ucet.kredity = d.kredity; LS.set('pb_ucet', ucet); vykresliKredity(); }
    const ceka = d.objednavky.filter((o) => o.stav === 'ceka');
    const hotove = d.objednavky.filter((o) => o.stav !== 'ceka').slice(0, 5);
    el.innerHTML = `<h4>Dokoupit kredity</h4>
      ${d.zapnuto ? `<p class="drobne">Cena pokrývá jen provoz AI (${kc(d.cena)} za kredit). Zaplatíte převodem přes QR kód, kredity připíšeme po přijetí platby, obvykle do jednoho pracovního dne.</p>
      <div class="balicky">${d.balicky.map((b) => `<button class="balicek" data-koupit="${b.kredity}"><b>${b.kredity}</b><span>kreditů</span><small>${kc(b.castka)}</small></button>`).join('')}</div>` : '<p class="drobne">Nákup kreditů zatím není zapnutý. O dobití požádejte správce.</p>'}
      ${ceka.map((o) => `<div class="platba" data-obj="${o.id}">
        <div class="platba-qr" data-qr="${esc(o.platba?.qr || '')}"></div>
        <dl><dt>Kredity</dt><dd>${o.kredity}</dd><dt>Částka</dt><dd><b>${kc(o.castka)}</b></dd><dt>Účet</dt><dd>${esc(o.platba?.ucet || '')}</dd>
          <dt>Variabilní symbol</dt><dd><b>${o.platba?.vs ?? ''}</b></dd><dt>Zpráva</dt><dd>${esc(o.platba?.zprava || '')}</dd></dl>
        <div class="radek">${o.nahlaseno ? '<span class="drobne">Platbu jste oznámili – kredity připíšeme, jakmile dorazí na účet.</span>'
          : `<button class="tl hlavni-tl" data-zaplaceno="${o.id}">Zaplatil(a) jsem</button><button class="tl" data-zrusit-obj="${o.id}">Zrušit</button>`}</div></div>`).join('')}
      ${hotove.length ? `<div class="drobne historie">${hotove.map((o) => `${new Date(o.vytvoreno).toLocaleDateString('cs-CZ')} · ${o.kredity} kreditů · ${kc(o.castka)} · ${o.stav === 'zaplaceno' ? 'připsáno' : 'zrušeno'}`).join('<br>')}</div>` : ''}`;
    for (const q of el.querySelectorAll('[data-qr]')) if (q.dataset.qr) qrSvg(q.dataset.qr).then((svg) => { q.innerHTML = svg; }).catch(() => { q.innerHTML = '<p class="drobne">QR kód se nenačetl – zadejte platbu ručně podle údajů.</p>'; });
  }
  $('#nakup').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-koupit],[data-zaplaceno],[data-zrusit-obj]'); if (!b) return;
    b.disabled = true;
    try {
      if (b.dataset.koupit) { const d = await apiUcet('/kredity', { kredity: +b.dataset.koupit }); nakupData.objednavky = d.objednavky; }
      else if (b.dataset.zaplaceno) { const d = await apiUcet('/kredity/zaplaceno', { id: b.dataset.zaplaceno }); nakupData.objednavky = d.objednavky; toast('Děkujeme – kredity připíšeme po přijetí platby'); }
      else { if (!confirm('Zrušit tuto objednávku?')) { b.disabled = false; return; } const d = await apiUcet('/kredity/zrusit', { id: b.dataset.zrusitObj }); nakupData.objednavky = d.objednavky; }
      vykresliNakup();
    } catch (err) { toast(err.message); b.disabled = false; }
  });

  // objednávky kreditů pro správce
  async function nactiObjednavky() {
    const el = $('#seznamObjednavek'); if (!el) return;
    try {
      const r = await fetch('/api/admin/objednavky', { headers: { 'x-heslo': heslo } });
      const d = await r.json(); if (!r.ok) throw new Error(d.chyba || `chyba ${r.status}`);
      const ceka = d.objednavky.filter((o) => o.stav === 'ceka');
      el.innerHTML = ceka.length ? `<p class="drobne"><b>Objednávky kreditů čekající na platbu</b> (účet ${esc(d.ucet)}):</p>` + ceka.map((o) => `<div class="ucet-radek ceka">
        <div class="ucet-info"><b>${esc(o.jmeno || '—')}</b> <span class="drobne">${esc(o.email || '')}</span>
          <div class="drobne">${o.kredity} kreditů · ${kc(o.castka)} · VS ${o.vs} · ${o.nahlaseno ? 'uživatel oznámil zaplacení' : 'zatím neoznámeno'}</div></div>
        <div class="ucet-akce"><button class="tl hlavni-tl" data-oa="pripsat" data-id="${o.id}">Platba přišla</button><button class="tl" data-oa="zrusit" data-id="${o.id}">Zrušit</button></div></div>`).join('') : '';
    } catch (e) { el.innerHTML = `<p class="drobne">Objednávky se nepodařilo načíst: ${esc(e.message)}</p>`; }
  }
  $('#seznamObjednavek').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-oa]'); if (!b) return;
    if (b.dataset.oa === 'pripsat' && !confirm('Opravdu platba s tímto VS dorazila na účet? Kredity se připíšou.')) return;
    b.disabled = true;
    try {
      const r = await fetch('/api/admin/objednavky', { method: 'POST', headers: { 'content-type': 'application/json', 'x-heslo': heslo }, body: JSON.stringify({ id: b.dataset.id, akce: b.dataset.oa }) });
      if (!r.ok) { let m = `chyba ${r.status}`; try { m = (await r.json()).chyba || m; } catch {} throw new Error(m); }
      toast(b.dataset.oa === 'pripsat' ? 'Kredity připsány' : 'Objednávka zrušena');
    } catch (err) { toast('Nepodařilo se: ' + err.message); }
    nactiObjednavky(); nactiUcty();
  });

  // ───────── správa účtů (jen správce) ─────────
  const STAV_UCTU = { ceka: 'čeká na schválení', aktivni: 'aktivní', zamitnuto: 'zamítnutý', blokovano: 'zablokovaný' };
  async function nactiUcty() {
    const el = $('#seznamUcty'); el.innerHTML = '<p class="drobne">Načítám…</p>';
    try {
      const r = await fetch('/api/admin/ucty', { headers: { 'x-heslo': heslo } });
      const d = await r.json(); if (!r.ok) throw new Error(d.chyba || `chyba ${r.status}`);
      const ceka = d.ucty.filter((u) => u.stav === 'ceka').length;
      $('#infoUcty').textContent = (d.ucty.length ? `${d.ucty.length} ${tvar(d.ucty.length, 'účet', 'účty', 'účtů')}${ceka ? `, ${ceka} čeká na schválení` : ''}. ` : 'Zatím nikdo nemá účet. ')
        + (d.posta ? 'O nových účtech vám přijde e-mail.' : 'E-mailová upozornění nejsou zapnutá (chybí Cloudflare Email Routing).');
      el.innerHTML = d.ucty.map((u) => `<div class="ucet-radek ${u.stav}">
        <div class="ucet-info"><b>${esc(u.jmeno)}</b> <span class="drobne">${esc(u.email)}</span>
          <div class="drobne">${STAV_UCTU[u.stav] || esc(u.stav)} · ${u.kredity} ${tvar(u.kredity, 'kredit', 'kredity', 'kreditů')} · použito ${u.pouzito}${u.poznamka ? ' · ' + esc(u.poznamka) : ''}</div></div>
        <div class="ucet-akce">${u.stav === 'ceka' ? `<button class="tl hlavni-tl" data-ua="schvalit" data-id="${u.id}">Schválit</button><button class="tl" data-ua="zamitnout" data-id="${u.id}">Zamítnout</button>`
          : u.stav === 'aktivni' ? `<button class="tl" data-ua="kredity" data-pocet="5" data-id="${u.id}">+5</button><button class="tl" data-ua="kredity" data-pocet="20" data-id="${u.id}">+20</button><button class="tl" data-ua="kredity" data-pocet="?" data-id="${u.id}">Jiný počet</button><button class="tl" data-ua="blokovat" data-id="${u.id}">Blokovat</button>`
          : `<button class="tl" data-ua="schvalit" data-id="${u.id}">Povolit</button><button class="tl" data-ua="smazat" data-id="${u.id}">Smazat</button>`}</div></div>`).join('');
    } catch (e) { el.innerHTML = `<p class="drobne">Účty se nepodařilo načíst: ${esc(e.message)}</p>`; }
  }
  $('#seznamUcty').addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ua]'); if (!b) return;
    let pocet = b.dataset.pocet;
    if (pocet === '?') { const x = prompt('Kolik kreditů přidat? (záporné číslo ubere)', '10'); if (x == null) return; pocet = parseInt(x, 10); if (!pocet) return; }
    if (b.dataset.ua === 'smazat' && !confirm('Smazat účet natrvalo?')) return;
    b.disabled = true;
    try {
      const r = await fetch('/api/admin/ucty', { method: 'POST', headers: { 'content-type': 'application/json', 'x-heslo': heslo }, body: JSON.stringify({ id: b.dataset.id, akce: b.dataset.ua, pocet: +pocet || 0 }) });
      if (!r.ok) { let m = `chyba ${r.status}`; try { m = (await r.json()).chyba || m; } catch {} throw new Error(m); }
      toast({ schvalit: 'Účet schválen', zamitnout: 'Účet zamítnut', blokovat: 'Účet zablokován', kredity: 'Kredity upraveny', smazat: 'Účet smazán' }[b.dataset.ua] || 'Hotovo');
    } catch (err) { toast('Nepodařilo se: ' + err.message); }
    nactiUcty();
  });
  $('#btnZaloha').addEventListener('click', () => {
    const data = { verze: 2, vytvoreno: new Date().toISOString(), ulohy: ulohy.filter((u) => u.zpravy.length) };
    stahni(new Blob([JSON.stringify(data)], { type: 'application/json' }), `PushButtON_zaloha_${new Date().toISOString().slice(0, 10)}.json`);
  });
  $('#btnObnova').addEventListener('click', () => $('#souborZaloha').click());
  $('#souborZaloha').addEventListener('change', async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    try {
      const d = JSON.parse(await f.text()); const seznam = Array.isArray(d.ulohy) ? d.ulohy : [];
      let n = 0;
      for (const u of seznam) {
        if (!u?.id || !Array.isArray(u.zpravy)) continue;
        const m = ulohy.find((x) => x.id === u.id);
        if (m && (m.upraveno || 0) >= (u.upraveno || 0)) continue;
        if (m) Object.assign(m, u); else ulohy.push(u);
        await ulozUlohu(m || u); n++;
      }
      toast(`Obnoveno ${n} ${tvar(n, 'chat', 'chaty', 'chatů')}`); vykresliSeznam(); vykresliStavSync();
    } catch { toast('Soubor zálohy nelze přečíst'); }
  });
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') { $('#clonaNast').classList.add('skryt'); zavriPanely(); $('#menuExcel')?.classList.add('skryt'); }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); novy(); }            // nový chat
    else if (mod && !e.shiftKey && e.key.toLowerCase() === 'k') { e.preventDefault(); $('#bok').classList.add('otevreny'); $('#hledat').focus(); } // hledat v chatech
  });

  // varování při odchodu během psaní odpovědi (rozpracovaný text se i tak uloží)
  window.addEventListener('beforeunload', (e) => {
    ulozKoncept();
    if (bezi) { DB.uloz('ulohy', bezi.u); e.preventDefault(); e.returnValue = ''; }
  });
  window.addEventListener('pagehide', ulozKoncept);
  window.addEventListener('hashchange', () => { const c = cilZHashe(); if (c && (!aktivni || c.id !== aktivni.id) && ulohy.some((u) => u.id === c.id)) otevri(c.id); });

  // ───────── start ─────────
  (async function start() {
    ulohy = (await DB.vse('ulohy')).filter((u) => u && Array.isArray(u.zpravy));
    // odpověď přerušená zavřením stránky
    for (const u of ulohy) {
      let zmena = false;
      const vse = []; projdiZpravy(u.zpravy, (z) => vse.push(z));
      for (const z of vse) if (z.bezi) { z.bezi = false; z.chyba = z.text ? 'Odpověď se nedokončila – stránka byla zavřena. Text výše je uložený.' : 'Odpověď se nedokončila – stránka byla zavřena.'; zmena = true; }
      if (zmena) DB.uloz('ulohy', u);
    }
    const st = await DB.get('stav', 'prilohy'); if (st?.seznam?.length) prilohy = st.seznam;
    const c = cilZHashe(); const posledni = LS.get('pb_posledni', null);
    const hAgent = location.hash.match(/agent=([\w-]+)/);
    if (hAgent) { vybranyAgent = hAgent[1]; LS.set('pb_agent', vybranyAgent); novy(); }
    else if (c && ulohy.some((u) => u.id === c.id)) otevri(c.id);
    else if (!c && posledni && ulohy.some((u) => u.id === posledni)) otevri(posledni);
    else { vykresliSeznam(); vykresliKonverzaci(); nactiKoncept(); }
    pripraveno = true;
    vykresliKarty();
    omezModely(); vykresliKredity();
    if (heslo) syncStahnout(!LS.get('pb_sync_uplna', false));
    else if (token) { await nactiUcet(); if (ucet?.stav === 'ceka') chciHeslo(); }
    if (prihlasen()) nactiAgenty();
    else chciHeslo();
    if (!matchMedia('(pointer:coarse)').matches) dotaz.focus();
  })();
})();
